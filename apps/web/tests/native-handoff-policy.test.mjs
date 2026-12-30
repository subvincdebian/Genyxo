import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import config from "../next.config.ts";
import {
  nativeConsentDecision,
  nativeConsentView,
  nativePageScript,
  nativePageStyle,
  rejectNativeConsentMethod,
} from "../src/fsd/shared/server/native-handoff-policy.ts";

const load = createRequire(import.meta.url);
const { getPathMatch } = load("next/dist/shared/lib/router/utils/path-match");
const { modifyRouteRegex } = load("next/dist/lib/redirect-status");
const { pathToRegexp } = load("next/dist/compiled/path-to-regexp");
const locator = "L".repeat(43),
  code = "C".repeat(43),
  state = "S".repeat(43),
  csrf = "V".repeat(43);
const path = "/api/auth/native/browser/" + locator + "/decision";
const origin = "https://genyxo.com";
const base =
  "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action ";
const target = "http://127.0.0.1:34567/oauth/native/callback";
const htmlPrefix =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Genyxo consent</title>';
const approved = (action = target) =>
  htmlPrefix +
  '<h1>Return to Genyxo</h1><form method="post" action="' +
  action +
  '"><input type="hidden" name="code" value="' +
  code +
  '"><input type="hidden" name="state" value="' +
  state +
  '"><button type="submit">Return to Genyxo</button></form></html>';
const denied =
  htmlPrefix + "<h1>Desktop login declined</h1><p>Close this tab.</p></html>";
const request = (decision = "approve", overrides = {}, requestPath = path) =>
  new Request(origin + requestPath, {
    method: "POST",
    headers: {
      Host: "genyxo.com",
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
      "Sec-Fetch-Site": "same-origin",
      ...overrides,
    },
    body: new URLSearchParams({ decision, csrf }),
  });
function trusted(body = approved(), headers = {}, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "referrer-policy": "origin",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-security-policy": base + target,
      ...headers,
    },
  });
}
function blocking(r) {
  assert.equal(r.headers.get("content-security-policy"), base + "'none'" + nativePageStyle);
  assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  assert.match(r.headers.get("cache-control"), /no-store/);
}
function onlyOwnScript(markup) {
  assert.equal(markup.match(/<script/g).length, 1);
  assert(markup.includes("<script>" + nativePageScript + "</script>"));
  const digest = createHash("sha256").update(nativePageScript).digest("base64");
  assert(nativePageStyle.includes("script-src 'sha256-" + digest + "'"));
  assert(!nativePageStyle.includes("unsafe"));
}
function returns(markup) {
  assert(markup.includes('method="post" action="' + target + '"'));
  assert(markup.includes('name="code" value="' + code + '"'));
  assert(markup.includes('name="state" value="' + state + '"'));
  assert.equal(markup.match(/<form/g).length, 1);
  assert.equal(markup.match(/<form class="only" data-auto /g).length, 1);
  onlyOwnScript(markup);
}

test("every refusal is a readable page in the chosen language, never JSON", async () => {
  const answer = (status, decision, language) =>
    nativeConsentDecision(
      request(decision, {
        "Accept-Language": "de",
        Cookie: `other=ru; genyxo_language=${language}; last=1`,
      }),
      async () => Response.json({ message: "upstream detail" }, { status }),
    );
  const retry = `href="/api/auth/native/browser/${locator}">Повторить</a>`;
  const home = 'href="/">На сайт Genyxo</a>';
  for (const [status, title, action] of [
    [400, "Ссылка больше не работает", home],
    [401, "Аккаунт изменился", retry],
    [403, "Аккаунт изменился", retry],
    [404, "Ссылка больше не работает", home],
    [409, "Genyxo закрыт", retry],
    [429, "Слишком много попыток", retry],
    [503, "Вход сейчас не работает", retry],
  ]) {
    const res = await answer(status, "approve", "ru");
    blocking(res);
    assert.equal(res.status, status);
    const markup = await res.text();
    assert(markup.includes("<h1>" + title + "</h1>"), String(status));
    assert(!markup.includes("upstream detail") && !markup.includes("<form"));
    assert(markup.includes(action), String(status));
    onlyOwnScript(markup);
  }
  const late = await answer(404, "deny", "uk");
  assert.equal(late.status, 404);
  assert.match(await late.text(), /<h1>Вхід скасовано<\/h1>/);
  const direct = rejectNativeConsentMethod(new Request(origin + path));
  assert.equal(direct.status, 405);
  assert.equal(direct.headers.get("allow"), "POST");
  assert.match(await direct.text(), /This link no longer works/);
});

test("only the language chosen on the site reaches the consent page", async () => {
  const seen = [];
  const proxy = async (upstream) => {
    seen.push(upstream.headers.get("accept-language"));
    return Response.json({}, { status: 502 });
  };
  const view = (headers) =>
    nativeConsentView(new Request(origin + path, { headers }), proxy);
  const plain = await view({ "Accept-Language": "uk,ru;q=0.9" });
  assert.match(await plain.text(), /<html lang="en">/);
  const chosen = await view({
    "Accept-Language": "en",
    Cookie: "genyxo_language=uk",
  });
  assert.match(await chosen.text(), /<html lang="uk">/);
  await nativeConsentDecision(
    request("approve", { "Accept-Language": "fr" }),
    proxy,
  );
  assert.deepEqual(seen, ["en", "uk", "en"]);
});

test("the consent page passes through and a JSON failure becomes a page", async () => {
  const view = (response) =>
    nativeConsentView(new Request(origin + path), async () => response);
  const original = trusted();
  assert.equal(await view(original), original);
  const redirect = new Response(null, { status: 303, headers: { location: "/sign-in" } });
  assert.equal(await view(redirect), redirect);
  const failed = await view(Response.json({ message: "upstream detail" }, { status: 502 }));
  blocking(failed);
  assert.equal(failed.status, 502);
  assert(!(await failed.text()).includes("upstream detail"));
});

test("Vercel global referrer policy leaves only the exact consent decision to Next", () => {
  const { headers } = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8"));
  // Match Vercel sourceToRegex: strict, case-sensitive, path only.
  const routes = headers.map(({ source, headers: response }) => [
    pathToRegexp(source, [], { strict: true, sensitive: true, delimiter: "/" }),
    response,
  ]);
  const at = (p) => new Map(routes
    .filter(([pattern]) => pattern.test(p))
    .flatMap(([, response]) => response.map(({ key, value }) => [key.toLowerCase(), value])));
  for (const p of ["/", "/chat", "/api/auth/native/capabilities", path.toUpperCase(),
    path + "/", path + "/extra", path.replace(locator, locator.slice(1)),
    path.replace(locator, locator + "L"), path.replace(locator, locator.slice(1) + ".")]) {
    assert.equal(at(p).get("referrer-policy"), "strict-origin-when-cross-origin", p);
  }
  assert.equal(at(path).has("referrer-policy"), false);
  for (const header of ["strict-transport-security", "x-content-type-options",
    "x-frame-options", "permissions-policy"]) {
    assert.equal(at(path).get(header), at("/").get(header), header);
    assert.ok(at(path).has(header), header);
  }
});

test("Next header matcher delegates only canonical locator+decision and leaves normal site policy intact", async () => {
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  let rules;
  try {
    rules = await config.headers();
  } finally {
    if (saved === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved;
  }
  const resolved = (p) =>
    rules
      .filter(({ source }) =>
        getPathMatch(source, {
          strict: true,
          removeUnnamedParams: true,
          regexModifier: modifyRouteRegex,
        })(p),
      )
      .flatMap((x) => x.headers);
  assert.equal(
    resolved(path).filter((x) =>
      ["Content-Security-Policy", "Referrer-Policy"].includes(x.key),
    ).length,
    0,
  );
  assert(resolved(path).some((x) => x.key === "Strict-Transport-Security"));
  for (const neighbor of [
    "/",
    "/chat",
    "/profile",
    path + "/",
    path + "/another",
    path.replace("/api/", "/API/"),
    path.replace("/decision", "/Decision"),
    path.replace(locator, locator.slice(1)),
    path.replace(locator, "%4c" + locator.slice(1)),
    path.replace("/decision", ""),
  ]) {
    const oldPolicy = resolved(neighbor).find(
      (x) => x.key === "Content-Security-Policy",
    )?.value;
    if (/^\/api\//i.test(neighbor)) {
      assert(oldPolicy?.includes("form-action 'self'"), neighbor);
    } else assert.equal(oldPolicy, undefined, neighbor);
    assert.equal(
      resolved(neighbor).find((x) => x.key === "Referrer-Policy")?.value,
      "strict-origin-when-cross-origin",
      neighbor,
    );
  }
});

test("only exact same-origin approved upstream template is returned with a sole loopback form target", async () => {
  let forwarded = 0;
  const res = await nativeConsentDecision(request(), async (incoming) => {
    forwarded++;
    assert.equal(new URL(incoming.url).pathname, path);
    assert.equal(incoming.method, "POST");
    assert.equal((await incoming.formData()).get("csrf"), csrf);
    return trusted();
  });
  assert.equal(forwarded, 1);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-security-policy"), base + target + nativePageStyle);
  assert.equal(res.headers.get("referrer-policy"), "origin");
  returns(await res.text());
});

test("workspace consent is forwarded, an unknown decision is not", async () => {
  let forwarded = 0;
  const upstream = async () => {
    forwarded++;
    return trusted();
  };
  const res = await nativeConsentDecision(request("approve-workspace"), upstream);
  assert.equal(res.status, 200);
  returns(await res.text());
  assert.equal(forwarded, 1);
  await nativeConsentDecision(request("approve-everything"), upstream);
  assert.equal(forwarded, 1);
});

test("declined browser consent and unavailable backend never grant any form target", async () => {
  const res = await nativeConsentDecision(request("deny"), async () =>
    trusted(denied, {
      "content-security-policy": base + "'none'",
      "referrer-policy": "no-referrer",
    }),
  );
  assert.equal(res.status, 200);
  blocking(res);
  assert.match(await res.text(), /Sign-in cancelled/);
  const unsafe = await nativeConsentDecision(request("deny"), async () =>
    trusted(),
  );
  blocking(unsafe);
  assert.equal(unsafe.status, 502);
  const missing = await nativeConsentDecision(request(), async () =>
    trusted("not deployed", {}, 404),
  );
  blocking(missing);
  assert.equal(missing.status, 404);
  blocking(rejectNativeConsentMethod(new Request(origin + path)));
});

test("wrong request identity, scope, form shape or size cannot forward", async () => {
  let sent = 0;
  const mock = async () => {
    sent++;
    return trusted();
  };
  for (const bad of [
    request("approve", { Origin: "https://other.invalid" }),
    request("approve", { Host: "other.invalid" }),
    request("approve", { "Sec-Fetch-Site": "cross-site" }),
    request("approve", { "Content-Type": "application/json" }),
    request("approve", {}, path + "?test"),
    request("approve", {}, path + "/"),
    new Request(origin + path),
    new Request(origin + path, {
      method: "POST",
      headers: {
        Host: "genyxo.com",
        Origin: origin,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "decision=approve&csrf=" + csrf + "&csrf=" + csrf,
    }),
    request("x".repeat(4100)),
  ]) {
    const res = await nativeConsentDecision(bad, mock);
    blocking(res);
    assert(res.status >= 400);
  }
  assert.equal(sent, 0);
});

test("mismatched, excessive and noncanonical upstream replies get inert errors", async () => {
  for (const upstream of [
    () =>
      trusted(
        approved().replace(
          target,
          "http://127.0.0.1:34568/oauth/native/callback",
        ),
      ),
    () => trusted(approved() + "<p>unexpected HTML</p>"),
    () => trusted(approved() + " ".repeat(4096)),
    () => trusted(approved(), { "referrer-policy": "no-referrer" }),
    () =>
      trusted(approved(), {
        "content-security-policy": base + target + "; form-action 'self'",
      }),
    () =>
      trusted(approved(), {
        "content-security-policy": base + target + ", " + base + "'none'",
      }),
    () =>
      trusted(approved(target.replace("34567", "65536")), {
        "content-security-policy": base + target.replace("34567", "65536"),
      }),
    () => trusted(approved(), { location: target }),
    () => trusted(approved(), { "set-cookie": "unexpected=1" }),
  ]) {
    const res = await nativeConsentDecision(request(), async () => upstream());
    blocking(res);
    assert.equal(res.status, 502);
    assert(!(await res.text()).includes(code));
  }
});
