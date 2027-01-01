# Genyxo frontend

Next.js App Router, React, TypeScript and Tailwind CSS. The markup, resources,
responsive styles and old page addresses have been reproduced. The application does not depend on the former
root `public/` and `secure_html/`; Next.js resources are in `apps/web/public/`.

## Running

From the repository root, perform the [environment setup](../../docs/local-development.md) with Node.js 24 and pnpm 10.5.2. Run `pnpm run start:dev` and `pnpm run web:dev` in separate terminals.

[Design system](../../docs/design/README.md) · [Tokens](../../docs/design/tokens.md) · [CSS and FSD](docs/styles.md) · [UX](../../UX-CONTRACT.md)

The backend runs on port 3000, the frontend on 3001. `BACKEND_URL` sets the NestJS
address at runtime (not at build time) for the server Route Handlers `/api/*` and OAuth `/auth/*`. `NEXT_PUBLIC_SOCKET_URL`
sets the public NestJS address for a direct Socket.IO connection. For a separate
local run, add the frontend address to the backend `ALLOWED_ORIGINS`.
The backend `FRONTEND_URL=http://localhost:3001` sets the OAuth/email/referral and
payment return URLs. `SITE_URL` and `NOWPAYMENTS_IPN_URL` remain backend
addresses for webhooks. For Google/Facebook, set the corresponding callback URLs
and register them in the provider's console; `.env` itself does not change the allowed redirect URIs.
For a shared domain with nginx that proxies `/socket.io/`, leave
`NEXT_PUBLIC_SOCKET_URL` empty. This variable is embedded at build time.

```powershell
pnpm run web:check
pnpm run web:build
pnpm run web:start
```

`start` prepares assets and runs the standalone server. By default it listens on
`127.0.0.1:3001`; the variables `PORT` and `HOSTNAME` are available.

## Architecture

- `app/` — Next.js routes, layout and metadata.
- `src/fsd/pages/` — page composition and lifecycle.
- `src/fsd/widgets/` — React markup of large blocks.
- `src/fsd/features/` — chat, catalogue, profile, support and notification scenarios.
- `src/fsd/entities/session/` — the user name state and the server-side check of administrator access.
- `src/fsd/shared/` — i18n, configuration, styles and page resource management.

The `@/` alias corresponds to `src/fsd/`. The nested `fsd` directory prevents a conflict
of FSD `pages` with the reserved Next.js Pages Router. The architecture check in lint
rejects imports into higher layers and imports between different slices of one layer, except app and shared.

Language state, support and notifications are implemented with React hooks/components.
The complex catalogue, chat, profile and admin scenarios are kept in modular
compatibility controllers. They work with the DOM inside React markup;
this is not yet a fully declarative React implementation of all business logic.
`ControllerScope` removes listeners, timers, observers, requests and the socket
when leaving the page. Handlers are compiled: there is no `eval`, `Function`
or execution of HTML scripts. Dynamic HTML passes through DOMPurify.

Tailwind works with the `gx` prefix without Preflight. The original exact CSS rules
are kept together with Tailwind utilities so as not to change the design geometry.
The original HTML/JS are not resources of the new Next.js application.

The initial migration tools have been removed from the working tree. An ordinary build
uses only the current Next.js modules and the `apps/web/public/` resources.

## Compatibility and checks

The `.html` addresses, chat history parameters, API DTOs, JWT Bearer headers,
SSE and OAuth redirect routes are preserved. The team portal responds only to team members,
for everyone else it is an ordinary 404 page; see the [portal](../../docs/domains/admin.md).
The role value in localStorage grants no access.

```powershell
pnpm run web:check
pnpm run web:build
pnpm --filter genyxo-frontend exec playwright install chromium
pnpm run test:web
```

Playwright uses test API responses for pages, mutation errors,
localization, SSE, sanitization and authorization. Some tests bring up a local
HTTP upstream on port 3000 to check the real Next proxy and a 32-second SSE pause;
if the port is occupied, only these tests are skipped.

Real payments, external OAuth providers and video generation require
a configured backend and credentials; fixtures do not prove that they work.
The limitations of the original application are preserved: the simulated password change,
sending a local blob URL for the avatar.
A selective comparison does not guarantee pixel identity of all possible states.

## Session recovery

The root layout passes only the presence of the HttpOnly session cookie to
the client. Before account requests start, the browser discards an orphaned
cookie marker and its profile cache. Legacy bearer sessions still migrate.
A profile 401 clears only the rejected account's cache. Network errors and
5xx responses preserve the session, preferences and drafts. The regression
cases live in `tests/release.spec.ts`.
