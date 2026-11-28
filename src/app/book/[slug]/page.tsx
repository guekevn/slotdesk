import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  BOOKING_DAYS_AHEAD,
  depositFor,
  formatDateTime,
  formatDay,
  formatTime,
  isDate,
  isUuid,
  localDate,
  type PublicBusiness,
} from "@/lib/booking";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { DetailsForm } from "./details-form";

export const metadata = { title: "Book an appointment | SlotDesk" };

type Search = PageProps<"/book/[slug]">["searchParams"];
type Params = PageProps<"/book/[slug]">["params"];

export default function BookPage(props: PageProps<"/book/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-10">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Booking params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

const pill = (active: boolean) =>
  `rounded-md border px-3 py-2 text-sm ${
    active
      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-50 dark:bg-zinc-50 dark:text-zinc-900"
      : "border-zinc-300 hover:border-zinc-900 dark:border-zinc-700 dark:hover:border-zinc-50"
  }`;

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
        {n}. {title}
      </h2>
      {children}
    </section>
  );
}

async function Booking({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { slug } = await params;
  const sp = await searchParams;
  const supabase = await createClient();

  const { data } = await supabase.rpc("get_public_business", { p_slug: slug });
  const biz = data as PublicBusiness | null;
  if (!biz) notFound();

  const service = biz.services.find((s) => s.id === sp.service);
  const staffChoice = isUuid(sp.staff) && service?.staff_ids.includes(sp.staff) ? sp.staff : "any";
  const today = localDate(biz.timezone);
  const days = Array.from({ length: BOOKING_DAYS_AHEAD }, (_, i) => localDate(biz.timezone, i));
  const date = isDate(sp.date) && days.includes(sp.date) ? sp.date : undefined;
  const time = typeof sp.time === "string" ? sp.time : undefined;

  const href = (next: { service?: string; staff?: string; date?: string; time?: string }) => {
    const q = new URLSearchParams();
    Object.entries(next).forEach(([k, v]) => v && q.set(k, v));
    return `/book/${slug}?${q.toString()}`;
  };

  const staffName = (id: string) => biz.staff.find((s) => s.id === id)?.name ?? "Team member";

  let slots: { staff_id: string; starts_at: string }[] = [];
  if (service && date) {
    const { data: rows } = await supabase.rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: service.id,
      p_date: date,
      p_staff_id: staffChoice === "any" ? null : staffChoice,
    });
    slots = rows ?? [];
  }
  // With "anyone", show each start time once.
  const times = [...new Set(slots.map((s) => new Date(s.starts_at).toISOString()))];
  const chosenTime = time && times.includes(time) ? time : undefined;

  return (
    <>
      <header>
        <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">Book online</p>
        <h1 className="text-3xl font-semibold text-zinc-900 dark:text-zinc-50">{biz.name}</h1>
        <p className="mt-1 text-sm text-zinc-500">Times shown in {biz.timezone}</p>
      </header>

      <Step n={1} title="Choose a service">
        {biz.services.length === 0 ? (
          <p className="text-sm text-zinc-500">This business has no services open for booking yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {biz.services.map((s) => (
              <Link
                key={s.id}
                href={href({ service: s.id })}
                aria-current={s.id === service?.id ? "true" : undefined}
                className={`${pill(s.id === service?.id)} flex justify-between`}
              >
                <span className="font-medium">{s.name}</span>
                <span>
                  {s.duration_minutes} min · {formatPrice(s.price_cents, biz.currency)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Step>

      {service && (
        <Step n={2} title="Choose who">
          <div className="flex flex-wrap gap-2">
            <Link
              href={href({ service: service.id, staff: "any", date })}
              aria-current={staffChoice === "any" ? "true" : undefined}
              className={pill(staffChoice === "any")}
            >
              Anyone available
            </Link>
            {service.staff_ids.map((id) => (
              <Link
                key={id}
                href={href({ service: service.id, staff: id, date })}
                aria-current={staffChoice === id ? "true" : undefined}
                className={pill(staffChoice === id)}
              >
                {staffName(id)}
              </Link>
            ))}
          </div>
        </Step>
      )}

      {service && (
        <Step n={3} title="Choose a day">
          <div className="flex flex-wrap gap-2">
            {days.map((d) => (
              <Link
                key={d}
                href={href({ service: service.id, staff: staffChoice, date: d })}
                aria-current={d === date ? "true" : undefined}
                className={pill(d === date)}
              >
                {d === today ? "Today" : formatDay(d)}
              </Link>
            ))}
          </div>
        </Step>
      )}

      {service && date && (
        <Step n={4} title="Choose a time">
          {times.length === 0 ? (
            <p className="text-sm text-zinc-500">No free times on {formatDay(date)}. Try another day.</p>
          ) : (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {times.map((t) => (
                <Link
                  key={t}
                  href={href({ service: service.id, staff: staffChoice, date, time: t })}
                  aria-current={t === chosenTime ? "true" : undefined}
                  className={`${pill(t === chosenTime)} text-center`}
                >
                  {formatTime(t, biz.timezone)}
                </Link>
              ))}
            </div>
          )}
        </Step>
      )}

      {service && date && chosenTime && (
        <Step n={5} title="Your details">
          <p className="rounded-md bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
            <strong>{service.name}</strong> with {staffChoice === "any" ? "anyone available" : staffName(staffChoice)} ·{" "}
            {formatDateTime(chosenTime, biz.timezone)} · {formatPrice(service.price_cents, biz.currency)}
          </p>
          {biz.deposit_percent > 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400" data-testid="deposit-note">
              A {biz.deposit_percent}% deposit of{" "}
              <strong>{formatPrice(depositFor(service.price_cents, biz.deposit_percent), biz.currency)}</strong> is paid
              online now (Stripe test mode). Free cancellation up to 24 hours before.
            </p>
          )}
          <DetailsForm
            slug={slug}
            service={service.id}
            staff={staffChoice}
            time={chosenTime}
            payNow={biz.deposit_percent > 0}
            backHref={href({ service: service.id, staff: staffChoice, date })}
          />
        </Step>
      )}
    </>
  );
}
