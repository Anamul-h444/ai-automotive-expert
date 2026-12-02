import { Conversation, User } from "@/lib/server/models";
import { ApiError, assertId, ok, readJson, route } from "@/lib/server/http";
import { getSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (request, { params }) => {
  const id = assertId((await params).id, "User ID");
  const body = await readJson(request);
  const update: Record<string, unknown> = {};
  if (body.role !== undefined) { if (!["reader", "admin"].includes(body.role as string)) throw new ApiError("Role সঠিক নয়।"); update.role = body.role; }
  if (body.status !== undefined) { if (!["active", "pending", "blocked"].includes(body.status as string)) throw new ApiError("Status সঠিক নয়।"); update.status = body.status; }
  if (body.dailyLimit !== undefined) {
    if (body.dailyLimit === null || body.dailyLimit === "") update.dailyLimit = null;
    else { const n = Number(body.dailyLimit); if (!Number.isInteger(n) || n < 0 || n > 100000) throw new ApiError("দৈনিক সীমা ০ বা তার বেশি পূর্ণসংখ্যা দিন।"); update.dailyLimit = n; }
  }
  if (!Object.keys(update).length) throw new ApiError("পরিবর্তনের তথ্য দিন।");
  const session = await getSession(request);
  if (session?.uid === id && (update.role === "reader" || update.status === "blocked")) throw new ApiError("নিজের admin অধিকার বা অ্যাকাউন্ট বন্ধ করা যাবে না।", 409);
  if (update.role === "reader" || update.status === "blocked") {
    const target = await User.findById(id).select("role").lean();
    if (target?.role === "admin" && (await User.countDocuments({ role: "admin", status: "active" })) <= 1 && !process.env.ADMIN_PASSWORD) {
      throw new ApiError("শেষ admin অ্যাকাউন্টটি পরিবর্তন করা যাবে না।", 409);
    }
  }
  const user = await User.findByIdAndUpdate(id, update, { new: true, runValidators: true }).lean();
  if (!user) throw new ApiError("ব্যবহারকারী পাওয়া যায়নি।", 404);
  return ok(user, { message: "ব্যবহারকারীর তথ্য আপডেট হয়েছে।" });
}, { admin: true });

export const DELETE = route<Ctx>(async (request, { params }) => {
  const id = assertId((await params).id, "User ID");
  if ((await getSession(request))?.uid === id) throw new ApiError("নিজের অ্যাকাউন্ট মুছে ফেলা যাবে না।", 409);
  const user = await User.findByIdAndDelete(id);
  if (!user) throw new ApiError("ব্যবহারকারী পাওয়া যায়নি।", 404);
  await Conversation.deleteMany({ userId: id });
  return ok(undefined, { message: "ব্যবহারকারী ও তার কথোপকথন মুছে ফেলা হয়েছে।" });
}, { admin: true });
