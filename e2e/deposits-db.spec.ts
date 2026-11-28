import { expect, test } from "@playwright/test";
import { anon, hasServerKey, localDate, server, setUpShop } from "./support/shop";
import { hasSupabase } from "./support/supabase";

test.describe("deposits (database)", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY (bookings are server-only)");

  test("a deposit booking holds the slot, cannot be confirmed by clients, and is released on cancel", async () => {
    const { slug, serviceId, owner, staff, businessId } = await setUpShop("deposit");
    const { error: setErr } = await owner.client.from("businesses").update({ deposit_percent: 30 }).eq("id", businessId);
    expect(setErr).toBeNull();

    // Staff cannot change the deposit.
    const { data: staffSet } = await staff.client
      .from("businesses")
      .update({ deposit_percent: 0 })
      .eq("id", businessId)
      .select();
    expect(staffSet ?? []).toEqual([]);

    const { data: pub } = await anon().rpc("get_public_business", { p_slug: slug });
    expect(pub).toMatchObject({ deposit_percent: 30 });

    const date = localDate(3);
    const slots = async () =>
      ((
        await anon().rpc("get_available_slots", {
          p_slug: slug,
          p_service_id: serviceId,
          p_date: date,
          p_staff_id: staff.userId,
        })
      ).data ?? []) as { starts_at: string }[];
    const before = await slots();
    const slot = before[0].starts_at;

    const { data: token, error } = await server().rpc("create_booking", {
      p_slug: slug,
      p_service_id: serviceId,
      p_staff_id: staff.userId,
      p_starts_at: slot,
      p_name: "Deposit Customer",
      p_email: `dep-${Math.random().toString(36).slice(2, 8)}@example.com`,
    });
    expect(error).toBeNull();

    // 30% of $25.00 = $7.50, waiting for payment, slot held.
    const { data: view } = await anon().rpc("get_booking", { p_token: token });
    expect(view).toMatchObject({ status: "pending_payment", deposit_cents: 750, paid: false, can_cancel: true });
    const held = await slots();
    expect(held.map((s) => s.starts_at)).not.toContain(before[0].starts_at);

    // Clients (anonymous, customer, owner) can never mark a booking as paid.
    const { data: row } = await owner.client.from("bookings").select("id").eq("business_id", businessId).single();
    for (const client of [anon(), owner.client, staff.client]) {
      const { error: payErr } = await client.rpc("confirm_booking_payment", {
        p_booking_id: row!.id,
        p_session_id: "cs_test_fake",
        p_payment_intent: "pi_fake",
        p_amount_cents: 750,
      });
      expect(payErr).not.toBeNull();
    }
    // Nor move it to confirmed or completed by hand.
    const { error: manual } = await owner.client.rpc("set_booking_status", {
      p_booking_id: row!.id,
      p_status: "confirmed",
    });
    expect(manual?.hint).toBe("BAD_TRANSITION");

    // Cancelling releases the slot; nothing to refund because nothing was paid.
    const { data: cancelled } = await anon().rpc("cancel_booking", { p_token: token });
    expect(cancelled).toEqual({ cancelled: true, refund: false });
    expect((await slots()).length).toBe(before.length);
  });
});
