"use server";

import { revalidatePath } from "next/cache";
import { fmt } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { parseWeek } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";

export type HoursFormState = { error: string | null; saved?: number };

const ERROR_KEY = { both: "errBoth", invalid: "errInvalid", order: "errOrder", overlap: "errOverlap" } as const;

export async function saveHours(_prev: HoursFormState, formData: FormData): Promise<HoursFormState> {
  const { t } = await getDictionary();
  const parsed = parseWeek(formData);
  if ("error" in parsed) {
    return { error: fmt(t.hours[ERROR_KEY[parsed.error.code]], { day: t.weekdays[parsed.error.weekday] }) };
  }

  const supabase = await createClient();
  // Owner, or the person themselves; checked again inside the function and by RLS.
  const { error } = await supabase.rpc("set_working_hours", {
    p_business_id: String(formData.get("business_id")),
    p_user_id: String(formData.get("user_id")),
    p_hours: parsed.hours,
  });
  if (error) {
    if (error.message.includes("working_hours_no_overlap")) return { error: t.hours.errOverlapDb };
    return { error: t.hours.errNotAllowed };
  }
  revalidatePath("/dashboard/hours");
  return { error: null, saved: Date.now() };
}
