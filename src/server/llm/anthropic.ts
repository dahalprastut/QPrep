import Anthropic from "@anthropic-ai/sdk";

/**
 * Claude adapter for learners who connect their own Anthropic key. Uses the official SDK (Messages API).
 * Thinking is left at the model default (adaptive) with low effort: these are short, well-specified tasks.
 * Sampling parameters are not sent: current Claude models reject them.
 */
export type ClaudeMsg = { role: "user" | "assistant"; content: string };
export type ClaudeUsage = { prompt_tokens: number; completion_tokens: number };
export class ClaudeError extends Error {}

const client = (apiKey: string, baseURL?: string) => new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}), maxRetries: 2 });

// Thinking shares the output budget, so the cap is generous; the prompts themselves ask for short answers.
const MAX_TOKENS = 16000;
// Models with a server-side fallback: a request the model's safety classifiers decline is re-run on another model.
const WITH_FALLBACK = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

function params(model: string, system: string, messages: ClaudeMsg[]) {
  const fallback = WITH_FALLBACK.has(model);
  return {
    model,
    max_tokens: MAX_TOKENS,
    system,
    messages,
    output_config: { effort: "low" as const },
    ...(fallback ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {}),
  };
}

function explain(e: unknown): ClaudeError {
  if (e instanceof ClaudeError) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ClaudeError("Your Claude API key was rejected. Check it in Settings → AI model.");
  if (e instanceof Anthropic.NotFoundError) return new ClaudeError("That Claude model is not available for your key. Pick another model in Settings → AI model.");
  if (e instanceof Anthropic.RateLimitError) return new ClaudeError("Claude is rate-limiting your key right now. Try again in a minute.");
  if (e instanceof Anthropic.APIError) return new ClaudeError(`Claude API error ${e.status ?? ""}: ${e.message.slice(0, 200)}`);
  return new ClaudeError(`Claude request failed: ${String(e).slice(0, 200)}`);
}

export async function claudeText(a: { apiKey: string; baseURL?: string; model: string; system: string; messages: ClaudeMsg[] }): Promise<{ text: string; usage: ClaudeUsage }> {
  try {
    const res = await client(a.apiKey, a.baseURL).beta.messages.create(params(a.model, a.system, a.messages));
    if (res.stop_reason === "refusal") throw new ClaudeError("The model declined this request.");
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return { text, usage: { prompt_tokens: res.usage.input_tokens, completion_tokens: res.usage.output_tokens } };
  } catch (e) {
    throw explain(e);
  }
}

export async function* claudeStream(a: { apiKey: string; baseURL?: string; model: string; system: string; messages: ClaudeMsg[]; onUsage: (u: ClaudeUsage) => void }): AsyncGenerator<string> {
  try {
    const stream = client(a.apiKey, a.baseURL).beta.messages.stream(params(a.model, a.system, a.messages));
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
    }
    const final = await stream.finalMessage();
    a.onUsage({ prompt_tokens: final.usage.input_tokens, completion_tokens: final.usage.output_tokens });
    if (final.stop_reason === "refusal") throw new ClaudeError("The model declined this request.");
  } catch (e) {
    throw explain(e);
  }
}

/** Checks a key by listing models (free). Returns the model ids, or throws ClaudeError when the key is rejected. */
export async function claudeModels(apiKey: string, baseURL?: string): Promise<string[]> {
  try {
    const ids: string[] = [];
    for await (const m of client(apiKey, baseURL).models.list()) {
      ids.push(m.id);
      if (ids.length >= 100) break;
    }
    return ids;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw explain(e);
    return [];
  }
}
