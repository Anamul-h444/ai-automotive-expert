import dns from "node:dns";
import mongoose from "mongoose";

type Cache = { promise: Promise<typeof mongoose> | null; indexesReady: boolean };
const globalCache = globalThis as unknown as { __mongoose?: Cache };
const cache: Cache = globalCache.__mongoose || { promise: null, indexesReady: false };
globalCache.__mongoose = cache;

export class DatabaseUnavailableError extends Error {
  statusCode = 503;
  constructor(message = "ডাটাবেস সংযোগ পাওয়া যায়নি। MONGODB_URI পরীক্ষা করুন।") { super(message); }
}

export function isDatabaseConfigured() {
  return Boolean(process.env.MONGODB_URI);
}

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new DatabaseUnavailableError("MONGODB_URI সেট করা নেই। .env.local ফাইলে যোগ করুন।");
  if (mongoose.connection.readyState === 1) return mongoose;
  if (!cache.promise) {
    const servers = (process.env.MONGODB_DNS_SERVERS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (servers.length) dns.setServers(servers);
    mongoose.set("strictQuery", true);
    cache.promise = mongoose.connect(uri, { serverSelectionTimeoutMS: 12_000, maxPoolSize: 10 }).catch((error) => {
      cache.promise = null;
      console.error("MongoDB connection failed:", error.message);
      throw new DatabaseUnavailableError();
    });
  }
  const connection = await cache.promise;
  if (!cache.indexesReady) {
    cache.indexesReady = true;
    const { ensureModelIndexes } = await import("./models");
    ensureModelIndexes().catch((error) => console.error("Index creation failed:", error.message));
  }
  return connection;
}
