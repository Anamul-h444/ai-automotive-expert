import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { extractPageText, hasSufficientText, openPdfDocument, renderPageToPng } from "../src/lib/server/pdf";
import { recognizeImage } from "../src/lib/server/ocr";
import { chunkPageText } from "../src/lib/server/chunker";

let hasTesseract = true;
try { execFileSync(process.env.TESSERACT_PATH || "tesseract", ["--version"], { stdio: "ignore" }); } catch { hasTesseract = false; }

test("scanned PDF: PDF.js renders each page, Tesseract OCRs it, chunks keep page numbers", { skip: !hasTesseract && "Tesseract not installed" }, async () => {
  const pdf = await openPdfDocument(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "automobile-owners-guide-scans.pdf"));
  try {
    assert.equal(pdf.pageCount, 2);
    const expected = ["Four-Cylinder", "Carburetor"];
    for (let n = 1; n <= pdf.pageCount; n += 1) {
      const page = await pdf.getPage(n);
      const text = await extractPageText(page);
      assert.equal(hasSufficientText(text), false, "fixture pages are image-only");
      const ocr = await recognizeImage(await renderPageToPng(page));
      page.cleanup();
      assert.match(ocr.text, new RegExp(expected[n - 1], "i"));
      assert.ok((ocr.confidence ?? 0) > 40);
      const chunks = chunkPageText(ocr.text);
      assert.ok(chunks.length >= 1);
      for (const c of chunks) assert.equal(ocr.text.slice(c.startOffset, c.endOffset), c.text);
    }
  } finally { await pdf.destroy(); }
});
