import mongoose from "mongoose";
import { NextResponse, type NextRequest } from "next/server";
import { connectDatabase, DatabaseUnavailableError } from "./db";
import { SESSION_COOKIE, isAdminRequestCookie } from "@/lib/shared/auth";

export class ApiError extends Error {
  constructor(message: string, public statusCode = 400, public code?: string) { super(message); }
}

export const ok = (data?: unknown, init?: { status?: number; message?: string; meta?: unknown }) =>
  NextResponse.json({ success: true, ...(init?.message ? { message: init.message } : {}), ...(data !== undefined ? { data } : {}), ...(init?.meta ? { meta: init.meta } : {}) }, { status: init?.status || 200 });

export const fail = (message: string, status = 400, code?: string) =>
  NextResponse.json({ success: false, message, ...(code ? { code } : {}) }, { status });

export function isValidId(id: unknown): id is string {
  return typeof id === "string" && mongoose.isValidObjectId(id) && /^[0-9a-f]{24}$/i.test(id);
}
export function assertId(id: unknown, label = "ID") {
  if (!isValidId(id)) throw new ApiError(`${label} সঠিক নয়।`, 400);
  return id;
}

export async function requireAdmin(request: NextRequest) {
  if (!(await isAdminRequestCookie(request.cookies.get(SESSION_COOKIE)?.value))) {
    throw new ApiError("এই কাজের জন্য Admin হিসেবে লগইন করুন।", 401, "UNAUTHORIZED");
  }
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body as T;
  } catch { throw new ApiError("সঠিক JSON পাঠান।", 400); }
}

type Handler<C> = (request: NextRequest, context: C) => Promise<Response>;

/** Wraps a route: connects to MongoDB (unless db:false), optionally checks admin, and maps errors to JSON. */
export function route<C = { params: Promise<Record<string, string>> }>(handler: Handler<C>, options: { admin?: boolean; db?: boolean } = {}): Handler<C> {
  return async (request, context) => {
    try {
      if (options.admin) await requireAdmin(request);
      if (options.db !== false) await connectDatabase();
      return await handler(request, context);
    } catch (error) {
      const err = error as Error & { statusCode?: number; code?: string | number; name: string };
      if (err instanceof ApiError || err instanceof DatabaseUnavailableError) return fail(err.message, err.statusCode, (err as ApiError).code);
      if (err.statusCode && err.statusCode >= 400 && err.statusCode < 600) return fail(err.message, err.statusCode);
      if (err.name === "ValidationError" || err.name === "CastError" || err.name === "StrictModeError") return fail(err.message, 400);
      if (err.code === 11000) return fail("একই তথ্য আগে থেকেই আছে।", 409);
      console.error("API request failed:", err);
      return fail("সার্ভারে সমস্যা হয়েছে।", 500);
    }
  };
}
