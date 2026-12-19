import "server-only";
import type { ChatResult, ChatTurn } from "./anthropic";

/**
 * Free / open-source models through any OpenAI-compatible Chat Completions API.
 * Default: Groq (free tier, open models). Set FREE_AI_BASE_URL to use another compatible host
 * (e.g. Google Gemini's OpenAI endpoint or OpenRouter), and FREE_AI_MODEL to force one model name there.
 */
export const FREE_AI_DEFAULT_BASE = "https://api.groq.com/openai/v1";
export const freeAiBase = (env: Record<string, string | undefined> = process.env) => (env.FREE_AI_BASE_URL?.trim() || FREE_AI_DEFAULT_BASE).replace(/\/+$/, "");
export const freeAiConfigured = () => Boolean(process.env.FREE_AI_API_KEY?.trim());
/** The provider's own model name for a "free:" model id (FREE_AI_MODEL overrides every free agent). */
export const freeModelName = (id: string, env: Record<string, string | undefined> = process.env) => env.FREE_AI_MODEL?.trim() || id.replace(/^free:/, "");

/** Free tiers meter tokens per minute and count max_tokens against it, so replies are capped. */
const MAX_OUT = 2048;

/**
 * When the chosen free model is rate-limited or down, retry once on a lighter model that has a much larger free quota
 * (Groq: llama-3.1-8b-instant). FREE_AI_FALLBACK_MODEL overrides it; "off" disables it. Off by default on other hosts
 * and when FREE_AI_MODEL pins one model, since the Groq model name may not exist there.
 */
export const GROQ_FALLBACK_MODEL = "llama-3.1-8b-instant";
export function freeFallbackModel(model: string, env: Record<string, string | undefined> = process.env): string | null {
  const set = env.FREE_AI_FALLBACK_MODEL?.trim();
  if (set) return set.toLowerCase() === "off" || set === model ? null : set;
  if (env.FREE_AI_MODEL?.trim() || freeAiBase(env) !== FREE_AI_DEFAULT_BASE) return null;
  return model === GROQ_FALLBACK_MODEL ? null : GROQ_FALLBACK_MODEL;
}

/** Errors worth trying once more on the fallback model: limits and provider outages, not bad keys or bad requests. */
const fallbackWorthy = (r: ChatResult) => !r.ok && r.retryable;

export async function freeChat(system: string, messages: ChatTurn[], opts: { model: string; maxTokens?: number }): Promise<ChatResult> {
  if (!freeAiConfigured()) return { ok: false, error: "Free AI is not connected: set FREE_AI_API_KEY on the server (Integrations page).", retryable: false };
  const model = freeModelName(opts.model);
  const first = await freeChatOnce(system, messages, model, opts.maxTokens);
  const fallback = fallbackWorthy(first) ? freeFallbackModel(model) : null;
  if (!fallback) return first;
  const second = await freeChatOnce(system, messages, fallback, opts.maxTokens);
  return second.ok ? second : first;
}

async function freeChatOnce(system: string, messages: ChatTurn[], model: string, maxTokens?: number): Promise<ChatResult> {
  const started = Date.now();
  try {
    const res = await fetch(`${freeAiBase()}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.FREE_AI_API_KEY!.trim()}` },
      body: JSON.stringify({ model, max_tokens: Math.min(maxTokens ?? MAX_OUT, MAX_OUT), temperature: 0.4,
        messages: [{ role: "system", content: system }, ...messages] }),
      signal: AbortSignal.timeout(120_000),
    });
    const body = (await res.json().catch(() => null)) as {
      model?: string; error?: { message?: string };
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    } | null;
    if (!res.ok) {
      const msg = body?.error?.message?.slice(0, 200);
      if (res.status === 401 || res.status === 403) return { ok: false, error: "The free AI API key was rejected", retryable: false };
      if (res.status === 404) return { ok: false, error: `Model ${model} is not available on the free AI provider${msg ? `: ${msg}` : ""}`, retryable: false };
      if (res.status === 429 || res.status === 413) return { ok: false, error: "Free AI limit reached (requests or tokens per minute/day). Try again in a minute.", retryable: true };
      if (res.status >= 500) return { ok: false, error: `Free AI provider error ${res.status}`, retryable: true };
      return { ok: false, error: `AI request rejected${msg ? `: ${msg}` : ` (HTTP ${res.status})`}`, retryable: false };
    }
    const text = body?.choices?.[0]?.message?.content?.trim() ?? "";
    return { ok: true, text: text || "(empty response)", model: body?.model ?? model, tokensIn: body?.usage?.prompt_tokens ?? 0,
      tokensOut: body?.usage?.completion_tokens ?? 0, durationMs: Date.now() - started };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "The free AI provider timed out" : "Could not reach the free AI provider", retryable: true };
  }
}
