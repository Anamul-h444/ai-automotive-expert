import type { NextRequest } from "next/server";
import { authMode } from "@/lib/shared/auth";
import { ok } from "@/lib/server/http";
import { connectDatabase } from "@/lib/server/db";
import { User } from "@/lib/server/models";
import { accessPolicy, getSession, guestKey } from "@/lib/server/session";
import { readQuota } from "@/lib/server/usage";

export const dynamic = "force-dynamic";

/** Current user, access policy and today's remaining questions. Never fails hard: the UI relies on it. */
export async function GET(request: NextRequest) {
  const session = await getSession(request);
  const policy = accessPolicy();
  const mode = authMode();
  let quota = null;
  let user: { name: string; email?: string; role: string } | null = session ? { name: session.name, role: session.role } : null;
  try {
    await connectDatabase();
    if (session && session.uid !== "root") {
      const record = await User.findById(session.uid).select("name email role status dailyLimit").lean();
      if (!record || record.status !== "active") user = null;
      else {
        user = { name: record.name, email: record.email, role: record.role };
        quota = await readQuota(`user:${session.uid}`, record.role === "admin" ? null : record.dailyLimit ?? policy.userDailyLimit);
      }
    } else if (session?.role === "admin") quota = { allowed: true, used: 0, limit: null, remaining: null };
    else quota = await readQuota(guestKey(request), policy.guestDailyLimit);
  } catch { /* database unavailable: still return policy */ }
  return ok({ mode, admin: mode === "open" || user?.role === "admin", user, policy: { access: policy.access, registration: policy.registration }, quota });
}
