import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import mongoose from "mongoose";
import app from "../src/app.js";
import Vehicle from "../src/models/Vehicle.js";
import VehicleDocument from "../src/models/Document.js";
import DocumentPage from "../src/models/DocumentPage.js";
import { removeStoredFile } from "../src/services/documentStorage.js";

const databaseUrl = process.env.TEST_MONGODB_URI;
const configuredTesseractPath = process.env.TESSERACT_PATH;

function makeTwoPagePdf() {
  const text = "BT /F1 12 Tf 72 720 Td (Torque 120 Nm. Part No. AX-42. Serial No. SN-905.) Tj ET";
  const contents = [
    "<< /Length 0 >>\nstream\n\nendstream",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    contents[1],
    contents[2],
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, "binary"));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "binary");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "binary");
}

async function responseJson(response) {
  return response.json();
}

async function waitForProcessing(baseUrl, documentId, timeoutMs = 15_000) {
  const timeoutAt = Date.now() + timeoutMs;
  while (Date.now() < timeoutAt) {
    const response = await fetch(`${baseUrl}/api/documents/${documentId}/processing`);
    const payload = await responseJson(response);
    if (payload.data?.processingStatus !== "PROCESSING") return payload.data;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Document processing did not finish within 15 seconds.");
}

if (!databaseUrl) {
  test("document API and processing integration tests require TEST_MONGODB_URI", { skip: "Set TEST_MONGODB_URI to an isolated database whose name contains 'test'." }, () => {});
} else {
  const configuredDatabase = decodeURIComponent(new URL(databaseUrl).pathname.slice(1)).toLowerCase();
  if (!configuredDatabase.includes("test")) throw new Error("TEST_MONGODB_URI must use an isolated database name containing 'test'.");

  let server;
  let baseUrl;
  let originalTesseractPath;

  before(async () => {
    await mongoose.connect(databaseUrl);
    await mongoose.connection.dropDatabase();
    await DocumentPage.createIndexes();
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    originalTesseractPath = process.env.TESSERACT_PATH;
    process.env.TESSERACT_PATH = "__missing_tesseract_for_integration_test__";
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (originalTesseractPath === undefined) delete process.env.TESSERACT_PATH;
    else process.env.TESSERACT_PATH = originalTesseractPath;
    const documents = await VehicleDocument.find().select("storedFileName").lean();
    for (const document of documents) await removeStoredFile(document.storedFileName).catch(() => {});
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  test("document APIs, extraction, OCR failures, reprocessing, pagination, and duplicate prevention", async (t) => {
    const vehicleResponse = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Integration vehicle", manufacturer: "Test Motors", model: "Manual 1", year: 2024 }),
    });
    assert.equal(vehicleResponse.status, 201);
    const vehicle = (await responseJson(vehicleResponse)).data;
    assert.equal((await responseJson(await fetch(`${baseUrl}/api/vehicles`))).data.length, 1);
    assert.equal((await fetch(`${baseUrl}/api/vehicles/${vehicle._id}`)).status, 200);
    const updateVehicleResponse = await fetch(`${baseUrl}/api/vehicles/${vehicle._id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variant: "Test variant" }),
    });
    assert.equal(updateVehicleResponse.status, 200);

    const form = new FormData();
    form.set("vehicleId", vehicle._id);
    form.set("title", "Integration PDF");
    form.set("documentType", "Service Manual");
    form.set("version", "1.0");
    form.set("description", "Automated integration fixture");
    form.set("file", new Blob([makeTwoPagePdf()], { type: "application/pdf" }), "integration.pdf");
    const uploadResponse = await fetch(`${baseUrl}/api/documents`, { method: "POST", body: form });
    assert.equal(uploadResponse.status, 201);
    const document = (await responseJson(uploadResponse)).data;
    const documentId = document._id;
    t.after(async () => {
      await fetch(`${baseUrl}/api/documents/${documentId}`, { method: "DELETE" }).catch(() => {});
      await fetch(`${baseUrl}/api/vehicles/${vehicle._id}`, { method: "DELETE" }).catch(() => {});
    });

    assert.equal((await fetch(`${baseUrl}/api/documents/${documentId}`)).status, 200);
    assert.equal((await responseJson(await fetch(`${baseUrl}/api/documents`))).data.length, 1);
    const fileResponse = await fetch(`${baseUrl}/api/documents/${documentId}/file`);
    assert.equal(fileResponse.status, 200);
    assert.match(fileResponse.headers.get("cache-control"), /private/);
    assert.equal((await fileResponse.arrayBuffer()).byteLength > 0, true);

    assert.equal((await fetch(`${baseUrl}/api/documents/not-an-object-id/process`, { method: "POST" })).status, 400);
    const missingId = new mongoose.Types.ObjectId().toString();
    assert.equal((await fetch(`${baseUrl}/api/documents/${missingId}/processing`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/documents/${missingId}/pages`)).status, 404);

    await VehicleDocument.updateOne({ _id: documentId }, { $set: { processingStatus: "PROCESSING", processingStartedAt: new Date() } });
    const duplicateResponse = await fetch(`${baseUrl}/api/documents/${documentId}/process`, { method: "POST" });
    assert.equal(duplicateResponse.status, 409);
    await VehicleDocument.updateOne({ _id: documentId }, { $set: { processingStatus: "PENDING" } });

    const processResponse = await fetch(`${baseUrl}/api/documents/${documentId}/process`, { method: "POST" });
    assert.equal(processResponse.status, 202);
    const processing = await waitForProcessing(baseUrl, documentId);
    assert.equal(processing.processingStatus, "FAILED");
    assert.equal(processing.totalPages, 2);
    assert.equal(processing.processedPages, 2);
    assert.equal(processing.failedPages, 1);
    assert.equal(processing.progressPercentage, 100);

    const firstPageResponse = await fetch(`${baseUrl}/api/documents/${documentId}/pages?page=1&limit=1`);
    const firstPagePayload = await responseJson(firstPageResponse);
    assert.equal(firstPagePayload.meta.total, 2);
    assert.equal(firstPagePayload.data[0].pageNumber, 1);
    assert.equal(firstPagePayload.data[0].extractionMethod, "PDF_TEXT");
    assert.match(firstPagePayload.data[0].extractedText, /120 Nm/);
    assert.equal(String(firstPagePayload.data[0].vehicleId), vehicle._id);

    const pageTwoPayload = await responseJson(await fetch(`${baseUrl}/api/documents/${documentId}/pages?page=2&limit=1`));
    const failedPage = pageTwoPayload.data[0];
    assert.equal(failedPage.pageNumber, 2);
    assert.equal(failedPage.processingStatus, "FAILED");
    assert.match(failedPage.errorMessage, /Tesseract OCR was not found/);

    await assert.rejects(
      DocumentPage.create({
        documentId: failedPage.documentId,
        vehicleId: failedPage.vehicleId,
        originalDocumentReference: failedPage.originalDocumentReference,
        pageNumber: failedPage.pageNumber,
      }),
      (error) => error.code === 11000,
    );

    const reprocessResponse = await fetch(`${baseUrl}/api/documents/${documentId}/reprocess`, { method: "POST" });
    assert.equal(reprocessResponse.status, 202);
    const reprocessed = await waitForProcessing(baseUrl, documentId);
    assert.equal(reprocessed.processingStatus, "FAILED");
    assert.equal(await DocumentPage.countDocuments({ documentId }), 2);

    const metadataResponse = await fetch(`${baseUrl}/api/documents/${documentId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Updated Integration PDF" }),
    });
    assert.equal(metadataResponse.status, 200);
    const deletionResponse = await fetch(`${baseUrl}/api/documents/${documentId}`, { method: "DELETE" });
    assert.equal(deletionResponse.status, 200);
    assert.equal(await DocumentPage.countDocuments({ documentId }), 0);
    assert.equal((await fetch(`${baseUrl}/api/documents/${documentId}`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/vehicles/${vehicle._id}`, { method: "DELETE" })).status, 200);
  });

  test("real scanned PDF OCR preserves extracted lines and one-based page mapping", {
    skip: configuredTesseractPath ? false : "Set TESSERACT_PATH to run real scanned-PDF OCR integration coverage.",
  }, async (t) => {
    const originalTestPath = process.env.TESSERACT_PATH;
    const originalLanguage = process.env.TESSERACT_LANG;
    process.env.TESSERACT_PATH = configuredTesseractPath;
    process.env.TESSERACT_LANG = "eng";
    let vehicleId;
    let documentId;
    t.after(async () => {
      if (documentId) await fetch(`${baseUrl}/api/documents/${documentId}`, { method: "DELETE" }).catch(() => {});
      if (vehicleId) await fetch(`${baseUrl}/api/vehicles/${vehicleId}`, { method: "DELETE" }).catch(() => {});
      if (originalTestPath === undefined) delete process.env.TESSERACT_PATH;
      else process.env.TESSERACT_PATH = originalTestPath;
      if (originalLanguage === undefined) delete process.env.TESSERACT_LANG;
      else process.env.TESSERACT_LANG = originalLanguage;
    });

    const vehicleResponse = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Scanned PDF test vehicle", manufacturer: "Test Motors", model: "OCR fixture", year: 1920 }),
    });
    assert.equal(vehicleResponse.status, 201);
    vehicleId = (await responseJson(vehicleResponse)).data._id;

    const form = new FormData();
    form.set("vehicleId", vehicleId);
    form.set("title", "Automobile owner guide scanned pages");
    form.set("documentType", "Service Manual");
    form.set("version", "1920 scan fixture");
    form.set("description", "Public-domain scanned contents pages from the Internet Archive.");
    form.set("file", new Blob([await readFile(new URL("./fixtures/automobile-owners-guide-scans.pdf", import.meta.url))], { type: "application/pdf" }), "scanned-fixture.pdf");
    const uploadResponse = await fetch(`${baseUrl}/api/documents`, { method: "POST", body: form });
    assert.equal(uploadResponse.status, 201);
    documentId = (await responseJson(uploadResponse)).data._id;

    assert.equal((await fetch(`${baseUrl}/api/documents/${documentId}/process`, { method: "POST" })).status, 202);
    const processing = await waitForProcessing(baseUrl, documentId, 120_000);
    assert.equal(processing.processingStatus, "COMPLETED");
    assert.equal(processing.totalPages, 2);
    assert.equal(processing.processedPages, 2);
    assert.equal(processing.failedPages, 0);

    const pagesPayload = await responseJson(await fetch(`${baseUrl}/api/documents/${documentId}/pages?page=1&limit=10`));
    assert.equal(pagesPayload.meta.total, 2);
    assert.deepEqual(pagesPayload.data.map((page) => page.pageNumber), [1, 2]);
    const [firstPage, secondPage] = pagesPayload.data;
    assert.equal(firstPage.extractionMethod, "OCR");
    assert.equal(secondPage.extractionMethod, "OCR");
    assert.ok(firstPage.ocrConfidence > 0);
    assert.ok(secondPage.ocrConfidence > 0);
    assert.match(firstPage.extractedText, /Typical Four-Cylinder Block/i);
    assert.match(secondPage.extractedText, /Sunderman Carburetor/i);
    assert.ok(firstPage.extractedText.split(/\r?\n/).filter(Boolean).length > 5, "TSV line groups should remain separate");
    assert.notEqual(firstPage.extractedText, secondPage.extractedText);
  });
}
