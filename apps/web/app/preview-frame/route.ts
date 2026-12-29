import { PREVIEW_POLICY } from "@/shared/server/content-policy";

const PAGE = `<!doctype html><meta charset="utf-8"><title>Preview</title><script>
addEventListener("message", function fill(event) {
  if (event.source !== parent || !event.data || typeof event.data.genyxoPreview !== "string") return;
  removeEventListener("message", fill);
  document.open();
  document.write(event.data.genyxoPreview);
  document.close();
});
</script>`;

export function GET() {
  return new Response(PAGE, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": PREVIEW_POLICY,
      "Cache-Control": "public, max-age=3600",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}
