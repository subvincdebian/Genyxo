import type { Metadata } from "next";
import { WorkspaceScheduledPage } from "@/pages/workspace";
export const metadata: Metadata = { title: "Scheduled", robots: { index: false } };
export default function Page() { return <WorkspaceScheduledPage/>; }
