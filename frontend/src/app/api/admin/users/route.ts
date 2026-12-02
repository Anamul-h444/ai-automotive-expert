import { User, UsageCounter } from "@/lib/server/models";
import { ok, route } from "@/lib/server/http";
import { usageDay } from "@/lib/server/usage";
import { accessPolicy } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  const q = (request.nextUrl.searchParams.get("q") || "").trim().slice(0, 80);
  const filter = q ? { $or: [{ name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }, { email: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }] } : {};
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const usage = await UsageCounter.find({ day: usageDay(), key: { $in: users.map((u) => `user:${u._id}`) } }).lean();
  const today = new Map(usage.map((u) => [u.key, u.count]));
  const policy = accessPolicy();
  return ok(users.map((u) => ({ ...u, todayCount: today.get(`user:${u._id}`) || 0, effectiveLimit: u.role === "admin" ? null : u.dailyLimit ?? policy.userDailyLimit })), { meta: { policy } });
}, { admin: true });
