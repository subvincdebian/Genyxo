"use client";
import { useHydrated } from "@/shared/lib/use-hydrated";
import { useLayoutEffect } from "react";

export type RouteScopeName =
  | "home"
  | "profile"
  | "notifications"
  | "admin"
  | "policies"
  | "dashboard"
  | "sign-in"
  | "share"
  | "workspace";

// Several mounted markers may share a scope during a navigation; the class
// leaves <html> only when the last one unmounts.
const mounted = new Map<string, number>();

export function RouteScopeMarker({ name }: { name: RouteScopeName }) {
  const hydrated = useHydrated();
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
  // Only the initial HTML needs a parser-time script. On client navigation
  // the layout effect applies the class before paint.
  if (hydrated) return null;
  return <script dangerouslySetInnerHTML={{
    __html: `document.documentElement.classList.add(${JSON.stringify(scope)})`,
  }} />;
}
