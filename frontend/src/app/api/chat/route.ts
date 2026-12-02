import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { NextRequest } from "next/server";
import { connectDatabase } from "@/lib/server/db";
import { Conversation, QuestionLog, User, Vehicle } from "@/lib/server/models";
import { fail, isValidId } from "@/lib/server/http";
import { groupByPage, searchVehicle } from "@/lib/server/retrieval";
import { isAiConfigured } from "@/lib/server/embeddings";
import { buildAnswerMessages, detectVehicles, planSearchQueries, streamAnswer, type ChatTurn } from "@/lib/server/assistant";
import { accessPolicy, getSession, guestKey } from "@/lib/server/session";
import { consumeQuota, refundQuota } from "@/lib/server/usage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

type Body = { question?: unknown; vehicleId?: unknown; history?: unknown; conversationId?: unknown };

/**
 * Streams newline-delimited JSON events:
 *  {type:"meta"} → {type:"vehicle"} → {type:"sources"} → {type:"delta"}… → {type:"done"} → {type:"saved"}
 *  or {type:"clarify", vehicles:[…]} when the vehicle cannot be determined, or {type:"error"}.
 */
export async function POST(request: NextRequest) {
  let body: Body;
  try { body = (await request.json()) as Body; } catch { return fail("সঠিক JSON পাঠান।"); }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question || question.length > 1500) return fail("প্রশ্ন ১ থেকে ১৫০০ অক্ষরের মধ্যে লিখুন।");
  try { await connectDatabase(); } catch (error) { return fail((error as Error).message, 503); }

  // --- Who is asking, and are they allowed? ---
  const policy = accessPolicy();
  const session = await getSession(request);
  if (policy.access === "login" && !session) return fail("প্রশ্ন করতে লগইন করুন।", 401, "LOGIN_REQUIRED");
  const userId = session && session.uid !== "root" && isValidId(session.uid) ? session.uid : null;
  let limit: number | null = policy.guestDailyLimit;
  let quotaKey = guestKey(request);
  if (session?.role === "admin") { limit = null; quotaKey = `user:${session.uid}`; }
  if (userId) {
    const user = await User.findById(userId).select("status role dailyLimit").lean();
    if (!user || user.status !== "active") return fail("আপনার অ্যাকাউন্ট সক্রিয় নয়। আবার লগইন করুন।", 401, "LOGIN_REQUIRED");
    quotaKey = `user:${userId}`;
    limit = user.role === "admin" ? null : user.dailyLimit ?? policy.userDailyLimit;
  }
  const quota = await consumeQuota(quotaKey, limit);
  if (!quota.allowed) {
    return fail(session ? `আজকের প্রশ্নের সীমা (${limit}টি) শেষ হয়েছে। আগামীকাল আবার চেষ্টা করুন।`
      : `অতিথি হিসেবে আজকের ${limit}টি প্রশ্নের সীমা শেষ। ফ্রি অ্যাকাউন্ট খুললে আরও বেশি প্রশ্ন করতে পারবেন।`, 429, "QUOTA_EXCEEDED");
  }

  // --- Conversation context: server history for signed-in users, client history for guests ---
  let conversation = userId && typeof body.conversationId === "string" && isValidId(body.conversationId)
    ? await Conversation.findOne({ _id: body.conversationId, userId }).lean()
    : null;
  const history: ChatTurn[] = conversation
    ? conversation.messages.filter((m) => m.content).slice(-8).map((m) => ({ role: m.role as ChatTurn["role"], content: m.content || "" }))
    : Array.isArray(body.history)
      ? body.history.filter((t): t is ChatTurn => !!t && typeof t === "object" && ["user", "assistant"].includes((t as ChatTurn).role) && typeof (t as ChatTurn).content === "string").slice(-8)
      : [];

  const messageId = randomUUID();
  const started = Date.now();
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      let answer = "";
      let status: "answered" | "evidence" | "clarify" | "error" = "answered";
      let vehicleRef: { _id: string; name: string; model: string; manufacturer: string; year: number } | null = null;
      let sources: Record<string, unknown>[] = [];
      let mode = "";
      let errorMessage = "";
      send({ type: "meta", messageId, quota: { used: quota.used, limit: quota.limit, remaining: quota.remaining } });
      try {
        const vehicles = await Vehicle.find().select("name manufacturer model variant year").lean();
        const requested = typeof body.vehicleId === "string" && isValidId(body.vehicleId) ? body.vehicleId : conversation?.vehicleId || "";
        let vehicle = requested ? vehicles.find((v) => String(v._id) === requested) : undefined;
        if (!vehicle) {
          const matches = detectVehicles(question, vehicles);
          if (matches.length === 1) vehicle = matches[0];
          else if (vehicles.length === 1) vehicle = vehicles[0];
          else {
            status = "clarify";
            const options = (matches.length ? matches : vehicles).map((v) => ({ _id: String(v._id), name: v.name, model: v.model, manufacturer: v.manufacturer, year: v.year }));
            send({ type: "clarify", message: vehicles.length ? "কোন গাড়ির বিষয়ে জানতে চান? নিচ থেকে গাড়ি নির্বাচন করুন — উত্তর শুধু সেই গাড়ির ম্যানুয়াল থেকে দেওয়া হবে।" : "এখনো কোনো গাড়ি যোগ করা হয়নি। Admin Panel থেকে গাড়ি ও ম্যানুয়াল যোগ করুন।", vehicles: options });
            await refundQuota(quotaKey);
            controller.close();
            return;
          }
        }
        vehicleRef = { _id: String(vehicle._id), name: vehicle.name, model: vehicle.model, manufacturer: vehicle.manufacturer, year: vehicle.year };
        const vehicleLabel = `${vehicle.name} (${vehicle.manufacturer} ${vehicle.model}${vehicle.variant ? ` ${vehicle.variant}` : ""}, ${vehicle.year})`;
        send({ type: "vehicle", vehicle: vehicleRef });
        send({ type: "status", message: "ম্যানুয়াল খোঁজা হচ্ছে…" });

        const queries = await planSearchQueries(question, vehicleLabel, history);
        const search = await searchVehicle(String(vehicle._id), queries, { limit: 10 });
        search.results = groupByPage(search.results, 6);
        mode = search.mode;
        sources = search.results.map((r, i) => ({ id: `S${i + 1}`, ...r.source, excerpt: r.excerpt.slice(0, 700), matchedBy: r.matchedBy }));
        send({ type: "sources", mode, sources });

        if (!isAiConfigured()) {
          status = "evidence";
          answer = search.results.length
            ? "AI উত্তর তৈরির সেবা (GEMINI_API_KEY) এখনো চালু হয়নি। তাই আপনার প্রশ্নের সঙ্গে মেলে এমন ম্যানুয়ালের অংশগুলো নিচে দেখানো হলো — প্রতিটি উৎসে ক্লিক করে মূল পৃষ্ঠা দেখুন।"
            : "এই গাড়ির ম্যানুয়ালে প্রশ্নের সঙ্গে মেলে এমন কিছু পাওয়া যায়নি। অন্য শব্দে চেষ্টা করুন অথবা Admin Panel থেকে ম্যানুয়াল process ও index হয়েছে কিনা দেখুন।";
          send({ type: "delta", text: answer });
          send({ type: "done", evidenceOnly: true });
        } else {
          send({ type: "status", message: "উত্তর লেখা হচ্ছে…" });
          try {
            for await (const text of streamAnswer(buildAnswerMessages(question, vehicleLabel, search.results, history))) {
              answer += text;
              send({ type: "delta", text });
            }
            send({ type: "done" });
          } catch (error) {
            // AI unavailable: still give the matching manual passages instead of a dead end.
            if (answer || !search.results.length) throw error;
            status = "evidence";
            errorMessage = (error as Error).message;
            await refundQuota(quotaKey);
            answer = `⚠️ ${errorMessage}\n\nততক্ষণ প্রশ্নের সঙ্গে মেলে এমন ম্যানুয়ালের অংশগুলো নিচে দেখানো হলো — উৎসে ক্লিক করে মূল পৃষ্ঠা দেখুন, অথবা "আবার চেষ্টা" চাপুন।`;
            send({ type: "delta", text: answer });
            send({ type: "done", evidenceOnly: true, retryable: true });
          }
        }
      } catch (error) {
        console.error("Chat failed:", error);
        status = "error";
        errorMessage = (error as Error).message || "উত্তর তৈরি করা যায়নি।";
        await refundQuota(quotaKey);
        send({ type: "error", message: errorMessage });
      }

      // --- Persist: question log (all users) + conversation (signed-in users) ---
      try {
        await QuestionLog.create({
          messageId, userId: userId ? new mongoose.Types.ObjectId(userId) : null, guestKey: userId ? "" : quotaKey,
          vehicleId: vehicleRef ? new mongoose.Types.ObjectId(vehicleRef._id) : null, vehicleName: vehicleRef?.name || "",
          question, answer: answer.slice(0, 20_000), sourceCount: sources.length, mode, status, error: errorMessage.slice(0, 1000),
          sources: sources.map((s) => ({ documentId: s.documentId, title: s.title, pageNumber: s.pageNumber })), latencyMs: Date.now() - started,
        });
        if (userId && status !== "error") {
          const now = new Date();
          const messages = [
            { id: randomUUID(), role: "user", content: question, createdAt: now },
            { id: messageId, role: "assistant", content: answer, sources, vehicle: vehicleRef || undefined, evidenceOnly: status === "evidence" || undefined, createdAt: now },
          ];
          if (conversation) {
            await Conversation.updateOne({ _id: conversation._id, userId }, { $push: { messages: { $each: messages } }, $set: { vehicleId: vehicleRef?._id || conversation.vehicleId } });
          } else {
            conversation = (await Conversation.create({ userId, title: question.slice(0, 80), vehicleId: vehicleRef?._id || "", messages })).toObject();
          }
          send({ type: "saved", conversationId: String(conversation!._id), messageId });
        }
      } catch (error) {
        console.error("Could not save chat:", (error as Error).message);
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
