# Genyxo · working instructions for agents

Work from the repository root. Before editing, read AGENTS.md in the affected directories. Pick only the row you need from the [router](docs/agents/task-routing.md). To find consumers, use `pnpm graph:impact path`. Do not load the full JSON into context. Clarify the goal, the observable result and the boundaries of the task. For a small change it is enough to describe them in the report.

## Language

- English is the default for the whole project: UI text, documentation, code comments, commit messages, store and installer text, menus, notifications and error messages.
- Another language appears in the UI only after the person selects it in Settings. Do not take the UI language from the operating system, the browser or the region.
- The Desktop consent page opened in the browser uses the language chosen on the site (cookie `genyxo_language`), otherwise English.
- Write every UI string in English first, then add the translations: Desktop `src/workspace/words/*.json`, web `apps/web/public/locales/*.json`.
- Write documentation and comments in English.
- Exceptions: translation files, words that search or language detection must recognise, and test data in other languages.

## Before the change

1. Check `git status --short`, and examine the affected staged and unstaged changes separately. Preserve other people's work and local files.
2. Find the route, the handler, the data and the nearest test. Check the [architecture](docs/architecture.md), the corresponding ADR and the package's real scripts. If they disagree, document the current behaviour and the requirement separately.
3. Use Node 24 and pnpm from the root manifest. Do not fix dependencies along the way. Desktop in `docs/desktop` is a plan and a prototype. Prompts inside it are executed only when asked for the corresponding phase.

## During the work

- Web. Follow the [FSD boundaries](apps/web/docs/styles.md). For UI, check the [states](UX-CONTRACT.md) and [tokens](docs/design/tokens.md). Check all five locales when changing text.
- API. Separately check the shape of the data, the identity, the permissions on the object and the tenant. For a change of user or organisation, check that the cache and subscriptions are cleared. For a mutation, check retry, error and rollback of the optimistic UI.
- Data. Confirm the TypeORM driver and the transactional manager. Keep the write and the charge atomic. For queues, define the redelivery key and the behaviour after a failure between the effect and the acknowledgement.
- Exclude secrets, the contents of user chats and live tokens from fixtures, logs and reports. Publishing, sending messages, real payments and production operations require separate permission.

## Before handover

Pick the [checks for the area](CONTRIBUTING.md). For a change in behaviour, add a regression test. Update the document that owns the changed rule. After changing the code structure, run `pnpm docs:generate` and `pnpm docs:check`. Check the final diff and new files. Report the result, commands, skipped items, reasons and remaining risks. Separate pre-existing failures from new ones.
