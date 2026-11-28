import { expect, test, type Page } from "@playwright/test";
import { hasSupabase, TEST_PASSWORD, uniqueEmail, uniqueSlug } from "./support/supabase";

async function signUp(page: Page, email: string, name: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
}

test("signed-out visitors are sent to login and back", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test.describe("owner and staff", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test("owner creates a business, invites staff, staff joins without owner rights", async ({ browser }) => {
    const ownerEmail = uniqueEmail("owner-ui");
    const staffEmail = uniqueEmail("staff-ui");
    const slug = uniqueSlug("salon");

    // Owner: sign up -> onboarding -> dashboard
    const ownerCtx = await browser.newContext();
    const owner = await ownerCtx.newPage();
    await owner.goto("/signup");
    await signUp(owner, ownerEmail, "Olivia Owner");
    await expect(owner).toHaveURL(/\/onboarding/);

    await owner.getByLabel("Business name").fill("Sharp Cuts");
    await owner.getByLabel("Booking link").fill(slug);
    await owner.getByRole("button", { name: "Create business" }).click();
    await expect(owner.getByRole("heading", { level: 1, name: "Sharp Cuts" })).toBeVisible();
    await expect(owner.getByTestId("my-role")).toHaveText("owner");

    // Owner invites staff from the Team tab and copies the link
    await owner.getByRole("link", { name: "Team", exact: true }).click();
    await owner.getByLabel("Invite staff by email").fill(staffEmail);
    await owner.getByRole("button", { name: "Create invite link" }).click();
    const link = owner.getByTestId("invite-link");
    await expect(link).toBeVisible();
    const inviteUrl = new URL((await link.textContent())!.trim());

    // Staff: open link -> sign up -> accept
    const staffCtx = await browser.newContext();
    const staff = await staffCtx.newPage();
    await staff.goto(inviteUrl.pathname);
    await staff.getByRole("link", { name: "Create account" }).click();
    await signUp(staff, staffEmail, "Sam Staff");
    await expect(staff.getByRole("heading", { name: "Join Sharp Cuts" })).toBeVisible();
    await staff.getByRole("button", { name: "Accept and join as staff" }).click();

    await expect(staff.getByRole("heading", { level: 1, name: "Sharp Cuts" })).toBeVisible();
    await expect(staff.getByTestId("my-role")).toHaveText("staff");
    await expect(staff.getByRole("heading", { name: "Invite staff" })).toHaveCount(0);

    // The used link no longer works
    await staff.goto(inviteUrl.pathname);
    await expect(staff.getByRole("heading", { name: "Invitation not valid" })).toBeVisible();

    // Owner sees the new team member
    await owner.reload();
    await expect(owner.getByRole("list", { name: "Team members" })).toContainText(staffEmail);

    await ownerCtx.close();
    await staffCtx.close();
  });
});
