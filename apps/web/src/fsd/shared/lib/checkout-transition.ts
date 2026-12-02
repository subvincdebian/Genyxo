// Circular page transition between the credit packs on the home page and the
// /checkout page. Browsers with cross-document View Transitions grow the
// checkout out of the clicked button and shrink it back into the close button
// while the next page is already underneath. Other browsers navigate directly
// and the checkout page plays its own entrance.

const FLAG = "gx-circle-vt";
const MAX_AGE = 10_000;

export type CircleTransitionKind = "gx-open" | "gx-close";

/** Inline head script: applies the flag the previous page left, or skips. */
export const CIRCLE_TRANSITION_SCRIPT = `(function(){if(!("onpagereveal" in window))return;var K=${JSON.stringify(FLAG)};function read(){try{var d=JSON.parse(sessionStorage.getItem(K)||"null");return d&&Date.now()-d.t<${MAX_AGE}?d:null}catch(_){return null}}addEventListener("pageswap",function(e){if(e.viewTransition&&!read())e.viewTransition.skipTransition()});addEventListener("pagereveal",function(e){if(!e.viewTransition)return;var d=read();try{sessionStorage.removeItem(K)}catch(_){}if(!d||matchMedia("(prefers-reduced-motion: reduce)").matches){e.viewTransition.skipTransition();return}var r=document.documentElement;r.style.setProperty("--gx-vt-x",d.x+"px");r.style.setProperty("--gx-vt-y",d.y+"px");e.viewTransition.types.add(d.kind);e.viewTransition.finished.finally(function(){r.style.removeProperty("--gx-vt-x");r.style.removeProperty("--gx-vt-y")})})})();`;

export const CIRCLE_TRANSITION_CSS = `@view-transition{navigation:auto}
html:active-view-transition-type(gx-open)::view-transition-old(root),html:active-view-transition-type(gx-close)::view-transition-new(root){animation:none}
html:active-view-transition-type(gx-open)::view-transition-new(root){animation:gx-vt-grow .68s cubic-bezier(.76,0,.24,1) both}
html:active-view-transition-type(gx-close)::view-transition-old(root){z-index:2;animation:gx-vt-shrink .6s cubic-bezier(.76,0,.24,1) both}
@keyframes gx-vt-grow{from{clip-path:circle(0 at var(--gx-vt-x,50%) var(--gx-vt-y,50%))}to{clip-path:circle(150vmax at var(--gx-vt-x,50%) var(--gx-vt-y,50%))}}
@keyframes gx-vt-shrink{from{clip-path:circle(150vmax at var(--gx-vt-x,50%) var(--gx-vt-y,50%))}to{clip-path:circle(0 at var(--gx-vt-x,50%) var(--gx-vt-y,50%))}}`;

export function supportsCircleTransition(): boolean {
  return typeof window !== "undefined" && "onpagereveal" in window;
}

/** Records where the circle starts or ends, then navigates. */
export function navigateWithCircle(
  href: string,
  kind: CircleTransitionKind,
  point?: { x: number; y: number },
): void {
  const x = point?.x ?? window.innerWidth / 2;
  const y = point?.y ?? window.innerHeight / 2;
  try {
    sessionStorage.setItem(FLAG, JSON.stringify({ kind, x: Math.round(x), y: Math.round(y), t: Date.now() }));
  } catch {
    /* storage is optional: the page simply loads without the circle */
  }
  window.location.assign(href);
}

/**
 * Without cross-document transitions the head script leaves the flag in
 * place; the page reads it once to play the circle itself.
 */
export function takeCircleFlag(kind: CircleTransitionKind): { x: number; y: number } | null {
  try {
    const raw = sessionStorage.getItem(FLAG);
    sessionStorage.removeItem(FLAG);
    const data = JSON.parse(raw || "null") as { kind?: string; x?: number; y?: number; t?: number } | null;
    if (!data || data.kind !== kind || !(Date.now() - Number(data.t) < MAX_AGE)) return null;
    return { x: Number(data.x) || 0, y: Number(data.y) || 0 };
  } catch {
    return null;
  }
}

/** Center of an element, for starting the circle from a button. */
export function centerOf(element: Element | null | undefined): { x: number; y: number } | undefined {
  if (!element) return undefined;
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** Opens the checkout for a pack from anywhere on the site. */
export function openCheckoutPage(packId: number, from?: Element | null): void {
  navigateWithCircle(`/checkout?pack=${encodeURIComponent(String(packId))}`, "gx-open", centerOf(from));
}
