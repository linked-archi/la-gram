/**
 * Checks what each module in `src/collab` is allowed to import (key design decision 134).
 *
 * - The room client is the binding and the connection. Another editor joins a room with these two modules, so they
 *   may import only the kernel, Yjs, n3 and the Hocuspocus provider. A type imported from the app counts as an
 *   import, because it ties the client to the app as much as a call does.
 * - `room-snapshot.ts` is the module that the collaboration server writes a room's model with. The server loads it
 *   straight from the source, so it may import only the kernel and n3.
 * - `start.ts` connects collaboration to la-gram's window. It is the only module here that may import the app.
 *
 * `room-connection.test.ts` covers the other half of the boundary: it joins a room from Node, where there is no DOM.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { TRIPLES_MAP } from '../rdf-yjs-binding.js';

const DIR = 'src/collab';

/** Modules of the room client. */
const CLIENT = ['rdf-yjs-binding.ts', 'room-connection.ts'];
/** Module that the collaboration server uses to write a room's model. */
const SERVER = ['room-snapshot.ts'];
/** Module that connects collaboration to la-gram's window. */
const APP = ['start.ts'];

const KERNEL = /^@linked\.archi\/kernel\//;
const CLIENT_PACKAGES = [/^yjs$/, /^n3$/, /^@rdfjs\/types$/, /^@hocuspocus\/provider$/, KERNEL];
const SERVER_PACKAGES = [/^n3$/, KERNEL];

/**
 * Returns the module names that a source file imports: static imports, re-exports and dynamic imports.
 * Type-only imports are included. Text inside block comments is ignored.
 */
function importsOf(file: string): string[] {
  const code = readFileSync(`${DIR}/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const names = [
    ...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g),
    ...code.matchAll(/\bimport\s+['"]([^'"]+)['"]/g),
    ...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map((m) => m[1]!);
  return [...new Set(names)].sort();
}

/**
 * Returns the imports of `file` that are not allowed: package imports that match none of `packages`, and relative
 * imports of modules that are not in `siblings`.
 */
function disallowedImports(file: string, packages: RegExp[], siblings: string[]): string[] {
  return importsOf(file).filter((name) => {
    if (name.startsWith('.')) return !siblings.includes(name.replace(/^\.\//, '').replace(/\.js$/, '.ts'));
    return !packages.some((allowed) => allowed.test(name));
  });
}

it('has every module in src/collab listed as room client, server or app', () => {
  // A new module must be added to one of the three lists, so that one of the import rules below applies to it.
  const modules = readdirSync(DIR).filter((name) => name.endsWith('.ts'));
  expect(modules.sort()).toEqual([...CLIENT, ...SERVER, ...APP].sort());
});

it.each(CLIENT)('%s, in the room client, imports only the kernel, Yjs, n3 and the Hocuspocus provider', (file) => {
  expect(importsOf(file).length).toBeGreaterThan(0);
  expect(disallowedImports(file, CLIENT_PACKAGES, CLIENT)).toEqual([]);
});

it.each(SERVER)('%s, which the server loads, imports only the kernel and n3', (file) => {
  expect(importsOf(file).length).toBeGreaterThan(0);
  expect(disallowedImports(file, SERVER_PACKAGES, SERVER)).toEqual([]);
});

it('reports the app imports of start.ts, which proves that the check finds them', () => {
  // start.ts does import the app. If this list were empty, the checks above would pass without checking anything.
  expect(disallowedImports('start.ts', CLIENT_PACKAGES, CLIENT)).toEqual(['../app.js', '../ui/dialogs.js', '../ui/mount-ui.js']);
});

it('uses the same name for the shared map in the server as in the client', () => {
  // The server is plain JavaScript and declares the name again. If the two names differed, the server would
  // save and load every room as empty.
  const server = readFileSync('server/collab-server.mjs', 'utf8');
  expect(/const TRIPLES_MAP = '([^']+)';/.exec(server)?.[1]).toBe(TRIPLES_MAP);
});
