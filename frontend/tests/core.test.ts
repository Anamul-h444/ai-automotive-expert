import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkPageText, extractIdentifierTerms } from "../src/lib/server/chunker";
import { parseTesseractTsv } from "../src/lib/server/ocr";
import { bm25Rank, groupByPage, tokenize, type SearchResult } from "../src/lib/server/retrieval";
import { detectVehicles } from "../src/lib/server/assistant";
import { createSessionToken, readSessionToken, verifySessionToken } from "../src/lib/shared/auth";
import { hashPassword, verifyPassword, validateEmail } from "../src/lib/server/session";

const page = Array.from({ length: 40 }, (_, i) => `Step ${i + 1}. Torque the wheel nut WN-${100 + i} to ${120 + i} Nm and check the brake caliper.\n`).join("") + "\n\nইঞ্জিন অয়েল চাপ: ৩৫ PSI";

test("chunks are exact page substrings, ordered, overlapping and cover the page", () => {
  const chunks = chunkPageText(page);
  assert.ok(chunks.length > 1);
  chunks.forEach((c, i) => {
    assert.equal(page.slice(c.startOffset, c.endOffset), c.text);
    assert.equal(c.chunkIndex, i);
    assert.ok(c.text.trim().length > 0);
    if (i) assert.ok(c.startOffset < chunks[i - 1].endOffset, "chunks should overlap");
  });
  assert.equal(chunks[0].startOffset, 0);
  assert.equal(chunks.at(-1)!.endOffset, page.trimEnd().length);
});

test("chunking is deterministic and skips blank pages", () => {
  assert.deepEqual(chunkPageText(page), chunkPageText(page));
  assert.deepEqual(chunkPageText("   \n  "), []);
  assert.equal(chunkPageText("Short page").length, 1);
});

test("identifier terms capture part numbers, fault codes and measurements", () => {
  const terms = extractIdentifierTerms("Replace filter AX-42B, clear P0300 and tighten to 120 Nm at 35 psi.");
  for (const t of ["AX-42B", "P0300", "120NM", "35PSI"]) assert.ok(terms.includes(t), `${t} missing from ${terms}`);
});

test("TSV parser groups words by block, paragraph and line", () => {
  const header = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const rows = [
    "5\t1\t1\t1\t1\t1\t0\t0\t0\t0\t90\tEngine", "5\t1\t1\t1\t1\t2\t0\t0\t0\t0\t80\tOil",
    "5\t1\t1\t1\t2\t1\t0\t0\t0\t0\t70\tPressure", "5\t1\t2\t1\t1\t1\t0\t0\t0\t0\t-1\tBlock2",
  ];
  const result = parseTesseractTsv([header, ...rows].join("\n"));
  assert.equal(result.text, "Engine Oil\nPressure\nBlock2");
  assert.equal(result.confidence, 80);
});

test("tokenizer handles Bengali and English", () => {
  assert.deepEqual(tokenize("ইঞ্জিন অয়েল Engine-Oil 35"), ["ইঞ্জিন", "অয়েল", "engine-oil", "35"]);
});

test("BM25 ranks the relevant chunk first", () => {
  const chunks = [{ text: "Tyre pressure front 3.5 bar" }, { text: "Engine oil capacity is 12 litres including filter" }, { text: "Brake fluid DOT 4" }];
  assert.equal(bm25Rank(chunks, "engine oil capacity")[0].index, 1);
  assert.deepEqual(bm25Rank(chunks, "zzz"), []);
});

test("vehicle detection matches names despite spacing/hyphens and reports ambiguity", () => {
  const vehicles = [
    { _id: "1", name: "LAV Cobra-1", manufacturer: "Otokar", model: "Cobra I", year: 2010 },
    { _id: "2", name: "LAV Cobra-2", manufacturer: "Otokar", model: "Cobra II", year: 2016 },
    { _id: "3", name: "BTR-80", manufacturer: "Arzamas", model: "BTR-80", year: 1990 },
  ];
  assert.deepEqual(detectVehicles("LAV Cobra 2 এর suspension?", vehicles).map((v) => v._id), ["2"]);
  assert.deepEqual(detectVehicles("btr80 tyre pressure", vehicles).map((v) => v._id), ["3"]);
  assert.equal(detectVehicles("brake fluid কোনটা?", vehicles).length, 0);
});

test("admin session tokens verify and reject tampering", async () => {
  process.env.AUTH_SECRET = "test-secret-value";
  const token = await createSessionToken({ uid: "507f1f77bcf86cd799439011", role: "reader", name: "রহিম" });
  assert.equal(await verifySessionToken(token), true);
  assert.deepEqual({ ...(await readSessionToken(token))!, exp: 0 }, { uid: "507f1f77bcf86cd799439011", role: "reader", name: "রহিম", exp: 0 });
  assert.equal(await verifySessionToken(token.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), false);
  assert.equal(await verifySessionToken("garbage"), false);
});

test("passwords are salted scrypt hashes and verify correctly", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  assert.notEqual(a, b);
  assert.equal(await verifyPassword("correct horse", a), true);
  assert.equal(await verifyPassword("wrong", a), false);
  assert.equal(await verifyPassword("x", "garbage"), false);
  assert.equal(validateEmail("user@example.com"), true);
  assert.equal(validateEmail("not-an-email"), false);
});

test("sources from the same manual page are merged into one citation", () => {
  const r = (page: number, excerpt: string, by: SearchResult["matchedBy"]): SearchResult => ({ chunkId: excerpt, excerpt, score: 1, matchedBy: by, source: { documentId: "d1", title: "T", originalFileName: "f", manufacturer: "m", vehicleModel: "v", documentType: "x", version: "1", pageNumber: page, pdfPageUrl: "", extractionMethod: null, ocrConfidence: null } });
  const grouped = groupByPage([r(12, "a", ["lexical"]), r(1, "b", ["semantic"]), r(12, "c", ["semantic"])]);
  assert.deepEqual(grouped.map((g) => g.source.pageNumber), [12, 1]);
  assert.equal(grouped[0].excerpt, "a\n…\nc");
  assert.deepEqual(grouped[0].matchedBy, ["lexical", "semantic"]);
});
