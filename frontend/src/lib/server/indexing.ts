import mongoose from "mongoose";
import { VehicleDocument, DocumentPage, DocumentChunk } from "./models";
import { CHUNKER_VERSION, chunkPageText, sha256 } from "./chunker";
import { aiConfig, embedTexts, embeddingsEnabled } from "./embeddings";

const STALE_INDEXING_MS = 30 * 60 * 1000;
const running = new Set<string>();

/** Fire-and-forget indexing used after extraction completes. */
export function scheduleIndexing(documentId: string) {
  setImmediate(() => { void indexDocument(documentId).catch((error) => console.error("Indexing failed:", error.message)); });
}

export async function claimIndexing(documentId: string) {
  const staleBefore = new Date(Date.now() - STALE_INDEXING_MS);
  return VehicleDocument.findOneAndUpdate(
    { _id: documentId, processingStatus: { $ne: "PROCESSING" }, $or: [{ indexingStatus: { $ne: "INDEXING" } }, { indexStartedAt: { $lt: staleBefore } }] },
    { $set: { indexingStatus: "INDEXING", indexStartedAt: new Date(), indexCompletedAt: null, indexError: "" } },
    { new: true },
  ).lean();
}

/**
 * Build a new index generation for one manual. Chunks are written under a deterministic revision; the
 * Document.activeIndexRevision pointer is switched only after every chunk is stored, so searches never see a
 * half-built manual. Unchanged chunks reuse stored embeddings (no repeat provider charges).
 */
export async function indexDocument(documentId: string, { alreadyClaimed = false } = {}) {
  if (running.has(documentId)) return;
  running.add(documentId);
  try {
    const claimed = alreadyClaimed ? await VehicleDocument.findById(documentId).lean() : await claimIndexing(documentId);
    if (!claimed) return;
    const pages = await DocumentPage.find({ documentId, processingStatus: "COMPLETED" }).select("_id pageNumber extractedText extractionMethod ocrConfidence").sort({ pageNumber: 1 }).lean();
    const wantVectors = embeddingsEnabled();
    const embeddingModel = aiConfig()?.embeddingModel || "";
    const recipe = [String(documentId), String(claimed.vehicleId), CHUNKER_VERSION, wantVectors ? `${embeddingModel}:${aiConfig()?.embeddingDimensions || "native"}` : "lexical", ...pages.map((p) => `${p.pageNumber}:${sha256(p.extractedText || "")}`)].join("|");
    let revision = sha256(recipe).slice(0, 24);

    const planned = pages.flatMap((page) => chunkPageText(page.extractedText || "").map((chunk) => ({ page, chunk })));
    if (!planned.length) {
      await VehicleDocument.updateOne({ _id: documentId }, { $set: { indexingStatus: "EMPTY", indexCompletedAt: new Date(), indexedChunkCount: 0, indexError: pages.length ? "Extract করা text-এ কোনো লেখা পাওয়া যায়নি।" : "আগে PDF process করুন।" } });
      return;
    }

    const activeCount = claimed.activeIndexRevision === revision ? await DocumentChunk.countDocuments({ documentId, indexRevision: revision }) : 0;
    if (activeCount === planned.length) {
      await VehicleDocument.updateOne({ _id: documentId }, { $set: { indexingStatus: claimed.failedPages ? "PARTIAL" : "READY", indexCompletedAt: new Date(), indexedChunkCount: activeCount } });
      return;
    }

    let vectors: (number[] | null)[] = planned.map(() => null);
    let mode: "HYBRID" | "LEXICAL" = "LEXICAL";
    let dimensions = 0;
    let warning = "";
    if (wantVectors) {
      try {
        const reusable = new Map<string, number[]>();
        const previous = await DocumentChunk.find({ documentId, embeddingModel }).select("+embedding contentHash").lean();
        const wantedSize = aiConfig()?.embeddingDimensions;
        for (const chunk of previous) if (chunk.embedding?.length && (!wantedSize || chunk.embedding.length === wantedSize)) reusable.set(chunk.contentHash, chunk.embedding as number[]);
        const missing = planned.map((item, i) => ({ i, hash: item.chunk.contentHash, text: item.chunk.text })).filter((item) => !reusable.has(item.hash));
        const fresh = missing.length ? await embedTexts(missing.map((m) => m.text)) : [];
        missing.forEach((item, k) => reusable.set(item.hash, fresh[k]));
        vectors = planned.map((item) => reusable.get(item.chunk.contentHash) || null);
        const sizes = new Set(vectors.map((v) => v?.length || 0));
        if (sizes.size !== 1 || sizes.has(0)) throw new Error("Embedding-এর আকার মেলেনি — আবার Re-index করুন।");
        dimensions = [...sizes][0];
        mode = "HYBRID";
      } catch (error) {
        warning = `Semantic embedding তৈরি করা যায়নি (${(error as Error).message}). শুধু keyword search চালু আছে।`;
        revision = sha256(`${recipe}|lexical-fallback`).slice(0, 24);
      }
    }

    const operations = planned.map(({ page, chunk }, i) => {
      const chunkKey = sha256([documentId, revision, page.pageNumber, chunk.chunkIndex, chunk.contentHash].join("|"));
      return {
        updateOne: {
          filter: { chunkKey },
          update: {
            $set: {
              chunkKey, documentId: new mongoose.Types.ObjectId(documentId), documentPageId: page._id, vehicleId: claimed.vehicleId,
              pageNumber: page.pageNumber, chunkIndex: chunk.chunkIndex, startOffset: chunk.startOffset, endOffset: chunk.endOffset,
              text: chunk.text, contentHash: chunk.contentHash, tokenCount: chunk.tokenCount, identifierTerms: chunk.identifierTerms,
              extractionMethod: page.extractionMethod || null, ocrConfidence: page.ocrConfidence ?? null,
              chunkerVersion: CHUNKER_VERSION, indexRevision: revision,
              embeddingModel: mode === "HYBRID" ? embeddingModel : null,
              embeddingDimensions: mode === "HYBRID" ? dimensions : 0,
              ...(mode === "HYBRID" && vectors[i] ? { embedding: vectors[i] } : {}),
              indexStatus: "READY" as const,
            },
            ...(mode === "HYBRID" ? {} : { $unset: { embedding: 1 as const } }),
          },
          upsert: true,
        },
      };
    });
    for (let i = 0; i < operations.length; i += 200) await DocumentChunk.bulkWrite(operations.slice(i, i + 200), { ordered: false });

    // Cut over: only now does search see the new generation.
    const current = await VehicleDocument.findById(documentId).select("activeIndexRevision failedPages").lean();
    const previousRevision = current?.activeIndexRevision && current.activeIndexRevision !== revision ? current.activeIndexRevision : null;
    await VehicleDocument.updateOne({ _id: documentId }, {
      $set: {
        activeIndexRevision: revision, previousIndexRevision: previousRevision, targetIndexRevision: null,
        indexingStatus: warning || current?.failedPages ? "PARTIAL" : "READY", indexMode: mode,
        indexCompletedAt: new Date(), indexedChunkCount: planned.length, indexError: warning,
      },
    });
    const keep = [revision, previousRevision].filter(Boolean) as string[];
    await DocumentChunk.deleteMany({ documentId, indexRevision: { $nin: keep } });
  } catch (error) {
    await VehicleDocument.updateOne({ _id: documentId }, { $set: { indexingStatus: "FAILED", indexCompletedAt: new Date(), indexError: (error as Error).message.slice(0, 2000) } }).catch(() => {});
    throw error;
  } finally {
    running.delete(documentId);
  }
}
