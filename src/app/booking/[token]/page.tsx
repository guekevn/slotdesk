import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui";
import { formatDateTime, formatTime, isUuid, type BookingView } from "@/lib/booking";
import { formatPrice } from "@/lib/format";
import { paymentsConfigured, syncCheckoutSession } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import { cancelBooking, payDeposit } from "./actions";

export const metadata = { title: "Your booking | SlotDesk" };

export default function BookingPage(props: PageProps<"/booking/[token]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-6 py-16">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading booking…</p>}>
        <BookingDetails params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

const STATUS_TITLE: Record<BookingView["status"], string> = {
  pending_payment: "Almost done: pay the deposit",
  confirmed: "You're booked!",
  cancelled: "Booking cancelled",
  completed: "Thanks for visiting",
  no_show: "Missed appointment",
};

async function BookingDetails({
  params,
  searchParams,
}: {
  params: PageProps<"/booking/[token]">["params"];
  searchParams: PageProps<"/booking/[token]">["searchParams"];
}) {
  const { token } = await params;
  const sp = await searchParams;

  // Back from Stripe: confirm right away instead of waiting for the webhook.
  if (typeof sp.session_id === "string" && sp.session_id.startsWith("cs_") && paymentsConfigured()) {
    await syncCheckoutSession(sp.session_id);
  }

  const supabase = await createClient();
  const { data } = isUuid(token) ? await supabase.rpc("get_booking", { p_token: token }) : { data: null };
  const booking = data as BookingView | null;

  if (!booking) {
    return (
      <>
        <h1 className="text-2xl font-semibold">Booking not found</h1>
        <p className="text-zinc-600 dark:text-zinc-400">Check the link in your confirmation.</p>
      </>
    );
  }

  const money = (cents: number) => formatPrice(cents, booking.currency);
  const pending = booking.status === "pending_payment";

  return (
    <>
      <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">{booking.business_name}</p>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{STATUS_TITLE[booking.status]}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
        <dt className="text-zinc-500">Service</dt>
        <dd>{booking.service_name}</dd>
        <dt className="text-zinc-500">With</dt>
        <dd>{booking.staff_name}</dd>
        <dt className="text-zinc-500">When</dt>
        <dd data-testid="booking-when">
          {formatDateTime(booking.starts_at, booking.timezone)}–{formatTime(booking.ends_at, booking.timezone)}
        </dd>
        <dt className="text-zinc-500">Price</dt>
        <dd>{money(booking.price_cents)}</dd>
        {booking.deposit_cents > 0 && (
          <>
            <dt className="text-zinc-500">Deposit</dt>
            <dd data-testid="deposit">
              {money(booking.deposit_cents)}{" "}
              {booking.refunded ? "· refunded" : booking.paid ? "· paid" : "· not paid yet"}
              {booking.paid && !booking.refunded && (
                <span className="block text-xs text-zinc-500">
                  Pay the remaining {money(booking.price_cents - booking.deposit_cents)} at your visit.
                </span>
              )}
            </dd>
          </>
        )}
        <dt className="text-zinc-500">Name</dt>
        <dd>{booking.customer_name}</dd>
      </dl>

      {pending && (
        <div className="flex flex-col gap-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p>
            We are holding this time for you until{" "}
            <strong>{booking.hold_expires_at ? formatTime(booking.hold_expires_at, booking.timezone) : "soon"}</strong>.
            It is confirmed once the deposit is paid.
          </p>
          {sp.pay_error && <p role="alert">The payment page could not be opened. Please try again.</p>}
          <form action={payDeposit}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit">Pay {money(booking.deposit_cents)} deposit</Button>
          </form>
        </div>
      )}

      <p className="text-xs text-zinc-500">Keep this page&apos;s link: you can use it to cancel.</p>
      {booking.can_cancel && (
        <form action={cancelBooking} className="flex flex-col gap-1">
          <input type="hidden" name="token" value={token} />
          {booking.paid && !booking.refunded && (
            <p className="text-xs text-zinc-500" data-testid="refund-rule">
              {booking.refund_if_cancelled
                ? "Cancel now and your deposit is refunded in full."
                : "Less than 24 hours to go: the deposit is not refunded if you cancel."}
            </p>
          )}
          <button className="self-start text-sm font-medium text-red-600 underline">Cancel booking</button>
        </form>
      )}
      <Link href={`/book/${booking.business_slug}`} className="text-sm underline">
        Book another appointment
      </Link>
    </>
  );
}
