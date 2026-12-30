import { api } from "./api";
import { webUrl } from "./browser-address";
import { browserSettings, hasBrowser } from "./browser-instance";
import { signal } from "./signals";

export function openLink(url: string) {
  if (hasBrowser && browserSettings.get().inside && webUrl(url))
    signal("browser-url", url);
  else void api.openLink(url).catch(() => {});
}
