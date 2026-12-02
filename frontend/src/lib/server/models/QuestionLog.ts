import mongoose, { type InferSchemaType } from "mongoose";

/** One row per answered question: powers Insights (usage, unanswered questions, feedback review). */
const questionLogSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    guestKey: { type: String, default: "" },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null },
    vehicleName: { type: String, default: "" },
    question: { type: String, required: true, maxlength: 1500 },
    answer: { type: String, default: "", maxlength: 20_000 },
    sourceCount: { type: Number, default: 0 },
    sources: { type: [{ documentId: String, title: String, pageNumber: Number }], default: [] },
    mode: { type: String, default: "" },
    status: { type: String, enum: ["answered", "evidence", "clarify", "error"], default: "answered" },
    error: { type: String, default: "" },
    latencyMs: { type: Number, default: 0 },
    feedback: { type: String, enum: ["up", "down", null], default: null },
    feedbackComment: { type: String, maxlength: 1000, default: "" },
    reviewed: { type: Boolean, default: false },
  },
  { timestamps: true, autoIndex: false },
);
questionLogSchema.index({ messageId: 1 }, { unique: true, name: "question_message_unique" });
questionLogSchema.index({ createdAt: -1 }, { name: "question_recent" });
questionLogSchema.index({ feedback: 1, createdAt: -1 }, { name: "question_feedback" });

export type QuestionLogRecord = InferSchemaType<typeof questionLogSchema> & { _id: mongoose.Types.ObjectId; createdAt: Date };
const QuestionLog = (mongoose.models.QuestionLog as mongoose.Model<QuestionLogRecord>) || mongoose.model<QuestionLogRecord>("QuestionLog", questionLogSchema);
export default QuestionLog;
