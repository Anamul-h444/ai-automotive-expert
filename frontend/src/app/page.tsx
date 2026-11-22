"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

const exampleQuestions = [
  "LAV Cobra-1-এর Engine Model কী?",
  "LAV Cobra-2-এর Suspension System সম্পর্কে বলো।",
  "Brake System-এর Maintenance Procedure কী?",
  "Wheel Bearing-এর Torque Specification কত?",
];

export default function HomePage() {
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState("");

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim()) return;
    setNotice("AI Chat Service এখনো প্রস্তুত হচ্ছে। আপনার প্রশ্নটি পাঠানো বা সংরক্ষণ করা হয়নি।");
  }

  return (
    <main className="public-shell">
      <header className="public-nav">
        <Link className="brand" href="/" aria-label="AI Automotive Expert হোম"><span className="brand-mark">A</span><span>Automotive<span className="brand-light">Expert</span></span></Link>
        <nav className="public-links" aria-label="প্রধান নেভিগেশন">
          <a href="#how-it-works">যেভাবে কাজ করে</a>
          <a href="#recent-conversations">কথোপকথন</a>
          <Link className="nav-admin-link" href="/admin">Admin Panel <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>
      <section className="public-hero" id="how-it-works">
        <div className="hero-copy-block">
          <div className="public-kicker"><span className="kicker-dot" /> VEHICLE KNOWLEDGE, MADE CLEAR</div>
          <h1>আপনার গাড়ি সম্পর্কে<br /><span>নির্ভরযোগ্য উত্তর</span> খুঁজুন</h1>
          <p className="public-intro">গাড়ির সমস্যা, যন্ত্রাংশ বা রক্ষণাবেক্ষণ নিয়ে স্বাভাবিক ভাষায় প্রশ্ন করুন। AI Automotive Expert তৈরি হচ্ছে গাড়ির ম্যানুয়ালভিত্তিক তথ্য সহজে খুঁজে পেতে সাহায্য করার জন্য।</p>
          <div className="hero-note"><span className="note-icon" aria-hidden="true">✦</span><span>গাড়ি নির্বাচন বাধ্যতামূলক নয় — প্রশ্নেই মডেলের নাম লিখুন।</span></div>
          <a className="text-link" href="#example-questions">উদাহরণ প্রশ্ন দেখুন <span aria-hidden="true">↓</span></a>
        </div>
        <div className="chat-composer">
          <div className="composer-topline"><span className="assistant-avatar">A</span><div><strong>Automotive Assistant</strong><small>ম্যানুয়ালভিত্তিক সহায়তার জন্য প্রস্তুত হচ্ছে</small></div><span className="beta-pill">PREVIEW</span></div>
          <form onSubmit={submitQuestion}>
            <label className="sr-only" htmlFor="automotive-question">আপনার গাড়ি সম্পর্কে প্রশ্ন লিখুন</label>
            <textarea id="automotive-question" value={question} onChange={(event) => { setQuestion(event.target.value); setNotice(""); }} placeholder="আপনার গাড়ি সম্পর্কে কী জানতে চান?" rows={4} maxLength={1200} />
            <div className="composer-footer"><span>সেরা ফলের জন্য মডেল ও সমস্যার বিবরণ দিন</span><button className="send-button" type="submit" disabled={!question.trim()}>প্রশ্ন পাঠান <span aria-hidden="true">↗</span></button></div>
          </form>
          {notice && <p className="chat-notice" role="status"><span aria-hidden="true">ⓘ</span>{notice}</p>}
          <div className="composer-disclaimer">AI উত্তর ও কথোপকথন সংরক্ষণ এখনো চালু হয়নি।</div>
        </div>
      </section>
      <section className="examples-section" id="example-questions">
        <div className="section-heading"><div><span className="section-eyebrow">GET STARTED</span><h2>একটি প্রশ্ন দিয়ে শুরু করুন</h2></div><span className="section-aside">নমুনা প্রশ্ন</span></div>
        <div className="example-grid">{exampleQuestions.map((example, index) => <button className="example-card" key={example} type="button" onClick={() => { setQuestion(example); setNotice(""); document.getElementById("automotive-question")?.focus(); }}><span className="example-index">0{index + 1}</span><span>{example}</span><span className="example-arrow" aria-hidden="true">↗</span></button>)}</div>
      </section>
      <section className="recent-section" id="recent-conversations">
        <div className="section-heading"><div><span className="section-eyebrow">YOUR SPACE</span><h2>সাম্প্রতিক কথোপকথন</h2></div><span className="section-aside">RECENT</span></div>
        <div className="recent-empty"><span className="recent-empty-icon" aria-hidden="true">◷</span><div><strong>এখনো কোনো কথোপকথন নেই</strong><p>চ্যাট সেবা ও কথোপকথন সংরক্ষণ চালু হলে আপনার সাম্প্রতিক প্রশ্ন এখানে দেখা যাবে।</p></div><span className="coming-soon-pill">শিগগিরই</span></div>
      </section>
      <footer className="public-footer"><Link className="brand footer-brand" href="/"><span className="brand-mark">A</span><span>Automotive<span className="brand-light">Expert</span></span></Link><span>গাড়ি-সংক্রান্ত জ্ঞানকে আরও সহজলভ্য করার পথে।</span><span>© 2026 AI Automotive Expert</span></footer>
    </main>
  );
}
