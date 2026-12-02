import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { VehicleDocument } from "@/lib/server/models";
import { ApiError, assertId, route } from "@/lib/server/http";
import { resolveStoredFile } from "@/lib/server/storage";
import { accessPolicy, getSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Serves the private PDF inline so citations can open at #page=N. */
export const GET = route<Ctx>(async (request, { params }) => {
  if (accessPolicy().access === "login" && !(await getSession(request))) throw new ApiError("ম্যানুয়াল দেখতে লগইন করুন।", 401, "LOGIN_REQUIRED");
  const id = assertId((await params).id, "Document ID");
  const document = await VehicleDocument.findById(id).select("storedFileName storagePath storageProvider originalFileName").lean();
  if (!document) throw new ApiError("Document পাওয়া যায়নি।", 404);
  if (document.storageProvider !== "local" || document.storagePath !== `documents/${document.storedFileName}`) throw new ApiError("এই storage provider সমর্থিত নয়।", 501);
  const filePath = resolveStoredFile(document.storedFileName);
  const info = await stat(filePath).catch(() => null);
  if (!info) throw new ApiError("PDF ফাইলটি পাওয়া যায়নি।", 404);
  const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
  return new Response(stream, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(info.size),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.originalFileName)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  });
});
