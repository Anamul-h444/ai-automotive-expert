"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";
import { api, bnNumber } from "@/lib/client/api";

type Overview = {
  counts: { vehicles: number; documents: number; pages: number; ocrPages: number; chunks: number };
  processing: Record<string, number>;
  indexing: Record<string, number>;
  recent: { _id: string; title: string; vehicleModel: string; documentType: string; processingStatus: string; indexingStatus?: string; progressPercentage: number; indexedChunkCount?: number }[];
  system: { database: string; ai: boolean; provider: string | null; chatModel: string; embeddingModel: string; vectorSearch: string; ocrLanguage: string; tesseractPath: string; auth: string };
};

const statusLabel: Record<string, string> = { PENDING: "অপেক্ষমাণ", PROCESSING: "চলছে", COMPLETED: "সম্পন্ন", FAILED: "ব্যর্থ", EMPTY: "Index হয়নি", INDEXING: "Index হচ্ছে", READY: "প্রস্তুত", PARTIAL: "আংশিক" };

export default function Dashboard() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    try { setData(await api<Overview>("/api/admin/overview")); setError(""); }
    catch (err) { setError((err as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function createVectorIndex() {
    setCreating(true); setNotice("");
    try {
      const response = await fetch("/api/admin/vector-index", { method: "POST" });
      const payload = await response.json() as { message?: string; data?: { error?: string } };
      setNotice(`${payload.message || ""}${payload.data?.error ? ` (${payload.data.error})` : ""}`);
    } catch { setNotice("অনুরোধ পাঠানো যায়নি।"); }
    finally { setCreating(false); }
  }

  const docs = data?.counts.documents || 0;
  const ready = (data?.indexing.READY || 0) + (data?.indexing.PARTIAL || 0);
  const stats = data ? [
    { label: "গাড়ি", value: data.counts.vehicles, icon: "car", hint: "লাইব্রেরিতে সংরক্ষিত" },
    { label: "ম্যানুয়াল", value: data.counts.documents, icon: "file", hint: `${bnNumber(ready)}টি AI-এর জন্য প্রস্তুত` },
    { label: "Extract করা পৃষ্ঠা", value: data.counts.pages, icon: "layers", hint: `${bnNumber(data.counts.ocrPages)}টি OCR দিয়ে` },
    { label: "Knowledge chunks", value: data.counts.chunks, icon: "database", hint: "searchable অংশ" },
  ] : [];

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div><span className="section-eyebrow">CONTROL CENTER</span><h1>স্বাগতম, <span className="grad">Admin</span></h1><p>ম্যানুয়াল থেকে knowledge তৈরি — upload → process (OCR) → index → AI উত্তর।</p></div>
        <Link className="primary-button" href="/admin/documents"><Icon name="upload" size={16} /> ম্যানুয়াল আপলোড</Link>
      </div>
      {error && <div className="state-message error-message" role="alert">{error}<button type="button" onClick={() => void load()}>আবার চেষ্টা করুন</button></div>}
      {notice && <div className="state-message success-message" role="status">{notice}</div>}

      <section className="stat-grid">
        {(data ? stats : Array.from({ length: 4 }, () => null)).map((stat, i) => stat ? (
          <article className="stat-card" key={stat.label}>
            <span className="stat-icon"><Icon name={stat.icon} size={20} /></span>
            <span className="stat-label">{stat.label}</span>
            <strong className="stat-value">{bnNumber(stat.value)}</strong>
            <span className="stat-hint">{stat.hint}</span>
          </article>
        ) : <article className="stat-card skeleton" key={i} />)}
      </section>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-head"><h2>Knowledge pipeline</h2><span className="count-pill">{bnNumber(docs)} ম্যানুয়াল</span></div>
          <div className="pipeline">
            {[
              { title: "Upload", text: "Private storage-এ PDF", value: docs, total: docs, icon: "upload" },
              { title: "Extract / OCR", text: "পৃষ্ঠাভিত্তিক text", value: data?.processing.COMPLETED || 0, total: docs, icon: "eye" },
              { title: "Index", text: "Chunk + embedding", value: ready, total: docs, icon: "database" },
              { title: "AI Chat", text: "উৎসসহ উত্তর", value: ready, total: docs, icon: "chat" },
            ].map((step, i) => (
              <div className="pipeline-step" key={step.title}>
                <span className="pipeline-icon"><Icon name={step.icon} size={18} /></span>
                <div><strong>{i + 1}. {step.title}</strong><small>{step.text}</small></div>
                <div className="pipeline-bar"><i style={{ width: `${step.total ? Math.round((step.value / step.total) * 100) : 0}%` }} /></div>
                <span className="pipeline-value">{bnNumber(step.value)}/{bnNumber(step.total)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><h2>সিস্টেম অবস্থা</h2></div>
          {data ? (
            <ul className="health-list">
              <li><span className="dot ok" />MongoDB<span>সংযুক্ত</span></li>
              <li><span className={`dot ${data.system.ai ? "ok" : "warn"}`} />AI provider<span>{data.system.ai ? `${data.system.provider === "gemini" ? "Google Gemini" : data.system.provider === "openai" ? "OpenAI" : "Custom API"} · ${data.system.chatModel}` : "API key নেই — শুধু উৎস দেখাবে"}</span></li>
              <li><span className={`dot ${data.system.embeddingModel ? "ok" : "warn"}`} />Embedding<span>{data.system.embeddingModel || "Keyword search মোড"}</span></li>
              <li><span className="dot ok" />Vector search<span>{data.system.vectorSearch === "local" ? "In-app cosine" : "Atlas → in-app fallback"}</span></li>
              <li><span className="dot ok" />OCR ভাষা<span>{data.system.ocrLanguage} · {data.system.tesseractPath === "custom" ? "TESSERACT_PATH" : "PATH"}</span></li>
              <li><span className={`dot ${data.system.auth === "password" ? "ok" : "warn"}`} />Admin সুরক্ষা<span>{data.system.auth === "password" ? "পাসওয়ার্ড চালু" : "ADMIN_PASSWORD সেট করুন"}</span></li>
            </ul>
          ) : <div className="skeleton-lines"><i /><i /><i /><i /></div>}
          {data?.system.ai && <button className="secondary-button full" type="button" disabled={creating} onClick={() => void createVectorIndex()}><Icon name="bolt" size={15} /> {creating ? "তৈরি হচ্ছে…" : "Atlas Vector Search index তৈরি করুন"}</button>}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h2>সাম্প্রতিক ম্যানুয়াল</h2><Link className="text-link" href="/admin/documents">সব দেখুন →</Link></div>
        {data && data.recent.length === 0 && <div className="empty-inline">এখনো কোনো ম্যানুয়াল নেই। প্রথমে গাড়ি যোগ করে PDF আপলোড করুন।</div>}
        <div className="recent-table">
          {data?.recent.map((doc) => (
            <div className="recent-row" key={doc._id}>
              <span className="pdf-badge">PDF</span>
              <div className="recent-title"><strong>{doc.title}</strong><small>{doc.vehicleModel} · {doc.documentType}</small></div>
              <span className={`status-chip status-${doc.processingStatus.toLowerCase()}`}>{statusLabel[doc.processingStatus]}</span>
              <span className={`status-chip status-${(doc.indexingStatus || "EMPTY").toLowerCase()}`}>{statusLabel[doc.indexingStatus || "EMPTY"]}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
