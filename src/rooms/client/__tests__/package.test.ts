/**
 * The files of the package `@linked.archi/rooms-client`, `packages/rooms-client/` (key design decisions 166 and 167).
 *
 * - The manifest names every package that the client and its types import, in the versions that la-gram has.
 * - The README says which protocol the client speaks, and names everything that a program can call.
 *
 * `scripts/check-rooms-packages.mjs` installs the packed file, checks the types of the README's examples, and lets two
 * people use the client in a room. CI does that on every pull request (`src/__tests__/release.test.ts`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importsOf, modulesIn } from '../../__tests__/imports.js';
import { PROTOCOL } from '../../protocol.js';
import * as client from '../index.js';

interface Manifest {
  version?: string;
  engines?: { node: string };
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  repository: { url: string; directory: string };
}

const read = (file: string) => readFileSync(file, 'utf8');
const manifestIn = (folder: string) => JSON.parse(read(`${folder}/package.json`)) as Manifest;
const manifest = manifestIn('packages/rooms-client');
const laGram = manifestIn('.');

/** Returns the name of the package that an import such as `@linked.archi/kernel/rdf-engine/rdf-store.js` is from. */
const packageOf = (name: string) => name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');

describe("the room client's package", () => {
  it('has the packages that a program shares with the client as peers, in the versions of la-gram', () => {
    const { '@linked.archi/kernel': kernel, n3, yjs } = laGram.dependencies;
    expect(manifest.peerDependencies).toEqual({ '@linked.archi/kernel': kernel, n3, yjs });
    // The program gives the client a store of the kernel, so each version of the client is for one kernel.
    expect(kernel).toMatch(/^\d+\.\d+\.\d+$/);
    expect(n3).toBe(manifestIn('node_modules/@linked.archi/kernel').dependencies.n3);
  });

  it('brings every other package that the client and its types import, and the peers of the provider', () => {
    expect(manifest.dependencies).toEqual({
      '@hocuspocus/provider': laGram.dependencies['@hocuspocus/provider'],
      '@rdfjs/types': manifestIn('node_modules/@linked.archi/kernel').dependencies['@rdfjs/types'],
      'y-protocols': laGram.dependencies['y-protocols'],
    });
    const imported = modulesIn('src/rooms/client').flatMap(importsOf).filter((name) => !name.startsWith('.')).map(packageOf);
    const needed = new Set([...imported, ...Object.keys(manifestIn('node_modules/@hocuspocus/provider').peerDependencies)]);
    expect(Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }).sort()).toEqual([...needed].sort());
  });

  it('leaves its version to la-gram’s, which the build writes in, and names la-gram’s repository', () => {
    expect(manifest).not.toHaveProperty('version');
    expect(manifest.engines).toEqual(laGram.engines);
    expect(manifest.repository).toMatchObject({
      url: 'git+https://github.com/linked-archi/la-gram.git',
      directory: 'packages/rooms-client',
    });
  });

  it('says in its README which protocol the client speaks, and names every function and constant that it exports', () => {
    const readme = read('packages/rooms-client/README.md');
    // The last row of the table that says which server works with which client: version, protocol, server.
    expect(readme).toMatch(new RegExp(`^\\| \\d+\\.\\d+\\.\\d+ and later \\| ${PROTOCOL} \\| \\d+\\.\\d+\\.\\d+ and later \\|\\n\\n`, 'm'));
    expect(Object.keys(client).filter((name) => !readme.includes(name))).toEqual([]);
  });
});
