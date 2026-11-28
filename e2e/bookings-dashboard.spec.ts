import { expect, test, type Browser } from "@playwright/test";
import { anon, hasServerKey, localDate, server, setUpShop } from "./support/shop";
import { hasSupabase, TEST_PASSWORD } from "./support/supabase";

async function logIn(browser: Browser, email: string, next: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByTestId("my-role")).toBeVisible();
  return page;
}

async function book(slug: string, serviceId: string, staffId: string, date: string, slotIndex: number, name: string) {
  const { data: slots } = await anon().rpc("get_available_slots", {
    p_slug: slug,
    p_service_id: serviceId,
    p_date: date,
    p_staff_id: staffId,
  });
  const { error } = await server().rpc("create_booking", {
    p_slug: slug,
    p_service_id: serviceId,
    p_staff_id: staffId,
    p_starts_at: (slots as { starts_at: string }[])[slotIndex].starts_at,
    p_name: name,
    p_email: `${name.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@example.com`,
    p_phone: "+62 812 0000 0000",
  });
  if (error) throw error;
}

test.describe("bookings dashboard", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY (bookings are server-only)");

  test("owner sees the overview and manages any booking; staff only their own", async ({ browser }) => {
    const { slug, serviceId, owner, staff } = await setUpShop("dash");
    const date = localDate(2);
    await book(slug, serviceId, staff.userId, date, 0, "Alice"); // 09:00 with Sam
    await book(slug, serviceId, owner.userId, date, 4, "Bob"); // 10:00 with Olivia

    // --- Owner
    const o = await logIn(browser, owner.email, `/dashboard?b=${slug}`);
    const overview = o.getByRole("region", { name: "Overview" });
    await expect(overview).toContainText("Upcoming, next 7 days2");
    await expect(overview).toContainText("Revenue, last 30 days$0.00");
    await expect(overview).toContainText("Nothing completed yet");

    // Chart is keyboard reachable and shows a tooltip on focus.
    const chart = o.getByRole("group", { name: "Completed revenue per day, last 30 days" });
    await chart.locator('rect[tabindex="0"]').last().focus();
    await expect(o.getByRole("tooltip")).toContainText("$0.00");
    await expect(o.getByRole("tooltip")).toContainText("0 completed");

    // Go to the day with the bookings.
    const dayLabel = (d: string) =>
      new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
        new Date(`${d}T12:00:00Z`),
      );
    for (const d of [localDate(1), date]) {
      await o.getByRole("link", { name: "Next day" }).click();
      await expect(o.getByTestId("day-title")).toHaveText(dayLabel(d));
    }
    const list = o.getByRole("list", { name: "Bookings" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    const alice = list.getByRole("listitem", { name: /09:00 Alice/ });
    const bob = list.getByRole("listitem", { name: /10:00 Bob/ });
    await expect(alice).toContainText("Haircut with Sam · $25.00");
    await expect(bob).toContainText("Haircut with Olivia");
    await expect(alice).toContainText("+62 812 0000 0000");

    // Future bookings can be cancelled, not completed yet.
    await expect(bob.getByRole("button", { name: "Completed" })).toHaveCount(0);
    await bob.getByRole("button", { name: "Cancel" }).click();
    await expect(bob.getByTestId("status")).toHaveText("Cancelled");
    await bob.getByRole("button", { name: "Restore" }).click();
    await expect(bob.getByTestId("status")).toHaveText("Confirmed");

    // "Only mine" filter
    await o.getByRole("link", { name: "Only mine" }).click();
    await expect(o.getByRole("list", { name: "Bookings" }).getByRole("listitem")).toHaveCount(1);
    await expect(o.getByRole("list", { name: "Bookings" })).toContainText("Bob");

    // Removing Sam is refused while Sam has upcoming bookings, with a reason.
    await o.getByRole("link", { name: "Team", exact: true }).click();
    await o.getByRole("button", { name: `Remove Sam` }).click();
    await expect(o.getByRole("list", { name: "Team members" }).getByRole("alert")).toHaveText(/Has upcoming bookings/);
    await expect(o.getByRole("list", { name: "Team members" })).toContainText("Sam");

    // --- Staff
    const s = await logIn(browser, staff.email, `/dashboard?b=${slug}&date=${date}`);
    await expect(s.getByRole("region", { name: "Overview" })).toHaveCount(0);
    const staffList = s.getByRole("list", { name: "Bookings" });
    await expect(staffList.getByRole("listitem")).toHaveCount(2);
    await expect(staffList.getByRole("listitem", { name: /09:00 Alice/ }).getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(staffList.getByRole("listitem", { name: /10:00 Bob/ }).getByRole("button")).toHaveCount(0);
  });
});
