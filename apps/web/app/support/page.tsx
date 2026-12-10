import type { Metadata } from "next";
import { SupportPage } from "@/pages/support";

import { DeferredStylesheet } from "@/shared/ui/deferred-stylesheet";
export const metadata: Metadata = {
  title: "Support Center",
  description:
    "Contact Genyxo Support, submit and track support tickets, and get help with your AI workspace, billing, and account settings.",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&family=Inter+Tight:wght@500..700&display=swap"
        precedence="default"
      />
      <DeferredStylesheet href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
      <SupportPage />
    </>
  );
}
