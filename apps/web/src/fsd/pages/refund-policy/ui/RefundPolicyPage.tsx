"use client";
import { useController } from "@/shared/lib/use-controller";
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

const loadController = () =>
  import("../model/initialize").then((module) => module.default);

export function RefundPolicyPage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = useController(loadController);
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
