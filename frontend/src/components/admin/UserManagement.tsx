"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "@/components/ui/Icon";
import { api, formatDate, jsonInit } from "@/lib/client/api";

type User = { _id: string; name: string; email: string; organization?: string; role: "reader" | "admin"; status: "active" | "pending" | "blocked"; dailyLimit: number | null; effectiveLimit: number | null; todayCount: number; lastLoginAt?: string | null; createdAt: string };
type Policy = { access: string; registration: string; guestDailyLimit: number; userDailyLimit: number };
const statusText = { active: "সক্রিয়", pending: "অনুমোদন বাকি", blocked: "বন্ধ" };

export default function UserManagement() {
  const [users, setUsers] = useState<User[]>([]);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/users?q=${encodeURIComponent(q)}`, { cache: "no-store" });
      const payload = await response.json() as { success: boolean; data: User[]; meta: { policy: Policy }; message?: string };
      if (response.status === 401) { window.location.href = "/login?next=/admin/users"; return; }
      if (!payload.success) throw new Error(payload.message);
      setUsers(payload.data); setPolicy(payload.meta.policy); setError("");
    } catch (err) { setError((err as Error).message || "লোড করা যায়নি।"); }
    finally { setLoading(false); }
  }, [q]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);

  async function update(user: User, change: Partial<Pick<User, "role" | "status" | "dailyLimit">>, message: string) {
    setBusy(user._id); setError(""); setNotice("");
    try { await api(`/api/admin/users/${user._id}`, jsonInit("PATCH", change)); setNotice(message); await load(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(""); }
  }
  async function remove(user: User) {
    if (!window.confirm(`“${user.name}” এবং তার সব কথোপকথন মুছে ফেলতে চান?`)) return;
    setBusy(user._id);
    try { await api(`/api/admin/users/${user._id}`, { method: "DELETE" }); setNotice("ব্যবহারকারী মুছে ফেলা হয়েছে।"); await load(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(""); }
  }
  function editLimit(user: User) {
    const value = window.prompt(`দৈনিক প্রশ্নের সীমা (খালি রাখলে ডিফল্ট ${policy?.userDailyLimit ?? ""}):`, user.dailyLimit === null ? "" : String(user.dailyLimit));
    if (value === null) return;
    void update(user, { dailyLimit: value.trim() === "" ? null : Number(value) }, "দৈনিক সীমা আপডেট হয়েছে।");
  }

  const counts = useMemo(() => ({ total: users.length, admins: users.filter((u) => u.role === "admin").length, pending: users.filter((u) => u.status === "pending").length, today: users.reduce((s, u) => s + u.todayCount, 0) }), [users]);

  return (
    <div className="page-stack">
      <div className="page-heading"><div><span className="section-eyebrow">ACCESS CONTROL</span><h1>User <span className="grad">Management</span></h1><p>Reader ও Admin অ্যাকাউন্ট, অনুমোদন এবং দৈনিক প্রশ্নের সীমা পরিচালনা করুন।</p></div></div>
      <div className="mini-stats">
        <div><strong>{counts.total}</strong><span>ব্যবহারকারী</span></div>
        <div><strong>{counts.admins}</strong><span>Admin</span></div>
        <div><strong>{counts.pending}</strong><span>অনুমোদন বাকি</span></div>
        <div><strong>{counts.today}</strong><span>আজকের প্রশ্ন</span></div>
      </div>
      {policy && (
        <div className="policy-strip">
          <span><Icon name="globe" size={15} /> চ্যাট: <strong>{policy.access === "login" ? "শুধু লগইন করা ব্যবহারকারী" : "সবার জন্য খোলা"}</strong></span>
          <span><Icon name="user" size={15} /> রেজিস্ট্রেশন: <strong>{policy.registration === "open" ? "খোলা" : policy.registration === "approval" ? "Admin অনুমোদন লাগে" : "বন্ধ"}</strong></span>
          <span><Icon name="chart" size={15} /> দৈনিক সীমা: অতিথি <strong>{policy.guestDailyLimit}</strong> · ব্যবহারকারী <strong>{policy.userDailyLimit}</strong></span>
          <small>পরিবর্তন করতে .env.local-এ PUBLIC_ACCESS, REGISTRATION, GUEST_DAILY_LIMIT, USER_DAILY_LIMIT দিন।</small>
        </div>
      )}
      {notice && <div className="state-message success-message" role="status">{notice}</div>}
      {error && <div className="state-message error-message" role="alert">{error}</div>}
      <div className="toolbar"><label className="search-input"><Icon name="search" size={18} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="নাম বা ইমেইল খুঁজুন" /></label></div>
      {loading ? <div className="skeleton tall" /> : users.length === 0 ? (
        <div className="empty-state"><span className="empty-icon"><Icon name="users" size={28} /></span><strong>এখনো কোনো ব্যবহারকারী নেই</strong><span>প্রথম যে অ্যাকাউন্ট খোলা হবে, সেটি স্বয়ংক্রিয়ভাবে Admin হবে।</span></div>
      ) : (
        <div className="table-card">
          <table className="data-table">
            <thead><tr><th>ব্যবহারকারী</th><th>Role</th><th>অবস্থা</th><th>আজ</th><th>শেষ লগইন</th><th aria-label="কাজ" /></tr></thead>
            <tbody>
              {users.map((user) => (
                <tr key={user._id} className={busy === user._id ? "is-busy" : ""}>
                  <td><div className="user-cell"><span className="user-avatar">{user.name.slice(0, 1).toUpperCase()}</span><div><strong>{user.name}</strong><small>{user.email}{user.organization ? ` · ${user.organization}` : ""}</small></div></div></td>
                  <td><span className={`role-chip role-${user.role}`}>{user.role === "admin" ? "Admin" : "Reader"}</span></td>
                  <td><span className={`status-chip status-${user.status === "active" ? "ready" : user.status === "pending" ? "partial" : "failed"}`}>{statusText[user.status]}</span></td>
                  <td><button type="button" className="limit-button" onClick={() => editLimit(user)} title="দৈনিক সীমা পরিবর্তন">{user.todayCount}/{user.effectiveLimit ?? "∞"}</button></td>
                  <td className="muted-cell">{user.lastLoginAt ? formatDate(user.lastLoginAt) : "—"}</td>
                  <td>
                    <div className="row-actions">
                      {user.status === "pending" && <button className="tool-button ok" type="button" onClick={() => void update(user, { status: "active" }, "অ্যাকাউন্ট অনুমোদিত হয়েছে।")}><Icon name="check" size={14} /> অনুমোদন</button>}
                      <button className="tool-button" type="button" onClick={() => void update(user, { role: user.role === "admin" ? "reader" : "admin" }, "Role পরিবর্তন হয়েছে।")}>{user.role === "admin" ? "Reader করুন" : "Admin করুন"}</button>
                      <button className="tool-button" type="button" onClick={() => void update(user, { status: user.status === "blocked" ? "active" : "blocked" }, user.status === "blocked" ? "অ্যাকাউন্ট চালু হয়েছে।" : "অ্যাকাউন্ট বন্ধ করা হয়েছে।")}>{user.status === "blocked" ? "চালু করুন" : "বন্ধ করুন"}</button>
                      <button className="tool-button danger" type="button" onClick={() => void remove(user)} aria-label="মুছুন"><Icon name="trash" size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
