# ADR 0001 · Workspace management

Status: retrospective record based on the implementation. [Decision register](README.md)

## Context

Shared libraries are used by several applications. Installation must resolve internal dependencies the same way for development and CI.

## Decision

[pnpm workspace](../../pnpm-workspace.yaml) and [Turbo](../../turbo.json) coordinate the packages. The pnpm version is pinned in the [manifest](../../package.json).

## Consequences

An isolated npm install inside an application does not reproduce the workspace links. Changing a manifest requires checking the root lockfile. The leftover package-lock in workers does not define the monorepo install procedure.

## Check and review

Match Node and pnpm with CI, run a frozen install and `pnpm run check:repository`. When splitting out a service, revisit the install boundaries and the Docker context.
