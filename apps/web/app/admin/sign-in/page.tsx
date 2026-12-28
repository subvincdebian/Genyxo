import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AdminSignIn } from "@/pages/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page() {
  if ((await headers()).get("x-genyxo-portal") !== "host") notFound();
  return <AdminSignIn />;
}
