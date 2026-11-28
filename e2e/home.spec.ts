import { expect, test } from "@playwright/test";

test("home page shows the product pitch", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/SlotDesk/);
  await expect(
    page.getByRole("heading", { level: 1, name: /online booking/i }),
  ).toBeVisible();
});
