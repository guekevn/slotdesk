import { expect, test, type Page } from "@playwright/test";
import { hasServerKey, localDate, setUpShop } from "./support/shop";
import { hasSupabase } from "./support/supabase";

function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

/** Clicks a choice and waits until the page shows it as selected. */
async function choose(page: Page, region: string, name: string | RegExp) {
  const link = page.getByRole("region", { name: region }).getByRole("link", { name, exact: typeof name === "string" });
  await link.click();
  await expect(link).toHaveAttribute("aria-current", "true");
}

async function pickSlot(page: Page, slug: string, date: string, time: string) {
  await page.goto(`/book/${slug}`);
  await choose(page, "Choose a service", /Haircut/);
  await choose(page, "Choose who", "Sam");
  await choose(page, "Choose a day", dayLabel(date));
  await choose(page, "Choose a time", time);
  await expect(page.getByRole("form", { name: "Your details" })).toBeVisible();
}

async function fillDetails(page: Page, name: string) {
  const form = page.getByRole("form", { name: "Your details" });
  await form.getByLabel("Your name").fill(name);
  await form.getByLabel("Email").fill(`${name.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@example.com`);
  return form;
}

// The page streams, so the HTTP status is already sent (200) when the lookup
// fails; Next.js then renders the not-found page with a noindex tag.
test("unknown booking pages show the not-found page", async ({ page }) => {
  await page.goto("/book/this-shop-does-not-exist");
  await expect(page.getByRole("heading", { name: "This page could not be found." })).toBeVisible();
});

test.describe("public booking page", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY (bookings are server-only)");

  test("a customer books without an account; a second customer on the same time is told it is gone", async ({
    browser,
  }) => {
    const { slug } = await setUpShop("ui4");
    const date = localDate(2);

    const alice = await (await browser.newContext()).newPage();
    const bob = await (await browser.newContext()).newPage();

    // Both open the same 09:00 slot with Sam.
    await pickSlot(alice, slug, date, "09:00");
    await pickSlot(bob, slug, date, "09:00");
    await expect(alice.getByText(/Haircut.*with Sam.*09:00.*\$25\.00/)).toBeVisible();

    // Alice confirms first.
    const aliceForm = await fillDetails(alice, "Alice");
    await aliceForm.getByRole("button", { name: "Confirm booking" }).click();
    await expect(alice.getByRole("heading", { name: "You're booked!" })).toBeVisible();
    await expect(alice.getByTestId("booking-when")).toContainText("09:00–09:30");
    const bookingUrl = alice.url();

    // Bob submits a moment later and gets a clear message, not an error page.
    const bobForm = await fillDetails(bob, "Bob");
    await bobForm.getByRole("button", { name: "Confirm booking" }).click();
    await expect(bobForm.getByRole("alert")).toHaveText(/someone just booked this time/);
    await bobForm.getByRole("link", { name: "Choose another time" }).click();
    const times = bob.getByRole("region", { name: "Choose a time" });
    await expect(times.getByRole("link", { name: "09:00", exact: true })).toHaveCount(0);
    await expect(times.getByRole("link", { name: "09:30", exact: true })).toBeVisible();

    // Alice cancels from her booking link; the time opens up again.
    await alice.goto(bookingUrl);
    await alice.getByRole("button", { name: "Cancel booking" }).click();
    await expect(alice.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
    await expect(alice.getByRole("button", { name: "Cancel booking" })).toHaveCount(0);

    await bob.reload();
    await expect(times.getByRole("link", { name: "09:00", exact: true })).toBeVisible();
  });
});

test.describe("page changes", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY (bookings are server-only)");

  test("a slow step shows the loading indicator until the next page arrives", async ({ page }) => {
    const { slug } = await setUpShop("ui-progress");
    await page.goto(`/book/${slug}`);
    await page.waitForLoadState("networkidle");
    // Hold back the server's answer for each page change.
    await page.route(
      (url) => url.searchParams.has("_rsc"),
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      },
    );
    const progress = page.getByTestId("navigation-progress");
    await page.getByRole("region", { name: "Choose a service" }).getByRole("link", { name: /Haircut/ }).click();
    await expect(progress).toBeVisible();
    await expect(progress).toHaveText("Loading…");
    await expect(page.getByRole("region", { name: "Choose who" })).toBeVisible({ timeout: 15_000 });
    await expect(progress).toHaveCount(0);
  });
});
