# Архитектура Genyxo

[Карта документации](README.md) · [Решения](adr/README.md) · [Выпуск](../DEPLOYMENT.md)

## Владельцы кода

| Путь                                                                                              | Ответственность                                           | Где начать                                                                               |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [apps/web](../apps/web/README.md)                                                                 | Next.js App Router, состояние интерфейса, серверный proxy | [Маршруты](../apps/web/app), [слои FSD](../apps/web/src/fsd)                             |
| [apps/backend](../apps/backend/README.md)                                                         | NestJS, DTO, доступ, бизнес-операции, HTTP и realtime     | [Bootstrap](../apps/backend/src/main.ts), [модули](../apps/backend/src)                  |
| [apps/workers](../apps/workers/src/worker.ts)                                                     | Отдельный Temporal worker                                 | [Workflows](../apps/workers/src/workflows), [activities](../apps/workers/src/activities) |
| [apps/browser](../apps/browser), [apps/sandbox](../apps/sandbox)                                  | Браузерные задачи и исполнение кода в отдельных сервисах  | Проверить сетевую изоляцию, токены и лимиты до включения                                 |
| [packages/db](../packages/db/src)                                                                 | Общие сущности, ledger, RLS                               | [Конкурентные операции](../packages/db/src/ledger/ledger.concurrency.spec.ts)            |
| [packages/contracts](../packages/contracts/src)                                                   | Схемы и собственный генератор OpenAPI                     | [Генератор](../packages/contracts/src/generate-openapi.ts)                               |
| [SDK](../packages/sdk/src), [CLI](../packages/cli), [VS Code](../apps/vscode-extension/README.md) | Клиенты API                                               | [Клиент](../packages/sdk/src/client.ts), [SSE](../packages/sdk/src/sse.ts)               |
| [UI](../packages/ui), [config](../packages/config)                                                | Компоненты, токены и общая конфигурация                   | [Дизайн-система](design/README.md)                                                       |

[Workspace](../pnpm-workspace.yaml) включает `apps/*` и `packages/*`. Зависимости объявляются у потребителя. Корневые [scripts](../package.json) координируют [Turbo](../turbo.json), генерацию и локальную среду. Наличие пакета в дереве не означает, что процесс запущен.

## Путь запроса

1. App Router выбирает страницу и layout. Слой feature инициирует действие. Web обращается к Nest через HTTP и SSE. Серверные обработчики используют `BACKEND_URL`, браузер для Socket.IO использует `NEXT_PUBLIC_SOCKET_URL` или текущий origin.
2. На сервере найдите controller, guard, DTO и service. Сверяйте права с владельцем ресурса и текущей организацией. Клиентское состояние роли не даёт разрешения.
3. В операции с данными проследите TypeORM manager до последней записи. Для ledger проверьте границы транзакции и обработку повтора. Для realtime при переподключении сверяйте состояние с сервером.
4. Различайте BullMQ в backend и Temporal в отдельном процессе. У них разные механизмы доставки, подключение и жизненный цикл. Для каждой операции найдите producer, consumer и условие запуска в выбранном окружении.

## Два пути генерации OpenAPI

| Команда из корня              | Вход и выход                                                                                                                                                                                                                                       | Когда нужна                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `pnpm run contracts:sync`     | Генератор backend создаёт `apps/backend/dist/openapi.json`. Затем openapi-typescript и [sync-openapi](../scripts/sync-openapi.mjs) обновляют [api-schema.d.ts](../apps/web/types/api-schema.d.ts) и [openapi.json](../apps/web/types/openapi.json) | Изменён описанный в Nest HTTP-контракт |
| `pnpm run contracts:generate` | Сборка `@genyxo/contracts` и запись `packages/contracts/dist/openapi.json`                                                                                                                                                                         | Изменено описание API в общем пакете   |

Проверяйте diff обоих web-файлов и коммитьте их вместе с соответствующей правкой API. Изменение общего пакета оценивайте отдельно для SDK, CLI и расширения. Генерация не подтверждает совместимость событий, авторизации или фактических ответов.

## Хранение и эксплуатация

[Data source](../apps/backend/src/database/data-source.ts) выбирает PostgreSQL по `DB_TYPE=postgres` или URL с префиксом `postgres`. Локальный Compose использует MySQL. [Runner](../apps/backend/src/database/runner.ts) удерживает на отдельном соединении `GET_LOCK` для MySQL или `pg_advisory_lock` для PostgreSQL. [Порядок запуска и ограничения](../apps/backend/README.md) зависят от движка. Проверяйте SQL и политики изоляции на целевом движке.

[Маршрутизация Vercel](../vercel.json), [nginx](../nginx), [Kubernetes](../k8s), [Helm](../helm) и [GitOps](../gitops) описывают разные варианты среды. Для конкретного выпуска определите единственного владельца rollout и миграции. Базы, постоянные процессы, сетевые политики и резервные копии требуют собственной проверки.
