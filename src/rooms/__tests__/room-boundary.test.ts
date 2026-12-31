/**
 * Checks what the modules of rooms are allowed to import, and what la-gram imports from them (key design decisions 134,
 * 138, 144 and 166).
 *
 * - `src/rooms/client/` is the room client: the binding and the connection. Another editor joins a room with these
 *   modules, so they may import only the kernel, Yjs, n3, the Hocuspocus provider and `src/rooms/protocol.ts`. A type
 *   imported from the app counts as an import, because it ties the client to the app as much as a call does.
 * - `src/rooms/server/` is the collaboration server. Node runs it straight from the source, so it may import only
 *   Node's own modules, the kernel, Yjs, n3, the Hocuspocus server and `src/rooms/protocol.ts`.
 * - `src/rooms/protocol.ts` is what the client and the server must agree on. It imports nothing, and neither side
 *   declares its values again. A word that the protocol has, and that the client also uses for something of its
 *   own, is written in one statement of the client, which the check leaves out.
 * - `src/collab/start.ts` connects the client to la-gram's window. It is the only module of collaboration that may
 *   import the app.
 * - The rest of la-gram takes rooms from `src/rooms/client/index.ts` alone, which is the module of the npm package
 *   `@linked.archi/rooms-client`. So la-gram runs on what other programs get.
 *
 * `client/__tests__/room-connection.test.ts` covers the other half of the boundary: it joins a room from Node, where
 * there is no DOM.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import * as protocol from '../protocol.js';
import { codeOf, importsOf, modulesIn } from './imports.js';

const CLIENT = 'src/rooms/client';
const SERVER = 'src/rooms/server';
const PROTOCOL = 'src/rooms/protocol.ts';
/** The module of the package `@linked.archi/rooms-client`. */
const PACKAGE = 'src/rooms/client/index.ts';
const APP = 'src/collab/start.ts';
/** The script that starts the server. It is plain JavaScript. */
const STARTER = 'server/collab-server.mjs';

const KERNEL = /^@linked\.archi\/kernel\//;
const CLIENT_PACKAGES = [/^yjs$/, /^n3$/, /^@rdfjs\/types$/, /^@hocuspocus\/provider$/, KERNEL];
const SERVER_PACKAGES = [/^node:/, /^yjs$/, /^n3$/, /^@hocuspocus\/server$/, KERNEL];

/** Returns the path of the module that `file` imports with the relative name `name`. */
function targetOf(file: string, name: string): string {
  return path.posix.join(path.posix.dirname(file), name).replace(/\.js$/, '.ts');
}

/**
 * Returns the imports of `file` that are not allowed: package imports that match none of `packages`, and relative
 * imports of a module outside the folders in `dirs` and their subfolders, other than `protocol.ts`.
 */
function disallowedImports(file: string, packages: RegExp[], dirs: string[]): string[] {
  return importsOf(file).filter((name) => {
    if (!name.startsWith('.')) return !packages.some((allowed) => allowed.test(name));
    const target = targetOf(file, name);
    return target !== PROTOCOL && !dirs.some((dir) => target.startsWith(`${dir}/`));
  });
}

it('has only the client, the server and protocol.ts in src/rooms, so that every module is checked', () => {
  // The checks below look only in client/ and server/, so a module beside protocol.ts would escape them.
  const entries = readdirSync('src/rooms').filter((name) => !name.startsWith('.'));
  expect(entries.sort()).toEqual(['__tests__', 'client', 'protocol.ts', 'server']);
});

it.each(modulesIn(CLIENT))('%s, in the room client, imports only the kernel, Yjs, n3, the provider and the protocol', (file) => {
  expect(importsOf(file).length).toBeGreaterThan(0);
  expect(disallowedImports(file, CLIENT_PACKAGES, [CLIENT])).toEqual([]);
});

it.each(modulesIn(SERVER))('%s, in the room server, imports only Node, the kernel, Yjs, n3, Hocuspocus and the protocol', (file) => {
  expect(importsOf(file).length).toBeGreaterThan(0);
  expect(disallowedImports(file, SERVER_PACKAGES, [SERVER])).toEqual([]);
});

it('has protocol.ts import nothing, so that both sides can load it', () => {
  expect(importsOf(PROTOCOL)).toEqual([]);
});

it('reports the app imports of start.ts, which proves that the check finds them', () => {
  // start.ts does import the app. If this list were empty, the checks above would pass without checking anything.
  expect(disallowedImports(APP, CLIENT_PACKAGES, ['src/collab', CLIENT])).toEqual([
    '../app.js',
    '../config.js',
    '../ui/dialogs.js',
    '../ui/locks.js',
    '../ui/mount-ui.js',
  ]);
});

it('has the rest of la-gram take rooms from the module of the npm package alone', () => {
  const imports = modulesIn('src')
    .filter((file) => !file.startsWith('src/rooms/'))
    .flatMap((file) => importsOf(file).filter((name) => name.startsWith('.')).map((name) => ({ file, target: targetOf(file, name) })))
    .filter(({ target }) => target.startsWith('src/rooms/'));
  // start.ts joins the rooms. Without it in the list, the check would pass without checking anything.
  expect(imports).toContainEqual({ file: APP, target: PACKAGE });
  expect(imports.filter(({ target }) => target !== PACKAGE)).toEqual([]);
});

/** Returns the strings in a value: the value itself, or the strings in an object's values, at any depth. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'object' && value !== null && !(value instanceof RegExp)) return Object.values(value).flatMap(stringsIn);
  return [];
}

/**
 * The one statement of the room client that writes words which the protocol has too. The words say how far the
 * client's own changes have got (`RoomChanges`), and `saved` among them is also the type of a message.
 */
const OWN_WORDS = { file: `${CLIENT}/room-connection.ts`, statement: /^const CHANGES = \{[^}]*\} as const;\n/gm };

/** Returns a file's code without the statement of {@link OWN_WORDS}, which that file must have exactly once. */
function withoutOwnWords(file: string): string {
  const code = codeOf(file);
  if (file !== OWN_WORDS.file) return code;
  expect(code.match(OWN_WORDS.statement), `${file} declares the values of RoomChanges in one statement`).toHaveLength(1);
  return code.replace(OWN_WORDS.statement, '');
}

it('declares the values of protocol.ts in no other module of the client or the server', () => {
  // A value declared again could differ from the protocol's: with two names for the shared map, for example, the
  // server would save every room as empty. The intents, refusal codes and message types are values of objects.
  const values = Object.values(protocol).flatMap(stringsIn);
  expect(values).toEqual(expect.arrayContaining(['triples', 'groups', 'marks', 'create', 'room-missing', 'save-failed']));
  for (const file of [...modulesIn(CLIENT), ...modulesIn(SERVER), STARTER]) {
    const code = withoutOwnWords(file);
    for (const value of values) {
      expect(code.includes(`'${value}'`) || code.includes(`"${value}"`), `${file} declares '${value}'`).toBe(false);
    }
  }
});

it('lets the room client write a word of the protocol only in the statement that names its own states', () => {
  // Without this word in that statement, the statement needs no exception, and `OWN_WORDS` can go.
  expect(codeOf(OWN_WORDS.file).includes(`'${protocol.MESSAGES.saved}'`)).toBe(true);
  expect(withoutOwnWords(OWN_WORDS.file).includes(`'${protocol.MESSAGES.saved}'`)).toBe(false);
});
