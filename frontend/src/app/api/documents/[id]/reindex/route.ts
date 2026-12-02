import { VehicleDocument } from "@/lib/server/models";
import { ApiError, assertId, ok, route } from "@/lib/server/http";
import { claimIndexing, indexDocument } from "@/lib/server/indexing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (_request, { params }) => {
  const id = assertId((await params).id, "Document ID");
  const existing = await VehicleDocument.findById(id).select("processingStatus processedPages").lean();
  if (!existing) throw new ApiError("Document পাওয়া যায়নি।", 404);
  if (!existing.processedPages) throw new ApiError("আগে PDF process করুন, তারপর index করুন।", 409);
  const claimed = await claimIndexing(id);
  if (!claimed) throw new ApiError("এই document-এর processing বা indexing ইতিমধ্যে চলছে।", 409);
  setImmediate(() => { void indexDocument(id, { alreadyClaimed: true }).catch((error) => console.error("Indexing failed:", error.message)); });
  return ok(claimed, { status: 202, message: "Knowledge indexing শুরু হয়েছে।" });
}, { admin: true });
