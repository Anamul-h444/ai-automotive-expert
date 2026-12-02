"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";

type Mode = "password" | "open" | "locked" | "";

export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<Mode>("");
  const [registration, setRegistration] = useState("open");
  const [adminOnly, setAdminOnly] = useState(false);
  const rawNext = params.get("next") || "";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" }).then((r) => r.json()).then((p: { data?: { mode: Mode; admin: boolean; user: unknown; policy: { registration: string } } }) => {
      setMode(p.data?.mode || "password");
      setRegistration(p.data?.policy.registration || "open");
      if (p.data?.user && (!next.startsWith("/admin") || p.data.admin)) router.replace(next || "/");
    }).catch(() => setMode("password"));
  }, [next, router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(adminOnly ? { password } : { email, password }) });
      const payload = await response.json().catch(() => null) as { success?: boolean; message?: string; data?: { role: string } } | null;
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "লগইন করা যায়নি।");
      router.replace(next || (payload.data?.role === "admin" ? "/admin" : "/"));
      router.refresh();
    } catch (err) { setError((err as Error).message); }
    finally { setLoading(false); }
  }

  return (
    <main className="login-shell">
      <div className="login-glow" aria-hidden="true" />
      <form className="login-card" onSubmit={submit}>
        <Link className="brand" href="/"><span className="brand-mark"><Icon name="wrench" size={18} strokeWidth={2.2} /></span><span>Automotive<span className="brand-light">Expert</span></span></Link>
        <div className="login-icon"><Icon name={adminOnly ? "shield" : "lock"} size={24} /></div>
        <h1>{adminOnly ? "Admin পাসওয়ার্ড" : "লগইন করুন"}</h1>
        <p>{adminOnly ? "সার্ভারের ADMIN_PASSWORD দিয়ে Admin Workspace-এ প্রবেশ করুন।" : "আপনার অ্যাকাউন্টে প্রবেশ করে কথোপকথন সব ডিভাইসে সংরক্ষণ করুন।"}</p>
        {error && <div className="state-message error-message" role="alert">{error}</div>}
        {!adminOnly && (
          <label className="field">
            <span>ইমেইল</span>
            <input type="email" autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
          </label>
        )}
        <label className="field">
          <span>পাসওয়ার্ড</span>
          <input type="password" autoFocus={adminOnly} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required />
        </label>
        <button className="primary-button login-submit" type="submit" disabled={loading || !password || (!adminOnly && !email)}>{loading ? "যাচাই হচ্ছে…" : "লগইন"} <Icon name="send" size={16} /></button>
        {!adminOnly && registration !== "closed" && <p className="login-alt">অ্যাকাউন্ট নেই? <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}>নতুন অ্যাকাউন্ট খুলুন</Link></p>}
        {mode === "password" && <button type="button" className="login-switch" onClick={() => { setAdminOnly((v) => !v); setError(""); }}>{adminOnly ? "← ইমেইল দিয়ে লগইন" : "Admin পাসওয়ার্ড দিয়ে লগইন"}</button>}
        {mode === "open" && next.startsWith("/admin") && <p className="login-alt">Local development: ADMIN_PASSWORD সেট না থাকায় <Link href={next}>Admin Panel সরাসরি খুলুন</Link>।</p>}
        <Link className="login-back" href="/">← পাবলিক চ্যাটে ফিরুন</Link>
      </form>
    </main>
  );
}
