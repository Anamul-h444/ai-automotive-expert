import { DOCUMENT_TYPES, MAX_PDF_SIZE } from "@/lib/shared/constants";
import { Vehicle, VehicleDocument } from "@/lib/server/models";
import { ApiError, isValidId, ok, route } from "@/lib/server/http";
import { ALLOWED_DOCUMENT_FIELDS, sanitizeOriginalName } from "@/lib/server/validation";
import { cleanupStagedFile, hasPdfSignature, promoteStagedFile, removeStoredFile, stageUpload } from "@/lib/server/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const vehicleFields = "name manufacturer model variant year";

export const GET = route(async (request) => {
  const params = request.nextUrl.searchParams;
  const vehicleId = params.get("vehicleId");
  const documentType = params.get("documentType");
  if (vehicleId && !isValidId(vehicleId)) throw new ApiError("Vehicle ID সঠিক নয়।");
  if (documentType && !(DOCUMENT_TYPES as readonly string[]).includes(documentType)) throw new ApiError("Document type সঠিক নয়।");
  const limit = Math.min(Math.max(Number.parseInt(params.get("limit") || "", 10) || 60, 1), 200);
  const filter: Record<string, unknown> = {};
  if (vehicleId) filter.vehicleId = vehicleId;
  if (documentType) filter.documentType = documentType;
  const search = (params.get("q") || "").trim().slice(0, 120);
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = ["title", "originalFileName", "manufacturer", "vehicleModel"].map((field) => ({ [field]: { $regex: escaped, $options: "i" } }));
  }
  const [documents, total] = await Promise.all([
    VehicleDocument.find(filter).populate("vehicleId", vehicleFields).sort({ uploadedAt: -1 }).limit(limit).lean(),
    VehicleDocument.countDocuments(filter),
  ]);
  return ok(documents, { meta: { total, limit } });
}, { admin: true });

export const POST = route(async (request) => {
  let stagedPath: string | null = null;
  let promoted: { storedFileName: string; storagePath: string } | null = null;
  try {
    const form = await request.formData().catch(() => { throw new ApiError("Upload form সঠিক নয়।"); });
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError("একটি PDF ফাইল নির্বাচন করুন।");
    if (file.size > MAX_PDF_SIZE) throw new ApiError("PDF ফাইলের সর্বোচ্চ আকার 50 MB।", 413);
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) throw new ApiError("শুধু PDF ফাইল আপলোড করা যাবে।", 415);
    const unknown = [...form.keys()].filter((key) => key !== "file" && !ALLOWED_DOCUMENT_FIELDS.includes(key));
    if (unknown.length) throw new ApiError(`অজানা field: ${unknown.join(", ")}`);
    const text = (key: string) => { const v = form.get(key); return typeof v === "string" ? v.trim() : ""; };
    const title = text("title");
    if (!title || title.length > 180) throw new ApiError("শিরোনাম দিন (সর্বোচ্চ 180 অক্ষর)।");
    const vehicleId = text("vehicleId");
    if (!isValidId(vehicleId)) throw new ApiError("সঠিক গাড়ি নির্বাচন করুন।");
    const documentType = text("documentType");
    if (!(DOCUMENT_TYPES as readonly string[]).includes(documentType)) throw new ApiError("সঠিক document type নির্বাচন করুন।");
    const version = text("version") || "1.0";
    const description = text("description");
    if (version.length > 80) throw new ApiError("Version সর্বোচ্চ 80 অক্ষর।");
    if (description.length > 2000) throw new ApiError("বিবরণ সর্বোচ্চ 2000 অক্ষর।");

    const vehicle = await Vehicle.findById(vehicleId).select(vehicleFields).lean();
    if (!vehicle) throw new ApiError("নির্বাচিত গাড়িটি পাওয়া যায়নি।", 422);

    stagedPath = await stageUpload(new Uint8Array(await file.arrayBuffer()));
    if (!(await hasPdfSignature(stagedPath))) throw new ApiError("ফাইলটি সঠিক PDF নয়।", 415);
    promoted = await promoteStagedFile(stagedPath);
    stagedPath = null;
    const document = await VehicleDocument.create({
      title, vehicleId, documentType, version, description,
      manufacturer: vehicle.manufacturer, vehicleModel: vehicle.model,
      originalFileName: sanitizeOriginalName(file.name), storedFileName: promoted.storedFileName,
      mimeType: "application/pdf", fileSize: file.size, storageProvider: "local", storagePath: promoted.storagePath,
    });
    return ok({ ...document.toObject(), vehicleId: vehicle }, { status: 201, message: "PDF document আপলোড হয়েছে।" });
  } catch (error) {
    if (promoted) await removeStoredFile(promoted.storedFileName).catch(() => {});
    if (stagedPath) await cleanupStagedFile(stagedPath).catch(() => {});
    throw error;
  }
}, { admin: true });
