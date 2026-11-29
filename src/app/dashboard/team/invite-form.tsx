"use client";

import { useActionState, useEffect, useRef } from "react";
import { keepValuesOnSubmit } from "@/components/keep-values";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { inviteStaff, type InviteState } from "./actions";

export function InviteForm({ businessId, t }: { businessId: string; t: Dictionary["team"] }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteStaff, { error: null });
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && !state.error) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} action={action} onSubmit={keepValuesOnSubmit(action)} className="flex flex-col gap-3">
      <input type="hidden" name="business_id" value={businessId} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field label={t.inviteEmail} name="email" type="email" required />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? t.inviting : t.inviteButton}
        </Button>
      </div>
      <FormError message={state.error} />
    </form>
  );
}
