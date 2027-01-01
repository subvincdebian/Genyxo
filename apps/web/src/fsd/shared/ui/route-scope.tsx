import type { ReactNode } from "react";
import { headers } from "next/headers";
import { InitialDocumentScript, RouteScopeMarker, type RouteScopeName } from "./route-scope-marker";

export type { RouteScopeName } from "./route-scope-marker";

// Scopes a route's global stylesheets (gated by scripts/postcss-route-scope.cjs)
// to this page by putting `gx-scope-<name>` on <html>. The inline script sets
// the class while the document is parsed, so the first paint is styled; the
// marker keeps it in sync across client-side navigation. `display: contents`
// keeps the wrapper out of layout.
export function RouteScope({
  name,
  children,
}: {
  name: RouteScopeName;
  children: ReactNode;
}) {
  return (
    <div className={`gx-route-${name}`} style={{ display: "contents" }}>
      <RouteScopeScript name={name} />
      {children}
    </div>
  );
}

// Server-rendered: runs during HTML parsing on a hard load, before the first
// paint; the client marker takes over for navigation.
export async function RouteScopeScript({ name }: { name: RouteScopeName }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const scope = JSON.stringify(`gx-scope-${name}`);
  return <>
    <InitialDocumentScript nonce={nonce} code={`document.documentElement.classList.add(${scope})`} />
    <RouteScopeMarker name={name} />
  </>;
}
