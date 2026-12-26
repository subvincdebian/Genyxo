import { useWorkspace } from "./app-context";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import { Icon, Menu } from "./ui";

export function TaskMenu({
  className,
  named = false,
  onCreate,
}: {
  className: string;
  named?: boolean;
  onCreate?: () => void;
}) {
  const { t } = usePreferences();
  const { navigate, newChat } = useWorkspace();
  const open = (way: "form" | "templates") => () => {
    navigate({ page: "scheduled" });
    setTimeout(() => signal("schedule", way), 60);
    onCreate?.();
  };
  return (
    <Menu
      className={className}
      label={named ? undefined : t("Create a task", "Создать задачу")}
      trigger={
        named ? (
          <>
            {t("New task", "Новая задача")}
            <Icon name="down" />
          </>
        ) : (
          <Icon name="plus" />
        )
      }
      items={[
        {
          label: t("Create with Genyxo", "Создать с Genyxo"),
          icon: "chat",
          onSelect: () => {
            newChat();
            onCreate?.();
            setTimeout(
              () =>
                signal(
                  "fill",
                  t(
                    "Create a scheduled task: ",
                    "Создай задачу по расписанию: ",
                  ),
                ),
              60,
            );
          },
        },
        {
          label: t("Set up manually", "Настроить вручную"),
          icon: "settings",
          onSelect: open("form"),
        },
        {
          label: t("Start from a template", "Начать с шаблона"),
          icon: "bulb",
          onSelect: open("templates"),
        },
      ]}
    />
  );
}
