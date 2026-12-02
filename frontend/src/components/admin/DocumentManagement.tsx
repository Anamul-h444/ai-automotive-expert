"use client";

import { DragEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "@/components/ui/Icon";
import { api, formatDate, formatFileSize, jsonInit } from "@/lib/client/api";
import { DOCUMENT_TYPES, MAX_PDF_SIZE, type DocumentType } from "@/lib/shared/constants";

type Status = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
type IndexStatus = "EMPTY" | "INDEXING" | "READY" | "PARTIAL" | "FAILED";
type Vehicle = { _id: string; name: string; manufacturer: string; model: string; variant?: string; year: number };
type DocumentItem = {
  _id: string; vehicleId: Vehicle | string | null; title: string; manufacturer: string; vehicleModel: string;
  documentType: DocumentType; version: string; description: string; originalFileName: string; fileSize: number; pageCount?: number | null;
  processingStatus?: Status; totalPages?: number; processedPages?: number; failedPages?: number; progressPercentage?: number; processingError?: string;
  indexingStatus?: IndexStatus; indexMode?: "HYBRID" | "LEXICAL" | null; indexedChunkCount?: number; indexError?: string; indexCompletedAt?: string | null;
  uploadedAt: string;
};
type PageItem = { _id: string; pageNumber: number; extractedText: string; extractionMethod?: "PDF_TEXT" | "OCR"; processingStatus: Status; ocrConfidence?: number | null; errorMessage?: string };
type PageResult = { pages: PageItem[]; page: number; pagesTotal: number; total: number; loading?: boolean; error?: string };
type DocumentForm = { title: string; vehicleId: string; documentType: DocumentType; version: string; description: string };

const blankForm: DocumentForm = { title: "", vehicleId: "", documentType: "Owner's Manual", version: "1.0", description: "" };
const statusText: Record<string, string> = { PENDING: "অপেক্ষমাণ", PROCESSING: "Process হচ্ছে", COMPLETED: "সম্পন্ন", FAILED: "ত্রুটি", EMPTY: "Index হয়নি", INDEXING: "Index হচ্ছে", READY: "AI-এর জন্য প্রস্তুত", PARTIAL: "আংশিক প্রস্তুত" };
const vehicleIdOf = (d: DocumentItem) => (typeof d.vehicleId === "string" ? d.vehicleId : d.vehicleId?._id || "");

function uploadWithProgress(formData: FormData, onProgress: (value: number) => void) {
  return new Promise<DocumentItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/documents");
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onerror = () => reject(new Error("সার্ভারের সঙ্গে সংযোগ করা যায়নি।"));
    xhr.onload = () => {
      try {
        const payload = JSON.parse(xhr.responseText || "{}") as { success?: boolean; data?: DocumentItem; message?: string };
        if (xhr.status === 401) window.location.href = "/login?next=/admin/documents";
        if (xhr.status < 200 || xhr.status >= 300 || !payload.success) reject(new Error(payload.message || "PDF আপলোড করা যায়নি।"));
        else resolve(payload.data as DocumentItem);
      } catch { reject(new Error("সার্ভারের উত্তর পড়া যায়নি।")); }
    };
    xhr.send(formData);
  });
}

export default function DocumentManagement() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [search, setSearch] = useState("");
  const [vehicleFilter, setVehicleFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploadForm, setUploadForm] = useState<DocumentForm>(blankForm);
  const [autoProcess, setAutoProcess] = useState(true);
  const [editing, setEditing] = useState<DocumentItem | null>(null);
  const [editForm, setEditForm] = useState<DocumentForm>(blankForm);
  const [preview, setPreview] = useState<DocumentItem | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [pagePreviewId, setPagePreviewId] = useState("");
  const [pageResults, setPageResults] = useState<Record<string, PageResult>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const loadDocuments = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (vehicleFilter) params.set("vehicleId", vehicleFilter);
      if (typeFilter) params.set("documentType", typeFilter);
      setDocuments(await api<DocumentItem[]>(`/api/documents?${params}`));
      if (!quiet) setError("");
    } catch (err) { if (!quiet) setError((err as Error).message); }
    finally { if (!quiet) setLoading(false); }
  }, [search, vehicleFilter, typeFilter]);

  useEffect(() => { api<Vehicle[]>("/api/vehicles").then(setVehicles).catch((err: Error) => setError(err.message)); }, []);
  useEffect(() => { const t = window.setTimeout(() => void loadDocuments(), 250); return () => window.clearTimeout(t); }, [loadDocuments]);
  const active = documents.some((d) => d.processingStatus === "PROCESSING" || d.indexingStatus === "INDEXING");
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => void loadDocuments(true), 2000);
    return () => window.clearInterval(t);
  }, [active, loadDocuments]);

  const vehicleNames = useMemo(() => new Map(vehicles.map((v) => [v._id, v.name])), [vehicles]);
  const summary = useMemo(() => ({
    total: documents.length,
    ready: documents.filter((d) => d.indexingStatus === "READY" || d.indexingStatus === "PARTIAL").length,
    pages: documents.reduce((s, d) => s + (d.totalPages || d.pageCount || 0), 0),
    chunks: documents.reduce((s, d) => s + (d.indexedChunkCount || 0), 0),
  }), [documents]);

  const markBusy = (id: string, on: boolean) => setBusyIds((cur) => { const next = new Set(cur); if (on) next.add(id); else next.delete(id); return next; });

  function openUpload() {
    setUploadForm({ ...blankForm, vehicleId: vehicleFilter || vehicles[0]?._id || "" });
    setSelectedFile(null); setDialogError(""); setNotice(""); setProgress(0); setUploadOpen(true);
  }
  function pickFile(file: File | null | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) { setDialogError("শুধু PDF ফাইল নির্বাচন করুন।"); return; }
    if (file.size > MAX_PDF_SIZE) { setDialogError("PDF ফাইলের সর্বোচ্চ আকার 50 MB।"); return; }
    setDialogError("");
    setSelectedFile(file);
    if (!uploadForm.title) setUploadForm((f) => ({ ...f, title: file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").slice(0, 180) }));
  }
  function onDrop(event: DragEvent) { event.preventDefault(); setDragging(false); pickFile(event.dataTransfer.files?.[0]); }

  async function handleUpload(event: FormEvent) {
    event.preventDefault();
    if (!selectedFile) { setDialogError("একটি PDF ফাইল নির্বাচন করুন।"); return; }
    setUploading(true); setProgress(0); setDialogError("");
    const body = new FormData();
    body.append("file", selectedFile);
    Object.entries(uploadForm).forEach(([key, value]) => body.append(key, value));
    try {
      const created = await uploadWithProgress(body, setProgress);
      setUploadOpen(false);
      if (autoProcess) {
        await api(`/api/documents/${created._id}/process`, { method: "POST" }).catch(() => null);
        setNotice("PDF আপলোড হয়েছে — text extraction ও AI indexing স্বয়ংক্রিয়ভাবে শুরু হয়েছে।");
      } else setNotice("PDF আপলোড হয়েছে।");
      await loadDocuments();
    } catch (err) { setDialogError((err as Error).message); }
    finally { setUploading(false); }
  }

  function openEdit(document: DocumentItem) {
    setEditing(document); setDialogError("");
    setEditForm({ title: document.title, vehicleId: vehicleIdOf(document), documentType: document.documentType, version: document.version || "1.0", description: document.description || "" });
  }
  async function saveMetadata(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    try {
      await api(`/api/documents/${editing._id}`, jsonInit("PUT", editForm));
      setEditing(null); setNotice("Document metadata আপডেট হয়েছে।"); await loadDocuments(true);
    } catch (err) { setDialogError((err as Error).message); }
  }
  async function deleteDocument(document: DocumentItem) {
    if (!window.confirm(`“${document.title}” এবং এর PDF, extracted text ও knowledge index মুছে ফেলতে চান? এই কাজটি ফেরানো যাবে না।`)) return;
    setError(""); setNotice("");
    try { await api(`/api/documents/${document._id}`, { method: "DELETE" }); setNotice("Document মুছে ফেলা হয়েছে।"); await loadDocuments(true); }
    catch (err) { setError((err as Error).message); }
  }
  async function action(document: DocumentItem, path: "process" | "reprocess" | "reindex", message: string) {
    setError(""); setNotice(""); markBusy(document._id, true);
    try { await api(`/api/documents/${document._id}/${path}`, { method: "POST" }); setNotice(message); await loadDocuments(true); }
    catch (err) { setError((err as Error).message); }
    finally { markBusy(document._id, false); }
  }

  const loadPageResult = useCallback(async (documentId: string, page: number) => {
    setPageResults((cur) => ({ ...cur, [documentId]: { ...(cur[documentId] || { pages: [], page: 1, pagesTotal: 0, total: 0 }), loading: true, error: "" } }));
    try {
      const response = await fetch(`/api/documents/${documentId}/pages?page=${page}&limit=5`, { cache: "no-store" });
      const payload = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: PageItem[]; meta?: { total?: number; pages?: number; page?: number } } | null;
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Page text লোড করা যায়নি।");
      setPageResults((cur) => ({ ...cur, [documentId]: { pages: payload.data || [], page: payload.meta?.page || page, pagesTotal: payload.meta?.pages || 0, total: payload.meta?.total || 0 } }));
    } catch (err) {
      setPageResults((cur) => ({ ...cur, [documentId]: { ...(cur[documentId] || { pages: [], page: 1, pagesTotal: 0, total: 0 }), loading: false, error: (err as Error).message } }));
    }
  }, []);

  // Refresh the open extracted-text panel as processing progresses.
  const syncRef = useRef("");
  const openDoc = documents.find((d) => d._id === pagePreviewId);
  const openSignature = openDoc ? `${openDoc._id}:${openDoc.processingStatus}:${openDoc.processedPages}` : "";
  const openPage = openDoc ? pageResults[openDoc._id]?.page || 1 : 1;
  useEffect(() => {
    if (!openSignature) { syncRef.current = ""; return; }
    if (syncRef.current && syncRef.current !== openSignature) void loadPageResult(openSignature.split(":")[0], openPage);
    syncRef.current = openSignature;
  }, [openSignature, openPage, loadPageResult]);

  function togglePages(document: DocumentItem) {
    if (pagePreviewId === document._id) { setPagePreviewId(""); return; }
    setPagePreviewId(document._id);
    void loadPageResult(document._id, pageResults[document._id]?.page || 1);
  }

  const dialogOpen = uploadOpen || Boolean(editing) || Boolean(preview);
  useEffect(() => {
    if (!dialogOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key !== "Escape") return; if (preview) setPreview(null); else if (editing) setEditing(null); else if (!uploading) setUploadOpen(false); };
    const previous = window.document.body.style.overflow;
    window.document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); window.document.body.style.overflow = previous; };
  }, [dialogOpen, preview, editing, uploading]);

  const filtersActive = Boolean(search || vehicleFilter || typeFilter);

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div><span className="section-eyebrow">KNOWLEDGE LIBRARY</span><h1>Manual <span className="grad">Management</span></h1><p>PDF আপলোড করুন — সিস্টেম প্রতিটি পৃষ্ঠার text বের করবে (scanned হলে OCR), তারপর AI-এর জন্য index তৈরি করবে।</p></div>
        <button className="primary-button" type="button" onClick={openUpload} disabled={!vehicles.length} title={vehicles.length ? "" : "আগে একটি গাড়ি যোগ করুন"}><Icon name="upload" size={16} /> PDF আপলোড</button>
      </div>

      <div className="mini-stats">
        <div><strong>{summary.total}</strong><span>ম্যানুয়াল</span></div>
        <div><strong>{summary.ready}</strong><span>AI-ready</span></div>
        <div><strong>{summary.pages}</strong><span>পৃষ্ঠা</span></div>
        <div><strong>{summary.chunks}</strong><span>chunks</span></div>
      </div>

      {notice && <div className="state-message success-message" role="status">{notice}</div>}
      {error && <div className="state-message error-message" role="alert">{error}<button type="button" onClick={() => void loadDocuments()}>আবার চেষ্টা করুন</button></div>}
      {!vehicles.length && !loading && <div className="state-message info-message">ম্যানুয়াল আপলোডের আগে Vehicles পেজ থেকে অন্তত একটি গাড়ি যোগ করুন।</div>}

      <div className="toolbar">
        <label className="search-input"><Icon name="search" size={18} /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="শিরোনাম, মডেল বা ফাইলের নাম খুঁজুন" aria-label="Document খুঁজুন" /></label>
        <select className="select" value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} aria-label="গাড়ি filter"><option value="">সব গাড়ি</option>{vehicles.map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}</select>
        <select className="select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Type filter"><option value="">সব ধরন</option>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
      </div>

      {loading ? <div className="card-grid">{[0, 1, 2].map((i) => <div className="doc-card skeleton tall" key={i} />)}</div>
        : documents.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon"><Icon name="file" size={28} /></span>
            <strong>কোনো ম্যানুয়াল পাওয়া যায়নি</strong>
            <span>{filtersActive ? "Filter পরিবর্তন করে আবার চেষ্টা করুন।" : "প্রথম PDF ম্যানুয়াল যোগ করে knowledge library শুরু করুন।"}</span>
            {!filtersActive && vehicles.length > 0 && <button className="primary-button" type="button" onClick={openUpload}><Icon name="upload" size={16} /> PDF আপলোড</button>}
          </div>
        ) : (
          <div className="card-grid">
            {documents.map((document) => {
              const status = document.processingStatus || "PENDING";
              const indexStatus = document.indexingStatus || "EMPTY";
              const busy = busyIds.has(document._id) || status === "PROCESSING" || indexStatus === "INDEXING";
              const pages = pageResults[document._id];
              return (
                <article className={`doc-card${pagePreviewId === document._id ? " is-expanded" : ""}`} key={document._id}>
                  <div className="doc-card-top">
                    <span className="pdf-badge">PDF</span>
                    <span className="type-badge">{document.documentType}</span>
                    <span className={`ready-dot ready-${indexStatus.toLowerCase()}`} title={statusText[indexStatus]} />
                  </div>
                  <h3>{document.title}</h3>
                  <p className="doc-vehicle"><Icon name="car" size={14} /> {vehicleNames.get(vehicleIdOf(document)) || document.vehicleModel} <span>· {document.vehicleModel}</span></p>
                  <p className="doc-file" title={document.originalFileName}>{document.originalFileName}</p>
                  <div className="doc-meta"><span>v{document.version}</span><span>{formatFileSize(document.fileSize)}</span><span>{formatDate(document.uploadedAt)}</span></div>

                  <div className="pipeline-box">
                    <div className="pipeline-line">
                      <span className="pl-label"><Icon name="eye" size={14} /> Extraction</span>
                      <span className={`status-chip status-${status.toLowerCase()}`}>{statusText[status]}</span>
                    </div>
                    <div className="progress"><i style={{ width: `${document.progressPercentage || 0}%` }} className={status === "PROCESSING" ? "is-live" : ""} /></div>
                    <div className="pl-counts"><span>{document.totalPages || document.pageCount || 0} পৃষ্ঠা</span><span>{document.processedPages || 0} সম্পন্ন</span>{!!document.failedPages && <span className="bad">{document.failedPages} ব্যর্থ</span>}<span>{document.progressPercentage || 0}%</span></div>
                    {document.processingError && <p className="inline-error">{document.processingError}</p>}
                    <div className="pipeline-line second">
                      <span className="pl-label"><Icon name="database" size={14} /> AI Index</span>
                      <span className={`status-chip status-${indexStatus.toLowerCase()}`}>{statusText[indexStatus]}</span>
                    </div>
                    {(indexStatus === "READY" || indexStatus === "PARTIAL") && <div className="pl-counts"><span>{document.indexedChunkCount || 0} chunks</span><span>{document.indexMode === "HYBRID" ? "Semantic + keyword" : "Keyword search"}</span></div>}
                    {document.indexError && <p className="inline-error warn">{document.indexError}</p>}
                  </div>

                  <div className="doc-actions primary">
                    {status !== "COMPLETED" && status !== "FAILED"
                      ? <button className="primary-button" type="button" disabled={busy} onClick={() => void action(document, "process", "Text extraction শুরু হয়েছে। শেষ হলে AI index স্বয়ংক্রিয়ভাবে তৈরি হবে।")}><Icon name="bolt" size={15} /> {status === "PROCESSING" ? "Process হচ্ছে…" : "Process করুন"}</button>
                      : <button className="primary-button" type="button" disabled={busy || !document.processedPages} onClick={() => void action(document, "reindex", "Knowledge indexing শুরু হয়েছে।")}><Icon name="refresh" size={15} /> {indexStatus === "INDEXING" ? "Index হচ্ছে…" : indexStatus === "EMPTY" ? "Index তৈরি" : "Re-index"}</button>}
                    {status === "FAILED" && <button className="secondary-button" type="button" disabled={busy} onClick={() => void action(document, "reprocess", "ব্যর্থ পৃষ্ঠাগুলো আবার process হচ্ছে।")}><Icon name="refresh" size={15} /> ব্যর্থ পৃষ্ঠা</button>}
                  </div>
                  <div className="doc-actions">
                    <button className="tool-button" type="button" onClick={() => setPreview(document)}><Icon name="eye" size={15} /> PDF</button>
                    <button className="tool-button" type="button" onClick={() => togglePages(document)}><Icon name="layers" size={15} /> Text</button>
                    <button className="tool-button" type="button" onClick={() => openEdit(document)}><Icon name="edit" size={15} /> Edit</button>
                    <button className="tool-button danger" type="button" disabled={busy} onClick={() => void deleteDocument(document)} aria-label="মুছুন"><Icon name="trash" size={15} /></button>
                  </div>

                  {pagePreviewId === document._id && (
                    <div className="extracted" aria-live="polite">
                      <div className="extracted-head"><strong>Extracted text</strong><span>{pages?.total || 0} পৃষ্ঠা</span></div>
                      {pages?.error && <p className="inline-error">{pages.error}</p>}
                      {pages?.loading && !pages.pages.length && <p className="muted">লোড হচ্ছে…</p>}
                      {!pages?.loading && pages?.pages.length === 0 && <p className="muted">এখনো extracted page নেই। Process শুরু করুন।</p>}
                      {pages?.pages.map((page) => (
                        <section className="extracted-page" key={page._id}>
                          <div className="extracted-page-head"><strong>পৃষ্ঠা {page.pageNumber}</strong><span className="mini-tag">{page.extractionMethod || page.processingStatus}</span>{page.ocrConfidence != null && <span className="mini-tag">OCR {page.ocrConfidence}%</span>}</div>
                          {page.errorMessage && <p className="inline-error">{page.errorMessage}</p>}
                          <pre>{page.extractedText || (page.processingStatus === "COMPLETED" ? "(এই পৃষ্ঠায় কোনো লেখা পাওয়া যায়নি)" : "Text এখনো পাওয়া যায়নি।")}</pre>
                        </section>
                      ))}
                      {(pages?.pagesTotal || 0) > 1 && (
                        <div className="pager">
                          <button className="tool-button" type="button" disabled={pages!.page <= 1 || pages!.loading} onClick={() => void loadPageResult(document._id, pages!.page - 1)}>← আগের</button>
                          <span>{pages!.page} / {pages!.pagesTotal}</span>
                          <button className="tool-button" type="button" disabled={pages!.page >= pages!.pagesTotal || pages!.loading} onClick={() => void loadPageResult(document._id, pages!.page + 1)}>পরের →</button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

      {uploadOpen && (
        <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !uploading) setUploadOpen(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="upload-title">
            <div className="dialog-head"><div><h2 id="upload-title">নতুন ম্যানুয়াল যোগ করুন</h2><p>PDF সর্বোচ্চ 50 MB। ফাইলটি private storage-এ থাকবে।</p></div><button className="icon-button" type="button" onClick={() => !uploading && setUploadOpen(false)} aria-label="বন্ধ করুন"><Icon name="close" /></button></div>
            <form onSubmit={handleUpload}>
              {dialogError && <div className="state-message error-message" role="alert">{dialogError}</div>}
              <div className={`dropzone${dragging ? " is-dragging" : ""}${selectedFile ? " has-file" : ""}`} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop} onClick={() => fileInput.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInput.current?.click(); }}>
                <input ref={fileInput} type="file" accept=".pdf,application/pdf" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
                <span className="dropzone-icon"><Icon name={selectedFile ? "check" : "upload"} size={24} /></span>
                {selectedFile ? <><strong>{selectedFile.name}</strong><small>{formatFileSize(selectedFile.size)} · অন্য ফাইল বাছতে ক্লিক করুন</small></> : <><strong>PDF এখানে টেনে আনুন</strong><small>অথবা ক্লিক করে ফাইল নির্বাচন করুন</small></>}
              </div>
              <div className="form-grid">
                <label className="field"><span>গাড়ি *</span><select required value={uploadForm.vehicleId} onChange={(e) => setUploadForm({ ...uploadForm, vehicleId: e.target.value })}><option value="">গাড়ি নির্বাচন করুন</option>{vehicles.map((v) => <option key={v._id} value={v._id}>{v.name} — {v.model}</option>)}</select></label>
                <label className="field"><span>ম্যানুয়ালের ধরন *</span><select required value={uploadForm.documentType} onChange={(e) => setUploadForm({ ...uploadForm, documentType: e.target.value as DocumentType })}>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
                <label className="field wide"><span>শিরোনাম *</span><input required maxLength={180} value={uploadForm.title} onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })} placeholder="যেমন: Cobra-1 Operator's Manual" /></label>
                <label className="field"><span>Version</span><input maxLength={80} value={uploadForm.version} onChange={(e) => setUploadForm({ ...uploadForm, version: e.target.value })} /></label>
                <label className="field checkbox"><input type="checkbox" checked={autoProcess} onChange={(e) => setAutoProcess(e.target.checked)} /><span>আপলোডের পরই process ও index শুরু করুন</span></label>
                <label className="field wide"><span>বিবরণ</span><textarea rows={3} maxLength={2000} value={uploadForm.description} onChange={(e) => setUploadForm({ ...uploadForm, description: e.target.value })} /></label>
              </div>
              {uploading && <div className="upload-progress" role="status"><div><span>আপলোড হচ্ছে…</span><span>{progress}%</span></div><div className="progress"><i style={{ width: `${progress}%` }} className="is-live" /></div></div>}
              <div className="form-actions"><button className="secondary-button" type="button" disabled={uploading} onClick={() => setUploadOpen(false)}>বাতিল</button><button className="primary-button" type="submit" disabled={uploading || !selectedFile}>{uploading ? "আপলোড হচ্ছে…" : "আপলোড করুন"}</button></div>
            </form>
          </section>
        </div>
      )}

      {editing && (
        <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="edit-title">
            <div className="dialog-head"><div><h2 id="edit-title">Metadata সম্পাদনা</h2><p>PDF ফাইল অপরিবর্তিত থাকবে।</p></div><button className="icon-button" type="button" onClick={() => setEditing(null)} aria-label="বন্ধ করুন"><Icon name="close" /></button></div>
            <form onSubmit={saveMetadata}>
              {dialogError && <div className="state-message error-message" role="alert">{dialogError}</div>}
              <div className="form-grid">
                <label className="field"><span>গাড়ি</span><select value={editForm.vehicleId} onChange={(e) => setEditForm({ ...editForm, vehicleId: e.target.value })}>{vehicles.map((v) => <option key={v._id} value={v._id}>{v.name} — {v.model}</option>)}</select></label>
                <label className="field"><span>ম্যানুয়ালের ধরন</span><select value={editForm.documentType} onChange={(e) => setEditForm({ ...editForm, documentType: e.target.value as DocumentType })}>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
                <label className="field wide"><span>শিরোনাম</span><input required maxLength={180} value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></label>
                <label className="field"><span>Version</span><input maxLength={80} value={editForm.version} onChange={(e) => setEditForm({ ...editForm, version: e.target.value })} /></label>
                <label className="field wide"><span>বিবরণ</span><textarea rows={3} maxLength={2000} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></label>
              </div>
              <div className="form-actions"><button className="secondary-button" type="button" onClick={() => setEditing(null)}>বাতিল</button><button className="primary-button" type="submit">সংরক্ষণ</button></div>
            </form>
          </section>
        </div>
      )}

      {preview && (
        <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setPreview(null); }}>
          <section className="dialog preview" role="dialog" aria-modal="true" aria-labelledby="preview-title">
            <div className="dialog-head"><div><h2 id="preview-title">{preview.title}</h2><p>{preview.originalFileName} · {formatFileSize(preview.fileSize)}{preview.pageCount ? ` · ${preview.pageCount} পৃষ্ঠা` : ""}</p></div>
              <a className="icon-button" href={`/api/documents/${preview._id}/file`} target="_blank" rel="noreferrer" aria-label="নতুন ট্যাবে খুলুন"><Icon name="external" /></a>
              <button className="icon-button" type="button" onClick={() => setPreview(null)} aria-label="বন্ধ করুন"><Icon name="close" /></button></div>
            <iframe title={`${preview.title} PDF`} src={`/api/documents/${preview._id}/file`} />
          </section>
        </div>
      )}
    </div>
  );
}
