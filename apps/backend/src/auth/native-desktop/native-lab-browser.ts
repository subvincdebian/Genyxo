import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { readCookie } from "../session-cookie";
import {
  NativeGrantError,
  NativeLogin,
  validNativeAuthorization,
} from "./native-login";
import type {
  AccountSessions,
  AuthorizeInput,
  CodeStore,
  Principal,
} from "./native-login";
import type {
  NativeAccountIdentity,
  NativeCredential,
} from "./native-http.module";

export const LAB_ORIGIN = "https://127.0.0.1:38443";
const ROOT = "/auth/native";
const BROWSER = ROOT + "/browser";
const COOKIE = "__Secure-gx_lab_browser";
const TTL = 120_000;
const idPattern = /^[A-Za-z0-9_-]{43}$/;
const bearerPattern = /^Bearer (gx-lab-native\.[A-Za-z0-9_-]{43})$/;
const fresh = () => randomBytes(32).toString("base64url");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const isId = (s: unknown): s is string =>
  typeof s === "string" && idPattern.test(s);
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

interface Flow {
  input: AuthorizeInput;
  until: number;
  verification: string;
  csrf: string;
  browserDigest?: string;
  principal?: Principal;
  busy?: true;
}

export interface BrowserLabOptions {
  codes: CodeStore;
  identity: NativeAccountIdentity;
  sessions: AccountSessions<NativeCredential>;
  /** Calls ordinary Account login only for the isolated synthetic account. */
  loginSyntheticAccount(): Promise<Principal | null>;
  isActiveBrowserSession(principal: Principal): Promise<boolean>;
  now?: () => number;
}

function fields(body: unknown, keys: string[]): Record<string, string> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const obj = body as Record<string, unknown>;
  return Object.keys(obj).length === keys.length &&
    keys.every(
      (k) =>
        Object.hasOwn(obj, k) &&
        typeof obj[k] === "string" &&
        obj[k].length <= 512,
    )
    ? (obj as Record<string, string>)
    : null;
}

function metadata(reply: FastifyReply, formAction = "'none'") {
  reply.headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action " +
      formAction,
  });
}

const native = (req: FastifyRequest) =>
  req.headers.origin === undefined &&
  req.headers.cookie === undefined &&
  req.headers["sec-fetch-mode"] === undefined;
const browserOrigin = (req: FastifyRequest) =>
  req.headers.origin === LAB_ORIGIN &&
  (req.headers["sec-fetch-site"] === undefined ||
    req.headers["sec-fetch-site"] === "same-origin") &&
  req.headers.authorization === undefined;

const error = (reply: FastifyReply, status: number, reason: string) =>
  reply.code(status).send({ error: reason });
const html = (reply: FastifyReply, body: string) =>
  reply
    .type("text/html; charset=utf-8")
    .send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>Genyxo Desktop lab</title>' +
        body +
        "</html>",
    );

/** Lab-only system-browser portal. Never imported by AppModule. */
export function registerNativeLabBrowser(
  fastify: FastifyInstance,
  options: BrowserLabOptions,
): void {
  const now = options.now ?? (() => performance.now());
  const flows = new Map<string, Flow>();
  const grants = new NativeLogin(options.codes, options.sessions);

  function lookup(locator: unknown) {
    if (!isId(locator)) return null;
    const key = digest(locator);
    const flow = flows.get(key);
    if (!flow || flow.until <= now()) {
      if (flow) flows.delete(key);
      return null;
    }
    return flow;
  }

  function validBrowser(req: FastifyRequest, flow: Flow, csrf: unknown) {
    const cookie = readCookie(req.headers.cookie, COOKIE);
    return (
      browserOrigin(req) &&
      isId(cookie) &&
      !!flow.browserDigest &&
      same(digest(cookie), flow.browserDigest) &&
      isId(csrf) &&
      same(csrf, flow.csrf)
    );
  }

  fastify.addHook("onRequest", (req, reply, done) => {
    metadata(reply);
    if (
      req.headers.host !== "127.0.0.1:38443" ||
      req.headers.forwarded !== undefined ||
      req.headers["x-forwarded-host"] !== undefined ||
      req.url.includes("?")
    ) {
      error(reply, 400, "invalid_request");
      return;
    }
    done();
  });

  fastify.get(ROOT + "/lab-health", (_req, reply) =>
    reply.send({ status: "ok", scope: "disposable-lab" }),
  );

  fastify.post(ROOT + "/start", (req, reply) => {
    if (!native(req) || req.headers.authorization !== undefined)
      return error(reply, 403, "native_request_required");
    const b = fields(req.body, [
      "client_id",
      "redirect_uri",
      "state",
      "code_challenge",
      "code_challenge_method",
    ]);
    if (!b) return error(reply, 400, "invalid_request");
    const input: AuthorizeInput = {
      clientId: b.client_id,
      redirectUri: b.redirect_uri,
      state: b.state,
      codeChallenge: b.code_challenge,
      codeChallengeMethod: b.code_challenge_method,
    };
    if (!validNativeAuthorization(input))
      return error(reply, 400, "invalid_request");
    const started = now();
    for (const [key, flow] of flows)
      if (flow.until <= started) flows.delete(key);
    if (flows.size >= 32) return error(reply, 503, "native_login_unavailable");
    const locator = fresh(),
      key = digest(locator);
    if (flows.has(key)) return error(reply, 503, "native_login_unavailable");
    const verification = randomInt(0, 100_000_000).toString().padStart(8, "0");
    flows.set(key, {
      input,
      until: started + TTL,
      verification,
      csrf: fresh(),
    });
    return reply.code(201).send({
      browser_url: LAB_ORIGIN + BROWSER + "/" + locator,
      verification_code: verification,
    });
  });

  fastify.get<{ Params: { locator: string } }>(
    BROWSER + "/:locator",
    (req, reply) => {
      const locator = req.params.locator,
        flow = lookup(locator);
      if (!flow || flow.busy || req.headers.authorization !== undefined)
        return error(reply, 404, "attempt_not_found");
      const raw = readCookie(req.headers.cookie, COOKIE);
      if (
        flow.browserDigest &&
        (!isId(raw) || !same(flow.browserDigest, digest(raw)))
      )
        return error(reply, 404, "attempt_not_found");
      if (!flow.browserDigest) {
        const cookie = isId(raw) ? raw : fresh();
        flow.browserDigest = digest(cookie);
        reply.header(
          "Set-Cookie",
          COOKIE +
            "=" +
            cookie +
            "; Secure; HttpOnly; SameSite=Strict; Path=" +
            BROWSER +
            "; Max-Age=120",
        );
      }
      metadata(reply, "'self'");
      // Preserve an exact Origin on browser form POSTs, without disclosing the
      // path/locator through the Referer header.
      reply.header("Referrer-Policy", "origin");
      const summary =
        "<h1>Genyxo Desktop lab</h1><p>Disposable test account. No production data.</p>" +
        "<p>Check that Desktop shows this code: <strong>" +
        flow.verification +
        "</strong>.</p>";
      const page = BROWSER + "/" + locator;
      const hidden =
        '<input type="hidden" name="csrf" value="' + flow.csrf + '">';
      return flow.principal
        ? html(
            reply,
            summary +
              "<p>Signed in to the isolated test account. Allow this one-time Desktop login?</p>" +
              '<form method="post" action="' +
              page +
              '/decision">' +
              hidden +
              '<button name="decision" value="approve">Approve Desktop login</button> ' +
              '<button name="decision" value="deny">Deny</button></form>',
          )
        : html(
            reply,
            summary +
              '<form method="post" action="' +
              page +
              '/login">' +
              hidden +
              '<button type="submit">Sign in as the disposable lab account</button></form>',
          );
    },
  );

  fastify.post<{ Params: { locator: string } }>(
    BROWSER + "/:locator/login",
    async (req, reply) => {
      const locator = req.params.locator,
        flow = lookup(locator),
        b = fields(req.body, ["csrf"]);
      if (
        !flow ||
        flow.busy ||
        flow.principal ||
        !b ||
        !validBrowser(req, flow, b.csrf)
      )
        return error(reply, 404, "attempt_not_found");
      flow.busy = true;
      try {
        const principal = await options.loginSyntheticAccount();
        if (!principal || lookup(locator) !== flow) {
          flows.delete(digest(locator));
          return error(reply, 503, "native_login_unavailable");
        }
        flow.principal = principal;
        flow.csrf = fresh();
        delete flow.busy;
        return reply.redirect(BROWSER + "/" + locator, 303);
      } catch {
        flows.delete(digest(locator));
        return error(reply, 503, "native_login_unavailable");
      }
    },
  );

  fastify.post<{ Params: { locator: string } }>(
    BROWSER + "/:locator/decision",
    async (req, reply) => {
      const locator = req.params.locator,
        flow = lookup(locator),
        b = fields(req.body, ["csrf", "decision"]);
      if (
        !flow ||
        flow.busy ||
        !flow.principal ||
        !b ||
        !validBrowser(req, flow, b.csrf)
      )
        return error(reply, 404, "attempt_not_found");
      if (b.decision !== "approve" && b.decision !== "deny")
        return error(reply, 400, "invalid_request");
      flows.delete(digest(locator));
      if (b.decision === "deny")
        return html(
          reply,
          "<h1>Desktop login cancelled</h1><p>Close this tab.</p>",
        );
      try {
        if (
          !(await options.isActiveBrowserSession(flow.principal)) ||
          flow.until <= now()
        )
          return error(reply, 404, "attempt_not_found");
        const {
          redirectUri,
          fields: { code, state },
        } = await grants.authorize(flow.input, flow.principal);
        if (flow.until <= now()) {
          await grants.cancel(code, flow.principal);
          return error(reply, 404, "attempt_not_found");
        }
        // NativeLogin validates the exact local form target and both field alphabets.
        metadata(reply, redirectUri);
        // A cross-origin form navigation can serialize Origin as null under
        // no-referrer. Only the already-pinned origin, never the locator/path,
        // may be sent to the literal loopback callback.
        reply.header("Referrer-Policy", "origin");
        return html(
          reply,
          '<h1>Return to Genyxo Desktop</h1><form method="post" action="' +
            redirectUri +
            '">' +
            '<input type="hidden" name="code" value="' +
            code +
            '"><input type="hidden" name="state" value="' +
            state +
            '">' +
            '<button type="submit">Return to Genyxo Desktop</button></form>',
        );
      } catch (err) {
        if (err instanceof NativeGrantError)
          return error(reply, 400, "invalid_request");
        return error(reply, 503, "native_login_unavailable");
      }
    },
  );

  fastify.get(ROOT + "/session", async (req, reply) => {
    const token = bearerPattern.exec(req.headers.authorization ?? "")?.[1];
    if (!native(req) || !token)
      return error(reply, 401, "active_session_required");
    try {
      const principal = await options.identity.fromNativeBearer(token);
      if (!principal) return error(reply, 401, "active_session_required");
      return reply.send({
        account_id: principal.accountId,
        session_id: principal.sessionId,
      });
    } catch {
      return error(reply, 503, "native_login_unavailable");
    }
  });
}
