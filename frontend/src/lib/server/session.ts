import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, readSessionToken, type Session } from "@/lib/shared/auth";
import { ApiError, isValidId } from "./http";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export type AccessPolicy = { access: "open" | "login"; registration: "open" | "approval" | "closed"; guestDailyLimit: number; userDailyLimit: number };

/** Who may use the chat, and how much. Configured with PUBLIC_ACCESS, REGISTRATION, GUEST_DAILY_LIMIT, USER_DAILY_LIMIT. */
export function accessPolicy(): AccessPolicy {
  const num = (value: string | undefined, fallback: number) => (value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : fallback);
  return {
    access: process.env.PUBLIC_ACCESS === "login" ? "login" : "open",
    registration: process.env.REGISTRATION === "closed" ? "closed" : process.env.REGISTRATION === "approval" ? "approval" : "open",
    guestDailyLimit: num(process.env.GUEST_DAILY_LIMIT, 10),
    userDailyLimit: num(process.env.USER_DAILY_LIMIT, 100),
  };
}

export async function getSession(request: NextRequest | Request): Promise<Session | null> {
  const cookie = "cookies" in request && typeof (request as NextRequest).cookies?.get === "function"
    ? (request as NextRequest).cookies.get(SESSION_COOKIE)?.value
    : request.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  const session = await readSessionToken(cookie ? decodeURIComponent(cookie) : null);
  return session;
}

/** Stable, non-reversible key for rate-limiting guests by IP. */
export function guestKey(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  return `ip:${createHash("sha256").update(`${ip}:${process.env.AUTH_SECRET || "aae"}`).digest("hex").slice(0, 24)}`;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, saltHex, keyHex] = (stored || "").split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function validateEmail(email: string) {
  return /^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,}$/.test(email);
}

/** Signed-in database user (not the ADMIN_PASSWORD "root" session). */
export async function requireUserId(request: NextRequest) {
  const session = await getSession(request);
  if (!session || !isValidId(session.uid)) throw new ApiError("কথোপকথন সংরক্ষণ দেখতে লগইন করুন।", 401, "LOGIN_REQUIRED");
  return session.uid;
}
