#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Genyxo } from '@genyxo/sdk';
import { loadCredentials, removeCredentials, saveCredentials } from './config.js';
import { readSecret } from './secret.js';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  readStdin?: () => Promise<string>;
  readSecret?: (prompt: string) => Promise<string>;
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
  readSecret,
};

const HELP = [
  'Usage: genyxo <command> [options]',
  '',
  'Commands:',
  '  login [--base-url <url>]                   Save the API address and key (asks for the key without showing it)',
  '  logout                                     Delete the saved key and address',
  '  ask <prompt> [--model <id>] [--no-stream]  Send a prompt (supports stdin pipe)',
  '  models                                     List the models your gateway offers',
  '  status                                     Check the gateway and its response time',
  '',
  'Options:',
  '  --base-url <url>  Use this API address for one command',
  '  --version, -v     Show the version',
  '  --help, -h        Show this help',
  '',
  'Environment: GENYXO_API_KEY, GENYXO_BASE_URL',
  '',
].join('\n');

const NO_ADDRESS =
  'No API address. Run `genyxo login --base-url <url>`, pass --base-url or set GENYXO_BASE_URL.\n';
const NO_KEY = 'Not signed in. Run `genyxo login` or set GENYXO_API_KEY.\n';
const VALUE_FLAGS = new Set(['--model', '--base-url', '--api-key']);

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

function positionalArgs(args: string[]): string[] {
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (VALUE_FLAGS.has(arg)) i++;
    else if (!arg.startsWith('--')) positional.push(arg);
  }
  return positional;
}

async function readVersion(): Promise<string> {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return manifest.version;
}

async function login(args: string[], io: CliIO): Promise<number> {
  const previous = await loadCredentials();
  const baseURL = parseFlag(args, '--base-url') ?? process.env['GENYXO_BASE_URL'] ?? previous?.baseURL;
  if (!baseURL) {
    io.stderr('Pass --base-url <url> with the address of your Genyxo API.\n');
    return 1;
  }
  const flagKey = parseFlag(args, '--api-key');
  if (flagKey) {
    io.stderr('Note: a key passed as an argument stays in the terminal history. Run `genyxo login` without it next time.\n');
  }
  const apiKey = (
    flagKey ??
    process.env['GENYXO_API_KEY'] ??
    ((await io.readStdin?.()) || (await io.readSecret?.('API key: ')) || '')
  ).trim();
  if (!apiKey) {
    io.stderr('No API key was entered.\n');
    return 1;
  }
  const client = new Genyxo({ apiKey, baseURL });
  await saveCredentials({ apiKey, baseURL: client.baseURL });
  io.stdout('Key saved. Only your user account can read it.\n');
  return 0;
}

async function run(argv: string[], io: CliIO, fetchImpl: typeof globalThis.fetch): Promise<number> {
  const [cmd, ...rest] = argv;

  if (!cmd || cmd === '--help' || cmd === '-h') {
    io.stdout(HELP);
    return 0;
  }
  if (cmd === '--version' || cmd === '-v') {
    io.stdout(`${await readVersion()}\n`);
    return 0;
  }
  if (cmd === 'login') return login(rest, io);
  if (cmd === 'logout') {
    await removeCredentials();
    io.stdout('Signed out. The saved key was deleted.\n');
    return 0;
  }
  if (cmd !== 'status' && cmd !== 'ask' && cmd !== 'models') {
    io.stderr(`Unknown command: ${cmd}. Run \`genyxo --help\`.\n`);
    return 1;
  }

  const stored = await loadCredentials();
  const baseURL = parseFlag(rest, '--base-url') ?? process.env['GENYXO_BASE_URL'] ?? stored?.baseURL;
  if (!baseURL) {
    io.stderr(NO_ADDRESS);
    return 1;
  }

  if (cmd === 'status') {
    const start = Date.now();
    const res = await fetchImpl(`${baseURL.replace(/\/+$/, '')}/healthz`, { signal: AbortSignal.timeout(10_000) });
    const ms = Date.now() - start;
    if (!res.ok) {
      io.stderr(`Gateway unhealthy: HTTP ${res.status} (${ms} ms)\n`);
      return 1;
    }
    io.stdout(`Gateway OK (${ms} ms): ${baseURL}\n`);
    return 0;
  }

  const apiKey = process.env['GENYXO_API_KEY'] ?? stored?.apiKey;
  if (!apiKey) {
    io.stderr(NO_KEY);
    return 1;
  }
  const client = new Genyxo({ apiKey, baseURL, fetch: fetchImpl });

  if (cmd === 'models') {
    const models = await client.models.list();
    if (models.length === 0) {
      io.stderr('The gateway does not publish a model list. Pass a model id with `ask --model <id>`.\n');
      return 0;
    }
    io.stdout(models.map((model) => `${model.id}\n`).join(''));
    return 0;
  }

  const model = parseFlag(rest, '--model') ?? 'gpt-4o-mini';
  const stdinText = io.readStdin ? await io.readStdin() : '';
  const prompt = [stdinText, positionalArgs(rest).join(' ')].filter(Boolean).join('\n\n').trim();
  if (!prompt) {
    io.stderr('Write a prompt or pipe text into the command.\n');
    return 1;
  }

  const params = { model, messages: [{ role: 'user' as const, content: prompt }] };
  if (rest.includes('--no-stream')) {
    const msg = await client.messages.create(params);
    io.stdout((msg.content[0]?.text ?? '') + '\n');
    return 0;
  }

  let wrote = false;
  try {
    for await (const chunk of client.messages.stream(params)) {
      if (!chunk.delta) continue;
      wrote = true;
      io.stdout(chunk.delta);
    }
  } finally {
    if (wrote) io.stdout('\n');
  }
  return 0;
}

export async function runCli(
  argv: string[],
  io: CliIO = defaultIO,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<number> {
  try {
    return await run(argv, io, fetchImpl);
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

export function isEntryPoint(script: string | undefined, moduleUrl: string): boolean {
  if (!script) return false;
  try {
    return realpathSync(script) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
