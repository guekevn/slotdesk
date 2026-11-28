import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "owner" | "staff";
export type MyBusiness = { id: string; name: string; slug: string; currency: string; timezone: string; role: Role };

/** The signed-in user (verified with the Auth server), or null. */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

/** Businesses the signed-in user belongs to, owners first. RLS does the filtering. */
export const getMyBusinesses = cache(async (): Promise<MyBusiness[]> => {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("role, businesses ( id, name, slug, currency, timezone )")
    .eq("user_id", user.id)
    .order("created_at");
  if (error) throw error;
  return (data ?? [])
    .flatMap((row) => {
      const b = row.businesses as unknown as Omit<MyBusiness, "role"> | null;
      return b ? [{ ...b, role: row.role as Role }] : [];
    })
    .sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
});

export type Member = { userId: string; role: Role; email: string; name: string };

/** Members of a business with their profile, owners first. */
export const getMembers = cache(async (businessId: string): Promise<Member[]> => {
  const supabase = await createClient();
  const { data: members, error } = await supabase
    .from("memberships")
    .select("user_id, role, created_at")
    .eq("business_id", businessId)
    .order("created_at");
  if (error) throw error;
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = await supabase.from("profiles").select("id, email, full_name").in("id", ids);
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (members ?? [])
    .map((m) => {
      const p = byId.get(m.user_id);
      return {
        userId: m.user_id,
        role: m.role as Role,
        email: p?.email ?? "",
        name: p?.full_name || p?.email || "Unknown",
      };
    })
    .sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
});
