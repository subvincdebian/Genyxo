import { useCallback, useState } from "react";
import { api } from "../api";
import {
  cacheLimits,
  desktopDefaults,
  globalBinding,
  type DesktopPrefs,
  type StoragePart,
} from "../desktop-state";
import {
  chooseDownloads,
  loadDesktop,
  saveDesktop,
  useDesktop,
} from "../desktop-store";
import { changeOwn, ownDefaults, useOwn } from "../own-settings";
import { usePreferences } from "../preferences-context";
import {
  Button,
  IconButton,
  Loading,
  Problem,
  Segments,
  Switch,
  useFeedback,
} from "../ui";
import { useRemote } from "../use-remote";
import { useExplain } from "../use-code-explain";
import { KeyField } from "./KeyField";
import {
  Loaded,
  ResetAll,
  Section,
  Select,
  Setting,
  SubLink,
  useSize,
} from "./parts";
import { usePlace } from "./place";
import { isMac } from "../platform";

export function useSaveDesktop() {
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  const save = (patch: Partial<DesktopPrefs>, autostart?: boolean): void => {
    const words = [
      t("Open Genyxo", "Открыть Genyxo"),
      t("New chat", "Новый чат"),
      t("Settings", "Настройки"),
      t("Quit", "Выйти"),
    ];
    saveDesktop({ ...patch, words }, autostart).catch((error: unknown) =>
      error === "invalid"
        ? notify(
            t("This setting was not saved.", "Эта настройка не сохранилась."),
            { tone: "error" },
          )
        : report(error, () => save(patch, autostart)),
    );
  };
  return save;
}

type Bound = "quickKey" | "dictateKey" | "talkKey" | "selectKey";
const switches = {
  quickKey: "quick",
  dictateKey: "dictate",
  talkKey: "talk",
  selectKey: "select",
} as const satisfies Record<Bound, keyof DesktopPrefs>;
const optional: ReadonlySet<Bound> = new Set(["talkKey", "selectKey"]);
const taken = (prefs: DesktopPrefs, field: Bound, binding: string) =>
  (Object.keys(switches) as Bound[]).some(
    (other) =>
      other !== field &&
      (optional.has(other) || optional.has(field)
        ? prefs[switches[other]]
        : true) &&
      prefs[other] === binding,
  );

export function GlobalKey({
  label,
  field,
  prefs,
  refused,
  onSave,
}: {
  label: string;
  field: Bound;
  prefs: DesktopPrefs;
  refused: boolean;
  onSave: (patch: Partial<DesktopPrefs>) => void;
}) {
  const { t } = usePreferences();
  const [problem, setProblem] = useState("");
  const text =
    problem ||
    (refused
      ? t(
          "Another program already uses these keys. Choose others",
          "Эти клавиши занимает другая программа. Выберите другие",
        )
      : "");
  return (
    <Setting
      label={t("Keys", "Клавиши")}
      note={
        text ? (
          <span className="gx-field-error" role="alert">
            {text}
          </span>
        ) : (
          t("Work in any program", "Работают в любой программе")
        )
      }
    >
      <span className="gx-value">
        {prefs[field] !== desktopDefaults[field] && (
          <IconButton
            icon="undo"
            label={t("Reset", "Сбросить")}
            onClick={() => onSave({ [field]: desktopDefaults[field] })}
          />
        )}
        <KeyField
          label={label}
          binding={prefs[field]}
          onDone={() => setProblem("")}
          onRecord={(binding) => {
            const wrong = !globalBinding(binding)
              ? t(
                  "Use Ctrl or Alt with a letter, digit or space, or an F key",
                  "Нужны Ctrl или Alt с буквой, цифрой или пробелом, либо клавиша F",
                )
              : taken(prefs, field, binding)
                ? t(
                    "These keys are taken by another action in Genyxo",
                    "Эти клавиши уже заняты другим действием в Genyxo",
                  )
                : "";
            setProblem(wrong);
            if (!wrong) onSave({ [field]: binding });
            return !wrong;
          }}
        />
      </span>
    </Setting>
  );
}

const colors = ["var(--accent)", "#8b7cf0", "#e0a458", "var(--muted)"];
function Storage() {
  const { t } = usePreferences();
  const { report, notify, confirm } = useFeedback();
  const size = useSize();
  const { state } = useDesktop();
  const save = useSaveDesktop();
  const source = useRemote(api.storage);
  const [busy, setBusy] = useState("");
  const names: Readonly<Record<string, readonly [string, string]>> = {
    cache: [
      t("Temporary files", "Временные файлы"),
      t(
        "Pictures and code kept for a faster start. Safe to clear",
        "Картинки и код для быстрого запуска. Можно очистить без потерь",
      ),
    ],
    fonts: [
      t("Fonts", "Шрифты"),
      t(
        "Downloaded once. They will be downloaded again when needed",
        "Скачаны один раз. При необходимости скачаются снова",
      ),
    ],
    local: [
      t("Settings and drafts", "Настройки и черновики"),
      t(
        "What this app remembers on the computer. Not cleared here",
        "То, что приложение помнит на компьютере. Здесь не очищается",
      ),
    ],
    engine: [
      t("Browser engine", "Движок браузера"),
      t(
        "Microsoft Edge files the window needs to work",
        "Файлы Microsoft Edge, без которых окно не работает",
      ),
    ],
  };
  async function clear(part: "cache" | "fonts") {
    setBusy(part);
    try {
      await api.clearStorage(part);
      await source.reload();
      if (part === "cache")
        notify(
          t(
            "Temporary files will be cleared at the next start.",
            "Временные файлы очистятся при следующем запуске.",
          ),
          {
            action: {
              label: t("Undo", "Отменить"),
              run: () =>
                void api
                  .clearStorage("cache", true)
                  .then(source.reload, (error: unknown) => report(error)),
            },
          },
        );
      else notify(t("Fonts cleared", "Шрифты удалены"));
    } catch (error) {
      report(error, () => void clear(part));
    } finally {
      setBusy("");
    }
  }
  const restart = () =>
    confirm({
      title: t("Restart Genyxo?", "Перезапустить Genyxo?"),
      text: t(
        "Running answers and commands will stop. Chats and drafts stay.",
        "Идущие ответы и команды остановятся. Чаты и черновики останутся.",
      ),
      action: t("Restart", "Перезапустить"),
      onConfirm: () =>
        void api.restart().catch((error: unknown) => report(error)),
    });
  const limit = t("Clear automatically", "Очищать автоматически");
  return (
    <>
      <Loaded source={source}>
        {({ parts, clearing }) => {
          const sorted = [...parts].sort((a, b) => b.bytes - a.bytes);
          const total = parts.reduce((sum, part) => sum + part.bytes, 0);
          const share = (part: StoragePart) =>
            `${total ? Math.max(0.6, (part.bytes / total) * 100) : 0}%`;
          return (
            <>
              <Section
                title={t(`In use: ${size(total)}`, `Занято: ${size(total)}`)}
                action={
                  <Button
                    icon="folder"
                    onClick={() =>
                      void api
                        .openStorage(false)
                        .catch((error: unknown) => report(error))
                    }
                  >
                    {t("Open the folder", "Открыть папку")}
                  </Button>
                }
              >
                <div
                  className="gx-disk-share"
                  data-setting="storage-parts"
                  role="img"
                  aria-label={sorted
                    .map(
                      (part) =>
                        `${names[part.id]?.[0] ?? part.id}: ${size(part.bytes)}`,
                    )
                    .join(", ")}
                >
                  {sorted.map((part, index) => (
                    <i
                      key={part.id}
                      style={{
                        width: share(part),
                        background: colors[index % colors.length],
                      }}
                    />
                  ))}
                </div>
                {sorted.map((part, index) => (
                  <Setting
                    key={part.id}
                    label={names[part.id]?.[0] ?? part.id}
                    note={names[part.id]?.[1]}
                  >
                    <span className="gx-value">
                      <i
                        className="gx-disk-dot"
                        style={{ background: colors[index % colors.length] }}
                      />
                      {size(part.bytes)}
                      {(part.id === "cache" || part.id === "fonts") && (
                        <Button
                          busy={busy === part.id}
                          disabled={
                            !part.bytes || (part.id === "cache" && clearing)
                          }
                          onClick={() => void clear(part.id as "cache")}
                        >
                          {t("Clear", "Очистить")}
                        </Button>
                      )}
                    </span>
                  </Setting>
                ))}
                {clearing && (
                  <Setting
                    label={t(
                      "Clearing at the next start",
                      "Очистка при следующем запуске",
                    )}
                  >
                    <Button onClick={restart}>
                      {t("Restart now", "Перезапустить сейчас")}
                    </Button>
                  </Setting>
                )}
              </Section>
            </>
          );
        }}
      </Loaded>
      {state && (
        <Section>
          <Setting
            id="cache-limit"
            label={limit}
            note={t(
              "Checks temporary files at every start",
              "Проверяет временные файлы при каждом запуске",
            )}
          >
            <Select
              label={limit}
              value={String(state.prefs.cacheLimit)}
              onChange={(value) => save({ cacheLimit: Number(value) })}
              options={cacheLimits.map((value) => ({
                id: String(value),
                label: value
                  ? t(
                      `Over ${size(value * 1_048_576)}`,
                      `Больше ${size(value * 1_048_576)}`,
                    )
                  : t("Never", "Никогда"),
              }))}
            />
          </Setting>
        </Section>
      )}
    </>
  );
}

export function DesktopApp() {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const explain = useExplain();
  const { sub } = usePlace();
  const { state, error } = useDesktop();
  const own = useOwn();
  const save = useSaveDesktop();
  const [picking, setPicking] = useState(false);
  const folder = useCallback(
    async (usual: boolean) => {
      setPicking(true);
      try {
        await chooseDownloads(usual);
      } catch (reason) {
        report(reason);
      } finally {
        setPicking(false);
      }
    },
    [report],
  );
  if (sub === "storage") return <Storage />;
  if (!state)
    return error === null ? (
      <Loading rows={6} shape="facts" />
    ) : (
      <Problem text={explain(error)} onRetry={() => void loadDesktop()} />
    );
  const { prefs, autostart, refused } = state;
  const start = t("Start with Windows", "Запускать вместе с Windows");
  const hidden = t("Start in the tray", "Запускать свёрнутым в трей");
  const tray = t("Icon near the clock", "Значок возле часов");
  const close = t(
    "Keep running when the window is closed",
    "Не выключать при закрытии окна",
  );
  const quick = t("Quick question", "Быстрый вопрос");
  const selected = t("Help with selected text", "Помощь с выделенным текстом");
  const dictate = t("Dictate in any program", "Диктовать в любой программе");
  const awake = t("Keep the computer awake", "Не давать компьютеру уснуть");
  const ask = t(
    "Ask where to save every file",
    "Спрашивать, куда сохранить каждый файл",
  );
  const sharing = t("Hide personal details", "Скрывать личные данные");
  const plain = (value: DesktopPrefs) => ({ ...value, words: [] });
  const changed =
    autostart ||
    own.hidden !== ownDefaults.hidden ||
    JSON.stringify(plain(prefs)) !== JSON.stringify(desktopDefaults);
  return (
    <>
      <Section title={t("Start", "Запуск")}>
        <Setting id="autostart" label={start}>
          <Switch
            label={start}
            checked={autostart}
            onChange={(value) => save({}, value)}
          />
        </Setting>
        {autostart && (
          <Setting
            label={hidden}
            note={
              prefs.tray
                ? undefined
                : t(
                    "Also turns on the icon near the clock",
                    "Включит и значок возле часов",
                  )
            }
          >
            <Switch
              label={hidden}
              checked={prefs.startHidden && prefs.tray}
              onChange={(value) =>
                save({ startHidden: value, ...(value ? { tray: true } : {}) })
              }
            />
          </Setting>
        )}
        <Setting
          id="tray"
          label={tray}
          note={t(
            "New chat, settings and exit are in its menu",
            "В его меню новый чат, настройки и выход",
          )}
        >
          <Switch
            label={tray}
            checked={prefs.tray}
            onChange={(value) =>
              save(
                value
                  ? { tray: true }
                  : { tray: false, closeToTray: false, startHidden: false },
              )
            }
          />
        </Setting>
        {prefs.tray && !isMac && (
          <Setting
            label={close}
            note={t(
              "Tasks and answers continue. Exit is in the icon menu",
              "Задачи и ответы продолжатся. Выход есть в меню значка",
            )}
          >
            <Switch
              label={close}
              checked={prefs.closeToTray}
              onChange={(value) => save({ closeToTray: value })}
            />
          </Setting>
        )}
      </Section>
      <Section title={t("From any program", "Из любой программы")}>
        <Setting
          id="quick"
          label={quick}
          note={t(
            "A small field over other windows. The answer opens in Genyxo",
            "Небольшое поле поверх других окон. Ответ откроется в Genyxo",
          )}
        >
          <Switch
            label={quick}
            checked={prefs.quick}
            onChange={(value) => save({ quick: value })}
          />
        </Setting>
        {prefs.quick && (
          <GlobalKey
            label={quick}
            field="quickKey"
            prefs={prefs}
            refused={refused.includes("quick")}
            onSave={save}
          />
        )}
        <Setting
          id="selected-text"
          label={selected}
          note={t(
            "Select text and press the keys: rewrite, fix, translate or explain. The text leaves the computer only after you choose an action. Each action uses credits",
            "Выделите текст и нажмите клавиши: переписать, исправить, перевести или объяснить. Текст уходит с компьютера только после выбора действия. Каждое действие тратит кредиты",
          )}
        >
          <Switch
            label={selected}
            checked={prefs.select}
            onChange={(value) => save({ select: value })}
          />
        </Setting>
        {prefs.select && (
          <GlobalKey
            label={selected}
            field="selectKey"
            prefs={prefs}
            refused={refused.includes("select")}
            onSave={save}
          />
        )}
        <Setting
          id="dictate-anywhere"
          label={dictate}
          note={t(
            "Hold the keys and speak. The text appears at the cursor. Genyxo does not type into fields it recognizes as passwords",
            "Держите клавиши и говорите. Текст появится там, где курсор. В поля, которые распознаны как пароль, Genyxo не печатает",
          )}
        >
          <Switch
            label={dictate}
            checked={prefs.dictate}
            onChange={(value) => save({ dictate: value })}
          />
        </Setting>
        {prefs.dictate && (
          <GlobalKey
            label={dictate}
            field="dictateKey"
            prefs={prefs}
            refused={refused.includes("dictate")}
            onSave={save}
          />
        )}
      </Section>
      <Section title={t("Computer", "Компьютер")}>
        <Setting
          id="awake"
          label={awake}
          note={t(
            "The screen may still turn off",
            "Экран при этом может погаснуть",
          )}
        >
          <Segments
            label={awake}
            value={prefs.awake}
            onChange={(value) => save({ awake: value })}
            options={[
              { id: "off", label: t("Off", "Выключено") },
              { id: "working", label: t("While working", "Пока работает") },
              { id: "always", label: t("Always", "Всегда") },
            ]}
          />
        </Setting>
        <Setting
          id="sharing"
          label={sharing}
          note={t(
            "Email, photo, balance and payments are covered. Handy when you share the screen",
            "Почта, фото, баланс и платежи закрыты. Удобно, когда показываете экран",
          )}
        >
          <Switch
            label={sharing}
            checked={own.hidden}
            onChange={(value) => changeOwn({ hidden: value })}
          />
        </Setting>
      </Section>
      <Section title={t("Files", "Файлы")}>
        <Setting
          id="downloads"
          label={t("Folder for downloads", "Папка для загрузок")}
          note={state.folder}
        >
          <span className="gx-value">
            {prefs.downloads && (
              <IconButton
                icon="undo"
                label={t("Use the usual folder", "Вернуть обычную папку")}
                onClick={() => void folder(true)}
              />
            )}
            <IconButton
              icon="external"
              label={t("Open the folder", "Открыть папку")}
              onClick={() =>
                void api
                  .openStorage(true)
                  .catch((reason: unknown) => report(reason))
              }
            />
            <Button busy={picking} onClick={() => void folder(false)}>
              {t("Choose", "Выбрать")}
            </Button>
          </span>
        </Setting>
        <Setting label={ask}>
          <Switch
            label={ask}
            checked={prefs.askWhere}
            onChange={(value) => save({ askWhere: value })}
          />
        </Setting>
        <SubLink
          id="storage"
          to="storage"
          label={t("Disk space", "Место на диске")}
          note={t(
            "What takes space and what can be cleared",
            "Что занимает место и что можно очистить",
          )}
        />
      </Section>
      {changed && (
        <ResetAll
          onReset={() => {
            changeOwn({ hidden: ownDefaults.hidden });
            save({ ...desktopDefaults, downloads: prefs.downloads }, false);
            if (prefs.downloads) void folder(true);
          }}
        />
      )}
    </>
  );
}
