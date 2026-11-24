import mongoose from 'mongoose';

export const DOCUMENT_TYPES = [
  "Owner's Manual",
  "Service Manual",
  "Maintenance Manual",
  "Parts Catalogue",
  "Technical Manual",
  "Troubleshooting Guide",
  "Wiring Diagram",
  "Other",
];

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
    processingStatus: { type: String, enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED"], default: "PENDING", index: true },
    processingStartedAt: { type: Date, default: null },
    processingCompletedAt: { type: Date, default: null },
    totalPages: { type: Number, min: 0, default: 0 },
    processedPages: { type: Number, min: 0, default: 0 },
    failedPages: { type: Number, min: 0, default: 0 },
    progressPercentage: { type: Number, min: 0, max: 100, default: 0 },
    processingError: { type: String, maxlength: 2000, default: "" },
    storageProvider: { type: String, required: true, enum: ["local"], default: "local" },
    storagePath: { type: String, required: true, unique: true, immutable: true },
    uploadedAt: { type: Date, default: Date.now, immutable: true },
  },
  { timestamps: true, strict: "throw", autoIndex: false },
);

documentSchema.index({ vehicleId: 1, documentType: 1, uploadedAt: -1 });
documentSchema.index({ title: "text", originalFileName: "text", manufacturer: "text", vehicleModel: "text" });

const VehicleDocument = mongoose.models.Document || mongoose.model("Document", documentSchema);
export default VehicleDocument;

