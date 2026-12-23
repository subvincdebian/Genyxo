# Local development

[Project map](README.md) · [Web](../apps/web/README.md) · [API](../apps/backend/README.md) · [Checks](../CONTRIBUTING.md)

## Prepare the workspace

Use Node.js 24.x and pnpm 10.5.2 as declared in [package.json](../package.json). The checked-in `.nvmrc` pins 24.19.0. Verify the active shell before installing. If the frozen install fails, compare the affected manifest with its importer in `pnpm-lock.yaml` and resolve the dependency change separately.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm run check:repository
```

Create local files only if missing. PowerShell from the repository root:

```powershell
if (!(Test-Path apps/backend/.env)) { Copy-Item apps/backend/.env.example apps/backend/.env }
if (!(Test-Path apps/web/.env.local)) { Copy-Item apps/web/.env.example apps/web/.env.local }
```

Set development-only database, Redis and authentication values. Compare [backend keys](../apps/backend/.env.example) and [web keys](../apps/web/.env.example). Never put credentials in public browser variables.

## Run on the host

Use a dedicated MySQL database and Redis instance. Match host ports to the actual services. Set `BACKEND_URL=http://localhost:3000` for web and `FRONTEND_URL=http://localhost:3001` for the API. Check allowed origins and socket settings in the web guide.

Build shared packages with `pnpm --filter @genyxo/db --filter @genyxo/contracts build`. Confirm the target is the local MySQL database before running `pnpm run db:migrate`. Start `pnpm run start:dev` and `pnpm run web:dev` in separate terminals. Open http://localhost:3001 and check the first API request. For a connection error, check the backend terminal and proxy target before changing provider settings.

## Run with Docker Compose

Use Compose with support for `!override`. The [local overlay](../docker-compose.local.yml) exposes MySQL on 3307, Redis on 6380 and Mailpit on 8025. Containers use internal service names and ports. Keep 3000 and 3001 free. Check Compose interpolation separately from service env files.

| Command               | Mode                                                                |
| --------------------- | ------------------------------------------------------------------- |
| `pnpm run local:up`   | Compiled images with the fast overlay. Rebuild after source changes |
| `pnpm run local:dev`  | Watch mode with polling                                             |
| `pnpm run local:down` | Stop the local stack and retain named data volumes                  |

## Accounts and email

Sign-up requires email verification. With the local Compose overlay, application email is caught by Mailpit at http://localhost:8025: open the "Verify your Genyxo Email" message and follow the link, which signs you in. Password reset emails arrive there too. The "Check your inbox" screen links to Mailpit in development builds.

## API keys

Keys live only in `apps/backend/.env`, which is git-ignored. A value that starts with `your_` counts as "not configured". After editing the file, recreate the backend so it reads the new values:

```bash
pnpm run local:up --force-recreate app
```

(Use `local:dev` instead of `local:up` in hot-reload mode.)

### OpenRouter (chat models)

1. Sign in at https://openrouter.ai and open **Keys** → **Create key**. Setting a credit limit on the key is a good guard for development.
2. Put it in `OPENROUTER_API_KEY=`.
3. Verify model availability and provider limits for your development account. Platform credits and provider billing are independent. Use test fixtures for balances. Direct SQL edits can bypass ledger invariants.

### Google sign-in

1. In https://console.cloud.google.com create (or pick) a project, then open **APIs & Services → OAuth consent screen**: choose External, keep it in Testing, and add your Google account under **Test users**.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**.
   - Authorized JavaScript origin: `http://localhost:3001`
   - Authorized redirect URI: `http://localhost:3001/auth/google/callback`
3. Copy the client ID and secret into `GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=`. `GOOGLE_CALLBACK_URL` already points at the local callback.
4. Recreate the backend. The "Continue with Google" button appears once `/auth/providers` reports Google as configured.

Facebook works the same way with `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` and the `/auth/facebook/callback` URL.

### Plugins (linked accounts)

The Plugins page (`/plugins`) shows the current catalog. Each has its own page (`/plugins/<id>`) and settings page (`/plugins/<id>/settings`). Once a user connects one, tool availability depends on the model and granted scopes. Every variable is listed with comments in `apps/backend/.env.example`.

Set `INTEGRATIONS_ENCRYPTION_KEY=` to 64 hex characters (`openssl rand -hex 32`) first. Without it (or `WORKSPACE_ENCRYPTION_KEY`) only plugins without an account can connect. Changing the key later disconnects all plugins.

The Skills tab reads the [skills.sh API](https://skills.sh/docs/api) with the Vercel OIDC token of the backend project: check **Settings → Security → OIDC Federation** in Vercel. The [terms](https://www.skills.sh/terms) allow reasonable use and caching; each skill keeps its author's license. For local work, `vercel env pull` writes a `VERCEL_OIDC_TOKEN` that lasts about 12 hours. Without a token the catalog answers 503, while GitHub links and own skills keep working. GitHub links use the public GitHub API: 60 requests an hour per address, or 5,000 with `GITHUB_INTEGRATION_CLIENT_ID/SECRET`. Added skills are `skill` and `skill-files` rows in `chat_workspace_records`, at most 50 per user.

How each plugin connects:

| Kind                                                           | Plugins                                                                                                                                                                                                                                                                                                                                                    | Server setup                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Official MCP server (OAuth with automatic client registration) | Linear, Atlassian (Jira, Confluence), Stripe, PayPal, Notion, Supabase, Netlify, Railway, GitLab, Wix, WordPress.com, Kahoot!, Lovable, Namecheap, CoinMarketCap, Mobbin, Higgsfield, Airtable, Todoist, ClickUp, monday.com, Calendly, Zapier, Miro, Mailchimp, Sentry, Cloudflare, Neon, PostHog, Webflow, Make, Tally, Jotform, Fireflies, Resend, Coda | None. Genyxo registers itself as an OAuth client at each provider on first connect (Kahoot! reads `/api/integrations/mcp/client.json` instead, over public HTTPS). Vercel, Canva, Gamma, Intercom, Typeform and Strava refuse redirect URIs outside their allowlists. The redirect URI is `<INTEGRATIONS_PUBLIC_URL>/api/integrations/mcp/callback`. The model gets the provider's full official tool set (the same one ChatGPT and Claude use). |
| Open MCP server                                                | Malwarebytes, Context7, Hugging Face, Kiwi.com, trivago, Exa, Firecrawl, CoinGecko                                                                                                                                                                                                                                                                         | None, no account.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Genyxo OAuth app                                               | GitHub, Gmail, Google Drive, Google Calendar, Outlook Email, Outlook Calendar, Microsoft Teams, Zoom, Spotify, LinkedIn, Dropbox, Canva, Slack                                                                                                                                                                                                             | Client ID and secret in `.env`, redirect URI registered at the provider (table below). Without them the plugin shows "Soon", except GitHub: users paste a personal access token instead.                                                                                                                                                                                                                                                         |
| User's own key                                                 | Figma, Render, Shopify, MongoDB Atlas, Tripo 3D                                                                                                                                                                                                                                                                                                            | None. The user pastes a key on the plugin page; the server checks it with the provider before saving.                                                                                                                                                                                                                                                                                                                                            |
| No account                                                     | Stack Overflow, Binance, Bybit (public data), Xmind, Superpowers (skills), Apple Music                                                                                                                                                                                                                                                                     | None, except Apple Music: `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID`, `APPLE_MUSIC_PRIVATE_KEY`.                                                                                                                                                                                                                                                                                                                                                |

Redirect URIs for Genyxo OAuth apps. Zoom and Spotify refuse `localhost`, so Genyxo sends them `127.0.0.1` and their callback forwards to the public host to finish (the browser keeps using http://localhost:3001):

| Provider                        | Variables                                                                | Redirect URI                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| GitHub                          | `GITHUB_INTEGRATION_CLIENT_ID/SECRET`                                    | `http://localhost:3001/api/integrations/github/callback`                                          |
| Google (Gmail, Drive, Calendar) | `GOOGLE_INTEGRATION_CLIENT_ID/SECRET` (falls back to the sign-in client) | `http://localhost:3001/api/integrations/google/callback`                                          |
| Microsoft (Outlook, Teams)      | `MICROSOFT_INTEGRATION_CLIENT_ID/SECRET`, `MICROSOFT_INTEGRATION_TENANT` | `http://localhost:3001/api/integrations/microsoft/callback`                                       |
| Dropbox                         | `DROPBOX_INTEGRATION_CLIENT_ID/SECRET`                                   | `http://localhost:3001/api/integrations/dropbox/callback`                                         |
| Canva                           | `CANVA_INTEGRATION_CLIENT_ID/SECRET`                                     | `http://127.0.0.1:3001/api/integrations/canva/callback`                                           |
| Zoom                            | `ZOOM_INTEGRATION_CLIENT_ID/SECRET`                                      | `http://127.0.0.1:3001/api/integrations/zoom/callback` (Zoom rejects `localhost` with error 4700) |
| Spotify                         | `SPOTIFY_INTEGRATION_CLIENT_ID/SECRET`                                   | `http://127.0.0.1:3001/api/integrations/spotify/callback` (Spotify rejects `localhost`)           |
| Slack                           | `SLACK_INTEGRATION_CLIENT_ID/SECRET`                                     | `http://localhost:3001/api/integrations/slack/callback`                                           |
| LinkedIn                        | `LINKEDIN_INTEGRATION_CLIENT_ID/SECRET`                                  | `http://localhost:3001/api/integrations/linkedin/callback`                                        |

Provider notes:

- **GitHub**: OAuth App, homepage `http://localhost:3001`. Scopes requested: `repo read:user workflow`.
- **Google**: add the redirect URI to the OAuth client, enable the **Gmail API**, **Google Drive API** and **Google Calendar API**, and add the scopes `gmail.readonly`, `gmail.compose`, `drive.readonly`, `drive.file` and `calendar.events` on the consent screen. While the app is in Testing, only listed test users can connect.
- **Microsoft**: Web platform redirect URI; delegated Graph permissions `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`, `Chat.ReadWrite`, `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `ChannelMessage.Send`, `offline_access`. Microsoft has no per-app revocation: Disconnect deletes the tokens here and tells the user to remove the app from their account.
- **Zoom**: General App, user-managed; add `meeting:read:list_meetings`, `meeting:write:meeting`, `user:read:user` in the app.
- **Slack**: user token scopes `channels:read`, `channels:history`, `groups:read`, `groups:history`, `im:read`, `im:write`, `im:history`, `mpim:read`, `mpim:history`, `users:read`, `users:read.email`, `chat:write`; no bot scopes, PKCE and token rotation off. Activate Public Distribution so that users can connect their own workspaces: it needs an HTTPS redirect URL. Outside the Slack Marketplace Slack limits `conversations.history` and `conversations.replies` to about one request a minute and 15 messages, and closes its MCP server and real-time search, so the plugin uses the Web API. There is no raw API tool, because Slack also accepts writes over GET, which would skip the confirmation card.
- **LinkedIn**: add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn". LinkedIn does not let third-party apps search members.
- **MCP plugins**: some need a paid plan at the provider (Mobbin) or spend the user's provider credits (Higgsfield). PayPal and Stripe act on the real account the user signs in with.

Recreate the backend after editing `.env`. End-to-end check: connect GitHub on `/plugins` and ask in a chat "list my open PRs"; connect Gmail and ask "draft an email to X about Y": a confirmation card appears and nothing is saved until you click **Confirm**. Connect Linear (no keys needed) and ask "what is assigned to me?".

## Tests

Install Chromium and run the [web checks](../CONTRIBUTING.md). Playwright starts the built server unless `PLAYWRIGHT_BASE_URL` is set. Use only an isolated test instance. Free port 3000 for the upstream fixture.

## Switching back to another Docker project

`docker compose ls` shows running projects. Stop Genyxo with the `down` command above, then start the other project from its own folder (for example `docker compose -f docker-compose.dev.yml up -d`). Both can also run at the same time as long as their host ports differ.
