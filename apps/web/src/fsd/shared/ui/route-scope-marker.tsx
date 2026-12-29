"use client";
import { useLayoutEffect } from "react";

export type RouteScopeName =
  | "home"
  | "profile"
  | "sign-in"
  | "share"
  | "workspace";

// Several mounted markers may share a scope during a navigation; the class
// leaves <html> only when the last one unmounts.
const mounted = new Map<string, number>();

export function RouteScopeMarker({ name }: { name: RouteScopeName }) {
  const scope = `gx-scope-${name}`;
  useLayoutEffect(() => {
    const root = document.documentElement;
    mounted.set(scope, (mounted.get(scope) ?? 0) + 1);
    root.classList.add(scope);
    return () => {
      const left = (mounted.get(scope) ?? 1) - 1;
      mounted.set(scope, left);
      if (!left) root.classList.remove(scope);
    };
  }, [scope]);
  // RouteScopeScript already provides the nonce-bearing first-paint script.
  return null;
}
