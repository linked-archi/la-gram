/**
 * The program `rooms-server`: starts the room server (`server.ts`), or runs one of the commands that work on its data
 * folder (`commands.ts`).
 *
 * webpack builds the package `@linked.archi/rooms-server` from this module. In a checkout of la-gram,
 * `server/collab-server.mjs` runs the same module from the source, so what a developer runs is what is published (key
 * design decision 163).
 *
 * The environment says where the server listens and where it keeps its rooms: `PORT`, `HOST` and `DATA_DIR`. `USAGE` in
 * `commands.ts` describes them.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PROTOCOL } from '../protocol.js';
import { runCommand } from './commands.js';
import { LOG, startRoomServer } from './server.js';

/** Port that la-gram looks for a room server on, unless the address of la-gram's page names another server. */
const DEFAULT_PORT = 1234;

/** The IP addresses that a program on this computer reaches as `localhost` when the server listens on them. */
const REACHED_AS_LOCALHOST = new Set(['127.0.0.1', '::1', '0.0.0.0', '::']);

/** An address that only this computer reaches: one of 127.0.0.0/8, also written as an IPv6 address, or `::1`. */
const ONLY_THIS_COMPUTER = /^(?:(?:::ffff:)?127\.|::1$)/;

/**
 * Returns the value of an environment variable. Returns `undefined` for a variable that is blank, as a Compose file
 * passes one that has no value, so that the server then uses its default.
 */
function setting(name: string): string | undefined {
  const value = process.env[name];
  return value?.trim() ? value : undefined;
}

/** Returns the port that `PORT` names, or the default port. Throws an error that says why if `PORT` is not a port. */
function portToListenOn(): number {
  const value = setting('PORT');
  if (value === undefined) return DEFAULT_PORT;
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65_535) {
    throw new Error(`PORT is "${value}", so the server does not start. Set PORT to a number from 0 to 65535.`);
  }
  return Number(value);
}

/**
 * Returns the server's version, from the manifest of its package. The manifest is in the folder above the built
 * program's, or in `packages/rooms-server/` when Node runs this module from a checkout.
 */
function version(): string {
  const manifest = ['../package.json', '../../../packages/rooms-server/package.json']
    .map((place) => new URL(place, import.meta.url))
    .find((place) => existsSync(place));
  if (!manifest) return 'unknown version';
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version;
}

/** Returns the WebSocket address at which a program on this computer reaches the server. */
function urlOf({ address, port }: { address: string; port: number }): string {
  if (REACHED_AS_LOCALHOST.has(address)) return `ws://localhost:${port}`;
  return `ws://${address.includes(':') ? `[${address}]` : address}:${port}`;
}

/** Starts the server, and says where it listens and which version it is. */
async function serve(dataDir: string): Promise<void> {
  const server = await startRoomServer({ port: portToListenOn(), address: setting('HOST'), dataDir });
  // The browser tests wait for `ws://` in this line before they connect.
  console.log(`${LOG} ${version()}, protocol ${PROTOCOL}: ${urlOf(server)}, rooms in ${dataDir}`);
  if (!ONLY_THIS_COMPUTER.test(server.address)) {
    console.log(`${LOG} Whoever can reach this port can read and change every room, because the server checks nobody.`);
  }
}

async function main(args: string[]): Promise<void> {
  const dataDir = path.resolve(setting('DATA_DIR') ?? path.join('data', 'rooms'));
  const [command] = args;
  if (command === undefined) {
    await serve(dataDir);
  } else if (command === '--version' || command === '-v') {
    console.log(version());
  } else {
    // The process ends by itself once the command is done, after its output has been written.
    process.exitCode = await runCommand(args, { dataDir });
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  // The data folder is in use by another server or cannot be written, the port is taken, or the rooms of an earlier
  // version cannot be moved into folders. The message says which, so no stack trace is printed.
  console.error(`${LOG} ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
