import { expect, test } from "@playwright/test";

// The reset endpoint wipes data, so it must be dead everywhere except the demo deployment.
test("the demo reset endpoint is closed outside demo mode", async ({ request }) => {
  test.skip(process.env.NEXT_PUBLIC_DEMO_MODE === "1", "this server is a demo deployment");
  const res = await request.get("/api/demo/reset", { headers: { authorization: "Bearer guess" } });
  expect(res.status()).toBe(404);
});

test("security headers are sent", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
});

// Only on a demo build (NEXT_PUBLIC_DEMO_MODE=1) with the demo data seeded.
test.describe("demo deployment", () => {
  test.skip(process.env.NEXT_PUBLIC_DEMO_MODE !== "1", "not a demo build");

  test("the shared demo login works but its password cannot be changed", async ({ page }) => {
    await page.goto("/login");
    const hint = page.getByTestId("demo-login");
    await expect(hint).toContainText("demo-owner@example.com");
    await page.getByLabel("Email").fill("demo-owner@example.com");
    await page.getByLabel("Password").fill("slotdesk-demo-2026");
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(/\/dashboard/);

    await page.goto("/reset-password");
    await page.getByLabel("New password").fill("someone-else-2026");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "demo password" })).toBeVisible();
  });
});
