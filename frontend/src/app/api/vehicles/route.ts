import { Vehicle, VehicleDocument } from "@/lib/server/models";
import { ok, readJson, route } from "@/lib/server/http";
import { parseVehicle } from "@/lib/server/validation";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const [vehicles, counts] = await Promise.all([
    Vehicle.find().sort({ createdAt: -1 }).lean(),
    VehicleDocument.aggregate<{ _id: unknown; manuals: number; indexed: number; chunks: number }>([
      { $group: { _id: "$vehicleId", manuals: { $sum: 1 }, indexed: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$activeIndexRevision", null] }, null] }, 1, 0] } }, chunks: { $sum: { $ifNull: ["$indexedChunkCount", 0] } } } },
    ]),
  ]);
  const byVehicle = new Map(counts.map((c) => [String(c._id), c]));
  return ok(vehicles.map((v) => {
    const c = byVehicle.get(String(v._id));
    return { ...v, manualCount: c?.manuals || 0, indexedManualCount: c?.indexed || 0, chunkCount: c?.chunks || 0 };
  }));
}, {});

export const POST = route(async (request) => {
  const vehicle = await Vehicle.create(parseVehicle(await readJson(request)));
  return ok(vehicle, { status: 201, message: "গাড়ি যোগ করা হয়েছে।" });
}, { admin: true });
