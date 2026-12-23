import { readVersion, type DesktopVersion } from "../contract.ts";

export const DRAFT_LIMITS = Object.freeze({ subject: 120, message: 4000 });
export type Policy = "privacy" | "terms" | "usage";
export const supportUrl = "https://genyxo.com/support";
// Source: apps/web/app/policies/{privacy-policy,terms-of-service}/page.tsx
// "Prohibited Use" is an anchor in the canonical Terms, not a separate policy.
export const policyUrls: Readonly<Record<Policy, string>> = Object.freeze({
  privacy: "https://genyxo.com/policies/privacy-policy",
  terms: "https://genyxo.com/policies/terms-of-service",
  usage: "https://genyxo.com/policies/terms-of-service#prohibited",
});
export function prepareDraft(
  subject: string,
  message: string,
  build: DesktopVersion | null = null,
): string | null {
  const s = subject.trim();
  const m = message.trim();
  if (
    !s ||
    !m ||
    subject.length > DRAFT_LIMITS.subject ||
    message.length > DRAFT_LIMITS.message
  )
    return null;
  const plain = s + "\n\n" + m.replace(/\r\n?/g, "\n");
  if (!build) return plain;
  try {
    const v = readVersion(build);
    if (v.version.length > 80) return plain;
    return (
      plain +
      "\n\nGenyxo Desktop " +
      v.version +
      " (" +
      v.platform +
      ", " +
      v.channel +
      ")"
    );
  } catch {
    return plain;
  }
}
// Companion to P10 update-policy/index.ts rather than an installation gate.
// This package has no trusted native feed or artifact verification provider.
// A release adding both must replace this with an attested native readiness API.
export function updateReadiness() {
  return Object.freeze({
    state: "channel-not-configured",
    feedChecked: false,
    canInstall: false,
    canRollback: false,
  } as const);
}
