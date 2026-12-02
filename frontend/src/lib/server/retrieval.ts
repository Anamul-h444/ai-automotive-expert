import mongoose from "mongoose";
import { VehicleDocument, DocumentChunk, Vehicle } from "./models";
import { embedTexts, embeddingsEnabled, embeddingModelName } from "./embeddings";
import { extractIdentifierTerms } from "./chunker";

const RRF_K = 60;
const VECTOR_INDEX = process.env.ATLAS_VECTOR_INDEX || "document_chunks_vector_v1";
const atlasState = { unavailableUntil: 0 };

export type SearchFilters = { documentType?: string; documentId?: string };
export type SearchResult = {
  chunkId: string;
  excerpt: string;
  score: number;
  matchedBy: ("semantic" | "lexical" | "identifier")[];
  source: {
    documentId: string; title: string; originalFileName: string; manufacturer: string; vehicleModel: string;
    documentType: string; version: string; pageNumber: number; pdfPageUrl: string; extractionMethod: string | null; ocrConfidence: number | null;
  };
};

/** Unicode-aware tokenizer (works for Bengali and English). */
export function tokenize(text: string) {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}\p{M}]+(?:[-.][\p{L}\p{N}]+)*/gu) || []).filter((t) => t.length > 1 || /\d/.test(t));
}

const STOP = new Set(["the", "and", "for", "with", "what", "how", "is", "are", "of", "to", "in", "on", "a", "an", "my", "kí", "কী", "কি", "কত", "এর", "করে", "কিভাবে", "কীভাবে", "বলো", "বলুন", "সম্পর্কে", "এবং", "ও", "এই", "জন্য"]);

type ChunkLite = { _id: mongoose.Types.ObjectId; documentId: mongoose.Types.ObjectId; pageNumber: number; text: string; identifierTerms: string[]; extractionMethod?: string | null; ocrConfidence?: number | null };

/** BM25 over the vehicle's active chunks. */
export function bm25Rank(chunks: { text: string }[], queryText: string, limit = 30) {
  const queryTerms = [...new Set(tokenize(queryText).filter((t) => !STOP.has(t)))];
  if (!queryTerms.length || !chunks.length) return [] as { index: number; score: number }[];
  const docs = chunks.map((c) => tokenize(c.text));
  const avg = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const term of queryTerms) df.set(term, docs.reduce((n, d) => n + (d.some((t) => t === term || (term.length > 4 && t.startsWith(term))) ? 1 : 0), 0));
  const scored = docs.map((tokens, index) => {
    let score = 0;
    for (const term of queryTerms) {
      const n = df.get(term) || 0;
      if (!n) continue;
      const tf = tokens.filter((t) => t === term || (term.length > 4 && t.startsWith(term))).length;
      if (!tf) continue;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (tokens.length / avg))));
    }
    return { index, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

function cosine(a: number[], b: number[]) {
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

async function atlasVectorCandidates(vehicleId: mongoose.Types.ObjectId, vector: number[], limit: number) {
  if (process.env.VECTOR_SEARCH === "local" || Date.now() < atlasState.unavailableUntil) return null;
  try {
    const rows = await DocumentChunk.aggregate([
      { $vectorSearch: { index: VECTOR_INDEX, path: "embedding", queryVector: vector, numCandidates: Math.max(100, limit * 10), limit: limit * 2, filter: { vehicleId } } },
      { $project: { _id: 1, documentId: 1, indexRevision: 1, score: { $meta: "vectorSearchScore" } } },
    ]);
    return rows as { _id: mongoose.Types.ObjectId; documentId: mongoose.Types.ObjectId; indexRevision: string; score: number }[];
  } catch (error) {
    if (process.env.VECTOR_SEARCH === "atlas") throw error;
    atlasState.unavailableUntil = Date.now() + 10 * 60 * 1000; // fall back to in-app cosine for a while
    return null;
  }
}

/**
 * Vehicle-scoped hybrid retrieval. The vehicle filter is applied in every branch and is never widened.
 * Only chunks belonging to each manual's activeIndexRevision are returned.
 */
export async function searchVehicle(vehicleId: string, queries: string[], options: { limit?: number; filters?: SearchFilters } = {}) {
  const limit = Math.min(Math.max(options.limit || 6, 1), 12);
  const vehicleObjectId = new mongoose.Types.ObjectId(vehicleId);
  const docFilter: Record<string, unknown> = { vehicleId: vehicleObjectId, activeIndexRevision: { $ne: null } };
  if (options.filters?.documentType) docFilter.documentType = options.filters.documentType;
  if (options.filters?.documentId) docFilter._id = new mongoose.Types.ObjectId(options.filters.documentId);
  const documents = await VehicleDocument.find(docFilter).select("title originalFileName manufacturer vehicleModel documentType version activeIndexRevision indexMode").lean();
  if (!documents.length) return { results: [] as SearchResult[], mode: "none" as const };
  const docMap = new Map(documents.map((d) => [String(d._id), d]));
  const activeFilter = { vehicleId: vehicleObjectId, indexStatus: "READY", $or: documents.map((d) => ({ documentId: d._id, indexRevision: d.activeIndexRevision })) };

  const chunks = (await DocumentChunk.find(activeFilter).select("_id documentId pageNumber text identifierTerms extractionMethod ocrConfidence").lean()) as unknown as ChunkLite[];
  const byId = new Map(chunks.map((c) => [String(c._id), c]));
  const rankings: { name: "semantic" | "lexical" | "identifier"; ids: string[]; weight: number }[] = [];

  // Lexical (BM25) over every query variant.
  const lexicalScores = new Map<string, number>();
  for (const q of queries) for (const hit of bm25Rank(chunks, q, 40)) {
    const id = String(chunks[hit.index]._id);
    lexicalScores.set(id, Math.max(lexicalScores.get(id) || 0, hit.score));
  }
  rankings.push({ name: "lexical", weight: 1, ids: [...lexicalScores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id) });

  // Exact identifiers (part numbers, fault codes, torque values).
  const wanted = new Set(queries.flatMap((q) => extractIdentifierTerms(q)));
  if (wanted.size) {
    const ids = chunks.filter((c) => c.identifierTerms?.some((t) => wanted.has(t))).map((c) => String(c._id));
    rankings.push({ name: "identifier", weight: 1.5, ids });
  }

  // Semantic.
  let semanticMode: "atlas" | "local" | "off" = "off";
  if (embeddingsEnabled() && documents.some((d) => d.indexMode === "HYBRID")) {
    try {
      const vectors = await embedTexts(queries.slice(0, 3));
      const semanticScores = new Map<string, number>();
      for (const vector of vectors) {
        const atlas = await atlasVectorCandidates(vehicleObjectId, vector, 30);
        if (atlas) {
          semanticMode = "atlas";
          for (const row of atlas) {
            const doc = docMap.get(String(row.documentId));
            if (!doc || doc.activeIndexRevision !== row.indexRevision || !byId.has(String(row._id))) continue;
            semanticScores.set(String(row._id), Math.max(semanticScores.get(String(row._id)) || 0, row.score));
          }
        } else {
          semanticMode = "local";
          const withVectors = await DocumentChunk.find({ ...activeFilter, embeddingModel: embeddingModelName() }).select("_id +embedding").lean();
          for (const row of withVectors) {
            if (!row.embedding?.length || row.embedding.length !== vector.length) continue;
            const score = cosine(vector, row.embedding as number[]);
            semanticScores.set(String(row._id), Math.max(semanticScores.get(String(row._id)) || 0, score));
          }
        }
      }
      rankings.push({ name: "semantic", weight: 1.2, ids: [...semanticScores.entries()].filter(([, s]) => s > 0.2).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id) });
    } catch (error) {
      console.error("Semantic search unavailable:", (error as Error).message);
    }
  }

  // Reciprocal Rank Fusion.
  const fused = new Map<string, { score: number; matchedBy: Set<"semantic" | "lexical" | "identifier"> }>();
  for (const ranking of rankings) ranking.ids.forEach((id, rank) => {
    const entry = fused.get(id) || { score: 0, matchedBy: new Set() };
    entry.score += ranking.weight / (RRF_K + rank + 1);
    entry.matchedBy.add(ranking.name);
    fused.set(id, entry);
  });

  const results: SearchResult[] = [];
  for (const [id, entry] of [...fused.entries()].sort((a, b) => b[1].score - a[1].score)) {
    const chunk = byId.get(id);
    const doc = chunk && docMap.get(String(chunk.documentId));
    if (!chunk || !doc) continue;
    results.push({
      chunkId: id,
      excerpt: chunk.text,
      score: Math.round(entry.score * 10000) / 10000,
      matchedBy: [...entry.matchedBy],
      source: {
        documentId: String(doc._id), title: doc.title, originalFileName: doc.originalFileName, manufacturer: doc.manufacturer,
        vehicleModel: doc.vehicleModel, documentType: doc.documentType, version: doc.version || "", pageNumber: chunk.pageNumber,
        pdfPageUrl: `/api/documents/${doc._id}/file#page=${chunk.pageNumber}`, extractionMethod: chunk.extractionMethod || null, ocrConfidence: chunk.ocrConfidence ?? null,
      },
    });
    if (results.length >= limit) break;
  }
  return { results, mode: semanticMode === "off" ? ("lexical" as const) : (`hybrid-${semanticMode}` as const) };
}

export async function loadVehicleSummary(vehicleId: string) {
  const vehicle = await Vehicle.findById(vehicleId).lean();
  if (!vehicle) return null;
  return { vehicleId: String(vehicle._id), name: vehicle.name, manufacturer: vehicle.manufacturer, model: vehicle.model, variant: vehicle.variant || "", year: vehicle.year };
}

/** Create the Atlas Vector Search index (Atlas only). Safe to call repeatedly. */
export async function ensureAtlasVectorIndex() {
  const collection = DocumentChunk.collection;
  const existing = await collection.listSearchIndexes(VECTOR_INDEX).toArray().catch(() => []);
  if (existing.length) return { created: false, name: VECTOR_INDEX, status: (existing[0] as { status?: string }).status || "UNKNOWN" };
  const sample = await DocumentChunk.findOne({ embeddingDimensions: { $gt: 0 } }).select("embeddingDimensions").lean();
  if (!sample) throw new Error("আগে অন্তত একটি ম্যানুয়াল semantic mode-এ index করুন।");
  await collection.createSearchIndex({
    name: VECTOR_INDEX,
    type: "vectorSearch",
    definition: { fields: [
      { type: "vector", path: "embedding", numDimensions: sample.embeddingDimensions, similarity: "cosine" },
      { type: "filter", path: "vehicleId" },
      { type: "filter", path: "documentId" },
      { type: "filter", path: "indexRevision" },
      { type: "filter", path: "indexStatus" },
    ] },
  });
  atlasState.unavailableUntil = 0;
  return { created: true, name: VECTOR_INDEX, status: "BUILDING" };
}

/** Merge several chunks from the same manual page into one source, keeping rank order. */
export function groupByPage(results: SearchResult[], limit = 6) {
  const groups = new Map<string, SearchResult>();
  for (const result of results) {
    const key = `${result.source.documentId}:${result.source.pageNumber}`;
    const existing = groups.get(key);
    if (!existing) {
      if (groups.size < limit) groups.set(key, { ...result, matchedBy: [...result.matchedBy] });
      continue;
    }
    if (!existing.excerpt.includes(result.excerpt)) existing.excerpt = `${existing.excerpt}\n…\n${result.excerpt}`.slice(0, 6000);
    for (const m of result.matchedBy) if (!existing.matchedBy.includes(m)) existing.matchedBy.push(m);
  }
  return [...groups.values()];
}
