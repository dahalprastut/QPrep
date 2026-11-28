/** AI providers a learner can connect with their own API key. Safe to import from client components (no secrets). */
export type ProviderId = "deepseek" | "qwen" | "claude" | "openai" | "kimi";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  /** "openai" = OpenAI-style chat/completions API; "anthropic" = Claude Messages API through the official SDK. */
  kind: "openai" | "anthropic";
  baseUrl: string;
  /** Mainland-China endpoint, for keys issued there. Stored as provider "<id>-cn". */
  baseUrlCn?: string;
  /** Tried in order against the provider's model list when a key is saved. */
  preferred: string[];
  /** Used when the model list cannot be read. */
  fallbackModel: string;
  keyUrl: string;
  keyHint: string;
};

export const PROVIDERS: ProviderPreset[] = [
  { id: "deepseek", label: "DeepSeek", kind: "openai", baseUrl: "https://api.deepseek.com", preferred: ["deepseek-chat"], fallbackModel: "deepseek-chat", keyUrl: "https://platform.deepseek.com/api_keys", keyHint: "sk-…" },
  { id: "qwen", label: "Qwen", kind: "openai", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", baseUrlCn: "https://dashscope.aliyuncs.com/compatible-mode/v1", preferred: ["qwen-plus", "qwen-plus-latest", "qwen-turbo"], fallbackModel: "qwen-plus", keyUrl: "https://bailian.console.alibabacloud.com/?tab=model#/api-key", keyHint: "sk-…" },
  { id: "claude", label: "Claude", kind: "anthropic", baseUrl: "https://api.anthropic.com", preferred: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"], fallbackModel: "claude-opus-5-5", keyUrl: "https://platform.claude.com/settings/keys", keyHint: "sk-ant-…" },
  { id: "openai", label: "ChatGPT", kind: "openai", baseUrl: "https://api.openai.com/v1", preferred: ["gpt-4.1-mini", "gpt-4o-mini", "gpt-4.1", "gpt-4o"], fallbackModel: "gpt-4o-mini", keyUrl: "https://platform.openai.com/api-keys", keyHint: "sk-…" },
  { id: "kimi", label: "Kimi", kind: "openai", baseUrl: "https://api.moonshot.ai/v1", baseUrlCn: "https://api.moonshot.cn/v1", preferred: ["kimi-k2-turbo-preview", "kimi-k2-0905-preview", "kimi-latest", "moonshot-v1-32k"], fallbackModel: "moonshot-v1-32k", keyUrl: "https://platform.moonshot.ai/console/api-keys", keyHint: "sk-…" },
];

/** Splits a stored provider value such as "qwen-cn" into its preset and region. */
export function parseProvider(stored: string | null | undefined): { preset: ProviderPreset; cn: boolean } | null {
  if (!stored) return null;
  const cn = stored.endsWith("-cn");
  const preset = PROVIDERS.find((p) => p.id === (cn ? stored.slice(0, -3) : stored));
  if (!preset || (cn && !preset.baseUrlCn)) return null;
  return { preset, cn };
}

/** What the header and settings need to know about a learner's AI access. Amounts are in US dollars. */
export type AiStatus =
  | { mode: "mock" } // no shared key on this server and no key of their own: offline heuristics
  | { mode: "own"; provider: string; label: string; model: string; hint: string }
  | { mode: "free"; spent: number; limit: number; remaining: number }
  | { mode: "exhausted"; spent: number; limit: number; reason: "user" | "pool" }
  | { mode: "shared" }; // scripts with no signed-in user

export const OUT_OF_CREDIT = "Your free AI credits have run out. Add your own API key in Settings → AI model to keep using AI features.";
export const POOL_EMPTY = "Free AI credits are not available right now. Add your own API key in Settings → AI model to use AI features.";
