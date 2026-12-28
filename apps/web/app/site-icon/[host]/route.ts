const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const MAX_BYTES = 64 * 1024;
const PICTURE = /^image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon)$/;

const missing = () =>
  new Response(null, {
    status: 404,
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" },
  });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ host: string }> },
) {
  const { host } = await params;
  if (!HOST.test(host)) return missing();
  try {
    const answer = await fetch(
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host.toLowerCase())}&sz=64`,
      { signal: AbortSignal.timeout(5_000), next: { revalidate: 604_800 } },
    );
    const type = answer.headers.get("content-type")?.split(";")[0] ?? "";
    if (!answer.ok || !PICTURE.test(type)) return missing();
    const bytes = await answer.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return missing();
    return new Response(bytes, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=604800, s-maxage=2592000",
        "Content-Security-Policy": "default-src 'none'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return missing();
  }
}
