"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  PoliciesToastContainer,
  PoliciesNavbar,
  PoliciesLegalNavWrapper,
  PoliciesLegalContentWrapper,
  PoliciesMobileMenu,
  PoliciesFooter,
} from "@/widgets/policies";
export function PoliciesPage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <PoliciesToastContainer dispatch={dispatch} ready={ready} />
      <PoliciesNavbar dispatch={dispatch} ready={ready} />
      <PoliciesLegalNavWrapper dispatch={dispatch} ready={ready} />
      <PoliciesLegalContentWrapper dispatch={dispatch} ready={ready} />
      <PoliciesMobileMenu dispatch={dispatch} ready={ready} />
      <PoliciesFooter dispatch={dispatch} ready={ready} />
    </>
  );
}
