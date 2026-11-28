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

/**
 * Fills Stripe's hosted Checkout with the always-succeeds test card. The form lives in
 * an iframe, so find the frame by its accessible card field rather than by Stripe's ids.
 * `currency` picks one of the currencies Stripe offers: Adaptive Pricing lets a visitor
 * pay in their own currency (it even preselects it), while we always receive the
 * business currency. Both choices must confirm the booking.
 */
async function payWithTestCard(page: Page, currency: RegExp) {
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 });
  const cardField = (f: ReturnType<Page["mainFrame"]>) => f.getByRole("textbox", { name: "Card number" });
  let form: ReturnType<Page["mainFrame"]> | undefined;
  await expect
    .poll(
      async () => {
        for (const f of page.frames()) if ((await cardField(f).count().catch(() => 0)) > 0) form = f;
        return Boolean(form);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  const pay = form!;
  let radio: ReturnType<ReturnType<Page["mainFrame"]>["getByRole"]> | undefined;
  let radioFrame: ReturnType<Page["mainFrame"]> | undefined;
  for (const f of page.frames()) {
    const r = f.getByRole("radio", { name: currency });
    if ((await r.count().catch(() => 0)) > 0) [radio, radioFrame] = [r.first(), f];
  }
  if (radio && radioFrame) {
    // The input is visually hidden; click its label, as a person would.
    const id = await radio.getAttribute("id");
    if (!(await radio.isChecked())) await radioFrame.locator(`label[for="${id}"]`).click();
    await expect(radio).toBeChecked();
  } else {
    // No currency choice means Stripe charges the business currency (USD) as is.
    test.skip(!currency.test("US $"), "Stripe offered no local currency from this location");
  }
  await cardField(pay).fill("4242 4242 4242 4242");
  await pay.getByRole("textbox", { name: "Expiration (MM/YY)" }).fill("12 / 34");
  await pay.getByRole("textbox", { name: "Security code" }).fill("123");
  await pay.getByRole("textbox", { name: "Name on card" }).fill("Test Customer");
  const postal = pay.getByRole("textbox", { name: /ZIP|Postal/i });
  if (await postal.isVisible().catch(() => false)) await postal.fill("10001");
  const save = pay.getByRole("checkbox", { name: /Save my information/ });
  if (await save.isChecked().catch(() => false)) await save.uncheck(); // Link would ask for a phone number
  await pay.getByRole("button", { name: "Pay", exact: true }).click();
}

test.describe("deposits with Stripe Checkout (test mode)", () => {
  test.skip(!hasSupabase || !hasStripe, "needs Supabase plus STRIPE_SECRET_KEY (sk_test_) and SUPABASE_SECRET_KEY");
  test.setTimeout(120_000);

  for (const variant of [
    { name: "in the business currency (USD)", currency: /^US / },
    { name: "in their own currency (IDR)", currency: /IDR/ },
  ]) test(`customer pays a 30% deposit ${variant.name}, then cancels more than 24 h ahead and is refunded`, async ({ page }) => {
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

    await payWithTestCard(page, variant.currency);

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
