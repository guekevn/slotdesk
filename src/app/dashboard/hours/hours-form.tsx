"use client";

import { useActionState } from "react";
import { keepValuesOnSubmit } from "@/components/keep-values";
import { Button, FormError } from "@/components/ui";
import { fmt, type Dictionary } from "@/i18n";
import { WEEKDAYS } from "@/lib/format";
import { fieldName, RANGES_PER_DAY } from "@/lib/hours";
import { saveHours, type HoursFormState } from "./actions";

const timeInput =
  "w-[7.25rem] rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm disabled:bg-zinc-50 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900";

export function HoursForm({
  businessId,
  userId,
  name,
  editable,
  values,
  t,
  weekdays,
  common,
}: {
  businessId: string;
  userId: string;
  name: string;
  editable: boolean;
  values: Record<string, string>;
  t: Dictionary["hours"];
  weekdays: string[];
  common: Dictionary["common"];
}) {
  const [state, action, pending] = useActionState<HoursFormState, FormData>(saveHours, { error: null });

  return (
    <form action={action} onSubmit={keepValuesOnSubmit(action)} aria-label={fmt(t.formLabel, { name })} className="flex flex-col gap-3">
      <input type="hidden" name="business_id" value={businessId} />
      <input type="hidden" name="user_id" value={userId} />
      <div className="flex flex-col gap-3 text-sm sm:gap-1">
        {WEEKDAYS.map((weekday) => (
          <fieldset key={weekday} className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:items-center">
            <legend className="sr-only">{weekdays[weekday]}</legend>
            <span aria-hidden className="font-medium text-zinc-700 dark:text-zinc-300">
              {weekdays[weekday]}
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {Array.from({ length: RANGES_PER_DAY }, (_, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <span className="px-1 text-zinc-400">{t.and}</span>}
                  <input
                    type="time"
                    step={300}
                    aria-label={fmt(t.rangeStart, { day: weekdays[weekday], n: i + 1 })}
                    name={fieldName(weekday, i, "start")}
                    defaultValue={values[fieldName(weekday, i, "start")]}
                    disabled={!editable}
                    className={timeInput}
                  />
                  <span className="text-zinc-400">–</span>
                  <input
                    type="time"
                    step={300}
                    aria-label={fmt(t.rangeEnd, { day: weekdays[weekday], n: i + 1 })}
                    name={fieldName(weekday, i, "end")}
                    defaultValue={values[fieldName(weekday, i, "end")]}
                    disabled={!editable}
                    className={timeInput}
                  />
                </span>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      {editable && (
        <>
          <p className="text-xs text-zinc-500">{t.help}</p>
          <FormError message={state.error} />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? common.saving : t.save}
            </Button>
            {state.saved && !state.error && (
              <span role="status" className="text-sm text-green-700 dark:text-green-400">
                {common.saved}
              </span>
            )}
          </div>
        </>
      )}
    </form>
  );
}
