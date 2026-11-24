# AI Automotive Expert

An AI assistant that answers vehicle maintenance and troubleshooting questions using your vehicle manuals and parts catalogues as its primary knowledge source.

## Stack
- Frontend: Next.js (App Router) + TypeScript
- Backend: Node.js + Express
- Database: MongoDB (Mongoose)

## Requirements
- Node.js 20.9 or newer
- npm
- MongoDB Atlas account (we will configure this in a later step)

## Setup

From this project directory:

```bash
npm run install:all
```

Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` to your MongoDB connection string. `FRONTEND_URL` configures the allowed browser origin for the API. Copy `frontend/.env.example` to `frontend/.env.local`; `NEXT_PUBLIC_API_URL` points the browser to the Express API and is read by Next.js at build time.

Start both applications:

```bash
npm run dev
```

Frontend: http://localhost:3000  
Backend health check: http://localhost:5000/api/health

## Vehicle management (Milestone 1)

The home page manages vehicles using the Express API and MongoDB. The backend must have a reachable MongoDB connection before vehicle endpoints can be used; without it they return `503` instead of sample data.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/vehicles` | List vehicles |
| GET | `/api/vehicles/:id` | Get one vehicle |
| POST | `/api/vehicles` | Create a vehicle |
| PUT | `/api/vehicles/:id` | Update provided vehicle fields |
| DELETE | `/api/vehicles/:id` | Delete a vehicle |

Vehicle creation requires `name`, `manufacturer`, `model`, and integer `year`. `variant` and `description` are optional. Years must be between 1886 and next year; text fields have length limits. API responses use `{ success, message?, data? }`. Invalid input and IDs return `400`, missing records return `404`, and unavailable MongoDB returns `503`.

The Mongoose Vehicle schema uses `timestamps`, so `createdAt` and `updatedAt` are maintained automatically. Its vehicle identity fields and metadata can be referenced by future manual and chunk records without introducing unused models in this milestone.

Start the backend and frontend with MongoDB configured:

```bash
npm run dev
```

## PDF extraction and OCR (Milestone 3)

Documents stay in `backend/private-storage/documents`; processing reads them in place and does not publish or rewrite the uploaded PDF. PDF.js extracts selectable text one page at a time. Pages with fewer than 24 non-whitespace characters are rendered one at a time and passed to the local Tesseract OCR command. OCR is behind a small provider function so another provider can be substituted later. Per-page text, extraction method, OCR confidence, status, errors, document progress, and vehicle/document references are stored in MongoDB. A unique `(documentId, pageNumber)` index prevents duplicate page records.

Install the backend packages with `npm --prefix backend install`. A Windows Tesseract setup does not need administrator access: extract the official [UB Mannheim Windows build](https://github.com/UB-Mannheim/tesseract/wiki) into a folder you own, such as `%LOCALAPPDATA%\Programs\Tesseract-OCR`, and put the required `.traineddata` files in its `tessdata` folder. This avoids Windows system directories.

```powershell
$env:TESSERACT_PATH = "$env:LOCALAPPDATA\Programs\Tesseract-OCR\tesseract.exe"
$env:TESSDATA_PREFIX = "$env:LOCALAPPDATA\Programs\Tesseract-OCR\tessdata"
$env:TESSERACT_LANG = "eng"
```

The default executable is `tesseract` from `PATH`, and the default language is `eng`. Add other installed languages to `TESSERACT_LANG` (for example `eng+ben`); each language needs its matching model in `tessdata`. Scanned pages fail with a clear page-level error if Tesseract or the requested language data is unavailable; selectable text pages do not require Tesseract. The API is `POST /api/documents/:id/process`, `POST /api/documents/:id/reprocess`, `GET /api/documents/:id/processing`, and paginated `GET /api/documents/:id/pages?page=1&limit=20`. The admin document cards poll status while processing is active.

The backend integration suite does not start MongoDB. Start a local MongoDB server separately, then point the suite at a disposable database whose name contains `test`; the test harness drops that database before and after its run. If `TEST_MONGODB_URI` is unset, the MongoDB integration test is skipped. For the real scanned-PDF OCR integration test, also set `TESSERACT_PATH` (and `TESSDATA_PREFIX` if the models are outside Tesseract's default data directory). In PowerShell:

```powershell
$env:TEST_MONGODB_URI = "mongodb://127.0.0.1:27017/automotive_milestone3_test"
npm --prefix backend test
```

## Development roadmap
1. Project foundation and API connection (complete)
2. MongoDB connection and Vehicle data model (complete)
3. Vehicle management (complete); document management pending
4. PDF text extraction and OCR pipeline (complete)
5. Manual-grounded retrieval (RAG) with vehicle-level filtering
6. AI chat with page-level citations
7. Optional web research with clearly separated sources
8. Usage limits, admin controls and subscription-ready architecture

The AI must not mix manuals between vehicle models. Every indexed document chunk will carry vehicle/model and document metadata.
