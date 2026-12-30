export const SESSION_MARKER_PREFIX = "gx-cookie.";

/** Clear only the display cache for the rejected session, never drafts or preferences. */
export function clearSessionCache(owner: string | null) {
  if (localStorage.getItem("authToken") !== owner) return;
  for (const key of [
    "authToken",
    "userName",
    "userEmail",
    "userAvatar",
    "userCredits",
    "userRole",
    "userStaff",
    "userId",
  ])
    localStorage.removeItem(key);
  document.dispatchEvent(new Event("genyxo:session"));
}
