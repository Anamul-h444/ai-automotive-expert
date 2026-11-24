import { readFile } from "node:fs/promises";
import { createCanvas } from "@napi-rs/canvas";

const MAX_RENDER_DIMENSION = 1800;

if (typeof Promise.withResolvers !== "function") {
  Object.defineProperty(Promise, "withResolvers", {
    configurable: true,
    writable: true,
    value() {
      let resolve;
      let reject;
      const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
      });
      return { promise, resolve, reject };
    },
  });
}

const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");

export async function openPdfDocument(filePath) {
  const bytes = await readFile(filePath);
  const loadingTask = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  const pdf = await loadingTask.promise;
  return {
    pageCount: pdf.numPages,
    getPage: (pageNumber) => pdf.getPage(pageNumber),
    destroy: () => pdf.destroy(),
  };
}

export async function extractPageText(page) {
  const content = await page.getTextContent();
  const lines = [];
  let line = "";
  for (const item of content.items) {
    if (typeof item.str !== "string") continue;
    line += item.str;
    if (item.hasEOL) {
      lines.push(line);
      line = "";
    } else {
      line += " ";
    }
  }
  if (line) lines.push(line);
  return lines.join("\n").trim();
}

export function hasSufficientText(text) {
  const meaningfulCharacters = text.replace(/\s/g, "").length;
  return meaningfulCharacters >= 24;
}

export async function renderPageToPng(page) {
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2, MAX_RENDER_DIMENSION / Math.max(baseViewport.width, baseViewport.height));
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext("2d");
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas.toBuffer("image/png");
}
