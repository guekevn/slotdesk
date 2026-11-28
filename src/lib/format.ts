import { INTL_LOCALE, type Locale } from "@/i18n";

export function formatPrice(cents: number, currency: string, locale: Locale = "en") {
  return new Intl.NumberFormat(INTL_LOCALE[locale], { style: "currency", currency }).format(cents / 100);
}

/** 570 -> "09:30" */
export function minutesToTime(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "09:30" -> 570, "24:00" -> 1440, invalid -> null */
export function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes <= 1440 && Number(match[2]) < 60 ? minutes : null;
}

/** Display order Monday..Sunday; values follow JS/Postgres (0 = Sunday). Labels come from the dictionary. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

/** Currencies offered in settings (all two-decimal in Stripe). */
export const CURRENCIES = ["USD", "EUR", "GBP", "AUD", "CAD", "SGD", "IDR"] as const;
