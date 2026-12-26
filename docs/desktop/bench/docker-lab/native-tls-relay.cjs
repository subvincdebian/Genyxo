// End-to-end TLS bytes only. For the named synthetic Docker lab on this Windows host.
// Does not terminate TLS or use a project env file, provider, or host-wide bind.
'use strict';
const assert = require('node:assert/strict');
const net = require('node:net');
const { execFileSync, spawn } = require('node:child_process');

const project = process.argv[2];
const PORT = 38443;
const docker = 'docker.exe';
const context = ['--context', 'desktop-linux'];
function inspect(args, useContext = true) {
  try {
    return execFileSync(docker, [...(useContext ? context : []), ...args], {
      encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16_384,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new Error('Could not verify the local disposable Docker lab');
  }
}
function verify() {
  assert.equal(process.platform, 'win32');
  assert.equal(process.argv.length, 3, 'Pass the dedicated Compose lab name only');
  assert.match(project ?? '', /^genyxo-desktop-lab-[a-z0-9-]{4,32}$/);
  assert.equal(inspect(['context', 'inspect', 'desktop-linux', '--format', '{{.Endpoints.docker.Host}}'], false),
    'npipe:////./pipe/dockerDesktopLinuxEngine');
  const name = project + '-native-sidecar';
  const network = project + '_isolated';
  assert.equal(inspect(['network', 'inspect', network, '--format', '{{.Internal}}']), 'true');
  assert.equal(inspect(['container', 'inspect', name, '--format', '{{.State.Running}}']), 'true');
  assert.equal(inspect(['container', 'inspect', name, '--format', '{{index .Config.Labels "org.genyxo.role"}}']),
    'disposable-native-desktop-lab');
  const memberships = JSON.parse(inspect(['container', 'inspect', name, '--format', '{{json .NetworkSettings.Networks}}']));
  assert.deepEqual(Object.keys(memberships), [network]);
  const ports = JSON.parse(inspect(['container', 'inspect', name, '--format', '{{json .NetworkSettings.Ports}}']));
  assert.ok(Object.values(ports ?? {}).every(p => p === null || (Array.isArray(p) && p.length === 0)),
    'The sidecar must have no published ports and only use its internal network');
  const id = inspect(['container', 'inspect', name, '--format', '{{.Id}}']);
  assert.match(id, /^[a-f0-9]{64}$/);
  return id;
}

const remote = 'const n=require("node:net");const s=n.connect({host:"127.0.0.1",port:38443});' +
  's.on("error",()=>{process.exitCode=1;process.stdin.pause();s.destroy();});' +
  'process.stdout.on("error",()=>{process.stdin.pause();s.destroy();});' +
  'process.stdin.on("error",()=>s.destroy());process.stdin.pipe(s);s.pipe(process.stdout);';
const clients = new Set();
try {
  const id = verify();
  const server = net.createServer({ pauseOnConnect: true }, client => {
    if (client.remoteAddress !== '127.0.0.1' || clients.size >= 12) { client.destroy(); return; }
    clients.add(client);
    let child;
    let ended = false;
    const close = () => {
      if (ended) return;
      ended = true;
      clients.delete(client);
      client.destroy();
      if (child && child.exitCode === null && child.signalCode === null) child.kill();
    };
    client.setTimeout(20_000, close);
    client.once('close', close);
    client.once('error', close);
    try {
      child = spawn(docker, [...context, 'exec', '-i', id, 'node', '-e', remote], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
      });
      child.once('error', close);
      child.stdin.once('error', close);
      child.stdout.once('error', close);
      child.stdout.pipe(client);
      client.pipe(child.stdin);
      client.resume();
    } catch {
      close();
    }
  });
  server.maxConnections = 12;
  server.once('error', err => {
    process.stderr.write('Could not bind verified localhost LAB relay: ' + (err.code ?? 'socket error') + '\n');
    process.exitCode = 1;
  });
  server.listen({ host: '127.0.0.1', port: PORT, exclusive: true }, () => {
    process.stdout.write('LAB TLS relay ready on 127.0.0.1:' + PORT + '\n');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const client of clients) client.destroy();
      server.close();
    });
  }
} catch {
  process.stderr.write('LAB TLS relay refused the unverified environment; no listener created\n');
  process.exitCode = 1;
}
