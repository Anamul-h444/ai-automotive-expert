"use client";

import { FormEvent, useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";
import { api, jsonInit } from "@/lib/client/api";
import { DOCUMENT_TYPES } from "@/lib/shared/constants";

type Vehicle = { _id: string; name: string; model: string; year: number; indexedManualCount?: number };
type Result = { chunkId: string; excerpt: string; score: number; matchedBy: string[]; source: { documentId: string; title: string; documentType: string; version: string; pageNumber: number; pdfPageUrl: string; extractionMethod: string | null; ocrConfidence: number | null } };
type Response = { results: Result[]; mode: string; tookMs: number };

export default function KnowledgeSearch() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState("");
  const [documentType, setDocumentType] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Vehicle[]>("/api/vehicles").then((list) => { setVehicles(list); if (list[0]) setVehicleId(list[0]._id); }).catch((err: Error) => setError(err.message));
  }, []);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!vehicleId || !query.trim()) return;
    setLoading(true); setError("");
    try { setData(await api<Response>(`/api/vehicles/${vehicleId}/retrieval/search`, jsonInit("POST", { query, limit: 10, filters: { documentType } }))); }
    catch (err) { setError((err as Error).message); setData(null); }
    finally { setLoading(false); }
  }

  return (
    <div className="page-stack">
      <div className="page-heading"><div><span className="section-eyebrow">RETRIEVAL LAB</span><h1>Knowledge <span className="grad">Search</span></h1><p>AI উত্তর দেওয়ার আগে কোন ম্যানুয়াল-অংশ খুঁজে পায় তা এখানে যাচাই করুন। সার্চ সবসময় একটি নির্দিষ্ট গাড়ির মধ্যে সীমাবদ্ধ।</p></div></div>
      <form className="search-panel" onSubmit={search}>
        <label className="search-input"><Icon name="search" size={20} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="যেমন: engine oil capacity, P0300, wheel nut torque" maxLength={1200} /></label>
        <select className="select" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} aria-label="গাড়ি">{vehicles.map((v) => <option key={v._id} value={v._id}>{v.name} — {v.model} ({v.indexedManualCount || 0} indexed)</option>)}</select>
        <select className="select" value={documentType} onChange={(e) => setDocumentType(e.target.value)} aria-label="Document type"><option value="">সব ধরনের ম্যানুয়াল</option>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <button className="primary-button" type="submit" disabled={loading || !vehicleId || !query.trim()}>{loading ? "খুঁজছে…" : "খুঁজুন"}</button>
      </form>
      {error && <div className="state-message error-message" role="alert">{error}</div>}
      {data && (
        <div className="search-meta"><span className="count-pill">{data.results.length} ফলাফল</span><span>মোড: <strong>{data.mode}</strong></span><span>{data.tookMs} ms</span></div>
      )}
      {data && data.results.length === 0 && <div className="empty-state"><span className="empty-icon"><Icon name="search" size={26} /></span><strong>কোনো মিল পাওয়া যায়নি</strong><span>এই গাড়ির ম্যানুয়াল process ও index হয়েছে কিনা দেখুন, অথবা অন্য শব্দে খুঁজুন।</span></div>}
      <div className="result-list">
        {data?.results.map((result, i) => (
          <article className="result-card" key={result.chunkId}>
            <header>
              <span className="result-rank">{i + 1}</span>
              <div><strong>{result.source.title}</strong><small>{result.source.documentType}{result.source.version ? ` · v${result.source.version}` : ""} · পৃষ্ঠা {result.source.pageNumber}</small></div>
              <div className="match-tags">{result.matchedBy.map((m) => <span className={`match-tag tag-${m}`} key={m}>{m}</span>)}{result.source.extractionMethod === "OCR" && <span className="match-tag tag-ocr">OCR {result.source.ocrConfidence ?? ""}</span>}</div>
            </header>
            <pre>{result.excerpt}</pre>
            <footer><span>RRF score {result.score}</span><a href={result.source.pdfPageUrl} target="_blank" rel="noreferrer">পৃষ্ঠা {result.source.pageNumber} খুলুন <Icon name="external" size={14} /></a></footer>
          </article>
        ))}
      </div>
    </div>
  );
}
