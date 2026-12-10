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
    background_color: "#0b1513",
    theme_color: "#0b1513",
    categories: ["productivity", "utilities"],
    icons: [
      { src: "/images/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/images/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/images/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/images/logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
