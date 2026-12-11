import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminBoundary } from "@/entities/session";
import { verifyAdminSession } from "@/shared/server/admin-guard";
import { RouteScope } from "@/shared/ui/route-scope";
import { EnterprisePortalClient } from "./enterprise-portal-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Enterprise Portal - Genyxo",
  description:
    "Self-Service Enterprise Portal for SAML/SCIM, OPA/DLP policies, API key rotation, SIEM export, and departmental budgets.",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://genyxo.com/admin/enterprise" },
};

export default async function EnterprisePortalPage() {
  const cookieStore = await cookies();
  const session = cookieStore.get("gx_session")?.value;
  const cookieHeader = session ? `gx_session=${session}` : null;
  const isAdmin = await verifyAdminSession(cookieHeader);
  if (!isAdmin) {
    redirect("/");
  }
  return (
    <RouteScope name="admin">
      <AdminBoundary>
        <EnterprisePortalClient />
      </AdminBoundary>
    </RouteScope>
  );
}
