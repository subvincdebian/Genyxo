export function adminHost() {
  const host = process.env.ADMIN_HOST?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9.-]+(?::\d+)?$/.test(host)) return null;
  return `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}`;
}
