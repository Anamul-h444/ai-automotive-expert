import { Vehicle, VehicleDocument, DocumentPage, DocumentChunk } from "@/lib/server/models";
import { ok, route } from "@/lib/server/http";
import { aiConfig, embeddingsEnabled } from "@/lib/server/embeddings";
import { authMode } from "@/lib/shared/auth";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const [vehicles, documents, pages, ocrPages, chunks, byProcessing, byIndexing, recent] = await Promise.all([
    Vehicle.countDocuments(),
    VehicleDocument.countDocuments(),
    DocumentPage.countDocuments({ processingStatus: "COMPLETED" }),
    DocumentPage.countDocuments({ processingStatus: "COMPLETED", extractionMethod: "OCR" }),
    DocumentChunk.countDocuments(),
    VehicleDocument.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$processingStatus", n: { $sum: 1 } } }]),
    VehicleDocument.aggregate<{ _id: string; n: number }>([{ $group: { _id: { $ifNull: ["$indexingStatus", "EMPTY"] }, n: { $sum: 1 } } }]),
    VehicleDocument.find().sort({ updatedAt: -1 }).limit(6).select("title vehicleModel documentType processingStatus indexingStatus progressPercentage indexedChunkCount updatedAt").lean(),
  ]);
  const ai = aiConfig();
  const toMap = (rows: { _id: string; n: number }[]) => Object.fromEntries(rows.map((r) => [r._id || "UNKNOWN", r.n]));
  return ok({
    counts: { vehicles, documents, pages, ocrPages, chunks },
    processing: toMap(byProcessing),
    indexing: toMap(byIndexing),
    recent,
    system: {
      database: "connected",
      ai: Boolean(ai),
      provider: ai?.provider || null,
      chatModel: ai?.chatModel || "",
      embeddingModel: embeddingsEnabled() ? ai?.embeddingModel || "" : "",
      vectorSearch: process.env.VECTOR_SEARCH || "auto",
      ocrLanguage: process.env.TESSERACT_LANG || "eng",
      tesseractPath: process.env.TESSERACT_PATH ? "custom" : "PATH",
      auth: authMode(),
    },
  });
}, { admin: true });
