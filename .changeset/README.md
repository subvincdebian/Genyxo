# Package releases

Run `pnpm changeset` from the workspace root for a releasable change. Select affected packages, choose a semver bump and describe the user-visible impact. Document migration steps for breaking changes. Commit the generated Markdown alongside the implementation.

Review [configuration](config.json) and the [release workflow](../.github/workflows/release.yml). Pushes to master or main and manual dispatch can trigger the workflow. Check the actual branch and package versions before release.

- SDK and CLI publication depends on npm credentials. Without `NPM_TOKEN` the workflow skips the npm publication step.
- Packaging the VS Code extension produces a VSIX artifact. Marketplace publication requires the release conditions and `VSCE_PAT`. Confirm publication separately from artifact creation.

Use [local checks](../CONTRIBUTING.md) during development. Publishing and container deployment are separate operations.
