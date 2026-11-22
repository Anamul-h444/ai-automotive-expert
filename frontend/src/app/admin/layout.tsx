import Link from "next/link";

const navigation = [
  { label: "Dashboard", href: "/admin", icon: "⌂", active: true },
  { label: "Vehicle Management", href: "/admin/vehicles", icon: "▣", active: true },
  { label: "Document Management", href: "/admin/documents", icon: "▤", active: true },
  { label: "Knowledge Processing", icon: "✧", active: false },
  { label: "User Management", icon: "♙", active: false },
  { label: "Settings", icon: "⚙", active: false },
];

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link className="brand admin-brand" href="/admin"><span className="brand-mark">A</span><span>Automotive<span className="brand-light">Expert</span></span></Link>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="admin-nav" aria-label="Admin navigation">
          {navigation.map((item) => item.href ? (
            <Link className="admin-nav-item" href={item.href} key={item.label}><span className="admin-nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span></Link>
          ) : (
            <div className="admin-nav-item nav-disabled" key={item.label} aria-disabled="true"><span className="admin-nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span><span className="nav-soon">Soon</span></div>
          ))}
        </nav>
        <div className="sidebar-bottom"><span className="sidebar-status-dot" />Admin preview <span className="auth-note">Authentication not enabled</span></div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar"><div className="breadcrumb">Workspace <span>/</span> Admin</div><div className="topbar-actions"><span className="preview-badge">PREVIEW</span><Link href="/" className="public-site-link">View public site <span aria-hidden="true">↗</span></Link></div></header>
        <main className="admin-content">{children}</main>
      </div>
    </div>
  );
}


