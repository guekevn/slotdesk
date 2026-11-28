"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Turnstile } from "@/components/turnstile";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { createBooking, type BookState } from "./actions";

export function DetailsForm({
  slug,
  service,
  staff,
  time,
  payNow = false,
  backHref,
  t,
  locale,
}: {
  slug: string;
  service: string;
  staff: string;
  time: string;
  payNow?: boolean;
  backHref: string;
  t: Dictionary["book"];
  locale: string;
}) {
  const [state, action, pending] = useActionState<BookState, FormData>(createBooking, { error: null });

  return (
    <form action={action} aria-label={t.step5} className="flex flex-col gap-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="service" value={service} />
      <input type="hidden" name="staff" value={staff} />
      <input type="hidden" name="time" value={time} />
      <Field label={t.name} name="name" autoComplete="name" required />
      <Field label={t.email} name="email" type="email" autoComplete="email" required />
      <Field label={t.phone} name="phone" type="tel" autoComplete="tel" />
      <Turnstile language={locale} />
      <FormError message={state.error} />
      {state.taken ? (
        <Link href={backHref} className="text-sm font-medium underline">
          {t.another}
        </Link>
      ) : (
        <Button type="submit" disabled={pending}>
          {pending ? t.booking : payNow ? t.confirmPay : t.confirm}
        </Button>
      )}
    </form>
  );
}
