# Реальный Desktop по prototype.html

Снимки обычной сборки в headless Edge без аккаунта, системной рамки и тестовой истории. Источник формы — [prototype.html](../../prototype.html); сравнение геометрии — [визуальная сверка](../prototype-visual.md).

- [1918×1021, тёмная тема, русский](ordinary-1918-dark-ru.png)
- [1366×768, светлая тема, английский](ordinary-1366-light-en.png)
- [390×740, светлая тема, английский](ordinary-390-light-en.png)
- [390×740, тёмная тема, масштаб 200%](ordinary-390-dark-en-200.png)

В карточках изображены условные формы, а не история и не файлы пользователя. CSV и проверка патча открывают реальные локальные инструменты. Документы и неподдерживаемые действия не имитируются. Кнопки перехода к веб-чату нет.

После сборки `pnpm --filter @genyxo/desktop build`:

```powershell
node apps/desktop/tests/native-workspace-renderer.mjs apps/desktop/dist docs/desktop/progress/prototype-renderer-evidence
node apps/desktop/tests/offline-orders-browser.mjs apps/desktop/dist
node apps/desktop/tests/offline-patch-browser.mjs apps/desktop/dist
```

Поток ответа воспроизводится тестовым нативным контрактом, а не живым провайдером. Эти снимки не подтверждают боевой вход, платные вызовы или установленный WebView2.
