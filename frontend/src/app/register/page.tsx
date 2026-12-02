import type { Metadata } from "next";
import { Suspense } from "react";
import RegisterForm from "./RegisterForm";

export const metadata: Metadata = { title: "অ্যাকাউন্ট খুলুন" };

export default function RegisterPage() {
  return <Suspense><RegisterForm /></Suspense>;
}
