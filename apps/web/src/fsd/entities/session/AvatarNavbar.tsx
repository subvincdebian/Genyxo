"use client";
import { useRouter } from "next/navigation";
import { AvatarNavbar as Navbar } from "@/shared/ui/AvatarNavbar";
import type { AccountDropdownProfile } from "@/shared/ui/account-dropdown";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { useSessionProfile } from "./use-session-profile";
import { NavUsername } from "./nav-username";
import { signOutSession } from "./sign-out";
import { useUnreadCount } from "./use-unread-count";
export function AvatarNavbar({
  ready = true,
  disabled = false,
  profile: freshProfile,
  onNavigate,
  onSignOut = signOutSession,
}: {
  ready?: boolean;
  disabled?: boolean;
  profile?: AccountDropdownProfile;
  onNavigate?: (url: string) => void;
  onSignOut?: () => void;
}) {
  const cached = useSessionProfile();
  const profile = freshProfile || cached;
  const { t } = useLanguage();
  const router = useRouter();
  const authenticated = Boolean(profile);
  const unreadCount = useUnreadCount(authenticated);
  return (
    <Navbar
      profile={profile}
      unreadCount={unreadCount}
      disabled={!ready || disabled}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      guest={
        <button
          key="guest"
          type="button"
          disabled={!ready}
          className="login-btn chat-auth-btn"
          id="loginBtn"
          aria-label={t("nav.login", "Register / Login")}
          onClick={() => router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)}
        >
          <WorkspaceIcon name="user" size={18} />
          <NavUsername id="navUsername">
            {t("nav.login", "Register / Login")}
          </NavUsername>
          <span className="gx-mobile-login-label" aria-hidden="true">
            {t("nav.sign_in", "Sign in")}
          </span>
        </button>
      }
    />
  );
}
