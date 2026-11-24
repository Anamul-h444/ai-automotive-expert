import { spawn } from "node:child_process";

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

export function parseTesseractTsv(tsv) {
  const lines = new Map();
  const confidences = [];
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    if (!row) continue;
    const columns = row.split("\t");
    if (columns[0] !== "5") continue;
    const word = (columns.slice(11).join("\t") || "").trim();
    if (!word) continue;
    const confidence = Number(columns[10]);
    if (Number.isFinite(confidence) && confidence >= 0) confidences.push(confidence);
    const key = [columns[2], columns[3], columns[4]].join(":");
    lines.set(key, [...(lines.get(key) || []), word]);
  }
  const text = [...lines.values()].map((words) => words.join(" ")).join("\n").trim();
  const confidence = confidences.length
    ? Math.round((confidences.reduce((sum, value) => sum + value, 0) / confidences.length) * 100) / 100
    : null;
  return { text, confidence };
}

function getLanguage() {
  const language = process.env.TESSERACT_LANG || "eng";
  if (!/^[A-Za-z0-9_+.-]+$/.test(language)) throw new Error("TESSERACT_LANG contains unsupported characters.");
  return language;
}

/** Provider interface: replace this function with a cloud OCR adapter when needed. */
export async function recognizeImage(imageBuffer) {
  const executable = process.env.TESSERACT_PATH || "tesseract";
  const language = getLanguage();
  const child = spawn(executable, ["stdin", "stdout", "-l", language, "tsv"], { windowsHide: true });
  let stdout = "";
  let stderr = "";
  let outputBytes = 0;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => child.kill(), DEFAULT_TIMEOUT_MS);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > MAX_OUTPUT_BYTES) child.kill();
      else stdout += chunk;
    });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    child.on("error", (error) => {
      clearTimeout(timeout);
      if (error.code === "ENOENT") reject(new Error("Tesseract OCR was not found. Install it and set TESSERACT_PATH."));
      else reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      if (code !== 0) {
        const reason = outputBytes > MAX_OUTPUT_BYTES
          ? "Tesseract OCR output exceeded the 10 MB limit."
          : signal
            ? "Tesseract OCR timed out or was terminated."
            : stderr.trim() || `Tesseract OCR exited with code ${code}.`;
        reject(new Error(reason));
        return;
      }
      resolve(parseTesseractTsv(stdout));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(imageBuffer);
  });
}
