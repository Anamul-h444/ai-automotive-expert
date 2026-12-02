import { readFile } from "node:fs/promises";

const MAX_RENDER_DIMENSION = 1800;

if (typeof (Promise as unknown as { withResolvers?: unknown }).withResolvers !== "function") {
  Object.defineProperty(Promise, "withResolvers", {
    configurable: true, writable: true,
    value() {
      let resolve: unknown; let reject: unknown;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    },
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type PdfPage = any;
let pdfjsPromise: Promise<any> | null = null;
function loadPdfJs() {
  // Loaded at runtime from node_modules (serverExternalPackages) so the bundler leaves it alone.
  pdfjsPromise ||= import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs" as string);
  return pdfjsPromise;
}

export async function openPdfDocument(filePath: string) {
  const { getDocument } = await loadPdfJs();
  const bytes = await readFile(filePath);
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, isEvalSupported: false, verbosity: 0 }).promise;
  return {
    pageCount: pdf.numPages as number,
    getPage: (pageNumber: number): Promise<PdfPage> => pdf.getPage(pageNumber),
    destroy: (): Promise<void> => pdf.destroy(),
  };
}

export async function extractPageText(page: PdfPage) {
  const content = await page.getTextContent();
  const lines: string[] = [];
  let line = "";
  for (const item of content.items as any[]) {
    if (typeof item.str !== "string") continue;
    line += item.str;
    if (item.hasEOL) { lines.push(line); line = ""; } else line += " ";
  }
  if (line) lines.push(line);
  return lines.join("\n").trim();
}

export function hasSufficientText(text: string) {
  return text.replace(/\s/g, "").length >= 24;
}

export async function renderPageToPng(page: PdfPage): Promise<Buffer> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2, MAX_RENDER_DIMENSION / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  return canvas.toBuffer("image/png");
}
/* eslint-enable @typescript-eslint/no-explicit-any */
