#!/usr/bin/env node
/**
 * Checks the room server's package as npm gives it to others. Packs it, installs the packed file in an empty project,
 * and lets Ana and Ben work in a room on the installed server, with a restart of the server in between.
 *
 *   npm run build:rooms-server && node scripts/check-rooms-packages.mjs
 *
 * CI runs it on every pull request (job `rooms-packages`). The dependencies come from the npm registry.
 *
 *   node scripts/check-rooms-packages.mjs --image <image>
 *
 * does the same with the server in a container image that has been built from the packed file. The rooms are in a volume
 * at `/data`, and the server is started again in a new container, so the check fails if the image keeps the rooms
 * anywhere else (key design decision 165).
 *
 * Ana and Ben use the room client of the checkout. `server/typescript-hooks.mjs` lets Node load it from the source.
 */
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import module from 'node:module';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGE = path.join(ROOT, 'packages/rooms-server');
/** Longest wait for something to happen, in milliseconds. A CI runner is several times slower than a laptop. */
const PATIENCE_MS = 60_000;

const run = promisify(execFile);
const started = Date.now();
const say = (text) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${text}`);

function check(condition, what) {
  if (!condition) throw new Error(`Not as expected: ${what}`);
}

/** Waits until `test` returns true, and says so. */
async function until(what, test) {
  const since = Date.now();
  while (!(await test())) {
    if (Date.now() - since > PATIENCE_MS) throw new Error(`Still not so after ${PATIENCE_MS / 1000} s: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  say(what);
}

/** Returns a TCP port that no program uses on 127.0.0.1. */
async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  return port;
}

/**
 * Packs the package, and installs the packed file in an empty project in `folder`. Returns how to run the installed
 * program: `command` returns the command line for some words after `rooms-server`, and `listens` is what the server
 * says at the end of its first line.
 */
async function installedPackage(folder, port) {
  check(existsSync(path.join(PACKAGE, 'dist/rooms-server.js')), 'the server is built (npm run build:rooms-server)');
  const { stdout } = await run('npm', ['pack', '--json', '--pack-destination', folder], { cwd: PACKAGE });
  const [{ filename, size, unpackedSize, entryCount }] = JSON.parse(stdout);
  const kilobytes = (bytes) => `${Math.round(bytes / 1000)} kB`;
  say(`${filename}: ${entryCount} files, ${kilobytes(size)}, unpacked ${kilobytes(unpackedSize)}`);

  const project = path.join(folder, 'project');
  await mkdir(project);
  await writeFile(path.join(project, 'package.json'), '{ "private": true }\n');
  await run('npm', ['install', '--no-audit', '--no-fund', path.join(folder, filename)], { cwd: project });
  say('installed in an empty project');
  // PORT is the one setting that the server gets. So it has to find its own folder for the rooms, data/rooms in the
  // folder where it is started, whatever this computer's shell sets.
  const env = { ...process.env, PORT: String(port) };
  for (const name of ['HOST', 'DATA_DIR', 'NODE_OPTIONS']) delete env[name];
  return {
    command: (args) => ({ file: path.join(project, 'node_modules/.bin/rooms-server'), args, options: { cwd: project, env } }),
    listens: `ws://localhost:${port}, rooms in ${path.join(await realpath(project), 'data/rooms')}`,
    cleanUp: async () => {},
  };
}

/** Returns how to run `rooms-server` in containers of an image, which share a volume for the rooms. See above. */
async function containerImage(image, port) {
  // One name for the volume and for the server's container.
  const name = `rooms-check-${process.pid}`;
  // As a careful host runs it: the server can write to the volume alone, and gets no privilege.
  const container = ['run', '--rm', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--volume', `${name}:/data`];
  const server = ['--name', name, '--publish', `127.0.0.1:${port}:1234`, '--health-interval', '1s'];
  await run('docker', ['volume', 'create', name]);
  say(`${image}: a new volume for the rooms, mounted at /data`);
  return {
    // Without a word, the image starts the server. A command is run by the program's name.
    command: (args) => ({ file: 'docker', args: args.length ? [...container, image, 'rooms-server', ...args] : [...container, ...server, image] }),
    listens: 'ws://localhost:1234, rooms in /data/rooms',
    healthy: async () => (await run('docker', ['inspect', '--format', '{{.State.Health.Status}}', name])).stdout.trim() === 'healthy',
    cleanUp: async () => {
      await run('docker', ['rm', '--force', name]).catch(() => {});
      await run('docker', ['volume', 'rm', name]);
    },
  };
}

/** Runs `rooms-server` with a command, and returns what it wrote. Throws if it does not end with 0. */
async function runCommand(server, ...args) {
  const { file, args: all, options } = server.command(args);
  const { stdout } = await run(file, all, options);
  return stdout.trim();
}

/** The server's process while one runs, so that a check that fails does not leave it behind. */
let running;

/** Starts the server, and returns the first line that it logs once it listens. */
async function start(server) {
  const { file, args, options } = server.command([]);
  const child = spawn(file, args, { ...options, stdio: ['ignore', 'pipe', 'inherit'] });
  running = child;
  let output = '';
  const line = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The server does not listen after ${PATIENCE_MS / 1000} s:\n${output}`)), PATIENCE_MS);
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const listening = /^.*ws:\/\/.*(?=\n)/m.exec(output);
      if (!listening) return;
      clearTimeout(timer);
      resolve(listening[0]);
    });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`The server ended with ${code}:\n${output}`)));
  });
  say(line);
  return line;
}

/** Stops the server as a service manager or Docker does, and checks that it ends by itself. */
async function stop() {
  const child = running;
  child.kill('SIGTERM');
  const [code] = await once(child, 'exit');
  running = undefined;
  check(code === 0, `the server ends with 0 when it is stopped, and not with ${code}`);
  say('the server is stopped');
}

/** Lets Ana and Ben work in a room on the server, and returns the room's id. */
async function workInARoom(server, port, version) {
  if (module.registerHooks) module.registerHooks(await import('../server/typescript-hooks.mjs'));
  else module.register('../server/typescript-hooks.mjs', import.meta.url);
  const { joinRoom } = await import('../src/rooms/client/room-connection.ts');
  const { INTENTS, PROTOCOL, newRoomId } = await import('../src/rooms/protocol.ts');
  const { initOxigraph, OxigraphRdfStore } = await import('@linked.archi/kernel/rdf-engine/rdf-store.js');
  const { ObservableRdfStore } = await import('@linked.archi/kernel/rdf-engine/observable-store.js');
  const { OxigraphElementManager } = await import('@linked.archi/kernel/model-manager/element-manager.js');
  const { DataFactory } = await import('n3');
  await initOxigraph();

  const { namedNode, quad, defaultGraph } = DataFactory;
  const MODEL = 'https://example.org/shop/model';
  const COMPONENT = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';
  const PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
  const room = newRoomId();

  /** Puts a person with a store of their own in the room. Ana creates it with a model, and Ben joins it with none. */
  const person = (userName, intent) => {
    const store = new ObservableRdfStore(new OxigraphRdfStore());
    if (intent === INTENTS.create) {
      const statement = (property, object) => quad(namedNode(MODEL), namedNode(property), namedNode(object), defaultGraph());
      store.addQuads([
        statement('http://www.w3.org/1999/02/22-rdf-syntax-ns#type', 'https://meta.linked.archi/core#Model'),
        statement('https://meta.linked.archi/core#modelConformsToMetamodel', 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4'),
      ]);
    }
    let status = '';
    const connection = joinRoom(store, {
      serverUrl: `ws://localhost:${port}`,
      room,
      intent,
      name: 'Web shop',
      userName,
      onStatus: (next) => (status = next),
      onRefused: ({ code, message }) => say(`${userName} is refused: ${code}, ${message}`),
    });
    const elements = new OxigraphElementManager(store);
    return {
      connection,
      connected: () => status === 'connected',
      add: (label) => elements.createElement(COMPONENT, MODEL, { label }),
      components: () => store.getQuads(null, namedNode(PREF_LABEL), null, null).map((q) => q.object.value).sort().join(', '),
    };
  };
  const seeEachOther = () => [ana, ben].every((p) => p.connection.presence().length === 2);

  const line = await start(server);
  const expected = `[rooms-server] ${version}, protocol ${PROTOCOL}: ${server.listens}`;
  check(line === expected, `the server's first line is\n${expected}`);
  if (server.healthy) await until('the container is healthy', server.healthy);

  const ana = person('Ana', INTENTS.create);
  await until('Ana is in a new room', ana.connected);
  ana.add('Billing');
  await until("Ana's Billing is saved on the server", () => ana.connection.changes === 'saved');
  const ben = person('Ben', INTENTS.join);
  await until('Ben has joined, and has Billing', () => ben.components() === 'Billing');
  await until('Ana and Ben see each other', seeEachOther);

  await stop();
  await until('Ana and Ben have lost the server', () => !ana.connected() && !ben.connected());
  ben.add('Ledger');
  await start(server);
  await until('Ana has the Ledger that Ben made meanwhile', () => ana.components() === 'Billing, Ledger');
  await until('Ana and Ben see each other again', seeEachOther);

  // The prefix am4: is in the bundled metamodel's documents, so the server finds them where the package has them.
  await until('the saved model has both components, written with the prefixes of its metamodel', async () => {
    const answer = await fetch(`http://localhost:${port}/rooms/${room}.trig`);
    return answer.ok && ((await answer.text()).match(/ a am4:ApplicationComponent/g) ?? []).length === 2;
  });
  ana.connection.leave();
  ben.connection.leave();
  await stop();
  return room;
}

const { values } = parseArgs({ options: { image: { type: 'string' } } });
const folder = await mkdtemp(path.join(os.tmpdir(), 'rooms-packages-'));
let server;
let failed = false;
try {
  const port = await freePort();
  server = values.image ? await containerImage(values.image, port) : await installedPackage(folder, port);
  const { version } = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8'));
  const printed = await runCommand(server, '--version');
  check(printed === version, `rooms-server --version prints ${version}, and not ${printed}`);
  const room = await workInARoom(server, port, version);
  const compacted = await runCommand(server, 'compact', room);
  check(compacted.includes(`Room ${room} ("Web shop") is compacted.`), `compact says that it compacted the room:\n${compacted}`);
  say(`rooms-server compact ${room}: done`);
  say(values.image ? 'The image is as it should be.' : 'The package is as it should be.');
} catch (err) {
  failed = true;
  console.error(err instanceof Error ? err.message : err);
} finally {
  running?.kill('SIGKILL');
  await server?.cleanUp();
  await rm(folder, { recursive: true, force: true });
}
// The room client's connections keep Node running when a check fails before they are closed.
process.exit(failed ? 1 : 0);
