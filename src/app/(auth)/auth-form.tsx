"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import type { Dictionary } from "@/i18n";
import { logIn, signUp, type FormState } from "./actions";

export function AuthForm({ mode, next, t }: { mode: "login" | "signup"; next?: string; t: Dictionary["auth"] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(mode === "login" ? logIn : signUp, {
    error: null,
  });
  const isSignup = mode === "signup";
  const otherHref = `${isSignup ? "/login" : "/signup"}${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <form action={action} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      {isSignup && <Field label={t.yourName} name="full_name" autoComplete="name" />}
      <Field label={t.email} name="email" type="email" autoComplete="email" required />
      <Field
        label={t.password}
        name="password"
        type="password"
        autoComplete={isSignup ? "new-password" : "current-password"}
        minLength={8}
        required
      />
      {!isSignup && (
        <Link href="/forgot-password" className="-mt-2 self-end text-sm underline">
          {t.forgotLink}
        </Link>
      )}
      <FormError message={state.error} />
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
