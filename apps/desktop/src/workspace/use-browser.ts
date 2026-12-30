import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { encode } from "./attachments";
import type { Area, BrowserKey } from "./browser-api";
import { browserStore } from "./browser-instance";
import type { BrowserTabState } from "./browser-store";
import type { SideTab } from "./side-tabs";

export const MOVED = "gx-moved";
const SETTLE = 420;
const FADE = 90;

export function useBrowserTabs(
  tabs: readonly SideTab[],
): ReadonlyMap<string, BrowserTabState> {
  const ids = tabs.flatMap((tab) => (tab.kind === "browser" ? [tab.id] : []));
  const face = useSyncExternalStore(browserStore.subscribe, () =>
    JSON.stringify(
      ids.map((id) => {
        const { title, url, icon, loading } = browserStore.get(id);
        return [title, url, icon, loading];
      }),
    ),
  );
  const list = ids.join();
  return useMemo(() => {
    void face;
    return new Map(
      list
        .split(",")
        .filter(Boolean)
        .map((id) => [id, browserStore.get(id)]),
    );
  }, [face, list]);
}

export function useBrowserKeys(handle: (tab: string, key: BrowserKey) => void) {
  const latest = useRef(handle);
  useEffect(() => {
    latest.current = handle;
  });
  useEffect(() => {
    browserStore.onKey = (tab, key) => latest.current(tab, key);
    return () => {
      browserStore.onKey = () => {};
    };
  }, []);
}

const boxOf = (element: Element): Area => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
};
const same = (left: Area | null, right: Area) =>
  left?.x === right.x &&
  left.y === right.y &&
  left.width === right.width &&
  left.height === right.height;

const floating = "dialog[open], :popover-open:not(.gx-tip, .gx-notices)";
const meets = (area: Area) =>
  [...document.querySelectorAll(floating)].some((item) => {
    if (item instanceof HTMLDialogElement && item.matches(":modal"))
      return true;
    const box = item.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.left < area.x + area.width &&
      box.right > area.x &&
      box.top < area.y + area.height &&
      box.bottom > area.y
    );
  });

export function usePagePlace(
  tab: string,
  shown: boolean,
  live: boolean,
  frame: RefObject<HTMLElement | null>,
  scale = 1,
): string | null {
  const [still, setStill] = useState<string | null>(null);
  const factor = useRef(scale);
  useLayoutEffect(() => {
    factor.current = scale;
    window.dispatchEvent(new Event(MOVED));
  }, [scale]);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || !shown || !live) return;
    let last: Area | null = null;
    let zoomed = 0;
    let covered = false;
    let turn = 0;
    let until = 0;
    let request = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const put = () => {
      const area = boxOf(element);
      if (area.width < 2 || area.height < 2) return;
      if (same(last, area) && zoomed === factor.current) return;
      last = area;
      zoomed = factor.current;
      if (!covered) void browserStore.place(tab, area, zoomed);
    };
    const follow = () => {
      put();
      request = performance.now() < until ? requestAnimationFrame(follow) : 0;
    };
    const moving = () => {
      until = performance.now() + SETTLE;
      if (!request) request = requestAnimationFrame(follow);
    };
    const cover = async () => {
      covered = true;
      turn += 1;
      const now = turn;
      clearTimeout(timer);
      const bytes = await browserStore.picture(tab).catch(() => null);
      if (now !== turn) return;
      if (bytes) {
        const image = `data:image/jpeg;base64,${encode(bytes)}`;
        const ready = new Image();
        ready.src = image;
        await ready.decode().catch(() => {});
        if (now !== turn) return;
        setStill(image);
        await new Promise((done) => requestAnimationFrame(done));
        if (now !== turn) return;
      }
      void browserStore.place(tab, null, zoomed || 1);
    };
    const uncover = () => {
      covered = false;
      turn += 1;
      const area = last ?? boxOf(element);
      void browserStore.place(tab, area, zoomed || 1).then(() => {
        if (covered) return;
        timer = setTimeout(() => setStill(null), FADE);
      });
    };
    const check = () => {
      const over = last !== null && meets(last);
      if (over && !covered) void cover();
      else if (!over && covered) uncover();
    };
    const later = () => requestAnimationFrame(check);
    const closing = () => setTimeout(check, 190);
    const toggled = (event: Event) => {
      const open = (event as ToggleEvent).newState === "open";
      if (open) later();
      else closing();
    };
    const sizes = new ResizeObserver(moving);
    sizes.observe(element);
    sizes.observe(document.body);
    const dialogs = new MutationObserver(() => {
      later();
      closing();
    });
    dialogs.observe(document.body, {
      attributes: true,
      attributeFilter: ["open", "data-at", "data-side", "data-sidebar"],
      subtree: true,
    });
    dialogs.observe(document.body, { childList: true });
    document.addEventListener("toggle", toggled, true);
    window.addEventListener("resize", moving);
    document.addEventListener("transitionrun", moving);
    window.addEventListener(MOVED, put);
    put();
    moving();
    check();
    return () => {
      turn += 1;
      covered = true;
      clearTimeout(timer);
      cancelAnimationFrame(request);
      sizes.disconnect();
      dialogs.disconnect();
      document.removeEventListener("toggle", toggled, true);
      window.removeEventListener("resize", moving);
      document.removeEventListener("transitionrun", moving);
      window.removeEventListener(MOVED, put);
      setStill(null);
      browserStore.leave(tab);
    };
  }, [frame, live, shown, tab]);
  return still;
}
