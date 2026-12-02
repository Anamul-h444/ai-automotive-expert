import type { NextRequest } from "next/server";
import { Conversation, QuestionLog } from "@/lib/server/models";
import { ApiError, ok, readJson, route } from "@/lib/server/http";
import { getSession, guestKey } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** 👍/👎 on an answer. Only the person who asked can rate it. */
export const POST = route(async (request: NextRequest) => {
  const body = await readJson<{ messageId?: unknown; rating?: unknown; comment?: unknown }>(request);
  const messageId = typeof body.messageId === "string" ? body.messageId : "";
  const rating = body.rating === "up" || body.rating === "down" ? body.rating : null;
  const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 1000) : "";
  if (!/^[0-9a-f-]{36}$/i.test(messageId)) throw new ApiError("Message ID সঠিক নয়।");
  const log = await QuestionLog.findOne({ messageId }).select("userId guestKey").lean();
  if (!log) throw new ApiError("উত্তরটি পাওয়া যায়নি।", 404);
  const session = await getSession(request);
  const owner = log.userId ? String(log.userId) === session?.uid : log.guestKey === guestKey(request);
  if (!owner && session?.role !== "admin") throw new ApiError("এই উত্তরে মতামত দেওয়ার অনুমতি নেই।", 403);
  await QuestionLog.updateOne({ messageId }, { $set: { feedback: rating, feedbackComment: comment, reviewed: false } });
  if (log.userId) await Conversation.updateOne({ userId: log.userId, "messages.id": messageId }, { $set: { "messages.$.feedback": rating } });
  return ok({ messageId, rating }, { message: "মতামতের জন্য ধন্যবাদ।" });
});
