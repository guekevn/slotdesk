import { expect, test } from "@playwright/test";
import { hasServerKey, server } from "./support/shop";
import { hasSupabase } from "./support/supabase";

// Payments, refunds, confirmation emails and the demo reset read and write these
// tables with the secret key. A project that does not expose new tables to the
// Data API gives the service role no privileges unless a migration grants them,
// and the errors used to be swallowed. No signups here, so no rate limit cost.
const TABLES = [
  "profiles",
  "businesses",
  "memberships",
  "invitations",
  "services",
  "staff_services",
  "working_hours",
  "bookings",
];
const NO_ROW = "00000000-0000-0000-0000-000000000000";

test.describe("server role table access", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY");

  for (const table of TABLES) {
    test(`the server can read ${table}`, async () => {
      const { error } = await server().from(table).select("*", { count: "exact", head: true });
      expect(error).toBeNull();
    });
  }

  test("the server can update bookings (payments, refunds, locale)", async () => {
    const { error } = await server().from("bookings").update({ locale: "en" }).eq("id", NO_ROW);
    expect(error).toBeNull();
  });

  test("the server can delete business data (demo reset)", async () => {
    for (const table of TABLES.filter((t) => t !== "profiles" && t !== "businesses")) {
      const { error } = await server().from(table).delete().eq("business_id", NO_ROW);
      expect(error, table).toBeNull();
    }
    const { error } = await server().from("businesses").delete().eq("id", NO_ROW);
    expect(error).toBeNull();
  });
});
