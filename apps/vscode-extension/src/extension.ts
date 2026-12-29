import { renderSidebarHtml } from './sidebar.js';
import { API_KEY_SECRET_ID, ChatSession, DEFAULT_MODEL, type SecretStorageLike } from './session.js';

interface Disposable {
  dispose(): void;
}

export interface ExtensionContextLike {
  secrets: SecretStorageLike;
  subscriptions: Disposable[];
}

export interface WebviewLike {
  options: { enableScripts?: boolean; localResourceRoots?: unknown[] };
  html: string;
  cspSource: string;
  postMessage(message: unknown): PromiseLike<boolean>;
  onDidReceiveMessage(listener: (message: unknown) => void): Disposable;
}

export interface WebviewViewLike {
  webview: WebviewLike;
  onDidDispose(listener: () => void): Disposable;
}

export interface VSCodeLike {
  commands: {
    registerCommand(id: string, run: () => unknown): Disposable;
    executeCommand(id: string, ...args: unknown[]): PromiseLike<unknown>;
  };
  window: {
    activeTextEditor?: { selection: unknown; document: { getText(range: unknown): string } };
    showInputBox(options: { prompt: string; password?: boolean; ignoreFocusOut?: boolean }): PromiseLike<string | undefined>;
    showInformationMessage(message: string): PromiseLike<unknown>;
    registerWebviewViewProvider(id: string, provider: { resolveWebviewView(view: WebviewViewLike): void }): Disposable;
  };
  workspace: {
    getConfiguration(section: string): { get(key: string, fallback: string): string };
  };
}

export const SIDEBAR_ID = 'genyxo.sidebar';

export function register(vscode: VSCodeLike, context: ExtensionContextLike, fetchImpl?: typeof globalThis.fetch): void {
  let view: WebviewViewLike | undefined;
  const session = new ChatSession({
    secrets: context.secrets,
    settings: () => {
      const config = vscode.workspace.getConfiguration('genyxo');
      return { baseURL: config.get('baseUrl', ''), model: config.get('model', DEFAULT_MODEL) };
    },
    onChange: (state) => {
      void view?.webview.postMessage({ type: 'state', state });
      void vscode.commands.executeCommand('setContext', 'genyxo.running', state.running);
    },
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });

  const receive = (message: unknown) => {
    const { type, text } = (message ?? {}) as { type?: unknown; text?: unknown };
    if (type === 'ready') void view?.webview.postMessage({ type: 'state', state: session.state });
    if (type === 'stop') session.stop();
    if (type === 'ask' && typeof text === 'string') void session.ask(text);
  };

  context.subscriptions.push(
    { dispose: () => session.stop() },
    vscode.window.registerWebviewViewProvider(SIDEBAR_ID, {
      resolveWebviewView: (opened) => {
        view = opened;
        opened.webview.options = { enableScripts: true, localResourceRoots: [] };
        opened.webview.onDidReceiveMessage(receive);
        opened.onDidDispose(() => {
          if (view === opened) view = undefined;
        });
        opened.webview.html = renderSidebarHtml(opened.webview.cspSource);
      },
    }),
    vscode.commands.registerCommand('genyxo.setApiKey', async () => {
      const key = await vscode.window.showInputBox({
        prompt: 'Enter your Genyxo API key. It is kept in VS Code secret storage.',
        password: true,
        ignoreFocusOut: true,
      });
      if (!key?.trim()) return;
      await context.secrets.store(API_KEY_SECRET_ID, key.trim());
      void vscode.window.showInformationMessage('Genyxo API key saved.');
    }),
    vscode.commands.registerCommand('genyxo.stop', () => session.stop()),
    vscode.commands.registerCommand('genyxo.askSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      const selection = editor ? editor.document.getText(editor.selection) : '';
      if (session.state.running) {
        await vscode.commands.executeCommand(`${SIDEBAR_ID}.focus`);
        void vscode.window.showInformationMessage('Genyxo is still answering. Stop it or wait for the end.');
        return;
      }
      const instruction = await vscode.window.showInputBox({ prompt: 'Ask Genyxo about the selected code' });
      if (!instruction?.trim()) return;
      await vscode.commands.executeCommand(`${SIDEBAR_ID}.focus`);
      await session.ask(instruction, selection);
    }),
  );
}

export async function activate(context: ExtensionContextLike): Promise<void> {
  const host: { default?: VSCodeLike } & VSCodeLike = await import('vscode' as string);
  register(host.commands ? host : (host.default ?? host), context);
}

export function deactivate(): void {}
