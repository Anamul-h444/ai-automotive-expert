import { randomUUID } from "node:crypto";
import path from "node:path";
import { mkdir, rename, unlink, writeFile, open } from "node:fs/promises";

const storageBase = path.resolve(process.env.DOCUMENT_STORAGE_DIR || path.join(process.cwd(), "private-storage"));
const storageRoot = path.join(storageBase, "documents");
const stagingRoot = path.join(storageRoot, ".staging");
const storedNamePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i;

export async function ensureDocumentStorage() {
  await mkdir(stagingRoot, { recursive: true });
  return { storageRoot, stagingRoot };
}

async function unlinkIfPresent(filePath: string) {
  await unlink(filePath).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
}

/** Write uploaded bytes to the private staging area. */
export async function stageUpload(bytes: Uint8Array) {
  await ensureDocumentStorage();
  const stagedPath = path.join(stagingRoot, `${randomUUID()}.upload`);
  await writeFile(stagedPath, bytes, { flag: "wx" });
  return stagedPath;
}

export async function cleanupStagedFile(filePath?: string | null) {
  if (!filePath) return;
  if (path.dirname(path.resolve(filePath)) !== path.resolve(stagingRoot)) throw new Error("Invalid document staging path.");
  await unlinkIfPresent(filePath);
}

export async function promoteStagedFile(filePath: string) {
  if (path.dirname(path.resolve(filePath)) !== path.resolve(stagingRoot)) throw new Error("Invalid document staging path.");
  const storedFileName = `${randomUUID()}.pdf`;
  await rename(filePath, path.join(storageRoot, storedFileName));
  return { storedFileName, storagePath: `documents/${storedFileName}` };
}

export function resolveStoredFile(storedFileName: string) {
  if (!storedNamePattern.test(storedFileName || "")) throw new Error("Invalid stored document filename.");
  return path.join(storageRoot, storedFileName);
}

export async function removeStoredFile(storedFileName: string) {
  await unlinkIfPresent(resolveStoredFile(storedFileName));
}

export type StagedDeletion = { originalPath: string; stagedPath: string } | null;

export async function stageStoredFileForDeletion(storedFileName: string): Promise<StagedDeletion> {
  await ensureDocumentStorage();
  const originalPath = resolveStoredFile(storedFileName);
  const stagedPath = path.join(stagingRoot, `${randomUUID()}.deleting`);
  try { await rename(originalPath, stagedPath); return { originalPath, stagedPath }; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
export async function restoreStagedDeletion(staged: StagedDeletion) { if (staged) await rename(staged.stagedPath, staged.originalPath); }
export async function finalizeStagedDeletion(staged: StagedDeletion) { if (staged) await unlinkIfPresent(staged.stagedPath); }

export async function hasPdfSignature(filePath: string) {
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(5);
    const { bytesRead } = await handle.read(header, 0, 5, 0);
    return bytesRead === 5 && header.toString("ascii") === "%PDF-";
  } finally { await handle.close(); }
}
