import { assertId, fail, ok, route } from "@/lib/server/http";
import { startDocumentProcessing } from "@/lib/server/processing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (_request, { params }) => {
  const result = await startDocumentProcessing(assertId((await params).id, "Document ID"));
  if (result.error) return fail(result.error.message, result.error.statusCode);
  return ok(result.document, { status: 202, message: "Document processing শুরু হয়েছে।" });
}, { admin: true });
