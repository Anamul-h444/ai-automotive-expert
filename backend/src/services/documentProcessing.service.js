import mongoose from "mongoose";
import VehicleDocument from "../models/Document.js";
import DocumentPage from "../models/DocumentPage.js";
import { resolveStoredFile } from "./documentStorage.js";
import { extractPageText, hasSufficientText, openPdfDocument, renderPageToPng } from "./pdfTextExtractor.js";
import { recognizeImage } from "./ocrService.js";

const PAGE_BATCH_SIZE = 100;
const STALE_PROCESSING_MS = 60 * 60 * 1000;

function messageOf(error) {
  return (error instanceof Error ? error.message : "Document processing failed.").slice(0, 2000);
}

function progressFor(processedPages, totalPages) {
  return totalPages ? Math.min(100, Math.round((processedPages / totalPages) * 100)) : 0;
}

async function ensurePageRecords(document, totalPages) {
  for (let firstPage = 1; firstPage <= totalPages; firstPage += PAGE_BATCH_SIZE) {
    const operations = [];
    const endPage = Math.min(firstPage + PAGE_BATCH_SIZE - 1, totalPages);
    for (let pageNumber = firstPage; pageNumber <= endPage; pageNumber += 1) {
      operations.push({
        updateOne: {
          filter: { documentId: document._id, pageNumber },
          update: {
            $setOnInsert: {
              documentId: document._id,
              vehicleId: document.vehicleId,
              originalDocumentReference: document.originalFileName,
              pageNumber,
              processingStatus: "PENDING",
              extractedText: "",
            },
          },
          upsert: true,
        },
      });
    }
    await DocumentPage.bulkWrite(operations, { ordered: false });
  }
}

async function updateDocumentProgress(documentId, totalPages) {
  const [completedPages, failedPages] = await Promise.all([
    DocumentPage.countDocuments({ documentId, processingStatus: "COMPLETED" }),
    DocumentPage.countDocuments({ documentId, processingStatus: "FAILED" }),
  ]);
  const processedPages = completedPages + failedPages;
  await VehicleDocument.updateOne({ _id: documentId }, {
    $set: {
      totalPages,
      processedPages,
      failedPages,
      progressPercentage: progressFor(processedPages, totalPages),
    },
  });
  return { completedPages, failedPages, processedPages };
}

async function processPage(document, pageRecord, pdf) {
  await DocumentPage.updateOne({ _id: pageRecord._id }, { $set: { processingStatus: "PROCESSING", errorMessage: "" } });
  let pdfText = "";
  try {
    const page = await pdf.getPage(pageRecord.pageNumber);
    try {
      pdfText = await extractPageText(page);
      if (hasSufficientText(pdfText)) {
        await DocumentPage.updateOne({ _id: pageRecord._id }, {
          $set: { extractedText: pdfText, extractionMethod: "PDF_TEXT", processingStatus: "COMPLETED", ocrConfidence: null, errorMessage: "" },
        });
      } else {
        const image = await renderPageToPng(page);
        const ocr = await recognizeImage(image);
        await DocumentPage.updateOne({ _id: pageRecord._id }, {
          $set: {
            extractedText: ocr.text,
            extractionMethod: "OCR",
            processingStatus: "COMPLETED",
            ocrConfidence: ocr.confidence,
            errorMessage: "",
          },
        });
      }
    } finally {
      page.cleanup();
    }
  } catch (error) {
    const update = {
      $set: { processingStatus: "FAILED", errorMessage: messageOf(error), ocrConfidence: null },
      $unset: {},
    };
    if (pdfText) {
      update.$set.extractedText = pdfText;
      update.$set.extractionMethod = "PDF_TEXT";
    } else {
      update.$unset.extractionMethod = 1;
    }
    await DocumentPage.updateOne({ _id: pageRecord._id }, update);
  }
  await updateDocumentProgress(document._id, document.totalPages);
}

async function runProcessing(documentId) {
  let pdf;
  let totalPages = 0;
  try {
    const document = await VehicleDocument.findById(documentId).lean();
    if (!document) throw new Error("Document was removed while processing.");
    pdf = await openPdfDocument(resolveStoredFile(document.storedFileName));
    totalPages = pdf.pageCount;
    if (!Number.isInteger(totalPages) || totalPages < 1) throw new Error("The PDF does not contain any pages.");

    await ensurePageRecords(document, totalPages);
    await DocumentPage.updateMany({ documentId, processingStatus: "PROCESSING" }, {
      $set: { processingStatus: "PENDING", errorMessage: "The previous processing attempt was interrupted." },
    });
    await DocumentPage.updateMany({ documentId, processingStatus: "FAILED" }, {
      $set: { processingStatus: "PENDING", errorMessage: "" },
    });
    await VehicleDocument.updateOne({ _id: documentId }, {
      $set: { pageCount: totalPages, totalPages, processingError: "" },
    });
    await updateDocumentProgress(documentId, totalPages);

    const cursor = DocumentPage.find({ documentId, processingStatus: "PENDING" }).sort({ pageNumber: 1 }).lean().cursor({ batchSize: 10 });
    for await (const pageRecord of cursor) {
      await processPage({ ...document, totalPages }, pageRecord, pdf);
    }

    const counts = await updateDocumentProgress(documentId, totalPages);
    const hasFailures = counts.failedPages > 0;
    await VehicleDocument.updateOne({ _id: documentId }, {
      $set: {
        processingStatus: hasFailures ? "FAILED" : "COMPLETED",
        processingCompletedAt: new Date(),
        processingError: hasFailures ? `${counts.failedPages} page(s) could not be processed. Reprocess failed pages after checking OCR setup.` : "",
      },
    });
  } catch (error) {
    const counts = totalPages ? await updateDocumentProgress(documentId, totalPages).catch(() => null) : null;
    await VehicleDocument.updateOne({ _id: documentId }, {
      $set: {
        processingStatus: "FAILED",
        processingCompletedAt: new Date(),
        processingError: messageOf(error),
        ...(counts ? {
          totalPages,
          processedPages: counts.processedPages,
          failedPages: counts.failedPages,
          progressPercentage: progressFor(counts.processedPages, totalPages),
        } : {}),
      },
    }).catch((updateError) => console.error("Could not save document processing failure:", updateError.message));
    console.error("Document processing failed:", error.message);
  } finally {
    if (pdf) await pdf.destroy().catch((error) => console.error("Could not close PDF:", error.message));
  }
}

export async function startDocumentProcessing(documentId) {
  if (!mongoose.isValidObjectId(documentId)) return { error: { statusCode: 400, message: "Invalid document ID." } };
  const existing = await VehicleDocument.findById(documentId).select("processingStatus processingStartedAt").lean();
  if (!existing) return { error: { statusCode: 404, message: "Document not found." } };
  const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
  const acquired = await VehicleDocument.findOneAndUpdate(
    {
      _id: documentId,
      $or: [
        { processingStatus: { $ne: "PROCESSING" } },
        { processingStatus: "PROCESSING", updatedAt: { $lt: staleBefore } },
      ],
    },
    {
      $set: {
        processingStatus: "PROCESSING",
        processingStartedAt: new Date(),
        processingCompletedAt: null,
        processingError: "",
        progressPercentage: 0,
      },
    },
    { new: true },
  ).lean();
  if (!acquired) {
    return { error: { statusCode: 409, message: "Processing is already running for this document." } };
  }
  setImmediate(() => { void runProcessing(documentId); });
  return { document: acquired };
}

export async function getProcessingStatus(documentId) {
  return VehicleDocument.findById(documentId)
    .select("processingStatus processingStartedAt processingCompletedAt totalPages processedPages failedPages progressPercentage processingError pageCount")
    .lean();
}

export async function getDocumentPages(documentId, { skip, limit }) {
  const [pages, total] = await Promise.all([
    DocumentPage.find({ documentId }).sort({ pageNumber: 1 }).skip(skip).limit(limit).lean(),
    DocumentPage.countDocuments({ documentId }),
  ]);
  return { pages, total };
}
