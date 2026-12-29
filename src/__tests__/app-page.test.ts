/**
 * The page that the web app, the desktop app and the editing session start from (`scripts/app-page.mjs`): la-gram's
 * `src/index.html`, to which each build adds the tag that loads its script.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import webpack from 'webpack';
import type { Configuration } from 'webpack';
// @ts-expect-error — a build script, plain JavaScript without types.
import { APP_PAGE, appPageHtml, AppPagePlugin } from '../../scripts/app-page.mjs';
// @ts-expect-error — the build's configuration, plain JavaScript without types.
import configurations from '../../webpack.config.js';

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

/** Builds `script` with webpack in a new folder, with `page` as the app's page. Returns the folder of the built files. */
async function build(page: string, script: string): Promise<string> {
  const folder = mkdtempSync(path.join(tmpdir(), 'la-gram-app-page-'));
  folders.push(folder);
  writeFileSync(path.join(folder, 'page.html'), page);
  writeFileSync(path.join(folder, 'app.js'), script);
  const compiler = webpack({
    mode: 'production',
    context: folder,
    entry: './app.js',
    output: { path: path.join(folder, 'built'), filename: 'bundle.[contenthash:8].js' },
    plugins: [new AppPagePlugin(path.join(folder, 'page.html'))],
  })!;
  try {
    await new Promise<void>((resolve, reject) => {
      compiler.run((error, stats) => {
        if (error || !stats || stats.hasErrors()) reject(error ?? new Error(stats?.toString({ all: false, errors: true })));
        else resolve();
      });
    });
  } finally {
    await new Promise<void>((resolve) => compiler.close(() => resolve()));
  }
  return path.join(folder, 'built');
}

describe("the app's page", () => {
  it("is la-gram's own page with the app's script at the end of the head, and otherwise unchanged", () => {
    const own = readFileSync(APP_PAGE, 'utf8');
    const built = appPageHtml(own, ['bundle.0123abcd.js']) as string;
    const tag = '  <script defer src="bundle.0123abcd.js"></script>\n';
    expect(built).toContain(`${tag}</head>`);
    expect(built.replace(tag, '')).toBe(own);
  });

  it('loads the scripts in the order in which the build starts them', () => {
    expect(appPageHtml('<head></head>', ['runtime.js', 'app.js']))
      .toBe('<head>  <script defer src="runtime.js"></script>\n  <script defer src="app.js"></script>\n</head>');
  });

  it('names the script file that the build wrote, and names another file when the script changes', async () => {
    const page = '<!DOCTYPE html>\n<html>\n<head>\n</head>\n<body></body>\n</html>\n';
    const scripts: string[] = [];
    for (const script of ['console.log("one");', 'console.log("two");']) {
      const folder = await build(page, script);
      const name = /<script defer src="(bundle\.[0-9a-f]{8}\.js)"><\/script>/.exec(readFileSync(path.join(folder, 'index.html'), 'utf8'))?.[1];
      expect(name).toBeDefined();
      expect(existsSync(path.join(folder, name!))).toBe(true);
      scripts.push(name!);
    }
    expect(scripts[0]).not.toBe(scripts[1]);
  }, 30_000);

  it('stops the build when the page has no head to put the script in', async () => {
    await expect(build('<!DOCTYPE html>\n<div id="app"></div>\n', '')).rejects.toThrow('the page has no </head>');
  }, 30_000);

  it('is written by the web app, the desktop app and the editing session', () => {
    const targets = [
      ...(configurations({}, { mode: 'production' }) as Configuration[]),
      configurations({ session: true }, { mode: 'production' }) as Configuration,
    ];
    const withPage = targets.filter((target) => target.plugins?.some((plugin) => plugin instanceof AppPagePlugin));
    expect(withPage.map((target) => target.name)).toEqual(['web', 'electron-renderer', 'editing-session']);
  });
});
