import { isSiteLanguage } from "@/shared/config/site";
import { translator } from "@/shared/i18n/server";

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const STYLE = `:root{color-scheme:light dark;--bg:#fbfcfb;--text:#101614;--soft:#3f4a46}
@media (prefers-color-scheme:dark){:root{--bg:#0c0d0d;--text:#f3f5f4;--soft:#c3c9c6}}
body{display:grid;min-height:100vh;min-height:100dvh;margin:0;place-items:center;background:var(--bg);color:var(--text);font:16px/1.5 Inter,ui-sans-serif,system-ui,"Segoe UI",sans-serif}
main{max-width:420px;padding:24px;text-align:center}
h1{margin:0 0 8px;font-size:26px;line-height:1.2;letter-spacing:-.02em}
p{margin:0 0 24px;color:var(--soft)}
a{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:999px;background:var(--text);color:var(--bg);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid #1f9c84;outline-offset:3px}`;

export function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("lang") ?? "";
  const language = isSiteLanguage(requested) ? requested : "en";
  const t = translator(language);
  return new Response(
    `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t("offline.title")} | Genyxo</title><style>${STYLE}</style></head><body><main><h1>${t("offline.title")}</h1><p>${t("offline.text")}</p><a href="">${t("offline.retry")}</a></main></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": POLICY,
        "Cache-Control": "no-cache",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
