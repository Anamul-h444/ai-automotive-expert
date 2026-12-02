"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "@/components/ui/Icon";

const navigation = [
  { label: "Dashboard", sub: "সারসংক্ষেপ", href: "/admin", icon: "home", exact: true },
  { label: "Vehicles", sub: "গাড়ি ব্যবস্থাপনা", href: "/admin/vehicles", icon: "car" },
  { label: "Manuals", sub: "PDF, OCR ও index", href: "/admin/documents", icon: "file" },
  { label: "Knowledge Search", sub: "Retrieval পরীক্ষা", href: "/admin/search", icon: "search" },
  { label: "Insights", sub: "প্রশ্ন ও ফিডব্যাক", href: "/admin/insights", icon: "chart" },
  { label: "Users", sub: "অ্যাকাউন্ট ও সীমা", href: "/admin/users", icon: "users" },
];

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [authMode, setAuthMode] = useState<string>("");
  const [me, setMe] = useState<{ name: string; email?: string } | null>(null);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" }).then((r) => r.json()).then((p: { data?: { mode: string; user: { name: string; email?: string } | null } }) => { setAuthMode(p.data?.mode || ""); setMe(p.data?.user || null); }).catch(() => {});
  }, []);
  const active = navigation.find((item) => (item.exact ? pathname === item.href : pathname.startsWith(item.href))) || navigation[0];

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace(authMode === "open" ? "/" : "/login");
  }

  return (
    <div className="admin-layout">
      <aside className={`admin-sidebar${open ? " is-open" : ""}`}>
        <div className="admin-sidebar-top">
          <Link className="brand admin-brand" href="/admin"><span className="brand-mark"><Icon name="wrench" size={18} strokeWidth={2.2} /></span><span>Automotive<span className="brand-light">Expert</span></span></Link>
          <button className="icon-button sidebar-close" type="button" onClick={() => setOpen(false)} aria-label="বন্ধ করুন"><Icon name="close" /></button>
        </div>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="admin-nav" aria-label="Admin navigation">
          {navigation.map((item) => {
            const isActive = item === active;
            return (
              <Link className={`admin-nav-item${isActive ? " is-active" : ""}`} href={item.href} key={item.href} aria-current={isActive ? "page" : undefined}>
                <span className="admin-nav-icon"><Icon name={item.icon} size={18} /></span>
                <span className="admin-nav-text"><span>{item.label}</span><small>{item.sub}</small></span>
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <Link className="sidebar-link" href="/"><Icon name="chat" size={16} /> পাবলিক চ্যাট খুলুন</Link>
          {me && <div className="user-card compact"><span className="user-avatar">{me.name.slice(0, 1).toUpperCase()}</span><div><strong>{me.name}</strong><small>{me.email || "Admin password"}</small></div><button type="button" className="icon-button" onClick={() => void logout()} aria-label="লগআউট" title="লগআউট"><Icon name="logout" size={16} /></button></div>}
          {authMode === "open" && <div className="auth-warning"><Icon name="alert" size={15} /><span>ADMIN_PASSWORD সেট করা নেই — শুধু local development-এ খোলা।</span></div>}
        </div>
      </aside>
      {open && <div className="chat-scrim" onClick={() => setOpen(false)} />}
      <div className="admin-main">
        <header className="admin-topbar">
          <button className="icon-button menu-button" type="button" onClick={() => setOpen(true)} aria-label="মেনু"><Icon name="menu" /></button>
          <div className="breadcrumb">Admin <span>/</span> <strong>{active.label}</strong></div>
          <div className="topbar-actions">
            <Link href="/" className="ghost-button"><Icon name="external" size={15} /> <span>পাবলিক সাইট</span></Link>
          </div>
        </header>
        <main className="admin-content">{children}</main>
      </div>
    </div>
  );
}
