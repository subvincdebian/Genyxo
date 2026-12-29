import type { Metadata } from "next";
import { WorkspaceNotificationsPage } from "@/pages/workspace";

export const metadata: Metadata = {
  title: "Notifications",
  description: "Replies from support, finished tasks, payments and security messages of your Genyxo account.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <WorkspaceNotificationsPage />;
}
