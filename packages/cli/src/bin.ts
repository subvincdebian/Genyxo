#!/usr/bin/env node
import { Genyxo } from '@genyxo/sdk';
import { loadCredentials, saveCredentials } from './config.js';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  readStdin?: () => Promise<string>;
}

const defaultIO: CliIO = {
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
  readStdin: async () => {
    if (process.stdin.isTTY) return '';
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return Buffer.concat(chunks).toString('utf8').trim();
  },
};

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

export async function runCli(
  argv: string[],
  io: CliIO = defaultIO,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<number> {
  const [cmd, ...rest] = argv;

  if (!cmd || cmd === '--help' || cmd === '-h') {
    io.stdout(
      [
        'Usage: genyxo <command> [options]',
        '',
        'Commands:',
        '  login --api-key <key> [--base-url <url>]   Save API credentials (0600)',
        '  ask <prompt> [--model <id>] [--no-stream]  Send prompt (supports stdin pipe)',
        '  status [--base-url <url>]                  Check gateway /healthz latency',
        '',
      ].join('\n'),
    );
    return 0;
  }

  if (cmd === 'login') {
    const apiKey = parseFlag(rest, '--api-key') ?? process.env['GENYXO_API_KEY'];
    const baseURL = parseFlag(rest, '--base-url');
    if (!apiKey) {
      io.stderr('Error: pass --api-key <key> or set GENYXO_API_KEY\n');
      return 1;
    }
    await saveCredentials({ apiKey, ...(baseURL ? { baseURL } : {}) });
    io.stdout('Credentials saved securely (mode 0600).\n');
    return 0;
  }

  const stored = await loadCredentials();
  const baseURL =
    parseFlag(rest, '--base-url') ??
    process.env['GENYXO_BASE_URL'] ??
    stored?.baseURL ??
    'https://api.genyxo.com';

  if (cmd === 'status') {
    const start = Date.now();
    try {
      const res = await fetchImpl(`${baseURL.replace(/\/+$/, '')}/healthz`);
      const ms = Date.now() - start;
      if (!res.ok) {
        io.stderr(`Gateway unhealthy: HTTP ${res.status} (${ms}ms)\n`);
        return 1;
      }
      io.stdout(`Gateway OK (${ms}ms) — ${baseURL}\n`);
      return 0;
    } catch (err) {
      io.stderr(`Gateway unreachable: ${err instanceof Error ? err.message : String(err)}\n`);
      return 1;
    }
  }

  if (cmd === 'ask') {
    const apiKey = process.env['GENYXO_API_KEY'] ?? stored?.apiKey;
    if (!apiKey) {
      io.stderr('Not authenticated. Run `genyxo login --api-key <key>` or set GENYXO_API_KEY.\n');
      return 1;
    }
    const model = parseFlag(rest, '--model') ?? 'gpt-4o-mini';
    const noStream = rest.includes('--no-stream');

    const positional: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]!;
      if (arg === '--model' || arg === '--base-url') {
        i++;
      } else if (!arg.startsWith('--')) {
        positional.push(arg);
      }
    }

    const stdinText = io.readStdin ? await io.readStdin() : '';
    const prompt = [stdinText, positional.join(' ')].filter(Boolean).join('\n\n').trim();
    if (!prompt) {
      io.stderr('Error: provide a prompt or pipe stdin.\n');
      return 1;
    }

    const client = new Genyxo({ apiKey, baseURL, fetch: fetchImpl });
    if (noStream) {
      const msg = await client.messages.create({
        model,
        messages: [{ role: 'user', content: prompt }],
      });
      io.stdout((msg.content[0]?.text ?? '') + '\n');
      return 0;
    }

    for await (const chunk of client.messages.stream({
      model,
      messages: [{ role: 'user', content: prompt }],
    })) {
      if (chunk.delta) io.stdout(chunk.delta);
    }
    io.stdout('\n');
    return 0;
  }

  io.stderr(`Unknown command: ${cmd}\n`);
  return 1;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('bin.js')) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
