const EU = new Set(
  (
    "AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO " +
    "SE SI SK"
  ).split(" "),
);
const EU_YEARS = 10;
const OTHER_YEARS = 6;

export type InvoiceOrigin = {
  issuedAt: Date;
  buyerCountry: string | null;
  ipCountry: string | null;
};

export function keepUntil({
  issuedAt,
  buyerCountry,
  ipCountry,
}: InvoiceOrigin) {
  const places = [buyerCountry, ipCountry].filter((code) => code !== null);
  const long = !buyerCountry || places.some((code) => EU.has(code));
  return new Date(
    Date.UTC(
      issuedAt.getUTCFullYear() + 1 + (long ? EU_YEARS : OTHER_YEARS),
      0,
      1,
    ),
  );
}
