# Платежи NOWPayments: проверка перед запуском и оповещения

Документ для того, кто включает приём оплаты или меняет настройки шлюза.
Код: `apps/backend/src/payment`, `apps/backend/src/alerts`.

## 1. Переменные окружения backend

| Переменная                                               | Зачем                                                                                                | Обязательна        |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------ |
| `NOWPAYMENTS_API_URL`                                    | `https://api.nowpayments.io/v1/invoice` (песочница: `https://api-sandbox.nowpayments.io/v1/invoice`) | да                 |
| `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`          | ключ API и секрет подписи IPN из кабинета                                                            | да                 |
| `NOWPAYMENTS_IPN_URL`                                    | публичный адрес `…/payment/webhook`; до localhost NOWPayments не достучится                          | да                 |
| `NOWPAYMENTS_EMAIL`, `NOWPAYMENTS_PASSWORD`              | вход в кабинет для сверки заказов, по которым не пришло ни одного IPN                                | желательно         |
| `CRON_SECRET`                                            | ≥ 16 символов; Vercel Cron вызывает `GET /payment/reconcile` с `Authorization: Bearer …`             | на Vercel          |
| `NOWPAYMENTS_RECONCILE`, `NOWPAYMENTS_RECONCILE_MINUTES` | таймер сверки в постоянном backend (`off` — выключить), по умолчанию 5 минут                         | нет                |
| `ALERT_TELEGRAM_BOT_TOKEN`, `ALERT_TELEGRAM_CHAT_ID`     | бот (через @BotFather) и чат команды для оповещений                                                  | хотя бы один канал |
| `ALERT_EMAIL`                                            | адрес для оповещений (через уже настроенный SMTP)                                                    | хотя бы один канал |
| `SENTRY_DSN`                                             | оповещения также уходят в Sentry как события `error`/`warning`                                       | нет                |
| `ALERT_DEDUPE_MINUTES`, `ALERT_ENVIRONMENT`              | окно склейки повторов (15 мин) и подпись окружения                                                   | нет                |

Vercel Cron с расписанием `*/5 * * * *` требует тариф Pro: на Hobby задачи
по расписанию разрешены не чаще раза в сутки.

После настройки каналов отправьте пробное оповещение из-под администратора:
`POST /admin/alerts/test`. Ответ показывает, какие каналы настроены и дошло
ли сообщение в каждый.

## 2. Прогон в песочнице

С 2025 года NOWPayments не поддерживает песочницу в актуальном состоянии
(предупреждение в их документации). Зелёный прогон обязателен, но не
заменяет контрольную покупку из раздела 3.

1. Зарегистрируйтесь на `account-sandbox.nowpayments.io`, укажите кошелёк
   выплат, создайте API-ключ и IPN-секрет.
2. Запустите backend с переменными песочницы (`NOWPAYMENTS_API_URL`,
   `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`) и публичным
   `NOWPAYMENTS_IPN_URL`. Локально подойдёт туннель, например
   `cloudflared tunnel --url http://localhost:3000`, тогда
   `NOWPAYMENTS_IPN_URL=https://<адрес туннеля>/payment/webhook`.
3. Создайте в приложении тестовый аккаунт и подтвердите email.
4. Запустите три сценария:

   ```bash
   cd apps/backend
   APP_URL=http://127.0.0.1:3001 E2E_EMAIL=… E2E_PASSWORD=… NOWPAYMENTS_SANDBOX_API_KEY=… \
     npm run e2e:nowpayments-sandbox -- --case success
   npm run e2e:nowpayments-sandbox -- --case partially_paid
   npm run e2e:nowpayments-sandbox -- --case fail
   ```

   Скрипт проверяет: счёт создаётся в песочнице, повторное нажатие
   возвращает тот же счёт, заказ доходит до `APPROVED` / `PARTIALLY_PAID` /
   `DECLINED` через наш backend.

5. Для `success` дополнительно проверьте письмо-чек и журнал
   `GET /admin/transactions/<id>/payment-events`: подпись верна, исход
   `APPLIED`, начислено нужное количество кредитов.

## 3. Контрольная покупка в продакшене

Делает сотрудник со своим кошельком и своим аккаунтом на сайте; самый
дешёвый пакет (Start AI, $3.99).

1. Купите пакет обычным путём через сайт и оплатите криптовалютой.
2. Убедитесь, что экран оплаты прошёл этапы «Payment sent → Network
   confirmation → Credits added», баланс вырос на 750, пришло письмо-чек,
   в профиле появился чек.
3. В журнале заказа должны быть IPN `waiting → confirming → finished` с
   `signatureValid = 1` и исходом `APPLIED`; оповещений быть не должно.
4. Если кредиты не пришли за 15 минут, но NOWPayments показывает
   `finished`: проверьте `NOWPAYMENTS_IPN_URL` и журнал (`BAD_SIGNATURE` —
   неверный `NOWPAYMENTS_IPN_SECRET`). Сверка всё равно начислит кредиты и
   пришлёт оповещение `ipn-missed`.

## 4. Каталог оповещений

| Ключ                           | Важность | Что значит                                                       | Что делать                                                          |
| ------------------------------ | -------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| `nowpayments-invoice`          | critical | NOWPayments не создал счёт; покупатель видит ошибку              | статус NOWPayments, ключ API, `http status` в оповещении            |
| `ipn-bad-signature`            | warning  | вебхук с неверной подписью                                       | разовые — чей-то зонд; массово — проверьте `NOWPAYMENTS_IPN_SECRET` |
| `ipn-mismatch:<id>`            | critical | подписанный вебхук не совпал с заказом по цене, валюте или счёту | разобрать журнал заказа; кредиты не начислялись                     |
| `ipn-unknown-order`            | warning  | подписанный вебхук про несуществующий заказ                      | обычно тестовые счета из кабинета                                   |
| `payment-apply-error:<source>` | critical | ошибка на нашей стороне при применении статуса                   | логи backend, состояние БД; сверка повторит попытку                 |
| `ipn-missed:<id>`              | warning  | кредиты начислила сверка, IPN не дошёл                           | проверить доступность `/payment/webhook`                            |
| `reconcile-errors`             | warning  | сверка не смогла связаться с NOWPayments                         | статус NOWPayments, сеть                                            |
| `reconcile-no-credentials`     | warning  | не заданы `NOWPAYMENTS_EMAIL/PASSWORD` (раз в сутки)             | задать переменные                                                   |
| `nowpayments-login`            | warning  | вход в кабинет для сверки не удался                              | проверить логин и пароль                                            |

Повторы одного ключа склеиваются: одно сообщение за окно, а следующее
сообщает, сколько похожих событий было между ними. В оповещениях только
номера заказов, статусы и причины, без ключей, токенов и контактов
покупателей.
