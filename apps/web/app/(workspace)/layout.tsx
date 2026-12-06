import type { ReactNode } from "react";
import { WorkspaceLayout } from "@/pages/chat";
import { RouteScopeScript } from "@/shared/ui/route-scope";
import "@/shared/styles/chat.css";
import "@/shared/styles/style.css";
import "@/pages/chat/ui/page.css";
import "@/shared/styles/workspace.css";
import "@/shared/styles/genyxo-icons.css";
import "@/shared/styles/genyxo-orb.css";
import "@/shared/styles/workspace-premium.css";
import "@/shared/styles/composer-premium.css";
import "@/shared/styles/motion.css";
import "katex/dist/katex.min.css";
// Last: how answers read builds on every chat style above.
import "@/shared/styles/answer.css";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <RouteScopeScript name="workspace" />
      <WorkspaceLayout>{children}</WorkspaceLayout>
    </>
  );
}
