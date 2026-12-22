<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Genyxo web

Перед изменением маршрута найдите его layout и владельца состояния. Проверьте [границы FSD](docs/styles.md), proxy, очистку подписок и возврат назад. При изменении запроса сверяйте [HTTP-контракт](../../docs/api/README.md). Проверки из корня — `pnpm web:check`, затем целевой Playwright после сборки. Учитывайте `test.fixme` в отчёте.
