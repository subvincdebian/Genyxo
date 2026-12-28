# Администрирование, аудит и обращения

[Домены backend](README.md)

В [панели](../../apps/backend/src/admin/admin.controller.ts) отделяйте просмотр от изменения кредитов и обработки обращений. Проверьте защиту endpoint прямым HTTP-запросом без доступа к интерфейсу. Сверьте итог операции и запись в [аудите](../../apps/backend/src/audit/audit.service.ts) отдельно. Сбой сохранения аудита может вернуть `null`. Перед изменением состава событий проверьте [экспорт SIEM](../../apps/backend/src/audit/siem-export.service.ts).

Роли, второй шаг и адрес портала описаны в [портале команды](admin.md).

Обращение в [поддержку](../../apps/backend/src/support/support.controller.ts) — переписка: ответ человека открывает его снова, ответ команды помечает его отвеченным, закрыть может любая сторона. Сравните `GET /support/tickets/:id` с [маршрутами команды](../../apps/backend/src/support/staff-support.controller.ts): имена сотрудников видит только команда. Для ответа проверьте постановку письма в [очередь](execution.md). После переподключения [канала уведомлений](../../apps/backend/src/notifications/notifications.gateway.ts) сверяйте список и счётчик непрочитанных через [HTTP](../../apps/backend/src/notifications/notifications.controller.ts). Повтор отметки о прочтении не должен дважды уменьшать счётчик.

`GET /notifications` принимает `before`, `limit`, `category` и `unread` и отдаёт массив. `DELETE /notifications/:id` и `DELETE /notifications` удаляют уведомления владельца. Записи старше 180 дней удаляет обслуживание. Ссылка в уведомлении ведёт только внутрь сайта.

[Контроллер администратора](../../apps/backend/src/admin/admin.controller.spec.ts) · [Сбои аудита](../../apps/backend/src/audit/audit.service.spec.ts) · [Настройки уведомлений](../../apps/backend/src/notifications/notification-preferences.spec.ts)
