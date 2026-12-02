import { Vehicle, VehicleDocument, DocumentPage, DocumentChunk } from "@/lib/server/models";
import { ApiError, assertId, ok, readJson, route } from "@/lib/server/http";
import { ALLOWED_DOCUMENT_FIELDS } from "@/lib/server/validation";
import { DOCUMENT_TYPES } from "@/lib/shared/constants";
import { finalizeStagedDeletion, restoreStagedDeletion, stageStoredFileForDeletion, type StagedDeletion } from "@/lib/server/storage";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const vehicleFields = "name manufacturer model variant year";
const busy = { $nin: ["PROCESSING"] };

export const GET = route<Ctx>(async (_request, { params }) => {
  const id = assertId((await params).id, "Document ID");
  const document = await VehicleDocument.findById(id).populate("vehicleId", vehicleFields).lean();
  if (!document) throw new ApiError("Document পাওয়া যায়নি।", 404);
  return ok(document);
}, { admin: true });

export const PUT = route<Ctx>(async (request, { params }) => {
  const id = assertId((await params).id, "Document ID");
  const body = await readJson(request);
  const unknown = Object.keys(body).filter((key) => !ALLOWED_DOCUMENT_FIELDS.includes(key));
  if (unknown.length) throw new ApiError(`অজানা field: ${unknown.join(", ")}`);
  const update: Record<string, unknown> = {};
  for (const field of ["title", "documentType", "version", "description"]) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== "string") throw new ApiError(`${field} অবশ্যই text হতে হবে।`);
    update[field] = (body[field] as string).trim();
  }
  if (update.documentType && !(DOCUMENT_TYPES as readonly string[]).includes(update.documentType as string)) throw new ApiError("সঠিক document type নির্বাচন করুন।");
  if (body.vehicleId !== undefined) {
    const vehicleId = assertId(body.vehicleId, "গাড়ির ID");
    const vehicle = await Vehicle.findById(vehicleId).select(vehicleFields).lean();
    if (!vehicle) throw new ApiError("নির্বাচিত গাড়িটি পাওয়া যায়নি।", 422);
    Object.assign(update, { vehicleId: vehicle._id, manufacturer: vehicle.manufacturer, vehicleModel: vehicle.model });
  }
  if (!Object.keys(update).length) throw new ApiError("পরিবর্তনের তথ্য দিন।");
  const document = await VehicleDocument.findOneAndUpdate({ _id: id, processingStatus: busy, indexingStatus: { $ne: "INDEXING" } }, update, { new: true, runValidators: true }).populate("vehicleId", vehicleFields);
  if (!document) {
    if (!(await VehicleDocument.exists({ _id: id }))) throw new ApiError("Document পাওয়া যায়নি।", 404);
    throw new ApiError("Processing/indexing চলাকালে metadata পরিবর্তন করা যাবে না।", 409);
  }
  if (update.vehicleId) {
    // Keep page and chunk scope in step with the manual's vehicle so retrieval never leaks across vehicles.
    await DocumentPage.updateMany({ documentId: document._id }, { $set: { vehicleId: update.vehicleId } });
    await DocumentChunk.updateMany({ documentId: document._id }, { $set: { vehicleId: update.vehicleId } });
  }
  return ok(document, { message: "Document metadata আপডেট হয়েছে।" });
}, { admin: true });

export const DELETE = route<Ctx>(async (_request, { params }) => {
  const id = assertId((await params).id, "Document ID");
  let staged: StagedDeletion = null;
  try {
    const existing = await VehicleDocument.findById(id).lean();
    if (!existing) throw new ApiError("Document পাওয়া যায়নি।", 404);
    if (existing.processingStatus === "PROCESSING" || existing.indexingStatus === "INDEXING") throw new ApiError("Processing/indexing চলাকালে document মুছে ফেলা যাবে না।", 409);
    staged = await stageStoredFileForDeletion(existing.storedFileName);
    const deleted = await VehicleDocument.findOneAndDelete({ _id: id, processingStatus: busy, indexingStatus: { $ne: "INDEXING" } });
    if (!deleted) { await restoreStagedDeletion(staged); staged = null; throw new ApiError("Processing চলাকালে document মুছে ফেলা যাবে না।", 409); }
    await Promise.all([DocumentChunk.deleteMany({ documentId: id }), DocumentPage.deleteMany({ documentId: id })]).catch((error) => console.error("Cleanup pending:", error.message));
    await finalizeStagedDeletion(staged).catch((error) => console.error("File cleanup pending:", error.message));
    return ok(undefined, { message: "Document ও PDF মুছে ফেলা হয়েছে।" });
  } catch (error) {
    if (staged) await restoreStagedDeletion(staged).catch(() => {});
    throw error;
  }
}, { admin: true });
