import { expect, test, type Browser } from "@playwright/test";
import { createTeam, hasSupabase, TEST_PASSWORD } from "./support/supabase";

async function logIn(browser: Browser, email: string, next: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByTestId("my-role")).toBeVisible();
  return { context, page };
}

test.describe("services and working hours", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test("owner sets up services and hours; staff can only edit their own hours", async ({ browser }) => {
    const { owner, staff } = await createTeam("ui3");

    // --- Owner: services
    const o = await logIn(browser, owner.email, "/dashboard/services");
    const add = o.page.getByRole("form", { name: "Add service" });
    await add.getByLabel("Service name").fill("Haircut");
    await add.getByLabel("Minutes").fill("30");
    await add.getByLabel(/Price/).fill("25");
    await add.getByLabel(staff.email).check();
    await add.getByRole("button", { name: "Add service" }).click();

    const services = o.page.getByRole("list", { name: "Services" });
    await expect(services).toContainText("Haircut");
    await expect(services).toContainText(`30 min · $25.00 · ${staff.email}`);

    // Validation message for a bad price, nothing saved
    await add.getByLabel("Service name").fill("Beard trim");
    await add.getByLabel(/Price/).fill("abc");
    await add.getByRole("button", { name: "Add service" }).click();
    await expect(add.getByRole("alert")).toHaveText(/Price must be a number/);
    await expect(services).not.toContainText("Beard trim");

    // Edit the price
    await o.page.getByText("Edit", { exact: true }).click();
    const edit = o.page.getByRole("form", { name: "Edit Haircut" });
    await edit.getByLabel(/Price/).fill("30");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(services).toContainText("$30.00");

    // --- Owner: staff hours (Monday with a lunch break)
    await o.page.getByRole("link", { name: "Hours" }).click();
    const staffHours = o.page.getByRole("form", { name: `Hours for ${staff.email}` });
    await staffHours.getByLabel("Monday range 1 start").fill("09:00");
    await staffHours.getByLabel("Monday range 1 end").fill("12:00");
    await staffHours.getByLabel("Monday range 2 start").fill("13:00");
    await staffHours.getByLabel("Monday range 2 end").fill("17:00");
    await staffHours.getByRole("button", { name: "Save hours" }).click();
    await expect(staffHours.getByRole("status")).toHaveText("Saved");

    // Overlapping ranges are refused with a clear message
    await staffHours.getByLabel("Tuesday range 1 start").fill("09:00");
    await staffHours.getByLabel("Tuesday range 1 end").fill("13:00");
    await staffHours.getByLabel("Tuesday range 2 start").fill("12:00");
    await staffHours.getByLabel("Tuesday range 2 end").fill("17:00");
    await staffHours.getByRole("button", { name: "Save hours" }).click();
    await expect(staffHours.getByRole("alert")).toHaveText("Tuesday: time ranges overlap.");

    // --- Staff: read-only services, can edit only their own hours
    const s = await logIn(browser, staff.email, "/dashboard/services");
    await expect(s.page.getByRole("list", { name: "Services" })).toContainText("Haircut");
    await expect(s.page.getByRole("form", { name: "Add service" })).toHaveCount(0);
    await expect(s.page.getByRole("button", { name: "Archive" })).toHaveCount(0);

    await s.page.getByRole("link", { name: "Hours" }).click();
    const mine = s.page.getByRole("form", { name: `Hours for ${staff.email}` });
    await expect(mine.getByLabel("Monday range 2 end")).toHaveValue("17:00");
    await expect(mine.getByLabel("Tuesday range 1 start")).toHaveValue("");
    await expect(mine.getByRole("button", { name: "Save hours" })).toBeVisible();

    const ownersHours = s.page.getByRole("form", { name: `Hours for ${owner.email}` });
    await expect(ownersHours.getByLabel("Monday range 1 start")).toBeDisabled();
    await expect(ownersHours.getByRole("button", { name: "Save hours" })).toHaveCount(0);

    await o.context.close();
    await s.context.close();
  });
});
