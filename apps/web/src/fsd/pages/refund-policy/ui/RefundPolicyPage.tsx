"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  TermsOfServiceToastContainer,
  TermsOfServiceOverlay,
  TermsOfServiceNavbar,
  TermsOfServiceFooter,
} from "@/widgets/terms-of-service";
import {
  RefundPolicyLegalNavWrapper,
  RefundPolicyLayout,
} from "@/widgets/refund-policy";

export function RefundPolicyPage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <TermsOfServiceToastContainer dispatch={dispatch} ready={ready} />
      <TermsOfServiceOverlay dispatch={dispatch} ready={ready} />
      <TermsOfServiceNavbar dispatch={dispatch} ready={ready} />
      <RefundPolicyLegalNavWrapper ready={ready} />
      <RefundPolicyLayout dispatch={dispatch} />
      <TermsOfServiceFooter dispatch={dispatch} ready={ready} />
    </>
  );
}
