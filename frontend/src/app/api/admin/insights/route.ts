import { QuestionLog, User } from "@/lib/server/models";
import { ok, route } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Usage + quality overview: questions per day, unanswered questions, feedback to review. */
export const GET = route(async (request) => {
  const view = request.nextUrl.searchParams.get("view") || "all";
  const since = new Date(Date.now() - 14 * 86_400_000);
  const listFilter: Record<string, unknown> =
    view === "down" ? { feedback: "down" } : view === "nosource" ? { sourceCount: 0, status: { $in: ["answered", "evidence"] } } : view === "errors" ? { status: "error" } : {};
  const [daily, totals, byVehicle, users, list] = await Promise.all([
    QuestionLog.aggregate<{ _id: string; count: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: process.env.USAGE_TIMEZONE || "Asia/Dhaka" } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    QuestionLog.aggregate([{ $group: {
      _id: null, total: { $sum: 1 }, up: { $sum: { $cond: [{ $eq: ["$feedback", "up"] }, 1, 0] } }, down: { $sum: { $cond: [{ $eq: ["$feedback", "down"] }, 1, 0] } },
      noSource: { $sum: { $cond: [{ $and: [{ $eq: ["$sourceCount", 0] }, { $in: ["$status", ["answered", "evidence"]] }] }, 1, 0] } },
      errors: { $sum: { $cond: [{ $eq: ["$status", "error"] }, 1, 0] } }, avgLatency: { $avg: "$latencyMs" },
    } }]),
    QuestionLog.aggregate([{ $match: { vehicleName: { $ne: "" } } }, { $group: { _id: "$vehicleName", count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 6 }]),
    User.countDocuments(),
    QuestionLog.find(listFilter).sort({ createdAt: -1 }).limit(60).select("messageId vehicleName question answer sourceCount sources status error feedback feedbackComment reviewed latencyMs createdAt userId").populate("userId", "name email").lean(),
  ]);
  return ok({ daily, totals: { ...(totals[0] || { total: 0, up: 0, down: 0, noSource: 0, errors: 0, avgLatency: 0 }), users }, byVehicle, list });
}, { admin: true });
