import Link from "next/link";
import { Suspense } from "react";
import { formatDateTime, formatTime, isUuid, type BookingView } from "@/lib/booking";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { cancelBooking } from "./actions";

export const metadata = { title: "Your booking | SlotDesk" };

export default function BookingPage(props: PageProps<"/booking/[token]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-6 py-16">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading booking…</p>}>
        <BookingDetails params={props.params} />
      </Suspense>
    </main>
  );
}

const STATUS_TITLE: Record<BookingView["status"], string> = {
  confirmed: "You're booked!",
  cancelled: "Booking cancelled",
  completed: "Thanks for visiting",
  no_show: "Missed appointment",
};

async function BookingDetails({ params }: { params: PageProps<"/booking/[token]">["params"] }) {
  const { token } = await params;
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
        <dd>{formatPrice(booking.price_cents, booking.currency)}</dd>
        <dt className="text-zinc-500">Name</dt>
        <dd>{booking.customer_name}</dd>
      </dl>
      <p className="text-xs text-zinc-500">Keep this page&apos;s link: you can use it to cancel.</p>
      {booking.can_cancel && (
        <form action={cancelBooking}>
          <input type="hidden" name="token" value={token} />
          <button className="text-sm font-medium text-red-600 underline">Cancel booking</button>
        </form>
      )}
      <Link href={`/book/${booking.business_slug}`} className="text-sm underline">
        Book another appointment
      </Link>
    </>
  );
}
