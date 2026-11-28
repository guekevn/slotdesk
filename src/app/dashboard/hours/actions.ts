"use server";

import { revalidatePath } from "next/cache";
import { parseWeek } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";

export type HoursFormState = { error: string | null; saved?: number };

export async function saveHours(_prev: HoursFormState, formData: FormData): Promise<HoursFormState> {
  const parsed = parseWeek(formData);
  if ("error" in parsed) return { error: parsed.error };

  const supabase = await createClient();
  // Owner, or the person themselves; checked again inside the function and by RLS.
  const { error } = await supabase.rpc("set_working_hours", {
    p_business_id: String(formData.get("business_id")),
    p_user_id: String(formData.get("user_id")),
    p_hours: parsed.hours,
  });
  if (error) {
    if (error.message.includes("working_hours_no_overlap")) return { error: "Time ranges overlap." };
    return { error: "You can only change your own hours." };
  }
  revalidatePath("/dashboard/hours");
  return { error: null, saved: Date.now() };
}
