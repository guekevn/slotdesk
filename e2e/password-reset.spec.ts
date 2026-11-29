import { expect, test } from "@playwright/test";

// No real email is sent in tests: Supabase's built-in mailer allows only a few
// emails per hour, and bounces to fake addresses hurt the project's reputation.
test("login links to password reset; the reset page needs a valid link", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();

  // A forged or expired link lands back on the form with a clear message.
  await page.goto("/auth/confirm?token_hash=forged&type=recovery&next=/reset-password");
  await expect(page).toHaveURL(/\/forgot-password\?error=link/);
  await expect(page.getByRole("alert").filter({ hasText: "expired" })).toBeVisible();

  // The new-password page is not reachable without the recovery session.
  await page.goto("/reset-password");
  await expect(page).toHaveURL(/\/login\?next=%2Freset-password/);

  // Open redirects through ?next= are refused. A failed link that is not a password
  // reset (a sign-up confirmation) lands on the login page.
  await page.goto("/auth/confirm?code=bogus&next=//evil.example.com");
  await expect(page).toHaveURL(/localhost:\d+\/login\?error=link/);
  await expect(page.getByRole("alert").filter({ hasText: "confirmation link" })).toBeVisible();
});
