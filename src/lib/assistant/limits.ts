import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AssistantAnswer } from "./run";

// Usage limits for the dashboard assistant (docs/ai-assistant.md, "Cost controls").
// reserve_assistant_usage() in Postgres checks them and reserves a row before the model
// is called; recordUsage() fills in the tokens afterwards. Both use the secret key: users
// have no access to assistant_usage at all.
//
// The token budgets are provisional until the model eval (F6) measures real usage; each
// limit can be changed with an environment variable.

export type LimitHit = "LIMIT_USER" | "LIMIT_IP" | "LIMIT_BUSINESS" | "LIMIT_ALL";
const LIMIT_HINTS: readonly string[] = ["LIMIT_USER", "LIMIT_IP", "LIMIT_BUSINESS", "LIMIT_ALL"];

function setting(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function assistantLimits() {
  // The demo login is shared by every visitor, so there a per-user limit is shared too:
  // the demo also limits each connection, and the whole site per day.
  const demo = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
  return {
    userPerHour: setting("ASSISTANT_LIMIT_USER_PER_HOUR", 30),
    ipPerHour: demo ? setting("ASSISTANT_LIMIT_IP_PER_HOUR", 10) : null,
    businessTokensPerDay: setting("ASSISTANT_LIMIT_BUSINESS_TOKENS_PER_DAY", 400_000),
    allTokensPerDay: demo ? setting("ASSISTANT_LIMIT_DEMO_TOKENS_PER_DAY", 1_500_000) : null,
  };
}

/** The visitor's IP from the platform's headers (Vercel sets x-forwarded-for). */
export function clientIp(headers: Headers) {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || null;
}

/** A keyed hash, so stored values cannot be turned back into IPs by trying them all. */
function hashIp(ip: string) {
  return createHmac("sha256", process.env.SUPABASE_SECRET_KEY ?? "").update(`assistant-ip:${ip}`).digest("hex");
}

/** Reserves a usage row for one question, or says which limit was reached. */
export async function reserveUsage(businessId: string, userId: string, ip: string | null) {
  const limits = assistantLimits();
  const { data, error } = await createAdminClient().rpc("reserve_assistant_usage", {
    p_business_id: businessId,
    p_user_id: userId,
    p_ip_hash: limits.ipPerHour && ip ? hashIp(ip) : null,
    p_user_per_hour: limits.userPerHour,
    p_ip_per_hour: limits.ipPerHour,
    p_business_tokens_per_day: limits.businessTokensPerDay,
    p_all_tokens_per_day: limits.allTokensPerDay,
  });
  if (error) {
    if (error.hint && LIMIT_HINTS.includes(error.hint)) return { ok: false as const, limit: error.hint as LimitHit };
    throw new Error(`Could not reserve assistant usage: ${error.message}`);
  }
  return { ok: true as const, usageId: data as number };
}

/** Fills in what one question used. Errors are logged, not thrown: the user has their answer. */
export async function recordUsage(usageId: number, answer: AssistantAnswer | null) {
  const { error } = await createAdminClient()
    .from("assistant_usage")
    .update({
      finished_at: new Date().toISOString(),
      outcome: answer?.outcome ?? "error",
      model: answer?.model || null,
      tool_calls: answer?.toolCalls ?? 0,
      input_tokens: answer?.usage.inputTokens ?? 0,
      output_tokens: answer?.usage.outputTokens ?? 0,
    })
    .eq("id", usageId);
  if (error) console.error("assistant usage not recorded", usageId, error.message);
}
