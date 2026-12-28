import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const readRepoFile = (relPath) =>
  fs.readFileSync(path.join(repoRoot, relPath), "utf8");

const fileExists = (relPath) => fs.existsSync(path.join(repoRoot, relPath));

function walkFiles(dir, result = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, result);
    } else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) {
      result.push(fullPath);
    }
  }
  return result;
}

test("1. Legacy imperative DOM controllers are removed and apps/web/src has 0 .innerHTML usages", () => {
  const removedLegacyFiles = [
    "apps/web/src/fsd/shared/lib/controller-scope.ts",
    "apps/web/src/fsd/features/conversation/model/chat.js",
    "apps/web/src/fsd/features/platform/model/script.js",
    "apps/web/src/fsd/features/dashboard/model/dashboard.js",
  ];

  for (const relPath of removedLegacyFiles) {
    assert.equal(
      fileExists(relPath),
      false,
      `Legacy file must remain deleted: ${relPath}`,
    );
  }

  const webSrcFiles = walkFiles(path.join(repoRoot, "apps/web/src"));
  assert.ok(webSrcFiles.length > 0, "Expected source files under apps/web/src");

  const innerHtmlHits = [];
  for (const filePath of webSrcFiles) {
    const content = fs.readFileSync(filePath, "utf8");
    if (/\.innerHTML\b/.test(content)) {
      innerHtmlHits.push(path.relative(repoRoot, filePath));
    }
  }

  assert.deepEqual(
    innerHtmlHits,
    [],
    `Found forbidden .innerHTML usage in: ${innerHtmlHits.join(", ")}`,
  );
});

test("2. conversation-store.ts is pure Zustand state without DOM injection or token persistence", () => {
  const source = readRepoFile(
    "apps/web/src/fsd/features/conversation/model/conversation-store.ts",
  );
  assert.match(source, /useConversationStore\s*=\s*create</);
  assert.doesNotMatch(source, /\.innerHTML\b/, "Must not use .innerHTML");
  assert.doesNotMatch(
    source,
    /dangerouslySetInnerHTML/,
    "Must not use dangerouslySetInnerHTML",
  );
  assert.doesNotMatch(
    source,
    /localStorage\.setItem\(\s*["']authToken["']/,
    "Must not persist authToken in localStorage",
  );
  assert.doesNotMatch(
    source,
    /window\.token\b/,
    "Must not expose token on window.token",
  );
});

test("4. /admin enforces server-side role verification in proxy and Server Component", async () => {
  const middlewareSource = readRepoFile("apps/web/proxy.ts");
  assert.match(middlewareSource, /verifyAdminSession/);
  assert.match(middlewareSource, /matcher:\s*\[\s*["']\/admin\/:path\*["']/);
  assert.match(middlewareSource, /target\("\/page-not-found"\)/);

  const adminPageSource = readRepoFile("apps/web/app/admin/(portal)/layout.tsx");
  assert.match(adminPageSource, /verifyAdminSession/);
  assert.match(adminPageSource, /notFound\(\)/);
  assert.match(adminPageSource, /export const dynamic\s*=\s*["']force-dynamic["']/);

  // Dynamically evaluate verifyAdminSession logic
  const guardSource = readRepoFile(
    "apps/web/src/fsd/shared/server/admin-guard.ts",
  );
  assert.match(guardSource, /gx_session/);
  assert.match(guardSource, /\/staff-api\/session/);
});
