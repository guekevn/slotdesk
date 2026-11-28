"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import { createBooking, type BookState } from "./actions";

export function DetailsForm({
  slug,
  service,
  staff,
  time,
  payNow = false,
  backHref,
}: {
  slug: string;
  service: string;
  staff: string;
  time: string;
  payNow?: boolean;
  backHref: string;
}) {
  const [state, action, pending] = useActionState<BookState, FormData>(createBooking, { error: null });

  return (
    <form action={action} aria-label="Your details" className="flex flex-col gap-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="service" value={service} />
      <input type="hidden" name="staff" value={staff} />
      <input type="hidden" name="time" value={time} />
      <Field label="Your name" name="name" autoComplete="name" required />
      <Field label="Email" name="email" type="email" autoComplete="email" required />
      <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" />
      <FormError message={state.error} />
      {state.taken ? (
        <Link href={backHref} className="text-sm font-medium underline">
          Choose another time
        </Link>
      ) : (
        <Button type="submit" disabled={pending}>
          {pending ? "Booking…" : payNow ? "Confirm and pay deposit" : "Confirm booking"}
        </Button>
      )}
    </form>
  );
}
