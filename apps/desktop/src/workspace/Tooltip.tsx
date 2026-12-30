import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { placeTip, splitTip, type Tip } from "./tooltip-text";
import "./tooltip.css";

const WAIT = 380;
const NEXT = 300;
const LEAVE = 120;
type Shown = Tip & Readonly<{ owner: Element; id: number }>;

const cut = (owner: Element) =>
  [owner, ...owner.querySelectorAll("*")].some(
    (item) => item.scrollWidth > item.clientWidth + 1 && item.clientWidth > 0,
  );
const plain = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();

function read(owner: Element, title: string): Tip | null {
  const tip = splitTip(owner.getAttribute("data-tip") || title);
  if (!tip.text) return null;
  if (
    owner.getAttribute("aria-expanded") === "true" &&
    owner.hasAttribute("aria-haspopup")
  )
    return null;
  if (
    !tip.keys &&
    owner instanceof HTMLElement &&
    plain(owner.innerText) === plain(tip.text) &&
    !cut(owner)
  )
    return null;
  return tip;
}

export function TooltipLayer() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [leaving, setLeaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let owner: Element | null = null;
    let title = "";
    let open = false;
    let closed = -Infinity;
    let id = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = new MutationObserver((records) => {
      if (records.some((item) => item.attributeName === "data-tip")) {
        clearTimeout(timer);
        return show();
      }
      const next = owner?.getAttribute("title");
      if (!owner || !next) return;
      title = next;
      owner.setAttribute("title", "");
      if (open) show();
    });
    const hide = (at = false) => {
      clearTimeout(timer);
      if (!open) return;
      open = false;
      closed = performance.now();
      if (at) return setShown(null);
      setLeaving(true);
      timer = setTimeout(() => setShown(null), LEAVE);
    };
    const show = () => {
      if (!owner?.isConnected) return hide(true);
      const tip = read(owner, title);
      if (!tip) return hide(true);
      open = true;
      setLeaving(false);
      setShown({ ...tip, owner, id: (id += 1) });
    };
    const release = () => {
      changed.disconnect();
      if (owner?.getAttribute("title") === "" && title)
        owner.setAttribute("title", title);
      owner = null;
      title = "";
    };
    const enter = (next: Element | null, wait: number) => {
      if (next === owner) return;
      const quick = open || performance.now() - closed < NEXT;
      release();
      if (!next) return hide();
      clearTimeout(timer);
      owner = next;
      title = next.getAttribute("title") ?? "";
      if (title) next.setAttribute("title", "");
      changed.observe(next, {
        attributes: true,
        attributeFilter: ["title", "data-tip"],
      });
      timer = setTimeout(show, quick ? 0 : wait);
    };
    const find = (target: EventTarget | null) =>
      target instanceof Element ? target.closest("[title], [data-tip]") : null;
    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.buttons) return;
      enter(find(event.target), WAIT);
    };
    const out = (event: PointerEvent) => {
      if (!event.relatedTarget) enter(null, 0);
    };
    const focus = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.matches(":focus-visible")
      )
        enter(find(event.target), WAIT);
    };
    const blur = () => enter(null, 0);
    const dismiss = () => hide(true);
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", blur);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
    document.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", blur);
    return () => {
      release();
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", blur);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
      document.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !shown) return;
    try {
      if (element.matches(":popover-open")) element.hidePopover();
      element.showPopover();
    } catch {
      return;
    }
    element.style.left = "0px";
    element.style.top = "0px";
    const beside = !!shown.owner.closest(
      ".gx-sidebar .gx-nav, .gx-sidebar .gx-row",
    );
    const { left, top } = placeTip(
      shown.owner.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      beside,
      shown.owner.closest(".gx-browser") !== null,
    );
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  }, [shown]);

  if (!shown) return null;
  return (
    <div
      ref={box}
      className="gx-tip"
      role="tooltip"
      aria-hidden="true"
      popover="manual"
      data-leaving={leaving || undefined}
    >
      <span>{shown.text}</span>
      {shown.keys && <kbd>{shown.keys}</kbd>}
    </div>
  );
}
