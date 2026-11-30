import { expect, test } from "@playwright/test";
import { hasServerKey, server } from "./support/shop";
import { createTeam, hasSupabase, TEST_PASSWORD } from "./support/supabase";

// Usage limits of the dashboard assistant (F4): assistant_usage and
// reserve_assistant_usage(), which only the server (service role) may use.

type Team = Awaited<ReturnType<typeof createTeam>>;

const LIMITS = { p_user_per_hour: 30, p_ip_per_hour: null, p_business_tokens_per_day: 1_000_000_000, p_all_tokens_per_day: null };

async function reserve(team: Team, overrides: Record<string, unknown> = {}) {
  return server().rpc("reserve_assistant_usage", {
    p_business_id: team.businessId,
    p_user_id: team.owner.userId,
    p_ip_hash: null,
    ...LIMITS,
    ...overrides,
  });
}

async function addUsage(team: Team, rows: Record<string, unknown>[]) {
  const { error } = await server()
    .from("assistant_usage")
    .insert(rows.map((r) => ({ business_id: team.businessId, user_id: team.owner.userId, ...r })));
  if (error) throw error;
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

test.describe("assistant usage limits", () => {
  test.skip(!hasSupabase || !hasServerKey, "needs Supabase and SUPABASE_SECRET_KEY");
  test.describe.configure({ mode: "serial" });

  let team: Team;
  let other: Team;
  test.beforeAll(async () => {
    [team, other] = await Promise.all([createTeam("usage"), createTeam("usage-other")]);
  });

  test("users cannot read, write or reserve usage themselves", async () => {
    const read = await team.owner.client.from("assistant_usage").select("id").limit(1);
    expect(read.error?.code).toBe("42501");
    const write = await team.owner.client
      .from("assistant_usage")
      .insert({ business_id: team.businessId, user_id: team.owner.userId });
    expect(write.error?.code).toBe("42501");
    const rpc = await team.owner.client.rpc("reserve_assistant_usage", {
      p_business_id: team.businessId,
      p_user_id: team.owner.userId,
      p_ip_hash: null,
      ...LIMITS,
    });
    expect(rpc.error?.code).toBe("42501");
  });

  test("questions per user per hour; older ones do not count", async () => {
    await addUsage(team, [{ created_at: hoursAgo(2) }, { created_at: hoursAgo(2) }]);
    const limited = { p_user_per_hour: 2 };
    expect((await reserve(team, limited)).error).toBeNull();
    expect((await reserve(team, limited)).error).toBeNull();
    const third = await reserve(team, limited);
    expect(third.error?.hint).toBe("LIMIT_USER");
    // Another user is not affected.
    const staff = await server().rpc("reserve_assistant_usage", {
      p_business_id: team.businessId,
      p_user_id: team.staff.userId,
      p_ip_hash: null,
      ...LIMITS,
      p_user_per_hour: 2,
    });
    expect(staff.error).toBeNull();
  });

  test("questions per IP per hour (demo), across users; no IP means no IP limit", async () => {
    const ip = `test-ip-${crypto.randomUUID()}`;
    const limited = { p_ip_hash: ip, p_ip_per_hour: 2 };
    expect((await reserve(other, limited)).error).toBeNull();
    expect((await reserve(team, limited)).error).toBeNull();
    expect((await reserve(other, limited)).error?.hint).toBe("LIMIT_IP");
    expect((await reserve(other, { p_ip_per_hour: 2 })).error).toBeNull();
  });

  test("tokens per business per day; the last 24 hours only", async () => {
    await addUsage(other, [
      { created_at: hoursAgo(30), input_tokens: 5000, output_tokens: 5000 },
      { created_at: hoursAgo(1), input_tokens: 600, output_tokens: 300 },
    ]);
    expect((await reserve(other, { p_business_tokens_per_day: 1000 })).error).toBeNull();
    await addUsage(other, [{ input_tokens: 50, output_tokens: 50 }]);
    expect((await reserve(other, { p_business_tokens_per_day: 1000 })).error?.hint).toBe("LIMIT_BUSINESS");
    // Another business has its own budget.
    expect((await reserve(team, { p_business_tokens_per_day: 1000 })).error).toBeNull();
  });

  test("tokens for the whole site per day (demo)", async () => {
    await addUsage(team, [{ input_tokens: 10, output_tokens: 0 }]);
    expect((await reserve(team, { p_all_tokens_per_day: 5 })).error?.hint).toBe("LIMIT_ALL");
  });

  test("questions sent at the same moment cannot all pass the limit", async () => {
    // other's staff member has asked nothing yet.
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        server().rpc("reserve_assistant_usage", {
          p_business_id: other.businessId,
          p_user_id: other.staff.userId,
          p_ip_hash: null,
          ...LIMITS,
          p_user_per_hour: 3,
        }),
      ),
    );
    expect(results.filter((r) => !r.error)).toHaveLength(3);
    expect(results.filter((r) => r.error?.hint === "LIMIT_USER")).toHaveLength(3);
  });

  test("IP hashes are cleared after a day", async () => {
    await addUsage(team, [{ created_at: hoursAgo(25), ip_hash: "old-ip" }]);
    await reserve(team);
    const { data } = await server().from("assistant_usage").select("id").eq("ip_hash", "old-ip");
    expect(data).toEqual([]);
  });

  test("the API records each question, and refuses with a clear message at the limit", async ({ browser }) => {
    // As team's staff member, who has one question in the last hour so far.
    const staff = team.staff;
    const page = await (await browser.newContext()).newPage();
    await page.goto("/login?next=/dashboard");
    await page.getByLabel("Email").fill(staff.email);
    await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByTestId("my-role")).toBeVisible({ timeout: 15_000 });

    const ask = () =>
      page.request.post("/api/assistant", {
        data: { businessId: team.businessId, messages: [{ role: "user", content: "hello" }] },
      });
    expect((await ask()).status()).toBe(200);
    const { data: rows } = await server()
      .from("assistant_usage")
      .select("user_id, outcome, model, finished_at")
      .eq("user_id", staff.userId)
      .not("outcome", "is", null);
    expect(rows).toHaveLength(1);
    expect(rows![0]).toMatchObject({ outcome: "answered", model: "fake" });
    expect(rows![0].finished_at).not.toBeNull();

    // Fill the hour up to the limit (30): the next question is refused before the model runs.
    const { count } = await server()
      .from("assistant_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", staff.userId)
      .gt("created_at", hoursAgo(1));
    const { error } = await server()
      .from("assistant_usage")
      .insert(Array.from({ length: 30 - count! }, () => ({ business_id: team.businessId, user_id: staff.userId })));
    expect(error).toBeNull();
    const refused = await ask();
    expect(refused.status()).toBe(429);
    expect(await refused.json()).toMatchObject({
      error: "limit_user",
      message: "You have reached the limit of questions for this hour. Please try again later.",
    });

    // The panel shows it as a final message, without "Try again".
    await page.getByRole("button", { name: "Ask the assistant" }).click();
    const panel = page.getByRole("region", { name: "Assistant" });
    await panel.getByRole("textbox").fill("one more");
    await panel.getByRole("textbox").press("Enter");
    await expect(panel.getByRole("alert")).toHaveText("You have reached the limit of questions for this hour. Please try again later.");
    await expect(panel.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });
});
