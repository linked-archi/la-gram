/**
 * Desktop smoke test: the Electron build starts, shows the workbench and loads
 * the bundled metamodel — offline, from its own files.
 *
 * Needs `npm run build:electron` and the Electron binary (`node_modules/electron`
 * downloads it on install; `node node_modules/electron/install.js` when it did
 * not). Skipped without either, so a machine without Electron still runs the
 * rest of the suite.
 *
 * `ELECTRON_RUN_AS_NODE` is cleared for the launch: a terminal inside VS Code
 * (itself Electron) inherits it, and Electron then runs the main script as
 * plain Node, where `require('electron')` has no `app`.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, type ElectronApplication } from 'playwright';
import { PROJECT_ROOT } from './harness.js';
import { tabSelector } from './shell.mjs';

const MAIN = path.join(PROJECT_ROOT, 'dist/electron/main.cjs');
const BINARY_PATH = path.join(PROJECT_ROOT, 'node_modules/electron/path.txt');
const binaryInstalled =
  existsSync(BINARY_PATH) &&
  existsSync(path.join(PROJECT_ROOT, 'node_modules/electron/dist', readFileSync(BINARY_PATH, 'utf8').trim()));

/** The window's page, by the main process: Playwright's page for it is gone with its renderer. */
const inWindow = (app: ElectronApplication, script: string) =>
  app.evaluate(({ BrowserWindow }, script) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(script), script);

describe.skipIf(!existsSync(MAIN) || !binaryInstalled)('the desktop build', () => {
  it('starts, loads the bundled ArchiMate 4.0 and shows the workbench', async () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name, value]) => name !== 'ELECTRON_RUN_AS_NODE' && value !== undefined),
    ) as Record<string, string>;
    const app = await electron.launch({ args: [MAIN], cwd: PROJECT_ROOT, env });
    try {
      const page = await app.firstWindow();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.waitForFunction(
        () => (window as any).__LA_GRAM_APP__?.loadedMetamodel && (window as any).__LA_GRAM_UI__,
        undefined,
        { timeout: 30_000 },
      );
      const facts = await page.evaluate(() => ({
        metamodel: (window as any).__LA_GRAM_APP__.loadedMetamodel.metamodelIri as string,
        origins: [...new Set((window as any).__LA_GRAM_APP__.loadedMetamodel.assets.map((a: any) => a.origin).filter(Boolean))] as string[],
        paletteItems: document.querySelector('palette-panel')!.shadowRoot!.querySelectorAll('.palette-item').length,
        indexedDB: typeof indexedDB,
      }));
      expect(facts.metamodel).toBe('https://meta.linked.archi/archimate4/metamodel#ArchiMate4');
      expect(facts.origins).toEqual(['bundled']);
      expect(facts.paletteItems).toBeGreaterThan(40);
      const tabs = (await page.locator(tabSelector()).allTextContents()).map((t) => t.trim());
      expect(tabs.map((t) => t.split(/\s/)[0])).toEqual(['Properties', 'Validation', 'SPARQL', 'Graph', 'History']);
      expect(facts.indexedDB).toBe('object');
      expect(errors).toEqual([]);
    } finally {
      // Quit without unloading: a new model has unsaved changes, and closing the
      // window would ask about them.
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
      app.process().kill();
    }
  }, 90_000);

  it('runs the renderer without Node, under its Content-Security-Policy, and reaches files only through the bridge', async () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name, value]) => name !== 'ELECTRON_RUN_AS_NODE' && value !== undefined),
    ) as Record<string, string>;
    const dir = mkdtempSync(path.join(tmpdir(), 'la-gram-electron-'));
    const file = path.join(dir, 'model.ttl');
    const app = await electron.launch({ args: [MAIN], cwd: PROJECT_ROOT, env });
    try {
      const page = await app.firstWindow();
      const violations: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' && /Content Security Policy/i.test(message.text())) violations.push(message.text());
      });
      page.on('pageerror', (e) => pageErrors.push(e.message));
      await page.waitForFunction(() => (window as any).__LA_GRAM_APP__?.loadedMetamodel, undefined, { timeout: 30_000 });

      const renderer = await page.evaluate(async () => ({
        url: location.href,
        require: typeof (window as any).require,
        process: typeof (window as any).process,
        bridge: Object.keys((window as any).laGramDesktop ?? {}).sort(),
        csp: (await fetch(location.href)).headers.get('content-security-policy'),
      }));
      expect(renderer.url).toBe('app://la-gram/index.html');
      expect(renderer.require).toBe('undefined');
      expect(renderer.process).toBe('undefined');
      // Files chosen in a dialog, the Git module's secrets (encrypted by the main process), and the menus' commands.
      expect(renderer.bridge).toEqual([
        'onMenuCommand',
        'readFile',
        'secretDelete',
        'secretGet',
        'secretKeys',
        'secretSet',
        'secretsAvailable',
        'showOpenDialog',
        'showSaveDialog',
        'writeFile',
      ]);
      expect(renderer.csp).toContain("script-src 'self' 'wasm-unsafe-eval'");

      // Validation runs in a worker, under the same policy: an element without a name is reported — and,
      // Oxigraph's WebAssembly loaded there too, the shapes' SPARQL-based rules run (it relates to nothing).
      const validation = await page.evaluate(async () => {
        const app = (window as any).__LA_GRAM_APP__;
        const unnamed: string = app.components.elementManager.createElement(
          'https://meta.linked.archi/archimate4/onto#BusinessActor',
          app.session.modelIri,
        ).value;
        const SPARQL = 'http://www.w3.org/ns/shacl#SPARQLConstraintComponent';
        const reported = new Promise<{ shapes: boolean; rules: boolean }>((resolve) => {
          app.components.eventBus.on('validation-updated', (e: any) => {
            const about = e.detail.results.filter((r: any) => r.focusNode.value === unnamed);
            const found = { shapes: about.some((r: any) => r.sourceConstraintComponent?.value !== SPARQL), rules: about.some((r: any) => r.sourceConstraintComponent?.value === SPARQL) };
            if (found.shapes && found.rules) resolve(found);
          });
          setTimeout(() => resolve({ shapes: false, rules: false }), 30_000);
        });
        await app.runValidation();
        return { where: app.validation.where, reported: await reported };
      });
      expect(validation).toEqual({ where: 'worker', reported: { shapes: true, rules: true } });

      // The Graph tab's live force layout (d3-force) under the same policy: drawn, laid out, at rest.
      await page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        const AM4 = 'https://meta.linked.archi/archimate4/onto#';
        const model = app.session.modelIri;
        const clerk: string = app.components.elementManager.createElement(AM4 + 'BusinessActor', model, { label: 'Clerk' }).value;
        const till: string = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', model, { label: 'Till' }).value;
        app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: till, targetIri: clerk, modelIri: model });
        app.components.eventBus.emit('model-changed', { origin: 'test' });
        const ui = (window as any).__LA_GRAM_UI__;
        ui.selectConcept(clerk);
        ui.showBottomTab('graph');
      });
      await page.waitForFunction(
        () => {
          const panel = document.querySelector('graph-panel') as any;
          return panel?.graph?.nodes.length === 2 && !!panel.shadowRoot?.querySelector('.cy canvas') && !!panel.shadowRoot?.querySelector('.cy[data-layout="settled"]');
        },
        undefined,
        { timeout: 30_000 },
      );
      expect(await page.evaluate(() => (document.querySelector('graph-panel') as any).layoutStats()?.drawnBy)).toBe('force');

      // The native dialogs, answered by the main process with a file in a temporary directory.
      await app.evaluate(({ dialog }, chosen) => {
        dialog.showSaveDialog = (async () => ({ canceled: false, filePath: chosen })) as typeof dialog.showSaveDialog;
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog;
      }, file);
      const roundTrip = await page.evaluate(async () => {
        const desktop = (window as any).laGramDesktop;
        const refused = await desktop.readFile('/etc/hosts').then(() => 'read', (e: Error) => e.message);
        const saveTo = await desktop.showSaveDialog(undefined, 'model.ttl');
        await desktop.writeFile(saveTo, '@prefix ex: <https://example.org/> .\n');
        const openFrom = await desktop.showOpenDialog();
        return { refused, saveTo, openFrom, read: await desktop.readFile(openFrom) };
      });
      expect(roundTrip.refused).toMatch(/chosen in a dialog/);
      expect(roundTrip.saveTo).toBe(file);
      expect(readFileSync(file, 'utf8')).toBe('@prefix ex: <https://example.org/> .\n');
      expect(roundTrip.read).toEqual({ content: '@prefix ex: <https://example.org/> .\n', name: 'model.ttl' });
      expect(violations).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
      app.process().kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000);

  it('has the tabs’ commands in its menus, with their keys — the window closing by Ctrl+Shift+W — run in the page (Req 24.15)', async () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name, value]) => name !== 'ELECTRON_RUN_AS_NODE' && value !== undefined),
    ) as Record<string, string>;
    const app = await electron.launch({ args: [MAIN], cwd: PROJECT_ROOT, env });
    try {
      const page = await app.firstWindow();
      await page.waitForFunction(() => (window as any).__LA_GRAM_APP__?.loadedMetamodel && (window as any).__LA_GRAM_UI__, undefined, {
        timeout: 30_000,
      });
      const items = await app.evaluate(({ Menu }) => {
        const menu = Menu.getApplicationMenu()!;
        const item = (id: string) => {
          const found = menu.getMenuItemById(id);
          return found && { label: found.label, accelerator: found.accelerator };
        };
        const closes = menu.items.flatMap((top) => top.submenu?.items ?? []).filter((i) => i.role === 'close');
        return {
          next: item('next-tab'),
          previous: item('previous-tab'),
          closeTab: item('close-tab'),
          closeWindow: closes.map((i) => ({ label: i.label, accelerator: i.accelerator })),
        };
      });
      expect(items).toEqual({
        next: { label: 'Next tab', accelerator: 'Control+Tab' },
        previous: { label: 'Previous tab', accelerator: 'Control+Shift+Tab' },
        closeTab: { label: 'Close tab', accelerator: 'CommandOrControl+W' },
        closeWindow: [{ label: 'Close window', accelerator: 'CommandOrControl+Shift+W' }],
      });
      // Two tabs; each item, chosen in the menu, acts on them.
      const views = await page.evaluate(async () => {
        const app = (window as any).__LA_GRAM_APP__;
        const main: string = app.session.activeViewIri;
        const other: string = app.session.createView('Diagram', { label: 'Other', open: false });
        await (window as any).__LA_GRAM_UI__.openInNewTab(other);
        return { main, other };
      });
      const choose = (id: string) =>
        app.evaluate(({ Menu, BrowserWindow }, id) => Menu.getApplicationMenu()!.getMenuItemById(id)!.click(undefined, BrowserWindow.getAllWindows()[0]), id);
      const inUse = () => page.evaluate(() => (window as any).__LA_GRAM_APP__.session.activeViewIri as string);
      const tabs = () => page.evaluate(() => (window as any).__LA_GRAM_UI__.panes().length as number);
      await choose('next-tab');
      await expect.poll(inUse).toBe(views.main);
      await choose('previous-tab');
      await expect.poll(inUse).toBe(views.other);
      await choose('close-tab');
      await expect.poll(tabs).toBe(1);
      expect(await inUse()).toBe(views.main);
      // The last tab stays open, and so does the window.
      await choose('close-tab');
      await page.waitForTimeout(200);
      expect(await tabs()).toBe(1);
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    } finally {
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
      app.process().kill();
    }
  }, 90_000);

  it('says why when its renderer goes, and Reload starts la-gram again with no model (Req 15.18)', async () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name, value]) => name !== 'ELECTRON_RUN_AS_NODE' && value !== undefined),
    ) as Record<string, string>;
    const app = await electron.launch({ args: [MAIN], cwd: PROJECT_ROOT, env });
    const log: string[] = [];
    app.process().stderr?.on('data', (chunk: Buffer) => log.push(chunk.toString()));
    try {
      const page = await app.firstWindow();
      await page.waitForFunction(() => (window as any).__LA_GRAM_APP__?.loadedMetamodel && (window as any).__LA_GRAM_UI__, undefined, {
        timeout: 30_000,
      });
      // A change not saved, which the reload must not bring back.
      const CLERK = `[...window.__LA_GRAM_APP__.components.store.getQuads(null, { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#prefLabel' }, null)].some((q) => q.object.value === 'Clerk')`;
      await page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri, { label: 'Clerk' });
      });
      expect(await inWindow(app, CLERK)).toBe(true);

      // The message box answered in the main process, as the user would: Reload.
      await app.evaluate(({ dialog }) => {
        const asked: unknown[] = [];
        (globalThis as any).__asked = asked;
        dialog.showMessageBox = (async (...args: unknown[]) => {
          asked.push(args.at(-1));
          return { response: 0, checkboxChecked: false };
        }) as typeof dialog.showMessageBox;
      });
      // The renderer stopped as the system stops it: on Linux, as the kernel stops a program when memory runs out —
      // SIGKILL — elsewhere by Electron's own means.
      if (process.platform === 'linux') {
        const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId());
        process.kill(pid, 'SIGKILL');
      } else {
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer());
      }
      await expect.poll(() => app.evaluate(() => (globalThis as any).__asked.length), { timeout: 30_000 }).toBe(1);
      const asked = (await app.evaluate(() => (globalThis as any).__asked[0])) as { title: string; buttons: string[]; detail: string };
      expect(asked).toMatchObject({ title: 'la-gram stopped', buttons: ['Reload', 'Close'] });
      if (process.platform === 'linux') {
        expect(asked.detail).toMatch(/^The system stopped it\. Linux usually does that when memory runs out/);
        expect(log.join('')).toMatch(/\[la-gram\] The window's renderer is gone: killed, exit code -?\d+/);
      } else {
        expect(asked.detail).toMatch(/^(The system stopped it\.|It crashed\.)/);
        expect(log.join('')).toMatch(/\[la-gram\] The window's renderer is gone: (killed|crashed), exit code -?\d+/);
      }
      expect(asked.detail).toContain('Changes that were not saved are lost. History checkpoints are kept');

      // Reloaded in a new renderer: the workbench again, with no model of before.
      await expect
        .poll(() => inWindow(app, `Boolean(window.__LA_GRAM_APP__?.loadedMetamodel && window.__LA_GRAM_UI__)`).catch(() => false), {
          timeout: 60_000,
        })
        .toBe(true);
      expect(await inWindow(app, CLERK)).toBe(false);
      // Asked once: the reload is no news.
      expect(await app.evaluate(() => (globalThis as any).__asked.length)).toBe(1);
    } finally {
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
      app.process().kill();
    }
  }, 120_000);
});
