import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTesseractTsv } from "../src/services/ocrService.js";

test("Tesseract TSV words are grouped by block, paragraph, and line", () => {
  const tsv = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t92.5\tCheck",
    "5\t1\t1\t1\t1\t2\t55\t10\t35\t12\t89.5\tengine",
    "5\t1\t1\t1\t1\t3\t95\t10\t28\t12\t95\toil",
    "5\t1\t1\t1\t2\t1\t10\t30\t42\t12\t88\tTorque",
    "5\t1\t1\t1\t2\t2\t58\t30\t24\t12\t90\t120",
    "5\t1\t1\t1\t2\t3\t88\t30\t20\t12\t92\tNm",
    "5\t1\t1\t2\t1\t1\t10\t50\t35\t12\t90\tFuel",
    "5\t1\t1\t2\t1\t2\t50\t50\t48\t12\t90\tpressure",
    "5\t1\t2\t1\t1\t1\t10\t70\t55\t12\t80\tCylinder",
  ].join("\n");

  assert.deepEqual(parseTesseractTsv(tsv), {
    text: "Check engine oil\nTorque 120 Nm\nFuel pressure\nCylinder",
    confidence: 89.67,
  });
});
