import { createHash } from "node:crypto";

export const CHUNKER_VERSION = "page-chunker-v1";
const TARGET_CHARS = Number(process.env.CHUNK_TARGET_CHARS) || 1400;
const OVERLAP_CHARS = Number(process.env.CHUNK_OVERLAP_CHARS) || 220;
const MAX_CHARS = 6000;

export type PageChunk = { chunkIndex: number; startOffset: number; endOffset: number; text: string; contentHash: string; tokenCount: number; identifierTerms: string[] };

export const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** Rough token estimate (~4 chars/token for Latin, denser for Bengali). Used only for diagnostics. */
export function estimateTokens(text: string) {
  return Math.ceil(text.length / 3.5);
}

/** Part numbers, fault codes and measurements — normalised copies only, never replacing source text. */
export function extractIdentifierTerms(text: string) {
  const terms = new Set<string>();
  const normalised = text.normalize("NFKC");
  for (const match of normalised.matchAll(/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]+(?:-[A-Z0-9]+)+\b|\b[A-Z]{1,3}\d{3,}[A-Z0-9]*\b|\b[PBCU][0-9A-F]{4}\b/gi)) {
    if (match[0].length >= 4) terms.add(match[0].toUpperCase());
  }
  for (const match of normalised.matchAll(/\b\d+(?:[.,]\d+)?\s?(?:nm|n·m|kgf?m|lbf?·?ft|ft-lb|psi|bar|kpa|mm|cm|l|ltr|litre|liter|rpm|v|a|kw|hp|°c)\b/gi)) {
    terms.add(match[0].replace(/\s+/g, "").toUpperCase());
  }
  return [...terms].slice(0, 60);
}

function boundaryBefore(text: string, start: number, ideal: number) {
  const window = text.slice(start, ideal);
  const minimum = Math.floor(window.length * 0.45);
  for (const pattern of [/\n\s*\n/g, /\n/g, /[.!?।]\s/g, /[;:,]\s/g, /\s/g]) {
    let best = -1;
    for (const match of window.matchAll(pattern)) {
      const end = (match.index ?? 0) + match[0].length;
      if (end >= minimum) best = end;
    }
    if (best > 0) return start + best;
  }
  return ideal;
}

/**
 * Split one page into overlapping chunks. Invariant: page.slice(startOffset, endOffset) === chunk.text.
 * Chunks never cross page boundaries.
 */
export function chunkPageText(pageText: string): PageChunk[] {
  const chunks: PageChunk[] = [];
  if (!pageText.trim()) return chunks;
  let start = pageText.search(/\S/);
  const lastNonSpace = pageText.trimEnd().length;
  while (start < lastNonSpace) {
    let end = Math.min(lastNonSpace, start + TARGET_CHARS);
    if (end < lastNonSpace) end = boundaryBefore(pageText, start, end);
    end = Math.min(end, start + MAX_CHARS);
    // Trim trailing whitespace while keeping the slice exact.
    while (end > start + 1 && /\s/.test(pageText[end - 1])) end -= 1;
    const text = pageText.slice(start, end);
    if (text.trim()) {
      chunks.push({ chunkIndex: chunks.length, startOffset: start, endOffset: end, text, contentHash: sha256(text), tokenCount: estimateTokens(text), identifierTerms: extractIdentifierTerms(text) });
    }
    if (end >= lastNonSpace) break;
    let next = Math.max(end - OVERLAP_CHARS, start + 1);
    // Start the overlap on a word boundary.
    const space = pageText.slice(next, end).search(/\s\S/);
    if (space >= 0) next += space + 1;
    while (next < lastNonSpace && /\s/.test(pageText[next])) next += 1;
    if (next <= start) next = end;
    start = next;
  }
  return chunks;
}
