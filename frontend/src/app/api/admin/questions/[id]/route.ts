import { QuestionLog } from "@/lib/server/models";
import { ApiError, assertId, ok, readJson, route } from "@/lib/server/http";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Mark a logged question as reviewed (after fixing the manual/index), or delete it. */
export const PATCH = route<Ctx>(async (request, { params }) => {
  const body = await readJson(request);
  const row = await QuestionLog.findByIdAndUpdate(assertId((await params).id, "ID"), { $set: { reviewed: Boolean(body.reviewed) } }, { new: true }).lean();
  if (!row) throw new ApiError("পাওয়া যায়নি।", 404);
  return ok(row);
}, { admin: true });

export const DELETE = route<Ctx>(async (_request, { params }) => {
  const result = await QuestionLog.deleteOne({ _id: assertId((await params).id, "ID") });
  if (!result.deletedCount) throw new ApiError("পাওয়া যায়নি।", 404);
  return ok(undefined, { message: "মুছে ফেলা হয়েছে।" });
}, { admin: true });
