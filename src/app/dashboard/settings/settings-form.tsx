"use client";

import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { saveSettings, type SettingsState } from "./actions";

const select =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-base font-normal text-zinc-900 disabled:bg-zinc-50 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

export function SettingsForm({
  businessId,
  name,
  timezone,
  currency,
  timezones,
  currencies,
  editable,
  t,
  common,
}: {
  businessId: string;
  name: string;
  timezone: string;
  currency: string;
  timezones: string[];
  currencies: readonly string[];
  editable: boolean;
  t: Dictionary["settings"];
  common: Dictionary["common"];
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettings, { error: null });

  return (
    <form action={action} aria-label={t.title} className="flex flex-col gap-4">
      <input type="hidden" name="business_id" value={businessId} />
      <Field label={t.name} name="name" defaultValue={name} disabled={!editable} required />
      <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
        {t.timezone}
        <select name="timezone" defaultValue={timezone} disabled={!editable} className={select}>
          {timezones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replaceAll("_", " ")}
            </option>
          ))}
        </select>
        <span className="text-xs font-normal text-zinc-500">{t.timezoneHelp}</span>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
        {t.currency}
        <select name="currency" defaultValue={currency} disabled={!editable} className={`${select} w-40`}>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <span className="text-xs font-normal text-zinc-500">{t.currencyHelp}</span>
      </label>
      {editable && (
        <>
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
