import { choices, type Appearance, type Text } from "../p02/preferences";
type Face =
  | "font"
  | "response"
  | "width"
  | "contrast"
  | "codeFont"
  | "codeSize"
  | "lightCode"
  | "darkCode";
const labels = {
  font: ["Interface font", "Шрифт интерфейса"],
  response: ["Response font", "Шрифт ответа"],
  width: ["Transcript width", "Ширина переписки"],
  contrast: ["Contrast", "Контраст"],
  codeFont: ["Code font", "Шрифт кода"],
  codeSize: ["Code font size", "Размер шрифта кода"],
  lightCode: ["Light code theme", "Светлая тема кода"],
  darkCode: ["Dark code theme", "Тёмная тема кода"],
} as const;
const values: Record<string, readonly [string, string]> = {
  inter: ["Inter", "Inter"],
  system: ["System", "Системный"],
  serif: ["Serif", "С засечками"],
  mono: ["Monospace", "Моноширинный"],
  inherit: ["Use interface font", "Как в интерфейсе"],
  narrow: ["Narrow", "Узкая"],
  standard: ["Standard", "Стандартный"],
  wide: ["Wide", "Широкая"],
  high: ["High", "Высокий"],
  monospace: ["System monospace", "Системный моноширинный"],
  consolas: ["Consolas", "Consolas"],
  menlo: ["Menlo", "Menlo"],
  genyxo: ["Genyxo", "Genyxo"],
  midnight: ["Midnight", "Полночь"],
  graphite: ["Graphite", "Графит"],
  paper: ["Paper", "Бумага"],
  solar: ["Solar", "Солнечная"],
};
export function DeviceTypography({
  appearance,
  change,
  t,
  code = false,
}: {
  appearance: Appearance;
  change: (key: Face, value: string) => void;
  t: Text;
  code?: boolean;
}) {
  const fields: Face[] = code
    ? ["codeFont", "codeSize", "lightCode", "darkCode"]
    : ["font", "response", "width", "contrast"];
  return (
    <section
      className="native-preferences-section"
      aria-label={
        code ? t("Code previews", "Просмотр кода") : t("Reading", "Чтение")
      }
    >
      <h3>
        {code ? t("Code previews", "Просмотр кода") : t("Reading", "Чтение")}
      </h3>
      {fields.map((key) => (
        <label className="native-setting" key={key}>
          {t(labels[key][0], labels[key][1])}
          <select
            value={appearance[key]}
            onChange={(e) => change(key, e.currentTarget.value)}
          >
            {choices[key].map((v) => (
              <option value={v} key={v}>
                {values[v] ? t(...values[v]) : v + " px"}
              </option>
            ))}
          </select>
        </label>
      ))}
      {code && (
        <>
          <pre
            aria-label={t("Font sample", "Образец шрифта")}
            className="prototype-code-sample"
          >
            Aa Бб 0O 1l () {"{}"}
          </pre>
          <p className="muted">
            {t(
              "Applies to local file and project previews. When a typeface is not installed, Desktop uses the system monospace font.",
              "Применяется к просмотру локальных файлов и файлов проектов. Если шрифт не установлен, используется системный моноширинный.",
            )}
          </p>
        </>
      )}
    </section>
  );
}
