// Signed session tokens (HMAC-SHA256 via Web Crypto) usable in middleware (edge) and route handlers (node).
export const SESSION_COOKIE = "aae_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 14; // 14 days for readers
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 12; // 12 hours for admin

export type Role = "reader" | "admin";
export type Session = { uid: string; role: Role; name: string; exp: number };

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64url(value: string) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function secret() {
  return process.env.AUTH_SECRET || (process.env.ADMIN_PASSWORD ? `derived:${process.env.ADMIN_PASSWORD}:automotive-expert` : process.env.NODE_ENV === "production" ? "" : "dev-only-insecure-secret");
}

async function sign(value: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

/** "password" = ADMIN_PASSWORD set; "open" = dev without password (admin open locally); "locked" = production without password. */
export function authMode(): "password" | "open" | "locked" {
  if (process.env.ADMIN_PASSWORD) return "password";
  return process.env.NODE_ENV === "production" ? "locked" : "open";
}

export async function createSessionToken(session: Omit<Session, "exp">, maxAge = session.role === "admin" ? ADMIN_SESSION_MAX_AGE : SESSION_MAX_AGE) {
  const payload = base64url(encoder.encode(JSON.stringify({ ...session, exp: Math.floor(Date.now() / 1000) + maxAge })));
  return `${payload}.${await sign(payload)}`;
}

export async function readSessionToken(token?: string | null): Promise<Session | null> {
  if (!token || !secret()) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = await sign(payload);
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const json = JSON.parse(fromBase64url(payload)) as Session;
    if ((json.role !== "admin" && json.role !== "reader") || typeof json.exp !== "number" || json.exp <= Date.now() / 1000 || typeof json.uid !== "string") return null;
    return json;
  } catch { return null; }
}

/** Kept for tests/back-compat: true when the token is a valid session. */
export async function verifySessionToken(token?: string | null) {
  return (await readSessionToken(token)) !== null;
}

export async function isAdminRequestCookie(cookieValue?: string | null) {
  if (authMode() === "open") return true;
  return (await readSessionToken(cookieValue))?.role === "admin";
}
