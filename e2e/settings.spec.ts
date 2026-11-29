import { expect, test } from "@playwright/test";
import { createTeam, hasSupabase, signUpUser, TEST_PASSWORD, uniqueEmail, uniqueSlug } from "./support/supabase";

test.describe("business settings", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test("currency is chosen once at creation; saved settings stay on screen", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Cara Currency");
    await page.getByLabel("Email").fill(uniqueEmail("currency-ui"));
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/onboarding/);

    await page.getByLabel("Business name").fill("Euro Cuts");
    await page.getByLabel("Booking link").fill(uniqueSlug("euro"));
    await page.getByLabel("Currency").selectOption("EUR");
    await page.getByRole("button", { name: "Create business" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Euro Cuts" })).toBeVisible();

    await page.getByRole("link", { name: "Settings", exact: true }).click();
    const form = page.getByRole("form", { name: "Business settings" });
    const currency = form.getByLabel("Currency");
    await expect(currency).toHaveValue("EUR");
    await expect(currency).toBeDisabled();

    // Regression: React's form reset used to put the old choice back after saving.
    await form.getByLabel("Time zone").selectOption("Asia/Jakarta");
    await form.getByRole("button", { name: "Save settings" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved");
    await expect(form.getByLabel("Time zone")).toHaveValue("Asia/Jakarta");
    await page.reload();
    await expect(page.getByRole("form", { name: "Business settings" }).getByLabel("Time zone")).toHaveValue(
      "Asia/Jakarta",
    );
  });

  test("the database refuses currency changes and unknown currencies", async () => {
    const { owner, businessId } = await createTeam("currency-db");

    // Two-argument calls still work and default to USD.
    const { data: biz } = await owner.client.from("businesses").select("currency").eq("id", businessId).single();
    expect(biz?.currency).toBe("USD");

    const { error: updateError } = await owner.client
      .from("businesses")
      .update({ currency: "IDR" })
      .eq("id", businessId);
    expect(updateError?.code).toBe("42501");

    const other = await signUpUser("currency-bad");
    const { error: badCurrency } = await other.client.rpc("create_business", {
      p_name: "Bad Currency",
      p_slug: uniqueSlug("badcur"),
      p_currency: "XYZ",
    });
    expect(badCurrency?.hint).toBe("BAD_CURRENCY");
  });
});

test.describe("password field", () => {
  test("the eye button shows and hides the password", async ({ page }) => {
    await page.goto("/login");
    const password = page.getByLabel("Password");
    const toggle = page.getByRole("button", { name: "Show password" });
    await password.fill("secret-123");
    await expect(password).toHaveAttribute("type", "password");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(password).toHaveValue("secret-123");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "password");
  });

  test("a failed login keeps the email that was typed", async ({ page }) => {
    test.skip(!hasSupabase, "needs a real Supabase project");
    await page.goto("/login");
    await page.getByLabel("Email").fill("nobody-here@example.com");
    await page.getByLabel("Password").fill("wrong-password-1");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Wrong" })).toHaveText("Wrong email or password.");
    await expect(page.getByLabel("Email")).toHaveValue("nobody-here@example.com");
  });
});
