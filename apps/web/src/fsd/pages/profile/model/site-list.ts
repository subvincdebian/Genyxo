const HOST =
  /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d-]{2,63}$/;

export function siteHost(value: string): string | null {
  const text = value.trim().toLowerCase();
  if (!text) return null;
  try {
    const { hostname } = new URL(
      /^https?:\/\//.test(text) ? text : `https://${text}`,
    );
    const host = hostname.replace(/^www\./, "").replace(/\.$/, "");
    return HOST.test(host) ? host : null;
  } catch {
    return null;
  }
}
export const readHosts = (value: string): readonly string[] => [
  ...new Set(value.split(/[\s,;"]+/).flatMap((part) => siteHost(part) ?? [])),
];
