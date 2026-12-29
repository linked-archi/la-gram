/**
 * Writes la-gram's page, `index.html`, into the builds that have one: the web app, the desktop app's window and the
 * editing session for other apps. The page is `src/index.html`. It cannot name the app's script itself, because the
 * name differs between the builds and changes with the script's content. So each build adds the tag that loads its
 * script.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The page that every build starts from. */
export const APP_PAGE = fileURLToPath(new URL('../src/index.html', import.meta.url));

/**
 * Returns `page` with a deferred script tag for each of the files in `scripts`, in their order, at the end of its head.
 * Throws if the page has no `</head>`, because a page without the script would stay empty.
 */
export function appPageHtml(page, scripts) {
  const end = page.indexOf('</head>');
  if (end < 0) throw new Error('Cannot add the app’s script to the page: the page has no </head>.');
  const tags = scripts.map((file) => `  <script defer src="${file}"></script>\n`).join('');
  return page.slice(0, end) + tags + page.slice(end);
}

/** Writes `index.html` into a build: the page in `file`, with a tag for each script that the build starts with. */
export class AppPagePlugin {
  constructor(file = APP_PAGE) {
    this.file = file;
  }

  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap('AppPagePlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        { name: 'AppPagePlugin', stage: Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL },
        () => {
          // With `--watch`, webpack also builds again when the page changes.
          compilation.fileDependencies.add(this.file);
          // The digests in these names can still change, because webpack computes them again after it has minified the
          // scripts. It then replaces the old digests in every file of the build, so in this page too.
          const files = [...compilation.entrypoints.values()].flatMap((entry) => entry.getFiles());
          const html = appPageHtml(readFileSync(this.file, 'utf8'), files.filter((file) => file.endsWith('.js')));
          compilation.emitAsset('index.html', new sources.RawSource(html));
        },
      );
    });
  }
}
