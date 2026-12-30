# ADR 0003 · Themes and components

Status: retrospective record based on the implementation. [Decision register](README.md)

## Context

The brand palette is stable, but surfaces and text change with the theme and user settings.

## Decision

[Shared tokens](../../packages/ui/src/tokens.css) define the Tailwind values and references to the [web variables](../../apps/web/src/fsd/shared/styles/theme.css). The route controls local geometry.

## Consequences

A literal colour in a component can survive a theme switch. Changing a shared token affects several surfaces.

## Check and review

Check computed styles in both themes, saved settings and focus. Before moving the theme to another client, compare role semantics and support for user settings.
