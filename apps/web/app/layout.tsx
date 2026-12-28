import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import {
  SITE_DESCRIPTION,
  SITE_IMAGE,
  SITE_LANGUAGES,
  SITE_NAME,
  SITE_TITLE,
  SITE_TWITTER_HANDLE,
  SITE_URL,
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
import { PetHost } from "./pet-host";
import { CIRCLE_TRANSITION_CSS, CIRCLE_TRANSITION_SCRIPT } from "@/shared/lib/checkout-transition";
import "@/shared/styles/tailwind.css";
import "@/shared/styles/theme.css";
import "@/shared/styles/fonts.css";
import "@/shared/styles/avatar.css";
import "@/shared/ui/appearance.css";

const SUPPORTED_LOCALES = new Set<string>(SITE_LANGUAGES);

async function resolveRequestLocale(): Promise<string> {
  try {
    const cookieStore = await cookies();
    const cookieLang = (
      cookieStore.get("genyxo_lang")?.value ||
      cookieStore.get("lang")?.value ||
      ""
    )
      .trim()
      .toLowerCase()
      .split("-")[0];
    if (SUPPORTED_LOCALES.has(cookieLang)) return cookieLang;

    const headerStore = await headers();
    const acceptLanguage = headerStore.get("accept-language") || "";
    for (const part of acceptLanguage.split(",")) {
      const code = part.split(";")[0]?.trim().toLowerCase().split("-")[0] || "";
      if (SUPPORTED_LOCALES.has(code)) return code;
    }
  } catch {
    // Fallback to default locale during static prerendering.
  }
  return "en";
}

// Site-wide defaults; pages override title, description and canonical.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s — ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "technology",
  formatDetection: { telephone: false, email: false, address: false },
  alternates: {
    languages: {
      en: "/",
      uk: "/",
      de: "/",
      es: "/",
      fr: "/",
      "x-default": "/",
    },
  },
  icons: {
    icon: [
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
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1513",
  interactiveWidget: "resizes-content",
};
export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await resolveRequestLocale();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
        {/* Circular checkout transition: must run before the first paint. */}
        <style dangerouslySetInnerHTML={{ __html: CIRCLE_TRANSITION_CSS }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: CIRCLE_TRANSITION_SCRIPT }} />
      </head>
      <body data-gx-ui-root="">
        <AppQueryProvider>
          <LanguageProvider>
            <DeviceIdentity />
            <SessionCookieSync />
            <InteractionSync />
            <AppearanceSync />
            <NotificationSync />
            <BreakReminder />
            <NavigationProgress />
            {children}
            <PetHost />
          </LanguageProvider>
        </AppQueryProvider>
      </body>
    </html>
  );
}
