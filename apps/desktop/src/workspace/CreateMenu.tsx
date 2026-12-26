import { useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import { artifactKinds } from "./artifact-types";
import { usePreferences } from "./preferences-context";
import { Icon, MenuItems, Popover } from "./ui";

export function CreateMenu({
  className,
  named = false,
  onCreate,
}: {
  className: string;
  named?: boolean;
  onCreate?: () => void;
}) {
  const { t } = usePreferences();
  const { createFile } = useWorkspace();
  const kinds = useArtifactKinds();
  const label = t("Create a file", "Создать файл");
  return (
    <Popover
      className={className}
      popupClassName="gx-create"
      label={named ? undefined : label}
      trigger={
        <>
          <Icon name="plus" />
          {named && t("Create", "Создать")}
        </>
      }
    >
      {(close) => (
        <>
          <MenuItems
            close={close}
            items={artifactKinds.map((kind) => ({
              label: kinds[kind].name,
              icon: kinds[kind].icon,
              tint: kinds[kind].tint,
              hint: kinds[kind].hint,
              onSelect: () => {
                createFile(kind);
                onCreate?.();
              },
            }))}
          />
          <p className="gx-create-note">
            {t(
              "Opens a blank file next to a chat with Genyxo.",
              "Откроется пустой файл рядом с чатом Genyxo.",
            )}
          </p>
        </>
      )}
    </Popover>
  );
}
