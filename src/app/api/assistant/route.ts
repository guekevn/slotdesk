import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { dictionaryFor } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { clientIp, recordUsage, reserveUsage, type LimitHit } from "@/lib/assistant/limits";
import { getModel } from "@/lib/assistant/model";
import { runAssistant, type AssistantAnswer } from "@/lib/assistant/run";
import { getMyBusinesses } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

// The dashboard assistant. Runs as the signed-in user (cookie session, RLS applies) for a
// business they belong to. The model reads through src/lib/assistant/tools.ts and can
// only propose status changes; ./confirm carries one out after the user's click.
//   POST /api/assistant
//   { "businessId": "<uuid>", "messages": [{ "role": "user" | "assistant", "content": "..." }] }
// Answers { reply, outcome, proposals, toolCalls } or { error, message }. A reached usage
// limit (src/lib/assistant/limits.ts) answers 429 with error "limit_user", "limit_ip",
// "limit_business" or "limit_all".

const HISTORY = 10; // only the last messages are sent to the model

const Body = z.object({
  businessId: z.uuid(),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(2000) }))
    .min(1)
    .max(50),
});

export async function POST(request: NextRequest) {
  const t = dictionaryFor(await getLocale()).assistant;
  const fail = (status: number, error: string, message: string) => NextResponse.json({ error, message }, { status });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail(401, "unauthorized", t.failed);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request", t.failed);
  const history = parsed.data.messages.slice(-HISTORY);
  while (history[0]?.role === "assistant") history.shift();
  if (history.at(-1)?.role !== "user") return fail(400, "bad_request", t.failed);

  const business = (await getMyBusinesses()).find((b) => b.id === parsed.data.businessId);
  if (!business) return fail(404, "not_found", t.failed);

  const model = getModel();
  if (!model) return fail(503, "not_configured", t.notConfigured);

  let usageId: number;
  try {
    const reserved = await reserveUsage(business.id, auth.user.id, clientIp(request.headers));
    if (!reserved.ok) {
      const messages: Record<LimitHit, string> = {
        LIMIT_USER: t.limitUser,
        LIMIT_IP: t.limitIp,
        LIMIT_BUSINESS: t.limitBusiness,
        LIMIT_ALL: t.limitAll,
      };
      return fail(429, reserved.limit.toLowerCase(), messages[reserved.limit]);
    }
    usageId = reserved.usageId;
  } catch (error) {
    console.error("assistant usage", error);
    return fail(502, "failed", t.failed);
  }

  let answer: AssistantAnswer | null = null;
  try {
    answer = await runAssistant(model, { supabase, business, proposals: [] }, history);
    const messages = { tool_limit: t.toolLimit, refused: t.refused, truncated: t.truncated } as const;
    return NextResponse.json({
      reply: answer.outcome === "answered" || answer.outcome === "proposed" ? answer.reply : messages[answer.outcome],
      outcome: answer.outcome,
      proposals: answer.proposals,
      toolCalls: answer.toolCalls,
    });
  } catch (error) {
    // A gateway's daily quota (OpenRouter's free models: "free-models-per-day") will not
    // come back in a minute: say so, like the site's own daily limit.
    if (error instanceof Anthropic.RateLimitError && /per[-_ ]day/i.test(error.message)) {
      console.error("assistant gateway daily quota", error.message);
      return fail(429, "limit_all", t.limitAll);
    }
    if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
      return fail(503, "busy", t.busy);
    }
    console.error("assistant failed", error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error);
    return fail(502, "failed", t.failed);
  } finally {
    await recordUsage(usageId, answer);
  }
}
