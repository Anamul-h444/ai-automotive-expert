import { Conversation } from "@/lib/server/models";
import { ApiError, assertId, ok, route } from "@/lib/server/http";
import { requireUserId } from "@/lib/server/session";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (request, { params }) => {
  const userId = await requireUserId(request);
  const conversation = await Conversation.findOne({ _id: assertId((await params).id, "Conversation ID"), userId }).lean();
  if (!conversation) throw new ApiError("কথোপকথনটি পাওয়া যায়নি।", 404);
  return ok(conversation);
});

export const DELETE = route<Ctx>(async (request, { params }) => {
  const userId = await requireUserId(request);
  const result = await Conversation.deleteOne({ _id: assertId((await params).id, "Conversation ID"), userId });
  if (!result.deletedCount) throw new ApiError("কথোপকথনটি পাওয়া যায়নি।", 404);
  return ok(undefined, { message: "কথোপকথন মুছে ফেলা হয়েছে।" });
});
