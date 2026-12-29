"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import type { SyntheticEvent } from "react";

import { Localized } from "@/shared/i18n";
export function TermsOfServiceFooter({}: {
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  return (
    <footer
      className="footer animate-active"
      style={{ animation: "fadeInUp 1s ease", marginTop: "150px" }}
    >
      {"\n        "}
      <div className="footer-content">
        {"\n            "}
        <div className="footer-section">
          {"\n                "}
          <span className="footer-logo">
            {"\n                    "}
            <SafeImage
              src="/images/logo.svg"
              width="40"
              height="40"
              fetchPriority="high"
              className="logo-icon"
              alt="Logo"
            />
            {"\n                    "}
            <h3 className="footer-logo-title">{"Genyxo"}</h3>
            {"\n                "}
          </span>
          {"\n                "}
          <Localized
            as="p"
            translationKey="footer.desc_1"
            data-i18n="footer.desc_1"
          >
            {"Manual access to the latest AI models in one place."}
          </Localized>
          {"\n                "}
          <Localized
            as="p"
            translationKey="footer.desc_2"
            data-i18n="footer.desc_2"
          >
            {"Fast, transparent, no overpayments."}
          </Localized>
          {"\n                \n                "}
          {"\n            "}
        </div>
        {"\n\n            "}
        <div className="footer-section">
          {"\n                "}
          <Localized
            as="h3"
            translationKey="footer.legal_title"
            data-i18n="footer.legal_title"
          >
            {"Legal & Help"}
          </Localized>
          {"\n                "}
          <ul className="footer-links">
            {"\n                    "}
            <li>
              <Localized
                as="a"
                translationKey="footer.privacy"
                href="/policies/privacy-policy"
                data-i18n="footer.privacy"
              >
                {"Privacy Policy"}
              </Localized>
            </li>
            {"\n                    "}
            <li>
              <Localized
                as="a"
                translationKey="footer.terms"
                href="/policies/terms-of-service"
                data-i18n="footer.terms"
              >
                {"Terms of Service"}
              </Localized>
            </li>
            {"\n                    "}
            <li>
              <Localized
                as="a"
                translationKey="footer.refunds"
                href="/policies/refund-policy"
                data-i18n="footer.refunds"
              >
                {"Refund Policy"}
              </Localized>
            </li>
            {"\n                    "}
            <li>
              <Localized
                as="a"
                translationKey="footer.faq"
                href="/policies/faq"
                id="openFaqBtn"
                data-i18n="footer.faq"
              >
                {"FAQ"}
              </Localized>
            </li>
            {"\n                "}
          </ul>
          {"\n            "}
        </div>
        {"\n                \n            "}
        <div className="footer-section">
          {"\n                "}
          <Localized
            as="h3"
            translationKey="footer.links_title"
            data-i18n="footer.links_title"
          >
            {"Links"}
          </Localized>
          {"\n                "}
          <ul className="footer-links">
            {"\n                    "}
            <li>
              <a href="/">
                {"Home"}
              </a>
            </li>
            {"\n                    "}
            <li>
              <a href="/#products">
                {"All Products"}
              </a>
            </li>
            {"\n                    "}
            <li>
              <a href="/chat">
                {"Chat With AI"}
              </a>
            </li>
            {"\n                    "}
            <li>
              <a href="mailto:info@genyxo.com">
                {"Contacts"}
              </a>
            </li>
            {"\n                "}
          </ul>
          {"\n            "}
        </div>
        {"\n                    \n            "}
        <div className="footer-section">
          {"\n                "}
          <Localized
            as="h3"
            translationKey="footer.contact_title"
            data-i18n="footer.contact_title"
          >
            {"Contact Information"}
          </Localized>
          {"\n                "}
          <p className="contact-info">
            {"\n                    "}
            <i className="fas fa-map-marker-alt"></i>
            {"\n                    USA, New York\n                "}
          </p>
          {"\n                "}
          <p className="contact-info">
            {"\n                    "}
            <i className="fas fa-phone"></i>
            {"\n                    @gmblessed\n                "}
          </p>
          {"\n                "}
          <p className="contact-info">
            {"\n                    "}
            <i className="fas fa-envelope"></i>
            {"\n                    info@genyxo.com\n                "}
          </p>
          {"\n            "}
        </div>
        {"\n        "}
      </div>
      {"    \n            \n        "}
      <div className="footer-bottom">
        {"\n            "}
        <Localized
          as="p"
          translationKey="footer.rights"
          data-i18n="footer.rights"
        >
          {"© 2025 Genyxo. All rights reserved."}
        </Localized>
        {"\n        "}
      </div>
      {"\n    "}
    </footer>
  );
}
