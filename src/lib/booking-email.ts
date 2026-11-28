// "Your booking is confirmed" email with the link to view or cancel. Server-only.
import { dictionaryFor, fmt, isLocale } from "@/i18n";
import { formatDateTime, formatTime } from "./booking";
import { emailConfigured, escapeHtml, sendEmail } from "./email";
import { formatPrice } from "./format";
import { createAdminClient } from "./supabase/admin";

/** Public base URL for links in emails (no request is available in webhooks). */
export function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

type Row = {
  id: string;
  manage_token: string;
  status: string;
  locale: string;
  customer_name: string;
  customer_email: string;
  starts_at: string;
  ends_at: string;
  price_cents: number;
  deposit_cents: number;
  paid_at: string | null;
  staff_id: string;
  businesses: { name: string; timezone: string; currency: string } | null;
  services: { name: string } | null;
};

export async function sendBookingConfirmation(bookingId: string) {
  if (!emailConfigured()) return false;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("bookings")
    .select(
      "id, manage_token, status, locale, customer_name, customer_email, starts_at, ends_at, price_cents, deposit_cents, paid_at, staff_id, businesses ( name, timezone, currency ), services ( name )",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (error) {
    // The booking itself succeeded; a missing email must not break it, but must be visible.
    console.error("booking email: could not read booking", bookingId, error.message);
    return false;
  }
  const b = data as unknown as Row | null;
  if (!b || b.status !== "confirmed" || !b.businesses) return false;

  const { data: staff } = await admin.from("profiles").select("full_name").eq("id", b.staff_id).maybeSingle();
  const locale = isLocale(b.locale) ? b.locale : "en";
  const t = dictionaryFor(locale).email;
  const biz = b.businesses;
  const money = (cents: number) => formatPrice(cents, biz.currency, locale);
  const when = `${formatDateTime(b.starts_at, biz.timezone, locale)}–${formatTime(b.ends_at, biz.timezone, locale)}`;
  const link = `${siteUrl()}/booking/${b.manage_token}`;
  const service = b.services?.name ?? "";

  const rows: [string, string][] = [
    [t.service, service],
    [t.with, staff?.full_name ?? "Team member"],
    [t.when, `${when} (${biz.timezone})`],
    [t.price, money(b.price_cents)],
  ];
  if (b.deposit_cents > 0 && b.paid_at) rows.push([t.deposit, money(b.deposit_cents)]);

  const subject = fmt(t.subject, { service, business: biz.name });
  const greeting = fmt(t.greeting, { name: b.customer_name });
  const text = [greeting, "", t.body, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `${t.manage}: ${link}`, "", t.footer].join(
    "\n",
  );
  const html = `<!doctype html><html lang="${locale}"><body style="font-family:system-ui,sans-serif;color:#18181b;max-width:520px;margin:0 auto;padding:24px">
<p style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#71717a">${escapeHtml(biz.name)}</p>
<h1 style="font-size:20px">${escapeHtml(t.heading)}</h1>
<p>${escapeHtml(greeting)}</p><p>${escapeHtml(t.body)}</p>
<table style="border-collapse:collapse;font-size:14px">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#71717a">${escapeHtml(k)}</td><td style="padding:4px 0">${escapeHtml(v)}</td></tr>`,
    )
    .join("")}</table>
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#18181b;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${escapeHtml(t.manage)}</a></p>
<p style="font-size:12px;color:#71717a">${escapeHtml(t.footer)}</p></body></html>`;

  // One confirmation per booking, even if the webhook and the success page both call this.
  return sendEmail({ to: b.customer_email, subject, html, text, idempotencyKey: `booking-confirmed-${b.id}` });
}
