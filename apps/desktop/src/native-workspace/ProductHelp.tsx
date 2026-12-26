import { useRef, useState } from "react";
import type { Text } from "../p02/preferences";
import type { DesktopVersion } from "../contract";
import { getDesktopVersion } from "../native";
import {
  DRAFT_LIMITS,
  policyUrls,
  prepareDraft,
  supportUrl,
  updateReadiness,
  type Policy,
} from "./product-help";
import "./product-help.css";

export type HelpMode = "help" | "support" | "feedback" | Policy | "updates";

export function ProductHelp({
  t,
  mode,
  version,
}: {
  t: Text;
  mode: HelpMode;
  version: DesktopVersion | null;
}) {
  switch (mode) {
    case "help":
      return <QuickStart t={t} />;
    case "support":
    case "feedback":
      return <Draft key={mode} t={t} mode={mode} version={version} />;
    case "updates":
      return <UpdateStatus t={t} version={version} />;
    default:
      return <PolicyReader t={t} mode={mode} />;
  }
}

function QuickStart({ t }: { t: Text }) {
  return (
    <section className="gx-product-help">
      <h3>{t("Desktop quick start", "Быстрый старт")}</h3>
      <details open>
        <summary>{t("Start a chat", "Начать чат")}</summary>
        <p>
          {t(
            "Sign in through Account to load your account history. Choose an available model and check its listed credit cost before sending. If sign-in is unavailable, local tools still work.",
            "Войдите через «Аккаунт», чтобы загрузить историю. Перед отправкой выберите доступную модель и проверьте её стоимость в кредитах. Если вход недоступен, локальные инструменты работают без него.",
          )}
        </p>
      </details>
      <details>
        <summary>
          {t("Work with local files", "Работа с локальными файлами")}
        </summary>
        <p>
          {t(
            "Create a local project from File, then add text files you explicitly choose. Find in Files searches those copies. Contents stay in this session unless you export them; they are not sent to chat.",
            "Создайте локальный проект в меню «Файл» и выберите текстовые файлы. Поиск работает по этим копиям. Без экспорта содержимое остаётся только в сеансе и в чат не попадает.",
          )}
        </p>
      </details>
      <details>
        <summary>
          {t("Find commands and shortcuts", "Найти команды и сочетания клавиш")}
        </summary>
        <p>
          {t(
            "Open the Command Palette from View to search the actions available in this window. Help lists keyboard shortcuts. Unavailable actions do not run.",
            "Откройте палитру команд через меню «Вид», чтобы найти доступные действия. Сочетания клавиш перечислены в меню «Справка». Недоступные действия не выполняются.",
          )}
        </p>
      </details>
      <details>
        <summary>
          {t("Handle a sign-in problem", "Устранить проблему со входом")}
        </summary>
        <p>
          {t(
            "Check the Account status and retry the official sign-in. You do not need to clear browser cookies. In Troubleshooting, check the local build and account state. Get Support can prepare a draft without sending it.",
            "Проверьте состояние аккаунта и повторите официальный вход. Очищать cookies браузера не нужно. В «Устранении неполадок» можно проверить версию и состояние входа. «Получить поддержку» подготовит черновик без отправки.",
          )}
        </p>
      </details>
    </section>
  );
}
function CopyAction({
  t,
  text,
  en,
  ru,
}: {
  t: Text;
  text: string | null;
  en: string;
  ru: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const [last, setLast] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false);
  async function copy() {
    if (!text || busy.current) return;
    busy.current = true;
    setLast(text);
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("manual");
    } finally {
      busy.current = false;
    }
  }
  const current = last === text ? status : "idle";
  return (
    <div className="gx-help-actions">
      <button type="button" disabled={!text} onClick={() => void copy()}>
        {t(en, ru)}
      </button>
      {current === "copied" && (
        <p role="status">
          {t("Copied to clipboard.", "Скопировано в буфер обмена.")}
        </p>
      )}
      {current === "manual" && text && (
        <>
          <p role="status">
            {t(
              "Automatic copy is unavailable. Copy the text below.",
              "Автоматическое копирование недоступно. Скопируйте текст ниже.",
            )}
          </p>
          <label>
            {t("Manual copy", "Копирование вручную")}
            <textarea rows={4} ref={field} readOnly value={text} />
          </label>
          <button
            type="button"
            onClick={() => {
              field.current?.focus();
              field.current?.select();
            }}
          >
            {t("Select all text", "Выделить весь текст")}
          </button>
        </>
      )}
    </div>
  );
}
function Draft({
  t,
  mode,
  version,
}: {
  t: Text;
  mode: "support" | "feedback";
  version: DesktopVersion | null;
}) {
  const [subject, setSubject] = useState(""),
    [message, setMessage] = useState(""),
    [include, setInclude] = useState(false);
  const [result, setResult] = useState<"idle" | "requested" | "failed">("idle");
  const output = prepareDraft(subject, message, include ? version : null);
  function exportDraft() {
    if (!output) return;
    try {
      const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download =
          mode === "support"
            ? "genyxo-support-draft.txt"
            : "genyxo-feedback-draft.txt";
        document.body.append(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      setResult("requested");
    } catch {
      setResult("failed");
    }
  }
  return (
    <section className="gx-product-help" data-help-mode={mode}>
      <p>
        {mode === "support"
          ? t(
              "Describe what you expected, what happened, and how to reproduce it.",
              "Опишите, чего ожидали, что произошло и как повторить проблему.",
            )
          : t(
              "Describe what you would change and how it would help.",
              "Опишите, что вы хотите изменить и зачем.",
            )}
      </p>
      <p>
        {t(
          "This is a local draft, not a submitted request. Nothing is sent or attached automatically. Do not include passwords, tokens, private files, or chat content.",
          "Это локальный черновик, а не отправленное обращение. Ничего не передаётся и не прикладывается автоматически. Не добавляйте пароли, токены, личные файлы или содержимое чатов.",
        )}
      </p>
      <label>
        {t("Subject", "Тема")}
        <input
          data-initial
          value={subject}
          maxLength={DRAFT_LIMITS.subject}
          onChange={(e) => {
            setSubject(e.currentTarget.value);
            setResult("idle");
          }}
        />
      </label>
      <label>
        {t("Message", "Сообщение")}
        <textarea
          rows={5}
          value={message}
          maxLength={DRAFT_LIMITS.message}
          onChange={(e) => {
            setMessage(e.currentTarget.value);
            setResult("idle");
          }}
        />
      </label>
      <label className="gx-help-checkbox">
        <input
          type="checkbox"
          checked={include}
          disabled={!version}
          onChange={(e) => {
            setInclude(e.currentTarget.checked);
            setResult("idle");
          }}
        />
        {t("Include build information", "Добавить сведения о сборке")}
      </label>
      {include && version && (
        <p>
          {t(
            "Only version, platform, and build channel are included.",
            "Добавляются только версия, платформа и канал сборки.",
          )}
        </p>
      )}
      {output && (
        <label>
          {t("Draft preview", "Предпросмотр черновика")}
          <textarea readOnly rows={4} value={output} />
        </label>
      )}
      <div className="gx-help-toolbar">
        <CopyAction
          t={t}
          text={output}
          en="Copy draft"
          ru="Скопировать черновик"
        />
        <button type="button" disabled={!output} onClick={exportDraft}>
          {t("Export draft", "Экспортировать черновик")}
        </button>
      </div>
      <p>
        {t(
          "Export creates a plain-text copy. Close this panel to discard the draft inside the app.",
          "Экспорт создаёт незашифрованную текстовую копию. Закройте окно, чтобы удалить черновик из приложения.",
        )}
      </p>
      {result === "requested" && (
        <p role="status">
          {t(
            "Download requested. Nothing was submitted.",
            "Запрошено скачивание. Ничего не отправлено.",
          )}
        </p>
      )}
      {result === "failed" && (
        <p role="alert">
          {t(
            "Export failed. You can still copy the draft.",
            "Не удалось экспортировать. Черновик можно скопировать.",
          )}
        </p>
      )}
      <div className="gx-help-address">
        <label>
          {t("Official support address", "Официальный адрес поддержки")}
          <input type="text" value={supportUrl} readOnly />
        </label>
        <CopyAction
          t={t}
          text={supportUrl}
          en="Copy support address"
          ru="Скопировать адрес поддержки"
        />
      </div>
    </section>
  );
}
function PolicyReader({ t, mode }: { t: Text; mode: Policy }) {
  const overview =
    mode === "privacy"
      ? t(
          "The Privacy Policy explains what data Genyxo collects, how AI providers may receive data, and what privacy controls you have.",
          "В политике конфиденциальности описано, какие данные собирает Genyxo, как данные могут передаваться поставщикам ИИ и какие настройки конфиденциальности вам доступны.",
        )
      : mode === "terms"
        ? t(
            "The Terms cover account requirements, credits, content, restricted use, and how to dispute a charge.",
            "В условиях описаны требования к аккаунтам, кредиты, контент, ограничения и порядок оспаривания списаний.",
          )
        : t(
            "See Prohibited Use in the Terms of Service for restrictions on harmful content, unauthorized automation, bypassing credit charges, and fraud.",
            "Раздел «Запрещённое использование» в условиях сервиса описывает ограничения на вредоносный контент, автоматизацию без разрешения, обход списания кредитов и мошенничество.",
          );
  return (
    <section className="gx-product-help" data-help-mode={mode}>
      <h3>{t("Overview", "Краткий обзор")}</h3>
      <p>{overview}</p>
      <p>
        {t(
          "This overview is bundled with Desktop. Copy the address to read the official document in your browser. Desktop will not open it automatically.",
          "Краткий обзор поставляется с Desktop. Скопируйте адрес, чтобы прочитать официальный документ в браузере. Desktop не открывает его автоматически.",
        )}
      </p>
      <label>
        {t("Official document address", "Адрес официального документа")}
        <input data-initial type="text" value={policyUrls[mode]} readOnly />
      </label>
      <CopyAction
        t={t}
        text={policyUrls[mode]}
        en="Copy official link"
        ru="Скопировать официальную ссылку"
      />
    </section>
  );
}
function UpdateStatus({
  t,
  version,
}: {
  t: Text;
  version: DesktopVersion | null;
}) {
  const readiness = updateReadiness();
  const [fresh, setFresh] = useState<DesktopVersion | null>();
  const [status, setStatus] = useState<
    "idle" | "reading" | "ready" | "unavailable"
  >("idle");
  const installed = fresh === undefined ? version : fresh;
  async function refresh() {
    setStatus("reading");
    try {
      setFresh(await getDesktopVersion());
      setStatus("ready");
    } catch {
      setFresh(null);
      setStatus("unavailable");
    }
  }
  return (
    <section className="gx-product-help" data-help-mode="updates">
      <h3>{t("Update status", "Состояние обновлений")}</h3>
      {readiness.state === "channel-not-configured" && (
        <p>
          {t(
            "No signed update channel is configured for this build.",
            "Для этой сборки не настроен канал подписанных обновлений.",
          )}
        </p>
      )}
      {!readiness.feedChecked && (
        <p>
          {t(
            "No release feed was checked. This does not mean that you have the latest version.",
            "Канал обновлений не проверялся. Это не означает, что у вас последняя версия.",
          )}
        </p>
      )}
      <dl>
        <dt>{t("Installed version", "Установленная версия")}</dt>
        <dd>{installed?.version ?? "—"}</dd>
        <dt>{t("Build channel", "Канал сборки")}</dt>
        <dd>{installed?.channel ?? "—"}</dd>
        <dt>{t("Platform", "Платформа")}</dt>
        <dd>{installed?.platform ?? "—"}</dd>
      </dl>
      {!readiness.canInstall && (
        <p>
          {t(
            "Installing or rolling back an update requires a trusted native verifier and a signed package. These actions are disabled.",
            "Для установки или отката нужны доверенный нативный механизм проверки и подписанный пакет. Эти действия отключены.",
          )}
        </p>
      )}
      <div className="gx-help-toolbar">
        <button
          type="button"
          data-initial
          disabled={status === "reading"}
          onClick={() => void refresh()}
        >
          {t("Refresh local status", "Обновить локальные сведения")}
        </button>
      </div>
      {status === "ready" && (
        <p role="status">
          {t(
            "Installed build information refreshed.",
            "Сведения об установленной сборке обновлены.",
          )}
        </p>
      )}
      {status === "unavailable" && (
        <p role="status">
          {t(
            "Installed build information is unavailable.",
            "Сведения об установленной сборке недоступны.",
          )}
        </p>
      )}
    </section>
  );
}
