import { expect, test } from "@playwright/test";
import { localDate, setUpShop } from "./support/shop";
import { hasSupabase, TEST_PASSWORD } from "./support/supabase";

test("the language switch changes the page and is remembered", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Online booking for salons and barbershops");

  // Seen once under heavy parallel load: a click before hydration left the page empty.
  // Not reproduced in 11 later runs; wait for the page to settle so the test checks the feature.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /Bahasa Indonesia/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Booking online untuk salon dan barbershop");
  await expect(page.getByRole("link", { name: "Mulai gratis" })).toBeVisible();
  await expect(page.locator("main")).toHaveAttribute("lang", "id");

  // Remembered on the next page (cookie), including server-side form errors.
  await page.getByRole("link", { name: "Masuk" }).click();
  await expect(page.getByRole("heading", { name: "Masuk" })).toBeVisible();
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByLabel("Kata sandi").fill("wrong-password-1");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "salah" })).toHaveText("Email atau kata sandi salah.");

  // And back to English.
  await page.getByRole("button", { name: /English/ }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

test.describe("Indonesian booking and dashboard", () => {
  test.skip(!hasSupabase, "needs a real Supabase project");

  test.use({ locale: "id-ID", extraHTTPHeaders: { "accept-language": "id-ID,id;q=0.9" } });

  test("browser language picks Indonesian; dates, times and prices are formatted for it", async ({ page }) => {
    const { slug, owner } = await setUpShop("i18n");
    const date = localDate(2);
    const idDay = new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00Z`));

    await page.goto(`/book/${slug}`);
    await expect(page.getByRole("region", { name: "Pilih layanan" })).toBeVisible();
    const service = page.getByRole("link", { name: /Haircut/ });
    await expect(service).toContainText("30 menit");
    await expect(service).toContainText("US$25,00");
    await service.click();
    await expect(service).toHaveAttribute("aria-current", "true");

    const day = page.getByRole("region", { name: "Pilih hari" }).getByRole("link", { name: idDay });
    await day.click();
    await expect(day).toHaveAttribute("aria-current", "true");
    // Indonesian clock style: 09.00
    await expect(page.getByRole("region", { name: "Pilih jam" }).getByRole("link", { name: "09.00" })).toBeVisible();

    // Dashboard in Indonesian for the owner.
    await page.goto(`/login?next=${encodeURIComponent(`/dashboard?b=${slug}`)}`);
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Kata sandi").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.getByTestId("my-role")).toHaveText("pemilik");
    await expect(page.getByRole("link", { name: "Jam kerja" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Ringkasan" })).toContainText("Booking hari ini");
  });
});
