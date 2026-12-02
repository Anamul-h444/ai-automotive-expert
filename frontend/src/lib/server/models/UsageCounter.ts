import mongoose from "mongoose";

const usageCounterSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    day: { type: String, required: true },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { autoIndex: false },
);
usageCounterSchema.index({ key: 1, day: 1 }, { unique: true, name: "usage_key_day" });
usageCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "usage_ttl" });

const UsageCounter = (mongoose.models.UsageCounter as mongoose.Model<{ key: string; day: string; count: number; expiresAt: Date }>) || mongoose.model("UsageCounter", usageCounterSchema);
export default UsageCounter;
