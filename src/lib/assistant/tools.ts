import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { listBookings, money } from "@/lib/booking-list.mts";
import { addDays, startOfLocalDay } from "@/lib/dates.mts";
import type { MyBusiness } from "@/lib/data";
import { summarizeRevenue } from "@/lib/stats";

// Tools the assistant model may call. They only read, always as the signed-in user (RLS
// applies), and always for the business the dashboard has open: the model never picks it.

export type ToolContext = { supabase: SupabaseClient; business: MyBusiness };
export type ToolOutput = { content: string; isError: boolean };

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
};

/** Revenue is owner-only, like the dashboard's stats. */
export function toolsFor(role: MyBusiness["role"]): Anthropic.Beta.BetaTool[] {
  return role === "owner" ? [definitions.list_bookings, definitions.revenue_summary] : [definitions.list_bookings];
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
