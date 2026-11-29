import { Link } from "@/components/navigation-progress";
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
import { LanguageSwitcher } from "@/components/language-switcher";
import { fmt } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { DetailsForm } from "./details-form";
import { Loading } from "@/components/ui";

export const metadata = { title: "Book an appointment | SlotDesk" };

type Search = PageProps<"/book/[slug]">["searchParams"];
type Params = PageProps<"/book/[slug]">["params"];

export default function BookPage(props: PageProps<"/book/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-10">
      <Suspense fallback={<Loading />}>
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
  const [{ slug }, sp, { locale, t }] = await Promise.all([params, searchParams, getDictionary()]);
  const tb = t.book;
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
  const money = (cents: number) => formatPrice(cents, biz.currency, locale);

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
    <div lang={locale} className="flex flex-col gap-6">
      <header>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">{tb.eyebrow}</p>
          <LanguageSwitcher locale={locale} label={t.common.language} />
        </div>
        <h1 className="text-3xl font-semibold text-zinc-900 dark:text-zinc-50">{biz.name}</h1>
        <p className="mt-1 text-sm text-zinc-500">{fmt(tb.timesIn, { tz: biz.timezone })}</p>
      </header>

      <Step n={1} title={tb.step1}>
        {biz.services.length === 0 ? (
          <p className="text-sm text-zinc-500">{tb.noServices}</p>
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
                  {fmt(t.services.minutesShort, { n: s.duration_minutes })} · {money(s.price_cents)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Step>

      {service && (
        <Step n={2} title={tb.step2}>
          <div className="flex flex-wrap gap-2">
            <Link
              href={href({ service: service.id, staff: "any", date })}
              aria-current={staffChoice === "any" ? "true" : undefined}
              className={pill(staffChoice === "any")}
            >
              {tb.anyone}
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
        <Step n={3} title={tb.step3}>
          <div className="flex flex-wrap gap-2">
            {days.map((d) => (
              <Link
                key={d}
                href={href({ service: service.id, staff: staffChoice, date: d })}
                aria-current={d === date ? "true" : undefined}
                className={pill(d === date)}
              >
                {d === today ? tb.today : formatDay(d, locale)}
              </Link>
            ))}
          </div>
        </Step>
      )}

      {service && date && (
        <Step n={4} title={tb.step4}>
          {times.length === 0 ? (
            <p className="text-sm text-zinc-500">{fmt(tb.noTimes, { date: formatDay(date, locale) })}</p>
          ) : (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {times.map((slotTime) => (
                <Link
                  key={slotTime}
                  href={href({ service: service.id, staff: staffChoice, date, time: slotTime })}
                  aria-current={slotTime === chosenTime ? "true" : undefined}
                  className={`${pill(slotTime === chosenTime)} text-center`}
                >
                  {formatTime(slotTime, biz.timezone, locale)}
                </Link>
              ))}
            </div>
          )}
        </Step>
      )}

      {service && date && chosenTime && (
        <Step n={5} title={tb.step5}>
          <p className="rounded-md bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
            <strong>
              {fmt(tb.summary, {
                service: service.name,
                staff: staffChoice === "any" ? tb.anyoneLower : staffName(staffChoice),
              })}
            </strong>{" "}
            · {formatDateTime(chosenTime, biz.timezone, locale)} · {money(service.price_cents)}
          </p>
          {biz.deposit_percent > 0 && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400" data-testid="deposit-note">
              {fmt(tb.depositNote, {
                percent: biz.deposit_percent,
                amount: money(depositFor(service.price_cents, biz.deposit_percent)),
              })}
            </p>
          )}
          <DetailsForm
            slug={slug}
            service={service.id}
            staff={staffChoice}
            time={chosenTime}
            payNow={biz.deposit_percent > 0}
            t={tb}
            locale={locale}
            backHref={href({ service: service.id, staff: staffChoice, date })}
          />
        </Step>
      )}
    </div>
  );
}
