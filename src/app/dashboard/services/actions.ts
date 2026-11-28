"use server";

import { revalidatePath } from "next/cache";
import type { Dictionary } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

export type ServiceFormState = { error: string | null; saved?: number };

type Parsed =
  | { error: string }
  | { value: { name: string; duration_minutes: number; price_cents: number } };

function parseService(formData: FormData, t: Dictionary["services"]): Parsed {
  const name = String(formData.get("name") ?? "").trim();
  const duration = Number(formData.get("duration_minutes"));
  const priceText = String(formData.get("price") ?? "").trim();

  if (name.length < 2 || name.length > 80) return { error: t.errName };
  if (!Number.isInteger(duration) || duration < 5 || duration > 480 || duration % 5 !== 0) {
    return { error: t.errDuration };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(priceText)) return { error: t.errPrice };
  const priceCents = Math.round(Number(priceText) * 100);
  if (priceCents > 10_000_000) return { error: t.errPriceHigh };

  return { value: { name, duration_minutes: duration, price_cents: priceCents } };
}

export async function createService(_prev: ServiceFormState, formData: FormData): Promise<ServiceFormState> {
  const t = (await getDictionary()).t.services;
  const parsed = parseService(formData, t);
  if ("error" in parsed) return { error: parsed.error };
  const businessId = String(formData.get("business_id"));
  const staffIds = formData.getAll("staff_ids").map(String);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("services")
    .insert({ business_id: businessId, ...parsed.value })
    .select("id")
    .single();
  if (error) return { error: t.errOwnerAdd };

  if (staffIds.length > 0) {
    const { error: assignError } = await supabase
      .from("staff_services")
      .insert(staffIds.map((user_id) => ({ business_id: businessId, service_id: data.id, user_id })));
    if (assignError) return { error: t.errAssign };
  }
  revalidatePath("/dashboard/services");
  return { error: null, saved: Date.now() };
}

export async function updateService(_prev: ServiceFormState, formData: FormData): Promise<ServiceFormState> {
  const t = (await getDictionary()).t.services;
  const parsed = parseService(formData, t);
  if ("error" in parsed) return { error: parsed.error };
  const businessId = String(formData.get("business_id"));
  const serviceId = String(formData.get("service_id"));
  const wanted = new Set(formData.getAll("staff_ids").map(String));

  const supabase = await createClient();
  const { data: updated, error } = await supabase
    .from("services")
    .update(parsed.value)
    .eq("id", serviceId)
    .select("id");
  if (error || !updated?.length) return { error: t.errOwnerChange };

  const { data: current } = await supabase.from("staff_services").select("user_id").eq("service_id", serviceId);
  const have = new Set((current ?? []).map((r) => r.user_id as string));
  const toAdd = [...wanted].filter((id) => !have.has(id));
  const toRemove = [...have].filter((id) => !wanted.has(id));

  if (toRemove.length > 0) {
    await supabase.from("staff_services").delete().eq("service_id", serviceId).in("user_id", toRemove);
  }
  if (toAdd.length > 0) {
    const { error: addError } = await supabase
      .from("staff_services")
      .insert(toAdd.map((user_id) => ({ business_id: businessId, service_id: serviceId, user_id })));
    if (addError) return { error: t.errAssign };
  }
  revalidatePath("/dashboard/services");
  return { error: null, saved: Date.now() };
}

export async function setServiceActive(formData: FormData) {
  const supabase = await createClient();
  await supabase
    .from("services")
    .update({ active: formData.get("active") === "true" })
    .eq("id", String(formData.get("service_id")));
  revalidatePath("/dashboard/services");
}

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
  revalidatePath("/dashboard/services");
  return { error: null, saved: Date.now() };
}
