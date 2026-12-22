# Genyxo API

NestJS, Fastify, Socket.IO, TypeORM, Redis и BullMQ. Команды выполняются из корня после [подготовки окружения](../../docs/local-development.md).

## Запуск и проверка

Для локального MySQL проверьте адрес, базу и пользователя в `apps/backend/.env`. В локальном Compose с хоста используйте порт 3307, внутри сети — порт сервиса 3306. Для Redis соответствующие порты 6380 и 6379.

```sh
pnpm --filter @genyxo/db --filter @genyxo/contracts build
pnpm run migration:show
pnpm run db:migrate
pnpm run start:dev
```

API по умолчанию слушает 3000. До применения миграций убедитесь, что подключены к собственной локальной базе. Для другого драйвера сначала проверьте [ограничения runner](../../docs/architecture.md).

## Карта изменений

- [Модули](src) содержат controllers, services, DTO и guards. Проверяйте право на конкретный ресурс отдельно от DTO.
- [Миграции](src/database/migrations) создавайте через `pnpm --filter subscription-api-backend run migration:generate src/database/migrations/Name`. Проверьте SQL, существующие данные, индексы и совместимость предыдущего приложения. [Runner](src/database/runner.ts) использует выделенное соединение для блокировки.
- [Очереди](src/queues) проверяйте на повторную доставку. [Temporal](../workers/src/worker.ts) запускается отдельным процессом.
- [Интеграционные тесты](test) требуют изолированных сервисов. [Матрица проверок](../../CONTRIBUTING.md) включает unit, build и e2e.
- Для изменения HTTP обновите [web-контракт](../../docs/architecture.md) командой `pnpm run contracts:sync`.

[Корневой vercel.json](../../vercel.json) описывает два сервиса. Базы данных, постоянные workers и миграции проверяйте по [руководству выпуска](../../DEPLOYMENT.md).

## PostgreSQL

Используйте отдельную пустую базу PostgreSQL 13+ со схемой public и прямым соединением или session pooling. Нужны минимум два доступных соединения. Задайте `DB_TYPE=postgres` и параметры `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` либо выделенный PostgreSQL `DATABASE_URL`. Исключите конфликтующие настройки. Проверьте целевую БД до запуска.

После сборки выполните `pnpm run migration:show`, затем `pnpm run db:migrate:prod`. [Список PostgreSQL](src/database/postgres-migrations.ts) включает начальную схему, проверку индексов и миграцию организаций с RLS. Для новых изменений добавляйте миграции в `src/database/postgres`. Повторный запуск на актуальной схеме должен выполнить ноль миграций. Ожидание блокировки задаёт `MIGRATION_LOCK_TIMEOUT_SECONDS` от 5 до 600 секунд, по умолчанию 60.

Начальная схема рассчитана на новую установку. Существующей базе без соответствующей истории требуется отдельная сверка схемы и данных. Перенос данных из MySQL не выполняется. Для отката начальной схемы восстановите проверенную резервную копию.

Перед подачей трафика проверьте доступ с ролью без BYPASSRLS. Политики требуют `app.current_org_id` в текущей транзакции. Обычные вызовы repository без контекста организации могут терять видимость ключей и отклонять запись аудита. Успех миграций не подтверждает готовность этих сценариев.

### Интеграционный тест миграций

После `pnpm run backend:build` подготовьте пустую локальную БД `genyxo_migration_test`. Владельцем должен быть отдельный пользователь без superuser и BYPASSRLS. Передайте через окружение `PGHOST=127.0.0.1`, `PGDATABASE=genyxo_migration_test`, `PGPORT`, `PGUSER` и `PGPASSWORD`. Из корня запустите `node --test apps/backend/scripts/test-postgres-migrations.mjs`.

Тест удерживает блокировку до тайм-аута, применяет миграции дважды и проверяет видимость организации в двух контекстах. Схема остаётся в тестовой БД. Следующий прогон требует новой пустой базы.
