/**
 * The program `rooms-server`: starts the room server (`server.ts`), or runs one of the commands that work on its data
 * folder (`commands.ts`).
 *
 * webpack builds the package `@linked.archi/rooms-server` from this module. In a checkout of la-gram,
 * `server/collab-server.mjs` runs the same module from the source, so what a developer runs is what is published (key
 * design decision 163).
 *
 * The environment says where the server listens and where it keeps its rooms, `PORT`, `HOST` and `DATA_DIR`, what it
 * takes at most, `MAX_TRIPLES`, `MAX_ROOMS` and `DELETE_AFTER_DAYS`, and who can delete a room, `DELETABLE_BY`. `USAGE`
 * in `commands.ts` describes them.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PROTOCOL } from '../protocol.js';
import { runCommand } from './commands.js';
import { DELETABLE_BY, describeLimits, type DeletableBy, type RoomLimits } from './limits.js';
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
 * Returns the number that an environment variable names, or `undefined` if the variable is not set. Throws an error
 * that says why if the value is not a whole number from 1. The error gives an example of one.
 */
function wholeNumber(name: string, example: number): number | undefined {
  const value = setting(name);
  if (value === undefined) return undefined;
  if (!/^\d{1,9}$/.test(value) || Number(value) === 0) {
    throw new Error(`${name} is "${value}", so the server does not start. Set ${name} to a whole number from 1, such as ${example}.`);
  }
  return Number(value);
}

/**
 * Returns who can delete a room, as `DELETABLE_BY` says, or `undefined` if the variable is not set. Throws an error
 * that says why if the value is none of the words that the variable takes.
 */
function deletableBy(): DeletableBy | undefined {
  const value = setting('DELETABLE_BY');
  if (value === undefined) return undefined;
  const word = DELETABLE_BY.find((each) => each === value);
  if (word === undefined) {
    throw new Error(`DELETABLE_BY is "${value}", so the server does not start. Set DELETABLE_BY to ${DELETABLE_BY.join(' or to ')}.`);
  }
  return word;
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

/** Starts the server, and says where it listens, which version it is and which limits are set. */
async function serve(dataDir: string): Promise<void> {
  const limits: RoomLimits = {
    maxTriples: wholeNumber('MAX_TRIPLES', 20_000),
    maxRooms: wholeNumber('MAX_ROOMS', 1_000),
    deleteAfterDays: wholeNumber('DELETE_AFTER_DAYS', 14),
    deletableBy: deletableBy(),
  };
  const server = await startRoomServer({ port: portToListenOn(), address: setting('HOST'), dataDir, ...limits });
  // The browser tests wait for `ws://` in this line before they connect.
  console.log(`${LOG} ${version()}, protocol ${PROTOCOL}: ${urlOf(server)}, rooms in ${dataDir}`);
  if (!ONLY_THIS_COMPUTER.test(server.address)) {
    console.log(`${LOG} Whoever can reach this port can read and change every room, because the server checks nobody.`);
  }
  const sentences = describeLimits(limits);
  if (sentences.length > 0) console.log(`${LOG} ${sentences.join(' ')}`);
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
