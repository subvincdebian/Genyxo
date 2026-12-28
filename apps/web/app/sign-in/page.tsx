import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/pages/auth/ui/AuthPage";
import { RouteScope } from "@/shared/ui/route-scope";
import "@/shared/styles/auth-page.css";

type Props = { searchParams: Promise<{ mode?: string | string[] }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const signup = (await searchParams).mode === "signup";
  return {
    title: signup ? "Create an account" : "Sign in",
    description: signup
      ? "Create a Genyxo account to use free AI models and keep your chats, files and projects in one place."
      : "Sign in to Genyxo to open your chats, files, projects and credit balance on this device.",
    robots: { index: false, follow: false },
  };
}

export default function SignInPage() {
  return <RouteScope name="sign-in"><Suspense fallback={<main className="gx-auth-page" />}><AuthPage /></Suspense></RouteScope>;
}
