import { NextResponse } from "next/server";
import { SESSION_COOKIE, SESSION_MAX_AGE, createSessionToken } from "@/lib/shared/auth";
import { connectDatabase } from "@/lib/server/db";
import { User } from "@/lib/server/models";
import { fail } from "@/lib/server/http";
import { accessPolicy, hashPassword, validateEmail } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const policy = accessPolicy();
  if (policy.registration === "closed") return fail("নতুন অ্যাকাউন্ট খোলা এখন বন্ধ আছে।", 403);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const organization = typeof body.organization === "string" ? body.organization.trim().slice(0, 120) : "";
  if (name.length < 2 || name.length > 80) return fail("নাম ২ থেকে ৮০ অক্ষরের মধ্যে দিন।");
  if (!validateEmail(email)) return fail("সঠিক ইমেইল দিন।");
  if (password.length < 8 || password.length > 128) return fail("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।");
  try { await connectDatabase(); } catch (error) { return fail((error as Error).message, 503); }
  if (await User.exists({ email })) return fail("এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।", 409);
  // The very first account becomes admin so a fresh install can be managed without ADMIN_PASSWORD.
  const isFirst = (await User.estimatedDocumentCount()) === 0;
  const status = isFirst || policy.registration === "open" ? "active" : "pending";
  const user = await User.create({ name, email, organization, passwordHash: await hashPassword(password), role: isFirst ? "admin" : "reader", status });
  if (status === "pending") return NextResponse.json({ success: true, message: "অ্যাকাউন্ট তৈরি হয়েছে। Admin অনুমোদন দিলে লগইন করতে পারবেন।", data: { pending: true } }, { status: 201 });
  const response = NextResponse.json({ success: true, message: "অ্যাকাউন্ট তৈরি হয়েছে।", data: { name: user.name, role: user.role } }, { status: 201 });
  response.cookies.set(SESSION_COOKIE, await createSessionToken({ uid: String(user._id), role: user.role as "reader" | "admin", name: user.name }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_MAX_AGE });
  return response;
}
