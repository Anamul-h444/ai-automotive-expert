import { DOCUMENT_TYPES } from "@/lib/shared/constants";
import { ApiError, assertId, isValidId, ok, readJson, route } from "@/lib/server/http";
import { loadVehicleSummary, searchVehicle } from "@/lib/server/retrieval";
import { accessPolicy, getSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Evidence-only, vehicle-scoped retrieval (Milestone 4 contract). */
export const POST = route<Ctx>(async (request, { params }) => {
  if (accessPolicy().access === "login" && !(await getSession(request))) throw new ApiError("সার্চ করতে লগইন করুন।", 401, "LOGIN_REQUIRED");
  const vehicleId = assertId((await params).id, "গাড়ির ID");
  const body = await readJson<{ query?: unknown; limit?: unknown; filters?: Record<string, unknown> }>(request);
  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 1200) throw new ApiError("প্রশ্ন ১ থেকে ১২০০ অক্ষরের মধ্যে দিন।");
  const filters: { documentType?: string; documentId?: string } = {};
  for (const [key, value] of Object.entries(body.filters || {})) {
    if (value === "" || value === undefined || value === null) continue;
    if (key === "documentType" && typeof value === "string" && (DOCUMENT_TYPES as readonly string[]).includes(value)) filters.documentType = value;
    else if (key === "documentId" && isValidId(value)) filters.documentId = value;
    else throw new ApiError(`Filter সঠিক নয়: ${key}`);
  }
  const vehicle = await loadVehicleSummary(vehicleId);
  if (!vehicle) throw new ApiError("গাড়িটি পাওয়া যায়নি।", 404);
  const started = Date.now();
  const { results, mode } = await searchVehicle(vehicleId, [query], { limit: Math.min(Number(body.limit) || 5, 10), filters });
  return ok({ vehicle, query, mode, tookMs: Date.now() - started, results });
});
