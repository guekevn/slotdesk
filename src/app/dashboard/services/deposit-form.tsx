"use client";

import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import { setDeposit, type DepositState } from "./actions";

export function DepositForm({
  businessId,
  percent,
  paymentsReady,
}: {
  businessId: string;
  percent: number;
  paymentsReady: boolean;
}) {
  const [state, action, pending] = useActionState<DepositState, FormData>(setDeposit, { error: null });
  return (
    <form action={action} aria-label="Deposit" className="flex flex-col gap-3">
      <input type="hidden" name="business_id" value={businessId} />
      <div className="flex items-end gap-3">
        <div className="w-40">
          <Field label="Deposit (%)" name="deposit_percent" type="number" min={0} max={100} step={1} defaultValue={percent} />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        {state.saved && !state.error && (
          <span role="status" className="pb-2 text-sm text-green-700 dark:text-green-400">
            Saved
          </span>
        )}
      </div>
      <p className="text-xs text-zinc-500">
        0 = no deposit. Customers pay the deposit by card when booking (Stripe test mode). Cancelling 24 hours or more
        ahead refunds it; you cancelling always refunds it.
      </p>
      {!paymentsReady && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Payments are not configured on this server yet, so bookings with a deposit will be refused.
        </p>
      )}
      <FormError message={state.error} />
    </form>
  );
}
