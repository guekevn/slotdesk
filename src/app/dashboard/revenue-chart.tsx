"use client";

import { useEffect, useRef, useState } from "react";
import { formatDay } from "@/lib/booking";
import { fmt, INTL_LOCALE, type Locale } from "@/i18n";
import { formatPrice } from "@/lib/format";

type ChartText = {
  title: string;
  table: string;
  colDay: string;
  colCompleted: string;
  colRevenue: string;
  completed: string;
};

type Point = { date: string; cents: number; count: number };

// Height is fixed; width follows the container so text keeps its real size.
const H = 200;
const M = { top: 12, right: 8, bottom: 24, left: 52 };
const PLOT_H = H - M.top - M.bottom;
const MAX_BAR = 24;
const RADIUS = 4;

/** A round axis maximum and 4 equal steps (1, 2, 2.5 or 5 × 10^n). */
function niceScale(max: number) {
  if (max <= 0) return { top: 4000, step: 1000 };
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw)!;
  return { top: step * 4, step };
}

/** Column with a rounded top and a square base. */
function barPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(RADIUS, h, w / 2);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

export function RevenueChart({
  points,
  currency,
  locale,
  t,
}: {
  points: Point[];
  currency: string;
  locale: Locale;
  t: ChartText;
}) {
  const [active, setActive] = useState<number | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setW(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const PLOT_W = W - M.left - M.right;
  // Label every 7th day plus both ends, but skip a label that would crowd the last one.
  const labelEvery = W < 480 ? 10 : 7;
  const showLabelAt = (i: number) =>
    i === 0 || i === points.length - 1 || (i % labelEvery === 0 && points.length - 1 - i >= labelEvery / 2);
  const { top, step } = niceScale(Math.max(...points.map((p) => p.cents)));
  const slot = PLOT_W / points.length;
  const barW = Math.min(MAX_BAR, slot - 2);
  const y = (cents: number) => M.top + PLOT_H - (cents / top) * PLOT_H;
  const money = (cents: number) => formatPrice(cents, currency, locale);
  const day = (date: string) => formatDay(date, locale);
  const tick = (cents: number) =>
    new Intl.NumberFormat(INTL_LOCALE[locale], {
      style: "currency",
      currency,
      notation: cents >= 1_000_000 ? "compact" : "standard",
      maximumFractionDigits: 0,
    }).format(cents / 100);

  const current = active === null ? null : points[active];

  return (
    <div className="flex flex-col gap-3">
      <div className="relative" ref={wrapper}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          className="block"
          role="group"
          aria-label={t.title}
        >
          {/* Gridlines and y-axis ticks */}
          {[0, 1, 2, 3, 4].map((i) => {
            const v = step * i;
            return (
              <g key={i}>
                <line
                  x1={M.left}
                  x2={W - M.right}
                  y1={y(v)}
                  y2={y(v)}
                  className="stroke-zinc-200 dark:stroke-zinc-800"
                  strokeWidth={1}
                />
                <text
                  x={M.left - 8}
                  y={y(v)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-zinc-500 text-[11px] tabular-nums"
                >
                  {tick(v)}
                </text>
              </g>
            );
          })}

          {points.map((p, i) => {
            const x = M.left + i * slot + (slot - barW) / 2;
            const h = (p.cents / top) * PLOT_H;
            const showLabel = showLabelAt(i);
            return (
              <g key={p.date}>
                {p.cents > 0 && (
                  <path
                    d={barPath(x, y(p.cents), barW, h)}
                    className={`fill-[#257de0] dark:fill-[#338ced] ${active !== null && active !== i ? "opacity-50" : ""}`}
                  />
                )}
                {showLabel && (
                  <text
                    x={i === 0 ? M.left : i === points.length - 1 ? W - M.right : M.left + i * slot + slot / 2}
                    y={H - 6}
                    textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}
                    className="fill-zinc-500 text-[11px]"
                  >
                    {day(p.date).replace(/^[^,\s]+,?\s/, "")}
                  </text>
                )}
                {/* Hit target: the whole column, bigger than the bar, keyboard-focusable */}
                <rect
                  x={M.left + i * slot}
                  y={M.top}
                  width={slot}
                  height={PLOT_H}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${day(p.date)}: ${money(p.cents)}, ${fmt(t.completed, { n: p.count })}`}
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="outline-none focus-visible:stroke-zinc-900 dark:focus-visible:stroke-zinc-50"
                />
              </g>
            );
          })}
        </svg>

        {current && active !== null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
            style={{ left: `${((M.left + (active + 0.5) * slot) / W) * 100}%` }}
          >
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{money(current.cents)}</p>
            <p className="text-zinc-500">
              {day(current.date)} · {fmt(t.completed, { n: current.count })}
            </p>
          </div>
        )}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 underline dark:text-zinc-400">{t.table}</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1 font-medium">{t.colDay}</th>
              <th className="py-1 font-medium">{t.colCompleted}</th>
              <th className="py-1 text-right font-medium">{t.colRevenue}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date} className="border-t border-zinc-100 dark:border-zinc-900">
                <td className="py-1">{day(p.date)}</td>
                <td className="py-1">{p.count}</td>
                <td className="py-1 text-right">{money(p.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
