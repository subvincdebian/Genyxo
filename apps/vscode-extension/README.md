# Genyxo AI for VS Code

Streaming AI assistant and inline code actions powered by the Genyxo `/v1/messages` AI Gateway.

## Commands

- **Genyxo: Set API Key** (`genyxo.setApiKey`) — Store your Genyxo API key securely in VS Code SecretStorage.
- **Genyxo: Ask About Selection** (`genyxo.askSelection`) — Stream AI responses for the active editor selection.

## Data boundary and verification

The [command handler](src/extension.ts) passes selected text through [secret scrubbing](src/scrub.ts) before transmission. Review the selection first. A filter can miss confidential content. Use synthetic input for tests.

From the workspace root, run `pnpm --filter genyxo-vscode check`. See [release notes for maintainers](../../.changeset/README.md) for VSIX packaging and publication.
