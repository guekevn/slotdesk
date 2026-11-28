"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

export type InviteState = { error: string | null; ok?: boolean };

export async function inviteStaff(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const { t } = await getDictionary();
  const businessId = String(formData.get("business_id") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: t.team.errEmail };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: t.team.errSession };
  if (auth.user.email?.toLowerCase() === email) return { error: t.team.errSelf };

  // RLS rejects this unless the caller is an owner of the business.
  const { error } = await supabase
    .from("invitations")
    .insert({ business_id: businessId, email, invited_by: auth.user.id });
  if (error) {
    if (error.code === "23505") return { error: t.team.errOpen };
    return { error: t.team.errOwnerOnly };
  }
  revalidatePath("/dashboard/team");
  return { error: null, ok: true };
}

export async function revokeInvitation(formData: FormData) {
  const supabase = await createClient();
  await supabase.from("invitations").delete().eq("id", String(formData.get("invitation_id")));
  revalidatePath("/dashboard/team");
}

export type RemoveState = { error: string | null };

export async function removeMember(_prev: RemoveState, formData: FormData): Promise<RemoveState> {
  const { t } = await getDictionary();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .delete()
    .eq("business_id", String(formData.get("business_id")))
    .eq("user_id", String(formData.get("user_id")))
    .select("user_id");
  if (error?.hint === "HAS_UPCOMING_BOOKINGS") {
    return { error: t.team.errUpcoming };
  }
  if (error || !data?.length) return { error: t.team.errRemoveOwnerOnly };
  revalidatePath("/dashboard/team");
  return { error: null };
}
