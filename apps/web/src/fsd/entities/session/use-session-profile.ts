"use client";
import { useEffect, useSyncExternalStore } from "react";
import { API_BASE_URL } from "@/shared/config";
import { clearSessionCache } from "@/shared/lib/session-cache";

type SessionProfile = {
  name: string;
  email: string;
  avatar: string;
  credits: string;
  role?: string;
  staff?: boolean;
} | null;

let cachedKey = "";
let cachedProfile: SessionProfile = null;
function read(): SessionProfile {
  try {
    if (!localStorage.getItem("authToken")) return null;
    const name = localStorage.getItem("userName") || "";
    const email = localStorage.getItem("userEmail") || "";
    const avatar = localStorage.getItem("userAvatar") || "";
    const credits = localStorage.getItem("userCredits") || "";
    const role = localStorage.getItem("userRole") || "";
    const staff = localStorage.getItem("userStaff") || "";
    const key = [name, email, avatar, credits, role, staff].join("\u0000");
    // useSyncExternalStore needs a stable snapshot between unchanged reads.
    if (key !== cachedKey || !cachedProfile) {
      cachedKey = key;
      cachedProfile = {
        name: name || email.split("@")[0] || "",
        email,
        avatar,
        credits,
        role,
        staff: staff === "true",
      };
    }
    return cachedProfile;
  } catch {
    return null;
  }
}
let subscribers = 0;
let revision = 0;

function updateBalance(event: Event) {
  const amount = (event as CustomEvent<number>).detail;
  if (!Number.isFinite(amount) || !localStorage.getItem("authToken")) return;
  revision++;
  localStorage.setItem("userCredits", String(amount));
  document.dispatchEvent(new Event("genyxo:credits"));
}

function subscribe(callback: () => void) {
  if (++subscribers === 1)
    document.addEventListener("genyxo:balance", updateBalance);
  document.addEventListener("genyxo:session", callback);
  document.addEventListener("genyxo:credits", callback);
  window.addEventListener("storage", callback);
  return () => {
    if (--subscribers === 0)
      document.removeEventListener("genyxo:balance", updateBalance);
    document.removeEventListener("genyxo:session", callback);
    document.removeEventListener("genyxo:credits", callback);
    window.removeEventListener("storage", callback);
  };
}
let inflight: Promise<void> | null = null;
let fetchedAt = 0;
let profileOwner: string | null = null;

/**
 * Loads the signed-in profile once and caches it for instant paint on the
 * next page. Concurrent callers share one request; repeats within 15 seconds
 * reuse the last answer unless forced.
 */
function refreshSessionProfile(force = false): Promise<void> {
  const token = localStorage.getItem("authToken");
  if (!token) return Promise.resolve();
  if (token !== profileOwner) {
    profileOwner = token;
    inflight = null;
    fetchedAt = 0;
  }
  if (inflight) return inflight;
  if (!force && Date.now() - fetchedAt < 15_000) return Promise.resolve();
  const initialRevision = revision;
  inflight = fetch(`${API_BASE_URL}/profile`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  })
    .then(async (response) => {
      if (response.status === 401) {
        clearSessionCache(token);
        return;
      }
      if (!response.ok) return;
      const user = await response.json();
      if (!user || typeof user !== "object" || user.error) return;
      if (token !== localStorage.getItem("authToken")) return;
      const values: Record<string, string> = {
        userName: user.name || "",
        userEmail: user.email || "",
        userAvatar: user.avatar || "",
        ...(initialRevision === revision &&
        user.credits != null &&
        Number.isFinite(Number(user.credits))
          ? { userCredits: String(user.credits) }
          : {}),
        userRole: user.role || "",
        userStaff: user.staff === true ? "true" : "",
      };
      for (const [key, value] of Object.entries(values))
        if (value) localStorage.setItem(key, value);
        else localStorage.removeItem(key);
      document.dispatchEvent(new Event("genyxo:session"));
    })
    .catch(() => {})
    .finally(() => {
      if (profileOwner !== token) return;
      inflight = null;
      fetchedAt = token === localStorage.getItem("authToken") ? Date.now() : 0;
    });
  return inflight;
}

/**
 * Session details for display (name, avatar, credits). The cached copy paints
 * at once; the server copy replaces it on mount and when the tab returns.
 */
export function useSessionProfile() {
  useEffect(() => {
    void refreshSessionProfile();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshSessionProfile();
    };
    const onBalance = (event: Event) => {
      const balance = (event as CustomEvent<number>).detail;
      if (typeof balance !== "number" || !Number.isFinite(balance)) return;
      localStorage.setItem("userCredits", String(balance));
      document.dispatchEvent(new Event("genyxo:credits"));
    };
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("genyxo:balance", onBalance);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("genyxo:balance", onBalance);
    };
  }, []);
  return useSyncExternalStore(subscribe, read, () => null);
}
