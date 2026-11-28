"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type InviteState = { error: string | null; ok?: boolean };

export async function inviteStaff(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const businessId = String(formData.get("business_id") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address." };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Your session expired. Log in again." };
  if (auth.user.email?.toLowerCase() === email) return { error: "You are already a member." };

  // RLS rejects this unless the caller is an owner of the business.
  const { error } = await supabase
    .from("invitations")
    .insert({ business_id: businessId, email, invited_by: auth.user.id });
  if (error) {
    if (error.code === "23505") return { error: "This email already has an open invitation." };
    return { error: "Only owners can invite staff." };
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
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .delete()
    .eq("business_id", String(formData.get("business_id")))
    .eq("user_id", String(formData.get("user_id")))
    .select("user_id");
  if (error?.hint === "HAS_UPCOMING_BOOKINGS") {
    return { error: "Has upcoming bookings. Cancel or move them first." };
  }
  if (error || !data?.length) return { error: "Only owners can remove staff." };
  revalidatePath("/dashboard/team");
  return { error: null };
}
