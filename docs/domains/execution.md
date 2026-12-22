# Фоновые операции и хранение

[Домены backend](README.md)

Для писем BullMQ сопоставьте [имя задания](../../apps/backend/src/queues/queue.constants.ts) с [обработчиком](../../apps/backend/src/queues/processors/email.processor.ts). При остановке реплики закрывайте её ресурсы, сохраняя доступность общей очереди. Проверьте повтор после успешной отправки и потери подтверждения, а также отсутствие очереди в выбранной среде.

Для Temporal начните с [запуска агента](../../apps/backend/src/temporal/agent-orchestration.controller.ts), затем сверьте [worker](../../apps/workers/src/worker.ts) и [внутренние вызовы](../../apps/backend/src/temporal/internal-workers.controller.ts). Для резервирования, завершения и возврата средств проверьте WorkerTokenGuard, идентичность операции и конкурирующие исходы. Токен процесса и право пользователя на конкретный запуск проверяются отдельно.

При изменении схемы следуйте [инструкции миграций](../../apps/backend/README.md). Изменение ключей [Redis](../../apps/backend/src/common/redis-cache.service.ts) проверяйте при смене пользователя и на второй реплике.

[Остановка очереди](../../apps/backend/src/queues/queues.module.spec.ts) · [Письма](../../apps/backend/src/queues/processors/email.processor.spec.ts) · [Блокировка миграций](../../apps/backend/src/database/runner.spec.ts) · [Realtime](../../apps/backend/src/common/redis-io.adapter.spec.ts)
