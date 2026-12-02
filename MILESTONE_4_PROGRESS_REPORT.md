# Milestone 4–5 Progress Report — Next.js full-stack, RAG and AI chat

**Date:** 2 December 2026 · No git commit or push was made.

## What changed

- **Single Next.js app.** All Express routes, Mongoose models and services were ported to TypeScript route handlers in `frontend/src/app/api` and `frontend/src/lib/server`. Behaviour of Milestone 1–3 endpoints is preserved (same paths, response shape, validation, atomic processing claim, staged deletes, page-level OCR). The browser now calls same-origin `/api/...`; `NEXT_PUBLIC_API_URL` is no longer used.
- **Knowledge index (plan §4–5).** New `DocumentChunk` model; deterministic page-local chunker (exact-substring offsets, overlap, identifier terms); per-document `activeIndexRevision`/`previousIndexRevision` pointer switched only after a generation is fully written; embedding reuse by content hash; automatic indexing after extraction; manual `reindex`; separate `indexingStatus` (extraction `processingStatus` keeps its meaning).
- **Retrieval (plan §8–9).** `POST /api/vehicles/:id/retrieval/search` — mandatory vehicle scope in every branch; BM25 keyword (Unicode-aware, Bengali + English), exact identifier branch, semantic branch (Atlas `$vectorSearch` with automatic in-app cosine fallback); application-level RRF; only chunks matching each manual's active revision are returned; citations use relative `/api/documents/:id/file#page=N`.
- **AI chat (beyond plan §1 scope, per roadmap item 6).** `POST /api/chat` streams NDJSON: vehicle detection (or a clarify prompt), English query planning for Bengali questions, grounded answer with `[S#]` citations, safety notes, and an evidence-only mode when no AI key is configured.
- **Security.** Admin password login (HMAC-signed httpOnly cookie, rate-limited), middleware on `/admin`, server-side checks on every admin API route. Vehicle delete is blocked while manuals exist (409). Vehicle edits sync manual snapshots; manual vehicle reassignment moves page and chunk scope. Next.js upgraded 15.2.4 → 15.5.29 (fixes the critical advisory reported by `npm audit`).
- **UI.** Rebuilt chat app (conversation sidebar stored in the browser, vehicle picker, streaming markdown answers, citation chips, source cards, PDF page drawer) and admin (dashboard with pipeline/system health, manuals with extraction + index status, drag-and-drop upload, knowledge search lab, login).

## Round 2 — accounts, history, feedback, limits (2 Dec 2026)

- **Accounts:** `User` model (scrypt password hashes), register/login/logout, Reader/Admin roles, pending/blocked status; first account becomes Admin; `ADMIN_PASSWORD` kept as an emergency login. One signed session cookie for everyone; admin pages and APIs check the role server-side.
- **Access policy:** `PUBLIC_ACCESS=open|login` (login also protects search and PDF file links), `REGISTRATION=open|approval|closed`.
- **Usage limits:** atomic per-day counters (`UsageCounter`, TTL-cleaned) — guests by hashed IP, users by account (per-user override); admins unlimited; quota refunded when the answer fails or the vehicle must be clarified.
- **Chat history:** `Conversation` model for signed-in users (all devices); guests keep browser history. Follow-up questions use the stored history.
- **Feedback & Insights:** every answer is logged (`QuestionLog`); 👍/👎 from the asker; Admin → Insights shows daily volume, per-vehicle usage, satisfaction, unanswered (no-source) questions, errors, with a review workflow.
- **Admin → Users:** approve, block, change role, per-user daily limit, delete (with history).
- **PWA:** web manifest and app icons — installable on Android/desktop; iOS home-screen icon.

## Verified (in a Linux build environment)

- `npx tsc --noEmit`, ESLint, and `next build` pass.
- `npm test`: 14 passed (incl. password hashing and session payloads) (incl. Gemini provider tests against a mock OpenAI-compatible server), 0 failed — chunk offsets/determinism, identifier extraction, TSV grouping, tokenizer, BM25, vehicle detection, session-token tampering, and the real two-page scanned fixture through PDF.js + Tesseract + chunker.
- Production server smoke test: `/api/health`; unauthenticated admin page → redirect to `/login`; admin API → 401; wrong password → 401; correct password → admin pages 200; without `MONGODB_URI` APIs return a clear 503.
- UI checked visually at desktop and mobile widths with mocked API data (chat signed-in/guest, login, register, Users, Insights).
- Production smoke test of the new auth routes: admin password login sets a session that unlocks admin pages; register validation; manifest served.

## Not verified yet

- Accounts, history, quotas and insights against the real database (same reason as below).
- Against the real MongoDB Atlas database (not reachable from the build environment): upload → process → index → chat on real data, Atlas `$vectorSearch`, and the OpenAI calls (no key configured).
- `npm audit` still reports PostCSS advisories inside Next.js's own build tooling; the fix requires Next 16 (major upgrade, not done).

## Next steps

1. `cd frontend`, `npm install`, `npm run setup` (Gemini key), `npm run dev`, and press **Index তৈরি** on already processed manuals.
2. Google Gemini is the default AI provider (`GEMINI_API_KEY`); provider calls were tested only against a local mock server; optionally create the Atlas vector index from the dashboard.
3. Set `ADMIN_PASSWORD` and `AUTH_SECRET` before any deployment.
4. Build an evaluation set of real Bengali/English questions per vehicle to tune chunk size and ranking weights.
