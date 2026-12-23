import { useState } from "react";
import type { Text } from "../p02/preferences";
import type { DesktopVersion } from "../contract";
import { menuGroups, type Command } from "./menu-items";
import type { MenuBindings } from "./ApplicationMenu";
export function MenuPalette({
  t,
  enabled,
  execute,
}: Omit<MenuBindings, "checked">) {
  const [needle, setNeedle] = useState("");
  const q = needle.trim().toLocaleLowerCase();
  const rows = menuGroups.flatMap((group) =>
    Array.from(
      group.rows as ReadonlyArray<
        "-" | { id: Command; en: string; ru: string; key?: string }
      >,
    ).flatMap((row) =>
      row !== "-" &&
      row.id !== "palette" &&
      enabled(row.id) &&
      [row.en, row.ru, group.en + " " + row.en, group.ru + " " + row.ru].some(
        (v) => v.toLocaleLowerCase().includes(q),
      )
        ? [{ ...row, group: t(group.en, group.ru) }]
        : [],
    ),
  );
  return (
    <>
      <input
        type="search"
        data-initial
        value={needle}
        aria-label={t("Search commands", "Найти команду")}
        placeholder={t("Search commands…", "Найти команду…")}
        onChange={(e) => setNeedle(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && rows.length) {
            e.preventDefault();
            execute(rows[0].id);
          }
        }}
      />
      <div className="native-command-list">
        {rows.map((row) => (
          <button key={row.id} type="button" onClick={() => execute(row.id)}>
            {t(row.en, row.ru)}
            <small>
              {row.group} {row.key}
            </small>
          </button>
        ))}
        {!rows.length && (
          <p role="status">
            {t("No matching commands.", "Команды не найдены.")}
          </p>
        )}
      </div>
    </>
  );
}
export function MenuInfo({
  t,
  page,
  version,
  account,
}: {
  t: Text;
  page: "help" | "shortcuts" | "release-notes" | "troubleshoot" | "about";
  version: DesktopVersion | null;
  account: string;
}) {
  if (page === "shortcuts")
    return (
      <div className="native-command-list">
        {menuGroups.map((group) => (
          <section key={group.id}>
            <h3>{t(group.en, group.ru)}</h3>
            {group.rows.map((row) =>
              row === "-" || !row.key ? null : (
                <p key={row.id}>
                  {t(row.en, row.ru)} · <kbd>{row.key}</kbd>
                </p>
              ),
            )}
          </section>
        ))}
      </div>
    );
  if (page === "about")
    return (
      <section className="native-menu-help">
        <h3>Genyxo Desktop</h3>
        <p>
          {t(
            "Native desktop workspace for chat, local files and patch review.",
            "Настольное приложение для чата, локальных файлов и проверки патчей.",
          )}
        </p>
        <p>
          {version
            ? `${version.version} · ${version.channel} · ${version.platform}`
            : t("Version unavailable", "Версия недоступна")}
        </p>
      </section>
    );
  if (page === "troubleshoot")
    return (
      <section className="native-menu-help">
        <h3>{t("Local diagnostics", "Локальная диагностика")}</h3>
        <dl>
          <dt>{t("Desktop build", "Сборка")}</dt>
          <dd>{version?.version ?? "—"}</dd>
          <dt>{t("Platform", "Платформа")}</dt>
          <dd>{version?.platform ?? "—"}</dd>
          <dt>{t("Native account status", "Состояние нативного аккаунта")}</dt>
          <dd>{account}</dd>
        </dl>
        <p>
          {t(
            "Diagnostics stay on this device. No logs or credentials are exported.",
            "Диагностика остаётся на устройстве. Журналы и данные входа не экспортируются.",
          )}
        </p>
      </section>
    );
  if (page === "release-notes")
    return (
      <section className="native-menu-help">
        <h3>{t("In this build", "В этой сборке")}</h3>
        <ul>
          <li>
            {t(
              "Application menu and searchable command palette.",
              "Меню приложения и палитра команд с поиском.",
            )}
          </li>
          <li>
            {t(
              "Local projects and file search, offline HTML preview, and split view.",
              "Локальные проекты и поиск по файлам, предпросмотр HTML и разделённый вид.",
            )}
          </li>
          <li>
            {t(
              "Keyboard text selection, CSV analysis, and offline patch review.",
              "Выделение текста клавиатурой, анализ CSV и локальная проверка патча.",
            )}
          </li>
        </ul>
      </section>
    );
  return (
    <section className="native-menu-help">
      <h3>{t("Getting started", "С чего начать")}</h3>
      <p>
        {t(
          "Use File to start a chat, manage a local project, preview UTF-8 text, or change settings. Previewed content is not sent to a model.",
          "В меню «Файл» можно начать чат, создать локальный проект, просмотреть текстовый файл в UTF-8 или изменить настройки. Предпросмотр не отправляет файлы модели.",
        )}
      </p>
      <p>
        {t(
          "Use View › Browser to read local HTML without external resources. Split View keeps tools and the workspace visible together. In Windows, Terminal opens a system console for typing commands yourself.",
          "Пункт «Вид › Браузер» показывает локальный HTML без загрузки ресурсов. Разделённый вид оставляет инструменты и рабочую область на экране. В Windows «Терминал» открывает системную консоль для ручного ввода команд.",
        )}
      </p>
      <p>
        {t(
          "Use View → Command Palette to search the available actions. Grey items are not supported in this session.",
          "Откройте «Вид → Палитра команд», чтобы найти доступное действие. Серые пункты недоступны в текущем сеансе.",
        )}
      </p>
    </section>
  );
}
