import { createClient } from "@supabase/supabase-js";
import { createTeam, supabaseKey, supabaseUrl } from "./supabase";

export const TZ = "Asia/Jakarta";

const allWeek = (start: number, end: number) =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_minute: start * 60, end_minute: end * 60 }));

/** Local date in the business time zone, `days` from now, as YYYY-MM-DD. */
export function localDate(days: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + days * 86_400_000));
}

/** What our Next.js server uses to create bookings (secret key). Tests that book need it. */
export const hasServerKey = (process.env.SUPABASE_SECRET_KEY ?? "").length > 20;
export const server = () =>
  createClient(supabaseUrl, process.env.SUPABASE_SECRET_KEY ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** A client with no login: what a customer on the public page has. */
export const anon = () =>
  createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });

/**
 * A bookable shop: owner "Olivia" and staff "Sam", one 30-minute Haircut ($25)
 * done by both, and both working 09:00-17:00 every day.
 */
export async function setUpShop(label: string) {
  const team = await createTeam(label);
  const { owner, staff, businessId } = team;
  await owner.client.from("profiles").update({ full_name: "Olivia" }).eq("id", owner.userId);
  await staff.client.from("profiles").update({ full_name: "Sam" }).eq("id", staff.userId);

  const { data: biz } = await owner.client.from("businesses").select("slug").eq("id", businessId).single();
  const { data: service } = await owner.client
    .from("services")
    .insert({ business_id: businessId, name: "Haircut", duration_minutes: 30, price_cents: 2500 })
    .select("id")
    .single();
  await owner.client.from("staff_services").insert([
    { business_id: businessId, service_id: service!.id, user_id: staff.userId },
    { business_id: businessId, service_id: service!.id, user_id: owner.userId },
  ]);
  for (const who of [staff.userId, owner.userId]) {
    const { error } = await owner.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: who,
      p_hours: allWeek(9, 17),
    });
    if (error) throw error;
  }
  return { ...team, slug: biz!.slug as string, serviceId: service!.id as string };
}
