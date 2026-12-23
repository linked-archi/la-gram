#!/usr/bin/env node
/**
 * Starts la-gram's collaboration server, `src/rooms/server/server.ts`, which describes the rooms' files and HTTP.
 *
 * The server and the kernel code it writes rooms with are TypeScript: `typescript-hooks.mjs` lets Node run them from
 * the source (key design decision 69), so the server needs la-gram's development dependencies, a checkout after
 * `npm ci`.
 *
 * Usage:
 *   node server/collab-server.mjs            # port 1234, ./data/rooms
 *   PORT=4000 DATA_DIR=/var/la-gram node server/collab-server.mjs
 *
 * Requires Node 22+ (Hocuspocus 4).
 */

import module from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Before any TypeScript is imported: the hooks that load it.
if (module.registerHooks) module.registerHooks(await import('./typescript-hooks.mjs'));
else module.register('./typescript-hooks.mjs', import.meta.url);
const { startRoomServer } = await import('../src/rooms/server/server.ts');

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  await startRoomServer({
    port: Number(process.env.PORT ?? process.env.HOCUSPOCUS_PORT ?? 1234),
    dataDir: path.resolve(process.env.DATA_DIR ?? path.join(here, '..', 'data', 'rooms')),
  });
} catch (err) {
  // The data folder is in use by another server, the port is taken, or the folder cannot be written. The message
  // says which, without a stack trace.
  console.error(`[la-gram collab] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
