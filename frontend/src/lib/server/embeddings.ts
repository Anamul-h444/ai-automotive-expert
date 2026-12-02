/**
 * AI provider configuration. Works with Google Gemini (GEMINI_API_KEY) or any OpenAI-compatible API
 * (OPENAI_API_KEY + optional OPENAI_BASE_URL). Values are read on every call so .env changes apply after restart.
 */
export type AiConfig = {
  provider: "gemini" | "openai" | "openai-compatible";
  apiKey: string;
  baseUrl: string;
  chatModel: string;
  plannerModel: string;
  embeddingModel: string;
  /** Requested embedding size; null = use the model's native size (Gemini). */
  embeddingDimensions: number | null;
  /** Tried in order when the chat model is overloaded or unavailable. */
  fallbackChatModels: string[];
  /** Extra fields added to chat requests (e.g. Gemini thinking level). */
  chatExtras: Record<string, unknown>;
};

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";

export function aiConfig(): AiConfig | null {
  const env = process.env;
  const useGemini = env.AI_PROVIDER === "gemini" || (!!env.GEMINI_API_KEY && env.AI_PROVIDER !== "openai");
  if (useGemini) {
    const apiKey = env.GEMINI_API_KEY || env.OPENAI_API_KEY || "";
    if (!apiKey) return null;
    return {
      provider: "gemini",
      apiKey,
      baseUrl: (env.GEMINI_BASE_URL || GEMINI_BASE).replace(/\/$/, ""),
      chatModel: env.GEMINI_CHAT_MODEL || "gemini-3.8-flash",
      plannerModel: env.GEMINI_PLANNER_MODEL || "gemini-3.5-flash-lite",
      embeddingModel: env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
      embeddingDimensions: env.GEMINI_EMBEDDING_DIMENSIONS ? Number(env.GEMINI_EMBEDDING_DIMENSIONS) : null,
      fallbackChatModels: (env.GEMINI_FALLBACK_MODELS || "gemini-3.6-flash,gemini-flash-latest,gemini-3.5-flash-lite").split(",").map((m) => m.trim()).filter(Boolean),
      chatExtras: { reasoning_effort: env.GEMINI_REASONING_EFFORT || "low" },
    };
  }
  if (!env.OPENAI_API_KEY) return null;
  const custom = Boolean(env.OPENAI_BASE_URL);
  return {
    provider: custom ? "openai-compatible" : "openai",
    apiKey: env.OPENAI_API_KEY,
    baseUrl: (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
    chatModel: env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
    plannerModel: env.OPENAI_PLANNER_MODEL || env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
    embeddingModel: env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
    embeddingDimensions: Number(env.OPENAI_EMBEDDING_DIMENSIONS) || (custom ? null : 1536),
    fallbackChatModels: (env.OPENAI_FALLBACK_MODELS || "").split(",").map((m) => m.trim()).filter(Boolean),
    chatExtras: {},
  };
}

export function isAiConfigured() {
  return aiConfig() !== null;
}
/** Embeddings can be switched off (e.g. Groq has none) with EMBEDDINGS=off. */
export function embeddingsEnabled() {
  return isAiConfigured() && process.env.EMBEDDINGS !== "off";
}
export function embeddingModelName() {
  return aiConfig()?.embeddingModel || "";
}

export class AiProviderError extends Error {
  constructor(message: string, public statusCode = 502, public retryable = false, public upstreamStatus = 0) { super(message); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function callAi(path: string, body: unknown, { timeoutMs = 60_000, maxRetries = 4 } = {}) {
  const config = aiConfig();
  if (!config) throw new AiProviderError("AI provider কনফিগার করা নেই (GEMINI_API_KEY বা OPENAI_API_KEY)।", 503);
  for (let attempt = 0; ; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${config.baseUrl}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.ok) return response;
      const detail = await response.text().catch(() => "");
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < maxRetries) {
        // Free tiers limit requests per minute: honour Retry-After, otherwise back off up to ~20 s.
        const retryAfter = Number(response.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : Math.min(20_000, 1500 * 2 ** attempt));
        continue;
      }
      const message = response.status === 401 || response.status === 403 ? "AI API key সঠিক নয় বা এই key-তে অনুমতি নেই।"
        : response.status === 503 || response.status === 500 ? "AI সার্ভার এই মুহূর্তে অতিরিক্ত ব্যস্ত। একটু পরে আবার চেষ্টা করুন।"
        : response.status === 429 ? "AI provider-এর ফ্রি সীমা (rate limit/quota) শেষ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।"
          : response.status === 404 ? `AI মডেল পাওয়া যায়নি — .env.local-এ মডেলের নাম পরীক্ষা করুন। (${detail.slice(0, 200)})`
            : `AI provider error ${response.status}: ${detail.slice(0, 300)}`;
      if (response.status >= 400) console.error(`AI provider ${response.status} on ${path}:`, detail.slice(0, 300));
      throw new AiProviderError(message, response.status === 401 || response.status === 403 ? 503 : 502, retryable, response.status);
    } catch (error) {
      clearTimeout(timer);
      if (error instanceof AiProviderError) throw error;
      if (attempt < 2) { await sleep(1000 * 2 ** attempt); continue; }
      throw new AiProviderError(`AI provider-এ সংযোগ করা যায়নি: ${(error as Error).message}`, 502, true);
    }
  }
}

const BATCH_SIZE = 64;

/** Returns vectors in input order. All vectors must share one length (validated). */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const config = aiConfig();
  if (!config) throw new AiProviderError("AI provider কনফিগার করা নেই।", 503);
  const vectors: number[][] = [];
  let size = config.embeddingDimensions || 0;
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const body: Record<string, unknown> = { model: config.embeddingModel, input: batch };
    if (config.embeddingDimensions) body.dimensions = config.embeddingDimensions;
    const response = await callAi("/embeddings", body, { maxRetries: 6 });
    const payload = (await response.json()) as { data?: { index: number; embedding: number[] }[] };
    const data = [...(payload.data || [])].sort((a, b) => a.index - b.index);
    if (data.length !== batch.length) throw new AiProviderError("Embedding response-এর সংখ্যা মেলেনি।");
    for (const item of data) {
      const v = item.embedding;
      if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === "number" && Number.isFinite(x))) throw new AiProviderError("Embedding vector সঠিক নয়।");
      if (!size) size = v.length;
      if (v.length !== size) throw new AiProviderError(`Embedding vector-এর আকার ${v.length}, প্রত্যাশিত ${size}।`);
      vectors.push(v);
    }
  }
  return vectors;
}

export async function embedQuery(text: string) {
  return (await embedTexts([text]))[0];
}
