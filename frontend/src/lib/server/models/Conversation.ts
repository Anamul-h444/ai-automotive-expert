import mongoose, { type InferSchemaType } from "mongoose";

const sourceSchema = new mongoose.Schema({
  id: String, documentId: String, title: String, originalFileName: String, documentType: String, version: String, vehicleModel: String,
  pageNumber: Number, pdfPageUrl: String, excerpt: String, extractionMethod: String, ocrConfidence: Number, matchedBy: [String],
}, { _id: false });

const vehicleRefSchema = new mongoose.Schema({ _id: { type: String }, name: String, model: String, manufacturer: String, year: Number });

const messageSchema = new mongoose.Schema({
  id: { type: String, required: true },
  role: { type: String, enum: ["user", "assistant"], required: true },
  content: { type: String, default: "", maxlength: 20_000 },
  sources: { type: [sourceSchema], default: undefined },
  vehicle: { type: vehicleRefSchema, default: undefined },
  evidenceOnly: { type: Boolean, default: undefined },
  feedback: { type: String, enum: ["up", "down", null], default: undefined },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

/** Server-side chat history for signed-in users (guests keep history in their browser). */
const conversationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, trim: true, maxlength: 120, default: "নতুন কথোপকথন" },
    vehicleId: { type: String, default: "" },
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true, autoIndex: false },
);
conversationSchema.index({ userId: 1, updatedAt: -1 }, { name: "user_conversations" });

export type ConversationRecord = InferSchemaType<typeof conversationSchema> & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };
const Conversation = (mongoose.models.Conversation as mongoose.Model<ConversationRecord>) || mongoose.model<ConversationRecord>("Conversation", conversationSchema);
export default Conversation;
