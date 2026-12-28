#!/usr/bin/env node
/**
 * Builds the package `@linked.archi/rooms-client` into `dist/rooms-client/`: `npm run build:rooms-client`.
 *
 * The TypeScript compiler writes the modules of the room client with their types, as
 * `packages/rooms-client/tsconfig.json` tells it to. This script puts the manifest beside them, with la-gram's version,
 * and the README, the licence and the notice (key design decision 166).
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withLaGramVersion } from './la-gram-version.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGE = path.join(ROOT, 'packages/rooms-client');
const OUTPUT = path.join(ROOT, 'dist/rooms-client');

// A module that is gone from the source must not stay in the package.
rmSync(OUTPUT, { recursive: true, force: true });

const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const { status } = spawnSync(process.execPath, [compiler, '--project', PACKAGE], { stdio: 'inherit' });
if (status !== 0) process.exit(status ?? 1);

writeFileSync(path.join(OUTPUT, 'package.json'), withLaGramVersion(readFileSync(path.join(PACKAGE, 'package.json'))));
copyFileSync(path.join(PACKAGE, 'README.md'), path.join(OUTPUT, 'README.md'));
for (const file of ['LICENSE', 'NOTICE']) copyFileSync(path.join(ROOT, file), path.join(OUTPUT, file));
console.log('The room client is in dist/rooms-client.');
