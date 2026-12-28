import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { BUNDLED_ASSETS } from '@linked.archi/kernel/metamodel-manager/bundled-assets.js';
// @ts-expect-error — the build's configuration, plain JavaScript without types.
import configurations from '../../webpack.config.js';
import CopyWebpackPlugin from 'copy-webpack-plugin';

const require = createRequire(import.meta.url);
const kernel = require.resolve('@linked.archi/kernel/package.json');
const assets = join(dirname(kernel), 'assets');

it('resolves a single copy of every RDF runtime library (KM-3)', () => {
  const fromKernel = createRequire(kernel);
  for (const name of ['n3', 'oxigraph', 'rdf-validate-shacl']) expect(fromKernel.resolve(name)).toBe(require.resolve(name));
  const pkg = JSON.parse(readFileSync(kernel, 'utf8'));
  expect(pkg.dependencies.n3).toBe(JSON.parse(readFileSync('package.json', 'utf8')).dependencies.n3);
});

it('pins the kernel to one exact version, installed from the public npm registry, which the packages name as their peer', () => {
  const version = JSON.parse(readFileSync('package.json', 'utf8')).dependencies['@linked.archi/kernel'];
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  const locked = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['node_modules/@linked.archi/kernel'];
  expect([locked.version, locked.resolved]).toEqual([version, `https://registry.npmjs.org/@linked.archi/kernel/-/kernel-${version}.tgz`]);
  expect(JSON.parse(readFileSync(kernel, 'utf8')).version).toBe(version);
  for (const name of ['la-gram-canvas', 'la-gram-session', 'rooms-client']) {
    expect(JSON.parse(readFileSync(`packages/${name}/package.json`, 'utf8')).peerDependencies['@linked.archi/kernel']).toBe(version);
  }
});

it('ships the kernel asset registry in every model-reading build (KM-7)', () => {
  for (const asset of BUNDLED_ASSETS) expect(existsSync(join(assets, asset.path)), asset.path).toBe(true);
  const builds = ['web', 'electron-renderer', 'la-gram-git', 'rooms-server'];
  for (const config of configurations({}, { mode: 'production' }).filter((c: {name:string}) => builds.includes(c.name))) {
    const patterns = config.plugins.filter((p: unknown) => p instanceof CopyWebpackPlugin).flatMap((p: { patterns: unknown[] }) => p.patterns);
    const copied = patterns.find((p: {from?:string;to?:string}) => p.from === assets && p.to === 'assets');
    expect(copied, config.name).toBeDefined();
    // The room server's build copies the Turtle files alone, without the icons. Every document of the registry is one.
    const leftOut = BUNDLED_ASSETS.filter((asset) => copied.filter && !copied.filter(join(assets, asset.path)));
    expect(leftOut, config.name).toEqual([]);
  }
});
