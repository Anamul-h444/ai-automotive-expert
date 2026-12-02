import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { aiConfig, embedTexts } from "../src/lib/server/embeddings";
import { planSearchQueries, streamAnswer } from "../src/lib/server/assistant";

// Minimal OpenAI-compatible mock that behaves like Gemini's endpoint (3072-dim embeddings, no `dimensions` param).
const seen: { path: string; body: Record<string, unknown> }[] = [];
let failNextEmbedding = true;
let overloadPrimary = false;
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    seen.push({ path: req.url || "", body });
    if (req.headers.authorization !== "Bearer test-gemini-key") { res.writeHead(401).end("{}"); return; }
    if (req.url === "/embeddings") {
      if (failNextEmbedding) { failNextEmbedding = false; res.writeHead(429, { "retry-after": "1" }).end("{}"); return; }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: (body.input as string[]).map((_, index) => ({ index, embedding: Array.from({ length: 3072 }, (_, k) => ((k + index) % 7) / 7) })) }));
      return;
    }
    if (body.stream && overloadPrimary && body.model === "gemini-3.8-flash") {
      res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify([{ error: { code: 503, message: "This model is currently experiencing high demand.", status: "UNAVAILABLE" } }]));
      return;
    }
    if (body.stream) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const t of ["ইঞ্জিন অয়েল ", "**14.5 L** [S1]"]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: "```json\n{\"queries\":[\"engine oil capacity\",\"oil filter\"]}\n```" } }] }));
  });
});

before(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  const { port } = server.address() as AddressInfo;
  Object.assign(process.env, { GEMINI_API_KEY: "test-gemini-key", GEMINI_BASE_URL: `http://127.0.0.1:${port}` });
  delete process.env.OPENAI_API_KEY;
});
after(() => server.close());

test("GEMINI_API_KEY selects Gemini defaults", () => {
  const c = aiConfig()!;
  assert.equal(c.provider, "gemini");
  assert.equal(c.embeddingModel, "gemini-embedding-001");
  assert.equal(c.embeddingDimensions, null);
});

test("embeddings: retries after 429, keeps order, accepts native 3072 size, sends no dimensions", async () => {
  const vectors = await embedTexts(["a", "b", "c"]);
  assert.equal(vectors.length, 3);
  assert.equal(vectors[0].length, 3072);
  assert.notDeepEqual(vectors[0], vectors[1]);
  const calls = seen.filter((s) => s.path === "/embeddings");
  assert.equal(calls.length, 2, "one 429 then success");
  assert.equal(calls[1].body.dimensions, undefined);
});

test("query planner uses the flash-lite model and parses fenced JSON", async () => {
  const queries = await planSearchQueries("কোবরা-১ এর ইঞ্জিন অয়েল কত লিটার?", "LAV Cobra-1", []);
  assert.deepEqual(queries, ["কোবরা-১ এর ইঞ্জিন অয়েল কত লিটার?", "engine oil capacity", "oil filter"]);
  const call = seen.find((s) => s.path === "/chat/completions" && !s.body.stream)!;
  assert.equal(call.body.model, "gemini-3.5-flash-lite");
  assert.equal(call.body.reasoning_effort, "low");
});

test("answer streams deltas from the chat model", async () => {
  let text = "";
  for await (const delta of streamAnswer([{ role: "user", content: "x" }])) text += delta;
  assert.equal(text, "ইঞ্জিন অয়েল **14.5 L** [S1]");
  assert.equal(seen.find((s) => s.body.stream)!.body.model, "gemini-3.8-flash");
});

test("overloaded chat model (503) falls back to the next Gemini model", async () => {
  overloadPrimary = true;
  const before = seen.length;
  let text = "";
  for await (const delta of streamAnswer([{ role: "user", content: "x" }])) text += delta;
  overloadPrimary = false;
  assert.equal(text, "ইঞ্জিন অয়েল **14.5 L** [S1]");
  const models = seen.slice(before).filter((s) => s.body.stream).map((s) => s.body.model);
  assert.equal(models[0], "gemini-3.8-flash");
  assert.equal(models.at(-1), "gemini-3.6-flash");
});
