# Граф проекта

Сгенерировано командой `pnpm graph:generate`. [Запросы и ограничения](README.md)

## Пакеты

```mermaid
flowchart LR
  n0["subscription-api-backend"]
  n1["genyxo-agent-browser"]
  n2["genyxo-vscode"]
  n3["genyxo-frontend"]
  n4["@genyxo/workers"]
  n5["@genyxo/cli"]
  n6["@genyxo/config"]
  n7["@genyxo/contracts"]
  n8["@genyxo/db"]
  n9["@genyxo/sdk"]
  n10["@genyxo/ui"]
  n0 --> n6
  n0 --> n7
  n0 --> n8
  n2 --> n9
  n3 --> n10
  n5 --> n9
  n7 --> n6
```

Стрелка ведёт от потребителя к зависимости. Учтены зависимости разработки.

## Покрытие

| Каталог | Файлы | Импорты | Вызовы | Маршруты | HTTP-связи | Сущности |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [apps/ai-gateway](../../apps/ai-gateway) | 26 | 89 | 0 | 7 | 0 | 0 |
| [apps/backend](../../apps/backend) | 266 | 657 | 2570 | 215 | 0 | 22 |
| [apps/browser](../../apps/browser) | 5 | 5 | 56 | 0 | 0 | 0 |
| [apps/sandbox](../../apps/sandbox) | 3 | 1 | 0 | 0 | 0 | 0 |
| [apps/status-page](../../apps/status-page) | 1 | 0 | 40 | 0 | 0 | 0 |
| [apps/synthetics](../../apps/synthetics) | 3 | 3 | 0 | 3 | 0 | 0 |
| [apps/vscode-extension](../../apps/vscode-extension) | 3 | 3 | 6 | 0 | 0 | 0 |
| [apps/web](../../apps/web) | 401 | 834 | 3520 | 0 | 39 | 0 |
| [apps/workers](../../apps/workers) | 13 | 20 | 55 | 0 | 0 | 0 |
| [packages/cli](../../packages/cli) | 2 | 2 | 12 | 0 | 0 | 0 |
| [packages/config](../../packages/config) | 2 | 0 | 0 | 0 | 0 | 0 |
| [packages/contracts](../../packages/contracts) | 5 | 6 | 4 | 0 | 2 | 0 |
| [packages/db](../../packages/db) | 10 | 8 | 29 | 0 | 0 | 6 |
| [packages/sdk](../../packages/sdk) | 5 | 8 | 30 | 0 | 2 | 0 |
| [packages/ui](../../packages/ui) | 13 | 23 | 22 | 0 | 0 | 0 |

Групп циклических импортов с учётом типов — 3, без явных type-only связей — 0. Неразрешённых локальных импортов — 0.

## Статические совпадения HTTP

Число на стрелке показывает совпадения мест вызова с маршрутами. Фактическую доставку проверяйте через proxy и ingress.

```mermaid
flowchart LR
  n9["packages/sdk"] -->|2| n11["apps/ai-gateway"]
  n3["apps/web"] -->|39| n0["apps/backend"]
  n7["packages/contracts"] -->|2| n0["apps/backend"]
```

## Связи TypeORM

```mermaid
flowchart LR
  n12["conversation"]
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
  n23["notifications"]
  n24["support_tickets"]
  n25["users"]
  n26["transactions"]
  n27["auth_sessions"]
  n28["audit_logs"]
  n29["payment_events"]
  n30["billing_profiles"]
  n31["invoices"]
  n32["invoice_sequences"]
  n33["funnel_daily"]
  n34["chat_projects"]
  n35["chat_library_items"]
  n36["generated_media"]
  n37["chat_workspace_records"]
  n38["knowledge_sources"]
  n39["knowledge_chunks"]
  n12 -->|user| n25
  n12 -->|messages| n22
  n22 -->|conversation| n12
  n22 -->|user| n25
  n23 -->|user| n25
  n24 -->|user| n25
  n25 -->|transactions| n26
  n25 -->|tickets| n24
  n25 -->|messages| n22
  n25 -->|notifications| n23
  n25 -->|conversations| n12
  n25 -->|referrer| n25
  n25 -->|referrals| n25
  n26 -->|user| n25
  n27 -->|user| n25
  n30 -->|user| n25
  n38 -->|project| n34
  n39 -->|source| n38
```

Тип и направление отношения доступны в `relations`. Наличие декоратора не подтверждает внешний ключ в конкретной БД.

<!-- structure 7910467735c90cb6ca7dddcfe0f8a14b77fdf64c9665c7f0032eb38f980d31fc -->
