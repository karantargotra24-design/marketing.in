/**
 * Models the owner can pick per AI agent (Configure agents).
 * "free:" models are open-source models served through an OpenAI-compatible API (Groq by default, free tier);
 * Claude models need a paid Anthropic key. Claude prices: USD per million tokens (input / output).
 */
export type AiProvider = "free_ai" | "anthropic";
export const AI_MODELS = [
  { id: "free:openai/gpt-oss-120b", provider: "free_ai", label: "GPT-OSS 120B (open-source): best free model", price: "Free tier" },
  { id: "free:llama-3.3-70b-versatile", provider: "free_ai", label: "Llama 3.3 70B (open-source)", price: "Free tier" },
  { id: "free:llama-3.1-8b-instant", provider: "free_ai", label: "Llama 3.1 8B (open-source): fastest", price: "Free tier" },
  { id: "claude-haiku-5-5", provider: "anthropic", label: "Claude Haiku 5.5: cheapest Claude", price: "$0.10 / $0.50 per M tokens" },
  { id: "claude-sonnet-5-5", provider: "anthropic", label: "Claude Sonnet 5.5: balanced", price: "$2 / $10 per M tokens" },
  { id: "claude-opus-5-5", provider: "anthropic", label: "Claude Opus 5.5: most capable", price: "$4 / $20 per M tokens" },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];
export const AI_MODEL_IDS = AI_MODELS.map((m) => m.id) as readonly string[];

export const providerOf = (model: string): AiProvider => (model.startsWith("free:") ? "free_ai" : "anthropic");

/** Default for new agents: the best free model. Owners can switch any agent to Claude once they buy credits. */
export const DEFAULT_MODEL: AiModelId = "free:openai/gpt-oss-120b";

/** Server-side refusal fallback exists for these models only (Haiku has none; sending it there would be rejected). */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2"]);
export const supportsServerFallback = (model: string) => FALLBACK_MODELS.has(model);

/** Lead scoring runs on every new lead: the fastest free model is the default. */
export const DEFAULT_AGENT_MODEL: Record<string, AiModelId> = { lead_qualifier: "free:llama-3.1-8b-instant" };
