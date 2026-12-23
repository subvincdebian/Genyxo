# P03: проверка Account в изолированной лаборатории

[Адаптер](./lab-account-sessions.ts) не импортируется в `AuthModule`/`AppModule`, не добавляет маршрутов, таблиц, переменных окружения или фоновых задач. Он рассчитан на одноразовый процесс лаборатории и только синтетические аккаунты. Передавать действующие production cookie/ключи нельзя.

## Явное подключение в скрипте лаборатории

Используйте уже инициализированный TypeORM `DataSource` **одноразовой** Account БД (режим чтения схемы; не нужно запускать миграции для этого адаптера) и `JwtService` с тем же _лабораторным_ ключом, что использует стенд. Рабочий каталог запуска не должен содержать пользовательский `.env`. Сначала выполните обычный вход через Account / web proxy синтетическим пользователем. Передайте только исходное значение HttpOnly `gx_session`, не UI-маркер и не весь HTTP-заголовок. Не печатайте cookie, bearer или значения конфигурации.

```ts
const nativeStore = new EphemeralLabNativeSessions();
const testAdapter = new LabNativeAccountSessions(
  labJwtService, // JwtService из lab Account или настроенный его lab key
  new PrimaryAccountBrowserSessions(disposableDataSource),
  nativeStore,
);

const browser = await testAdapter.fromBrowserCookie(labCookie);
// Если null: не продолжать. В HTTP-контракте отдельно действуют consent/PKCE/state.
const grant =
  browser && (await testAdapter.issueForActiveBrowserSession(browser));
const principal =
  grant && (await testAdapter.fromNativeBearer(grant.accessToken));
// Для проверки: реальный /auth/logout с labCookie, затем fromNativeBearer → null.
// Не логируйте principal IDs или credential; выводите только результаты проверок.
```

Для отдельного локального harness с [P03 HTTP-модулем](./native-http.module.ts) передайте тот же адаптер в `identity` и `sessions`, отдельный `CodeStore`, точный HTTPS consent origin и явный `nativeAuth: true`. Только тестовый модуль должен его импортировать. Не звать issue напрямую в сетевом маршруте: это внутренний seam после атомарного использования кода.

## Границы проверки

- Подпись и срок браузерного JWT проверяет существующий Nest JwtService (HS256); web marker и лаб. bearer не принимаются как cookie. Хэшем JWT вычисляется точный ID существующей `AuthSession`, как в Account. Чтение идёт по паре (ID, account) на master; join сверяет срок, отзыв, владельца и текущую версию пользователя. Срок записи обязан совпасть с подписанным сроком JWT.
- Выданный bearer — новый opaque секрет с отдельным пространством имён; в хранилище только его digest и метаданные. Срок — не более 5 минут и не дольше родительской браузерной сессии. При выдаче повторно проверяется исходная web-сессия, а при каждом использовании проверяются активный родитель, версия и актуальность отдельной native-сессии. Отзыв самого bearer не отзывает web-сессию; выход web и общий отзыв делают дочерние lab-сессии недействительными.
- Хранилище намеренно volatile (до 100 записей, один процесс, без автоматического TTL-сервиса; просроченное удаляется при обращении и добавлении). Перезапуск ломает все lab tokens. Генерация и DB-проверка не составляют распределённую транзакцию; повторная проверка снижает гонку, но уже выполняющийся запрос после авторизации не отзывается задним числом.
- Обычный [JWT guard](../jwt.strategy.ts) **не принимает** opaque lab bearer; профиль и другие продуктовые маршруты не начинают его поддерживать. В отдельном lab-only guard можно позвать `fromNativeBearer` и только после успеха передать Account principal; права на организацию и объект проверяются дальше по обычным правилам. Для продукта нужны shared persisted session lifecycle/DB transaction boundary, device/tenant binding, отзыв подписок, отдельное решение о native Account guard и точке issuer, тесты смены реплик, системный браузер и Keychain/Credential Vault. Не подменять это включением web JWT для native.
- [Regression spec](./lab-account-sessions.spec.ts) использует настоящий JwtService с случайными тестовыми ключами, fake primary query runner и ограниченное lab хранилище; он не обращается к реальной БД и сам не доказывает web/Rust/proxy E2E. Для настоящего локального MySQL используйте отдельный lab smoke выше.
- [Docker smoke](../../../../../docs/desktop/bench/docker-lab/native-account-smoke.cjs) отдельно прошёл с настоящим локальным AppModule, одноразовыми MySQL/Redis и синтетическим профилем: обычный web login → primary read `AuthSession` → одноразовый Redis code → отдельный lab bearer; повтор кода отклонён, обычный web logout инвалидирует bearer. Скрипт не регистрирует native HTTP-маршруты и не заменяет фактическую проверку системного браузера, Rust или двух ОС.

Проверка: `pnpm --filter subscription-api-backend run test --runInBand src/auth/native-desktop/lab-account-sessions.spec.ts`.
