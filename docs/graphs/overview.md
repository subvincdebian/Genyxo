# Граф проекта

Сгенерировано командой `pnpm graph:generate`. [Запросы и ограничения](README.md)

## Пакеты

```mermaid
flowchart LR
  n0["subscription-api-backend"]
  n1["genyxo-agent-browser"]
  n2["@genyxo/desktop"]
  n3["genyxo-vscode"]
  n4["genyxo-frontend"]
  n5["@genyxo/workers"]
  n6["@genyxo/cli"]
  n7["@genyxo/config"]
  n8["@genyxo/contracts"]
  n9["@genyxo/db"]
  n10["@genyxo/sdk"]
  n11["@genyxo/ui"]
  n0 --> n7
  n0 --> n8
  n0 --> n9
  n2 --> n8
  n3 --> n10
  n4 --> n11
  n6 --> n10
  n8 --> n7
```

Стрелка ведёт от потребителя к зависимости. Учтены зависимости разработки.

## Покрытие

| Каталог | Файлы | Импорты | Вызовы | Маршруты | HTTP-связи | Сущности |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [apps/ai-gateway](../../apps/ai-gateway) | 30 | 109 | 0 | 8 | 0 | 0 |
| [apps/backend](../../apps/backend) | 421 | 1325 | 6057 | 303 | 0 | 32 |
| [apps/browser](../../apps/browser) | 7 | 7 | 80 | 0 | 0 | 0 |
| [apps/desktop](../../apps/desktop) | 342 | 1650 | 7419 | 0 | 0 | 0 |
| [apps/sandbox](../../apps/sandbox) | 2 | 0 | 0 | 0 | 0 | 0 |
| [apps/status-page](../../apps/status-page) | 1 | 0 | 55 | 0 | 0 | 0 |
| [apps/synthetics](../../apps/synthetics) | 3 | 3 | 0 | 3 | 0 | 0 |
| [apps/vscode-extension](../../apps/vscode-extension) | 5 | 5 | 18 | 0 | 0 | 0 |
| [apps/web](../../apps/web) | 546 | 1501 | 6171 | 0 | 41 | 0 |
| [apps/workers](../../apps/workers) | 15 | 25 | 73 | 0 | 0 | 0 |
| [packages/cli](../../packages/cli) | 3 | 3 | 24 | 0 | 0 | 0 |
| [packages/config](../../packages/config) | 2 | 0 | 0 | 0 | 0 | 0 |
| [packages/contracts](../../packages/contracts) | 10 | 14 | 858 | 0 | 2 | 0 |
| [packages/db](../../packages/db) | 10 | 8 | 29 | 0 | 0 | 6 |
| [packages/sdk](../../packages/sdk) | 5 | 9 | 47 | 0 | 3 | 0 |
| [packages/ui](../../packages/ui) | 13 | 23 | 22 | 0 | 0 | 0 |

Групп циклических импортов с учётом типов — 6, без явных type-only связей — 1. Неразрешённых локальных импортов — 0.

### Группы после исключения явных импортов типов

- [app-context.tsx](../../apps/desktop/src/workspace/app-context.tsx), [code-instance.ts](../../apps/desktop/src/workspace/code-instance.ts)

## Статические совпадения HTTP

Число на стрелке показывает совпадения мест вызова с маршрутами. Фактическую доставку проверяйте через proxy и ingress.

```mermaid
flowchart LR
  n8["packages/contracts"] -->|2| n0["apps/backend"]
  n10["packages/sdk"] -->|3| n12["apps/ai-gateway"]
  n4["apps/web"] -->|41| n0["apps/backend"]
```

## Связи TypeORM

```mermaid
flowchart LR
  n13["organizations"]
  n14["org_memberships"]
  n15["workspaces"]
  n16["api_keys"]
  n17["sso_connections"]
  n18["scim_tokens"]
  n19["integration_actions"]
  n20["integration_clients"]
  n21["integration_connections"]
  n22["messages"]
  n23["transactions"]
  n24["notifications"]
  n25["support_tickets"]
  n26["users"]
  n27["conversation"]
  n28["chat_workspace_records"]
  n29["chat_library_items"]
  n30["generated_media"]
  n31["chat_artifacts"]
  n32["chat_artifact_versions"]
  n33["auth_sessions"]
  n34["chat_handoffs"]
  n35["chat_projects"]
  n36["audit_logs"]
  n37["billing_profiles"]
  n38["knowledge_sources"]
  n39["knowledge_chunks"]
  n40["invoices"]
  n41["invoice_sequences"]
  n42["staff_members"]
  n43["activity_daily"]
  n44["metrics_daily"]
  n45["ai_usage_daily"]
  n46["service_settings"]
  n47["support_messages"]
  n48["support_files"]
  n49["payment_events"]
  n50["funnel_daily"]
  n22 -->|conversation| n27
  n22 -->|user| n26
  n23 -->|user| n26
  n24 -->|user| n26
  n25 -->|user| n26
  n26 -->|transactions| n23
  n26 -->|tickets| n25
  n26 -->|messages| n22
  n26 -->|notifications| n24
  n26 -->|conversations| n27
  n26 -->|referrer| n26
  n26 -->|referrals| n26
  n27 -->|user| n26
  n27 -->|messages| n22
  n33 -->|user| n26
  n37 -->|user| n26
  n38 -->|project| n35
  n39 -->|source| n38
  n42 -->|user| n26
```

Тип и направление отношения доступны в `relations`. Наличие декоратора не подтверждает внешний ключ в конкретной БД.

<!-- structure 704272d6880bdda36acf0d05ba0fd7639e7ffb1af0c458ae8a60ea27f04863a7 -->
