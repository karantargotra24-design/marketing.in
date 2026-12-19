import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { supportsServerFallback } from "@/lib/aiModels";
import { withoutAiGateway } from "@/lib/env";

export const DEFAULT_MODEL = "claude-opus-5-5"; // Claude default when an agent picks Claude without a model
export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ChatResult =
  | { ok: true; text: string; model: string; tokensIn: number; tokensOut: number; durationMs: number }
  | { ok: false; error: string; retryable: boolean };

/** Only a key the owner set counts: Netlify AI Gateway credentials (billed to Netlify credits) are ignored, see withoutAiGateway. */
export const anthropicConfigured = () => Boolean(withoutAiGateway().ANTHROPIC_API_KEY?.trim());

let client: Anthropic | null = null;
const getClient = () => {
  const env = withoutAiGateway();
  // baseURL is explicit so the SDK never falls back to an injected gateway URL.
  return (client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || "https://api.anthropic.com", maxRetries: 2, timeout: 120_000 }));
};

/**
 * One Messages API call. Server-side refusal fallback is on (the API re-runs a declined request
 * on a fallback model chosen by refusal category); the final stop_reason is still checked.
 */
export async function chat(system: string, messages: ChatTurn[], opts: { model?: string; effort?: "low" | "medium" | "high"; maxTokens?: number } = {}): Promise<ChatResult> {
  if (!anthropicConfigured()) return { ok: false, error: "ANTHROPIC_API_KEY is not set on the server", retryable: false };
  const started = Date.now();
  try {
    const model = opts.model || DEFAULT_MODEL;
    const res = await getClient().beta.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 16000,
      // Refusal fallback where the model supports it (Opus/Sonnet); Haiku has no server-side fallback.
      ...(supportsServerFallback(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
      output_config: { effort: opts.effort ?? "medium" },
      cache_control: { type: "ephemeral" },
      system,
      messages,
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);
    if (res.stop_reason === "refusal") return { ok: false, error: "The model declined this request. Rephrase it and try again.", retryable: false };
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    return { ok: true, text: text || "(empty response)", model: res.model, tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens, durationMs: Date.now() - started };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "The Anthropic API key was rejected", retryable: false };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: "Rate limited by the AI provider. Try again in a minute.", retryable: true };
    if (e instanceof Anthropic.BadRequestError) return { ok: false, error: `AI request rejected: ${e.message}`, retryable: false };
    if (e instanceof Anthropic.APIError) return { ok: false, error: `AI provider error ${e.status ?? ""}`.trim(), retryable: true };
    return { ok: false, error: "Could not reach the AI provider", retryable: true };
  }
}

/** Cheap connectivity check for the Integration Center (lists models; no tokens billed). */
export async function testAnthropic(): Promise<{ ok: boolean; detail: string }> {
  if (!anthropicConfigured()) return { ok: false, detail: "ANTHROPIC_API_KEY is not set" };
  try {
    const page = await getClient().models.list({ limit: 1 });
    return { ok: true, detail: `Connected. Example model: ${page.data[0]?.id ?? "n/a"}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Anthropic.APIError ? `HTTP ${e.status}: ${e.message}` : "Network error" };
  }
}
