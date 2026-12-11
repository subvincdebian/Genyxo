import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runCli } from './bin.js';

describe('@genyxo/cli', () => {
  it('prints help when invoked without arguments', async () => {
    let out = '';
    const code = await runCli([], {
      stdout: (t) => {
        out += t;
      },
      stderr: () => {},
    });
    assert.equal(code, 0);
    assert.match(out, /Usage: genyxo/);
  });

  it('checks gateway status via /healthz', async () => {
    let out = '';
    const code = await runCli(
      ['status', '--base-url', 'https://gateway.local'],
      {
        stdout: (t) => {
          out += t;
        },
        stderr: () => {},
      },
      async () => new Response('{"status":"ok"}', { status: 200 }),
    );
    assert.equal(code, 0);
    assert.match(out, /Gateway OK/);
  });

  it('streams response for ask command with stdin piping', async () => {
    const prevKey = process.env['GENYXO_API_KEY'];
    process.env['GENYXO_API_KEY'] = 'gx_cli_test';
    let out = '';
    try {
      const code = await runCli(
        ['ask', 'summarize', '--base-url', 'https://gateway.local'],
        {
          stdout: (t) => {
            out += t;
          },
          stderr: () => {},
          readStdin: async () => 'error: ECONNRESET',
        },
        async () => {
          const encoder = new TextEncoder();
          const stream = new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(encoder.encode('data: {"delta":{"text":"Fixed"}}\n\ndata: [DONE]\n\n'));
              c.close();
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        },
      );
      assert.equal(code, 0);
      assert.equal(out.trim(), 'Fixed');
    } finally {
      if (prevKey === undefined) delete process.env['GENYXO_API_KEY'];
      else process.env['GENYXO_API_KEY'] = prevKey;
    }
  });
});
