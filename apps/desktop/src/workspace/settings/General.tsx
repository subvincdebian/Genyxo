import { languages } from "../languages";
import { defaults, type Key } from "../../p02/preferences";
import { changeOwn, ownDefaults, useOwn } from "../own-settings";
import { usePreferences } from "../preferences-context";
import { Segments, Switch } from "../ui";
import { ResetAll, Section, Select, Setting } from "./parts";
import { Transfer } from "./Transfer";

const keys = ["zoom", "motion", "width", "scroll", "popups"] as const;

export function General() {
  const { t, lang, appearance, change } = usePreferences();
  const own = useOwn();
  const set = (key: Key) => (value: string) =>
    change({ appearance: { ...appearance, [key]: value } });
  const language = t("Language", "Язык");
  const size = t("Interface size", "Размер интерфейса");
  const width = t("Message width", "Ширина сообщений");
  const motion = t("Animations", "Анимации");
  const scroll = t("Follow the answer", "Следить за ответом");
  const jump = t("Go down after sending", "Прокручивать вниз после отправки");
  const popups = t("Short messages", "Короткие сообщения");
  const changed =
    own.jump !== ownDefaults.jump ||
    keys.some((key) => appearance[key] !== defaults[key]);
  return (
    <>
      <Section>
        <Setting id="language" label={language}>
          <Select
            label={language}
            value={lang}
            options={languages}
            onChange={(value) => change({ lang: value })}
          />
        </Setting>
        <Setting
          id="size"
          label={size}
          note={t("Or press Ctrl and + or −", "Или Ctrl вместе с + и −")}
        >
          <Select
            label={size}
            value={appearance.zoom}
            onChange={set("zoom")}
            options={["90", "100", "110", "125", "150", "200"].map((id) => ({
              id,
              label: `${id}%`,
            }))}
          />
        </Setting>
        <Setting
          id="motion"
          label={motion}
          note={t(
            "Reduced keeps fades and removes movement",
            "«Меньше» оставляет плавное появление и убирает движение",
          )}
        >
          <Segments
            label={motion}
            value={appearance.motion}
            onChange={set("motion")}
            options={[
              { id: "system", label: t("As in Windows", "Как в Windows") },
              { id: "full", label: t("All", "Все") },
              { id: "reduced", label: t("Reduced", "Меньше") },
            ]}
          />
        </Setting>
      </Section>
      <Section title={t("Chat", "Чат")}>
        <Setting id="width" label={width}>
          <Segments
            label={width}
            value={appearance.width}
            onChange={set("width")}
            options={[
              { id: "narrow", label: t("Narrow", "Узкая") },
              { id: "standard", label: t("Standard", "Обычная") },
              { id: "wide", label: t("Wide", "Широкая") },
            ]}
          />
        </Setting>
        <Setting
          id="scroll"
          label={scroll}
          note={t(
            "Scroll down while the answer is being written",
            "Прокручивать вниз, пока ответ пишется",
          )}
        >
          <Switch
            label={scroll}
            checked={appearance.scroll === "on"}
            onChange={(value) => set("scroll")(value ? "on" : "off")}
          />
        </Setting>
        <Setting id="jump" label={jump}>
          <Switch
            label={jump}
            checked={own.jump}
            onChange={(value) => changeOwn({ jump: value })}
          />
        </Setting>
        <Setting
          id="popups"
          label={popups}
          note={t(
            "“Saved”, “Undo” and errors",
            "«Сохранено», «Отменить» и ошибки",
          )}
        >
          <Segments
            label={popups}
            value={appearance.popups}
            onChange={set("popups")}
            options={[
              { id: "auto", label: t("Hide by themselves", "Исчезают сами") },
              { id: "keep", label: t("Until closed", "Пока не закрою") },
            ]}
          />
        </Setting>
      </Section>
      <Transfer />
      {changed && (
        <ResetAll
          onReset={() => {
            changeOwn({ jump: ownDefaults.jump });
            change({
              appearance: {
                ...appearance,
                ...Object.fromEntries(keys.map((key) => [key, defaults[key]])),
              },
            });
          }}
        />
      )}
    </>
  );
}
