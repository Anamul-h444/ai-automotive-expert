import mongoose, { type InferSchemaType } from "mongoose";

const documentPageSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: "Document", required: true },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true },
    originalDocumentReference: { type: String, required: true, trim: true, maxlength: 180 },
    pageNumber: { type: Number, required: true, min: 1 },
    extractedText: { type: String, default: "" },
    extractionMethod: { type: String, enum: ["PDF_TEXT", "OCR"], default: undefined },
    processingStatus: { type: String, enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED"], default: "PENDING", index: true },
    ocrConfidence: { type: Number, min: 0, max: 100, default: null },
    errorMessage: { type: String, maxlength: 2000, default: "" },
  },
  { timestamps: true, strict: "throw", autoIndex: false },
);
documentPageSchema.index({ documentId: 1, pageNumber: 1 }, { unique: true, name: "document_page_unique" });
documentPageSchema.index({ vehicleId: 1, documentId: 1, pageNumber: 1 }, { name: "vehicle_document_pages" });
documentPageSchema.index({ documentId: 1, processingStatus: 1, pageNumber: 1 }, { name: "document_page_processing" });

export type DocumentPageRecord = InferSchemaType<typeof documentPageSchema> & { _id: mongoose.Types.ObjectId };
const DocumentPage = (mongoose.models.DocumentPage as mongoose.Model<DocumentPageRecord>) || mongoose.model<DocumentPageRecord>("DocumentPage", documentPageSchema);
export default DocumentPage;
