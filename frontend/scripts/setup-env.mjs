#!/usr/bin/env node
/**
 * Interactive setup: creates frontend/.env.local for Google Gemini.
 *   npm run setup
 * - Copies MONGODB_URI from ../backend/.env when available
 * - Asks for a Gemini API key, checks it, and picks available model IDs
 * - Generates AUTH_SECRET, optionally sets ADMIN_PASSWORD, finds a per-user Tesseract install
 * Secrets are written only to .env.local and never printed.
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { stdin as input, stdout as output } from "node:process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env.local");
// Line queue so it works both interactively and with piped input.
const rl = readline.createInterface({ input, terminal: false });
const lines = [];
const waiters = [];
let closed = false;
rl.on("line", (line) => { const w = waiters.shift(); if (w) w(line); else lines.push(line); });
rl.on("close", () => { closed = true; while (waiters.length) waiters.shift()(""); });
const ask = async (q, fallback = "") => {
  output.write(q);
  const line = lines.length ? lines.shift() : closed ? "" : await new Promise((resolve) => waiters.push(resolve));
  return line.trim() || fallback;
};
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai";

function readEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

async function listModels(key) {
  const res = await fetch(`${GEMINI}/models`, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(res.status === 400 || res.status === 401 || res.status === 403 ? "API key গ্রহণ করা হয়নি" : `HTTP ${res.status}`);
  const json = await res.json();
  return (json.data || []).map((m) => String(m.id).replace(/^models\//, ""));
}

function pick(models, preferred, pattern) {
  for (const id of preferred) if (models.includes(id)) return id;
  return models.filter((m) => pattern.test(m) && !/preview|exp|image|tts|live|audio/i.test(m)).sort().reverse()[0] || preferred[0];
}

console.log("\n🔧 AI Automotive Expert — Gemini setup\n");
const existing = readEnv(envPath);
if (existsSync(envPath)) {
  const answer = await ask(".env.local আগে থেকেই আছে। আপডেট করবেন? পুরনোটার ব্যাকআপ থাকবে (y/N): ", "n");
  if (!/^y/i.test(answer)) { console.log("কিছু বদলানো হয়নি।"); rl.close(); process.exit(0); }
  copyFileSync(envPath, `${envPath}.bak`);
}

const backend = readEnv(path.join(root, "..", "backend", ".env"));
let mongo = existing.MONGODB_URI || backend.MONGODB_URI || "";
if (mongo) console.log("✓ MONGODB_URI পাওয়া গেছে" + (existing.MONGODB_URI ? " (.env.local থেকে)" : " (backend/.env থেকে)"));
else mongo = await ask("MongoDB connection string (MONGODB_URI): ");

console.log("\nGemini API key পেতে: https://aistudio.google.com/apikey → Create API key → কপি করুন");
let key = await ask(`Gemini API key${existing.GEMINI_API_KEY ? " (Enter = আগেরটা রাখুন)" : ""}: `, existing.GEMINI_API_KEY || "");
let chat = "gemini-3.8-flash", planner = "gemini-3.5-flash-lite", embed = "gemini-embedding-001";
while (key) {
  try {
    const models = await listModels(key);
    chat = pick(models, ["gemini-3.8-flash", "gemini-flash-latest", "gemini-3.6-flash"], /^gemini-[\d.]+-flash$/);
    planner = pick(models, ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"], /^gemini-[\d.]+-flash-lite$/);
    embed = pick(models, ["gemini-embedding-001", "gemini-embedding-2"], /^gemini-embedding/);
    console.log(`✓ Key কাজ করছে। মডেল: উত্তর=${chat}, প্রশ্ন-বিশ্লেষণ=${planner}, embedding=${embed}`);
    break;
  } catch (error) {
    console.log(`✗ Key যাচাই করা যায়নি: ${error.message}`);
    const retry = await ask("আবার key দিন (Enter = এভাবেই রাখুন): ");
    if (!retry) break;
    key = retry;
  }
}

const admin = await ask(`\nAdmin পাসওয়ার্ড (Enter = ${existing.ADMIN_PASSWORD ? "আগেরটা রাখুন" : "খালি, শুধু local dev-এ admin খোলা থাকবে"}): `, existing.ADMIN_PASSWORD || "");

const local = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Programs", "Tesseract-OCR") : "";
const tesseract = existing.TESSERACT_PATH || (local && existsSync(path.join(local, "tesseract.exe")) ? path.join(local, "tesseract.exe") : "");
const tessdata = existing.TESSDATA_PREFIX || (tesseract ? path.join(path.dirname(tesseract), "tessdata") : "");
console.log(tesseract ? `✓ Tesseract: ${tesseract}` : "ℹ Tesseract পাওয়া যায়নি — scanned PDF-এর জন্য README দেখে ইনস্টল করুন।");

const env = `# Created by \`npm run setup\` — never commit this file.

MONGODB_URI=${mongo}
MONGODB_DNS_SERVERS=${existing.MONGODB_DNS_SERVERS || "1.1.1.1,8.8.8.8"}

ADMIN_PASSWORD=${admin}
AUTH_SECRET=${existing.AUTH_SECRET || randomBytes(32).toString("hex")}

# Google Gemini (free tier: data may be used by Google to improve products)
AI_PROVIDER=gemini
GEMINI_API_KEY=${key}
GEMINI_CHAT_MODEL=${chat}
GEMINI_PLANNER_MODEL=${planner}
GEMINI_EMBEDDING_MODEL=${embed}
# GEMINI_REASONING_EFFORT=low

VECTOR_SEARCH=${existing.VECTOR_SEARCH || "auto"}

# Access & limits: PUBLIC_ACCESS=open|login · REGISTRATION=open|approval|closed · daily questions per guest (IP) / user
PUBLIC_ACCESS=${existing.PUBLIC_ACCESS || "open"}
REGISTRATION=${existing.REGISTRATION || "open"}
GUEST_DAILY_LIMIT=${existing.GUEST_DAILY_LIMIT || "10"}
USER_DAILY_LIMIT=${existing.USER_DAILY_LIMIT || "100"}

${tesseract ? "" : "# "}TESSERACT_PATH=${tesseract}
${tessdata ? "" : "# "}TESSDATA_PREFIX=${tessdata}
TESSERACT_LANG=${existing.TESSERACT_LANG || "eng+ben"}
${existing.DOCUMENT_STORAGE_DIR ? `DOCUMENT_STORAGE_DIR=${existing.DOCUMENT_STORAGE_DIR}` : "# DOCUMENT_STORAGE_DIR="}
`;
writeFileSync(envPath, env, "utf8");
rl.close();
console.log(`\n✅ .env.local তৈরি হয়েছে। এখন চালান:  npm run dev\n   • http://localhost:3000/register — প্রথম যে অ্যাকাউন্ট খুলবেন সেটিই Admin হবে\n   • Admin → Manuals-এ প্রতিটি ম্যানুয়ালে "Re-index" চাপুন\n`);
