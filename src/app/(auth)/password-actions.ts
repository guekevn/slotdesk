"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n/server";
import { isDemoAccount } from "@/lib/demo-seed";
import { createClient } from "@/lib/supabase/server";

export type PasswordState = { error: string | null; sent?: boolean };

export async function requestReset(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const { t } = await getDictionary();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: t.team.errEmail };
  // Shared demo logins have no mailbox; answer as usual without sending anything.
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "1" && isDemoAccount(email)) return { error: null, sent: true };

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const supabase = await createClient();
  // Same answer whether or not the account exists, so emails cannot be probed.
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/confirm?next=/reset-password`,
  });
  return { error: null, sent: true };
}

export async function setNewPassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const { t } = await getDictionary();
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) return { error: t.auth.errPasswordShort };

  const supabase = await createClient();
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
    // One visitor must not lock everyone else out of the shared demo login.
    const { data } = await supabase.auth.getUser();
    if (isDemoAccount(data.user?.email)) return { error: t.demo.errPasswordLocked };
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: t.auth.errResetFailed };
  redirect("/dashboard");
}
