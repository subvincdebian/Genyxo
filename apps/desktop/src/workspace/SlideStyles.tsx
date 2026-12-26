import { useState } from "react";
import {
  contrastOf,
  headingWeights,
  slideThemeNames,
  slideThemes,
  type Deck,
  type HeadingWeight,
  type SlideStyle,
  type SlideTheme,
} from "@genyxo/contracts/slides-core";
import { usePreferences } from "./preferences-context";
import { keepStyles, savedStyles, type SavedStyle } from "./slide-styles";
import { Button, Icon, IconButton, Segments } from "./ui";

type Look = Pick<Deck, "theme" | "style">;

function Swatch({
  name,
  style,
  on,
  onPick,
}: {
  name: string;
  style: SlideStyle;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      data-item
      className="gx-look"
      aria-pressed={on}
      onClick={onPick}
    >
      <span
        data-weight={style.weight}
        style={{ background: style.background, color: style.ink }}
      >
        Aa
        <i style={{ background: style.accent }} />
      </span>
      <small>{name}</small>
    </button>
  );
}

export function SlideStyles({
  look,
  onChange,
}: {
  look: Look;
  onChange: (look: Look) => void;
}) {
  const { t } = usePreferences();
  const [saved, setSaved] = useState(savedStyles);
  const [name, setName] = useState("");
  const { style } = look;
  const names: Readonly<Record<SlideTheme, string>> = {
    paper: t("Paper", "Бумага"),
    night: t("Night", "Ночь"),
    sand: t("Sand", "Песок"),
    ocean: t("Ocean", "Океан"),
    forest: t("Forest", "Лес"),
    lilac: t("Lilac", "Сирень"),
    coral: t("Coral", "Коралл"),
    mono: t("Mono", "Моно"),
  };
  const weights: Readonly<Record<HeadingWeight, string>> = {
    light: t("Thin", "Тонкие"),
    regular: t("Medium", "Средние"),
    heavy: t("Heavy", "Жирные"),
  };
  const colours = [
    ["background", t("Background", "Фон")],
    ["ink", t("Text", "Текст")],
    ["accent", t("Accent", "Акцент")],
  ] as const;
  const change = (patch: Partial<SlideStyle>) =>
    onChange({ theme: null, style: { ...style, ...patch } });
  const keep = (next: readonly SavedStyle[]) => {
    setSaved(next);
    keepStyles(next);
  };
  const isOwn = (own: SlideStyle) =>
    look.theme === null && JSON.stringify(own) === JSON.stringify(style);
  const known = look.theme !== null || saved.some((own) => isOwn(own.style));
  return (
    <div className="gx-looks">
      <div className="gx-look-grid">
        {slideThemeNames.map((theme) => (
          <Swatch
            key={theme}
            name={names[theme]}
            style={slideThemes[theme]}
            on={look.theme === theme}
            onPick={() => onChange({ theme, style: slideThemes[theme] })}
          />
        ))}
      </div>
      {saved.length > 0 && (
        <>
          <small className="gx-look-title">{t("My styles", "Мои стили")}</small>
          <div className="gx-look-grid">
            {saved.map((own) => (
              <span key={own.name} className="gx-look-own">
                <Swatch
                  name={own.name}
                  style={own.style}
                  on={isOwn(own.style)}
                  onPick={() => onChange({ theme: null, style: own.style })}
                />
                <IconButton
                  icon="close"
                  label={t(
                    `Delete style ${own.name}`,
                    `Удалить стиль ${own.name}`,
                  )}
                  onClick={() => keep(saved.filter((item) => item !== own))}
                />
              </span>
            ))}
          </div>
        </>
      )}
      <hr />
      <div className="gx-look-colours">
        {colours.map(([part, label]) => (
          <label key={part}>
            <input
              type="color"
              value={style[part]}
              onChange={(event) => change({ [part]: event.target.value })}
            />
            {label}
          </label>
        ))}
      </div>
      <Segments
        label={t("Headings", "Заголовки")}
        value={style.weight}
        options={headingWeights.map((id) => ({ id, label: weights[id] }))}
        onChange={(weight) => change({ weight })}
      />
      {contrastOf(style.ink, style.background) < 4.5 && (
        <p role="status">
          <Icon name="warning" />
          {t(
            "Text is hard to read on this background",
            "Текст плохо читается на этом фоне",
          )}
        </p>
      )}
      {!known && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const own = name.trim();
            if (!own) return;
            keep([
              { name: own, style },
              ...saved.filter((item) => item.name !== own),
            ]);
            setName("");
          }}
        >
          <input
            value={name}
            maxLength={40}
            aria-label={t("Style name", "Название стиля")}
            placeholder={t("Style name", "Название стиля")}
            onChange={(event) => setName(event.target.value)}
          />
          <Button tone="primary" type="submit" disabled={!name.trim()}>
            {t("Save", "Сохранить")}
          </Button>
        </form>
      )}
    </div>
  );
}
