import type Anthropic from "@anthropic-ai/sdk";
import type { Model } from "./model";
import { systemPrompt } from "./prompt";
import { runTool, toolsFor, type ProposalCard, type ToolContext, type ToolOutput } from "./tools";

// One assistant answer: the model may call tools (at most MAX_TOOL_CALLS per question),
// then answers in text. It has no tool that changes data; a proposed status change comes
// back as a card that the user must confirm (src/app/api/assistant/confirm).

export const MAX_TOOL_CALLS = 5;

export type ChatTurn = { role: "user" | "assistant"; content: string };
export type Outcome = "answered" | "proposed" | "tool_limit" | "refused" | "truncated";
export type AssistantAnswer = {
  /** null unless the outcome is "answered" or "proposed": the caller shows its own message for the others. */
  reply: string | null;
  /** Cards to show, in order; empty unless the outcome is "proposed". */
  proposals: ProposalCard[];
  outcome: Outcome;
  toolCalls: number;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
};

export async function runAssistant(model: Model, ctx: ToolContext, history: ChatTurn[], now = Date.now()): Promise<AssistantAnswer> {
  const system = systemPrompt(ctx, now);
  const tools = toolsFor(ctx.business.role);
  const messages: Anthropic.Beta.BetaMessageParam[] = history.map((t) => ({ role: t.role, content: t.content }));
  const usage = { inputTokens: 0, outputTokens: 0 };
  let toolCalls = 0;
  let modelName = "";
  const done = (outcome: Outcome, reply: string | null = null): AssistantAnswer => ({
    reply,
    outcome: outcome === "answered" && ctx.proposals.length ? "proposed" : outcome,
    proposals: outcome === "answered" ? ctx.proposals : [],
    toolCalls,
    model: modelName,
    usage,
  });

  // One round per tool call at most, plus one to answer.
  for (let round = 0; round <= MAX_TOOL_CALLS; round++) {
    const response = await model({ system, tools, messages });
    modelName = response.model;
    usage.inputTokens += response.usage.input_tokens;
    usage.outputTokens += response.usage.output_tokens;

    if (response.stop_reason === "refusal") return done("refused");
    if (response.stop_reason === "max_tokens") return done("truncated");
    if (response.stop_reason !== "tool_use") {
      const text = response.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("\n\n")
        .trim();
      return text ? done("answered", text) : done("truncated");
    }

    // Pass the assistant turn back unchanged (thinking blocks included).
    messages.push({ role: "assistant", content: response.content });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    // The calls run at the same time; their cards are kept in the order the model made them.
    const outputs = await Promise.all(
      calls.map(async (call): Promise<ToolOutput> => {
        if (toolCalls >= MAX_TOOL_CALLS) {
          return { content: "Tool call limit reached: answer with what you have.", isError: true };
        }
        toolCalls++;
        return runTool(ctx, call.name, call.input);
      }),
    );
    for (const out of outputs) if (out.proposal) ctx.proposals.push(out.proposal);
    messages.push({
      role: "user",
      content: outputs.map((out, i) => ({ type: "tool_result", tool_use_id: calls[i].id, content: out.content, is_error: out.isError })),
    });
  }
  return done("tool_limit");
}
