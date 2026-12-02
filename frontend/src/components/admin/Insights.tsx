"use client";

import { useCallback, useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";
import { api, bnNumber, jsonInit } from "@/lib/client/api";

type Row = { _id: string; vehicleName: string; question: string; answer: string; sourceCount: number; sources: { title: string; pageNumber: number }[]; status: string; error: string; feedback: "up" | "down" | null; feedbackComment: string; reviewed: boolean; latencyMs: number; createdAt: string; userId: { name: string; email: string } | null };
type Data = { daily: { _id: string; count: number }[]; totals: { total: number; up: number; down: number; noSource: number; errors: number; avgLatency: number; users: number }; byVehicle: { _id: string; count: number }[]; list: Row[] };
const views = [
  { id: "all", label: "সব প্রশ্ন", icon: "chat" },
  { id: "down", label: "👎 ভুল বলে চিহ্নিত", icon: "thumbDown" },
  { id: "nosource", label: "উৎস পাওয়া যায়নি", icon: "search" },
  { id: "errors", label: "ত্রুটি", icon: "alert" },
];

export default function Insights() {
  const [view, setView] = useState("all");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");

  const load = useCallback(async () => {
    try { setData(await api<Data>(`/api/admin/insights?view=${view}`)); setError(""); }
    catch (err) { setError((err as Error).message); }
  }, [view]);
  useEffect(() => { void load(); }, [load]);

  async function toggleReviewed(row: Row) {
    await api(`/api/admin/questions/${row._id}`, jsonInit("PATCH", { reviewed: !row.reviewed })).catch(() => null);
    void load();
  }

  const days = (() => {
    const map = new Map((data?.daily || []).map((d) => [d._id, d.count]));
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.now() - (13 - i) * 86_400_000);
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
      return { key, label: new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short" }).format(d), count: map.get(key) || 0 };
    });
  })();
  const max = Math.max(1, ...days.map((d) => d.count));
  const t = data?.totals;
  const satisfaction = t && t.up + t.down ? Math.round((t.up / (t.up + t.down)) * 100) : null;

  return (
    <div className="page-stack">
      <div className="page-heading"><div><span className="section-eyebrow">QUALITY & USAGE</span><h1>Insights <span className="grad">& Feedback</span></h1><p>কারা কী জিজ্ঞেস করছে, কোথায় ম্যানুয়ালে উত্তর নেই, আর কোন উত্তর ভুল বলে চিহ্নিত — এখান থেকে দেখে ম্যানুয়াল বা index উন্নত করুন।</p></div></div>
      {error && <div className="state-message error-message" role="alert">{error}</div>}
      <section className="stat-grid">
        {[
          { label: "মোট প্রশ্ন", value: t ? bnNumber(t.total) : "…", icon: "chat", hint: `${bnNumber(t?.users || 0)} জন নিবন্ধিত ব্যবহারকারী` },
          { label: "সন্তুষ্টি", value: satisfaction === null ? "—" : `${bnNumber(satisfaction)}%`, icon: "thumbUp", hint: `👍 ${bnNumber(t?.up || 0)} · 👎 ${bnNumber(t?.down || 0)}` },
          { label: "উৎস ছাড়া প্রশ্ন", value: t ? bnNumber(t.noSource) : "…", icon: "search", hint: "ম্যানুয়ালে মিল পাওয়া যায়নি" },
          { label: "গড় সময়", value: t ? `${bnNumber(Math.round((t.avgLatency || 0) / 100) / 10)}s` : "…", icon: "bolt", hint: `${bnNumber(t?.errors || 0)}টি ত্রুটি` },
        ].map((s) => (
          <article className="stat-card" key={s.label}><span className="stat-icon"><Icon name={s.icon} size={20} /></span><span className="stat-label">{s.label}</span><strong className="stat-value">{s.value}</strong><span className="stat-hint">{s.hint}</span></article>
        ))}
      </section>
      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-head"><h2>গত ১৪ দিনের প্রশ্ন</h2></div>
          <div className="bar-chart" role="img" aria-label="Daily questions">
            {days.map((d) => (
              <div className="bar" key={d.key} title={`${d.label}: ${d.count}`}>
                <span className="bar-value">{d.count || ""}</span>
                <i style={{ height: `${Math.max(3, (d.count / max) * 100)}%` }} className={d.count ? "" : "zero"} />
                <span className="bar-label">{d.label.split(" ")[0]}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>গাড়ি অনুযায়ী</h2></div>
          {data && !data.byVehicle.length && <div className="empty-inline">এখনো কোনো প্রশ্ন নেই।</div>}
          <div className="rank-list">
            {data?.byVehicle.map((v) => (
              <div key={v._id}><span><Icon name="car" size={14} /> {v._id}</span><div className="pipeline-bar"><i style={{ width: `${(v.count / Math.max(1, data.byVehicle[0].count)) * 100}%` }} /></div><strong>{bnNumber(v.count)}</strong></div>
            ))}
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="tabs">{views.map((v) => <button key={v.id} type="button" className={view === v.id ? "is-active" : ""} onClick={() => setView(v.id)}>{v.label}</button>)}</div>
        {data && data.list.length === 0 && <div className="empty-inline">এই তালিকায় কিছু নেই।</div>}
        <div className="question-list">
          {data?.list.map((row) => (
            <article className={`question-row${row.reviewed ? " is-reviewed" : ""}`} key={row._id}>
              <button type="button" className="question-main" onClick={() => setOpen(open === row._id ? "" : row._id)}>
                <span className={`q-flag ${row.feedback || row.status}`}>{row.feedback === "up" ? "👍" : row.feedback === "down" ? "👎" : row.status === "error" ? "!" : row.sourceCount === 0 ? "∅" : "?"}</span>
                <span className="q-text"><strong>{row.question}</strong><small>{row.vehicleName || "গাড়ি নির্ধারিত হয়নি"} · {row.userId?.name || "অতিথি"} · {new Intl.DateTimeFormat("bn-BD", { dateStyle: "medium", timeStyle: "short" }).format(new Date(row.createdAt))} · {row.sourceCount}টি উৎস</small></span>
                <Icon name={open === row._id ? "down" : "chevron"} size={16} />
              </button>
              {open === row._id && (
                <div className="question-detail">
                  {row.feedbackComment && <p className="q-comment">“{row.feedbackComment}”</p>}
                  {row.error && <p className="inline-error">{row.error}</p>}
                  <pre>{row.answer || "(উত্তর নেই)"}</pre>
                  {!!row.sources.length && <div className="q-sources">{row.sources.map((s, i) => <span key={i}>{s.title} · পৃ. {s.pageNumber}</span>)}</div>}
                  <button type="button" className="secondary-button" onClick={() => void toggleReviewed(row)}><Icon name="check" size={14} /> {row.reviewed ? "Review বাতিল" : "Review সম্পন্ন"}</button>
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
