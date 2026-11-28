// Shared types and formatting for the public booking pages.
import { INTL_LOCALE, type Locale } from "@/i18n";

export type PublicService = {
  id: string;
  name: string;
  duration_minutes: number;
  price_cents: number;
  staff_ids: string[];
};
export type PublicStaff = { id: string; name: string };
export type PublicBusiness = {
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  deposit_percent: number;
  services: PublicService[];
  staff: PublicStaff[];
};
export type BookingView = {
  business_name: string;
  business_slug: string;
  timezone: string;
  currency: string;
  service_name: string;
  staff_name: string;
  starts_at: string;
  ends_at: string;
  price_cents: number;
  deposit_cents: number;
  paid: boolean;
  refunded: boolean;
  status: "pending_payment" | "confirmed" | "cancelled" | "completed" | "no_show";
  hold_expires_at: string | null;
  customer_name: string;
  can_cancel: boolean;
  refund_if_cancelled: boolean;
};

/** Deposit for a price, rounded up like the database does. */
export function depositFor(priceCents: number, percent: number) {
  return Math.ceil((priceCents * percent) / 100);
}

export const BOOKING_DAYS_AHEAD = 14;

/** YYYY-MM-DD in the given time zone, `days` after today. */
export function localDate(timeZone: string, days = 0, now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(now + days * 86_400_000));
}

/** "Mon, Nov 30" / "Sen, 30 Nov" for a YYYY-MM-DD date. */
export function formatDay(date: string, locale: Locale = "en") {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** 24-hour clock: "09:00" (en) / "09.00" (id). */
export function formatTime(iso: string, timeZone: string, locale: Locale = "en") {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : INTL_LOCALE[locale], {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

export function formatDateTime(iso: string, timeZone: string, locale: Locale = "en") {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(new Date(iso));
}

export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Local wall-clock time minus UTC, in ms, for `timeZone` at instant `t`. */
function tzOffset(t: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(t))
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - t;
}

/** The UTC instant of local midnight at the start of `date` (YYYY-MM-DD) in `timeZone`. */
export function startOfLocalDay(date: string, timeZone: string) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  return new Date(guess - tzOffset(guess - tzOffset(guess, timeZone), timeZone));
}

/** YYYY-MM-DD plus `days` calendar days. */
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Current time for request-time Server Components. Kept out of the component
 * body so render stays pure in lint terms; these pages render once per request.
 */
export function requestTime() {
  return Date.now();
}
