import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Automotive Expert",
  description: "গাড়ি রক্ষণাবেক্ষণ ও troubleshooting বিষয়ে ম্যানুয়ালভিত্তিক সহায়তা।",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="bn">
      <body>{children}</body>
    </html>
  );
}
