import mongoose, { type InferSchemaType } from "mongoose";

/** One chunk always belongs to exactly one PDF page; text is an exact substring of the page text. */
const documentChunkSchema = new mongoose.Schema(
  {
    chunkKey: { type: String, required: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: "Document", required: true },
    documentPageId: { type: mongoose.Schema.Types.ObjectId, ref: "DocumentPage", required: true },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true },
    pageNumber: { type: Number, required: true, min: 1 },
    chunkIndex: { type: Number, required: true, min: 0 },
    startOffset: { type: Number, required: true, min: 0 },
    endOffset: { type: Number, required: true, min: 1 },
    text: { type: String, required: true },
    contentHash: { type: String, required: true },
    tokenCount: { type: Number, min: 0, default: 0 },
    identifierTerms: { type: [String], default: [] },
    extractionMethod: { type: String, enum: ["PDF_TEXT", "OCR", null], default: null },
    ocrConfidence: { type: Number, default: null },
    chunkerVersion: { type: String, required: true },
    indexRevision: { type: String, required: true },
    embeddingModel: { type: String, default: null },
    embeddingDimensions: { type: Number, default: 0 },
    embedding: { type: [Number], default: undefined, select: false },
    indexStatus: { type: String, enum: ["PENDING", "READY", "FAILED"], default: "READY" },
  },
  { timestamps: true, strict: "throw", autoIndex: false },
);
documentChunkSchema.index({ chunkKey: 1 }, { unique: true, name: "chunk_key_unique" });
documentChunkSchema.index({ vehicleId: 1, indexStatus: 1 }, { name: "vehicle_ready_chunks" });
documentChunkSchema.index({ documentId: 1, indexRevision: 1, pageNumber: 1 }, { name: "document_revision_pages" });

export type DocumentChunkRecord = InferSchemaType<typeof documentChunkSchema> & { _id: mongoose.Types.ObjectId };
const DocumentChunk = (mongoose.models.DocumentChunk as mongoose.Model<DocumentChunkRecord>) || mongoose.model<DocumentChunkRecord>("DocumentChunk", documentChunkSchema);
export default DocumentChunk;
