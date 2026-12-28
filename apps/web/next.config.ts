import path from "node:path";
import type { NextConfig } from "next";
import withBundleAnalyzer from "@next/bundle-analyzer";

const bundleAnalyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const legacyPages = [
  "chat",
  "profile",
  "notifications",
  "support",
  "dashboard",
];
const policyPages = [
  "policies",
  "privacy-policy",
  "terms-of-service",
  "refund-policy",
  "faq",
];
const config: NextConfig = {
  distDir: process.env.GENYXO_NEXT_DIST_DIR || ".next",
  transpilePackages: ["@genyxo/ui"],
  devIndicators: false,
  output: "standalone",
  outputFileTracingRoot: path.resolve(import.meta.dirname, "../.."),
  turbopack: {
    root: path.resolve(import.meta.dirname, "../.."),
  },
  poweredByHeader: false,
  // nginx compresses in production; Lighthouse CI builds with NEXT_COMPRESS=1
  // so it measures what visitors download.
  compress: process.env.NEXT_COMPRESS === "1",
  images: {
    formats: ["image/avif", "image/webp"],
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    remotePatterns: [
      { protocol: "https", hostname: "*.googleusercontent.com" },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Permissions-Policy",
            value:
              "camera=(self), microphone=(self), display-capture=(self), geolocation=(self), browsing-topics=()",
          },
        ],
      },
      {
        // Node 24 inline case-sensitive group keeps the only exception canonical
        // even though Next normally matches custom headers case-insensitively.
        // The dedicated handler always supplies a fail-closed CSP and referrer policy.
        source: "/:path((?!preview-frame$|(?-i:api/auth/native/browser/[A-Za-z0-9_-]{43}/decision)$).*)",
        headers: [
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
      {
        source: "/:path((?!preview-frame$).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        source: "/:path((?!(?-i:api/auth/native/browser/[A-Za-z0-9_-]{43}/decision)$)(?:api|auth)/.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob:",
              "object-src 'none'",
              "frame-ancestors 'none'",
              "base-uri 'none'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.genyxo.com" }],
        destination: "https://genyxo.com/:path*",
        permanent: true,
      },
        {
          source: "/policies/:nested(policies)+/:page([a-z-]+).html",
          destination: "/:page.html",
          permanent: true,
        },
        { source: "/index.html", destination: "/", permanent: true },
        ...legacyPages.map((page) => ({
          source: `/${page}.html`,
          destination: `/${page}`,
          permanent: true,
        })),
        ...policyPages.flatMap((page) => [
          {
            source: `/policies/${page}.html`,
            destination: `/policies/${page}`,
            permanent: true,
          },
          { source: `/${page}.html`, destination: `/policies/${page}`, permanent: true },
        ]),
        {
          source: "/desktop/latest.json",
          destination:
            "https://github.com/subvincdebian/Genyxo/releases/download/desktop-latest/latest.json",
          permanent: false,
        },
        { source: "/gate.html", destination: "/admin", permanent: true },
        { source: "/admin.html", destination: "/admin", permanent: true },
        {
          source: "/are-you-sure-you-want-to-admin/panel",
          destination: "/admin",
          permanent: true,
        },
      ];
  },
};
export default bundleAnalyzer(config);
