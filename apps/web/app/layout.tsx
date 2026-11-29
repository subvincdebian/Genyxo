import type { ReactNode } from "react";
import type { Viewport } from "next";
import { LanguageProvider } from "@/shared/i18n";
import { AppearanceSync } from "@/shared/ui/AppearanceSync";
import { InteractionSync } from "@/shared/ui/InteractionSync";
import { DeviceIdentity } from "@/shared/ui/DeviceIdentity";
import { NotificationSync } from "@/shared/ui/NotificationSync";
import { PetHost } from "./pet-host";
import "@/shared/styles/tailwind.css";
import "@/shared/styles/theme.css";
import "@/shared/styles/fonts.css";
import "@/shared/styles/avatar.css";
import "@/shared/ui/appearance.css";
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/images/logo.svg" type="image/svg+xml" />
        <link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        <LanguageProvider>
          <DeviceIdentity />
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
