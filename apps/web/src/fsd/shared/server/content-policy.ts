import { SOCKET_URL } from "@/shared/config";

const PICTURES = [
  "https://*.googleusercontent.com",
  "https://platform-lookaside.fbsbx.com",
  "https://*.fbcdn.net",
  "https://assets.coingecko.com",
  "https://coin-images.coingecko.com",
];
const STRIPE = ["https://js.stripe.com", "https://hooks.stripe.com"];
const LINKS = [
  "https://tiles.openfreemap.org",
  "https://api.stripe.com",
  "https://js.stripe.com",
  "wss://generativelanguage.googleapis.com",
];

function socketSources(host: string | null) {
  const own = host && /^[\w.:-]+$/.test(host) ? [`wss://${host}`] : [];
  if (!/^https?:\/\//.test(SOCKET_URL)) return own;
  const { origin } = new URL(SOCKET_URL);
  return [...own, origin, origin.replace(/^http/, "ws")];
}

export function pagePolicy(nonce: string, host: string | null) {
  const production = process.env.NODE_ENV === "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://js.stripe.com${production ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
    `img-src 'self' data: blob: ${PICTURES.join(" ")}`,
    "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "media-src 'self' data: blob:",
    `connect-src 'self' ${[...LINKS, ...socketSources(host)].join(" ")}${production ? "" : " ws: http://localhost:*"}`,
    "object-src 'none'",
    "worker-src 'self' blob:",
    `frame-src 'self' ${STRIPE.join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(production ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export const PREVIEW_POLICY = [
  "sandbox allow-scripts allow-forms allow-modals",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net",
  "style-src 'unsafe-inline' https:",
  "img-src data: blob: https:",
  "font-src data: https:",
  "media-src data: blob: https:",
  "connect-src data: blob: https: wss:",
  "worker-src blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");
