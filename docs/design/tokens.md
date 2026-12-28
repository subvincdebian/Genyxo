# Дизайн-токены web

[Дизайн-система](README.md) · [Решение о темах](../adr/0003-themes.md)

## Где менять значение

- [DESIGN.md](../../DESIGN.md) хранит намерение и палитру в YAML. [tokens.css](../../packages/ui/src/tokens.css) задаёт Tailwind `@theme`. Синхронизация этих значений ручная.
- [tailwind.css](../../apps/web/src/fsd/shared/styles/tailwind.css) подключает токены. [theme.css](../../apps/web/src/fsd/shared/styles/theme.css) задаёт роли `:root`, светлую тему и псевдонимы workspace.
- [appearance.css](../../apps/web/src/fsd/shared/ui/appearance.css) применяет сохранённые параметры. Проверяйте вычисленное значение на самом элементе, в том числе внутри портала.

## Базовые значения theme.css

| Роль               | Переменная           | Тёмная  | Светлая |
| ------------------ | -------------------- | ------- | ------- |
| Полотно            | `--gx-bg`            | #0c0d0d | #fbfcfb |
| Навигация          | `--gx-sidebar`       | #070808 | #f3f5f4 |
| Поверхность        | `--gx-surface`       | #131515 | #ffffff |
| Панель             | `--gx-surface-2`     | #191c1c | #ffffff |
| Верхний слой       | `--gx-elevated`      | #1f2323 | #ffffff |
| Основной текст     | `--gx-text`          | #f3f5f4 | #101614 |
| Вторичный текст    | `--gx-text-2`        | #c3c9c6 | #3f4a46 |
| Приглушённый текст | `--gx-muted`         | #858d8a | #6d7773 |
| Акцент             | `--gx-accent`        | #5ee0c4 | #1f9c84 |
| Ошибка             | `--gx-danger`        | #f0897c | #b3362a |
| Усиленный акцент   | `--gx-accent-strong` | #39a994 | #16806c |

Палитра `--color-gx-muted` фиксирована. Для адаптивного текста используйте `--gx-muted` и проверьте контраст на итоговом фоне. В `--color-gx-surface` запасное значение применяется при отсутствии `--gx-surface`. Граница, hover и active используют прозрачность, поэтому их вид зависит от подложки.

## Типографика, форма и движение

| Назначение                 | Источник                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Основной текст и заголовки | `--gx-font` начинается с Inter, `--gx-display` с Inter Tight. [Локальные шрифты](../../apps/web/public/fonts/README.md)                               |
| Размеры workspace          | `--gx-ui-size` и `--gx-code-size` учитывают настройки интерфейса и кода                                                                               |
| Скругление                 | В web `--gx-radius` равен 14px. Общие `--radius-gx-sm/md/lg/pill` задают 0.625rem, 0.875rem, 1.75rem и 9999px                                         |
| Композиция                 | `--spacing-gx-page-max` равен 96rem, `--spacing-gx-section-gap` равен 5rem. Это размеры страницы и секций                                             |
| Движение                   | `--gx-ease` и `--gx-spring` задают кривые. Сверьте [motion.css](../../apps/web/src/fsd/shared/styles/motion.css) и системную настройку reduced motion |

## Пример использования роли

```css
.panel {
  background: var(--gx-surface);
  color: var(--gx-text);
  border: 1px solid var(--gx-border);
  border-radius: var(--gx-radius);
}
```

Перед переименованием найдите определения, `var()`, Tailwind-классы и псевдонимы `--ws-*`. Например, `--ws-panel` ссылается на `--gx-surface-2`. Проверьте реальные фоны и фокус в обеих темах. Правила focus-visible и reduced motion общего пакета ограничены потомками `[data-gx-ui-root]`. Проверьте элементы вне этой области отдельно.
