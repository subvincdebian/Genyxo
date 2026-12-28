import type { Metadata } from "next";
import { WorkspaceProjectsPage } from "@/pages/workspace";
export const metadata: Metadata = { title: "Projects", robots: { index: false } };
export default function Page() { return <WorkspaceProjectsPage/>; }
