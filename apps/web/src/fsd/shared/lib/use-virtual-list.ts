"use client";

import { useEffect, useState, type RefObject } from "react";

export interface UseVirtualListOptions {
  count: number;
  itemHeight: number;
  containerRef: RefObject<HTMLElement | null>;
  overscan?: number;
  threshold?: number;
}

export interface VirtualListRange {
  startIndex: number;
  endIndex: number;
  topSpacer: number;
  bottomSpacer: number;
  isVirtualized: boolean;
}

export function useVirtualList({
  count,
  itemHeight,
  containerRef,
  overscan = 8,
  threshold = 40,
}: UseVirtualListOptions): VirtualListRange {
  const enabled = count > threshold;
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;

    const updateMetrics = () => {
      setScrollTop(el.scrollTop);
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight);
      }
    };

    updateMetrics();
    el.addEventListener("scroll", updateMetrics, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateMetrics);
      observer.observe(el);
    }

    return () => {
      el.removeEventListener("scroll", updateMetrics);
      observer?.disconnect();
    };
  }, [enabled, containerRef]);

  if (!enabled) {
    return {
      startIndex: 0,
      endIndex: count,
      topSpacer: 0,
      bottomSpacer: 0,
      isVirtualized: false,
    };
  }

  const visibleCount = Math.max(1, Math.ceil(viewportHeight / itemHeight));
  const firstVisible = Math.floor(scrollTop / itemHeight);
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(count, firstVisible + visibleCount + overscan);

  return {
    startIndex,
    endIndex,
    topSpacer: startIndex * itemHeight,
    bottomSpacer: Math.max(0, (count - endIndex) * itemHeight),
    isVirtualized: true,
  };
}
