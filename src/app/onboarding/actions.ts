"use server";

import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

export type OnboardingState = { error: string | null };

export async function createBusiness(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const { t } = await getDictionary();
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase();

  if (name.length < 2 || name.length > 80) return { error: t.onboarding.errName };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 3 || slug.length > 40) {
    return { error: t.onboarding.errSlug };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business", { p_name: name, p_slug: slug });
  if (error) {
    if (error.code === "23505") return { error: t.onboarding.errTaken };
    return { error: t.onboarding.errGeneric };
  }
  redirect(`/dashboard?b=${slug}`);
}
