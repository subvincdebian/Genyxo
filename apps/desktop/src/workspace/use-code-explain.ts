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
          return t(
            "The file or folder is gone.",
            "Файла или папки больше нет.",
          );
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
        case "refused":
          return t(
            "You did not allow commands in this folder.",
            "Вы не разрешили команды в этой папке.",
          );
        case "filters":
          return t(
            "This folder has its own Git filters that start a program. Switch the branch in the terminal if you trust them.",
            "В этой папке свои фильтры Git, которые запускают программу. Если доверяете им, переключите ветку в терминале.",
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
        case "config":
          return t(
            "This does not look like an SSH config file.",
            "Это не похоже на файл настроек SSH.",
          );
        case "tasks":
          return t(
            "Too many commands run in the background. Stop one of them.",
            "В фоне работает слишком много команд. Остановите одну из них.",
          );
        case "secret":
          return t(
            "A file with secrets is prepared for the commit. Remove it from Git first.",
            "К коммиту подготовлен файл с секретами. Сначала уберите его из Git.",
          );
        case "many":
          return t(
            "There are too many changed files. Commit them yourself first.",
            "Изменённых файлов слишком много. Сначала закоммитьте их сами.",
          );
        case "commit":
          return t(
            "Git did not make the commit. Check your name in Git and the project hooks.",
            "Git не сделал коммит. Проверьте имя в Git и хуки проекта.",
          );
        case "no-site":
          return t(
            "The folder is not linked to GitHub, GitLab or Bitbucket.",
            "Папка не связана с GitHub, GitLab или Bitbucket.",
          );
        case "no-base":
          return t(
            "Could not find the main branch on the server. Run git fetch.",
            "Не нашлась главная ветка на сервере. Выполните git fetch.",
          );
        case "base":
          return t(
            "This is the main branch. Enter a name for a new one.",
            "Это главная ветка. Введите имя новой.",
          );
        case "empty":
          return t(
            "There is nothing to send: the branch has no new commits.",
            "Отправлять нечего: в ветке нет новых коммитов.",
          );
        case "push":
          return t(
            "Git could not push the branch. Try it in the terminal to see why.",
            "Git не смог отправить ветку. Повторите в терминале, чтобы увидеть причину.",
          );
        case "push-auth":
          return t(
            "The site did not accept your Git sign-in.",
            "Сайт не принял ваш вход в Git.",
          );
        case "push-behind":
          return t(
            "The branch on the server has newer commits. Pull them first.",
            "В ветке на сервере есть более новые коммиты. Сначала заберите их.",
          );
        default:
          return t("The action failed.", "Не получилось выполнить действие.");
      }
    },
    [t],
  );
}
