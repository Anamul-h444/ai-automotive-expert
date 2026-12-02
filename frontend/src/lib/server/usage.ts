import { UsageCounter } from "./models";

export function usageDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: process.env.USAGE_TIMEZONE || "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export type Quota = { allowed: boolean; used: number; limit: number | null; remaining: number | null };

/** Atomically count one question for `key` today. limit null = unlimited. */
export async function consumeQuota(key: string, limit: number | null): Promise<Quota> {
  const day = usageDay();
  if (limit === null) {
    const row = await UsageCounter.findOneAndUpdate({ key, day }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 3 * 86_400_000) } }, { upsert: true, new: true }).lean();
    return { allowed: true, used: row?.count || 1, limit: null, remaining: null };
  }
  if (limit <= 0) return { allowed: false, used: 0, limit, remaining: 0 };
  try {
    const row = await UsageCounter.findOneAndUpdate(
      { key, day, count: { $lt: limit } },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 3 * 86_400_000) } },
      { upsert: true, new: true },
    ).lean();
    return { allowed: true, used: row!.count, limit, remaining: Math.max(0, limit - row!.count) };
  } catch (error) {
    // Duplicate key = the row exists and is already at the limit.
    if ((error as { code?: number }).code === 11000) return { allowed: false, used: limit, limit, remaining: 0 };
    throw error;
  }
}

/** Give a question back (e.g. when the vehicle had to be clarified, or the provider failed). */
export async function refundQuota(key: string) {
  await UsageCounter.updateOne({ key, day: usageDay(), count: { $gt: 0 } }, { $inc: { count: -1 } }).catch(() => {});
}

export async function readQuota(key: string, limit: number | null): Promise<Quota> {
  const row = await UsageCounter.findOne({ key, day: usageDay() }).lean();
  const used = row?.count || 0;
  return { allowed: limit === null || used < limit, used, limit, remaining: limit === null ? null : Math.max(0, limit - used) };
}
