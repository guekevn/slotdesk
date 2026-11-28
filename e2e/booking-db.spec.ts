import { expect, test } from "@playwright/test";
import { anon, hasServerKey, localDate, server, setUpShop } from "./support/shop";
import { hasSupabase, signUpUser } from "./support/supabase";

const book = (slug: string, serviceId: string, staffId: string | null, startsAt: string, n: number) =>
  server().rpc("create_booking", {
    p_slug: slug,
    p_service_id: serviceId,
    p_staff_id: staffId,
    p_starts_at: startsAt,
    p_name: `Customer ${n}`,
    p_email: `customer${n}-${Math.random().toString(36).slice(2, 8)}@example.com`,
  });

test.describe("booking engine (database)", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY (bookings are server-only)");

  test("10 customers racing for one slot: exactly one wins", async () => {
    const { slug, serviceId, staff } = await setUpShop("race");
    const date = localDate(2);

    const { data: slots, error } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: date,
      p_staff_id: staff.userId,
    });
    expect(error).toBeNull();
    // 09:00 .. 16:30 on a 15-minute grid = 31 start times for a 30-minute service
    expect(slots).toHaveLength(31);
    const slot = slots![0].starts_at as string;

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => book(slug, serviceId, staff.userId, slot, i)),
    );
    const wins = results.filter((r) => !r.error);
    const losses = results.filter((r) => r.error);
    expect(wins).toHaveLength(1);
    expect(losses).toHaveLength(9);
    for (const l of losses) expect(l.error!.message).toMatch(/no longer available/);

    // The slot and the overlapping 09:15 start are gone; 09:30 is still free.
    const { data: after } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: date,
      p_staff_id: staff.userId,
    });
    expect(after).toHaveLength(29);
    const startTimes = (after as { starts_at: string }[]).map((s) => new Date(s.starts_at).getTime());
    expect(startTimes).not.toContain(new Date(slot).getTime());
    expect(startTimes).not.toContain(new Date(slot).getTime() + 15 * 60_000);
    expect(startTimes).toContain(new Date(slot).getTime() + 30 * 60_000);
  });

  test("'anyone' fills each free staff member once, then refuses", async () => {
    const { slug, serviceId } = await setUpShop("anyone");
    const { data: slots } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: localDate(3),
    });
    const slot = slots![0].starts_at as string;

    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => book(slug, serviceId, null, slot, i)));
    expect(results.filter((r) => !r.error)).toHaveLength(2); // two people work that time
  });

  test("rejects off-grid, out-of-hours, past times and unassigned staff", async () => {
    const { slug, serviceId, staff, owner, businessId } = await setUpShop("rules");
    const { data: slots } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: localDate(2),
      p_staff_id: staff.userId,
    });
    const first = new Date(slots![0].starts_at);
    const plus = (min: number) => new Date(first.getTime() + min * 60_000).toISOString();

    expect((await book(slug, serviceId, staff.userId, plus(5), 1)).error).not.toBeNull(); // 09:05
    expect((await book(slug, serviceId, staff.userId, plus(-60), 2)).error).not.toBeNull(); // 08:00
    expect((await book(slug, serviceId, staff.userId, plus(16 * 60 - 30 + 15), 3)).error).not.toBeNull(); // ends after 17:00
    expect((await book(slug, serviceId, staff.userId, new Date(Date.now() - 3_600_000).toISOString(), 4)).error).not.toBeNull();

    // A member not assigned to the service cannot be booked for it.
    const { error: unassign } = await owner.client
      .from("staff_services")
      .delete()
      .eq("service_id", serviceId)
      .eq("user_id", staff.userId);
    expect(unassign).toBeNull();
    expect((await book(slug, serviceId, staff.userId, plus(60), 5)).error).not.toBeNull();
    expect(businessId).toBeTruthy();
  });

  test("customer details stay private; the booking link shows and cancels one booking", async () => {
    const { slug, serviceId, staff, owner, businessId } = await setUpShop("privacy");
    const outsider = await signUpUser("privacy-outsider");
    const { data: slots } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: localDate(4),
      p_staff_id: staff.userId,
    });
    const slot = slots![0].starts_at as string;
    const { data: token, error } = await book(slug, serviceId, staff.userId, slot, 1);
    expect(error).toBeNull();

    // Nobody outside the business can list bookings.
    const { data: anonRows } = await anon().from("bookings").select("*");
    expect(anonRows ?? []).toEqual([]);
    const { data: outsiderRows } = await outsider.client.from("bookings").select("*").eq("business_id", businessId);
    expect(outsiderRows).toEqual([]);
    // Members can.
    const { data: staffRows } = await staff.client.from("bookings").select("customer_name").eq("business_id", businessId);
    expect(staffRows).toEqual([{ customer_name: "Customer 1" }]);

    // Public page data has no staff emails.
    const { data: pub } = await anon().rpc("get_public_business", { p_slug: slug });
    expect(JSON.stringify(pub)).not.toContain(staff.email);
    expect(JSON.stringify(pub)).not.toContain(owner.email);

    // The token shows the booking and can cancel it, which frees the slot.
    const { data: view } = await anon().rpc("get_booking", { p_token: token });
    expect(view).toMatchObject({ service_name: "Haircut", status: "confirmed", can_cancel: true });
    const { data: cancelled } = await anon().rpc("cancel_booking", { p_token: token });
    expect(cancelled).toEqual({ cancelled: true, refund: false }); // no deposit was paid
    const { data: again } = await anon().rpc("cancel_booking", { p_token: token });
    expect(again).toEqual({ cancelled: false, refund: false });
    const { data: rebook } = await book(slug, serviceId, staff.userId, slot, 2);
    expect(rebook).toBeTruthy();
  });

  test("one email can hold at most 3 upcoming bookings per business", async () => {
    const { slug, serviceId, staff } = await setUpShop("spam");
    const { data: slots } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: localDate(5),
      p_staff_id: staff.userId,
    });
    const email = `spam-${Math.random().toString(36).slice(2, 8)}@example.com`;
    const results = [];
    for (const i of [0, 2, 4, 6]) {
      results.push(
        await server().rpc("create_booking", {
          p_slug: slug,
          p_service_id: serviceId,
          p_staff_id: staff.userId,
          p_starts_at: slots![i].starts_at,
          p_name: "Spammer",
          p_email: email,
        }),
      );
    }
    expect(results.slice(0, 3).every((r) => !r.error)).toBe(true);
    expect(results[3].error?.message).toMatch(/too many upcoming bookings/);
  });
});

test.describe("bot protection (database)", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test("browsers cannot create bookings directly, only our server can", async () => {
    const { slug, serviceId, staff } = await setUpShop("bots");
    const { data: slots } = await anon().rpc("get_available_slots", {
      p_slug: slug,
      p_service_id: serviceId,
      p_date: localDate(2),
      p_staff_id: staff.userId,
    });
    const args = {
      p_slug: slug,
      p_service_id: serviceId,
      p_staff_id: staff.userId,
      p_starts_at: (slots as { starts_at: string }[])[0].starts_at,
      p_name: "Bot",
      p_email: "bot@example.com",
    };
    // With only the public key (anonymous or logged in) the API refuses.
    const { error: anonError } = await anon().rpc("create_booking", args);
    expect(anonError?.code).toBe("42501");
    const { error: userError } = await staff.client.rpc("create_booking", args);
    expect(userError?.code).toBe("42501");
  });
});
