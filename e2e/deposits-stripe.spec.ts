import { expect, test, type Page } from "@playwright/test";
import { localDate, setUpShop } from "./support/shop";
import { hasSupabase } from "./support/supabase";

// Runs only with Stripe TEST keys in .env.local (support/supabase loads it).
const hasStripe =
  (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_") && (process.env.SUPABASE_SECRET_KEY ?? "").length > 20;

function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

async function choose(page: Page, region: string, name: string | RegExp) {
  const link = page.getByRole("region", { name: region }).getByRole("link", { name, exact: typeof name === "string" });
  await link.click();
  await expect(link).toHaveAttribute("aria-current", "true");
}

/** Fills Stripe's hosted Checkout with the always-succeeds test card. */
async function payWithTestCard(page: Page) {
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 });
  await page.locator("#cardNumber").fill("4242 4242 4242 4242");
  await page.locator("#cardExpiry").fill("12 / 34");
  await page.locator("#cardCvc").fill("123");
  await page.locator("#billingName").fill("Test Customer");
  const postal = page.locator("#billingPostalCode");
  if (await postal.isVisible().catch(() => false)) await postal.fill("10001");
  await page.getByTestId("hosted-payment-submit-button").click();
}

test.describe("deposits with Stripe Checkout (test mode)", () => {
  test.skip(!hasSupabase || !hasStripe, "needs Supabase plus STRIPE_SECRET_KEY (sk_test_) and SUPABASE_SECRET_KEY");
  test.setTimeout(120_000);

  test("customer pays a 30% deposit, then cancels more than 24 h ahead and is refunded", async ({ page }) => {
    const { slug, owner, businessId } = await setUpShop("stripe");
    await owner.client.from("businesses").update({ deposit_percent: 30 }).eq("id", businessId);
    const date = localDate(3);

    await page.goto(`/book/${slug}`);
    await choose(page, "Choose a service", /Haircut/);
    await choose(page, "Choose who", "Sam");
    await choose(page, "Choose a day", dayLabel(date));
    await choose(page, "Choose a time", "10:00");
    await expect(page.getByTestId("deposit-note")).toContainText("$7.50");

    const form = page.getByRole("form", { name: "Your details" });
    await form.getByLabel("Your name").fill("Paying Customer");
    await form.getByLabel("Email").fill(`pay-${Math.random().toString(36).slice(2, 8)}@example.com`);
    await form.getByRole("button", { name: "Confirm and pay deposit" }).click();

    await payWithTestCard(page);

    // Back on our site: confirmed right away by the success page (no webhook needed).
    await page.waitForURL(/\/booking\/[0-9a-f-]+/, { timeout: 60_000 });
    await expect(page.getByRole("heading", { name: "You're booked!" })).toBeVisible();
    await expect(page.getByTestId("deposit")).toContainText("$7.50 · paid");
    await expect(page.getByTestId("deposit")).toContainText("remaining $17.50");

    // Owner sees the paid deposit.
    const { data: rows } = await owner.client
      .from("bookings")
      .select("status, paid_at, deposit_cents")
      .eq("business_id", businessId);
    expect(rows).toEqual([expect.objectContaining({ status: "confirmed", deposit_cents: 750 })]);
    expect(rows![0].paid_at).not.toBeNull();

    // Cancel 3 days ahead: full refund.
    await expect(page.getByTestId("refund-rule")).toHaveText(/refunded in full/);
    await page.getByRole("button", { name: "Cancel booking" }).click();
    await expect(page.getByRole("heading", { name: "Booking cancelled" })).toBeVisible();
    await expect(page.getByTestId("deposit")).toContainText("$7.50 · refunded");
  });
});
