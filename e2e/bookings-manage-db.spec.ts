import { expect, test } from "@playwright/test";
import { anon, hasServerKey, localDate, server, setUpShop } from "./support/shop";
import { hasSupabase, signUpUser } from "./support/supabase";

async function firstSlot(slug: string, serviceId: string, staffId: string, daysAhead: number, index = 0) {
  const { data } = await anon().rpc("get_available_slots", {
    p_slug: slug,
    p_service_id: serviceId,
    p_date: localDate(daysAhead),
    p_staff_id: staffId,
  });
  return (data as { starts_at: string }[])[index].starts_at;
}

async function bookAs(slug: string, serviceId: string, staffId: string, startsAt: string) {
  const { data: token, error } = await server().rpc("create_booking", {
    p_slug: slug,
    p_service_id: serviceId,
    p_staff_id: staffId,
    p_starts_at: startsAt,
    p_name: "Test Customer",
    p_email: `c-${Math.random().toString(36).slice(2, 8)}@example.com`,
  });
  if (error) throw error;
  return token as string;
}

test.describe("managing bookings (database)", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY (bookings are server-only)");

  test("status changes follow the rules and the roles", async () => {
    const { slug, serviceId, owner, staff, businessId } = await setUpShop("status");
    const outsider = await signUpUser("status-outsider");

    const staffSlot = await firstSlot(slug, serviceId, staff.userId, 2);
    const ownerSlot = await firstSlot(slug, serviceId, owner.userId, 2);
    await bookAs(slug, serviceId, staff.userId, staffSlot);
    await bookAs(slug, serviceId, owner.userId, ownerSlot);

    const { data: rows } = await owner.client
      .from("bookings")
      .select("id, staff_id")
      .eq("business_id", businessId);
    const staffBooking = rows!.find((r) => r.staff_id === staff.userId)!.id;
    const ownerBooking = rows!.find((r) => r.staff_id === owner.userId)!.id;
    const setStatus = (client: typeof owner.client, id: string, status: string) =>
      client.rpc("set_booking_status", { p_booking_id: id, p_status: status });

    // A future appointment cannot be marked completed or no-show yet.
    expect((await setStatus(owner.client, staffBooking, "completed")).error?.hint).toBe("BAD_TRANSITION");
    expect((await setStatus(owner.client, staffBooking, "no_show")).error?.hint).toBe("BAD_TRANSITION");

    // Staff cannot touch someone else's booking; outsiders cannot see it at all.
    expect((await setStatus(staff.client, ownerBooking, "cancelled")).error?.hint).toBe("NOT_ALLOWED");
    expect((await setStatus(outsider.client, staffBooking, "cancelled")).error?.message).toMatch(/not found/);

    // Staff cancels their own booking; the slot opens for customers.
    expect((await setStatus(staff.client, staffBooking, "cancelled")).error).toBeNull();
    const reopened = await firstSlot(slug, serviceId, staff.userId, 2);
    expect(new Date(reopened).getTime()).toBe(new Date(staffSlot).getTime());

    // Restoring works while the time is still free...
    expect((await setStatus(owner.client, staffBooking, "confirmed")).error).toBeNull();
    expect((await setStatus(owner.client, staffBooking, "cancelled")).error).toBeNull();
    // ...but not after a customer took the time in the meantime.
    await bookAs(slug, serviceId, staff.userId, staffSlot);
    expect((await setStatus(owner.client, staffBooking, "confirmed")).error?.hint).toBe("SLOT_TAKEN");

    // Nobody can write the table directly.
    const { error: direct } = await owner.client
      .from("bookings")
      .update({ status: "completed" })
      .eq("id", ownerBooking);
    expect(direct).not.toBeNull();
  });

  test("staff with upcoming bookings cannot be removed; history is kept after removal", async () => {
    const { slug, serviceId, owner, staff, businessId } = await setUpShop("remove");
    const slot = await firstSlot(slug, serviceId, staff.userId, 3);
    await bookAs(slug, serviceId, staff.userId, slot);
    const { data: booking } = await owner.client
      .from("bookings")
      .select("id")
      .eq("business_id", businessId)
      .single();

    const remove = () =>
      owner.client.from("memberships").delete().eq("business_id", businessId).eq("user_id", staff.userId);

    const { error: blocked } = await remove();
    expect(blocked?.hint).toBe("HAS_UPCOMING_BOOKINGS");

    await owner.client.rpc("set_booking_status", { p_booking_id: booking!.id, p_status: "cancelled" });
    const { error: removed } = await remove();
    expect(removed).toBeNull();

    // The old booking is still there for the owner's records.
    const { data: history } = await owner.client.from("bookings").select("id, status").eq("business_id", businessId);
    expect(history).toEqual([{ id: booking!.id, status: "cancelled" }]);
    // And the removed person can no longer see the business.
    const { data: gone } = await staff.client.from("bookings").select("id").eq("business_id", businessId);
    expect(gone).toEqual([]);
  });
});
