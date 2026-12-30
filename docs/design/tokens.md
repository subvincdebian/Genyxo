# Web design tokens

[Design system](README.md) · [Decision on themes](../adr/0003-themes.md)

## Where to change a value

- [DESIGN.md](../../DESIGN.md) holds the intent and palette in YAML. [tokens.css](../../packages/ui/src/tokens.css) defines the Tailwind `@theme`. Synchronisation of these values is manual.
- [tailwind.css](../../apps/web/src/fsd/shared/styles/tailwind.css) connects the tokens. [theme.css](../../apps/web/src/fsd/shared/styles/theme.css) defines the `:root` roles, the light theme and the workspace aliases.
- [appearance.css](../../apps/web/src/fsd/shared/ui/appearance.css) applies the saved parameters. Check the computed value on the element itself, including inside a portal.

## Base values of theme.css

| Role           | Variable             | Dark    | Light   |
| -------------- | -------------------- | ------- | ------- |
| Canvas         | `--gx-bg`            | #0c0d0d | #fbfcfb |
| Navigation     | `--gx-sidebar`       | #070808 | #f3f5f4 |
| Surface        | `--gx-surface`       | #131515 | #ffffff |
| Panel          | `--gx-surface-2`     | #191c1c | #ffffff |
| Top layer      | `--gx-elevated`      | #1f2323 | #ffffff |
| Primary text   | `--gx-text`          | #f3f5f4 | #101614 |
| Secondary text | `--gx-text-2`        | #c3c9c6 | #3f4a46 |
| Muted text     | `--gx-muted`         | #858d8a | #6d7773 |
| Accent         | `--gx-accent`        | #5ee0c4 | #1f9c84 |
| Error          | `--gx-danger`        | #f0897c | #b3362a |
| Strong accent  | `--gx-accent-strong` | #39a994 | #16806c |

The `--color-gx-muted` palette entry is fixed. For adaptive text, use `--gx-muted` and check contrast on the final background. In `--color-gx-surface`, the fallback value applies when `--gx-surface` is absent. Border, hover and active use transparency, so their appearance depends on the backdrop.

## Typography, shape and motion

| Purpose                | Source                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Body text and headings | `--gx-font` starts with Inter, `--gx-display` with Inter Tight. [Local fonts](../../apps/web/public/fonts/README.md)                                       |
| Workspace sizes        | `--gx-ui-size` and `--gx-code-size` take interface and code settings into account                                                                          |
| Rounding               | In web, `--gx-radius` is 14px. The shared `--radius-gx-sm/md/lg/pill` set 0.625rem, 0.875rem, 1.75rem and 9999px                                           |
| Layout                 | `--spacing-gx-page-max` is 96rem, `--spacing-gx-section-gap` is 5rem. These are page and section sizes                                                     |
| Motion                 | `--gx-ease` and `--gx-spring` define the curves. Check [motion.css](../../apps/web/src/fsd/shared/styles/motion.css) and the system reduced motion setting |

## Example of using a role

```css
.panel {
  background: var(--gx-surface);
  color: var(--gx-text);
  border: 1px solid var(--gx-border);
  border-radius: var(--gx-radius);
}
```

Before renaming, find the definitions, `var()`, Tailwind classes and `--ws-*` aliases. For example, `--ws-panel` references `--gx-surface-2`. Check the real backgrounds and focus in both themes. The focus-visible and reduced motion rules of the shared package are limited to descendants of `[data-gx-ui-root]`. Check elements outside this area separately.
