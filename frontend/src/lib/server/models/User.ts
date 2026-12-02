import mongoose, { type InferSchemaType } from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ["reader", "admin"], default: "reader" },
    status: { type: String, enum: ["active", "pending", "blocked"], default: "active" },
    organization: { type: String, trim: true, maxlength: 120, default: "" },
    dailyLimit: { type: Number, min: 0, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, strict: "throw", autoIndex: false },
);
userSchema.index({ email: 1 }, { unique: true, name: "user_email_unique" });

export type UserRecord = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };
const User = (mongoose.models.User as mongoose.Model<UserRecord>) || mongoose.model<UserRecord>("User", userSchema);
export default User;
