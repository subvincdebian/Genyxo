# CSS и границы FSD

[Web](../README.md) · [Дизайн-система](../../../docs/design/README.md) · [Токены](../../../docs/design/tokens.md)

## Каскад

[Root layout](../app/layout.tsx) импортирует tailwind.css, theme.css, fonts.css, avatar.css и appearance.css. Проверьте фактический порядок импортов при изменении каскада. [Tailwind](../src/fsd/shared/styles/tailwind.css) подключает theme и utilities с префиксом `gx` без Preflight, затем `@genyxo/ui/tokens.css`. Пример утилиты — `gx:flex`.

Для локального правила используйте CSS Module рядом с компонентом. Для общей таблицы маршрута проверьте [PostCSS scope](../scripts/postcss-route-scope.cjs), соответствующий layout и селектор контейнера. Не переносите таблицы маршрутов в root без проверки переходов между страницами. В существующих таблицах сохраняйте порядок каскада, единицы, media queries и имена keyframes. Префикс `genyxo-` предотвращает пересечение legacy-анимаций с Tailwind.

## Импорты

`@/` ведёт в `src/fsd/`. Направление зависимостей — app → pages → widgets → features → entities → shared. [Проверка архитектуры](../scripts/check-architecture.mjs) запрещает восходящие и межслайсовые импорты одного слоя с исключениями для app и shared. Из src нельзя импортировать точки входа App Router.

Из корня выполните `pnpm run web:check`. Линтер проверяет импорты кода. CSS, доступность ассетов, публичный API слайса и реальное поведение темы требуют отдельного review. После изменения CSS проверьте прямую загрузку, клиентский переход и возврат назад.
