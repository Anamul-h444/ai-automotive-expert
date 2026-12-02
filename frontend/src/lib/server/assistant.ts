import { AiProviderError, aiConfig, callAi, isAiConfigured } from "./embeddings";
import type { SearchResult } from "./retrieval";


export type ChatTurn = { role: "user" | "assistant"; content: string };
type VehicleLite = { _id: unknown; name: string; manufacturer: string; model: string; variant?: string | null; year: number };

const norm = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\s_\-–—./]+/g, "");

/** Find which saved vehicle a question names. Returns all matches so the UI can ask when ambiguous. */
export function detectVehicles<T extends VehicleLite>(question: string, vehicles: T[]) {
  const q = norm(question);
  const scored = vehicles.map((vehicle) => {
    let score = 0;
    const candidates = [vehicle.name, `${vehicle.model}${vehicle.variant || ""}`, vehicle.model].filter((v) => v && norm(v).length >= 3);
    for (const [i, candidate] of candidates.entries()) if (q.includes(norm(candidate))) score = Math.max(score, 3 - i);
    return { vehicle, score };
  }).filter((s) => s.score > 0);
  if (!scored.length) return [];
  const best = Math.max(...scored.map((s) => s.score));
  return scored.filter((s) => s.score === best).map((s) => s.vehicle);
}

/** Turn a (often Bengali) question into English + original search phrasings for the manuals. */
export async function planSearchQueries(question: string, vehicleLabel: string, history: ChatTurn[]) {
  const base = [question];
  if (!isAiConfigured()) return base;
  try {
    const recent = history.slice(-4).map((t) => `${t.role}: ${t.content.slice(0, 400)}`).join("\n");
    const config = aiConfig()!;
    const response = await callAi("/chat/completions", {
      model: config.plannerModel,
      ...config.chatExtras,
      temperature: 0,
      max_tokens: 400,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "You convert a vehicle-maintenance question into search queries for English technical manuals. Resolve pronouns using the conversation. Return JSON {\"queries\":[...]} with 1-3 short English keyword queries (keep part numbers, codes and units exactly). Do not answer the question." },
        { role: "user", content: `Vehicle: ${vehicleLabel}\nConversation:\n${recent || "(none)"}\nQuestion: ${question}` },
      ],
    }, { timeoutMs: 20_000, maxRetries: 1 });
    const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const raw = (payload.choices?.[0]?.message?.content || "{}").replace(/^```(?:json)?\s*|\s*```$/g, "");
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1) || "{}") as { queries?: unknown };
    const extra = Array.isArray(parsed.queries) ? parsed.queries.filter((q): q is string => typeof q === "string" && q.trim().length > 1).map((q) => q.trim().slice(0, 300)) : [];
    return [...new Set([question, ...extra])].slice(0, 4);
  } catch (error) {
    console.error("Query planning failed:", (error as Error).message);
    return base;
  }
}

export function buildAnswerMessages(question: string, vehicleLabel: string, sources: SearchResult[], history: ChatTurn[]) {
  const context = sources.map((s, i) => `[S${i + 1}] ${s.source.title} (${s.source.documentType}${s.source.version ? `, v${s.source.version}` : ""}) — page ${s.source.pageNumber}${s.source.extractionMethod === "OCR" ? " (OCR text, may contain recognition errors)" : ""}\n${s.excerpt}`).join("\n\n---\n\n");
  const system = `You are "AI Automotive Expert", a senior vehicle maintenance and troubleshooting engineer helping military and civilian vehicle technicians.

Rules:
- Selected vehicle: ${vehicleLabel}. Answer ONLY for this vehicle. Never use information about other vehicles.
- Ground every technical fact (specifications, torque values, capacities, part numbers, procedures, intervals) in the SOURCES below and cite them inline like [S1] or [S2][S3]. Never invent numbers or part numbers.
- If the sources do not contain the answer, say clearly that the uploaded manuals for this vehicle do not cover it. You may then add brief general automotive guidance under a heading clearly labelled as general knowledge (not from the manual), without citations, and recommend checking the official manual.
- Reply in the same language as the user's question (Bengali questions → Bengali answer; keep technical terms, part numbers and units in English).
- Be practical: use short headings, numbered steps for procedures, and bullet lists for specifications. Put values in bold.
- Add a short safety note when the task involves lifting, brakes, high pressure, electrical systems, fuel or hot components.
- OCR-derived sources may contain misread characters; mention uncertainty if a value looks garbled.`;
  return [
    { role: "system", content: system },
    ...history.slice(-6).map((t) => ({ role: t.role, content: t.content.slice(0, 2000) })),
    { role: "user", content: `SOURCES:\n${context || "(no matching manual passages were found)"}\n\nQUESTION: ${question}` },
  ];
}

/** Stream answer text deltas from an OpenAI-compatible chat completions endpoint. */
export async function* streamAnswer(messages: { role: string; content: string }[]) {
  const config = aiConfig()!;
  const models = [...new Set([config.chatModel, ...config.fallbackChatModels])];
  let response: Response | null = null;
  let lastError: unknown = null;
  for (const model of models) {
    try {
      response = await callAi("/chat/completions", { model, ...config.chatExtras, temperature: 0.2, stream: true, messages }, { timeoutMs: 60_000, maxRetries: 2 });
      break;
    } catch (error) {
      lastError = error;
      const status = error instanceof AiProviderError ? error.upstreamStatus : 0;
      // Overloaded, rate-limited or unknown model → try the next model; anything else (bad key…) stops here.
      if (![404, 429, 500, 503].includes(status)) throw error;
      console.warn(`Chat model ${model} unavailable (${status}); trying fallback.`);
    }
  }
  if (!response) throw lastError;
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const delta = (JSON.parse(data) as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch { /* ignore keep-alive fragments */ }
    }
  }
}
