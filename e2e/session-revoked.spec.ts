import { expect, test } from "@playwright/test";
import { hasSupabase, signUpUser, TEST_PASSWORD, uniqueSlug } from "./support/supabase";

// The proxy trusts the token's signature (getClaims); pages ask the Auth server
// (getUser). When a session is revoked on the server while its token is still
// unexpired, the two used to disagree and the browser reloaded /dashboard <-> /login
// several times a second. One signup.
test("a session revoked on the Auth server lands on the login form, without a reload loop", async ({ page }) => {
  test.skip(!hasSupabase, "needs a real Supabase project");
  const user = await signUpUser("revoked");
  const { error } = await user.client.rpc("create_business", { p_name: "Revoked Salon", p_slug: uniqueSlug("revoked") });
  expect(error).toBeNull();

  const logIn = async () => {
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Revoked Salon" })).toBeVisible();
  };
  await page.goto("/login");
  await logIn();

  // Revoke every session of this user, as a password reset elsewhere can.
  await user.client.auth.signOut({ scope: "global" });

  let loads = 0;
  page.on("load", () => loads++);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  const settled = loads;
  await page.waitForTimeout(2000);
  expect(loads).toBe(settled);
  expect(loads).toBeLessThanOrEqual(2);

  // Logging in again works and goes back to the dashboard.
  await logIn();
  await expect(page).toHaveURL(/\/dashboard/);
});
