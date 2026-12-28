/**
 * la-gram's packages for other apps, la-gram-canvas (Req 25) and la-gram-session (Req 26), as la-gram releases
 * them: with its version, which webpack.config.js writes into each manifest (Req 15.19, key design decision 90).
 * The workflow that packs, installs and stages them is checked in release.test. The third package for other apps,
 * rooms-client, is not built by webpack; its test is src/rooms/client/__tests__/package.test.ts.
 */
import { readFileSync } from 'node:fs';
import CopyWebpackPlugin from 'copy-webpack-plugin';
import { expect, it } from 'vitest';
// @ts-expect-error — the build's configuration, plain JavaScript without types.
import configurations from '../../webpack.config.js';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

interface Pattern {
  from: string;
  transform?: (content: Buffer, from: string) => string | Promise<string>;
}

it.each([
  ['canvas', 'la-gram-canvas'],
  ['session', 'la-gram-session'],
])('builds the %s package with la-gram’s version, which its own manifest leaves out', async (env, name) => {
  const file = `packages/${name}/package.json`;
  const source = readFileSync(file);
  const own = JSON.parse(source.toString()) as Record<string, unknown>;
  expect(own).not.toHaveProperty('version');
  const config = configurations({ [env]: true }, { mode: 'production' });
  const patterns = config.plugins
    .filter((p: unknown) => p instanceof CopyWebpackPlugin)
    .flatMap((p: { patterns: Pattern[] }) => p.patterns) as Pattern[];
  const manifest = patterns.find((p) => typeof p.from === 'string' && p.from.endsWith(file));
  expect(manifest?.transform, `${file}, copied with la-gram's version`).toBeTypeOf('function');
  const built = JSON.parse(String(await manifest!.transform!(source, manifest!.from))) as Record<string, unknown>;
  expect(built).toEqual({ ...own, version });
  expect(Object.keys(built).slice(0, 2)).toEqual(['name', 'version']);
});

it('names la-gram’s repository in each, where npm’s provenance looks for it', () => {
  for (const name of ['la-gram-canvas', 'la-gram-session']) {
    const { repository } = JSON.parse(readFileSync(`packages/${name}/package.json`, 'utf8')) as { repository: unknown };
    expect(repository).toEqual({ type: 'git', url: 'git+https://github.com/linked-archi/la-gram.git', directory: `packages/${name}` });
  }
});
