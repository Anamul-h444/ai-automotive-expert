import { ApiError } from "./http";

const fields = ["name", "manufacturer", "model", "variant", "year", "description"] as const;
const required = ["name", "manufacturer", "model", "year"];
const limits: Record<string, number> = { name: 120, manufacturer: 80, model: 80, variant: 80, description: 2000 };

export function parseVehicle(body: Record<string, unknown>, { partial = false } = {}) {
  const unknown = Object.keys(body).filter((key) => !(fields as readonly string[]).includes(key));
  if (unknown.length) throw new ApiError(`অজানা field: ${unknown.join(", ")}`);
  if (!partial) {
    const missing = required.filter((key) => body[key] === undefined || body[key] === null || body[key] === "");
    if (missing.length) throw new ApiError(`আবশ্যক তথ্য দিন: ${missing.join(", ")}`);
  }
  const data: Record<string, string | number> = {};
  for (const key of fields) {
    const value = body[key];
    if (value === undefined) continue;
    if (key === "year") {
      const year = typeof value === "number" ? value : Number(value);
      if (!Number.isInteger(year) || year < 1886 || year > new Date().getFullYear() + 1) throw new ApiError("সাল 1886 থেকে আগামী বছরের মধ্যে পূর্ণসংখ্যা হতে হবে।");
      data.year = year;
      continue;
    }
    if (typeof value !== "string") throw new ApiError(`${key} অবশ্যই text হতে হবে।`);
    const trimmed = value.trim();
    if (required.includes(key) && !trimmed) throw new ApiError(`${key} খালি রাখা যাবে না।`);
    if (trimmed.length > limits[key]) throw new ApiError(`${key} সর্বোচ্চ ${limits[key]} অক্ষর হতে পারে।`);
    data[key] = trimmed;
  }
  return data;
}

export const ALLOWED_DOCUMENT_FIELDS = ["title", "vehicleId", "documentType", "version", "description"];

export function sanitizeOriginalName(name: string) {
  const base = (name || "").split(/[\\/]/).pop() || "";
  const safe = base.replace(/[\x00-\x1f\x7f]/g, "").replace(/[<>:"/\\|?*]/g, "_").trim();
  return (safe || "document.pdf").slice(0, 180);
}
