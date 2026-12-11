"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  PrivacyPolicyToastContainer,
  PrivacyPolicySidebarOverlay,
  PrivacyPolicyNavbar,
  PrivacyPolicyLegalNavWrapper,
  PrivacyPolicyPrivacyLayout,
  PrivacyPolicyFooter,
} from "@/widgets/privacy-policy";
export function PrivacyPolicyPage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <PrivacyPolicyToastContainer dispatch={dispatch} ready={ready} />
      <PrivacyPolicySidebarOverlay dispatch={dispatch} ready={ready} />
      <PrivacyPolicyNavbar dispatch={dispatch} ready={ready} />
      <PrivacyPolicyLegalNavWrapper dispatch={dispatch} ready={ready} />
      <PrivacyPolicyPrivacyLayout dispatch={dispatch} ready={ready} />
      <PrivacyPolicyFooter dispatch={dispatch} ready={ready} />
    </>
  );
}
