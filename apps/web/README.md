# Genyxo frontend

Next.js App Router, React, TypeScript та Tailwind CSS. Відтворено розмітку, ресурси,
адаптивні стилі й старі адреси сторінок. Застосунок не залежить від колишніх
кореневих `public/` та `secure_html/`; ресурси Next.js знаходяться у `apps/web/public/`.

## Запуск

З кореня виконайте [підготовку середовища](../../docs/local-development.md) з Node.js 24 і pnpm 10.5.2. Запустіть `pnpm run start:dev` і `pnpm run web:dev` у різних терміналах.

[Дизайн-система](../../docs/design/README.md) · [Токени](../../docs/design/tokens.md) · [CSS і FSD](docs/styles.md) · [UX](../../UX-CONTRACT.md)

Backend працює на порту 3000, frontend — на 3001. `BACKEND_URL` задає адресу
NestJS під час запуску (не під час build) для серверних Route Handlers `/api/*` та OAuth `/auth/*`. `NEXT_PUBLIC_SOCKET_URL`
задає публічну адресу NestJS для прямого Socket.IO підключення. Для локального
роздільного запуску додайте адресу frontend до backend `ALLOWED_ORIGINS`.
Backend `FRONTEND_URL=http://localhost:3001` задає OAuth/email/referral та
платіжні return URLs. `SITE_URL` та `NOWPAYMENTS_IPN_URL` залишаються адресами
backend для webhook. Для Google/Facebook задайте відповідні callback URL
і зареєструйте їх у кабінеті провайдера; сам `.env` не змінює allowed redirect URIs.
Для спільного домену з nginx, який проксіює `/socket.io/`, залиште
`NEXT_PUBLIC_SOCKET_URL` порожнім. Ця змінна вбудовується під час збірки.

```powershell
pnpm run web:check
pnpm run web:build
pnpm run web:start
```

`start` готує assets і запускає standalone server. За замовчуванням він слухає
`127.0.0.1:3001`; доступні змінні `PORT` та `HOSTNAME`.

## Архітектура

- `app/` — маршрути, layout та metadata Next.js.
- `src/fsd/pages/` — композиція сторінок та їхній життєвий цикл.
- `src/fsd/widgets/` — React-розмітка великих блоків.
- `src/fsd/features/` — сценарії чату, каталогу, профілю, підтримки та сповіщень.
- `src/fsd/entities/session/` — стан імені користувача та серверна перевірка доступу адміністратора.
- `src/fsd/shared/` — i18n, конфігурація, стилі та керування ресурсами сторінки.

Alias `@/` відповідає `src/fsd/`. Вкладений каталог `fsd` запобігає конфлікту
FSD `pages` із зарезервованим Next.js Pages Router. Перевірка архітектури у lint
відхиляє імпорти у вищі шари та імпорти між різними slices одного шару, крім app і shared.

Мовний стан, підтримка й сповіщення реалізовані React hooks/components.
Складні сценарії каталогу, чату, профілю та адмінки збережено в модульних
контролерах сумісності. Вони працюють із DOM усередині React-розмітки;
це ще не повністю декларативна React-реалізація всієї бізнес-логіки.
`ControllerScope` прибирає listeners, timers, observers, запити та socket
при виході зі сторінки. Обробники скомпільовані: немає `eval`, `Function`
чи виконання HTML scripts. Динамічний HTML проходить DOMPurify.

Tailwind працює з префіксом `gx` без Preflight. Оригінальні точні CSS-правила
збережені разом із Tailwind utilities, щоб не змінювати геометрію дизайну.
Оригінальні HTML/JS не є ресурсами нового Next.js застосунку.

Інструменти початкової міграції виведено з робочого дерева. Звичайний build
використовує лише поточні модулі Next.js та ресурси `apps/web/public/`.

## Сумісність та перевірки

Збережено `.html` адреси, параметри історії чату, API DTO, JWT Bearer headers,
SSE та OAuth redirect routes. `/gate.html`, `/admin.html` і старий admin panel URL
ведуть на `/admin`; доступ відкривається лише після відповіді захищеного NestJS
endpoint. Значення role у localStorage не надає доступу.

```powershell
pnpm run web:check
pnpm run web:build
pnpm --filter genyxo-frontend exec playwright install chromium
pnpm run test:web
```

Playwright використовує тестові API-відповіді для сторінок, помилок мутацій,
локалізації, SSE, санітизації й авторизації. Окремі тести піднімають локальний
HTTP upstream на порту 3000 для перевірки реального Next proxy та SSE паузи
32 секунди; якщо порт зайнятий, лише ці тести пропускаються.

Реальні платежі, зовнішні OAuth провайдери та генерація відео потребують
налаштованого backend і облікових даних; fixtures не доводять їхню роботу.
Збережено обмеження вихідного застосунку: симуляцію зміни пароля,
демонстраційні графіки/dashboard та надсилання локального blob URL для аватара.
Вибіркове порівняння не гарантує піксельну тотожність усіх можливих станів.
