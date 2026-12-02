export class ApiClientError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { cache: "no-store", ...init }); }
  catch { throw new ApiClientError("সার্ভারের সঙ্গে সংযোগ করা যায়নি।", 0); }
  const payload = (await response.json().catch(() => null)) as { success?: boolean; message?: string; data?: T } | null;
  if (response.status === 401 && typeof window !== "undefined" && window.location.pathname.startsWith("/admin")) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (!response.ok || !payload?.success) throw new ApiClientError(payload?.message || "অনুরোধটি সম্পন্ন করা যায়নি।", response.status);
  return payload.data as T;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function formatFileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
export function formatDate(value: string | Date) {
  return new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}
export const bnNumber = (n: number) => new Intl.NumberFormat("bn-BD").format(n);
