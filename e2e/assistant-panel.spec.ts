import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { hasServerKey, localDate, server, setUpShop } from "./support/shop";
import { hasSupabase, TEST_PASSWORD } from "./support/supabase";

// The assistant panel in the dashboard (F3), against the scripted fake model
// (ASSISTANT_FAKE_MODEL=1, see playwright.config.ts). A question that is a JSON script
// makes the fake model call tools; anything else gets "Fake answer: <question>".

type Shop = Awaited<ReturnType<typeof setUpShop>>;

async function logIn(browser: Browser, email: string, options: BrowserContextOptions = {}) {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto("/login?next=/dashboard");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByTestId("my-role")).toBeVisible({ timeout: 15_000 }); // first compile of a fresh dev server
  return page;
}

async function book(shop: Shop, time: string, customer: string) {
  const { data: token, error } = await server().rpc("create_booking", {
    p_slug: shop.slug,
    p_service_id: shop.serviceId,
    p_staff_id: shop.staff.userId,
    p_starts_at: `${localDate(2)}T${time}:00+07:00`,
    p_name: customer,
    p_email: `panel-${Math.random().toString(36).slice(2, 8)}@example.com`,
  });
  if (error) throw error;
  const { data } = await server().from("bookings").select("id").eq("manage_token", token).single();
  return data!.id as string;
}

const statusOf = async (bookingId: string) =>
  (await server().from("bookings").select("status").eq("id", bookingId).single()).data?.status;

const panel = (page: Page) => page.getByRole("region", { name: "Assistant" });

async function ask(page: Page, question: string | object) {
  const box = panel(page).getByRole("textbox");
  await box.fill(typeof question === "string" ? question : JSON.stringify(question));
  await box.press("Enter");
}

const propose = (bookingId: string, status: string) => ({
  fake_tool_calls: [{ name: "propose_status_change", input: { booking_id: bookingId, status } }],
});

test.describe("assistant panel", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY");
  test.describe.configure({ mode: "serial" });

  let shop: Shop;
  test.beforeAll(async () => {
    shop = await setUpShop("panel");
  });

  test("owner: ask, keep the chat across tabs, dismiss a card, confirm another", async ({ browser }) => {
    const [keep, cancel] = [await book(shop, "10:00", "Keep Kim"), await book(shop, "11:00", "Cancel Cal")];
    const page = await logIn(browser, shop.owner.email);

    await page.getByRole("button", { name: "Ask the assistant" }).click();
    await expect(panel(page).getByRole("button", { name: "Revenue for the last 7 days?" })).toBeVisible();
    await ask(page, "hello there");
    await expect(panel(page).getByText("Fake answer: hello there")).toBeVisible();

    // Switching tabs keeps the panel open with the conversation.
    await page.getByRole("link", { name: "Team", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
    await expect(panel(page).getByText("Fake answer: hello there")).toBeVisible();

    // A proposal is only a card: dismissing it changes nothing.
    await ask(page, propose(keep, "cancelled"));
    const first = panel(page).getByTestId("proposal-card");
    await expect(first).toContainText("Confirm this change?");
    await expect(first).toContainText("Keep Kim");
    await expect(first).toContainText("Haircut with Sam");
    await expect(first).toContainText("Status: Confirmed → Cancelled");
    await first.getByRole("button", { name: "Dismiss" }).click();
    await expect(first).toContainText("Dismissed. Nothing was changed.");
    expect(await statusOf(keep)).toBe("confirmed");

    // Confirm carries it out.
    await ask(page, propose(cancel, "cancelled"));
    const second = panel(page).getByTestId("proposal-card").filter({ hasText: "Cancel Cal" });
    await expect(second.getByRole("button", { name: "Confirm" })).toBeVisible();
    expect(await statusOf(cancel)).toBe("confirmed");
    await second.getByRole("button", { name: "Confirm" }).click();
    await expect(second.getByRole("status")).toHaveText("Done.");
    await expect(second.getByRole("button", { name: "Confirm" })).toHaveCount(0);
    expect(await statusOf(cancel)).toBe("cancelled");

    // New chat clears it; closing returns to the button.
    await panel(page).getByRole("button", { name: "New chat" }).click();
    await expect(panel(page).getByTestId("proposal-card")).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Close the assistant" }).click();
    await expect(page.getByRole("button", { name: "Ask the assistant" })).toBeFocused();
  });

  test("a limit message follows a language switch", async ({ browser }) => {
    const page = await logIn(browser, shop.owner.email);
    await page.getByRole("button", { name: "Ask the assistant" }).click();
    await ask(page, { fake_tool_calls: [{ name: "list_bookings", input: { date: localDate(0), days: 1 } }], fake_rounds: 10 });
    const notice = panel(page).getByRole("alert");
    await expect(notice).toHaveText(/too many lookups/);

    await page.locator('form:has(button[name="locale"])').getByRole("button", { name: /indonesia/i }).click();
    await expect(page.getByRole("region", { name: "Asisten" }).getByRole("alert")).toHaveText(/terlalu banyak pencarian/);
  });

  test("a question over 2000 characters is refused with a message, not cut", async ({ browser }) => {
    const page = await logIn(browser, shop.owner.email);
    await page.getByRole("button", { name: "Ask the assistant" }).click();
    let requests = 0;
    page.on("request", (r) => r.url().endsWith("/api/assistant") && requests++);
    const box = panel(page).getByRole("textbox");
    const send = panel(page).getByRole("button", { name: "Send" });

    await box.fill("x".repeat(1799));
    await expect(panel(page).getByText(/characters$/)).toHaveCount(0);
    await box.fill("x".repeat(1900));
    await expect(panel(page).getByText("1,900/2,000 characters")).toBeVisible();

    await box.fill("x".repeat(2001)); // as a paste would: nothing is cut off
    await expect(box).toHaveValue("x".repeat(2001));
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await expect(panel(page).getByRole("alert")).toHaveText("Your question is too long: at most 2,000 characters.");
    await expect(send).toBeDisabled();
    await box.press("Enter");
    await expect(box).toHaveValue("x".repeat(2001));

    await box.press("Backspace");
    await expect(panel(page).getByText("2,000/2,000 characters")).toBeVisible();
    await expect(send).toBeEnabled();
    expect(requests).toBe(0);
  });

  test("phone: the panel fills the screen and a confirm works", async ({ browser }) => {
    const booking = await book(shop, "12:00", "Phone Pat");
    const page = await logIn(browser, shop.owner.email, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.getByRole("button", { name: "Ask the assistant" }).click();
    const box = await panel(page).boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });

    await ask(page, propose(booking, "cancelled"));
    const card = panel(page).getByTestId("proposal-card");
    await card.getByRole("button", { name: "Confirm" }).click();
    await expect(card.getByRole("status")).toHaveText("Done.");
    expect(await statusOf(booking)).toBe("cancelled");
  });
});
