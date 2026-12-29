import { buildWebviewCSP, createNonce } from './csp.js';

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
  <style nonce="${nonce}">
    body { display: flex; flex-direction: column; height: 100vh; margin: 0; padding: 0 12px; box-sizing: border-box; color: var(--vscode-foreground); font: var(--vscode-font-size) var(--vscode-font-family); }
    #log { flex: 1; overflow-y: auto; padding: 12px 0; }
    #log:empty::before { content: 'Ask a question, or select code and choose Ask Genyxo.'; color: var(--vscode-descriptionForeground); }
    .question { font-weight: 600; margin: 0 0 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .answer { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
    .note { margin: 6px 0 0; color: var(--vscode-descriptionForeground); }
    article { padding-bottom: 16px; }
    form { display: flex; flex-direction: column; gap: 8px; padding: 8px 0 12px; }
    textarea { resize: vertical; min-height: 64px; padding: 6px 8px; box-sizing: border-box; width: 100%; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 4px; }
    button { padding: 6px 12px; font: inherit; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 4px; cursor: pointer; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    :focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
  </style>
</head>
<body>
  <main id="log" aria-live="polite"></main>
  <form id="form">
    <textarea id="prompt" aria-label="Question" placeholder="Ask Genyxo"></textarea>
    <button id="action" type="submit">Send</button>
  </form>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const log = document.getElementById('log');
    const field = document.getElementById('prompt');
    const action = document.getElementById('action');
    let running = false;
    const line = (name, text) => {
      const node = document.createElement('p');
      node.className = name;
      node.textContent = text;
      return node;
    };
    window.addEventListener('message', (event) => {
      if (event.data?.type !== 'state') return;
      running = event.data.state.running;
      action.textContent = running ? 'Stop' : 'Send';
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      log.replaceChildren(...event.data.state.entries.map((entry) => {
        const item = document.createElement('article');
        item.append(line('question', entry.question), line('answer', entry.answer));
        if (entry.note) item.append(line('note', entry.note));
        return item;
      }));
      if (atEnd) log.scrollTop = log.scrollHeight;
    });
    document.getElementById('form').addEventListener('submit', (event) => {
      event.preventDefault();
      if (running) return vscode.postMessage({ type: 'stop' });
      const text = field.value.trim();
      if (!text) return;
      field.value = '';
      vscode.postMessage({ type: 'ask', text });
    });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || running) return;
      event.preventDefault();
      document.getElementById('form').requestSubmit();
    });
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
