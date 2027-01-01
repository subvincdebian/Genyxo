export function formatCredits(
  value: string | number | null | undefined,
  lang: string,
) {
  if (value == null || !String(value).trim() || !Number.isFinite(Number(value)))
    return "—";
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(
    Number(value),
  );
}
