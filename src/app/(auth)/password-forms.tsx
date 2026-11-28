"use client";

import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { requestReset, setNewPassword, type PasswordState } from "./password-actions";

export function ForgotForm({ t }: { t: Dictionary["auth"] }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(requestReset, { error: null });
  if (state.sent) {
    return (
      <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-800 dark:bg-green-950 dark:text-green-300">
        {t.forgotSent}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label={t.email} name="email" type="email" autoComplete="email" required />
      <FormError message={state.error} />
      <Button type="submit" disabled={pending}>
        {pending ? t.wait : t.forgotSend}
      </Button>
    </form>
  );
}

export function ResetForm({ t }: { t: Dictionary["auth"] }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(setNewPassword, { error: null });
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label={t.newPassword} name="password" type="password" autoComplete="new-password" minLength={8} required />
      <FormError message={state.error} />
      <Button type="submit" disabled={pending}>
        {pending ? t.wait : t.resetSave}
      </Button>
    </form>
  );
}
