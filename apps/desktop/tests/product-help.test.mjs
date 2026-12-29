import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  DRAFT_LIMITS,
  policyUrls,
  prepareDraft,
  supportUrl,
  updateReadiness,
} from "../src/native-workspace/product-help.ts";
const ver = {
  version: "0.1.0",
  platform: "windows",
  channel: "preview",
  storage: "ready",
  cookie: "must not leak",
  account: "must not leak",
};
const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("a local draft is only user prose, with bounded normalized text and context off by default", () => {
  assert.equal(
    prepareDraft("  Repro  ", " Hi\r\nnext line  "),
    "Repro\n\nHi\nnext line",
  );
  assert.equal(prepareDraft("", "message"), null);
  assert.equal(prepareDraft("subject", "  "), null);
  assert.equal(
    prepareDraft("x".repeat(DRAFT_LIMITS.subject + 1), "body"),
    null,
  );
  assert.equal(
    prepareDraft("title", "x".repeat(DRAFT_LIMITS.message + 1)),
    null,
  );
  assert.equal(
    prepareDraft("Title", "<b>own words</b>"),
    "Title\n\n<b>own words</b>",
  );
});
test("explicit optional context is narrowed to real installed build metadata", () => {
  assert.equal(
    prepareDraft("S", "M", ver),
    "S\n\nM\n\nGenyxo Desktop 0.1.0 (windows, preview)",
  );
  assert.equal(
    prepareDraft("S", "M", { ...ver, version: "\r\nsecrets" }),
    "S\n\nM",
  );
  assert.equal(
    prepareDraft("S", "M", { ...ver, version: "0." + "1".repeat(88) + ".0" }),
    "S\n\nM",
  );
  assert.equal(
    prepareDraft("S", "M", { ...ver, platform: "private" }),
    "S\n\nM",
  );
});
test("approved policy addresses match web canonical metadata/section; no write routes", () => {
  assert.equal(supportUrl, "https://genyxo.com/support");
  assert.deepEqual(policyUrls, {
    privacy: "https://genyxo.com/policies/privacy-policy",
    terms: "https://genyxo.com/policies/terms-of-service",
    usage: "https://genyxo.com/policies/terms-of-service#prohibited",
  });
  const web = "../../web/";
  assert.match(
    source(web + "src/fsd/shared/config/site.ts"),
    /SITE_URL = "https:\/\/genyxo\.com"/,
  );
  for (const [policy, path] of [
    ["privacy", "src/fsd/pages/privacy-policy/ui/PrivacyPolicyPage.tsx"],
    ["terms", "src/fsd/pages/terms-of-service/ui/TermsOfServicePage.tsx"],
  ]) {
    assert.ok(
      source(web + path).includes(
        new URL(policyUrls[policy]).pathname,
      ),
    );
  }
  assert.match(
    source(
      web +
        "src/fsd/pages/terms-of-service/ui/TermsOfServicePage.tsx",
    ),
    /id="prohibited"/,
  );
  assert.match(
    source(web + "app/support/page.tsx"),
    /import \{ SupportPage \}/,
  );
});
test("status does not assert a feed check, updater authority, or verify packages", () => {
  assert.deepEqual(updateReadiness(), {
    state: "channel-not-configured",
    feedChecked: false,
    canInstall: false,
    canRollback: false,
  });
  const config = JSON.parse(source("../src-tauri/tauri.conf.json"));
  assert.deepEqual(Object.keys(config.plugins), ["updater"]);
  const renderer = source("../src/native-workspace/ProductHelp.tsx");
  assert.doesNotMatch(
    renderer,
    /fetch\(|sendBeacon|XMLHttpRequest|localStorage|sessionStorage|window\.open|dangerouslySetInnerHTML|location\.href|mailto:/,
  );
  assert.doesNotMatch(renderer, /\bhref="https?:/);
  assert.match(renderer, /await getDesktopVersion\(\)/);
  assert.match(renderer, /await navigator\.clipboard\.writeText\(text\)/);
});
