import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AI Automotive Expert", template: "%s · AI Automotive Expert" },
  description: "গাড়ির অফিসিয়াল ম্যানুয়াল থেকে পৃষ্ঠা-ভিত্তিক রেফারেন্সসহ রক্ষণাবেক্ষণ ও ট্রাবলশুটিং সহায়তা।",
  applicationName: "AI Automotive Expert",
  appleWebApp: { capable: true, title: "AutoExpert", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#070a16", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="bn">
      <body>{children}</body>
    </html>
  );
}
