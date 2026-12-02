import mongoose, { type InferSchemaType } from "mongoose";

const vehicleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    manufacturer: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    model: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    variant: { type: String, trim: true, maxlength: 80, default: "" },
    year: { type: Number, required: true, min: 1886, max: new Date().getFullYear() + 1, validate: Number.isInteger },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
  },
  { timestamps: true, strict: "throw" },
);
vehicleSchema.index({ manufacturer: 1, model: 1, year: 1 });

export type VehicleRecord = InferSchemaType<typeof vehicleSchema> & { _id: mongoose.Types.ObjectId };
const Vehicle = (mongoose.models.Vehicle as mongoose.Model<VehicleRecord>) || mongoose.model<VehicleRecord>("Vehicle", vehicleSchema);
export default Vehicle;
