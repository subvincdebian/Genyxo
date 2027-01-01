"use client";
import { useServerInsertedHTML } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

export type RouteScopeName =
  | "home"
  | "profile"
  | "sign-in"
  | "share"
  | "workspace";

// Several mounted markers may share a scope during a navigation; the class
// leaves <html> only when the last one unmounts.
const mounted = new Map<string, number>();

export function InitialDocumentScript({ code, nonce }: { code: string; nonce?: string }) {
  // Only the initial HTML needs a script. Streaming may flush more than once.
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: code }} />;
  });
  return null;
}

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
  return null;
}
