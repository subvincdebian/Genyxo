import { prefersReducedMotion } from "./motion";

type Sample = { y: number; time: number };

// Own only downward gestures at the scroll boundary. Leave links, controls,
// text selection and ordinary scrolling to the browser.
export function bindGestures(
  sheet: HTMLDialogElement,
  headerClass: string,
  onDismiss: (sheet: HTMLDialogElement) => void,
) {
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
    const reveal = Math.max(0, 1 - Math.max(0, y) / sheet.offsetHeight);
    sheet.style.setProperty("--shade", String(0.62 * reveal));
    sheet.style.setProperty("--sheet-reveal", String(reveal));
  }

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    offset = 0;
    gesture = null;
    delete sheet.dataset.dragging;
    sheet.style.removeProperty("--pull");
    sheet.style.removeProperty("--shade");
    sheet.style.removeProperty("--sheet-reveal");
  }

  // Critically damped spring, evaluated from release time rather than frame
  // count. Keep the native modal and any history entry alive until it lands.
  function settle(closing: boolean, velocity = 0) {
    gesture = null;
    cancelAnimationFrame(frame);
    if (!sheet.open || prefersReducedMotion()) {
      reset();
      if (closing) onDismiss(sheet);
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
          onDismiss(sheet);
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
    const header = !!target.closest(`.${headerClass}`);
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
