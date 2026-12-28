import { createRequire } from 'node:module';
import path from 'path';
import { fileURLToPath } from 'url';
import webpack from 'webpack';
import HtmlWebpackPlugin from 'html-webpack-plugin';
import CopyWebpackPlugin from 'copy-webpack-plugin';
import { createHash } from 'crypto';
import { readdirSync, readFileSync } from 'fs';
import { ThirdPartyLicencesPlugin } from './scripts/third-party-licences.mjs';
import { VersionPagePlugin } from './scripts/version-page.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const KERNEL_ASSETS = path.join(path.dirname(require.resolve('@linked.archi/kernel/package.json')), 'assets');

/**
 * Shared settings used by all three build targets.
 * Keeps the configs DRY — aliases, loaders, WASM support, and
 * source-map strategy are identical across web and Electron.
 */
const sharedResolve = {
  extensions: ['.ts', '.js', '.wasm'],
  extensionAlias: {
    '.js': ['.ts', '.js'],
  },
  alias: {
    '@ui': path.resolve(__dirname, 'src/ui'),
    '@platform': path.resolve(__dirname, 'src/platform'),
    '@import-export': path.resolve(__dirname, 'src/import-export'),
  },
};

/** The TypeScript configuration of every build: `tsconfig.json` without the unit tests. */
const configFile = path.resolve(__dirname, 'tsconfig.build.json');

/** Returns the rules for the files of a build. `tsLoaderOptions` is added to the options of ts-loader. */
const moduleRules = (tsLoaderOptions = {}) => [
  { test: /\.ts$/, use: { loader: 'ts-loader', options: { configFile, allowTsInNodeModules: true, ...tsLoaderOptions } }, exclude: /node_modules[\\/](?!@linked\.archi[\\/]kernel[\\/])/ },
  { test: /\.wasm$/, type: 'asset/resource' },
  // A file's text, as a string: dockview's CSS, for the shell's shadow root, where the document's styles do not reach
  // (WB-DD-12).
  { resourceQuery: /raw/, type: 'asset/source' },
];

const sharedModuleRules = moduleRules();

/**
 * The rules for the small programs: the desktop app's main process and its preload script, la-gram-git and the room
 * server. ts-loader reads and checks only the files that go into them (`onlyCompileBundledFiles`). Otherwise it does so
 * with all of la-gram for each target, and `npm run build`, which builds every target in one process, runs out of the
 * 4 GB of memory that Node allows itself.
 */
const smallProgramRules = moduleRules({ onlyCompileBundledFiles: true });

const sharedExperiments = { asyncWebAssembly: true };

/**
 * The page of the version built (`scripts/version-page.mjs`), from package.json. Built on GitHub Actions from
 * a commit rather than a release tag, it names the commit (GitHub's `GITHUB_SHA`, which every step has);
 * built for a channel (`LA_GRAM_CHANNEL=alpha`), the channel's app. Built anywhere else, no commit.
 */
function versionPage() {
  const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));
  const channel = process.env.LA_GRAM_CHANNEL;
  const commit = process.env.GITHUB_REF_TYPE === 'tag' ? undefined : process.env.GITHUB_SHA;
  return new VersionPagePlugin({
    version: pkg.version,
    licence: pkg.license,
    repository: 'https://github.com/linked-archi/la-gram',
    ...(commit ? { commit } : {}),
    ...(channel ? { app: `https://app.linked.archi/la-gram-${channel}/` } : {}),
  });
}

/**
 * Build-time switches (`src/types/build-flags.d.ts`). A module switched off
 * here is not in the bundle at all: `if (__LA_GRAM_GIT__)` becomes `if (false)`,
 * and webpack drops the branch and the chunk only it imports.
 *
 *   LA_GRAM_GIT=off npm run build      no Git storage (Req 18.1)
 *   LA_GRAM_CHANNEL=alpha npm run build:web
 *                                      the alpha, beside the release: its own browser storage, its own
 *                                      version page (Req 15.10)
 */
const buildFlags = ({ desktop = false } = {}) =>
  new webpack.DefinePlugin({
    __LA_GRAM_GIT__: JSON.stringify(process.env.LA_GRAM_GIT !== 'off'),
    __LA_GRAM_ASSETS_VERSION__: JSON.stringify(assetsVersion()),
    __LA_GRAM_BUILD__: JSON.stringify(buildInfo(desktop)),
  });

/**
 * The main open-source components la-gram is built with — each as its own
 * package says: name, version, licence — and la-gram's version, for About.
 * Electron in the desktop build only.
 */
function buildInfo(desktop) {
  const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));
  const names = [
    'diagram-js',
    'oxigraph',
    'n3',
    'rdf-validate-shacl',
    'lit',
    'dockview',
    '@codemirror/view',
    'cytoscape',
    'd3-force',
    'yjs',
    '@hocuspocus/provider',
    ...(desktop ? ['electron'] : []),
  ];
  const components = names.map((name) => {
    const own = JSON.parse(readFileSync(path.resolve(__dirname, 'node_modules', name, 'package.json'), 'utf8'));
    return { name, version: own.version, license: typeof own.license === 'string' ? own.license : 'see its package' };
  });
  // The channel a pre-release is built for (`LA_GRAM_CHANNEL=alpha`): its browser storage is its own (src/storage-scope.ts).
  return { version: pkg.version, channel: process.env.LA_GRAM_CHANNEL || '', components };
}

/**
 * A digest of every bundled asset — names and contents — that `assetUrl` puts
 * on each asset's address (`?v=…`). The static servers send no cache headers,
 * so a browser may draw a glyph or a picture from its cache after the file
 * changed; a build with other assets gives them other addresses, and the same
 * assets keep theirs.
 */
function assetsVersion() {
  const root = KERNEL_ASSETS;
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else hash.update(path.relative(root, full)).update('\0').update(readFileSync(full)).update('\0');
    }
  };
  walk(root);
  return hash.digest('hex').slice(0, 12);
}

/**
 * The deployment's configuration (`src/config.ts`, Req 19.1): with
 * `LA_GRAM_CONFIG=<file>`, the file goes beside `index.html` as
 * `la-gram.config.json` — in the web build and in the desktop renderer, and so
 * in the package `npm run package` makes. Without it, nothing: a deployment
 * may also drop the file into a built directory.
 *
 *   LA_GRAM_CONFIG=deploy/acme.json npm run build
 */
const deploymentConfig = () =>
  process.env.LA_GRAM_CONFIG
    ? [
        new CopyWebpackPlugin({
          patterns: [{ from: path.resolve(process.env.LA_GRAM_CONFIG), to: 'la-gram.config.json' }],
        }),
      ]
    : [];

/**
 * Emit the bundled metamodel assets (TTL + SVG icons) into the output
 * directory, preserving the `assets/` layout.
 *
 * The layout is load-bearing rather than incidental: `src/metamodel-manager/
 * bundled-assets.ts` addresses these files by the same asset-root-relative
 * paths in Node and in the browser, and mirrors the published
 * `https://meta.linked.archi/` tree so icon URIs in the notation data resolve
 * by prefix rewrite alone. Copying verbatim — rather than `asset/resource`
 * imports, which would hash the filenames and need per-file import statements
 * that Vitest cannot resolve — is what keeps both of those true.
 */
const bundledAssetsPlugin = (svgOnly = false) =>
  new CopyWebpackPlugin({
    patterns: [
      {
        from: KERNEL_ASSETS,
        to: 'assets',
        // Skip dotfiles; everything else under assets/ is shipped as-is.
        globOptions: { ignore: ['**/.*'] },
        filter: (file) => !svgOnly || file.endsWith('.svg'),
      },
      // diagram-js ships its own stylesheet — selection outlines, the palette,
      // the context pad and the drag cursors are all invisible or unusable
      // without it. It is copied out and linked from index.html rather than
      // imported from TypeScript, because a CSS `import` would need
      // style-loader/css-loader in the build *and* a stub in Vitest, where the
      // same modules are loaded under Node. Copying keeps one code path.
      {
        from: path.resolve(__dirname, 'node_modules/diagram-js/assets/diagram-js.css'),
        to: 'diagram-js.css',
      },
      // The favicon: the SVG, and the ICO rendered from it (`npm run icons`)
      // for browsers that take no SVG favicon. Linked from index.html.
      { from: path.resolve(__dirname, 'src/icons/favicon.svg'), to: 'favicon.svg' },
      { from: path.resolve(__dirname, 'src/icons/favicon.ico'), to: 'favicon.ico' },
    ],
  });

/**
 * A package for other apps as la-gram releases it, with la-gram's version (Req 15.19, key design decision 90):
 * its manifest in packages/ leaves the version to la-gram's package.json, which this writes in, after the name.
 */
function withLaGramVersion(content) {
  const { version } = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));
  const { name, ...manifest } = JSON.parse(content.toString());
  return `${JSON.stringify({ name, version, ...manifest }, null, 2)}\n`;
}

/** The files of a package that its build makes. Its own files, such as its README and its manifest, are not among them. */
const GENERATED_IN_PACKAGE = /^(?:(?:dist|assets|ci)(?:\/|$)|LICENSE$|NOTICE$)/;

/**
 * The build of a program for Node that npm installs: la-gram-git and the room server. It makes one ES module,
 * `dist/<name>.js`, in the program's folder in `packages/`. The npm package and the container image are made from that
 * folder.
 *
 * - Every package that the program imports stays an import (`externals`), so that npm installs it, with its own licence,
 *   as a dependency. The kernel's code goes into the bundle, because the kernel is published as TypeScript.
 * - `import.meta.url` is left for Node to answer (`importMeta: false`), so that the program finds the files that are
 *   copied beside `dist/` from where it runs, such as the bundled metamodels in `assets/`.
 * - Each build replaces every generated file, so a metamodel that the kernel no longer has is gone from the package too.
 *
 * `copy` lists what goes into the package beside the licence and the notice.
 */
function nodeProgram({ name, target, entry, copy, plugins = [] }) {
  return {
    name,
    target,
    entry,
    experiments: { outputModule: true },
    output: {
      filename: `dist/${name}.js`,
      chunkFilename: 'dist/[name].js',
      path: path.resolve(__dirname, 'packages', name),
      module: true,
      chunkFormat: 'module',
      library: { type: 'module' },
      clean: { keep: (asset) => !GENERATED_IN_PACKAGE.test(asset) },
    },
    externalsType: 'module',
    externals: [
      ({ request }, callback) =>
        request && !request.startsWith('@linked.archi/kernel') && !request.startsWith('.') && !path.isAbsolute(request) ? callback(null, request) : callback(),
    ],
    resolve: { ...sharedResolve },
    module: {
      rules: [...smallProgramRules],
      // Left for Node: `new URL(…, import.meta.url)` finds files beside the bundle; no worker runs in Node.
      parser: { javascript: { importMeta: false, url: false, worker: false } },
    },
    plugins: [
      new webpack.BannerPlugin({ banner: '#!/usr/bin/env node', raw: true, entryOnly: true }),
      ...plugins,
      new CopyWebpackPlugin({
        patterns: [
          ...copy,
          // A file: a destination without an extension is taken for a folder (LICENSE/LICENSE).
          { from: path.resolve(__dirname, 'LICENSE'), to: 'LICENSE', toType: 'file' },
          { from: path.resolve(__dirname, 'NOTICE'), to: 'NOTICE', toType: 'file' },
        ],
      }),
    ],
    optimization: { minimize: false },
    devtool: 'source-map',
  };
}

export default (env, argv) => {
  const devtool = argv.mode === 'development' ? 'eval-source-map' : 'source-map';

  if (env?.canvas) {
    const canvasPackage = path.resolve(__dirname, 'packages/la-gram-canvas');
    return {
      name: 'canvas',
      target: 'web',
      entry: './src/ui/canvas/embedded-diagram-preview.ts',
      resolve: sharedResolve,
      module: {
        rules: [{
          test: /\.ts$/,
          use: { loader: 'ts-loader', options: { configFile, compilerOptions: { declaration: false, declarationMap: false } } },
          exclude: /node_modules/,
        }],
      },
      experiments: { outputModule: true },
      output: {
        path: path.resolve(__dirname, 'dist/canvas'),
        filename: 'index.js',
        library: { type: 'module' },
        clean: true,
      },
      externalsType: 'module',
      externals: [/^@linked\.archi\/kernel(?:\/|$)/, 'n3'],
      plugins: [
        new CopyWebpackPlugin({ patterns: [
          { from: path.join(canvasPackage, 'package.json'), to: 'package.json', transform: withLaGramVersion },
          { from: path.join(canvasPackage, 'index.d.ts'), to: 'index.d.ts' },
          { from: path.resolve(__dirname, 'LICENSE'), to: 'LICENSE', toType: 'file' },
          { from: path.resolve(__dirname, 'NOTICE'), to: 'NOTICE', toType: 'file' },
        ] }),
        new ThirdPartyLicencesPlugin(),
      ],
      devtool,
    };
  }

  /** Web browser bundle */
  const webConfig = {
    name: 'web',
    target: 'web',
    entry: './src/index.ts',
    output: {
      // Named by content: `npm run serve` sends no cache headers, and a browser
      // keeps a heuristically fresh `bundle.js` across plain reloads — a
      // rebuild must change the URL for the page to load it.
      filename: 'bundle.[contenthash:8].js',
      chunkFilename: '[name].[contenthash:8].js',
      path: path.resolve(__dirname, 'dist/web'),
      // Cleaned, but for docs/: the documentation `npm run docs:build` writes
      // there (MkDocs, docs-site/) stays across rebuilds of the app.
      clean: { keep: /^docs(\/|$)/ },
    },
    resolve: {
      ...sharedResolve,
      fallback: {
        fs: false,
        path: false,
      },
    },
    externals: {
      electron: 'commonjs electron',
    },
    module: { rules: [...sharedModuleRules] },
    experiments: { ...sharedExperiments },
    plugins: [
      new HtmlWebpackPlugin({
        template: './src/index.html',
        title: 'la-gram — Semantic Modeller for Enterprise and IT Architecture',
      }),
      bundledAssetsPlugin(),
      buildFlags(),
      ...deploymentConfig(),
      // The licences of the packages bundled, beside index.html (Req 15.9).
      new ThirdPartyLicencesPlugin(),
      // This version's page, v{version}/index.html: the IRI la-gram records as the agent of its edits (Req 9.16).
      versionPage(),
    ],
    devtool,
  };

  if (env?.session) {
    return {
      ...webConfig,
      name: 'editing-session',
      entry: './src/editing-session.ts',
      output: { ...webConfig.output, path: path.resolve(__dirname, 'dist/session/site'), clean: true },
      devtool: false,
      plugins: [
        new HtmlWebpackPlugin({ template: './src/index.html', title: 'la-gram editing session' }),
        bundledAssetsPlugin(true),
        buildFlags(),
        new ThirdPartyLicencesPlugin(),
        new CopyWebpackPlugin({ patterns: [
          { from: 'packages/la-gram-session/package.json', to: '../package.json', transform: withLaGramVersion },
          { from: 'packages/la-gram-session/protocol.d.ts', to: '../protocol.d.ts' },
          { from: 'LICENSE', to: '../LICENSE', toType: 'file' },
          { from: 'NOTICE', to: '../NOTICE', toType: 'file' },
        ] }),
      ],
    };
  }

  /**
   * Electron main process (Node.js context). CommonJS, so `.cjs`: the package is
   * `"type": "module"`, and Node reads a `.js` file in it as ESM. Cleaning keeps
   * the renderer, which the other config writes under this directory.
   */
  const electronMainConfig = {
    name: 'electron-main',
    target: 'electron-main',
    entry: './src/electron-main.ts',
    output: {
      filename: 'main.cjs',
      path: path.resolve(__dirname, 'dist/electron'),
      clean: { keep: /^(renderer\/|preload\.cjs)/ },
    },
    resolve: { ...sharedResolve },
    module: { rules: [...smallProgramRules] },
    experiments: { ...sharedExperiments },
    plugins: [
      // la-gram's version, for the About panel.
      buildFlags({ desktop: true }),
      // The window's icon (Windows, Linux) and the Dock's while unpackaged on
      // macOS; the packaged apps take app-icon.icns / .ico (scripts/package-electron.mjs).
      new CopyWebpackPlugin({ patterns: [{ from: path.resolve(__dirname, 'src/icons/app-icon.png'), to: 'app-icon.png' }] }),
    ],
    devtool,
  };

  /**
   * Electron preload: the bridge the sandboxed renderer reaches the desktop
   * through (`src/electron-preload.ts`). One file — a sandboxed preload can
   * require only `electron` itself.
   */
  const electronPreloadConfig = {
    name: 'electron-preload',
    target: 'electron-preload',
    entry: './src/electron-preload.ts',
    output: {
      filename: 'preload.cjs',
      path: path.resolve(__dirname, 'dist/electron'),
      clean: false,
    },
    resolve: { ...sharedResolve },
    module: { rules: [...smallProgramRules] },
    devtool,
  };

  /**
   * Electron renderer: the web build, served to a sandboxed window without Node
   * from `app://la-gram/` (`src/electron-main.ts`). The desktop reaches it only
   * through the preload bridge.
   */
  const electronRendererConfig = {
    name: 'electron-renderer',
    target: 'web',
    entry: './src/index.ts',
    output: {
      filename: 'renderer.js',
      path: path.resolve(__dirname, 'dist/electron/renderer'),
      clean: true,
    },
    resolve: {
      ...sharedResolve,
      fallback: {
        fs: false,
        path: false,
      },
    },
    module: { rules: [...sharedModuleRules] },
    experiments: { ...sharedExperiments },
    plugins: [
      new HtmlWebpackPlugin({
        template: './src/index.html',
        title: 'la-gram — Semantic Modeller for Enterprise and IT Architecture',
      }),
      bundledAssetsPlugin(),
      buildFlags({ desktop: true }),
      ...deploymentConfig(),
      // The licences of the packages bundled, in the desktop app's renderer (Req 15.9).
      new ThirdPartyLicencesPlugin(),
    ],
    devtool,
  };

  /** la-gram-git (Phase 3 of the Git collaboration plan): the command-line tool, with its CI templates (`ci/`). */
  const laGramGitConfig = nodeProgram({
    name: 'la-gram-git',
    target: 'node20',
    entry: './src/cli/bin.ts',
    copy: [
      { from: KERNEL_ASSETS, to: 'assets', globOptions: { ignore: ['**/.*'] } },
      { from: path.resolve(__dirname, 'ci'), to: 'ci' },
    ],
    plugins: [buildFlags()],
  });

  /**
   * The server that holds collaboration rooms (key design decision 163). It writes each room's model with the prefixes
   * of the model's metamodels, so it needs the kernel's Turtle files. It draws nothing, so the icons stay out.
   */
  const roomsServerConfig = nodeProgram({
    name: 'rooms-server',
    target: 'node22',
    entry: './src/rooms/server/bin.ts',
    copy: [{ from: KERNEL_ASSETS, to: 'assets', globOptions: { ignore: ['**/.*'] }, filter: (file) => file.endsWith('.ttl') }],
  });

  return [webConfig, electronMainConfig, electronPreloadConfig, electronRendererConfig, laGramGitConfig, roomsServerConfig];
};
