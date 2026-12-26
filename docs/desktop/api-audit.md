# P00 · Аудит API Genyxo Desktop

Снимок ProjectSite: `215e41f7da33dda7927c9d6c9639043cf6dccba2`, 22.12.2026. Это **контракт по локальному коду**, не инвентаризация production. Проверка действующего прокси с подставным upstream приведена ниже. Nest, база, оплачиваемый провайдер, установленный Tauri-клиент и развёрнутый маршрут в этом прогоне не запускались.

**Вывод.** За веб-вход, проекты, историю и цену отвечает API аккаунта. Gateway для клиентов SDK — другой API с собственным ключом и другим протоколом восстановления. Ни web-маркер, ни ключ Gateway не решают задачу native login. Для MVP сначала подтвердить вход и отзыв на двух ОС, поток с однократным списанием, сверку неизвестного результата и согласие на конкретного получателя. До этого безопасны макеты и локальная работа без отправки.

## Вход → реальный прокси → конец ответа

1. [Страница входа](../../apps/web/app/sign-in/page.tsx) открывает [AuthPage](../../apps/web/src/fsd/pages/auth/ui/AuthPage.tsx). Форма вызывает `postAuth("login", {email,password})` по `/api/auth/login`; для OAuth страница меняет одноразовый web-код через `postAuth("exchange",{code})`. При успехе сохраняет маркер и переходит на разрешённый экран. Не переносить в WebView сбор пароля или браузерное хранилище как отдельный native-протокол.
2. [Catch-all Next](../../apps/web/app/api/%5B%5B...path%5D%5D/route.ts) экспортирует методы [proxyBackendRequest](../../apps/web/src/fsd/shared/server/backend-proxy.ts). Он снимает только префикс `/api`, строит URL на настроенном сервером `BACKEND_URL`, переносит query, разрешённые заголовки и тело; Set-Cookie и поток идут обратно. Служебные endpoints не являются частью клиентского контракта. Ограничение объявленного Content-Length в прокси — не гарантия допустимости файла или права его отдавать.
3. [Auth](../../apps/backend/src/auth/auth.controller.ts) отдаёт JWT в HttpOnly cookie `gx_session` (в production с Secure), а в JSON `access_token` — **маркер**, не секрет для последующего вызова от другого процесса. [Извлечение сессии](../../apps/backend/src/auth/session-cookie.ts), [JWT strategy](../../apps/backend/src/auth/jwt.strategy.ts): проверяются истечение, версия, пользователь и ревокация. POST `auth/session` переносит прежний bearer в cookie, не создаёт native grant. Web OAuth callback возвращается на web sign-in, а DTO exchange содержит только code.
4. [ChatApp](../../apps/web/src/fsd/widgets/chat/ui/ChatApp.tsx) создаёт временные записи и делает `POST /api/chat/stream` с cookies, сообщением, моделью и необязательным conversationId. В этой точке web-код не передаёт clientRequestId. [ChatController](../../apps/backend/src/chat/chat.controller.ts) берёт userId из guard, для auto принимает решение о модели, отвергает неподдерживаемую модель и пустой запрос, проверяет связанные объекты, захватывает ключ повтора (если дан), проверяет/списывает стоимость. Лишь затем начинает SSE и вызывает [ChatService](../../apps/backend/src/chat/chat.service.ts).
5. [Сериализаторы](../../apps/backend/src/common/serializers/chat-events.serializer.ts) и запись в ChatService: conversation присваивает ID, token добавляет текст, done несёт окончательный messageId и creditBalance. Ветви ошибки могут вернуть error, conversationId и rolledBack; есть отдельная обработка возврата. Не обещать возврат при любом stop. При неопределённом сетевом исходе заново читать историю и баланс, не списывать и не повторять автоматически. Закрытие тела ответа не равнозначно подтверждённой остановке генерации.
6. **Наблюдаемое несовпадение:** сервер и его replay передают `token`; текущая ветка ChatApp добавляет `delta` или `content`. Прокси не переименовывает поля. Целевой desktop-декодер обязан собрать два фрагмента, заменить временный ID серверным и показать актуальный баланс. Наличие HTTP 200, одного done или закрывшегося reader — не доказательство видимого ответа. Неподдержанный информационный тип не исполнять; важное неизвестное действие отклонять.

## Таблица операций и границы допуска

Здесь `A` = источник истины — аккаунт Genyxo; идентичность определяется сервером, а не переданным из UI ID. `G` = отдельный Gateway. «0» означает, что у проверенного обработчика не найдено списания кредитов за вызов, не отсутствие инфраструктурных расходов. Названия флагов в таблице — **предлагаемые выпускные переключатели**, не существующие ключи. Владелец — роль, не назначенный человек. Проверки в последней колонке планируются на синтетическом стенде, если не помечены PASS.

| Действие и путь (для A в браузере добавить /api)                                                                    | Вход → выход, проверка доступа                                                                                                                                                                                                                                                                                                                                                                                | Данные, владелец, стоимость                                                                                                                              | Условие допуска / отсутствие API; тест                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A POST auth/login, auth/exchange; POST auth/session, auth/logout                                                    | LoginDto(email,password) или OAuthExchangeDto(code) → Set-Cookie + marker; session требует jwt; logout отзывает сессию и очищает cookie                                                                                                                                                                                                                                                                       | A/Identity; 0                                                                                                                                            | web-путь подтверждён в коде; **nativeAuth OFF**. Тест вход→profile→logout→401; истёкший вход оставляет черновик локально.                                                                                                                                                                                         |
| A GET profile; GET profile/sessions; POST profile/sessions/:id/revoke                                               | JWT → id,name,role,credits и др.; сессии только владельца                                                                                                                                                                                                                                                                                                                                                     | A/Accounts, 0                                                                                                                                            | **accountRead** после nativeAuth. Смена пользователя сбрасывает кеш, окна, ссылки, подписки; отказ — не показывать старый профиль. [Profile](../../apps/backend/src/profile/profile.controller.ts)                                                                                                                |
| A GET chat/projects, chat/conversations; GET chat/history/:id?before=&limit=                                        | guard → userId, id числовой; последняя страница в порядке сообщений; X-Has-More, следующая страница по before                                                                                                                                                                                                                                                                                                 | A/Chat, 0                                                                                                                                                | **historyRead**: проверить поиск границы страниц, чужой объект не раскрывается; offline показывать только явно разрешённый снимок своего профиля.                                                                                                                                                                 |
| A GET chat/workspace/projects/:id/files/:fileId; GET chat/workspace/library; PATCH chat/workspace/conversations/:id | userId из guard, оба ID при чтении файла; patch тела проверяется в сервисе. Облачная ссылка и локальная папка — разные типы объектов                                                                                                                                                                                                                                                                          | A/Workspace, 0 за чтение; файлы пользователя на диске принадлежат ему, не серверу                                                                        | **workspaceRead**: отзыв доступа инвалидирует ссылки/вкладки. Требовать тест по смене профиля; до него локальные файлы — только через picker/IPC. [WorkspaceController](../../apps/backend/src/chat/workspace/workspace.controller.ts)                                                                            |
| A POST chat/route                                                                                                   | RoutePreviewDto: message?, метаданные files?, mode?, preference? → RouteDecision; JWT; учитывает баланс и цену                                                                                                                                                                                                                                                                                                | A/Model routing, 0 за preview; это не публичная гарантия цены/провайдера                                                                                 | **routePreview**: проверить auto при нулевом балансе и исчезнувшей модели; отобразить новый выбор, не заменять получателя молча.                                                                                                                                                                                  |
| A POST chat/stream                                                                                                  | [StreamMessageDto](../../apps/backend/src/chat/dto/stream-message.dto.ts) наследует [SendMessageDto](../../apps/backend/src/chat/dto/send-message.dto.ts): model, message? ≤2000, ≤20 files(name,mime_type,data?,size?), conversationId?, projectId?, presetId?, clientRequestId?, mode?, routePreference? и др. Не пусты message или files. validateChatInput проверяет доступ к разговору, проекту, пресету | A/Chat + Billing; [Pricing](../../apps/backend/src/chat/pricing.service.ts) задаёт model.cost; >0 → deductCredits, недостаток → 403; 0 не списывается    | **accountStream**: два токена→один ответ→done; insufficient funds до SSE, SSE error после старта, потеря сети и повтор отдельно. Не показывать текст произвольных ошибок как действие.                                                                                                                            |
| A POST chat/stream повтор                                                                                           | [WorkspaceService](../../apps/backend/src/chat/workspace/workspace.service.ts) claimRequest и [уникальный ключ записи](../../apps/backend/src/chat/workspace/workspace-record.entity.ts): userId+kind+key; 8–64 ASCII букв/цифр/_/-. complete → replay сохранённого ответа до списания; processing/failed или изменённый отпечаток → конфликт                                                                 | A/Chat + Billing, replay не новый платный запрос. Отпечаток включает message/model/conversationId/projectId/presetId/files; не все поля StreamMessageDto | **safeRetry OFF** до двух одновременных повторов, рестарта и сверки журнала списаний. Нельзя менять mode, recipient, ключи гранта и иные параметры с тем же ID. WorkspaceService зарегистрирован [в модуле](../../apps/backend/src/chat/chat.module.ts), но в контроллере optional: проверить фактическую сборку. |
| A GET chat/workspace/generating; POST chat/workspace/stop                                                           | JWT → {conversationIds,nextTaskAt}; StopGenerationDto с conversationId **или** clientRequestId → {stopped}. Только activeStreams текущего userId и экземпляра; остановка не откатывает уже записанное                                                                                                                                                                                                         | A/Chat; не инициирует новый платный запрос. Итоговые расходы только по серверу                                                                           | **cancelBasic** после stop/done и остановки во время первого сообщения на стенде; stopped=0 — не доказательство завершения. В разрыве пометить «сверяем», не выдавать ложный «отменено».                                                                                                                          |
| A GET chat/message-status/:id                                                                                       | Числовой **messageId**, проверка владельца → isReady,isError,videoUrl,errorDetails. Не статус произвольного запроса                                                                                                                                                                                                                                                                                           | A/Media, 0                                                                                                                                               | **requestStatus OFF**. Нужен читающий статус по (userId,clientRequestId) с каноническими ID и исходом, в т.ч. после рестарта. Пока показывать историю/«неизвестно»; не перепосылать запрос, не обнулять баланс.                                                                                                   |
| A POST chat/run                                                                                                     | RunSnippetDto: python, code ≤20000 → обработка серверного фрагмента; jwt и throttling. Это не среда проверки произвольного локального репозитория                                                                                                                                                                                                                                                             | A/Sandbox, цена запуска отдельно не подтверждена. Исполнитель репозитория отсутствует                                                                    | **repoExec OFF**; в MVP diff/экспорт; V1 — изолированный снимок, квоты CPU/RAM/времени, ограничение записи, без сети/ключей по умолчанию. Проверить остановку дерева процессов и неизменность оригинала. [Серверный runner](../../apps/sandbox/runner.py)                                                         |
| A GET profile/usage, profile/transactions, billing/purchases                                                        | JWT, userId текущего профиля → история использования/покупок. Никогда не путать внешнюю оплату и попытку выполнить задачу                                                                                                                                                                                                                                                                                     | A/Billing, 0 за просмотр, суммы авторитетно на сервере                                                                                                   | **billingRead** после сверки с серверной транзакцией; при offline последняя проверка с датой, без расчёта дебета клиентом. Мутации/покупка скрыты в MVP. [Billing](../../apps/backend/src/billing/billing.controller.ts)                                                                                          |
| G POST /v1/messages; POST /v1/chat/completions                                                                      | Другой origin и [проверка scoped API key](../../apps/ai-gateway/internal/auth/apikey.go), messages:write / chat:write; внешний формат Anthropic/OpenAI, не Account DTO. [SDK](../../packages/sdk/src/client.ts) передаёт Bearer API key                                                                                                                                                                       | G/API Platform: org/user principal, квоты/учёт отдельно; не обещать тот же баланс или цену аккаунта                                                      | **gatewayConsumer OFF**: SDK не обход native login. Клиент для физлица не спрашивает API key. Проверять SDK только отдельным стендом разработчика.                                                                                                                                                                |
| G GET /v1/streams/{stream_id}/events                                                                                | streams:read, stream_id + Last-Event-ID (или last_event_id), другой тип событий; [HTTP router](../../apps/ai-gateway/internal/httpapi/server.go)                                                                                                                                                                                                                                                              | G/Stream store; чтение не доказывает доступ к одноимённым событиям A                                                                                     | В account UI нет такого resume. До отдельного подтверждения привязки stream к владельцу, retention и тарифов не включать мост; проверить срок и пропуски только на стенде.                                                                                                                                        |

## Четыре блокирующих решения

| Возможность                             | Чего не подтверждает существующий код                                                                                                                                                        | Ответственный / решение до включения                                                                                                                                                                                                                         | Критерий стенда                                                                                                                                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Системный вход с возвратом в приложение | Web callback на sign-in и обмен одного code не являются контрактом desktop с PKCE и точным redirect                                                                                          | Identity + Desktop: заблокировать P03 авторизованный режим, не заменять встроенным web-паролем. Секрет только в системном хранилище Rust                                                                                                                     | Два тестовых профиля; одноразовый callback с state, истечение и отмена; повтор не создаёт сессию; отзыв прекращает следующие операции; секрет не виден WebView                                          |
| Неопределённый исход                    | Таблица request хранит состояние, но публичного get по clientRequestId в проверенных контроллерах нет. Реплей POST не является нейтральным чтением                                           | Chat + Billing: до контракта не предлагать платный автоповтор; согласовать срок хранения ключа, обработку зависшего processing и сверку суммы                                                                                                                | Разрыв до первого conversation, после последнего token и после сохранения done; один окончательный ответ, одна проводка или объяснённый возврат, повтор с изменённым намерением отклонён                |
| Получатель и переключение провайдера    | RouteDecision/ручное имя модели, фильтр хоста прокси и редактирование лога не обеспечивают запрет передачи следующему провайдеру. В StreamMessageDto нет договора по разрешённым получателям | Routing + Privacy: **recipientGrant OFF**, локальный предпросмотр до байта; grant привязан к конкретным данным, цели, получателю, сроку. При невозможности закрепления маршрута отключить отправку защищённых источников, не отключать только предупреждение | На синтетическом провайдере основной отказ → альтернативному не передано без нового решения; смена файла, профиля, получателя или отзыв аннулируют разрешение. Простой чат и файл тестировать раздельно |
| Исполнение и отмена S57/S58             | Серверный Python snippet, работающий браузер или Git worktree не являются песочницей локального проекта, а счётчик stopped — не durable ack всей задачи                                      | Desktop Runtime + API: MVP только чтение/экспорт; **isolatedChecks OFF** до P09; удалённое управление/параллельная запись отдельно после V1                                                                                                                  | Идентичный снимок, тестовый процесс без секретов/сети, отказ без среды, лимит/отмена освобождают слот только после ack; отмена родителя не запускает детей. Ранее созданный файл сохраняется            |

**WebView → Rust → Account.** WebView показывает состояние и отправляет типизированное намерение (например открыть предоставленный fileId); нет общего fetch/exec/readPath. Rust перепроверяет окно, профиль, grant, ресурс и его версию у операции, держит секреты и черновики, показывает точный outbound payload до передачи. Сервер заново проверяет владельца/tenant, назначает модель, эффект списания и оконченное состояние. Для облачного действия без серверного подтверждения UI не вправе записывать «готово» или выдавать грант. Для S57/S58 принять seq/runId и snapshot при пропуске, различать очередь/выполнение/запрос отмены/подтверждённый исход; локальный лимит слотов не повышает серверную квоту или бюджет.

## Проверка прокси без сети

**Выполнено** на рабочей копии Node 24.19.0, с установленным TypeScript. Следующий CommonJS-фрагмент подать на stdin `node` из корня репозитория. Транспилируется именно проверяемая функция; в изолированном контексте подставлены только адрес сайта и синтетический upstream. Не требуется env-файл, секрет или поднятый backend. Вызовов к провайдеру нет. Это не тест авторизации Nest, браузерной cookie-политики, production-ingress или реального дебета.

```js
const fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript"),
  assert = require("node:assert/strict");
const src = fs.readFileSync(
  "apps/web/src/fsd/shared/server/backend-proxy.ts",
  "utf8",
);
const js = ts.transpileModule(src, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const fixture =
  'data: {"status":"conversation","conversationId":7}\n\ndata: {"token":"OK","conversationId":7}\n\ndata: {"status":"done","messageId":8,"creditBalance":6}\n\n';
const seen = [],
  env = { NODE_ENV: "test", BACKEND_URL: "http://upstream.invalid" };
const ctx = {
  exports: {},
  require(id) {
    assert.equal(id, "@/shared/config/site");
    return { SITE_URL: "http://app.invalid" };
  },
  process: { env },
  URL,
  Request,
  Response,
  Headers,
  AbortController,
  AbortSignal,
  setTimeout,
  clearTimeout,
  fetch: async (url, opts) => {
    const body = opts.body ? await new Response(opts.body).json() : null;
    seen.push([url.href, body, opts.headers.get("cookie")]);
    if (url.pathname === "/auth/login")
      return Response.json(
        { access_token: "fixture-marker" },
        { headers: { "set-cookie": "gx_fixture=mock; HttpOnly" } },
      );
    return new Response(fixture, {
      headers: { "content-type": "text/event-stream" },
    });
  },
};
vm.runInNewContext(js, ctx);
(async () => {
  const routeExports = {};
  const route = ts.transpileModule(
    fs.readFileSync("apps/web/app/api/[[...path]]/route.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(route, {
    exports: routeExports,
    require(id) {
      assert.equal(id, "@/shared/server/backend-proxy");
      return ctx.exports;
    },
  });
  const proxy = routeExports.POST;
  assert.equal(proxy, ctx.exports.proxyBackendRequest);
  const login = await proxy(
    new Request("http://app.invalid/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "fixture@example.invalid",
        password: "not-a-credential",
      }),
    }),
  );
  assert.equal((await login.json()).access_token, "fixture-marker");
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  const body = {
    message: "fixture",
    model: "test-model",
    clientRequestId: "p00-case-0001",
  };
  const out = await proxy(
    new Request("http://app.invalid/api/chat/stream", {
      method: "POST",
      headers: { cookie: "gx_fixture=mock", accept: "text/event-stream" },
      body: JSON.stringify(body),
    }),
  );
  assert.deepEqual(
    seen.map((x) => x[0]),
    [
      "http://upstream.invalid/auth/login",
      "http://upstream.invalid/chat/stream",
    ],
  );
  assert.deepEqual(seen[1].slice(1), [body, "gx_fixture=mock"]);
  assert.equal(out.status, 200);
  assert.equal(out.headers.get("content-type"), "text/event-stream");
  assert.equal(await out.text(), fixture);
  console.log(
    "PASS: real proxy function; login + SSE; synthetic upstream only",
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
```

Ожидаемый и полученный вывод: `PASS: real proxy function; login + SSE; synthetic upstream only`. При тестировании интеграции на согласованном стенде не складывать в отчёт пароли, cookies, пользовательские сообщения и тела файлов. Дополнительные исходные тесты для следующего согласованного прогона: [JWT](../../apps/backend/src/auth/jwt.strategy.spec.ts), [AuthController](../../apps/backend/src/auth/auth.controller.spec.ts), [ChatController](../../apps/backend/src/chat/chat.controller.spec.ts), [Workspace](../../apps/backend/src/chat/workspace/workspace.service.spec.ts), [web proxy](../../apps/web/tests/proxy.spec.ts). Наличие файлов не означает, что эти наборы прогнаны в P00.
