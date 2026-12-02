import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { SITE_DESCRIPTION, SITE_IMAGE, SITE_NAME, SITE_TITLE, SITE_URL } from "@/shared/config/site";
import { LanguageProvider } from "@/shared/i18n";
import { AppearanceSync } from "@/shared/ui/AppearanceSync";
import { InteractionSync } from "@/shared/ui/InteractionSync";
import { DeviceIdentity } from "@/shared/ui/DeviceIdentity";
import { SessionCookieSync } from "@/shared/ui/SessionCookieSync";
import { NotificationSync } from "@/shared/ui/NotificationSync";
import { PetHost } from "./pet-host";
import { CIRCLE_TRANSITION_CSS, CIRCLE_TRANSITION_SCRIPT } from "@/shared/lib/checkout-transition";
import "@/shared/styles/tailwind.css";
import "@/shared/styles/theme.css";
import "@/shared/styles/fonts.css";
import "@/shared/styles/avatar.css";
import "@/shared/ui/appearance.css";
// Site-wide defaults; pages override title, description and canonical.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: "%s" },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "technology",
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", images: [SITE_IMAGE] },
  twitter: { card: "summary_large_image", images: [SITE_IMAGE.url] },
  appleWebApp: { title: SITE_NAME, statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1513",
  interactiveWidget: "resizes-content",
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/images/logo.svg" type="image/svg+xml" />
        <link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
        {/* Circular checkout transition: must run before the first paint. */}
        <style dangerouslySetInnerHTML={{ __html: CIRCLE_TRANSITION_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: CIRCLE_TRANSITION_SCRIPT }} />
      </head>
      <body>
        <LanguageProvider>
          <DeviceIdentity />
          <SessionCookieSync />
          <InteractionSync />
          <AppearanceSync />
          <NotificationSync />
          {children}
          <PetHost />
        </LanguageProvider>
      </body>
    </html>
  );
}
