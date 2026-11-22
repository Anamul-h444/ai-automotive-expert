"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type Vehicle = {
  _id: string; name: string; manufacturer: string; model: string;
  variant: string; year: number; description: string; createdAt: string; updatedAt: string;
};
type VehicleForm = Omit<Vehicle, "_id" | "createdAt" | "updatedAt">;
const blankForm: VehicleForm = { name: "", manufacturer: "", model: "", variant: "", year: new Date().getFullYear(), description: "" };
const apiBase = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");

async function readResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: T } | null;
  if (!response.ok || !payload?.success) throw new Error(payload?.message || "অনুরোধটি সম্পন্ন করা যায়নি।");
  return payload.data as T;
}

export default function VehicleManagement() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<VehicleForm>(blankForm);

  const loadVehicles = useCallback(async () => {
    setLoading(true); setError("");
    try { setVehicles(await readResponse<Vehicle[]>(await fetch(`${apiBase}/api/vehicles`, { cache: "no-store" }))); }
    catch (err) { setError(err instanceof Error ? err.message : "গাড়ির তালিকা লোড করা যায়নি।"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadVehicles(); }, [loadVehicles]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term ? vehicles.filter((vehicle) => [vehicle.name, vehicle.manufacturer, vehicle.model, vehicle.variant, String(vehicle.year)].some((value) => value.toLocaleLowerCase().includes(term))) : vehicles;
  }, [search, vehicles]);

  function openCreate() { setEditing(null); setForm(blankForm); setNotice(""); setError(""); setFormOpen(true); }
  function openEdit(vehicle: Vehicle) {
    setEditing(vehicle);
    setForm({ name: vehicle.name, manufacturer: vehicle.manufacturer, model: vehicle.model, variant: vehicle.variant || "", year: vehicle.year, description: vehicle.description || "" });
    setNotice(""); setError(""); setFormOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${apiBase}/api/vehicles${editing ? `/${editing._id}` : ""}`, {
        method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
      });
      await readResponse<Vehicle>(response);
      setFormOpen(false); setEditing(null); setForm(blankForm);
      setNotice(editing ? "গাড়ির তথ্য আপডেট হয়েছে।" : "নতুন গাড়ি যোগ হয়েছে।");
      await loadVehicles();
    } catch (err) { setError(err instanceof Error ? err.message : "তথ্য সংরক্ষণ করা যায়নি।"); }
    finally { setSaving(false); }
  }

  async function handleDelete(vehicle: Vehicle) {
    if (!window.confirm(`“${vehicle.name}” গাড়িটি মুছে ফেলতে চান? এই কাজটি ফেরানো যাবে না।`)) return;
    setError(""); setNotice("");
    try {
      await readResponse<never>(await fetch(`${apiBase}/api/vehicles/${vehicle._id}`, { method: "DELETE" }));
      setNotice("গাড়িটি মুছে ফেলা হয়েছে।"); await loadVehicles();
    } catch (err) { setError(err instanceof Error ? err.message : "গাড়িটি মুছে ফেলা যায়নি।"); }
  }

  return (
    <section className="management admin-vehicle-management">
      <div className="management-heading"><div><span className="section-eyebrow">VEHICLE LIBRARY</span><h1>Vehicle <span>Management</span></h1><p>গাড়ির তথ্য যোগ করুন, খুঁজুন ও হালনাগাদ রাখুন।</p></div><button className="primary-button add-button" type="button" onClick={openCreate}><span aria-hidden="true">＋</span> নতুন গাড়ি যোগ করুন</button></div>
      {notice && <div className="state-message success-message" role="status">{notice}</div>}
      {error && <div className="state-message error-message" role="alert">{error}<button type="button" onClick={() => void loadVehicles()}>আবার চেষ্টা করুন</button></div>}
      {formOpen && <form className="vehicle-form" onSubmit={handleSubmit}>
        <div className="form-heading"><div><h2>{editing ? "গাড়ির তথ্য সম্পাদনা" : "নতুন গাড়ি যোগ করুন"}</h2><p>তারকা (*) দেওয়া তথ্য আবশ্যক।</p></div><button className="icon-button" type="button" onClick={() => setFormOpen(false)} aria-label="ফর্ম বন্ধ করুন">×</button></div>
        <div className="form-grid">
          <label>গাড়ির নাম *<input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="যেমন: Toyota Corolla" /></label>
          <label>নির্মাতা *<input required maxLength={80} value={form.manufacturer} onChange={(event) => setForm({ ...form, manufacturer: event.target.value })} placeholder="যেমন: Toyota" /></label>
          <label>মডেল *<input required maxLength={80} value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} placeholder="যেমন: Corolla" /></label>
          <label>ভ্যারিয়েন্ট<input maxLength={80} value={form.variant} onChange={(event) => setForm({ ...form, variant: event.target.value })} placeholder="যেমন: XLI" /></label>
          <label>সাল *<input required type="number" min="1886" max={new Date().getFullYear() + 1} step="1" value={form.year} onChange={(event) => setForm({ ...form, year: Number(event.target.value) })} /></label>
          <label className="description-field">বিবরণ<textarea maxLength={2000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="গাড়ি সম্পর্কে অতিরিক্ত তথ্য (ঐচ্ছিক)" /></label>
        </div>
        <div className="form-actions"><button className="secondary-button" type="button" onClick={() => setFormOpen(false)}>বাতিল</button><button className="primary-button" type="submit" disabled={saving}>{saving ? "সংরক্ষণ হচ্ছে…" : editing ? "পরিবর্তন সংরক্ষণ" : "গাড়ি যোগ করুন"}</button></div>
      </form>}
      <div className="list-toolbar"><div className="list-title"><h2>সংরক্ষিত গাড়ি</h2><span className="count-pill">{loading ? "…" : vehicles.length}</span></div><div className="list-tools"><label className="vehicle-search"><span aria-hidden="true">⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="নাম, নির্মাতা, মডেল বা সাল খুঁজুন" aria-label="গাড়ির তালিকা খুঁজুন" /></label><button className="secondary-button refresh-button" type="button" onClick={() => void loadVehicles()} disabled={loading}>↻ <span>রিফ্রেশ</span></button></div></div>
      {loading ? <div className="empty-state"><span className="spinner" />গাড়ির তালিকা লোড হচ্ছে…</div> : filtered.length === 0 ? <div className="empty-state"><span className="empty-icon">{search ? "⌕" : "▣"}</span><strong>{search ? "এই অনুসন্ধানে কোনো গাড়ি নেই" : "এখনো কোনো গাড়ি যোগ করা হয়নি"}</strong><span>{search ? "অন্য নাম বা মডেল দিয়ে খুঁজে দেখুন।" : "প্রথম গাড়িটি যোগ করে আপনার লাইব্রেরি শুরু করুন।"}</span>{!search && <button className="primary-button" type="button" onClick={openCreate}>নতুন গাড়ি যোগ করুন</button>}</div> :
        <div className="vehicle-grid">{filtered.map((vehicle) => <article className="vehicle-card" key={vehicle._id}><div className="vehicle-card-top"><span className="vehicle-icon" aria-hidden="true">A</span><span className="year-pill">{vehicle.year}</span></div><h3>{vehicle.name}</h3><p className="vehicle-subtitle">{vehicle.manufacturer} · {vehicle.model}{vehicle.variant ? ` · ${vehicle.variant}` : ""}</p>{vehicle.description && <p className="vehicle-description">{vehicle.description}</p>}<div className="card-actions"><button className="secondary-button" type="button" onClick={() => openEdit(vehicle)}>সম্পাদনা</button><button className="danger-button" type="button" onClick={() => void handleDelete(vehicle)}>মুছুন</button></div></article>)}</div>}
    </section>
  );
}
