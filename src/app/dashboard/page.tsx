import { Link } from "@/components/navigation-progress";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { addDays, formatDay, formatTime, isDate, localDate, requestTime, startOfLocalDay } from "@/lib/booking";
import { getMembers } from "@/lib/data";
import { fmt, type Dictionary } from "@/i18n";
import { formatPrice } from "@/lib/format";
import { computeStats } from "@/lib/stats";
import { createClient } from "@/lib/supabase/server";
import { RevenueChart } from "./revenue-chart";
import { DashboardFallback, DashboardShell, loadDashboard } from "./shell";
import { StatusButtons, type StatusAction } from "./status-buttons";

export const metadata = { title: "Bookings | SlotDesk" };

type Status = "pending_payment" | "confirmed" | "cancelled" | "completed" | "no_show";

// Status badges always carry a text label, never color alone.
const STATUS_STYLE: Record<Status, string> = {
  pending_payment: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  confirmed: "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100",
  completed: "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300",
  no_show: "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300",
  cancelled: "bg-zinc-50 text-zinc-500 line-through dark:bg-zinc-900",
};

/** Mirrors the rules in set_booking_status(); the database has the final say. */
function actionsFor(status: Status, started: boolean, a: Dictionary["bookings"]["actions"]): StatusAction[] {
  if (status === "pending_payment") return [{ status: "cancelled", label: a.cancel, danger: true }];
  if (status === "confirmed") {
    return [
      ...(started
        ? [
            { status: "completed", label: a.completed },
            { status: "no_show", label: a.no_show },
          ]
        : []),
      { status: "cancelled", label: a.cancel, danger: true },
    ];
  }
  if (status === "completed" || status === "no_show") return [{ status: "confirmed", label: a.undo }];
  if (status === "cancelled" && !started) return [{ status: "confirmed", label: a.restore }];
  return [];
}

export default function BookingsPage(props: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Bookings searchParams={props.searchParams} />
    </Suspense>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <p className="text-sm text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{value}</p>
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

async function Bookings({ searchParams }: { searchParams: PageProps<"/dashboard">["searchParams"] }) {
  const { user, businesses, current, isOwner, locale, t } = await loadDashboard(searchParams, "/dashboard");
  const tb = t.bookings;
  const money = (cents: number) => formatPrice(cents, current.currency, locale);
  const sp = await searchParams;
  const tz = current.timezone;
  const today = localDate(tz);
  const date = isDate(sp.date) ? sp.date : today;
  const mineOnly = sp.who === "me";

  const supabase = await createClient();
  const members = await getMembers(current.id);
  const nameOf = (id: string) => members.find((m) => m.userId === id)?.name ?? tb.formerStaff;

  let dayQuery = supabase
    .from("bookings")
    .select(
      "id, starts_at, ends_at, status, price_cents, deposit_cents, paid_at, refunded_at, hold_expires_at, customer_name, customer_email, customer_phone, staff_id, services ( name )",
    )
    .eq("business_id", current.id)
    .gte("starts_at", startOfLocalDay(date, tz).toISOString())
    .lt("starts_at", startOfLocalDay(addDays(date, 1), tz).toISOString())
    .order("starts_at");
  if (mineOnly) dayQuery = dayQuery.eq("staff_id", user.id);
  const { data: dayRows } = await dayQuery;

  const stats = isOwner
    ? computeStats(
        (
          await supabase
            .from("bookings")
            .select("starts_at, status, price_cents")
            .eq("business_id", current.id)
            .gte("starts_at", startOfLocalDay(addDays(today, -29), tz).toISOString())
            .lt("starts_at", startOfLocalDay(addDays(today, 8), tz).toISOString())
            .limit(5000)
        ).data ?? [],
        tz,
      )
    : null;

  const now = requestTime();
  const link = (next: { date?: string; who?: string }) => {
    const q = new URLSearchParams({ b: current.slug });
    const d = next.date ?? date;
    if (d !== today) q.set("date", d);
    const who = next.who ?? (mineOnly ? "me" : "all");
    if (who === "me") q.set("who", "me");
    return `/dashboard?${q.toString()}`;
  };
  const rows = dayRows ?? [];
  const activeCount = rows.filter((r) => r.status !== "cancelled").length;

  return (
    <DashboardShell current={current} businesses={businesses} email={user.email ?? ""} active="/dashboard" locale={locale} t={t}>
      {stats && (
        <section aria-label={tb.overview} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label={tb.today} value={String(stats.todayCount)} />
            <Tile label={tb.next7} value={String(stats.next7Count)} />
            <Tile
              label={tb.revenue30}
              value={money(stats.revenue30Cents)}
              hint={fmt(tb.completedCount, { n: stats.completed30 })}
            />
            <Tile
              label={tb.noShowRate}
              value={stats.noShowRate === null ? "–" : `${Math.round(stats.noShowRate * 100)}%`}
              hint={fmt(tb.missedCount, { n: stats.noShow30 })}
            />
          </div>
          <Card title={tb.chartTitle}>
            {stats.completed30 === 0 && (
              <p className="mb-2 text-sm text-zinc-500">{tb.chartEmpty}</p>
            )}
            <RevenueChart
              points={stats.daily}
              currency={current.currency}
              locale={locale}
              t={{
                title: tb.chartTitle,
                table: tb.chartTable,
                colDay: tb.colDay,
                colCompleted: tb.colCompleted,
                colRevenue: tb.colRevenue,
                completed: tb.tooltipCompleted,
              }}
            />
          </Card>
        </section>
      )}

      <section aria-label={tb.dayRegion} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link href={link({ date: addDays(date, -1) })} className="rounded-md border px-2 py-1 text-sm" aria-label={tb.prevDay}>
              ←
            </Link>
            <h2 className="min-w-40 text-center text-lg font-semibold text-zinc-900 dark:text-zinc-50" data-testid="day-title">
              {date === today ? fmt(tb.todayLabel, { date: formatDay(date, locale) }) : formatDay(date, locale)}
            </h2>
            <Link href={link({ date: addDays(date, 1) })} className="rounded-md border px-2 py-1 text-sm" aria-label={tb.nextDay}>
              →
            </Link>
            {date !== today && (
              <Link href={link({ date: today })} className="text-sm underline">
                {tb.todayLink}
              </Link>
            )}
          </div>
          <div className="flex gap-1 text-sm" role="group" aria-label={tb.whose}>
            <Link
              href={link({ who: "all" })}
              aria-current={!mineOnly ? "true" : undefined}
              className={`rounded-md px-2 py-1 ${!mineOnly ? "bg-zinc-900 text-white dark:bg-zinc-50 dark:text-zinc-900" : "underline"}`}
            >
              {tb.everyone}
            </Link>
            <Link
              href={link({ who: "me" })}
              aria-current={mineOnly ? "true" : undefined}
              className={`rounded-md px-2 py-1 ${mineOnly ? "bg-zinc-900 text-white dark:bg-zinc-50 dark:text-zinc-900" : "underline"}`}
            >
              {tb.onlyMine}
            </Link>
          </div>
        </div>

        <p className="text-sm text-zinc-500">
          {activeCount === 1 ? tb.countOne : fmt(tb.countMany, { n: activeCount })} ·{" "}
          {fmt(tb.timesIn, { tz })}
        </p>

        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
            {tb.empty}
          </p>
        ) : (
          <ul aria-label={tb.list} className="flex flex-col divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {rows.map((r) => {
              const holdExpired =
                r.status === "pending_payment" && r.hold_expires_at && new Date(r.hold_expires_at).getTime() <= now;
              const status = (holdExpired ? "cancelled" : r.status) as Status;
              const mayChange = isOwner || r.staff_id === user.id;
              const started = new Date(r.starts_at).getTime() <= now;
              const service = (r.services as unknown as { name: string } | null)?.name ?? "Service";
              return (
                <li key={r.id} aria-label={`${formatTime(r.starts_at, tz, locale)} ${r.customer_name}`} className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="flex gap-4">
                    <p className="w-24 shrink-0 font-medium tabular-nums text-zinc-900 dark:text-zinc-50">
                      {formatTime(r.starts_at, tz, locale)}–{formatTime(r.ends_at, tz, locale)}
                    </p>
                    <div>
                      <p className="font-medium text-zinc-900 dark:text-zinc-50">
                        {r.customer_name}{" "}
                        <span className={`ml-1 rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`} data-testid="status">
                          {tb.status[status]}
                        </span>
                      </p>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400">
                        {fmt(tb.with, { service, staff: nameOf(r.staff_id) })} · {money(r.price_cents)}
                        {r.deposit_cents > 0 && (
                          <span data-testid="deposit">
                            {" · "}
                            {fmt(tb.deposit, {
                              amount: money(r.deposit_cents),
                              state: r.refunded_at ? tb.depositRefunded : r.paid_at ? tb.depositPaid : tb.depositUnpaid,
                            })}
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-zinc-500">
                        <a href={`mailto:${r.customer_email}`} className="underline">
                          {r.customer_email}
                        </a>
                        {r.customer_phone && (
                          <>
                            {" · "}
                            <a href={`tel:${r.customer_phone}`} className="underline">
                              {r.customer_phone}
                            </a>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  {mayChange && <StatusButtons bookingId={r.id} actions={actionsFor(status, started, tb.actions)} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}
