# Genyxo product fonts

Inter v20 and Inter Tight v9 variable WOFF2 subsets from Google Fonts, retrieved 2026-10-28. These unmodified files support Latin, extended Latin and Cyrillic for the five interface locales. Both use the SIL Open Font License; the original license files are included alongside the fonts.

Source stylesheet: https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&family=Inter+Tight:wght@500..700&display=swap

`src/fsd/shared/styles/fonts.css` (loaded by the root layout) declares these faces for every page with the full 100–900 weight range, so no page blocks on a third-party font stylesheet. Family names match the product typography in theme.css.

## Updating assets

Compare [font declarations](../../src/fsd/shared/styles/fonts.css) with the actual subsets and weights. Preserve license files and provenance. Check Latin, accented characters and Cyrillic in both [typography roles](../../../../docs/design/tokens.md).
