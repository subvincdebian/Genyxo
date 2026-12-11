"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  FaqToastContainer,
  FaqOverlay,
  FaqNavbar,
  FaqLegalNavWrapper,
  FaqPrivacyLayout,
  FaqFooter,
} from "@/widgets/faq";
export function FaqPage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <FaqToastContainer dispatch={dispatch} ready={ready} />
      <FaqOverlay dispatch={dispatch} ready={ready} />
      <FaqNavbar dispatch={dispatch} ready={ready} />
      <FaqLegalNavWrapper dispatch={dispatch} ready={ready} />
      <FaqPrivacyLayout dispatch={dispatch} ready={ready} />
      <FaqFooter dispatch={dispatch} ready={ready} />
    </>
  );
}
