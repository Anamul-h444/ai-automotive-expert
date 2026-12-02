import mongoose from "mongoose";
import { VehicleDocument, DocumentPage } from "./models";
import { resolveStoredFile } from "./storage";
import { extractPageText, hasSufficientText, openPdfDocument, renderPageToPng } from "./pdf";
import { recognizeImage } from "./ocr";
import { scheduleIndexing } from "./indexing";

const PAGE_BATCH_SIZE = 100;
const STALE_PROCESSING_MS = 60 * 60 * 1000;
type Id = mongoose.Types.ObjectId | string;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Document processing failed.").slice(0, 2000);
const progressFor = (processed: number, total: number) => (total ? Math.min(100, Math.round((processed / total) * 100)) : 0);

type DocLike = { _id: Id; vehicleId: Id; originalFileName: string; storedFileName: string };

async function ensurePageRecords(document: DocLike, totalPages: number) {
  for (let first = 1; first <= totalPages; first += PAGE_BATCH_SIZE) {
    const operations: Parameters<typeof DocumentPage.bulkWrite>[0] = [];
    for (let pageNumber = first; pageNumber <= Math.min(first + PAGE_BATCH_SIZE - 1, totalPages); pageNumber += 1) {
      operations.push({
        updateOne: {
          filter: { documentId: document._id, pageNumber },
          update: { $setOnInsert: { documentId: new mongoose.Types.ObjectId(String(document._id)), vehicleId: new mongoose.Types.ObjectId(String(document.vehicleId)), originalDocumentReference: document.originalFileName.slice(0, 180), pageNumber, processingStatus: "PENDING" as const, extractedText: "" } },
          upsert: true,
        },
      });
    }
    await DocumentPage.bulkWrite(operations, { ordered: false });
  }
}

async function updateDocumentProgress(documentId: Id, totalPages: number) {
  const [completedPages, failedPages] = await Promise.all([
    DocumentPage.countDocuments({ documentId, processingStatus: "COMPLETED" }),
    DocumentPage.countDocuments({ documentId, processingStatus: "FAILED" }),
  ]);
  const processedPages = completedPages + failedPages;
  await VehicleDocument.updateOne({ _id: documentId }, { $set: { totalPages, processedPages, failedPages, progressPercentage: progressFor(processedPages, totalPages) } });
  return { completedPages, failedPages, processedPages };
}

type Pdf = Awaited<ReturnType<typeof openPdfDocument>>;

async function processPage(documentId: Id, totalPages: number, pageRecord: { _id: Id; pageNumber: number }, pdf: Pdf) {
  await DocumentPage.updateOne({ _id: pageRecord._id }, { $set: { processingStatus: "PROCESSING", errorMessage: "" } });
  let pdfText = "";
  try {
    const page = await pdf.getPage(pageRecord.pageNumber);
    try {
      pdfText = await extractPageText(page);
      if (hasSufficientText(pdfText)) {
        await DocumentPage.updateOne({ _id: pageRecord._id }, { $set: { extractedText: pdfText, extractionMethod: "PDF_TEXT", processingStatus: "COMPLETED", ocrConfidence: null, errorMessage: "" } });
      } else {
        const ocr = await recognizeImage(await renderPageToPng(page));
        await DocumentPage.updateOne({ _id: pageRecord._id }, { $set: { extractedText: ocr.text, extractionMethod: "OCR", processingStatus: "COMPLETED", ocrConfidence: ocr.confidence, errorMessage: "" } });
      }
    } finally { page.cleanup(); }
  } catch (error) {
    const update: Record<string, Record<string, unknown>> = { $set: { processingStatus: "FAILED", errorMessage: messageOf(error), ocrConfidence: null } };
    if (pdfText) Object.assign(update.$set, { extractedText: pdfText, extractionMethod: "PDF_TEXT" });
    else update.$unset = { extractionMethod: 1 };
    await DocumentPage.updateOne({ _id: pageRecord._id }, update);
  }
  await updateDocumentProgress(documentId, totalPages);
}

async function runProcessing(documentId: string) {
  let pdf: Pdf | undefined;
  let totalPages = 0;
  try {
    const document = await VehicleDocument.findById(documentId).lean();
    if (!document) throw new Error("Document was removed while processing.");
    pdf = await openPdfDocument(resolveStoredFile(document.storedFileName));
    totalPages = pdf.pageCount;
    if (!Number.isInteger(totalPages) || totalPages < 1) throw new Error("The PDF does not contain any pages.");

    await ensurePageRecords(document as DocLike, totalPages);
    await DocumentPage.updateMany({ documentId, processingStatus: "PROCESSING" }, { $set: { processingStatus: "PENDING", errorMessage: "The previous processing attempt was interrupted." } });
    await DocumentPage.updateMany({ documentId, processingStatus: "FAILED" }, { $set: { processingStatus: "PENDING", errorMessage: "" } });
    await VehicleDocument.updateOne({ _id: documentId }, { $set: { pageCount: totalPages, totalPages, processingError: "" } });
    await updateDocumentProgress(documentId, totalPages);

    const cursor = DocumentPage.find({ documentId, processingStatus: "PENDING" }).select("_id pageNumber").sort({ pageNumber: 1 }).lean().cursor({ batchSize: 10 });
    for await (const pageRecord of cursor) await processPage(documentId, totalPages, pageRecord as { _id: Id; pageNumber: number }, pdf);

    const counts = await updateDocumentProgress(documentId, totalPages);
    const hasFailures = counts.failedPages > 0;
    await VehicleDocument.updateOne({ _id: documentId }, {
      $set: {
        processingStatus: hasFailures ? "FAILED" : "COMPLETED",
        processingCompletedAt: new Date(),
        processingError: hasFailures ? `${counts.failedPages}টি page process করা যায়নি। OCR setup দেখে "Reprocess failed" চাপুন।` : "",
      },
    });
    if (counts.completedPages > 0) scheduleIndexing(documentId);
  } catch (error) {
    const counts = totalPages ? await updateDocumentProgress(documentId, totalPages).catch(() => null) : null;
    await VehicleDocument.updateOne({ _id: documentId }, {
      $set: {
        processingStatus: "FAILED", processingCompletedAt: new Date(), processingError: messageOf(error),
        ...(counts ? { totalPages, processedPages: counts.processedPages, failedPages: counts.failedPages, progressPercentage: progressFor(counts.processedPages, totalPages) } : {}),
      },
    }).catch((updateError) => console.error("Could not save document processing failure:", updateError.message));
    console.error("Document processing failed:", messageOf(error));
  } finally {
    if (pdf) await pdf.destroy().catch((error: Error) => console.error("Could not close PDF:", error.message));
  }
}

export async function startDocumentProcessing(documentId: string) {
  const existing = await VehicleDocument.exists({ _id: documentId });
  if (!existing) return { error: { statusCode: 404, message: "Document পাওয়া যায়নি।" } };
  const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
  const acquired = await VehicleDocument.findOneAndUpdate(
    { _id: documentId, indexingStatus: { $ne: "INDEXING" }, $or: [{ processingStatus: { $ne: "PROCESSING" } }, { processingStatus: "PROCESSING", updatedAt: { $lt: staleBefore } }] },
    { $set: { processingStatus: "PROCESSING", processingStartedAt: new Date(), processingCompletedAt: null, processingError: "", progressPercentage: 0 } },
    { new: true },
  ).lean();
  if (!acquired) return { error: { statusCode: 409, message: "এই document-এর processing বা indexing ইতিমধ্যে চলছে।" } };
  setImmediate(() => { void runProcessing(documentId); });
  return { document: acquired };
}
