#!/usr/bin/env node
/**
 * Starts la-gram's collaboration server, `src/rooms/server/server.ts`, which describes the rooms' files and HTTP. Given
 * the name of a command, it runs the command on the data folder instead (`src/rooms/server/commands.ts`).
 *
 * The server and the kernel code it writes rooms with are TypeScript: `typescript-hooks.mjs` lets Node run them from
 * the source (key design decision 69), so the server needs la-gram's development dependencies, a checkout after
 * `npm ci`.
 *
 * Usage:
 *   node server/collab-server.mjs            # port 1234, ./data/rooms
 *   PORT=4000 DATA_DIR=/var/la-gram node server/collab-server.mjs
 *   node server/collab-server.mjs help       # the commands
 *
 * Requires Node 22+ (Hocuspocus 4).
 */

import module from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Before any TypeScript is imported: the hooks that load it.
if (module.registerHooks) module.registerHooks(await import('./typescript-hooks.mjs'));
else module.register('./typescript-hooks.mjs', import.meta.url);

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(here, '..', 'data', 'rooms'));
const [command, ...args] = process.argv.slice(2);

if (command !== undefined) {
  const { runCommand } = await import('../src/rooms/server/commands.ts');
  // The process ends by itself once the command is done, after its output has been written.
  process.exitCode = await runCommand([command, ...args], { dataDir });
} else {
  const { startRoomServer } = await import('../src/rooms/server/server.ts');
  try {
    await startRoomServer({ port: Number(process.env.PORT ?? process.env.HOCUSPOCUS_PORT ?? 1234), dataDir });
  } catch (err) {
    // The data folder is in use by another server, the port is taken, the folder cannot be written, or the rooms of
    // an earlier version cannot be moved into folders. The message says which, without a stack trace.
    console.error(`[la-gram collab] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
