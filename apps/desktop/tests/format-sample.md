# План запуска сервиса

Короткий **итог**: всё готово, осталось _проверить нагрузку_ и ~~отложить~~ ==назначить дату==. Нажмите <kbd>Ctrl</kbd>+<kbd>K</kbd>, чтобы открыть поиск, а файл лежит в `src/app.ts`. Скорость выросла по данным [1](https://web.dev/articles/vitals) и [документации](https://developer.mozilla.org/ru/)[^speed]. Вода это H~2~O, площадь 25 м^2^, цена $5 и $10.

## Что сделать

1. Собрать проект
   - проверить типы
   - прогнать тесты
2. Выкатить на стенд
   ```bash
   $ pnpm build
   $ docker compose up -d
   ```
3. Открыть доступ

- [x] Домен подключён
- [ ] Резервные копии

> Хороший план сегодня лучше идеального завтра.

> [!NOTE]
> Стенд доступен только из внутренней сети.

> [!TIP]
> Команда `pnpm graph:impact` покажет, что затронет правка.

> [!IMPORTANT]
> Сначала миграция, потом код.

> [!WARNING] Проверьте ключи
> Старые ключи перестанут работать в полночь.

> [!CAUTION]
> Удаление базы нельзя отменить.

<details><summary>Подробности о миграции</summary>

Миграция добавляет два столбца и **не блокирует** таблицу.

- время: около минуты
- откат: одна команда

</details>

## Формулы

Дискриминант $D = b^2 - 4ac$ задаёт число корней, а корни равны:

$$
x_{1,2} = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$

$$\begin{aligned} 2x + 6 &= 14 \\ 2x &= 8 \\ x &= 4 \end{aligned}$$

\[ A = \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}, \quad \int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2} \]

$$\ce{2H2 + O2 -> 2H2O}$$

$$\broken{x$$

## Код

```ts title="src/orders/total.ts"
import { sum } from "./math";

type Order = Readonly<{ id: number; price: number; tags?: string[] }>;

/** Сумма заказа со скидкой */
export async function total(orders: readonly Order[], rate = 0.2) {
  const prices = orders.map((order) => order.price * (1 - rate));
  if (!prices.length) return null;
  return `Итого: ${sum(prices).toFixed(2)}`;
}
```

```python
from dataclasses import dataclass

@dataclass
class User:
    name: str
    age: int = 18

    def greet(self) -> str:
        return f"Привет, {self.name}!"
```

```diff
--- a/config.ts
+++ b/config.ts
@@ -1,3 +1,3 @@
 export const config = {
-  retries: 1,
+  retries: 3,
 };
```

```json
{
  "name": "genyxo",
  "private": true,
  "version": "1.4.0",
  "scripts": { "build": "next build", "test": "vitest" },
  "count": 3
}
```

```
2026-12-24 10:02:11  INFO  сервер запущен на порту 3000
2026-12-24 10:02:14  WARN  медленный запрос: 1240 мс
```

## Данные

| Тариф    | Цена, $ | Запросов |    Поддержка    |
| :------- | ------: | -------: | :-------------: |
| Базовый  |       9 |    1 000 |      почта      |
| Команда  |      49 |   25 000 |       чат       |
| Компания |     199 |  400 000 | личный менеджер |

```csv
город,жители,рост
Киев,2952000,1.2%
Львов,717000,0.8%
Одесса,1010000,-0.3%
```

## Схема

```mermaid
flowchart LR
  A[Запрос] --> B{Есть кэш?}
  B -->|да| C[Ответ]
  B -->|нет| D[(База)]
  D --> C
```

```mermaid
sequenceDiagram
  participant U as Пользователь
  participant S as Сервер
  U->>S: Вход
  S-->>U: Код
  Note over U,S: Код живёт 5 минут
```

---

Готово.

[^speed]: Замеры сделаны на стенде, 95-й процентиль.
