import Link from "next/link";

const sections = [
  { eyebrow: "LIVE", title: "Vehicle Management", description: "গাড়ির তথ্য যোগ, দেখা ও হালনাগাদ করুন।", href: "/admin/vehicles", icon: "▣", available: true },
  { eyebrow: "LIVE", title: "Document Management", description: "গাড়ির manual ও PDF library পরিচালনা করুন।", href: "/admin/documents", icon: "▤", available: true },
  { eyebrow: "COMING SOON", title: "Knowledge Processing", description: "ডকুমেন্ট প্রসেসিং ও knowledge pipeline।", icon: "✧", available: false },
  { eyebrow: "COMING SOON", title: "User Management", description: "ব্যবহারকারী ও access control।", icon: "♙", available: false },
  { eyebrow: "COMING SOON", title: "Settings", description: "Workspace configuration।", icon: "⚙", available: false },
];

export default function AdminDashboard() {
  return (
    <div className="dashboard-page">
      <div className="admin-page-heading"><div><span className="section-eyebrow">CONTROL CENTER</span><h1>স্বাগতম, Admin</h1><p>আপনার AI Automotive Expert workspace পরিচালনা করুন।</p></div><span className="auth-status">Authentication এখনো চালু হয়নি</span></div>
      <section className="admin-welcome-card"><div className="welcome-symbol">✦</div><div><span className="section-eyebrow">AI AUTOMOTIVE EXPERT</span><h2>আপনার knowledge workspace</h2><p>গাড়ির তথ্য থেকে শুরু করুন। বাকি ব্যবস্থাপনা বিভাগগুলো তৈরি হলে এখানে যুক্ত হবে।</p></div><Link className="primary-button" href="/admin/vehicles">গাড়ি ব্যবস্থাপনা <span aria-hidden="true">→</span></Link></section>
      <div className="section-heading admin-section-heading"><div><span className="section-eyebrow">WORKSPACE MODULES</span><h2>ব্যবস্থাপনা বিভাগ</h2></div></div>
      <section className="admin-module-grid" aria-label="ব্যবস্থাপনা বিভাগ">
        {sections.map((section) => {
          const content = <><div className="module-card-top"><span className="module-icon" aria-hidden="true">{section.icon}</span><span className={section.available ? "module-live" : "module-coming"}>{section.eyebrow}</span></div><h3>{section.title}</h3><p>{section.description}</p>{section.available && <span className="module-link-label">খুলুন <span aria-hidden="true">↗</span></span>}</>;
          return section.available ? <Link className="admin-module-card module-active" href={section.href!} key={section.title}>{content}</Link> : <article className="admin-module-card module-disabled" key={section.title}>{content}</article>;
        })}
      </section>
    </div>
  );
}

