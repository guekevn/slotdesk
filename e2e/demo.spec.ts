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
