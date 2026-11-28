import { expect, test } from "@playwright/test";
import { createTeam, hasSupabase, signUpUser, uniqueSlug } from "./support/supabase";

const nineToFive = [{ weekday: 1, start_minute: 9 * 60, end_minute: 17 * 60 }];

test.describe("RLS: services and working hours", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test("owners manage services and hours; staff only their own hours; outsiders nothing", async () => {
    const { owner, staff, businessId } = await createTeam("svc");
    const outsider = await signUpUser("svc-outsider");

    // Owner creates a service and assigns staff.
    const { data: service, error: createError } = await owner.client
      .from("services")
      .insert({ business_id: businessId, name: "Haircut", duration_minutes: 30, price_cents: 2500 })
      .select("id")
      .single();
    expect(createError).toBeNull();
    const { error: assignError } = await owner.client
      .from("staff_services")
      .insert({ business_id: businessId, service_id: service!.id, user_id: staff.userId });
    expect(assignError).toBeNull();

    // Staff can read services but not create, change or assign them.
    const { data: staffSees } = await staff.client.from("services").select("id").eq("business_id", businessId);
    expect(staffSees).toHaveLength(1);
    const { error: staffCreate } = await staff.client
      .from("services")
      .insert({ business_id: businessId, name: "Free cut", duration_minutes: 30, price_cents: 0 });
    expect(staffCreate).not.toBeNull();
    const { data: staffUpdate } = await staff.client
      .from("services")
      .update({ price_cents: 0 })
      .eq("id", service!.id)
      .select();
    expect(staffUpdate ?? []).toEqual([]);
    const { error: staffUnassign } = await staff.client
      .from("staff_services")
      .delete()
      .eq("service_id", service!.id)
      .select();
    expect(staffUnassign).toBeNull();
    const { data: stillAssigned } = await owner.client.from("staff_services").select("user_id").eq("service_id", service!.id);
    expect(stillAssigned).toHaveLength(1);

    // Staff sets their own hours, but not the owner's.
    const { error: ownHours } = await staff.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: staff.userId,
      p_hours: nineToFive,
    });
    expect(ownHours).toBeNull();
    const { error: otherHours } = await staff.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: owner.userId,
      p_hours: nineToFive,
    });
    expect(otherHours).not.toBeNull();

    // Owner can set staff hours.
    const { error: ownerSetsStaff } = await owner.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: staff.userId,
      p_hours: [
        { weekday: 1, start_minute: 9 * 60, end_minute: 12 * 60 },
        { weekday: 1, start_minute: 13 * 60, end_minute: 17 * 60 },
      ],
    });
    expect(ownerSetsStaff).toBeNull();

    // Outsider sees nothing and cannot write anything.
    for (const table of ["services", "staff_services", "working_hours"]) {
      const { data } = await outsider.client.from(table).select("*").eq("business_id", businessId);
      expect(data, table).toEqual([]);
    }
    const { error: outsiderService } = await outsider.client
      .from("services")
      .insert({ business_id: businessId, name: "Spam", duration_minutes: 30, price_cents: 0 });
    expect(outsiderService).not.toBeNull();
    const { error: outsiderHours } = await outsider.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: outsider.userId,
      p_hours: nineToFive,
    });
    expect(outsiderHours).not.toBeNull();
  });

  test("the database rejects overlapping hours and cross-business assignments", async () => {
    const { owner, staff, businessId } = await createTeam("int");

    // Overlapping ranges on the same day: whole save is rejected, old hours stay.
    await owner.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: staff.userId,
      p_hours: nineToFive,
    });
    const { error: overlap } = await owner.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: staff.userId,
      p_hours: [
        { weekday: 2, start_minute: 9 * 60, end_minute: 13 * 60 },
        { weekday: 2, start_minute: 12 * 60, end_minute: 17 * 60 },
      ],
    });
    expect(overlap?.message).toMatch(/working_hours_no_overlap/);
    const { data: kept } = await owner.client.from("working_hours").select("weekday").eq("user_id", staff.userId);
    expect(kept).toEqual([{ weekday: 1 }]);

    // End before start is rejected.
    const { error: backwards } = await owner.client.rpc("set_working_hours", {
      p_business_id: businessId,
      p_user_id: staff.userId,
      p_hours: [{ weekday: 3, start_minute: 17 * 60, end_minute: 9 * 60 }],
    });
    expect(backwards).not.toBeNull();

    // The same owner with a second business cannot mix services and members across them.
    const { data: otherBiz } = await owner.client.rpc("create_business", {
      p_name: "Second shop",
      p_slug: uniqueSlug("second"),
    });
    const { data: otherService } = await owner.client
      .from("services")
      .insert({ business_id: otherBiz, name: "Shave", duration_minutes: 15, price_cents: 1000 })
      .select("id")
      .single();
    const { error: crossLink } = await owner.client
      .from("staff_services")
      .insert({ business_id: businessId, service_id: otherService!.id, user_id: staff.userId });
    expect(crossLink).not.toBeNull();

    // Invalid durations are rejected.
    const { error: badDuration } = await owner.client
      .from("services")
      .insert({ business_id: businessId, name: "Odd", duration_minutes: 7, price_cents: 100 });
    expect(badDuration).not.toBeNull();
  });
});
