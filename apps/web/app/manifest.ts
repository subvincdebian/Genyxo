import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_NAME } from "@/shared/config/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} - AI workspace`,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    start_url: "/chat",
    scope: "/",
    display: "standalone",
    background_color: "#0c0d0d",
    theme_color: "#0c0d0d",
    categories: ["productivity", "utilities"],
    shortcuts: [
      { name: "New chat", url: "/chat" },
      { name: "Projects", url: "/projects" },
      { name: "Library", url: "/library" },
      { name: "Scheduled", url: "/scheduled" },
    ],
    screenshots: [
      { src: "/images/install-wide.png", sizes: "1280x800", type: "image/png", form_factor: "wide", label: "Chat on a computer" },
      { src: "/images/install-narrow.png", sizes: "780x1688", type: "image/png", form_factor: "narrow", label: "Chat on a phone" },
    ],
    icons: [
      { src: "/images/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/images/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/images/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/images/logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
