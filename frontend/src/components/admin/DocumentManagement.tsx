"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

const apiBase = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");
const documentTypes = ["Owner's Manual", "Service Manual", "Maintenance Manual", "Parts Catalogue", "Technical Manual", "Troubleshooting Guide", "Wiring Diagram", "Other"] as const;
type DocumentType = typeof documentTypes[number];
type Vehicle = { _id: string; name: string; manufacturer: string; model: string; variant?: string; year: number };
type VehicleRef = Pick<Vehicle, "_id" | "name" | "manufacturer" | "model" | "year">;
type DocumentItem = {
  _id: string; vehicleId: VehicleRef | string | null; title: string; manufacturer: string; vehicleModel: string;
  documentType: DocumentType; version: string; description: string; originalFileName: string;
  mimeType: "application/pdf"; fileSize: number; pageCount?: number | null;
  processingStatus?: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  processingStartedAt?: string | null; processingCompletedAt?: string | null;
  totalPages?: number; processedPages?: number; failedPages?: number;
  progressPercentage?: number; processingError?: string;
  storageProvider: "local"; uploadedAt: string; updatedAt: string;
};
type DocumentPageItem = {
  _id: string; pageNumber: number; extractedText: string;
  extractionMethod?: "PDF_TEXT" | "OCR"; processingStatus: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  ocrConfidence?: number | null; errorMessage?: string;
};
type PageResult = { pages: DocumentPageItem[]; page: number; pagesTotal: number; total: number };
type DocumentForm = { title: string; vehicleId: string; documentType: DocumentType; version: string; description: string };
const blankForm: DocumentForm = { title: "", vehicleId: "", documentType: "Owner's Manual", version: "1.0", description: "" };

async function readResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: T } | null;
  if (!response.ok || !payload?.success) throw new Error(payload?.message || "অনুরোধটি সম্পন্ন করা যায়নি।");
  return payload.data as T;
}
function vehicleIdOf(document: DocumentItem) {
  return typeof document.vehicleId === "string" ? document.vehicleId : document.vehicleId?._id || "";
}
function formatFileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}
function uploadWithProgress(formData: FormData, onProgress: (value: number) => void) {
  return new Promise<DocumentItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase}/api/documents`);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onerror = () => reject(new Error("Upload server-এর সঙ্গে সংযোগ করা যায়নি।"));
    xhr.onload = () => {
      try {
        const payload = JSON.parse(xhr.responseText || "{}") as { success?: boolean; data?: DocumentItem; message?: string };
        if (xhr.status < 200 || xhr.status >= 300 || !payload.success) reject(new Error(payload.message || "PDF আপলোড করা যায়নি।"));
        else resolve(payload.data as DocumentItem);
      } catch { reject(new Error("Upload server-এর উত্তর পড়া যায়নি।")); }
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
  const [notice, setNotice] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadForm, setUploadForm] = useState<DocumentForm>(blankForm);
  const [editing, setEditing] = useState<DocumentItem | null>(null);
  const [editForm, setEditForm] = useState<DocumentForm>(blankForm);
  const [preview, setPreview] = useState<DocumentItem | null>(null);
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());
  const [pagePreviewId, setPagePreviewId] = useState("");
  const [pageResults, setPageResults] = useState<Record<string, PageResult & { loading?: boolean; error?: string }>>({});

  const loadVehicles = useCallback(async () => {
    try { setVehicles(await readResponse<Vehicle[]>(await fetch(`${apiBase}/api/vehicles`, { cache: "no-store" }))); }
    catch (err) { setError(err instanceof Error ? err.message : "গাড়ির তালিকা লোড করা যায়নি।"); }
  }, []);

  const loadDocuments = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (vehicleFilter) params.set("vehicleId", vehicleFilter);
      if (typeFilter) params.set("documentType", typeFilter);
      const payload = await readResponse<DocumentItem[] | { data: DocumentItem[] }>(await fetch(`${apiBase}/api/documents?${params.toString()}`, { cache: "no-store" }));
      setDocuments(Array.isArray(payload) ? payload : payload.data);
    } catch (err) { setError(err instanceof Error ? err.message : "Document তালিকা লোড করা যায়নি।"); }
    finally { if (!quiet) setLoading(false); }
  }, [search, vehicleFilter, typeFilter]);

  useEffect(() => { void loadVehicles(); }, [loadVehicles]);
  useEffect(() => { const timer = window.setTimeout(() => void loadDocuments(), 250); return () => window.clearTimeout(timer); }, [loadDocuments]);
  useEffect(() => {
    if (!documents.some((document) => document.processingStatus === "PROCESSING")) return;
    const timer = window.setInterval(() => void loadDocuments(true), 1800);
    return () => window.clearInterval(timer);
  }, [documents, loadDocuments]);

  const vehicleNames = useMemo(() => new Map(vehicles.map((vehicle) => [vehicle._id, vehicle.name])), [vehicles]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) { setError("একটি PDF ফাইল নির্বাচন করুন।"); return; }
    setUploading(true); setProgress(0); setError(""); setNotice("");
    const body = new FormData();
    body.append("file", selectedFile);
    Object.entries(uploadForm).forEach(([key, value]) => body.append(key, value));
    try {
      await uploadWithProgress(body, setProgress);
      setUploadOpen(false); setSelectedFile(null); setUploadForm(blankForm); setNotice("PDF document আপলোড হয়েছে।");
      await loadDocuments();
    } catch (err) { setError(err instanceof Error ? err.message : "PDF আপলোড করা যায়নি।"); }
    finally { setUploading(false); }
  }

  function openEdit(document: DocumentItem) {
    setEditing(document);
    setEditForm({ title: document.title, vehicleId: vehicleIdOf(document), documentType: document.documentType, version: document.version || "1.0", description: document.description || "" });
    setError(""); setNotice("");
  }

  async function saveMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setError(""); setNotice("");
    try {
      await readResponse<DocumentItem>(await fetch(`${apiBase}/api/documents/${editing._id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(editForm),
      }));
      setEditing(null); setNotice("Document metadata আপডেট হয়েছে।"); await loadDocuments();
    } catch (err) { setError(err instanceof Error ? err.message : "Metadata আপডেট করা যায়নি।"); }
  }

  async function deleteDocument(document: DocumentItem) {
    if (!window.confirm(`“${document.title}” এবং এর private PDF মুছে ফেলতে চান? এই কাজটি ফেরানো যাবে না।`)) return;
    setError(""); setNotice("");
    try {
      await readResponse<never>(await fetch(`${apiBase}/api/documents/${document._id}`, { method: "DELETE" }));
      setNotice("Document ও PDF মুছে ফেলা হয়েছে।"); await loadDocuments();
    } catch (err) { setError(err instanceof Error ? err.message : "Document মুছে ফেলা যায়নি।"); }
  }

  async function processDocument(document: DocumentItem, reprocess = false) {
    setError(""); setNotice("");
    setProcessingIds((current) => new Set(current).add(document._id));
    try {
      await readResponse<DocumentItem>(await fetch(`${apiBase}/api/documents/${document._id}/${reprocess ? "reprocess" : "process"}`, { method: "POST" }));
      setNotice(reprocess ? "ব্যর্থ page-গুলো আবার process হচ্ছে।" : "Document processing শুরু হয়েছে।");
      await loadDocuments(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Document process করা যায়নি।"); }
    finally { setProcessingIds((current) => { const next = new Set(current); next.delete(document._id); return next; }); }
  }

  async function loadPageResult(document: DocumentItem, page: number) {
    setPageResults((current) => ({ ...current, [document._id]: { ...(current[document._id] || { pages: [], page: 1, pagesTotal: 0, total: 0 }), loading: true, error: "" } }));
    try {
      const response = await fetch(`${apiBase}/api/documents/${document._id}/pages?page=${page}&limit=10`, { cache: "no-store" });
      const payload = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: DocumentPageItem[]; meta?: { total?: number; pages?: number; page?: number } } | null;
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Page text লোড করা যায়নি।");
      setPageResults((current) => ({
        ...current,
        [document._id]: {
          pages: payload.data || [],
          page: payload?.meta?.page || page,
          pagesTotal: payload?.meta?.pages || 0,
          total: payload?.meta?.total || 0,
          loading: false,
          error: "",
        },
      }));
    } catch (err) {
      setPageResults((current) => ({ ...current, [document._id]: { ...(current[document._id] || { pages: [], page: 1, pagesTotal: 0, total: 0 }), loading: false, error: err instanceof Error ? err.message : "Page text লোড করা যায়নি।" } }));
    }
  }

  function togglePagePreview(document: DocumentItem) {
    if (pagePreviewId === document._id) { setPagePreviewId(""); return; }
    setPagePreviewId(document._id);
    if (!pageResults[document._id]?.pages.length) void loadPageResult(document, 1);
  }

  return (
    <section className="document-page">
      <div className="management-heading document-heading"><div><span className="section-eyebrow">KNOWLEDGE LIBRARY</span><h1>Document <span>Management</span></h1><p>গাড়ির ম্যানুয়াল ও PDF নথি যোগ করুন এবং পরিচালনা করুন।</p></div><button className="primary-button add-button" type="button" onClick={() => { setUploadOpen(true); setError(""); setNotice(""); }}><span aria-hidden="true">＋</span> PDF আপলোড</button></div>
      {notice && <div className="state-message success-message" role="status">{notice}</div>}
      {error && !uploadOpen && !editing && !preview && <div className="state-message error-message" role="alert">{error}<button type="button" onClick={() => void loadDocuments()}>আবার চেষ্টা করুন</button></div>}

      <div className="document-filters">
        <label className="document-search"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="শিরোনাম, গাড়ি বা ফাইল খুঁজুন" aria-label="Document খুঁজুন" /></label>
        <label className="filter-select"><span className="sr-only">গাড়ি অনুযায়ী filter</span><select value={vehicleFilter} onChange={(event) => setVehicleFilter(event.target.value)}><option value="">সব গাড়ি</option>{vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.name}</option>)}</select></label>
        <label className="filter-select"><span className="sr-only">Document type অনুযায়ী filter</span><select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="">সব document type</option>{documentTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
      </div>

      <div className="document-list-heading"><h2>Document Library</h2><span className="count-pill">{loading ? "…" : documents.length}</span></div>
      {loading ? <div className="empty-state"><span className="spinner" />Document লোড হচ্ছে…</div> : documents.length === 0 ? <div className="empty-state"><span className="empty-icon">▤</span><strong>কোনো document পাওয়া যায়নি</strong><span>{search || vehicleFilter || typeFilter ? "Filter পরিবর্তন করে আবার চেষ্টা করুন।" : "প্রথম PDF manual যোগ করে library শুরু করুন।"}</span>{!search && !vehicleFilter && !typeFilter && <button className="primary-button" type="button" onClick={() => setUploadOpen(true)}>PDF আপলোড</button>}</div> :
        <div className="document-grid">{documents.map((document) => <article className="document-card" key={document._id}>
          <div className="document-card-top"><span className="pdf-badge">PDF</span><span className="document-type-badge">{document.documentType}</span></div>
          <h3>{document.title}</h3><p className="document-vehicle">{vehicleNames.get(vehicleIdOf(document)) || (typeof document.vehicleId === "object" && document.vehicleId ? document.vehicleId.name : document.vehicleModel)} · {document.vehicleModel}</p>
          <p className="document-file-name" title={document.originalFileName}>{document.originalFileName}</p>
          <div className="document-meta"><span>v{document.version}</span><span>{formatFileSize(document.fileSize)}</span><span>{formatDate(document.uploadedAt)}</span></div>
          {document.description && <p className="document-description">{document.description}</p>}
          <div className="processing-summary">
            <div className="processing-status-line"><strong>Processing</strong><span className={`processing-badge status-${(document.processingStatus || "PENDING").toLowerCase()}`}>{document.processingStatus || "PENDING"}</span></div>
            <progress max="100" value={document.progressPercentage || 0} aria-label={`${document.title} processing progress`} />
            <div className="processing-counts"><span>{document.totalPages || document.pageCount || 0} pages</span><span>{document.processedPages || 0} processed</span><span>{document.failedPages || 0} failed</span><span>{document.progressPercentage || 0}%</span></div>
            {document.processingError && <p className="processing-error">{document.processingError}</p>}
          </div>
          <div className="document-actions"><button className="secondary-button" type="button" onClick={() => setPreview(document)}>PDF</button><button className="secondary-button" type="button" onClick={() => openEdit(document)}>Edit</button><button className="secondary-button" type="button" onClick={() => togglePagePreview(document)}>Extracted text</button><button className="danger-button" type="button" onClick={() => void deleteDocument(document)}>Delete</button></div>
          <div className="document-process-actions"><button className="primary-button" type="button" disabled={document.processingStatus === "PROCESSING" || document.processingStatus === "COMPLETED" || processingIds.has(document._id)} onClick={() => void processDocument(document)}>{processingIds.has(document._id) || document.processingStatus === "PROCESSING" ? "Processing…" : "Process"}</button><button className="secondary-button" type="button" disabled={document.processingStatus === "PROCESSING" || processingIds.has(document._id) || document.processingStatus !== "FAILED"} onClick={() => void processDocument(document, true)}>Reprocess failed</button></div>
          {pagePreviewId === document._id && <div className="extracted-pages" aria-live="polite">
            <div className="extracted-pages-heading"><strong>Extracted Text Preview</strong><span>{pageResults[document._id]?.total || 0} pages</span></div>
            {pageResults[document._id]?.error && <div className="processing-error" role="alert">{pageResults[document._id].error}</div>}
            {pageResults[document._id]?.loading && <p className="page-loading">Page text লোড হচ্ছে…</p>}
            {!pageResults[document._id]?.loading && pageResults[document._id]?.pages.length === 0 && <p className="page-loading">এখনো extracted page নেই। Process শুরু করুন।</p>}
            {pageResults[document._id]?.pages.map((page) => <section className="extracted-page" key={page._id}>
              <div className="extracted-page-heading"><strong>Page {page.pageNumber}</strong><span>{page.extractionMethod || page.processingStatus}</span>{page.ocrConfidence !== null && page.ocrConfidence !== undefined && <span>OCR {page.ocrConfidence}%</span>}</div>
              {page.errorMessage && <p className="processing-error">{page.errorMessage}</p>}
              <pre>{page.extractedText || (page.processingStatus === "COMPLETED" ? "(No text found on this page.)" : "Text is not available yet.")}</pre>
            </section>)}
            {(pageResults[document._id]?.pagesTotal || 0) > 1 && <div className="page-pagination"><button type="button" className="secondary-button" disabled={pageResults[document._id].page <= 1 || pageResults[document._id].loading} onClick={() => void loadPageResult(document, pageResults[document._id].page - 1)}>Previous</button><span>Page {pageResults[document._id].page} of {pageResults[document._id].pagesTotal}</span><button type="button" className="secondary-button" disabled={pageResults[document._id].page >= pageResults[document._id].pagesTotal || pageResults[document._id].loading} onClick={() => void loadPageResult(document, pageResults[document._id].page + 1)}>Next</button></div>}
          </div>}
        </article>)}</div>}

      {uploadOpen && <div className="dialog-backdrop" role="presentation"><section className="document-dialog" role="dialog" aria-modal="true" aria-labelledby="upload-title"><div className="form-heading"><div><h2 id="upload-title">PDF document যোগ করুন</h2><p>PDF ফাইল সর্বোচ্চ 50 MB হতে পারবে।</p></div><button className="icon-button" type="button" onClick={() => !uploading && setUploadOpen(false)} aria-label="বন্ধ করুন">×</button></div>
        <form onSubmit={handleUpload}>{error && <div className="state-message error-message" role="alert">{error}</div>}<div className="document-form-grid">
          <label>গাড়ি নির্বাচন করুন *<select required value={uploadForm.vehicleId} onChange={(event) => setUploadForm({ ...uploadForm, vehicleId: event.target.value })}><option value="">গাড়ি নির্বাচন করুন</option>{vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.name} — {vehicle.model}</option>)}</select></label>
          <label>Document title *<input required maxLength={180} value={uploadForm.title} onChange={(event) => setUploadForm({ ...uploadForm, title: event.target.value })} placeholder="যেমন: Owner's Manual" /></label>
          <label>Document type *<select required value={uploadForm.documentType} onChange={(event) => setUploadForm({ ...uploadForm, documentType: event.target.value as DocumentType })}>{documentTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
          <label>Version<input maxLength={80} value={uploadForm.version} onChange={(event) => setUploadForm({ ...uploadForm, version: event.target.value })} /></label>
          <label className="document-description-field">বিবরণ<textarea rows={3} maxLength={2000} value={uploadForm.description} onChange={(event) => setUploadForm({ ...uploadForm, description: event.target.value })} /></label>
          <label className="file-picker">PDF file *<input required type="file" accept=".pdf,application/pdf" onChange={(event) => setSelectedFile(event.target.files?.[0] || null)} /></label>
        </div>{uploading && <div className="upload-progress" role="status"><div><span>Upload হচ্ছে…</span><span>{progress}%</span></div><progress max="100" value={progress} /></div>}
        <div className="form-actions"><button className="secondary-button" type="button" disabled={uploading} onClick={() => setUploadOpen(false)}>বাতিল</button><button className="primary-button" type="submit" disabled={uploading || vehicles.length === 0}>{uploading ? "আপলোড হচ্ছে…" : "PDF আপলোড করুন"}</button></div></form>
      </section></div>}

      {editing && <div className="dialog-backdrop" role="presentation"><section className="document-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-title"><div className="form-heading"><div><h2 id="edit-title">Document metadata সম্পাদনা</h2><p>PDF ফাইল অপরিবর্তিত থাকবে।</p></div><button className="icon-button" type="button" onClick={() => setEditing(null)} aria-label="বন্ধ করুন">×</button></div>
        <form onSubmit={saveMetadata}>{error && <div className="state-message error-message" role="alert">{error}</div>}<div className="document-form-grid">
          <label>গাড়ি<select value={editForm.vehicleId} onChange={(event) => setEditForm({ ...editForm, vehicleId: event.target.value })}>{vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.name} — {vehicle.model}</option>)}</select></label>
          <label>Document title<input required maxLength={180} value={editForm.title} onChange={(event) => setEditForm({ ...editForm, title: event.target.value })} /></label>
          <label>Document type<select value={editForm.documentType} onChange={(event) => setEditForm({ ...editForm, documentType: event.target.value as DocumentType })}>{documentTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
          <label>Version<input maxLength={80} value={editForm.version} onChange={(event) => setEditForm({ ...editForm, version: event.target.value })} /></label>
          <label className="document-description-field">বিবরণ<textarea rows={3} maxLength={2000} value={editForm.description} onChange={(event) => setEditForm({ ...editForm, description: event.target.value })} /></label>
        </div><div className="form-actions"><button className="secondary-button" type="button" onClick={() => setEditing(null)}>বাতিল</button><button className="primary-button" type="submit">পরিবর্তন সংরক্ষণ</button></div></form>
      </section></div>}

      {preview && <div className="dialog-backdrop preview-backdrop" role="presentation"><section className="preview-dialog" role="dialog" aria-modal="true" aria-labelledby="preview-title"><div className="preview-toolbar"><div><h2 id="preview-title">{preview.title}</h2><span>{preview.originalFileName}</span></div><button className="icon-button" type="button" onClick={() => setPreview(null)} aria-label="Preview বন্ধ করুন">×</button></div><iframe title={`${preview.title} PDF preview`} src={`${apiBase}/api/documents/${preview._id}/file`} /><div className="preview-footer"><span>PDF · {formatFileSize(preview.fileSize)}{preview.pageCount ? ` · ${preview.pageCount} পৃষ্ঠা` : ""}</span><a href={`${apiBase}/api/documents/${preview._id}/file`} target="_blank" rel="noreferrer">নতুন ট্যাবে খুলুন ↗</a></div></section></div>}
    </section>
  );
}


