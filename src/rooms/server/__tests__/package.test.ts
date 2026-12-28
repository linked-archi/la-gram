/**
 * The files of the package `@linked.archi/rooms-server`, `packages/rooms-server/` (key design decisions 163 and 165).
 *
 * - The manifest declares what the server imports, in the versions that la-gram is tested with.
 * - The image is made from the file that `npm pack` writes, and keeps the rooms in a volume at `/data`.
 * - The README says which protocol the version speaks.
 *
 * `scripts/check-rooms-packages.mjs` installs the packed file and works in a room on it. CI does that on every pull
 * request (`src/__tests__/release.test.ts`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { packagesImported } from '../../../__tests__/package-imports.js';
import { PROTOCOL } from '../../protocol.js';

const read = (file: string) => readFileSync(file, 'utf8');
const manifest = JSON.parse(read('packages/rooms-server/package.json')) as {
  name: string;
  version: string;
  bin: Record<string, string>;
  files: string[];
  engines: { node: string };
  dependencies: Record<string, string>;
  repository: { url: string; directory: string };
};

describe("the room server's package", () => {
  it('declares every package that the server imports, with their peers, in the exact versions of la-gram’s lock file', () => {
    const { packages } = JSON.parse(read('package-lock.json')) as {
      packages: Record<string, { version: string; peerDependencies?: Record<string, string> }>;
    };
    const locked = (name: string) => packages[`node_modules/${name}`]!;
    const imported = packagesImported('src/rooms/server/bin.ts');
    expect(imported).toContain('@hocuspocus/server');
    // npm installs the peers of a dependency only in the version that their own package allows, so they are named too.
    const needed = new Set(imported.flatMap((name) => [name, ...Object.keys(locked(name).peerDependencies ?? {})]));
    expect(manifest.dependencies).toEqual(Object.fromEntries([...needed].map((name) => [name, locked(name).version])));
  });

  it('has the program, the metamodels, the licence and the README, and runs on the Node.js that la-gram needs', () => {
    expect(manifest.bin).toEqual({ 'rooms-server': 'dist/rooms-server.js' });
    expect(manifest.files).toEqual(['dist/', 'assets/', 'LICENSE', 'NOTICE', 'README.md']);
    expect(manifest.engines).toEqual((JSON.parse(read('package.json')) as typeof manifest).engines);
    expect(manifest.repository).toMatchObject({
      url: 'git+https://github.com/linked-archi/la-gram.git',
      directory: 'packages/rooms-server',
    });
  });

  it('says in its README which protocol its version speaks', () => {
    // The table that tells whoever runs a server which la-gram works with it: version, protocol, la-gram.
    const row = new RegExp(`^\\| ${manifest.version.replaceAll('.', '\\.')} \\| ${PROTOCOL} \\| \\d+\\.\\d+\\.\\d+`, 'm');
    expect(read('packages/rooms-server/README.md')).toMatch(row);
  });
});

describe("the room server's image", () => {
  const dockerfile = read('packages/rooms-server/Dockerfile');

  it('is made from the file that npm pack writes, and from nothing else', () => {
    // npm pack turns `@scope/name` into `scope-name-<version>.tgz`.
    const packed = `${manifest.name.replace('@', '').replace('/', '-')}-*.tgz`;
    expect(dockerfile).toContain(`COPY ${packed} /tmp/`);
    expect(read('packages/rooms-server/.dockerignore')).toMatch(new RegExp(`^\\*\\n!${packed.replaceAll('*', '\\*').replaceAll('.', '\\.')}\\n$`, 'm'));
    expect(dockerfile).toContain('org.opencontainers.image.source="https://github.com/linked-archi/la-gram"');
  });

  it('keeps the rooms in a volume at /data, and lets a published port reach the server', () => {
    expect(dockerfile).toMatch(/^VOLUME \/data$/m);
    expect(dockerfile).toMatch(/^ENV .*HOST=0\.0\.0\.0 PORT=1234 DATA_DIR=\/data\/rooms$/m);
    expect(dockerfile).toMatch(/^USER node$/m);
  });
});
