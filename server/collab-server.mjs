#!/usr/bin/env node
/**
 * Starts la-gram's collaboration server from a checkout, or runs one of its commands: `npm run collab`.
 *
 * It runs the program of the package `@linked.archi/rooms-server`, `src/rooms/server/bin.ts`, straight from the source
 * (key design decision 163). `typescript-hooks.mjs` lets Node load the TypeScript of la-gram and of the kernel (key
 * design decision 69), so there is nothing to build. It needs la-gram's development dependencies, a checkout after
 * `npm ci`.
 *
 * Usage:
 *   npm run collab                     # port 1234, rooms in the checkout's data/rooms
 *   PORT=4000 DATA_DIR=/var/la-gram npm run collab
 *   npm run collab -- help             # the commands and the variables
 *
 * Requires Node 22+ (Hocuspocus 4).
 */

import module from 'node:module';
import { fileURLToPath } from 'node:url';

// Before any TypeScript is imported: the hooks that load it.
if (module.registerHooks) module.registerHooks(await import('./typescript-hooks.mjs'));
else module.register('./typescript-hooks.mjs', import.meta.url);

// A checkout keeps its rooms in its own data/rooms, from whichever folder this script is started. The package has no
// such folder, so its default is data/rooms in the current folder.
process.env.DATA_DIR ||= fileURLToPath(new URL('../data/rooms', import.meta.url));

await import('../src/rooms/server/bin.ts');
