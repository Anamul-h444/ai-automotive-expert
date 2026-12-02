import mongoose from "mongoose";
import { connectDatabase, isDatabaseConfigured } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  let database = "not-configured";
  if (isDatabaseConfigured()) {
    try { await connectDatabase(); database = mongoose.connection.readyState === 1 ? "connected" : "disconnected"; }
    catch { database = "unavailable"; }
  }
  return ok({ status: "ok", database, time: new Date().toISOString() });
}, { db: false });
