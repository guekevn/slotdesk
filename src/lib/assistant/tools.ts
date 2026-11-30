import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getBooking, listBookings, money, type ListedBooking } from "@/lib/booking-list.mts";
import { BOOKING_STATUSES } from "@/lib/booking-status";
import { addDays, startOfLocalDay } from "@/lib/dates.mts";
import type { MyBusiness } from "@/lib/data";
import { summarizeRevenue } from "@/lib/stats";

// Tools the assistant model may call, always as the signed-in user (RLS applies) and for
// the business the dashboard has open: the model never picks it. None changes a booking:
// propose_status_change only stores a proposal that the user must confirm with a click.

/** A proposed status change, shown to the user as a card with Confirm and Cancel. */
export type ProposalCard = {
  id: string;
  booking: ListedBooking;
  from: string;
  to: (typeof BOOKING_STATUSES)[number];
  /** Deposit that a cancel would refund, formatted; null if none. */
  refund: string | null;
};

export type ToolContext = {
  supabase: SupabaseClient;
  business: MyBusiness;
  /** Cards of one answer, in the order the model asked for them (src/lib/assistant/run.ts). */
  proposals: ProposalCard[];
};
export type ToolOutput = { content: string; isError: boolean; proposal?: ProposalCard };

const MAX_REVENUE_DAYS = 92;
const MAX_REVENUE_ROWS = 1000; // Supabase returns at most 1000 rows per request

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD")
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), {
    message: "not a real date",
  });

const inputs = {
  list_bookings: z.object({ date: day, days: z.number().int().min(1).max(31) }).strict(),
  revenue_summary: z
    .object({ from: day, to: day })
    .strict()
    .refine((v) => v.from <= v.to, { message: "`from` must not be after `to`" })
    .refine((v) => addDays(v.from, MAX_REVENUE_DAYS - 1) >= v.to, { message: `at most ${MAX_REVENUE_DAYS} days` }),
  propose_status_change: z.object({ booking_id: z.uuid(), status: z.enum(BOOKING_STATUSES) }).strict(),
};
export type ToolName = keyof typeof inputs;

const definitions: Record<ToolName, Anthropic.Beta.BetaTool> = {
  list_bookings: {
    name: "list_bookings",
    description:
      "Bookings of the open business for one or more local days: id, date, weekday, time, status, service, " +
      "staff member, price, deposit and customer. Cancelled and no-show bookings are included; check `status`.",
    input_schema: {
      type: "object",
      properties: {
        date: { type: "string", description: "First local day, YYYY-MM-DD." },
        days: { type: "integer", description: "Number of days from `date`, 1-31. Use 1 for a single day." },
      },
      required: ["date", "days"],
      additionalProperties: false,
    },
  },
  revenue_summary: {
    name: "revenue_summary",
    description:
      "Revenue and booking counts for local days `from` to `to` (inclusive, at most 92 days), computed by " +
      "SlotDesk the same way as the dashboard: revenue counts completed bookings only. Use it for every " +
      "revenue or count question instead of adding numbers yourself.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "First local day, YYYY-MM-DD." },
        to: { type: "string", description: "Last local day, YYYY-MM-DD (inclusive)." },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },
  propose_status_change: {
    name: "propose_status_change",
    description:
      "Propose a status change for one booking: cancelled, completed, no_show, or back to confirmed. This " +
      "changes nothing: it shows the user a card with the booking and a Confirm button, and the booking " +
      "changes only if they press it. Use the booking id from list_bookings, and only once exactly one " +
      "booking matches what the user asked for. Completed and no_show are possible only after the start " +
      "time. Cancelling refunds a paid deposit.",
    input_schema: {
      type: "object",
      properties: {
        booking_id: { type: "string", description: "The booking id from list_bookings." },
        status: { type: "string", enum: [...BOOKING_STATUSES] },
      },
      required: ["booking_id", "status"],
      additionalProperties: false,
    },
  },
};

/** Revenue is owner-only, like the dashboard's stats. */
export function toolsFor(role: MyBusiness["role"]): Anthropic.Beta.BetaTool[] {
  const { list_bookings, revenue_summary, propose_status_change } = definitions;
  return role === "owner" ? [list_bookings, revenue_summary, propose_status_change] : [list_bookings, propose_status_change];
}

const isToolName = (name: string): name is ToolName => Object.hasOwn(inputs, name);

/** Runs one tool call. Problems come back as readable errors for the model, never thrown. */
export async function runTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolOutput> {
  if (!isToolName(name) || !toolsFor(ctx.business.role).some((t) => t.name === name)) {
    return { content: `Unknown or unavailable tool: ${name}`, isError: true };
  }
  const parsed = inputs[name].safeParse(input);
  if (!parsed.success) {
    return { content: `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`, isError: true };
  }
  try {
    if (name === "propose_status_change") {
      const { card, result } = await propose(ctx, parsed.data as z.infer<typeof inputs.propose_status_change>);
      return { content: JSON.stringify(result), isError: false, proposal: card };
    }
    let result: unknown;
    if (name === "list_bookings") {
      const { date, days } = parsed.data as z.infer<typeof inputs.list_bookings>;
      result = await listBookings(ctx.supabase, ctx.business, date, days);
    } else {
      result = await revenue(ctx, parsed.data as z.infer<typeof inputs.revenue_summary>);
    }
    return { content: JSON.stringify(result), isError: false };
  } catch (error) {
    return { content: (error as Error).message, isError: true };
  }
}

async function revenue({ supabase, business }: ToolContext, { from, to }: { from: string; to: string }) {
  const tz = business.timezone;
  const { data, error } = await supabase
    .from("bookings")
    .select("starts_at, status, price_cents")
    .eq("business_id", business.id)
    .gte("starts_at", startOfLocalDay(from, tz).toISOString())
    .lt("starts_at", startOfLocalDay(addDays(to, 1), tz).toISOString())
    .limit(MAX_REVENUE_ROWS);
  if (error) throw new Error(`Could not read bookings: ${error.message}`);
  if ((data?.length ?? 0) >= MAX_REVENUE_ROWS) throw new Error("Too many bookings in that range: ask for a shorter period.");

  const s = summarizeRevenue(data ?? [], tz, from, to);
  return {
    business: business.name,
    currency: business.currency,
    from: s.from,
    to: s.to,
    completed_revenue: money(s.completedRevenueCents, business.currency),
    completed_revenue_cents: s.completedRevenueCents,
    bookings_by_status: s.counts,
    daily: s.daily.map((d) => ({
      date: d.date,
      completed_revenue: money(d.completedCents, business.currency),
      completed: d.completed,
      bookings: d.total,
    })),
  };
}

const PROPOSE_ERRORS: Record<string, string> = {
  P0002: "No booking with that id in this business.",
  NOT_ALLOWED: "Not allowed: staff can only change their own bookings.",
  SAME_STATUS: "The booking already has that status.",
};

async function propose(ctx: ToolContext, { booking_id, status }: { booking_id: string; status: ProposalCard["to"] }) {
  const { data: id, error } = await ctx.supabase.rpc("propose_booking_status", { p_booking_id: booking_id, p_status: status });
  if (error) throw new Error(PROPOSE_ERRORS[error.hint ?? ""] ?? PROPOSE_ERRORS[error.code ?? ""] ?? `Could not propose: ${error.message}`);
  const found = await getBooking(ctx.supabase, ctx.business, booking_id);
  if (!found) throw new Error(PROPOSE_ERRORS.P0002);
  const card: ProposalCard = {
    id: id as string,
    booking: found.booking,
    from: found.booking.status,
    to: status,
    refund: status === "cancelled" ? found.refundOnCancel : null,
  };
  return {
    card,
    result: {
      shown_to_user: { booking: card.booking, new_status: status, deposit_refunded_on_confirm: card.refund },
      note:
        "A confirmation card is now on the user's screen. Nothing has changed yet: the booking changes only " +
        "if they press Confirm. Tell them to check the card; never say the change is done.",
    },
  };
}
