import { minutesToTime, timeToMinutes, WEEKDAYS } from "./format";

export type HoursRow = { weekday: number; start_minute: number; end_minute: number };
export const RANGES_PER_DAY = 2;

export const fieldName = (weekday: number, index: number, edge: "start" | "end") =>
  `d${weekday}_${index}_${edge}`;

const dayLabel = (weekday: number) => WEEKDAYS.find((d) => d.value === weekday)?.label ?? `Day ${weekday}`;

/** Reads the weekly hours form. Empty pairs mean "not working". */
export function parseWeek(formData: FormData): { hours: HoursRow[] } | { error: string } {
  const hours: HoursRow[] = [];

  for (const { value: weekday } of WEEKDAYS) {
    const day: HoursRow[] = [];
    for (let i = 0; i < RANGES_PER_DAY; i++) {
      const startText = String(formData.get(fieldName(weekday, i, "start")) ?? "");
      const endText = String(formData.get(fieldName(weekday, i, "end")) ?? "");
      if (!startText && !endText) continue;
      if (!startText || !endText) return { error: `${dayLabel(weekday)}: fill in both start and end.` };

      const start = timeToMinutes(startText);
      const end = timeToMinutes(endText);
      if (start === null || end === null) return { error: `${dayLabel(weekday)}: invalid time.` };
      if (end <= start) return { error: `${dayLabel(weekday)}: end must be after start.` };
      day.push({ weekday, start_minute: start, end_minute: end });
    }

    day.sort((a, b) => a.start_minute - b.start_minute);
    for (let i = 1; i < day.length; i++) {
      if (day[i].start_minute < day[i - 1].end_minute) {
        return { error: `${dayLabel(weekday)}: time ranges overlap.` };
      }
    }
    hours.push(...day);
  }
  return { hours };
}

/** Rows from the database -> form default values. */
export function toFormValues(rows: HoursRow[]) {
  const values: Record<string, string> = {};
  for (const { value: weekday } of WEEKDAYS) {
    rows
      .filter((r) => r.weekday === weekday)
      .sort((a, b) => a.start_minute - b.start_minute)
      .slice(0, RANGES_PER_DAY)
      .forEach((r, i) => {
        values[fieldName(weekday, i, "start")] = minutesToTime(r.start_minute);
        values[fieldName(weekday, i, "end")] = minutesToTime(r.end_minute);
      });
  }
  return values;
}
