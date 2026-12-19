import "server-only";
import { anthropicConfigured, chat as claudeChat, type ChatResult, type ChatTurn } from "./anthropic";
import { freeAiConfigured, freeChat } from "./freeAi";
import { DEFAULT_MODEL, providerOf } from "@/lib/aiModels";

export { DEFAULT_MODEL };
export type { ChatTurn, ChatResult };

/** Any AI provider connected (free open-source models or Claude). */
export const aiConfigured = () => freeAiConfigured() || anthropicConfigured();
/** The chosen model's provider has credentials. */
export const modelConfigured = (model: string) => (providerOf(model) === "free_ai" ? freeAiConfigured() : anthropicConfigured());
export const AI_SETUP_HINT = "Set FREE_AI_API_KEY (free, open-source models) or ANTHROPIC_API_KEY on the server: see Integrations.";

/** Routes a chat to the model's provider. */
export async function chat(system: string, messages: ChatTurn[], opts: { model?: string; effort?: "low" | "medium" | "high"; maxTokens?: number } = {}): Promise<ChatResult & { provider: string }> {
  const model = opts.model || DEFAULT_MODEL;
  const provider = providerOf(model);
  const r = provider === "free_ai" ? await freeChat(system, messages, { model, maxTokens: opts.maxTokens }) : await claudeChat(system, messages, { ...opts, model });
  return { ...r, provider };
}
