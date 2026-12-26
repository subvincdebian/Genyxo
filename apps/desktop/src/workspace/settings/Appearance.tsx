import { useState, type CSSProperties } from "react";
import { usePreferences } from "../preferences-context";
import { FONT_OPTIONS, loadFont, REPLY_FONT_OPTIONS } from "../fonts";
import {
  copyableTheme,
  defaultTheme,
  pastedTheme,
  presetNames,
  presetPalette,
  revealTheme,
  toneOf,
  type Mode,
  type Palette,
  type Theme,
} from "../theme";
import {
  Button,
  CopyButton,
  Dialog,
  Icon,
  Segments,
  Spinner,
  Switch,
  useFeedback,
} from "../ui";
import { changeOwn, codeThemes, ownDefaults, useOwn } from "../own-settings";
import { OwnThemes } from "./OwnThemes";
import { Section, Select, Setting, Slider } from "./parts";

function Sample() {
  const { t } = usePreferences();
  return (
    <div className="gx-sample" aria-hidden="true">
      <p className="gx-sample-ask">
        {t("Make the total faster", "Ускорь подсчёт суммы")}
      </p>
      <div className="gx-prose">
        <p>
          {t(
            "Done. The list is read once, ",
            "Готово. Список читается один раз, ",
          )}
          <code>reduce</code>
          {t(" adds everything up.", " складывает всё сразу.")}
        </p>
      </div>
      <div className="gx-hunk gx-sample-code">
        <span>
          {"  "}
          <span className="gx-comment">
            {t("// sum of the cart", "// сумма корзины")}
          </span>
        </span>
        <span className="is-remove">
          {"− "}
          <span className="gx-keyword">for</span> (
          <span className="gx-keyword">const</span> item{" "}
          <span className="gx-keyword">of</span> items) sum += item.
          <span className="gx-property">price</span>
        </span>
        <span className="is-add">
          {"+ "}
          <span className="gx-keyword">const</span> sum:{" "}
          <span className="gx-type">Money</span> ={" "}
          <span className="gx-function">total</span>(items,{" "}
          <span className="gx-number">2</span>,{" "}
          <span className="gx-string">"UAH"</span>)
        </span>
      </div>
    </div>
  );
}

function Schedule() {
  const { t } = usePreferences();
  const { schedule } = useOwn();
  const label = t("Hours", "Часы");
  return (
    <Setting
      id="schedule"
      label={label}
      note={t(
        "Light from the first time, dark from the second",
        "Светлая с первого времени, тёмная со второго",
      )}
    >
      <span className="gx-range">
        {(["light", "dark"] as const).map((part) => (
          <input
            key={part}
            type="time"
            className="gx-input"
            required
            value={schedule[part]}
            aria-label={
              part === "light"
                ? t("Light from", "Светлая с")
                : t("Dark from", "Тёмная с")
            }
            onChange={(event) => {
              if (event.target.value)
                changeOwn({
                  schedule: {
                    ...schedule,
                    [part]: event.target.value.slice(0, 5),
                  },
                });
            }}
          />
        ))}
      </span>
    </Setting>
  );
}

function Paste({
  onDone,
  onClose,
}: {
  onDone: (source: string) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [source, setSource] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <Dialog title={t("Paste a theme", "Вставить тему")} onClose={onClose}>
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            try {
              onDone(source);
              close();
            } catch {
              setBad(true);
            }
          }}
        >
          <textarea
            className="gx-input"
            data-autofocus
            rows={8}
            spellCheck={false}
            maxLength={20_000}
            value={source}
            aria-label={t("Theme text", "Текст темы")}
            aria-invalid={bad || undefined}
            placeholder={t(
              "Text copied from Genyxo on the site or in the app",
              "Текст, скопированный в Genyxo на сайте или в приложении",
            )}
            onChange={(event) => {
              setSource(event.target.value);
              setBad(false);
            }}
          />
          {bad && (
            <p className="gx-field-error" role="alert">
              {t(
                "This is not a Genyxo theme. Copy it again and paste the whole text.",
                "Это не тема Genyxo. Скопируйте её ещё раз и вставьте текст целиком.",
              )}
            </p>
          )}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button tone="primary" type="submit" disabled={!source.trim()}>
              {t("Apply", "Применить")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

const ownKeys = ["codeFont", "codeLight", "codeDark"] as const;
const other = { light: "dark", dark: "light" } as const;

export function Appearance() {
  const { t, theme, appearance, change, explain } = usePreferences();
  const { notify } = useFeedback();
  const [pasting, setPasting] = useState(false);
  const own = useOwn();
  const [loading, setLoading] = useState<
    "uiFont" | "replyFont" | "codeFont" | null
  >(null);
  const mode = appearance.theme as Mode;
  const timed = mode === "system" && own.schedule.on;
  const tone = toneOf(mode);
  const palette = theme[tone];
  const set = (patch: Partial<Theme>) =>
    change({ theme: { ...theme, ...patch } });
  const setMode = (next: string) => ({
    appearance: { ...appearance, theme: next },
  });
  const pickMode = (next: Mode | "schedule") => {
    changeOwn({ schedule: { ...own.schedule, on: next === "schedule" } });
    change(setMode(next === "schedule" ? "system" : next));
  };
  const paint = (patch: Partial<Palette>) =>
    set({
      [tone]: { ...palette, ...patch, preset: "Custom" },
      ...(!theme.separate && patch.accent
        ? {
            [other[tone]]: { ...theme[other[tone]], accent: patch.accent },
          }
        : {}),
    });
  const choose = (name: string, source: Element) =>
    revealTheme(
      () =>
        set(
          theme.separate
            ? { [tone]: presetPalette(name, tone) }
            : {
                light: presetPalette(name, "light"),
                dark: presetPalette(name, "dark"),
              },
        ),
      source,
    );
  async function font(field: "uiFont" | "replyFont" | "codeFont", id: string) {
    setLoading(field);
    try {
      await loadFont(id);
      if (field === "codeFont") changeOwn({ codeFont: id });
      else set({ [field]: id });
    } catch (error) {
      notify(explain(error), { tone: "error" });
    } finally {
      setLoading(null);
    }
  }
  const kinds: Record<string, string> = {
    default: "Genyxo",
    sans: t("Sans serif", "Без засечек"),
    serif: t("Serif", "С засечками"),
    mono: t("Monospace", "Моноширинные"),
    readable: t("Easy to read", "Для лёгкого чтения"),
    fun: t("For fun", "Необычные"),
  };
  const fonts = (list: typeof FONT_OPTIONS) =>
    Object.keys(kinds).flatMap((kind) => {
      const options = list
        .filter((item) => item.category === kind)
        .map(({ id, label }) => ({
          id,
          label:
            id === "inherit"
              ? t("Same as the interface", "Как в интерфейсе")
              : id === "default"
                ? t("Standard", "Стандартный")
                : label,
        }));
      return options.length ? [{ label: kinds[kind], options }] : [];
    });
  const modes = t("Mode", "Режим");
  const presets = t("Color theme", "Цветовая тема");
  const separate = t(
    "Separate colors for light and dark",
    "Отдельные цвета для светлой и тёмной",
  );
  const contrast = t("Contrast", "Контраст");
  const uiFont = t("Interface font", "Шрифт интерфейса");
  const replyFont = t("Answer font", "Шрифт ответов");
  const codeSize = t("Code size", "Размер кода");
  const codeFont = t("Code font", "Шрифт кода");
  const codeTheme = t("Code colors", "Цвета кода");
  const codeNames: Readonly<Record<string, string>> = {
    genyxo: "Genyxo",
    github: "GitHub",
    one: "One",
    solarized: "Solarized",
    dracula: "Dracula",
    nord: "Nord",
    mono: t("Without colors", "Без цветов"),
  };
  const diff = t("Code changes", "Изменения в коде");
  const colors = [
    ["accent", t("Accent color", "Цвет акцента")],
    ["background", t("Background color", "Цвет фона")],
    ["foreground", t("Text color", "Цвет текста")],
  ] as const;
  const changed =
    JSON.stringify(theme) !== JSON.stringify(defaultTheme) ||
    mode !== "dark" ||
    ownKeys.some((key) => own[key] !== ownDefaults[key]);
  return (
    <>
      <Sample />
      <Section title={modes}>
        <div
          className="gx-modes"
          data-setting="mode"
          role="radiogroup"
          aria-label={modes}
        >
          {(
            [
              ["system", t("As in Windows", "Как в Windows")],
              ["schedule", t("By schedule", "По расписанию")],
              ["light", t("Light", "Светлая")],
              ["dark", t("Dark", "Тёмная")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={timed ? id === "schedule" : mode === id}
              onClick={(event) =>
                revealTheme(() => pickMode(id), event.currentTarget)
              }
            >
              <span className="gx-mode-view" data-view={id}>
                {(id === "light" || id === "dark"
                  ? [id]
                  : (["light", "dark"] as const)
                ).map((part) => (
                  <i
                    key={part}
                    style={
                      {
                        "--at": theme[part].background,
                        "--on": theme[part].foreground,
                        "--by": theme[part].accent,
                      } as CSSProperties
                    }
                  >
                    <b />
                    <b />
                    <b />
                  </i>
                ))}
              </span>
              {label}
            </button>
          ))}
        </div>
        {timed && <Schedule />}
      </Section>
      <OwnThemes tone={tone} mode={mode} />
      <Section
        title={presets}
        action={
          <span className="gx-set-actions" data-setting="share-theme">
            <CopyButton
              value={() => copyableTheme(theme, tone, mode)}
              label={t("Copy the theme", "Скопировать тему")}
            />
            <Button icon="download" onClick={() => setPasting(true)}>
              {t("Paste a theme", "Вставить тему")}
            </Button>
          </span>
        }
      >
        <div
          className="gx-presets"
          data-setting="preset"
          role="radiogroup"
          aria-label={presets}
        >
          {presetNames.map((name) => {
            const view = presetPalette(name, tone);
            return (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={palette.preset === name}
                onClick={(event) => choose(name, event.currentTarget)}
              >
                <span
                  style={{ background: view.background, color: view.accent }}
                  aria-hidden="true"
                >
                  Aa
                </span>
                {name}
                <Icon name="check" />
              </button>
            );
          })}
        </div>
        {colors.map(([field, label]) => (
          <Setting key={field} id={field} label={label}>
            <label className="gx-color">
              <span>{palette[field].toUpperCase()}</span>
              <input
                type="color"
                aria-label={label}
                value={palette[field]}
                onChange={(event) => paint({ [field]: event.target.value })}
              />
            </label>
          </Setting>
        ))}
        <Setting
          id="separate"
          label={separate}
          note={t(
            "Otherwise a theme sets both at once",
            "Иначе тема задаёт сразу обе",
          )}
        >
          <Switch
            label={separate}
            checked={theme.separate}
            onChange={(value) => set({ separate: value })}
          />
        </Setting>
        <Setting id="contrast" label={contrast}>
          <Slider
            label={contrast}
            value={theme.contrast}
            onChange={(value) => set({ contrast: value })}
          />
        </Setting>
      </Section>
      <Section
        title={t("Text", "Текст")}
        note={t(
          "A font is downloaded from Google Fonts once and then works offline.",
          "Шрифт один раз скачивается с Google Fonts и потом работает без интернета.",
        )}
      >
        {(
          [
            ["ui-font", "uiFont", uiFont, FONT_OPTIONS],
            ["reply-font", "replyFont", replyFont, REPLY_FONT_OPTIONS],
          ] as const
        ).map(([id, field, label, list]) => (
          <Setting key={id} id={id} label={label}>
            <span className="gx-value">
              {loading === field && <Spinner />}
              <Select
                label={label}
                value={theme[field]}
                groups={fonts(list)}
                disabled={loading !== null}
                onChange={(next) => void font(field, next)}
              />
            </span>
          </Setting>
        ))}
      </Section>
      <Section title={t("Code", "Код")}>
        <Setting id="code-font" label={codeFont}>
          <span className="gx-value">
            {loading === "codeFont" && <Spinner />}
            <Select
              label={codeFont}
              value={own.codeFont}
              disabled={loading !== null}
              onChange={(next) => void font("codeFont", next)}
              options={[
                { id: "", label: t("Usual", "Обычный") },
                ...FONT_OPTIONS.filter(
                  ({ category }) => category === "mono",
                ).map(({ id, label }) => ({ id, label })),
              ]}
            />
          </span>
        </Setting>
        <Setting
          id="code-theme"
          label={codeTheme}
          note={
            tone === "light"
              ? t("For the light mode", "Для светлого режима")
              : t("For the dark mode", "Для тёмного режима")
          }
        >
          <Select
            label={codeTheme}
            value={tone === "light" ? own.codeLight : own.codeDark}
            onChange={(id) =>
              changeOwn(tone === "light" ? { codeLight: id } : { codeDark: id })
            }
            options={codeThemes.map((id) => ({ id, label: codeNames[id] }))}
          />
        </Setting>
        <Setting id="code-size" label={codeSize}>
          <Slider
            label={codeSize}
            value={theme.codeSize}
            min={10}
            max={20}
            unit=" px"
            onChange={(value) => set({ codeSize: value })}
          />
        </Setting>
        <Setting id="diff" label={diff}>
          <Segments
            label={diff}
            value={theme.diff}
            onChange={(value) => set({ diff: value })}
            options={[
              { id: "color", label: t("Color", "Цветом") },
              { id: "markers", label: t("Signs + and −", "Знаками + и −") },
            ]}
          />
        </Setting>
      </Section>
      {changed && (
        <Button
          tone="plain"
          icon="undo"
          className="gx-set-reset"
          onClick={(event) =>
            revealTheme(() => {
              changeOwn({
                codeFont: ownDefaults.codeFont,
                codeLight: ownDefaults.codeLight,
                codeDark: ownDefaults.codeDark,
                schedule: ownDefaults.schedule,
              });
              change({ theme: defaultTheme, ...setMode("dark") });
            }, event.currentTarget)
          }
        >
          {t("Reset the appearance", "Вернуть исходный вид")}
        </Button>
      )}
      {pasting && (
        <Paste
          onClose={() => setPasting(false)}
          onDone={(source) => {
            const next = pastedTheme(source, theme);
            revealTheme(() =>
              change({
                theme: next.theme,
                ...(next.mode ? setMode(next.mode) : {}),
              }),
            );
          }}
        />
      )}
    </>
  );
}
