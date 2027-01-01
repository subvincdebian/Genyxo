import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import {
  SITE_DESCRIPTION,
  SITE_IMAGE,
  SITE_NAME,
  SITE_TITLE,
  SITE_TWITTER_HANDLE,
  SITE_URL,
  splitLocale,
} from "@/shared/config/site";
import { LanguageProvider } from "@/shared/i18n";
import { AppQueryProvider } from "@/shared/lib/query-provider";
import { AppearanceSync } from "@/shared/ui/AppearanceSync";
import { InteractionSync } from "@/shared/ui/InteractionSync";
import { DeviceIdentity } from "@/shared/ui/DeviceIdentity";
import { SessionCookieSync } from "@/shared/ui/SessionCookieSync";
import { NotificationSync } from "@/shared/ui/NotificationSync";
import { BreakReminder } from "@/shared/ui/BreakReminder";
import { NavigationProgress } from "@/shared/ui/NavigationProgress";
import { OfflineSync } from "@/shared/ui/OfflineSync";
import { PetHost } from "./pet-host";
import { CIRCLE_TRANSITION_CSS, CIRCLE_TRANSITION_SCRIPT } from "@/shared/lib/checkout-transition";
import "@/shared/styles/tailwind.css";
import "@/shared/styles/theme.css";
import "@/shared/styles/fonts.css";
import "@/shared/styles/avatar.css";
import "@/shared/ui/appearance.css";
// Consume the error boundary stylesheet that Next preloads on every route.
import "@/shared/ui/StatusPage.module.css";

// Decide the device tier once per document, including visits that reach home
// via client navigation. Only home effects and scoped styles consume gx-lite.
const LITE_SCRIPT =
  "(function(){var n=navigator,m=window.matchMedia;if(m('(pointer:coarse)').matches||m('(max-width:850px)').matches||(n.hardwareConcurrency||8)<=4||(n.deviceMemory||8)<=4)document.documentElement.classList.add('gx-lite')})()";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "technology",
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/images/logo.svg", type: "image/svg+xml" },
      { url: "/images/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/images/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/images/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    alternateLocale: ["uk_UA", "de_DE", "es_ES", "fr_FR"],
    images: [SITE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    site: SITE_TWITTER_HANDLE,
    creator: SITE_TWITTER_HANDLE,
    images: [SITE_IMAGE.url],
  },
  appleWebApp: { title: SITE_NAME, statusBarStyle: "black-translucent" },
};
export async function generateViewport(): Promise<Viewport> {
  const ua = (await headers()).get("user-agent") ?? "";
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: [
      { media: "(prefers-color-scheme: dark)", color: "#0c0d0d" },
      { media: "(prefers-color-scheme: light)", color: "#fbfcfb" },
    ],
    // Keep keyboard resizing on Chromium. WebKit rejects this directive.
    ...(/(?:Chrome|Chromium)\//.test(ua) && { interactiveWidget: "resizes-content" }),
  };
}
export default async function RootLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const { language } = splitLocale(requestHeaders.get("x-pathname") ?? "/");
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const inPortal = requestHeaders.has("x-genyxo-portal");
  return (
    <html lang={language} suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: CIRCLE_TRANSITION_CSS }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: LITE_SCRIPT }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: CIRCLE_TRANSITION_SCRIPT }} />
      </head>
      <body data-gx-ui-root="">
        <AppQueryProvider>
          <LanguageProvider>
            <DeviceIdentity />
            <SessionCookieSync hasSessionCookie={Boolean((await cookies()).get("gx_session")?.value)} />
            <InteractionSync />
            <AppearanceSync />
            <NotificationSync />
            <BreakReminder />
            <NavigationProgress />
            <OfflineSync />
            {children}
            {!inPortal && <PetHost />}
          </LanguageProvider>
        </AppQueryProvider>
      </body>
    </html>
  );
}
