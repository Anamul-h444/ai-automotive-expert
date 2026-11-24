import mongoose from "mongoose";
import { open, access } from "node:fs/promises";
import path from "node:path";
import Vehicle from "../models/Vehicle.js";
import VehicleDocument, { DOCUMENT_TYPES } from "../models/Document.js";
import DocumentPage from "../models/DocumentPage.js";
import {
  cleanupStagedFile,
  finalizeStagedDeletion,
  promoteStagedFile,
  removeStoredFile,
  resolveStoredFile,
  restoreStagedDeletion,
  stageStoredFileForDeletion,
} from "../services/documentStorage.js";
import { getDocumentPages, getProcessingStatus, startDocumentProcessing } from "../services/documentProcessing.service.js";

const vehicleFields = "name manufacturer model variant year";
const isValidId = (id) => mongoose.isValidObjectId(id);
const allowedMetadataFields = ["title", "vehicleId", "documentType", "version", "description"];

function apiError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sanitizeOriginalName(name) {
  const baseName = path.win32.basename(path.posix.basename(name || ""));
  const safeName = baseName.replace(/[\x00-\x1f\x7f]/g, "").replace(/[<>:"/\\|?*]/g, "_").trim();
  return (safeName || "document.pdf").slice(0, 180);
}

async function isPdfSignature(filePath) {
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(5);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return bytesRead === 5 && header.toString("ascii") === "%PDF-";
  } finally {
    await handle.close();
  }
}

function validateUploadMetadata(body) {
  const unknown = Object.keys(body || {}).filter((key) => !allowedMetadataFields.includes(key));
  if (unknown.length) throw apiError(`অজানা field: ${unknown.join(", ")}`);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 180) throw apiError("শিরোনাম দিন (সর্বোচ্চ 180 অক্ষর)।");
  if (!isValidId(body.vehicleId)) throw apiError("সঠিক গাড়ি নির্বাচন করুন।");
  if (!DOCUMENT_TYPES.includes(body.documentType)) throw apiError("সঠিক document type নির্বাচন করুন।");
  const version = body.version === undefined || body.version === "" ? "1.0" : body.version;
  const description = body.description === undefined ? "" : body.description;
  if (typeof version !== "string" || version.length > 80) throw apiError("Version সর্বোচ্চ 80 অক্ষরের text হতে হবে।");
  if (typeof description !== "string" || description.length > 2000) throw apiError("বিবরণ সর্বোচ্চ 2000 অক্ষরের text হতে হবে।");
  return { title, vehicleId: body.vehicleId, documentType: body.documentType, version: version.trim(), description: description.trim() };
}

function validateDocumentId(id, res) {
  if (!isValidId(id)) {
    res.status(400).json({ success: false, message: "Document ID সঠিক নয়।" });
    return false;
  }
  return true;
}

export async function listDocuments(req, res, next) {
  try {
    const { q = "", vehicleId, documentType } = req.query;
    if (vehicleId && !isValidId(vehicleId)) return res.status(400).json({ success: false, message: "Vehicle ID সঠিক নয়।" });
    if (documentType && !DOCUMENT_TYPES.includes(documentType)) return res.status(400).json({ success: false, message: "Document type সঠিক নয়।" });
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const skip = Math.max(Number.parseInt(req.query.skip, 10) || 0, 0);
    const filter = {};
    if (vehicleId) filter.vehicleId = vehicleId;
    if (documentType) filter.documentType = documentType;
    const search = String(q).trim().slice(0, 120);
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = ["title", "originalFileName", "manufacturer", "vehicleModel"].map((field) => ({ [field]: { $regex: escaped, $options: "i" } }));
    }
    const [documents, total] = await Promise.all([
      VehicleDocument.find(filter).populate("vehicleId", vehicleFields).sort({ uploadedAt: -1 }).skip(skip).limit(limit).lean(),
      VehicleDocument.countDocuments(filter),
    ]);
    res.json({ success: true, data: documents, meta: { total, limit, skip } });
  } catch (error) { next(error); }
}

export async function getDocument(req, res, next) {
  if (!validateDocumentId(req.params.id, res)) return;
  try {
    const document = await VehicleDocument.findById(req.params.id).populate("vehicleId", vehicleFields).lean();
    if (!document) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
    res.json({ success: true, data: document });
  } catch (error) { next(error); }
}

export async function getDocumentFile(req, res, next) {
  if (!validateDocumentId(req.params.id, res)) return;
  try {
    const document = await VehicleDocument.findById(req.params.id).lean();
    if (!document) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
    if (document.storageProvider !== "local" || document.storagePath !== `documents/${document.storedFileName}`) {
      return res.status(501).json({ success: false, message: "এই storage provider এখনো সমর্থিত নয়।" });
    }
    const filePath = resolveStoredFile(document.storedFileName);
    try { await access(filePath); } catch { return res.status(404).json({ success: false, message: "PDF ফাইলটি পাওয়া যায়নি।" }); }
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="document.pdf"', "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
    res.sendFile(filePath, (error) => { if (error && !res.headersSent) next(error); });
  } catch (error) { next(error); }
}

export async function createDocument(req, res, next) {
  let promoted;
  const temporaryPath = req.documentStagingPath;
  try {
    if (!req.file) throw apiError("একটি PDF ফাইল নির্বাচন করুন।");
    if (!await isPdfSignature(req.file.path)) throw apiError("ফাইলের PDF signature সঠিক নয়।", 415);
    const metadata = validateUploadMetadata(req.body);
    const vehicle = await Vehicle.findById(metadata.vehicleId).select(vehicleFields).lean();
    if (!vehicle) throw apiError("নির্বাচিত গাড়িটি পাওয়া যায়নি।", 422);
    const originalFileName = sanitizeOriginalName(req.file.originalname);
    promoted = await promoteStagedFile(req.file.path);
    const document = await VehicleDocument.create({
      ...metadata,
      manufacturer: vehicle.manufacturer,
      vehicleModel: vehicle.model,
      originalFileName,
      storedFileName: promoted.storedFileName,
      mimeType: "application/pdf",
      fileSize: req.file.size,
      storageProvider: "local",
      storagePath: promoted.storagePath,
    });
    const populated = { ...document.toObject(), vehicleId: vehicle };
    res.status(201).json({ success: true, message: "PDF document আপলোড হয়েছে।", data: populated });
  } catch (error) {
    if (promoted) await removeStoredFile(promoted.storedFileName).catch(() => {});
    if (!promoted && temporaryPath) await cleanupStagedFile(temporaryPath).catch(() => {});
    next(error);
  }
}

export async function updateDocument(req, res, next) {
  if (!validateDocumentId(req.params.id, res)) return;
  try {
    const unknown = Object.keys(req.body || {}).filter((key) => !allowedMetadataFields.includes(key));
    if (unknown.length) return res.status(400).json({ success: false, message: `অজানা field: ${unknown.join(", ")}` });
    const update = {};
    for (const field of ["title", "documentType", "version", "description"]) {
      if (req.body[field] === undefined) continue;
      if (typeof req.body[field] !== "string") return res.status(400).json({ success: false, message: `${field} অবশ্যই text হতে হবে।` });
      update[field] = req.body[field].trim();
    }
    if (req.body.vehicleId !== undefined) {
      if (!isValidId(req.body.vehicleId)) return res.status(400).json({ success: false, message: "সঠিক গাড়ি নির্বাচন করুন।" });
      const vehicle = await Vehicle.findById(req.body.vehicleId).select(vehicleFields).lean();
      if (!vehicle) return res.status(422).json({ success: false, message: "নির্বাচিত গাড়িটি পাওয়া যায়নি।" });
      update.vehicleId = vehicle._id;
      update.manufacturer = vehicle.manufacturer;
      update.vehicleModel = vehicle.model;
    }
    if (!Object.keys(update).length) return res.status(400).json({ success: false, message: "পরিবর্তনের তথ্য দিন।" });
    const document = await VehicleDocument.findOneAndUpdate(
      { _id: req.params.id, processingStatus: { $ne: "PROCESSING" } },
      update,
      { new: true, runValidators: true },
    ).populate("vehicleId", vehicleFields);
    if (!document) {
      const exists = await VehicleDocument.exists({ _id: req.params.id });
      if (!exists) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
      return res.status(409).json({ success: false, message: "Processing চলাকালে document metadata পরিবর্তন করা যাবে না।" });
    }
    if (update.vehicleId) {
      await DocumentPage.updateMany({ documentId: document._id }, { $set: { vehicleId: update.vehicleId } });
    }
    res.json({ success: true, message: "Document metadata আপডেট হয়েছে।", data: document });
  } catch (error) { next(error); }
}

export async function deleteDocument(req, res, next) {
  if (!validateDocumentId(req.params.id, res)) return;
  let staged;
  try {
    const existing = await VehicleDocument.findById(req.params.id).lean();
    if (!existing) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
    staged = existing.storageProvider === "local" ? await stageStoredFileForDeletion(existing.storedFileName) : null;
    const deleted = await VehicleDocument.findOneAndDelete({ _id: req.params.id, processingStatus: { $ne: "PROCESSING" } });
    if (!deleted) {
      await restoreStagedDeletion(staged);
      const exists = await VehicleDocument.exists({ _id: req.params.id });
      if (!exists) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
      return res.status(409).json({ success: false, message: "Processing চলাকালে document মুছে ফেলা যাবে না।" });
    }
    await DocumentPage.deleteMany({ documentId: req.params.id }).catch((error) => console.error("Document page cleanup pending:", error.message));
    await finalizeStagedDeletion(staged).catch((error) => console.error("Deleted document file cleanup pending:", error.message));
    res.json({ success: true, message: "Document ও private PDF মুছে ফেলা হয়েছে।" });
  } catch (error) {
    await restoreStagedDeletion(staged).catch((restoreError) => console.error("Document restore failed:", restoreError.message));
    next(error);
  }
}

export async function processDocument(req, res, next) {
  try {
    const result = await startDocumentProcessing(req.params.id);
    if (result.error) return res.status(result.error.statusCode).json({ success: false, message: result.error.message });
    res.status(202).json({ success: true, message: "Document processing শুরু হয়েছে।", data: result.document });
  } catch (error) { next(error); }
}

export async function getDocumentProcessing(req, res, next) {
  if (!validateDocumentId(req.params.id, res)) return;
  try {
    const document = await getProcessingStatus(req.params.id);
    if (!document) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
    res.json({ success: true, data: document });
  } catch (error) { next(error); }
}

export async function listDocumentPages(req, res, next) {
  if (!validateDocumentId(req.params.id, res)) return;
  try {
    const document = await VehicleDocument.exists({ _id: req.params.id });
    if (!document) return res.status(404).json({ success: false, message: "Document পাওয়া যায়নি।" });
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;
    const result = await getDocumentPages(req.params.id, { skip, limit });
    res.json({ success: true, data: result.pages, meta: { total: result.total, page, limit, pages: Math.ceil(result.total / limit) } });
  } catch (error) { next(error); }
}


