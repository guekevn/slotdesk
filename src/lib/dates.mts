// Time zone aware date helpers. No imports on purpose: the MCP server (mcp/) runs this
// file directly with Node, outside the Next.js build (hence .mts: Node loads it as ESM).

/** YYYY-MM-DD in the given time zone, `days` after today. */
export function localDate(timeZone: string, days = 0, now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(now + days * 86_400_000));
}

export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Local wall-clock time minus UTC, in ms, for `timeZone` at instant `t`. */
function tzOffset(t: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(t))
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - t;
}

/** The UTC instant of local midnight at the start of `date` (YYYY-MM-DD) in `timeZone`. */
export function startOfLocalDay(date: string, timeZone: string) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  return new Date(guess - tzOffset(guess - tzOffset(guess, timeZone), timeZone));
}

/** YYYY-MM-DD plus `days` calendar days. */
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
