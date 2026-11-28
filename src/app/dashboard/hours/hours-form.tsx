"use client";

import { useActionState } from "react";
import { Button, FormError } from "@/components/ui";
import { WEEKDAYS } from "@/lib/format";
import { fieldName, RANGES_PER_DAY } from "@/lib/hours";
import { saveHours, type HoursFormState } from "./actions";

const timeInput =
  "w-28 rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm disabled:bg-zinc-50 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900";

export function HoursForm({
  businessId,
  userId,
  name,
  editable,
  values,
}: {
  businessId: string;
  userId: string;
  name: string;
  editable: boolean;
  values: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<HoursFormState, FormData>(saveHours, { error: null });

  return (
    <form action={action} aria-label={`Hours for ${name}`} className="flex flex-col gap-3">
      <input type="hidden" name="business_id" value={businessId} />
      <input type="hidden" name="user_id" value={userId} />
      <table className="text-sm">
        <thead className="sr-only">
          <tr>
            <th>Day</th>
            <th>Hours</th>
          </tr>
        </thead>
        <tbody>
          {WEEKDAYS.map((day) => (
            <tr key={day.value} className="align-middle">
              <th scope="row" className="w-28 py-1 pr-3 text-left font-medium text-zinc-700 dark:text-zinc-300">
                {day.label}
              </th>
              <td className="flex flex-wrap items-center gap-2 py-1">
                {Array.from({ length: RANGES_PER_DAY }, (_, i) => (
                  <span key={i} className="flex items-center gap-1">
                    {i > 0 && <span className="px-1 text-zinc-400">and</span>}
                    <input
                      type="time"
                      step={300}
                      aria-label={`${day.label} range ${i + 1} start`}
                      name={fieldName(day.value, i, "start")}
                      defaultValue={values[fieldName(day.value, i, "start")]}
                      disabled={!editable}
                      className={timeInput}
                    />
                    <span className="text-zinc-400">–</span>
                    <input
                      type="time"
                      step={300}
                      aria-label={`${day.label} range ${i + 1} end`}
                      name={fieldName(day.value, i, "end")}
                      defaultValue={values[fieldName(day.value, i, "end")]}
                      disabled={!editable}
                      className={timeInput}
                    />
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editable && (
        <>
          <p className="text-xs text-zinc-500">Leave a day empty for a day off. Use the second range for a break.</p>
          <FormError message={state.error} />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save hours"}
            </Button>
            {state.saved && !state.error && (
              <span role="status" className="text-sm text-green-700 dark:text-green-400">
                Saved
              </span>
            )}
          </div>
        </>
      )}
    </form>
  );
}
