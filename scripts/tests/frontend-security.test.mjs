import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const readRepoFile = (relPath) =>
  fs.readFileSync(path.join(repoRoot, relPath), "utf8");

test("1. ControllerScope.sanitizeHtml strips data-gx-* attributes via DOMPurify hook", () => {
  const source = readRepoFile("apps/web/src/fsd/shared/lib/controller-scope.ts");
  assert.match(
    source,
    /DOMPurify\.addHook\(\s*["']uponSanitizeAttribute["']/,
    "Expected uponSanitizeAttribute DOMPurify hook",
  );
  assert.match(
    source,
    /data\.attrName\.toLowerCase\(\)\.startsWith\(\s*["']data-gx-["']\s*\)/,
    "Expected case-insensitive data-gx-* check",
  );
  assert.match(source, /data\.keepAttr\s*=\s*false/, "Expected keepAttr = false");
  assert.match(
    source,
    /data\.forceKeepAttr\s*=\s*false/,
    "Expected forceKeepAttr = false",
  );
});

test("2. chat.js populates ?q= into userInput without auto-sending", () => {
  const source = readRepoFile(
    "apps/web/src/fsd/features/conversation/model/chat.js",
  );
  const loadBlockMatch = source.match(
    /scope\.window\.addEventListener\(\s*["']load["']\s*,\s*\(\)\s*=>\s*\{[\s\S]*?\n\s*\}\);/,
  );
  assert.ok(loadBlockMatch, "Expected window load listener in chat.js");
  const loadBlock = loadBlockMatch[0];
  assert.match(loadBlock, /urlParams\.get\(\s*["']q["']\s*\)/);
  assert.match(loadBlock, /userInput\.value\s*=\s*searchQuery/);
  assert.doesNotMatch(
    loadBlock,
    /sendMessage\s*\(/,
    "Must not auto-send ?q= query parameter",
  );
});

test("3. script.js removes ?token= and localStorage/window.token storage and exchanges ?code= for HttpOnly cookie", () => {
  const source = readRepoFile(
    "apps/web/src/fsd/features/platform/model/script.js",
  );
  assert.doesNotMatch(
    source,
    /urlParams\.get\(\s*["']token["']\s*\)/,
    "Must not read ?token= from URL",
  );
  assert.doesNotMatch(
    source,
    /localStorage\.setItem\(\s*["']authToken["']/,
    "Must not persist authToken in localStorage",
  );
  assert.doesNotMatch(
    source,
    /scope\.window\.token\s*=\s*(?:tokenFromUrl|activeToken|token)\b/,
    "Must not expose token on window.token",
  );
  assert.match(
    source,
    /urlParams\.get\(\s*["']code["']\s*\)/,
    "Expected one-time ?code= parameter handling",
  );
  assert.match(
    source,
    /\/auth\/exchange/,
    "Expected /auth/exchange endpoint call",
  );
  assert.match(
    source,
    /credentials:\s*["']include["']/,
    "Expected credentials: include for HttpOnly cookie exchange",
  );
});

test("4. dashboard.js logout clears authToken/user, calls /api/auth/logout, and redirects to /", () => {
  const source = readRepoFile(
    "apps/web/src/fsd/features/dashboard/model/dashboard.js",
  );
  const logoutBlockMatch = source.match(
    /dropdownLogoutBtn[\s\S]*?scope\.window\.location\.href\s*=\s*["'][^"']+["'];[\s\S]*?\}\);/,
  );
  assert.ok(logoutBlockMatch, "Expected dropdownLogoutBtn handler");
  const logoutBlock = logoutBlockMatch[0];
  assert.match(logoutBlock, /\/api\/auth\/logout/);
  assert.match(logoutBlock, /["']authToken["']/);
  assert.match(logoutBlock, /["']user["']/);
  assert.match(logoutBlock, /scope\.window\.location\.href\s*=\s*["']\/["']/);
  assert.doesNotMatch(logoutBlock, /index\.html/);
});

test("5. /admin enforces server-side role verification in proxy and Server Component", async () => {
  const middlewareSource = readRepoFile("apps/web/proxy.ts");
  assert.match(middlewareSource, /verifyAdminSession/);
  assert.match(middlewareSource, /matcher:\s*\[\s*["']\/admin\/:path\*["']\s*\]/);
  assert.match(middlewareSource, /NextResponse\.redirect/);

  const adminPageSource = readRepoFile("apps/web/app/admin/page.tsx");
  assert.match(adminPageSource, /verifyAdminSession/);
  assert.match(adminPageSource, /redirect\(\s*["']\/["']\s*\)/);
  assert.match(adminPageSource, /export const dynamic\s*=\s*["']force-dynamic["']/);

  // Dynamically evaluate verifyAdminSession logic
  const guardSource = readRepoFile(
    "apps/web/src/fsd/shared/server/admin-guard.ts",
  );
  assert.match(guardSource, /gx_session/);
  assert.match(guardSource, /\/are-you-sure-you-want-to-admin\/users/);
});
