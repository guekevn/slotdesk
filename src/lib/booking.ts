// Shared types and formatting for the public booking pages.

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
  status: "confirmed" | "cancelled" | "completed" | "no_show";
  customer_name: string;
  can_cancel: boolean;
};

export const BOOKING_DAYS_AHEAD = 14;

/** YYYY-MM-DD in the given time zone, `days` after today. */
export function localDate(timeZone: string, days = 0, now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(now + days * 86_400_000));
}

/** "Mon, Nov 30" for a YYYY-MM-DD date. */
export function formatDay(date: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

export function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));
}

export function formatDateTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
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
