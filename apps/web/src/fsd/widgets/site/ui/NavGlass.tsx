"use client";
import { useEffect, useRef } from "react";

// Neutral red/green in the centre. Only the rounded rim offsets background
// samples, by at most three pixels along the normal of the capsule.
function lensMap() {
  const canvas = document.createElement("canvas");
  const width = (canvas.width = 480);
  const height = (canvas.height = 64);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const pixels = ctx.createImageData(width, height);
  const r = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - Math.min(width - r, Math.max(r, x));
      const dy = y - r;
      const distance = Math.hypot(dx, dy);
      const inset = r - distance;
      const offset =
        inset > 0 && inset < 10
          ? (127 * Math.sin((Math.PI * inset) / 10)) / distance
          : 0;
      const i = (y * width + x) * 4;
      pixels.data[i] = 128 - dx * offset;
      pixels.data[i + 1] = 128 - dy * offset;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

export function NavGlass() {
  const map = useRef<SVGFEImageElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = glass.current;
    const image = map.current;
    if (
      !layer ||
      !image ||
      document.documentElement.classList.contains("gx-lite")
    )
      return;
    const enabled = matchMedia(
      "(min-width:901px) and (pointer:fine) and (prefers-reduced-motion:no-preference)",
    );
    // CSS.supports alone accepts URL syntax even in engines without SVG backdrop filters.
    if (
      !/Chrom(?:e|ium)\//.test(navigator.userAgent) ||
      !CSS.supports("backdrop-filter", "url(#gx-lens) blur(24px)")
    )
      return;
    const sync = () => {
      if (enabled.matches && !image.hasAttribute("href")) {
        const url = lensMap();
        if (url) image.setAttribute("href", url);
      }
      layer.toggleAttribute(
        "data-lens",
        enabled.matches && image.hasAttribute("href"),
      );
    };
    sync();
    enabled.addEventListener("change", sync);
    return () => enabled.removeEventListener("change", sync);
  }, []);
  return (
    <>
      <svg
        width="0"
        height="0"
        aria-hidden="true"
        style={{ position: "absolute" }}
      >
        <defs>
          <filter
            id="gx-lens"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feImage
              ref={map}
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              result="offsets"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="offsets"
              scale="6"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>
      <div className="gx-nav-glass" ref={glass} aria-hidden="true" />
    </>
  );
}
