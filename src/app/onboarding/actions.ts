"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type OnboardingState = { error: string | null };

export async function createBusiness(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase();

  if (name.length < 2 || name.length > 80) return { error: "Business name must be 2 to 80 characters." };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 3 || slug.length > 40) {
    return { error: "Booking link: 3 to 40 lowercase letters, numbers and single dashes." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business", { p_name: name, p_slug: slug });
  if (error) {
    if (error.code === "23505") return { error: "That booking link is already taken. Try another one." };
    return { error: "Could not create the business. Please try again." };
  }
  redirect(`/dashboard?b=${slug}`);
}
