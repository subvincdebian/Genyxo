import { useEffect, useEffectEvent } from "react";
import { allCommands, menuGroups, type Command, type MenuRow } from "../native-workspace/menu-items";
import type { AppCommands } from "./AppMenu";
import { api, type BarRow } from "./api";
import { editTarget } from "./edit-commands";
import { useInteractions } from "./interactions";
import { isMac } from "./platform";
import { usePreferences } from "./preferences-context";
import { acceleratorOf } from "./shortcuts";

const own: readonly Command[] = ["about", "update", "settings", "exit"];

export function useMenuBar({ run }: AppCommands) {
  const { t } = usePreferences();
  const { settings } = useInteractions();
  const choose = useEffectEvent((id: string) => {
    const command = allCommands().find((item) => item.id === id)?.id;
    if (command) run(command, editTarget());
  });
  useEffect(() => {
    if (!isMac) return;
    const row = ({ id, en, ru, key }: MenuRow): BarRow => ({
      id,
      title: t(en, ru),
      keys: acceleratorOf(id, key),
    });
    const tidy = (rows: readonly (BarRow | null)[]) =>
      rows.filter(
        (item, index) =>
          item || (index > 0 && index < rows.length - 1 && rows[index - 1]),
      );
    const find = (id: Command) => allCommands().find((item) => item.id === id);
    const app = [find("about"), find("update"), find("settings")];
    void api
      .menuBar({
        app: app.flatMap((item) => (item ? [row(item)] : [])),
        words: [
          t("Services", "Службы"),
          t("Hide Genyxo", "Скрыть Genyxo"),
          t("Hide Others", "Скрыть остальные"),
          t("Show All", "Показать все"),
          t("Quit Genyxo", "Завершить Genyxo"),
          t("Minimize", "Свернуть"),
          t("Zoom", "Изменить масштаб"),
        ],
        groups: menuGroups.map((group) => ({
          id: group.id,
          title: t(group.en, group.ru),
          rows: tidy(
            group.rows
              .filter((item) => item === "-" || !own.includes(item.id))
              .map((item) => (item === "-" ? null : row(item))),
          ),
        })),
      })
      .catch(() => {});
  }, [settings.shortcuts, t]);
  useEffect(() => {
    if (!isMac) return;
    let current = true;
    let stop = () => {};
    void api.onMenu((id) => choose(id)).then(
      (off) => {
        if (current) stop = off;
        else off();
      },
      () => {},
    );
    return () => {
      current = false;
      stop();
    };
  }, []);
}
