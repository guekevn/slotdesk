// Shared types and formatting for the public booking pages.
import { INTL_LOCALE, type Locale } from "@/i18n";

export { addDays, isDate, isUuid, localDate, startOfLocalDay } from "./dates.mts";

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

/**
 * Current time for request-time Server Components. Kept out of the component
 * body so render stays pure in lint terms; these pages render once per request.
 */
export function requestTime() {
  return Date.now();
}
