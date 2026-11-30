"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

// The interactive workspace preview (and its WebGL orb) is the heaviest part of
// the landing page, so it stays out of the first bundle and off the first
// paint: it mounts once the page is idle after load, or earlier if the visitor
// is already close to it. Mounting while idle keeps its hydration away from the
// first scroll. The placeholder has the preview's exact size, so nothing shifts.

const loadDemo = () => import("./HomeWorkspaceDemo").then(module => module.HomeWorkspaceDemo);
const HomeWorkspaceDemo = dynamic(loadDemo, { ssr: false, loading: () => <DemoPlaceholder /> });

export function LazyWorkspaceDemo() {
  const anchor = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = anchor.current;
    if (!element) return;
    const idle = "requestIdleCallback" in window;
    // Large screens mount on idle (away from the first scroll); phones and
    // tablets only prefetch the chunk and mount once the preview is near.
    const roomy = matchMedia("(min-width: 851px) and (pointer: fine)").matches;
    const mount = () => void loadDemo().then(() => { if (roomy) setNear(true); });
    const id = idle ? window.requestIdleCallback(mount, { timeout: 3000 }) : window.setTimeout(mount, 1800);
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      setNear(true);
    // The lite tier (phones, tablets, low-power devices) mounts only once the
    // preview is on screen, so its render never lands in the first seconds.
    }, document.documentElement.classList.contains("gx-lite") ? { threshold: .12 } : { rootMargin: "35% 0px" });
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (idle) window.cancelIdleCallback(id); else window.clearTimeout(id);
    };
  }, []);
  return <div ref={anchor} className="gxd-slot">{near ? <HomeWorkspaceDemo /> : <DemoPlaceholder />}</div>;
}

function DemoPlaceholder() {
  return <div className="gxd-placeholder" aria-hidden="true">
    <span className="gxd-placeholder-side"><i /><i /><i /><i /><i /></span>
    <span className="gxd-placeholder-main"><i /><i /><i /></span>
  </div>;
}
