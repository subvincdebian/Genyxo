import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_NAME } from "@/shared/config/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — AI workspace`,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    start_url: "/chat",
    scope: "/",
    display: "standalone",
    background_color: "#0b1513",
    theme_color: "#0b1513",
    categories: ["productivity", "utilities"],
    icons: [{ src: "/images/logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
