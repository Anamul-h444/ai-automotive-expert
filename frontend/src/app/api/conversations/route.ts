import { Conversation } from "@/lib/server/models";
import mongoose from "mongoose";
import { ok, route } from "@/lib/server/http";
import { requireUserId } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const userId = await requireUserId(request);
  const rows = await Conversation.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $sort: { updatedAt: -1 } },
    { $limit: 100 },
    { $project: { title: 1, vehicleId: 1, updatedAt: 1, messageCount: { $size: "$messages" } } },
  ]);
  return ok(rows);
});
