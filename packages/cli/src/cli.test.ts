import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { isEntryPoint, runCli, type CliIO } from './bin.js';
import { readSecret, type SecretInput } from './secret.js';

const VARIABLES = ['XDG_CONFIG_HOME', 'GENYXO_API_KEY', 'GENYXO_BASE_URL'];
let home = '';
let saved: Array<string | undefined> = [];

beforeEach(async () => {
  saved = VARIABLES.map((name) => process.env[name]);
  for (const name of VARIABLES) delete process.env[name];
  home = await mkdtemp(join(tmpdir(), 'genyxo-cli-'));
  process.env['XDG_CONFIG_HOME'] = home;
});

afterEach(async () => {
  VARIABLES.forEach((name, index) => {
    if (saved[index] === undefined) delete process.env[name];
    else process.env[name] = saved[index];
  });
  await rm(home, { recursive: true, force: true });
});

function capture(extra: Partial<CliIO> = {}) {
  const seen = { out: '', err: '' };
  const io: CliIO = {
    stdout: (t) => {
      seen.out += t;
    },
    stderr: (t) => {
      seen.err += t;
    },
    ...extra,
  };
  return { seen, io };
}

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

  it('starts through a link to the script and not when it is imported', async (t) => {
    const script = join(home, 'bin.js');
    const link = join(home, 'genyxo');
    await writeFile(script, '');
    try {
      await symlink(script, link);
    } catch {
      t.skip('this system does not allow links');
      return;
    }
    const url = pathToFileURL(script).href;
    assert.equal(isEntryPoint(link, url), true);
    assert.equal(isEntryPoint(join(home, 'missing.js'), url), false);
    assert.equal(isEntryPoint(undefined, url), false);
  });

  it('signs in with a key typed out of sight and signs out', async () => {
    const { seen, io } = capture({ readSecret: async () => ' gx_typed ' });
    assert.equal(await runCli(['login', '--base-url', 'https://gateway.local/'], io), 0);
    assert.doesNotMatch(seen.out + seen.err, /gx_typed/);
    const file = join(home, 'genyxo', 'credentials.json');
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { apiKey: 'gx_typed', baseURL: 'https://gateway.local' });
    assert.equal(await runCli(['logout'], io), 0);
    await assert.rejects(readFile(file));
    assert.equal(await runCli(['ask', 'hi', '--base-url', 'https://gateway.local'], io), 1);
    assert.match(seen.err, /genyxo login/);
  });

  it('asks for an address instead of using an unknown one', async () => {
    const { seen, io } = capture();
    assert.equal(await runCli(['status'], io), 1);
    assert.equal(await runCli(['login'], io), 1);
    assert.match(seen.err, /--base-url/);
  });

  it('prints one short line when the network fails', async () => {
    process.env['GENYXO_API_KEY'] = 'gx_cli_test';
    const { seen, io } = capture();
    const code = await runCli(['ask', 'hi', '--base-url', 'https://gateway.local'], io, async () => {
      throw new TypeError('fetch failed');
    });
    assert.equal(code, 1);
    assert.match(seen.err, /^Error: [^\n]+\n$/);
  });

  it('shows the version and the models', async () => {
    process.env['GENYXO_API_KEY'] = 'gx_cli_test';
    const { seen, io } = capture();
    assert.equal(await runCli(['--version'], io), 0);
    assert.match(seen.out, /^\d+\.\d+\.\d+\n$/);
    seen.out = '';
    await runCli(['models', '--base-url', 'https://gateway.local'], io, async () =>
      Response.json({ data: [{ id: 'one' }, { id: 'two' }] }),
    );
    assert.equal(seen.out, 'one\ntwo\n');
  });

  it('never echoes a typed key', async () => {
    const shown: string[] = [];
    const raw: boolean[] = [];
    const input = Object.assign(new EventEmitter(), {
      isTTY: true,
      setRawMode: (on: boolean) => raw.push(on),
      resume: () => undefined,
      pause: () => undefined,
    }) as unknown as SecretInput & EventEmitter;
    const typed = readSecret('API key: ', input, (text) => shown.push(text));
    input.emit('data', 'gx_sx');
    input.emit('data', '\u007fecret\r');
    assert.equal(await typed, 'gx_secret');
    assert.deepEqual(shown, ['API key: ', '\n']);
    assert.deepEqual(raw, [true, false]);
  });
});
