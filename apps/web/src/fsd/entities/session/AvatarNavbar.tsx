"use client";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/shared/lib/use-hydrated";
import { useEffect, useState } from "react";
import { AvatarNavbar as Navbar } from "@/shared/ui/AvatarNavbar";
import type { AccountDropdownProfile } from "@/shared/ui/account-dropdown";
import { API_BASE_URL } from "@/shared/config";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { useSessionProfile } from "./use-session-profile";
import { NavUsername } from "./nav-username";
import { signOutSession } from "./sign-out";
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
  const router = useRouter();
  const hydrated = useHydrated();
  const cached = useSessionProfile();
  const profile = freshProfile || cached;
  const { t } = useLanguage();
  const authenticated = Boolean(profile);
  const [unreadCount, setUnreadCount] = useState<number>();
  useEffect(() => {
    if (!authenticated) return;
    let request: AbortController | undefined;
    const channel =
      typeof BroadcastChannel === "function"
        ? new BroadcastChannel("genyxo:notification-changes")
        : null;
    const load = () => {
      request?.abort();
      const token = localStorage.getItem("authToken");
      if (!token) return;
      request = new AbortController();
      const { signal } = request;
      void fetch(`${API_BASE_URL}/notifications/unread-count`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal,
      })
        .then(async (response) => {
          if (response.ok) {
            const data = await response.json();
            if (!signal.aborted && Number.isFinite(data.count))
              setUnreadCount(data.count);
          }
        })
        .catch(() => {});
    };
    const update = (event: Event) => {
      const count = (event as CustomEvent<{ count: number }>).detail?.count;
      if (Number.isFinite(count)) {
        request?.abort();
        setUnreadCount(count);
      }
    };
    const read = (event: Event) => {
      const all = (event as CustomEvent<{ all: boolean }>).detail?.all;
      setUnreadCount((count) => (all ? 0 : count && count - 1));
      load();
      channel?.postMessage("read");
    };
    if (channel)
      channel.onmessage = () =>
        document.dispatchEvent(new Event("genyxo:notifications-resync"));
    load();
    document.addEventListener("genyxo:notifications-read", read);
    document.addEventListener("genyxo:notification", load);
    document.addEventListener("genyxo:account-open", load);
    document.addEventListener("genyxo:unread-count", update);
    document.addEventListener("genyxo:notifications-resync", load);
    return () => {
      request?.abort();
      channel?.close();
      document.removeEventListener("genyxo:notifications-read", read);
      document.removeEventListener("genyxo:notification", load);
      document.removeEventListener("genyxo:account-open", load);
      document.removeEventListener("genyxo:unread-count", update);
      document.removeEventListener("genyxo:notifications-resync", load);
    };
  }, [authenticated]);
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
          disabled={!ready || !hydrated}
          className="login-btn chat-auth-btn"
          id="loginBtn"
          onClick={() => {
            const { pathname, search, hash } = window.location;
            const next = pathname + search + hash;
            router.push(`/sign-in?next=${encodeURIComponent(next)}`);
          }}
          aria-label={t("nav.login", "Register / Login")}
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
