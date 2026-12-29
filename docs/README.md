# Документация Genyxo

| Задача                          | С чего начать                                                                | Что проверить                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Войти в проект                  | [Обзор](../README.md), [локальный запуск](local-development.md)              | [Web](../apps/web/README.md), [API](../apps/backend/README.md), [VS Code](../apps/vscode-extension/README.md) |
| Передать работу агенту          | [Инструкции](../AGENTS.md), [бриф изменения](briefs/change.md)               | [Критерии готовности](../CONTRIBUTING.md)                                                                     |
| Определить продуктовый сценарий | [Бриф продукта](briefs/product.md)                                           | [Контракт UX](../UX-CONTRACT.md)                                                                              |
| Спроектировать интерфейс        | [Визуальные правила](../DESIGN.md), [дизайн-система](design/README.md)       | [Токены](design/tokens.md), [CSS и FSD](../apps/web/docs/styles.md)                                           |
| Изменить API или хранение       | [Архитектура](architecture.md), [ADR](adr/README.md)                         | [Совместимость и проверки](../CONTRIBUTING.md)                                                                |
| Подготовить выпуск              | [Развёртывание](../DEPLOYMENT.md), [версии пакетов](../.changeset/README.md) | [Платежи](payments-launch-checklist.md), [контроли и восстановление](SOC2-CONTROLS.md)                        |
| Сообщить об уязвимости          | [Закрытый канал](../SECURITY.md)                                             | Удалить секреты и персональные данные из примера                                                              |
| Исследовать Desktop             | [Концепция и прототип](desktop/README.md)                                    | [Дизайн](desktop/design.md), [архитектура](desktop/architecture.md), [фазы](desktop/phases.md)                |

## Быстрый поиск

- [Агенты](agents/onboarding.md) · [Выбор контекста](agents/task-routing.md) · [Проверки](agents/verification.md)
- [Домены backend](domains/README.md) · [Портал команды](domains/admin.md) · [Сервисы](architecture/services.md) · [Контекст](architecture/system-context.md) · [Потоки](architecture/data-flow.md) · [Правила зависимостей](architecture/dependency-rules.md)
- [Граф и анализ изменений](graphs/README.md) · [Схема пакетов и сущностей](graphs/overview.md)
- [API](api/README.md) · [Базы данных](database/README.md) · [Безопасность](security/README.md) · [Тесты](testing/README.md)
- [Эксплуатация](operations/README.md) · [Диагностика](runbooks/README.md)

## Как поддерживать актуальность

Команды принадлежат manifest и workflow, значения стилей — CSS, пользовательские ожидания — UX-контракту. ADR объясняет выбор и ограничения. Если поведение расходится с контрактом, зафиксируйте воспроизводимый пример и согласуйте изменение требования отдельно.

При добавлении документа включите ссылку отсюда или из профильного раздела. Сохраняйте старые пути при переносе через короткую страницу со ссылкой. Для нового сценария укажите область, статус, способ проверки и условия отказа. Данные о конкретном запуске храните в отчёте проверки.
