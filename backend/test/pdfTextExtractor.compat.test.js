import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

delete Promise.withResolvers;
const { extractPageText, hasSufficientText, openPdfDocument } = await import("../src/services/pdfTextExtractor.js");

function makeTextPdf() {
  const text = "BT /F1 12 Tf 72 720 Td (Torque 120 Nm. Part No. AX-42.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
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

test("PDF text extraction supports runtimes without Promise.withResolvers", async () => {
  const filePath = path.join(tmpdir(), `automotive-pdf-${randomUUID()}.pdf`);
  await writeFile(filePath, makeTextPdf());
  let pdf;
  try {
    pdf = await openPdfDocument(filePath);
    assert.equal(pdf.pageCount, 1);
    const page = await pdf.getPage(1);
    const text = await extractPageText(page);
    page.cleanup();
    assert.match(text, /Torque 120 Nm/);
    assert.match(text, /Part No\. AX-42/);
    assert.equal(hasSufficientText(text), true);
    assert.equal(hasSufficientText("0.25 mm"), false);
  } finally {
    if (pdf) await pdf.destroy();
    await unlink(filePath).catch(() => {});
  }
});
