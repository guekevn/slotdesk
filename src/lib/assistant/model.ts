import Anthropic from "@anthropic-ai/sdk";

// The model behind the assistant: Claude through the official SDK, or, for tests, a fake
// that follows a script in the question and never calls the API (no key, no cost).

export type ModelRequest = {
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  messages: Anthropic.Beta.BetaMessageParam[];
};
export type ModelReply = Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason" | "model"> & {
  usage: Pick<Anthropic.Beta.BetaUsage, "input_tokens" | "output_tokens">;
};
export type Model = (request: ModelRequest) => Promise<ModelReply>;

const MODEL = process.env.ASSISTANT_MODEL || "claude-opus-5-5";
// Thinking is always on for this model and counts toward max_tokens, so leave room;
// low effort keeps short operational answers short.
const MAX_TOKENS = 4096;

/**
 * An Anthropic-compatible gateway (for example OpenRouter: https://openrouter.ai/api),
 * used instead of the Anthropic API when ASSISTANT_GATEWAY_URL and ASSISTANT_GATEWAY_KEY are
 * set. The key is sent as "Authorization: Bearer"; Anthropic-only options (effort,
 * server-side fallback) are left out, because a gateway or a non-Claude model may refuse them.
 */
function gateway() {
  const baseURL = process.env.ASSISTANT_GATEWAY_URL;
  const authToken = process.env.ASSISTANT_GATEWAY_KEY;
  return baseURL && authToken ? { baseURL, authToken } : null;
}

/** The configured model, or null when the assistant is off (no key and no fake). */
export function getModel(): Model | null {
  if (fakeModelAllowed()) return fakeModel;

  const viaGateway = gateway();
  if (viaGateway) {
    const client = new Anthropic({ ...viaGateway, apiKey: null, maxRetries: 2, timeout: 60_000 });
    return ({ system, tools, messages }) =>
      client.beta.messages.create({ model: MODEL, max_tokens: MAX_TOKENS, system, tools, messages });
  }

  if (!process.env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 60_000 });
  return ({ system, tools, messages }) =>
    client.beta.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system,
      tools,
      messages,
      output_config: { effort: "low" },
      // If a safety classifier declines, the API retries on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
}

/** Whether the assistant can answer here; without it the dashboard shows no assistant at all. */
export function assistantConfigured() {
  return fakeModelAllowed() || Boolean(gateway()) || Boolean(process.env.ANTHROPIC_API_KEY);
}

/** The fake model is for tests only and is refused on the Vercel production deployment. */
export function fakeModelAllowed() {
  return process.env.ASSISTANT_FAKE_MODEL === "1" && process.env.VERCEL_ENV !== "production";
}

/**
 * Fake model. A question that is JSON like
 *   {"fake_tool_calls": [{"name": "list_bookings", "input": {...}}], "fake_rounds": 1}
 * makes it call those tools (`fake_rounds` times, default 1); then it answers with the
 * tool results verbatim. Any other question gets "Fake answer: <question>".
 * {"fake_error": "rate_limit" | "daily_quota"} throws the API error a gateway sends.
 */
const fakeModel: Model = async ({ messages }) => {
  const usage = { input_tokens: 0, output_tokens: 0 };
  const reply = (content: Anthropic.Beta.BetaContentBlock[], stop: Anthropic.Beta.BetaStopReason): ModelReply => ({
    content,
    stop_reason: stop,
    model: "fake",
    usage,
  });
  const text = (t: string) => reply([{ type: "text", text: t, citations: null }], "end_turn");

  const questionIndex = messages.findLastIndex((m) => m.role === "user" && typeof m.content === "string");
  const question = messages[questionIndex]?.content as string;
  const roundsDone = messages.slice(questionIndex).filter((m) => m.role === "assistant").length;
  let script: { fake_tool_calls?: { name: string; input: unknown }[]; fake_rounds?: number; fake_error?: string } | null = null;
  try {
    script = JSON.parse(question);
  } catch {
    // An ordinary question.
  }
  if (script?.fake_error) {
    const message = script.fake_error === "daily_quota" ? "Rate limit exceeded: free-models-per-day" : "Rate limit exceeded";
    throw new Anthropic.RateLimitError(429, { type: "error", error: { type: "rate_limit_error", message } }, message, new Headers());
  }
  if (!script?.fake_tool_calls) return text(`Fake answer: ${question}`);

  if (roundsDone < (script.fake_rounds ?? 1)) {
    return reply(
      script.fake_tool_calls.map((call, i) => ({
        type: "tool_use",
        id: `toolu_fake_${roundsDone}_${i}`,
        name: call.name,
        input: call.input,
      })),
      "tool_use",
    );
  }
  const results = messages
    .slice(questionIndex)
    .flatMap((m) => (m.role === "user" && Array.isArray(m.content) ? m.content : []))
    .flatMap((block) =>
      block.type === "tool_result" ? [{ error: block.is_error ?? false, content: block.content }] : [],
    );
  return text(`Tool results: ${JSON.stringify(results)}`);
};
