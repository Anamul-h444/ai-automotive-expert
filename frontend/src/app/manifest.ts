import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AI Automotive Expert",
    short_name: "AutoExpert",
    description: "গাড়ির অফিসিয়াল ম্যানুয়াল থেকে পৃষ্ঠা-ভিত্তিক রেফারেন্সসহ রক্ষণাবেক্ষণ ও ট্রাবলশুটিং সহায়তা।",
    start_url: "/",
    display: "standalone",
    background_color: "#070a16",
    theme_color: "#070a16",
    lang: "bn",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
