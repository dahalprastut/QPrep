import { db } from "../db";
import { PROVIDERS, parseProvider } from "@/lib/ai-providers";
import { byokBaseUrl, isLocalUrl, underTest } from "../llm/gateway";
import { encryptSecret } from "../llm/secret";
import { claudeModels, ClaudeError } from "../llm/anthropic";

export type SaveKeyResult = { ok: true; model: string; models: string[]; verified: boolean } | { ok: false; error: string };

/** Lists the provider's models with the key (a free request). Throws a readable Error when the key is rejected. */
async function listModels(kind: "openai" | "anthropic", baseUrl: string, apiKey: string): Promise<{ models: string[]; verified: boolean }> {
  if (underTest() && !isLocalUrl(baseUrl)) return { models: [], verified: false };
  if (kind === "anthropic") {
    try {
      const models = await claudeModels(apiKey, process.env.LLM_BYOK_BASE_URL ? baseUrl : undefined);
      return { models, verified: models.length > 0 };
    } catch (e) {
      throw new Error(e instanceof ClaudeError ? e.message : "That key could not be checked.");
    }
  }
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(12000) });
    if (res.status === 401 || res.status === 403) throw new Error("rejected");
    if (!res.ok) return { models: [], verified: false };
    const data = (await res.json()) as { data?: { id?: string }[] };
    const models = (data.data ?? []).map((m) => String(m.id ?? "")).filter(Boolean).slice(0, 300);
    return { models, verified: true };
  } catch (e) {
    if (e instanceof Error && e.message === "rejected") throw new Error("The provider rejected that key. Check that you copied the whole key and picked the right provider and region.");
    return { models: [], verified: false }; // network trouble: keep the key, the first real call will tell
  }
}

/** Stores a learner's own API key (encrypted) after checking it with the provider. */
export async function saveOwnKey(userId: string, o: { provider: string; apiKey: string; model?: string }): Promise<SaveKeyResult> {
  const p = parseProvider(o.provider);
  if (!p) return { ok: false, error: "Pick one of the listed providers." };
  const apiKey = o.apiKey.trim();
  if (apiKey.length < 12 || apiKey.length > 400 || /\s/.test(apiKey)) return { ok: false, error: "That does not look like an API key." };
  let listed: { models: string[]; verified: boolean };
  try {
    listed = await listModels(p.preset.kind, byokBaseUrl(p.preset, p.cn), apiKey);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That key could not be checked." };
  }
  const wanted = o.model?.trim().slice(0, 100);
  const model = wanted || p.preset.preferred.find((m) => listed.models.includes(m)) || p.preset.fallbackModel;
  await db.user.update({ where: { id: userId }, data: { llmProvider: o.provider, llmKeyEnc: encryptSecret(apiKey), llmKeyHint: apiKey.slice(-4), llmModel: model } });
  return { ok: true, model, models: listed.models, verified: listed.verified };
}

export async function setOwnModel(userId: string, model: string) {
  const m = model.trim().slice(0, 100);
  if (m) await db.user.update({ where: { id: userId }, data: { llmModel: m } });
}

export async function removeOwnKey(userId: string) {
  await db.user.update({ where: { id: userId }, data: { llmProvider: null, llmKeyEnc: null, llmKeyHint: null, llmModel: null } });
}

export const providerIds = () => PROVIDERS.flatMap((p) => (p.baseUrlCn ? [p.id, `${p.id}-cn`] : [p.id]));
