import { useState } from "react";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import type { OwnKeys } from "../contracts";
import { openExternal } from "../Markdown";
import {
  customIds,
  isCustomProvider,
  ownProviders,
  type OwnProvider,
} from "../own-keys";
import { usePreferences } from "../preferences-context";
import { Button, Dialog, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, Section, Setting } from "./parts";

const formId = "gx-own-key";

function KeyDialog({
  provider,
  onSaved,
  onClose,
}: {
  provider: OwnProvider;
  onSaved: (keys: OwnKeys) => void;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const custom = isCustomProvider(provider.id);
  const [value, setValue] = useState("");
  const [address, setAddress] = useState(provider.address ?? "");
  const [models, setModels] = useState("");
  const ready = Boolean(value.trim() && (!custom || address.trim()));
  const change = (set: (next: string) => void) => (next: string) => {
    set(next);
    setProblem(null);
  };
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (close: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved(
        await api.saveOwnKey(provider.id, {
          apiKey: value.trim(),
          ...(custom
            ? {
                address: address.trim(),
                models: models
                  .split(/[\n,]/)
                  .map((name) => name.trim())
                  .filter(Boolean),
              }
            : {}),
        }),
      );
      close();
    } catch (error) {
      setProblem(explain(error));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={
        custom
          ? provider.name
          : t(`${provider.name} key`, `Ключ ${provider.name}`)
      }
      className="is-small"
      onClose={onClose}
    >
      {(close) => (
        <form
          id={formId}
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && ready) void save(close);
          }}
        >
          {custom && (
            <label className="gx-key-field">
              {t("API address", "Адрес API")}
              <input
                className="gx-input"
                inputMode="url"
                data-autofocus
                autoComplete="off"
                spellCheck={false}
                maxLength={300}
                placeholder="https://api.example.com/v1"
                value={address}
                onChange={(event) => change(setAddress)(event.target.value)}
              />
            </label>
          )}
          <input
            className="gx-input"
            type="password"
            data-autofocus={!custom || undefined}
            placeholder={custom ? t("API key", "API-ключ") : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            aria-label={t("API key", "API-ключ")}
            aria-invalid={problem !== null || undefined}
            value={value}
            onChange={(event) => change(setValue)(event.target.value)}
          />
          {custom && (
            <label className="gx-key-field">
              {t(
                "Models, separated by commas (optional)",
                "Модели через запятую (необязательно)",
              )}
              <input
                className="gx-input"
                autoComplete="off"
                spellCheck={false}
                value={models}
                onChange={(event) => change(setModels)(event.target.value)}
              />
              <small>
                {t(
                  "Leave this empty to load the list from the service. The key and your messages are sent to this address, so add only a service you trust.",
                  "Оставьте пустым, чтобы загрузить список из сервиса. Ключ и ваши сообщения отправляются на этот адрес, поэтому добавляйте только сервис, которому доверяете.",
                )}
              </small>
            </label>
          )}
          {problem && (
            <p className="gx-field-error" role="alert">
              {problem}
            </p>
          )}
          {provider.link && <Button
            tone="plain"
            icon="external"
            className="gx-key-link"
            onClick={() => openExternal(provider.link ?? "")}
          >
            {t(
              `Get a key at ${provider.name}`,
              `Получить ключ в ${provider.name}`,
            )}
          </Button>}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              type="submit"
              disabled={busy || !ready}
            >
              {busy
                ? t("Checking the key…", "Проверяю ключ…")
                : t("Check and save", "Проверить и сохранить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function Keys() {
  const { t, locale } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { setOwnModels } = useWorkspace();
  const source = useRemote(api.ownKeys);
  const [adding, setAdding] = useState<OwnProvider | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const accept = (keys: OwnKeys) => {
    source.change(() => keys);
    setOwnModels(keys.models);
  };
  const run = async (
    provider: OwnProvider,
    work: Promise<OwnKeys>,
    done: string,
  ) => {
    setBusy(provider.id);
    try {
      accept(await work);
      notify(done);
    } catch (error) {
      report(error);
    } finally {
      setBusy(null);
    }
  };
  const remove = (provider: OwnProvider) =>
    confirm({
      title: t(
        `Remove the ${provider.name} key?`,
        `Удалить ключ ${provider.name}?`,
      ),
      text: t(
        "Its models disappear from Genyxo on every device. Your chats stay. The key itself keeps working at the provider until you revoke it there.",
        "Его модели исчезнут из Genyxo на всех устройствах. Чаты останутся. Сам ключ будет действовать у провайдера, пока вы не отзовёте его там.",
      ),
      action: t("Remove", "Убрать"),
      onConfirm: () =>
        void run(
          provider,
          api.deleteOwnKey(provider.id),
          t("Removed", "Удалено"),
        ),
    });
  const listOf = (data: OwnKeys): readonly OwnProvider[] => {
    const free = customIds.find(
      (id) => !data.items.some((item) => item.provider === id),
    );
    return [
      ...ownProviders,
      ...data.items
        .filter((item) => isCustomProvider(item.provider))
        .map(({ provider, name, address }) => ({ id: provider, name, address })),
      ...(free
        ? [{ id: free, name: t("Another service", "Другой сервис") }]
        : []),
    ];
  };
  return (
    <Loaded source={source}>
      {(data) => (
        <>
          <Section
            note={t(
              "Answers from these models are paid from your account at the provider and spend no Genyxo credits. The key is stored encrypted on the Genyxo server and is never shown again. Chat names and summaries of long chats in these chats use the same model. Voice, pictures, video, scheduled tasks and the pet still use Genyxo models.",
              "Ответы этих моделей оплачиваются с вашего счёта у провайдера и не тратят кредиты Genyxo. Ключ хранится на сервере Genyxo в зашифрованном виде и больше не показывается. Названия чатов и краткое изложение длинных чатов в них тоже делает эта модель. Голос, картинки, видео, задачи по расписанию и питомец по-прежнему работают на моделях Genyxo.",
            )}
          >
            {listOf(data).map((provider) => {
              const key = data.items.find((item) => item.provider === provider.id);
              const count = data.models
                .filter((item) => item.provider === provider.id)
                .length.toLocaleString(locale);
              const refresh = t("Update models", "Обновить модели");
              const drop = t("Remove", "Убрать");
              const add = key
                ? t("Replace", "Заменить")
                : t("Add key", "Добавить ключ");
              return (
                <Setting
                  key={provider.id}
                  id={`key-${provider.id}`}
                  label={provider.name}
                  note={
                    key
                      ? t(
                          `Key …${key.hint} · models: ${count}`,
                          `Ключ …${key.hint} · моделей: ${count}`,
                        )
                      : isCustomProvider(provider.id)
                        ? t(
                            "Any service with an OpenAI-compatible API",
                            "Любой сервис с API, совместимым с OpenAI",
                          )
                        : t("Not connected", "Не подключено")
                  }
                >
                  <span className="gx-value">
                    {key && (
                      <>
                        <Button
                          tone="plain"
                          aria-label={`${provider.name}: ${refresh}`}
                          disabled={busy === provider.id}
                          onClick={() =>
                            void run(
                              provider,
                              api.refreshOwnKey(provider.id),
                              t(
                                "The model list is up to date",
                                "Список моделей обновлён",
                              ),
                            )
                          }
                        >
                          {refresh}
                        </Button>
                        <Button
                          tone="plain"
                          aria-label={`${provider.name}: ${drop}`}
                          disabled={busy === provider.id}
                          onClick={() => remove(provider)}
                        >
                          {drop}
                        </Button>
                      </>
                    )}
                    <Button
                      aria-label={`${provider.name}: ${add}`}
                      disabled={busy === provider.id}
                      onClick={() => setAdding(provider)}
                    >
                      {add}
                    </Button>
                  </span>
                </Setting>
              );
            })}
          </Section>
          {adding && (
            <KeyDialog
              provider={adding}
              onClose={() => setAdding(null)}
              onSaved={(keys) => {
                accept(keys);
                notify(
                  isCustomProvider(adding.id)
                    ? t(
                        "The service is added. Its models are in the model list.",
                        "Сервис добавлен. Его модели уже в списке моделей.",
                      )
                    : t(
                        "The key works. Its models are in the model list.",
                        "Ключ работает. Его модели уже в списке моделей.",
                      ),
                );
              }}
            />
          )}
        </>
      )}
    </Loaded>
  );
}
