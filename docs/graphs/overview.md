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
  n3 --> n10
  n4 --> n11
  n6 --> n10
  n8 --> n7
```

Стрелка ведёт от потребителя к зависимости. Учтены зависимости разработки.

## Покрытие

| Каталог | Файлы | Импорты | Вызовы | Маршруты | HTTP-связи | Сущности |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [apps/ai-gateway](../../apps/ai-gateway) | 26 | 89 | 0 | 7 | 0 | 0 |
| [apps/backend](../../apps/backend) | 313 | 821 | 3605 | 248 | 0 | 22 |
| [apps/browser](../../apps/browser) | 5 | 5 | 56 | 0 | 0 | 0 |
| [apps/desktop](../../apps/desktop) | 152 | 548 | 2954 | 0 | 0 | 0 |
| [apps/sandbox](../../apps/sandbox) | 3 | 1 | 0 | 0 | 0 | 0 |
| [apps/status-page](../../apps/status-page) | 1 | 0 | 40 | 0 | 0 | 0 |
| [apps/synthetics](../../apps/synthetics) | 3 | 3 | 0 | 3 | 0 | 0 |
| [apps/vscode-extension](../../apps/vscode-extension) | 3 | 3 | 6 | 0 | 0 | 0 |
| [apps/web](../../apps/web) | 450 | 1017 | 4107 | 0 | 43 | 0 |
| [apps/workers](../../apps/workers) | 13 | 20 | 55 | 0 | 0 | 0 |
| [packages/cli](../../packages/cli) | 2 | 2 | 12 | 0 | 0 | 0 |
| [packages/config](../../packages/config) | 2 | 0 | 0 | 0 | 0 | 0 |
| [packages/contracts](../../packages/contracts) | 5 | 6 | 4 | 0 | 2 | 0 |
| [packages/db](../../packages/db) | 10 | 8 | 29 | 0 | 0 | 6 |
| [packages/sdk](../../packages/sdk) | 5 | 8 | 30 | 0 | 2 | 0 |
| [packages/ui](../../packages/ui) | 13 | 23 | 22 | 0 | 0 | 0 |

Групп циклических импортов с учётом типов — 4, без явных type-only связей — 0. Неразрешённых локальных импортов — 0.

## Статические совпадения HTTP

Число на стрелке показывает совпадения мест вызова с маршрутами. Фактическую доставку проверяйте через proxy и ingress.

```mermaid
flowchart LR
  n10["packages/sdk"] -->|2| n12["apps/ai-gateway"]
  n4["apps/web"] -->|43| n0["apps/backend"]
  n8["packages/contracts"] -->|2| n0["apps/backend"]
```

## Связи TypeORM

```mermaid
flowchart LR
  n13["conversation"]
  n14["organizations"]
  n15["org_memberships"]
  n16["workspaces"]
  n17["api_keys"]
  n18["sso_connections"]
  n19["scim_tokens"]
  n20["integration_actions"]
  n21["integration_clients"]
  n22["integration_connections"]
  n23["messages"]
  n24["notifications"]
  n25["support_tickets"]
  n26["users"]
  n27["transactions"]
  n28["auth_sessions"]
  n29["audit_logs"]
  n30["payment_events"]
  n31["billing_profiles"]
  n32["invoices"]
  n33["invoice_sequences"]
  n34["funnel_daily"]
  n35["chat_projects"]
  n36["chat_library_items"]
  n37["generated_media"]
  n38["chat_workspace_records"]
  n39["knowledge_sources"]
  n40["knowledge_chunks"]
  n13 -->|user| n26
  n13 -->|messages| n23
  n23 -->|conversation| n13
  n23 -->|user| n26
  n24 -->|user| n26
  n25 -->|user| n26
  n26 -->|transactions| n27
  n26 -->|tickets| n25
  n26 -->|messages| n23
  n26 -->|notifications| n24
  n26 -->|conversations| n13
  n26 -->|referrer| n26
  n26 -->|referrals| n26
  n27 -->|user| n26
  n28 -->|user| n26
  n31 -->|user| n26
  n39 -->|project| n35
  n40 -->|source| n39
```

Тип и направление отношения доступны в `relations`. Наличие декоратора не подтверждает внешний ключ в конкретной БД.

<!-- structure b5b986312661b71093f87d22c1767b515ba16aba450851bbbd36c398f59a9d07 -->
