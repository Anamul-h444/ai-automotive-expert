import { VehicleDocument, DocumentPage } from "@/lib/server/models";
import { ApiError, assertId, ok, route } from "@/lib/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (request, { params }) => {
  const id = assertId((await params).id, "Document ID");
  if (!(await VehicleDocument.exists({ _id: id }))) throw new ApiError("Document পাওয়া যায়নি।", 404);
  const page = Math.max(Number.parseInt(request.nextUrl.searchParams.get("page") || "", 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(request.nextUrl.searchParams.get("limit") || "", 10) || 20, 1), 100);
  const [pages, total] = await Promise.all([
    DocumentPage.find({ documentId: id }).sort({ pageNumber: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    DocumentPage.countDocuments({ documentId: id }),
  ]);
  return ok(pages, { meta: { total, page, limit, pages: Math.ceil(total / limit) } });
}, { admin: true });
