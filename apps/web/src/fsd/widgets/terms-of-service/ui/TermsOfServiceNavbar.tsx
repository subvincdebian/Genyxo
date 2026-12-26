"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { LegalMenu } from "@/shared/ui/LegalMenu";
import type { SyntheticEvent } from "react";
import { AvatarNavbar } from "@/entities/session";

import { Localized } from "@/shared/i18n";
export function TermsOfServiceNavbar({
  ready,
}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  return (
    <nav className="navbar">
      {"\n        "}
      <div className="nav-container">
        {"\n            "}
        <LegalMenu />
        {"\n\n            "}
        <div className="left-side">
          {"\n                "}
          <div className="nav-logo">
            {"\n                    "}
            <a
              href="/"
              style={{
                textDecoration: "none",
                color: "inherit",
                display: "flex",
                gap: "0.5rem",
                alignItems: "center",
              }}
            >
              {"\n                        "}
              <SafeImage
                src="/images/logo.svg"
                width="40"
                height="40"
                fetchPriority="high"
                className="logo-icon"
                alt="Logo"
              />
              {"\n                    "}
              <span>{"Genyxo"}</span>
              {"\n                    "}
            </a>
            {"\n                "}
          </div>
          {"\n            "}
        </div>
        {"\n\n            "}
        <div className="right-side">
          {"\n                "}
          <div className="nav-links">
            {"\n                    "}
            <Localized
              as="a"
              translationKey="nav.home"
              href="/"
              className="nav-link"
              data-i18n="nav.home"
              aria-label="Back To Home"
            >
              {"Home"}
            </Localized>
            {"\n                    "}
            <Localized
              as="a"
              translationKey="nav.chat"
              href="/chat"
              className="nav-link"
              data-i18n="nav.chat"
            >
              {"Chat"}
            </Localized>
            {"\n                "}
          </div>
          {"\n                "}
          <AvatarNavbar ready={ready} />
          {"\n            "}
        </div>
        {"\n        "}
      </div>
      {"\n    "}
    </nav>
  );
}
