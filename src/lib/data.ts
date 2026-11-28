import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "owner" | "staff";
export type MyBusiness = { id: string; name: string; slug: string; role: Role };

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
    .select("role, businesses ( id, name, slug )")
    .eq("user_id", user.id)
    .order("created_at");
  if (error) throw error;
  return (data ?? [])
    .flatMap((row) => {
      const b = row.businesses as unknown as { id: string; name: string; slug: string } | null;
      return b ? [{ ...b, role: row.role as Role }] : [];
    })
    .sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
});
