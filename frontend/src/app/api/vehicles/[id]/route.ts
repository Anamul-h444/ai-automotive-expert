import { Vehicle, VehicleDocument } from "@/lib/server/models";
import { ApiError, assertId, ok, readJson, route } from "@/lib/server/http";
import { parseVehicle } from "@/lib/server/validation";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_request, { params }) => {
  const id = assertId((await params).id, "গাড়ির ID");
  const vehicle = await Vehicle.findById(id).lean();
  if (!vehicle) throw new ApiError("গাড়িটি পাওয়া যায়নি।", 404);
  return ok(vehicle);
});

export const PUT = route<Ctx>(async (request, { params }) => {
  const id = assertId((await params).id, "গাড়ির ID");
  const data = parseVehicle(await readJson(request), { partial: true });
  if (!Object.keys(data).length) throw new ApiError("আপডেট করার তথ্য দিন।");
  const vehicle = await Vehicle.findByIdAndUpdate(id, data, { new: true, runValidators: true, context: "query" });
  if (!vehicle) throw new ApiError("গাড়িটি পাওয়া যায়নি।", 404);
  // Manuals keep a snapshot of manufacturer/model for filters and citations.
  if (data.manufacturer !== undefined || data.model !== undefined) {
    await VehicleDocument.updateMany({ vehicleId: vehicle._id }, { $set: { manufacturer: vehicle.manufacturer, vehicleModel: vehicle.model } });
  }
  return ok(vehicle, { message: "গাড়ির তথ্য আপডেট হয়েছে।" });
}, { admin: true });

export const DELETE = route<Ctx>(async (_request, { params }) => {
  const id = assertId((await params).id, "গাড়ির ID");
  const manuals = await VehicleDocument.countDocuments({ vehicleId: id });
  if (manuals > 0) throw new ApiError(`এই গাড়ির ${manuals}টি ম্যানুয়াল আছে। আগে সেগুলো মুছুন, তারপর গাড়িটি মুছুন।`, 409, "VEHICLE_HAS_DOCUMENTS");
  const vehicle = await Vehicle.findByIdAndDelete(id);
  if (!vehicle) throw new ApiError("গাড়িটি পাওয়া যায়নি।", 404);
  return ok(undefined, { message: "গাড়িটি মুছে ফেলা হয়েছে।" });
}, { admin: true });
