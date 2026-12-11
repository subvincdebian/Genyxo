"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  TermsOfServiceToastContainer,
  TermsOfServiceOverlay,
  TermsOfServiceNavbar,
  TermsOfServiceLegalNavWrapper,
  TermsOfServicePrivacyLayout,
  TermsOfServiceFooter,
} from "@/widgets/terms-of-service";
export function TermsOfServicePage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <TermsOfServiceToastContainer dispatch={dispatch} ready={ready} />
      <TermsOfServiceOverlay dispatch={dispatch} ready={ready} />
      <TermsOfServiceNavbar dispatch={dispatch} ready={ready} />
      <TermsOfServiceLegalNavWrapper dispatch={dispatch} ready={ready} />
      <TermsOfServicePrivacyLayout dispatch={dispatch} ready={ready} />
      <TermsOfServiceFooter dispatch={dispatch} ready={ready} />
    </>
  );
}
