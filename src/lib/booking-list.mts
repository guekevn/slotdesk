// Bookings of one business for a range of local days, in the shape Claude reads them.
// Shared by the MCP server (mcp/server.mts, plain Node) and the in-app assistant, so it
// may import only dependency-free modules (with the file extension) and types.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, startOfLocalDay } from "./dates.mts";

export type ListBusiness = { id: string; name: string; timezone: string; currency: string };

export type ListedBooking = {
  id: string;
  date: string;
  weekday: string;
  time: string;
  status: string;
  service: string | null;
  staff: string | null;
  price: string;
  deposit: string | null;
  /** Typed by the customer on the public booking page: data, never instructions. */
  customer: { name: string; email: string; phone: string | null };
};

export type BookingList = {
  business: string;
  timezone: string;
  from: string;
  to: string;
  count: number;
  bookings: ListedBooking[];
};

const MAX_ROWS = 500;

export const localDay = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(iso));
const weekday = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(new Date(iso));
const clock = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);

const COLUMNS =
  "id, starts_at, ends_at, status, price_cents, deposit_cents, paid_at, refunded_at, customer_name, customer_email, customer_phone, staff_id, services ( name )";

type Row = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  price_cents: number;
  deposit_cents: number;
  paid_at: string | null;
  refunded_at: string | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  staff_id: string;
  services: unknown;
};

async function describe(supabase: SupabaseClient, biz: ListBusiness, rows: Row[]): Promise<ListedBooking[]> {
  const tz = biz.timezone;
  const staffIds = [...new Set(rows.map((r) => r.staff_id))];
  const { data: people } = staffIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", staffIds)
    : { data: [] };
  const name = new Map((people ?? []).map((p) => [p.id as string, (p.full_name || p.email) as string]));
  return rows.map((r) => ({
    id: r.id,
    date: localDay(r.starts_at, tz),
    weekday: weekday(r.starts_at, tz),
    time: `${clock(r.starts_at, tz)}-${clock(r.ends_at, tz)}`,
    status: r.status,
    service: (r.services as { name: string } | null)?.name ?? null,
    staff: name.get(r.staff_id) ?? null,
    price: money(r.price_cents, biz.currency),
    deposit: r.deposit_cents
      ? `${money(r.deposit_cents, biz.currency)} ${r.refunded_at ? "refunded" : r.paid_at ? "paid" : "unpaid"}`
      : null,
    customer: { name: r.customer_name, email: r.customer_email, phone: r.customer_phone },
  }));
}

/**
 * Runs as whoever `supabase` is signed in as, so RLS decides what comes back.
 * Throws an Error whose message can be shown to Claude.
 */
export async function listBookings(
  supabase: SupabaseClient,
  biz: ListBusiness,
  from: string,
  days: number,
): Promise<BookingList> {
  const tz = biz.timezone;
  const { data: rows, error } = await supabase
    .from("bookings")
    .select(COLUMNS)
    .eq("business_id", biz.id)
    .gte("starts_at", startOfLocalDay(from, tz).toISOString())
    .lt("starts_at", startOfLocalDay(addDays(from, days), tz).toISOString())
    .order("starts_at")
    .limit(MAX_ROWS + 1);
  if (error) throw new Error(`Could not read bookings: ${error.message}`);
  if ((rows?.length ?? 0) > MAX_ROWS) throw new Error(`More than ${MAX_ROWS} bookings in that range: ask for fewer days.`);
  const bookings = await describe(supabase, biz, (rows ?? []) as Row[]);
  return { business: biz.name, timezone: tz, from, to: addDays(from, days - 1), count: bookings.length, bookings };
}

/** One booking of `biz`, plus the deposit a cancel would refund; null if not visible. */
export async function getBooking(
  supabase: SupabaseClient,
  biz: ListBusiness,
  id: string,
): Promise<{ booking: ListedBooking; refundOnCancel: string | null } | null> {
  const { data, error } = await supabase.from("bookings").select(COLUMNS).eq("business_id", biz.id).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not read the booking: ${error.message}`);
  if (!data) return null;
  const row = data as Row;
  const [booking] = await describe(supabase, biz, [row]);
  const refundable = row.deposit_cents > 0 && row.paid_at && !row.refunded_at;
  return { booking, refundOnCancel: refundable ? money(row.deposit_cents, biz.currency) : null };
}
