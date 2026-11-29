"use client";

import { useActionState } from "react";
import { keepValuesOnSubmit } from "@/components/keep-values";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { setDeposit, type DepositState } from "./actions";

export function DepositForm({
  businessId,
  percent,
  paymentsReady,
  t,
  common,
}: {
  businessId: string;
  percent: number;
  paymentsReady: boolean;
  t: Dictionary["services"];
  common: Dictionary["common"];
}) {
  const [state, action, pending] = useActionState<DepositState, FormData>(setDeposit, { error: null });
  return (
    <form action={action} onSubmit={keepValuesOnSubmit(action)} aria-label={t.depositTitle} className="flex flex-col gap-3">
      <input type="hidden" name="business_id" value={businessId} />
      <div className="flex items-end gap-3">
        <div className="w-40">
          <Field label={t.depositLabel} name="deposit_percent" type="number" min={0} max={100} step={1} defaultValue={percent} />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? common.saving : common.save}
        </Button>
        {state.saved && !state.error && (
          <span role="status" className="pb-2 text-sm text-green-700 dark:text-green-400">
            {common.saved}
          </span>
        )}
      </div>
      <p className="text-xs text-zinc-500">{t.depositHelp}</p>
      {!paymentsReady && <p className="text-xs text-amber-700 dark:text-amber-300">{t.depositNotReady}</p>}
      <FormError message={state.error} />
    </form>
  );
}
