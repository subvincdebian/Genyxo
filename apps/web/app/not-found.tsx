import type { Metadata } from "next";
import { StatusPage } from "@/shared/ui/StatusPage";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return <StatusPage kind="notFound" />;
}
