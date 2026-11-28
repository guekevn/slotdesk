"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/server";
import { CURRENCIES } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export type DepositState = { error: string | null; saved?: number };

export async function setDeposit(_prev: DepositState, formData: FormData): Promise<DepositState> {
  const t = (await getDictionary()).t.services;
  const percent = Number(formData.get("deposit_percent"));
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) return { error: t.errDeposit };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("businesses")
    .update({ deposit_percent: percent })
    .eq("id", String(formData.get("business_id")))
    .select("id");
  if (error || !data?.length) return { error: t.errDepositOwner };
  revalidatePath("/dashboard/settings");
  return { error: null, saved: Date.now() };
}


export type SettingsState = { error: string | null; saved?: number };

export async function saveSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const t = (await getDictionary()).t.settings;
  const name = String(formData.get("name") ?? "").trim();
  const timezone = String(formData.get("timezone") ?? "");
  const currency = String(formData.get("currency") ?? "");
  if (name.length < 2 || name.length > 80) return { error: t.errName };
  if (!Intl.supportedValuesOf("timeZone").includes(timezone) && timezone !== "UTC") return { error: t.errTimezone };
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { error: t.errCurrency };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("businesses")
    .update({ name, timezone, currency })
    .eq("id", String(formData.get("business_id")))
    .select("id");
  if (error?.hint === "BAD_TIMEZONE") return { error: t.errTimezone };
  if (error || !data?.length) return { error: t.errOwner };
  revalidatePath("/dashboard", "layout");
  return { error: null, saved: Date.now() };
}
