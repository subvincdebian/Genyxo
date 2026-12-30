import { useState, type Ref } from "react";
import type { ListView } from "./chat-list";
import { usePreferences } from "./preferences-context";
import { PopoverView } from "./PopoverViews";
import { MenuItems, Popover, type PopoverHandle } from "./ui";

type Grouping = ListView["group"];
type Props = Readonly<{
  code: boolean;
  shape: ListView;
  full: boolean;
  folded: boolean;
  open: boolean;
  onCreate: () => void;
  onSection: () => void;
  onGroup: (group: Grouping) => void;
  onFold: (all: boolean) => void;
}>;

function SpaceActions({ close, ...props }: Props & { close: () => void }) {
  const { t } = usePreferences();
  const [grouping, setGrouping] = useState(false);
  const { code, shape } = props;
  const groups: Readonly<Record<Grouping, string>> = {
    none: t("None", "Без групп"),
    date: t("Date", "По дате"),
    project: t("Project", "По проектам"),
  };
  if (grouping)
    return (
      <PopoverView
        key="group"
        title={t("Group by", "Группировка")}
        back={t("Back", "Назад")}
        onBack={() => setGrouping(false)}
      >
        <div className="gx-popover-list">
          <MenuItems
            close={close}
            items={(["none", "date", "project"] as const).map((group) => ({
              label: groups[group],
              checked: group === shape.group,
              onSelect: () => props.onGroup(group),
            }))}
          />
        </div>
      </PopoverView>
    );
  return (
    <PopoverView key="main">
      <div className="gx-popover-list">
        <MenuItems
          close={close}
          items={[
            {
              label: code
                ? t("New task", "Новая задача")
                : t("New chat", "Новый чат"),
              icon: "compose",
              onSelect: props.onCreate,
            },
            {
              label: t("New section…", "Новый раздел…"),
              icon: "section",
              disabled: props.full,
              onSelect: props.onSection,
            },
            "-",
            ...(code
              ? []
              : ([
                  {
                    label: t("Group by", "Группировка"),
                    icon: "filter",
                    value: groups[shape.group],
                    deeper: true,
                    onSelect: () => setGrouping(true),
                  },
                ] as const)),
            {
              label: t("Collapse all", "Свернуть всё"),
              icon: "shrink",
              disabled: props.folded,
              onSelect: () => props.onFold(true),
            },
            {
              label: t("Expand all", "Развернуть всё"),
              icon: "expand",
              disabled: props.open,
              onSelect: () => props.onFold(false),
            },
          ]}
        />
      </div>
    </PopoverView>
  );
}

export function SidebarMenu({
  handle,
  ...props
}: Props & { handle: Ref<PopoverHandle> }) {
  const { t } = usePreferences();
  return (
    <Popover
      handle={handle}
      className="gx-space-anchor"
      popupClassName="gx-place-menu gx-chat-menu"
      label={t("Sidebar actions", "Действия панели")}
      trigger={null}
    >
      {(close) => <SpaceActions {...props} close={close} />}
    </Popover>
  );
}
