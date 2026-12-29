import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { register, type VSCodeLike, type WebviewViewLike } from './extension.js';
import type { SessionState } from './session.js';

function host(fetchImpl: typeof globalThis.fetch, settings: Record<string, string> = { baseUrl: 'https://gateway.local', model: 'chosen-model' }) {
  const commands = new Map<string, () => unknown>();
  const states: SessionState[] = [];
  const executed: string[] = [];
  let open: ((view: WebviewViewLike) => void) | undefined;
  let send: (message: unknown) => void = () => undefined;
  const nothing = { dispose: () => undefined };
  const vscode: VSCodeLike = {
    commands: {
      registerCommand: (id, run) => (commands.set(id, run), nothing),
      executeCommand: async (id) => void executed.push(id),
    },
    window: {
      activeTextEditor: { selection: 0, document: { getText: () => 'API_KEY=supersecret' } },
      showInputBox: async () => 'Explain',
      showInformationMessage: async () => undefined,
      registerWebviewViewProvider: (_id, provider) => {
        open = (view) => provider.resolveWebviewView(view);
        return nothing;
      },
    },
    workspace: { getConfiguration: () => ({ get: (key, fallback) => settings[key] ?? fallback }) },
  };
  register(vscode, { secrets: { get: async () => 'gx_test', store: async () => undefined }, subscriptions: [] }, fetchImpl);
  const webview: WebviewViewLike['webview'] = {
    options: {},
    html: '',
    cspSource: 'vscode-webview://test',
    postMessage: async (message) => {
      states.push((message as { state: SessionState }).state);
      return true;
    },
    onDidReceiveMessage: (listener) => ((send = listener), nothing),
  };
  open?.({ webview, onDidDispose: () => nothing });
  return { run: (id: string) => commands.get(id)?.(), send: (message: unknown) => send(message), states, executed, webview };
}

function answer(...frames: string[]): Response {
  return new Response(frames.map((frame) => `data: ${frame}\n\n`).join(''), { status: 200 });
}

describe('genyxo-vscode', () => {
  it('answers about the selection in the sidebar with the chosen model and no secrets', async () => {
    const bodies: string[] = [];
    const urls: string[] = [];
    const app = host(async (input, init) => {
      urls.push(String(input));
      bodies.push(String(init?.body));
      return answer('{"delta":{"text":"Fine"}}', '[DONE]');
    });
    await app.run('genyxo.askSelection');
    await app.run('genyxo.askSelection');
    const last = app.states.at(-1);
    assert.equal(urls[0], 'https://gateway.local/v1/messages');
    assert.match(bodies[0] ?? '', /chosen-model/);
    assert.doesNotMatch(bodies[0] ?? '', /supersecret/);
    assert.equal(last?.running, false);
    assert.deepEqual(last?.entries.map((entry) => entry.answer), ['Fine', 'Fine']);
    assert.ok(app.executed.includes('genyxo.sidebar.focus'));
    assert.match(app.webview.html, /script-src 'nonce-/);
  });

  it('stops an answer from the sidebar', async () => {
    const app = host(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start: (c) => c.enqueue(new TextEncoder().encode('data: {"delta":{"text":"Part"}}\n\n')),
          }),
        ),
    );
    app.send({ type: 'ask', text: 'Hi' });
    while (!app.states.at(-1)?.entries[0]?.answer) await new Promise((resolve) => setTimeout(resolve, 5));
    app.send({ type: 'stop' });
    while (app.states.at(-1)?.running) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(app.states.at(-1)?.entries, [{ question: 'Hi', answer: 'Part', note: 'Stopped.' }]);
  });

  it('says what to set when there is no address', async () => {
    const app = host(async () => assert.fail('nothing should be sent'), {});
    await app.run('genyxo.askSelection');
    assert.match(app.states.at(-1)?.entries[0]?.note ?? '', /genyxo\.baseUrl/);
  });
});
