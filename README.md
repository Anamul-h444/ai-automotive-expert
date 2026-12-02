# AI Automotive Expert

AI assistant that answers vehicle maintenance and troubleshooting questions **from your own vehicle manuals**, with the exact manual page cited for every fact. Bengali and English questions are supported.

## Stack (single Next.js app)

Everything — UI and API — now lives in **`frontend/`** (Next.js 15 App Router + TypeScript). The old Express server in `backend/` is no longer used; see *Migrating from the Express backend* below.

- Database: MongoDB (Mongoose) — Atlas recommended
- PDF text: PDF.js, page by page; scanned pages → local **Tesseract OCR**
- Retrieval (RAG): page-local chunks → **hybrid search** (BM25 keyword + exact part-number/fault-code match + semantic embeddings) fused with Reciprocal Rank Fusion, always **scoped to one vehicle**
- Answers: Google Gemini (or any OpenAI-compatible API), streamed, with `[S1]` citations that open the PDF at the cited page
- Accounts: Reader/Admin roles, server-side chat history, 👍/👎 feedback, daily question limits, admin Insights
- Installable on phones as an app (PWA)

## Setup

Requirements: Node.js 20.11+, npm, MongoDB connection string, optional Tesseract and OpenAI key.

```bash
cd frontend
npm install
npm run setup     # creates .env.local: copies MONGODB_URI from backend/.env, asks for your Gemini key and checks it
npm run dev
```

Gemini key: https://aistudio.google.com/apikey → **Create API key**. On the free tier Google may use prompts and answers to improve its products — check that this is acceptable for your manuals.

Open http://localhost:3000 (chat) and http://localhost:3000/admin (admin). From the project root you can also run `npm run dev`.

### Environment (`frontend/.env.local`)

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string (required) |
| `MONGODB_DNS_SERVERS` | Optional DNS servers for Atlas SRV lookups |
| `AUTH_SECRET` | Signs login sessions (required in production; `npm run setup` generates it) |
| `ADMIN_PASSWORD` | Optional emergency admin login. Without it, admin pages are open only in `npm run dev`; the **first registered account becomes Admin** |
| `AI_PROVIDER`, `GEMINI_API_KEY` | Google Gemini (default when a Gemini key is set). Without any key, chat shows matching manual passages with page links |
| `GEMINI_CHAT_MODEL`, `GEMINI_PLANNER_MODEL`, `GEMINI_EMBEDDING_MODEL` | Defaults `gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-embedding-001` (`npm run setup` picks what your key can use) |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_CHAT_MODEL`, `OPENAI_EMBEDDING_MODEL`, `EMBEDDINGS=off` | Alternative: OpenAI or any OpenAI-compatible API (set `AI_PROVIDER=openai`) |
| `VECTOR_SEARCH` | `auto` (Atlas `$vectorSearch`, falls back to in-app cosine), `atlas`, or `local` |
| `TESSERACT_PATH`, `TESSDATA_PREFIX`, `TESSERACT_LANG` | OCR executable, language data, languages (e.g. `eng+ben`) |
| `PUBLIC_ACCESS` | `open` (guests may ask, limited) or `login` (chat, search and PDF links need an account) |
| `REGISTRATION` | `open`, `approval` (admin approves in Admin → Users) or `closed` |
| `GUEST_DAILY_LIMIT`, `USER_DAILY_LIMIT` | Questions per day for guests (per IP) and accounts (defaults 10 / 100; per-user override in Admin → Users). Admins are unlimited |
| `DOCUMENT_STORAGE_DIR` | Private PDF folder (default `frontend/private-storage`) |

Windows Tesseract without admin rights: extract the [UB Mannheim build](https://github.com/UB-Mannheim/tesseract/wiki) to `%LOCALAPPDATA%\Programs\Tesseract-OCR`, put `eng`/`ben` `.traineddata` in `tessdata`, and set the two paths above.

## How it works

1. **Admin → Vehicles**: add each vehicle (name/model are also used to auto-detect the vehicle from a question).
2. **Admin → Manuals**: upload a PDF. With "process after upload" ticked, extraction starts immediately; selectable text is read with PDF.js, low-text pages are OCR'd.
3. When extraction finishes, the manual is **indexed automatically**: deterministic page-local chunks (each chunk is an exact substring of one page), identifier terms, and embeddings if a key is configured. A new index generation goes live only after it is complete (`activeIndexRevision`), so search never sees a half-built manual. Unchanged chunks reuse stored embeddings.
4. **Chat** (`/`): pick a vehicle or let it be detected from the question. The server plans English search queries for Bengali questions, retrieves evidence for that vehicle only, and streams a cited answer. Click a citation to open the PDF page.
5. **Admin → Knowledge Search**: inspect exactly which passages retrieval returns.
6. **Accounts**: people register at `/register` (the first account becomes Admin). Signed-in users get history on every device and a higher daily limit; guests keep history in their browser.
7. **Admin → Insights**: questions per day and per vehicle, satisfaction from 👍/👎, questions where no manual passage was found, and errors — fix the manual or index, then mark them reviewed.
8. **Admin → Users**: approve, block, promote to Admin, and set per-user daily limits.

Optional: on the dashboard, "Atlas Vector Search index তৈরি করুন" creates the `document_chunks_vector_v1` index on Atlas for faster semantic search. Without it, semantic search runs in-app.

## API

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/health` | public |
| GET / POST | `/api/vehicles` | GET public, POST admin |
| GET / PUT / DELETE | `/api/vehicles/:id` | GET public, others admin (delete blocked while manuals exist → 409) |
| POST | `/api/vehicles/:id/retrieval/search` | public; evidence-only, vehicle-scoped |
| POST | `/api/chat` | public or signed-in (per `PUBLIC_ACCESS`), daily-limited; NDJSON stream (`meta`, `vehicle`, `sources`, `delta`, `done`, `saved`, `clarify`, `error`) |
| GET / POST | `/api/documents` | admin (list / multipart upload, field `file`) |
| GET / PUT / DELETE | `/api/documents/:id` | admin |
| GET | `/api/documents/:id/file` | public (citations open `#page=N`) |
| POST | `/api/documents/:id/process`, `/reprocess`, `/reindex` | admin |
| GET | `/api/documents/:id/processing`, `/indexing`, `/pages?page=&limit=` | admin |
| GET | `/api/admin/overview`; POST `/api/admin/vector-index` | admin |
| POST | `/api/auth/register`, `/api/auth/login` (`{email,password}` or `{password}` for ADMIN_PASSWORD), `/api/auth/logout`; GET `/api/auth/session` | — |
| GET / DELETE | `/api/conversations`, `/api/conversations/:id` | signed-in user (own history) |
| POST | `/api/chat/feedback` `{messageId, rating: "up"\|"down"\|null, comment?}` | the person who asked |
| GET / PATCH / DELETE | `/api/admin/users`, `/api/admin/users/:id` | admin |
| GET | `/api/admin/insights?view=all\|down\|nosource\|errors`; PATCH/DELETE `/api/admin/questions/:id` | admin |

Responses use `{ success, message?, data?, meta? }`.

## Tests

```bash
cd frontend
npm test        # Gemini provider (mock server: 429 retry, embeddings, planner, streaming), chunker, TSV parser, BM25, vehicle detection, session tokens, real scanned-PDF OCR (skipped if Tesseract is missing)
npm run lint
npx tsc --noEmit
npm run build
```

## Migrating from the Express backend

- `npm run setup` copies `MONGODB_URI` from `backend/.env` into `frontend/.env.local`; the same database and collections are used.
- Stored PDFs were copied from `backend/private-storage/documents` to `frontend/private-storage/documents`, so existing manuals keep working.
- Manuals processed before this change have no AI index yet: open **Admin → Manuals** and press **Index তৈরি** on each.
- Once everything works, the `backend/` folder can be deleted.

## Roadmap

1. ~~Foundation, MongoDB, vehicle management~~
2. ~~PDF extraction and OCR~~
3. ~~Manual-grounded retrieval (RAG) with vehicle isolation~~
4. ~~AI chat with page-level citations~~
5. ~~Reader accounts, server-side chat history, feedback, usage limits, insights, PWA~~
6. Optional web research with clearly separated sources
7. Payments / subscription plans on top of the per-user daily limits
