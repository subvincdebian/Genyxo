import { notFound } from "next/navigation";
import { AdminPage } from "@/pages/admin";

const SECTIONS = new Set([
  "overview",
  "growth",
  "revenue",
  "prices",
  "ai",
  "board",
  "users",
  "payments",
  "support",
  "team",
  "audit",
  "system",
  "account",
]);

export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const [name = "overview", id, ...rest] = (await params).section ?? [];
  const isUser = name === "users" && id !== undefined && /^\d{1,9}$/.test(id);
  if (!SECTIONS.has(name) || rest.length || (id !== undefined && !isUser))
    notFound();
  return <AdminPage section={name} id={isUser ? Number(id) : undefined} />;
}
