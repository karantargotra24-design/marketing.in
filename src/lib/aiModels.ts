/** Claude models the owner can pick per AI agent (Configure agents). Prices: Anthropic API, USD per million tokens (input / output). */
export const AI_MODELS = [
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5: cheapest, fast", price: "$0.10 / $0.50" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5: balanced", price: "$2 / $10" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5: most capable", price: "$4 / $20" },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];
export const AI_MODEL_IDS = AI_MODELS.map((m) => m.id) as readonly string[];

/** Server-side refusal fallback exists for these models only (Haiku has none; sending it there would be rejected). */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2"]);
export const supportsServerFallback = (model: string) => FALLBACK_MODELS.has(model);

/** Lead scoring runs on every new lead: the cheapest model is the default. Chat agents keep the most capable one. */
export const DEFAULT_AGENT_MODEL: Record<string, AiModelId> = { lead_qualifier: "claude-haiku-5-5" };
