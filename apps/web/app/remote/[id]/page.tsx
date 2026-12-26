import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RemotePage } from "@/pages/remote";

export const metadata: Metadata = {
  title: "Continue on the phone",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) notFound();
  return <RemotePage id={id} />;
}
