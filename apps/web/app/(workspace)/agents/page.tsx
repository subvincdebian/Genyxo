import type { Metadata } from "next";
import { WorkspaceAgentsPage } from "@/pages/workspace";

export const metadata: Metadata = {
  title: "Agents — Genyxo",
  robots: { index: false },
};

export default function Page() {
  return <WorkspaceAgentsPage />;
}
