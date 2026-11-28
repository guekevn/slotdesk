"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function acceptInvitation(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const supabase = await createClient();
  const { data: businessId, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error) redirect(`/invite/${token}?error=1`);

  const { data: biz } = await supabase.from("businesses").select("slug").eq("id", businessId).maybeSingle();
  redirect(biz ? `/dashboard?b=${biz.slug}` : "/dashboard");
}
