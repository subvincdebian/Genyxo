"use client";

import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useLanguage } from "@/shared/i18n";
import { prefersReducedMotion } from "@/shared/lib/motion";
import styles from "./checkout.module.css";

const compact = "(max-width: 920px)";

function subscribe(update: () => void) {
  const media = window.matchMedia(compact);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export function openReview(dialog: HTMLDialogElement | null) {
  if (!dialog || dialog.open) return;
  window.history.pushState({ gxReview: true }, "", window.location.href);
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector("section")?.scrollTo(0, 0);
}

export function OrderReview({
  children,
  dialogRef,
  footer,
}: {
  footer: ReactNode;
  children: ReactNode;
  dialogRef: RefObject<HTMLDialogElement | null>;
}) {
  const { t } = useLanguage();
  const mobile = useSyncExternalStore(
    subscribe,
    () => matchMedia(compact).matches,
    () => false,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    // Give the sheet its own history entry so Back returns to the selected pack.
    if (!dialog) {
      if (window.history.state?.gxReview && !matchMedia(compact).matches)
        window.history.back();
      return;
    }
    const sync = () => {
      if (window.history.state?.gxReview) {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.close();
      }
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [mobile, dialogRef]);

  const release = useRef<(() => void) | null>(null);
  const dismiss = () => release.current?.();

  useEffect(() => {
    const sheet = dialogRef.current;
    if (!sheet) return;
    const controls = bindGestures(sheet);
    release.current = controls.dismiss;
    return () => {
      release.current = null;
      controls.dispose();
    };
  }, [mobile, dialogRef]);

  const title = (
    <h2 id="order-title">{t("checkout.summary", "Order summary")}</h2>
  );
  if (!mobile)
    return (
      <aside className={styles.summary} aria-labelledby="order-title">
        <div className={styles.summaryCard}>
          {title}
          {children}
        </div>
        {footer}
      </aside>
    );

  return (
    <dialog
      ref={dialogRef}
      className={styles.sheet}
      aria-labelledby="order-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientY < box.top ||
          event.clientX < box.left ||
          event.clientX > box.right
        )
          dismiss();
      }}
    >
      <div className={styles.sheetHeader}>
        {title}
        <button
          type="button"
          className={styles.dismiss}
          aria-label={t("checkout.dismiss", "Close order summary")}
          onClick={dismiss}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {children}
      {footer}
    </dialog>
  );
}

function dismissReview(sheet: HTMLDialogElement) {
  if (!sheet.open || sheet.dataset.closing) return;
  sheet.dataset.closing = "true";
  if (window.history.state?.gxReview) window.history.back();
  else sheet.close();
}

type Sample = { y: number; time: number };

// Own only downward gestures at the scroll boundary. Leave links, controls,
// text selection and ordinary scrolling to the browser.
function bindGestures(sheet: HTMLDialogElement) {
  let gesture: {
    x: number;
    y: number;
    origin: number;
    header: boolean;
    samples: Sample[];
  } | null = null;
  const events = new AbortController();
  const options = { signal: events.signal };

  let frame = 0;
  let offset = 0;

  function currentOffset() {
    const transform = getComputedStyle(sheet).transform;
    return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
  }

  function paint(y: number) {
    offset = y;
    sheet.style.setProperty("--pull", y + "px");
    sheet.style.setProperty(
      "--shade",
      String(0.62 * Math.max(0, 1 - Math.max(0, y) / sheet.offsetHeight)),
    );
  }

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    offset = 0;
    gesture = null;
    delete sheet.dataset.dragging;
    sheet.style.removeProperty("--pull");
    sheet.style.removeProperty("--shade");
  }

  // Critically damped spring, evaluated from release time rather than frame
  // count. Keep the native modal and history entry alive until it lands.
  function settle(closing: boolean, velocity = 0) {
    gesture = null;
    cancelAnimationFrame(frame);
    if (!sheet.open || prefersReducedMotion()) {
      reset();
      if (closing) dismissReview(sheet);
      return;
    }
    if (!sheet.dataset.dragging) {
      // A tap on Close can arrive before the opening transition has ended.
      offset = currentOffset();
    }
    sheet.dataset.dragging = "true";
    paint(offset);
    const target = closing ? sheet.offsetHeight : 0;
    const delta = offset - target;
    const omega = closing ? 26 : 21;
    const v = Math.min(3600, Math.max(-3600, velocity * 1000));
    const startTime = performance.now();
    function step(now: number) {
      const t = Math.max(0, now - startTime) / 1000;
      const y =
        target + (delta + (v + omega * delta) * t) * Math.exp(-omega * t);
      if (
        (closing ? y >= target - 1 : Math.abs(y) < 0.5 && t > 0.08) ||
        t > 0.55
      ) {
        frame = 0;
        if (closing) {
          paint(target);
          dismissReview(sheet);
        } else {
          paint(0);
          reset();
        }
        return;
      }
      paint(Math.max(-10, y));
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  }

  function start(
    target: EventTarget | null,
    x: number,
    y: number,
    time: number,
  ) {
    if (
      !(target instanceof Element) ||
      sheet.dataset.closing ||
      target === sheet ||
      target.closest("button,a,input,select")
    )
      return;
    const header = !!target.closest(`.${styles.sheetHeader}`);
    if (
      !header &&
      (sheet.scrollTop > 0 ||
        (sheet.querySelector("section")?.scrollTop ?? 0) > 0)
    )
      return;
    if (!sheet.dataset.dragging && header) {
      const initial = currentOffset();
      if (initial > 1) {
        sheet.dataset.dragging = "true";
        paint(initial);
      }
    }
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    gesture = { x, y, origin: offset, header, samples: [{ y, time }] };
  }

  function move(x: number, y: number, time: number) {
    if (!gesture || !sheet.open) return false;
    const distance = y - gesture.y;
    if (!sheet.dataset.dragging) {
      if (Math.abs(distance) < 4 && Math.abs(x - gesture.x) < 4) return false;
      if (
        Math.abs(x - gesture.x) > Math.abs(distance) ||
        (!gesture.header && distance < 0)
      ) {
        gesture = null;
        return false;
      }
      sheet.dataset.dragging = "true";
    }
    gesture.samples = gesture.samples.filter(
      (point) => time - point.time <= 100,
    );
    gesture.samples.push({ y, time });
    const position = gesture.origin + distance;
    const pull =
      position >= 0
        ? position
        : prefersReducedMotion()
          ? 0
          : -10 * Math.tanh(-position / 80);
    paint(pull);
    return true;
  }

  function finish(y: number, time: number) {
    if (!gesture) return;
    if (!sheet.dataset.dragging) return reset();
    const distance = y - gesture.y;
    const recent = gesture.samples.find((point) => time - point.time <= 100);
    const speed = recent ? (y - recent.y) / Math.max(1, time - recent.time) : 0;
    const reversing = distance < -20 || speed < -0.5;
    settle(
      !reversing &&
        (offset > sheet.offsetHeight * 0.22 || (distance > 40 && speed > 0.65)),
      speed,
    );
  }

  const cancel = () => {
    if (gesture) settle(false);
  };

  sheet.addEventListener(
    "close",
    () => {
      delete sheet.dataset.closing;
      reset();
    },
    options,
  );
  sheet.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "touch" || !e.isPrimary || e.button !== 0) return;
      start(e.target, e.clientX, e.clientY, e.timeStamp);
      if (gesture?.header) sheet.setPointerCapture(e.pointerId);
    },
    options,
  );
  sheet.addEventListener(
    "pointermove",
    (e) => {
      if (
        e.pointerType !== "touch" &&
        e.buttons === 1 &&
        move(e.clientX, e.clientY, e.timeStamp)
      )
        sheet.setPointerCapture(e.pointerId);
    },
    options,
  );
  sheet.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType !== "touch") finish(e.clientY, e.timeStamp);
    },
    options,
  );
  sheet.addEventListener(
    "lostpointercapture",
    (event) => {
      if (event.pointerType !== "touch") cancel();
    },
    options,
  );

  sheet.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return cancel();
      const point = e.touches[0];
      start(e.target, point.clientX, point.clientY, e.timeStamp);
    },
    { ...options, passive: true },
  );
  sheet.addEventListener(
    "touchmove",
    (e) => {
      if (!e.cancelable || e.touches.length !== 1) return cancel();
      const point = e.touches[0];
      if (move(point.clientX, point.clientY, e.timeStamp)) e.preventDefault();
    },
    { ...options, passive: false },
  );
  sheet.addEventListener(
    "touchend",
    (e) => finish(e.changedTouches[0].clientY, e.timeStamp),
    options,
  );
  sheet.addEventListener("touchcancel", cancel, options);
  return {
    dismiss: () => settle(true),
    dispose() {
      events.abort();
      reset();
    },
  };
}
