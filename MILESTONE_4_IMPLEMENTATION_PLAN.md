# Milestone 4 Implementation Plan: RAG and Vector Search Engine

**Status:** Planning only. No application code, package files, or runtime configuration were changed for this plan. Phase 1 has not started and requires the user's approval.

## 1. Approved decisions

These are user-approved design constraints, not implementation claims:

- **Manual access:** Shared Library.
- **Vector database:** MongoDB Atlas Vector Search.
- **Embedding baseline:** OpenAI `text-embedding-3-small`.
- **Retrieval:** Vehicle-filtered semantic and lexical search.
- **Citations:** Manual metadata and exact PDF page references.

The retrieval API will require a selected vehicle. Shared Library means the same manual library is available to authenticated Reader accounts; it does not mean anonymous public access and it does not permit a query to search across vehicles. Milestone 4 returns evidence excerpts and citations only. AI-generated answers, chat history, and conversation memory are explicitly outside this milestone.

## 2. Verified project facts

Verified by reading the current source and Milestone 3 report:

- The backend is Express on Node.js with Mongoose; the frontend is Next.js App Router with TypeScript. The backend currently depends on Mongoose, Express, PDF.js, and the local OCR renderer. There is no embedding provider, chunk model, Vector Search query, Atlas Search query, or retrieval endpoint yet.
- `Document` already stores `vehicleId`, a manufacturer and model snapshot, `documentType`, `version`, PDF metadata and local private-storage metadata. It has PDF extraction status fields. Its existing `processingStatus` describes PDF extraction/OCR and must retain that meaning.
- `DocumentPage` is the durable extraction result: one-based `pageNumber`, `extractedText`, `extractionMethod`, OCR confidence, processing status and errors. `(documentId, pageNumber)` is unique. It is the canonical source from which chunks should be reproducibly built.
- `documentProcessing.service.js` extracts selectable page text and runs OCR for pages below the existing text threshold. It persists page results and progress. It currently creates no chunks or embeddings.
- `GET /api/documents/:id/file` serves the existing PDF inline. This is the source for browser page links. The upload flow snapshots vehicle manufacturer/model onto `Document`; changing a Vehicle does not currently synchronize those snapshots.
- The vehicle API has no retrieval endpoint. The home page has a question composer but currently reports that the AI service is not ready; it has no vehicle selector and does not submit a search.
- The backend currently has no `backend/.env.example` in the tracked project file listing even though `README.md` tells developers to copy it. Do not read or print the existing `backend/.env` while adding configuration. A sanitized example file is proposed below.
- The Milestone 3 report documents MongoDB Server 5.0 and a successful isolated local integration-test run. It also records that no MongoDB listener remained after that run. This proves neither an Atlas deployment nor Atlas Vector Search capability is configured. MongoDB Server 5.0 must not be treated as a Vector Search target.
- The Milestone 3 report's heading still says Milestone 3 “remains active,” although its verification section records the requested work as complete and the user has since confirmed completion. This is a stale report status, not evidence that Milestone 3 extraction is missing.
- The Milestone 3 report records its Bengali probe as readable Unicode Bengali (`ইঞ্জিন অয়েল চাপ: ৩৫ PSI`), not mojibake. I rechecked the existing `recognizeImage` service without using MongoDB: an in-memory PNG rendered from that report text was OCR'd with the installed portable Tesseract and `ben+eng`. The result contained Bengali Unicode code points and no mojibake, but misread `অয়েল` as Latin `BCAA` at confidence 86.19. The service decodes Tesseract stdout as UTF-8. This confirms the stdout decode path can preserve Bengali code points, but also shows Bengali OCR recognition is imperfect. The old plan's mojibake statement was incorrect. No database, app code, package, or persisted file was changed for this probe.

Most facts above are source-review findings. The Bengali OCR bullet is a focused runtime diagnostic through the existing OCR service; it did not use MongoDB or verify later pipeline stages.

## 3. Proposed architecture

```text
Private PDF
   │ existing PDF.js / Tesseract extraction (Milestone 3)
   ▼
DocumentPage (one-based page, extracted text, extraction metadata)
   │ deterministic page-local chunker
   ▼
DocumentChunk (text + source metadata + 1536-dim embedding)
   ├── Atlas Vector Search: semantic candidates
   └── Atlas Search: lexical and exact identifier candidates
            │ mandatory vehicle filter on both branches
            ▼
       application-level Reciprocal Rank Fusion (RRF)
            ▼
       evidence excerpts + manual metadata + exact page links
```

`DocumentPage` remains the extraction record; `DocumentChunk` is a derived, rebuildable retrieval index. Keep chunks and vectors in a new MongoDB collection in the same Atlas database. This avoids a second datastore and keeps vehicle, page and manual references close to the existing Mongoose data. Do not alter OCR behavior as part of chunking; invoke indexing only after usable page text is persisted. The API and frontend return/display source passages, metadata, and citations; they do not compose an answer or persist conversations.

### Retrieval isolation invariant

Every search must receive a valid `vehicleId` in the route, load that `Vehicle`, and use its canonical ID as a **mandatory pre-filter inside both Atlas Vector Search and Atlas Search**. The application must never issue a global search and filter vehicles afterward. `manufacturer`, `vehicleModel`, `documentType`, `version`, and other filters may narrow results but can never widen them beyond the required vehicle. If a client supplies a manufacturer or model constraint, validate it against the selected vehicle or the available manual metadata for that vehicle. A missing vehicle ID is a request error; it must not trigger an unscoped search.

Access is split into two roles: **Reader** can list/read the shared library, retrieve evidence, and read cited PDF pages; **Admin** can create/update/delete vehicles and manuals, upload PDFs, process/reprocess, reindex, and manage metadata. Admin also has Reader capabilities. The current source has no authentication middleware, so public deployment is blocked until an identity provider/session integration and server-side role checks protect every API route and PDF access. CORS is not authorization. Vehicle filters isolate retrieval data; they do not replace authentication or roles.

### Read access, management access, and deployment gate

| Access | Allowed operations | Enforcement |
|---|---|---|
| Reader | List vehicles/manuals, read document metadata/pages, run vehicle-scoped evidence retrieval, open cited PDFs. | Authenticated Reader or Admin session; every route checks identity and resource existence. |
| Admin | Reader operations plus vehicle/manual CRUD, PDF upload/delete, extraction/reprocess, reindex, and indexing diagnostics. | Server-side Admin role check on every mutating/management route; uploaded PDFs remain private and are served only through an authorized endpoint. |

There is no current auth provider, login, session middleware, or role middleware in the repository. Until one is selected and implemented, keep API and PDF management local/private-network only; do not expose the Express server publicly. Before public deployment, add an authentication adapter and `requireRole` middleware, apply Reader checks to all reads and Admin checks to every write/management route, and protect `/api/documents/:id/file` as a Reader operation. Only a minimal health/readiness endpoint may remain anonymous. CORS, an unguessable URL, and hiding buttons in the frontend do not secure the API.

`OPENAI_API_KEY`, `MONGODB_URI`, auth signing secrets, and other credentials remain server-side in deployment secrets. Never use a `NEXT_PUBLIC_` prefix for them, return them in API responses, inject them into client components, or log request headers. The browser receives only the API base URL, session cookie/token managed by the selected auth design, and evidence result fields; never an embedding vector or provider key.

## 4. DocumentChunk Mongoose schema proposal

One chunk belongs to exactly one PDF page. The following is a design contract, not code already added:

| Field | Type / constraints | Purpose |
|---|---|---|
| `chunkKey` | required unique string, SHA-256 hex | Deterministic upsert key; stable for the same source text and indexing recipe. |
| `documentId` | required ObjectId ref `Document` | Manual identity and citation lookup. |
| `documentPageId` | required ObjectId ref `DocumentPage` | Canonical source page. |
| `vehicleId` | required ObjectId ref `Vehicle` | Mandatory query-scope field; copied from the page/document and checked against the parent. |
| `pageNumber` | required integer >= 1 | Original one-based PDF page number. |
| `chunkIndex` | required integer >= 0 | Order within a page, starting at zero. |
| `startOffset`, `endOffset` | required integer offsets in JavaScript UTF-16 code units | Exact `extractedText.slice(startOffset, endOffset)` boundaries; end is exclusive. No Unicode normalization is applied to the stored source or chunk excerpt. |
| `text` | required non-empty string | Exact excerpt sent for embedding and returned as evidence. |
| `contentHash` | required SHA-256 string | Detects source excerpt changes; hash exact UTF-8 text bytes without normalization. |
| `tokenCount` | non-negative integer | Chunk sizing/diagnostics; computed with the selected tokenizer. |
| `identifierTerms` | string array | Normalized part numbers, fault codes and measurement tokens for exact lexical matching. |
| `manufacturer`, `vehicleModel` | required strings | Denormalized metadata for filters and source snapshots. |
| `documentType`, `version` | required string | Exact manual filters; sourced from `Document`. |
| `extractionMethod`, `ocrConfidence` | enum / nullable number | Evidence quality metadata inherited from `DocumentPage`. |
| `chunkerVersion` | required string | Makes chunk boundaries and hashes reproducible across algorithm changes. |
| `indexRevision` | required string | Identifies the chunker + embedding model/dimensions + metadata recipe. |
| `embeddingModel`, `embeddingDimensions` | required string / integer | Records how the vector was produced. |
| `embedding` | required numeric array, 1536 values for baseline | Atlas Vector Search vector field. Exclude from normal API projections. |
| `indexStatus` | enum `PENDING`, `READY`, `FAILED` | A complete staged generation can be `READY`; the parent Document pointer decides which generation is active. |
| timestamps | Mongoose timestamps | Audit and indexing operations. |

Recommended ordinary MongoDB indexes:

- Unique `{ chunkKey: 1 }`.
- Unique `{ documentPageId: 1, chunkerVersion: 1, indexRevision: 1, chunkIndex: 1 }` as a second guard against duplicate generation writes.
- `{ vehicleId: 1, indexStatus: 1, documentType: 1, version: 1 }` for operational filtering and cleanup.
- `{ documentId: 1, indexRevision: 1, pageNumber: 1 }` for rebuild and status operations.
- `{ identifierTerms: 1, vehicleId: 1 }` only if the chosen exact-term query uses ordinary MongoDB as an exact-match candidate branch; Atlas Search has its own index.

Use the project's explicit-index pattern (`autoIndex: false`) for standard Mongoose indexes. Atlas Search and Vector Search indexes are separate Atlas-managed definitions; `Model.createIndexes()` does not provision them. Do not persist the vector in API responses.

### Parent-document and vehicle lifecycle fields

The per-Document pointer lives on `Document`, not as a global environment setting:

- `activeIndexRevision: string | null` — sole retrieval authority for the manual; null means never successfully indexed.
- `previousIndexRevision: string | null` — last known-good generation retained for rollback.
- `targetIndexRevision: string | null` — generation currently being built/validated.
- `indexingStatus` — `EMPTY`, `INDEXING`, `REINDEXING`, `READY`, `PARTIAL`, `FAILED`, or `DELETING`; status is for operations/UI, not a replacement for pointer equality. A `FAILED` reindex with a non-null active pointer continues serving the old generation.
- `indexStartedAt`, `indexCompletedAt`, `indexError`, `indexedChunkCount`, and expected page/chunk counts — progress and diagnostics.

`Vehicle.manualCount` is a non-negative maintained counter. Before enforcement, backfill/audit it from `Document.vehicleId`. Every manual create, delete, and reassignment updates the counter and corresponding Document in the same MongoDB transaction. Vehicle manufacturer/model edits use `Vehicle.metadataUpdateStatus` (`READY`, `UPDATING`, `FAILED`) plus a target metadata revision; Reader retrieval fails closed for that vehicle while status is not `READY`.

`PendingFileCleanup` stores the staged private-storage path, original stored filename/document ID, attempt count, last error, and timestamps. It contains no public URL or secret. Cleanup removes the record only after the staged file is unlinked; restart recovery retries remaining records.

## 5. Deterministic page-based chunking and idempotent indexing

### Chunking rules

1. Read only `DocumentPage` records with `processingStatus: COMPLETED` and non-whitespace `extractedText`. Do not create chunks for `PENDING` or `FAILED` pages. Index completed pages even when the document has other failed pages, and report indexing as partial when appropriate.
2. Chunk each page independently. Never join text across page boundaries. Every chunk's `pageNumber` is the original one-based PDF page number.
3. Preserve `extractedText` unchanged as the canonical page text. Each chunk's `text` must be an exact substring of the stored page text; do not normalize line endings, normalize Unicode, trim combining marks, or replace characters before saving the chunk or sending embedding input. Compute offsets in JavaScript UTF-16 code units so the invariant `page.extractedText.slice(startOffset, endOffset) === chunk.text` is directly testable. Derived identifier lookup terms may use a separate normalized value, but never replace or mutate source text.
4. Prefer paragraph/line boundaries and then sentence boundaries. Split long paragraphs using a model-compatible tokenizer. Initial proposal: target 400 tokens with 60-token overlap; accept shorter page tails and a single short chunk for short pages. Treat these as tunable defaults to measure against manuals, not a claim of optimality.
5. Keep chunk input under the provider limit (8192 tokens for the approved baseline); apply a safety margin and reject/recursively split oversize input. Set a configurable maximum text-character guard as a second protection.
6. Extract `identifierTerms` alongside chunking, preserving the original text. Normalize only the derived lookup terms (Unicode NFKC and uppercase); retain the exact source substring for embedding, display, and citation. Cover part codes (`AX-42`), diagnostic codes (`P0300`), serial-like identifiers, and numeric values with units (`120 Nm`, `0.25 mm`). Do not turn every number into a high-priority exact identifier.
7. Hash the exact chunk UTF-8 bytes. Define `indexRevision` deterministically from the document ID, chunker version, model/dimensions, source page-text hashes, and indexed metadata revision. Define `chunkKey` from `documentId`, `indexRevision`, `pageNumber`, `chunkIndex`, and `contentHash`. Re-running the same recipe must produce the same revision, keys, offsets, and text.

### Idempotency, revisions and lifecycle

- Add separate index state to `Document`: `indexingStatus`, `indexStartedAt`, `indexCompletedAt`, `indexError`, `indexedChunkCount`, `activeIndexRevision`, `previousIndexRevision`, and `targetIndexRevision`. `activeIndexRevision` is a per-document pointer, not a cluster-wide setting. Do not overload Milestone 3's PDF `processingStatus` or page counters.
- Claim indexing with a conditional update so a duplicate request cannot run the same document concurrently. Persist page/batch progress and retry failures. On backend restart, find stale `PROCESSING` index jobs and make them eligible for retry.
- Upsert chunks by deterministic key. Repeated indexing with unchanged content must not increase the live chunk count or repeat embedding charges for already valid chunks. Changed content must produce updated/replaced chunks.
- **Build:** leave `Document.activeIndexRevision` pointing to the working generation. Build the deterministic target generation in `DocumentChunk` with `indexStatus: READY`, but do not change the pointer. New candidates may enter Atlas indexes, yet retrieval rejects them until the parent pointer matches.
- **Validate:** confirm expected chunk/page counts in MongoDB, Atlas index definitions are `READY`, and the target generation is discoverable through both lexical and vector canary queries constrained by `documentId` + `indexRevision`. Atlas Search indexes are eventually consistent, so wait/poll for the target generation before cutover; retain the old generation throughout. If validation fails, mark the target failed and keep the old pointer unchanged.
- **Cut over:** in a short MongoDB transaction, conditionally update the parent Document from the expected prior `activeIndexRevision` to the target and store the prior value in `previousIndexRevision`. No chunk active flags are flipped. This one parent pointer is authoritative for each document, so different documents can and normally will have different active revision strings in the same query.
- **Read:** both candidate queries first apply `vehicleId`, `indexStatus: READY`, and optional metadata filters in their Atlas stage. They then `$lookup` the parent Document and keep a candidate only if `chunk.indexRevision === document.activeIndexRevision` and the chunk's vehicle/filter snapshots still match the parent. This post-search check is required because Atlas indexes can lag writes and the active revision cannot be a single query-wide filter. Overfetch candidates and retry with a larger bounded candidate window when stale revisions are discarded; never remove the vehicle filter.
- **Rollback and cleanup:** retain the prior generation and `previousIndexRevision` for a defined rollback window. Roll back by atomically restoring the parent pointer if the new generation fails canary/quality checks. Delete non-active generations only after the new revision has remained healthy through the rollback window. A crash before pointer update leaves old search active; a crash after commit leaves both generations stored but only the pointer-matching one returnable.
- Metadata edits to `Document` (`documentType`, `version`, `vehicleId`) create a new metadata generation, copying existing vectors when chunk text/model/dimensions are unchanged. After target chunks are visible in both Atlas indexes, one transaction updates the Document metadata and `activeIndexRevision` together. Title/description edits update the parent directly because citation metadata is read from the parent and those fields are not indexed. Vehicle reassignment also moves page scope and attached-manual counters in that transaction; old chunks fail the parent pointer/vehicle comparison immediately after commit.
- Vehicle manufacturer/model edits use this order: (1) atomically set `Vehicle.metadataUpdateStatus: UPDATING` and reject new attach/reassign operations; retrieval returns retryable `503` for the whole Vehicle. (2) Build metadata-only target generations for every attached manual, copying vectors. (3) Wait for the targets to be visible in both Atlas paths and validate counts/canaries. (4) In one transaction per Document, update its manufacturer/model snapshot and active pointer while retrieval remains blocked. (5) Update the canonical Vehicle fields and set its status to `READY` last. If interrupted, keep retrieval blocked and either resume or restore all affected Documents to their saved `previousIndexRevision` before returning the Vehicle to `READY`; never serve a mixture of model labels.
- **Manual deletion:** reject while PDF processing or indexing is active. Stage/move the private PDF to a non-served trash path. In one MongoDB transaction delete every `DocumentChunk` revision, all `DocumentPage` rows, the Document row, and decrement the Vehicle's attached-manual counter; create a durable file-cleanup task. If the DB transaction aborts, restore the staged PDF and clear the delete claim. After commit, unlink the staged PDF and clear the cleanup task; if unlink fails, retry from the durable task. Parent lookups also reject orphan chunks, so no deleted manual can be cited during cleanup.
- **Vehicle deletion:** prohibit deletion while an attached manual exists; return `409 VEHICLE_HAS_DOCUMENTS` and make no cascade. Maintain `Vehicle.manualCount` atomically on manual create/delete/reassignment. Create/reassignment transactions update the same Vehicle record so a concurrent delete cannot pass the zero-count check while a manual is being attached. Delete succeeds only when `manualCount === 0` and no pending metadata update exists.
- Re-running PDF extraction may change page text. Mark or retire affected chunks before making new text searchable. Keep Milestone 3's explicit reprocess semantics intact.

### Incomplete work / restart behavior

The current extraction worker uses `setImmediate`; it is not a durable queue. Initial Milestone 4 can follow existing architecture with a database-backed conditional job state and startup recovery. That approach must be single-process safe and must not start duplicate jobs on multiple backend replicas. If deployment is multi-instance, add a durable queue/lease mechanism as a separately reviewed dependency rather than assuming `setImmediate` provides delivery guarantees. MongoDB multi-document transactions require a replica-set/sharded deployment; Atlas is expected to provide this, while local standalone MongoDB 5.0 cannot validate the production transaction workflow. [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/)

## 6. Embedding provider interface

Keep vendor calls behind a provider boundary so chunking, storage, retrieval, and tests do not depend on OpenAI SDK types:

```ts
type EmbeddingRequest = {
  texts: string[];
  model: string;
  dimensions: number;
};

type EmbeddingResult = {
  model: string;
  dimensions: number;
  vectors: number[][]; // same order and length as request.texts
  inputTokens?: number;
};

interface EmbeddingProvider {
  embedTexts(request: EmbeddingRequest): Promise<EmbeddingResult>;
  embedQuery(text: string, options?: { model?: string; dimensions?: number }): Promise<number[]>;
}
```

Proposed implementation: `openaiEmbeddingProvider.js`, using Node 20's `fetch` to call the official embeddings endpoint so no SDK package is required for the first implementation. It reads `OPENAI_API_KEY` only on the server; never return it, log it, or commit a real value. Batch requests within provider count/token limits, preserve response order by `index`, apply timeout and bounded retry/backoff for transient errors, and fail clearly on auth/quota errors. Validate vector count, finite numeric values, and exactly 1536 dimensions. Use the same model and dimensions for document chunks and query vectors. Keep a deterministic fake provider for unit tests; live provider tests are opt-in and must not be part of a default offline suite.

OpenAI documents a default 1536-dimensional vector for `text-embedding-3-small`, a configurable `dimensions` parameter, and an 8192-token per-input limit. The API request also caps batch item count and aggregate tokens; chunk batches must respect the current API limits. Cosine similarity is the proposed metric. Bengali/English retrieval quality still needs an automotive-specific evaluation set. The approved model choice is a baseline, not a verified quality result. [OpenAI embeddings guide](https://developers.openai.com/api/docs/guides/embeddings), [Embeddings API reference](https://developers.openai.com/api/reference/resources/embeddings/methods/create)

## 7. Atlas index configuration

### Deployment requirement

Use an Atlas deployment with MongoDB Search and Vector Search available and provisioned. MongoDB's current compatibility documentation lists Atlas version requirements for Vector Search; do not target the installed MongoDB Server 5.0 for this feature. Confirm the actual Atlas deployment/version and Search availability before implementation. Current docs list Vector Search on qualifying Atlas versions and describe self-managed support separately; neither makes ordinary MongoDB Server 5.0 a valid assumption. [MongoDB `$vectorSearch` compatibility](https://www.mongodb.com/docs/manual/reference/operator/aggregation/vectorsearch/), [Vector Search query requirements](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage/)

`$rankFusion` is optional. MongoDB documents it for MongoDB 8.0 and later. To keep the design compatible with Atlas Vector Search deployments where this capability is not confirmed, the first implementation should run semantic and lexical queries separately and combine ranked results in application code using Reciprocal Rank Fusion (RRF). Switch to server-side `$rankFusion` only after checking the actual Atlas version and running the same golden-set tests. [MongoDB hybrid search compatibility](https://www.mongodb.com/docs/vector-search/hybrid-search/hybrid-search-overview/)

### Vector Search index

Proposed index name: `document_chunks_vector_v1`; collection: `documentchunks` (Mongoose default for `DocumentChunk`, unless an explicit collection name is set).

```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 1536, "similarity": "cosine" },
    { "type": "filter", "path": "vehicleId" },
    { "type": "filter", "path": "manufacturer" },
    { "type": "filter", "path": "vehicleModel" },
    { "type": "filter", "path": "documentType" },
    { "type": "filter", "path": "version" },
    { "type": "filter", "path": "documentId" },
    { "type": "filter", "path": "pageNumber" },
    { "type": "filter", "path": "indexRevision" },
    { "type": "filter", "path": "indexStatus" }
  ]
}
```

Required pre-filters: selected `vehicleId` and `indexStatus: "READY"`. Optional filters: exact `manufacturer`, `vehicleModel`, `documentType`, `version`, and page/document constraints. Do **not** prefilter by one global `indexRevision`: each Document has its own `activeIndexRevision`. The current revision is checked against the joined parent after candidate generation. Every Vector Search pre-filter path must be declared as `type: "filter"`; supported values include ObjectId, string, number, and boolean. [MongoDB Vector Search index field types](https://www.mongodb.com/docs/vector-search/indexes/vector-search-type/)

### Atlas Search lexical index

Proposed index name: `document_chunks_lexical_v1`, on the same collection. Static mappings should include:

- `text`: analyzed `string` field for normal lexical terms and phrases.
- `identifierTerms`: `token` field for exact equality on normalized identifier strings.
- `vehicleId`, `documentId`: `objectId` fields for equality filters.
- `manufacturer`, `vehicleModel`, `documentType`, `version`, `indexRevision`: `token` fields for exact metadata filters.
- `indexStatus`: token/string field for exact readiness filtering.

For Atlas Search, use a compound query: mandatory vehicle and ready filters, plus a text clause for `text` and a boosted exact `equals` clause on `identifierTerms` when the query contains identifier candidates. Confirm the static mapping/operator combination in a provisioned Atlas test index before finalizing the JSON. Exact identifiers should not depend solely on tokenization of prose. The Vector Search filter definition and Atlas Search mapping are separate index definitions and must both be provisioned and checked as `READY` before search is enabled. Atlas Search indexes are eventually consistent; a new generation must be visible in both indexes before the parent pointer is switched. [MongoDB Search indexing latency](https://www.mongodb.com/docs/search/performance/index-performance/), [MongoDB Search `equals`](https://www.mongodb.com/docs/search/query/operators-collectors/equals/)

## 8. Vehicle-scoped semantic, lexical and exact-ID retrieval

Proposed request path: `POST /api/vehicles/:vehicleId/retrieval/search`.

Processing sequence:

1. Validate the ObjectId and load the `Vehicle`; return 400/404 as appropriate.
2. Validate request shape, query length, result limit, and optional metadata filters. Never derive vehicle scope only from prompt text or client-supplied metadata.
3. Call the same embedding model/dimension to embed the query.
4. Run `$vectorSearch` with an explicit pre-filter requiring the selected vehicle and `indexStatus: "READY"`. Add optional exact metadata filters. Use a bounded candidate window, then `$lookup` the parent Document and retain a candidate only when its `indexRevision` equals that parent's `activeIndexRevision`, and its `vehicleId` and metadata snapshots match the parent. `$vectorSearch` is the first pipeline stage; `$lookup`/`$match` follow it. This per-parent comparison is what handles many different active revisions in one query.
5. Run Atlas Search on the same collection with the same mandatory vehicle and ready pre-filters. Search prose and exact identifiers, then `$lookup` the parent and apply the same `activeIndexRevision`/vehicle/metadata comparison. `$search` is the first pipeline stage. Candidate extraction should preserve hyphens and digits; test normalization against real part-code patterns.
6. Merge only the validated candidate lists using application-level RRF initially. Deduplicate on chunk `_id`/`chunkKey` so the same chunk returned by two branches appears once. Different page chunks from the one active generation remain valid separate evidence. Retain branch ranks/scores as diagnostics and cap the final number of results.
7. Build citations from the canonical parent Document and chunk page number. Drop any result whose parent is missing or whose vehicle, indexed metadata, or revision does not match; log an integrity error without returning it.
8. If there are no matching chunks or the indexes are unavailable, return a valid empty result or a clear service-unavailable error. Never retry without the vehicle filter.

Exact part/fault-number matching should boost an exact normalized `identifierTerms` match above a merely semantic neighbor, subject to the same mandatory vehicle filter. Exact search does not imply exact answer correctness; show the source excerpt and page.

### Concrete per-Document revision query

`activeIndexRevision` is different for each Document. The query does not try to invent a single active revision for the whole vehicle. It retrieves a bounded candidate set using indexed pre-filters, then validates each candidate against its own parent pointer:

```js
const candidates = await DocumentChunk.aggregate([
  {
    $vectorSearch: {
      index: "document_chunks_vector_v1",
      path: "embedding",
      queryVector,
      numCandidates: candidateLimit * 20,
      limit: candidateLimit,
      filter: {
        $and: [
          { vehicleId: selectedVehicle._id },
          { indexStatus: "READY" },
          ...metadataFilters,
        ],
      },
    },
  },
  {
    $lookup: {
      from: "documents",
      localField: "documentId",
      foreignField: "_id",
      as: "parent",
    },
  },
  { $unwind: "$parent" },
  {
    $match: {
      $expr: {
        $and: [
          { $eq: ["$indexRevision", "$parent.activeIndexRevision"] },
          { $eq: ["$vehicleId", "$parent.vehicleId"] },
          { $eq: ["$manufacturer", "$parent.manufacturer"] },
          { $eq: ["$vehicleModel", "$parent.vehicleModel"] },
          { $eq: ["$documentType", "$parent.documentType"] },
          { $eq: ["$version", "$parent.version"] },
        ],
      },
    },
  },
  { $project: { embedding: 0 } },
  { $limit: requestedLimit },
]);
```

The Atlas Search branch uses `$search` as its first stage, applies the same pre-filters, then uses the same `$lookup` and parent-pointer `$match`. `$vectorSearch` and `$search` must lead their respective pipelines; MongoDB documents `$vectorSearch` as the first stage. [MongoDB Vector Search stage](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage/), [MongoDB Search pipeline stage](https://www.mongodb.com/docs/search/query/query-syntax/)

The application requests more than the final result count (initially e.g. 10× `limit`, with a hard cap) because non-current generations can still be candidates until the parent-pointer check. If fewer than requested survive and the candidate window hit its cap, it may retry with a larger bounded window. It must never remove the vehicle filter. This yields one current revision per Document even when one vehicle's manuals have different revision strings; stale Atlas-index copies fail the parent-pointer equality check. Unique chunk keys prevent duplicate writes, while RRF merges the same chunk ID returned by semantic and lexical branches.

## 9. API contracts

### Search

`POST /api/vehicles/:vehicleId/retrieval/search`

Request:

```json
{
  "query": "Wheel bearing torque specification কত?",
  "filters": {
    "manufacturer": "Example Motors",
    "vehicleModel": "Roadster X",
    "documentType": "Service Manual",
    "version": "2024"
  },
  "limit": 5
}
```

Contract:

- `vehicleId` is required in the path. `query` is required, trimmed, 1–1200 characters. `limit` defaults to 5 and is capped at 10. `filters` is optional; values must be strings and must match permitted metadata for the selected vehicle. Invalid filter names are rejected rather than silently ignored.
- The route never accepts an array of vehicle IDs and never searches all vehicles. Filter strings are exact unless a future API explicitly documents another behavior.
- 400 invalid ID/body/filter; 401 unauthenticated; 403 authenticated non-Reader; 404 vehicle not found; 200 with `results: []` for no evidence; 503 if the embedding provider, a required Atlas index, or the selected Vehicle metadata update is unavailable/in progress. Do not silently fall back to lexical/global search if mandatory scoping cannot be applied.

Response:

```json
{
  "success": true,
  "data": {
    "vehicle": {
      "vehicleId": "<ObjectId>",
      "manufacturer": "Example Motors",
      "model": "Roadster X",
      "variant": "Touring",
      "year": 2024
    },
    "query": "Wheel bearing torque specification কত?",
    "results": [
      {
        "chunkId": "<ObjectId>",
        "excerpt": "...",
        "score": 0.0317,
        "matchedBy": ["semantic", "lexical", "identifier"],
        "source": {
          "documentId": "<ObjectId>",
          "title": "Roadster X Service Manual",
          "originalFileName": "service-manual.pdf",
          "manufacturer": "Example Motors",
          "vehicleModel": "Roadster X",
          "documentType": "Service Manual",
          "version": "2024",
          "pageNumber": 84,
          "pdfPageUrl": "http://localhost:5000/api/documents/<ObjectId>/file#page=84"
        }
      }
    ]
  }
}
```

`score` is an RRF ranking score in the initial design, not a calibrated probability or direct comparison to Atlas's vector score. Either rename it to `rankScore` or document this unit clearly in the final API. `matchedBy` contains only branches that actually returned that chunk. There is deliberately no `answer`, `conversationId`, or chat-history field in this contract.

### Index operations

- Existing `POST /api/documents/:id/process` and `/reprocess` keep their extraction semantics. When extraction has completed, enqueue/trigger indexing as a separate tracked step.
- Proposed `GET /api/documents/:id/indexing` is Admin-only and returns index status, active/previous/target revision, counts, timestamps and a sanitized error. It must not include embeddings or secrets.
- Proposed `POST /api/documents/:id/reindex` is Admin-only; it requests an idempotent rebuild and returns 202 when accepted, 404 for missing document, 409 for a conflicting operation, and 503 when required index configuration is absent.
- Existing `GET /api/documents/:id/processing` remains the Milestone 3 extraction status. Avoid mixing extraction and index status into one ambiguous status field.
- Vehicle/manual list, read, retrieval, page preview and PDF-file reads require Reader or Admin. Vehicle/manual create/update/delete, upload, extraction/reprocess and reindex require Admin. Apply authorization in Express middleware/controller paths, not just the frontend.

## 10. Citation and PDF page link format

Each result citation contains the current document title, original filename, manufacturer, model, document type, manual version, document ID and the original one-based PDF `pageNumber`. A compact UI label can render as `[S1] Roadster X Service Manual (2024), p. 84` and link to:

```text
{API_BASE_URL}/api/documents/{documentId}/file#page={pageNumber}
```

For this repository the API base defaults to `NEXT_PUBLIC_API_URL` in the browser; backend-created citations should preferably return a relative path `/api/documents/{documentId}/file#page={pageNumber}` so the frontend can apply its configured API base. The fragment is interpreted by the browser's inline PDF viewer and is not sent to Express. The page number is one-based and must be tested against the fixture PDF. Do not cite a chunk offset as a PDF page.

## 11. Exact proposed file change map

No files below are modified by this planning task. This is the expected Phase 1–6 implementation map; adjust only if repository inspection during implementation reveals a real mismatch.

### Existing files expected to change

| Existing file | Planned responsibility |
|---|---|
| `backend/src/models/Document.js` | Add separate indexing status, per-Document active/previous/target revision, and lifecycle fields while preserving extraction fields and meanings. |
| `backend/src/models/Vehicle.js` | Add atomically maintained `manualCount` and a metadata-update/retrieval state used to block deletion races and mixed metadata during vehicle identity changes. |
| `backend/src/server.js` | Create standard Mongoose indexes; run stale indexing-job and pending-file-cleanup recovery after database connection; do not treat this as provisioning Atlas Search indexes. |
| `backend/src/app.js` | Mount auth/session and role middleware, then retrieval routes under database readiness; keep health route policy explicit. |
| `backend/src/routes/vehicle.routes.js` | Register Reader-only `POST /:id/retrieval/search`; protect vehicle writes as Admin. |
| `backend/src/routes/document.routes.js` | Protect reads as Reader, writes/processing/indexing as Admin; register indexing status/reindex routes. |
| `backend/src/controllers/document.controller.js` | Trigger indexing after extraction, expose Admin indexing status/reindex, transact attached-manual counters and metadata revision swaps, and safely delete page/chunk/PDF resources. |
| `backend/src/controllers/vehicle.controller.js` | Keep `manualCount` consistent; reject vehicle deletion while manuals exist; coordinate manufacturer/model metadata-generation updates. |
| `backend/src/services/documentProcessing.service.js` | Notify the separate indexer when page extraction completes, without changing OCR/page extraction behavior. |
| `backend/src/services/documentStorage.js` | Keep the private PDF staging/restore/finalize behavior and expose a safe trash/tombstone flow for retryable cleanup. |
| `backend/src/models/DocumentPage.js` | Only if necessary for a covered source query/index; keep existing schema and unique page identity intact. No extraction redesign is proposed. |
| `backend/test/documentProcessing.integration.test.js` | Extend integration assertions for extraction-to-index handoff while retaining the current M3 OCR coverage. |
| `backend/test/ocrService.test.js` | Add parser/provider boundary assertions for Bengali TSV text and exact UTF-8 codepoint preservation; retain current block/paragraph/line tests. |
| `README.md` | Document Atlas setup/indexes, embedding configuration, backfill/reindex, API contracts, and safe test setup. |
| `frontend/src/app/page.tsx` | Require signed-in Reader/Admin and vehicle selection; submit retrieval request; show excerpts/errors/empty state and source citations only. |
| `frontend/src/app/layout.tsx` | Wrap the application in the selected auth/session provider while preserving the existing Global CSS import and Milestone 3 UI. |
| `frontend/src/app/admin/layout.tsx` | Require an Admin session for admin pages and redirect/deny non-Admin sessions; do not rely on this UI guard instead of backend checks. |
| `frontend/src/app/globals.css` | Style vehicle selector, evidence cards, citations and responsive states. |
| `frontend/src/components/admin/DocumentManagement.tsx` | Restrict management controls to Admin; show indexing status and offer reindex alongside existing extraction status; keep extraction controls. |
| `frontend/src/components/admin/VehicleManagement.tsx` | Restrict vehicle CRUD controls to Admin and display a clear blocked-delete response when manuals are attached. |
| `backend/package.json`, `backend/package-lock.json` | Change only if tokenizer/runtime library choice is approved and needed. Preferred first provider can use built-in `fetch`; no new package is assumed. |

### New files expected

| New file | Responsibility |
|---|---|
| `backend/src/models/DocumentChunk.js` | Chunk schema and ordinary MongoDB indexes. |
| `backend/src/controllers/retrieval.controller.js` | Validate request and map service results/errors to the API contract. |
| `backend/src/services/chunking.service.js` | Deterministic page-local chunk boundaries, offsets, hashes and token counts. |
| `backend/src/services/identifierExtractor.service.js` | Conservative identifier candidates and normalization. |
| `backend/src/services/embeddingProvider.js` | Provider interface and provider selection. |
| `backend/src/services/openaiEmbeddingProvider.js` | OpenAI embeddings API adapter with batching, timeout, retry and validation. |
| `backend/src/services/documentIndexing.service.js` | Claim/retry, page chunking, embedding batches, upsert, revision activation and cleanup. |
| `backend/src/services/atlasSearch.service.js` | Vehicle-scoped semantic and Atlas lexical/exact candidate queries. |
| `backend/src/services/retrieval.service.js` | Query embedding, mandatory filters, RRF merge, parent integrity checks and final limiting. |
| `backend/src/services/citation.service.js` | Citation metadata and page-link construction. |
| `backend/src/services/fileCleanup.service.js` | Retry durable staged-PDF deletion tasks after document/database deletion commits. |
| `backend/src/middleware/authenticate.js` | Provider-neutral authentication/session verification adapter. |
| `backend/src/middleware/requireRole.js` | Enforce Reader/Admin route role requirements server-side. |
| `frontend/src/components/auth/AuthProvider.tsx` | Expose the selected provider's signed-in identity/role to the UI without embedding server secrets. |
| `frontend/src/app/login/page.tsx` | Login entry for the selected identity provider, if it requires a project-owned page. |
| `backend/src/models/PendingFileCleanup.js` | Durable tombstone for a staged private PDF that still needs unlink/retry after DB commit. |
| `backend/src/config/documentChunkVectorIndex.json` | Atlas Vector Search index definition for `1536`-dimension vectors and every required filter field. |
| `backend/src/config/documentChunkSearchIndex.json` | Atlas Search static mappings for prose, exact terms and required filters. |
| `backend/.env.example` | Sanitized backend variables and placeholders only; no real key or URI. |
| `backend/test/chunking.service.test.js` | Determinism, page-locality, offsets, Unicode and size-boundary tests. |
| `backend/test/identifierExtractor.test.js` | Exact-term normalization and part-code/measurement fixtures. |
| `backend/test/embeddingProvider.test.js` | Mocked provider contract, batching and vector validation. |
| `backend/test/retrieval.service.test.js` | Mandatory vehicle filter, candidate fusion and citation unit tests. |
| `backend/test/documentIndexing.integration.test.js` | Test-database indexing, retries, metadata changes, cleanup and duplicate prevention. |
| `backend/test/atlasSearch.integration.test.js` | Opt-in Atlas index readiness, real vector/lexical filtering and exact-match integration checks. |
| `backend/test/lifecycle.integration.test.js` | Manual-count races, blocked vehicle deletion, reassignment transaction and durable PDF cleanup behavior. |
| `backend/test/fixtures/bengali-ocr-scan.pdf` | Small reviewed scanned-page fixture for the real OCR-to-DocumentPage Unicode round trip. |
| `backend/test/fixtures/retrieval-golden-set.json` | Reviewed English/Bengali questions, expected manual/page, vehicle, identifiers and relevance judgments. |

`backend/test/atlasSearch.integration.test.js` must be opt-in and must not drop a database. Keep the current `TEST_MONGODB_URI` suite's disposable-database guard; use distinct Atlas test variables and an explicit test-database guard for destructive integration fixtures, or avoid destructive operations entirely.

## 12. Environment variables and external services

### Existing variables (verified in source/docs)

- `MONGODB_URI` — current application database connection. For Milestone 4, it must point to the approved Atlas deployment when Atlas Search/Vector Search are required.
- `MONGODB_DNS_SERVERS` — optional DNS server list used by the database connector.
- `PORT`, `FRONTEND_URL` — existing Express configuration.
- `NEXT_PUBLIC_API_URL` — frontend API base.
- `TESSERACT_PATH`, `TESSDATA_PREFIX`, `TESSERACT_LANG` — existing OCR configuration; still needed only for scanned PDFs.
- `TEST_MONGODB_URI` — existing isolated backend integration-test database. The current harness drops it before and after the test; use only an explicitly disposable DB whose name contains `test`.

### Proposed new variables

| Variable | Required | Notes |
|---|---:|---|
| `OPENAI_API_KEY` | Yes for live indexing/search | Secret, backend only. Do not expose through `NEXT_PUBLIC_*`, logs, error payloads, sample values, or Git. |
| `AUTH_ISSUER` / provider-specific client settings | Required before public deployment | Non-secret provider configuration; exact variable names depend on the selected identity provider. Any session/signing secret stays backend-only. |
| `OPENAI_EMBEDDING_MODEL` | Defaulted | `text-embedding-3-small`; keep document and query model identical. |
| `OPENAI_EMBEDDING_DIMENSIONS` | Defaulted | `1536`; changing it requires a new index revision and matching Atlas index. |
| `ATLAS_VECTOR_INDEX_NAME` | Defaulted | `document_chunks_vector_v1`. |
| `ATLAS_SEARCH_INDEX_NAME` | Defaulted | `document_chunks_lexical_v1`. |
| `CHUNKER_VERSION` | Defaulted | Version string for deterministic boundaries. Prefer code-managed release constant instead of operator-editable env unless there is a need. |
| `TEST_ATLAS_VECTOR_URI` | Opt-in tests only | Dedicated Atlas test connection; never reuse production URI for integration cleanup. |
| `TEST_ATLAS_VECTOR_DB` | Opt-in tests only | Explicit dedicated test database name with a guard; no arbitrary database drops. |
| `OPENAI_TEST_API_KEY` | Optional live-provider tests | Can reuse a separate low-privilege test project key, but never print it. Prefer mocked provider tests by default. |

Required external services: (1) MongoDB Atlas with supported Search and Vector Search features and both indexes created/ready, (2) OpenAI Embeddings API access and outbound HTTPS from the backend, (3) the selected identity provider or trusted identity gateway before public deployment, and (4) PDF private storage already configured by the existing application. No separate vector database, generation model, or conversation service is required by this retrieval design.

OpenAI documents that API content is not used to train models by default, while default abuse-monitoring logs may retain content for up to 30 days. Since manual excerpts and user questions are sent to the embedding endpoint, disclose this data flow in project documentation and confirm it is acceptable for the manuals in scope. [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)

## 13. Six-phase implementation checklist

### Phase 1 — Configuration, Atlas readiness and contracts

- [ ] Confirm the target Atlas project, deployment, version, region, network allowlist, database and collection naming. Verify real Vector Search and Search availability; do not use MongoDB Server 5.0 as a substitute.
- [ ] Agree a dedicated Atlas test namespace and safe integration-test policy.
- [ ] Select/confirm an authentication provider or trusted identity gateway and its Reader/Admin role claims; public deployment stays blocked until this exists.
- [ ] Add sanitized `backend/.env.example`; preserve existing secrets and never print them.
- [ ] Add the Vector Search and Atlas Search index definition files and a documented/manual provisioning procedure.
- [ ] Add configuration validation for model, dimensions, index names, provider key, and required Atlas indexes. Fail retrieval closed if a required index is unavailable.
- [ ] Implement and document the per-Document active pointer strategy, query post-validation, cutover/rollback/retention protocol, vehicle deletion counter invariant, and staged-file cleanup protocol described in this report.
- [ ] Lock API request/response contracts, error cases, chunk target/overlap defaults, identifier rules, metadata sync/deletion policy, Reader/Admin route matrix, and session behavior.
- [ ] Create the retrieval golden-set format and initial reviewed English/Bengali/identifier questions before choosing quality thresholds.
- [ ] No application writes to a user's Atlas project until the deployment/configuration has been explicitly supplied for implementation.

### Phase 2 — Chunk schema and deterministic chunker

- [ ] Add `DocumentChunk` with required source, metadata, version, status and embedding fields.
- [ ] Add and verify unique/idempotency and operational indexes.
- [ ] Implement page-local chunking, exact UTF-16 offsets, exact-text hashes, Unicode-preserving boundaries, token limits and conservative derived identifier extraction.
- [ ] Add unit tests asserting `chunk.text === extractedText.slice(startOffset, endOffset)` and no normalization or combining-mark loss, plus repeated determinism, no cross-page chunks, one-based page preservation, overlap, tiny/empty/long pages and identifier patterns.
- [ ] Add `Vehicle.manualCount` and tests for atomic increment/decrement/reassignment invariants before enabling manual writes/deletes.

### Phase 3 — Embedding provider and indexing lifecycle

- [ ] Implement the provider interface and OpenAI adapter; use `text-embedding-3-small` with 1536 dimensions for both documents and queries.
- [ ] Validate limits, ordering, timeouts, transient retry/backoff, secret-safe errors and vector shape. Support injected fake provider for tests.
- [ ] Add document index status/revision fields separate from extraction status.
- [ ] Implement conditional indexing claim, batching, deterministic upserts, retry/restart recovery, partial-page handling, target generation validation, atomic active-pointer cutover and rollback.
- [ ] Ensure a reindex failure leaves the prior active revision searchable; retain the previous generation through the rollback window.
- [ ] Trigger indexing only after page text is stored; preserve existing PDF/OCR flow and API behavior.
- [ ] Add opt-in backfill/reindex for existing completed `DocumentPage` rows; support dry-run counts and progress before embedding charges begin.
- [ ] Verify duplicate runs do not create duplicate chunks or repeat calls for already valid unchanged chunks.

### Phase 4 — Atlas retrieval and citation API

- [ ] Provision and wait for both Atlas indexes; verify mappings and index readiness in the actual test deployment.
- [ ] Add vector and lexical/exact candidate queries with mandatory `vehicleId` and ready status pre-filters; validate each candidate after `$lookup` against its own parent's `activeIndexRevision` and current metadata.
- [ ] Test a single query over several manuals with different active revision strings; reject all stale generations before RRF and never return two revisions of one Document.
- [ ] Add application RRF merge, exact identifier boost, duplicate elimination and bounded candidates.
- [ ] Add the vehicle-scoped search route and index status/reindex routes with documented status codes.
- [ ] Resolve current `Document` source metadata and generate exact one-based PDF page links.
- [ ] Verify no failure or retry path drops the mandatory vehicle filter and that parent/document/vehicle references agree before returning results.

### Phase 5 — Frontend and admin integration

- [ ] Integrate the selected authentication/session provider; show shared read UI to Reader/Admin and management controls only to Admin.
- [ ] Add required vehicle selector populated from the existing vehicle API. Do not infer or omit vehicle scope from free-text prompt.
- [ ] Connect the composer to the retrieval endpoint; add loading, validation, empty, provider/index error and retry states.
- [ ] Render retrieved excerpts, manual type/version and clickable page citations as evidence only; do not add answer generation, chat history, or conversation memory.
- [ ] Update Admin-only document cards with separate extraction and indexing status, error, chunk count and safe reindex control.
- [ ] Keep all existing PDF processing controls and page previews working.
- [ ] Ensure no API key or embedding vector reaches browser props, bundle, response, or logs.

### Phase 6 — Acceptance, operations and release gate

- [ ] Run new unit and integration suites plus all existing backend tests, frontend lint/type checks/build, and project audit checks using the supported environment.
- [ ] Run opt-in tests against a dedicated Atlas test deployment and embedding test project; record deployment version and index definitions, not secrets.
- [ ] Evaluate the reviewed golden set and tune chunk size/overlap, lexical weights and candidate counts; freeze thresholds only after baseline results are measured.
- [ ] Verify vehicle isolation, duplicate prevention, English/Bengali retrieval, exact identifiers, citations/page links, lifecycle sync, failure recovery and index readiness.
- [ ] Verify Reader/Admin authorization across every route and PDF file endpoint; public release is blocked if any management route remains anonymous.
- [ ] Document cost estimate inputs (page count, chunk count, token totals), embedding retry/runbook, reindex procedure, and backup/rebuild procedure.
- [ ] Confirm Milestone 3 OCR/PDF tests remain green; no deletion or rewrite of the completed pipeline.
- [ ] Review diff and status; no commit or push unless separately requested.

## 14. Test plan and acceptance criteria

All Milestone 4 tests below are proposed and have not been run. One separate read-only OCR diagnostic was run while revising this plan; its result is recorded in Section 2 and does not validate MongoDB, embedding, retrieval, or frontend behavior.

### Unit tests

- **Chunk boundaries:** stable same-input output; page boundaries never cross; one-based page number retained; offsets reconstruct source excerpt; deterministic target/overlap; short page handling; oversized input split; no empty chunks.
- **Unicode OCR fixture:** use a checked-in Bengali scanned-PDF fixture whose gold text includes Bengali vowel signs/combining marks, Bengali digits, English terms, and mixed-script identifiers. Run the existing PDF/OCR pipeline with `ben+eng`; assert the output contains Bengali code points and no mojibake markers, with a pinned-environment text/character accuracy expectation. This guards the observed recognition error (`অয়েল` read as `BCAA`) separately from encoding.
- **Identifiers:** `AX-42`, `P0300`, `120 Nm`, and `0.25 mm` match exactly after defined normalization; unrelated near-matches do not. Verify punctuation/Unicode normalization does not collapse distinct codes.
- **Provider:** request batching order, supported model/dimensions, timeout/retry bounds, invalid/empty input rejection, non-finite/missing/wrong-length vectors, provider error sanitization and no key leakage.
- **Citation:** every returned result includes a valid document ID, metadata, integer page >= 1, and page URL whose `documentId`/`pageNumber` match the chunk.

### Database/indexing integration tests

- Run against a disposable local `TEST_MONGODB_URI` for model/index behavior only; this does not prove Atlas Search support.
- Run Atlas-specific tests only against a dedicated test deployment with both indexes configured and ready. No production database cleanup or broad drop operation.
- **Full Bengali Unicode round trip:** (1) OCR the scanned Bengali PDF through `recognizeImage`; compare Unicode code points to reviewed fixture text/accuracy expectations and reject mojibake. (2) Save the returned string to `DocumentPage.extractedText`, reload from MongoDB, and assert exact string/codepoint equality. (3) Chunk it and assert every `chunk.text === extractedText.slice(startOffset, endOffset)` with every code point/combining mark preserved. (4) Inject a mocked embedding provider/fetch and assert the exact Bengali chunk string survives JSON UTF-8 serialization at the provider boundary; do not normalize the embedding input. (5) Send a Bengali query through retrieval and assert the provider receives the exact query codepoints. (6) Call the Express retrieval API, parse its JSON, and compare excerpt/source codepoints. (7) Render that response in the browser and assert `textContent` equals the API excerpt and its citation opens the matching source page. Measure semantic relevance separately from Unicode transport fidelity.
- Index the same source twice; assert stable keys, unchanged active chunk count, no duplicate embeddings for valid unchanged chunks, and unchanged citations.
- Change page text and indexed metadata; verify a new target revision is staged and the previous pointer remains active until both Atlas query paths can see the target. After cutover verify the new revision; after rollback verify the old revision remains searchable.
- Reassign a manual and verify the new generation is staged under the destination vehicle while the source vehicle still has the prior active state; transaction cutover changes Document/Page scope and both vehicle counters together. After commit, the old vehicle cannot retrieve it and the destination can.
- Simulate one failed OCR page, one failed embedding batch, process restart/stale lock, repeated reindex, document deletion, failed PDF unlink, and vehicle deletion. Verify only completed pages become searchable, failed deletion remains in the durable cleanup queue, and retry is idempotent.
- Try document type/version and Vehicle manufacturer/model updates. Confirm metadata snapshots and active pointer change together; during Vehicle identity update, retrieval for that vehicle fails closed until all attached manual generations are consistent.
- Stage a second revision for one manual while another manual for the same vehicle has a different active revision. In one retrieval request, assert each result equals its own parent Document's pointer. Before commit return only the old revision; after commit return only the new revision. Inject a stale Atlas candidate and assert the parent-pointer check removes it before RRF. Failure before commit must leave the old revision searchable.
- Assert result uniqueness by chunk ID after combining lexical and semantic candidates; old/new generations of one document must never appear together.

### Vehicle isolation tests — hard gate

- Create two vehicles with intentionally similar manuals and a unique fact/part number in each. Search each vehicle for both facts; only its own vehicle's chunks may be returned.
- Assert the built Vector Search pipeline and Atlas Search compound query both include the required vehicle filter before ranking, not a post-search `$match` alone.
- Try missing, malformed and nonexistent vehicle IDs; verify 400/404 and no unscoped query.
- Supply a contradictory manufacturer/model/document filter; verify validation or zero results within the selected vehicle, never results from another vehicle.
- Reassign a document and verify it disappears from the old vehicle's results before it can appear in the new vehicle's results.
- Treat **zero cross-vehicle results in all fixtures** as mandatory; no recall or latency threshold can override an isolation failure.

### Retrieval quality and exact-ID tests

- Build English and Bengali query/manual pairs, including English question → Bengali excerpt and Bengali question → English excerpt where relevant. Check raw Unicode at each pipeline stage and report Recall@5, MRR and expected source pages per language. Do not assert model support from provider marketing alone.
- Include exact part/fault examples `AX-42`, `P0300`, and measurement strings such as `120 Nm`; test punctuation, case and digit confusion. Exact intended chunk should rank ahead of semantically related but incorrect part codes.
- Include ambiguous terms, no-answer questions, OCR-noisy text, repeated headings and page continuations. Empty/weak evidence must return no evidence or lower-ranked passages rather than fabricate a citation.
- Proposed initial quality gate for review: Recall@5 >= 0.85 and MRR >= 0.70 over the reviewed set, reported separately for English, Bengali and exact identifiers. These are proposed targets, not measured results; revise if the baseline evaluation shows they are inappropriate.
- Record p50/p95 retrieval latency, embedding API latency, candidate counts, and embedding token use on a documented dataset. Set a performance target only after the selected Atlas tier and corpus size are known.

### API, citation and frontend tests

- Validate 400, 404, 200-empty and 503 paths; query length, filters and limit boundaries; malformed provider/index failures; ensure error payloads contain no secrets or stack traces.
- Verify response source metadata matches the referenced `Document`, not stale chunk snapshots where metadata has changed.
- Open the existing inline PDF URL with `#page=N`; verify the browser opens the same one-based page as the stored source. Also verify API base URL handling in frontend and preserve the private PDF response behavior.
- Verify loading, empty, errors, vehicle-switch reset, citation links and responsive layout. Confirm the frontend cannot submit a question without a selected vehicle.
- Verify Bengali excerpt and query text in the browser DOM (`textContent` exact equality). There is no existing frontend browser-test framework in `frontend/package.json`; use manual browser acceptance unless a browser automation package is separately approved for installation.
- Verify Reader can read/retrieve/open cited PDFs but receives 403 from every Admin operation; Admin can manage manuals and vehicles. Exercise API routes directly so hidden frontend controls cannot mask a missing server check.
- Verify no generated answer, chat history, conversation memory, API secret, or embedding vector appears in UI/API responses.
- Regression: all current Milestone 3 OCR/page extraction, TSV block/paragraph/line grouping, page mapping, reprocess and document-page cleanup tests remain intact.

## 15. Risks and mitigations

| Risk | Planned mitigation |
|---|---|
| MongoDB 5.0 is installed locally but does not provide the approved Atlas Vector Search service | Provision/verify Atlas; test version/index readiness before implementation. Keep ordinary local MongoDB tests separate from Atlas Search acceptance. |
| Bengali OCR has recognition errors even when Unicode decoding is correct | The current in-memory probe preserved Bengali code points but read `অয়েল` as `BCAA`; add a reviewed Bengali scan fixture, separate character recognition accuracy from encoding fidelity, and keep raw text exact end-to-end. |
| Vehicle metadata snapshots become stale when vehicle metadata changes | Add explicit document/chunk synchronization and tests; make `vehicleId` the mandatory filter, with metadata only narrowing. |
| Re-chunking/model migration produces duplicate, missing or mixed generations | Deterministic keys and per-Document `activeIndexRevision`; retain the old generation during target build; validate target visibility; atomically switch one parent pointer; post-filter every candidate against that pointer; rollback before cleanup. |
| Embedding outages or cost spikes leave a partially indexed manual | Batch and cap calls; persist progress; retry only invalid chunks; expose partial status; dry-run chunk/token estimates before backfill. |
| In-process worker disappears on restart or runs twice in multiple replicas | DB-backed atomic claim and restart recovery for initial single-process scope; add a durable queue/lease if deployment is multi-instance. |
| Lexical analyzer splits hyphenated or mixed alphanumeric part codes | Maintain a separate normalized identifier field and exact `equals` branch; test real code patterns. |
| Atlas Search/Vector Search indexes are still building or misconfigured | Keep readiness check and fail-closed behavior; never silently use an unfiltered fallback. |
| Current unauthenticated routes expose reads, writes and PDFs to anyone who can reach the API | Public deployment is blocked until an identity provider/session adapter and server-enforced Reader/Admin role checks cover every route and PDF file. Shared Library is authenticated shared read access, not anonymous access. |
| Search indexes lag during a revision swap | Do not move the parent pointer until target generations are visible in both Atlas query paths; retain old chunks and pointer for rollback; reject candidates whose per-Document pointer does not match. MongoDB documents eventual consistency for Atlas Search. |
| Manual-count drift could allow deleting a Vehicle with manuals attached | Backfill and audit `Vehicle.manualCount` before enforcing it; create/delete/reassignment update counts in transactions that write the same Vehicle records; deletion is conditional on zero. |
| PDF fragment may not work consistently in all browser viewers | Verify supported browsers against existing inline file route; keep visible page label as the authoritative citation if fragment support differs. |

## 16. Finalized decisions and prerequisites before Phase 1

### Finalized for the implementation plan

| Decision | Final policy |
|---|---|
| Manual access | Shared Library is shared **authenticated Reader** access. Admin has Reader access plus management access. Anonymous public access is not implied. |
| Retrieval scope | Milestone 4 returns evidence excerpts and citations only. No generated answers, chat history, or conversation memory. Every retrieval request requires one vehicle. |
| Per-Document revisions | `Document.activeIndexRevision` is the authoritative pointer. Each manual can have a different revision. Stage and validate target chunks while the old pointer remains active; transactionally swap the parent pointer; parent-lookup checks reject old/stale generations before RRF. Retain the old generation for rollback and delete it only after the rollback window. |
| Manual deletion | Stage the private PDF; transactionally delete all page rows, all chunk generations, the Document, and decrement the vehicle manual counter; record a durable file cleanup task; finalize unlink after commit and retry failures. A failed DB transaction restores the staged PDF. |
| Vehicle deletion | Prohibit deleting a Vehicle while `manualCount > 0`; return `409 VEHICLE_HAS_DOCUMENTS`. No automatic manual/PDF cascade. |
| Vehicle reassignment | Build/validate a target metadata generation first. In one transaction change Document vehicle, page vehicle references, old/new vehicle counters, and active revision pointer. Old chunks stop matching the parent pointer/scope immediately after commit. |
| Metadata edits | Title/description update the parent and citations directly. Document type/version use a metadata-only generation with copied embeddings and an atomic parent metadata/pointer swap. Vehicle manufacturer/model updates block retrieval for that vehicle during a staged all-manual metadata refresh, then unblock only when consistent. |
| Unicode handling | Preserve extracted page text and chunk text exactly; offsets are UTF-16 code units; no normalization or combining-mark removal in stored text or embedding input. Normalization is permitted only in separate derived identifier terms. |
| Security | Reader/Admin roles are enforced on the server. Current unauthenticated API is not public-deployable. Provider/database/auth secrets remain server-only. |

### Inputs needed from the user/operator before Phase 1

1. **Explicit approval to begin Phase 1.** No implementation has started; this report update is the only project-file change in this turn.
2. **Identity integration choice:** name the existing identity provider/gateway or approve one for Reader/Admin sign-in and role claims. If no provider exists, confirm that the app stays private-network/local until one is selected and implemented.
3. **Atlas target:** provide/identify the Atlas project/cluster and its MongoDB version, database name, network access, and permission to create Search/Vector Search indexes. Supply connection details only through the local/deployment secret store, never in chat or this report. Also identify a dedicated non-production Atlas test namespace.
4. **Embedding secret setup:** configure `OPENAI_API_KEY` in the backend secret store before live indexing/retrieval. No actual key is needed in chat or in the report. Confirm whether opt-in live embedding tests may incur a small API charge; default tests use a mock provider.
5. **Quality baseline review:** the plan proposes 400-token chunks with 60-token overlap and initial Recall@5/MRR targets, but these remain tunable measurement starting points. Final acceptance thresholds should be approved after the bilingual/identifier golden set is measured.

Vehicle-delete, metadata-update, manual-delete, active-revision, Unicode-preservation, and retrieval-only policies above are now specified; they no longer remain open design questions. A Bengali OCR runtime recheck was performed: Unicode decoding is intact in the tested OCR path, but the probe misrecognized one Bengali word. MongoDB persistence, embedding transport, retrieval JSON, and frontend rendering still require the planned end-to-end round-trip tests. No code, package, database, or Atlas configuration was changed.

## References

- [MongoDB `$vectorSearch` aggregation stage and compatibility](https://www.mongodb.com/docs/manual/reference/operator/aggregation/vectorsearch/)
- [MongoDB Vector Search query requirements and filters](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage/)
- [MongoDB Vector Search index field definitions](https://www.mongodb.com/docs/vector-search/indexes/vector-search-type/)
- [MongoDB hybrid search and `$rankFusion` compatibility](https://www.mongodb.com/docs/vector-search/hybrid-search/hybrid-search-overview/)
- [MongoDB Atlas Search eventual consistency and indexing latency](https://www.mongodb.com/docs/search/performance/index-performance/)
- [MongoDB multi-document transactions](https://www.mongodb.com/docs/manual/core/transactions/)
- [MongoDB Search `equals` operator](https://www.mongodb.com/docs/search/query/operators-collectors/equals/)
- [MongoDB Search aggregation stage placement](https://www.mongodb.com/docs/search/query/query-syntax/)
- [OpenAI embeddings models, dimensions, and limits](https://developers.openai.com/api/docs/guides/embeddings)
- [OpenAI Embeddings API reference](https://developers.openai.com/api/reference/resources/embeddings/methods/create)
- [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data)
