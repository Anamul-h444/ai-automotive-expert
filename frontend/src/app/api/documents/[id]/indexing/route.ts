import { VehicleDocument } from "@/lib/server/models";
import { ApiError, assertId, ok, route } from "@/lib/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_request, { params }) => {
  const document = await VehicleDocument.findById(assertId((await params).id, "Document ID"))
    .select("indexingStatus indexMode indexStartedAt indexCompletedAt indexError indexedChunkCount activeIndexRevision previousIndexRevision targetIndexRevision").lean();
  if (!document) throw new ApiError("Document পাওয়া যায়নি।", 404);
  return ok(document);
}, { admin: true });
