# PostgreSQL 16: повтор запроса Account

Проверено на изолированных Docker-контейнерах, без AppModule, аккаунта, платёжных операций и провайдера. Тест транспилирует текущие исходники настоящих [WorkspaceService](../../../../apps/backend/src/chat/workspace/workspace.service.ts) и [WorkspaceRecord](../../../../apps/backend/src/chat/workspace/workspace-record.entity.ts); модули, не участвующие в claim/replay, заглушены. TypeORM подключён к настоящему PostgreSQL 16.

Для воспроизведения из корня репозитория нужны уже локальные образы PostgreSQL 16 Alpine и backend с runtime-зависимостями. Сценарий не скачивает образы, не читает рабочий env, не публикует порты. Пароль случайный, хранилище PostgreSQL находится на tmpfs, контейнеры и test credentials очищаются после проверки:

```powershell
./docs/desktop/bench/docker-lab/request-claim-postgres-smoke.ps1 -BackendImage <local-backend-image>
```

**Подтверждено:** настоящий уникальный индекс UQ_workspace_owner_key и поля 23505/table/constraint от pg; шесть конкурентных запросов одного scoped key дали один захват и пять 409; повтор читает точные owner/kind/key через master runner; завершённый результат воспроизводится; другой владелец имеет отдельный ключ; отдельно вызванный реальный 23505 первичного ключа не поглощается как replay.

Два логических пула направлены на один disposable PostgreSQL: проверен выбор master и реальные SQL/ошибки, но не задержка физической реплики. Проба не вызывает ChatController, провайдера или дебет. Отдельная [инертная интеграционная регрессия](../../../../apps/backend/src/chat/workspace/workspace.service.spec.ts) проверяет, что реальный ChatController не вызывает заглушки оплаты/генерации второй раз. Не доказаны общий atomic ledger, остановка на второй реплике, работоспособность маршрута production или приёмка релиза.
