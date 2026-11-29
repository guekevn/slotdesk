import { addDays, localDate } from "./booking";

export type StatRow = { starts_at: string; status: string; price_cents: number };

export type DashboardStats = {
  todayCount: number;
  next7Count: number;
  revenue30Cents: number;
  completed30: number;
  noShow30: number;
  /** null when nobody was completed or missed yet */
  noShowRate: number | null;
  /** Completed revenue per local day, oldest first, `days` entries ending today. */
  daily: { date: string; cents: number; count: number }[];
};

/** Pure: everything the overview shows, from a list of bookings. */
export function computeStats(rows: StatRow[], timeZone: string, now = Date.now(), days = 30): DashboardStats {
  const today = localDate(timeZone, 0, now);
  const firstDay = addDays(today, -(days - 1));
  const lastUpcoming = addDays(today, 7);
  const dayOf = (iso: string) => localDate(timeZone, 0, new Date(iso).getTime());

  const daily = Array.from({ length: days }, (_, i) => ({ date: addDays(firstDay, i), cents: 0, count: 0 }));
  const byDate = new Map(daily.map((d) => [d.date, d]));

  let todayCount = 0;
  let next7Count = 0;
  let completed30 = 0;
  let noShow30 = 0;

  for (const r of rows) {
    const day = dayOf(r.starts_at);
    const active = r.status === "confirmed" || r.status === "completed";
    if (day === today && active) todayCount++;
    if (r.status === "confirmed" && new Date(r.starts_at).getTime() > now && day <= lastUpcoming) next7Count++;
    if (day >= firstDay && day <= today) {
      if (r.status === "completed") {
        completed30++;
        const bucket = byDate.get(day);
        if (bucket) {
          bucket.cents += r.price_cents;
          bucket.count++;
        }
      }
      if (r.status === "no_show") noShow30++;
    }
  }

  const finished = completed30 + noShow30;
  return {
    todayCount,
    next7Count,
    revenue30Cents: daily.reduce((sum, d) => sum + d.cents, 0),
    completed30,
    noShow30,
    noShowRate: finished === 0 ? null : noShow30 / finished,
    daily,
  };
}

export type RevenueSummary = {
  from: string;
  to: string;
  /** Sum of completed bookings only, like the dashboard's revenue tile. */
  completedRevenueCents: number;
  /** Bookings per status, by local start day in the range. */
  counts: Record<string, number>;
  /** One entry per local day from `from` to `to`. */
  daily: { date: string; completedCents: number; completed: number; total: number }[];
};

/** Pure: revenue and booking counts for local days `from`..`to` (inclusive, YYYY-MM-DD). */
export function summarizeRevenue(rows: StatRow[], timeZone: string, from: string, to: string): RevenueSummary {
  const daily: RevenueSummary["daily"] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) daily.push({ date: d, completedCents: 0, completed: 0, total: 0 });
  const byDate = new Map(daily.map((d) => [d.date, d]));
  const counts: Record<string, number> = {};

  for (const r of rows) {
    const bucket = byDate.get(localDate(timeZone, 0, new Date(r.starts_at).getTime()));
    if (!bucket) continue;
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    bucket.total++;
    if (r.status === "completed") {
      bucket.completed++;
      bucket.completedCents += r.price_cents;
    }
  }
  return {
    from,
    to,
    completedRevenueCents: daily.reduce((sum, d) => sum + d.completedCents, 0),
    counts,
    daily,
  };
}
