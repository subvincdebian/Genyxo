import type { Metadata } from "next";
import { NotificationsPage } from "@/pages/notifications";
import "@/shared/styles/profile.css";
import "@/pages/notifications/ui/page.css";
import { RouteScope } from "@/shared/ui/route-scope";
import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";

export const metadata: Metadata = {
  title: "Notifications",
  description:
    "Stay updated with Genyxo. Track your support tickets, subscription changes, and AI service notifications in one place.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <RouteScope name="notifications">
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <NotificationsPage />
    </RouteScope>
  );
}
