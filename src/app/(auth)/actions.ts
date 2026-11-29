"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { EMAIL_MAX, NAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth-limits";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import type { AuthError, AuthErrorKey, AuthField } from "./errors";

export type FormState = { error: AuthError | null };

// Loose on purpose: Supabase checks the address itself; this only catches typos such as a missing @.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const fail = (key: AuthErrorKey): FormState => ({ error: { key } });

// Supabase Auth error codes that have a message of our own; its text is English only.
const SIGNUP_ERRORS: Record<string, AuthErrorKey> = {
  user_already_exists: "errExists",
  email_exists: "errExists",
  email_address_invalid: "errEmail",
  weak_password: "errWeakPassword",
  over_email_send_rate_limit: "errRateLimit",
  over_request_rate_limit: "errRateLimit",
};

function readCredentials(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  return { email, password };
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const { email, password } = readCredentials(formData);
  const fullName = String(formData.get("full_name") ?? "").trim();
  const missing = (
    [
      ["yourName", fullName],
      ["email", email],
      ["password", password],
    ] as const
  ).flatMap(([field, value]): AuthField[] => (value ? [] : [field]));
  if (missing.length) return { error: { key: "errMissing", fields: missing } };
  if (fullName.length > NAME_MAX) return fail("errNameLong");
  if (email.length > EMAIL_MAX || !EMAIL.test(email)) return fail("errEmail");
  if (password.length < PASSWORD_MIN) return fail("errCredentials");
  if (password.length > PASSWORD_MAX) return fail("errPasswordLong");

  const next = safeNextPath(formData.get("next"), "/onboarding");
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
      // Used when the project requires email confirmation. Must be listed in the
      // project's Redirect URLs, or Supabase falls back to its Site URL.
      emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    const key = SIGNUP_ERRORS[error.code ?? ""];
    if (!key) console.error("signup failed", error.code, error.message);
    return fail(key ?? "errSignupFailed");
  }
  if (!data.session) return fail("errConfirm");
  redirect(next);
}

export async function logIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const { email, password } = readCredentials(formData);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return fail(error.code?.startsWith("over_") ? "errRateLimit" : "errWrong");
  redirect(safeNextPath(formData.get("next")));
}
