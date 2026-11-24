# Milestone 3 Progress Report

**Status:** Milestone 3 remains active. OCR, scanned-PDF, and MongoDB integration work requested on 23 November 2026 is complete. No later milestone work has started. Changes remain uncommitted.

## Completed

- Added `DocumentPage` records with vehicle/document references, original filename reference, one-based PDF page numbers, extraction text/method, confidence, status, and error fields. A compound unique index on `(documentId, pageNumber)` is created at backend startup.
- Added document processing status, timestamps, page totals, counters, percentage, and error fields to the existing `Document` model.
- Added page-by-page PDF.js text extraction. Pages with fewer than 24 non-whitespace characters are rendered one at a time and sent to local Tesseract. PDF pages and the original private PDF are not rewritten or moved.
- Added a replaceable OCR service boundary, local Tesseract TSV handling, confidence capture, language/path environment settings, and per-page OCR failure handling.
- Fixed TSV grouping to use block, paragraph, and line numbers. The regression test now covers distinct lines, paragraphs, and blocks.
- Added atomic processing acquisition, duplicate-processing rejection, persisted progress, retry of failed/pending pages, interrupted-page recovery, and paginated page/status endpoints.
- Added processing controls, live status polling, progress/count/error display, and extracted-text previews to the admin document cards.
- Document metadata updates synchronize the page vehicle reference; document deletion removes associated page records.
- Added backend API/processing integration coverage, PDF.js compatibility coverage, TSV parser coverage, and a real scanned-PDF OCR integration test.
- Fixed a Windows native crash during scanned-page rendering. The direct `@napi-rs/canvas` dependency was changed from 1.2.0 to `^0.1.100`, which matches PDF.js's compatible canvas version. `npm ls` confirms PDF.js and the OCR renderer resolve the same 0.1.100 version.
- Added a two-page image-only scan fixture from the public-domain 1920 *The automobile owner's guide*, with source and page-order attribution in `backend/test/fixtures/README.md`.
- Updated README guidance for a no-admin, user-owned Tesseract folder, language data, `TESSDATA_PREFIX`, and the disposable MongoDB test URI.

## Verification completed

- **Portable Tesseract:** Tesseract 5.5.3.20260724 was extracted under `%TEMP%` and run without administrator access or changes to Windows system directories. English and Bengali models were present and listed by Tesseract. The release archive checksum matched the published package manifest used during verification.
- **Real scanned PDF:** PDF.js reported two pages with no selectable text, rendered both pages, and the document API stored both with extraction method `OCR`, positive confidence, and page numbers 1 and 2. OCR read `Typical Four-Cylinder Block` from page 1 and `Sunderman Carburetor` from page 2. Direct OCR confidence was 80.82 and 67.35, respectively. The returned text retained multiple lines.
- **Bengali and English:** With `TESSERACT_LANG=eng+ben`, the Bengali probe returned `ইঞ্জিন অয়েল চাপ: ৩৫ PSI` at confidence 92.1. The bilingual probe returned `ENGINE OIL PRESSURE: 35 PSI` and `ইঞ্জিন অয়েল চাপ: ৩৫ PSI` at confidence 93.88.
- **TSV grouping:** The regression test confirms words on one line stay together, separate lines stay separate, and different paragraph/block IDs do not merge.
- **MongoDB:** MongoDB Server 5.0 and its legacy `mongo.exe` client are installed; `mongosh` is absent. No listener was present on ports 27017 or 27018 before the test instance started. A fresh instance bound to `127.0.0.1:27018` using a temporary data directory, and its ping command returned 1. The suite ran with `TEST_MONGODB_URI=mongodb://127.0.0.1:27018/automotive_milestone3_test`. The integration harness dropped the disposable database before and after the run. The temporary server was stopped afterward; neither port 27017 nor 27018 is listening. A separate preexisting `mongod` process (PID 3996) remains, but has no listener on those ports and was left untouched.
- **Backend:** `npm test` passed: 4 tests, 0 failures, 0 skips, including real scanned-PDF OCR. `node --check` passed for all 21 backend JavaScript source/test files.
- **Frontend:** ESLint passed, `npx tsc --noEmit` passed, and the Next.js production build passed.
- **Dependency audit:** `npm audit --offline` passed with 0 vulnerabilities reported.
- **Workspace:** `git diff --check` passed. No commit or push was made.

## Remaining work and known limits

1. The verified Tesseract runtime currently resides in `%TEMP%`, so Windows may eventually clear it. README now documents a durable per-user location under `%LOCALAPPDATA%`; no files were written outside the workspace and permitted temporary storage.
2. Milestone 4 and later milestones have not been started.

## Files changed

Modified:

- `README.md`
- `backend/package.json`
- `backend/package-lock.json`
- `backend/src/controllers/document.controller.js`
- `backend/src/models/Document.js`
- `backend/src/routes/document.routes.js`
- `backend/src/server.js`
- `backend/test/documentProcessing.integration.test.js`
- `backend/test/ocrService.test.js`
- `frontend/src/app/globals.css`
- `frontend/src/components/admin/DocumentManagement.tsx`

Added:

- `MILESTONE_3_PROGRESS_REPORT.md` (this report)
- `backend/src/models/DocumentPage.js`
- `backend/src/services/documentProcessing.service.js`
- `backend/src/services/ocrService.js`
- `backend/src/services/pdfTextExtractor.js`
- `backend/test/fixtures/README.md`
- `backend/test/fixtures/automobile-owners-guide-scans.pdf`
- `backend/test/pdfTextExtractor.compat.test.js`
- `backend/test/documentProcessing.integration.test.js` (existing integration test file extended with scanned OCR coverage)
- `backend/test/ocrService.test.js` (existing TSV test extended for block and paragraph grouping)

The test run did not change `.env` files, MongoDB application records, or existing uploaded documents. No Git commit or push was made.

## Resume point

Milestone 3's OCR and MongoDB verification is complete. If continuing Milestone 3, first move/extract Tesseract into the documented per-user folder and set `TESSERACT_PATH`, `TESSDATA_PREFIX`, and `TESSERACT_LANG` for the backend process. Do not begin the next milestone without a separate instruction.
