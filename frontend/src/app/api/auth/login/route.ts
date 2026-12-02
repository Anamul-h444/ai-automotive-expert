import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { SESSION_COOKIE, ADMIN_SESSION_MAX_AGE, SESSION_MAX_AGE, authMode, createSessionToken } from "@/lib/shared/auth";
import { connectDatabase } from "@/lib/server/db";
import { User } from "@/lib/server/models";
import { fail } from "@/lib/server/http";
import { verifyPassword } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const attempts = new Map<string, { count: number; until: number }>();

function sessionResponse(token: string, maxAge: number, data: Record<string, unknown>) {
  const response = NextResponse.json({ success: true, message: "লগইন সফল হয়েছে।", data });
  response.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge });
  return response;
}

/** Body {email, password} for user accounts, or {password} alone for the ADMIN_PASSWORD login. */
export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const state = attempts.get(ip);
  if (state && state.count >= 8 && state.until > Date.now()) return fail("অনেকবার ভুল চেষ্টা হয়েছে। ১০ মিনিট পরে আবার চেষ্টা করুন।", 429);
  const failed = (message: string, status = 401) => {
    attempts.set(ip, { count: (state && state.until > Date.now() ? state.count : 0) + 1, until: Date.now() + 10 * 60 * 1000 });
    return fail(message, status);
  };
  const body = (await request.json().catch(() => ({}))) as { email?: unknown; password?: unknown };
  const password = typeof body.password === "string" ? body.password : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!email) {
    if (authMode() !== "password") return fail("ADMIN_PASSWORD সেট করা নেই। Admin অ্যাকাউন্ট দিয়ে ইমেইলসহ লগইন করুন।", 400);
    const given = createHash("sha256").update(password).digest();
    const expected = createHash("sha256").update(process.env.ADMIN_PASSWORD || "").digest();
    if (!timingSafeEqual(given, expected)) return failed("পাসওয়ার্ড সঠিক নয়।");
    attempts.delete(ip);
    return sessionResponse(await createSessionToken({ uid: "root", role: "admin", name: "Admin" }), ADMIN_SESSION_MAX_AGE, { name: "Admin", role: "admin" });
  }

  try { await connectDatabase(); } catch (error) { return fail((error as Error).message, 503); }
  const user = await User.findOne({ email }).select("+passwordHash").lean();
  if (!user || !(await verifyPassword(password, user.passwordHash))) return failed("ইমেইল বা পাসওয়ার্ড সঠিক নয়।");
  if (user.status === "blocked") return fail("এই অ্যাকাউন্ট বন্ধ করা হয়েছে। Admin-এর সঙ্গে যোগাযোগ করুন।", 403);
  if (user.status === "pending") return fail("আপনার অ্যাকাউন্ট এখনো Admin অনুমোদন করেননি।", 403);
  attempts.delete(ip);
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  const role = user.role === "admin" ? "admin" : "reader";
  return sessionResponse(await createSessionToken({ uid: String(user._id), role, name: user.name }), role === "admin" ? ADMIN_SESSION_MAX_AGE : SESSION_MAX_AGE, { name: user.name, role });
}
