import mongoose, { type InferSchemaType } from "mongoose";
import { DOCUMENT_TYPES } from "@/lib/shared/constants";

const STATUS = ["PENDING", "PROCESSING", "COMPLETED", "FAILED"] as const;
export const INDEXING_STATUS = ["EMPTY", "INDEXING", "READY", "PARTIAL", "FAILED"] as const;

const documentSchema = new mongoose.Schema(
  {
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 180 },
    manufacturer: { type: String, required: true, trim: true, maxlength: 100 },
    vehicleModel: { type: String, required: true, trim: true, maxlength: 100 },
    documentType: { type: String, required: true, enum: DOCUMENT_TYPES, index: true },
    version: { type: String, trim: true, maxlength: 80, default: "1.0" },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    originalFileName: { type: String, required: true, trim: true, maxlength: 180 },
    storedFileName: { type: String, required: true, unique: true, immutable: true },
    mimeType: { type: String, required: true, enum: ["application/pdf"], default: "application/pdf" },
    fileSize: { type: Number, required: true, min: 1, max: 50 * 1024 * 1024 },
    pageCount: { type: Number, min: 1, default: null },
    // PDF text extraction / OCR (Milestone 3)
    processingStatus: { type: String, enum: STATUS, default: "PENDING", index: true },
    processingStartedAt: { type: Date, default: null },
    processingCompletedAt: { type: Date, default: null },
    totalPages: { type: Number, min: 0, default: 0 },
    processedPages: { type: Number, min: 0, default: 0 },
    failedPages: { type: Number, min: 0, default: 0 },
    progressPercentage: { type: Number, min: 0, max: 100, default: 0 },
    processingError: { type: String, maxlength: 2000, default: "" },
    // Knowledge index (Milestone 4) — separate from extraction status on purpose.
    indexingStatus: { type: String, enum: INDEXING_STATUS, default: "EMPTY" },
    indexMode: { type: String, enum: ["HYBRID", "LEXICAL", null], default: null },
    indexStartedAt: { type: Date, default: null },
    indexCompletedAt: { type: Date, default: null },
    indexError: { type: String, maxlength: 2000, default: "" },
    indexedChunkCount: { type: Number, min: 0, default: 0 },
    activeIndexRevision: { type: String, default: null },
    previousIndexRevision: { type: String, default: null },
    targetIndexRevision: { type: String, default: null },
    storageProvider: { type: String, required: true, enum: ["local"], default: "local" },
    storagePath: { type: String, required: true, unique: true, immutable: true },
    uploadedAt: { type: Date, default: Date.now, immutable: true },
  },
  { timestamps: true, strict: "throw", autoIndex: false },
);
documentSchema.index({ vehicleId: 1, documentType: 1, uploadedAt: -1 });

export type DocumentRecord = InferSchemaType<typeof documentSchema> & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };
const VehicleDocument = (mongoose.models.Document as mongoose.Model<DocumentRecord>) || mongoose.model<DocumentRecord>("Document", documentSchema);
export default VehicleDocument;
