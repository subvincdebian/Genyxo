import type { ReactNode } from "react";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { verifyAdminSession } from "@/shared/server/admin-guard";
import { PortalShell } from "@/widgets/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Team",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = (await cookies()).get("gx_session")?.value;
  if (!(await verifyAdminSession(session ? `gx_session=${session}` : null)))
    notFound();
  const onHost = (await headers()).get("x-genyxo-portal") === "host";
  return <PortalShell base={onHost ? "" : "/admin"}>{children}</PortalShell>;
}
