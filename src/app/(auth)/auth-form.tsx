"use client";

import { Link } from "@/components/navigation-progress";
import { useActionState } from "react";
import { keepValuesOnSubmit } from "@/components/keep-values";
import { PasswordField } from "@/components/password-field";
import { EMAIL_MAX, NAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth-limits";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { authErrorText } from "./errors";
import { logIn, signUp, type FormState } from "./actions";

export function AuthForm({ mode, next, t }: { mode: "login" | "signup"; next?: string; t: Dictionary["auth"] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(mode === "login" ? logIn : signUp, {
    error: null,
  });
  const isSignup = mode === "signup";
  const otherHref = `${isSignup ? "/login" : "/signup"}${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    // The browser checks required fields, email format and lengths first and shows its own
    // popup; the server action checks the same again.
    <form action={action} onSubmit={keepValuesOnSubmit(action)} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      {isSignup && <Field label={t.yourName} name="full_name" autoComplete="name" maxLength={NAME_MAX} required />}
      <Field label={t.email} name="email" type="email" autoComplete="email" maxLength={EMAIL_MAX} required />
      <PasswordField
        label={t.password}
        toggleLabel={t.showPassword}
        name="password"
        autoComplete={isSignup ? "new-password" : "current-password"}
        minLength={PASSWORD_MIN}
        maxLength={PASSWORD_MAX}
        required
      />
      {!isSignup && (
        <Link href="/forgot-password" className="-mt-2 self-end text-sm underline">
          {t.forgotLink}
        </Link>
      )}
      <FormError message={authErrorText(t, state.error)} />
      <Button type="submit" disabled={pending}>
        {pending ? t.wait : isSignup ? t.createAccount : t.logIn}
      </Button>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {isSignup ? t.haveAccount : t.newHere}
        <Link href={otherHref} className="font-medium underline">
          {isSignup ? t.logIn : t.createAccount}
        </Link>
      </p>
    </form>
  );
}
