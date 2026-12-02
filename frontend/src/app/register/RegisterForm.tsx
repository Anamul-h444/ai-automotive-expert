"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import Icon from "@/components/ui/Icon";

export default function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [form, setForm] = useState({ name: "", email: "", organization: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [loading, setLoading] = useState(false);
  const rawNext = params.get("next") || "";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const strength = Math.min(4, [/.{8,}/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(form.password)).length);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (form.password !== form.confirm) { setError("দুটি পাসওয়ার্ড মেলেনি।"); return; }
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: form.name, email: form.email, organization: form.organization, password: form.password }) });
      const payload = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: { pending?: boolean; role?: string } } | null;
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "অ্যাকাউন্ট খোলা যায়নি।");
      if (payload.data?.pending) { setDone(payload.message || "অনুমোদনের অপেক্ষায়।"); return; }
      router.replace(payload.data?.role === "admin" ? "/admin" : next);
      router.refresh();
    } catch (err) { setError((err as Error).message); }
    finally { setLoading(false); }
  }

  return (
    <main className="login-shell">
      <div className="login-glow" aria-hidden="true" />
      <form className="login-card wide" onSubmit={submit}>
        <Link className="brand" href="/"><span className="brand-mark"><Icon name="wrench" size={18} strokeWidth={2.2} /></span><span>Automotive<span className="brand-light">Expert</span></span></Link>
        <div className="login-icon"><Icon name="user" size={24} /></div>
        <h1>নতুন অ্যাকাউন্ট</h1>
        <p>ফ্রি অ্যাকাউন্টে বেশি প্রশ্ন করা যায় এবং কথোপকথন সব ডিভাইসে সংরক্ষিত থাকে।</p>
        {error && <div className="state-message error-message" role="alert">{error}</div>}
        {done ? (
          <div className="state-message success-message">{done}</div>
        ) : (
          <>
            <label className="field"><span>নাম *</span><input required minLength={2} maxLength={80} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="আপনার নাম" /></label>
            <label className="field"><span>ইমেইল *</span><input required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" /></label>
            <label className="field"><span>প্রতিষ্ঠান / ইউনিট</span><input maxLength={120} value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} placeholder="ঐচ্ছিক" /></label>
            <div className="form-grid">
              <label className="field"><span>পাসওয়ার্ড *</span><input required type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="কমপক্ষে ৮ অক্ষর" /></label>
              <label className="field"><span>আবার লিখুন *</span><input required type="password" minLength={8} autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></label>
            </div>
            {form.password && <div className={`strength s${strength}`}><i /><i /><i /><i /><span>{["দুর্বল", "দুর্বল", "মাঝারি", "ভালো", "শক্তিশালী"][strength]}</span></div>}
            <button className="primary-button login-submit" type="submit" disabled={loading}>{loading ? "তৈরি হচ্ছে…" : "অ্যাকাউন্ট খুলুন"} <Icon name="send" size={16} /></button>
          </>
        )}
        <p className="login-alt">আগেই অ্যাকাউন্ট আছে? <Link href={`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`}>লগইন করুন</Link></p>
        <Link className="login-back" href="/">← পাবলিক চ্যাটে ফিরুন</Link>
      </form>
    </main>
  );
}
