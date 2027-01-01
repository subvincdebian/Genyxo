# CSS and FSD boundaries

[Web](../README.md) · [Design system](../../../docs/design/README.md) · [Tokens](../../../docs/design/tokens.md)

## Cascade

The initial document sets its route class before paint through a nonce-bearing script injected by `useServerInsertedHTML`. Client navigation uses the layout effect in `RouteScopeMarker` to manage those classes. Keep executable scripts out of the route's client-rendered markup. The root layout sets the device tier once and only the home page uses it.

The [root layout](../app/layout.tsx) imports tailwind.css, theme.css, fonts.css, avatar.css and appearance.css. Check the actual import order when changing the cascade. [Tailwind](../src/fsd/shared/styles/tailwind.css) connects theme and utilities with the `gx` prefix without Preflight, then `@genyxo/ui/tokens.css`. An example utility is `gx:flex`.

For a local rule, use a CSS Module next to the component. For a shared route stylesheet, check the [PostCSS scope](../scripts/postcss-route-scope.cjs), the corresponding layout and the container selector. Do not move route stylesheets to root without checking transitions between pages. In existing stylesheets, keep the cascade order, units, media queries and keyframes names. The `genyxo-` prefix prevents legacy animations from colliding with Tailwind.

## Imports

`@/` leads to `src/fsd/`. The dependency direction is app → pages → widgets → features → entities → shared. The [architecture check](../scripts/check-architecture.mjs) forbids upward and cross-slice imports within one layer, with exceptions for app and shared. App Router entry points cannot be imported from src.

From the repository root, run `pnpm run web:check`. The linter checks code imports. CSS, asset availability, the slice's public API and actual theme behaviour require separate review. After changing CSS, check direct load, client-side transition and back navigation.
