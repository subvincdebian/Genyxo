import { Genyxo } from '@genyxo/sdk';
import { buildWebviewCSP, createNonce } from './csp.js';
import { scrubSecrets } from './scrub.js';

export interface SecretStorageLike {
  get(key: string): Promise<string | undefined>;
  store(key: string, value: string): Promise<void>;
}

export interface ExtensionContextLike {
  secrets: SecretStorageLike;
  subscriptions: Array<{ dispose(): void }>;
}

export const API_KEY_SECRET_ID = 'genyxo.apiKey';

/**
 * Renders the hardened sidebar HTML with strict per-render CSP nonce.
 */
export function renderSidebarHtml(cspSource: string): string {
  const nonce = createNonce();
  const csp = buildWebviewCSP(cspSource, nonce);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Genyxo AI</title>
</head>
<body>
  <div id="app">Genyxo AI Ready</div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'delta') {
        const el = document.getElementById('app');
        if (el) el.textContent += String(event.data.text ?? '');
      }
    });
  </script>
</body>
</html>`;
}

/**
 * Streams a scrubbed code selection to Genyxo /v1/messages using the API key
 * stored in VS Code SecretStorage.
 */
export async function streamSelectionPrompt(opts: {
  secrets: SecretStorageLike;
  baseURL?: string;
  model?: string;
  selection: string;
  instruction: string;
  onDelta: (text: string) => void;
  fetch?: typeof globalThis.fetch;
}): Promise<{ redactions: number }> {
  const apiKey = await opts.secrets.get(API_KEY_SECRET_ID);
  if (!apiKey) {
    throw new Error('Genyxo API key not configured. Run "Genyxo: Set API Key" first.');
  }

  const scrubbed = scrubSecrets(opts.selection);
  const client = new Genyxo({
    apiKey,
    ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });

  for await (const chunk of client.messages.stream({
    model: opts.model ?? 'gpt-4o-mini',
    messages: [
      {
        role: 'user',
        content: `${opts.instruction}\n\n\`\`\`\n${scrubbed.text}\n\`\`\``,
      },
    ],
  })) {
    if (chunk.delta) opts.onDelta(chunk.delta);
  }

  return { redactions: scrubbed.redactions };
}

/**
 * VS Code extension entry point. Uses dynamic import of 'vscode' so unit tests
 * run cleanly in standard Node.js without an Electron host.
 */
export async function activate(context: ExtensionContextLike): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vscode = (await import('vscode' as string)) as any;

  context.subscriptions.push(
    vscode.commands.registerCommand('genyxo.setApiKey', async () => {
      const key = await vscode.window.showInputBox({
        prompt: 'Enter your Genyxo API Key (stored in VS Code SecretStorage)',
        password: true,
        ignoreFocusOut: true,
      });
      if (key) {
        await context.secrets.store(API_KEY_SECRET_ID, key.trim());
        vscode.window.showInformationMessage('Genyxo API key saved securely.');
      }
    }),
    vscode.commands.registerCommand('genyxo.askSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      const selection = editor ? editor.document.getText(editor.selection) : '';
      const instruction = await vscode.window.showInputBox({
        prompt: 'Ask Genyxo about the selected code',
      });
      if (!instruction) return;

      const output = vscode.window.createOutputChannel('Genyxo AI');
      output.show(true);
      try {
        const { redactions } = await streamSelectionPrompt({
          secrets: context.secrets,
          selection,
          instruction,
          onDelta: (delta) => output.append(delta),
        });
        output.appendLine(`\n\n[Genyxo] Done (${redactions} secrets scrubbed).`);
      } catch (err) {
        vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      }
    }),
  );
}

export function deactivate(): void {
  // No-op: all disposables are managed via context.subscriptions
}
