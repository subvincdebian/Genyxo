import assert from "node:assert/strict";
import test from "node:test";
import { isDesktopSignInReturn, safeAuthNext } from "../src/fsd/pages/auth/lib/sign-in-return.ts";

const locator = "L".repeat(43);
const entry = "/api/auth/native/browser/" + locator;
const resume = entry + "/resume";

test("normal sign-in returns to only the exact Desktop resume target", () => {
  const route = new URL("/sign-in?next=" + encodeURIComponent(resume), "https://genyxo.com");
  assert.equal(safeAuthNext(route.searchParams.get("next")), resume);
  assert.equal(isDesktopSignInReturn(resume), true);
  for (const other of [entry, resume + "/", resume + "?", resume + "#fragment",
    entry + "/decision", "/api/auth/native/session", "/sign-in?next=%2Fchat",
    "https://other.invalid/where", "/api/auth/native/browser/" + locator.slice(1) + "/resume"]) {
    assert.equal(safeAuthNext(other), "/chat");
    assert.equal(isDesktopSignInReturn(other), false);
  }
});

test("existing same-origin workspace destinations remain usable", () => {
  for (const path of ["/", "/chat", "/chat?tab=recent", "/settings#profile"]) {
    assert.equal(safeAuthNext(path), path);
    assert.equal(isDesktopSignInReturn(path), false);
  }
});
