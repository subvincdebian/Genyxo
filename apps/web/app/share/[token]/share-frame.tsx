import type { ReactNode } from "react";
import Link from "next/link";
import { Localized } from "@/shared/i18n";
import { SafeImage } from "@/shared/ui/SafeImage";
import { RouteScopeScript } from "@/shared/ui/route-scope";
import "./share.css";

export function ShareFrame({ children }: { children: ReactNode }) {
  return (
    <div className="gx-share gx-route-share">
      <RouteScopeScript name="share" />
      <header className="gx-share-bar">
        <Link href="/" className="gx-share-brand">
          <SafeImage src="/images/logo.svg" alt="" width={26} height={26} />
          <span>Genyxo</span>
        </Link>
        <Link href="/chat" className="gx-share-cta">
          <Localized as="span" translationKey="share.try">Try Genyxo</Localized>
        </Link>
      </header>
      {children}
    </div>
  );
}
