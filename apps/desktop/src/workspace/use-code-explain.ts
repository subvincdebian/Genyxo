import { useCallback } from "react";
import { CodeFailure } from "./code-api";
import { usePreferences } from "./preferences-context";

export function useExplain() {
  const { t } = usePreferences();
  return useCallback(
    (error: unknown) => {
      switch (error instanceof CodeFailure ? error.code : "failed") {
        case "denied":
          return t(
            "This path is closed: it is outside the project or may hold secrets.",
            "Этот путь закрыт: он вне проекта или может хранить секреты.",
          );
        case "missing":
          return t("The file or folder is gone.", "Файла или папки больше нет.");
        case "binary":
          return t("This is not a text file.", "Это не текстовый файл.");
        case "large":
          return t("The file is too large.", "Файл слишком большой.");
        case "changed":
          return t(
            "The file changed on disk in the meantime.",
            "Файл за это время изменился на диске.",
          );
        case "limit":
          return t(
            "Too many terminals are open. Close one and try again.",
            "Открыто слишком много терминалов. Закройте один и попробуйте снова.",
          );
        case "untrusted":
          return t(
            "Trust this folder first.",
            "Сначала подтвердите доверие к папке.",
          );
        case "elevated":
          return t(
            "Restart Genyxo without administrator rights.",
            "Перезапустите Genyxo без прав администратора.",
          );
        case "dirty":
          return t(
            "Uncommitted changes are in the way. Commit or stash them first.",
            "Мешают незакоммиченные изменения. Сначала сохраните их в коммит или stash.",
          );
        case "busy":
          return t(
            "This branch is already open in another copy.",
            "Эта ветка уже открыта в другой копии.",
          );
        case "exists":
          return t("This name is already taken.", "Такое имя уже занято.");
        case "invalid":
          return t(
            "This name or address does not fit.",
            "Такое имя или адрес не подходит.",
          );
        case "remote":
          return t(
            "This works only with folders on this computer.",
            "Это работает только с папками на этом компьютере.",
          );
        case "unreachable":
          return t(
            "The server does not answer. Check the address and the network.",
            "Сервер не отвечает. Проверьте адрес и сеть.",
          );
        case "host-key":
          return t(
            "The server is not known to this computer yet. Connect to it once in a terminal and confirm its key.",
            "Этот компьютер ещё не знает сервер. Подключитесь к нему один раз в терминале и подтвердите ключ.",
          );
        case "auth":
          return t(
            "The server did not accept your SSH key. Genyxo never uses passwords.",
            "Сервер не принял ваш SSH-ключ. Пароли Genyxo не использует.",
          );
        default:
          return t("The action failed.", "Не получилось выполнить действие.");
      }
    },
    [t],
  );
}
