import { ok, route } from "@/lib/server/http";
import { ensureAtlasVectorIndex } from "@/lib/server/retrieval";

export const dynamic = "force-dynamic";

export const POST = route(async () => {
  try {
    const result = await ensureAtlasVectorIndex();
    return ok(result, { message: result.created ? "Atlas Vector Search index তৈরি শুরু হয়েছে।" : "Atlas Vector Search index আগে থেকেই আছে।" });
  } catch (error) {
    return ok({ created: false, error: (error as Error).message }, { message: "Atlas index তৈরি করা যায়নি — in-app semantic search ব্যবহার হবে।" });
  }
}, { admin: true });
