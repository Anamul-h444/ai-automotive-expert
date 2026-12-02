"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Icon from "@/components/ui/Icon";
import { api, jsonInit } from "@/lib/client/api";

type Vehicle = {
  _id: string; name: string; manufacturer: string; model: string; variant: string; year: number; description: string;
  manualCount?: number; indexedManualCount?: number; chunkCount?: number;
};
type VehicleForm = { name: string; manufacturer: string; model: string; variant: string; year: number; description: string };
const blankForm: VehicleForm = { name: "", manufacturer: "", model: "", variant: "", year: new Date().getFullYear(), description: "" };

export default function VehicleManagement() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<VehicleForm>(blankForm);

  const loadVehicles = useCallback(async () => {
    setLoading(true);
    try { setVehicles(await api<Vehicle[]>("/api/vehicles")); setError(""); }
    catch (err) { setError((err as Error).message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadVehicles(); }, [loadVehicles]);

  useEffect(() => {
    if (!formOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFormOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [formOpen]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term ? vehicles.filter((v) => [v.name, v.manufacturer, v.model, v.variant, String(v.year)].some((value) => (value || "").toLocaleLowerCase().includes(term))) : vehicles;
  }, [search, vehicles]);

  function openCreate() { setEditing(null); setForm(blankForm); setFormError(""); setNotice(""); setFormOpen(true); }
  function openEdit(vehicle: Vehicle) {
    setEditing(vehicle); setFormError(""); setNotice("");
    setForm({ name: vehicle.name, manufacturer: vehicle.manufacturer, model: vehicle.model, variant: vehicle.variant || "", year: vehicle.year, description: vehicle.description || "" });
    setFormOpen(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setFormError("");
    try {
      await api(`/api/vehicles${editing ? `/${editing._id}` : ""}`, jsonInit(editing ? "PUT" : "POST", form));
      setFormOpen(false);
      setNotice(editing ? "গাড়ির তথ্য আপডেট হয়েছে।" : "নতুন গাড়ি যোগ হয়েছে।");
      setEditing(null);
      await loadVehicles();
    } catch (err) { setFormError((err as Error).message); }
    finally { setSaving(false); }
  }

  async function handleDelete(vehicle: Vehicle) {
    if (!window.confirm(`“${vehicle.name}” গাড়িটি মুছে ফেলতে চান? এই কাজটি ফেরানো যাবে না।`)) return;
    setError(""); setNotice("");
    try { await api(`/api/vehicles/${vehicle._id}`, { method: "DELETE" }); setNotice("গাড়িটি মুছে ফেলা হয়েছে।"); await loadVehicles(); }
    catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div><span className="section-eyebrow">VEHICLE LIBRARY</span><h1>Vehicle <span className="grad">Management</span></h1><p>প্রতিটি গাড়ির ম্যানুয়াল আলাদা থাকে — AI কখনো এক গাড়ির তথ্য অন্য গাড়ির উত্তরে মেশায় না।</p></div>
        <button className="primary-button" type="button" onClick={openCreate}><Icon name="plus" size={16} /> নতুন গাড়ি</button>
      </div>
      {notice && <div className="state-message success-message" role="status">{notice}</div>}
      {error && <div className="state-message error-message" role="alert">{error}<button type="button" onClick={() => void loadVehicles()}>আবার চেষ্টা করুন</button></div>}

      <div className="toolbar">
        <label className="search-input"><Icon name="search" size={18} /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="নাম, নির্মাতা, মডেল বা সাল খুঁজুন" aria-label="গাড়ি খুঁজুন" /></label>
        <span className="count-pill">{loading ? "…" : `${vehicles.length}টি গাড়ি`}</span>
        <button className="secondary-button" type="button" onClick={() => void loadVehicles()} disabled={loading}><Icon name="refresh" size={15} /> রিফ্রেশ</button>
      </div>

      {loading ? <div className="card-grid">{[0, 1, 2].map((i) => <div className="vehicle-card skeleton" key={i} />)}</div>
        : filtered.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon"><Icon name={search ? "search" : "car"} size={28} /></span>
            <strong>{search ? "এই অনুসন্ধানে কোনো গাড়ি নেই" : "এখনো কোনো গাড়ি যোগ করা হয়নি"}</strong>
            <span>{search ? "অন্য নাম বা মডেল দিয়ে খুঁজে দেখুন।" : "প্রথম গাড়িটি যোগ করে লাইব্রেরি শুরু করুন।"}</span>
            {!search && <button className="primary-button" type="button" onClick={openCreate}><Icon name="plus" size={16} /> নতুন গাড়ি</button>}
          </div>
        ) : (
          <div className="card-grid">
            {filtered.map((vehicle) => (
              <article className="vehicle-card" key={vehicle._id}>
                <div className="vehicle-card-top">
                  <span className="vehicle-icon"><Icon name="car" size={22} /></span>
                  <span className="year-pill">{vehicle.year}</span>
                </div>
                <h3>{vehicle.name}</h3>
                <p className="vehicle-subtitle">{vehicle.manufacturer} · {vehicle.model}{vehicle.variant ? ` · ${vehicle.variant}` : ""}</p>
                {vehicle.description && <p className="vehicle-description">{vehicle.description}</p>}
                <div className="vehicle-stats">
                  <span><strong>{vehicle.manualCount || 0}</strong> ম্যানুয়াল</span>
                  <span><strong>{vehicle.indexedManualCount || 0}</strong> AI-ready</span>
                  <span><strong>{vehicle.chunkCount || 0}</strong> chunks</span>
                </div>
                <div className="card-actions">
                  <button className="secondary-button" type="button" onClick={() => openEdit(vehicle)}><Icon name="edit" size={15} /> সম্পাদনা</button>
                  <button className="tool-button danger" type="button" onClick={() => void handleDelete(vehicle)} disabled={(vehicle.manualCount || 0) > 0} title={(vehicle.manualCount || 0) > 0 ? "আগে এই গাড়ির ম্যানুয়ালগুলো মুছুন" : "মুছুন"}><Icon name="trash" size={15} /></button>
                </div>
              </article>
            ))}
          </div>
        )}

      {formOpen && (
        <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setFormOpen(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="vehicle-form-title">
            <div className="dialog-head"><div><h2 id="vehicle-form-title">{editing ? "গাড়ির তথ্য সম্পাদনা" : "নতুন গাড়ি যোগ করুন"}</h2><p>তারকা (*) দেওয়া তথ্য আবশ্যক। গাড়ির নাম/মডেল প্রশ্নে লিখলে AI নিজেই গাড়ি চিনে নেবে।</p></div><button className="icon-button" type="button" onClick={() => setFormOpen(false)} aria-label="বন্ধ করুন"><Icon name="close" /></button></div>
            <form onSubmit={handleSubmit}>
              {formError && <div className="state-message error-message" role="alert">{formError}</div>}
              <div className="form-grid">
                <label className="field"><span>গাড়ির নাম *</span><input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="যেমন: LAV Cobra-1" /></label>
                <label className="field"><span>নির্মাতা *</span><input required maxLength={80} value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} placeholder="যেমন: Otokar" /></label>
                <label className="field"><span>মডেল *</span><input required maxLength={80} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="যেমন: Cobra I" /></label>
                <label className="field"><span>ভ্যারিয়েন্ট</span><input maxLength={80} value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })} placeholder="যেমন: 4x4 APC" /></label>
                <label className="field"><span>সাল *</span><input required type="number" min="1886" max={new Date().getFullYear() + 1} step="1" value={form.year} onChange={(e) => setForm({ ...form, year: Number(e.target.value) })} /></label>
                <label className="field wide"><span>বিবরণ</span><textarea maxLength={2000} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="গাড়ি সম্পর্কে অতিরিক্ত তথ্য (ঐচ্ছিক)" /></label>
              </div>
              <div className="form-actions"><button className="secondary-button" type="button" onClick={() => setFormOpen(false)}>বাতিল</button><button className="primary-button" type="submit" disabled={saving}>{saving ? "সংরক্ষণ হচ্ছে…" : editing ? "পরিবর্তন সংরক্ষণ" : "গাড়ি যোগ করুন"}</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
