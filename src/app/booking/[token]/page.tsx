import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Button } from "@/components/ui";
import { formatDateTime, formatTime, isUuid, type BookingView } from "@/lib/booking";
import { LanguageSwitcher } from "@/components/language-switcher";
import { fmt } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { formatPrice } from "@/lib/format";
import { paymentsConfigured, syncCheckoutSession } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import { cancelBooking, payDeposit } from "./actions";

export const metadata = { title: "Your booking | SlotDesk" };

export default function BookingPage(props: PageProps<"/booking/[token]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-6 py-16">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <BookingDetails params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}


async function BookingDetails({
  params,
  searchParams,
}: {
  params: PageProps<"/booking/[token]">["params"];
  searchParams: PageProps<"/booking/[token]">["searchParams"];
}) {
  const [{ token }, sp, { locale, t }] = await Promise.all([params, searchParams, getDictionary()]);
  // Request time only: the Stripe call below reads the clock before createClient() would.
  await connection();
  const tb = t.booking;

  // Back from Stripe: confirm right away instead of waiting for the webhook.
  if (typeof sp.session_id === "string" && sp.session_id.startsWith("cs_") && paymentsConfigured()) {
    await syncCheckoutSession(sp.session_id);
  }

  const supabase = await createClient();
  const { data } = isUuid(token) ? await supabase.rpc("get_booking", { p_token: token }) : { data: null };
  const booking = data as BookingView | null;

  if (!booking) {
    return (
      <div lang={locale} className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">{tb.notFound}</h1>
        <p className="text-zinc-600 dark:text-zinc-400">{tb.notFoundBody}</p>
      </div>
    );
  }

  const money = (cents: number) => formatPrice(cents, booking.currency, locale);
  const pending = booking.status === "pending_payment";

  return (
    <div lang={locale} className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">{booking.business_name}</p>
        <LanguageSwitcher locale={locale} label={t.common.language} />
      </div>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{tb.title[booking.status]}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
        <dt className="text-zinc-500">{tb.service}</dt>
        <dd>{booking.service_name}</dd>
        <dt className="text-zinc-500">{tb.with}</dt>
        <dd>{booking.staff_name}</dd>
        <dt className="text-zinc-500">{tb.when}</dt>
        <dd data-testid="booking-when">
          {formatDateTime(booking.starts_at, booking.timezone, locale)}–{formatTime(booking.ends_at, booking.timezone, locale)}
        </dd>
        <dt className="text-zinc-500">{tb.price}</dt>
        <dd>{money(booking.price_cents)}</dd>
        {booking.deposit_cents > 0 && (
          <>
            <dt className="text-zinc-500">{tb.deposit}</dt>
            <dd data-testid="deposit">
              {money(booking.deposit_cents)}{" "}
              · {booking.refunded ? tb.refunded : booking.paid ? tb.paid : tb.notPaid}
              {booking.paid && !booking.refunded && (
                <span className="block text-xs text-zinc-500">
                  {fmt(tb.remaining, { amount: money(booking.price_cents - booking.deposit_cents) })}
                </span>
              )}
            </dd>
          </>
        )}
        <dt className="text-zinc-500">{tb.name}</dt>
        <dd>{booking.customer_name}</dd>
      </dl>

      {pending && (
        <div className="flex flex-col gap-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p>
            {fmt(tb.holding, {
              time: booking.hold_expires_at ? formatTime(booking.hold_expires_at, booking.timezone, locale) : tb.soon,
            })}
          </p>
          {sp.pay_error && <p role="alert">{tb.payError}</p>}
          <form action={payDeposit}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit">{fmt(tb.pay, { amount: money(booking.deposit_cents) })}</Button>
          </form>
        </div>
      )}

      <p className="text-xs text-zinc-500">{tb.keepLink}</p>
      {booking.can_cancel && (
        <form action={cancelBooking} className="flex flex-col gap-1">
          <input type="hidden" name="token" value={token} />
          {booking.paid && !booking.refunded && (
            <p className="text-xs text-zinc-500" data-testid="refund-rule">
              {booking.refund_if_cancelled ? tb.refundYes : tb.refundNo}
            </p>
          )}
          <button className="self-start text-sm font-medium text-red-600 underline">{tb.cancel}</button>
        </form>
      )}
      <Link href={`/book/${booking.business_slug}`} className="text-sm underline">
        {tb.another}
      </Link>
    </div>
  );
}
