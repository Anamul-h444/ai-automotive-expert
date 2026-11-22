import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { mkdir, rename, unlink } from "node:fs/promises";

const backendRoot = fileURLToPath(new URL("../../", import.meta.url));
const storageRoot = path.join(backendRoot, "private-storage", "documents");
const stagingRoot = path.join(storageRoot, ".staging");
const storedNamePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i;

export async function ensureDocumentStorage() {
  await mkdir(stagingRoot, { recursive: true });
  return { storageRoot, stagingRoot };
}

function assertStagingPath(filePath) {
  if (!filePath || path.dirname(path.resolve(filePath)) !== path.resolve(stagingRoot)) {
    throw new Error("Invalid document staging path.");
  }
}

async function unlinkIfPresent(filePath) {
  await unlink(filePath).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}

export async function cleanupStagedFile(filePath) {
  if (!filePath) return;
  assertStagingPath(filePath);
  await unlinkIfPresent(filePath);
}

export async function promoteStagedFile(filePath) {
  assertStagingPath(filePath);
  await ensureDocumentStorage();
  const storedFileName = `${randomUUID()}.pdf`;
  const absolutePath = path.join(storageRoot, storedFileName);
  await rename(filePath, absolutePath);
  return { storedFileName, storagePath: `documents/${storedFileName}`, absolutePath };
}

export function resolveStoredFile(storedFileName) {
  if (!storedNamePattern.test(storedFileName || "")) throw new Error("Invalid stored document filename.");
  return path.join(storageRoot, storedFileName);
}

export async function removeStoredFile(storedFileName) {
  await unlinkIfPresent(resolveStoredFile(storedFileName));
}

export async function stageStoredFileForDeletion(storedFileName) {
  const originalPath = resolveStoredFile(storedFileName);
  const stagedPath = path.join(stagingRoot, `${randomUUID()}.deleting`);
  try {
    await rename(originalPath, stagedPath);
    return { originalPath, stagedPath };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function restoreStagedDeletion(staged) {
  if (staged) await rename(staged.stagedPath, staged.originalPath);
}

export async function finalizeStagedDeletion(staged) {
  if (staged) await unlink(staged.stagedPath);
}
