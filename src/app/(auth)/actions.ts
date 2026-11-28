"use server";

import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n/server";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error: string | null };

function readCredentials(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  return { email, password };
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const { t } = await getDictionary();
  const { email, password } = readCredentials(formData);
  const fullName = String(formData.get("full_name") ?? "").trim();
  if (!email || password.length < 8) return { error: t.auth.errCredentials };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName || null } },
  });
  if (error) return { error: error.message };
  if (!data.session) return { error: t.auth.errConfirm };
  redirect(safeNextPath(formData.get("next"), "/onboarding"));
}

export async function logIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const { t } = await getDictionary();
  const { email, password } = readCredentials(formData);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: t.auth.errWrong };
  redirect(safeNextPath(formData.get("next")));
}
