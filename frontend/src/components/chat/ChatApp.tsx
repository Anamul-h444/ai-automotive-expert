"use client";

import Link from "next/link";
import { FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "@/components/ui/Icon";
import Markdown from "./Markdown";

type Vehicle = { _id: string; name: string; manufacturer: string; model: string; variant?: string; year: number; manualCount?: number; indexedManualCount?: number };
type Source = { id: string; documentId: string; title: string; originalFileName: string; documentType: string; version: string; vehicleModel: string; pageNumber: number; pdfPageUrl: string; excerpt: string; extractionMethod: string | null; ocrConfidence: number | null; matchedBy: string[] };
type VehicleRef = { _id: string; name: string; model: string; manufacturer: string; year: number };
type Message = {
  id: string; role: "user" | "assistant"; content: string; createdAt: number;
  sources?: Source[]; vehicle?: VehicleRef; status?: string; error?: string; errorCode?: string; pending?: boolean;
  clarify?: { message: string; vehicles: VehicleRef[]; question: string }; evidenceOnly?: boolean;
  serverId?: string; feedback?: "up" | "down" | null; retryable?: boolean;
};
type ConversationSummary = { id: string; title: string; vehicleId: string; updatedAt: number };
type LocalConversation = ConversationSummary & { messages: Message[] };
type Quota = { used: number; limit: number | null; remaining: number | null };
type SessionInfo = { user: { name: string; email?: string; role: string } | null; admin: boolean; policy: { access: "open" | "login"; registration: string }; quota: Quota | null };

const STORAGE_KEY = "aae.conversations.v1";
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const isServerId = (id: string) => /^[0-9a-f]{24}$/i.test(id);
const examples = [
  { icon: "wrench", title: "ইঞ্জিন স্পেসিফিকেশন", text: "LAV Cobra-1-এর Engine Model ও Engine Oil Capacity কত?" },
  { icon: "layers", title: "সাসপেনশন সিস্টেম", text: "LAV Cobra-2-এর Suspension System সম্পর্কে বলো।" },
  { icon: "shield", title: "ব্রেক রক্ষণাবেক্ষণ", text: "Brake System-এর Maintenance Procedure ধাপে ধাপে বলো।" },
  { icon: "bolt", title: "টর্ক ভ্যালু", text: "Wheel Bearing-এর Torque Specification কত?" },
];

function loadLocal(): LocalConversation[] {
  try { return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]") as LocalConversation[]; } catch { return []; }
}
function saveLocal(list: LocalConversation[]) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 40))); } catch { /* storage unavailable */ }
}
function relativeDay(ts: number) {
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  return days <= 0 ? "আজ" : days === 1 ? "গতকাল" : days < 7 ? "এই সপ্তাহে" : "আগে";
}
const bn = (n: number) => new Intl.NumberFormat("bn-BD").format(n);

export default function ChatApp() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleError, setVehicleError] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [localConversations, setLocalConversations] = useState<LocalConversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [vehicleMenu, setVehicleMenu] = useState(false);
  const [viewer, setViewer] = useState<Source | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const signedIn = Boolean(session?.user);
  const loginRequired = session?.policy.access === "login" && !signedIn;

  const loadServerConversations = useCallback(async () => {
    const r = await fetch("/api/conversations", { cache: "no-store" });
    const p = await r.json().catch(() => null) as { success?: boolean; data?: { _id: string; title: string; vehicleId: string; updatedAt: string }[] } | null;
    if (p?.success) setConversations((p.data || []).map((c) => ({ id: c._id, title: c.title, vehicleId: c.vehicleId, updatedAt: new Date(c.updatedAt).getTime() })));
  }, []);

  const loadSession = useCallback(async () => {
    const r = await fetch("/api/auth/session", { cache: "no-store" }).catch(() => null);
    const p = await r?.json().catch(() => null) as { data?: SessionInfo } | null;
    const info = p?.data || { user: null, admin: false, policy: { access: "open" as const, registration: "open" }, quota: null };
    setSession(info);
    return info;
  }, []);

  useEffect(() => {
    void loadSession().then((info) => {
      if (info.user && info.user.email) void loadServerConversations();
      else { const local = loadLocal(); setLocalConversations(local); setConversations(local); }
    });
    fetch("/api/vehicles", { cache: "no-store" }).then(async (r) => {
      const payload = await r.json().catch(() => null) as { success?: boolean; data?: Vehicle[]; message?: string } | null;
      if (!r.ok || !payload?.success) throw new Error(payload?.message || "গাড়ির তালিকা লোড করা যায়নি।");
      setVehicles(payload.data || []);
    }).catch((error: Error) => setVehicleError(error.message));
  }, [loadSession, loadServerConversations]);

  const serverHistory = Boolean(session?.user?.email);

  // Guests: keep history in this browser.
  useEffect(() => {
    if (serverHistory || !session || !activeId || !messages.length || messages.some((m) => m.pending)) return;
    setLocalConversations((current) => {
      const title = messages.find((m) => m.role === "user")?.content.slice(0, 70) || "নতুন কথোপকথন";
      const next = [{ id: activeId, title, vehicleId, messages, updatedAt: Date.now() }, ...current.filter((c) => c.id !== activeId)];
      saveLocal(next);
      setConversations(next);
      return next;
    });
  }, [messages, activeId, vehicleId, serverHistory, session]);

  useEffect(() => {
    const el = threadRef.current;
    if (el && stickToBottom.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }, [input]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") { setViewer(null); setVehicleMenu(false); setSidebarOpen(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const selectedVehicle = useMemo(() => vehicles.find((v) => v._id === vehicleId), [vehicles, vehicleId]);
  const patch = useCallback((id: string, update: Partial<Message> | ((m: Message) => Partial<Message>)) => {
    setMessages((current) => current.map((m) => (m.id === id ? { ...m, ...(typeof update === "function" ? update(m) : update) } : m)));
  }, []);

  async function runAnswer(assistantId: string, question: string, history: { role: string; content: string }[], forcedVehicleId?: string) {
    setBusy(true);
    stickToBottom.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    patch(assistantId, { pending: true, content: "", error: undefined, errorCode: undefined, clarify: undefined, sources: undefined, retryable: undefined, evidenceOnly: undefined, feedback: undefined, status: "প্রশ্ন বিশ্লেষণ হচ্ছে…" });
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ question, vehicleId: forcedVehicleId ?? vehicleId, history, conversationId: serverHistory && isServerId(activeId) ? activeId : undefined }),
      });
      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null) as { message?: string; code?: string } | null;
        patch(assistantId, { error: payload?.message || "উত্তর পাওয়া যায়নি।", errorCode: payload?.code });
        if (payload?.code === "QUOTA_EXCEEDED") void loadSession();
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as { type: string; [k: string]: unknown };
          if (event.type === "meta") {
            patch(assistantId, { serverId: event.messageId as string });
            const quota = event.quota as Quota;
            setSession((s) => (s ? { ...s, quota: { ...quota } } : s));
          } else if (event.type === "status") patch(assistantId, { status: event.message as string });
          else if (event.type === "vehicle") {
            const detected = event.vehicle as VehicleRef;
            patch(assistantId, { vehicle: detected });
            setVehicleId((current) => current || detected._id); // keep follow-up questions on the same vehicle
          } else if (event.type === "sources") patch(assistantId, { sources: event.sources as Source[] });
          else if (event.type === "delta") patch(assistantId, (m) => ({ content: m.content + (event.text as string), status: undefined }));
          else if (event.type === "clarify") patch(assistantId, { clarify: { message: event.message as string, vehicles: event.vehicles as VehicleRef[], question }, status: undefined });
          else if (event.type === "error") patch(assistantId, { error: event.message as string, status: undefined });
          else if (event.type === "done") patch(assistantId, { evidenceOnly: Boolean(event.evidenceOnly), retryable: Boolean(event.retryable), status: undefined });
          else if (event.type === "saved") {
            const id = event.conversationId as string;
            setActiveId(id);
            void loadServerConversations();
          }
        }
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") patch(assistantId, { error: (error as Error).message || "উত্তর তৈরি করা যায়নি।" });
      else patch(assistantId, (m) => ({ content: m.content || "উত্তর তৈরি থামানো হয়েছে।" }));
    } finally {
      patch(assistantId, { pending: false, status: undefined });
      setBusy(false);
      abortRef.current = null;
    }
  }

  function ask(text: string) {
    const question = text.trim();
    if (!question || busy || loginRequired) return;
    if (!activeId) setActiveId(uid());
    const history = messages.filter((m) => !m.pending && !m.error && !m.clarify && m.content).map((m) => ({ role: m.role, content: m.content }));
    const userMessage: Message = { id: uid(), role: "user", content: question, createdAt: Date.now() };
    const assistant: Message = { id: uid(), role: "assistant", content: "", createdAt: Date.now(), pending: true };
    setMessages((current) => [...current, userMessage, assistant]);
    setInput("");
    void runAnswer(assistant.id, question, history);
  }

  function chooseVehicle(message: Message, vehicle: VehicleRef) {
    setVehicleId(vehicle._id);
    const index = messages.findIndex((m) => m.id === message.id);
    const history = messages.slice(0, Math.max(0, index - 1)).filter((m) => !m.error && !m.clarify && m.content).map((m) => ({ role: m.role, content: m.content }));
    void runAnswer(message.id, message.clarify?.question || "", history, vehicle._id);
  }

  function retry(message: Message) {
    if (busy) return;
    const index = messages.findIndex((m) => m.id === message.id);
    const question = index > 0 && messages[index - 1].role === "user" ? messages[index - 1].content : message.clarify?.question;
    if (!question) return;
    const history = messages.slice(0, Math.max(0, index - 1)).filter((m) => !m.error && !m.clarify && m.content && !m.retryable).map((m) => ({ role: m.role, content: m.content }));
    void runAnswer(message.id, question, history);
  }

  async function rate(message: Message, rating: "up" | "down") {
    if (!message.serverId) return;
    const next = message.feedback === rating ? null : rating;
    patch(message.id, { feedback: next });
    await fetch("/api/chat/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId: message.serverId, rating: next }) }).catch(() => {});
  }

  function submit(event: FormEvent) { event.preventDefault(); ask(input); }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); ask(input); }
  }
  function newChat() {
    abortRef.current?.abort();
    setMessages([]); setActiveId(""); setInput(""); setSidebarOpen(false);
    inputRef.current?.focus();
  }
  async function openConversation(conversation: ConversationSummary) {
    abortRef.current?.abort();
    setSidebarOpen(false);
    if (!serverHistory) {
      const local = localConversations.find((c) => c.id === conversation.id);
      setActiveId(conversation.id); setMessages(local?.messages || []); setVehicleId(conversation.vehicleId || "");
      return;
    }
    const r = await fetch(`/api/conversations/${conversation.id}`, { cache: "no-store" });
    const p = await r.json().catch(() => null) as { success?: boolean; data?: { _id: string; vehicleId: string; messages: (Omit<Message, "createdAt" | "serverId"> & { createdAt: string })[] } } | null;
    if (!p?.success || !p.data) return;
    setActiveId(p.data._id);
    setVehicleId(p.data.vehicleId || "");
    setMessages(p.data.messages.map((m) => ({ ...m, id: m.role === "assistant" ? `a-${m.id}` : m.id, serverId: m.role === "assistant" ? m.id : undefined, createdAt: new Date(m.createdAt).getTime() })));
  }
  async function deleteConversation(id: string) {
    if (serverHistory) await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => {});
    setConversations((current) => current.filter((c) => c.id !== id));
    setLocalConversations((current) => { const next = current.filter((c) => c.id !== id); if (!serverHistory) saveLocal(next); return next; });
    if (id === activeId) { setMessages([]); setActiveId(""); }
  }
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.reload();
  }

  const grouped = useMemo(() => {
    const groups = new Map<string, ConversationSummary[]>();
    for (const c of [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)) groups.set(relativeDay(c.updatedAt), [...(groups.get(relativeDay(c.updatedAt)) || []), c]);
    return [...groups.entries()];
  }, [conversations]);

  const empty = messages.length === 0;
  const quota = session?.quota;

  return (
    <div className="chat-shell">
      <aside className={`chat-sidebar${sidebarOpen ? " is-open" : ""}`} aria-label="কথোপকথন">
        <div className="chat-sidebar-top">
          <Link className="brand" href="/"><span className="brand-mark"><Icon name="wrench" size={18} strokeWidth={2.2} /></span><span>Automotive<span className="brand-light">Expert</span></span></Link>
          <button className="icon-button sidebar-close" type="button" onClick={() => setSidebarOpen(false)} aria-label="বন্ধ করুন"><Icon name="close" /></button>
        </div>
        <button className="new-chat-button" type="button" onClick={newChat}><Icon name="plus" /> নতুন কথোপকথন</button>
        <div className="conversation-list">
          {conversations.length === 0 && <p className="conversation-empty">{serverHistory ? "আপনার কথোপকথন অ্যাকাউন্টে সংরক্ষিত থাকবে — যেকোনো ডিভাইস থেকে দেখতে পারবেন।" : "আপনার প্রশ্ন ও উত্তর এই ব্রাউজারে সংরক্ষিত থাকবে।"}</p>}
          {grouped.map(([label, items]) => (
            <div key={label} className="conversation-group">
              <span className="conversation-label">{label}</span>
              {items.map((c) => (
                <div key={c.id} className={`conversation-item${c.id === activeId ? " is-active" : ""}`}>
                  <button type="button" onClick={() => void openConversation(c)} title={c.title}><Icon name="chat" size={15} /><span>{c.title}</span></button>
                  <button type="button" className="conversation-delete" onClick={() => void deleteConversation(c.id)} aria-label="কথোপকথন মুছুন"><Icon name="trash" size={14} /></button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="chat-sidebar-footer">
          {quota && quota.limit !== null && (
            <div className="quota-card">
              <div><span>আজকের প্রশ্ন</span><strong>{bn(quota.used)}/{bn(quota.limit)}</strong></div>
              <div className="progress"><i style={{ width: `${Math.min(100, (quota.used / Math.max(1, quota.limit)) * 100)}%` }} /></div>
              {!signedIn && session?.policy.registration !== "closed" && <small>ফ্রি অ্যাকাউন্ট খুললে আরও বেশি প্রশ্ন ও সব ডিভাইসে হিস্ট্রি।</small>}
            </div>
          )}
          {signedIn ? (
            <div className="user-card">
              <span className="user-avatar">{session!.user!.name.slice(0, 1).toUpperCase()}</span>
              <div><strong>{session!.user!.name}</strong><small>{session!.user!.role === "admin" ? "Admin" : session!.user!.email}</small></div>
              <button type="button" className="icon-button" onClick={() => void logout()} aria-label="লগআউট" title="লগআউট"><Icon name="logout" size={16} /></button>
            </div>
          ) : session && (
            <div className="auth-buttons">
              <Link className="primary-button" href="/login?next=/">লগইন</Link>
              {session.policy.registration !== "closed" && <Link className="secondary-button" href="/register">অ্যাকাউন্ট খুলুন</Link>}
            </div>
          )}
          {session?.admin && <Link className="admin-entry" href="/admin"><Icon name="settings" size={16} /> Admin Panel</Link>}
        </div>
      </aside>
      {sidebarOpen && <div className="chat-scrim" onClick={() => setSidebarOpen(false)} />}

      <main className="chat-main">
        <header className="chat-topbar">
          <button className="icon-button menu-button" type="button" onClick={() => setSidebarOpen(true)} aria-label="মেনু"><Icon name="menu" /></button>
          <div className="vehicle-picker">
            <button type="button" className="vehicle-trigger" onClick={() => setVehicleMenu((v) => !v)} aria-haspopup="listbox" aria-expanded={vehicleMenu}>
              <span className="vehicle-trigger-icon"><Icon name="car" size={18} /></span>
              <span className="vehicle-trigger-text"><small>গাড়ি</small><strong>{selectedVehicle ? `${selectedVehicle.name}` : "স্বয়ংক্রিয় শনাক্তকরণ"}</strong></span>
              <Icon name="down" size={16} />
            </button>
            {vehicleMenu && (
              <>
                <div className="menu-scrim" onClick={() => setVehicleMenu(false)} />
                <div className="vehicle-menu" role="listbox">
                  <button type="button" role="option" aria-selected={!vehicleId} className={!vehicleId ? "is-selected" : ""} onClick={() => { setVehicleId(""); setVehicleMenu(false); }}>
                    <span className="vm-icon"><Icon name="sparkle" size={16} /></span>
                    <span><strong>স্বয়ংক্রিয় শনাক্তকরণ</strong><small>প্রশ্নে লেখা মডেল থেকে গাড়ি বুঝে নেবে</small></span>
                  </button>
                  {vehicles.map((v) => (
                    <button type="button" role="option" aria-selected={v._id === vehicleId} key={v._id} className={v._id === vehicleId ? "is-selected" : ""} onClick={() => { setVehicleId(v._id); setVehicleMenu(false); }}>
                      <span className="vm-icon"><Icon name="car" size={16} /></span>
                      <span><strong>{v.name}</strong><small>{v.manufacturer} · {v.model}{v.variant ? ` · ${v.variant}` : ""} · {v.year}</small></span>
                      <span className={`vm-count${v.indexedManualCount ? " has" : ""}`}>{v.indexedManualCount || 0}/{v.manualCount || 0} ম্যানুয়াল</span>
                    </button>
                  ))}
                  {vehicleError && <p className="vm-error">{vehicleError}</p>}
                  {!vehicleError && vehicles.length === 0 && <p className="vm-error">এখনো কোনো গাড়ি যোগ করা হয়নি।</p>}
                </div>
              </>
            )}
          </div>
          <div className="topbar-spacer" />
          {!empty && <button className="ghost-button" type="button" onClick={newChat}><Icon name="plus" size={16} /> <span>নতুন</span></button>}
          {session && !signedIn && <Link className="ghost-button topbar-login" href="/login?next=/"><Icon name="lock" size={15} /> <span>লগইন</span></Link>}
        </header>

        <div className="chat-thread" ref={threadRef} onScroll={(e) => { const el = e.currentTarget; stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}>
          {empty ? (
            <section className="chat-welcome">
              <div className="welcome-orb" aria-hidden="true"><Icon name="wrench" size={30} strokeWidth={2} /></div>
              <span className="public-kicker"><span className="kicker-dot" /> MANUAL-GROUNDED AI ASSISTANT</span>
              <h1>{session?.user ? <>স্বাগতম, <span>{session.user.name.split(" ")[0]}</span></> : <>আপনার গাড়ির <span>বিশেষজ্ঞ সহকারী</span></>}</h1>
              <p>রক্ষণাবেক্ষণ, ট্রাবলশুটিং, স্পেসিফিকেশন বা যন্ত্রাংশ — বাংলা বা ইংরেজিতে প্রশ্ন করুন। উত্তর আসবে আপলোড করা অফিসিয়াল ম্যানুয়াল থেকে, প্রতিটি তথ্যের পৃষ্ঠা নম্বরসহ।</p>
              <div className="feature-row">
                <span><Icon name="book" size={16} /> ম্যানুয়ালভিত্তিক উত্তর</span>
                <span><Icon name="file" size={16} /> পৃষ্ঠা-ভিত্তিক রেফারেন্স</span>
                <span><Icon name="globe" size={16} /> বাংলা ও English</span>
              </div>
              {loginRequired ? (
                <div className="login-gate">
                  <Icon name="lock" size={22} />
                  <div><strong>প্রশ্ন করতে লগইন করুন</strong><span>এই সেবা শুধু নিবন্ধিত ব্যবহারকারীদের জন্য।</span></div>
                  <Link className="primary-button" href="/login?next=/">লগইন</Link>
                  {session?.policy.registration !== "closed" && <Link className="secondary-button" href="/register">অ্যাকাউন্ট খুলুন</Link>}
                </div>
              ) : (
                <div className="example-grid">
                  {examples.map((example) => (
                    <button key={example.text} type="button" className="example-card" onClick={() => ask(example.text)}>
                      <span className="example-icon"><Icon name={example.icon} size={18} /></span>
                      <strong>{example.title}</strong>
                      <span>{example.text}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <div className="message-list">
              {messages.map((message) => message.role === "user" ? (
                <div className="message message-user" key={message.id}><div className="bubble">{message.content}</div></div>
              ) : (
                <AssistantMessage key={message.id} message={message} signedIn={signedIn} canRegister={session?.policy.registration !== "closed"} onChooseVehicle={chooseVehicle} onOpenSource={setViewer} onRate={rate} onRetry={retry} busy={busy} />
              ))}
            </div>
          )}
        </div>

        <form className="composer" onSubmit={submit}>
          <div className={`composer-box${loginRequired ? " is-disabled" : ""}`}>
            <textarea ref={inputRef} rows={1} value={input} maxLength={1500} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown} disabled={loginRequired}
              placeholder={loginRequired ? "প্রশ্ন করতে লগইন করুন" : selectedVehicle ? `${selectedVehicle.name} সম্পর্কে প্রশ্ন করুন…` : "গাড়ির মডেলসহ প্রশ্ন লিখুন… (যেমন: Cobra-1 এর টায়ার প্রেসার কত?)"} aria-label="প্রশ্ন লিখুন" />
            {busy
              ? <button className="send-button is-stop" type="button" onClick={() => abortRef.current?.abort()} aria-label="থামান"><Icon name="stop" size={16} strokeWidth={2.4} /></button>
              : <button className="send-button" type="submit" disabled={!input.trim() || loginRequired} aria-label="প্রশ্ন পাঠান"><Icon name="send" size={18} strokeWidth={2.2} /></button>}
          </div>
          <p className="composer-hint">Enter চাপলে পাঠানো হবে · Shift+Enter নতুন লাইন · AI ভুল করতে পারে — গুরুত্বপূর্ণ মান মূল পৃষ্ঠায় মিলিয়ে নিন।</p>
        </form>
      </main>

      {viewer && (
        <div className="pdf-drawer-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setViewer(null); }}>
          <aside className="pdf-drawer" role="dialog" aria-modal="true" aria-label="ম্যানুয়াল পৃষ্ঠা">
            <header>
              <div><span className="drawer-eyebrow">{viewer.documentType} · পৃষ্ঠা {viewer.pageNumber}</span><h2>{viewer.title}</h2></div>
              <a className="icon-button" href={viewer.pdfPageUrl} target="_blank" rel="noreferrer" aria-label="নতুন ট্যাবে খুলুন"><Icon name="external" /></a>
              <button className="icon-button" type="button" onClick={() => setViewer(null)} aria-label="বন্ধ করুন"><Icon name="close" /></button>
            </header>
            <div className="drawer-excerpt"><span>উদ্ধৃত অংশ</span><p>{viewer.excerpt}</p></div>
            <iframe key={viewer.pdfPageUrl} title={`${viewer.title} page ${viewer.pageNumber}`} src={viewer.pdfPageUrl} />
          </aside>
        </div>
      )}
    </div>
  );
}

function AssistantMessage({ message, signedIn, canRegister, busy, onChooseVehicle, onOpenSource, onRate, onRetry }: {
  message: Message; signedIn: boolean; canRegister: boolean; busy: boolean;
  onChooseVehicle: (m: Message, v: VehicleRef) => void; onOpenSource: (s: Source) => void; onRate: (m: Message, r: "up" | "down") => void; onRetry: (m: Message) => void;
}) {
  const [copied, setCopied] = useState(false);
  const sourceIds = useMemo(() => new Set((message.sources || []).map((s) => s.id)), [message.sources]);
  const openCite = (id: string) => { const source = message.sources?.find((s) => s.id === id); if (source) onOpenSource(source); };
  return (
    <div className="message message-assistant">
      <div className="assistant-avatar" aria-hidden="true"><Icon name="wrench" size={16} strokeWidth={2.2} /></div>
      <div className="assistant-body">
        {message.vehicle && <div className="answer-vehicle"><Icon name="car" size={14} /> {message.vehicle.name} <span>· {message.vehicle.manufacturer} {message.vehicle.model}</span></div>}
        {message.clarify && (
          <div className="clarify-card">
            <p>{message.clarify.message}</p>
            <div className="clarify-options">{message.clarify.vehicles.map((v) => (
              <button type="button" key={v._id} onClick={() => onChooseVehicle(message, v)}><Icon name="car" size={15} /> {v.name} <small>{v.model} · {v.year}</small></button>
            ))}</div>
          </div>
        )}
        {message.content && <Markdown text={message.content} onCite={openCite} citable={sourceIds} />}
        {message.pending && !message.content && !message.clarify && (
          <div className="thinking"><span className="dots"><i /><i /><i /></span>{message.status || "ভাবছে…"}</div>
        )}
        {message.pending && message.content && <span className="typing-caret" aria-hidden="true" />}
        {message.error && (
          <div className="answer-error">
            <Icon name="alert" size={16} /> <span>{message.error}</span>
            {message.errorCode === "LOGIN_REQUIRED" && <Link href="/login?next=/">লগইন করুন →</Link>}
            {message.errorCode === "QUOTA_EXCEEDED" && !signedIn && canRegister && <Link href="/register">ফ্রি অ্যাকাউন্ট খুলুন →</Link>}
            {!message.errorCode && <button type="button" className="retry-button" disabled={busy} onClick={() => onRetry(message)}><Icon name="refresh" size={14} /> আবার চেষ্টা</button>}
          </div>
        )}
        {!!message.sources?.length && (
          <div className="sources">
            <div className="sources-head"><Icon name="book" size={15} /> উৎস — ম্যানুয়ালের পৃষ্ঠা <span>{message.sources.length}</span></div>
            <div className="source-grid">
              {message.sources.map((source) => (
                <button type="button" className="source-card" key={source.id} onClick={() => onOpenSource(source)}>
                  <span className="source-top"><span className="source-id">{source.id.slice(1)}</span><span className="source-page">পৃষ্ঠা {source.pageNumber}</span>{source.extractionMethod === "OCR" && <span className="source-ocr" title="Scanned page — OCR text">OCR</span>}</span>
                  <strong>{source.title}</strong>
                  <span className="source-meta">{source.documentType}{source.version ? ` · v${source.version}` : ""}</span>
                  {message.evidenceOnly && <span className="source-excerpt">{source.excerpt.slice(0, 260)}{source.excerpt.length > 260 ? "…" : ""}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {!message.pending && message.content && (
          <div className="answer-actions">
            {message.retryable && <button type="button" className="retry-inline" disabled={busy} onClick={() => onRetry(message)}><Icon name="refresh" size={14} /> আবার চেষ্টা</button>}
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(message.content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>
              <Icon name={copied ? "check" : "copy"} size={14} /> {copied ? "কপি হয়েছে" : "কপি"}
            </button>
            {message.serverId && (
              <>
                <button type="button" className={message.feedback === "up" ? "is-on up" : ""} onClick={() => onRate(message, "up")} aria-label="সঠিক উত্তর" title="উত্তরটি কাজে লেগেছে"><Icon name="thumbUp" size={14} /></button>
                <button type="button" className={message.feedback === "down" ? "is-on down" : ""} onClick={() => onRate(message, "down")} aria-label="ভুল উত্তর" title="উত্তরটি ভুল বা অসম্পূর্ণ"><Icon name="thumbDown" size={14} /></button>
                {message.feedback && <span className="feedback-thanks">ধন্যবাদ!</span>}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
