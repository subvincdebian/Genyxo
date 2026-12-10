import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminPage } from "@/pages/admin";
import "@/shared/styles/profile.css";
import "@/shared/styles/style.css";
import "@/pages/admin/ui/page.css";
import { AdminBoundary } from "@/entities/session";
import { verifyAdminSession } from "@/shared/server/admin-guard";
import { RouteScope } from "@/shared/ui/route-scope";
import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Panel - Genyxo",
  description: "Admin Panel for Genyxo management.",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://genyxo.com/admin" },
};

export default async function Page() {
  const cookieStore = await cookies();
  const session = cookieStore.get("gx_session")?.value;
  const cookieHeader = session ? `gx_session=${session}` : null;
  const isAdmin = await verifyAdminSession(cookieHeader);
  if (!isAdmin) {
    redirect("/");
  }
  return (
    <RouteScope name="admin">
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <AdminBoundary>
        <AdminPage />
      </AdminBoundary>
    </RouteScope>
  );
}
