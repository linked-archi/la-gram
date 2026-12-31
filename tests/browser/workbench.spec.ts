/**
 * The model/view workbench in a real browser, with real pointer and keyboard
 * input, against the production build — and collaboration between two pages
 * through the real collaboration server.
 *
 * Run with `npm run test:browser:build` (builds `dist/web` first).
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { Dialog, Locator, Page } from 'playwright';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startStaticServer, type StaticServer } from './static-server.js';
import { openSession, waitForAppReady, WEB_DIST, PROJECT_ROOT, type BrowserSession } from './harness.js';
import {
  dockAtEdge,
  dockPanel,
  floatByDragging,
  floatPanel,
  foldGroup,
  foldTab,
  isFloating,
  isFolded,
  isMaximized,
  isNarrow,
  isOnTop,
  isShown,
  isVisible,
  maximize,
  moveFloating,
  openTab,
  dockPane,
  closeOtherTabs,
  inUsePane,
  newViewFromList,
  openFromList,
  openViewButton,
  panelBox,
  panelTabSelector,
  paneBox,
  paneCloseSelector,
  paneDividers,
  panes,
  paneSelector,
  paneTabSelector,
  resizePanel,
  resizeWindow,
  restoreGroup,
  allPlacesButton,
  fullScreenButton,
  shownPanes,
  tabRowSpace,
  tabRows,
  tabSelector,
  VIEW_LIST,
  type PanelId,
} from './shell.mjs';

const BUSINESS_ACTOR = 'https://meta.linked.archi/archimate4/onto#BusinessActor';
const PALETTE_ACTOR = `palette-panel .palette-item[data-iri="${BUSINESS_ACTOR}"]`;
const SHAPE = '.djs-container .djs-shape';

let server: StaticServer;
const sessions: BrowserSession[] = [];
const findings: string[] = [];

/** Poll until `fn` returns true. */
async function until(fn: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Model facts, read through the app's own API in the page. */
async function model(page: Page) {
  return page.evaluate(() => {
    const app = (window as unknown as { __LA_GRAM_APP__: any }).__LA_GRAM_APP__;
    const store = app.components.store;
    const views = app.components.viewManager.getViews();
    const rdfType = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
    const actors = store
      .getQuads(null, { termType: 'NamedNode', value: rdfType }, { termType: 'NamedNode', value: 'https://meta.linked.archi/archimate4/onto#BusinessActor' })
      .filter((q: any) => q.graph.termType === 'DefaultGraph')
      .map((q: any) => q.subject.value);
    return {
      views: views.map((v: any) => ({ iri: v.iri, label: v.label })) as Array<{ iri: string; label: string }>,
      activeView: app.session.activeViewIri as string,
      actors: actors as string[],
      nodesIn: Object.fromEntries(
        views.map((v: any) => [v.label, app.components.viewManager.getNodes(v.iri).map((n: any) => n.elementIri)]),
      ) as Record<string, string[]>,
    };
  });
}

/**
 * Wait for the view named `label` to be in use, in the tab it opened in, then close the other tabs: a flow written for
 * one pane goes on with one, the page's locators finding the canvas drawn (Req 24.12: a new view opens in a new tab).
 */
async function onlyTab(page: Page, label: string): Promise<void> {
  await until(async () => {
    const iri = (await model(page)).views.find((v) => v.label === label)?.iri;
    return iri !== undefined && (await panes(page)).find((p) => p.inUse)?.viewIri === iri;
  }, `the view ${label} in use`);
  await closeOtherTabs(page);
}

/** Drag the Business Actor entry from the palette onto the canvas at an offset. */
async function dropActor(page: Page, dx: number, dy: number): Promise<void> {
  const entry = await page.locator(PALETTE_ACTOR).boundingBox();
  const host = await page.locator('.la-diagram-host').boundingBox();
  await page.mouse.move(entry!.x + entry!.width / 2, entry!.y + entry!.height / 2);
  await page.mouse.down();
  await page.mouse.move(host!.x + dx - 40, host!.y + dy, { steps: 8 });
  await page.mouse.move(host!.x + dx, host!.y + dy, { steps: 8 });
  await page.mouse.up();
  // diagram-js swallows the first click within 400 ms of a drag ending (its
  // ClickTrap, so the drop's own mouse-up is no click); a test clicking sooner
  // — as it can now the drop is quick — would lose its click.
  await page.waitForTimeout(450);
}

type XY = { x: number; y: number };

/**
 * The Graph tab's drawing, read through the panel in the page: where each element
 * is (model units, and rendered pixels inside the `.cy` box), the layout's state
 * (`data-layout`), the box's size, the stats line and the panel's selection.
 */
async function graphTab(page: Page) {
  return page.evaluate(() => {
    const panel = (window as any).__LA_GRAM_UI__.graphPanel;
    const cy = panel.shadowRoot.querySelector('.cy') as HTMLElement;
    return {
      layout: cy.dataset.layout as string,
      model: Object.fromEntries(panel.drawnPositions('model')) as Record<string, { x: number; y: number }>,
      rendered: Object.fromEntries(panel.drawnPositions('rendered')) as Record<string, { x: number; y: number }>,
      width: cy.clientWidth,
      height: cy.clientHeight,
      stats: (panel.shadowRoot.querySelector('.stats') as HTMLElement).innerText.trim(),
      root: (panel.shadowRoot.querySelector('.root') as HTMLElement).innerText.trim(),
      selected: panel.selectedIri as string,
    };
  });
}
type GraphTab = Awaited<ReturnType<typeof graphTab>>;

const apartBy = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
/** Every element's rendered centre inside the drawing: framed. */
const framed = (g: GraphTab) => Object.values(g.rendered).every((p) => p.x >= 0 && p.y >= 0 && p.x <= g.width && p.y <= g.height);
/** Rendered over model distance between two elements drawn at every depth. */
const zoomOf = (g: GraphTab, a: string, b: string) => apartBy(g.rendered[a]!, g.rendered[b]!) / apartBy(g.model[a]!, g.model[b]!);

/** Answer the open prompt dialog. */
async function answerPrompt(page: Page, text: string): Promise<void> {
  const input = page.locator('.la-dialog input.la-input');
  await input.waitFor({ state: 'visible' });
  await input.fill(text);
  await page.locator('.la-dialog .la-button.primary').click();
}

async function openPage(query = ''): Promise<{ session: BrowserSession; page: Page }> {
  const session = await openSession();
  sessions.push(session);
  await session.page.goto(`${server.baseUrl}/index.html${query}`, { waitUntil: 'load' });
  await waitForAppReady(session.page);
  return { session, page: session.page };
}

beforeAll(async () => {
  server = await startStaticServer(WEB_DIST);
}, 60_000);

afterAll(async () => {
  for (const s of sessions) await s.close();
  if (server) await server.close();
  // eslint-disable-next-line no-console
  console.log('\n── workbench findings ──\n' + findings.join('\n') + '\n');
}, 60_000);

describe('views: one model, many views', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  it('starts with a model and a default view, shown in a tab over the canvas and in the tree', async () => {
    const m = await model(page);
    expect(m.views.map((v) => v.label)).toEqual(['Default View']);
    // Its tab, with ＋ after it, is the list of the views open: the top bar has no list of its own (Req 24.1, 24.11).
    const open = await panes(page);
    expect(open.map((p) => p.viewIri)).toEqual([m.activeView]);
    expect((await page.locator(paneTabSelector(open[0]!.id)).innerText()).trim()).toBe('Default View');
    expect(await openViewButton(page, open[0]!.id).isVisible()).toBe(true);
    expect(await page.locator('app-toolbar select[aria-label="Open view"]').count()).toBe(0);
    expect(await page.locator('model-explorer .row[data-kind="model"]').count()).toBe(1);
  });

  it('a palette drop creates the element in the model and a node in the open view', async () => {
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const m = await model(page);
    expect(m.nodesIn['Default View']).toEqual(m.actors);
    // It is in the tree, marked as placed in the open view.
    const row = page.locator(`model-explorer .row[data-iri="${m.actors[0]}"]`);
    await row.waitFor({ state: 'attached' });
    expect(await row.locator('.placed').count()).toBe(1);
  });

  it('a new view from ＋ opens empty in a new tab after the open one; dragging from the tree places the same element', async () => {
    const [first] = await panes(page);
    await newViewFromList(page, 'Diagram');
    await answerPrompt(page, 'Context');
    // Then the viewpoint chooser, with "— none —" preselected.
    await page.locator('.la-dialog .la-choice-list').waitFor({ state: 'visible' });
    await page.locator('.la-dialog .la-button.primary').click();
    await until(async () => (await model(page)).views.length === 2, 'the second view');
    await until(async () => (await panes(page)).length === 2, 'the new tab');
    // In use, after the tab it was made from, which keeps its view (Req 24.12).
    const made = (await panes(page)).find((p) => p.id !== first!.id)!;
    expect(made.inUse).toBe(true);
    expect((await panes(page)).find((p) => p.id === first!.id)?.viewIri).toBe(first!.viewIri);
    expect(await tabRows(page)).toEqual([[first!.id, made.id]]);
    expect(await page.locator(`${paneSelector(made.id)} ${SHAPE}`).count()).toBe(0);
    // One tab again for the rest of this flow, whose locators are the page's: the canvas drawn is the new view's.
    await closeOtherTabs(page);
    expect(await page.locator(SHAPE).count()).toBe(0);

    const m = await model(page);
    const row = await page.locator(`model-explorer .row[data-iri="${m.actors[0]}"]`).boundingBox();
    const host = await page.locator('.la-diagram-host').boundingBox();
    await page.mouse.move(row!.x + 40, row!.y + row!.height / 2);
    await page.mouse.down();
    await page.mouse.move(row!.x + 60, row!.y + row!.height / 2, { steps: 4 });
    await page.mouse.move(host!.x + 250, host!.y + 150, { steps: 12 });
    await page.mouse.up();

    await until(async () => ((await model(page)).nodesIn['Context'] ?? []).length === 1, 'the placement');
    const after = await model(page);
    expect(after.nodesIn['Context']).toEqual(after.actors);
    expect(after.actors).toHaveLength(1); // one element, two views
  });

  it('Delete removes it from this view only; the other view and the model keep it', async () => {
    await page.locator(SHAPE).first().click();
    await page.keyboard.press('Delete');
    await until(async () => ((await model(page)).nodesIn['Context'] ?? []).length === 0, 'removal from the view');
    const m = await model(page);
    expect(m.actors).toHaveLength(1);
    expect(m.nodesIn['Default View']).toEqual(m.actors);

    // Undo brings the placement back.
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => ((await model(page)).nodesIn['Context'] ?? []).length === 1, 'undo');
  });

  it('"Delete from model" asks, names the views, and removes it everywhere', async () => {
    await page.locator(SHAPE).first().click();
    await page.locator('.djs-context-pad .context-pad-delete-model').click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    const text = await dialog.innerText();
    expect(text).toContain('Default View');
    expect(text).toContain('Context');
    await session.screenshot('workbench-delete-from-model-dialog');
    await dialog.locator('.la-button.primary').click();
    await until(async () => (await model(page)).actors.length === 0, 'model deletion');
    const m = await model(page);
    expect(Object.values(m.nodesIn).flat()).toEqual([]);
    findings.push('delete from view / from model / undo: ok');
  });

  it('saves a TriG file with the model only, named after the model', async () => {
    await dropActor(page, 200, 120);
    await until(async () => (await model(page)).actors.length === 1, 'a new actor');
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.session.renameModel('Онлайн магазин (2026)'));
    const download = page.waitForEvent('download');
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="save"]').click();
    const file = await download;
    const text = await readFile((await file.path())!, 'utf8');
    expect(file.suggestedFilename()).toBe('Онлайн-магазин-2026.trig');
    // In its graphs: the geometry in the views graph (`{p}g:views`).
    expect(text).toMatch(/g:views \{/);
    expect(text).toContain('arch-vis:ArchNode');
    expect(text).toContain('arch:inView');
    expect(text).not.toContain('owl:Ontology');
    // The edit recorded (Req 9.16): the actor generated by an editing activity of this la-gram, in its own graph.
    const version = JSON.parse(await readFile('package.json', 'utf8')).version as string;
    const provenance = text.slice(text.indexOf('g:provenance {'));
    expect(provenance).toContain(`<https://app.linked.archi/la-gram/v${version}> a prov:SoftwareAgent, schema:SoftwareApplication`);
    expect(provenance).toMatch(/prov:wasGeneratedBy m?p:edit-[0-9a-f-]{36}/);
    expect(text).toMatch(/dcterms:created "[^"]+"\^\^xsd:dateTime/);
    findings.push(`saved ${file.suggestedFilename()} (${text.length} bytes)`);
    await session.screenshot('workbench-views');
  });
});

describe("the name, the icon and la-gram's menu", () => {
  it("shows the icon by the name, and the title by the model; About and the shortcuts from the name's menu", async () => {
    const { page, session } = await openPage();
    const bar = page.locator('app-toolbar');
    // The icon loads, beside the name, on one line.
    const brand = bar.locator('button.brand');
    await expect(brand.innerText().then((t) => t.replace(/\s+/g, ''))).resolves.toBe('la-gram▾');
    expect(await bar.locator('button[data-menu="help"]').count()).toBe(0);
    const icon = await brand.locator('img').evaluate((img: HTMLImageElement) => [img.complete, img.naturalWidth > 0, img.getBoundingClientRect().height]);
    expect(icon).toEqual([true, true, 20]);
    expect((await brand.boundingBox())!.height).toBeLessThan(32);
    expect(await page.title()).toBe('Untitled model — la-gram');
    // The favicons the page names are served.
    for (const href of await page.locator('link[rel="icon"]').evaluateAll((links) => links.map((l) => (l as HTMLLinkElement).href))) {
      expect((await page.request.get(href)).status()).toBe(200);
    }

    // About, from the name's menu: what it is, its version, its licence, what it is built with.
    await brand.click();
    await bar.locator('.dropdown [data-command="about"]').click();
    const dialog = page.locator('.la-dialog.la-dialog-details');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-details-title').innerText()).toBe('la-gram');
    expect(await dialog.locator('.la-details-note').innerText()).toMatch(/^Version \d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
    expect(await dialog.locator('.la-details-header img').evaluate((img: HTMLImageElement) => img.naturalWidth > 0)).toBe(true);
    const text = await dialog.innerText();
    expect(text).toContain('Apache License 2.0');
    expect(text).toMatch(/diagram-js \d/);
    expect(text).toMatch(/d3-force 3\.0\.1/);
    expect(text).toContain('ArchiMate 4.0 Metamodel');
    await session.screenshot('help-about');
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'hidden' });

    // The same menu: the guides opening in another tab, the shortcuts.
    await brand.click();
    const links = bar.locator('.dropdown a[data-link]');
    expect(await links.count()).toBeGreaterThan(5);
    expect(await links.evaluateAll((as) => as.every((a) => (a as HTMLAnchorElement).target === '_blank'))).toBe(true);
    // la-gram's documentation first: the published one, wherever la-gram runs — the alpha's from an alpha build.
    const published = /^https:\/\/app\.linked\.archi\/la-gram(-alpha)?\/docs\//;
    expect(await links.first().getAttribute('data-link')).toBe('la-gram-docs');
    expect(await links.first().evaluate((a) => (a as HTMLAnchorElement).href)).toMatch(new RegExp(`${published.source}$`));
    await bar.locator('.dropdown [data-command="shortcuts"]').click();
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-dialog-title').innerText()).toBe('Keyboard shortcuts');
    expect(await dialog.locator('kbd').count()).toBeGreaterThan(10);
    expect(await dialog.locator('.la-details-links a').getAttribute('href')).toMatch(new RegExp(`${published.source}reference/keyboard/$`));
    await session.screenshot('help-shortcuts');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    // Download the desktop app: a link for each platform's, on app.linked.archi.
    await brand.click();
    await bar.locator('.dropdown [data-command="download"]').click();
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-dialog-title').innerText()).toBe('Download the desktop app');
    const apps = dialog.locator('.la-details-links a[href^="https://app.linked.archi/la-gram/downloads/la-gram-"]');
    expect(await apps.count()).toBe(5);
    expect(await apps.evaluateAll((as) => as.every((a) => (a as HTMLAnchorElement).target === '_blank'))).toBe(true);
    await session.screenshot('help-download');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    findings.push("icon by the name, title by the model, the name's menu: About (version, licence, built with), the shortcuts, the guides: ok");
  }, 90_000);
});

describe('the RDF panel', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  it('is hidden by default, and the toolbar toggle shows the model as Turtle', async () => {
    const panel = page.locator('rdf-panel');
    expect(await panel.isVisible()).toBe(false);
    const toggle = page.locator('app-toolbar button[data-command="toggle-rdf"]');
    expect(await toggle.getAttribute('aria-pressed')).toBe('false');

    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    await toggle.click();
    await panel.waitFor({ state: 'visible' });
    expect(await toggle.getAttribute('aria-pressed')).toBe('true');
    const code = panel.locator('.code');
    // The open view, by default: its shapes are there.
    expect(await panel.locator('select.scope').inputValue()).toBe('view');
    await until(async () => (await code.innerText()).includes('arch-vis:ArchNode'), 'the Turtle text');
    expect(await code.innerText()).toContain('@prefix am4:');
    const box = await panel.boundingBox();
    expect(box!.width).toBeGreaterThan(250); // a real column, not a sliver

    // Renaming on the canvas side shows up in the Turtle.
    const [actor] = (await model(page)).actors;
    await page.evaluate((iri) => {
      (window as any).__LA_GRAM_APP__.components.eventBus.emit('property-edited', {
        elementIri: iri,
        property: 'http://www.w3.org/2004/02/skos/core#prefLabel',
        value: 'Renamed in the model',
      });
    }, actor);
    await until(async () => (await code.innerText()).includes('Renamed in the model'), 'the refreshed Turtle');

    // Clicking the element's statements selects it on the canvas.
    await panel.locator(`.rdf-block[data-subject="${actor}"]`).first().click();
    await until(
      () =>
        page.evaluate(
          (iri) =>
            ((window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('selection').get() as any[]).some(
              (e) => e.id === iri,
            ),
          actor,
        ),
      'the canvas selection',
    );
    expect(await panel.locator('.rdf-block.selected').count()).toBeGreaterThan(0);
    await session.screenshot('workbench-rdf-panel');

    // Its group's ⤢ lays the panel over the whole workspace; Esc puts it back.
    const narrow = (await panel.boundingBox())!.width;
    await maximize(page, 'rdf');
    await until(async () => (await panel.boundingBox())!.width > narrow * 2, 'the maximized panel');
    expect(await isMaximized(page, 'rdf')).toBe(true);
    await page.keyboard.press('Escape');
    await until(async () => Math.abs((await panel.boundingBox())!.width - narrow) < 2, 'the restored panel');

    await panel.locator('button.close').click();
    await panel.waitFor({ state: 'hidden' });
    findings.push('RDF panel: hidden by default, toggle, live refresh, block → selection: ok');
  });

  it('keeps its header inside the panel, × at the end of its first row, at its first width and its narrowest (WB-DD-15)', async () => {
    const panel = page.locator('rdf-panel');
    await page.locator('app-toolbar button[data-command="toggle-rdf"]').click();
    await panel.waitFor({ state: 'visible' });
    // Dragged by its edge to each width, and back.
    const widthNow = async () => (await panelBox(page, 'rdf')).width;
    const first = await widthNow();
    for (const width of [440, 280]) {
      await resizePanel(page, 'rdf', width - (await widthNow()));
      await until(async () => Math.abs((await panel.boundingBox())!.width - width) < 8, `the panel at ${width} px`);
      const header = await panel.evaluate((el) => {
        const root = el.shadowRoot!;
        const bar = root.querySelector<HTMLElement>('.header')!;
        const box = el.getBoundingClientRect();
        const middle = (selector: string) => {
          const r = root.querySelector(selector)!.getBoundingClientRect();
          return r.top + r.height / 2;
        };
        return {
          overflow: bar.scrollWidth - bar.clientWidth,
          outside: [...bar.querySelectorAll('select, label, button')]
            .map((c) => ({ name: c.textContent!.trim() || c.className, r: c.getBoundingClientRect() }))
            .filter(({ r }) => r.left < box.left - 0.5 || r.right > box.right + 0.5)
            .map(({ name }) => name),
          docked: [Boolean(root.querySelector('.title')), Boolean(root.querySelector('button.maximize'))],
          first: middle('select.format'),
          close: middle('button.close'),
        };
      });
      // Before the controls wrapped, Download ran past the edge and ⤢ and × out of sight at 440 px. In the dock, the
      // tab names the panel and its group's ⤢ lays it over the workspace: its own title and ⤢ are gone (WB-DD-15).
      expect(header.overflow, `${width} px`).toBeLessThanOrEqual(0);
      expect(header.outside, `${width} px`).toEqual([]);
      expect(header.docked, `${width} px`).toEqual([false, false]);
      expect(Math.abs(header.close - header.first), `${width} px`).toBeLessThan(3);
    }
    await session.screenshot('workbench-rdf-panel-narrow');
    await resizePanel(page, 'rdf', first - (await widthNow()));
    await panel.locator('button.close').click();
    await panel.waitFor({ state: 'hidden' });
    findings.push('RDF panel: the header inside the panel at 440 and 280 px, × on its first row: ok');
  });

  it('writes the model by its prefixes, one per kind (DD-41); Model settings moves it into another namespace', async () => {
    const panel = page.locator('rdf-panel');
    await page.locator('app-toolbar button[data-command="toggle-rdf"]').click();
    await panel.waitFor({ state: 'visible' });
    const code = panel.locator('.code');
    // The whole model, as Save writes it.
    await panel.locator('select.scope').selectOption('model');
    await until(async () => /^m:model a arch:Model;/m.test(await code.innerText()), 'm:model in the Turtle');
    expect(await code.innerText()).toMatch(/@prefix m: <https:\/\/example\.org\/archimate\/[0-9a-f-]{36}\/>\./);
    expect(await code.innerText()).toMatch(/^me:[0-9a-f-]{36} a am4:BusinessActor;/m);

    // The model name opens Model settings: name, namespace, prefix, and whether to move.
    await page.locator('app-toolbar button.model-name').click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor();
    expect(await dialog.locator('#la-form-rename').isChecked()).toBe(true);
    await dialog.locator('#la-form-prefix').fill('skos');
    await dialog.locator('button.primary').click();
    // A prefix that already stands for another namespace is refused in place.
    await until(async () => (await dialog.locator('.la-dialog-error').innerText()).includes('already stands for'), 'the error');
    await session.screenshot('workbench-model-settings');
    await dialog.locator('#la-form-namespace').fill('https://acme.com/ea/crm/');
    await dialog.locator('#la-form-prefix').fill('crm');
    await dialog.locator('button.primary').click();
    await dialog.waitFor({ state: 'detached' });

    await until(async () => (await code.innerText()).includes('@prefix crm: <https://acme.com/ea/crm/>.'), 'the new prefix');
    const text = await code.innerText();
    expect(text).toMatch(/^crm:model a arch:Model;/m);
    expect(text).toMatch(/^crme:[0-9a-f-]{36} a am4:BusinessActor;/m);
    expect(text).not.toContain('example.org');
    // The same view is open, under its new IRI, with its shape.
    const state = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return { view: app.session.activeViewIri as string, nodes: app.components.viewManager.getNodes(app.session.activeViewIri).length };
    });
    expect(state.view).toMatch(/^https:\/\/acme\.com\/ea\/crm\/view\//);
    expect(state.nodes).toBe(1);
    expect((await model(page)).actors).toHaveLength(1);
    await session.screenshot('workbench-model-namespace');
    await panel.locator('select.scope').selectOption('view');
    findings.push('Model settings: namespace + prefix, IRIs moved, CURIEs in Turtle: ok');
  });
});

describe('the layout and the property panel', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
    // *Suggested for ‹type›* is off unless switched on (Req 3.36): on here, as the property panel's tests use it.
    await page.waitForFunction(() => Boolean((window as any).__LA_GRAM_MODULES__));
    await page.evaluate(() => (window as any).__LA_GRAM_MODULES__.set('suggestions', true));
  }, 120_000);

  const boxOf = async (selector: string) => (await page.locator(selector).first().boundingBox())!;

  it('lays out the tree left, the palette right, and Properties / Validation / SPARQL tabs under the canvas', async () => {
    await page.locator('property-panel').waitFor({ state: 'visible' });
    const tree = await boxOf('model-explorer');
    const canvas = await boxOf('.la-diagram-host');
    const palette = await boxOf('palette-panel');
    const tab = await boxOf(tabSelector('properties'));
    expect(tree.x + tree.width).toBeLessThanOrEqual(canvas.x + 1);
    expect(palette.x).toBeGreaterThanOrEqual(canvas.x + canvas.width - 1);
    expect(tab.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1);
    // The left column runs the full height: the tree, and the type guide under it.
    const column = await panelBox(page, 'model');
    expect(column.height).toBeGreaterThan(canvas.height);
    const guide = await boxOf('type-guide-panel');
    expect(guide.y).toBeGreaterThanOrEqual(tree.y + tree.height - 1);
    expect(guide.y + guide.height).toBeGreaterThan(column.y + column.height - 2);
    expect(await page.locator(tabSelector()).allInnerTexts()).toEqual([
      expect.stringMatching(/^Properties/),
      expect.stringMatching(/^Validation/),
      expect.stringMatching(/^SPARQL Query/),
      expect.stringMatching(/^Graph/),
      expect.stringMatching(/^History/),
    ]);

    // Validation: its own tab. The new model's view has no viewpoint — a Warning, listed, not counted.
    await openTab(page, 'validation');
    await page.locator('validation-panel').waitFor({ state: 'visible' });
    expect(await page.locator('property-panel').isVisible()).toBe(false);
    await until(async () => /warning/i.test(await page.locator('validation-panel .summary').innerText()), 'the viewpoint warning');
    const badge = page.locator(`${tabSelector('validation')} .badge`);
    expect(await badge.count()).toBe(0);
    // A Violation (an element without a name) is counted on the tab, and the count goes when it is fixed.
    // Not drawn in the open view, it is one more in the model — counted when the tab shows the model.
    const unnamed = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return app.components.elementManager.createElement(
        'https://meta.linked.archi/archimate4/onto#BusinessActor',
        app.session.modelIri,
      ).value as string;
    });
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.scheduleValidation());
    // Its missing name, and — a SPARQL-based principle, run in the worker with Oxigraph, as Info — that it relates to nothing.
    await until(async () => /2 more in the model/.test(await page.locator('validation-panel .summary').innerText()), 'the findings elsewhere');
    expect(await badge.count()).toBe(0);
    const scope = page.locator('validation-panel select.scope');
    await scope.selectOption('model');
    await until(async () => (await badge.count()) === 1 && (await badge.innerText()) === '1', 'the violation count');
    expect(await page.locator('validation-panel .summary').innerText()).toMatch(/1 violation/);
    await scope.selectOption('view');
    await until(async () => (await badge.count()) === 0, 'the view’s count');
    await page.evaluate((iri) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.elementManager.deleteElement(iri);
      app.scheduleValidation();
    }, unnamed);
    await until(async () => (await badge.count()) === 0, 'the count cleared');
    await openTab(page, 'sparql');
    await page.locator('sparql-editor').waitFor({ state: 'visible' });

    // The open tab folds the panel to its tabs; the canvas takes the room.
    await foldTab(page, 'sparql');
    await page.locator('sparql-editor').waitFor({ state: 'hidden' });
    await until(async () => (await boxOf('.la-diagram-host')).height > canvas.height + 150, 'the taller canvas');
    await openTab(page, 'properties');
    await page.locator('property-panel').waitFor({ state: 'visible' });

    // The tabs grow by their top edge, the palette by its left edge; both kept.
    const bottomBefore = (await panelBox(page, 'properties')).height;
    await resizePanel(page, 'properties', 100);
    const bottomAfter = (await panelBox(page, 'properties')).height;
    expect(bottomAfter).toBeGreaterThan(bottomBefore + 80);
    const paletteBefore = (await panelBox(page, 'palette')).width;
    await resizePanel(page, 'palette', 80);
    const paletteAfter = (await panelBox(page, 'palette')).width;
    expect(paletteAfter).toBeGreaterThan(paletteBefore + 60);
    // The tree grows by its right edge.
    const treeBefore = (await panelBox(page, 'model')).width;
    await resizePanel(page, 'model', 80);
    const treeAfter = (await panelBox(page, 'model')).width;
    expect(treeAfter).toBeGreaterThan(treeBefore + 60);
    await session.screenshot('workbench-layout');
    // Kept with the arrangement: the next page has them (WB-DD-7).
    const reload = async () => {
      await page.reload();
      await page.locator('palette-panel .palette-item').first().waitFor({ state: 'attached', timeout: 30_000 });
      await page.waitForFunction(() => Boolean((window as any).__LA_GRAM_APP__), undefined, { timeout: 30_000 });
    };
    await reload();
    const remembered = [(await panelBox(page, 'properties')).height, (await panelBox(page, 'palette')).width, (await panelBox(page, 'model')).width];
    expect(Math.abs(remembered[0]! - bottomAfter)).toBeLessThanOrEqual(2);
    expect(Math.abs(remembered[1]! - paletteAfter)).toBeLessThanOrEqual(2);
    expect(Math.abs(remembered[2]! - treeAfter)).toBeLessThanOrEqual(2);

    // The palette hides from the toolbar.
    const toggle = page.locator('app-toolbar button[data-command="toggle-palette"]');
    const canvasWidth = (await boxOf('.la-diagram-host')).width;
    expect(await toggle.getAttribute('aria-pressed')).toBe('true');
    await toggle.click();
    await page.locator('palette-panel').waitFor({ state: 'hidden' });
    expect(await toggle.getAttribute('aria-pressed')).toBe('false');
    await toggle.click();
    await page.locator('palette-panel').waitFor({ state: 'visible' });
    // The dock gives the canvas its width back a moment after the palette is visible.
    await until(async () => Math.abs((await boxOf('.la-diagram-host')).width - canvasWidth) <= 1, 'the canvas beside the palette');
    // So does the tree, and the canvas takes its room.
    const treeToggle = page.locator('app-toolbar button[data-command="toggle-explorer"]');
    await treeToggle.click();
    await page.locator('model-explorer').waitFor({ state: 'hidden' });
    await until(async () => (await boxOf('.la-diagram-host')).width > canvasWidth + 150, 'the wider canvas');
    await treeToggle.click();
    await page.locator('model-explorer').waitFor({ state: 'visible' });

    // Leave the defaults for whatever runs next in this browser: the arrangement reset, as Reset the panels does. A
    // record taken away would be written again as the page goes.
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.workbench.resetArrangement());
    await reload();
    findings.push(
      `layout: tree | canvas + tabs | palette; bottom ${Math.round(bottomBefore)} → ${Math.round(bottomAfter)}px, palette ${Math.round(paletteBefore)} → ${Math.round(paletteAfter)}px, tree ${Math.round(treeBefore)} → ${Math.round(treeAfter)}px; tree and palette hide: ok`,
    );
  });

  it("draws the shell in its colours, which a page may set on <app-shell> (WB-DD-12): the accent, the lines, the tab row, the text, a panel's background", async () => {
    // Continues from the test before: the panels as they are at first, the Properties tab open.
    const shell = page.locator('app-shell');
    const closedTab = page.locator(tabSelector('validation'));
    /**
     * A colour as [r, g, b, alpha], as the browser writes a settled one: rgb(), rgba(), or color(srgb …) when mixed.
     * While it changes, Chrome writes it in oklab(), the space it moves through, even at the change's last step:
     * no answer yet.
     */
    const rgba = (colour: string) => {
      if (!/^(rgba?\(|color\(srgb )/.test(colour)) return undefined;
      const [r, g, b, alpha = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number);
      const scale = colour.startsWith('color(') ? 255 : 1;
      return [Math.round(r! * scale), Math.round(g! * scale), Math.round(b! * scale), alpha];
    };
    const colours = () =>
      page.evaluate(() => {
        const root = document.querySelector('app-shell')!.shadowRoot!;
        const group = (id: string) => root.querySelector(`.dv-groupview[data-panels~="${id}"]`)!;
        const [open, closed] = ['.tab[data-tab="properties"]', '.tab[data-tab="validation"]'].map((s) => getComputedStyle(root.querySelector(s)!));
        const row = getComputedStyle(group('properties').querySelector('.dv-tabs-and-actions-container')!);
        // The line between two groups: dockview's, before each in a row but its first. The tabs' is under the views;
        // the views' column's is right of the tree; the palette's left of the palette.
        const line = (view: Element) => getComputedStyle(view, '::before').backgroundColor;
        const viewOf = (id: string) => group(id).closest('.dv-view')!;
        return {
          accent: [open!.color, open!.borderBottomColor],
          text: closed!.color,
          row: row.backgroundColor,
          lines: [row.borderBottomColor, line(viewOf('properties')), line(viewOf('views').parentElement!.closest('.dv-view')!), line(viewOf('palette'))],
          surface: getComputedStyle(group('properties')).backgroundColor,
        };
      });
    /**
     * A closed tab under the pointer, its text and background; then the sash on the tabs' top edge under it, which
     * dockview lights half a second after the pointer comes to it.
     */
    const pointedAt = async () => {
      await closedTab.hover();
      const tab = await closedTab.evaluate((t) => [getComputedStyle(t).color, getComputedStyle(t).backgroundColor]);
      const box = await panelBox(page, 'properties');
      const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y) };
      await page.mouse.move(at.x, at.y);
      const sash = () =>
        page.evaluate(({ x, y }) => {
          const under = document.querySelector('app-shell')!.shadowRoot!.elementFromPoint(x, y)!;
          return [under.className, getComputedStyle(under).backgroundColor];
        }, at);
      let handle: number[] | undefined;
      await until(async () => {
        const [name, colour] = await sash();
        handle = rgba(colour!);
        return /\bdv-sash\b/.test(name!) && handle?.[3] === 0.25;
      }, 'the sash lit');
      return { tab, handle };
    };
    /** Set on <app-shell>, as a page would; an empty value takes one off. */
    const paint = (theme: Record<string, string>) =>
      shell.evaluate((el, t) => {
        for (const [name, value] of Object.entries(t)) {
          if (value) (el as HTMLElement).style.setProperty(`--la-${name}`, value);
          else (el as HTMLElement).style.removeProperty(`--la-${name}`);
        }
      }, theme);

    // The shell's own: the colours it had before they were named.
    const own = {
      accent: ['rgb(26, 115, 232)', 'rgb(26, 115, 232)'],
      text: 'rgb(95, 99, 104)',
      row: 'rgb(248, 249, 250)',
      lines: Array(4).fill('rgb(218, 220, 224)'),
      surface: 'rgb(255, 255, 255)',
    };
    expect(await colours()).toEqual(own);
    expect(await pointedAt()).toEqual({ tab: ['rgb(32, 33, 36)', 'rgb(241, 243, 244)'], handle: [26, 115, 232, 0.25] });

    // A page's: each part follows its colour, and the handle the accent.
    const theme = {
      accent: 'rgb(0, 128, 0)',
      line: 'rgb(1, 2, 3)',
      'tab-row': 'rgb(4, 5, 6)',
      'tab-row-hover': 'rgb(7, 8, 9)',
      text: 'rgb(10, 11, 12)',
      'text-muted': 'rgb(13, 14, 15)',
      surface: 'rgb(16, 17, 18)',
    };
    await paint(theme);
    expect(await colours()).toEqual({
      accent: [theme.accent, theme.accent],
      text: theme['text-muted'],
      row: theme['tab-row'],
      lines: Array(4).fill(theme.line),
      surface: theme.surface,
    });
    expect(await pointedAt()).toEqual({ tab: [theme.text, theme['tab-row-hover']], handle: [0, 128, 0, 0.25] });

    // Taken off, the shell's own again.
    await paint(Object.fromEntries(Object.keys(theme).map((name) => [name, ''])));
    expect(await colours()).toEqual(own);
    findings.push("shell colours: its own as before; a page's set on <app-shell> followed by the accent, lines, tab row, text and background: ok");
  });

  it('shows the element in vertical tabs: information, properties (added here), analysis, views', async () => {
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const [actor] = (await model(page)).actors;
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), actor);
    const panel = page.locator('property-panel');
    const openVtab = (id: string) => panel.locator(`.vtab[data-tab="${id}"]`).click();
    const labels = async () =>
      (await panel.locator('.pane li.property-row .property-label').allInnerTexts()).map((t) => t.trim().split(/\s/)[0]);

    // Vertical tabs on the left, with counts; the information tab: ID, type, model, name, definition.
    await openVtab('info');
    await until(async () => (await labels()).includes('Name'), 'the element’s fields');
    expect((await panel.locator('.vtab .vtab-name').allInnerTexts()).map((t) => t.trim())).toEqual([
      'Element information',
      'Properties',
      'Analysis',
      'Appears in views',
      // Its own looks and pictures by presentation, picked in the tree too.
      'Appearance',
      'Image',
    ]);
    // Its Appearance tab, picked in the tree: its own look, folded, and no placement's fields.
    await openVtab('appearance');
    const looksFold = panel.locator('.pane .concept-looks .presentation-fold[data-fold="looks"]');
    await looksFold.waitFor({ state: 'attached' });
    expect((await looksFold.locator('summary').innerText()).replace(/\s+/g, ' ').trim()).toMatch(/^.+’s look 0 of \d+ set$/);
    expect(await looksFold.evaluate((details) => (details as HTMLDetailsElement).open)).toBe(false);
    expect(await panel.locator('.pane .appearance-field').count()).toBe(0);
    await openVtab('info');
    await until(async () => (await labels()).includes('Name'), 'the element’s fields again');
    expect(await panel.locator('.pane .concept-looks').count()).toBe(0);
    // Its fields, then when it was last changed, by whom and with which la-gram — read-only (Req 9.16) — by their
    // first words; its names for each audience (the metamodel's presentation contexts) folded between them.
    expect(await labels()).toEqual(['ID', 'Type', 'Model', 'Name', 'Definition', 'Last']);
    const namesFold = panel.locator('.presentation-fold[data-fold="names"]');
    expect((await namesFold.locator('summary').innerText()).replace(/\s+/g, ' ').trim()).toMatch(/^Names by presentation 0 of \d+ set$/);
    expect(await namesFold.evaluate((details) => (details as HTMLDetailsElement).open)).toBe(false);
    expect(await panel.locator('.pane .context-name').first().isVisible()).toBe(false);
    const changed = panel.locator('.pane [data-provenance="changed"]');
    expect(await changed.innerText()).toMatch(/^\d{1,2} \w{3} \d{4}, \d\d:\d\d · with la-gram \d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
    expect(await panel.locator('.pane li.provenance-row input, .pane li.provenance-row textarea').count()).toBe(0);
    // Named, not by IRI: the model by its name, the ID by its short identifier; a click shows the IRIs.
    const modelRow = panel.locator('.pane li.property-row', { has: page.locator('.field-name', { hasText: 'Model' }) });
    expect(await modelRow.locator('.named').innerText()).not.toMatch(/^https?:/);
    await modelRow.locator('.named').click();
    expect(await modelRow.locator('.iris dd').allInnerTexts()).toEqual([
      'https://meta.linked.archi/core#inModel',
      await page.evaluate(() => (window as any).__LA_GRAM_APP__.session.modelIri as string),
    ]);
    await modelRow.locator('.field-name').click();
    expect(await modelRow.locator('.iris').count()).toBe(0);

    // Under the model tree, in the left panel: what the ontology and the taxonomy say about the type.
    const guide = page.locator('type-guide-panel');
    await until(async () => (await guide.locator('.header .title').innerText()) === 'About Business Actor', 'the guide');
    const tree = (await page.locator('model-explorer').boundingBox())!;
    const guideBox = (await guide.boundingBox())!;
    expect(guideBox.y).toBeGreaterThanOrEqual(tree.y + tree.height - 1); // under the tree
    expect(Math.abs(guideBox.x - tree.x)).toBeLessThanOrEqual(1); // in the same column
    expect(await guide.locator('.definition').innerText()).toBe(
      'A business actor represents a business entity that is capable of performing behavior.',
    );
    expect(await guide.locator('details[data-section="guidance"] p').count()).toBe(4);
    expect(await guide.locator('details[data-section="classification"]').innerText()).toMatch(/Business Domain/);
    await session.screenshot('workbench-type-guide');
    // A type in the same group opens its own page; ← comes back.
    await guide.locator('.members a', { hasText: 'Business Interface' }).first().click();
    await until(async () => /Business Interface/.test(await guide.locator('.type').innerText()), 'the Business Interface page');
    await guide.locator('.back a').click();
    await until(async () => /Business Actor/.test(await guide.locator('.type').innerText()), 'back to Business Actor');
    // Picking a type in the palette shows that type — before anything is created;
    // Esc drops the create gesture, and nothing is added.
    const before = (await model(page)).actors.length;
    await page.locator('palette-panel .palette-item[data-iri$="#BusinessInterface"]').click();
    await until(async () => (await guide.locator('.header .title').innerText()) === 'About Business Interface', 'the picked type');
    expect(await guide.locator('.definition').innerText()).toMatch(/^A business interface represents a point of access/);
    await page.keyboard.press('Escape');
    await page.mouse.click(700, 500);
    expect((await model(page)).actors.length).toBe(before);
    expect(
      await page.evaluate(() => {
        const store = (window as any).__LA_GRAM_APP__.components.store;
        return store.getQuads(null, { termType: 'NamedNode', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' }, {
          termType: 'NamedNode',
          value: 'https://meta.linked.archi/archimate4/onto#BusinessInterface',
        }).length as number;
      }),
    ).toBe(0);
    // Selecting a concept again shows its own type.
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), actor);
    await until(async () => (await guide.locator('.header .title').innerText()) === 'About Business Actor', 'the selection’s type again');

    // It folds to its header, and the tree takes the room.
    await guide.locator('.header').click();
    await until(async () => ((await page.locator('model-explorer').boundingBox())!.height > tree.height + 150), 'the taller tree');
    await guide.locator('.header').click();
    await until(async () => (await guide.locator('.body').isVisible()), 'the guide again');
    expect(await panel.locator('li.id-row .named').innerText()).toBe(actor.slice(actor.search(/[^/#]+$/)));
    await panel.locator('li.id-row .named').click();
    expect(await panel.locator('li.id-row .iris dd').innerText()).toBe(actor);
    const side = (await panel.locator('.side').boundingBox())!;
    const pane = (await panel.locator('.pane').boundingBox())!;
    expect(side.x + side.width).toBeLessThanOrEqual(pane.x + 1); // tabs on the left

    // The definition is listed under the name, empty, to be filled in; emptying it removes it again.
    const definitions = async () =>
      page.evaluate(
        (iri) =>
          (window as any).__LA_GRAM_APP__.components.store.getQuads(
            { termType: 'NamedNode', value: iri },
            { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#definition' },
          ).map((q: any) => q.object.value) as string[],
        actor,
      );
    const definition = panel.locator('.pane li.property-row textarea');
    expect(await definition.getAttribute('placeholder')).toBe('Add a definition…');
    await definition.fill('Serves customers at the counter.');
    await definition.press('Tab');
    await until(async () => (await definitions()).length === 1, 'the definition');
    expect(await definitions()).toEqual(['Serves customers at the counter.']);
    await session.screenshot('workbench-property-panel-added');
    await panel.locator('.pane li.property-row textarea').fill('');
    await panel.locator('.pane li.property-row textarea').press('Tab');
    await until(async () => (await definitions()).length === 0, 'the definition removed');
    expect(await labels()).toContain('Definition');

    // The Properties tab: + Add property opens a row; a name typed in its picker that no vocabulary has is a custom
    // property — a schema:PropertyValue, as the converters write one (Req 3.28); Enter in the value adds it and closes
    // the row, focus back on + Add property.
    await openVtab('properties');
    const addProperty = panel.locator('button.add-property');
    // The add row's: a custom property's details have a picker of their own (Req 3.35).
    const picker = panel.locator('.add-row property-picker input');
    for (const [name, value] of [
      ['Owner', 'Team A'],
      ['Cost', '100'],
    ]) {
      await addProperty.click();
      await picker.fill(name);
      expect(await panel.locator('property-picker .option.new .name').getAttribute('data-prefix')).toBe('＋ Custom property: ');
      await picker.press('Enter');
      await panel.locator('.add-row .new-value').fill(value);
      await panel.locator('.add-row .new-value').press('Enter');
      await panel.locator('.add-row').waitFor({ state: 'detached' });
    }
    // Once the key is done: moved while it is handled, the same Enter would press the button.
    await until(async () => addProperty.evaluate((button) => button.matches(':focus')), 'the focus back on + Add property');
    await until(async () => (await labels()).includes('Cost'), 'the added properties');
    // With the two dates la-gram keeps as the element is edited, shown and saved as any property (Req 9.16).
    expect(await labels()).toEqual(['Created', 'Modified', 'Cost', 'Owner']);
    expect(await panel.locator('.vtab[data-tab="properties"] .count').innerText()).toBe('4');
    // A custom property's values on a concept: its pairs' schema:value, by its schema:name — with each pair's IRI and
    // whether its value is plain text.
    const CUSTOM = 'https://schema.org/additionalProperty';
    const pairsOf = (iri: string, name: string) =>
      page.evaluate(
        ([subject, n, custom]) => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          const node = (value: string) => ({ termType: 'NamedNode', value });
          return store
            .getQuads(node(subject), node(custom))
            .map((q: any) => q.object)
            .filter((pair: any) => store.getQuads(pair, node('https://schema.org/name')).some((q: any) => q.object.value === n))
            .flatMap((pair: any) =>
              store.getQuads(pair, node('https://schema.org/value')).map((q: any) => ({ pair: pair.value, value: q.object.value, datatype: q.object.datatype?.value })),
            )
            .sort((a: any, b: any) => a.value.localeCompare(b.value));
        },
        [iri, name, CUSTOM],
      );
    const customValues = async (iri: string, name: string) => (await pairsOf(iri, name)).map((p: { value: string }) => p.value);
    const [ownerPair] = await pairsOf(actor, 'Owner');
    expect(ownerPair).toMatchObject({ value: 'Team A', datatype: 'http://www.w3.org/2001/XMLSchema#string' });
    // Named as the converters name it: under the element, by a digest of what it says.
    expect(ownerPair!.pair.startsWith(actor)).toBe(true);
    expect(ownerPair!.pair.slice(actor.length)).toMatch(/^\/property\/[0-9a-f]{20}$/);
    const ns = await page.evaluate(() => (window as any).__LA_GRAM_APP__.session.namespace().namespace as string);
    expect(
      await page.evaluate(
        ([iri, p]) => (window as any).__LA_GRAM_APP__.components.store.getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: p }).length,
        [actor, `${ns}owner`],
      ),
    ).toBe(0);
    // A row a value: its name, its value, and a bin shown when the row is pointed at.
    const costRow = panel.locator('.pane li.compact-row', { has: page.locator('.field-name', { hasText: 'Cost' }) });
    const bin = costRow.locator('button.remove');
    expect(await bin.evaluate((b) => getComputedStyle(b).opacity)).toBe('0');
    await costRow.hover();
    await until(async () => (await bin.evaluate((b) => getComputedStyle(b).opacity)) === '1', 'the bin shown');
    expect(await bin.getAttribute('aria-label')).toBe('Remove Cost: 100');
    await session.screenshot('workbench-property-tabs');
    // A single value has + before its bin, shown as the bin is: it opens a row under it as the add row is, for the
    // property — its value, Add and × — and Add adds the value: the property's values a group now, the focus on its
    // + Add a value.
    const addAnother = costRow.locator('button.add-another');
    expect(await addAnother.getAttribute('aria-label')).toBe('Add a value of Cost');
    expect(await addAnother.evaluate((b) => getComputedStyle(b).opacity)).toBe('1');
    const [plusX, binX] = await Promise.all([addAnother.boundingBox(), bin.boundingBox()]);
    expect(plusX!.x).toBeLessThan(binX!.x);
    await addAnother.click();
    const costAdding = panel.locator(`.pane li.add-value-row[data-key="${CUSTOM} Cost"]`);
    expect(await costAdding.locator('.add-actions button').allInnerTexts()).toEqual(['Add', '×']);
    await costAdding.locator('input.new-value').fill('200');
    await session.screenshot('workbench-property-add-value');
    await costAdding.locator('button.add').click();
    const costs = () => customValues(actor, 'Cost');
    await until(async () => (await costs()).length === 2, 'the second cost');
    expect(await costs()).toEqual(['100', '200']);
    const addCost = panel.locator(`.pane li.add-value-row[data-key="${CUSTOM} Cost"] button.add-value`);
    await until(async () => addCost.evaluate((button) => button.matches(':focus')), 'the focus on + Add a value');
    expect(await costRow.locator('.value-count').innerText()).toBe('2');
    expect(await costRow.locator('button.add-another').count()).toBe(0);

    // Its name, clicked, shows itself as a field before the IRIs (Req 3.29), and what to convert it to (Req 3.35): Esc
    // puts it back; Enter renames the property — both values, each pair kept — in one step, undone.
    await costRow.locator('button.field-name').click();
    const rename = costRow.locator('input.rename-custom');
    expect(await rename.inputValue()).toBe('Cost');
    expect(await costRow.locator('.iris dt').allInnerTexts()).toEqual(['Name', 'Convert to', 'Property IRI', 'Property value IRI']);
    await rename.fill('Wrong');
    await rename.press('Escape');
    expect(await rename.inputValue()).toBe('Cost');
    const costPairs = (await pairsOf(actor, 'Cost')).map((p: { pair: string }) => p.pair);
    await rename.fill('Cost (EUR)');
    await session.screenshot('workbench-property-rename');
    await rename.press('Enter');
    await until(async () => (await customValues(actor, 'Cost (EUR)')).length === 2, 'the property renamed');
    expect((await pairsOf(actor, 'Cost (EUR)')).map((p: { pair: string }) => p.pair)).toEqual(costPairs);
    expect(await customValues(actor, 'Cost')).toEqual([]);
    const fieldNames = () => panel.locator('.pane li.property-row button.field-name').allInnerTexts();
    await until(async () => (await fieldNames()).includes('Cost (EUR)'), 'the new name listed');
    expect(await panel.locator(`.pane li.property-row[data-key="${CUSTOM} Cost (EUR)"]`).count()).toBe(2);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await customValues(actor, 'Cost')).length === 2, 'the rename undone');
    await until(async () => (await fieldNames()).includes('Cost'), 'the name back');
    await costRow.locator('button.field-name').click();
    expect(await costRow.locator('input.rename-custom').count()).toBe(0);

    // The list: what applies to a Business Actor, what the model uses, documentation; More folded; no geometry.
    await addProperty.click();
    await picker.click();
    const list = panel.locator('property-picker .list');
    await list.waitFor();
    const groups = await list.locator('.group').allInnerTexts();
    expect(groups.slice(0, 3)).toEqual(['FOR BUSINESS ACTOR', 'USED IN THIS MODEL', 'DOCUMENTATION']);
    expect(groups[3]).toMatch(/^MORE \(\d+\)/);
    const options = await list.locator('.option').allInnerTexts();
    expect(options.some((o) => /bounds|point-x|fillColor|unqualifiedForm|skos:definition|dcterms:description/.test(o))).toBe(false);
    // The custom properties the model has, by name, under schema:additionalProperty.
    const owners = list.locator(`.option[data-iri="${CUSTOM} Owner"]`);
    expect(await owners.locator('.iri').innerText()).toBe('schema:additionalProperty');
    // Each group by the prefixed name shown under each entry — an IRI no prefix covers after them — then by name:
    // dcterms:created before the custom Cost, then Owner.
    const groupsShown = await list.evaluate((l) => {
      const found: string[][] = [];
      for (const child of l.querySelectorAll('.group, .option')) {
        if (child.classList.contains('group')) found.push([]);
        else found.at(-1)?.push(child.querySelector('.iri')?.textContent?.trim() ?? '');
      }
      return found.filter((g) => g.length > 0);
    });
    expect(groupsShown.length).toBeGreaterThanOrEqual(3);
    const whole = (c: string) => (/^[a-z][\w.-]*:\/\//i.test(c) ? 1 : 0);
    for (const shown of groupsShown) {
      expect(shown).toEqual([...shown].sort((a, b) => whole(a) - whole(b) || a.localeCompare(b)));
    }
    const names = (await list.locator('.option .name').allInnerTexts()).map((n) => n.trim());
    expect(names.indexOf('Created')).toBeGreaterThanOrEqual(0);
    expect(names.indexOf('Created')).toBeLessThan(names.indexOf('Cost'));
    expect(names.indexOf('Cost')).toBeLessThan(names.indexOf('Owner'));
    // The name reads first; the prefixed IRI is quieter.
    const [nameColor, curieColor] = await list.locator('.option').first().evaluate((o) => [
      getComputedStyle(o.querySelector('.name')!).color,
      getComputedStyle(o.querySelector('.iri')!).color,
    ]);
    expect(nameColor).toBe('rgb(32, 33, 36)');
    expect(curieColor).toBe('rgb(128, 134, 139)');
    await session.screenshot('workbench-property-picker');
    // Esc closes the list first, then leaves the row.
    await picker.press('Escape');
    expect(await panel.locator('.add-row').count()).toBe(1);
    await picker.press('Escape');
    await panel.locator('.add-row').waitFor({ state: 'detached' });

    // A link's value is picked from the model by name — here, the view — and shown by it.
    await addProperty.click();
    await picker.fill('rdfs:seeAlso');
    await picker.press('Enter');
    const linkValue = panel.locator('.add-row named-picker.link-value input[type="text"]');
    await linkValue.fill('Default');
    const viewIri = await page.evaluate(() => (window as any).__LA_GRAM_APP__.session.activeViewIri as string);
    await panel.locator(`.add-row named-picker.link-value .option[data-iri="${viewIri}"]`).click();
    await panel.locator('.add-row button.add').click();
    const seeAlso = panel.locator('.pane li.property-row', { has: page.locator('.field-name', { hasText: 'See also' }) });
    await until(async () => (await seeAlso.count()) === 1, 'the link');
    expect(await seeAlso.locator('.named').innerText()).toBe('Default View');
    const linked = await page.evaluate(
      ([iri, p]) =>
        (window as any).__LA_GRAM_APP__.components.store
          .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: p })
          .map((q: any) => [q.object.termType, q.object.value]),
      [actor, 'http://www.w3.org/2000/01/rdf-schema#seeAlso'],
    );
    expect(linked).toEqual([['NamedNode', viewIri]]);

    // A property from a vocabulary that is not loaded, typed as its IRI, with an address: a link. Another actor is
    // offered it in Suggested for Business Actor (below), as any concept is under Add a property…'s Used in this model.
    await addProperty.click();
    await picker.fill('https://schema.org/about');
    await picker.press('Enter');
    await panel.locator('.add-row .new-value').fill('https://example.org/topics/payments');
    await panel.locator('.add-row .new-value').press('Enter');
    await panel.locator('.add-row').waitFor({ state: 'detached' });
    const aboutOf = (iri: string) =>
      page.evaluate(
        ([subject, p]) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: subject }, { termType: 'NamedNode', value: p })
            .map((q: any) => [q.object.termType, q.object.value]),
        [iri, 'https://schema.org/about'],
      );
    await until(async () => (await aboutOf(actor)).length === 1, 'schema:about added');
    expect(await aboutOf(actor)).toEqual([['NamedNode', 'https://example.org/topics/payments']]);

    // Suggested for Business Actor: a second actor is offered what the first has, folded at first. How many of the
    // model's actors have it shows when its row is pointed at, or its name clicked, which shows its IRI too.
    await dropActor(page, 560, 200);
    await until(async () => (await model(page)).actors.length === 2, 'the second actor');
    const other = (await model(page)).actors.find((a) => a !== actor)!;
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), other);
    await openVtab('properties');
    const fold = panel.locator('details[data-fold="suggested"]');
    await fold.waitFor();
    expect(await fold.locator('summary .fold-title').innerText()).toBe('Suggested for Business Actor');
    expect(await fold.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    await fold.locator('summary').click();
    const suggested = (name: string) => fold.locator('li.suggested-row', { has: page.locator('.suggested-name', { hasText: name }) });
    const ownerUsage = suggested('Owner').locator('.usage');
    expect(await ownerUsage.isVisible()).toBe(false);
    await suggested('Owner').hover();
    await until(() => ownerUsage.isVisible(), 'how many have it, the row pointed at');
    expect(await ownerUsage.innerText()).toBe('on 1 of 2');
    await suggested('Cost').locator('.suggested-name').click();
    expect(await suggested('Cost').locator('.iris dd').allInnerTexts()).toEqual([CUSTOM, 'Cost']);
    await page.mouse.move(0, 0);
    expect(await ownerUsage.isVisible()).toBe(false);
    expect(await suggested('Cost').locator('.usage').innerText()).toBe('on 1 of 2');
    expect(await suggested('See also').locator('named-picker.suggested-value').count()).toBe(1);
    // schema:about, from outside the loaded vocabularies, as the first actor has it — and in the list too.
    expect(await suggested('About').locator('.usage').textContent()).toBe('on 1 of 2');
    // A link, as the model has it: the address the first actor links to is proposed first.
    const aboutValue = suggested('About').locator('named-picker.suggested-value.link-value');
    await aboutValue.locator('input[type="text"]').click();
    const aboutProposal = aboutValue.locator('.list .option[data-iri="https://example.org/topics/payments"]');
    await aboutProposal.waitFor();
    expect(await aboutProposal.locator('.note').innerText()).toBe('on 1 of 2');
    await page.keyboard.press('Escape');
    await addProperty.click();
    await picker.click();
    await panel.locator('property-picker .list').waitFor();
    const aboutOption = panel.locator('property-picker .list .option[data-iri="https://schema.org/about"]');
    expect(await aboutOption.count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await panel.locator('.add-row').waitFor({ state: 'detached' });
    // Is abstract is a boolean, as its range says: true or false.
    expect(await suggested('Is abstract').locator('select.suggested-value option').allInnerTexts()).toEqual(['Choose…', 'true', 'false']);
    // Nothing of the fold counts as a property the actor has.
    expect(await labels()).toEqual(['Created', 'Modified']);
    // Owner proposes what the other actor has, with how many have it; a value typed is a new one. It moves up into
    // the list, and focus goes on to the next suggestion.
    const ownerValue = suggested('Owner').locator('named-picker.proposed-value input[type="text"]');
    await ownerValue.click();
    const proposal = suggested('Owner').locator('named-picker .list .option').first();
    await proposal.waitFor();
    expect(await proposal.locator('.name').innerText()).toBe('Team A');
    expect(await proposal.locator('.note').innerText()).toBe('on 1 of 2');
    await session.screenshot('workbench-property-proposed');
    await ownerValue.fill('Team B');
    await ownerValue.press('Enter');
    await until(async () => (await labels()).includes('Owner'), 'the owner added');
    expect(await suggested('Owner').count()).toBe(0);
    await until(async () => (await fold.locator('.suggested-value:focus').count()) === 1, 'the focus on the next suggestion');
    // Here a link, searched for: focused, its list stays closed until typed in.
    expect(await suggested('See also').locator('named-picker.suggested-value:focus').count()).toBe(1);
    expect(await suggested('See also').locator('.list').count()).toBe(0);
    // Each row has Add, shown as a bin is: it adds what the value holds — here an address typed, which leaving the
    // field does not add. With nothing in the value, it puts the focus there.
    const seeAlsoAdd = suggested('See also').locator('button.add-suggested');
    expect(await seeAlsoAdd.getAttribute('aria-label')).toBe('Add See also');
    expect(await suggested('Is abstract').locator('button.add-suggested').evaluate((b) => getComputedStyle(b).opacity)).toBe('0');
    await suggested('Is abstract').locator('button.add-suggested').click();
    await until(async () => (await suggested('Is abstract').locator('select.suggested-value:focus').count()) === 1, 'the focus on the empty value');
    await suggested('See also').locator('named-picker.suggested-value input[type="text"]').fill('https://example.org/wiki/clerk');
    await seeAlsoAdd.click();
    const seeAlsoOther = () =>
      page.evaluate(
        ([iri, p]) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: p })
            .map((q: any) => [q.object.termType, q.object.value]),
        [other, 'http://www.w3.org/2000/01/rdf-schema#seeAlso'],
      );
    await until(async () => (await seeAlsoOther()).length === 1, 'the address added with Add');
    expect(await seeAlsoOther()).toEqual([['NamedNode', 'https://example.org/wiki/clerk']]);
    expect(await suggested('See also').count()).toBe(0);
    const valuesOf = (p: string) =>
      page.evaluate(
        ([iri, predicate]) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: predicate })
            .map((q: any) => [q.object.value, q.object.datatype?.value ?? ''])
            .sort(),
        [other, p],
      );
    expect(await customValues(other, 'Owner')).toEqual(['Team B']);
    await session.screenshot('workbench-property-suggested');
    // Chosen, Is abstract is saved as a boolean, and ticked in the list.
    await suggested('Is abstract').locator('select').selectOption('true');
    const isAbstract = 'https://meta.linked.archi/core#isAbstract';
    await until(async () => (await valuesOf(isAbstract)).length === 1, 'is abstract added');
    expect(await valuesOf(isAbstract)).toEqual([['true', 'http://www.w3.org/2001/XMLSchema#boolean']]);
    const abstractRow = panel.locator(`.pane li.property-row[data-predicate="${isAbstract}"]`);
    expect(await abstractRow.locator('input[type="checkbox"]').isChecked()).toBe(true);
    // At the start of its value's cell, as a value's text is.
    const [box, cell] = await Promise.all([abstractRow.locator('input[type="checkbox"]').boundingBox(), abstractRow.locator('.compact-value').boundingBox()]);
    expect(Math.abs(box!.x - cell!.x)).toBeLessThanOrEqual(1);

    // A property's several values are a group: its name once, with how many, and + Add a value under them. Added
    // here: the value the other actor has, proposed when the property is picked.
    await addProperty.click();
    await picker.fill('owner');
    await picker.press('Enter');
    const proposed = panel.locator('.add-row named-picker.new-value.proposed-value');
    await proposed.locator('.option', { hasText: 'Team A' }).click();
    await panel.locator('.add-row button.add').click();
    await until(async () => (await customValues(other, 'Owner')).length === 2, 'the second owner');
    const ownerRows = panel.locator(`.pane li.property-row[data-key="${CUSTOM} Owner"]`);
    expect(await ownerRows.evaluateAll((rows) => rows.map((r) => r.getAttribute('data-group')))).toEqual(['first', 'middle']);
    expect(await ownerRows.first().locator('.value-count').innerText()).toBe('2');
    expect(await labels()).toEqual(['Is', 'Created', 'Modified', 'See', 'Owner']);
    // Nothing left to propose: a plain field. Enter adds the value, and focus goes back to + Add a value.
    const addValue = panel.locator(`.pane li.add-value-row[data-key="${CUSTOM} Owner"] button.add-value`);
    await addValue.click();
    const another = panel.locator(`.pane li.add-value-row[data-key="${CUSTOM} Owner"] input.new-value`);
    await another.fill('Team C');
    await another.press('Enter');
    await until(async () => (await customValues(other, 'Owner')).length === 3, 'the third owner');
    await until(async () => addValue.evaluate((button) => button.matches(':focus')), 'the focus back on + Add a value');
    expect(await customValues(other, 'Owner')).toEqual(['Team A', 'Team B', 'Team C']);
    expect(await ownerRows.first().locator('.value-count').innerText()).toBe('3');
    await session.screenshot('workbench-property-values');

    // Owner, which the first actor has too, is renamed here or across the model (Req 3.29): chosen beside its name,
    // with how many have it. Across the model, both actors' values are renamed, each pair kept, in one step undone.
    await ownerRows.first().locator('button.field-name').click();
    const ownerScope = ownerRows.first().locator('.rename-scope');
    expect(await ownerScope.locator('label').allInnerTexts()).toEqual(['Only here', 'Across the model (2)']);
    expect(await ownerScope.locator('input[value="here"]').isChecked()).toBe(true);
    const ownerPairs = async () => [...(await pairsOf(actor, 'Owner')), ...(await pairsOf(other, 'Owner'))].map((p: { pair: string }) => p.pair);
    const ownerPairsBefore = await ownerPairs();
    await ownerRows.first().locator('input.rename-custom').fill('Steward');
    await ownerScope.locator('input[value="everywhere"]').check();
    expect(await ownerRows.first().locator('input.rename-custom').inputValue()).toBe('Steward');
    await session.screenshot('workbench-property-rename-everywhere');
    await ownerRows.first().locator('input.rename-custom').press('Enter');
    await until(async () => (await customValues(actor, 'Steward')).length === 1, 'renamed across the model');
    expect(await customValues(other, 'Steward')).toEqual(['Team A', 'Team B', 'Team C']);
    expect([...(await pairsOf(actor, 'Steward')), ...(await pairsOf(other, 'Steward'))].map((p: { pair: string }) => p.pair)).toEqual(ownerPairsBefore);
    const stewardRows = panel.locator(`.pane li.property-row[data-key="${CUSTOM} Steward"]`);
    await until(async () => (await stewardRows.count()) === 3, 'listed by the new name');
    // The choice back to Only here.
    expect(await stewardRows.first().locator('.rename-scope input[value="here"]').isChecked()).toBe(true);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await customValues(actor, 'Owner')).length === 1, 'the rename undone on the first actor');
    expect(await customValues(other, 'Owner')).toEqual(['Team A', 'Team B', 'Team C']);
    await until(async () => (await ownerRows.count()) === 3, 'listed by the old name');
    await ownerRows.first().locator('button.field-name').click();

    // A concept of another type is suggested schema:about too, which the first actor has from a vocabulary not
    // loaded; the switch above the rows leaves it out, remembered, and puts it back (Req 3.24).
    const role = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessRole', app.session.modelIri, { label: 'Clerk role' }).value as string;
    });
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), role);
    await fold.waitFor();
    expect(await fold.locator('summary .fold-title').innerText()).toBe('Suggested for Business Role');
    const outsideSwitch = fold.locator('label.suggest-outside input');
    expect(await fold.locator('label.suggest-outside').innerText()).toBe('From vocabularies not loaded, used on other types (1)');
    expect(await outsideSwitch.isChecked()).toBe(true);
    expect(await suggested('About').count()).toBe(1);
    expect(await suggested('About').locator('.usage').textContent()).toBe('on other types');
    await session.screenshot('workbench-property-suggested-outside');
    await outsideSwitch.uncheck();
    await until(async () => (await suggested('About').count()) === 0, 'left out');
    expect(await page.evaluate(() => localStorage.getItem('la-gram:suggest-outside'))).toBe('false');
    await outsideSwitch.check();
    await until(async () => (await suggested('About').count()) === 1, 'listed again');
    // No role has About: its value proposes what the model has, under Used in this model (the kernel's KD-13).
    const roleAbout = suggested('About').locator('named-picker.suggested-value.link-value');
    await roleAbout.locator('input[type="text"]').click();
    const roleProposal = roleAbout.locator('.list .option[data-iri="https://example.org/topics/payments"]');
    await roleProposal.waitFor();
    expect(await roleProposal.locator('.note').innerText()).toBe('on 1');
    expect((await roleAbout.locator('.list .group').allInnerTexts()).map((g) => g.toUpperCase())).toContain('USED IN THIS MODEL');
    await page.keyboard.press('Escape');

    // A text value's language, chosen when it is added (Req 3.33): German here; what is no tag is refused.
    await addProperty.click();
    await picker.fill('skos:note');
    await picker.press('Enter');
    const language = panel.locator('.add-row input.new-language');
    expect(await language.inputValue()).toBe('en');
    await panel.locator('.add-row input.new-value').fill('Notiz');
    await language.fill('not a tag');
    await panel.locator('.add-row button.add').click();
    expect(await language.evaluate((field) => field.matches(':focus'))).toBe(true);
    await language.fill('de');
    await session.screenshot('workbench-property-language');
    await panel.locator('.add-row button.add').click();
    const notes = () =>
      page.evaluate(
        (iri) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#note' })
            .map((q: any) => [q.object.value, q.object.language]),
        role,
      );
    await until(async () => (await notes()).length === 1, 'the note added');
    expect(await notes()).toEqual([['Notiz', 'de']]);

    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), other);
    await until(async () => (await ownerRows.count()) === 3, 'the second actor again');
    // A finding shows under the row it is about (Req 3.32): a name without a language breaks ArchiMate's element shape.
    const nameOf = () =>
      page.evaluate((iri) => {
        const store = (window as any).__LA_GRAM_APP__.components.store;
        const q = store.getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#prefLabel' })[0];
        return q.object.value as string;
      }, other);
    const otherName = await nameOf();
    const relabel = (lang: string | undefined) =>
      page.evaluate(
        ([iri, name, l]) => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          const node = (value: string) => ({ termType: 'NamedNode', value });
          const label = 'http://www.w3.org/2004/02/skos/core#prefLabel';
          store.removeQuads(store.getQuads(node(iri!), node(label)));
          const literal = l
            ? { termType: 'Literal', value: name, language: l, datatype: node('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString') }
            : { termType: 'Literal', value: name, language: '', datatype: node('http://www.w3.org/2001/XMLSchema#string') };
          store.addQuads([{ termType: 'Quad', subject: node(iri!), predicate: node(label), object: literal, graph: { termType: 'DefaultGraph', value: '' } }]);
          // Written to the store directly, as a collaborator's edit is: validated when asked.
          (window as any).__LA_GRAM_APP__.scheduleValidation();
        },
        [other, otherName, lang] as const,
      );
    await relabel(undefined);
    await openVtab('info');
    const nameFinding = panel.locator('.pane li.property-row .finding.violation');
    await until(async () => (await nameFinding.count()) > 0, 'the finding on the name');
    expect(await nameFinding.first().innerText()).toMatch(/language-tagged/);
    await session.screenshot('workbench-property-finding');
    await relabel('en');
    await until(async () => (await nameFinding.count()) === 0, 'the finding gone');
    await openVtab('properties');

    // The filter: a property with all its values, by its name, IRI or a value; Esc empties it (Req 3.31). Show IRIs puts
    // each prefixed name under its name, remembered (Req 3.30).
    const filter = panel.locator('.list-bar input.filter-properties');
    await filter.fill('team b');
    await until(async () => (await panel.locator('.pane li.property-row').count()) === 3, 'only Owner left');
    expect(await ownerRows.count()).toBe(3);
    expect(await panel.locator('.list-bar .filter-count').innerText()).toBe('1 of 5');
    await filter.press('Escape');
    await until(async () => (await panel.locator('.pane li.property-row').count()) > 3, 'all again');
    expect(await filter.inputValue()).toBe('');
    await panel.locator('.list-bar label.list-iris input').check();
    const curies = await panel.locator('.pane li.property-row .label-cell .curie').allInnerTexts();
    expect(curies).toEqual(['arch:isAbstract', 'dcterms:created', 'dcterms:modified', 'rdfs:seeAlso', 'schema:additionalProperty']);
    expect(await page.evaluate(() => localStorage.getItem('la-gram:property-list-iris'))).toBe('true');
    await session.screenshot('workbench-property-iris');
    await panel.locator('.list-bar label.list-iris input').uncheck();
    expect(await panel.locator('.pane li.property-row .label-cell').count()).toBe(0);

    // Written to the first actor straight in the store — as a collaborator's or a script's change is — while this one is
    // selected: Suggested for Business Actor counts it once the writes pause, with nothing selected again (Req 3.24).
    const nickname = 'https://example.org/ext#nickname';
    const writeNickname = (add: boolean) =>
      page.evaluate(
        ([iri, p, adding]) => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          const node = (value: string) => ({ termType: 'NamedNode', value });
          const quad = {
            termType: 'Quad',
            subject: node(iri as string),
            predicate: node(p as string),
            object: { termType: 'Literal', value: 'Clerky', language: '', datatype: node('http://www.w3.org/2001/XMLSchema#string') },
            graph: { termType: 'DefaultGraph', value: '' },
          };
          if (adding) store.addQuads([quad]);
          else store.removeQuads(store.getQuads(node(iri as string), node(p as string)));
        },
        [actor, nickname, add] as const,
      );
    await writeNickname(true);
    const nicknameRow = fold.locator(`li.suggested-row[data-predicate="${nickname}"]`);
    await until(async () => (await nicknameRow.count()) === 1, 'the other actor’s new property suggested');
    expect(await nicknameRow.locator('.usage').textContent()).toBe('on 1 of 2');
    await writeNickname(false);
    await until(async () => (await nicknameRow.count()) === 0, 'gone again');

    // Both actors selected (Req 3.34): the Properties tab is theirs, a change made to each, one undoable step. Cost, which
    // only the first has, differs: a value there makes it the same on both.
    const host1 = (await page.locator('.la-diagram-host').boundingBox())!;
    await page.mouse.click(host1.x + host1.width - 40, host1.y + host1.height - 40);
    await page.waitForTimeout(450);
    const shapesBoth = page.locator(SHAPE);
    await shapesBoth.nth(0).click();
    await shapesBoth.nth(1).click({ modifiers: ['Shift'] });
    await openVtab('properties');
    const sharedNote = panel.locator('.pane .shared-note');
    await until(async () => (await sharedNote.count()) === 1, 'both selected');
    expect(await sharedNote.innerText()).toBe('Properties of the 2 selected: a change applies to every one of them.');
    const costDiffers = panel.locator(`.pane li.differing-row[data-key="${CUSTOM} Cost"] input.differing-value`);
    expect(await costDiffers.getAttribute('placeholder')).toBe('Differs: on 1 of 2');
    await session.screenshot('workbench-property-several');
    await costDiffers.fill('300');
    await costDiffers.press('Enter');
    await until(async () => (await customValues(other, 'Cost')).length === 1, 'Cost on both');
    expect(await customValues(actor, 'Cost')).toEqual(['300']);
    expect(await customValues(other, 'Cost')).toEqual(['300']);
    await until(async () => (await panel.locator(`.pane li.differing-row[data-key="${CUSTOM} Cost"]`).count()) === 0, 'the same on both');
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await customValues(other, 'Cost')).length === 0, 'undone on both');
    expect(await customValues(actor, 'Cost')).toEqual(['100', '200']);
    // Added to both, and removed from both.
    await addProperty.click();
    await picker.fill('skos:example');
    await picker.press('Enter');
    await panel.locator('.add-row input.new-value').fill('Counter clerk');
    await panel.locator('.add-row button.add').click();
    const examples = (iri: string) =>
      page.evaluate(
        (subject) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: subject }, { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#example' })
            .map((q: any) => `${q.object.value}@${q.object.language}`),
        iri,
      );
    await until(async () => (await examples(other)).length === 1, 'the example on both');
    expect(await examples(actor)).toEqual(['Counter clerk@en']);
    const exampleRow = panel.locator(`.pane li.property-row[data-predicate="http://www.w3.org/2004/02/skos/core#example"]`);
    await exampleRow.hover();
    await exampleRow.locator('button.remove').click();
    await until(async () => (await examples(actor)).length === 0 && (await examples(other)).length === 0, 'removed from both');
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), other);
    await until(async () => (await sharedNote.count()) === 0, 'one selected again');

    // A custom property made a property (Req 3.35): Owner, across the model, Dublin Core's creator — documentation text,
    // in English — every pair gone; one step undone.
    const statementsOf = (iri: string, test: string) =>
      page.evaluate(
        ([subject, suffix]) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: subject }, null, null, { termType: 'DefaultGraph', value: '' })
            .filter((q: any) => q.predicate.value.endsWith(suffix))
            .map((q: any) => `${q.object.value}${q.object.language ? `@${q.object.language}` : ''}`)
            .sort(),
        [iri, test] as const,
      );
    // A row's details, opened unless they are: they stay open for the same row after an undo.
    const openDetails = async (row: ReturnType<typeof panel.locator>) => {
      const name = row.locator('button.field-name');
      if ((await name.getAttribute('aria-expanded')) !== 'true') await name.click();
    };
    await openDetails(ownerRows.first());
    const convertPicker = ownerRows.first().locator('property-picker.convert-picker input');
    const convert = ownerRows.first().locator('button.convert');
    expect(await convert.isDisabled()).toBe(true);
    await convertPicker.fill('dcterms:creator');
    await convertPicker.press('Enter');
    await until(async () => !(await convert.isDisabled()), 'a property picked');
    await ownerRows.first().locator('.rename-scope input[value="everywhere"]').check();
    await session.screenshot('workbench-property-convert');
    await convert.click();
    await until(async () => (await statementsOf(actor, '/terms/creator')).length === 1, 'converted across the model');
    expect(await statementsOf(actor, '/terms/creator')).toEqual(['Team A@en']);
    expect(await statementsOf(other, '/terms/creator')).toEqual(['Team A@en', 'Team B@en', 'Team C@en']);
    expect(await customValues(actor, 'Owner')).toEqual([]);
    expect(await customValues(other, 'Owner')).toEqual([]);
    const creatorRows = panel.locator('.pane li.property-row[data-predicate="http://purl.org/dc/terms/creator"]');
    await until(async () => (await creatorRows.count()) === 3, 'listed as creator');
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await customValues(actor, 'Owner')).length === 1, 'the conversion undone');
    expect(await customValues(other, 'Owner')).toEqual(['Team A', 'Team B', 'Team C']);
    expect(await statementsOf(other, '/terms/creator')).toEqual([]);
    await until(async () => (await ownerRows.count()) === 3, 'custom again');

    // A name typed: a new property in the model's namespace, here only. Then back: a custom property of its name.
    await openDetails(ownerRows.first());
    await convertPicker.fill('Team owner');
    const typedOption = ownerRows.first().locator('property-picker.convert-picker .option', { hasText: 'Team owner' });
    await typedOption.waitFor();
    expect(await typedOption.innerText()).toContain(':teamOwner');
    await typedOption.click();
    await until(async () => !(await convert.isDisabled()), 'the new property picked');
    await convert.click();
    await until(async () => (await statementsOf(other, 'teamOwner')).length === 3, 'converted here');
    expect(await statementsOf(other, 'teamOwner')).toEqual(['Team A', 'Team B', 'Team C']);
    expect(await customValues(actor, 'Owner')).toEqual(['Team A']);
    const teamOwnerRows = panel.locator('.pane li.property-row[data-predicate$="teamOwner"]');
    await until(async () => (await teamOwnerRows.count()) === 3, 'listed as the new property');
    await openDetails(teamOwnerRows.first());
    const makeCustom = teamOwnerRows.first().locator('button.make-custom-property');
    expect(await teamOwnerRows.first().locator('.make-custom .rename-scope').count()).toBe(0);
    await makeCustom.click();
    await until(async () => (await customValues(other, 'Team owner')).length === 3, 'a custom property again');
    expect(await statementsOf(other, 'teamOwner')).toEqual([]);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await customValues(other, 'Owner')).length === 3, 'both undone');
    expect(await customValues(other, 'Team owner')).toEqual([]);

    // A suggestion's text, in the language beside it (Req 3.33): another role, which the first's note is suggested to.
    const role2 = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessRole', app.session.modelIri, { label: 'Teller role' }).value as string;
    });
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), role2);
    await fold.waitFor();
    const noteLanguage = suggested('Note').locator('input.suggested-language');
    expect(await noteLanguage.inputValue()).toBe('en');
    await suggested('Note').locator('named-picker.suggested-value input[type="text"]').fill('Bonjour');
    await noteLanguage.fill('fr');
    await session.screenshot('workbench-property-suggested-language');
    await noteLanguage.press('Enter');
    await until(async () => (await statementsOf(role2, '/core#note')).length === 1, 'the suggestion added');
    expect(await statementsOf(role2, '/core#note')).toEqual(['Bonjour@fr']);
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), other);

    // Analysis and views have tabs of their own.
    await openVtab('views');
    expect(await panel.locator('.pane').innerText()).toContain('Default View');
    await openVtab('analysis');
    expect(await panel.locator('.pane').innerText()).toContain('No relationships');
    await openVtab('info');
    await page.evaluate(() => localStorage.removeItem('la-gram:property-panel-tab'));
    findings.push('property panel: vertical tabs (information, properties, analysis, views); picker groups, no geometry: ok');
  });
});

describe('the panels docked: dragged, hidden in place, folded, maximized, floated and kept (WB-2 to WB-8, WB-10)', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  type Box = { x: number; y: number; width: number; height: number };
  /** A panel's box, in whole pixels. */
  const boxOf = async (id: PanelId): Promise<Box> => {
    const { x, y, width, height } = await panelBox(page, id);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  };
  /** Each panel's box, by id. */
  const boxes = async (ids: PanelId[]): Promise<Record<string, Box>> => Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await boxOf(id)] as const)));
  /** The same box, within the pixel or two of rounding. */
  const same = (a: Box, b: Box): boolean => (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(a[k] - b[k]) <= 2);
  /** The panels whose boxes moved. */
  const moved = async (before: Record<string, Box>): Promise<string[]> => {
    const after = await boxes(Object.keys(before));
    return Object.keys(before).filter((id) => !same(after[id]!, before[id]!));
  };
  /** A side panel's button in the toolbar, which hides and shows it. */
  const toggle = (id: 'model' | 'palette' | 'rdf') =>
    page.locator(`app-toolbar button[data-command="${{ model: 'toggle-explorer', palette: 'toggle-palette', rdf: 'toggle-rdf' }[id]}"]`);
  /** The page again, with the arrangement it kept. */
  const reload = async () => {
    await page.reload();
    await waitForAppReady(page);
    await until(() => isVisible(page, 'views'), 'the dock drawn');
  };
  /** Where the panels are, as at first (WB-1): the tree left, the views with five tabs under them, the palette right. */
  const arrangement = async () => {
    const [tree, views, palette, tabs] = [await boxOf('model'), await boxOf('views'), await boxOf('palette'), await boxOf('properties')];
    return {
      tree: [tree.x, tree.width],
      views: [views.x, views.width],
      tabs: [tabs.x, tabs.width, tabs.height, tabs.y + tabs.height],
      palette: [palette.x + palette.width, palette.width],
      sparqlAmongTheTabs: same(await boxOf('sparql'), tabs),
      rdf: await isShown(page, 'rdf'),
    };
  };
  const FIRST = { tree: [0, 260], views: [260, 1090], tabs: [260, 1090, 280, 1000], palette: [1600, 250], sparqlAmongTheTabs: true, rdf: false };

  it('docks a tab beside the views by dragging it, and a side panel among the tabs: the others keep their sizes, the views take the rest (WB-2, WB-DD-16)', async () => {
    expect(await arrangement()).toEqual(FIRST);
    const before = await boxes(['model', 'palette', 'properties', 'views']);
    // SPARQL Query dropped on the views' right edge: a group of its own beside them, above the tabs, sharing their room.
    await dockPanel(page, 'sparql', 'views', 'right');
    const [sparql, views] = [await boxOf('sparql'), await boxOf('views')];
    expect([await isVisible(page, 'sparql'), await isVisible(page, 'properties')]).toEqual([true, true]);
    expect([sparql.x - (views.x + views.width), sparql.y - views.y, sparql.height - views.height, sparql.width + views.width - before.views!.width].map((d) => Math.abs(d) <= 2)).toEqual([true, true, true, true]);
    expect([(await boxOf('model')).width, (await boxOf('palette')).width, (await boxOf('properties')).height]).toEqual([before.model!.width, before.palette!.width, before.properties!.height]);
    await session.screenshot('workbench-docked-beside-the-views');
    // The palette dropped on the tabs' row: a tab there, open. The room it leaves goes to the views, not to the tree.
    await dockPanel(page, 'palette', 'properties', 'tabs');
    expect(await isVisible(page, 'palette')).toBe(true);
    expect([(await boxOf('model')).width, (await boxOf('sparql')).width]).toEqual([before.model!.width, sparql.width]);
    expect(Math.abs((await boxOf('views')).width - (views.width + before.palette!.width))).toBeLessThanOrEqual(2);
    findings.push(`docking: SPARQL beside the views ${sparql.width} px of their ${before.views!.width}; the palette among the tabs, the tree kept at ${before.model!.width} px: ok`);
  });

  it('hides a panel where it is docked, and shows it there again at its size (WB-3, WB-DD-6)', async () => {
    // The palette from the tabs to under the tree: the two share the tree's column, and the tabs open the one open before.
    await dockPanel(page, 'palette', 'model', 'bottom');
    expect(await isVisible(page, 'properties')).toBe(true);
    const [tree, palette] = [await boxOf('model'), await boxOf('palette')];
    expect(palette.y).toBeGreaterThan(tree.y + tree.height - 1);
    expect([palette.x - tree.x, palette.width - tree.width].map((d) => Math.abs(d) <= 1)).toEqual([true, true]);
    // Hidden from the toolbar, the tree takes the column; shown again, it is back under the tree at its size.
    await toggle('palette').click();
    await page.locator('palette-panel').waitFor({ state: 'hidden' });
    expect(await isShown(page, 'palette')).toBe(false);
    await until(async () => (await boxOf('model')).height > tree.height + 100, 'the tree in the whole column');
    await toggle('palette').click();
    await page.locator('palette-panel').waitFor({ state: 'visible' });
    expect([same(await boxOf('palette'), palette), same(await boxOf('model'), tree)]).toEqual([true, true]);
    findings.push('hiding in place: the palette under the tree, hidden and shown again there at its size: ok');
  });

  it('folds a group under another by ▾ or by its open tab, and unfolds it at its height (WB-4)', async () => {
    const [tree, palette] = [await boxOf('model'), await boxOf('palette')];
    await foldGroup(page, 'palette');
    await page.locator('palette-panel').waitFor({ state: 'hidden' });
    // The tree takes the palette's room; the palette keeps its tab row.
    await until(async () => Math.abs((await boxOf('model')).height - (tree.height + palette.height)) <= 2, 'the tree grown by the palette’s room');
    expect(await page.locator(panelTabSelector('palette')).isVisible()).toBe(true);
    await foldGroup(page, 'palette', false);
    await page.locator('palette-panel').waitFor({ state: 'visible' });
    expect([same(await boxOf('palette'), palette), same(await boxOf('model'), tree)]).toEqual([true, true]);
    // Its open tab folds it too, and unfolds it.
    await foldTab(page, 'palette');
    await page.locator('palette-panel').waitFor({ state: 'hidden' });
    await openTab(page, 'palette');
    expect(same(await boxOf('palette'), palette)).toBe(true);
    findings.push('folding: the palette under the tree folds to its tab row by ▾ and by its tab, and unfolds at its height: ok');
  });

  it('lays the palette over the views from the right edge when narrow, wherever it is docked, and docks it back when wide (WB-10)', async () => {
    const palette = await boxOf('palette');
    await resizeWindow(page, 1000, 1000);
    // Narrow, the side panels are closed; the palette opened lies over the views, against the window's right edge.
    expect([await isShown(page, 'model'), await isShown(page, 'palette')]).toEqual([false, false]);
    await toggle('palette').click();
    await page.locator('palette-panel').waitFor({ state: 'visible' });
    const over = await boxOf('palette');
    expect([Math.abs(over.x + over.width - 1000) <= 1, await isOnTop(page, 'palette')]).toEqual([true, true]);
    // Wide again, the panels shown before are shown, where they were docked: the palette under the tree.
    await resizeWindow(page, 1600, 1000);
    expect([await isShown(page, 'model'), await isShown(page, 'palette'), same(await boxOf('palette'), palette)]).toEqual([true, true, true]);
    findings.push(`narrow: the palette docked under the tree lies over the views at the right edge, ${over.width} px wide, and is docked back when wide: ok`);
  });

  it('maximizes a group by ⤢ or a double-click on its tab row; ⤡, Esc and folding it put it back, the others at their sizes (WB-5)', async () => {
    const before = await boxes(['model', 'palette', 'views', 'sparql', 'properties']);
    await maximize(page, 'properties');
    // Over the whole workspace: what it covers is not on screen.
    const over = await boxOf('properties');
    expect([over.x, over.x + over.width, over.y - before.views!.y, over.y + over.height].map((v, i) => Math.abs(v - [0, 1600, 0, 1000][i]!) <= 1)).toEqual([true, true, true, true]);
    expect([await isVisible(page, 'model'), await isVisible(page, 'views'), await isVisible(page, 'sparql')]).toEqual([false, false, false]);
    await restoreGroup(page, 'properties', 'Escape');
    expect(await moved(before)).toEqual([]);
    // By a double-click on the empty part of its tab row, each way; by ⤢ and ⤡.
    await maximize(page, 'properties', { doubleClick: true });
    await restoreGroup(page, 'properties', 'double-click');
    await maximize(page, 'properties');
    await restoreGroup(page, 'properties', 'button');
    expect(await moved(before)).toEqual([]);
    // Folded by its open tab: put back, folded.
    await maximize(page, 'properties');
    await page.locator(panelTabSelector('properties')).click();
    await until(() => isFolded(page, 'properties'), 'the tabs folded');
    expect(await isMaximized(page, 'properties')).toBe(false);
    await openTab(page, 'properties');
    expect(await moved(before)).toEqual([]);
    findings.push('maximizing: ⤢ and a double-click on the tab row; ⤡, Esc, a double-click and folding put it back, every size kept: ok');
  });

  it('floats a panel by ⧉ or by dragging its tab with Shift: on top, moved by its tab row, kept in the window, docked again by a drop (WB-6)', async () => {
    const before = await boxes(['model', 'palette', 'views', 'sparql', 'properties']);
    // ⧉ in History's group: History alone in a window over the workspace; nothing docked moves.
    await floatPanel(page, 'history');
    expect([await isVisible(page, 'history'), await isOnTop(page, 'history'), await isVisible(page, 'properties')]).toEqual([true, true, true]);
    expect(await moved(before)).toEqual([]);
    await session.screenshot('workbench-floating');
    // Moved by its tab row.
    const floating = await boxOf('history');
    await moveFloating(page, 'history', { x: 80, y: 40 });
    const movedTo = await boxOf('history');
    expect([movedTo.x - floating.x, movedTo.y - floating.y, movedTo.width - floating.width].map((d, i) => Math.abs(d - [80, 40, 0][i]!) <= 2)).toEqual([true, true, true]);
    // Never out of the window, either way; at its top, the tabs' row is in sight again.
    await moveFloating(page, 'history', { x: 3000, y: 3000 });
    const kept = await boxOf('history');
    expect([kept.x + kept.width <= 1601, kept.y + kept.height <= 1001]).toEqual([true, true]);
    await moveFloating(page, 'history', { x: -3000, y: -3000 });
    const top = await boxOf('history');
    expect([top.x >= 0, top.y >= 0, top.y < kept.y]).toEqual([true, true, true]);
    // Dropped on the tabs' row, it is a tab there again.
    await dockPanel(page, 'history', 'properties', 'tabs');
    expect([await isFloating(page, 'history'), await isVisible(page, 'history'), same(await boxOf('history'), before.properties!)]).toEqual([false, true, true]);
    // Dragged by its tab with Shift held, the Graph floats where it is let go; dropped on the tabs, it docks again.
    await floatByDragging(page, 'graph', { x: 0, y: -300 });
    expect([await isVisible(page, 'graph'), await isOnTop(page, 'graph')]).toEqual([true, true]);
    expect(await moved(before)).toEqual([]);
    await dockPanel(page, 'graph', 'properties', 'tabs');
    expect(await isFloating(page, 'graph')).toBe(false);
    await openTab(page, 'properties');
    expect(await moved(before)).toEqual([]);
    findings.push(`floating: ⧉ and a Shift-drag; on top, moved by its tab row, kept in the window (${kept.x},${kept.y} ${kept.width}×${kept.height}), docked again by a drop: ok`);
  });

  it('keeps the arrangement over a reload: where each panel is, its size, the open tabs, what is folded, hidden and floating, but no maximized group (WB-7)', async () => {
    await openTab(page, 'validation');
    await foldGroup(page, 'palette');
    await floatPanel(page, 'history');
    await moveFloating(page, 'history', { x: 60, y: 30 });
    await toggle('rdf').click();
    await until(() => isVisible(page, 'rdf'), 'the RDF panel shown');
    const before = await boxes(['model', 'views', 'sparql', 'validation', 'history', 'rdf']);
    // Maximized as the page goes, which is not kept.
    await maximize(page, 'validation');
    await reload();
    expect(await isMaximized(page, 'validation')).toBe(false);
    expect([await isFolded(page, 'palette'), await isFloating(page, 'history'), await isVisible(page, 'validation'), await isShown(page, 'rdf')]).toEqual([true, true, true, true]);
    expect(await moved(before)).toEqual([]);
    findings.push('kept over a reload: the docked groups, their sizes, the open tab, a fold, a floating window and a shown panel; no maximized group: ok');
  });

  it('restores a kept arrangement with a panel no module adds any more, leaving it out; one it cannot restore gives the first, said once (WB-7)', async () => {
    // A module's tab, open when the page goes: the next page has no module adding it.
    await page.evaluate(() => {
      const element = document.createElement('div');
      element.textContent = 'A tab gone after the reload';
      (window as any).__LA_GRAM_UI__.addBottomTab({ id: 'retired', label: 'Retired', element }).show();
    });
    expect(await isVisible(page, 'retired')).toBe(true);
    const before = await boxes(['model', 'views', 'sparql', 'history', 'rdf']);
    await reload();
    // Left out once the modules have started; another tab of its group open; the rest as kept, and nothing said.
    await until(async () => (await page.locator(panelTabSelector('retired')).count()) === 0, 'the tab no module adds left out');
    expect([await isShown(page, 'retired'), await isVisible(page, 'properties')]).toEqual([false, true]);
    expect(await moved(before)).toEqual([]);
    const said = page.locator('.la-toast', { hasText: 'the arrangement kept could not be restored' });
    expect(await said.count()).toBe(0);
    // A record broken, as one written by hand: the first arrangement, and that is said once.
    await page.addInitScript(() => {
      if (sessionStorage.getItem('la-gram-test:broken-record')) return;
      sessionStorage.setItem('la-gram-test:broken-record', 'planted');
      localStorage.setItem('la-gram:workbench', '{"version": 1, "dock": "broken"}');
    });
    await reload();
    await said.waitFor({ state: 'visible' });
    expect(await arrangement()).toEqual(FIRST);
    await reload();
    expect(await said.count()).toBe(0);
    findings.push('a kept arrangement: a tab no module adds left out, the rest restored; a broken one gives the first arrangement, said once: ok');
  });

  it("puts the first arrangement back with Reset the panels, from la-gram's menu, asked first (WB-8)", async () => {
    await dockPanel(page, 'sparql', 'views', 'right');
    await toggle('model').click();
    await until(async () => !(await isShown(page, 'model')), 'the tree hidden');
    await resizePanel(page, 'palette', 60);
    const changed = await boxes(['views', 'sparql', 'palette']);
    const ask = async () => {
      await page.locator('app-toolbar button.brand').click();
      await page.locator('app-toolbar .dropdown [data-command="reset-panels"]').click();
      const dialog = page.locator('.la-dialog');
      await dialog.waitFor({ state: 'visible' });
      expect(await dialog.locator('.la-dialog-title').innerText()).toBe('Reset the panels');
      return dialog;
    };
    // Cancelled, nothing changes.
    await (await ask()).locator('.la-button:not(.primary)').click();
    await page.locator('.la-dialog').waitFor({ state: 'detached' });
    expect([await moved(changed), await isShown(page, 'model')]).toEqual([[], false]);
    // Cancelled from the keyboard, nothing changes either. The dialog opens with the focus on its main button, and
    // Shift+Tab moves the focus to Cancel. Enter there presses Cancel, not the main button.
    const asked = await ask();
    await page.keyboard.press('Shift+Tab');
    expect(await asked.locator('.la-button:not(.primary)').evaluate((button) => button === document.activeElement)).toBe(true);
    await page.keyboard.press('Enter');
    await page.locator('.la-dialog').waitFor({ state: 'detached' });
    expect([await moved(changed), await isShown(page, 'model')]).toEqual([[], false]);
    // Confirmed, the panels are as at first, the tree shown again.
    await (await ask()).locator('.la-button.primary').click();
    await until(() => isShown(page, 'model'), 'the tree shown again');
    expect(await arrangement()).toEqual(FIRST);
    findings.push("Reset the panels: from la-gram's menu, asked first; cancelled, by a click or by Enter on Cancel, nothing changes; confirmed, the first arrangement: ok");
  });

  it("docks a tab at the workspace's edge: a group along the whole edge, as high as its row or its window was, the others keeping their sizes (WB-2, WB-DD-16)", async () => {
    expect(await arrangement()).toEqual(FIRST);
    const before = await boxes(['model', 'palette', 'properties']);
    // Dockview makes the group before it moves the tab there, giving it half the workspace and squeezing the others:
    // the group is as high as the row the tab came from, the others keep their sizes, and the views take the rest.
    await dockAtEdge(page, 'sparql', 'bottom');
    const [sparql, views] = [await boxOf('sparql'), await boxOf('views')];
    expect([sparql.x, sparql.width, sparql.y + sparql.height]).toEqual([0, 1600, 1000]);
    expect([(await boxOf('model')).width, (await boxOf('palette')).width, (await boxOf('properties')).height]).toEqual([
      before.model!.width,
      before.palette!.width,
      before.properties!.height,
    ]);
    expect(Math.abs(sparql.height - before.properties!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(views.height + before.properties!.height + sparql.height - 960)).toBeLessThanOrEqual(2);
    // A tab floated by ⧉, in a window as high as its row was, then docked at the top edge, the tabs folded meanwhile:
    // as high as its window, where dockview gives it a third of the workspace.
    await floatPanel(page, 'graph');
    await foldGroup(page, 'properties');
    await dockAtEdge(page, 'graph', 'top');
    const graph = await boxOf('graph');
    expect([graph.x, graph.width, graph.y]).toEqual([0, 1600, 1000 - 960]);
    expect(Math.abs(graph.height - before.properties!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs((await boxOf('sparql')).height - sparql.height)).toBeLessThanOrEqual(1);
    findings.push(
      `docking at the workspace's edges: SPARQL along the bottom, ${sparql.height} px high as its row was, the views ${views.height}; the Graph tab, floated, along the top, ${graph.height} px high as its window: ok`,
    );
  });
});

describe('appending from the context pad', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  it('shows the types with their icons, and asks which relationship when several are permitted', async () => {
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    // The drop leaves the shape selected, and clicking a selected shape deselects it: start clean.
    const shape = (await page.locator(SHAPE).first().boundingBox())!;
    await page.mouse.click(shape.x + shape.width + 200, shape.y + shape.height + 150);
    await page.locator(SHAPE).first().click();
    await page.locator('.djs-context-pad .context-pad-append').click();
    const menu = page.locator('.djs-popup');
    await menu.waitFor({ state: 'visible' });

    // Every entry's image loads (the glyphs used to be asset-relative paths the page could not resolve).
    await until(
      async () =>
        menu.locator('img').evaluateAll((imgs) => imgs.length > 0 && imgs.every((i) => (i as HTMLImageElement).complete)),
      'the icons',
    );
    const broken = await menu
      .locator('img')
      .evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth === 0).map((i) => (i as HTMLImageElement).src));
    expect(broken).toEqual([]);
    const icons = await menu.locator('img').count();
    expect(icons).toBeGreaterThan(20);

    // Business Actor → Application Component: Serving (its hints describe the pair), Triggering, Flow — so it asks.
    const component = menu.locator('.entry', { hasText: 'Application Component' }).first();
    expect(await component.innerText()).toMatch(/choose: Serving \/ Triggering \/ Flow/);
    await session.screenshot('workbench-append-menu');
    await component.click();
    await until(async () => (await menu.locator('.entry').allInnerTexts()).some((t) => t.includes('Serving')), 'the relationship step');
    const step = (await menu.locator('.entry .djs-popup-label').allInnerTexts()).map((t) => t.trim());
    expect(step).toEqual(['Serving', 'Triggering', 'Flow', 'Association', 'Directed Association']);
    // Each with its icon: ArchiMate publishes none for its relationships, so each is drawn from its line and ends.
    const relationshipIcons = await menu.locator('.entry img').evaluateAll((imgs) =>
      imgs.map((i) => [(i as HTMLImageElement).src.startsWith('data:image/svg+xml'), (i as HTMLImageElement).naturalWidth > 0]),
    );
    expect(relationshipIcons).toEqual(Array(5).fill([true, true]));
    // And in the palette.
    const paletteRelationships = await page.locator('palette-panel .palette-item[data-kind="relationship"] img').evaluateAll((imgs) =>
      imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length,
    );
    expect(paletteRelationships).toBeGreaterThanOrEqual(15);
    await session.screenshot('workbench-append-relationship');
    await menu.locator('.entry', { hasText: 'Serving' }).first().click();

    // The element and a Serving relationship to it; nothing the shapes reject.
    await until(
      async () =>
        page.evaluate(() => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          return store.getQuads(null, { termType: 'NamedNode', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' }, {
            termType: 'NamedNode',
            value: 'https://meta.linked.archi/archimate4/onto#Serving',
          }).length === 1;
        }),
      'the Serving relationship',
    );
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.runValidation());
    const violations = await page.evaluate(() =>
      ((window as any).__LA_GRAM_UI__.validationPanel.results as any[])
        .filter((r) => r.severity === 'Violation')
        .map((r) => r.message as string),
    );
    expect(violations).toEqual([]);
    findings.push(`append: ${icons} icons loaded; ambiguous target asked (Flow / Serving / Triggering / Association); Serving created, valid: ok`);
  });

  it('brings a related element back from the Existing relationships tab', async () => {
    const shapes = async () =>
      page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getNodes(app.session.activeViewIri).length as number;
      });
    const links = async () =>
      page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getLinks(app.session.activeViewIri).length as number;
      });
    expect(await shapes()).toBe(2);
    // The appended Application Component is selected: take it out of this view (not the model).
    await page.keyboard.press('Delete');
    await until(async () => (await shapes()) === 1 && (await links()) === 0, 'the component gone from the view');

    // "+" on the actor: two tabs; the relationship is still in the model.
    const actor = page.locator(SHAPE).first();
    const box = (await actor.boundingBox())!;
    await page.mouse.click(box.x + box.width + 200, box.y + box.height + 150);
    await actor.click();
    await page.locator('.djs-context-pad .context-pad-append').click();
    const menu = page.locator('.djs-popup');
    await menu.waitFor({ state: 'visible' });
    const tabs = menu.locator('.la-append-tab');
    expect((await tabs.allInnerTexts()).map((t) => t.trim())).toEqual(['New element', 'Existing relationships (1)']);
    expect(await menu.locator('.la-append-tab.active').innerText()).toBe('New element');

    await menu.locator('.la-append-tab-existing').click();
    await until(async () => (await menu.locator('.la-append-tab.active').innerText()) === 'Existing relationships (1)', 'the tab');
    // The provider's class sits on the row's name element, inside the `.entry` row. The list
    // follows the header a paint later (diagram-js applies new entries in an effect).
    const entry = menu.locator('.entry', { has: page.locator('.la-append-existing') });
    await until(async () => (await entry.count()) === 1, 'the existing relationship');
    expect(await entry.innerText()).toMatch(/Application Component[\s\S]*→ Serving/);
    await session.screenshot('workbench-append-existing');
    await entry.click();

    // Back in the view, with the Serving link drawn — and nothing new in the model.
    await until(async () => (await shapes()) === 2 && (await links()) === 1, 'the component and link back');
    const servings = await page.evaluate(() =>
      (window as any).__LA_GRAM_APP__.components.store.getQuads(null, { termType: 'NamedNode', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' }, {
        termType: 'NamedNode',
        value: 'https://meta.linked.archi/archimate4/onto#Serving',
      }).length,
    );
    expect(servings).toBe(1);
    findings.push('append: Existing relationships tab brings the related element and its link back: ok');
  });

  it('draws the relationships around the selected element in the Graph tab, filters them, and exports query and Turtle', async () => {
    // The actor, by its IRI: the shapes are in drawing order, by IRI, not in the order they were made.
    const actor = page.locator(`${SHAPE}[data-element-id="${(await model(page)).actors[0]}"]`);
    const box = (await actor.boundingBox())!;
    await page.mouse.click(box.x + box.width + 200, box.y + box.height + 150);
    await actor.click();
    await openTab(page, 'graph');
    const panel = page.locator('graph-panel');
    await panel.waitFor({ state: 'visible' });

    // Drawn by Cytoscape into its canvas: the actor and the component it serves.
    await until(async () => (await panel.locator('.cy canvas').count()) > 0, 'the drawing');
    const stats = panel.locator('.stats');
    await until(async () => (await stats.innerText()).includes('2 elements · 1 relationships'), 'the graph');
    expect((await panel.locator('.root').innerText()).trim()).toMatch(/^Business Actor/);
    // Force, live: the graph moves into place and comes to rest.
    await panel.locator('.cy[data-layout="settled"]').waitFor({ state: 'attached' });
    await session.screenshot('workbench-graph');

    // Filtering out Serving prunes it: the actor alone.
    const serving = panel.locator('details[data-kind="relationship"] label', { hasText: 'Serving' }).locator('input');
    await serving.uncheck();
    await until(async () => (await stats.innerText()).includes('1 elements · 0 relationships'), 'the filtered graph');
    await serving.check();
    await until(async () => (await stats.innerText()).includes('2 elements · 1 relationships'), 'the graph again');
    await panel.locator('.cy[data-layout="settled"]').waitFor({ state: 'attached' });

    // The exports: the query (a SELECT by default), and the drawn triples as Turtle.
    const [rq] = await Promise.all([page.waitForEvent('download'), panel.locator('[data-export="sparql"]').click()]);
    expect(rq.suggestedFilename()).toBe('Business-Actor-graph-select.rq');
    const query = await readFile((await rq.path())!, 'utf8');
    expect(query).toMatch(/^# Relationships within 2 hops of "Business Actor"/);
    expect(query).toContain('SELECT DISTINCT (?s AS ?source)');
    const [ttl] = await Promise.all([page.waitForEvent('download'), panel.locator('[data-export="turtle"]').click()]);
    const turtle = await readFile((await ttl.path())!, 'utf8');
    expect(turtle).toMatch(/^@prefix /);
    expect(turtle).toMatch(/mr:[0-9a-f-]{36} a am4:Serving;/);

    // The graph becomes a view, laid out as drawn: two elements and their link, side by side or stacked.
    const drawnAt = (await graphTab(page)).model;
    await panel.locator('[data-export="view"]').click();
    await answerPrompt(page, 'Around the actor');
    await until(
      async () =>
        page.evaluate(() => {
          const app = (window as any).__LA_GRAM_APP__;
          return app.components.viewManager.getView(app.session.activeViewIri)?.label === 'Around the actor';
        }),
      'the new view',
    );
    // In a tab of its own: the view the graph was asked about keeps its tab.
    const shapes = (await inUsePane(page)).locator(SHAPE);
    await until(async () => (await shapes.count()) === 2, 'its two elements on the canvas');
    const [first, second] = await Promise.all([shapes.nth(0).boundingBox(), shapes.nth(1).boundingBox()]);
    const apart = Math.abs(first!.x - second!.x) >= first!.width || Math.abs(first!.y - second!.y) >= first!.height;
    expect(apart).toBe(true);
    // As drawn: the centres in the view differ by 1.3 times what they differ by in the drawing (placeNodes rounds).
    const [p, q] = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return app.components.viewManager
        .getNodes(app.session.activeViewIri)
        .map((n: any) => ({ iri: n.elementIri as string, x: n.bounds.x + n.bounds.width / 2, y: n.bounds.y + n.bounds.height / 2 }));
    });
    expect(Math.abs(q!.x - p!.x - 1.3 * (drawnAt[q!.iri]!.x - drawnAt[p!.iri]!.x))).toBeLessThanOrEqual(1);
    expect(Math.abs(q!.y - p!.y - 1.3 * (drawnAt[q!.iri]!.y - drawnAt[p!.iri]!.y))).toBeLessThanOrEqual(1);
    await session.screenshot('workbench-graph-new-view');

    // Maximized, the panel covers the workspace and the drawing grows with it; Esc restores.
    const drawingWidth = async () => (await panel.locator('.cy').boundingBox())!.width;
    const before = await drawingWidth();
    await maximize(page, 'graph');
    await until(async () => (await drawingWidth()) > before + 200, 'the drawing to grow');
    const covered = await panelBox(page, 'graph');
    expect(covered.width).toBeGreaterThan(1500);
    await until(async () => (await panel.locator('.cy canvas').first().boundingBox())!.width > before + 200, 'Cytoscape to redraw at the new size');
    await session.screenshot('workbench-graph-maximized');
    await page.keyboard.press('Escape');
    await until(async () => Math.abs((await drawingWidth()) - before) < 2, 'the panel restored');

    // The query runs in the SPARQL tab: a table, one row per relationship.
    // (The Graph tab is still the one open: clicking it would fold the panel.)
    await panel.locator('[data-export="open-sparql"]').click();
    const editor = page.locator('sparql-editor');
    await editor.waitFor({ state: 'visible' });
    await until(async () => (await editor.locator('tbody tr').count()) === 1, 'the result table');
    expect(await editor.locator('tbody tr').innerText()).toMatch(/me:[\s\S]*Business Actor[\s\S]*am4:Serving[\s\S]*Application Component/);
    await session.screenshot('workbench-graph-select');
    // … and as a CONSTRUCT: the triples.
    await openTab(page, 'graph');
    await panel.locator('[data-form="construct"]').click();
    await panel.locator('[data-export="open-sparql"]').click();
    await until(async () => /triple\(s\)/.test(await editor.locator('.construct-count').innerText().catch(() => '')), 'the triples');
    expect(await editor.locator('th').allInnerTexts()).toEqual(['subject', 'predicate', 'object']);
    await openTab(page, 'graph');
    await panel.locator('[data-form="select"]').click();
    findings.push('graph: drawn, filter prunes, .rq and .ttl exported, made a view as drawn, SELECT table and CONSTRUCT triples in the SPARQL tab: ok');
  });

  it("lays the Graph tab out live: it comes to rest, is framed and stops, a dragged element pulls its neighbour and is released, the middle stays, hiding the tab stops it, reduced motion shows it at rest, a switch of layout mid-run ends the run, the user's camera is kept, and click, double-click and pan work", async () => {
    // Distances in model units unless said otherwise; "the zoom" is the rendered over the model distance
    // between the middle actor and the component, drawn at every depth.
    const panel = page.locator('graph-panel');
    const cyBox = async () => (await panel.locator('.cy').boundingBox())!;
    const rest = (what: string) => until(async () => (await graphTab(page)).layout === 'settled', what);
    const statsRead = (text: string) => until(async () => (await graphTab(page)).stats === text, `the stats to read "${text}"`);
    /** Where an element is drawn, in the page. */
    const pointOf = async (g: GraphTab, iri: string) => {
      const box = await cyBox();
      return { x: box.x + g.rendered[iri]!.x, y: box.y + g.rendered[iri]!.y };
    };
    /** A model change through the app: a new Business Actor that `from` serves. */
    const relate = (from: string, label: string) =>
      page.evaluate(
        ([from, label]) => {
          const app = (window as any).__LA_GRAM_APP__;
          const AM4 = 'https://meta.linked.archi/archimate4/onto#';
          const m = app.session.modelIri;
          const iri: string = app.components.elementManager.createElement(AM4 + 'BusinessActor', m, { label }).value;
          app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: from, targetIri: iri, modelIri: m });
          app.components.eventBus.emit('model-changed', { origin: 'test' });
          return iri;
        },
        [from, label] as const,
      );
    const fitButton = panel.locator('button[title="Fit the graph to the panel"]');

    // 1. A Business Actor served by the component: round the first actor, a chain of three. The panel draws
    // 300 ms after the model change; it comes to rest, framed.
    const [middle] = (await model(page)).actors;
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), middle!);
    const component = await page.evaluate(() => {
      const graph = (window as any).__LA_GRAM_UI__.graphPanel;
      return (graph.graph.nodes as Array<{ iri: string }>).find((n) => n.iri !== graph.rootIri)!.iri;
    });
    const far = await relate(component, 'Courier');
    await statsRead('3 elements · 2 relationships');
    await rest('the chain at rest');
    let g = await graphTab(page);
    expect(framed(g)).toBe(true);

    // 2. At rest nothing runs; a rename elsewhere moves nothing, and neither does the camera.
    await page.waitForTimeout(600);
    const later = await graphTab(page);
    expect(later.model).toEqual(g.model);
    expect(later.rendered).toEqual(g.rendered);
    await page.evaluate((iri) => {
      (window as any).__LA_GRAM_APP__.components.eventBus.emit('property-edited', {
        elementIri: iri,
        property: 'http://www.w3.org/2004/02/skos/core#prefLabel',
        value: 'Dispatch',
      });
    }, component);
    await until(
      async () =>
        page.evaluate((iri) => (window as any).__LA_GRAM_UI__.graphPanel.graph.nodes.some((n: any) => n.iri === iri && n.label === 'Dispatch'), component),
      'the renamed component in the graph',
    );
    const renamed = await graphTab(page);
    expect(renamed.model).toEqual(g.model);
    expect(renamed.rendered).toEqual(g.rendered);

    // 3. The far actor dragged 200 px straight away from the middle actor and held: live, its neighbour follows.
    const from = await pointOf(g, far);
    const centre = await pointOf(g, middle!);
    const reach = apartBy(from, centre);
    const to = { x: from.x + (200 * (from.x - centre.x)) / reach, y: from.y + (200 * (from.y - centre.y)) / reach };
    const component0 = g.model[component]!;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 20 });
    expect((await graphTab(page)).layout).toBe('running');
    const held = Date.now();
    let towards = 0;
    while (Date.now() - held < 500 && towards <= 10) {
      const now = await graphTab(page);
      const c = now.model[component]!;
      const f = now.model[far]!;
      towards = ((c.x - component0.x) * (f.x - component0.x) + (c.y - component0.y) * (f.y - component0.y)) / apartBy(f, component0);
      if (towards <= 10) await page.waitForTimeout(40);
    }
    expect(towards).toBeGreaterThan(10);
    const dropped = (await graphTab(page)).model[far]!;
    await page.mouse.up();
    await rest('the chain at rest after the drag');
    const released = await graphTab(page);
    expect(apartBy(released.model[far]!, dropped)).toBeGreaterThan(10);
    expect(apartBy(released.model[middle!]!, g.model[middle!]!)).toBeLessThan(0.5);
    expect(apartBy(released.rendered[middle!]!, g.rendered[middle!]!)).toBeLessThanOrEqual(1);
    await fitButton.click();
    expect(framed(await graphTab(page))).toBe(true);
    await session.screenshot('workbench-graph-live');

    // 4. The middle actor dragged 150 px left: it stays where it is dropped, and the graph follows its anchor.
    g = await graphTab(page);
    const anchor = await pointOf(g, middle!);
    await page.mouse.move(anchor.x, anchor.y);
    await page.mouse.down();
    await page.mouse.move(anchor.x - 150, anchor.y, { steps: 15 });
    const middleDrop = (await graphTab(page)).model[middle!]!;
    await page.mouse.up();
    await rest('the graph at rest round its new anchor');
    const moved = await graphTab(page);
    expect(apartBy(moved.model[middle!]!, middleDrop)).toBeLessThanOrEqual(1);
    expect(apartBy(moved.model[component]!, g.model[component]!)).toBeGreaterThan(30);

    // 5. Depth 1: the camera stays while the layout runs, and frames it at rest. Depth 2 and at once the
    // Properties tab: the layout stops where it is, still unsettled, and goes on when the tab is back.
    const zoom = zoomOf(moved, middle!, component);
    await panel.locator('.depth button[data-depth="1"]').click();
    const running = await graphTab(page);
    expect(running.layout).toBe('running');
    expect(Math.abs(zoomOf(running, middle!, component) / zoom - 1)).toBeLessThanOrEqual(0.001);
    await rest('depth 1 at rest');
    expect(framed(await graphTab(page))).toBe(true);
    await panel.locator('.depth button[data-depth="2"]').click();
    await openTab(page, 'properties');
    const hidden = await graphTab(page);
    await page.waitForTimeout(300);
    const stillHidden = await graphTab(page);
    expect(stillHidden.model).toEqual(hidden.model);
    expect(stillHidden.layout).toBe('running');
    await openTab(page, 'graph');
    await rest('depth 2 at rest, back on the Graph tab');

    // 6. Reduced motion: laid out at once and shown at rest; a dragged element moves alone.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const depth of [1, 2]) {
      await panel.locator(`.depth button[data-depth="${depth}"]`).click();
      // Laid out without movement: at once, or a slice a frame within 1.5 s — never drawn on the way. Whether
      // it is at once depends on how quick the frame was, so wait for the rest and check nothing moved meanwhile.
      const settling = await page.evaluate(async () => {
        const graph = (window as any).__LA_GRAM_UI__.graphPanel;
        const cy = graph.shadowRoot.querySelector('.cy') as HTMLElement;
        const drawn = new Set<string>();
        const start = performance.now();
        while (cy.dataset.layout !== 'settled' && performance.now() - start < 1500) {
          drawn.add(JSON.stringify(Object.fromEntries(graph.drawnPositions('model'))));
          await new Promise((r) => requestAnimationFrame(r));
        }
        return { settled: cy.dataset.layout === 'settled', drawnWhileRunning: drawn.size };
      });
      expect(settling.settled).toBe(true);
      expect(settling.drawnWhileRunning).toBeLessThanOrEqual(1);
      const frames = await page.evaluate(async () => {
        const graph = (window as any).__LA_GRAM_UI__.graphPanel;
        const seen: string[] = [];
        for (let i = 0; i < 5; i++) {
          await new Promise((r) => requestAnimationFrame(r));
          seen.push(JSON.stringify(Object.fromEntries(graph.drawnPositions('model'))));
        }
        return seen;
      });
      expect(new Set(frames).size).toBe(1);
    }
    g = await graphTab(page);
    const farAt = await pointOf(g, far);
    await page.mouse.move(farAt.x, farAt.y);
    await page.mouse.down();
    await page.mouse.move(farAt.x + 80, farAt.y + 40, { steps: 8 });
    await page.mouse.up();
    const alone = await graphTab(page);
    expect(alone.model[component]).toEqual(g.model[component]);
    expect(apartBy(alone.model[far]!, g.model[far]!)).toBeGreaterThan(10);
    expect(alone.layout).toBe('settled');
    await page.emulateMedia({ reducedMotion: null });

    // 7. Tree, then Force, and Rings while Force runs: the run ends at once, Rings remembered. Force again.
    const layout = panel.locator('select[aria-label="Layout"]');
    await layout.selectOption('tree');
    expect((await graphTab(page)).layout).toBe('settled');
    await layout.selectOption('force');
    expect((await graphTab(page)).layout).toBe('running');
    await layout.selectOption('rings');
    expect((await graphTab(page)).layout).toBe('settled');
    expect(await page.evaluate(() => localStorage.getItem('la-gram:graph-layout'))).toBe('rings');
    await layout.selectOption('force');
    expect((await graphTab(page)).layout).toBe('running');
    await rest('Force at rest again');

    // 8. Zoomed in by the user: a tab switch and a model change keep the camera.
    g = await graphTab(page);
    const over = await pointOf(g, middle!);
    await page.mouse.move(over.x, over.y);
    await page.mouse.wheel(0, -120);
    await until(async () => Math.abs(zoomOf(await graphTab(page), middle!, component) / zoomOf(g, middle!, component) - 1) > 0.01, 'the zoom');
    const zoomed = await graphTab(page);
    const zoomIn = zoomOf(zoomed, middle!, component);
    // One notch of a mouse's wheel zooms in by about 18% (Req 17.14), the first notch as much as any other.
    expect(zoomIn / zoomOf(g, middle!, component)).toBeGreaterThan(1.15);
    expect(zoomIn / zoomOf(g, middle!, component)).toBeLessThan(1.2);
    await openTab(page, 'properties');
    await openTab(page, 'graph');
    await until(async () => (await graphTab(page)).width > 0, 'the drawing shown again');
    await page.waitForTimeout(200);
    const back = await graphTab(page);
    expect(Math.abs(zoomOf(back, middle!, component) / zoomIn - 1)).toBeLessThanOrEqual(0.001);
    expect(apartBy(back.rendered[middle!]!, zoomed.rendered[middle!]!)).toBeLessThanOrEqual(1);
    await relate(component, 'Warehouse');
    await statsRead('4 elements · 3 relationships');
    await rest('the graph at rest with a fourth element');
    const kept = await graphTab(page);
    expect(Math.abs(zoomOf(kept, middle!, component) / zoomIn - 1)).toBeLessThanOrEqual(0.001);
    expect(apartBy(kept.rendered[middle!]!, zoomed.rendered[middle!]!)).toBeLessThanOrEqual(1);

    // 9. At rest: a click selects, a double-click recentres and is framed at rest, a drag of the background
    // pans by its length, and the next rest, after a model change, does not re-fit.
    await fitButton.click();
    g = await graphTab(page);
    const farPoint = await pointOf(g, far);
    await page.mouse.click(farPoint.x, farPoint.y);
    await until(async () => (await graphTab(page)).selected === far, 'the far actor selected');
    const componentPoint = await pointOf(await graphTab(page), component);
    await page.mouse.dblclick(componentPoint.x, componentPoint.y);
    await until(async () => (await graphTab(page)).root.startsWith('Dispatch'), 'the component in the middle');
    await rest('the graph recentred at rest');
    g = await graphTab(page);
    expect(framed(g)).toBe(true);
    const box = await cyBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 110, box.y + 10, { steps: 10 });
    await page.mouse.up();
    const panned = await graphTab(page);
    for (const iri of Object.keys(g.rendered)) {
      expect(Math.abs(panned.rendered[iri]!.x - g.rendered[iri]!.x - 100)).toBeLessThanOrEqual(1);
      expect(Math.abs(panned.rendered[iri]!.y - g.rendered[iri]!.y)).toBeLessThanOrEqual(1);
    }
    expect(panned.model).toEqual(g.model);
    await relate(component, 'Supplier');
    await statsRead('5 elements · 4 relationships');
    await rest('the graph at rest after the pan');
    const last = await graphTab(page);
    expect(Math.abs(zoomOf(last, middle!, component) / zoomOf(panned, middle!, component) - 1)).toBeLessThanOrEqual(0.001);
    expect(apartBy(last.rendered[component]!, panned.rendered[component]!)).toBeLessThanOrEqual(1);
    findings.push(
      'graph, live force: at rest and framed, stops; drag pulls and releases; middle pinned; paused while hidden; reduced motion at once; Rings mid-run ends it; camera kept; click, double-click, pan: ok',
    );
  }, 180_000);

  it('draws the graph again where it was, at rest, under the camera it had, when the Graph tab is taken out of the page and put back; the SPARQL editor keeps its query and its keys (WB-DD-1)', async () => {
    // Continues from the test before: five elements round "Dispatch", Force, at rest, the camera panned by the user.
    // The workbench takes no panel out of the page (WB-DD-1); a panel moved elsewhere in the page would be.
    const rest = (what: string) => until(async () => (await graphTab(page)).layout === 'settled', what);
    /** Take a panel out of the page and put it back where it was, among the shell's children. */
    const putBack = (selector: string) =>
      page.evaluate((s) => {
        const panel = document.querySelector(s)!;
        const [parent, next] = [panel.parentNode!, panel.nextSibling];
        panel.remove();
        parent.insertBefore(panel, next);
      }, selector);
    await rest('the graph at rest');
    const before = await graphTab(page);
    const drawn = Object.keys(before.model);
    expect(drawn).toHaveLength(5);

    await putBack('graph-panel');
    await until(async () => Object.keys((await graphTab(page)).model).length === drawn.length, 'the graph drawn again');
    const after = await graphTab(page);
    expect(after.layout).toBe('settled');
    expect(after.stats).toBe(before.stats);
    expect(after.root).toBe(before.root);
    for (const iri of drawn) {
      expect(apartBy(after.model[iri]!, before.model[iri]!), iri).toBeLessThanOrEqual(0.5);
      expect(apartBy(after.rendered[iri]!, before.rendered[iri]!), iri).toBeLessThanOrEqual(1);
    }
    // At rest, it stays at rest; and the drawing made again takes a click.
    await page.waitForTimeout(500);
    const later = await graphTab(page);
    expect(later.layout).toBe('settled');
    for (const iri of drawn) expect(apartBy(later.model[iri]!, before.model[iri]!), iri).toBeLessThanOrEqual(0.5);
    const other = drawn.find((iri) => iri !== later.selected)!;
    const box = (await page.locator('graph-panel .cy').boundingBox())!;
    await page.mouse.click(box.x + later.rendered[other]!.x, box.y + later.rendered[other]!.y);
    await until(async () => (await graphTab(page)).selected === other, 'the element clicked selected');

    // The SPARQL editor: made again with its query, which is typed into and run by Ctrl+Enter, its own key.
    await openTab(page, 'sparql');
    const editor = page.locator('sparql-editor');
    const query = 'SELECT ?s WHERE { ?s a <https://meta.linked.archi/archimate4/onto#BusinessActor> }';
    const asked = () => page.evaluate(() => (window as any).__LA_GRAM_UI__.sparqlEditor.getQuery() as string);
    await page.evaluate((q) => (window as any).__LA_GRAM_UI__.sparqlEditor.setQuery(q), query);
    await putBack('sparql-editor');
    await editor.locator('.cm-content').waitFor({ state: 'visible' });
    expect(await editor.locator('.cm-editor').count()).toBe(1);
    expect(await asked()).toBe(query);
    // To the query's end: it wraps, and End goes to the end of a row. Select all, then → collapses to the end.
    await editor.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(' LIMIT 1');
    expect(await asked()).toBe(`${query} LIMIT 1`);
    await page.keyboard.press('Control+Enter');
    await until(async () => (await editor.locator('tbody tr').count()) === 1, 'the query run');
    await openTab(page, 'graph');
    await rest('the graph at rest again');
    findings.push('graph and SPARQL editor taken out of the page and put back: drawn again where it was, at rest, same camera; query kept and run: ok');
  }, 60_000);

  it('sets the forces with sliders (Req 17.13): keys on Link distance move the graph, framed at rest, the middle pinned; laid out at once only when let go; remembered across a reload; Reset forgets them; shown with Force only', async () => {
    // Continues from the test before: five elements round "Dispatch", Force, at rest, depth 2.
    const panel = page.locator('graph-panel');
    const rest = (what: string) => until(async () => (await graphTab(page)).layout === 'settled', what);
    const forces = panel.locator('details.forces');
    const link = panel.getByLabel('Link distance');
    const charge = panel.getByLabel('Charge strength');
    const collide = panel.getByLabel('Collision radius');
    const sliders = async () => [await link.inputValue(), await charge.inputValue(), await collide.inputValue()];
    const shown = async () => Promise.all(['force-link', 'force-charge', 'force-collide'].map((id) => panel.locator(`output[for="${id}"]`).innerText()));
    const storedForces = async () => page.evaluate(() => localStorage.getItem('la-gram:graph-forces'));
    const middle = await page.evaluate(() => (window as any).__LA_GRAM_UI__.graphPanel.rootIri as string);
    /** The mean distance, in model units, from the middle element to the others. */
    const spread = (g: GraphTab) => {
      const others = Object.keys(g.model).filter((iri) => iri !== middle);
      return others.reduce((sum, iri) => sum + apartBy(g.model[iri]!, g.model[middle]!), 0) / others.length;
    };
    await rest('the graph at rest');
    const before = await graphTab(page);
    expect(before.stats).toBe('5 elements · 4 relationships');

    // 1. Folded at first; opened, the defaults.
    expect(await forces.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    await forces.locator('summary').click();
    expect(await sliders()).toEqual(['180', '350', '1']);
    expect(await shown()).toEqual(['180 px', '350', '1.0×']);

    // 2. By keyboard: Tab to Link distance, its focus ring shown; End and ←: 390 px. The graph runs, and comes to
    // rest with longer lines, the middle element where it was, framed; the three remembered.
    await page.keyboard.press('Tab');
    expect(await link.evaluate((el) => (el.getRootNode() as ShadowRoot).activeElement === el)).toBe(true);
    expect(await link.evaluate((el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el).outlineWidth, getComputedStyle(el).outlineColor])).toEqual([
      'solid',
      '2px',
      'rgb(26, 115, 232)',
    ]);
    await page.keyboard.press('End');
    expect((await graphTab(page)).layout).toBe('running');
    await page.keyboard.press('ArrowLeft');
    expect(await link.inputValue()).toBe('390');
    expect((await shown())[0]).toBe('390 px');
    expect(await link.getAttribute('aria-valuetext')).toBe('390 pixels');
    await rest('the graph at rest with longer lines');
    const longer = await graphTab(page);
    expect(spread(longer)).toBeGreaterThan(spread(before) + 40);
    expect(apartBy(longer.model[middle]!, before.model[middle]!)).toBeLessThan(0.5);
    expect(framed(longer)).toBe(true);
    expect(JSON.parse((await storedForces())!)).toEqual({ linkDistance: 390, chargeStrength: -350, collideScale: 1 });
    await session.screenshot('workbench-graph-forces');

    // 3. A click still selects; Collision radius at 2.0×: the graph runs again and comes to rest.
    const other = Object.keys(longer.rendered).find((iri) => iri !== middle)!;
    const box = (await panel.locator('.cy').boundingBox())!;
    await page.mouse.click(box.x + longer.rendered[other]!.x, box.y + longer.rendered[other]!.y);
    await until(async () => (await graphTab(page)).selected === other, 'the element selected');
    await collide.fill('2');
    expect((await shown())[2]).toBe('2.0×');
    expect(await collide.getAttribute('aria-valuetext')).toBe('2.0 times');
    await rest('the graph at rest at 2.0×');
    expect(JSON.parse((await storedForces())!)).toMatchObject({ collideScale: 2 });

    // 4. Under reduced motion, laid out at once: a slider moving changes nothing; let go, the graph is shown at rest.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const still = await graphTab(page);
    await charge.evaluate((el) => {
      (el as HTMLInputElement).value = '1000';
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    });
    expect((await shown())[1]).toBe('1000');
    expect((await graphTab(page)).model).toEqual(still.model);
    await charge.evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })));
    const pushed = await graphTab(page);
    expect(pushed.layout).toBe('settled');
    expect(pushed.model).not.toEqual(still.model);
    expect(apartBy(pushed.model[middle]!, still.model[middle]!)).toBeLessThan(0.5);
    await page.emulateMedia({ reducedMotion: null });

    // 5. Rings and Tree have no forces; Force has them again.
    const layout = panel.locator('select[aria-label="Layout"]');
    await layout.selectOption('rings');
    await until(async () => (await forces.count()) === 0, 'no forces with Rings');
    await layout.selectOption('tree');
    await until(async () => (await forces.count()) === 0, 'no forces with Tree');
    await layout.selectOption('force');
    await forces.waitFor({ state: 'attached' });
    await rest('Force at rest again');

    // 6. Remembered across a reload. la-gram asks before leaving a changed model: leave it.
    const leave = (dialog: Dialog) => void dialog.accept();
    page.on('dialog', leave);
    await page.reload();
    await waitForAppReady(page);
    page.off('dialog', leave);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.showBottomTab('graph'));
    await forces.waitFor({ state: 'visible' });
    expect(await sliders()).toEqual(['390', '1000', '2']);

    // 7. Reset: the defaults, and nothing remembered.
    await forces.locator('summary').click();
    await panel.locator('details.forces button[data-force="reset"]').click();
    await until(async () => (await sliders()).join() === '180,350,1', 'the defaults');
    expect(await shown()).toEqual(['180 px', '350', '1.0×']);
    expect(await storedForces()).toBeNull();
    findings.push('graph forces: keys on Link distance move the graph, framed at rest, middle pinned; reduced motion on release only; remembered across a reload; Reset forgets; Force only: ok');
  }, 120_000);
});

describe('nesting', () => {
  it('drops an element into another: drawn inside, stored inside, and the relationship asked for', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const team = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const iri = app.components.elementManager
        .createElement('https://meta.linked.archi/archimate4/onto#Collaboration', app.session.modelIri, { label: 'Sales team' }).value;
      app.components.viewManager.addElementToView(app.session.activeViewIri, iri, { x: 150, y: 100, width: 400, height: 250 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return iri as string;
    });
    await dropActor(page, 350, 240);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const [actor] = (await model(page)).actors;
    const parentOf = () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getNode(app.session.activeViewIri, iri)?.parentElementIri as string | undefined;
      }, actor);
    expect(await parentOf()).toBe(team);

    // Which relationship the nesting stands for: what the notation lets nesting draw and the metamodel permits.
    const entries = page.locator('.djs-popup .entry');
    await entries.first().waitFor({ state: 'visible' });
    const labels = (await entries.allInnerTexts()).map((s) => s.split('\n')[0].trim());
    expect(labels).toContain('Aggregation');
    expect(labels.at(-1)).toBe('None');
    await session.screenshot('workbench-nesting-offer');
    await entries.filter({ hasText: 'Aggregation' }).first().click();
    const related = await page.evaluate(
      ([a, b]) => (window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationshipsOf(b)
        .filter((r: any) => r.sourceIri === a).map((r: any) => r.classIri.split('#')[1]) as string[],
      [team, actor],
    );
    expect(related).toEqual(['Aggregation']);
    findings.push(`nesting: offered ${labels.join(', ')}`);
  }, 60_000);

  it('drags a view’s row from the tree into an element’s box: a reference to it, drawn and kept inside, refining it if asked; a line drawn to it is a relationship with the view; it opens it (Req 3.23, VC-3, VC-5)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const { team, clerk, payments, holder } = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const holder = app.session.activeViewIri as string;
      const payments = app.session.createView('Diagram', { label: 'Payments', open: false }) as string;
      const team = app.components.elementManager
        .createElement('https://meta.linked.archi/archimate4/onto#Collaboration', app.session.modelIri, { label: 'Sales team' }).value as string;
      app.components.viewManager.addElementToView(holder, team, { x: 150, y: 100, width: 400, height: 250 });
      const clerk = app.components.elementManager
        .createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri, { label: 'Clerk' }).value as string;
      app.components.viewManager.addElementToView(holder, clerk, { x: 700, y: 150, width: 120, height: 55 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { team, clerk, payments, holder };
    });
    const row = page.locator(`model-explorer .row[data-iri="${payments}"]`);
    await row.waitFor({ state: 'visible' });
    const from = (await row.boundingBox())!;
    const box = (await page.locator(`.djs-element[data-element-id="${team}"]`).boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 20, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(450);

    const references = () =>
      page.evaluate((view) => {
        const app = (window as any).__LA_GRAM_APP__;
        return (app.components.viewManager.getNodes(view) as any[])
          .filter((n) => n.figure?.kind === 'reference')
          .map((n) => ({ node: n.nodeIri as string, opens: n.figure.view as string, inside: n.parentElementIri as string | undefined }));
      }, holder);
    await until(async () => (await references()).length === 1, 'the reference');
    const [reference] = await references();
    expect(reference).toMatchObject({ opens: payments, inside: team });
    const drawn = page.locator(`.djs-element[data-element-id="${reference!.node}"]`);
    await expect(drawn.locator('[data-view-reference]').count()).resolves.toBe(1);
    await expect(drawn.textContent()).resolves.toContain('Payments');

    // Inside an element's box, it asks what the nesting stands for: the element having the view as a part, or the
    // view refining the element (VC-5).
    const entries = page.locator('.djs-popup .entry');
    await entries.first().waitFor({ state: 'visible' });
    const labels = (await entries.allInnerTexts()).map((s) => s.split('\n')[0].trim());
    expect(labels).toEqual(['Has Part', 'Refines', 'None']);
    await session.screenshot('workbench-view-reference');
    await entries.filter({ hasText: 'Refines' }).first().click();
    const relationshipsOf = (iri: string) =>
      page.evaluate(
        (end) =>
          ((window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationshipsOf(end) as any[]).map((r) => ({
            iri: r.iri as string,
            from: r.sourceIri as string,
            to: r.targetIri as string,
            type: (r.classIri as string).split('#')[1],
          })),
        iri,
      );
    await until(async () => (await relationshipsOf(payments)).length === 1, 'the view refining the element');
    expect((await relationshipsOf(payments))[0]).toMatchObject({ from: payments, to: team, type: 'Refines' });

    // A line drawn with the pad from an element to it is a relationship with the view, drawn to the reference (VC-3).
    await page.locator(`.djs-shape[data-element-id="${clerk}"]`).click();
    const connect = page.locator('.djs-context-pad .context-pad-connect');
    await connect.waitFor({ state: 'visible' });
    await connect.click();
    const to = (await drawn.boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.down();
    await page.mouse.up();
    await until(async () => (await relationshipsOf(clerk)).length === 1, 'the relationship with the view');
    const [line] = await relationshipsOf(clerk);
    expect(line).toMatchObject({ from: clerk, to: payments, type: 'Association' });
    const link = await page.evaluate(
      ([view, rel]) =>
        ((window as any).__LA_GRAM_APP__.components.viewManager.getLinks(view) as any[]).find((l) => l.relationshipIri === rel),
      [holder, line!.iri],
    );
    expect(link).toMatchObject({ targetNodeIri: reference!.node, targetElementIri: payments });
    expect(await page.locator(`.djs-connection [data-relationship-iri="${line!.iri}"]`).count()).toBe(1);
    expect(session.diagnostics.pageErrors).toEqual([]);

    // Double-clicked, it opens the view it references.
    await page.keyboard.press('Escape');
    await drawn.dblclick();
    await until(async () => (await model(page)).activeView === payments, 'the referenced view');
  }, 60_000);
});

describe('renaming on the canvas', () => {
  it('edits an element’s name in its box: double-click or F2, Enter keeps, Esc drops, undo restores', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const [actor] = (await model(page)).actors;
    const names = async () =>
      page.evaluate(
        (iri) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#prefLabel' })
            .map((q: any) => `${q.object.value}@${q.object.language}`) as string[],
        actor,
      );
    const shape = page.locator(`${SHAPE}[data-element-id="${actor}"]`);
    const drawn = async () =>
      (await shape.locator('text tspan').evaluateAll((lines) => lines.map((t) => t.textContent ?? '')))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    const editor = page.locator('.djs-direct-editing-content');
    expect(await names()).toEqual(['Business Actor@en']);

    // Double-click: the name is selected in a box over the shape; typing replaces it.
    await shape.dblclick();
    await editor.waitFor({ state: 'visible' });
    expect(await editor.innerText()).toBe('Business Actor');
    await session.screenshot('workbench-rename-editing');
    await page.keyboard.type('Front  desk clerk');
    await page.keyboard.press('Enter');
    await editor.waitFor({ state: 'hidden' });
    await until(async () => (await names())[0] === 'Front desk clerk@en', 'the new name in the model');
    expect(await drawn()).toBe('Front desk clerk');
    // The tree follows.
    await page.locator('model-explorer').getByText('Front desk clerk').first().waitFor({ state: 'visible' });

    // Undo gives the old name back, in the model and on the canvas.
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await page.keyboard.press('Control+z');
    await until(async () => (await names())[0] === 'Business Actor@en', 'the old name back');
    expect(await drawn()).toBe('Business Actor');
    await page.keyboard.press('Control+y');
    await until(async () => (await names())[0] === 'Front desk clerk@en', 'redone');

    // F2 on the selected element; Esc drops the edit.
    await shape.click();
    await page.keyboard.press('F2');
    await editor.waitFor({ state: 'visible' });
    await page.keyboard.type('Nobody');
    await page.keyboard.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    expect(await names()).toEqual(['Front desk clerk@en']);

    // A name cannot be emptied.
    await shape.dblclick();
    await editor.waitFor({ state: 'visible' });
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await editor.waitFor({ state: 'hidden' });
    expect(await names()).toEqual(['Front desk clerk@en']);
    expect(await drawn()).toBe('Front desk clerk');
    findings.push('rename on canvas: double-click/F2, Enter, Esc, undo/redo, empty refused: ok');
  }, 60_000);

  it('a long name is cut short with "…"; Fit height to text, the toolbar’s Fit to text and its ▾ menu show it all, undoably (Req 22.13)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const [actor] = (await model(page)).actors;
    const LONG = 'Customer onboarding and verification desk of the retail and business banking branches';
    const bounds = async () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getNode(app.session.activeViewIri, iri).bounds as { x: number; y: number; width: number; height: number };
      }, actor);
    const shape = page.locator(`${SHAPE}[data-element-id="${actor}"]`);
    const lines = async () => shape.locator('text tspan').evaluateAll((spans) => spans.map((t) => t.textContent ?? ''));
    const all = (text: string[]) => text.join('').replace(/\s/g, '');

    await shape.dblclick();
    await page.locator('.djs-direct-editing-content').waitFor({ state: 'visible' });
    await page.keyboard.type(LONG);
    await page.keyboard.press('Enter');
    await until(async () => (await lines()).at(-1)?.endsWith('…') === true, 'the name cut short, with "…"');
    const before = await bounds();

    // Its right-click menu: its height fitted, its width kept; all of the name drawn.
    await shape.click({ button: 'right' });
    const contextMenu = page.locator('.djs-popup.la-context-menu');
    await contextMenu.waitFor({ state: 'visible' });
    await contextMenu.locator('.entry', { hasText: 'Fit height to text' }).click();
    await until(async () => (await bounds()).height > before.height, 'a taller box');
    expect((await bounds()).width).toBe(before.width);
    await until(async () => all(await lines()) === all([LONG]), 'all of the name drawn');
    expect(await page.locator('.la-toast', { hasText: 'Fitted 1 element to its text.' }).count()).toBeGreaterThan(0);
    await session.screenshot('workbench-fit-height-to-text');

    // One step to undo.
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await page.keyboard.press('Control+z');
    await until(async () => (await bounds()).height === before.height, 'the box as it was');

    // The toolbar's button, the element selected: width and height, as it is at first.
    await shape.click();
    const fitButton = page.locator('canvas-toolbar button[data-quick="fit-text"]');
    await fitButton.click();
    await until(async () => (await bounds()).width > before.width && (await bounds()).height > before.height, 'wider and taller');
    await until(async () => all(await lines()) === all([LONG]), 'all of the name drawn');
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await page.keyboard.press('Control+z');
    await until(async () => (await bounds()).width === before.width && (await bounds()).height === before.height, 'the box as it was');

    // Its ▾: the three ways, as the right-click menu has them; one picked fits at once, and the button does it next.
    await shape.click();
    await page.locator('canvas-toolbar button[data-action="fit-menu"]').click();
    const fitMenu = page.locator('canvas-toolbar .menu[aria-label="Fit to text"]');
    await fitMenu.waitFor({ state: 'visible' });
    expect((await fitMenu.locator('button').allInnerTexts()).map((t) => t.trim())).toEqual(['Fit to text', 'Fit width to text', 'Fit height to text']);
    await session.screenshot('workbench-fit-to-text-menu');
    await fitMenu.locator('button[data-fit="width"]').click();
    await until(async () => (await bounds()).width > before.width, 'a wider box');
    expect((await bounds()).height).toBe(before.height);
    expect(await fitButton.getAttribute('title')).toContain('width only');
    findings.push('fit to text: "…" on a name cut short, right-click Fit height to text, toolbar Fit to text and its ▾ menu, undo: ok');
  }, 60_000);

  it('Match size’s ▾ picks what the match buttons match to; the smallest picked, Match size makes the selected the smallest (Req 22.15)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const [small, large] = await page.evaluate((actor) => {
      const app = (window as any).__LA_GRAM_APP__;
      const c = app.components;
      const made = ['Small', 'Large'].map((label) => c.elementManager.createElement(actor, app.session.modelIri, { label }).value as string);
      c.viewManager.addElementToView(app.session.activeViewIri, made[0], { x: 100, y: 100, width: 120, height: 55 });
      c.viewManager.addElementToView(app.session.activeViewIri, made[1], { x: 400, y: 100, width: 200, height: 100 });
      c.eventBus.emit('model-changed', { origin: 'test' });
      return made;
    }, BUSINESS_ACTOR);
    const size = (iri: string) =>
      page.evaluate((element) => {
        const app = (window as any).__LA_GRAM_APP__;
        const { width, height } = app.components.viewManager.getNode(app.session.activeViewIri, element).bounds;
        return { width, height } as { width: number; height: number };
      }, iri);
    await page.locator(`${SHAPE}[data-element-id="${small}"]`).click();
    await page.locator(`${SHAPE}[data-element-id="${large}"]`).click({ modifiers: ['Shift'] });
    const matchSize = page.locator('canvas-toolbar button[data-quick="match-size"]');
    await until(async () => !(await matchSize.isDisabled()), 'Match size enabled for the two');
    expect(await matchSize.getAttribute('title')).toContain('to the largest');

    await page.locator('canvas-toolbar button[data-action="match-menu"]').click();
    const menu = page.locator('canvas-toolbar .menu[aria-label="Match to"]');
    await menu.waitFor({ state: 'visible' });
    expect((await menu.locator('button').allInnerTexts()).map((t) => t.trim())).toEqual(['To the largest', 'To the smallest', 'To the median']);
    expect(await menu.locator('button[aria-checked="true"]').getAttribute('data-match')).toBe('largest');
    await session.screenshot('workbench-match-to-menu');
    await menu.locator('button[data-match="smallest"]').click();
    await menu.waitFor({ state: 'detached' });
    // Picked, nothing resized: the buttons say what they match to now.
    expect(await page.locator('.la-toast', { hasText: 'now match to the smallest' }).count()).toBeGreaterThan(0);
    expect(await size(large)).toEqual({ width: 200, height: 100 });
    expect(await matchSize.getAttribute('title')).toContain('to the smallest');

    await matchSize.click();
    await until(async () => JSON.stringify(await size(large)) === JSON.stringify({ width: 120, height: 55 }), 'the large one made the smallest');
    expect(await size(small)).toEqual({ width: 120, height: 55 });
    // One step to undo.
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await size(large)).width === 200, 'the large one as it was');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('match to: ▾ beside Match size picks the smallest, nothing resized until Match size, undo: ok');
  }, 60_000);

  it('one placement of an element clicked, its other placements are outlined, not selected (Req 3.14)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const { clerk, nodes } = await page.evaluate((actor) => {
      const app = (window as any).__LA_GRAM_APP__;
      const c = app.components;
      const view = app.session.activeViewIri;
      const clerk = c.elementManager.createElement(actor, app.session.modelIri, { label: 'Clerk' }).value as string;
      const nodes = [120, 300, 480].map((x) => c.viewManager.addElementToView(view, clerk, { x, y: 120, width: 120, height: 55 }, { another: true }) as string);
      c.eventBus.emit('model-changed', { origin: 'test' });
      return { clerk, nodes };
    }, BUSINESS_ACTOR);
    // The placements by where they are: which carries which id depends on the IRIs minted.
    const shapes = page.locator(`${SHAPE}[data-element-id="${clerk}"], ${nodes.map((n) => `${SHAPE}[data-element-id="${n}"]`).join(', ')}`);
    await until(async () => (await shapes.count()) === 3, 'three placements');
    const placed = [];
    for (let i = 0; i < 3; i++) placed.push({ shape: shapes.nth(i), x: (await shapes.nth(i).boundingBox())!.x });
    const [left, middle, right] = placed.sort((a, b) => a.x - b.x).map((p) => p.shape);
    const marked = () => Promise.all([left!, middle!, right!].map(async (shape) => ((await shape.getAttribute('class')) ?? '').includes('la-same-concept')));

    await middle!.click();
    await until(async () => JSON.stringify(await marked()) === JSON.stringify([true, false, true]), 'the other two outlined');
    // Outlined, not selected: the outline shows, and the selection is the one clicked.
    const outline = await left!.locator('.djs-outline').evaluate((el) => {
      const style = getComputedStyle(el);
      return { visibility: style.visibility, stroke: style.stroke };
    });
    expect(outline).toEqual({ visibility: 'visible', stroke: 'rgb(26, 115, 232)' });
    expect(((await left!.getAttribute('class')) ?? '').includes('selected')).toBe(false);
    await session.screenshot('workbench-same-element-outlined');

    // Clicked away: no outline.
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await until(async () => JSON.stringify(await marked()) === JSON.stringify([false, false, false]), 'none outlined');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('placed more than once: one clicked, the others outlined, not selected; cleared with the selection: ok');
  }, 60_000);

  it('a diagonal line hovered or selected is highlighted along itself, never by a box around it (Req 11.14)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const serving = await page.evaluate((am4) => {
      const app = (window as any).__LA_GRAM_APP__;
      const c = app.components;
      const view = app.session.activeViewIri;
      const [web, api] = ['Web', 'API'].map((label) => c.elementManager.createElement(`${am4}ApplicationComponent`, app.session.modelIri, { label }).value as string);
      c.viewManager.addElementToView(view, web, { x: 120, y: 100, width: 120, height: 55 });
      c.viewManager.addElementToView(view, api, { x: 520, y: 380, width: 120, height: 55 });
      const rel = c.relationshipManager.createQualifiedRelationship({ typeIri: `${am4}Serving`, sourceIri: api, targetIri: web, modelIri: app.session.modelIri }).iri as string;
      c.viewManager.addRelationshipToView(view, rel);
      c.eventBus.emit('model-changed', { origin: 'test' });
      return rel;
    }, 'https://meta.linked.archi/archimate4/onto#');
    const line = page.locator(`.djs-connection[data-element-id="${serving}"]`);
    await line.waitFor({ state: 'attached' });
    const outline = line.locator('.djs-outline');
    const look = () =>
      outline.evaluate((el) => {
        const style = getComputedStyle(el);
        return { tag: el.localName, shown: style.visibility === 'visible' && style.display !== 'none', stroke: style.stroke, width: style.strokeWidth };
      });
    // A path along the line, at its middle: the line's own path's.
    expect((await look()).tag).toBe('path');
    expect(await outline.getAttribute('d')).toMatch(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/);
    const box = (await line.locator('.djs-visual .la-connection').boundingBox())!;
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    // Hovered: a band along the line, in the hover's colour.
    await page.mouse.move(middle.x, middle.y);
    await until(async () => (await look()).shown, 'the hovered line highlighted');
    expect(await look()).toMatchObject({ stroke: 'rgb(123, 170, 247)', width: '8px' });
    await session.screenshot('workbench-line-hover');

    // Selected: its handles, and the band along it, in the selection's blue.
    await page.mouse.click(middle.x, middle.y);
    await until(async () => ((await line.getAttribute('class')) ?? '').includes('selected'), 'the line selected');
    await page.mouse.move(middle.x + 200, middle.y + 150);
    await until(async () => JSON.stringify(await look()) === JSON.stringify({ tag: 'path', shown: true, stroke: 'rgb(26, 115, 232)', width: '8px' }), 'the selected line highlighted');
    expect(await page.locator('.djs-bendpoint').count()).toBeGreaterThan(0);

    // Drawn again from another placement of API: selected here, that line is drawn blue with the band along it.
    const again = await page.evaluate(
      ({ rel }) => {
        const app = (window as any).__LA_GRAM_APP__;
        const c = app.components;
        const view = app.session.activeViewIri;
        const api = c.relationshipManager.getRelationship(rel).sourceIri as string;
        const node = c.viewManager.addElementToView(view, api, { x: 520, y: 100, width: 120, height: 55 }, { another: true }) as string;
        const web = c.viewManager.getNodes(view).find((n: any) => n.elementIri !== api).nodeIri as string;
        const link = c.viewManager.addRelationshipToView(view, rel, undefined, { sourceNodeIri: node, targetNodeIri: web }, { another: true }) as string;
        c.eventBus.emit('model-changed', { origin: 'test' });
        return link;
      },
      { rel: serving },
    );
    const other = page.locator(`.djs-connection[data-element-id="${again}"]`);
    await other.waitFor({ state: 'attached' });
    // Clicked afresh, a quarter along — clear of the middle, where a selected line's segment handle is.
    await page.locator('.la-diagram-host').click({ position: { x: 900, y: 600 } });
    await page.mouse.click(box.x + box.width / 4, box.y + box.height / 4);
    await until(async () => ((await line.getAttribute('class')) ?? '').includes('selected'), 'the first line selected again');
    await until(async () => ((await other.getAttribute('class')) ?? '').includes('la-same-concept'), 'the other line marked');
    expect(
      await other.evaluate((el) => {
        const band = getComputedStyle(el.querySelector('.djs-outline')!);
        return { tag: el.querySelector('.djs-outline')!.localName, band: band.stroke, shown: band.visibility, line: getComputedStyle(el.querySelector('.la-connection')!).stroke };
      }),
    ).toEqual({ tag: 'path', band: 'rgb(26, 115, 232)', shown: 'visible', line: 'rgb(26, 115, 232)' });
    await page.mouse.move(middle.x + 200, middle.y + 150);
    await session.screenshot('workbench-line-selected');

    // Nothing selected, not hovered: no band.
    await page.locator('.la-diagram-host').click({ position: { x: 900, y: 600 } });
    await until(async () => !(await look()).shown, 'no band');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('a diagonal line hovered or selected: a band along it, not a box: ok');
  }, 60_000);

  it('names a relationship on its line, shows names only when switched on, and removes an emptied one, undoably', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const rel = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + type, m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x, y: 100, width: 120, height: 55 });
        return iri;
      };
      const a = make('ApplicationComponent', 'Portal', 100);
      const b = make('BusinessActor', 'Clerk', 500);
      const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: a, targetIri: b, modelIri: m }).iri;
      app.components.viewManager.addRelationshipToView(v, r);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return r as string;
    });
    const names = async () =>
      page.evaluate(
        (iri) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#prefLabel' })
            .map((q: any) => `${q.object.value}@${q.object.language}`) as string[],
        rel,
      );
    const drawn = async () =>
      (await page.locator(`.djs-connection[data-element-id="${rel}"] .la-connection-label tspan`).allTextContents()).join(' ');
    // The middle of the line, on the page.
    const mid = await page.evaluate((r) => {
      const d = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram();
      const line = d.get('elementRegistry').get(r);
      const canvas = d.get('canvas');
      const vb = canvas.viewbox();
      const svg = canvas._svg.getBoundingClientRect();
      const [p, q] = [line.waypoints[0], line.waypoints[line.waypoints.length - 1]];
      return { x: svg.x + ((p.x + q.x) / 2 - vb.x) * vb.scale, y: svg.y + ((p.y + q.y) / 2 - vb.y) * vb.scale };
    }, rel);
    const editor = page.locator('.djs-direct-editing-content');
    const namesSwitch = page.locator('canvas-toolbar button[data-switch="relationship-names"]');
    const blank = async () => page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });

    // Unnamed, and names are off: the box opens empty — not with the type's name.
    expect(await namesSwitch.getAttribute('aria-pressed')).toBe('false');
    await page.mouse.dblclick(mid.x, mid.y);
    await editor.waitFor({ state: 'visible' });
    expect(await editor.innerText()).toBe('');
    await page.keyboard.type('Serves the clerk');
    await page.keyboard.press('Enter');
    await editor.waitFor({ state: 'hidden' });
    await until(async () => (await names())[0] === 'Serves the clerk@en', 'the name in the model');
    expect(await drawn()).toBe('');

    // Switched on: the name is on the line; the switch is remembered.
    await namesSwitch.click();
    expect(await namesSwitch.getAttribute('aria-pressed')).toBe('true');
    expect(await drawn()).toBe('Serves the clerk');
    expect(await page.evaluate(() => localStorage.getItem('la-gram:canvas-relationship-names'))).toBe('true');
    await session.screenshot('workbench-relationship-name');

    // Undo takes the name away, from the model and the line; redo brings it back.
    await blank();
    await page.keyboard.press('Control+z');
    await until(async () => (await names()).length === 0, 'the name undone');
    expect(await drawn()).toBe('');
    await page.keyboard.press('Control+y');
    await until(async () => (await names())[0] === 'Serves the clerk@en', 'redone');
    expect(await drawn()).toBe('Serves the clerk');

    // F2 on the selected line; emptied, the name is removed.
    await page.mouse.click(mid.x, mid.y);
    await page.keyboard.press('F2');
    await editor.waitFor({ state: 'visible' });
    expect(await editor.innerText()).toBe('Serves the clerk');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await editor.waitFor({ state: 'hidden' });
    await until(async () => (await names()).length === 0, 'the name removed');
    expect(await drawn()).toBe('');

    // Switched off again for the pages after.
    await namesSwitch.click();
    expect(await namesSwitch.getAttribute('aria-pressed')).toBe('false');
    findings.push('relationship name on its line: double-click/F2, names switch, undo/redo, emptied removed: ok');
  }, 60_000);
});

describe('moving a relationship’s name', () => {
  it('drags the name off the middle — not the line — keeps it in the view, follows the line, and moves it back, undoably', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + type, m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x, y: 100, width: 120, height: 55 });
        return iri;
      };
      const a = make('ApplicationComponent', 'Portal', 100);
      const b = make('BusinessActor', 'Clerk', 500);
      const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: a, targetIri: b, modelIri: m }).iri;
      app.components.store.addQuads([
        {
          termType: 'Quad', value: '',
          subject: { termType: 'NamedNode', value: r },
          predicate: { termType: 'NamedNode', value: 'http://www.w3.org/2004/02/skos/core#prefLabel' },
          object: { termType: 'Literal', value: 'Serves the clerk', language: 'en', datatype: { termType: 'NamedNode', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#langString' } },
          graph: { termType: 'DefaultGraph', value: '' },
        },
      ]);
      app.components.viewManager.addRelationshipToView(v, r);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { a, b, r, v };
    });
    const namesSwitch = page.locator('canvas-toolbar button[data-switch="relationship-names"]');
    await namesSwitch.click();
    const name = page.locator(`.djs-connection[data-element-id="${ids.r}"] .la-connection-label rect`);
    await name.waitFor({ state: 'attached' });
    // The name's box fits the name as drawn — measured, not estimated: 2 px each side.
    const fit = await page.evaluate((r) => {
      const group = document.querySelector(`.djs-connection[data-element-id="${r}"] .la-connection-label`)!;
      const text = (group.querySelector('text') as SVGTextElement).getBBox().width;
      return { box: Number(group.querySelector('rect')!.getAttribute('width')), text };
    }, ids.r);
    expect(Math.abs(fit.box - (fit.text + 4))).toBeLessThan(1.5);
    const facts = async () =>
      page.evaluate(({ r, v }) => {
        const ui = (window as any).__LA_GRAM_UI__;
        const app = (window as any).__LA_GRAM_APP__;
        const line = ui.diagramCanvas.getDiagram().get('elementRegistry').get(r);
        const link = app.components.viewManager.getLinks(v).find((l: any) => l.relationshipIri === r);
        const w = line.waypoints;
        return {
          route: w.map((p: any) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '),
          middle: { x: (w[0].x + w[w.length - 1].x) / 2, y: (w[0].y + w[w.length - 1].y) / 2 },
          kept: link?.label as { x: number; y: number; width: number; height: number } | undefined,
        };
      }, ids);
    const centre = async () => {
      const box = (await name.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const before = await facts();
    expect(before.kept).toBeUndefined();
    const at = await centre();

    // Pressed on the name — over the segment handle diagram-js draws on the line's middle — and dragged up.
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.move(at.x + 10, at.y - 30, { steps: 5 });
    await page.mouse.move(at.x + 20, at.y - 60, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const moved = await facts();
    // The line stayed where it was; the name went, and the view keeps where.
    expect(moved.route).toBe(before.route);
    expect(moved.kept).toBeDefined();
    const now = await centre();
    expect(now.y).toBeLessThan(at.y - 40);
    expect(now.x).toBeGreaterThan(at.x + 10);
    await session.screenshot('workbench-relationship-name-moved');

    // Undo puts it back at the middle; redo where it was put.
    const blank = async () => page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await blank();
    await page.keyboard.press('Control+z');
    await until(async () => (await facts()).kept === undefined, 'the move undone');
    expect(Math.abs((await centre()).y - at.y)).toBeLessThan(2);
    await page.keyboard.press('Control+y');
    await until(async () => (await facts()).kept !== undefined, 'the move redone');

    // An end moves: the name keeps its place relative to the middle of the line.
    const offsetOf = (f: Awaited<ReturnType<typeof facts>>) => ({
      x: f.kept!.x + f.kept!.width / 2 - f.middle.x,
      y: f.kept!.y + f.kept!.height / 2 - f.middle.y,
    });
    const kept = offsetOf(await facts());
    await page.evaluate((b) => {
      const d = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram();
      d.get('modeling').moveElements([d.get('elementRegistry').get(b)], { x: 0, y: 120 });
    }, ids.b);
    const after = await facts();
    expect(after.route).not.toBe(moved.route);
    expect(Math.abs(offsetOf(after).x - kept.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(offsetOf(after).y - kept.y)).toBeLessThanOrEqual(1);

    // The right-click menu on the name: back to the middle.
    const c = await centre();
    await page.mouse.click(c.x, c.y, { button: 'right' });
    const menu = page.locator('.djs-popup.la-context-menu');
    await menu.waitFor({ state: 'visible' });
    await menu.locator('.entry', { hasText: 'Move name back to its place' }).click();
    await until(async () => (await facts()).kept === undefined, 'the name back at the middle');

    await namesSwitch.click();
    findings.push('relationship name moved: drag (not the line), kept in the view, undo/redo, follows its line, back to the middle: ok');
  }, 60_000);
});

describe('changing an element’s type', () => {
  it('offers the loaded types from the right-click menu and the property panel, keeps the element, warns about relationships, and undoes', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const [actor] = (await model(page)).actors;
    const AM4 = 'https://meta.linked.archi/archimate4/onto#';
    const facts = async () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        const store = app.components.store;
        const nn = (value: string) => ({ termType: 'NamedNode', value });
        return {
          types: store.getQuads(nn(iri), nn('http://www.w3.org/1999/02/22-rdf-syntax-ns#type')).map((q: any) => q.object.value),
          name: store.getQuads(nn(iri), nn('http://www.w3.org/2004/02/skos/core#prefLabel')).map((q: any) => q.object.value)[0],
          drawnType: app.components.viewManager ? (window as any).__LA_GRAM_UI__.diagramCanvas.getElement(iri)?.typeIri : undefined,
        };
      }, actor);
    const shape = page.locator(`${SHAPE}[data-element-id="${actor}"]`); // by IRI: the shapes are in drawing order
    const menu = page.locator('.djs-popup');
    // Right-click: the context menu; "Change type…" opens the type menu.
    const openTypeMenu = async () => {
      await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
      await shape.click({ button: 'right' });
      const context = page.locator('.djs-popup.la-context-menu');
      await context.waitFor({ state: 'visible' });
      await context.locator('.entry', { hasText: 'Change type…' }).click();
      await page.locator('.djs-popup.la-element-replace').waitFor({ state: 'visible' });
    };

    // The right-click menu itself: the actions, in sections; the pad no longer changes an element's type.
    await shape.click({ button: 'right' });
    const contextMenu = page.locator('.djs-popup.la-context-menu');
    await contextMenu.waitFor({ state: 'visible' });
    expect((await contextMenu.locator('.entry').allInnerTexts()).map((t) => t.trim())).toEqual([
      'Rename',
      'Change type…',
      // A highlight (AL-5).
      'Highlight',
      'Cut',
      'Copy',
      'Duplicate',
      'Append…',
      'Fit to text',
      'Fit width to text',
      'Fit height to text',
      'Bring to front',
      'Bring forward',
      'Send backward',
      'Send to back',
      'Properties',
      'Show in model tree',
      'Show history',
      'Show relationship graph',
      'Ask about this element…',
      'Copy IRI',
      'Delete from view',
      'Delete from model…',
    ]);
    expect(await page.locator('.djs-context-pad .context-pad-replace').count()).toBe(0);
    await session.screenshot('workbench-context-menu');
    await page.keyboard.press('Escape');
    await contextMenu.waitFor({ state: 'hidden' });

    // The menu: every loaded element type, grouped as in the palette, the current one marked; searchable.
    await openTypeMenu();
    expect(await menu.locator('.la-element-type').count()).toBeGreaterThan(40);
    expect(await menu.locator('.la-element-type-current').innerText()).toMatch(/Business Actor/);
    await session.screenshot('workbench-change-type-menu');
    await page.keyboard.type('Application Comp');
    await until(async () => (await menu.locator('.la-element-type').count()) === 1, 'the search');
    await menu.locator('.entry', { hasText: 'Application Component' }).first().click();
    // Same element, new type; its default name follows the type; drawn as one.
    await until(async () => (await facts()).types.includes(AM4 + 'ApplicationComponent'), 'the new type');
    expect(await facts()).toEqual({ types: [AM4 + 'ApplicationComponent'], name: 'Application Component', drawnType: AM4 + 'ApplicationComponent' });
    expect((await model(page)).actors).toEqual([]);
    // The About section and the property panel follow.
    await until(async () => (await page.locator('type-guide-panel .header .title').innerText()) === 'About Application Component', 'the guide');

    // Undo: the actor back, with its name.
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await page.keyboard.press('Control+z');
    await until(async () => (await facts()).types.includes(AM4 + 'BusinessActor'), 'the old type back');
    expect(await facts()).toEqual({ types: [AM4 + 'BusinessActor'], name: 'Business Actor', drawnType: AM4 + 'BusinessActor' });

    // With a relationship the new type is not permitted in: named, and kept if the user goes ahead.
    const role = await page.evaluate((actorIri) => {
      const app = (window as any).__LA_GRAM_APP__;
      const model = app.session.modelIri;
      const view = app.session.activeViewIri;
      const role = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#Role', model, { label: 'Cashier' }).value;
      app.components.viewManager.addElementToView(view, role, { x: 600, y: 180, width: 120, height: 55 });
      const rel = app.components.relationshipManager.createQualifiedRelationship({
        typeIri: 'https://meta.linked.archi/archimate4/onto#Assignment',
        sourceIri: actorIri,
        targetIri: role,
        modelIri: model,
      });
      app.components.viewManager.addRelationshipToView(view, rel.iri);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return role as string;
    }, actor);
    await until(async () => (await page.locator(SHAPE).count()) === 2, 'the role');
    await openTypeMenu();
    await page.keyboard.type('Business Object');
    await menu.locator('.entry', { hasText: 'Business Object' }).first().click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.innerText()).toMatch(/Assignment → Cashier/);
    await session.screenshot('workbench-change-type-warning');
    await dialog.locator('.la-button:not(.primary)').first().click(); // Cancel
    await dialog.waitFor({ state: 'hidden' });
    expect((await facts()).types).toEqual([AM4 + 'BusinessActor']);

    await openTypeMenu();
    await page.keyboard.type('Business Object');
    await menu.locator('.entry', { hasText: 'Business Object' }).first().click();
    await dialog.waitFor({ state: 'visible' });
    await dialog.locator('.la-button.primary').click();
    await until(async () => (await facts()).types.includes(AM4 + 'BusinessObject'), 'the business object');
    const kept = await page.evaluate(
      ([a, r]) => (window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationshipsOf(a).filter((x: any) => x.targetIri === r).length,
      [actor, role],
    );
    expect(kept).toBe(1);
    // The same from the property panel's type field.
    // (Showing the tab rather than clicking it: clicking the open tab folds the panel.)
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.showBottomTab('properties'));
    // (A click on an already selected shape deselects it: click the canvas first.)
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await shape.click();
    const typeField = page.locator('property-panel named-picker.type-picker input[type="text"]');
    await typeField.waitFor({ state: 'visible' });
    expect(await typeField.inputValue()).toBe('Business Object');
    const typeRow = page.locator('property-panel .property-row').filter({ has: page.locator('named-picker.type-picker') });
    const typeIri = typeRow.getByRole('button', { name: 'Show the type IRI', exact: true });
    await typeIri.click();
    expect(await typeRow.locator('.iris').innerText()).toContain(AM4 + 'BusinessObject');
    expect(await typeField.getAttribute('aria-expanded')).toBe('false');
    expect((await facts()).types).toEqual([AM4 + 'BusinessObject']);
    await session.screenshot('workbench-type-iri');
    // The same disclosure works from the keyboard without entering the type chooser.
    await typeIri.press('Enter');
    expect(await typeRow.locator('.iris').count()).toBe(0);
    expect(await typeField.getAttribute('aria-expanded')).toBe('false');
    // Searched by name; the list's switch shows the IRIs, and is put back as it was.
    await typeField.click();
    await typeField.fill('Product');
    const productOption = page.locator(`property-panel named-picker.type-picker .option[data-iri="${AM4}Product"]`);
    expect(await productOption.locator('.iri').count()).toBe(0);
    await page.locator('property-panel named-picker.type-picker .iri-switch input').check();
    expect(await productOption.locator('.iri').innerText()).toBe(AM4 + 'Product');
    await page.locator('property-panel named-picker.type-picker .iri-switch input').uncheck();
    await productOption.click();
    // The relationship is still not permitted: the same warning, from here too.
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.innerText()).toMatch(/Assignment → Cashier/);
    await dialog.locator('.la-button.primary').click();
    await until(async () => (await facts()).types.includes(AM4 + 'Product'), 'the product');
    expect(await typeField.inputValue()).toBe('Product');
    await typeIri.click();
    expect(await typeRow.locator('.iris').innerText()).toContain(AM4 + 'Product');
    expect(await typeRow.locator('.iris').innerText()).not.toContain(AM4 + 'BusinessObject');
    expect(await typeField.getAttribute('aria-expanded')).toBe('false');
    findings.push('change element type: right-click menu and property panel (search, current marked), default name follows, undo, not-permitted relationships named and kept: ok');
  }, 90_000);

  it('changes a relationship’s type from the property panel; the type’s IRI a link to a new window (Req 4.23)', async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const rel = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + type, m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x, y: 120, width: 140, height: 60 });
        return iri;
      };
      const actor = make('BusinessActor', 'Clerk', 120);
      const process = make('Process', 'Handle order', 420);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      const iri = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Assignment', sourceIri: actor, targetIri: process, modelIri: m }).iri;
      (window as any).__LA_GRAM_UI__.diagramCanvas.drawExistingRelationship(iri);
      return iri as string;
    });
    const AM4 = 'https://meta.linked.archi/archimate4/onto#';
    const classOf = () => page.evaluate((r) => (window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationship(r)?.classIri, rel);
    await page.evaluate((r) => {
      const ui = (window as any).__LA_GRAM_UI__;
      ui.showBottomTab('properties');
      ui.selectConcept(r);
    }, rel);
    const typeField = page.locator('property-panel named-picker.type-picker input[type="text"]');
    await typeField.waitFor({ state: 'visible' });
    expect(await typeField.inputValue()).toBe('Assignment');
    // The type's IRI, alone, a link that opens it in a new window.
    const typeRow = page.locator('property-panel .property-row').filter({ has: page.locator('named-picker.type-picker') });
    await typeRow.getByRole('button', { name: 'Show the type IRI', exact: true }).click();
    const link = typeRow.locator('.iris a');
    expect(await link.getAttribute('href')).toBe(AM4 + 'Assignment');
    expect(await link.getAttribute('target')).toBe('_blank');
    expect(await typeRow.locator('.iris').innerText()).not.toContain('Property IRI');
    await session.screenshot('workbench-relationship-type');
    // The types the two ends permit; Association picked: the line is an Association now, one undo back.
    await typeField.click();
    await typeField.fill('Association');
    await page.locator(`property-panel named-picker.type-picker .option[data-iri="${AM4}Association"]`).click();
    await until(async () => (await classOf()) === AM4 + 'Association', 'the association');
    await until(async () => (await page.locator(`.djs-connection [data-type-iri="${AM4}Association"], .djs-connection[data-type-iri="${AM4}Association"], [data-type-iri="${AM4}Association"]`).count()) > 0, 'the line redrawn');
    expect(await typeField.inputValue()).toBe('Association');
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await classOf()) === AM4 + 'Assignment', 'the assignment again');
    findings.push('relationship type from the property panel: the ends’ types offered, picked, line redrawn, undone; the type IRI a link: ok');
  }, 90_000);

  it('opens the right-click menu on a relationship — even over its handles — and on the empty canvas, for the view', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + type, m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x, y: 100, width: 120, height: 55 });
        return iri;
      };
      const a = make('ApplicationComponent', 'Portal', 100);
      const b = make('BusinessActor', 'Clerk', 500);
      const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: a, targetIri: b, modelIri: m }).iri;
      app.components.viewManager.addRelationshipToView(v, r);
      app.session.renameView(v, 'Ποιος εξυπηρετεί ποιον;');
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { a, b, r, v };
    });
    // The middle of the line, on the page.
    const mid = await page.evaluate((r) => {
      const d = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram();
      const line = d.get('elementRegistry').get(r);
      const canvas = d.get('canvas');
      const vb = canvas.viewbox();
      const svg = canvas._svg.getBoundingClientRect();
      const [p, q] = [line.waypoints[0], line.waypoints[line.waypoints.length - 1]];
      return { x: svg.x + ((p.x + q.x) / 2 - vb.x) * vb.scale, y: svg.y + ((p.y + q.y) / 2 - vb.y) * vb.scale };
    }, ids.r);
    const menu = page.locator('.djs-popup.la-context-menu');
    const entries = async () => (await menu.locator('.entry').allInnerTexts()).map((t) => t.trim());

    // Hovering the line puts diagram-js's segment handles over it; the right-click still reaches the line.
    await page.mouse.move(mid.x, mid.y);
    await page.waitForTimeout(150);
    await page.mouse.click(mid.x, mid.y, { button: 'right' });
    await menu.waitFor({ state: 'visible' });
    expect(await entries()).toEqual([
      'Rename', 'Change relationship type…', 'Highlight', 'Straight', 'Right angles', 'Horizontal first', 'Vertical first',
      'Properties', 'Show in model tree', 'Show history', 'Show source', 'Show target', 'Copy IRI',
      'Delete from view', 'Delete from model…',
    ]);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });

    // The empty canvas: the open view's menu; "Select all" selects everything drawn.
    const host = (await page.locator('.la-diagram-host').boundingBox())!;
    await page.mouse.click(host.x + host.width - 80, host.y + host.height - 80, { button: 'right' });
    await menu.waitFor({ state: 'visible' });
    expect(await entries()).toEqual([
      'Rename view…', 'Set viewpoint…', 'Duplicate view', 'Arrange view…', 'Arrange relationships…', 'Align to grid…', 'Sizes…', 'Draw relationships…',
      'Select all', 'Zoom to fit', 'View properties', 'Show in model tree', 'Show history', 'Copy IRI', 'Copy view as PNG', 'Copy view as SVG',
      'Export view as SVG', 'Export view as PNG', 'Delete view…',
    ]);
    // Export from it: the pictures — the notation's glyphs — in the file, and a PNG drawn with them, at twice the size.
    const exported: Record<string, Buffer> = {};
    for (const id of ['export-svg', 'export-png']) {
      if (!(await menu.isVisible())) {
        await page.mouse.click(host.x + host.width - 80, host.y + host.height - 80, { button: 'right' });
        await menu.waitFor({ state: 'visible' });
      }
      const [download] = await Promise.all([page.waitForEvent('download'), menu.locator(`.entry[data-id="${id}"]`).click()]);
      expect(download.suggestedFilename()).toBe(`Ποιος-εξυπηρετεί-ποιον.${id === 'export-svg' ? 'svg' : 'png'}`);
      exported[id] = await readFile((await download.path())!);
    }
    const svgFile = exported['export-svg']!.toString('utf8');
    const pictures = [...svgFile.matchAll(/<image\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!);
    expect(pictures.length).toBeGreaterThanOrEqual(2);
    expect(pictures.filter((href) => !href.startsWith('data:image/'))).toEqual([]);
    const png = exported['export-png']!;
    const [svgWidth, svgHeight] = [/<svg\b[^>]*\bwidth="(\d+)"/, /<svg\b[^>]*\bheight="(\d+)"/].map((re) => Number(svgFile.match(re)![1]));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([svgWidth! * 2, svgHeight! * 2]);
    // The PNG has the glyphs drawn: the actor's badge, top right of "Clerk", is not all fill colour.
    const inked = await page.evaluate(async ({ data, box }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(box.x, box.y, box.width, box.height).data;
      let dark = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! + pixels[i + 1]! + pixels[i + 2]! < 200) dark++;
      return dark;
    }, {
      data: png.toString('base64'),
      // Clerk is at x 500 of the drawing; the drawing's left edge is the SVG's viewBox x.
      box: await (async () => {
        const viewBox = svgFile.match(/viewBox="(-?[\d.]+) (-?[\d.]+)/)!;
        const [vx, vy] = [Number(viewBox[1]), Number(viewBox[2])];
        return { x: (500 + 120 - 26 - vx) * 2, y: (100 + 2 - vy) * 2, width: 24 * 2, height: 24 * 2 };
      })(),
    });
    expect(inked).toBeGreaterThan(20);

    // Copied rather than saved: on the clipboard, the PNG as a picture at the size of the file, the SVG as vector
    // and as its markup, with its pictures in it.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    const clipboard = async (id: string) => {
      if (!(await menu.isVisible())) {
        await page.mouse.click(host.x + host.width - 80, host.y + host.height - 80, { button: 'right' });
        await menu.waitFor({ state: 'visible' });
      }
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await menu.locator(`.entry[data-id="${id}"]`).click();
      // Read until the copy has written: the picture is drawn after the click.
      for (let attempt = 0; attempt < 60; attempt++) {
        const read = await page.evaluate(async () => {
          const [item] = await navigator.clipboard.read();
          if (!item || item.types.length === 0) return null;
          if (item.types.length === 1 && item.types[0] === 'text/plain' && !(await (await item.getType('text/plain')).text())) return null;
          const types: Record<string, string> = {};
          for (const type of item.types) {
            const blob = await item.getType(type);
            types[type] = type === 'image/png'
              ? await new Promise<string>((resolve) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
                  reader.readAsDataURL(blob);
                })
              : await blob.text();
          }
          return types;
        }).catch((error: Error) => {
          // la-gram wrote its copy in the middle of this reading. Chrome gives nothing of an item once the clipboard
          // has changed, so the next attempt reads the copy.
          if (error.message.includes('Clipboard data has changed')) return null;
          throw error;
        });
        if (read) return read;
        await page.waitForTimeout(250);
      }
      throw new Error(`nothing on the clipboard after ${id}`);
    };
    const copiedPng = await clipboard('copy-png');
    expect(Object.keys(copiedPng)).toEqual(['image/png']);
    // A view with no annotations: nothing said of them (AL-7).
    await page.locator('.la-toast-text', { hasText: 'Copied the view as PNG: paste it where you want it.' }).first().waitFor({ state: 'visible' });
    const pngCopy = Buffer.from(copiedPng['image/png']!, 'base64');
    expect([pngCopy.readUInt32BE(16), pngCopy.readUInt32BE(20)]).toEqual([svgWidth! * 2, svgHeight! * 2]);
    const copiedSvg = await clipboard('copy-svg');
    expect(Object.keys(copiedSvg).sort()).toEqual(['image/svg+xml', 'text/plain']);
    expect(copiedSvg['text/plain']).toMatch(/^<svg\b/);
    expect([...copiedSvg['text/plain']!.matchAll(/<image\b[^>]*\bhref="([^"]*)"/g)].every((m) => m[1]!.startsWith('data:image/'))).toBe(true);
    if (await menu.isVisible()) await page.keyboard.press('Escape');
    await page.mouse.click(host.x + host.width - 80, host.y + host.height - 80, { button: 'right' });
    await menu.waitFor({ state: 'visible' });
    await menu.locator('.entry', { hasText: 'Select all' }).click();
    // An entry that changes neither the model nor the zoom closes the menu too.
    await menu.waitFor({ state: 'hidden' });
    const selected = await page.evaluate(() =>
      (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('selection').get().map((e: any) => e.id) as string[],
    );
    expect(selected).toEqual(expect.arrayContaining([ids.a, ids.b, ids.r]));

    // A click on the empty canvas: nothing selected there, so the Properties tab shows the view —
    // also when what it showed was picked in the tree, with nothing on the canvas to deselect.
    const shown = () => page.evaluate(() => {
      const panel = (window as any).__LA_GRAM_UI__.propertyPanel;
      return [panel.selectedIri, panel.heading?.kind] as [string, string];
    });
    await page.mouse.click(host.x + host.width - 80, host.y + host.height - 80);
    await until(async () => (await shown())[0] === ids.v, 'the view shown');
    expect(await shown()).toEqual([ids.v, 'View']);
    // The model, picked in the tree: not drawn, so nothing is selected on the canvas.
    const modelIri = await page.evaluate(() => {
      const iri = (window as any).__LA_GRAM_APP__.session.modelIri as string;
      (window as any).__LA_GRAM_UI__.selectConcept(iri);
      return iri;
    });
    expect(await shown()).toEqual([modelIri, 'Model']);
    await page.mouse.click(host.x + host.width - 80, host.y + host.height - 80);
    await until(async () => (await shown())[0] === ids.v, 'the view shown again');
    findings.push('right-click menu on a relationship (over its handles) and on the empty canvas, for the view; export as SVG and PNG from it, glyphs in the files: ok');
  }, 90_000);

  it('opens a view double-clicked in the tree in its tab, else a new one; follows a view reference in the tab in use, and goes back to the view as it was left — zoom and scroll — from the toolbar or with Alt+← (Req 11.11, 24.13)', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const views = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const first = app.session.activeViewIri as string;
      const actor = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri, { label: 'Clerk' }).value;
      app.components.viewManager.addElementToView(first, actor, { x: 200, y: 150, width: 120, height: 55 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { first, second: app.session.createView('Diagram', { label: 'Elsewhere', open: false }) as string };
    });
    const viewbox = () =>
      page.evaluate(() => {
        const vb = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('canvas').viewbox();
        return { x: Math.round(vb.x), y: Math.round(vb.y), scale: Math.round(vb.scale * 100) / 100 };
      });
    const active = () => page.evaluate(() => (window as any).__LA_GRAM_APP__.session.activeViewIri as string);
    const tabs = async () => (await page.locator('la-views .pane-tab').allInnerTexts()).map((t) => t.trim());
    const row = (iri: string) => page.locator(`model-explorer .row[data-kind="view"][data-iri="${iri}"]`);
    const back = page.locator('app-toolbar button[data-command="view-back"]');
    // Zoomed in somewhere in the first view.
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('canvas').zoom(1.7, { x: 300, y: 200 }));
    const left = await viewbox();

    // A view named — double-clicked in the tree — opens in a new tab, which has nothing to go back to; named again, the
    // first view's tab is put in use, as it was left: no tab more (Rule 1).
    await row(views.second).dblclick();
    await until(async () => (await active()) === views.second, 'the second view');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere']);
    expect(await back.getAttribute('title')).toBe('Back (no earlier view)');
    await row(views.first).dblclick();
    await until(async () => (await active()) === views.first, 'the first view’s tab');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere']);
    expect(await viewbox()).toEqual(left);

    // A link followed — a reference to the second view, made from the tree and double-clicked — opens in the tab in
    // use, though the view has a tab of its own; Back is that tab's (Rule 2).
    await row(views.second).click({ button: 'right' });
    await page.locator('model-explorer .menu button[data-action="reference-in-view"]').click();
    const reference = () =>
      page.evaluate(
        (view) =>
          ((window as any).__LA_GRAM_APP__.components.viewManager.getNodes(view) as any[]).find((n) => n.figure?.kind === 'reference')
            ?.nodeIri as string | undefined,
        views.first,
      );
    await until(async () => Boolean(await reference()), 'the reference');
    const drawn = page.locator(`.djs-element[data-element-id="${await reference()}"]`);
    await drawn.waitFor({ state: 'visible' });
    const followed = await viewbox();
    await drawn.dblclick();
    await until(async () => (await active()) === views.second, 'the view referenced');
    expect(await tabs()).toEqual(['Elsewhere', 'Elsewhere']);
    expect(await back.getAttribute('title')).toBe('Back to Default View (Alt+←)');
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('canvas').zoom(0.6));

    await back.click();
    await until(async () => (await active()) === views.first, 'back to the first view');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere']);
    expect(await viewbox()).toEqual(followed);
    // Forward with the keyboard, the canvas in use focused.
    await (await inUsePane(page)).locator('.la-diagram-host').click({ position: { x: 600, y: 400 } });
    await page.keyboard.press('Alt+ArrowRight');
    await until(async () => (await active()) === views.second, 'forward to the second view');
    expect((await viewbox()).scale).toBe(0.6);
    expect(await tabs()).toEqual(['Elsewhere', 'Elsewhere']);
    findings.push('a view named in its tab or a new one; a link followed in the tab, back and forward as it was left: ok');
  }, 90_000);

  it('opens a view middle-clicked — a reference to it, its row in the tree, its link in Properties — in a new tab behind, la-gram in no other browser tab; a tab’s menu closes the tabs to its right, or the others (Req 24.15)', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const views = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const first = app.session.activeViewIri as string;
      const second = app.session.createView('Diagram', { label: 'Elsewhere', open: false }) as string;
      const actor = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri, { label: 'Clerk' }).value;
      for (const view of [first, second]) app.components.viewManager.addElementToView(view, actor, { x: 200, y: 150, width: 120, height: 55 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { first, second, actor: actor as string };
    });
    const active = () => page.evaluate(() => (window as any).__LA_GRAM_APP__.session.activeViewIri as string);
    const tabs = async () => (await page.locator('la-views .pane-tab').allInnerTexts()).map((t) => t.trim());
    const row = (iri: string) => page.locator(`model-explorer .row[data-kind="view"][data-iri="${iri}"]`);
    const browserTabs = page.context().pages().length;

    // A reference to Elsewhere, made from the tree, middle-clicked: a tab after the tab in use, which stays in use.
    await row(views.second).click({ button: 'right' });
    await page.locator('model-explorer .menu button[data-action="reference-in-view"]').click();
    const reference = () =>
      page.evaluate(
        (view) =>
          ((window as any).__LA_GRAM_APP__.components.viewManager.getNodes(view) as any[]).find((n) => n.figure?.kind === 'reference')
            ?.nodeIri as string | undefined,
        views.first,
      );
    await until(async () => Boolean(await reference()), 'the reference');
    const drawn = page.locator(`.djs-element[data-element-id="${await reference()}"]`);
    await drawn.waitFor({ state: 'visible' });
    await drawn.click({ button: 'middle' });
    await until(async () => (await tabs()).length === 2, 'a tab behind, from the reference');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere']);
    expect(await active()).toBe(views.first);
    // Its row in the tree: another, after the one opened behind before it.
    await row(views.first).click({ button: 'middle' });
    await until(async () => (await tabs()).length === 3, 'a tab behind, from the tree');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere', 'Default View']);
    expect(await active()).toBe(views.first);
    // Its link in the Properties tab's *Appears in views*, whose `#` would open la-gram in another browser tab.
    await page.evaluate((actor) => (window as any).__LA_GRAM_UI__.selectConcept(actor), views.actor);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="views"]').click();
    await panel.locator('.analysis-list a', { hasText: 'Elsewhere' }).click({ button: 'middle' });
    await until(async () => (await tabs()).length === 4, 'a tab behind, from Properties');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere', 'Default View', 'Elsewhere']);
    expect(await active()).toBe(views.first);
    await page.waitForTimeout(300);
    expect(page.context().pages()).toHaveLength(browserTabs);

    // The second tab's menu: *Close the tabs to the right*; the tab in use, left of it, stays so.
    const tab = (n: number) => page.locator('la-views .pane-tab').nth(n);
    const menu = page.locator('la-tab-menu');
    await tab(1).click({ button: 'right' });
    await menu.waitFor({ state: 'visible' });
    expect((await menu.locator('[role="menuitem"]').allInnerTexts()).map((t) => t.trim())).toEqual([
      'Close',
      'Close the other tabs',
      'Close the tabs to the right',
    ]);
    await menu.locator('[role="menuitem"]', { hasText: 'Close the tabs to the right' }).click();
    await until(async () => (await tabs()).length === 2, 'the tabs to its right closed');
    expect(await tabs()).toEqual(['Default View', 'Elsewhere']);
    expect(await active()).toBe(views.first);
    // *Close the other tabs*, from Elsewhere's: it comes into use, drawn, and the tab in use closes.
    await tab(1).click({ button: 'right' });
    await menu.locator('[role="menuitem"]', { hasText: 'Close the other tabs' }).click();
    await until(async () => (await tabs()).length === 1, 'the other tab closed');
    expect(await tabs()).toEqual(['Elsewhere']);
    expect(await active()).toBe(views.second);
    await (await inUsePane(page)).locator(`.djs-element[data-element-id="${views.actor}"]`).first().waitFor({ state: 'visible' });
    // The last tab's menu: nothing to choose; Esc closes it, the focus back on the tab.
    await tab(0).click({ button: 'right' });
    await menu.waitFor({ state: 'visible' });
    expect(await menu.locator('[role="menuitem"][aria-disabled="true"]').count()).toBe(3);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    expect(await page.evaluate(() => (document.querySelector('la-views')!.shadowRoot!.activeElement as HTMLElement | null)?.className)).toBe('pane-tab');
    findings.push('a view middle-clicked opens in a tab behind, la-gram in no other browser tab; the tab menu closes to the right and the others: ok');
  }, 90_000);
});

describe('model questions', () => {
  it('asks about an element from its right-click menu, picks from the Questions menu, and runs the model checks', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await dropActor(page, 300, 200);
    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const [actor] = (await model(page)).actors;

    // Right-click → "Ask about this element…": the SPARQL tab, the questions about it.
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    await page.locator(`${SHAPE}[data-element-id="${actor}"]`).click({ button: 'right' });
    const context = page.locator('.djs-popup.la-context-menu');
    await context.waitFor({ state: 'visible' });
    await context.locator('.entry', { hasText: 'Ask about this element…' }).click();
    const editor = page.locator('sparql-editor');
    const menu = editor.locator('.questions-menu');
    await menu.waitFor({ state: 'visible' });
    expect(await menu.locator('.menu-title').innerText()).toMatch(/About\s+Business Actor/);
    const about = await menu.locator('button.question .q-label').allInnerTexts();
    expect(about).toEqual(expect.arrayContaining(['What is recorded about this element?', 'What is affected if this element changes?']));
    await session.screenshot('questions-about-element');
    await menu.locator('button.question', { hasText: 'What is recorded about this element?' }).click();
    await until(async () => (await editor.locator('tbody tr').count()) > 0, 'its answer');
    expect(await editor.locator('.asked').innerText()).toContain('What is recorded about this element?');
    expect(await editor.locator('tbody').innerText()).toContain('Business Actor');
    await session.screenshot('questions-element-detail');

    // The Questions menu: by stage, filterable by concern; a pick runs with the open model bound.
    await editor.locator('.questions-btn').click();
    await menu.waitFor({ state: 'visible' });
    const titles = await menu.locator('.group-title').allInnerTexts();
    expect(titles.map((t) => t.toLowerCase())).toEqual(expect.arrayContaining(['orientation', 'analysis', 'quality', 'views']));
    const all = await menu.locator('button.question').count();
    expect(all).toBe(41);
    const concern = menu.locator('select.concern');
    const firstConcern = await concern.locator('option').nth(1).getAttribute('value');
    await concern.selectOption(firstConcern!);
    await until(async () => (await menu.locator('button.question').count()) < all, 'the concern filter');
    await concern.selectOption('');
    await menu.locator('button.question', { hasText: 'Which elements take part in no relationship?' }).click();
    await until(async () => (await editor.locator('tbody tr').count()) > 0, 'the orphans');
    expect(await editor.locator('tbody').innerText()).toContain('Business Actor');
    expect(await editor.locator('.asked').innerText()).toMatch(/Does not prove:/);

    // The model checks, in the Validation tab: on request, beside the shapes' findings.
    await openTab(page, 'validation');
    const validation = page.locator('validation-panel');
    await validation.locator('.checks-btn').click();
    await until(async () => /Model checks: \d+ run/.test(await validation.locator('.checks-status').innerText().catch(() => '')), 'the checks');
    expect(await validation.locator('.checks-status').innerText()).toMatch(/Model checks: 14 run/);
    await validation.locator('select.scope').selectOption('model');
    await until(async () => (await validation.locator('.result-item', { hasText: 'Which elements take part in no relationship?' }).count()) > 0, 'the orphan finding');
    const finding = validation.locator('.result-item', { hasText: 'Which elements take part in no relationship?' }).first();
    expect(await finding.innerText()).toMatch(/Check: orphans/);
    // The check, as a shape is, a link to its IRI — opened apart, the finding's concept not shown for it.
    const link = finding.locator('a.shape');
    expect(await link.getAttribute('href')).toMatch(/^https:\/\/meta\.linked\.archi\/.+#orphans$/);
    expect(await link.getAttribute('target')).toBe('_blank');
    expect(await validation.locator('.result-item a.shape[href^="https://meta.linked.archi/"]').count()).toBeGreaterThan(1);
    await session.screenshot('questions-model-checks');
    expect(actor).toBeTruthy();
    findings.push('questions: asked about an element from its right-click menu, picked from the Questions menu with a concern filter, model checks listed in Validation: ok');
  });
});

describe('advice switched off (Req 6.13)', () => {
  it('Settings › Validation leaves out a shape, which the Validation tab says and opens again; None, a document whole', async () => {
    const { page, session } = await openPage();
    await openTab(page, 'validation');
    const summary = page.locator('validation-panel .summary');
    // A new model's view has no viewpoint: the core's warning, advice.
    await until(async () => /1 warning/.test(await summary.innerText()), 'the viewpoint warning');
    await session.screenshot('validation-advice');

    const VIEWPOINT = 'https://meta.linked.archi/core-shapes#ViewDeclaresViewpointShape';
    const settings = async () => {
      await page.locator('app-toolbar button[data-menu="file"]').click();
      await page.locator('app-toolbar button[data-command="settings"]').click();
      const dialog = page.locator('.la-dialog');
      await dialog.waitFor({ state: 'visible' });
      await dialog.locator('.la-form-tab', { hasText: 'Validation' }).click();
      return dialog;
    };
    const apply = async (dialog: ReturnType<Page['locator']>) => {
      await dialog.locator('.la-button.primary').click();
      await dialog.waitFor({ state: 'detached' });
    };
    const off = page.locator('validation-panel button.switched-off');

    // Advice…, in the Validation tab's header: Settings at Validation.
    const advice = page.locator('validation-panel .panel-header button.switches-btn');
    expect((await advice.innerText()).trim()).toBe('Advice…');
    await advice.click();
    let dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect((await dialog.locator('.la-form-tab[aria-selected="true"]').innerText()).trim()).toBe('Validation');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });

    // The warning's Switch off…: Settings at its shape's switch — marked, focused, with what its findings say and
    // its page.
    await page.locator('validation-panel .result-item button.switch-off').click();
    dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    const box = dialog.locator(`input[name="validation.${VIEWPOINT}"]`);
    const row = dialog.locator('.la-form-row.focused');
    expect(await row.count()).toBe(1);
    expect(await row.locator('input').getAttribute('name')).toBe(`validation.${VIEWPOINT}`);
    await until(async () => (await box.evaluate((input) => input === document.activeElement)), 'the switch focused');
    expect(await row.locator('.la-form-note').innerText()).toContain('Every View must declare exactly one arch:viewConformsToViewpoint');
    expect(await row.locator('a.la-form-link').getAttribute('href')).toBe(VIEWPOINT);
    expect(await box.isChecked()).toBe(true);
    await box.uncheck();
    await session.screenshot('settings-validation');
    await apply(dialog);
    await until(async () => (await off.count()) === 1 && (await off.innerText()).trim() === '1 shape switched off', 'one shape switched off');
    expect(await summary.innerText()).toMatch(/View conforms/);

    // The count opens Settings at Validation; None leaves the principle shapes out whole.
    await off.click();
    dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect((await dialog.locator('.la-form-tab[aria-selected="true"]').innerText()).trim()).toBe('Validation');
    await dialog.locator('.la-form-group', { hasText: 'Principle Shapes' }).locator('.la-form-group-all', { hasText: 'None' }).click();
    await apply(dialog);
    await until(async () => (await off.innerText()).trim() === '22 shapes switched off', 'the principle shapes switched off');

    // The filter: every word, in a shape's name, its findings' message or its IRI.
    dialog = await settings();
    const filter = dialog.locator('input.la-form-filter');
    await filter.fill('single point');
    await until(async () => (await dialog.locator('.la-form-pane:visible .la-form-row:visible').count()) === 1, 'one shape matching');
    expect(await dialog.locator('.la-form-pane:visible .la-form-row:visible label').innerText()).toBe('Single Point of Failure (Info)');
    await session.screenshot('settings-validation-filter');
    await filter.fill('');

    // All of them back on: the warning again, and nothing said.
    for (const all of await dialog.locator('.la-form-group-all:visible', { hasText: 'All' }).all()) await all.click();
    await apply(dialog);
    await until(async () => (await off.count()) === 0 && /1 warning/.test(await summary.innerText()), 'everything on again');
    findings.push('advice switched off: a shape, a document whole, said in the Validation tab, opened from it: ok');
  });
});

describe('a metamodel uploaded as a folder', () => {
  it('uploads a folder from the Metamodels menu, draws its icons, keeps it across a reload, and forgets it', async () => {
    // Acme's metamodel: IRIs that resolve nowhere, the manifest naming its ontology with a `#` the ontology does not
    // write, the type's icon beside them (Req 1.15–1.18).
    const dir = await mkdtemp(path.join(tmpdir(), 'la-gram-upload-'));
    const acme = path.join(dir, 'acme');
    await mkdir(path.join(acme, 'icons'), { recursive: true });
    const prefixes = `@prefix arch: <https://meta.linked.archi/core#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix skos: <http://www.w3.org/2004/02/skos/core#> .`;
    await writeFile(path.join(acme, 'metamodel.ttl'), `${prefixes}
      <https://acme.example/ea/metamodel#> a owl:Ontology .
      <https://acme.example/ea/metamodel#Acme> a arch:Metamodel ; skos:prefLabel "Acme Metamodel"@en ;
        arch:modelConcepts <https://acme.example/ea/onto#> .`);
    await writeFile(path.join(acme, 'onto.ttl'), `${prefixes}
      <https://acme.example/ea/onto> a owl:Ontology .
      <https://acme.example/ea/onto#Actor> a owl:Class ; rdfs:subClassOf arch:Element ; rdfs:label "Actor"@en ;
        arch:prefVisNotation <https://acme.example/ea/icons/actor.svg> .`);
    await writeFile(path.join(acme, 'icons', 'actor.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');

    try {
      const { page } = await openPage();
      const bar = page.locator('app-toolbar');
      const menu = () => bar.locator('button[data-menu="metamodels"]').click();
      const actor = page.locator('palette-panel .palette-item[data-iri="https://acme.example/ea/onto#Actor"]');
      const toast = page.locator('.la-toasts .la-toast-text').last();
      await page.locator('palette-panel .palette-item').first().waitFor({ state: 'attached', timeout: 30_000 });

      // One menu item, one dialog: files or a folder, chosen or dropped.
      await menu();
      await bar.locator('button[data-command="upload-asset"]').click();
      const dialog = page.locator('.la-dialog-upload');
      expect(await dialog.locator('.la-drop-zone-text').innerText()).toBe('Drop files or a folder here');
      const chooser = page.waitForEvent('filechooser');
      await dialog.locator('button', { hasText: 'Choose folder…' }).click();
      await (await chooser).setFiles(acme);

      await actor.waitFor({ state: 'visible', timeout: 30_000 });
      expect(await toast.innerText()).toBe('Loaded Acme Metamodel from 2 files.');
      // Its icon from the folder, not from its address, which resolves nowhere.
      expect(await actor.locator('img.palette-icon').getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);
      expect(
        await page.evaluate(() =>
          (window as any).__LA_GRAM_APP__.loadedMetamodels().flatMap((m: any) => m.assets.map((a: any) => `${a.outcome}:${a.origin ?? ''}:${a.location ?? ''}`)).filter((s: string) => s.includes('acme')),
        ),
      ).toEqual(['loaded:uploaded:acme/metamodel.ttl', 'loaded:uploaded:acme/onto.ttl']);

      // Kept: after a reload, under Uploaded, loaded from the browser's copy.
      await page.reload({ waitUntil: 'load' });
      await waitForAppReady(page);
      await menu();
      const uploaded = bar.locator('button[data-command="add-metamodel"][data-value="https://acme.example/ea/metamodel#Acme"]');
      await uploaded.waitFor({ state: 'visible', timeout: 30_000 });
      expect((await bar.locator('.dropdown .group').allInnerTexts()).map((t) => t.trim().toLowerCase())).toContain('uploaded');
      await uploaded.click();
      await actor.waitFor({ state: 'visible', timeout: 30_000 });
      expect(await actor.locator('img.palette-icon').getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);

      // Forgotten, after asking; what is loaded stays loaded.
      await menu();
      await bar.locator('button[data-command="forget-uploads"]').click();
      await page.locator('.la-dialog .la-button.primary', { hasText: 'Forget' }).click();
      await until(async () => (await toast.innerText()) === 'The uploaded files are forgotten.', 'forgotten');
      expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.uploads.metamodels().length)).toBe(0);
      expect(await actor.isVisible()).toBe(true);

      // A file dropped on the window is uploaded too.
      const transfer = await page.evaluateHandle(() => {
        const data = new DataTransfer();
        data.items.add(new File([`@prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix sh: <http://www.w3.org/ns/shacl#> .
          <https://acme.example/shapes#> a owl:Ontology . <https://acme.example/shapes#S> a sh:NodeShape .`], 'acme-shapes.ttl'));
        return data;
      });
      await page.dispatchEvent('#app', 'dragover', { dataTransfer: transfer });
      await page.dispatchEvent('#app', 'drop', { dataTransfer: transfer });
      await until(async () => (await toast.innerText()) === 'Added 1 document.', 'the dropped file added');
      findings.push('a metamodel uploaded as a folder: loaded, its icon drawn, kept across a reload, forgotten, a drop added: ok');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 180_000);
});

describe('Basic, the generic language', () => {
  it('adds Basic from the Metamodels menu — bundled, offline — and places a Node', async () => {
    const { page, session } = await openPage();
    await page.locator('palette-panel .palette-item').first().waitFor({ state: 'attached', timeout: 30_000 });
    // By default the menu offers la-gram's own choice of languages (Req 19.8): Basic is not among them.
    await page.locator('app-toolbar button[data-menu="metamodels"]').click();
    await page.locator('app-toolbar button[data-command="add-metamodel"][data-value="https://meta.linked.archi/c4/metamodel#C4Model"]').waitFor({ state: 'attached', timeout: 30_000 });
    const languages = await page.evaluate(() =>
      (window as any).__LA_GRAM_UI__.appToolbar.catalogue
        .filter((e: any) => e.kind === 'language' && !(window as any).__LA_GRAM_UI__.appToolbar.hiddenCatalogue.has(e.iri))
        .map((e: any) => e.label),
    );
    expect([...languages].sort()).toEqual(['ArchiMate 3.2', 'ArchiMate 4.0', 'C4 Model', 'EDGY 23', 'UML 2.5.1']);
    expect(await page.locator('app-toolbar button[data-command="add-metamodel"][data-value="https://meta.linked.archi/basic/metamodel#Basic"]').count()).toBe(0);
    await page.locator('app-toolbar button[data-menu="metamodels"]').click();
    // Every entry offered, as a deployment can have it (`metamodels.offered: "all"`).
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.setOfferedMetamodels('all'));
    await page.locator('app-toolbar button[data-menu="metamodels"]').click();
    const entry = page.locator(
      'app-toolbar button[data-command="add-metamodel"][data-value="https://meta.linked.archi/basic/metamodel#Basic"]',
    );
    // The catalogue's sections that offer something, from meta.linked.archi's catalogue.
    await page
      .locator('app-toolbar button[data-command="add-metamodel"][data-value="https://meta.linked.archi/4plus1/metamodel#FourPlusOneMetamodel"]')
      .waitFor({ state: 'attached', timeout: 30_000 });
    const sections = (await page.locator('app-toolbar .dropdown .group').allInnerTexts()).map((t) => t.trim().toLowerCase());
    expect(sections).toEqual(['loaded', 'modelling languages', 'frameworks', 'extensions']);
    await entry.click();
    const node = page.locator('palette-panel .palette-item[data-iri="https://meta.linked.archi/basic#Node"]');
    await node.waitFor({ state: 'visible', timeout: 30_000 });
    expect((await node.locator('.palette-label').innerText()).trim()).toBe('Node');
    // ArchiMate has a Node too: each says which language it is from.
    expect(await node.locator('.palette-tag').innerText()).toBe('basic');
    expect(await page.locator('palette-panel .palette-item[data-iri="https://meta.linked.archi/archimate4/onto#Node"] .palette-tag').innerText()).toBe('am4');
    expect(await node.getAttribute('title')).toBe('Node — basic:Node');
    const connection = page.locator('palette-panel .palette-item[data-iri="https://meta.linked.archi/basic#Connection"]');
    expect((await connection.locator('.palette-label').innerText()).trim()).toBe('Connection');
    expect(await connection.locator('.palette-tag').count()).toBe(0);

    // Dropped on the canvas: an element typed basic:Node, named, in the view. Under
    // ArchiMate's axis, Basic's types are in "Other", at the foot of the palette, where a
    // notice may cover them: found with the palette's search, at its top.
    await page.locator('palette-panel input[type="search"]').fill('basic:Node');
    await node.scrollIntoViewIfNeeded();
    const box = (await node.boundingBox())!;
    const host = (await page.locator('.la-diagram-host').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(host.x + 260, host.y + 200, { steps: 8 });
    await page.mouse.move(host.x + 300, host.y + 200, { steps: 8 });
    await page.mouse.up();
    const created = async () =>
      page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        const store = app.components.store;
        const typed = store.getQuads(null, { termType: 'NamedNode', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' }, {
          termType: 'NamedNode',
          value: 'https://meta.linked.archi/basic#Node',
        }).filter((q: any) => q.graph.termType === 'DefaultGraph');
        return typed.map((q: any) => ({
          iri: q.subject.value,
          types: store.getQuads(q.subject, { termType: 'NamedNode', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' }).map((t: any) => t.object.value),
          nodes: app.components.viewManager.getNodes(app.session.activeViewIri).filter((n: any) => n.elementIri === q.subject.value).length,
        }));
      });
    await until(async () => (await created()).length === 1, 'the Node');
    const [made] = await created();
    expect(made.types).toEqual(['https://meta.linked.archi/basic#Node']);
    expect(made.nodes).toBe(1);
    // Selected, the guide under the tree says what a Node is.
    const guide = page.locator('type-guide-panel');
    await until(async () => (await guide.locator('.header .title').innerText()) === 'About Node', 'the guide');
    await session.screenshot('workbench-basic-node');
    findings.push('Basic: added from the menu (bundled), Node dropped as basic:Node: ok');
  }, 60_000);
});

describe('metamodels from the network', () => {
  it('loads a published metamodel that is not bundled (C4) and offers its types', async () => {
    const online = await fetch('https://meta.linked.archi/c4/metamodel', { headers: { Accept: 'text/turtle' } })
      .then((r) => r.ok)
      .catch(() => false);
    if (!online) {
      findings.push('network metamodel: skipped (meta.linked.archi unreachable)');
      return;
    }
    const { page } = await openPage();
    await page.locator('app-toolbar button[data-menu="metamodels"]').click();
    await page
      .locator('app-toolbar button[data-command="add-metamodel"][data-value="https://meta.linked.archi/c4/metamodel#C4Model"]')
      .click();
    await until(
      () =>
        page.evaluate(() =>
          (window as any).__LA_GRAM_UI__.palettePanel.palette.elementGroups
            .flatMap((g: any) => g.elements)
            .some((e: any) => e.iri.startsWith('https://meta.linked.archi/c4/')),
        ),
      'C4 types in the palette',
      30_000,
    );
    const assets = await page.evaluate(() =>
      (window as any).__LA_GRAM_APP__.loadedMetamodels().flatMap((m: any) => m.assets.map((a: any) => `${a.outcome}:${a.origin ?? ''}`)),
    );
    expect(assets).toContain('loaded:remote');
    findings.push(`network metamodel C4: ${assets.filter((a: string) => a === 'loaded:remote').length} documents fetched live`);
  }, 60_000);
});

describe('version history', () => {
  it('saves a checkpoint of the model from the History tab and keeps it in IndexedDB', async () => {
    const { page, session } = await openPage();
    await openTab(page, 'history');
    // A checkpoint, not a commit: "commit" is Git's (Save to Git).
    const button = page.locator('history-panel button.commit');
    expect((await button.innerText()).trim()).toBe('Save checkpoint');
    expect(await button.getAttribute('title')).toMatch(/not a Git commit/);
    expect(await page.locator('history-panel .status').innerText()).toMatch(/No checkpoints yet/);
    await page.locator('history-panel input.commit-message').fill('First version');
    await button.click();
    await until(async () => (await page.locator('history-panel li[data-commit]').count()) === 1, 'the commit listed');
    expect(await page.locator('history-panel li[data-commit] .message').innerText()).toBe('First version');
    await page.locator('history-panel li[data-commit]').click();
    expect((await page.locator('history-panel button.restore').innerText()).trim()).toBe('Restore this checkpoint');
    await session.screenshot('workbench-history-checkpoint');
    // Nothing changed since: the button waits for a change.
    expect(await page.locator('history-panel button.commit').isDisabled()).toBe(true);

    const stored = await page.evaluate(async () => {
      const modelIri = (window as any).__LA_GRAM_APP__.session.modelIri as string;
      // The release's la-gram-history; a channel's build its own, la-gram-history-alpha (storage-scope.ts).
      const names = (await indexedDB.databases()).map((d) => d.name ?? '');
      const name = names.find((n) => n.startsWith('la-gram-history')) ?? 'la-gram-history';
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const all = await new Promise<any[]>((resolve, reject) => {
        const request = db.transaction('commits').objectStore('commits').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return all.filter((c) => c.modelIri === modelIri).map((c) => ({ message: c.message, triples: c.triples.length }));
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].message).toBe('First version');
    expect(stored[0].triples).toBeGreaterThan(0);
    findings.push(`history: a commit of ${stored[0].triples} triples kept in IndexedDB`);
  }, 60_000);

  it('scrolls a long history: the checkpoints and the one selected each scroll, the message field stays', async () => {
    const { page, session } = await openPage();
    await openTab(page, 'history');
    // Its own (empty) history read first, so it does not replace what is set below.
    await until(async () => /No checkpoints yet/.test(await page.locator('history-panel .status').innerText()), 'the history read');
    await page.waitForTimeout(300);
    // Forty checkpoints, each adding a triple, in a bottom panel of its usual height.
    await page.evaluate(() => {
      const ui = (window as any).__LA_GRAM_UI__;
      const modelIri = (window as any).__LA_GRAM_APP__.session.modelIri as string;
      const triples: string[] = [];
      ui.historyPanel.commits = Array.from({ length: 40 }, (_, i) => {
        triples.push(`<urn:x:e${i}> <http://www.w3.org/2000/01/rdf-schema#label> "Element ${i}" .`);
        return {
          id: `${String(1000 + i)}-test`,
          modelIri,
          timestamp: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
          message: `Checkpoint ${i + 1}`,
          ...(i > 0 ? { parent: `${String(1000 + i - 1)}-test` } : {}),
          triples: [...triples],
        };
      }).reverse();
    });
    const list = page.locator('history-panel ul.commits');
    await until(async () => (await page.locator('history-panel li[data-commit]').count()) === 40, 'forty checkpoints listed');
    const box = (selector: string) => page.locator(selector).first().boundingBox();
    const input = await box('history-panel input.commit-message');

    // The list is taller than its room, and scrolls to its oldest checkpoint, which then shows.
    const sizes = await list.evaluate((ul) => ({ scroll: ul.scrollHeight, client: ul.clientHeight }));
    expect(sizes.scroll).toBeGreaterThan(sizes.client);
    await list.evaluate((ul) => (ul.scrollTop = ul.scrollHeight));
    const oldest = page.locator('history-panel li[data-commit]').last();
    expect(await oldest.locator('.message').innerText()).toBe('Checkpoint 1');
    const [listBox, oldestBox] = [await list.boundingBox(), await oldest.boundingBox()];
    expect(oldestBox!.y + oldestBox!.height).toBeLessThanOrEqual(listBox!.y + listBox!.height + 1);
    // The panel itself did not scroll: the message field is where it was.
    expect((await box('history-panel input.commit-message'))!.y).toBe(input!.y);

    // The one selected — the oldest, with its forty-odd added triples — scrolls on its own.
    await oldest.click();
    const detail = page.locator('history-panel .detail');
    await detail.waitFor({ state: 'visible' });
    const overflowY = await detail.evaluate((d) => getComputedStyle(d).overflowY);
    expect(overflowY).toBe('auto');
    await session.screenshot('workbench-history-scrolled');
    findings.push(`history: 40 checkpoints scroll (${sizes.scroll}px in ${sizes.client}px), the message field stays: ok`);
  }, 60_000);
});

describe('collaboration: two pages, one room', () => {
  let collab: ChildProcess;
  let dataDir: string;
  const port = 14000 + Math.floor(Math.random() * 1000);
  /** The id of the room that A creates. */
  let room = '';
  let a: Page;
  let b: Page;

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    collab = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server/collab-server.mjs')], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('collab server did not start')), 15_000);
      collab.stdout!.on('data', (chunk: Buffer) => {
        if (chunk.toString().includes('ws://')) {
          clearTimeout(timer);
          resolve();
        }
      });
      collab.on('exit', (code) => reject(new Error(`collab server exited ${code}`)));
    });
    const ws = `ws=ws://localhost:${port}`;
    ({ page: a } = await openPage(`?${ws}&user=Ana`));
    // A shares its model. Share creates a room, whose id the address gets once the server has saved the room.
    await a.locator('app-toolbar button[data-command="share"]').click();
    await answerPrompt(a, 'E2E review');
    await until(
      async () => (room = await a.evaluate(() => new URL(window.location.href).searchParams.get('room') ?? '')) !== '',
      'the room in A’s address',
    );
    await until(() => a.evaluate(() => (window as any).__LA_GRAM_COLLAB__.isConnected()), 'A connected');
    ({ page: b } = await openPage(`?room=${room}&${ws}&user=Ben`));
    await until(() => b.evaluate(() => (window as any).__LA_GRAM_COLLAB__.isConnected()), 'B connected');
  }, 120_000);

  afterAll(async () => {
    collab?.kill();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it('B joins A’s room and receives A’s model', async () => {
    const [ma, mb] = [await model(a), await model(b)];
    expect(mb.views).toEqual(ma.views);
    // …and shows it: B's tab in use is the room's view, by its name.
    const label = mb.views.find((v) => v.iri === mb.activeView)?.label;
    await until(async () => {
      const used = (await panes(b)).find((p) => p.inUse);
      return used?.viewIri === mb.activeView && (await b.locator(paneTabSelector(used.id)).innerText()).trim() === label;
    }, 'B’s tab on the room’s view');
  });

  it('an element created on A appears on B’s canvas and tree', async () => {
    await dropActor(a, 320, 220);
    await until(async () => (await model(b)).actors.length === 1, 'the actor on B');
    const [actor] = (await model(b)).actors;
    await b.locator(`.djs-element[data-element-id="${actor}"], ${SHAPE}`).first().waitFor({ state: 'attached' });
    expect(await b.locator(SHAPE).count()).toBe(1);
    expect(await b.locator(`model-explorer .row[data-iri="${actor}"]`).count()).toBe(1);
  });

  it('shows the other collaborator, and locks what they have selected', async () => {
    await until(async () => (await a.locator('app-toolbar .peer').count()) === 1, 'B’s avatar on A');
    // The shape is still selected in A's page from its creation, so B sees it locked before A clicks anything. A click
    // on a selected element deselects it, so A clicks the empty canvas first. Each of A's selections reaches B a moment
    // later, so wait on B for every one of them: a single wait for a lock can end on the first one, just before B's
    // page unlocks the shape.
    const locks = () => b.locator('.djs-element.la-locked').count();
    await until(async () => (await locks()) === 1, 'the lock of the creation on B');
    const host = await a.locator('.la-diagram-host').boundingBox();
    await a.mouse.click(host!.x + 20, host!.y + host!.height - 20);
    await until(async () => (await locks()) === 0, 'that lock to go from B');
    await a.locator(SHAPE).first().click();
    await until(async () => (await locks()) === 1, 'the lock of A’s click on B');
    // …and B cannot move it.
    const locked = await b.locator(SHAPE).first().boundingBox();
    await b.mouse.move(locked!.x + locked!.width / 2, locked!.y + locked!.height / 2);
    await b.mouse.down();
    await b.mouse.move(locked!.x + 200, locked!.y + 100, { steps: 8 });
    await b.mouse.up();
    const after = await b.locator(SHAPE).first().boundingBox();
    expect(Math.round(after!.x)).toBe(Math.round(locked!.x));
    findings.push('presence: avatars + remote selection lock: ok');
  });

  it('a rename on B reaches A', async () => {
    const [actor] = (await model(b)).actors;
    await b.evaluate((iri) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.eventBus.emit('property-edited', {
        elementIri: iri,
        property: 'http://www.w3.org/2004/02/skos/core#prefLabel',
        value: 'Customer',
      });
    }, actor);
    await until(
      () => a.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.getElement(iri)?.label === 'Customer', actor),
      'the new label on A',
    );
  });

  it('the server persists the room as N-Triples and TriG, in the model\'s graphs (Req 9.9)', async () => {
    const folder = path.join(dataDir, room);
    // The server writes room.json last, through a temporary file, so the save of the new name is whole only once
    // room.json records the hash of the model.nt beside it. model.trig is read first, because the server writes it
    // after model.nt (key design decision 139).
    await until(async () => {
      try {
        if (!(await readFile(path.join(folder, 'model.trig'), 'utf8')).includes('Customer')) return false;
        const record = JSON.parse(await readFile(path.join(folder, 'room.json'), 'utf8'));
        const nt = await readFile(path.join(folder, 'model.nt'));
        return record.sha256?.['model.nt'] === createHash('sha256').update(nt).digest('hex');
      } catch {
        return false;
      }
    }, 'the persisted room', 20_000);
    const nt = await readFile(path.join(folder, 'model.nt'), 'utf8');
    expect(nt).toContain('<https://meta.linked.archi/core#inModel>');
    const trig = await readFile(path.join(folder, 'model.trig'), 'utf8');
    expect(trig).toMatch(/^\S*:semantic \{$/m);
    expect((await readdir(dataDir)).sort()).toEqual(['.lock', room]);
    expect((await readdir(folder)).sort()).toEqual(['model.nt', 'model.trig', 'room.json', 'state.yjs']);
    const response = await fetch(`http://localhost:${port}/rooms/${room}.trig`);
    expect(response.headers.get('content-type')).toContain('application/trig');
    expect(await response.text()).toContain('Customer');
    // Turtle still, on request.
    const turtle = await fetch(`http://localhost:${port}/rooms/${room}.ttl`);
    expect(turtle.headers.get('content-type')).toContain('text/turtle');
    expect(await turtle.text()).toContain('Customer');
    await sessions.at(-1)!.screenshot('workbench-collab-B');
    findings.push('collab server persistence + HTTP /rooms/<id>.trig: ok');
  });
});

describe('two selected elements, and catalog and matrix views', () => {
  let page: Page;

  beforeAll(async () => {
    ({ page } = await openPage());
  }, 120_000);

  it('a two-element selection offers "Connect these two…", which creates the relationship picked', async () => {
    await dropActor(page, 250, 200);
    await dropActor(page, 550, 200);
    await until(async () => (await model(page)).actors.length === 2, 'two actors');
    const shapes = page.locator(SHAPE);
    const first = (await shapes.nth(0).boundingBox())!;
    // Clear the selection, then select both: a click, and a shift-click.
    await page.mouse.click(first.x + first.width + 120, first.y + first.height + 200);
    await shapes.nth(0).click();
    await shapes.nth(1).click({ modifiers: ['Shift'] });

    const entry = page.locator('.djs-context-pad [data-action="connect-pair"]');
    await entry.waitFor({ state: 'visible' });
    await entry.click();
    const menu = page.locator('.djs-popup');
    await menu.waitFor({ state: 'visible' });
    // Both directions; the derived-only ones say so.
    expect(await menu.locator('.entry').count()).toBeGreaterThan(4);
    expect(await menu.innerText()).toContain('only by derivation');
    await menu.locator('.entry', { hasText: 'Aggregation' }).first().click();

    await until(
      async () =>
        page.evaluate(() => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          return store.getQuads(null, { termType: 'NamedNode', value: 'https://meta.linked.archi/core#source' }).length === 1;
        }),
      'the relationship',
    );
    expect(await page.locator('.djs-container .djs-connection').count()).toBe(1);
    findings.push('two selected → Connect these two… → relationship: ok');
  });

  it('a catalog lists the elements added to it, by type', async () => {
    const before = (await panes(page)).map((p) => p.id);
    await newViewFromList(page, 'Catalog');
    await answerPrompt(page, 'People');
    const chooser = page.locator('.la-dialog .la-choice-list');
    if (await chooser.isVisible().catch(() => false)) await page.locator('.la-dialog .la-button.primary').click();

    // In a tab of its own, in use: each tab has a catalog, hidden while it shows a diagram.
    await until(async () => (await panes(page)).some((p) => p.inUse && !before.includes(p.id)), 'its tab');
    const made = (await panes(page)).find((p) => p.inUse)!;
    const catalog = page.locator(paneSelector(made.id)).locator('catalog-view');
    await catalog.waitFor({ state: 'visible' });
    expect(await catalog.locator('.empty-message').innerText()).toContain('lists no elements yet');
    await catalog.locator('.view-add select').selectOption({ label: 'Business Actor (2)' });
    await until(async () => (await catalog.locator('tbody tr').count()) === 2, 'two rows');
    expect(await catalog.locator('.type-header').innerText()).toBe('Business Actor (2)');
    findings.push('catalog: lists its members by type, adds from the picker: ok');
  });

  it('a catalog’s cell takes the focus when double-clicked; left as it was, or by Escape, it writes nothing; a name in two languages is not edited in place; an integer stays one (Req 12.6)', async () => {
    const catalog = page.locator(paneSelector((await panes(page)).find((p) => p.inUse)!.id)).locator('catalog-view');
    const [shop, payments] = (await model(page)).actors;
    // The two actors the catalog lists: one named in two languages, each with a count.
    await page.evaluate(([a, b]) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.store.update(`PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
        DELETE { ?e skos:prefLabel ?name } WHERE { VALUES ?e { <${a}> <${b}> } ?e skos:prefLabel ?name } ;
        INSERT DATA {
          <${a}> skos:prefLabel "Shop"@en, "Winkel"@nl ; <https://example.org/ns#count> "7"^^xsd:integer .
          <${b}> skos:prefLabel "Payments"@en ; <https://example.org/ns#count> "3"^^xsd:integer .
        }`);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }, [shop, payments]);
    await until(async () => (await catalog.locator('th').allInnerTexts()).includes('Count'), 'the count column');
    /** The model's statements, each as written: what an edit that writes nothing leaves as it was. */
    const written = () =>
      page.evaluate(() =>
        (window as any).__LA_GRAM_APP__.components.store
          .getQuads(null, null, null, { termType: 'DefaultGraph', value: '' })
          .map((q: any) => `${q.subject.value} ${q.predicate.value} ${q.object.value} ${q.object.language ?? ''} ${q.object.datatype?.value ?? ''}`)
          .sort(),
      );
    const cell = async (name: string, column: string) =>
      catalog.locator('tbody tr', { hasText: name }).locator('td').nth((await catalog.locator('th').allInnerTexts()).indexOf(column));
    const input = catalog.locator('.cell-input');
    const focused = () => catalog.evaluate((el) => el.shadowRoot!.activeElement?.classList.contains('cell-input') ?? false);
    const before = await written();

    // Double-clicked, the input has the focus: a click elsewhere leaves it, writing nothing, the text unchanged.
    await (await cell('Shop', 'Count')).dblclick();
    await until(focused, 'the input focused');
    await catalog.locator('.catalog-header').click();
    await until(async () => (await input.count()) === 0, 'the input left');
    expect(await written()).toEqual(before);

    // Typed over, then Escape: Chrome blurs the input it takes away, and nothing is written.
    await (await cell('Shop', 'Count')).dblclick();
    await until(focused, 'the input focused');
    await page.keyboard.type('9');
    await page.keyboard.press('Escape');
    await until(async () => (await input.count()) === 0, 'the input gone');
    expect(await written()).toEqual(before);

    // A name in two languages: not edited in place, the catalog says where it is.
    await (await cell('Shop', 'Name')).dblclick();
    expect(await catalog.locator('.catalog-notice').innerText()).toBe('Several values: change them in Properties.');
    expect(await input.count()).toBe(0);
    expect(await written()).toEqual(before);

    // An integer: text it does not admit refused, the input kept; 12, an integer still.
    await (await cell('Shop', 'Count')).dblclick();
    await until(focused, 'the input focused');
    await page.keyboard.type('twelve');
    await page.keyboard.press('Enter');
    expect(await catalog.locator('.catalog-notice').innerText()).toBe('“twelve” is not a valid integer: nothing was written.');
    expect(await input.getAttribute('aria-invalid')).toBe('true');
    await page.keyboard.press('Escape');
    expect(await written()).toEqual(before);
    await (await cell('Shop', 'Count')).dblclick();
    await until(focused, 'the input focused');
    await page.keyboard.type('12');
    await page.keyboard.press('Enter');
    const counts = () =>
      page.evaluate(
        (a) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: a }, { termType: 'NamedNode', value: 'https://example.org/ns#count' }, null, { termType: 'DefaultGraph', value: '' })
            .map((q: any) => `${q.object.value} ${q.object.datatype.value}`),
        shop,
      );
    await until(async () => (await counts())[0] === '12 http://www.w3.org/2001/XMLSchema#integer', 'the count written');
    expect(await counts()).toEqual(['12 http://www.w3.org/2001/XMLSchema#integer']);
    findings.push('catalog: a cell double-clicked takes the focus; left or Escape writes nothing; several values not edited; an integer stays one: ok');
  });

  it('a catalog’s edit is undone by Ctrl+Z in its tab and redone by Ctrl+Y, Ctrl+Z typed in a cell being the cell’s own; a custom property has a column of its name (Req 12.5, 12.6)', async () => {
    const catalog = page.locator(paneSelector((await panes(page)).find((p) => p.inUse)!.id)).locator('catalog-view');
    const [shop] = (await model(page)).actors;
    const valuesOf = (subject: string, predicate: string) =>
      page.evaluate(
        ([s, p]) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: s }, { termType: 'NamedNode', value: p }, null, { termType: 'DefaultGraph', value: '' })
            .map((q: any) => q.object.value),
        [subject, predicate],
      );
    const count = () => valuesOf(shop!, 'https://example.org/ns#count');
    const cell = async (name: string, column: string) =>
      catalog.locator('tbody tr', { hasText: name }).locator('td').nth((await catalog.locator('th').allInnerTexts()).indexOf(column));
    const focused = () => catalog.evaluate((el) => el.shadowRoot!.activeElement?.classList.contains('cell-input') ?? false);
    // The shop's count made 12 in the last test: a step of the catalog's tab.
    expect(await count()).toEqual(['12']);
    await catalog.locator('.catalog-header').click();
    await page.keyboard.press('Control+z');
    await until(async () => (await count())[0] === '7', 'the edit undone');
    await until(async () => (await (await cell('Shop', 'Count')).innerText()).trim() === '7', 'the catalog showing it');
    await page.keyboard.press('Control+y');
    await until(async () => (await count())[0] === '12', 'the edit redone');

    // Typed in a cell, Ctrl+Z is the cell's own: the model is left as it is.
    await (await cell('Payments', 'Count')).dblclick();
    await until(focused, 'the input focused');
    await page.keyboard.type('45');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Escape');
    expect(await count()).toEqual(['12']);
    expect(await valuesOf((await model(page)).actors[1]!, 'https://example.org/ns#count')).toEqual(['3']);

    // A custom property: a column headed by its name, its value edited in its pair, and undone.
    const pair = `${shop}/property/cost-center`;
    await page.evaluate(
      ([a, p]) => {
        const app = (window as any).__LA_GRAM_APP__;
        app.components.store.update(`PREFIX schema: <https://schema.org/>
          INSERT DATA { <${a}> schema:additionalProperty <${p}> . <${p}> a schema:PropertyValue ; schema:name "Cost center" ; schema:value "4711" . }`);
        app.components.eventBus.emit('model-changed', { origin: 'test' });
      },
      [shop!, pair],
    );
    await until(async () => (await catalog.locator('th').allInnerTexts()).includes('Cost center'), 'the custom property’s column');
    expect(await catalog.locator('th').allInnerTexts()).not.toContain('additionalProperty');
    await (await cell('Shop', 'Cost center')).dblclick();
    await until(focused, 'the input focused');
    await page.keyboard.type('4712');
    await page.keyboard.press('Enter');
    const cost = () => valuesOf(pair, 'https://schema.org/value');
    await until(async () => (await cost())[0] === '4712', 'the value replaced in its pair');
    await catalog.locator('.catalog-header').click();
    await page.keyboard.press('Control+z');
    await until(async () => (await cost())[0] === '4711', 'the custom property’s edit undone');
    findings.push('catalog: Ctrl+Z and Ctrl+Y in its tab undo and redo its edits, Ctrl+Z in a cell is the cell’s; a custom property’s column by its name: ok');
  });
});

describe('text typed in a catalog’s cell, which is left by a click in the table (Req 12.7)', () => {
  const SKOS = 'http://www.w3.org/2004/02/skos/core#';
  const COUNT = 'https://example.org/ns#count';
  let page: Page;
  let session: BrowserSession;
  let catalog: Locator;
  /** The IRIs of the three elements in the catalog, by the name that each has when a test starts. */
  let iris: Record<string, string>;

  beforeAll(async () => {
    ({ page, session } = await openPage());
    iris = await page.evaluate(async (type) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { elementManager, viewManager } = app.components;
      const view = app.session.createView('Catalog', { label: 'People', open: false });
      const made = ['Payments', 'Shop', 'Zebra'].map((label) => {
        const iri = elementManager.createElement(type, app.session.modelIri, { label }).value as string;
        viewManager.addMember(view, iri);
        return [label, iri];
      });
      await (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: view });
      return { ...Object.fromEntries(made), view };
    }, BUSINESS_ACTOR);
    catalog = page.locator(paneSelector((await panes(page)).find((p) => p.inUse)!.id)).locator('catalog-view');
    await catalog.waitFor({ state: 'visible' });
  }, 120_000);

  /** The names in the first column, from the top. */
  const names = () =>
    catalog.evaluate((el) => [...el.shadowRoot!.querySelectorAll('tbody tr')].map((row) => row.querySelector('td')!.innerText.trim()));

  beforeEach(async () => {
    await page.evaluate(({ Payments, Shop, Zebra, view }) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.store.update(`PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        PREFIX arch: <https://meta.linked.archi/core#>
        PREFIX x: <https://example.org/ns#>
        DELETE { ?e ?p ?o } WHERE { VALUES ?e { <${Payments}> <${Shop}> <${Zebra}> } VALUES ?p { skos:prefLabel skos:definition x:count } ?e ?p ?o } ;
        INSERT DATA {
          <${Payments}> skos:prefLabel "Payments"@en ; x:count 3 ; arch:inView <${view}> .
          <${Shop}> skos:prefLabel "Shop"@en ; x:count 7 ; arch:inView <${view}> .
          <${Zebra}> skos:prefLabel "Zebra"@en ; x:count 5 ; arch:inView <${view}> .
        }`);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }, iris as Record<'Payments' | 'Shop' | 'Zebra' | 'view', string>);
    await until(async () => (await names()).join() === 'Payments,Shop,Zebra', 'the three elements as they were');
  });

  const cell = async (name: string, column: string) =>
    catalog.locator('tbody tr', { hasText: name }).locator('td').nth((await catalog.locator('th').allInnerTexts()).indexOf(column));
  const valuesOf = (name: string, property: string) =>
    page.evaluate(
      ([subject, predicate]) =>
        (window as any).__LA_GRAM_APP__.components.store
          .getQuads({ termType: 'NamedNode', value: subject }, { termType: 'NamedNode', value: predicate })
          .map((q: any) => q.object.value as string)
          .sort() as string[],
      [iris[name]!, property],
    );
  /** The text in the cell that is being edited, or `undefined` if no cell has the cursor. */
  const typedIn = () =>
    catalog.evaluate((el) => {
      const field = el.shadowRoot!.activeElement;
      return field?.classList.contains('cell-input') ? (field as HTMLInputElement).value : undefined;
    });
  /** Opens a cell, and types a text in place of the one that is there. */
  const typeIn = async (name: string, column: string, text: string) => {
    await (await cell(name, column)).dblclick();
    await until(async () => (await typedIn()) !== undefined, 'the cell to open');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
  };
  /** Double-clicks as a person does, with time between the two presses. The mouse stays where the first press was. */
  const doubleClick = async (on: Locator) => {
    const box = (await on.boundingBox())!;
    await page.mouse.move(box.x + 15, box.y + box.height / 2);
    for (const clickCount of [1, 2]) {
      await page.mouse.down({ clickCount });
      await page.waitForTimeout(40);
      await page.mouse.up({ clickCount });
      await page.waitForTimeout(150);
    }
  };

  it('is saved, and the cell that was double-clicked opens, although the new name sorts the rows again', async () => {
    await typeIn('Payments', 'Name', 'Zulu');
    await doubleClick(await cell('Shop', 'Name'));
    expect(await names()).toEqual(['', 'Zebra', 'Zulu']);
    expect(await typedIn()).toBe('Shop');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Store');
    await page.keyboard.press('Enter');
    await until(async () => (await names()).includes('Store'), 'the second name');
    expect(await names()).toEqual(['Store', 'Zebra', 'Zulu']);
    expect(await valuesOf('Shop', `${SKOS}prefLabel`)).toEqual(['Store']);
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('is saved, and the cell that was double-clicked opens, although the row above it gets its long text back', async () => {
    // The open cell shows the text on one line. The closed one has a line for each part of it.
    const long = 'Takes the payment of a customer who has ordered something, and says so to the shop. '.repeat(4).trim();
    await page.evaluate(({ iri, text, others }) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.store.update(`PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        INSERT DATA { <${iri}> skos:definition "${text}"@en . ${others.map((other) => `<${other}> skos:definition "Short."@en .`).join(' ')} }`);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }, { iri: iris['Payments']!, text: long, others: [iris['Shop']!, iris['Zebra']!] });
    await until(async () => (await catalog.locator('th').allInnerTexts()).includes('Definition'), 'the column of the definitions');
    await (await cell('Payments', 'Definition')).dblclick();
    await page.keyboard.press('End');
    await page.keyboard.type(' Then it is done.');
    await doubleClick(await cell('Shop', 'Definition'));
    expect(await typedIn()).toBe('Short.');
    expect(await catalog.evaluate((el) => el.shadowRoot!.activeElement!.closest('tr')!.querySelector('td')!.innerText.trim())).toBe('Shop');
    await page.keyboard.press('Escape');
    expect(await valuesOf('Payments', `${SKOS}definition`)).toEqual([`${long} Then it is done.`]);
  });

  it('is saved by a click on another row or on its ✕, which selects or takes out the element of that row', async () => {
    const selected = () => catalog.evaluate((el) => (el as unknown as { selectedIri: string }).selectedIri);
    await typeIn('Payments', 'Name', 'Zulu');
    await (await cell('Shop', 'Count')).click({ delay: 60 });
    await until(async () => (await names()).join() === 'Shop,Zebra,Zulu', 'the new order');
    await until(async () => (await selected()) === iris['Shop'], 'the shop selected');

    await typeIn('Shop', 'Name', 'Zoo');
    await catalog.locator('tbody tr', { hasText: 'Zebra' }).locator('td.row-actions button').click({ delay: 60 });
    await until(async () => (await names()).length === 2, 'one element fewer');
    expect(await names()).toEqual(['Zoo', 'Zulu']);
  });

  it('is saved by the Tab key, and the cursor goes to the ✕ of the same element and stays there', async () => {
    await typeIn('Payments', 'Name', 'Zulu');
    await page.keyboard.press('Tab');
    await until(async () => (await names()).join() === 'Shop,Zebra,Zulu', 'the new order');
    /** What has the cursor, and the name in its row. */
    const cursor = () =>
      catalog.evaluate((el) => {
        const field = el.shadowRoot!.activeElement;
        return [field?.tagName, field?.closest('tr')?.querySelector('td')!.innerText.trim()];
      });
    expect(await cursor()).toEqual(['BUTTON', 'Zulu']);
    // The catalog is so low now that it shows only the end of its table.
    const scrolled = () => catalog.evaluate((el) => el.scrollTop);
    await catalog.evaluate((el) => {
      (el as HTMLElement).style.maxHeight = '40px';
      el.scrollTop = el.scrollHeight;
    });
    const end = await scrolled();
    expect(end).toBeGreaterThan(0);
    // Somebody else renames the element, and its row moves to the top. What is in sight does not move with it.
    await page.evaluate((iri) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.store.update(`PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        DELETE DATA { <${iri}> skos:prefLabel "Zulu"@en } ; INSERT DATA { <${iri}> skos:prefLabel "Alpha"@en }`);
      app.components.eventBus.emit('model-changed', { origin: 'remote' });
    }, iris['Payments']!);
    await until(async () => (await names()).join() === 'Alpha,Shop,Zebra', 'the row at the top');
    expect(await cursor()).toEqual(['BUTTON', 'Alpha']);
    expect(await scrolled()).toBe(end);
    await catalog.evaluate((el) => ((el as HTMLElement).style.maxHeight = ''));
  });

  it('is not written if it is refused, and the message stays while the cell that was double-clicked is open', async () => {
    await typeIn('Payments', 'Count', 'twelve');
    await doubleClick(await cell('Zebra', 'Count'));
    expect(await typedIn()).toBe('5');
    expect(await catalog.locator('.catalog-notice').innerText()).toBe('“twelve” is not a valid integer: nothing was written.');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('99');
    await page.keyboard.press('Enter');
    await until(async () => (await valuesOf('Zebra', COUNT))[0] === '99', 'the second count');
    expect(await valuesOf('Payments', COUNT)).toEqual(['3']);
    expect(await catalog.locator('.catalog-notice').count()).toBe(0);
    expect(session.diagnostics.pageErrors).toEqual([]);
  });
});

describe('a catalog saved as a CSV file (Req 12.8)', () => {
  let page: Page;
  let session: BrowserSession;
  let catalog: Locator;
  /** The IRIs of the two elements in the catalog, in the order of its rows. */
  let iris: string[];
  const dialog = () => page.locator('.la-dialog');

  beforeAll(async () => {
    ({ page, session } = await openPage());
    iris = await page.evaluate(async (type) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { elementManager, store, viewManager } = app.components;
      const view = app.session.createView('Catalog', { label: 'Our café', open: false });
      const made = ['Café', 'Till'].map((label) => {
        const iri = elementManager.createElement(type, app.session.modelIri, { label }).value as string;
        viewManager.addMember(view, iri);
        return iri;
      });
      store.update(`PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        PREFIX arch: <https://meta.linked.archi/core#>
        PREFIX x: <https://example.org/ns#>
        INSERT DATA {
          <${made[0]}> skos:definition "Coffee; and tea."@en ; skos:prefLabel "Koffiehuis"@nl ; arch:approvalState arch:Proposed .
          <${made[1]}> x:note "=1+1" ; x:tag "a", "b" .
        }`);
      await (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: view });
      return made;
    }, BUSINESS_ACTOR);
    catalog = page.locator(paneSelector((await panes(page)).find((p) => p.inUse)!.id)).locator('catalog-view');
    await catalog.waitFor({ state: 'visible' });
  }, 120_000);

  it('from its toolbar: the separator asked for, and a file that Excel reads, named after the catalog', async () => {
    expect(await catalog.locator('th').allInnerTexts()).toEqual(['Name', 'Definition', 'Approval state', 'Created', 'Modified', 'Note', 'Tag', '']);
    await catalog.locator('.catalog-toolbar button', { hasText: 'Export CSV…' }).click();
    await dialog().waitFor({ state: 'visible' });
    expect(await dialog().locator('.la-dialog-title').innerText()).toBe('Export CSV');
    expect(await dialog().innerText()).toContain('Our-café.csv will have 2 elements, each in a row of its own.');
    await dialog().locator('select').selectOption({ label: 'Semicolon (;)' });
    const [download] = await Promise.all([page.waitForEvent('download'), dialog().locator('.la-button.primary').click()]);
    expect(download.suggestedFilename()).toBe('Our-café.csv');
    const file = await readFile((await download.path())!);
    // The byte order mark, by which Excel knows that the text is UTF-8.
    expect([...file.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    // la-gram has recorded when it made the two elements.
    const text = file.subarray(3).toString('utf8').replace(/;\d{4}-\d\d-\d\dT[^;]+/g, ';when');
    expect(text).toBe(
      [
        'IRI;Type;Name;Name [nl];Definition;Approval state;Created;Modified;Note;Tag',
        `${iris[0]};Business Actor;Café;Koffiehuis;"Coffee; and tea.";Proposed;when;when;;`,
        `${iris[1]};Business Actor;Till;;;;when;when;'=1+1;"a\nb"`,
        '',
      ].join('\r\n'),
    );
  });

  it('from the File menu, with the separator chosen last', async () => {
    const bar = page.locator('app-toolbar');
    await bar.locator('button[data-menu="file"]').click();
    await bar.locator('[data-submenu="export"]').click();
    await bar.locator('.submenu [data-command="export-csv"]').click();
    await dialog().waitFor({ state: 'visible' });
    expect(await dialog().locator('select').inputValue()).toBe('semicolon');
    const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
    expect((await readFile((await download.path())!, 'utf8')).slice(1, 9)).toBe('IRI;Type');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });
});

describe('a CSV file imported into a catalog (Req 12.9 to 12.13)', () => {
  let page: Page;
  let session: BrowserSession;
  let catalog: Locator;
  /** The IRIs of three elements. The catalog lists the first two. */
  let iris: string[];
  const dialog = () => page.locator('.la-dialog');
  const review = () => dialog().locator('csv-review');
  /** The lines of a list in the review: the texts of their cells, or the message that says what is not used. */
  const linesOf = async (heading: string): Promise<string[]> =>
    (await review().locator('details', { hasText: heading }).locator('tbody tr, li').allInnerTexts()).map((line) => line.split('\t').join(' | '));

  /** Presses *Import CSV…* in the catalog's toolbar, and chooses a file with this content. */
  async function importFile(name: string, buffer: Buffer): Promise<void> {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), catalog.locator('.catalog-toolbar button', { hasText: 'Import CSV…' }).click()]);
    await chooser.setFiles({ name, mimeType: 'text/csv', buffer });
  }

  /** The model in the page, one line for each statement. */
  const statements = () =>
    page.evaluate(() =>
      (window as any).__LA_GRAM_APP__.components.store
        .getQuads()
        .filter((q: any) => q.graph.termType === 'DefaultGraph')
        .map((q: any) => [q.subject.value, q.predicate.value, q.object.value, q.object.language].join(' '))
        .sort() as string[],
    );

  beforeAll(async () => {
    ({ page, session } = await openPage());
    iris = await page.evaluate(async (type) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { elementManager, store, viewManager } = app.components;
      const view = app.session.createView('Catalog', { label: 'Our shops', open: false });
      const made = ['Café', 'Till', 'Kiosk'].map((label) => elementManager.createElement(type, app.session.modelIri, { label }).value as string);
      for (const iri of made.slice(0, 2)) viewManager.addMember(view, iri);
      store.update(`PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        PREFIX arch: <https://meta.linked.archi/core#>
        PREFIX x: <https://example.org/ns#>
        INSERT DATA {
          <${made[0]}> skos:definition "Coffee; and tea."@en ; arch:approvalState arch:Proposed ; x:open true .
          <${made[1]}> x:open false .
        }`);
      await (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: view });
      return made;
    }, BUSINESS_ACTOR);
    catalog = page.locator(paneSelector((await panes(page)).find((p) => p.inUse)!.id)).locator('catalog-view');
    await catalog.waitFor({ state: 'visible' });
  }, 120_000);

  it('shows how an exported file differs that Excel has saved, changes it when Import is pressed, and Ctrl+Z takes it back', async () => {
    await catalog.locator('.catalog-toolbar button', { hasText: 'Export CSV…' }).click();
    await dialog().locator('select').selectOption({ label: 'Semicolon (;)' });
    const [download] = await Promise.all([page.waitForEvent('download'), dialog().locator('.la-button.primary').click()]);
    const exported = await readFile((await download.path())!, 'utf8');
    // Excel writes TRUE for true. The other changes are a person's.
    const edited = exported
      .replace(/;true(?=\r\n)/, ';TRUE')
      .replace(/;false(?=\r\n)/, ';FALSE')
      .replace('"Coffee; and tea."', '"Kaffee, Tee; für alle."')
      .replace(';Proposed;', ';approved;');
    await importFile('Our-shops.csv', Buffer.from(`${edited};Business Actor;Kiosk\r\n;Business Actor;Bakery\r\n`));

    await dialog().waitFor({ state: 'visible' });
    expect(await dialog().locator('.la-dialog-title').innerText()).toBe('Import CSV into “Our shops”');
    expect(await review().locator('.summary div').allInnerTexts()).toEqual([
      '2 values change in 1 element, and 1 element joins the catalog.',
      '1 row is not used.',
    ]);
    expect(await linesOf('Changed values (2)')).toEqual([
      '2 | Café | Definition | Coffee; and tea. | Kaffee, Tee; für alle.',
      '2 | Café | Approval state | Proposed | Approved',
    ]);
    expect(await linesOf('Not used (1)')).toEqual(['Row 5: the model has no Business Actor called “Bakery”.']);
    await session.screenshot('catalog-csv-review');

    // The review is inside the window, and nothing in it has to be scrolled sideways.
    const box = (await dialog().boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await dialog().locator('.la-dialog-body').evaluate((body) => body.scrollWidth - body.clientWidth)).toBe(0);

    // Enter on a list's heading closes the list. It does not press Import.
    const before = await statements();
    const list = review().locator('details', { hasText: 'Changed values' });
    await list.locator('summary').focus();
    await page.keyboard.press('Enter');
    await until(() => list.evaluate((details) => !(details as HTMLDetailsElement).open), 'the list closed');
    expect(await dialog().isVisible()).toBe(true);
    expect(await statements()).toEqual(before);

    await dialog().locator('.la-button.primary', { hasText: 'Import' }).click();
    await page
      .locator('.la-toast.info.sticky', { hasText: 'Our-shops.csv: 2 values changed in 1 element, 1 element added to the catalog. 1 row was not used.' })
      .waitFor({ state: 'visible' });
    expect(await dialog().count()).toBe(0);
    await until(async () => (await catalog.locator('tbody tr').count()) === 3, 'the element that joined the catalog');
    const café = await catalog.locator('tbody tr', { hasText: 'Café' }).innerText();
    expect(café).toContain('Kaffee, Tee; für alle.');
    expect(café).toContain('Approved');
    const changed = await statements();
    expect(changed).toContain(`${iris[0]} http://www.w3.org/2004/02/skos/core#definition Kaffee, Tee; für alle. en`);
    expect(changed.filter((line) => line.includes('https://example.org/ns#open'))).toEqual(before.filter((line) => line.includes('https://example.org/ns#open')));

    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await catalog.locator('tbody tr').count()) === 2, 'the import undone');
    expect(await statements()).toEqual(before);
  });

  it('reads the Unicode Text that Excel saves, and copies the list of what is not used', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    const before = await statements();
    const text = `IRI\tName\tColour\r\n${iris[1]}\tKässa\tred\r\n`;
    await importFile('Our shops.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
    await dialog().waitFor({ state: 'visible' });
    expect(await linesOf('Changed values (1)')).toEqual(['2 | Till | Name | Till | Kässa']);
    const [notUsed] = await linesOf('Not used (1)');
    expect(notUsed).toMatch(/^Column C, “Colour”: /);

    // Enter on this button copies the list. It does not press Import.
    await review().locator('button', { hasText: 'Copy the list' }).focus();
    await page.keyboard.press('Enter');
    await review().locator('[role="status"]', { hasText: 'Copied.' }).waitFor({ state: 'visible' });
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(notUsed);
    await page.keyboard.press('Escape');
    expect(await dialog().count()).toBe(0);
    expect(await statements()).toEqual(before);
  });

  it('says how to save a file whose accented letters it cannot read, until the message is closed', async () => {
    await importFile('old.csv', Buffer.from('Name\r\nCafé\r\n', 'latin1'));
    const said = page.locator('.la-toast.error.sticky', { hasText: '“old.csv” is not saved as UTF-8. In Excel, save it as “CSV UTF-8 (Comma delimited)”.' });
    await said.waitFor({ state: 'visible' });
    expect(await dialog().count()).toBe(0);
    await said.locator('.la-toast-close').click();
    await said.waitFor({ state: 'detached' });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });
});

describe('the model tree makes elements and views in a folder (Req 10.16)', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  /** Right-click a row of the model tree, then pick `action` in its menu. */
  async function treeMenu(row: ReturnType<Page['locator']>, action: string): Promise<void> {
    await row.click({ button: 'right' });
    await page.locator(`model-explorer .menu button[data-action="${action}"]`).click();
  }

  /** The folders an IRI is filed in (`dcterms:isPartOf`). */
  const filedIn = (iri: string) =>
    page.evaluate((member) => {
      const store = (window as any).__LA_GRAM_APP__.components.store;
      return store
        .getQuads({ termType: 'NamedNode', value: member }, { termType: 'NamedNode', value: 'http://purl.org/dc/terms/isPartOf' })
        .map((q: any) => q.object.value) as string[];
    }, iri);

  it('New element… on a folder of elements: a type, a name — the element in the folder, in no view', async () => {
    await treeMenu(page.locator('model-explorer .row[data-id="folder:elements"]'), 'new-folder');
    await answerPrompt(page, 'People');
    const folder = page.locator('model-explorer .row[data-kind="folder"][data-id^="folder-iri:element:"]', { hasText: 'People' });
    await folder.waitFor({ state: 'visible' });
    const folderIri = (await folder.getAttribute('data-iri'))!;

    await treeMenu(folder, 'new-element');
    await page.locator(`.la-dialog .la-choice[data-value="${BUSINESS_ACTOR}"]`).click();
    await page.locator('.la-dialog .la-button.primary').click();
    await page.locator('.la-dialog .la-choice-list').waitFor({ state: 'detached' });
    // The name offered is the type's.
    await expect(page.locator('.la-dialog input.la-input').inputValue()).resolves.toBe('Business Actor');
    await answerPrompt(page, 'Customer');

    await until(async () => (await model(page)).actors.length === 1, 'the actor');
    const m = await model(page);
    const customer = m.actors[0];
    expect(m.nodesIn['Default View']).toEqual([]);
    expect(await filedIn(customer)).toEqual([folderIri]);
    // The tree opens the folder and selects the element, to be dragged onto a diagram.
    const row = page.locator(`model-explorer .row[data-iri="${customer}"]`);
    await row.waitFor({ state: 'visible' });
    expect(await row.getAttribute('class')).toContain('selected');
    // Its row is in the folder's: the row of the list item around its own.
    const parent = await row.evaluate((r) => r.closest('li')?.parentElement?.closest('li')?.querySelector(':scope > .row')?.getAttribute('data-iri'));
    expect(parent).toBe(folderIri);
    await session.screenshot('workbench-tree-new-element');
    findings.push('tree: New element… on a folder → type, name → in the folder, in no view: ok');
  });

  it('a row dragged onto a folder, a diagram open, goes into it — the ghost says where, the folder stays folded, the tree stays where it was (Req 10.23)', async () => {
    const folderRow = (label: string) => page.locator('model-explorer .row[data-kind="folder"][data-id^="folder-iri:element:"]', { hasText: label });
    for (const label of ['Partners', 'Vendors']) {
      await treeMenu(page.locator('model-explorer .row[data-id="folder:elements"]'), 'new-folder');
      await answerPrompt(page, label);
      await folderRow(label).waitFor({ state: 'visible' });
    }
    const partners = folderRow('Partners');
    const vendors = folderRow('Vendors');
    const partnersIri = (await partners.getAttribute('data-iri'))!;
    const customer = (await model(page)).actors[0];
    const row = page.locator(`model-explorer .row[data-iri="${customer}"]`);
    expect(await row.getAttribute('class')).toContain('can-drag');

    // On the canvas, a supplier filed in Vendors is selected — the tree unfolds to it — and Vendors folded again.
    const supplier = await page.evaluate(
      ([type, folder]) => {
        const app = (window as any).__LA_GRAM_APP__;
        const c = app.components;
        const iri = c.elementManager.createElement(type, app.session.modelIri, { label: 'Supplier' }).value as string;
        c.viewManager.addElementToView(app.session.activeViewIri, iri, { x: 300, y: 200, width: 120, height: 55 });
        c.eventBus.emit('model-changed', { origin: 'test' });
        document.querySelector('model-explorer')!.dispatchEvent(
          new CustomEvent('explorer-move', { detail: { iris: [iri], kind: 'element', folderIri: folder } }),
        );
        return iri;
      },
      [BUSINESS_ACTOR, (await vendors.getAttribute('data-iri'))!],
    );
    const supplierRow = page.locator(`model-explorer .row[data-iri="${supplier}"]`);
    await page.locator(`.la-diagram-host .djs-shape[data-element-id="${supplier}"]`).click();
    await supplierRow.waitFor({ state: 'visible' });
    await vendors.click();
    await supplierRow.waitFor({ state: 'detached' });

    // Dragged, the canvas's drag starts too (an element can be placed there), and ends first when let go: the tree
    // still takes the drop.
    const from = (await row.boundingBox())!;
    const to = (await partners.boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 8 });
    const ghost = page.locator('model-explorer .drag-ghost');
    await ghost.waitFor({ state: 'visible' });
    expect(await ghost.innerText()).toContain('Move into Partners');
    expect(await partners.getAttribute('class')).toContain('drop-target');
    await session.screenshot('workbench-tree-drag');
    await page.mouse.up();
    await until(async () => JSON.stringify(await filedIn(customer)) === JSON.stringify([partnersIri]), 'the move into Partners');
    await ghost.waitFor({ state: 'detached' });
    // Partners stays folded, its row flashing: the customer is not in sight.
    expect(await partners.getAttribute('class')).toContain('flash');
    expect(await row.count()).toBe(0);
    // The canvas kept its selection all along, so nothing took the tree back to the supplier: Vendors stays folded.
    await page.waitForTimeout(300);
    expect(await supplierRow.count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris())).toEqual([supplier]);
    findings.push('tree: an element dragged onto a folder with a diagram open → filed, the folder folded, the tree kept: ok');
  });

  it('keeps the header and the filter at the top of the tree while its rows scroll (Req 10.25)', async () => {
    await page.evaluate((type) => {
      const app = (window as any).__LA_GRAM_APP__;
      const c = app.components;
      for (let i = 0; i < 80; i++) c.elementManager.createElement(type, app.session.modelIri, { label: `Clerk ${i}` });
      c.eventBus.emit('model-changed', { origin: 'test' });
    }, BUSINESS_ACTOR);
    const rows = page.locator('model-explorer .tree-scroll');
    await until(async () => rows.evaluate((el) => el.scrollHeight > el.clientHeight + 300), 'rows taller than the column');
    const header = page.locator('model-explorer .explorer-header');
    const filter = page.locator('model-explorer .filter-input');
    const [headerBefore, filterBefore] = [(await header.boundingBox())!, (await filter.boundingBox())!];
    const box = (await rows.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 3000);
    await until(async () => (await rows.evaluate((el) => el.scrollTop)) > 300, 'the rows scrolled');
    expect((await header.boundingBox())!.y).toBe(headerBefore.y);
    expect((await filter.boundingBox())!.y).toBe(filterBefore.y);

    // A row dragged to the bottom edge scrolls the rows on (Req 10.23); Escape ends the drag.
    await rows.evaluate((el) => (el.scrollTop = 0));
    // The first of them by name, in sight at the top.
    const clerk = page.locator('model-explorer .row.element .label', { hasText: /^Clerk 0$/ });
    await clerk.scrollIntoViewIfNeeded();
    const from = (await clerk.boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 6, { steps: 8 });
    await until(async () => (await rows.evaluate((el) => el.scrollTop)) > 100, 'the rows scrolled by the drag');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.locator('model-explorer .drag-ghost').waitFor({ state: 'detached' });
    findings.push('tree: header and filter stay at the top while the rows scroll; a drag scrolls them at the edge: ok');
  });

  it('New catalog view on a folder of views: named, filed there and opened', async () => {
    await treeMenu(page.locator('model-explorer .row[data-id="folder:views"]'), 'new-folder');
    await answerPrompt(page, 'Overviews');
    const folder = page.locator('model-explorer .row[data-kind="folder"][data-id^="folder-iri:view:"]', { hasText: 'Overviews' });
    await folder.waitFor({ state: 'visible' });
    const folderIri = (await folder.getAttribute('data-iri'))!;

    await treeMenu(folder, 'new-catalog');
    await answerPrompt(page, 'All customers');
    const chooser = page.locator('.la-dialog .la-choice-list');
    if (await chooser.isVisible().catch(() => false)) await page.locator('.la-dialog .la-button.primary').click();

    // In a tab of its own, in use: each tab has a catalog, hidden while it shows a diagram.
    await until(async () => {
      const made = await model(page);
      return made.views.some((v) => v.label === 'All customers' && v.iri === made.activeView);
    }, 'the catalog in use');
    await (await inUsePane(page)).locator('catalog-view').waitFor({ state: 'visible' });
    const m = await model(page);
    const catalog = m.views.find((v) => v.label === 'All customers')!;
    expect(m.activeView).toBe(catalog.iri);
    expect(await filedIn(catalog.iri)).toEqual([folderIri]);
    findings.push('tree: New catalog view on a folder → named, filed, opened: ok');
  });
});

describe('the tree filters once typing pauses, duplicates into folders, and asks before drawing what it places (Req 10.7, 10.26, 10.27)', () => {
  let page: Page;
  let session: BrowserSession;
  const AM4 = 'https://meta.linked.archi/archimate4/onto#';

  beforeAll(async () => {
    ({ page, session } = await openPage());
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
  }, 120_000);

  /** Elements of the model, made through the app's API in the page, by name: their IRIs. */
  const elements = (type: string, labels: string[]) =>
    page.evaluate(
      ([typeIri, names]) => {
        const app = (window as any).__LA_GRAM_APP__;
        const made = (names as string[]).map((label) => app.components.elementManager.createElement(typeIri, app.session.modelIri, { label }).value as string);
        app.components.eventBus.emit('model-changed', { origin: 'test' });
        return made;
      },
      [type, labels] as const,
    );
  const row = (iri: string) => page.locator(`model-explorer .row[data-iri="${iri}"]`);
  const treeMenu = async (target: string | ReturnType<Page['locator']>, action: string) => {
    await (typeof target === 'string' ? row(target) : target).click({ button: 'right' });
    await page.locator(`model-explorer .menu button[data-action="${action}"]`).click();
  };
  const filedIn = (iri: string) =>
    page.evaluate((member) => {
      const store = (window as any).__LA_GRAM_APP__.components.store;
      return store
        .getQuads({ termType: 'NamedNode', value: member }, { termType: 'NamedNode', value: 'http://purl.org/dc/terms/isPartOf' })
        .map((q: any) => q.object.value) as string[];
    }, iri);
  const linksIn = (view: string) =>
    page.evaluate((v) => ((window as any).__LA_GRAM_APP__.components.viewManager.getLinks(v) as any[]).map((l) => l.relationshipIri as string), view);
  const dragFromTree = async (iri: string, dx: number, dy: number) => {
    const from = (await row(iri).boundingBox())!;
    // The tab in use's diagram: the views duplicated opened tabs of their own.
    const host = (await (await inUsePane(page)).locator('.la-diagram-host').boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(host.x + dx, host.y + dy, { steps: 12 });
    await page.mouse.up();
  };

  it('narrows the tree once typing pauses, and at once on Enter', async () => {
    const [alpha, beta] = await elements(BUSINESS_ACTOR, ['Alpha clerk', 'Beta clerk']);
    await row(beta!).waitFor({ state: 'visible' });
    const filter = page.locator('model-explorer .filter-input');
    await filter.pressSequentially('alpha', { delay: 40 });
    await row(beta!).waitFor({ state: 'detached' });
    expect(await row(alpha!).count()).toBe(1);
    // Emptied, the whole tree at once.
    await filter.fill('');
    await row(beta!).waitFor({ state: 'visible' });
    await filter.fill('beta');
    await filter.press('Enter');
    await row(alpha!).waitFor({ state: 'detached' });
    await filter.fill('');
    await row(alpha!).waitFor({ state: 'visible' });
    findings.push('tree: the filter narrows once typing pauses, at once on Enter or emptied: ok');
  });

  it('Duplicate on a view and on an element of a folder: the copy in the same folder, a view opened, an element selected', async () => {
    // A folder of views with a view in it, a folder of elements with an element in it, made in the tree.
    const first = (await model(page)).activeView;
    const folderRow = (kind: 'view' | 'element', label: string) =>
      page.locator(`model-explorer .row[data-kind="folder"][data-id^="folder-iri:${kind}:"]`, { hasText: label });
    await treeMenu(page.locator('model-explorer .row[data-id="folder:views"]'), 'new-folder');
    await answerPrompt(page, 'Landscapes');
    await folderRow('view', 'Landscapes').waitFor({ state: 'visible' });
    const landscapes = (await folderRow('view', 'Landscapes').getAttribute('data-iri'))!;
    await treeMenu(folderRow('view', 'Landscapes'), 'new-diagram');
    await answerPrompt(page, 'Landscape');
    const chooser = page.locator('.la-dialog .la-choice-list');
    if (await chooser.isVisible().catch(() => false)) await page.locator('.la-dialog .la-button.primary').click();
    await until(async () => (await model(page)).views.some((v) => v.label === 'Landscape'), 'the view');
    const landscape = (await model(page)).views.find((v) => v.label === 'Landscape')!.iri;

    await treeMenu(landscape, 'duplicate-view');
    await until(async () => (await model(page)).views.some((v) => v.label === 'Landscape (copy)'), 'the copied view');
    const copiedView = (await model(page)).views.find((v) => v.label === 'Landscape (copy)')!.iri;
    expect(await filedIn(copiedView)).toEqual([landscapes]);
    await until(async () => (await model(page)).activeView === copiedView, 'the copy opened');
    await row(copiedView).waitFor({ state: 'visible' });
    // Each in a tab of its own, after the tab in use when it was made (Req 24.12).
    const viewOf = new Map((await panes(page)).map((p) => [p.id, p.viewIri]));
    expect((await tabRows(page)).map((tabs) => tabs.map((id) => viewOf.get(id)))).toEqual([[first, landscape, copiedView]]);

    await treeMenu(page.locator('model-explorer .row[data-id="folder:elements"]'), 'new-folder');
    await answerPrompt(page, 'Systems');
    await folderRow('element', 'Systems').waitFor({ state: 'visible' });
    const systems = (await folderRow('element', 'Systems').getAttribute('data-iri'))!;
    await treeMenu(folderRow('element', 'Systems'), 'new-element');
    await page.locator(`.la-dialog .la-choice[data-value="${BUSINESS_ACTOR}"]`).click();
    await page.locator('.la-dialog .la-button.primary').click();
    await page.locator('.la-dialog .la-choice-list').waitFor({ state: 'detached' });
    await answerPrompt(page, 'Billing');
    const billingRow = page.locator('model-explorer .row.element', { has: page.locator('.label', { hasText: /^Billing$/ }) });
    await billingRow.waitFor({ state: 'visible' });
    const billing = (await billingRow.getAttribute('data-iri'))!;

    await row(billing).click({ button: 'right' });
    const entries = await page.locator('model-explorer .menu button').allInnerTexts();
    expect(entries.map((e) => e.trim()).slice(0, 5)).toEqual(['Add to current view', 'Rename…', 'Copy', 'Duplicate', 'Move to folder…']);
    await page.locator('model-explorer .menu button[data-action="duplicate"]').click();
    const copy = page.locator('model-explorer .row.element', { has: page.locator('.label', { hasText: /^Billing \(copy\)$/ }) });
    await copy.waitFor({ state: 'visible' });
    const copyIri = (await copy.getAttribute('data-iri'))!;
    expect(await copy.getAttribute('class')).toContain('selected');
    expect(await filedIn(copyIri)).toEqual([systems]);
    // In no view, ready to be dragged onto one.
    expect(Object.values((await model(page)).nodesIn).flat()).not.toContain(copyIri);
    await session.screenshot('workbench-tree-duplicate');
    // One tab again, the copy's, for the tests after this one, whose locators are the page's.
    await closeOtherTabs(page);
    findings.push('tree: Duplicate a view or an element → the copy in the same folder: ok');
  });

  it('placing an element from the tree asks whether to draw its relationships to what the view shows: all, or none', async () => {
    const view = (await model(page)).activeView;
    const { teller, serves } = await page.evaluate((am4) => {
      const app = (window as any).__LA_GRAM_APP__;
      const c = app.components;
      const m = app.session.modelIri;
      const clerk = c.elementManager.createElement(`${am4}ApplicationComponent`, m, { label: 'Front office' }).value as string;
      const teller = c.elementManager.createElement(`${am4}ApplicationComponent`, m, { label: 'Back office' }).value as string;
      c.viewManager.addElementToView(app.session.activeViewIri, clerk, { x: 80, y: 80, width: 120, height: 55 });
      const serves = c.relationshipManager.createQualifiedRelationship({ typeIri: `${am4}Serving`, sourceIri: teller, targetIri: clerk, modelIri: m })
        .iri as string;
      c.eventBus.emit('model-changed', { origin: 'test' });
      return { clerk, teller, serves };
    }, AM4);
    await page.locator('model-explorer button[data-grouping="types"]').click();
    await row(teller).waitFor({ state: 'visible' });

    await dragFromTree(teller, 450, 300);
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-dialog-title').innerText()).toBe('Draw relationships');
    expect(await dialog.innerText()).toContain('"Back office" has 1 relationship with what this view shows.');
    expect(await dialog.locator('.la-dialog-list li').allInnerTexts()).toEqual(['Serving: Back office → Front office']);
    expect(await dialog.locator('.la-button').allInnerTexts()).toEqual(["Don't draw", 'Draw it']);
    // Placed already, under the question.
    expect((await model(page)).nodesIn[(await model(page)).views.find((v) => v.iri === view)!.label]).toContain(teller);
    await session.screenshot('workbench-tree-draw-relationships');
    await dialog.locator('.la-button.primary').click();
    await until(async () => (await linksIn(view)).includes(serves), 'the line drawn');
    // One step: undone, the placement and its line go together.
    await page.locator('.la-diagram-host').click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await linksIn(view)).length === 0, 'the line undone');
    expect(Object.values((await model(page)).nodesIn).flat()).not.toContain(teller);

    // None: placed, nothing drawn.
    await page.waitForTimeout(450);
    await dragFromTree(teller, 450, 300);
    await dialog.waitFor({ state: 'visible' });
    await dialog.locator('.la-button', { hasText: "Don't draw" }).click();
    await until(async () => Object.values((await model(page)).nodesIn).flat().includes(teller), 'the placement');
    expect(await linksIn(view)).toEqual([]);

    // Placed again: asked about its relationships with what the view shows, drawn to the one just placed.
    await page.waitForTimeout(450);
    await dragFromTree(teller, 650, 420);
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.innerText()).toContain('"Back office" has 1 relationship with what this view shows. Draw it to this placement too?');
    await dialog.locator('.la-button.primary').click();
    await until(async () => (await linksIn(view)).includes(serves), 'the line drawn to it');
    const placements = () =>
      page.evaluate(
        ({ v, iri, rel }) => {
          const views = (window as any).__LA_GRAM_APP__.components.viewManager;
          const nodes = (views.getNodes(v) as any[]).filter((n) => n.elementIri === iri);
          const links = (views.getLinks(v) as any[]).filter((l) => l.relationshipIri === rel);
          return { nodes: nodes.map((n) => ({ node: n.nodeIri as string, x: n.bounds.x as number })), from: links.map((l) => l.sourceNodeIri as string) };
        },
        { v: view, iri: teller, rel: serves },
      );
    const placed = await placements();
    expect(placed.nodes).toHaveLength(2);
    expect(placed.from).toEqual([placed.nodes.reduce((a, b) => (b.x > a.x ? b : a)).node]);

    // Placed again with its line drawn: asked still, and drawn once more, to the one just placed.
    await page.waitForTimeout(450);
    await dragFromTree(teller, 250, 420);
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.innerText()).toContain('"Back office" has 1 relationship with what this view shows. Draw it to this placement too?');
    await dialog.locator('.la-button.primary').click();
    await until(async () => (await placements()).from.length === 2, 'the line drawn once more');
    const again = await placements();
    expect(again.nodes).toHaveLength(3);
    const newest = again.nodes.find((n) => !placed.nodes.some((p) => p.node === n.node))!;
    expect(again.from).toContain(newest.node);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('tree: placing an element with relationships asks to draw all or none, one undo step; placed again, drawn or not, asked and drawn to it: ok');
  });

  it('declined when placed, its relationships are drawn later from its right-click menu, those ticked (Req 10.29)', async () => {
    const view = (await model(page)).activeView;
    const { ledger, serving, flow } = await page.evaluate((am4) => {
      const app = (window as any).__LA_GRAM_APP__;
      const c = app.components;
      const m = app.session.modelIri;
      const till = c.elementManager.createElement(`${am4}ApplicationComponent`, m, { label: 'Till' }).value as string;
      const ledger = c.elementManager.createElement(`${am4}ApplicationComponent`, m, { label: 'Ledger' }).value as string;
      c.viewManager.addElementToView(app.session.activeViewIri, till, { x: 80, y: 300, width: 120, height: 55 });
      const relate = (type: string) =>
        c.relationshipManager.createQualifiedRelationship({ typeIri: `${am4}${type}`, sourceIri: ledger, targetIri: till, modelIri: m }).iri as string;
      const serving = relate('Serving');
      const flow = relate('Flow');
      c.eventBus.emit('model-changed', { origin: 'test' });
      return { ledger, serving, flow };
    }, AM4);
    await row(ledger).waitFor({ state: 'visible' });
    const ours = async () => (await linksIn(view)).filter((rel) => rel === serving || rel === flow);

    // Placed, its two declined: the question says where they are drawn later.
    await page.waitForTimeout(450);
    await dragFromTree(ledger, 450, 520);
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-dialog-hint').innerText()).toBe('Later: Draw relationships… on its right-click menu draws those you choose.');
    await dialog.locator('.la-button', { hasText: 'Draw none' }).click();
    await dialog.waitFor({ state: 'detached' });
    expect(await ours()).toEqual([]);

    // Later: its right-click menu, each under its type, ticked; the Flow unticked, the Serving drawn.
    await page.locator(`${SHAPE}[data-element-id="${ledger}"]`).click({ button: 'right' });
    const contextMenu = page.locator('.djs-popup.la-context-menu');
    await contextMenu.waitFor({ state: 'visible' });
    await contextMenu.locator('.entry', { hasText: 'Draw relationships…' }).click();
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-dialog-title').innerText()).toBe('Draw relationships');
    expect(await dialog.innerText()).toContain('"Ledger" has 2 relationships with what this view shows that the view does not draw.');
    // Headings shown in capitals: their text as written.
    expect((await dialog.locator('.la-form-group > span').allTextContents()).sort()).toEqual(['Flow (1)', 'Serving (1)']);
    expect(await dialog.locator('.la-form-row.check label').allInnerTexts()).toEqual(['Ledger → Till', 'Ledger → Till']);
    expect(await dialog.locator('.la-form-row.check input:checked').count()).toBe(2);
    await session.screenshot('workbench-draw-relationships-later');
    await dialog.locator('.la-form-group', { hasText: 'Flow (1)' }).locator('xpath=following-sibling::div[1]').locator('input[type="checkbox"]').uncheck();
    await dialog.locator('.la-button.primary', { hasText: 'Draw' }).click();
    await until(async () => JSON.stringify(await ours()) === JSON.stringify([serving]), 'the Serving drawn');
    expect(await page.locator('.la-toast', { hasText: 'Drew 1 relationship.' }).count()).toBeGreaterThan(0);

    // One step: undone, the line goes, the placement stays.
    await page.locator('.la-diagram-host').click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await ours()).length === 0, 'the line undone');
    expect(Object.values((await model(page)).nodesIn).flat()).toContain(ledger);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('tree: relationships declined at placement drawn later from the right-click menu, those ticked, one undo step: ok');
  });
});

describe('a line drawn with no type chosen between two the model relates: what the model has first, then every type (Req 4.2, 4.20, 4.25)', () => {
  const AM4 = 'https://meta.linked.archi/archimate4/onto#';
  /** API and Web placed, API serving Web in the model but not in the view; API placed twice when asked. */
  const scene = async (page: Page, twice = false) =>
    page.evaluate(
      ({ am4, twice }) => {
        const app = (window as any).__LA_GRAM_APP__;
        const c = app.components;
        const m = app.session.modelIri;
        const view = app.session.activeViewIri;
        const api = c.elementManager.createElement(`${am4}ApplicationComponent`, m, { label: 'API' }).value;
        const web = c.elementManager.createElement(`${am4}ApplicationComponent`, m, { label: 'Web' }).value;
        const first = c.viewManager.addElementToView(view, api, { x: 100, y: 120, width: 120, height: 55 });
        const again = twice ? c.viewManager.addElementToView(view, api, { x: 100, y: 360, width: 120, height: 55 }, { another: true }) : '';
        c.viewManager.addElementToView(view, web, { x: 500, y: 120, width: 120, height: 55 });
        const existing = c.relationshipManager.createQualifiedRelationship({ typeIri: `${am4}Serving`, sourceIri: api, targetIri: web, modelIri: m }).iri;
        c.eventBus.emit('model-changed', { origin: 'test' });
        return { api, web, existing, view, first: first as string, again: again as string };
      },
      { am4: AM4, twice },
    );
  /** The pad's Connect on `from`, clicked, then a click on the box at `to`. */
  const connectWithPad = async (page: Page, from: string, to: { x: number; y: number; width: number; height: number }) => {
    await page.locator(`.djs-shape[data-element-id="${from}"]`).click();
    const connect = page.locator('.djs-context-pad .context-pad-connect');
    await connect.waitFor({ state: 'visible' });
    await connect.click();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.down();
    await page.mouse.up();
  };

  it('drawn with the pad’s arrow: nothing drawn until picked; a type the model has, picked, asks again; the existing one drawn', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const { api, web, existing, view } = await scene(page);
    const relationshipsOf = () =>
      page.evaluate((end) => ((window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationshipsOf(end) as any[]).map((r) => r.iri as string), api);
    const linksIn = () =>
      page.evaluate((v) => ((window as any).__LA_GRAM_APP__.components.viewManager.getLinks(v) as any[]).map((l) => l.relationshipIri as string), view);

    await connectWithPad(page, api, (await page.locator(`.djs-shape[data-element-id="${web}"]`).boundingBox())!);
    const popup = page.locator('.djs-popup');
    await popup.waitFor({ state: 'visible' });
    // Asked before anything is drawn: what the model has between them, then every type the two permit, best first.
    expect(await popup.locator('.djs-popup-header').innerText()).toContain('The model already relates these two');
    expect((await popup.locator('.entry-header').allInnerTexts()).map((t) => t.trim())).toEqual(['In the model', 'New: API → Web']);
    const existingEntries = popup.locator('.entry:has(.la-reuse-entry)');
    expect((await existingEntries.allInnerTexts()).map((t) => t.split('\n').map((s) => s.trim()).filter(Boolean))).toEqual([['Use the existing Serving', 'API → Web']]);
    const typeNames = (await popup.locator('.entry:has(.la-reuse-type) .djs-popup-label').allInnerTexts()).map((t) => t.trim());
    expect(typeNames).toEqual(['Composition', 'Aggregation', 'Specialization', 'Serving', 'Triggering', 'Flow', 'Association', 'Directed Association']);
    expect(await relationshipsOf()).toEqual([existing]);
    expect(await linksIn()).toEqual([]);
    await session.screenshot('workbench-connect-existing-or-new');

    // Serving, picked among the types: asked as a Serving drawn is.
    await popup.locator('.entry:has(.la-reuse-type)', { hasText: /^\s*Serving/ }).first().click();
    const reuse = page.locator('.djs-popup .entry:has(.la-reuse-entry)');
    await until(async () => (await reuse.count()) === 2, 'the question for Serving');
    expect((await reuse.allInnerTexts()).map((t) => t.split('\n')[0]!.trim())).toEqual(['Use the existing Serving', 'New Serving']);
    await session.screenshot('workbench-reuse-after-type-pick');
    await reuse.first().click();
    await until(async () => JSON.stringify(await linksIn()) === JSON.stringify([existing]), 'the existing one drawn');
    expect(await relationshipsOf()).toEqual([existing]);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('connect: drawn with no type between two the model relates → what it has first, then every type; a type it has asks again: ok');
  }, 60_000);

  it('drawn from an element to another placement of it: nothing drawn, and said why', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const { api, first, again } = await scene(page, true);
    // From the placement above to the one below: the canvas keys the first by node IRI by the element's IRI (Req 3.14),
    // so which of the two carries which id depends on the IRIs minted.
    const placed = [];
    for (const id of [api, first, again]) {
      const shape = page.locator(`.djs-shape[data-element-id="${id}"]`);
      if ((await shape.count()) > 0) placed.push({ id, box: (await shape.boundingBox())! });
    }
    expect(placed).toHaveLength(2);
    const [above, below] = placed.sort((a, b) => a.box.y - b.box.y);
    await connectWithPad(page, above!.id, below!.box);
    const toast = page.locator('.la-toast', { hasText: 'A relationship cannot go from an element to itself.' });
    await toast.waitFor({ state: 'visible' });
    const relationships = await page.evaluate(
      (end) => ((window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationshipsOf(end) as any[]).filter((r) => r.sourceIri === r.targetIri),
      api,
    );
    expect(relationships).toEqual([]);
    expect(await page.locator('.djs-popup').count()).toBe(0);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('connect: from an element to another placement of it → refused, said: ok');
  }, 60_000);
});

describe('Git storage, a switchable module (Req 18.1)', () => {
  it('on: File › Git offers Save to Git…, and File Settings…; the dialog asks for the token unseen', async () => {
    const { page, session } = await openPage();
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-submenu="module-git"]').click();
    const save = page.locator('app-toolbar button[data-command="module"][data-value="git:save"]');
    await save.waitFor({ state: 'visible' });
    expect(await save.innerText()).toContain('Save to Git…');
    expect(await page.locator('app-toolbar button[data-command="settings"]').count()).toBe(1);

    await save.click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('select[name="provider"]').count()).toBe(1);
    expect(await dialog.locator('input[name="path"]').inputValue()).toMatch(/^models\/.+\.trig$/);
    await dialog.locator('input[name="repository"]').fill('https://github.com/acme/arch');
    await dialog.locator('.la-button.primary').click();

    const token = page.locator('.la-dialog input[name="token"]');
    await token.waitFor({ state: 'visible' });
    expect(await token.getAttribute('type')).toBe('password');
    expect(await token.getAttribute('autocomplete')).toBe('off');
    expect(await page.locator('.la-dialog').innerText()).toContain('sends it to github.com only');
    await session.screenshot('workbench-git-token');
    await page.keyboard.press('Escape');
    await page.locator('.la-dialog').waitFor({ state: 'detached' });
    findings.push('git: Save to Git… → the address → the token, typed unseen: ok');
  });

  it('on: File › Git offers Open from Git…, first; a link to a repository asks for the branch it lists', async () => {
    const { page } = await openPage();
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-submenu="module-git"]').click();
    const open = page.locator('app-toolbar button[data-command="module"][data-value="git:open"]');
    await open.waitFor({ state: 'visible' });
    expect(await open.innerText()).toContain('Open from Git…');
    await open.click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('input[name="repository"]').count()).toBe(1);
    expect(await dialog.locator('input[name="branch"]').count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.locator('.la-dialog').waitFor({ state: 'detached' });
    findings.push('git: Open from Git… → the address dialog: ok');
  });

  /** A page whose deployment serves `la-gram.config.json` with `body`. */
  async function openConfigured(body: string): Promise<{ session: BrowserSession; page: Page }> {
    const session = await openSession();
    sessions.push(session);
    await session.page.route('**/la-gram.config.json', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body }),
    );
    await session.page.goto(`${server.baseUrl}/index.html`, { waitUntil: 'load' });
    await waitForAppReady(session.page);
    return { session, page: session.page };
  }

  it('a deployment that makes Git unavailable: nothing of it, nor a switch to turn it on', async () => {
    const { page } = await openConfigured(JSON.stringify({ modules: { git: 'unavailable' } }));
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="save"]').waitFor({ state: 'visible' });
    expect(await page.locator('app-toolbar button[data-submenu="module-git"]').count()).toBe(0);
    expect(await page.locator('app-toolbar button[data-command="module"]').count()).toBe(0);
    // Settings has la-gram's own (Metamodels, Validation, You) and the other modules', but no Git section and no
    // switch to turn Git on.
    await page.locator('app-toolbar button[data-command="settings"]').click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('.la-form-tab').allInnerTexts()).toEqual(['Metamodels', 'Validation', 'You', 'Styles', 'Modules']);
    expect(await dialog.locator('input[name="modules.git"]').count()).toBe(0);
    expect(await dialog.locator('input[name="modules.suggestions"]').count()).toBe(1);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    findings.push('config: git unavailable → no entries, no switch: ok');
  });

  it('a configuration that fails its check: said, and Git storage off (fails closed)', async () => {
    const { page } = await openConfigured('{ "git": { "rememberTokens": "always" } }');
    await page.locator('.la-toast.error').first().waitFor({ state: 'visible' });
    expect(await page.locator('.la-toast.error').first().innerText()).toMatch(/rememberTokens must be "ask" or "never".*Git storage is off/);
    await page.locator('app-toolbar button[data-menu="file"]').click();
    expect(await page.locator('app-toolbar button[data-submenu="module-git"]').count()).toBe(0);
    expect(await page.locator('app-toolbar button[data-command="module"]').count()).toBe(0);
    findings.push('config: a failed check → said, Git off: ok');
  });

  it('a hosts list: the Save dialog names it, and refuses another host', async () => {
    const { page } = await openConfigured(
      JSON.stringify({ git: { hosts: [{ host: 'git.acme.example', kind: 'gitlab' }], defaults: { folder: 'architecture' } } }),
    );
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-submenu="module-git"]').click();
    const save = page.locator('app-toolbar button[data-command="module"][data-value="git:save"]');
    await save.waitFor({ state: 'visible' });
    await save.click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.innerText()).toContain('This installation allows git.acme.example');
    expect(await dialog.locator('input[name="path"]').inputValue()).toMatch(/^architecture\/.+\.trig$/);
    await dialog.locator('input[name="repository"]').fill('https://github.com/acme/arch');
    await dialog.locator('.la-button.primary').click();
    const error = dialog.locator('.la-dialog-error');
    await error.waitFor({ state: 'visible' });
    expect(await error.innerText()).toContain('github.com is not one of the Git hosts this installation allows: git.acme.example.');
    await page.keyboard.press('Escape');
    findings.push('config: hosts list → named, another host refused in the dialog: ok');
  });

  it('File › Settings…: Git’s section and the modules’; what the deployment sets is shown fixed', async () => {
    const { page, session } = await openConfigured(
      JSON.stringify({ git: { hosts: [{ host: 'git.acme.example', kind: 'gitlab' }], rememberTokens: 'never' } }),
    );
    await page.locator('app-toolbar button[data-menu="file"]').click();
    const settings = page.locator('app-toolbar button[data-command="settings"]');
    await settings.waitFor({ state: 'visible' });
    // The Git section is there once the module has started.
    await page.locator('app-toolbar button[data-submenu="module-git"]').waitFor({ state: 'visible' });
    await settings.click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    // A tab per part; Git's fields in its own.
    expect(await dialog.locator('.la-form-tab').allInnerTexts()).toEqual(['Metamodels', 'Validation', 'You', 'Styles', 'Git storage', 'Modules']);
    expect(await dialog.locator('input[name="git.folder"]').isVisible()).toBe(false);
    await dialog.locator('.la-form-tab', { hasText: 'Git storage' }).click();
    const hosts = dialog.locator('input[name="git.hosts"]');
    expect(await hosts.isDisabled()).toBe(true);
    expect(await hosts.inputValue()).toBe('git.acme.example (GitLab)');
    expect(await dialog.locator('input[name="git.remember"]').isDisabled()).toBe(true);
    await dialog.locator('input[name="git.folder"]').fill('architecture');
    await session.screenshot('workbench-settings');
    await dialog.locator('.la-button.primary').click();
    await page.locator('.la-dialog').waitFor({ state: 'detached' });
    const kept = await page.evaluate(() => localStorage.getItem('la-gram:settings'));
    expect(JSON.parse(kept!)).toEqual({ git: { folder: 'architecture' } });
    findings.push('settings: Git and Modules sections, the deployment’s values fixed, a default kept: ok');
  });

  it('?git=off: nothing of it in the File menu, and its code never fetched', async () => {
    const { page } = await openPage('?git=off');
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="settings"]').waitFor({ state: 'visible' });
    expect(await page.locator('app-toolbar button[data-submenu="module-git"]').count()).toBe(0);
    expect(await page.locator('app-toolbar button[data-command="module"]').count()).toBe(0);
    const fetched = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((name) => /\/git\.[0-9a-f]+\.js$/.test(name)),
    );
    expect(fetched).toEqual([]);
    findings.push('git: ?git=off → no entries, no chunk fetched: ok');
  });

  it('Suggested properties is off at first: no Suggested for ‹type›; switched on in Settings › Modules, it shows (Req 3.36)', async () => {
    const { page } = await openPage();
    const M = 'https://example.org/suggest/';
    await page.evaluate(
      (t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'suggest.ttl'),
      `@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4: <https://meta.linked.archi/archimate4/onto#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<${M}model> a arch:Model ; skos:prefLabel "Suggest"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
<${M}ada> a am4:BusinessActor ; skos:prefLabel "Ada"@en ; arch:inModel <${M}model> ; <${M}owner> "Team A" .
<${M}bob> a am4:BusinessActor ; skos:prefLabel "Bob"@en ; arch:inModel <${M}model> .
`,
    );
    await page.evaluate((iri) => {
      const ui = (window as any).__LA_GRAM_UI__;
      ui.selectConcept(iri);
      ui.workbench.show('properties');
      ui.propertyPanel.selectTab('properties');
    }, `${M}bob`);
    const panel = page.locator('property-panel');
    await panel.locator('button.add-property').waitFor({ state: 'visible' });
    expect(await panel.locator('details[data-fold="suggested"]').count()).toBe(0);
    // Switched on: Bob is offered what Ada has.
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="settings"]').click();
    const dialog = page.locator('.la-dialog');
    await dialog.locator('.la-form-tab', { hasText: 'Modules' }).click();
    const box = dialog.locator('input[name="modules.suggestions"]');
    expect(await box.isChecked()).toBe(false);
    expect(await dialog.innerText()).toContain('Suggested properties');
    await box.check();
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
    const fold = panel.locator('details[data-fold="suggested"]');
    await fold.waitFor();
    expect(await fold.locator('summary .fold-title').innerText()).toBe('Suggested for Business Actor');
    findings.push('suggestions: off at first → no fold; switched on → Suggested for Business Actor: ok');
  });

  it('Validation switched off in Settings › Modules: no worker, the tab says so; Switch on validates again (Req 6.16)', async () => {
    const { page, session } = await openPage();
    await openTab(page, 'validation');
    const summary = page.locator('validation-panel .summary');
    // A new model's view has no viewpoint: the core's warning.
    await until(async () => /1 warning/.test(await summary.innerText()), 'the viewpoint warning');
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="settings"]').click();
    const dialog = page.locator('.la-dialog');
    await dialog.locator('.la-form-tab', { hasText: 'Modules' }).click();
    const box = dialog.locator('input[name="modules.validation"]');
    expect(await box.isChecked()).toBe(true);
    await box.uncheck();
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
    await until(async () => /Validation is off/.test(await summary.innerText()), 'validation said off');
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.validation)).toBeNull();
    expect(await page.locator('validation-panel .result-item').count()).toBe(0);
    await session.screenshot('validation-off');
    // An element without a name, a violation: nothing found while off.
    await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri);
      app.scheduleValidation();
    });
    await page.waitForTimeout(500);
    expect(await page.locator('validation-panel .result-item').count()).toBe(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('la-gram:modules') ?? '{}'))).toEqual({ validation: false });

    // Switch on, in the tab: the model as it is now validated, the choice kept.
    await page.locator('validation-panel button.switch-on').click();
    await until(async () => /1 warning/.test(await summary.innerText()) && /more in the model/.test(await summary.innerText()), 'the findings again');
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.validation?.where)).toBe('worker');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('la-gram:modules') ?? '{}'))).toEqual({ validation: true });

    // ?validation=off: the app starts without validation, for the session.
    const { page: offPage } = await openPage('?validation=off');
    expect(await offPage.evaluate(() => (window as any).__LA_GRAM_APP__.validationOn)).toBe(false);
    await openTab(offPage, 'validation');
    expect(await offPage.locator('validation-panel .summary').innerText()).toContain('Validation is off');
    findings.push('validation: off in Settings › Modules → no worker, said in the tab; Switch on → findings again; ?validation=off: ok');
  });

  /** The notice shown when the open model has annotations and the Annotations module is off (Req 3.50). */
  const ANNOTATIONS_OFF = 'This model has annotations, but they are not drawn because the Annotations module is off. To see them, switch on Annotations in File › Settings… › Modules.';

  /**
   * Adds the elements Portal and Ledger to the open view, and an overlay that holds a note and highlights Portal.
   * Returns the IRIs of Portal, of its node, of the note and of the overlay.
   */
  const annotate = (page: Page) =>
    page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const VIS = 'https://meta.linked.archi/core-vis#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const views = app.components.viewManager;
      const make = (label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        return { iri, node: views.addElementToView(v, iri, { x, y: 100, width: 120, height: 55 }) };
      };
      const [portal] = [make('Portal', 100), make('Ledger', 500)];
      const overlay = 'https://example.org/model/overlay/board';
      const term = (value: string) => ({ termType: 'NamedNode', value });
      const graph = { termType: 'DefaultGraph', value: '' };
      app.components.store.addQuads([
        { termType: 'Quad', value: '', subject: term(overlay), predicate: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'), object: term(VIS + 'Overlay'), graph },
        {
          termType: 'Quad', value: '',
          subject: term(overlay),
          predicate: term('http://www.w3.org/2004/02/skos/core#prefLabel'),
          object: { termType: 'Literal', value: 'Board', language: 'en', datatype: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString') },
          graph,
        },
      ]);
      const note = views.addFigure(v, { kind: 'note', text: 'Ask about cost', bounds: { x: 260, y: 220, width: 140, height: 50 }, overlay });
      views.setOverlayAppearance(v, portal.node, overlay, { fillColor: '#fce8e6' });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { portal: portal.iri as string, portalNode: portal.node as string, note: note as string, overlay };
    });

  /** Opens File › Settings… on its Modules tab, and returns the dialog. */
  const modulesTab = async (page: Page) => {
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="settings"]').click();
    const dialog = page.locator('.la-dialog');
    await dialog.locator('.la-form-tab', { hasText: 'Modules' }).click();
    return dialog;
  };

  it('the Annotations module is on by default; switched off in Settings › Modules, diagrams are drawn without annotations and no action on them is offered, while the model keeps them; the choice is kept after a reload; switched on, the annotations are drawn again (Req 3.50)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await annotate(page);
    const switchButton = page.locator('canvas-toolbar button[data-switch="annotations"]');
    const drawIn = page.locator('canvas-toolbar select[data-action="draw-in"]');
    const note = page.locator(`.djs-shape[data-element-id="${ids.note}"]`);
    const portal = page.locator(`.djs-shape[data-element-id="${ids.portal}"]`);
    const fill = () => page.locator(`[data-element-iri="${ids.portal}"] .la-shape-body`).getAttribute('fill');
    const pad = page.locator('.djs-context-pad');
    const menu = page.locator('.djs-popup.la-context-menu');
    const panel = page.locator('property-panel');
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('la-gram:modules') ?? '{}'));
    const said = page.locator('.la-toast-text', { hasText: ANNOTATIONS_OFF });
    /** Returns what the model holds for the open view: the number of nodes in an overlay, and Portal's highlights. */
    const inModel = () =>
      page.evaluate(({ portalNode }) => {
        const app = (window as any).__LA_GRAM_APP__;
        const views = app.components.viewManager;
        const v = app.session.activeViewIri;
        return [views.getNodes(v).filter((n: any) => n.overlay).length, Object.values(views.getNode(v, portalNode)?.overlayAppearances ?? {})];
      }, ids);
    /** Selects Portal. Clicks Portal only if it is not selected, because a click on the only selected element deselects it. */
    const selectPortal = async (): Promise<void> => {
      const selected = await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris() as string[]);
      if (!selected.includes(ids.portal)) await portal.click();
    };
    /**
     * Opens Portal's right-click menu, reads the ids of its entries that act on annotations, and closes the menu.
     * Portal stays selected.
     */
    const menuOfAnnotations = async (): Promise<string[]> => {
      const box = (await portal.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
      await menu.locator('.entry[data-id="properties"]').waitFor({ state: 'visible' });
      const entries = await menu.locator('.entry').evaluateAll((all) => all.map((entry) => entry.getAttribute('data-id') ?? ''));
      // The menu starts to listen for Escape a moment after its entries appear, so press Escape until the menu has closed.
      await until(async () => {
        await page.keyboard.press('Escape');
        return (await menu.count()) === 0;
      }, 'the menu closed');
      return entries.filter((id) => /highlight|annotation|make-diagram/.test(id));
    };

    // While the module is on, the toolbar has the Annotations switch and Draw in, and the Shapes row has the
    // highlighter. The note is drawn and Portal is highlighted. Portal's pad and right-click menu offer Remove
    // highlight, and the Appearance tab shows the highlight.
    await switchButton.waitFor({ state: 'visible' });
    if ((await page.locator('canvas-toolbar .figures').count()) === 0) await page.locator('canvas-toolbar button[data-switch="figures"]').click();
    const highlighter = page.locator('canvas-toolbar .figures button[data-figure="Highlighter"]');
    expect([await note.count(), await fill(), await drawIn.count(), await highlighter.count()]).toEqual([1, '#fce8e6', 1, 1]);
    await selectPortal();
    await pad.locator('.context-pad-remove-highlight').waitFor({ state: 'visible' });
    expect(await menuOfAnnotations()).toEqual(['remove-highlight']);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    await panel.locator('.look-highlight input').waitFor({ state: 'visible' });

    // Settings › Modules lists the module, ticked. Untick it and apply.
    const dialog = await modulesTab(page);
    const box = dialog.locator('input[name="modules.annotations"]');
    expect(await box.isChecked()).toBe(true);
    expect(await dialog.innerText()).toContain('notes, shapes, lines and highlights drawn over a diagram to present it');
    await box.uncheck();
    await session.screenshot('settings-modules-annotations');
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });

    // While the module is off, the notice is shown, because this model has annotations. The diagram is drawn alone.
    // The toolbar, the Shapes row, the pad, the right-click menu and the Appearance tab offer nothing for annotations.
    // The model is unchanged, and the choice is saved.
    await said.first().waitFor({ state: 'visible' });
    await until(async () => (await note.count()) === 0, 'the note not drawn');
    expect(await fill()).not.toBe('#fce8e6');
    expect([await switchButton.count(), await drawIn.count(), await highlighter.count()]).toEqual([0, 0, 0]);
    expect(await page.locator('canvas-toolbar .figures button[data-figure="note"]').count()).toBe(1);
    await selectPortal();
    await pad.locator('.context-pad-connect').waitFor({ state: 'visible' });
    expect([await pad.locator('.context-pad-highlight').count(), await pad.locator('.context-pad-remove-highlight').count()]).toEqual([0, 0]);
    expect(await menuOfAnnotations()).toEqual([]);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    await until(async () => (await panel.locator('.look-scope').textContent())?.includes('every presentation') ?? false, 'Portal’s own look in the tab');
    expect(await panel.locator('.look-highlight').count()).toBe(0);
    expect(await inModel()).toEqual([1, [{ fillColor: '#fce8e6' }]]);
    expect(await kept()).toEqual({ annotations: false });
    await session.screenshot('workbench-annotations-module-off');

    // The exported SVG shows the diagram alone, and no message mentions annotations.
    const host = (await page.locator('.la-diagram-host').boundingBox())!;
    await page.mouse.click(host.x + host.width - 60, host.y + host.height - 60, { button: 'right' });
    await menu.waitFor({ state: 'visible' });
    const [download] = await Promise.all([page.waitForEvent('download'), menu.locator('.entry[data-id="export-svg"]').click()]);
    const svg = await readFile((await download.path())!, 'utf8');
    expect([svg.includes('Portal'), svg.includes('Ask about cost')]).toEqual([true, false]);
    expect(await page.locator('.la-toast-text', { hasText: 'Exported the view' }).count()).toBe(0);

    // After a reload the module is still off. A model opened then is drawn without its annotations, and the notice is shown.
    const saved = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel());
    const leave = (asked: Dialog) => void asked.accept();
    page.on('dialog', leave);
    await page.reload();
    await waitForAppReady(page);
    page.off('dialog', leave);
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    expect([await drawIn.count(), await said.count()]).toEqual([0, 0]);
    await page.evaluate((file) => (window as any).__LA_GRAM_UI__.openModelText(file.text, file.fileName), saved);
    await said.first().waitFor({ state: 'visible' });
    await portal.waitFor({ state: 'visible' });
    expect([await note.count(), await switchButton.count(), await drawIn.count()]).toEqual([0, 0, 0]);
    expect(await fill()).not.toBe('#fce8e6');

    // Switch the module on again. The annotations are drawn and offered as before.
    const again = await modulesTab(page);
    expect(await again.locator('input[name="modules.annotations"]').isChecked()).toBe(false);
    await again.locator('input[name="modules.annotations"]').check();
    await again.locator('.la-button.primary').click();
    await again.waitFor({ state: 'detached' });
    await note.waitFor({ state: 'visible' });
    await switchButton.waitFor({ state: 'visible' });
    expect([await fill(), await drawIn.count()]).toEqual(['#fce8e6', 1]);
    expect(await kept()).toEqual({ annotations: true });
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('annotations: switched off in Settings › Modules → diagrams drawn without annotations, no action offered, notice shown, choice kept after a reload; switched on → drawn again: ok');
  }, 90_000);

  it('with several overlays, the menu beside the Annotations switch shows and hides each and stays open; the first by name is drawn on top; the browser remembers what is hidden, and the canvas toolbar keeps to one row (Req 3.51)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await annotate(page);
    const switchButton = page.locator('canvas-toolbar button[data-switch="annotations"]');
    const toggle = page.locator('canvas-toolbar button[data-action="overlays-menu"]');
    const menu = page.locator('canvas-toolbar .overlays-menu');
    const item = (name: string) => menu.locator('button', { hasText: name });
    const ticks = () => menu.locator('button[data-overlay]').evaluateAll((all) => all.map((b) => [b.lastElementChild?.textContent, b.getAttribute('aria-checked')]));
    const note = page.locator(`.djs-shape[data-element-id="${ids.note}"]`);
    const fill = () => page.locator(`[data-element-iri="${ids.portal}"] .la-shape-body`).getAttribute('fill');
    await switchButton.waitFor({ state: 'visible' });
    expect(await toggle.count()).toBe(0);

    // A second overlay, with a note that covers the note of the first one, and another highlight of Portal.
    const second = await page.evaluate(({ portalNode }) => {
      const app = (window as any).__LA_GRAM_APP__;
      const views = app.components.viewManager;
      const v = app.session.activeViewIri;
      const overlay = 'https://example.org/model/overlay/a-workshop';
      const term = (value: string) => ({ termType: 'NamedNode', value });
      const graph = { termType: 'DefaultGraph', value: '' };
      app.components.store.addQuads([
        { termType: 'Quad', value: '', subject: term(overlay), predicate: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'), object: term('https://meta.linked.archi/core-vis#Overlay'), graph },
        {
          termType: 'Quad', value: '', subject: term(overlay), predicate: term('http://www.w3.org/2004/02/skos/core#prefLabel'),
          object: { termType: 'Literal', value: 'Team workshop', language: 'en', datatype: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString') }, graph,
        },
      ]);
      const made = views.addFigure(v, { kind: 'note', text: 'Who owns this?', bounds: { x: 250, y: 215, width: 160, height: 60 }, overlay });
      views.setOverlayAppearance(v, portalNode, overlay, { fillColor: '#e6f4ea' });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { note: made as string, overlay };
    }, ids);
    const teamNote = page.locator(`.djs-shape[data-element-id="${second.note}"]`);
    await toggle.waitFor({ state: 'visible' });
    /** Returns the text of the note that is painted at the middle of both notes. */
    const onTop = async () => {
      const box = (await note.boundingBox())!;
      return page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.djs-shape')?.getAttribute('data-element-id'), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    };
    expect([await onTop(), await fill()]).toEqual([ids.note, '#fce8e6']);

    // Each tick shows or hides its overlay at once, and the menu stays open.
    await toggle.click();
    expect(await ticks()).toEqual([['Board', 'true'], ['Team workshop', 'true']]);
    await session.screenshot('workbench-annotations-several');
    await item('Board').click();
    await note.waitFor({ state: 'detached' });
    expect([await ticks(), await teamNote.count(), await fill()]).toEqual([[['Board', 'false'], ['Team workshop', 'true']], 1, '#e6f4ea']);
    await item('Team workshop').click();
    await teamNote.waitFor({ state: 'detached' });
    expect([await switchButton.getAttribute('aria-pressed'), await menu.count()]).toEqual(['false', 1]);
    await item('Board').click();
    await note.waitFor({ state: 'visible' });
    expect([await ticks(), await fill()]).toEqual([[['Board', 'true'], ['Team workshop', 'false']], '#fce8e6']);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    const kept = () => page.evaluate(() => [localStorage.getItem('la-gram:canvas-annotations'), JSON.parse(localStorage.getItem('la-gram:canvas-annotations-hidden') ?? '[]')]);
    expect(await kept()).toEqual(['true', [second.overlay]]);

    // The ▾ takes room in the row, also in a narrow window. The menu opens inside the window.
    const size = page.viewportSize()!;
    for (const width of [1280, 768, 390]) {
      await resizeWindow(page, width, 900);
      await until(
        () =>
          page.evaluate(() => {
            const items = [...document.querySelector('canvas-toolbar')!.shadowRoot!.querySelector('.toolbar')!.children];
            return items.at(-1)!.getBoundingClientRect().top < items[0]!.getBoundingClientRect().bottom;
          }),
        `the canvas toolbar on one row at ${width} px`,
      );
      await toggle.click();
      const box = (await menu.boundingBox())!;
      expect([width, box.x >= 0, box.x + box.width <= width]).toEqual([width, true, true]);
      if (width === 390) await session.screenshot('workbench-annotations-several-narrow');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
    }
    await resizeWindow(page, size.width, size.height);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('annotations: several overlays → a tick for each in the menu beside the switch, which stays open; the first by name on top; one row at 1280, 768 and 390 px: ok');
  }, 90_000);

  it('New… in Draw in makes another overlay, which Rename or delete… renames and deletes in Model settings, by the keyboard as well; one Undo brings all of it back (Req 3.52)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await annotate(page);
    const drawIn = page.locator('canvas-toolbar select[data-action="draw-in"]');
    const chosen = () => drawIn.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent?.trim());
    const choices = () => drawIn.evaluate((s: HTMLSelectElement) => [...s.options].map((o) => o.textContent?.trim()));
    const dialog = page.locator('.la-dialog');
    const notes = () => page.locator('.djs-shape', { hasText: 'Ask about cost' }).count();
    const fill = () => page.locator(`[data-element-iri="${ids.portal}"] .la-shape-body`).getAttribute('fill');
    await page.locator('canvas-toolbar button[data-switch="annotations"]').waitFor({ state: 'visible' });

    // The name is typed at once, because its field has the focus. A name of the model's annotations is refused.
    await drawIn.selectOption({ label: 'New…' });
    await dialog.waitFor({ state: 'visible' });
    expect(await chosen()).toBe('Diagram');
    await page.keyboard.type('Board');
    await page.keyboard.press('Enter');
    await dialog.locator('.la-dialog-error', { hasText: 'The model has annotations named "Board" already.' }).waitFor({ state: 'visible' });
    await session.screenshot('workbench-annotations-new');
    await dialog.locator('input[name="name"]').fill('Team workshop');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'detached' });
    await until(async () => (await chosen()) === 'Team workshop', 'Draw in on the new overlay');
    expect(await choices()).toEqual(['Diagram', 'Board', 'Team workshop', 'New…']);

    // *Rename or delete…* opens *Model settings* with the cursor in the first name.
    await page.locator('canvas-toolbar button[data-action="overlays-menu"]').click();
    await page.locator('canvas-toolbar .overlays-menu button', { hasText: 'Rename or delete…' }).click();
    const rows = dialog.locator('overlays-editor .row');
    await rows.nth(1).waitFor({ state: 'visible' });
    const focused = () => page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.getAttribute('aria-label'));
    await until(async () => (await focused()) === 'Name of Board', 'the cursor in the first name');
    expect(await rows.locator('.holds').allInnerTexts()).toEqual(['1 annotation and 1 highlight in 1 diagram', 'nothing yet']);
    // Enter on × presses ×. It does not apply the dialog.
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('Delete Board');
    await page.keyboard.press('Enter');
    await rows.nth(0).locator('button', { hasText: 'Keep' }).waitFor({ state: 'visible' });
    await rows.nth(1).locator('input').fill('Workshop in March');
    await session.screenshot('workbench-annotations-model-settings');
    expect([await notes(), await fill()]).toEqual([1, '#fce8e6']);
    await dialog.locator('.la-dialog-footer button.primary').click();

    const question = page.locator('.la-dialog', { hasText: 'Delete "Board" with everything in it?' });
    await question.waitFor({ state: 'visible' });
    expect(await question.innerText()).toContain('Board: 1 annotation and 1 highlight in 1 diagram');
    await session.screenshot('workbench-annotations-delete');
    await question.locator('button', { hasText: 'Delete' }).click();
    await until(async () => (await notes()) === 0, 'the note gone');
    expect(await choices()).toEqual(['Diagram', 'Workshop in March', 'New…']);
    expect([await chosen(), (await fill()) === '#fce8e6']).toEqual(['Workshop in March', false]);
    expect(await page.locator(`[data-element-iri="${ids.portal}"]`).count()).toBeGreaterThan(0);

    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await notes()) === 1, 'the note back');
    expect([await choices(), await fill()]).toEqual([['Diagram', 'Board', 'Team workshop', 'New…'], '#fce8e6']);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('annotations: New… → another overlay; Rename or delete… → renamed and deleted in Model settings, by the keyboard as well, one Undo: ok');
  }, 90_000);

  it('Move to ‹name› takes a note to a hidden overlay, which is shown, or opens a list of four; the list beside Highlight in changes the highlight of the overlay chosen; Remove highlight names the one it removes (Req 3.53)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await annotate(page);
    const note = page.locator(`.djs-shape[data-element-id="${ids.note}"]`);
    const portal = page.locator(`[data-element-iri="${ids.portal}"]`);
    const fill = () => portal.locator('.la-shape-body').getAttribute('fill');
    const menu = page.locator('.djs-popup.la-context-menu');
    const drawIn = page.locator('canvas-toolbar select[data-action="draw-in"]');
    const chosen = () => drawIn.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent?.trim());
    const overlayOfNote = () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        const overlay = app.components.viewManager.getNode(app.session.activeViewIri, iri)?.overlay;
        return (window as any).__LA_GRAM_UI__.canvasToolbar.overlays.find((o: { iri: string }) => o.iri === overlay)?.name as string | undefined;
      }, ids.note);
    const newOverlay = async (name: string) => {
      await drawIn.selectOption({ label: 'New…' });
      const dialog = page.locator('.la-dialog');
      await dialog.locator('input[name="name"]').fill(name);
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'detached' });
      await until(async () => (await chosen()) === name, `Draw in on ${name}`);
    };
    /** Clears or gives the tick of an overlay in the menu beside the switch. */
    const tick = async (name: string) => {
      await page.locator('canvas-toolbar button[data-action="overlays-menu"]').click();
      await page.locator('canvas-toolbar .overlays-menu button', { hasText: name }).click();
      await page.keyboard.press('Escape');
    };
    /** Right-clicks the middle of a shape, and returns the labels of the menu's entries that match. */
    const rightClick = async (shape: typeof note, wanted: RegExp) => {
      const at = (await shape.boundingBox())!;
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2, { button: 'right' });
      await menu.waitFor({ state: 'visible' });
      return (await menu.locator('.entry').allInnerTexts()).map((label) => label.trim()).filter((label) => wanted.test(label));
    };

    await newOverlay('Team workshop');
    // Portal is highlighted by Board. With *Team workshop* chosen in *Draw in*, it can have a second highlight.
    expect(await rightClick(portal, /ighlight/)).toEqual(['Highlight in Team workshop', 'Remove highlight in Board']);
    await menu.locator('.entry', { hasText: 'Highlight in Team workshop' }).click();
    const list = page.locator('property-panel .look-overlay');
    await page.locator('property-panel .vtab[data-tab="appearance"]').click();
    await list.waitFor({ state: 'visible' });
    const inTab = () => list.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent?.trim());
    const box = page.locator('property-panel .look-highlight input');
    expect([await inTab(), await box.isChecked()]).toEqual(['Team workshop', true]);
    await session.screenshot('workbench-annotations-highlight-list');
    await list.selectOption({ label: 'Board' });
    expect(await box.isChecked()).toBe(true);
    await box.uncheck();
    expect([await inTab(), await box.isChecked()]).toEqual(['Board', false]);
    expect(await rightClick(portal, /ighlight/)).toEqual(['Remove highlight in Team workshop']);
    await menu.locator('.entry', { hasText: 'Remove highlight in Team workshop' }).click();
    await until(async () => (await fill()) !== '#fce8e6', 'Portal without a highlight');

    // The note is moved to an overlay that is hidden, which is shown again.
    await tick('Team workshop');
    expect(await chosen()).toBe('Diagram');
    expect(await rightClick(note, /Move to|Make part/)).toEqual(['Move to Team workshop', 'Make part of the diagram']);
    await session.screenshot('workbench-annotations-move');
    await menu.locator('.entry', { hasText: 'Move to Team workshop' }).click();
    await until(async () => (await overlayOfNote()) === 'Team workshop', 'the note in the other overlay');
    await note.waitFor({ state: 'visible' });

    // With four other overlays, one entry opens the list, where the menu was.
    for (const name of ['Sprint 2', 'Sprint 10', 'Zoning']) await newOverlay(name);
    expect(await rightClick(note, /Move to/)).toEqual(['Move to…']);
    await menu.locator('.entry', { hasText: 'Move to…' }).click();
    const moves = page.locator('.djs-popup.la-move-annotation-menu');
    await moves.waitFor({ state: 'visible' });
    expect((await moves.locator('.entry').allInnerTexts()).map((label) => label.trim())).toEqual(['Move to Board', 'Move to Sprint 2', 'Move to Sprint 10', 'Move to Zoning']);
    await session.screenshot('workbench-annotations-move-list');
    await moves.locator('.entry', { hasText: 'Move to Sprint 10' }).click();
    await until(async () => (await overlayOfNote()) === 'Sprint 10', 'the note in the overlay from the list');
    await moves.waitFor({ state: 'detached' });
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await overlayOfNote()) === 'Team workshop', 'the note back');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('annotations: Move to ‹name› → a note in another overlay, shown again; Move to… → a list of four; Highlight in → a list of the overlays in the Appearance tab; Remove highlight names its overlay: ok');
  }, 90_000);

  it('with ?annotations=off or the saved choice off, a model opened with the page is never drawn with its annotations; a deployment can switch the Annotations module off for its users; where a deployment makes the module unavailable, no notice mentions annotations (Req 3.50)', async () => {
    const annotating = (page: Page) => page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.annotatingOn() as boolean);
    const drawInOf = (page: Page) => page.locator('canvas-toolbar select[data-action="draw-in"]');
    const saidOn = (page: Page) => page.locator('.la-toast-text', { hasText: ANNOTATIONS_OFF });

    // With ?annotations=off the module is off from the start of the visit, and Settings shows it unticked.
    const { page } = await openPage('?annotations=off');
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    expect([await annotating(page), await drawInOf(page).count()]).toEqual([false, 0]);
    const dialog = await modulesTab(page);
    expect(await dialog.locator('input[name="modules.annotations"]').isChecked()).toBe(false);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });

    // A model opened together with the page (`?model=`) must never be drawn with its annotations, not even for a
    // moment. To have such a model, annotate the model of this page, which shows the notice, and save it.
    const kept = await annotate(page);
    await saidOn(page).first().waitFor({ state: 'visible' });
    // la-gram saves in TriG, so the address of the saved model ends in `.trig`.
    const file = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel() as { text: string });
    /**
     * Opens a new page that opens the saved model together with the page (`?model=`). An observer that is installed
     * before la-gram starts records whether the note is ever drawn on that page, and whether the notice is shown. The
     * test reads the notice from the observer, because la-gram removes a notice after a few seconds, which can be
     * before the test looks for it. `query` holds the parameters that come before `model` in the address, each
     * followed by `&`, and is empty when there are none. `saved` is the choice of modules that the browser has saved,
     * and `config` is the deployment's `la-gram.config.json`. Returns once la-gram has started and has drawn the
     * model's element.
     */
    const openWithModel = async (query: string, { saved, config }: { saved?: string; config?: string } = {}) => {
      const session = await openSession();
      sessions.push(session);
      const { page: opened } = session;
      await opened.route('**/annotated.trig', (route) => route.fulfill({ status: 200, contentType: 'application/trig', body: file.text }));
      if (config !== undefined) {
        await opened.route('**/la-gram.config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: config }));
      }
      if (saved !== undefined) await opened.addInitScript((choice) => localStorage.setItem('la-gram:modules', choice), saved);
      await opened.addInitScript(
        ({ note, notice }) => {
          const drawn = `[data-element-id="${note}"]`;
          const seen = window as unknown as { __noteDrawn: boolean; __noticeShown: boolean };
          seen.__noteDrawn = false;
          seen.__noticeShown = false;
          new MutationObserver((records) => {
            for (const record of records) {
              if (record.type === 'attributes' && (record.target as Element).matches(drawn)) seen.__noteDrawn = true;
              record.addedNodes.forEach((added) => {
                if (!(added instanceof Element)) return;
                if (added.matches(drawn) || added.querySelector(drawn)) seen.__noteDrawn = true;
                if (added.matches('.la-toast') && added.textContent?.includes(notice)) seen.__noticeShown = true;
              });
            }
          }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-element-id'] });
        },
        { note: kept.note, notice: ANNOTATIONS_OFF },
      );
      /** Returns what the observer has recorded on the page so far. */
      const seen = () =>
        opened.evaluate(() => {
          const recorded = window as unknown as { __noteDrawn: boolean; __noticeShown: boolean };
          return { noteDrawn: recorded.__noteDrawn, noticeShown: recorded.__noticeShown };
        });
      await opened.goto(`${server.baseUrl}/index.html?${query}model=${encodeURIComponent(`${server.baseUrl}/annotated.trig`)}`, { waitUntil: 'load' });
      await waitForAppReady(opened);
      await opened.locator(`.djs-shape[data-element-id="${kept.portal}"]`).waitFor({ state: 'visible' });
      return { page: opened, seen };
    };
    const atOnce = await openWithModel('annotations=off&');
    await until(async () => (await atOnce.seen()).noticeShown, 'the notice for the model opened with the page');
    expect((await atOnce.seen()).noteDrawn).toBe(false);
    expect(await drawInOf(atOnce.page).count()).toBe(0);
    // Switching the module on draws the note, and the observer records it. This shows that the observer would have
    // recorded a note that was drawn at the start.
    await atOnce.page.evaluate(() => (window as any).__LA_GRAM_MODULES__.set('annotations', true));
    await until(async () => (await atOnce.seen()).noteDrawn, 'the note drawn when the module is switched on');

    // The same holds when the address has no `?annotations=off` and the choice that the browser has saved from an
    // earlier visit has the module off.
    const bySavedChoice = await openWithModel('', { saved: JSON.stringify({ annotations: false }) });
    await until(async () => (await bySavedChoice.seen()).noticeShown, 'the notice for the model opened while the saved choice has the module off');
    expect([(await bySavedChoice.seen()).noteDrawn, await annotating(bySavedChoice.page), await drawInOf(bySavedChoice.page).count()]).toEqual([false, false, 0]);

    // A deployment that sets the module to `off`: the module is off once the configuration is read, and the notice is
    // shown for a model with annotations. A user can switch the module on, and that choice is saved.
    const { page: off } = await openConfigured(JSON.stringify({ modules: { annotations: 'off' } }));
    await off.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await until(async () => !(await annotating(off)), 'annotations off by the deployment');
    expect(await drawInOf(off).count()).toBe(0);
    const made = await annotate(off);
    await saidOn(off).first().waitFor({ state: 'visible' });
    expect(await off.locator(`.djs-shape[data-element-id="${made.note}"]`).count()).toBe(0);
    const offDialog = await modulesTab(off);
    const box = offDialog.locator('input[name="modules.annotations"]');
    expect(await box.isChecked()).toBe(false);
    await box.check();
    await offDialog.locator('.la-button.primary').click();
    await offDialog.waitFor({ state: 'detached' });
    await off.locator(`.djs-shape[data-element-id="${made.note}"]`).waitFor({ state: 'visible' });
    expect(await drawInOf(off).count()).toBe(1);
    expect(await off.evaluate(() => JSON.parse(localStorage.getItem('la-gram:modules') ?? '{}'))).toEqual({ annotations: true });

    // A deployment that makes the module `unavailable`: Settings has no switch for it, the toolbar offers nothing for
    // annotations, and no notice mentions the model's annotations, which are not drawn.
    const { page: none } = await openConfigured(JSON.stringify({ modules: { annotations: 'unavailable' } }));
    await none.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await until(async () => !(await annotating(none)), 'annotations unavailable by the deployment');
    const unseen = await annotate(none);
    await none.locator(`.djs-shape[data-element-id="${unseen.portal}"]`).waitFor({ state: 'visible' });
    await none.waitForTimeout(500);
    expect([await none.locator(`.djs-shape[data-element-id="${unseen.note}"]`).count(), await saidOn(none).count(), await drawInOf(none).count()]).toEqual([0, 0, 0]);
    expect(await none.locator('canvas-toolbar button[data-switch="annotations"]').count()).toBe(0);
    const noneDialog = await modulesTab(none);
    expect(await noneDialog.locator('input[name="modules.annotations"]').count()).toBe(0);
    expect(await noneDialog.locator('input[name="modules.validation"]').count()).toBe(1);
    await none.keyboard.press('Escape');
    await noneDialog.waitFor({ state: 'detached' });
    // The same deployment shows no notice for a model with annotations that opens together with the page. la-gram
    // reads the deployment's configuration after it has opened that model, and switches the module off then.
    const noneWithModel = await openWithModel('', { config: JSON.stringify({ modules: { annotations: 'unavailable' } }) });
    expect([await annotating(noneWithModel.page), await noneWithModel.page.locator(`.djs-shape[data-element-id="${kept.note}"]`).count()]).toEqual([false, 0]);
    await noneWithModel.page.waitForTimeout(500);
    expect((await noneWithModel.seen()).noticeShown).toBe(false);
    findings.push('annotations: ?annotations=off or the saved choice off → never drawn at the start; deployment off → notice shown, a user can switch it on; deployment unavailable → no switch, no notice: ok');
  }, 90_000);

  it('a hidden line of an overlay, copied with its two ends and pasted in another window that has the Annotations module off, is not drawn there; it stays an annotation, and is drawn when annotations are shown (Req 3.50)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await annotate(page);
    // Add a note to the diagram, and a line from the note to Portal that is an annotation.
    const note = await page.evaluate(({ portalNode, overlay }) => {
      const app = (window as any).__LA_GRAM_APP__;
      const [views, v] = [app.components.viewManager, app.session.activeViewIri];
      const added = views.addFigure(v, { kind: 'note', text: 'Settled in 2026', bounds: { x: 100, y: 320, width: 140, height: 50 } });
      views.addConnector(v, { sourceNodeIri: added, targetNodeIri: portalNode }, undefined, undefined, overlay);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return added as string;
    }, ids);
    const shape = (on: Page, iri: string) => on.locator(`.djs-shape[data-element-id="${iri}"]`);
    const linesDrawn = (on: Page) => on.locator('.djs-container .djs-connection').count();
    const annotationsSwitch = (on: Page) => on.locator('canvas-toolbar button[data-switch="annotations"]');
    await until(async () => (await linesDrawn(page)) === 1, 'the line drawn');

    // Hide the annotations with the switch on the toolbar. Then select the note and Portal, and copy them.
    await annotationsSwitch(page).click();
    await until(async () => (await linesDrawn(page)) === 0, 'the line hidden');
    await shape(page, note).click();
    await shape(page, ids.portal).click({ modifiers: ['Shift'] });
    await page.keyboard.press('ControlOrMeta+c');

    // Open the same model in another window of the same browser, with the module off. The copy reaches that window
    // through the system clipboard.
    const file = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel() as { text: string; fileName: string });
    const other = await session.context.newPage();
    const errors: string[] = [];
    other.on('pageerror', (error) => errors.push(error.message));
    await other.goto(`${server.baseUrl}/index.html?annotations=off`, { waitUntil: 'load' });
    await waitForAppReady(other);
    await other.evaluate((saved) => (window as any).__LA_GRAM_UI__.openModelText(saved.text, saved.fileName), file);
    await shape(other, note).waitFor({ state: 'visible' });
    /** Returns the number of nodes that the diagram has without its annotations, and the overlay of each line. */
    const inModel = () =>
      other.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        const [views, v] = [app.components.viewManager, app.session.activeViewIri];
        return { nodes: views.getNodes(v).filter((n: any) => !n.overlay).length, lines: views.getLinks(v).map((l: any) => l.overlay ?? 'diagram') };
      });
    expect(await inModel()).toEqual({ nodes: 3, lines: [ids.overlay] });

    const host = (await other.locator('.la-diagram-host').boundingBox())!;
    await other.mouse.move(host.x + 500, host.y + 450);
    await other.keyboard.press('ControlOrMeta+v');
    await until(async () => (await other.locator(SHAPE).count()) === 5, 'the copies of the note and Portal drawn');
    expect([await inModel(), await linesDrawn(other)]).toEqual([{ nodes: 5, lines: [ids.overlay, ids.overlay] }, 0]);

    // Switch the module on, and press the *Annotations* switch, which this browser remembers as off. The line between the
    // copies is drawn now, and so is the line between the originals.
    await other.evaluate(() => (window as any).__LA_GRAM_MODULES__.set('annotations', true));
    await annotationsSwitch(other).click();
    await until(async () => (await linesDrawn(other)) === 2, 'both lines drawn');
    expect([...session.diagnostics.pageErrors, ...errors]).toEqual([]);
    findings.push('annotations: a hidden line copied with its two ends, pasted in another window with the module off → not drawn, still an annotation; annotations shown → drawn: ok');
  }, 90_000);

  /**
   * Opens la-gram on a new page and holds back the code of Git storage, which la-gram loads when it starts that
   * module. la-gram starts its modules one after another, and Annotations is the last, so la-gram has not started
   * Annotations while it waits for that code. Returns once la-gram waits, with the function that lets it go on.
   * `config` is the deployment's `la-gram.config.json`, if the deployment has one. `query` is the address's query.
   */
  const openHeld = async ({ config, query = '' }: { config?: string; query?: string } = {}) => {
    const session = await openSession();
    sessions.push(session);
    const { page } = session;
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    await page.route('**/git.*.js', async (route) => {
      asked = true;
      await held;
      await route.continue();
    });
    if (config !== undefined) {
      await page.route('**/la-gram.config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: config }));
    }
    // Do not wait for the page's load event, which the code that is held back could delay.
    await page.goto(`${server.baseUrl}/index.html${query}`, { waitUntil: 'commit' });
    await until(async () => asked, 'la-gram asking for the code of Git storage', 30_000);
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__ === undefined)).toBe(true);
    return { session, page, release };
  };

  it('while la-gram is still starting its modules, a deployment that has Annotations off is already obeyed; Annotations switched off in Settings meanwhile is off once la-gram has started (Req 3.50)', async () => {
    const annotating = (page: Page) => page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.annotatingOn() as boolean);
    /** Returns how many canvas toolbars the page has, and how many of them offer *Draw in*. */
    const toolbarOf = async (page: Page) => ({
      toolbars: await page.locator('canvas-toolbar .toolbar').count(),
      drawIn: await page.locator('canvas-toolbar select[data-action="draw-in"]').count(),
    });
    // A deployment that has the module off. la-gram obeys it before it starts the modules, so the toolbar offers no
    // *Draw in* while la-gram still waits for the code of Git storage.
    const off = await openHeld({ config: JSON.stringify({ modules: { annotations: 'off' } }) });
    await until(async () => (await toolbarOf(off.page)).drawIn === 0, 'Draw in not offered while the modules are starting');
    expect(await toolbarOf(off.page)).toEqual({ toolbars: 1, drawIn: 0 });
    off.release();
    await waitForAppReady(off.page);
    expect([await annotating(off.page), await toolbarOf(off.page)]).toEqual([false, { toolbars: 1, drawIn: 0 }]);
    expect(off.session.diagnostics.pageErrors).toEqual([]);

    // Without such a deployment the module is on, and the toolbar offers *Draw in* while la-gram waits. This also
    // shows that the toolbar of the page above was drawn by then.
    const { session, page, release } = await openHeld();
    await until(async () => (await toolbarOf(page)).drawIn === 1, 'Draw in offered while the modules are starting');
    // Settings lists the modules already. Untick Annotations and apply.
    const dialog = await modulesTab(page);
    const box = dialog.locator('input[name="modules.annotations"]');
    expect(await box.isChecked()).toBe(true);
    await box.uncheck();
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });

    // Once la-gram has started, the module is off for the interface as well as in Settings.
    release();
    await waitForAppReady(page);
    expect([await annotating(page), await toolbarOf(page)]).toEqual([false, { toolbars: 1, drawIn: 0 }]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('la-gram:modules') ?? '{}'))).toEqual({ annotations: false });
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('annotations: deployment off → obeyed while the modules are starting; switched off in Settings meanwhile → off once la-gram has started: ok');
  }, 90_000);

  it('Git storage switched off in Settings while its code is still loading does not start: the File menu has nothing of it, and the link in the address is not opened; switched on after that, it starts (Req 18.1)', async () => {
    const { session, page, release } = await openHeld({ query: `?git=${encodeURIComponent('https://github.com/acme/arch/blob/main/models/shop.ttl')}` });
    let requests = 0;
    await page.route('https://api.github.com/**', async (route) => {
      requests += 1;
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' });
    });
    const switchGit = async (on: boolean) => {
      const dialog = await modulesTab(page);
      const box = dialog.locator('input[name="modules.git"]');
      expect(await box.isChecked()).toBe(!on);
      await box.setChecked(on);
      await dialog.locator('.la-button.primary').click();
      // Wait for the Settings dialog alone: Git storage, once it starts, can open its own dialog right after it.
      await box.waitFor({ state: 'detached' });
    };
    /** Opens the File menu, returns whether it has the entries of Git storage, and closes it. */
    const gitInFileMenu = async () => {
      await page.locator('app-toolbar button[data-menu="file"]').click();
      await page.locator('app-toolbar button[data-command="settings"]').waitFor({ state: 'visible' });
      const entries = await page.locator('app-toolbar button[data-submenu="module-git"]').count();
      await page.keyboard.press('Escape');
      return entries > 0;
    };

    await switchGit(false);
    release();
    // If Git storage started, it would open the link and ask for a token, and la-gram would wait for the answer.
    const dialogs = () => page.locator('.la-dialog').count();
    await until(async () => (await page.evaluate(() => Boolean((window as any).__LA_GRAM_APP__))) || (await dialogs()) > 0, 'la-gram having started its modules', 30_000);
    expect([await dialogs(), requests]).toEqual([0, 0]);
    await waitForAppReady(page);
    expect([await gitInFileMenu(), await dialogs(), requests]).toEqual([false, 0, 0]);

    // Switched on now, it starts, and opens the link in the address as it does at every first start.
    await switchGit(true);
    await until(async () => requests > 0 || (await dialogs()) > 0, 'the link in the address being opened', 30_000);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('Git storage: switched off in Settings while its code is loading → not started, nothing asked of the host; switched on after → started: ok');
  }, 90_000);

  it('a model past the limit opens unvalidated, the tab saying why; Validate anyway; Limit… opens the setting (Req 6.17)', async () => {
    const { page, session } = await openPage();
    await openTab(page, 'validation');
    const summary = page.locator('validation-panel .summary');
    await until(async () => /1 warning/.test(await summary.innerText()), 'the viewpoint warning');
    // The default limit, as Settings offers it.
    await page.locator('app-toolbar button[data-menu="file"]').click();
    await page.locator('app-toolbar button[data-command="settings"]').click();
    let dialog = page.locator('.la-dialog');
    await dialog.locator('.la-form-tab', { hasText: 'Validation' }).click();
    expect(await dialog.locator('select[name="validation.limit"]').inputValue()).toBe('200000');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });

    // A limit the test can pass with a small model.
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setValidationLimit(50));
    const M = 'https://example.org/limit/';
    const actors = Array.from({ length: 30 }, (_, i) => `<${M}a${i}> a am4:BusinessActor ; skos:prefLabel "Actor ${i}"@en ; arch:inModel <${M}model> .`);
    const text = `@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4: <https://meta.linked.archi/archimate4/onto#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<${M}model> a arch:Model ; skos:prefLabel "Limit"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
${actors.join('\n')}
`;
    const open = () => page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'limit.ttl'), text);
    const held = /Not validated: the model has [\d,]+ triples, more than the 50 la-gram validates by itself/;
    await open();
    await until(async () => held.test(await summary.innerText()), 'held for its size');
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.validation)).toBeNull();
    await session.screenshot('validation-held');

    // Validate anyway: its findings — each actor relates to nothing — come.
    await page.locator('validation-panel button.validate-anyway').click();
    await page.locator('validation-panel select.scope').selectOption('model');
    await until(async () => /info/.test(await summary.innerText()), 'the findings, validated anyway');
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.validationHeld)).toBeNull();

    // Opened again, it is held again: validating anyway was for the model open then. Limit… opens Settings at the
    // limit.
    await open();
    await until(async () => held.test(await summary.innerText()), 'held again');
    await page.locator('validation-panel button.validation-limit').click();
    dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    expect((await dialog.locator('.la-form-tab[aria-selected="true"]').innerText()).trim()).toBe('Validation');
    const limit = dialog.locator('select[name="validation.limit"]');
    await until(async () => limit.evaluate((select) => select === document.activeElement), 'the limit focused');
    // Any size, applied: validated by itself again, and kept.
    await limit.selectOption('any');
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
    await until(async () => !/Not validated/.test(await summary.innerText()), 'validated, any size');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('la-gram:settings') ?? '{}').validation)).toEqual({ limit: 'any' });
    findings.push('validation limit: held past it, said in the tab; Validate anyway; Limit… → Settings at the limit; any size kept: ok');
  });
});

describe('figures from the toolbar: groups, notes, shapes', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  /** The open view's figures, through the app's API. */
  const figures = async () =>
    page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return app.components.viewManager
        .getNodes(app.session.activeViewIri)
        .filter((n: any) => n.figure)
        .map((n: any) => ({ iri: n.elementIri, kind: n.figure.kind, text: n.figure.text, parent: n.parentElementIri }));
    }) as Promise<Array<{ iri: string; kind: string; text?: string; parent?: string }>>;

  /** Press a figure's button in the toolbar's second row and drag it onto the canvas. */
  const dropFigure = async (figure: string, dx: number, dy: number) => {
    const button = await page.locator(`canvas-toolbar .figures button[data-figure="${figure}"]`).boundingBox();
    const host = await page.locator('.la-diagram-host').boundingBox();
    await page.mouse.move(button!.x + button!.width / 2, button!.y + button!.height / 2);
    await page.mouse.down();
    await page.mouse.move(host!.x + dx - 40, host!.y + dy, { steps: 8 });
    await page.mouse.move(host!.x + dx, host!.y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
  };

  it('the Shapes switch opens a row of figures, remembered; a note is dragged on, drawn and kept in the view', async () => {
    expect(await page.locator('canvas-toolbar .figures').count()).toBe(0);
    await page.locator('canvas-toolbar button[data-switch="figures"]').click();
    const buttons = await page.locator('canvas-toolbar .figures button').evaluateAll((all) => all.map((b) => b.getAttribute('data-figure')));
    expect(buttons).toEqual(['group', 'note', 'Highlighter', 'Picture', 'Rectangle', 'RoundedRectangle', 'Ellipse', 'Circle', 'Diamond', 'Hexagon', 'Octagon', 'Parallelogram']);
    expect(await page.evaluate(() => localStorage.getItem('la-gram:canvas-figures'))).toBe('true');

    await dropFigure('note', 600, 120);
    const [note] = await figures();
    expect(note).toMatchObject({ kind: 'note' });
    expect(await page.locator(`.djs-shape[data-element-id="${note!.iri}"] [data-figure="note"]`).count()).toBe(1);
  });

  it('a note is renamed on the canvas: its text is written and drawn; selected, the panels show it without errors', async () => {
    const [note] = await figures();
    const shape = page.locator(`.djs-shape[data-element-id="${note!.iri}"]`);
    await shape.dblclick();
    const editor = page.locator('.djs-direct-editing-content');
    await editor.waitFor({ state: 'visible' });
    await page.keyboard.type('Ask the CFO');
    await page.locator('.la-diagram-host').click({ position: { x: 20, y: 400 } });
    await until(async () => (await figures())[0]?.text === 'Ask the CFO', 'the note’s text written');
    expect(await shape.locator('[data-figure="note"]').textContent()).toBe('Ask the CFO');

    await shape.click();
    await page.waitForTimeout(200);
    // Selected, the panel shows its text, and its look in an Appearance tab — no definition, no type.
    const panel = page.locator('property-panel');
    await expect(panel.locator('.panel-header').textContent()).resolves.toContain('Note');
    expect(await panel.getByText('Definition').count()).toBe(0);
    expect((await panel.locator('.vtab .vtab-name').allInnerTexts()).map((t) => t.trim())).toEqual(['Note information', 'Appearance', 'Image']);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    expect(await panel.locator('.appearance-field').count()).toBe(11);
    await panel.locator('.appearance-field[data-field="fillColor"] input[type="color"]').evaluate((input: HTMLInputElement) => {
      input.value = '#ffd6e0';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await until(
      async () => (await shape.locator('.la-shape-body').getAttribute('fill')) === '#ffd6e0',
      'the note drawn in its new colour',
    );
    await session.screenshot('workbench-appearance');
    expect((await figures())[0]).toMatchObject({ kind: 'note' });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('a group holds an element dropped into it, and an ellipse is drawn as one', async () => {
    await dropFigure('group', 300, 300);
    const group = (await figures()).find((f) => f.kind === 'group')!;
    await dropActor(page, 300, 320);
    const m = await model(page);
    const actor = m.actors[m.actors.length - 1]!;
    const parent = await page.evaluate(
      (iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getNode(app.session.activeViewIri, iri)?.parentElementIri;
      },
      actor,
    );
    expect(parent).toBe(group.iri);

    await dropFigure('Ellipse', 800, 400);
    const ellipse = (await figures()).find((f) => f.kind === 'shape')!;
    expect(await page.locator(`.djs-shape[data-element-id="${ellipse.iri}"] [data-figure="shape"] ellipse`).count()).toBe(1);
    expect(session.diagnostics.pageErrors).toEqual([]);
    expect(session.diagnostics.unexpectedConsoleErrors).toEqual([]);
  });

  it('a line drawn from the note to an element with the pad stands for no relationship; selected, the panel says what it joins', async () => {
    const note = (await figures()).find((f) => f.kind === 'note')!;
    const m = await model(page);
    const actor = m.actors[m.actors.length - 1]!;
    const relationshipsOf = () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.relationshipManager.getRelationshipsOf(iri).length as number;
      }, actor);
    const before = await relationshipsOf();

    const noteShape = page.locator(`.djs-shape[data-element-id="${note.iri}"]`);
    await noteShape.click({ position: { x: 20, y: 60 } });
    const connect = page.locator('.djs-context-pad .context-pad-connect');
    await connect.waitFor({ state: 'visible' });
    // Clicked, the pad's connect follows the pointer to the click on the target.
    await connect.click();
    const to = await page.locator(`.djs-shape[data-element-id="${actor}"]`).boundingBox();
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 12 });
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(450);

    const connectors = () =>
      page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager
          .getLinks(app.session.activeViewIri)
          .filter((l: any) => l.connector)
          .map((l: any) => ({ iri: l.linkIri, from: l.sourceElementIri, to: l.targetElementIri }));
      }) as Promise<Array<{ iri: string; from: string; to: string }>>;
    await until(async () => (await connectors()).length === 1, 'the note’s line written in the view');
    const [line] = await connectors();
    expect(line).toMatchObject({ from: note.iri, to: actor });
    expect(await relationshipsOf()).toBe(before);
    expect(await page.locator(`.djs-connection[data-element-id="${line!.iri}"] .la-connector`).count()).toBe(1);

    await page.evaluate((iri) => {
      (window as any).__LA_GRAM_UI__.diagramCanvas.reveal(iri);
    }, line!.iri);
    await page.waitForTimeout(200);
    const panel = page.locator('property-panel');
    await until(async () => ((await panel.locator('.panel-header').textContent()) ?? '').includes('Line'), 'the panel showing the line');
    // Its look the Appearance tab's — open, as the note's was: the tab is kept from one selection to the next.
    expect((await panel.locator('.vtab .vtab-name').allInnerTexts()).map((t) => t.trim())).toEqual(['Line information', 'Appearance']);
    expect(await panel.locator('.appearance-field').evaluateAll((fields) => fields.map((f) => f.getAttribute('data-field')))).toEqual([
      'lineColor',
      'lineWidth',
      'lineOpacity',
      'lineStyle',
      'sourceDecor',
      'targetDecor',
      'labelAnchor',
      'font',
      'fontColor',
    ]);
    // Dotted, a filled arrow at its end: drawn so.
    const drawnLine = page.locator(`.djs-connection[data-element-id="${line!.iri}"] .la-connector`);
    expect(await drawnLine.getAttribute('data-line-style')).toBe('DashedLine');
    const pick = (field: string, value: string) =>
      panel.locator(`.appearance-field[data-field="${field}"] select`).evaluate((select: HTMLSelectElement, v) => {
        select.value = v;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    await pick('lineStyle', 'DottedLine');
    await until(async () => (await drawnLine.getAttribute('data-line-style')) === 'DottedLine', 'the line dotted');
    await pick('targetDecor', 'ClosedArrowhead');
    await until(async () => ((await drawnLine.getAttribute('marker-end')) ?? '').includes('ClosedArrowhead'), 'an arrowhead at its end');
    expect(await drawnLine.getAttribute('marker-start')).toBeNull();
    await panel.locator('.vtab[data-tab="info"]').click();
    expect(await panel.locator('.line-note').textContent()).toContain('Ask the CFO');

    // What it says, typed on it: its skos:prefLabel, drawn at its middle, shown as its Text.
    const mid = await page.evaluate((iri) => {
      const d = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram();
      const drawn = d.get('elementRegistry').get(iri);
      const canvas = d.get('canvas');
      const vb = canvas.viewbox();
      const svg = canvas._svg.getBoundingClientRect();
      const [p, q] = [drawn.waypoints[0], drawn.waypoints[drawn.waypoints.length - 1]];
      return { x: svg.x + ((p.x + q.x) / 2 - vb.x) * vb.scale, y: svg.y + ((p.y + q.y) / 2 - vb.y) * vb.scale };
    }, line!.iri);
    const editor = page.locator('.djs-direct-editing-content');
    await page.mouse.dblclick(mid.x, mid.y);
    await editor.waitFor({ state: 'visible' });
    expect(await editor.innerText()).toBe('');
    await page.keyboard.type('asks first');
    await page.keyboard.press('Enter');
    await editor.waitFor({ state: 'hidden' });
    const said = () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getLinks(app.session.activeViewIri).find((l: any) => l.linkIri === iri)?.text;
      }, line!.iri);
    await until(async () => (await said()) === 'asks first', 'the line’s text in the view');
    const drawnText = page.locator(`.djs-connection[data-element-id="${line!.iri}"] .la-connection-label tspan`);
    await until(async () => (await drawnText.allTextContents()).join(' ') === 'asks first', 'the text on the line');
    await page.evaluate((iri) => {
      (window as any).__LA_GRAM_UI__.diagramCanvas.reveal(iri);
    }, line!.iri);
    const textField = panel.locator('.property-list .property-row .property-value');
    await until(async () => (await textField.count()) === 1 && (await textField.inputValue()) === 'asks first', 'the line’s Text field');
    expect(await panel.locator('.property-list').textContent()).toContain('Text');
    await session.screenshot('workbench-figures');
    expect(session.diagnostics.pageErrors).toEqual([]);
    expect(session.diagnostics.unexpectedConsoleErrors).toEqual([]);
  });
});

describe('an element placed twice in one view', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  /** Drag a model tree row onto the canvas at an offset. */
  const dragFromTree = async (iri: string, dx: number, dy: number) => {
    const row = await page.locator(`model-explorer .row[data-iri="${iri}"]`).boundingBox();
    const host = await page.locator('.la-diagram-host').boundingBox();
    await page.mouse.move(row!.x + 40, row!.y + row!.height / 2);
    await page.mouse.down();
    await page.mouse.move(row!.x + 60, row!.y + row!.height / 2, { steps: 4 });
    await page.mouse.move(host!.x + dx, host!.y + dy, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(450);
  };

  it('dragged from the tree again, it is placed again; selected in the tree, both placements are', async () => {
    await dropActor(page, 200, 150);
    const [actor] = (await model(page)).actors;
    await dragFromTree(actor!, 500, 350);
    await until(async () => ((await model(page)).nodesIn['Default View'] ?? []).length === 2, 'the second placement');
    expect((await model(page)).nodesIn['Default View']).toEqual([actor, actor]);
    expect(await page.locator('.djs-shape[data-element-id]').evaluateAll((all) => all.length)).toBe(2);

    await page.locator(`model-explorer .row[data-iri="${actor}"]`).click();
    await until(async () => (await page.locator('.djs-shape.selected').count()) === 2, 'both placements selected');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });
});

describe('the Appearance tab', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  /** Set a field of the Appearance tab as a person does: the value typed or picked, then committed. */
  const setField = (selector: string, value: string) =>
    page.locator('property-panel').locator(selector).evaluate((input: HTMLInputElement | HTMLSelectElement, v) => {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);

  it('an element’s line colour and width, and a relationship line’s, are drawn as set', async () => {
    await dropActor(page, 200, 200);
    await dropActor(page, 500, 200);
    await until(async () => (await model(page)).actors.length === 2, 'two actors');
    const [a, b] = (await model(page)).actors;
    const rel = await page.evaluate(
      ([source, target]) => {
        const app = (window as any).__LA_GRAM_APP__;
        const iri = app.components.relationshipManager.createQualifiedRelationship({
          typeIri: 'https://meta.linked.archi/archimate4/onto#Association',
          sourceIri: source,
          targetIri: target,
          modelIri: app.session.modelIri,
        }).iri;
        app.components.viewManager.addRelationshipToView(app.session.activeViewIri, iri);
        app.components.eventBus.emit('model-changed', { origin: 'test' });
        return iri as string;
      },
      [a!, b!],
    );
    const panel = page.locator('property-panel');
    const body = page.locator(`.djs-shape[data-element-id="${a}"] .la-shape-body`);

    // Selected on the canvas — through its selection, as a click selects.
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), a);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    await setField('.appearance-field[data-field="lineColor"] input[type="color"]', '#d93025');
    await until(async () => (await body.getAttribute('stroke')) === '#d93025', 'the element’s outline in its new colour');
    await setField('.appearance-field[data-field="lineWidth"] select', '3');
    await until(async () => (await body.getAttribute('stroke-width')) === '3', 'the element’s outline in its new width');
    expect(await body.getAttribute('stroke')).toBe('#d93025');

    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), rel);
    const line = page.locator(`.djs-connection[data-element-id="${rel}"] .la-connection`);
    await until(async () => (await panel.locator('.appearance-field[data-field="lineColor"]').count()) === 1, 'the line’s Appearance');
    await setField('.appearance-field[data-field="lineColor"] input[type="color"]', '#1a73e8');
    await until(async () => (await line.getAttribute('stroke')) === '#1a73e8', 'the line in its new colour');
    await setField('.appearance-field[data-field="lineWidth"] select', '2');
    await until(async () => (await line.getAttribute('stroke-width')) === '2', 'the line in its new width');
    expect(await line.getAttribute('stroke')).toBe('#1a73e8');
    await session.screenshot('appearance-lines');

    // A gradient: the fill shades from its colour at the left.
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), a);
    await until(async () => (await panel.locator('.appearance-field[data-field="gradient"]').count()) === 1, 'the element’s Appearance');
    await setField('.appearance-field[data-field="gradient"] select', 'left');
    await until(async () => ((await body.getAttribute('fill')) ?? '').startsWith('url(#la-gradient-left-'), 'the element filled with a gradient');

    // "Notation only" on: the look set here is not drawn, and the tab says so; its button draws it again.
    await page.locator('canvas-toolbar button[data-switch="notation-only"]').click();
    await until(async () => (await body.getAttribute('stroke')) !== '#d93025', 'the element drawn as its notation has it');
    const notice = panel.locator('.appearance-notice');
    await notice.waitFor({ state: 'visible' });
    expect(await notice.textContent()).toContain('Notation only');
    await session.screenshot('appearance-notation-only');
    await notice.locator('button.show-own').click();
    await until(async () => (await body.getAttribute('stroke')) === '#d93025', 'the element drawn with its own look again');
    expect(await notice.count()).toBe(0);
    expect(await page.locator('canvas-toolbar button[data-switch="notation-only"]').getAttribute('aria-pressed')).toBe('false');
    await session.screenshot('appearance-element');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('a colour typed as its code beside the swatch is drawn; one that is no colour is marked (Req 3.37)', async () => {
    const [, b] = (await model(page)).actors;
    const panel = page.locator('property-panel');
    const body = page.locator(`.djs-shape[data-element-id="${b}"] .la-shape-body`);
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), b);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    const code = panel.locator('.appearance-field[data-field="fillColor"] input.colour-code');
    await code.waitFor({ state: 'visible' });
    expect(await code.inputValue()).toMatch(/^#[0-9a-f]{6}$/);
    await code.fill('FFD6E0');
    await code.press('Enter');
    await until(async () => (await body.getAttribute('fill')) === '#ffd6e0', 'the fill in the colour typed');
    await until(async () => (await code.inputValue()) === '#ffd6e0', 'the code as la-gram writes it');
    await code.fill('#12');
    await code.press('Enter');
    expect(await code.getAttribute('aria-invalid')).toBe('true');
    expect(await body.getAttribute('fill')).toBe('#ffd6e0');
    await session.screenshot('appearance-colour-code');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('a look saved as a style is offered to another element and drawn on it; changed in Settings › Styles, for every presentation and for one, both are drawn so (Req 3.38, 3.39)', async () => {
    const [first, second] = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const made = ['Ledger service', 'Billing service'].map((label, i) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', app.session.modelIri, { label }).value as string;
        app.components.viewManager.addElementToView(app.session.activeViewIri, iri, { x: 200 + 220 * i, y: 760, width: 160, height: 80 });
        return iri;
      });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return made;
    });
    const panel = page.locator('property-panel');
    const fillOf = (iri: string) => page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-body`).getAttribute('fill');
    const selectOnCanvas = (iri: string) => page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);

    // The first given a fill, saved as a style: named in a dialog, kept in the model, the first based on it.
    await selectOnCanvas(first!);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    await setField('.appearance-field[data-field="fillColor"] input[type="color"]', '#ffd600');
    await until(async () => (await fillOf(first!)) === '#ffd600', 'the first in its fill');
    await panel.locator('.style-actions .style-save').click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    await dialog.locator('#la-form-name').fill('Strategic');
    await session.screenshot('appearance-save-as-style');
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
    await until(async () => (await panel.locator('.style-choice').inputValue()) !== '', 'the first based on the style');

    // The second picks it from the Style row: drawn with it.
    await selectOnCanvas(second!);
    await until(async () => (await panel.locator('.style-choice option').count()) === 2, 'the style offered');
    const strategic = await panel.locator('.style-choice option').nth(1).getAttribute('value');
    await setField('.style-choice', strategic!);
    await until(async () => (await fillOf(second!)) === '#ffd600', 'the second drawn with the style');

    await session.screenshot('appearance-style');

    // Changed in File › Settings… › Styles, from the Style row's *Manage styles…*: open at the style based on.
    const settings = page.locator('.la-dialog');
    const editor = settings.locator('style-sets-editor');
    const openStyles = async () => {
      await panel.locator('.style-actions .style-manage').click();
      await settings.waitFor({ state: 'visible' });
      await until(async () => (await settings.locator('.la-form-tab[aria-selected="true"]').innerText()).trim() === 'Styles', 'the Styles tab open');
    };
    const setLook = (field: string, value: string) =>
      editor.locator(`.style-look-editor .appearance-field[data-field="${field}"] input[type="color"]`).evaluate((input: HTMLInputElement, v) => {
        input.value = v;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    const apply = async () => {
      await settings.locator('.la-button.primary').click();
      await settings.waitFor({ state: 'detached' });
    };
    await openStyles();
    expect(await editor.locator('.style-look-editor-head strong').innerText()).toBe('Strategic, for every presentation');
    await setLook('fillColor', '#ff6f00');
    await apply();
    await until(async () => (await fillOf(first!)) === '#ff6f00', 'the first following the style');
    expect(await fillOf(second!)).toBe('#ff6f00');

    // Its look for executives, a column of its own: drawn for them on both, the look for every presentation elsewhere.
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    await openStyles();
    await editor.locator(`.style-look[data-context="${PC}ExecutiveContext"]`).first().click();
    await setLook('fillColor', '#d93025');
    await session.screenshot('settings-styles');
    await apply();
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}ExecutiveContext`);
    await until(async () => (await fillOf(first!)) === '#d93025' && (await fillOf(second!)) === '#d93025', 'both red for executives');
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setPresentationContext(undefined));
    await until(async () => (await fillOf(first!)) === '#ff6f00', 'orange for everyone else');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('the Figure tab draws an element as its icon over its whole box, in its proportions, its lines as wide as at its default size; its name under it or over it; renamed in place, the box is where the name is; a box again, its default size', async () => {
    const [a] = (await model(page)).actors;
    const panel = page.locator('property-panel');
    const shape = page.locator(`.djs-shape[data-element-id="${a}"]`);
    // Its placement, as the view holds it.
    const boundsOf = () =>
      page.evaluate((iri) => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager.getNode(app.session.activeViewIri, iri).bounds as { x: number; y: number; width: number; height: number };
      }, a);
    const box = await boundsOf();
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), a);
    await panel.locator('.vtab[data-tab="figure"]').click();
    // What its box is filled with — its colour, and the gradient an earlier test may have left it — which its icon is
    // filled in with (Req 2.14).
    const look = await page.evaluate(() => {
      const { own, defaults } = (window as any).__LA_GRAM_UI__.diagramCanvas.selectedAppearance();
      return { fill: (own.fillColor ?? defaults.fillColor) as string, gradient: (own.gradient ?? defaults.gradient) as string | undefined };
    });
    expect(look.fill).toMatch(/^#[0-9a-f]{6}$/i);
    // An image's SVG, in base64 as the pictures of a view saved as SVG are.
    const svgOf = async (image: ReturnType<typeof page.locator>) => {
      const [, svg] = /^data:image\/svg\+xml;base64,(.*)$/.exec((await image.getAttribute('href').catch(() => null)) ?? '') ?? [];
      return svg === undefined ? '' : Buffer.from(svg, 'base64').toString('utf8');
    };
    const insidesOf = svgOf;
    const flat = (svg: string) => svg.includes(`fill:${look.fill};stroke:none`);
    // The tab's Icon preview filled in once the glyph has been read — in the colour alone, as its previews of a box are.
    await until(async () => flat(await insidesOf(panel.locator('.figure-choice[data-mode="IconCentric"] .figure-icon-insides'))), 'the Icon preview filled in');
    await panel.locator('.figure-choice[data-mode="IconCentric"]').click();
    await until(async () => (await shape.locator('[data-rendering-mode]').getAttribute('data-rendering-mode')) === 'IconCentric', 'drawn as its icon');
    // Drawn from what the actor's glyph paints of its 160 by 160 view box: from its arms' ends across, from the top of
    // its head down, its legs cut where its view box ends. Its lines keep their width.
    const figure = await svgOf(shape.locator('.la-shape-icon'));
    expect(figure).toContain('vector-effect:non-scaling-stroke');
    expect(await shape.locator('.la-shape-icon').getAttribute('data-glyph')).toMatch(/actor\.svg(\?|$)/);
    const [vx, vy, vw, vh] = /viewBox="([^"]+)"/.exec(figure)![1]!.split(/[\s,]+/).map(Number) as [number, number, number, number];
    expect(Math.abs(vx - 38)).toBeLessThanOrEqual(1);
    expect(Math.abs(vw - 84)).toBeLessThanOrEqual(1);
    expect(vy).toBeLessThanOrEqual(1);
    expect(vh).toBeGreaterThanOrEqual(159);
    // Made the largest box in those proportions that fits in its box, about its centre, in the same step: the icon
    // fills it (Req 2.14).
    const aspect = vw / vh;
    const iconWidth = Math.min(box.width, box.height * aspect);
    const iconHeight = iconWidth / aspect;
    const fitted = {
      x: Math.round(box.x + box.width / 2 - iconWidth / 2),
      y: Math.round(box.y + box.height / 2 - iconHeight / 2),
      width: Math.round(iconWidth),
      height: Math.round(iconHeight),
    };
    expect(await boundsOf()).toEqual(fitted);
    // Each of its lines as wide as in the glyph drawn whole at its type's default height, 55 — 10 of 160 there, about
    // 3.4 — upright and level alike, however the icon is stretched: here drawn 4 times as large, as it is and 3 times
    // as wide.
    const lineWidths = await shape.locator('.la-shape-icon').evaluate(async (icon: SVGImageElement, viewBox) => {
      const [bx, by, bw, bh] = viewBox;
      const width = Number(icon.getAttribute('width'));
      const height = Number(icon.getAttribute('height'));
      const scale = Number(/scale\(([^)]+)\)/.exec(icon.getAttribute('transform') ?? '')?.[1] ?? 1);
      const measure = async (stretch: number) => {
        const W = Math.ceil(width * stretch * scale * 4);
        const H = Math.ceil(height * scale * 4);
        const outer =
          `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g transform="scale(4) scale(${scale})">` +
          `<image width="${width * stretch}" height="${height}" preserveAspectRatio="none" href="${icon.getAttribute('href')}"/></g></svg>`;
        const picture = new Image();
        picture.src = `data:image/svg+xml;base64,${btoa(outer)}`;
        await picture.decode();
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const context = canvas.getContext('2d')!;
        context.drawImage(picture, 0, 0);
        const { data } = context.getImageData(0, 0, W, H);
        const dark = (x: number, y: number) => data[(y * W + x) * 4 + 3]! > 128;
        // The painted run through a point of the glyph's, across or down.
        const run = (gx: number, gy: number, across: boolean) => {
          const x0 = Math.round(((gx - bx) / bw) * W);
          const y0 = Math.round(((gy - by) / bh) * H);
          let n = 0;
          for (let i = 0; ; i += 1) if (across ? dark(x0 - i, y0) : dark(x0, y0 - i)) n += 1; else break;
          for (let i = 1; ; i += 1) if (across ? dark(x0 + i, y0) : dark(x0, y0 + i)) n += 1; else break;
          return n;
        };
        // Its body, upright, between its arms and its legs; an arm, level, between its hand and its body.
        return { upright: run(80, 95, true), level: run(50, 75, false) };
      };
      return [await measure(1), await measure(3)];
    }, [vx, vy, vw, vh]);
    for (const { upright, level } of lineWidths) {
      expect(Math.abs(upright - 13.75)).toBeLessThanOrEqual(2);
      expect(Math.abs(level - 13.75)).toBeLessThanOrEqual(2);
    }
    // Its glyph's insides — the actor's head — filled so, under the glyph.
    const asItsBox = (svg: string) =>
      look.gradient ? svg.includes('fill:url(#la-insides-gradient);stroke:none') && svg.includes(`stop-color="${look.fill}"`) : flat(svg);
    await until(async () => asItsBox(await insidesOf(shape.locator('.la-shape-icon-insides'))), 'its icon filled in as its box was');
    expect(await shape.locator('image').evaluateAll((images) => images.map((image) => image.getAttribute('class')))).toEqual(['la-shape-icon-insides', 'la-shape-icon']);
    // Drawn where the glyph is, from the same part of it: an inside is under its outline.
    const [under, over] = [await shape.locator('.la-shape-icon-insides').boundingBox(), await shape.locator('.la-shape-icon').boundingBox()];
    expect(under).toEqual(over);
    expect(/viewBox="([^"]+)"/.exec(await insidesOf(shape.locator('.la-shape-icon-insides')))?.[1]).toBe(/viewBox="([^"]+)"/.exec(figure)?.[1]);
    // Over its whole box (Req 2.14): the icon is the element's bounds — the icon figure's hit area; the shape's own box
    // takes in its selection outline — with no band kept for its name, which is under them.
    const drawn = await shape.locator('.la-icon-container').boundingBox();
    const nameBox = () => shape.locator('.la-shape-label').boundingBox();
    const icon = (await shape.locator('.la-shape-icon').boundingBox())!;
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(icon[side] - drawn![side])).toBeLessThan(0.5);
    expect((await nameBox())!.y).toBeGreaterThanOrEqual(drawn!.y + drawn!.height - 1);
    // Where its name goes, under the figures: under the icon — no text position — or over it, from its top.
    const position = (value: string) => panel.locator(`.figure-text [data-field="textPosition"] button[data-value="${value}"]`);
    expect(await position('none').getAttribute('aria-pressed')).toBe('true');
    await session.screenshot('appearance-figure');
    await position('top').click();
    await until(async () => {
      const name = await nameBox();
      // From the icon's top, inside its box, however many lines the name takes there.
      return !!name && name.y >= drawn!.y && name.y < drawn!.y + drawn!.height / 4 && name.y + name.height <= drawn!.y + drawn!.height + 1;
    }, 'its name over the icon, at its top');
    // Renamed in place there, the box is the icon's.
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), a);
    await page.keyboard.press('F2');
    const editor = page.locator('.djs-direct-editing-parent');
    await editor.waitFor({ state: 'visible' });
    const typedOver = await editor.boundingBox();
    expect(typedOver!.y).toBeCloseTo(drawn!.y, -1);
    expect(typedOver!.height).toBeCloseTo(drawn!.height, -1);
    await page.keyboard.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    // Under it again; renamed in place, the box is under the icon, outside it, where the name is.
    await position('none').click();
    await until(async () => ((await nameBox())?.y ?? 0) >= drawn!.y + drawn!.height - 1, 'its name under the icon again');
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), a);
    await page.keyboard.press('F2');
    await editor.waitFor({ state: 'visible' });
    const typedUnder = await editor.boundingBox();
    expect(typedUnder!.y).toBeGreaterThanOrEqual(drawn!.y + drawn!.height - 1);
    expect(typedUnder!.x + typedUnder!.width / 2).toBeCloseTo(drawn!.x + drawn!.width / 2, -1);
    await page.keyboard.press('Escape');
    await editor.waitFor({ state: 'hidden' });
    // Its notation's figure, a box again: its default size, about its centre; one undo takes the figure and the size
    // back together, and one redo does both again.
    const mode = () => shape.locator('[data-rendering-mode]').getAttribute('data-rendering-mode');
    await panel.locator('.figure-choice[data-mode="ShapeWithBadge"]').click();
    await until(async () => (await mode()) === 'ShapeWithBadge', 'a box again');
    const again = {
      x: Math.round(fitted.x + fitted.width / 2 - 60),
      y: Math.round(fitted.y + fitted.height / 2 - 27.5),
      width: 120,
      height: 55,
    };
    expect(await boundsOf()).toEqual(again);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await mode()) === 'IconCentric', 'its icon again, undone');
    expect(await boundsOf()).toEqual(fitted);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'redo' }));
    await until(async () => (await mode()) === 'ShapeWithBadge', 'a box again, redone');
    expect(await boundsOf()).toEqual(again);
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('objects, a product, a work package and the 3D-box elements are boxes with their glyph', async () => {
    const placed = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const types = ['BusinessObject', 'DataObject', 'Product', 'WorkPackage', 'Device', 'Equipment', 'Facility', 'Plateau', 'Grouping', 'Deliverable', 'Meaning', 'Value', 'ValueStream'];
      return types.map((type, i) => {
        const iri = app.components.elementManager.createElement(AM4 + type, app.session.modelIri, { label: type }).value as string;
        app.components.viewManager.addElementToView(app.session.activeViewIri, iri, {
          x: 200 + 160 * (i % 4),
          y: 420 + 80 * Math.floor(i / 4),
          width: 120,
          height: 55,
        });
        return iri;
      });
    });
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.components.eventBus.emit('model-changed', { origin: 'test' }));
    for (const iri of placed) {
      const shape = page.locator(`.djs-shape[data-element-id="${iri}"] [data-rendering-mode]`);
      await until(async () => (await shape.count()) === 1, 'the object drawn');
      expect(await shape.getAttribute('data-rendering-mode')).toBe('ShapeWithBadge');
      expect(await shape.locator('.la-shape-badge').count()).toBe(1);
    }
    // A grouping: dashed, its name from its top left.
    const grouping = page.locator(`.djs-shape[data-element-id="${placed[8]}"]`);
    expect(await grouping.locator('.la-shape-body').getAttribute('stroke-dasharray')).toBeTruthy();
    expect(await grouping.locator('.la-shape-label').getAttribute('text-anchor')).toBe('start');
    await session.screenshot('objects');
    // A data object's Figure tab: its notation's own figure, its banded box, its icon, its shape alone.
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), placed[1]);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="figure"]').click();
    expect((await panel.locator('.figure-choice').allInnerTexts()).map((t) => t.trim())).toEqual([
      'Shape with icon (notation)',
      'Banded Rectangle',
      'Icon',
      'Shape only',
    ]);
    await session.screenshot('figure-alternatives');
  });

  it('renamed in place, text set at the bottom stays at the bottom as lines are typed', async () => {
    const iri = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const element = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#BusinessActor', app.session.modelIri, {
        label: 'Bottom',
      }).value as string;
      const node = app.components.viewManager.addElementToView(app.session.activeViewIri, element, { x: 900, y: 420, width: 160, height: 120 });
      app.components.viewManager.setAppearance(app.session.activeViewIri, node, { textPosition: 'bottom' });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return element;
    });
    await page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);
    await page.keyboard.press('F2');
    const parent = page.locator('.djs-direct-editing-parent');
    const content = page.locator('.djs-direct-editing-content');
    await parent.waitFor({ state: 'visible' });
    const gap = async () => {
      const [box, text] = [await parent.boundingBox(), await content.boundingBox()];
      return box!.y + box!.height - (text!.y + text!.height);
    };
    const paddingTop = () => content.evaluate((el: HTMLElement) => parseFloat(el.style.paddingTop));
    const before = await paddingTop();
    await page.keyboard.type(' with a name long enough to wrap onto several lines of its own');
    // More lines: the padding above them shrinks, and their last stays at the bottom.
    expect(await paddingTop()).toBeLessThan(before);
    expect(Math.abs(await gap())).toBeLessThan(3);
    await page.keyboard.press('Escape');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('the Label tab: what a label says, line by line, in the presentation in use', async () => {
    const iri = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const element = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', app.session.modelIri, {
        label: 'Ledger',
      }).value as string;
      app.components.viewManager.addElementToView(app.session.activeViewIri, element, { x: 1100, y: 560, width: 160, height: 80 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return element;
    });
    const panel = page.locator('property-panel');
    await page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);
    await panel.locator('.vtab[data-tab="label"]').click();
    await panel.locator('.label-expression').fill('{name}\n«{type}»');
    await panel.locator('.label-expression').evaluate((area: HTMLTextAreaElement) => area.dispatchEvent(new Event('change')));
    const lines = page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-label tspan`);
    // Its name on a line of its own; the type under it, wrapped as the box allows.
    await until(async () => (await lines.allTextContents()).join(' ') === 'Ledger «Application Component»', 'the label, line by line');
    expect((await lines.allTextContents())[0]).toBe('Ledger');
    expect(await panel.locator('.label-shown').textContent()).toBe('Ledger\n«Application Component»');
    await session.screenshot('appearance-label');
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('a colour for executives alone, from the Appearance tab with that presentation chosen', async () => {
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const iri = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const element = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', app.session.modelIri, {
        label: 'Coloured for executives',
      }).value as string;
      app.components.viewManager.addElementToView(app.session.activeViewIri, element, { x: 1100, y: 840, width: 160, height: 80 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return element;
    });
    const body = page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-body`);
    const notationFill = await body.getAttribute('fill');
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}ExecutiveContext`);
    const panel = page.locator('property-panel');
    await page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    expect(await panel.locator('.look-scope').textContent()).toContain('Executive / C-Level');
    await panel.locator('.appearance-field[data-field="fillColor"] input[type="color"]').evaluate((input: HTMLInputElement) => {
      input.value = '#ffd6e0';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await until(async () => (await body.getAttribute('fill')) === '#ffd6e0', 'pink for executives');
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}DeveloperContext`);
    await until(async () => (await body.getAttribute('fill')) === notationFill, 'the notation’s colour for developers');
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setPresentationContext(undefined));
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('an element’s own look, at the foot of its Appearance tab, for every presentation and for executives: drawn on a placement given it (Req 3.40)', async () => {
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const iri = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const element = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', app.session.modelIri, {
        label: 'Booking System',
      }).value as string;
      app.components.viewManager.addElementToView(app.session.activeViewIri, element, { x: 1300, y: 840, width: 160, height: 80 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return element;
    });
    const body = page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-body`);
    const notationFill = await body.getAttribute('fill');
    const panel = page.locator('property-panel');
    await page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    // Folded at the foot of the tab, under the placement's look: opened, a preview a presentation.
    const fold = panel.locator('.concept-looks .presentation-fold[data-fold="looks"]');
    expect(await fold.evaluate((details) => (details as HTMLDetailsElement).open)).toBe(false);
    await fold.locator('summary').click();
    const setLook = (field: string, value: string) =>
      panel.locator(`.concept-look-editor .appearance-field[data-field="${field}"] input[type="color"]`).evaluate((input: HTMLInputElement, v) => {
        input.value = v;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    await panel.locator('.concept-look[data-context="every"]').click();
    await setLook('fillColor', '#1b5e20');
    await panel.locator(`.concept-look[data-context="${PC}ExecutiveContext"]`).click();
    await setLook('fillColor', '#000000');
    await until(async () => (await fold.locator('summary').innerText()).includes('2 of'), 'two looks given');
    await session.screenshot('appearance-element-look');
    // Kept for its placements to take: not drawn by itself, to anyone.
    expect(await body.getAttribute('fill')).toBe(notationFill);
    // Given it in Style: drawn with it, and for executives with its look for them.
    const choice = panel.locator('.style-choice');
    await choice.selectOption({ label: 'Booking System’s look' });
    await until(async () => (await body.getAttribute('fill')) === '#1b5e20', 'its own look');
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}ExecutiveContext`);
    await until(async () => (await body.getAttribute('fill')) === '#000000', 'its look for executives');
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setPresentationContext(undefined));
    await until(async () => (await body.getAttribute('fill')) === '#1b5e20', 'its own look again');
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('a note’s look for every presentation in the Appearance tab, for executives at its foot: said where theirs is drawn (Req 3.21)', async () => {
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const EXECUTIVE = `${PC}ExecutiveContext`;
    const note = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const made = app.components.viewManager.addFigure(app.session.activeViewIri, {
        kind: 'note',
        text: 'Ask about cost',
        bounds: { x: 1500, y: 840, width: 160, height: 80 },
      }) as string;
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return made;
    });
    const body = page.locator(`[data-element-iri="${note}"] .la-shape-body`);
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), EXECUTIVE);
    const panel = page.locator('property-panel');
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), note);
    await panel.locator('.vtab[data-tab="appearance"]').click();
    // Executives chosen, the fields are its look for every presentation: no scope to choose.
    expect(await panel.locator('.look-scope').textContent()).toContain('every presentation');
    expect(await panel.locator('.look-every').count()).toBe(0);
    const colour = (where: string, value: string) =>
      panel.locator(`${where} .appearance-field[data-field="fillColor"] input[type="color"]`).first().evaluate((input: HTMLInputElement, v) => {
        input.value = v;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    await colour('.pane > .appearance', '#fff59d');
    await until(async () => (await body.getAttribute('fill')) === '#fff59d', 'yellow for everyone');
    // Its look for executives, at the foot.
    const fold = panel.locator('.drawing-looks .presentation-fold[data-fold="drawing-looks"]');
    await fold.locator('summary').click();
    await panel.locator(`.drawing-look[data-context="${EXECUTIVE}"]`).click();
    await colour('.drawing-look-editor', '#b5c9ff');
    await until(async () => (await body.getAttribute('fill')) === '#b5c9ff', 'blue for executives');
    // Said in the fields: theirs is drawn in place of the look for every presentation.
    await panel.locator('.context-look').waitFor({ state: 'visible' });
    expect(await panel.locator('.context-look').textContent()).toContain('Executive / C-Level');
    await session.screenshot('appearance-figure-look');
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}DeveloperContext`);
    await until(async () => (await body.getAttribute('fill')) === '#fff59d', 'yellow for developers');
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setPresentationContext(undefined));
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('an element’s own picture for executives, drawn as its figure when they are the presentation chosen', async () => {
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const iri = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const element = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', app.session.modelIri, {
        label: 'Card gateway',
      }).value as string;
      app.components.viewManager.addElementToView(app.session.activeViewIri, element, { x: 1100, y: 700, width: 160, height: 80 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return element;
    });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="32"><rect width="48" height="32" rx="6" fill="#e37400"/></svg>';
    const panel = page.locator('property-panel');
    await page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);
    // At the foot of the Image tab, folded: opened to give the picture.
    await panel.locator('.vtab[data-tab="image"]').click();
    const fold = panel.locator('.presentation-fold[data-fold="pictures"]');
    expect(await fold.evaluate((details) => (details as HTMLDetailsElement).open)).toBe(false);
    await fold.locator('summary').click();
    await panel.locator(`.context-picture[data-context="${PC}ExecutiveContext"]`).waitFor({ state: 'visible' });
    await session.screenshot('properties-pictures-by-presentation');
    await panel
      .locator(`.context-picture[data-context="${PC}ExecutiveContext"] .context-picture-file`)
      .setInputFiles({ name: 'card.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    await until(
      async () =>
        (await page.evaluate((element) => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          return store.getQuads({ termType: 'NamedNode', value: element }, { termType: 'NamedNode', value: 'https://meta.linked.archi/core#altVisNotation' }).length;
        }, iri)) === 1,
      'the picture for executives kept in the model',
    );
    // Executives chosen: drawn inside its box at once, the type's glyph its badge (core-vis 0.8).
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}ExecutiveContext`);
    const drawnPicture = page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-image`);
    await until(async () => /^data:image\/svg\+xml;base64,/.test((await drawnPicture.getAttribute('href').catch(() => null)) ?? ''), 'drawn inside its box');
    expect(await page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-badge`).getAttribute('href')).toMatch(/glyphs\//);
    // The Image tab draws it as the figure, for them…
    await panel.locator('.vtab[data-tab="image"]').click();
    expect(await panel.locator('.image-preview').getAttribute('data-element-picture')).toBe('true');
    await panel.locator('.image-draw-as input[value="figure"]').check();
    const shape = page.locator(`.djs-shape[data-element-id="${iri}"] [data-rendering-mode]`);
    await until(async () => (await shape.getAttribute('data-rendering-mode')) === 'IconCentric', 'drawn as its picture');
    expect(await page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-icon`).getAttribute('href')).toMatch(/^data:image\/svg\+xml;base64,/);
    await session.screenshot('appearance-picture-per-presentation');
    // … or as its badge, its box kept.
    await panel.locator('.image-draw-as input[value="badge"]').check();
    await until(async () => (await shape.getAttribute('data-rendering-mode')) === 'ShapeWithBadge', 'its box again');
    expect(await page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-badge`).getAttribute('href')).toMatch(/^data:image\/svg\+xml;base64,/);
    await session.screenshot('appearance-picture-as-badge');
    // Developers: its box.
    await page.evaluate((context) => (window as any).__LA_GRAM_APP__.setPresentationContext(context), `${PC}DeveloperContext`);
    await until(async () => (await shape.getAttribute('data-rendering-mode')) === 'ShapeWithBadge', 'its box for developers');
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setPresentationContext(undefined));
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('a picture file chosen in the Image tab is kept in the model, drawn at its own size once loaded, where it is put', async () => {
    const iri = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const element = app.components.elementManager.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', app.session.modelIri, {
        label: 'Pictured',
      }).value as string;
      app.components.viewManager.addElementToView(app.session.activeViewIri, element, { x: 1100, y: 420, width: 160, height: 80 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return element;
    });
    // A 24 × 16 picture file, chosen: kept in the model as a data: URI.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="24" height="16" fill="#1a73e8"/></svg>';
    const panel = page.locator('property-panel');
    await page.evaluate((element) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([element]), iri);
    await panel.locator('.vtab[data-tab="image"]').click();
    await panel.locator('.image-file').setInputFiles({ name: 'blue.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    const kept = () =>
      page.evaluate((element) => {
        const app = (window as any).__LA_GRAM_APP__;
        const node = app.components.viewManager.getNodes(app.session.activeViewIri).find((n: any) => n.elementIri === element);
        return node?.appearance?.image as string | undefined;
      }, iri);
    await until(async () => (await kept()) === `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, 'the file kept in the model');
    const drawn = page.locator(`.djs-shape[data-element-id="${iri}"] .la-shape-image`);
    // Loaded, then drawn: its own size, in the top left inside the outline.
    await until(async () => (await drawn.count()) === 1, 'the picture drawn once loaded');
    expect(await drawn.evaluate((el) => ['x', 'y', 'width', 'height'].map((a) => el.getAttribute(a)))).toEqual(['3', '3', '24', '16']);
    await panel.locator('.image-tab select').selectOption('BottomRight');
    await until(async () => (await drawn.getAttribute('data-image-position')) === 'BottomRight', 'moved to the bottom right');
    expect(await drawn.evaluate((el) => [el.getAttribute('x'), el.getAttribute('y')])).toEqual(['133', '61']);
    expect(await panel.locator('.image-preview img').count()).toBe(1);
    await session.screenshot('appearance-image');
    // The keyboard back to the canvas for what comes next.
    await page.locator('.la-diagram-host').click({ position: { x: 700, y: 450 } });
    expect(session.diagnostics.pageErrors).toEqual([]);
  });
});

describe('text typed in the property panel right after another edit (Req 3.54)', () => {
  let page: Page;
  let session: BrowserSession;

  beforeAll(async () => {
    ({ page, session } = await openPage());
  }, 120_000);

  const SKOS = 'http://www.w3.org/2004/02/skos/core#';
  const valuesOf = (iri: string, property: string) =>
    page.evaluate(
      ([subject, predicate]) =>
        (window as any).__LA_GRAM_APP__.components.store
          .getQuads({ termType: 'NamedNode', value: subject }, { termType: 'NamedNode', value: predicate })
          .map((q: any) => q.object.value as string)
          .sort() as string[],
      [iri, SKOS + property],
    );
  /** Makes an element at `y` of the open diagram, with values of the SKOS properties named, and selects it. */
  const selectNew = (label: string, y: number, values: Array<[property: string, value: string]> = []) =>
    page.evaluate(
      ({ label, y, values, namespace }) => {
        const app = (window as any).__LA_GRAM_APP__;
        const ui = (window as any).__LA_GRAM_UI__;
        const type = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';
        const iri = app.components.elementManager.createElement(type, app.session.modelIri, { label }).value as string;
        app.components.viewManager.addElementToView(app.session.activeViewIri, iri, { x: 300, y, width: 160, height: 80 });
        app.components.eventBus.emit('model-changed', { origin: 'test' });
        ui.diagramCanvas.selectIris([iri]);
        for (const [property, value] of values) {
          const detail = { elementIri: iri, predicate: namespace + property, value, language: 'en' };
          ui.propertyPanel.dispatchEvent(new CustomEvent('property-add', { detail }));
        }
        return iri;
      },
      { label, y, values, namespace: SKOS },
    );

  /** Returns a function that waits for the next validation to end and for the panel to be drawn with its findings. */
  const nextValidation = async (): Promise<() => Promise<void>> => {
    await page.evaluate(() => ((window as any).__findings = document.querySelector('property-panel')!.findings));
    return async () => {
      await until(() => page.evaluate(() => document.querySelector('property-panel')!.findings !== (window as any).__findings), 'the validation to end');
      await page.evaluate(() => document.querySelector('property-panel')!.updateComplete);
    };
  };

  it('is saved whole, although the end of the validation draws the panel again in the meantime', async () => {
    const elementValidated = await nextValidation();
    const iri = await selectNew('Till', 200);
    await elementValidated();
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="info"]').click();
    const name = panel.locator('input.property-value').first();
    await until(async () => (await name.inputValue()) === 'Till', 'the element’s name');
    const nameValidated = await nextValidation();
    await name.fill('Shop till');
    await panel.locator('textarea.property-value').click();
    await page.keyboard.type('Takes payments ');
    await nameValidated();
    await page.keyboard.type('at the counter.');
    await page.keyboard.press('Tab');
    await until(async () => (await valuesOf(iri, 'definition')).length > 0, 'the definition');
    expect(await valuesOf(iri, 'definition')).toEqual(['Takes payments at the counter.']);
    expect(await valuesOf(iri, 'prefLabel')).toEqual(['Shop till']);
    expect(session.diagnostics.pageErrors).toEqual([]);
  });

  it('goes into the value that was clicked, although the edit before it changes the order of the values', async () => {
    const iri = await selectNew('Desk', 360, [
      ['altLabel', 'Blue desk'],
      ['altLabel', 'Red desk'],
    ]);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="properties"]').click();
    const further = panel.locator(`li[data-predicate="${SKOS}altLabel"] input.property-value`);
    await until(async () => (await further.count()) === 2, 'the two further names');
    // The list has the values in alphabetical order. The click ends the edit of the first one, which moves down.
    await further.nth(0).fill('Teal desk');
    await further.nth(1).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' 2');
    await page.keyboard.press('Tab');
    await until(async () => (await valuesOf(iri, 'altLabel')).some((value) => value.endsWith(' 2')), 'the second edit');
    expect(await valuesOf(iri, 'altLabel')).toEqual(['Red desk 2', 'Teal desk']);
  });

  it('goes on in a value that Enter has saved, although the value moves down the list', async () => {
    const iri = await selectNew('Shelf', 840, [
      ['altLabel', 'Blue shelf'],
      ['altLabel', 'Red shelf'],
    ]);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="properties"]').click();
    const further = panel.locator(`li[data-predicate="${SKOS}altLabel"] input.property-value`);
    await until(async () => (await further.count()) === 2 && (await further.nth(0).inputValue()) === 'Blue shelf', 'the two further names');
    await further.nth(0).fill('Teal shelf');
    await page.keyboard.press('Enter');
    await until(async () => (await further.nth(1).inputValue()) === 'Teal shelf', 'the value to move down');
    await page.keyboard.type(' 2');
    await page.keyboard.press('Enter');
    await until(async () => (await further.nth(1).inputValue()) === 'Teal shelf 2', 'the second edit');
    expect(await valuesOf(iri, 'altLabel')).toEqual(['Red shelf', 'Teal shelf 2']);
  });

  it('goes into the field that was clicked, also when a suggested property has been filled in before', async () => {
    await page.evaluate(() => (document.querySelector('property-panel')!.suggestions = true));
    // The next element gets the properties of this one as suggestions.
    await selectNew('Kiosk', 520, [
      ['altLabel', 'Booth'],
      ['example', 'The one at the station'],
    ]);
    const iri = await selectNew('Stall', 680, [['note', 'Asked for']]);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="properties"]').click();
    await panel.locator('details[data-fold="suggested"] summary').click();
    await panel.locator(`.suggested-row[data-key="${SKOS}altLabel"] input`).first().click();
    await page.keyboard.type('Stand');
    // The click ends the edit, and the property moves up into the list.
    await panel.locator(`li[data-predicate="${SKOS}note"] input.property-value`).click();
    await until(async () => (await valuesOf(iri, 'altLabel')).length > 0, 'the suggested property');
    await page.waitForTimeout(200);
    await page.keyboard.press('End');
    await page.keyboard.type(' twice');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
    expect(await valuesOf(iri, 'altLabel')).toEqual(['Stand']);
    expect(await valuesOf(iri, 'note')).toEqual(['Asked for twice']);
    expect(await valuesOf(iri, 'example')).toEqual([]);
  });
});

describe('copy and paste on the canvas', () => {
  it('copies two elements, pastes the same ones into another view, duplicates and pastes as copies, undoes, and cuts from the view — keys and the right-click menu', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await dropActor(page, 200, 150);
    await dropActor(page, 420, 150);
    await until(async () => (await model(page)).actors.length === 2, 'two actors');
    const shapes = page.locator(SHAPE);
    // The last drop leaves its shape selected, and a click on a selected shape deselects it: start clean. (The shapes
    // are in drawing order, by IRI, not in the order they were dropped.)
    const host0 = (await page.locator('.la-diagram-host').boundingBox())!;
    await page.mouse.click(host0.x + host0.width - 40, host0.y + host0.height - 40);
    await shapes.nth(0).click();
    await shapes.nth(1).click({ modifiers: ['Shift'] });

    await page.keyboard.press('ControlOrMeta+c');

    // The right-click menu on an element: cut, copy, duplicate — and, something copied, the three pastes.
    const menu = page.locator('.djs-popup.la-context-menu');
    await shapes.nth(1).click({ button: 'right' });
    await menu.waitFor({ state: 'visible' });
    for (const id of ['cut', 'copy', 'duplicate', 'paste', 'paste-copies', 'paste-references']) {
      expect(await menu.locator(`.la-context-${id}`).count(), id).toBe(1);
    }
    await page.keyboard.press('Escape');

    // Another view: pasted with the pointer over it — the same two elements, placed again.
    await newViewFromList(page, 'Diagram');
    await answerPrompt(page, 'Copies');
    await page.locator('.la-dialog .la-choice-list').waitFor({ state: 'visible' });
    await page.locator('.la-dialog .la-button.primary').click();
    await until(async () => (await model(page)).views.length === 2, 'the second view');
    await onlyTab(page, 'Copies');
    const host = await page.locator('.la-diagram-host').boundingBox();
    await page.mouse.move(host!.x + 300, host!.y + 250);
    await page.keyboard.press('ControlOrMeta+v');
    await until(async () => ((await model(page)).nodesIn['Copies'] ?? []).length === 2, 'the paste');
    let m = await model(page);
    expect(m.actors).toHaveLength(2);
    expect([...m.nodesIn['Copies']].sort()).toEqual([...m.actors].sort());

    // What was pasted is selected: Ctrl/⌘+D duplicates it as new elements; undo takes them back.
    await page.keyboard.press('ControlOrMeta+d');
    await until(async () => (await model(page)).actors.length === 4, 'the duplicate');
    expect((await model(page)).nodesIn['Copies']).toHaveLength(4);
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await model(page)).actors.length === 2, 'undo');

    // Paste as copies, from the keys; undone.
    await page.keyboard.press('ControlOrMeta+Shift+v');
    await until(async () => (await model(page)).actors.length === 4, 'paste as copies');
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await model(page)).actors.length === 2, 'undo');

    // Cut one: out of the view, kept in the model.
    await shapes.nth(0).click();
    await page.keyboard.press('ControlOrMeta+x');
    await until(async () => ((await model(page)).nodesIn['Copies'] ?? []).length === 1, 'the cut');
    m = await model(page);
    expect(m.actors).toHaveLength(2);

    // From the model tree: Copy on the one cut, pasted back with the pointer over the diagram.
    const cut = m.actors.find((iri) => !m.nodesIn['Copies'].includes(iri))!;
    await page.locator(`model-explorer .row[data-iri="${cut}"]`).click({ button: 'right' });
    await page.locator('model-explorer .menu [data-action="copy"]').click();
    await page.mouse.move(host!.x + 500, host!.y + 300);
    await page.keyboard.press('ControlOrMeta+v');
    await until(async () => ((await model(page)).nodesIn['Copies'] ?? []).length === 2, 'the paste from the tree');
    m = await model(page);
    expect(m.actors).toHaveLength(2);
    expect(m.nodesIn['Copies']).toContain(cut);
    findings.push('copy and paste: references into another view, duplicate, paste as copies, undo, cut, copy from the tree: ok');
  }, 120_000);
});

describe('arranging a view', () => {
  it('lays out a diagram from the toolbar — no element over another, in a worker — and undoes it in one step', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const view = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string) => {
        const iri = app.components.elementManager.createElement(AM4 + type, m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x: 200, y: 200, width: 120, height: 55 });
        return iri;
      };
      const actor = make('BusinessActor', 'Clerk');
      const process = make('Process', 'Handle claim');
      const app1 = make('ApplicationComponent', 'Claims app');
      const node = make('Node', 'Server');
      const relate = (type: string, s: string, t: string) => {
        const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + type, sourceIri: s, targetIri: t, modelIri: m }).iri;
        app.components.viewManager.addRelationshipToView(v, r);
      };
      relate('Assignment', actor, process);
      relate('Serving', app1, process);
      relate('Serving', node, app1);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return v as string;
    });
    const boxes = () =>
      page.evaluate((v) => (window as any).__LA_GRAM_APP__.components.viewManager.getNodes(v).map((n: any) => n.bounds), view) as Promise<
        Array<{ x: number; y: number; width: number; height: number }>
      >;
    const overlapping = (bs: Array<{ x: number; y: number; width: number; height: number }>) =>
      bs.some((a, i) => bs.some((b, j) => i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
    const before = await boxes();
    expect(overlapping(before)).toBe(true);

    await page.locator('canvas-toolbar button[data-action="arrange-view"]').click({ timeout: 10_000 });
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible', timeout: 10_000 });
    await dialog.locator('.la-button.primary').click({ timeout: 10_000 });
    await until(async () => !overlapping(await boxes()), 'the layout', 30_000);

    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => JSON.stringify(await boxes()) === JSON.stringify(before), 'undo');
    findings.push('arrange view: laid out with no overlaps, undone in one step: ok');
  }, 120_000);

  it('gives one line a shape from the toolbar’s Line shape menu, the other line staying, and undoes it in one step', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const { view, lines } = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (label: string, x: number, y: number) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x, y, width: 100, height: 50 });
        return iri;
      };
      const general = make('General', 100, 100);
      const detail = make('Detail', 400, 300);
      const other = make('Other', 100, 500);
      const relate = (s: string, t: string) => {
        const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: s, targetIri: t, modelIri: m }).iri;
        app.components.viewManager.addRelationshipToView(v, r);
        return r as string;
      };
      const drawn = [relate(detail, general), relate(detail, other)];
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { view: v as string, lines: drawn };
    });
    const routes = () =>
      page.evaluate(
        ([v, ls]) => (ls as string[]).map((r) => (window as any).__LA_GRAM_APP__.components.viewManager.getLinks(v).find((l: any) => l.relationshipIri === r).waypoints),
        [view, lines] as const,
      ) as Promise<Array<Array<{ x: number; y: number }>>>;
    const before = await routes();
    const button = page.locator('canvas-toolbar button[data-action="line-shape-menu"]');
    expect(await button.isDisabled()).toBe(true);

    await page.evaluate((r) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([r]), lines[0]);
    await until(async () => !(await button.isDisabled()), 'Line shape enabled by the selected line');
    await button.click();
    await page.locator('canvas-toolbar .menu button[data-line-shape="vertical-first"]').click({ timeout: 10_000 });
    // Out of Detail's top, up to General's middle, into its right side.
    const shaped = [{ x: 450, y: 300 }, { x: 450, y: 125 }, { x: 200, y: 125 }];
    await until(async () => JSON.stringify((await routes())[0]) === JSON.stringify(shaped), 'the line shaped');
    expect((await routes())[1]).toEqual(before[1]);

    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => JSON.stringify(await routes()) === JSON.stringify(before), 'undo');
    findings.push('line shape: one line given one bend from the toolbar, the other line staying, undone in one step: ok');
  }, 120_000);
});

describe('the loader', () => {
  it('shows a loader while a large diagram opens from ＋’s list of views, gone once it is drawn (Req 11.13)', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const large = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const m = app.session.modelIri;
      const v = app.session.createView('Diagram', { label: 'Large landscape', open: false });
      for (let i = 0; i < 600; i++) {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label: `C ${i}` }).value;
        app.components.viewManager.addElementToView(v, iri, { x: (i % 30) * 140, y: Math.floor(i / 30) * 80, width: 120, height: 55 });
      }
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return v as string;
    });
    // What was on the page while it opened: the page is held, so watched from inside it.
    await page.evaluate(() => {
      const w = window as any;
      w.__loader = [];
      new MutationObserver(() => {
        const text = document.querySelector('.la-busy .la-busy-text')?.textContent;
        if (text && !w.__loader.includes(text)) w.__loader.push(text);
      }).observe(document.body, { childList: true, subtree: true });
    });
    // In a new tab: the default view's, empty, stays open beside it.
    await openFromList(page, large);
    await until(async () => (await page.locator('.djs-container .djs-shape').count()) === 600, 'the large view drawn');
    await until(async () => (await page.locator('.la-busy').count()) === 0, 'the loader gone');
    expect(await page.evaluate(() => (window as any).__loader)).toEqual(['Opening Large landscape (600 shapes)…']);
    findings.push('loader: shown while a 600-shape view opened from ＋’s list, gone once drawn: ok');
  }, 120_000);
});

describe('the messages in the corner (Req 11.15)', () => {
  it('take two fifths of the window’s height at most: past that the stack scrolls, to the newest, and a message’s × stays in view', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const say = (message: string, level: 'info' | 'warning') =>
      page.evaluate(([text, as]) => (window as any).__LA_GRAM_UI__.report(text, as, { sticky: true }), [message, level] as const);
    const stack = page.locator('.la-toasts');
    const measured = () =>
      stack.evaluate((host) => {
        const box = host.getBoundingClientRect();
        return { top: Math.round(box.top), height: Math.round(box.height), shown: host.clientHeight, all: host.scrollHeight, scrolled: Math.round(host.scrollTop) };
      });
    const window = page.viewportSize()!;
    const lines = (count: number) => Array.from({ length: count }, (_, i) => `${i + 1} names beyond the first in one language (the first is kept).`).join('\n');

    // One short message is as tall as what it says, 16 px from the corner, and nothing scrolls.
    await say('Imported 3 elements, 2 relationships, 1 view.', 'info');
    const short = (await page.locator('.la-toast').first().boundingBox())!;
    expect([Math.round(window.width - short.x - short.width), Math.round(window.height - short.y - short.height)]).toEqual([16, 16]);
    expect((await measured()).all).toBe((await measured()).shown);

    // With a long one, and one taller than the stack may be: the stack stops at two fifths of the window and scrolls,
    // the newest — the last — in view to its end.
    await say(`Not kept: ${lines(12)}`, 'warning');
    await say(`Kept, but exported differently: ${lines(40)}`, 'info');
    const capped = await measured();
    expect(capped.height).toBe(window.height * 0.4);
    expect(capped.all).toBeGreaterThan(capped.shown);
    expect(capped.scrolled).toBe(capped.all - capped.shown);

    // The last message starts above what the stack shows; its × is in view all the same, and closes it.
    const last = page.locator('.la-toast').last();
    expect((await last.boundingBox())!.y).toBeLessThan(capped.top);
    expect((await last.locator('.la-toast-close').boundingBox())!.y).toBeGreaterThanOrEqual(capped.top);
    await last.locator('.la-toast-close').click();
    await until(async () => (await page.locator('.la-toast').count()) === 2, 'the last message closed');

    // The wheel over a message scrolls the stack, though the stack itself takes no click. It moves by the wheel's own
    // distance: la-gram and the browser do not both scroll it.
    await say(`Kept, but exported differently: ${lines(12)}`, 'info');
    const before = await measured();
    expect(before.scrolled).toBeGreaterThan(60);
    const over = (await page.locator('.la-toast').last().boundingBox())!;
    await page.mouse.move(over.x + 40, window.height - 40);
    await page.mouse.wheel(0, -60);
    await until(async () => (await measured()).scrolled < before.scrolled, 'the stack scrolled by the wheel');
    await page.waitForTimeout(300);
    expect((await measured()).scrolled).toBe(before.scrolled - 60);

    // Turned further, the wheel brings the first message back.
    await page.mouse.wheel(0, -before.all);
    await until(async () => (await measured()).scrolled === 0, 'the stack scrolled to its first message');
    expect((await page.locator('.la-toast').first().boundingBox())!.y).toBeGreaterThanOrEqual(before.top);

    // Each closed by its ×, wherever the stack is scrolled to: none is left.
    for (let close = page.locator('.la-toast-close').last(); (await close.count()) > 0; close = page.locator('.la-toast-close').last()) {
      await close.click();
    }
    expect(await page.locator('.la-toast').count()).toBe(0);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('messages: the stack no taller than two fifths of the window, scrolled to the newest, each × in view: ok');
  }, 120_000);
});

describe('the views at once', () => {
  it('opens panes beside and under the pane in use: keys in the pane in use only, the selection outlined in the others, a pane moved by its tab, the dividers by the pointer and the keys (Req 24, WB-20..WB-24)', async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, main] = [app.session.modelIri, app.session.activeViewIri];
      app.session.renameView(main, 'Main');
      const detail = app.session.createView('Diagram', { label: 'Detail', open: false });
      const made = ['Web Shop', 'Payments'].map((label, i) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        for (const v of [main, detail]) app.components.viewManager.addElementToView(v, iri, { x: 80 + i * 220, y: 120, width: 150, height: 70 });
        return iri;
      });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { main, detail, webShop: made[0], payments: made[1] };
    });
    const pane = (id: string) => page.locator(paneSelector(id));
    const shape = (id: string, iri: string) =>
      pane(id).locator(`.djs-shape[data-element-id]`).filter({ has: page.locator(`text=${iri === iris.webShop ? 'Web Shop' : 'Payments'}`) });
    const inUse = async () => (await panes(page)).find((p) => p.inUse)!.id;
    /** *Split › Side by side* or *One above the other*: the new pane's id. */
    const split = async (how: 'side-by-side' | 'stacked') => {
      const count = (await panes(page)).length;
      await page.locator('app-toolbar button[data-menu="split"]').click();
      await page.locator(`app-toolbar .dropdown.split [data-value="${how}"]`).click();
      await until(async () => (await panes(page)).length === count + 1, `a pane more, ${how}`);
      return (await panes(page))[count]!.id;
    };

    const first = (await panes(page))[0]!.id;
    const second = await split('side-by-side');
    await until(async () => {
      const [a, b] = [await paneBox(page, first), await paneBox(page, second)];
      return a.x + a.width <= b.x + 1 && Math.abs(a.y - b.y) < 2 && Math.abs(a.width - b.width) < 10;
    }, 'the panes side by side, half the room each');
    const [a, b] = [await paneBox(page, first), await paneBox(page, second)];
    await until(async () => (await pane(second).locator(SHAPE).count()) === 2 && (await pane(first).locator(SHAPE).count()) === 2, 'both panes drawn');
    expect(await pane(second).getAttribute('class')).toContain('la-pane-in-use');

    // Detail in the second pane, by the open-view command, which opens it in the tab in use (VT-DD-19) — the tree would
    // open it in a tab more (Req 24.13); Web Shop selected there; then Web Shop selected in the first, which is put in use.
    await page.evaluate((view) => (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: view }), iris.detail);
    await until(async () => (await page.locator(paneTabSelector(second)).textContent())?.trim() === 'Detail', 'Detail on the second pane’s tab');
    await shape(second, iris.webShop).click();
    await shape(first, iris.webShop).click();
    expect(await pane(first).getAttribute('class')).toContain('la-pane-in-use');
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.session.activeViewIri)).toBe(iris.main);
    // Sync selection: outlined in the other pane, which keeps its own selection.
    await until(async () => (await pane(second).locator('.djs-element.la-selected-elsewhere').count()) === 1, 'the selection outlined in the other pane');
    // One context pad on the page: the pane in use's.
    expect(await page.locator('.djs-context-pad.open').count()).toBe(1);
    expect(await pane(first).locator('.djs-context-pad.open').count()).toBe(1);
    await session.screenshot('split-view');

    // Delete takes it out of the view in use only: Main loses it, Detail keeps both.
    await page.keyboard.press('Delete');
    await until(async () => (await pane(first).locator(SHAPE).count()) === 1, 'Web Shop out of Main');
    const nodes = await page.evaluate((v) => (window as any).__LA_GRAM_APP__.components.viewManager.getNodes(v.detail).length, iris);
    expect(nodes).toBe(2);
    expect(await pane(second).locator(SHAPE).count()).toBe(2);

    // The divider dragged 200 px to the left.
    const divider = paneDividers(page);
    expect(await divider.count()).toBe(1);
    const d = (await divider.boundingBox())!;
    await page.mouse.move(d.x + d.width / 2, d.y + 100);
    await page.mouse.down();
    await page.mouse.move(d.x + d.width / 2 - 200, d.y + 100, { steps: 5 });
    await page.mouse.up();
    await until(async () => Math.abs(a.width - 200 - (await paneBox(page, first)).width) < 6, 'the first pane 200 px narrower');
    // Focused, → moves it by 5 % of its row (WB-24); a double-click shares the row's room equally.
    const row = b.x + b.width - a.x;
    const narrower = (await paneBox(page, first)).width;
    await divider.focus();
    await page.keyboard.press('ArrowRight');
    await until(async () => Math.abs((await paneBox(page, first)).width - (narrower + 0.05 * row)) < 3, 'the divider 5 % of the row to the right');
    await divider.dblclick();
    await until(async () => Math.abs((await paneBox(page, first)).width - (await paneBox(page, second)).width) < 3, 'the row’s room shared equally');

    // The right-click menu near the pane's right edge opens at the pointer and lies over the pane beside it, which it
    // takes the pointer from: not cut at the pane's edge, nor placed from its corner (Req 24.3).
    const left = await paneBox(page, first);
    const pressed = { x: left.x + left.width - 40, y: left.y + left.height - 100 };
    await page.mouse.click(pressed.x, pressed.y, { button: 'right' });
    const paneMenu = page.locator('.djs-popup.la-context-menu');
    await paneMenu.waitFor({ state: 'visible' });
    const menuBox = (await paneMenu.boundingBox())!;
    expect(Math.abs(menuBox.x - pressed.x)).toBeLessThan(2);
    expect(menuBox.x + menuBox.width).toBeGreaterThan(left.x + left.width + 40);
    const overBeside = await page.evaluate(
      ([x, y]) => Boolean(document.elementFromPoint(x!, y!)?.closest('.djs-popup')),
      [menuBox.x + menuBox.width - 10, menuBox.y + menuBox.height / 2],
    );
    expect(overBeside).toBe(true);
    // diagram-js's menu takes the focus as it is drawn, but hears Esc only from the frame after (its `useEffect`, in
    // `PopupMenuComponent.js`): pressed a few milliseconds after the menu showed, Esc was lost now and then.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.keyboard.press('Escape');
    await paneMenu.waitFor({ state: 'hidden' });

    // Panes and panels stay apart (WB-20): a pane's tab dropped on a panel, and a panel's tab dropped on a pane, move
    // nothing.
    const near = (p: { x: number; y: number; width: number; height: number }, q: typeof p) =>
      Math.abs(p.x - q.x) < 2 && Math.abs(p.y - q.y) < 2 && Math.abs(p.width - q.width) < 2 && Math.abs(p.height - q.height) < 2;
    const [paneBefore, paletteBefore] = [await paneBox(page, second), await panelBox(page, 'palette')];
    await page.locator(paneTabSelector(second)).dragTo(page.locator('palette-panel'));
    await page.locator(panelTabSelector('palette')).dragTo(page.locator(paneSelector(first)));
    // Nothing to wait for: a moment for a move there should not be.
    await page.waitForTimeout(300);
    expect((await panes(page)).map((p) => p.id)).toEqual([first, second]);
    expect(near(await paneBox(page, second), paneBefore)).toBe(true);
    expect(near(await panelBox(page, 'palette'), paletteBefore)).toBe(true);
    expect(await page.locator('la-views button[data-panel="palette"]').count()).toBe(0);

    // One above the other: a pane under the pane in use, the second, taking half its room.
    await shape(second, iris.payments).click();
    expect(await inUse()).toBe(second);
    const third = await split('stacked');
    await until(async () => {
      const [s, t] = [await paneBox(page, second), await paneBox(page, third)];
      return t.y >= s.y + s.height - 2 && Math.abs(t.x - s.x) < 2 && Math.abs(t.height - s.height) < 10;
    }, 'the third pane under the second, half its room');
    await until(async () => (await pane(third).locator(SHAPE).count()) === 2, 'the third pane drawn');

    // Moved by its tab, as a panel is docked: under the first, and in use (WB-20).
    await dockPane(page, third, first, 'bottom');
    expect(await inUse()).toBe(third);
    // Main in it, by the open-view command — the tree would put Main's tab in use, the first (Req 24.13): Payments alone,
    // where Detail has it too.
    await page.evaluate((view) => (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: view }), iris.main);
    await until(async () => (await pane(third).locator(SHAPE).count()) === 1, 'Main in the third pane');

    // Among another's tabs, and open there: in use. The pane now under it is clipped away, its drawing still lying
    // over the open one's: nothing of it is drawn or under the pointer — where it shows Payments, a click reaches the
    // open pane (WB-DD-14).
    await dockPane(page, second, third, 'tabs');
    await until(async () => (await inUse()) === second, 'the pane dropped in use');
    // Dockview lays a moved pane over its new place in the next frame: under the first, which has the row.
    await until(async () => {
      const [upper, moved] = [await paneBox(page, first), await paneBox(page, second)];
      return moved.y >= upper.y + upper.height - 2 && Math.abs(moved.width - upper.width) < 3;
    }, 'the second pane laid over its new place');
    const hidden = await page.evaluate((id) => {
      const shape = [...document.querySelectorAll(`la-views > .la-pane[slot="${id}"] .djs-shape`)].find((s) => s.textContent?.includes('Payments'))!;
      const box = shape.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }, third);
    const under = await page.evaluate(([x, y]) => {
      for (let n: Element | null = document.elementFromPoint(x!, y!); n; n = n.parentElement) if (n.classList.contains('la-pane')) return n.getAttribute('slot');
      return null;
    }, [hidden.x, hidden.y]);
    expect(under).toBe(second);
    const clipped = await page.evaluate((id) => getComputedStyle(document.querySelector('la-views')!.shadowRoot!.querySelector(`slot[name="${id}"]`)!.parentElement!).clipPath, third);
    expect(clipped).toBe('inset(50%)');
    await session.screenshot('split-view-tabs');
    // The other's tab pressed: open and in use.
    await page.locator(paneTabSelector(third)).click();
    await until(async () => (await inUse()) === third, 'the third pane in use by its tab');

    // The pane in use closed by its tab's ×: the one used before it is put in use, its tab open.
    await page.locator(paneCloseSelector(third)).click();
    await until(async () => (await panes(page)).length === 2, 'two panes');
    expect(await inUse()).toBe(second);
    expect(await page.evaluate(() => (window as any).__LA_GRAM_APP__.session.activeViewIri)).toBe(iris.detail);
    // The other closed: one pane, its tab still shown, with no × (Req 24.4).
    await page.locator(paneCloseSelector(first)).click();
    await until(async () => (await panes(page)).length === 1, 'one pane');
    expect(await page.locator(paneTabSelector(second)).isVisible()).toBe(true);
    expect(await page.locator(paneCloseSelector(second)).count()).toBe(0);
    findings.push(
      'views at once: panes beside and under the pane in use, keys in the pane in use only, the selection outlined in the others, a pane moved by its tab and among another’s tabs, the dividers dragged and keyed, closed: ok',
    );
  }, 120_000);

  it('puts a model’s panes back when it is opened again, after a reload (WB-23)', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const main = app.session.activeViewIri;
      app.session.renameView(main, 'Main');
      const detail = app.session.createView('Diagram', { label: 'Detail', open: false });
      return { model: app.session.modelIri as string, main: main as string, detail: detail as string };
    });
    await page.evaluate((v) => (window as any).__LA_GRAM_UI__.split('stacked', v.detail), iris);
    await until(async () => (await panes(page)).length === 2, 'two panes');
    const [upper, lower] = (await panes(page)).map((p) => p.id);
    // The upper in use, its view and the lower's kept, and where they lie.
    await page.locator(paneSelector(upper!)).click({ position: { x: 40, y: 40 } });
    const saved = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel());
    const leave = (dialog: Dialog) => void dialog.accept();
    page.on('dialog', leave);
    await page.reload();
    await waitForAppReady(page);
    page.off('dialog', leave);
    expect((await panes(page)).length).toBe(1);

    await page.evaluate(async (file) => {
      const app = (window as any).__LA_GRAM_APP__;
      await app.openModel(file.text, file.fileName);
    }, saved);
    await until(async () => (await panes(page)).length === 2, 'the two panes back');
    await until(async () => (await panes(page)).every((p) => p.viewIri), 'each on its view');
    expect(await panes(page)).toEqual([
      { id: upper, viewIri: iris.main, inUse: true },
      { id: lower, viewIri: iris.detail, inUse: false },
    ]);
    const [u, l] = [await paneBox(page, upper!), await paneBox(page, lower!)];
    expect(l.y).toBeGreaterThanOrEqual(u.y + u.height - 2);
    expect((await page.locator(paneTabSelector(lower!)).textContent())?.trim()).toBe('Detail');
    findings.push('views at once: a model’s panes put back when it is opened again after a reload, each on its view: ok');
  }, 120_000);

  it('draws a picture in every place that shows it, when it is chosen and when the model is opened again (Req 24.7)', async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    // One view in two places.
    const webShop = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const COMPONENT = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';
      const iri = app.components.elementManager.createElement(COMPONENT, app.session.modelIri, { label: 'Web Shop' }).value as string;
      app.components.viewManager.addElementToView(app.session.activeViewIri, iri, { x: 40, y: 80, width: 200, height: 100 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      (window as any).__LA_GRAM_UI__.split('side-by-side');
      return iri;
    });
    const drawn = async (selector: string) =>
      (await Promise.all((await panes(page)).map((p) => page.locator(`${paneSelector(p.id)} ${selector}`).count()))).join();
    await until(async () => (await drawn(SHAPE)) === '1,1', 'the view drawn in both places');

    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="24" height="16" fill="#1a73e8"/></svg>';
    const panel = page.locator('property-panel');
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), webShop);
    await panel.locator('.vtab[data-tab="image"]').click();
    await panel.locator('.image-file').setInputFiles({ name: 'blue.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    await until(async () => (await drawn('.la-shape-image')) === '1,1', 'the picture in both places');

    const saved = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel());
    const leave = (dialog: Dialog) => void dialog.accept();
    page.on('dialog', leave);
    await page.reload();
    await waitForAppReady(page);
    page.off('dialog', leave);
    await page.evaluate((file) => (window as any).__LA_GRAM_APP__.openModel(file.text, file.fileName), saved);
    await until(async () => (await drawn('.la-shape-image')) === '1,1', 'the picture in both places again');
    expect(session.diagnostics.pageErrors).toEqual([]);
  }, 120_000);

  it('brings a tab not open up to date as it opens: a name changed in the other tab shows there; brought back after a reload, drawn as it opens (Req 24.14)', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, main] = [app.session.modelIri, app.session.activeViewIri];
      app.session.renameView(main, 'Main');
      const webShop = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label: 'Web Shop' }).value;
      app.components.viewManager.addElementToView(main, webShop, { x: 80, y: 120, width: 150, height: 70 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { main: main as string, webShop: webShop as string };
    });
    const shape = (id: string) => page.locator(paneSelector(id)).locator(`.djs-shape[data-element-id="${iris.webShop}"]`);
    const name = async (id: string) =>
      (await shape(id).locator('text tspan').evaluateAll((lines) => lines.map((t) => t.textContent ?? '')))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    const state = (): Promise<Array<{ id: string; inUse: boolean; drawn: boolean; stale: boolean }>> =>
      page.evaluate(() => (window as any).__LA_GRAM_UI__.panes().map((p: any) => ({ id: p.id, inUse: p.inUse, drawn: p.drawn, stale: p.stale })));
    // Main again, in a new tab put in use: the first tab not open.
    await page.evaluate((v) => (window as any).__LA_GRAM_UI__.openInNewTab(v.main), iris);
    await until(async () => (await panes(page)).length === 2, 'a second tab');
    const [first, second] = (await panes(page)).map((p) => p.id);
    await until(async () => (await shape(second!).count()) === 1, 'Main drawn in the second tab');

    // Renamed in its box in the second tab; the first, its tab not open, waits.
    await shape(second!).dblclick();
    const editor = page.locator('.djs-direct-editing-content');
    await editor.waitFor({ state: 'visible' });
    await page.keyboard.type('Shop Front');
    await page.keyboard.press('Enter');
    await editor.waitFor({ state: 'hidden' });
    await until(async () => (await name(second!)) === 'Shop Front', 'the new name in the second tab');
    expect(await name(first!)).toBe('Web Shop');
    expect((await state()).map((p) => p.stale)).toEqual([true, false]);

    // Its tab pressed: in use, the new name there.
    await page.locator(paneTabSelector(first!)).click();
    await until(async () => (await panes(page)).find((p) => p.inUse)?.id === first, 'the first tab in use');
    expect(await name(first!)).toBe('Shop Front');

    // After a reload, the model opened again: its tabs back, the one open drawn, the other as its tab opens.
    const saved = await page.evaluate(() => {
      (window as any).__LA_GRAM_UI__.views.flush();
      return (window as any).__LA_GRAM_APP__.saveModel();
    });
    const leave = (dialog: Dialog) => void dialog.accept();
    page.on('dialog', leave);
    await page.reload();
    await waitForAppReady(page);
    page.off('dialog', leave);
    await page.evaluate(async (file) => {
      await (window as any).__LA_GRAM_APP__.openModel(file.text, file.fileName);
    }, saved);
    await until(async () => (await panes(page)).length === 2, 'the two tabs back');
    await until(async () => (await shape(first!).count()) === 1, 'the tab open drawn');
    expect(await state()).toEqual([
      { id: first, inUse: true, drawn: true, stale: false },
      { id: second, inUse: false, drawn: false, stale: false },
    ]);
    expect(await shape(second!).count()).toBe(0);
    await page.locator(paneTabSelector(second!)).click();
    await until(async () => (await shape(second!).count()) === 1, 'the second tab drawn as it opens');
    expect(await name(second!)).toBe('Shop Front');
    findings.push('views at once: a tab not open brought up to date as it opens; brought back after a reload, drawn as it opens: ok');
  }, 120_000);

  it('shows a relationship reconnected in one diagram at its new element in the other open diagram, and one undo takes both back (Req 4.6)', async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const { elementManager, relationshipManager, viewManager, eventBus } = app.components;
      const [m, main] = [app.session.modelIri, app.session.activeViewIri];
      app.session.renameView(main, 'Main');
      const detail = app.session.createView('Diagram', { label: 'Detail', open: false });
      const made = ['Web Shop', 'Orders', 'Billing'].map((label) => elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value as string);
      const relationship = relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: made[0], targetIri: made[1], modelIri: m }).iri;
      const draw = (view: string, at: number[][], route: number[][]) => {
        made.forEach((iri, i) => viewManager.addElementToView(view, iri, { x: at[i]![0], y: at[i]![1], width: 120, height: 55 }));
        viewManager.addRelationshipToView(view, relationship, route.map(([x, y]) => ({ x, y })));
      };
      draw(main, [[60, 80], [300, 80], [300, 300]], [[180, 107], [300, 107]]);
      draw(detail, [[40, 60], [260, 60], [40, 300]], [[160, 87], [260, 87]]);
      eventBus.emit('model-changed', { origin: 'test' });
      return { detail: detail as string, orders: made[1]!, billing: made[2]!, relationship: relationship as string };
    });
    await page.evaluate((view) => (window as any).__LA_GRAM_UI__.openBeside(view), iris.detail);
    await until(async () => (await panes(page)).length === 2, 'Detail beside Main');
    const [main, detail] = (await panes(page)).map((p) => p.id);
    const pane = (id: string) => page.locator(paneSelector(id));
    const line = (id: string) => pane(id).locator(`.djs-connection[data-element-id="${iris.relationship}"]`);
    /** The points of the line as a diagram draws it. */
    const route = async (id: string) =>
      ((await line(id).locator('.djs-outline').getAttribute('d')) ?? '').replace(/^M\s*/, '').split(/\s*L\s*/).map((point) => point.trim().split(/[\s,]+/).map((n) => Math.round(Number(n))).join(','));
    const both = async () => [await route(main!), await route(detail!)];
    const before = [['180,107', '300,107'], ['160,87', '260,87']];
    await until(async () => JSON.stringify(await both()) === JSON.stringify(before), 'the line drawn in both diagrams');

    // The line is selected in Main, and its end is dragged from Orders to Billing.
    const box = async (iri: string) => (await pane(main!).locator(`.djs-shape[data-element-id="${iri}"] .djs-visual`).boundingBox())!;
    const [orders, billing] = [await box(iris.orders), await box(iris.billing)];
    const end = { x: orders.x, y: orders.y + orders.height / 2 };
    await page.mouse.click(end.x - 40, end.y);
    await until(async () => ((await line(main!).getAttribute('class')) ?? '').includes('selected'), 'the line selected');
    await page.mouse.move(end.x, end.y);
    await page.mouse.down();
    await page.mouse.move(end.x + 30, end.y + 60, { steps: 6 });
    await page.mouse.move(billing.x + billing.width / 2, billing.y + billing.height / 2, { steps: 8 });
    await page.mouse.up();

    // In Detail, Billing is below Web Shop. The line runs straight down to it, not by way of Orders.
    await until(async () => JSON.stringify(await route(detail!)) === JSON.stringify(['100,115', '100,300']), 'the line at its new element in the other diagram');
    expect((await route(main!)).length).toBe(2);
    expect(await route(main!)).not.toEqual(before[0]);
    await session.screenshot('workbench-reconnected-in-two-diagrams');

    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => JSON.stringify(await both()) === JSON.stringify(before), 'the line back in both diagrams');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('views at once: a relationship reconnected in one diagram drawn at its new element in the other; one undo takes both back: ok');
  }, 120_000);

  it('keeps an end of a relationship off an element that its type is not permitted for, and says why (Req 4.10)', async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    // Billing has an access to Invoices. ArchiMate permits an access to a data object, and none to a role.
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const { elementManager, relationshipManager, viewManager, eventBus } = app.components;
      const [m, main] = [app.session.modelIri, app.session.activeViewIri];
      const types = ['ApplicationComponent', 'DataObject', 'Role', 'DataObject'];
      const made = ['Billing', 'Invoices', 'Clerk', 'Receipts'].map((label, i) => elementManager.createElement(AM4 + types[i], m, { label }).value as string);
      const relationship = relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Access', sourceIri: made[0], targetIri: made[1], modelIri: m }).iri;
      const at = [[60, 80], [300, 80], [300, 300], [60, 300]];
      made.forEach((iri, i) => viewManager.addElementToView(main, iri, { x: at[i]![0], y: at[i]![1], width: 120, height: 55 }));
      viewManager.addRelationshipToView(main, relationship, [{ x: 180, y: 107 }, { x: 300, y: 107 }]);
      eventBus.emit('model-changed', { origin: 'test' });
      return { relationship: relationship as string, invoices: made[1]!, clerk: made[2]!, receipts: made[3]! };
    });
    const line = page.locator(`.djs-connection[data-element-id="${iris.relationship}"]`);
    await line.waitFor({ state: 'attached' });
    const targetOf = () => page.evaluate((iri) => (window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationship(iri)?.targetIri as string, iris.relationship);
    const box = async (iri: string) => (await page.locator(`.djs-shape[data-element-id="${iri}"] .djs-visual`).boundingBox())!;
    const selected = async () => ((await line.getAttribute('class')) ?? '').includes('selected');
    /** Selects the line, and drags the end that it has at the element `from` onto the middle of the element `to`. */
    const dragEnd = async (from: string, to: string): Promise<void> => {
      const [here, there] = [await box(from), await box(to)];
      // The line comes to `from` from the left or from above, at the middle of that side.
      const end = from === iris.invoices ? { x: here.x, y: here.y + here.height / 2 } : { x: here.x + here.width / 2, y: here.y };
      const near = from === iris.invoices ? { x: end.x - 40, y: end.y } : { x: end.x, y: end.y - 40 };
      // After an end is refused, the line is still selected, with its handles.
      if (!(await selected())) await page.mouse.click(near.x, near.y);
      await until(selected, 'the line selected');
      await page.mouse.move(end.x, end.y);
      await page.mouse.down();
      await page.mouse.move((end.x + there.x + there.width / 2) / 2, (end.y + there.y + there.height / 2) / 2, { steps: 6 });
      await page.mouse.move(there.x + there.width / 2, there.y + there.height / 2, { steps: 8 });
      await page.mouse.up();
      // diagram-js ignores a click that follows the end of a drag by less than 400 ms.
      await page.waitForTimeout(450);
    };

    // Onto the role: the end stays at Invoices, and la-gram says why.
    await dragEnd(iris.invoices, iris.clerk);
    const said = page.locator('.la-toast.warning .la-toast-text', { hasText: 'Access is not permitted from Application Component to Role.' });
    await said.first().waitFor({ state: 'visible' });
    expect(await said.first().innerText()).toBe(
      'Access is not permitted from Application Component to Role. Permitted: Assignment, Serving, Triggering, Flow, Association, Directed Association.',
    );
    expect(await targetOf()).toBe(iris.invoices);
    await session.screenshot('workbench-end-refused-for-its-type');

    // Onto the other data object: the relationship is moved.
    await dragEnd(iris.invoices, iris.receipts);
    await until(async () => (await targetOf()) === iris.receipts, 'the access moved to the other data object');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('a relationship’s end: refused on an element that its type is not permitted for, with the reason said; moved onto one that it is permitted for: ok');
  }, 120_000);

  it('carries a drag into the pane it reaches: a palette entry, a tree row and what is moved placed in its view; moved back, moved (Req 24.10)', async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, main] = [app.session.modelIri, app.session.activeViewIri];
      app.session.renameView(main, 'Main');
      const detail = app.session.createView('Diagram', { label: 'Detail', open: false });
      const made = ['Web Shop', 'Orders', 'Billing', 'Payments'].map((label, i) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        app.components.viewManager.addElementToView(main, iri, { x: 60 + (i % 2) * 200, y: 80 + Math.floor(i / 2) * 140, width: 150, height: 70 });
        return iri as string;
      });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { main: main as string, detail: detail as string, webShop: made[0]!, orders: made[1]!, billing: made[2]!, payments: made[3]! };
    });
    await page.evaluate((v) => (window as any).__LA_GRAM_UI__.split('side-by-side', v.detail), iris);
    await until(async () => (await panes(page)).length === 2, 'two panes');
    const [first, second] = (await panes(page)).map((p) => p.id) as [string, string];
    const pane = (id: string) => page.locator(paneSelector(id));
    const shape = (id: string, label: string) => pane(id).locator(SHAPE).filter({ hasText: label });
    const inUse = async () => (await panes(page)).find((p) => p.inUse)!.id;
    const nodes = (view: string) =>
      page.evaluate(
        (v) =>
          ((window as any).__LA_GRAM_APP__.components.viewManager.getNodes(v) as any[]).map((n) => ({
            iri: n.elementIri as string,
            ...(n.bounds as { x: number; y: number; width: number; height: number }),
          })),
        view,
      );
    const nodeOf = async (view: string, iri: string) => (await nodes(view)).find((n) => n.iri === iri);
    const useFirst = async () => {
      await pane(first).click({ position: { x: 20, y: 20 } });
      await until(async () => (await inUse()) === first, 'the first pane in use');
    };
    /** Pressed at the middle of `box`, the button held, to `to` — passing the pane in use on the way. */
    const pressAndMove = async (box: { x: number; y: number; width: number; height: number }, to: { x: number; y: number }) => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2, { steps: 4 });
      await page.mouse.move(to.x, to.y, { steps: 16 });
    };
    /** Let go, then past diagram-js's ClickTrap, which swallows the first click within 400 ms of a drop. */
    const letGo = async () => {
      await page.mouse.up();
      await page.waitForTimeout(450);
    };
    await until(async () => (await pane(first).locator(SHAPE).count()) === 4, 'Main drawn in the first pane');
    const b = await paneBox(page, second);

    // A palette entry: the pane it reaches put in use, the entry drawn under the pointer there, and placed there.
    await useFirst();
    await pressAndMove((await page.locator(PALETTE_ACTOR).boundingBox())!, { x: b.x + 160, y: b.y + 150 });
    await until(async () => (await inUse()) === second, 'the pane reached in use');
    expect(await pane(second).locator('.djs-drag-group').count()).toBeGreaterThan(0);
    expect(await pane(first).locator('.djs-drag-group').count()).toBe(0);
    await letGo();
    await until(async () => (await nodes(iris.detail)).length === 1, 'the actor placed in Detail');
    const actor = (await pane(second).locator(SHAPE).first().boundingBox())!;
    expect(Math.abs(actor.x + actor.width / 2 - (b.x + 160))).toBeLessThan(12);
    expect(Math.abs(actor.y + actor.height / 2 - (b.y + 150))).toBeLessThan(12);
    expect(await nodes(iris.main)).toHaveLength(4);

    // A tree row: placed there too.
    await useFirst();
    const row = page.locator(`model-explorer .row[data-iri="${iris.payments}"]`);
    await row.waitFor({ state: 'visible' });
    await pressAndMove((await row.boundingBox())!, { x: b.x + 160, y: b.y + 320 });
    await until(async () => (await inUse()) === second, 'the pane reached in use');
    await letGo();
    await until(async () => Boolean(await nodeOf(iris.detail, iris.payments)), 'Payments placed in Detail');

    // An element moved out of the first pane: placed in the second's view at the size it has in Main, the first keeping
    // it where it was.
    await useFirst();
    const webShopBefore = await nodeOf(iris.main, iris.webShop);
    await pressAndMove((await shape(first, 'Web Shop').boundingBox())!, { x: b.x + 360, y: b.y + 150 });
    await until(async () => (await inUse()) === second, 'the pane reached in use');
    await letGo();
    await until(async () => Boolean(await nodeOf(iris.detail, iris.webShop)), 'Web Shop placed in Detail');
    const webShop = (await nodeOf(iris.detail, iris.webShop))!;
    expect([webShop.width, webShop.height]).toEqual([150, 70]);
    expect(await nodeOf(iris.main, iris.webShop)).toEqual(webShopBefore);

    // Two moved out: placed as pasted, the same elements, the one beside the other as in Main; selected there.
    await useFirst();
    await shape(first, 'Orders').click();
    await shape(first, 'Billing').click({ modifiers: ['Shift'] });
    const [ordersBefore, billingBefore] = [await nodeOf(iris.main, iris.orders), await nodeOf(iris.main, iris.billing)];
    // Their box is 350 by 210: let go low in the pane, clear of what Detail shows by now.
    await pressAndMove((await shape(first, 'Orders').boundingBox())!, { x: b.x + b.width / 2, y: b.y + b.height - 130 });
    await until(async () => (await inUse()) === second, 'the pane reached in use');
    await until(async () => (await pane(second).locator('.djs-drag-group').count()) > 0, 'the two drawn under the pointer');
    await session.screenshot('split-view-drag');
    await letGo();
    await until(async () => Boolean((await nodeOf(iris.detail, iris.orders)) && (await nodeOf(iris.detail, iris.billing))), 'Orders and Billing placed in Detail');
    const [orders, billing] = [(await nodeOf(iris.detail, iris.orders))!, (await nodeOf(iris.detail, iris.billing))!];
    expect([billing.x - orders.x, billing.y - orders.y]).toEqual([billingBefore!.x - ordersBefore!.x, billingBefore!.y - ordersBefore!.y]);
    expect(await nodes(iris.main)).toHaveLength(4);
    const selected = await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris() as string[]);
    expect(new Set(selected)).toEqual(new Set([iris.orders, iris.billing]));
    // Main keeps its selection, given back as the drag left it, without a context pad: one on the page, Detail's.
    expect(await page.locator('.djs-context-pad.open').count()).toBe(1);
    expect(await pane(second).locator('.djs-context-pad.open').count()).toBe(1);

    // Moved over the other pane and back: moved in Main, under the pointer as it was held; nothing placed in Detail.
    await useFirst();
    const inDetail = (await nodes(iris.detail)).length;
    const held = (await shape(first, 'Billing').boundingBox())!;
    const billingInMain = (await nodeOf(iris.main, iris.billing))!;
    await pressAndMove(held, { x: b.x + 100, y: b.y + 100 });
    await until(async () => (await inUse()) === second, 'the pane reached in use');
    await page.mouse.move(held.x + held.width / 2 + 30, held.y + held.height / 2 + 40, { steps: 16 });
    await until(async () => (await inUse()) === first, 'back in the first pane, in use');
    expect(await pane(first).locator('.djs-drag-group').count()).toBeGreaterThan(0);
    await letGo();
    await until(async () => {
      const moved = (await nodeOf(iris.main, iris.billing))!;
      return Math.abs(moved.x - billingInMain.x - 30) < 8 && Math.abs(moved.y - billingInMain.y - 40) < 8;
    }, 'Billing moved by 30, 40 in Main');
    expect(await nodes(iris.detail)).toHaveLength(inDetail);
    expect(await nodes(iris.main)).toHaveLength(4);

    // Esc on the way: nothing placed.
    await useFirst();
    await pressAndMove((await shape(first, 'Web Shop').boundingBox())!, { x: b.x + 360, y: b.y + 320 });
    await until(async () => (await inUse()) === second, 'the pane reached in use');
    await page.keyboard.press('Escape');
    await letGo();
    expect(await nodes(iris.detail)).toHaveLength(inDetail);
    findings.push('views at once: a palette entry, a tree row and what is moved carried into the pane reached and placed in its view; moved back, moved: ok');
  }, 120_000);
});

describe('view tabs (Req 24.4, 24.11, 24.12, 24.16)', () => {
  /** A page with Main, its view renamed, holding Web Shop and Payments; Detail holding Web Shop; People, a catalog. */
  const setUp = async () => {
    const { session, page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const iris = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, main] = [app.session.modelIri, app.session.activeViewIri];
      app.session.renameView(main, 'Main');
      const detail = app.session.createView('Diagram', { label: 'Detail', open: false });
      const people = app.session.createView('Catalog', { label: 'People', open: false });
      const [webShop, payments] = ['Web Shop', 'Payments'].map((label, i) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        app.components.viewManager.addElementToView(main, iri, { x: 80 + i * 220, y: 120, width: 150, height: 70 });
        return iri as string;
      });
      app.components.viewManager.addElementToView(detail, webShop, { x: 80, y: 120, width: 150, height: 70 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { main: main as string, detail: detail as string, people: people as string, webShop: webShop!, payments: payments! };
    });
    const [main] = await panes(page);
    await until(async () => (await page.locator(paneSelector(main!.id)).locator(SHAPE).count()) === 2, 'Main drawn');
    return { session, page, iris, main: main!.id };
  };
  const inUse = async (page: Page) => (await panes(page)).find((p) => p.inUse)?.id;

  it('＋ lists the views and opens one in a new tab after the open one, or brings its tab forward; each tab keeps its zoom, selection and undo', async () => {
    const { session, page, iris, main } = await setUp();
    const pane = (id: string) => page.locator(paneSelector(id));
    /** The pane in use's canvas: its zoom and what is selected in it. */
    const canvasState = () =>
      page.evaluate(() => {
        const canvas = (window as any).__LA_GRAM_UI__.diagramCanvas;
        return { scale: Math.round(canvas.getDiagram().get('canvas').viewbox().scale * 100) / 100, selected: canvas.selectedIris() as string[] };
      });

    // ＋: the views by kind, Main marked as having a tab here, then the three to make.
    await openViewButton(page, main).click();
    const list = page.locator(VIEW_LIST);
    await list.waitFor({ state: 'visible' });
    // As written, not as drawn: the headings are set in capitals.
    expect((await list.locator('.group').allTextContents()).map((t) => t.trim())).toEqual(['Diagrams', 'Catalogs']);
    expect((await list.locator('[data-view] .name').allInnerTexts()).map((t) => t.trim())).toEqual(['Detail', 'Main', 'People']);
    expect(await list.locator(`[data-view="${iris.main}"] .here`).count()).toBe(1);
    expect(await list.locator(`[data-view="${iris.detail}"] .here`).count()).toBe(0);
    expect(await list.locator('[data-make]').count()).toBe(3);
    await session.screenshot('view-tabs-list');
    // Found by typing: Enter opens Detail in a tab after Main's, in use, Main's tab keeping its view.
    await page.keyboard.type('deta');
    expect(await list.locator('[data-view]').count()).toBe(1);
    await page.keyboard.press('Enter');
    await list.waitFor({ state: 'detached' });
    await until(async () => (await panes(page)).length === 2, 'Detail in a tab of its own');
    const detail = (await panes(page)).find((p) => p.viewIri === iris.detail)!.id;
    expect(await inUse(page)).toBe(detail);
    expect(await tabRows(page)).toEqual([[main, detail]]);
    expect((await panes(page)).find((p) => p.id === main)?.viewIri).toBe(iris.main);
    await until(async () => (await pane(detail).locator(SHAPE).count()) === 1, 'Detail drawn');

    // Detail zoomed out, Web Shop selected; then, by its tab, Payments taken out of Main.
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('canvas').zoom(0.6));
    await pane(detail).locator(SHAPE).first().click();
    const left = await canvasState();
    expect(left).toEqual({ scale: 0.6, selected: [iris.webShop] });
    await page.locator(paneTabSelector(main)).click();
    await until(async () => (await inUse(page)) === main, 'Main in use by its tab');
    await pane(main).locator(SHAPE).filter({ hasText: 'Payments' }).click();
    await page.keyboard.press('Delete');
    await until(async () => (await pane(main).locator(SHAPE).count()) === 1, 'Payments out of Main');

    // Back on Detail's tab: as it was left. Back on Main's: its undo is still there.
    await page.locator(paneTabSelector(detail)).click();
    await until(async () => (await inUse(page)) === detail, 'Detail in use by its tab');
    expect(await canvasState()).toEqual(left);
    await page.locator(paneTabSelector(main)).click();
    await until(async () => (await inUse(page)) === main, 'Main in use again');
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await pane(main).locator(SHAPE).count()) === 2, 'Payments back in Main by undo');

    // ＋ on a view with a tab here: that tab brought forward, no tab more.
    await openFromList(page, iris.detail);
    expect((await panes(page)).map((p) => p.id)).toEqual([main, detail]);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('view tabs: ＋ lists the views, opens one in a new tab after the open one or brings its tab forward; each tab keeps its zoom, selection and undo: ok');
  }, 120_000);

  it('a middle-click closes a tab, never the last; Split › All tabs in one place joins the places, closing none', async () => {
    const { page, iris, main } = await setUp();
    // Detail beside Main, and People in a tab after Detail's.
    await page.evaluate((v) => (window as any).__LA_GRAM_UI__.split('side-by-side', v.detail), iris);
    await until(async () => (await panes(page)).length === 2, 'Detail beside Main');
    const detail = (await panes(page)).find((p) => p.viewIri === iris.detail)!.id;
    await openFromList(page, iris.people);
    const people = (await panes(page)).find((p) => p.viewIri === iris.people)!.id;
    expect(await tabRows(page)).toEqual([[main], [detail, people]]);

    // All in one place, the place of the tab in use: its tabs, then the others'; the tab in use still in use.
    await page.locator('app-toolbar button[data-menu="split"]').click();
    await page.locator('app-toolbar .dropdown.split [data-value="join"]').click();
    await until(async () => (await tabRows(page)).length === 1, 'one place');
    expect(await tabRows(page)).toEqual([[detail, people, main]]);
    expect(await inUse(page)).toBe(people);
    expect(await paneDividers(page).count()).toBe(0);

    // A middle-click closes a tab, open or not, in use or not; the last one stays.
    await page.locator(paneTabSelector(main)).click({ button: 'middle' });
    await until(async () => (await panes(page)).length === 2, 'Main’s tab closed');
    expect(await inUse(page)).toBe(people);
    await page.locator(paneTabSelector(people)).click({ button: 'middle' });
    await until(async () => (await panes(page)).length === 1, 'People’s tab closed');
    expect(await inUse(page)).toBe(detail);
    await page.locator(paneTabSelector(detail)).click({ button: 'middle' });
    // Nothing to wait for: a moment for a close there should not be.
    await page.waitForTimeout(300);
    expect((await panes(page)).map((p) => p.id)).toEqual([detail]);
    findings.push('view tabs: a middle-click closes a tab, never the last; all the tabs in one place, none closed: ok');
  }, 120_000);

  it('keeps the tab row where it is on a catalog’s tab; past the row’s room the tabs fold into ∨, ＋ in sight; Tab reaches one tab a place', async () => {
    const { session, page, iris, main } = await setUp();
    const rowTop = async () => (await page.locator(paneTabSelector(main)).boundingBox())!.y;
    const toolbarShown = () => page.locator('canvas-toolbar').evaluate((t) => getComputedStyle(t).visibility);
    const top = await rowTop();

    // People, a catalog: the canvas's toolbar hidden where it is, the row not moved up into its room.
    await openFromList(page, iris.people);
    expect(await toolbarShown()).toBe('hidden');
    expect(await rowTop()).toBe(top);
    await page.locator(paneTabSelector(main)).click();
    await until(async () => (await toolbarShown()) === 'visible', 'the canvas toolbar shown on a diagram’s tab');
    expect(await rowTop()).toBe(top);

    // Ten diagrams more, with long names: the tabs past the row's room are in ∨, and ＋ is in sight after the others.
    const many = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      return Array.from({ length: 10 }, (_, i) => app.session.createView('Diagram', { label: `A diagram with a long name ${i + 1}`, open: false }) as string);
    });
    await page.evaluate(async (v) => {
      for (const iri of v) await (window as any).__LA_GRAM_UI__.openInPlace(iri);
    }, many);
    await until(async () => (await panes(page)).length === 12, 'twelve tabs');
    await page.locator('la-views .dv-tabs-overflow-dropdown-root').waitFor({ state: 'visible' });
    const plus = openViewButton(page, main);
    const [views, box] = [await panelBox(page, 'views'), (await plus.boundingBox())!];
    expect(box.x).toBeGreaterThanOrEqual(views.x);
    expect(box.x + box.width).toBeLessThanOrEqual(views.x + views.width + 0.5);
    const hit = await page.evaluate(
      ([x, y]) => (document.querySelector('la-views')!.shadowRoot!.elementFromPoint(x!, y!) as HTMLElement | null)?.className,
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(hit).toBe('pane-open');
    await session.screenshot('view-tabs-overflow');

    // Tab reaches the open tab of each place, no other; ← → move along the row, Enter opens the tab reached.
    const stops = () => page.locator('la-views .pane-tab[tabindex="0"]').evaluateAll((tabs) => tabs.map((t) => (t as HTMLElement).dataset.pane));
    expect(await stops()).toEqual([await inUse(page)]);
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.split('side-by-side'));
    await until(async () => (await tabRows(page)).length === 2, 'two places');
    const open = (await stops()) as string[];
    expect(open).toHaveLength(2);
    await page.locator(paneTabSelector(open[0]!)).focus();
    await page.keyboard.press('ArrowLeft');
    const reached = await page.evaluate(() => (document.querySelector('la-views')!.shadowRoot!.activeElement as HTMLElement | null)?.dataset.pane);
    expect(reached).toBeDefined();
    expect(reached).not.toBe(open[0]);
    expect((await stops()).sort()).toEqual([reached, open[1]].sort());
    await page.keyboard.press('Enter');
    await until(async () => (await inUse(page)) === reached, 'the tab reached by the keys in use');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('view tabs: the row stays on a catalog’s tab; past its room the tabs in ∨, ＋ in sight; Tab reaches one tab a place: ok');
  }, 120_000);

  it('lays the views over the workspace by a double-click on a tab or ⤢, that place alone; ⊞ All places, a place alone by a double-click; Esc in a drag is the drag’s; ⤡, Esc, a double-click and a reload put everything back; narrow, the side panels covered', async () => {
    const { session, page, iris, main } = await setUp();
    type Box = { x: number; y: number; width: number; height: number };
    const near = (p: Box, q: Box) => (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(p[k] - q[k]) < 2);
    const full = () => isMaximized(page, 'views');
    const shown = async (ids: string[]) => JSON.stringify(await shownPanes(page)) === JSON.stringify(ids);
    // Detail beside Main, People in a tab after Detail's, Detail's tab open there and in use.
    await page.evaluate((v) => (window as any).__LA_GRAM_UI__.split('side-by-side', v.detail), iris);
    await until(async () => (await panes(page)).length === 2, 'Detail beside Main');
    const detail = (await panes(page)).find((p) => p.viewIri === iris.detail)!.id;
    await openFromList(page, iris.people);
    const people = (await panes(page)).find((p) => p.viewIri === iris.people)!.id;
    await page.locator(paneTabSelector(detail)).click();
    await until(async () => (await inUse(page)) === detail, 'Detail in use');
    expect(await tabRows(page)).toEqual([[main], [detail, people]]);
    const before = { main: await paneBox(page, main), detail: await paneBox(page, detail), model: await panelBox(page, 'model'), palette: await panelBox(page, 'palette') };
    /** Every place and panel where it was: the second place's open tab, Detail's or People's, in Detail's box. */
    const putBack = async () => {
      const [, second] = await shownPanes(page);
      return (
        near(await paneBox(page, main), before.main) &&
        near(await paneBox(page, second!), before.detail) &&
        near(await panelBox(page, 'model'), before.model) &&
        near(await panelBox(page, 'palette'), before.palette)
      );
    };

    // A double-click on Main's tab: the views over the whole workspace, the panels hidden, Main's place alone and in use.
    await page.locator(paneTabSelector(main)).dblclick();
    await until(full, 'the views full screen');
    await until(() => shown([main]), 'Main’s place alone');
    expect([await isVisible(page, 'model'), await isVisible(page, 'palette'), await inUse(page)]).toEqual([false, false, main]);
    const workspace = await panelBox(page, 'views');
    expect([Math.round(workspace.x), Math.round(workspace.width)]).toEqual([0, 1600]);
    // The views' dock follows its new size as its `ResizeObserver` reports, before the next frame is drawn.
    await until(async () => (await paneBox(page, main)).width > workspace.width - 4, 'Main’s pane across the workspace');
    // ⤡ pressed in its row, *⊞ All places* beside it.
    expect(await fullScreenButton(page, main).getAttribute('aria-pressed')).toBe('true');
    expect(await allPlacesButton(page).count()).toBe(1);
    await session.screenshot('views-full-screen');

    // Esc while a shape is dragged cancels the drag, and only that: the views stay full screen.
    const webShop = page.locator(paneSelector(main)).locator(SHAPE).filter({ hasText: 'Web Shop' });
    const at = (await webShop.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width / 2 + 120, at.y + at.height / 2 + 60, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // Nothing to wait for: a moment for a change there should not be.
    await page.waitForTimeout(300);
    expect([await full(), await shown([main])]).toEqual([true, true]);
    expect(near((await webShop.boundingBox())!, at)).toBe(true);

    // *⊞ All places*: every place again, sharing the whole workspace, still full screen.
    await allPlacesButton(page).click();
    await until(() => shown([main, detail]), 'every place shown');
    expect([await full(), await allPlacesButton(page).count()]).toEqual([true, 0]);
    // Half the workspace each, as they shared the views before.
    const halves = async () => {
      const [left, right] = [await paneBox(page, main), await paneBox(page, detail)];
      return Math.abs(left.width - right.width) < 3 && Math.abs(left.width + right.width - workspace.width) < 4;
    };
    await until(halves, 'the places sharing the workspace as they shared the views');
    // A double-click on the empty part of Detail's row: its place alone, Detail in use. People's tab pressed: open there,
    // its place still alone.
    await tabRowSpace(page, detail).dblclick();
    await until(() => shown([detail]), 'Detail’s place alone');
    expect(await inUse(page)).toBe(detail);
    await page.locator(paneTabSelector(people)).click();
    await until(async () => (await inUse(page)) === people, 'People in use by its tab');
    expect([await full(), await shown([people])]).toEqual([true, true]);
    // A double-click on People's tab, its place alone: everything put back, every box as it was.
    await page.locator(paneTabSelector(people)).dblclick();
    await until(async () => !(await full()), 'full screen ended by a double-click');
    expect(await shownPanes(page)).toEqual([main, people]);
    await until(putBack, 'every place and panel as it was');

    // ⤢ in Main's row, then ⤡; ⤢ again, then Esc.
    await fullScreenButton(page, main).click();
    await until(async () => (await full()) && (await shown([main])), 'full screen by ⤢, Main’s place alone');
    await fullScreenButton(page, main).click();
    await until(async () => !(await full()), 'full screen ended by ⤡');
    await fullScreenButton(page, people).click();
    await until(async () => (await full()) && (await shown([people])), 'full screen by ⤢, People’s place alone');
    await page.keyboard.press('Escape');
    await until(async () => !(await full()), 'full screen ended by Esc');
    await until(putBack, 'every place and panel as it was again');
    expect(await inUse(page)).toBe(people);

    // Full screen as the page goes, Main's place alone: after a reload, the model opened again, its panes are back, every
    // place shown, and the views are not full screen.
    await page.locator(paneTabSelector(main)).dblclick();
    await until(() => shown([main]), 'Main’s place alone again');
    const saved = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel());
    const leave = (dialog: Dialog) => void dialog.accept();
    page.on('dialog', leave);
    await page.reload();
    await waitForAppReady(page);
    page.off('dialog', leave);
    expect([await full(), await isVisible(page, 'model')]).toEqual([false, true]);
    await page.evaluate(async (file) => {
      await (window as any).__LA_GRAM_APP__.openModel(file.text, file.fileName);
    }, saved);
    await until(async () => (await panes(page)).length === 3, 'the three panes back');
    expect(await tabRows(page)).toEqual([[main], [detail, people]]);
    expect([await full(), await inUse(page), await shownPanes(page)]).toEqual([false, main, [main, people]]);

    // Narrow, the tree lying over the views: full screen covers it, and Esc shows it again.
    await resizeWindow(page, 900, 900);
    await page.locator('app-toolbar button[data-command="toggle-explorer"]').click();
    await until(() => isVisible(page, 'model'), 'the tree over the views');
    await fullScreenButton(page, people).click();
    await until(full, 'the views full screen, narrow');
    expect([await isShown(page, 'model'), await isVisible(page, 'model'), await page.locator('model-explorer').isVisible()]).toEqual([true, false, false]);
    await page.keyboard.press('Escape');
    await until(async () => !(await full()) && (await page.locator('model-explorer').isVisible()), 'the tree over the views again');
    await resizeWindow(page, 1600, 1000);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push(
      'views full screen: a double-click on a tab and ⤢, a place alone; ⊞ All places; a place alone by a double-click on its row; Esc in a drag kept; ⤡, Esc, a double-click and a reload put back; narrow, the tree covered: ok',
    );
  }, 180_000);

  it('undo in one tab keeps an element that it drew when another tab has placed the element since, takes its box off the diagram, and says so (Req 24.7)', async () => {
    // The steps are those of the guide's *Undo after a change from elsewhere*, on the guide's example model.
    const { session, page } = await openPage();
    const text = await readFile(path.join(PROJECT_ROOT, 'docs-site', 'examples', 'shop.ttl'), 'utf8');
    const opening = page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'shop.ttl'), text);
    const replace = page.locator('.la-dialog .la-button.primary');
    if (await replace.isVisible({ timeout: 2_000 }).catch(() => false)) await replace.click();
    await opening;
    const SHOP = 'How the shop serves its customers';
    await until(async () => {
      const m = await model(page);
      return m.views.find((v) => v.label === SHOP)?.iri === m.activeView;
    }, 'the diagram of the example in use');
    const [shop] = await panes(page);
    const pane = (id: string) => page.locator(paneSelector(id));
    const inUse = async () => (await panes(page)).find((p) => p.inUse)?.id;
    const drawn = (await model(page)).nodesIn[SHOP]!;
    await until(async () => (await pane(shop!.id).locator(SHAPE).count()) >= drawn.length, 'the diagram drawn');
    const shapes = await pane(shop!.id).locator(SHAPE).count();
    // The example has two Business Actors already: Customer and Shop team.
    const actors = (await model(page)).actors;

    // 1. Business Actor clicked in the palette, then an empty part of the canvas: a new element, one step of this tab.
    const empty = await page.evaluate(() => {
      const host = document.querySelector('.la-diagram-host')!.getBoundingClientRect();
      const taken = [...document.querySelectorAll('.djs-container .djs-shape, .djs-container .djs-connection')].map((e) => e.getBoundingClientRect());
      for (let y = host.top + 60; y < host.bottom - 60; y += 20) {
        for (let x = host.left + 100; x < host.right - 100; x += 20) {
          if (taken.every((t) => x + 100 < t.left || x - 100 > t.right || y + 60 < t.top || y - 60 > t.bottom)) return { x, y };
        }
      }
      return undefined;
    });
    expect(empty).toBeDefined();
    await page.locator(PALETTE_ACTOR).click();
    await page.mouse.move(empty!.x - 20, empty!.y, { steps: 4 });
    await page.mouse.move(empty!.x, empty!.y, { steps: 4 });
    await page.mouse.click(empty!.x, empty!.y);
    await until(async () => (await model(page)).actors.length === actors.length + 1, 'the new Business Actor');
    const actor = (await model(page)).actors.find((iri) => !actors.includes(iri))!;
    await until(async () => (await pane(shop!.id).locator(SHAPE).count()) === shapes + 1, 'its box drawn');

    // 2. ＋ › New diagram…, OK to its name and to its viewpoint: a tab of its own. The actor dragged onto it from the tree.
    await newViewFromList(page, 'Diagram');
    await page.locator('.la-dialog input.la-input').waitFor({ state: 'visible' });
    await page.locator('.la-dialog .la-button.primary').click();
    await page.locator('.la-dialog .la-choice-list').waitFor({ state: 'visible' });
    await page.locator('.la-dialog .la-button.primary').click();
    await until(async () => (await panes(page)).length === 2, 'the new diagram in a tab of its own');
    const made = (await panes(page)).find((p) => p.id !== shop!.id)!;
    const NEW = (await model(page)).views.find((v) => v.iri === made.viewIri)!.label;
    expect(NEW).toBe('New diagram');
    const row = page.locator(`model-explorer .row[data-iri="${actor}"]`);
    await row.scrollIntoViewIfNeeded();
    const from = (await row.boundingBox())!;
    const host = (await pane(made.id).locator('.la-diagram-host').boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(host.x + 300, host.y + 200, { steps: 12 });
    await page.mouse.up();
    await until(async () => ((await model(page)).nodesIn[NEW] ?? []).includes(actor), 'the actor placed on the new diagram');

    // 3. The first tab clicked, and Undo: the box leaves the diagram, the actor stays in the model, in the tree and on the
    //    new diagram, and a message says why.
    await page.locator(paneTabSelector(shop!.id)).click();
    await until(async () => (await inUse()) === shop!.id, 'the first tab in use');
    await page.keyboard.press('ControlOrMeta+z');
    await until(async () => (await pane(shop!.id).locator(SHAPE).count()) === shapes, 'the box of the actor off the diagram');
    await page.locator('.la-toast.info', { hasText: '“Business Actor” was kept, because something else uses it by now.' }).waitFor({ state: 'visible' });
    const kept = await model(page);
    expect(kept.actors).toContain(actor);
    expect(kept.nodesIn[SHOP]).toEqual(drawn);
    expect(kept.nodesIn[NEW]).toEqual([actor]);
    expect(await row.count()).toBe(1);
    await session.screenshot('undo-kept-what-another-tab-uses');

    // Redo draws the box on the first diagram again, and the new diagram keeps the box that it has.
    await page.keyboard.press('ControlOrMeta+y');
    await until(async () => (await pane(shop!.id).locator(SHAPE).count()) === shapes + 1, 'the box of the actor on the diagram again');
    const again = await model(page);
    expect(again.nodesIn[SHOP]).toEqual([...drawn, actor]);
    expect(again.nodesIn[NEW]).toEqual([actor]);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('view tabs: undo keeps an element that another tab has placed since, takes its box off the diagram and says so; redo draws the box again: ok');
  }, 120_000);

  it('paints the arrowheads of a diagram while another diagram with the same lines is hidden: behind its tab, by ⤢ on its place, or by a catalog in its tab (Req 2.17)', async () => {
    const { session, page, iris, main } = await setUp();
    // Web Shop triggers Payments, on Main and on Detail: two canvases that draw the same line, with the same arrowhead.
    await page.evaluate((v) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { viewManager: views, relationshipManager: relationships, eventBus } = app.components;
      views.addElementToView(v.detail, v.payments, { x: 300, y: 120, width: 150, height: 70 });
      const triggering = relationships.createQualifiedRelationship({
        typeIri: 'https://meta.linked.archi/archimate4/onto#Triggering',
        sourceIri: v.webShop,
        targetIri: v.payments,
        modelIri: app.session.modelIri,
      });
      for (const view of [v.main, v.detail]) views.addRelationshipToView(view, triggering.iri);
      eventBus.emit('model-changed', { origin: 'test' });
    }, iris);
    /**
     * Whether the arrowhead of the line in `pane` is painted. The SVG is the same when it is not, so this looks at the
     * screen: a box at the end of the line has many more dark pixels than a box at its middle, which has the bare line.
     */
    const arrowhead = async (pane: string): Promise<boolean> => {
      // Away from the diagram, so that nothing is highlighted under the pointer.
      await page.mouse.move(2, 2);
      const line = page.locator(paneSelector(pane)).locator('.la-connection');
      if ((await line.count()) !== 1) return false;
      const points = await line.evaluate((element) => {
        const drawn = element as unknown as SVGPolylineElement;
        return [0.5, 1].map((part) => {
          const { x, y } = drawn.getPointAtLength(drawn.getTotalLength() * part).matrixTransform(drawn.getScreenCTM()!);
          return { x, y };
        });
      });
      const [middle, end] = await Promise.all(
        points.map(async ({ x, y }) => {
          const png = await page.screenshot({ clip: { x: Math.round(x) - 12, y: Math.round(y) - 8, width: 12, height: 16 } });
          return page.evaluate(async (data) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const canvas = document.createElement('canvas');
            [canvas.width, canvas.height] = [image.width, image.height];
            const context = canvas.getContext('2d')!;
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(0, 0, image.width, image.height).data;
            let dark = 0;
            for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! + pixels[i + 1]! + pixels[i + 2]! < 200) dark++;
            return dark;
          }, png.toString('base64'));
        }),
      );
      return end! > middle! + 20;
    };
    const paneOf = async (view: string) => (await panes(page)).find((p) => p.viewIri === view)!.id;
    await until(() => arrowhead(main), 'the arrowhead on Main, the only tab');

    // Detail in a tab after Main's: Main is hidden behind it.
    await openFromList(page, iris.detail);
    const tab = await paneOf(iris.detail);
    await until(() => arrowhead(tab), 'the arrowhead on Detail, in front of Main');

    // That tab closed and Detail opened beside Main, then Detail's place alone in full screen: Main is hidden there too.
    await page.locator(paneTabSelector(tab)).click({ button: 'middle' });
    await until(async () => (await panes(page)).length === 1, 'Detail’s tab closed');
    await page.evaluate((v) => (window as any).__LA_GRAM_UI__.split('side-by-side', v), iris.detail);
    await until(async () => (await panes(page)).length === 2, 'Detail beside Main');
    const detail = await paneOf(iris.detail);
    await until(async () => (await arrowhead(main)) && (await arrowhead(detail)), 'the arrowheads on Main and on Detail, side by side');
    await page.locator(paneTabSelector(detail)).dblclick();
    await until(async () => (await shownPanes(page)).length === 1, 'Detail’s place alone');
    await until(() => arrowhead(detail), 'the arrowhead on Detail, full screen');
    await page.locator(paneTabSelector(detail)).dblclick();
    await until(async () => (await shownPanes(page)).length === 2, 'both places again');

    // People, a catalog, in Main's tab: the canvas that drew Main stays in the page, not displayed.
    await page.locator(paneTabSelector(main)).click();
    await until(async () => (await inUse(page)) === main, 'Main in use');
    await page.evaluate((people) => (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: people }), iris.people);
    await until(async () => (await panes(page)).find((p) => p.id === main)?.viewIri === iris.people, 'People in Main’s tab');
    expect(await page.locator(paneSelector(main)).locator('.la-diagram-host').isVisible()).toBe(false);
    await until(() => arrowhead(detail), 'the arrowhead on Detail, beside People');
    await session.screenshot('line-ends-beside-a-catalog');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('view tabs: a diagram’s arrowheads painted while another with the same lines is hidden, behind its tab, by ⤢ or by a catalog in its tab: ok');
  }, 120_000);
});

describe('drawing order', () => {
  it('sends a shape behind another from the toolbar’s Order menu, and it stays behind once saved and opened again', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      for (const [label, x] of [['Lower', 200], ['Upper', 260]] as const) {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        app.components.viewManager.addElementToView(v, iri, { x, y: 200, width: 160, height: 80 });
      }
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    });
    /** The shapes' names in the order their graphics are painted: the last on top. */
    const painted = () =>
      page.evaluate(() => {
        const registry = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry');
        return [...document.querySelectorAll('.la-diagram-host .djs-element.djs-shape')]
          .map((g) => registry.get(g.getAttribute('data-element-id'))?.businessObject?.label as string | undefined)
          .filter((label) => label === 'Lower' || label === 'Upper');
      });
    const iriOf = (label: string) =>
      page.evaluate((l) => {
        const registry = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry');
        return registry.getAll().find((e: any) => e.businessObject?.kind === 'element' && e.businessObject?.label === l)?.businessObject?.iri as string;
      }, label);
    // Whichever is on top now — the IRIs decide — is sent behind the other.
    const [, top] = await painted();
    const bottom = top === 'Upper' ? 'Lower' : 'Upper';
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), await iriOf(top!));
    const button = page.locator('canvas-toolbar button[data-action="order-menu"]');
    await until(async () => !(await button.isDisabled()), 'Order enabled by the selection');
    await button.click();
    await page.locator('canvas-toolbar .menu button[data-order="back"]').click({ timeout: 10_000 });
    await until(async () => JSON.stringify(await painted()) === JSON.stringify([top, bottom]), 'sent behind');

    // Saved and opened again: still behind.
    const text = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel('turtle').text as string);
    expect(text).toContain('arch-vis:zOrder');
    const opening = page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'ordered.ttl'), text);
    const dialog = page.locator('.la-dialog .la-button.primary');
    if (await dialog.isVisible({ timeout: 2_000 }).catch(() => false)) await dialog.click();
    await opening;
    await until(async () => (await painted()).length === 2, 'the model opened again');
    expect(await painted()).toEqual([top, bottom]);
    findings.push('drawing order: sent behind from the toolbar, kept through a save and an open: ok');
  }, 120_000);
});

describe('lines from an ArchiMate exchange file (AX-5, AX-7)', () => {
  it('leave their elements where the file’s author drew them: straight across or straight up or down, or at a corner', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    // The ArchiMate converter's output of a file laying out one case of each.
    const text = await readFile(path.join(PROJECT_ROOT, 'src/__tests__/fixtures/converters/archimate-line-ends.trig'), 'utf8');
    const opening = page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'line-ends.trig'), text);
    const dialog = page.locator('.la-dialog .la-button.primary');
    if (await dialog.isVisible({ timeout: 2_000 }).catch(() => false)) await dialog.click();
    await opening;
    /** Each line drawn, by its connection's id: its points, whole. */
    const drawn = () =>
      page.evaluate(() => {
        const registry = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry');
        const lines: Record<string, string[]> = {};
        for (const e of registry.getAll()) {
          const link = e.businessObject?.linkIri ?? e.businessObject?.iri;
          if (!e.waypoints || typeof link !== 'string' || !link.includes('#link-')) continue;
          lines[link.split('#link-')[1]] = e.waypoints.map((p: { x: number; y: number }) => `${Math.round(p.x)},${Math.round(p.y)}`);
        }
        return lines;
      });
    const cases = ['c-bend', 'c-corner', 'c-vertical', 'c-horizontal', 'c-two-bends', 'c-note', 'c-on-line'];
    await until(async () => {
      const now = await drawn();
      return cases.every((c) => c in now);
    }, 'the lines drawn');
    const lines = await drawn();
    expect(lines['c-bend']).toEqual(['816,494', '468,494', '468,475']);
    expect(lines['c-corner']).toEqual(['960,521', '960,578', '504,575']);
    expect(lines['c-vertical']).toEqual(['936,324', '936,241']);
    expect(lines['c-horizontal']).toEqual(['876,105', '504,105']);
    expect(lines['c-two-bends']).toEqual(['912,241', '912,276', '480,276', '480,247']);
    expect(lines['c-note']).toEqual(['250,360', '384,420']);
    expect(lines['c-on-line'].slice(0, 2)).toEqual(['690,600', '690,560']);
    findings.push('lines from an exchange file: drawn from the ends the converter placed: ok');
  }, 120_000);
});

describe('the ArchiMate exchange export (AX-12, AX-18)', () => {
  it('exports an imported file from the File menu, and that file imported draws the same views', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const bar = page.locator('app-toolbar');
    const file = () => bar.locator('button[data-menu="file"]').click();

    // The ArchiMate 4.0 model it starts with: exported in the draft ArchiMate 4 exchange format, whose module is on
    // unless switched off (Req 13.12, 13.19; AX4-2).
    await file();
    const entry = bar.locator('button[data-command="export-archimate"]');
    expect(await entry.isDisabled()).toBe(false);
    /** *File › Settings… › Modules*, from the open File menu: the draft's module switched, and the menu open again. */
    const switchDraft = async (on: boolean) => {
      await bar.locator('button[data-command="settings"]').click();
      const dialog = page.locator('.la-dialog');
      await dialog.locator('.la-form-tab', { hasText: 'Modules' }).click();
      const box = dialog.locator('input[name="modules.archimate4-exchange"]');
      expect(await box.isChecked()).toBe(!on);
      await box.setChecked(on);
      await dialog.locator('.la-button.primary').click();
      await dialog.waitFor({ state: 'detached' });
      await file();
    };
    // Switched off: greyed out, saying how to switch it on.
    await switchDraft(false);
    expect([await entry.isDisabled(), await entry.getAttribute('title')]).toEqual([
      true,
      'The ArchiMate 4 exchange format is a draft, read and written as a test feature: switch on “ArchiMate 4 exchange (draft)” in File › Settings… › Modules.',
    ]);
    await switchDraft(true);
    expect(await entry.isDisabled()).toBe(false);
    await page.keyboard.press('Escape');

    /** *File › Import ArchiMate exchange…* of `text`, named `name`. */
    const importFile = async (name: string, text: string) => {
      await file();
      const chooser = page.waitForEvent('filechooser');
      await bar.locator('button[data-command="import-archimate"]').click();
      const anyway = page.locator('.la-dialog .la-button.primary');
      if (await anyway.isVisible({ timeout: 1_000 }).catch(() => false)) await anyway.click();
      await (await chooser).setFiles({ name, mimeType: 'application/xml', buffer: Buffer.from(text) });
    };
    /** Each view, by name: its nodes' bounds and its lines' routes, by the identifier after `#`. */
    const drawn = () =>
      page.evaluate(() => {
        const views = (window as any).__LA_GRAM_APP__.components.viewManager;
        const local = (iri: string) => iri.slice(iri.indexOf('#') + 1);
        const sorted = (entries: Array<[string, unknown]>) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
        return sorted(
          views.getViews().map((v: { iri: string; label: string }) => [
            v.label,
            {
              nodes: sorted(views.getNodes(v.iri).map((n: { nodeIri: string; bounds: unknown }) => [local(n.nodeIri), n.bounds])),
              lines: sorted(views.getLinks(v.iri).map((l: { linkIri: string; waypoints: unknown }) => [local(l.linkIri), l.waypoints])),
            },
          ]),
        );
      });

    const original = await readFile(path.join(PROJECT_ROOT, 'src/__tests__/fixtures/archimate-roundtrip.xml'), 'utf8');
    await importFile('archimate-roundtrip.xml', original);
    await until(async () => Object.keys(await drawn()).length === 2, 'the file imported');
    const first = await drawn();

    // Now an ArchiMate 3.2 model: exported as a download, named after it.
    await file();
    expect(await entry.isDisabled()).toBe(false);
    const [download] = await Promise.all([page.waitForEvent('download'), entry.click()]);
    expect(download.suggestedFilename()).toBe('Shop.xml');
    const exported = await readFile((await download.path())!, 'utf8');
    expect(exported).toContain('<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"');

    // The download imported: the same views, each node where it was, each line on its route.
    await importFile('Shop.xml', exported);
    await until(async () => JSON.stringify(await drawn()) === JSON.stringify(first), 'the exported file imported');
    expect(await drawn()).toEqual(first);
    findings.push('ArchiMate exchange export: exported, imported again, drawn alike: ok');
  }, 120_000);
});

describe('the profiles of a file of the ArchiMate 4 draft (AX4-12)', () => {
  it('are the model’s own once imported: said after the import, among the types, drawn above a concept’s name, and its attributes in Properties, a relationship’s too', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const bar = page.locator('app-toolbar');
    await bar.locator('button[data-menu="file"]').click();
    const chooser = page.waitForEvent('filechooser');
    await bar.locator('button[data-command="import-archimate"]').click();
    const anyway = page.locator('.la-dialog .la-button.primary');
    if (await anyway.isVisible({ timeout: 1_000 }).catch(() => false)) await anyway.click();
    const text = await readFile(path.join(PROJECT_ROOT, 'src/__tests__/fixtures/archimate4-roundtrip.xml'), 'utf8');
    await (await chooser).setFiles({ name: 'parcels.xml', mimeType: 'application/xml', buffer: Buffer.from(text) });
    await page.locator('.la-toast', { hasText: 'Imported 45 elements, 19 relationships, 2 views, 2 folders, 4 profiles.' }).waitFor({ state: 'visible', timeout: 30_000 });
    // Every one imported: nothing more to say.
    expect(await page.locator('.la-toast', { hasText: 'Not imported' }).count()).toBe(0);
    // The model keeps all the file holds, a property's value in its language too (AX-35): nothing is said not kept.
    expect(await page.locator('.la-toast', { hasText: 'Not kept' }).count()).toBe(0);

    const { model, orders, handle } = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const model = app.session.modelIri as string;
      const orders = app.components.viewManager.getViews().find((v: { label: string }) => v.label === 'Orders').iri as string;
      return { model, orders, handle: `${model.replace(/model$/, '')}element/id-handle` };
    });
    // The view of processes, whose viewpoint offers a process: the specialization among the element types, by its
    // name, where a process is; the profile that is none, a class beside a concept's type, not among them.
    await page.evaluate((view) => (window as any).__LA_GRAM_APP__.session.openView(view), orders);
    const online = `${model}/profile/pr-online/Process`;
    const item = page.locator(`palette-panel .palette-item[data-iri="${online}"]`);
    await until(async () => (await item.count()) === 1, 'the specialization in the palette');
    expect((await item.innerText()).trim()).toBe('Online order');
    const groupOf = (iri: string) =>
      page.evaluate(
        (type) => (window as any).__LA_GRAM_UI__.palettePanel.palette.elementGroups.find((g: any) => g.elements.some((e: any) => e.iri === type))?.category as string,
        iri,
      );
    expect(await groupOf(online)).toBe(await groupOf('https://meta.linked.archi/archimate4/onto#Process'));
    expect(await page.locator(`palette-panel .palette-item[data-iri="${model}/profile/pr-leased"]`).count()).toBe(0);

    // A concept of it: drawn as a process, its specialization's name above its own.
    const shapeOf = (iri: string) =>
      page.evaluate((element) => {
        const registry = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry');
        return registry.getAll().find((e: any) => e.businessObject?.kind === 'element' && e.businessObject?.iri === element)?.id as string | undefined;
      }, iri);
    await until(async () => (await shapeOf(handle)) !== undefined, 'the Orders view drawn');
    const lines = page.locator(`.djs-shape[data-element-id="${await shapeOf(handle)}"] .la-shape-label tspan`);
    await until(async () => (await lines.allTextContents()).join(' | ') === '«Online order» | Handle order', 'the specialization’s name above the concept’s');

    // Its attribute among its properties: one of the enumeration's literals, by name.
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), handle);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="properties"]').click();
    const priority = panel.locator(`.pane li.property-row[data-predicate="${model}/attribute/pd-priority"]`);
    await until(async () => (await priority.count()) === 1, 'the attribute’s row');
    expect((await priority.locator('.property-label').innerText()).trim().split('\n')[0]).toBe('Priority');
    expect((await priority.locator('select option').allInnerTexts()).map((o) => o.trim()).filter((o) => o === 'High' || o === 'Low')).toEqual(['High', 'Low']);
    expect(await priority.locator('select').inputValue()).toBe(`${model}/enumeration/td-priority/high`);
    // The identifier its file gave it, kept beside its IRI: a property of its own, which an export writes (AX-29).
    const identifier = panel.locator('.pane li.property-row[data-predicate="http://purl.org/dc/terms/identifier"]');
    await until(async () => (await identifier.count()) === 1, 'the identifier’s row');
    expect((await identifier.locator('.property-label').innerText()).trim().split('\n')[0]).toBe('Identifier');
    expect(await identifier.locator('input, textarea').first().inputValue()).toBe('id-handle');

    // A relationship of a profile that is none, a class beside its type's: drawn as a flow, named a flow when it is
    // selected, and its profile's attribute among its properties, a date.
    const flow = `${model.replace(/model$/, '')}relationship/id-flow`;
    const FLOW = 'https://meta.linked.archi/archimate4/onto#Flow';
    const drawnAs = await page.evaluate((relationship) => {
      const registry = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry');
      return registry.getAll().find((e: any) => e.businessObject?.kind === 'relationship' && e.businessObject?.iri === relationship)?.businessObject.typeIri as string | undefined;
    }, flow);
    expect(drawnAs).toBe(FLOW);
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), flow);
    const chip = panel.locator('.type-chip');
    await until(async () => (await chip.getAttribute('title').catch(() => null)) === FLOW, 'the flow selected, named by its type');
    expect((await chip.innerText()).trim()).toBe('Flow');
    const auditedOn = panel.locator(`.pane li.property-row[data-predicate="${model}/attribute/pd-audited-on"]`);
    await until(async () => (await auditedOn.count()) === 1, 'the relationship’s attribute’s row');
    expect((await auditedOn.locator('.property-label').innerText()).trim().split('\n')[0]).toBe('Audited on');
    expect(await auditedOn.locator('input').first().inputValue()).toBe('2026-11-30');
    await session.screenshot('archimate4-profiles-imported');

    // Model settings lists them, with the file's property definitions and its list of values, to read (Req 2.29): a
    // profile for two types once, as the import counted it.
    await page.evaluate(() => { void (window as any).__LA_GRAM_UI__.runCommand({ command: 'model-settings' }); });
    const settings = page.locator('.la-dialog[aria-label="Model settings"]');
    await settings.waitFor({ state: 'visible' });
    // After the dialog's other parts: the Git module's is before it.
    expect(await settings.locator('.la-form-section-title').allInnerTexts()).toEqual(['Git', 'Definitions']);
    const section = settings.locator('.la-form-section', { has: page.locator('.la-form-section-title', { hasText: 'Definitions' }) });
    expect((await section.locator('.la-dialog-hint').innerText()).trim()).toBe(
      'What this model defines for itself and keeps in its file: 4 profiles, 6 property definitions and 1 list of values. Listed to read: nothing here changes them.',
    );
    const definitions = settings.locator('own-definitions-list');
    const cells = async (kind: string) => {
      const rows = definitions.locator(`table[data-kind="${kind}"] tbody tr`);
      const all: string[][] = [];
      for (let i = 0; i < (await rows.count()); i++) all.push((await rows.nth(i).locator('td').allInnerTexts()).map((cell) => cell.trim()));
      return all;
    };
    expect((await definitions.locator('h3').allInnerTexts()).map((heading) => heading.trim().toLowerCase())).toEqual([
      'profiles (4)',
      'property definitions (6)',
      'lists of values (1)',
    ]);
    expect(await cells('profiles')).toEqual([
      ['Audited', 'for Access or Flow', '3'],
      ['Leased', 'for Equipment or Facility', '2'],
      ['Logged', 'a kind of Access or Read Access', '2'],
      ['Online order', 'a kind of Process or Serving', '2'],
    ]);
    expect(await cells('properties')).toEqual([
      ['Audited on', 'date', 'Audited', '1'],
      ['Cost', 'whole number', 'no profile', '1'],
      ['Lease end', 'date', 'Leased', '1'],
      ['Monthly rent', 'number', 'Leased', '1'],
      ['Owner', 'text', 'no profile', '1'],
      ['Priority', 'one of Priority', 'Online order', '1'],
    ]);
    expect(await cells('lists')).toEqual([['Priority', 'High, Low']]);
    // Within the dialog, whose width its tables keep to.
    const [dialogBox, listBox] = [(await settings.boundingBox())!, (await definitions.boundingBox())!];
    expect(listBox.x).toBeGreaterThanOrEqual(dialogBox.x);
    expect(listBox.x + listBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width);
    await session.screenshot('model-settings-definitions');
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });

    // The file's property definitions of no profile are offered for a concept that has neither, marked as the model's,
    // and one picked is a value of its definition (Req 3.44): its pair says the definition's identifier.
    const intake = `${model.replace(/model$/, '')}element/id-intake`;
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), intake);
    await until(async () => (await panel.locator('.type-chip').innerText().catch(() => '')).trim() === 'Service', 'Order intake selected');
    await panel.locator('.vtab[data-tab="properties"]').click();
    await panel.locator('button.add-property').click();
    const picker = panel.locator('.add-row property-picker');
    await picker.locator('input').focus();
    const CUSTOM = 'https://schema.org/additionalProperty';
    const option = (name: string) => picker.locator(`.list .option[data-iri="${CUSTOM} ${name}"]`);
    await until(async () => (await option('Cost').count()) === 1, 'Cost offered');
    expect(await option('Owner').locator('.note').innerText()).toBe('defined by this model');
    expect(await option('Cost').locator('.note').innerText()).toBe('defined by this model');
    await session.screenshot('property-picker-defined-by-model');
    await option('Owner').click();
    await panel.locator('.add-row .new-value').fill('Intake desk');
    await panel.locator('.add-row .new-value').press('Enter');
    await panel.locator('.add-row').waitFor({ state: 'detached' });
    const said = () =>
      page.evaluate(
        ([subject, custom]) => {
          const store = (window as any).__LA_GRAM_APP__.components.store;
          const node = (value: string) => ({ termType: 'NamedNode', value });
          return store
            .getQuads(node(subject), node(custom), null, null)
            .flatMap((pair: any) => store.getQuads(pair.object, node('https://schema.org/propertyID'), null, null))
            .map((q: any) => q.object.value as string);
        },
        [intake, CUSTOM],
      );
    await until(async () => (await said()).length === 1, 'the value added');
    expect(await said()).toEqual(['pd-owner']);

    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('ArchiMate 4 draft profiles: imported, listed, drawn above the name, offered in Properties, a relationship’s too; listed in Model settings; a definition of no profile offered, marked and given: ok');
  }, 120_000);

  it('a type a model’s file declares for itself is among the types while that model is open, and gone with it', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const X = 'https://example.org/shop/kinds#';
    const M = 'https://example.org/la/model/shop/';
    const ARCHIMATE4 = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
    // The metamodel it conforms to is loaded already: its own type is all that changes the hierarchy.
    const text = `@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4: <https://meta.linked.archi/archimate4/onto#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix x: <${X}> .
<${M}model> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <${ARCHIMATE4}> .
x:Microservice a owl:Class ; rdfs:subClassOf am4:ApplicationComponent ; skos:prefLabel "Microservice"@en .
<${M}element/tracking> a x:Microservice ; skos:prefLabel "Tracking"@en ; arch:inModel <${M}model> .
`;
    const opening = page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'shop.ttl'), text);
    const dialog = page.locator('.la-dialog .la-button.primary');
    if (await dialog.isVisible({ timeout: 2_000 }).catch(() => false)) await dialog.click();
    await opening;
    const item = page.locator(`palette-panel .palette-item[data-iri="${X}Microservice"]`);
    await until(async () => (await item.count()) === 1, 'the model’s own type in the palette');
    expect((await item.innerText()).trim()).toBe('Microservice');
    // Placed in no group by the model: under Other (Req 2.24).
    const group = await page.evaluate(
      (type) => (window as any).__LA_GRAM_UI__.palettePanel.palette.elementGroups.find((g: any) => g.elements.some((e: any) => e.iri === type))?.category as string,
      `${X}Microservice`,
    );
    expect(group).toBe('Other');
    // Its element among the model's elements, under its own type.
    const rows = () =>
      page.locator('model-explorer .row').evaluateAll((all) => all.map((row) => (row.textContent ?? '').trim().replace(/\s+/g, ' ')));
    await until(async () => (await rows()).includes('Tracking'), 'the element in the tree');
    expect((await rows()).some((row) => /Microservice 1$/.test(row))).toBe(true);

    // Another model of the same metamodel: the type was the last model's.
    await page.evaluate((metamodel) => (window as any).__LA_GRAM_APP__.session.newModel({ label: 'Next', metamodelIris: [metamodel] }), ARCHIMATE4);
    await until(async () => (await item.count()) === 0, 'the type gone with its model');
    expect(await page.locator(PALETTE_ACTOR).count()).toBe(1);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('a model’s own type: listed while its model is open, gone with it: ok');
  }, 120_000);

  it('a type declared in the open model, as a collaborator’s change declares one, joins the types, and leaves them when it is taken away', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const KIND = 'https://example.org/shop/kinds#Courier';
    // What a collaborator's change brings: its statements in the store, then `model-changed` (`collab/start.ts`).
    const change = (declared: boolean) =>
      page.evaluate(
        ([kind, parent, add]) => {
          const app = (window as any).__LA_GRAM_APP__;
          const store = app.components.store;
          const node = (value: string) => ({ termType: 'NamedNode', value });
          const graph = { termType: 'DefaultGraph', value: '' };
          const said = (predicate: string, object: unknown) => ({ termType: 'Quad', value: '', subject: node(kind as string), predicate: node(predicate), object, graph });
          const name = { termType: 'Literal', value: 'Courier', language: 'en', datatype: node('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString') };
          store.withOrigin('remote', () => {
            if (add) {
              store.addQuads([
                said('http://www.w3.org/1999/02/22-rdf-syntax-ns#type', node('http://www.w3.org/2002/07/owl#Class')),
                said('http://www.w3.org/2000/01/rdf-schema#subClassOf', node(parent as string)),
                said('http://www.w3.org/2004/02/skos/core#prefLabel', name),
              ]);
            } else {
              store.removeQuads(store.getQuads(node(kind as string)));
            }
          });
          app.components.eventBus.emit('model-changed', { origin: 'remote' });
        },
        [KIND, BUSINESS_ACTOR, declared] as const,
      );
    const item = page.locator(`palette-panel .palette-item[data-iri="${KIND}"]`);
    expect(await item.count()).toBe(0);
    await change(true);
    await until(async () => (await item.count()) === 1, 'the type declared in the open model, in the palette');
    expect((await item.innerText()).trim()).toBe('Courier');
    await change(false);
    await until(async () => (await item.count()) === 0, 'the type gone once it is taken away');
    expect(await page.locator(PALETTE_ACTOR).count()).toBe(1);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('a type declared in the open model: listed, and gone when it is taken away: ok');
  }, 120_000);
});

describe('a property’s values in an ArchiMate exchange file (AX-35)', () => {
  it('are listed a row each, a text with its language and an amount with its currency; one is removed alone, and a value said twice is said', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const bar = page.locator('app-toolbar');
    await bar.locator('button[data-menu="file"]').click();
    const chooser = page.waitForEvent('filechooser');
    await bar.locator('button[data-command="import-archimate"]').click();
    const anyway = page.locator('.la-dialog .la-button.primary');
    if (await anyway.isVisible({ timeout: 1_000 }).catch(() => false)) await anyway.click();
    // A bicycle with a segment in two languages, a price in a currency, and a tag said twice.
    const text = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-rental">
  <name xml:lang="en">Bicycle rental</name>
  <elements>
    <element identifier="id-bike" xsi:type="Equipment">
      <name xml:lang="en">City bicycle</name>
      <properties>
        <property propertyDefinitionRef="pd-segment"><value xml:lang="en">Tourist</value><value xml:lang="nl">Toerist</value></property>
        <property propertyDefinitionRef="pd-price"><value><field fieldRef="unit">EUR</field><field fieldRef="value">450.50</field></value></property>
        <property propertyDefinitionRef="pd-tags"><value>city</value><value>city</value></property>
      </properties>
    </element>
  </elements>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-segment" type="string"><name xml:lang="en">Segment</name></propertyDefinition>
    <propertyDefinition identifier="pd-price" type="currency"><name xml:lang="en">Purchase price</name></propertyDefinition>
    <propertyDefinition identifier="pd-tags" type="string"><name xml:lang="en">Tags</name></propertyDefinition>
  </propertyDefinitions>
</model>`;
    await (await chooser).setFiles({ name: 'rental.xml', mimeType: 'application/xml', buffer: Buffer.from(text) });
    await page.locator('.la-toast', { hasText: 'Imported 1 elements' }).waitFor({ state: 'visible', timeout: 30_000 });
    // The tag said twice is kept, once, which is said apart from what is not kept (AX-25): nothing of this file is not.
    await page
      .locator('.la-toast.info', { hasText: 'Kept, but exported differently: 1 value that a property says twice (it is kept once).' })
      .waitFor({ state: 'visible', timeout: 10_000 });
    expect(await page.locator('.la-toast', { hasText: 'Not kept' }).count()).toBe(0);
    // Both messages stay in the corner until closed, over the panel under them: closed, as a user closes them
    // before working there.
    for (let close = page.locator('.la-toast-close').first(); (await close.count()) > 0; close = page.locator('.la-toast-close').first()) {
      await close.click();
    }

    const bike = await page.evaluate(() => `${((window as any).__LA_GRAM_APP__.session.modelIri as string).replace(/model$/, '')}element/id-bike`);
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), bike);
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="properties"]').click();
    const rows = panel.locator('.pane li.property-row.compact-row[data-predicate="https://schema.org/additionalProperty"]');
    /** Each custom property's row: its name where the row has it, its value, and its tag as `title: text`. */
    const listed = async () => {
      const all: string[][] = [];
      for (let i = 0; i < (await rows.count()); i++) {
        const row = rows.nth(i);
        const name = row.locator('.field-name');
        const tag = row.locator('.lang');
        all.push([
          (await name.count()) > 0 ? (await name.first().innerText()).trim() : '',
          await row.locator('.compact-value input, .compact-value textarea').first().inputValue(),
          (await tag.count()) > 0 ? `${await tag.first().getAttribute('title')}: ${(await tag.first().innerText()).trim()}` : '',
        ]);
      }
      return all;
    };
    const tagged = (all: string[][]) => all.map(([name, value, tag]) => [name, value, tag!.replace(/^nl: .+$/, 'nl')]);
    // A row for each value: the price with its currency, the segment in Dutch named so and in English untagged, as
    // names are; the tag once.
    await until(async () => (await rows.count()) === 4, 'the bicycle’s custom properties, a row for each value');
    expect(tagged(await listed())).toEqual([
      ['Purchase price', '450.50', 'Currency: EUR'],
      ['Segment', 'Toerist', 'nl'],
      ['', 'Tourist', ''],
      ['Tags', 'city', ''],
    ]);
    await session.screenshot('archimate-property-values');

    // The bin of one value removes that value alone: the pair stays, with the other.
    const dutch = rows.nth(1);
    await dutch.hover();
    expect(await dutch.locator('button.remove').getAttribute('aria-label')).toBe('Remove Segment: Toerist');
    await dutch.locator('button.remove').click();
    await until(async () => (await rows.count()) === 3, 'the Dutch value removed');
    expect(tagged(await listed())).toEqual([
      ['Purchase price', '450.50', 'Currency: EUR'],
      ['Segment', 'Tourist', ''],
      ['Tags', 'city', ''],
    ]);
    const pairs = await page.evaluate(
      ([iri, p]) => (window as any).__LA_GRAM_APP__.components.store.getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: p }).length,
      [bike, 'https://schema.org/additionalProperty'],
    );
    expect(pairs).toBe(3);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('ArchiMate exchange, a property’s values: a row each, language and currency beside them, one removed alone: ok');
  }, 120_000);
});

describe('a concept typed with classes beside its type (Req 2.28)', () => {
  it('is of its type wherever it is shown: drawn, headed in Properties, offered and grouped in a catalog, named in History', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const AM4 = 'https://meta.linked.archi/archimate4/onto#';
    const D = 'https://example.org/la/model/depot/';
    const [scanner, hall, sorting, scans] = [`${D}element/scanner`, `${D}element/hall`, `${D}element/sorting`, `${D}relationship/scans`];
    // Each concept has two classes of the model's own beside its type: one under more classes than any type is, one
    // whose IRI sorts after the types', each written before the type of some concepts and after that of others.
    const text = await readFile(path.join(PROJECT_ROOT, 'src/__tests__/fixtures/class-beside-type.ttl'), 'utf8');
    const opening = page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'depot.ttl'), text);
    const dialog = page.locator('.la-dialog .la-button.primary');
    if (await dialog.isVisible({ timeout: 2_000 }).catch(() => false)) await dialog.click();
    await opening;

    // Drawn as its type: the elements, and the relationship between two of them.
    await page.evaluate(
      ([elements, relationship]) => {
        const app = (window as any).__LA_GRAM_APP__;
        const view = app.session.createView('Diagram', { label: 'Sorting' }) as string;
        (elements as readonly string[]).forEach((iri, i) => app.components.viewManager.addElementToView(view, iri, { x: 100 + 240 * i, y: 120, width: 160, height: 80 }));
        app.components.viewManager.addRelationshipToView(view, relationship as string);
        app.components.eventBus.emit('model-changed', { origin: 'test' });
      },
      [[scanner, hall, sorting], scans] as const,
    );
    const drawnAs = () =>
      page.evaluate(() => {
        const registry = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry');
        const drawn: Record<string, string> = {};
        for (const e of registry.getAll()) {
          const concept = e.businessObject;
          if (concept?.kind === 'element' || concept?.kind === 'relationship') drawn[concept.iri] = concept.typeIri;
        }
        return drawn;
      });
    await until(async () => Object.keys(await drawnAs()).length === 4, 'the elements and the relationship drawn');
    expect(await drawnAs()).toEqual({
      [scanner]: `${AM4}Equipment`,
      [hall]: `${AM4}Facility`,
      [sorting]: `${AM4}Process`,
      [scans]: `${AM4}Assignment`,
    });

    // Headed by its type in Properties.
    const chip = page.locator('property-panel .type-chip');
    for (const [iri, type] of [[scanner, 'Equipment'], [hall, 'Facility'], [sorting, 'Process'], [scans, 'Assignment']] as const) {
      await page.evaluate((concept) => (window as any).__LA_GRAM_UI__.selectConcept(concept), iri);
      await until(async () => (await chip.getAttribute('title').catch(() => null)) === AM4 + type, `${type} in the heading`);
      expect((await chip.innerText()).trim()).toBe(type);
    }

    // Its classes beside its type are its profiles: a row each, named so, after the type's (Req 2.27).
    await page.evaluate((concept) => (window as any).__LA_GRAM_UI__.selectConcept(concept), scanner);
    await page.locator('property-panel .vtab[data-tab="info"]').click();
    const profileRows = page.locator('property-panel .pane li.property-row', { has: page.locator('.field-name', { hasText: /^Profile$/ }) });
    await until(async () => (await profileRows.count()) === 2, 'the scanner’s two profiles');
    expect((await profileRows.locator('.property-value.named').allInnerTexts()).map((name) => name.trim())).toEqual(['Inspected', 'Insured']);
    const fields = (await page.locator('property-panel .pane li.property-row .field-name').allInnerTexts()).map((name) => name.trim());
    expect(fields.slice(fields.indexOf('Type'), fields.indexOf('Type') + 4)).toEqual(['Type', 'Profile', 'Profile', 'Model']);

    // A catalog offers the model's types to add from, a class beside as none, and lists a member under its type.
    const before = (await panes(page)).map((p) => p.id);
    await newViewFromList(page, 'Catalog');
    await answerPrompt(page, 'Depot');
    const chooser = page.locator('.la-dialog .la-choice-list');
    if (await chooser.isVisible().catch(() => false)) await page.locator('.la-dialog .la-button.primary').click();
    // In a tab of its own, in use: each tab has a catalog, hidden while it shows a diagram.
    await until(async () => (await panes(page)).some((p) => p.inUse && !before.includes(p.id)), 'its tab');
    const catalog = page.locator(paneSelector((await panes(page)).find((p) => p.inUse)!.id)).locator('catalog-view');
    await catalog.waitFor({ state: 'visible' });
    const offered = async () => (await catalog.locator('.view-add select option').allInnerTexts()).map((option) => option.trim()).slice(1);
    await until(async () => (await offered()).length > 0, 'the types to add from');
    expect(await offered()).toEqual(['Equipment (1)', 'Facility (1)', 'Process (1)']);
    await catalog.locator('.view-add select').selectOption({ label: 'Process (1)' });
    await until(async () => (await catalog.locator('tbody tr').count()) === 1, 'the process listed');
    expect(await catalog.locator('.type-header').innerText()).toBe('Process (1)');

    // Named by its type in History: a checkpoint's changes, a relationship without a name by its class.
    await openTab(page, 'history');
    await page.locator('history-panel input.commit-message').fill('Depot');
    await page.locator('history-panel button.commit').click();
    await until(async () => (await page.locator('history-panel li[data-commit]').count()) === 1, 'the checkpoint listed');
    await page.locator('history-panel li[data-commit]').click();
    const change = (iri: string) => page.locator(`history-panel model-diff-view li.change[data-subject="${iri}"]`);
    await until(async () => (await change(scanner).count()) === 1, 'the checkpoint’s changes');
    const named = async (iri: string) => `${(await change(iri).locator('.name').innerText()).trim()}: ${(await change(iri).locator('.type').innerText()).trim()}`;
    expect([await named(scanner), await named(hall), await named(sorting)]).toEqual(['Scanner: Equipment', 'Sorting hall: Facility', 'Sort parcels: Process']);
    expect((await change(scans).locator('.name').innerText()).trim()).toBe('Assignment');
    expect((await change(scans).locator('.ends').innerText()).trim()).toBe('Scanner → Sort parcels');
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('classes beside a concept’s type: drawn, headed, offered, grouped and named by its type: ok');
  }, 120_000);
});

describe('a value chosen from a vocabulary’s, and a link removed, in Properties (Req 3.6)', () => {
  it('chooses a relationship’s approval state among core’s, and takes a link away with its bin', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ARCH = 'https://meta.linked.archi/core#';
    const SEE_ALSO = 'http://www.w3.org/2000/01/rdf-schema#seeAlso';
    const D = 'https://example.org/la/model/depot/';
    const [scanner, hall, scans] = [`${D}element/scanner`, `${D}element/hall`, `${D}relationship/scans`];
    // The depot, its relationship proposed, and the scanner pointing at the hall it is in.
    const depot = await readFile(path.join(PROJECT_ROOT, 'src/__tests__/fixtures/class-beside-type.ttl'), 'utf8');
    const text = `${depot}\n<${scans}> arch:approvalState arch:Proposed .\n<${scanner}> rdfs:seeAlso <${hall}> .\n`;
    const opening = page.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'depot.ttl'), text);
    const dialog = page.locator('.la-dialog .la-button.primary');
    if (await dialog.isVisible({ timeout: 2_000 }).catch(() => false)) await dialog.click();
    await opening;
    const values = (subject: string, predicate: string): Promise<string[]> =>
      page.evaluate(
        ([s, p]) =>
          (window as any).__LA_GRAM_APP__.components.store
            .getQuads({ termType: 'NamedNode', value: s }, { termType: 'NamedNode', value: p }, null)
            .filter((q: any) => q.graph.termType === 'DefaultGraph')
            .map((q: any) => q.object.value),
        [subject, predicate] as const,
      );
    const panel = page.locator('property-panel');
    const row = (name: string) => panel.locator('.pane li.property-row', { has: page.locator('.field-name', { hasText: new RegExp(`^${name}$`) }) });
    const show = async (iri: string) => {
      await page.evaluate((concept) => (window as any).__LA_GRAM_UI__.selectConcept(concept), iri);
      await panel.locator('.vtab[data-tab="properties"]').click();
    };

    // The relationship's approval state: a choice of core's states, by name, at the one it has.
    await show(scans);
    const state = row('Approval state').locator('select.property-value');
    await state.waitFor({ state: 'visible' });
    expect((await state.locator('option').allInnerTexts()).map((t) => t.trim())).toEqual(['Approved', 'Proposed']);
    expect(await state.inputValue()).toBe(`${ARCH}Proposed`);
    // Its ends are drawn on the canvas, not taken away here.
    expect(await row('Source').locator('button.remove').count()).toBe(0);
    expect(await row('Target').locator('button.remove').count()).toBe(0);
    await session.screenshot('workbench-approval-state-choice');
    await state.selectOption(`${ARCH}Approved`);
    await until(async () => JSON.stringify(await values(scans, `${ARCH}approvalState`)) === JSON.stringify([`${ARCH}Approved`]), 'the relationship approved');

    // The scanner's link to the hall: shown by its name, taken away with its bin.
    await show(scanner);
    const seeAlso = row('See also');
    await seeAlso.hover();
    await seeAlso.locator('button.remove[aria-label="Remove See also: Sorting hall"]').click();
    await until(async () => (await values(scanner, SEE_ALSO)).length === 0, 'the link removed');
    expect(await values(scanner, `${ARCH}inModel`)).toEqual([`${D}model`]);
    expect(session.diagnostics.pageErrors).toEqual([]);
    findings.push('an approval state chosen among core’s, a link removed with its bin: ok');
  }, 120_000);
});

describe('search', () => {
  it('Ctrl+F searches the diagram — outlined, stepped, what is elsewhere — and, after a click in it, the RDF panel’s text, highlighted', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const placed = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string, at?: { x: number; y: number }) => {
        const iri = app.components.elementManager.createElement(AM4 + type, m, { label }).value;
        if (at) app.components.viewManager.addElementToView(v, iri, { ...at, width: 120, height: 55 });
        return iri as string;
      };
      const drawn = [make('ApplicationService', 'Order service', { x: 100, y: 100 }), make('ApplicationComponent', 'Orders', { x: 400, y: 300 })];
      make('ApplicationComponent', 'Order archive');
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return drawn;
    });
    const marked = (marker: string) => page.evaluate((m) => document.querySelectorAll(`.la-diagram-host .djs-element.${m}`).length, marker);
    const selected = () => page.evaluate(() => ((window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris() as string[]));

    // A click on the empty diagram, then Ctrl+F.
    const host = (await page.locator('.la-diagram-host').boundingBox())!;
    await page.mouse.click(host.x + host.width - 40, host.y + host.height - 40);
    await page.keyboard.press('ControlOrMeta+f');
    const bar = page.locator('.la-diagram-host > find-bar');
    await bar.waitFor({ state: 'visible', timeout: 10_000 });
    await page.keyboard.type('order');
    await until(async () => (await bar.locator('.count').innerText()) === '1 of 2', 'the matches counted');
    expect(await bar.locator('[data-action="elsewhere"]').innerText()).toBe('1 more in other views');
    expect([await marked('la-search-match'), await marked('la-search-current')]).toEqual([2, 1]);
    expect(await selected()).toEqual([placed[0]]);
    await page.keyboard.press('Enter');
    await until(async () => (await bar.locator('.count').innerText()) === '2 of 2', 'the next match');
    expect(await selected()).toEqual([placed[1]]);
    await session.screenshot('search-canvas');
    await page.keyboard.press('Escape');
    await bar.waitFor({ state: 'hidden' });
    expect(await marked('la-search-match')).toBe(0);

    // The RDF panel: a click in its text, then Ctrl+F there.
    await page.locator('app-toolbar button[data-command="toggle-rdf"]').click();
    const panel = page.locator('rdf-panel');
    await until(async () => (await panel.locator('.code').innerText()).includes('Order service'), 'the Turtle');
    await panel.locator('.code').click({ position: { x: 20, y: 10 } });
    await page.keyboard.press('ControlOrMeta+f');
    const rdfBar = panel.locator('find-bar');
    await rdfBar.waitFor({ state: 'visible', timeout: 10_000 });
    await page.keyboard.type('Order');
    await until(async () => /^1 of \d+$/.test(await rdfBar.locator('.count').innerText()), 'the text searched');
    const painted = await page.evaluate(() => {
      const highlights = (CSS as any).highlights as Map<string, { size: number }>;
      return [highlights.get('la-rdf-match')?.size ?? 0, highlights.get('la-rdf-current')?.size ?? 0];
    });
    expect(painted[0]).toBeGreaterThanOrEqual(2);
    expect(painted[1]).toBe(1);
    await page.locator('rdf-panel find-bar button[data-action="match-case"]').click();
    await page.locator('rdf-panel find-bar input').fill('order');
    await until(async () => (await rdfBar.locator('.count').innerText()) === 'No matches', 'matched by case');
    await page.locator('rdf-panel find-bar input').fill('Order');
    await until(async () => /^1 of \d+$/.test(await rdfBar.locator('.count').innerText()), 'matched by case again');
    await session.screenshot('search-rdf-panel');
    await page.locator('rdf-panel find-bar input').press('Escape');
    await rdfBar.waitFor({ state: 'hidden' });
    expect(await page.evaluate(() => ((CSS as any).highlights as Map<string, unknown>).size)).toBe(0);
    findings.push('search: the diagram by Ctrl+F — outlined, stepped, elsewhere counted — and the RDF panel’s text, highlighted, by case: ok');
  }, 120_000);
});

describe("the model tree's Filter options (Req 10.18–10.21)", () => {
  it('narrows the tree beside it — types, in no view, findings, a property — said in chips; Esc and a press elsewhere close it', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const AM4 = 'https://meta.linked.archi/archimate4/onto#';
    await page.evaluate((am4) => {
      const app = (window as any).__LA_GRAM_APP__;
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const make = (type: string, label: string, at?: { x: number; y: number }) => {
        const iri = app.components.elementManager.createElement(am4 + type, m, { label }).value;
        if (at) app.components.viewManager.addElementToView(v, iri, { ...at, width: 120, height: 55 });
        return iri as string;
      };
      make('Service', 'Order service', { x: 100, y: 100 });
      make('ApplicationComponent', 'Orders', { x: 400, y: 300 });
      make('ApplicationComponent', 'Order archive');
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }, AM4);
    const elements = () => page.locator('model-explorer .row[data-kind="element"] .label').allInnerTexts();
    const chips = () => page.locator('model-explorer .chip .chip-text').allInnerTexts();
    await until(async () => (await elements()).length === 3, 'the three elements in the tree');

    const funnel = page.locator('model-explorer .filter-options-btn');
    await funnel.click();
    const panel = page.locator('model-explorer .filter-options');
    await panel.waitFor({ state: 'visible' });
    // Beside the tree, which stays in sight as it narrows.
    const tree = (await page.locator('model-explorer').boundingBox())!;
    expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(tree.x + tree.width);

    await panel.locator('[data-condition="in-no-view"] input').click();
    await until(async () => JSON.stringify(await elements()) === JSON.stringify(['Order archive']), 'what no view holds');
    await panel.locator(`[data-type="${AM4}ApplicationComponent"] input`).click();
    expect(await chips()).toEqual(['In no view', 'Application Component']);
    expect(await funnel.locator('.badge').innerText()).toBe('2');
    // A chip's ×, the options open: the tree is used, they stay.
    await page.locator('model-explorer .chip[data-chip="in-no-view"] .chip-remove').click();
    await until(async () => JSON.stringify(await elements()) === JSON.stringify(['Order archive', 'Orders']), 'the application components');
    expect(await panel.isVisible()).toBe(true);

    // A property: the name, by its words.
    await panel.locator('.add-condition').click();
    await panel.locator('.condition-property').selectOption('http://www.w3.org/2004/02/skos/core#prefLabel');
    await panel.locator('.condition-test').selectOption('contains');
    await panel.locator('.condition-text').fill('archive');
    await until(async () => JSON.stringify(await elements()) === JSON.stringify(['Order archive']), 'the name holding "archive"');
    expect(await chips()).toEqual(['Application Component', 'Name contains “archive”']);

    // With findings: what the Validation tab has findings for, as validation reports them.
    await page.locator('model-explorer .chips-clear').click();
    await panel.locator('[data-condition="with-findings"] input').click();
    await until(async () => (await page.locator('model-explorer .row[data-kind="element"]').count()) > 0, 'concepts with findings');
    const flagged = await page.evaluate(() => {
      const explorer = document.querySelector('model-explorer') as any;
      const rows = [...explorer.shadowRoot.querySelectorAll('.row[data-iri]')].filter((r: any) => r.dataset.kind !== 'model' && r.dataset.kind !== 'folder');
      return rows.every((r: any) => explorer.findings.has(r.dataset.iri));
    });
    expect(flagged).toBe(true);
    await session.screenshot('workbench-tree-filter-options');

    // Esc closes it, the focus back on the funnel; opened again, a press on the canvas closes it.
    await panel.locator('[data-look-in="names"] input').focus();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    await until(async () => funnel.evaluate((b) => b.matches(':focus')), 'the focus back on the funnel');
    await funnel.click();
    await panel.waitFor({ state: 'visible' });
    await page.locator('.la-diagram-host').click({ position: { x: 600, y: 40 } });
    await panel.waitFor({ state: 'detached' });
    findings.push('tree filter options: beside the tree, in no view, types, a property, findings, chips, Esc: ok');
  }, 120_000);
});

describe('narrow windows (Req 15.7, 15.13–15.15)', () => {
  it('cuts nothing off the toolbar — what does not fit is in ⋯ — keeps the canvas toolbar on one row, and lays the side panels over the canvas', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    /** Each command the toolbar offers: where it is in the bar, and where in ⋯ when the bar has no room for it. */
    const COMMANDS: Array<[string, string, string | null]> = [
      ["la-gram's menu", 'button[data-menu="app"]', null],
      ['File', 'button[data-menu="file"]', null],
      ['Metamodels', 'button[data-menu="metamodels"]', '[data-more="metamodels"]'],
      ['Undo', 'button[data-command="undo"]', null],
      ['Redo', 'button[data-command="redo"]', null],
      ['Back', 'button[data-command="view-back"]', '[data-command="view-back"]'],
      ['Forward', 'button[data-command="view-forward"]', '[data-command="view-forward"]'],
      ['Split', 'button[data-menu="split"]', '[data-more="split"]'],
      ['Viewpoint', 'select[aria-label="Viewpoint of the open view"]', '[data-more="viewpoint"]'],
      ['Presentation', 'select[aria-label="Presentation context"]', '[data-more="presentation"]'],
      ['Model tree', 'button[data-command="toggle-explorer"]', '[data-command="toggle-explorer"]'],
      ['Palette', 'button[data-command="toggle-palette"]', '[data-command="toggle-palette"]'],
      ['RDF panel', 'button[data-command="toggle-rdf"]', '[data-command="toggle-rdf"]'],
      ['Share', 'button[data-command="share"]', null],
    ];
    const bar = page.locator('app-toolbar');
    /** The commands not in sight in the bar and not in ⋯ either. */
    const unreachable = async (width: number): Promise<string[]> => {
      const missing: string[] = [];
      const more = bar.locator('button[data-menu="more"]');
      const hasMore = (await more.count()) > 0;
      if (hasMore) await more.click();
      for (const [name, inBar, inMore] of COMMANDS) {
        const shown = bar.locator(`${inBar}:not(.dropdown *)`);
        const box = (await shown.count()) > 0 ? await shown.first().boundingBox() : null;
        if (box && box.x >= 0 && box.x + box.width <= width + 0.5) continue;
        if (hasMore && inMore && (await bar.locator(`.dropdown.more ${inMore}`).count()) > 0) continue;
        missing.push(name);
      }
      if (hasMore) await page.keyboard.press('Escape');
      return missing;
    };
    /** The open view's tab and ＋ after it, within the window: the views open are listed over the canvas (Req 24.11). */
    const tabsInSight = async (width: number): Promise<boolean> => {
      const [only] = await panes(page);
      const boxes = [await page.locator(paneTabSelector(only!.id)).boundingBox(), await openViewButton(page, only!.id).boundingBox()];
      return boxes.every((box) => box !== null && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 0.5);
    };
    const rows = () =>
      page.evaluate(() => {
        const items = [...document.querySelector('canvas-toolbar')!.shadowRoot!.querySelector('.toolbar')!.children];
        const firstBottom = items[0].getBoundingClientRect().bottom;
        return items.some((item) => item.getBoundingClientRect().top >= firstBottom) ? 2 : 1;
      });
    for (const width of [1600, 1280, 1024, 768, 390]) {
      await resizeWindow(page, width, 900);
      await until(async () => (await page.evaluate(() => document.querySelector('app-toolbar')!.scrollWidth)) <= width, `the toolbar within ${width} px`);
      expect(await unreachable(width), `at ${width} px`).toEqual([]);
      expect(await tabsInSight(width), `the tab and ＋ at ${width} px`).toBe(true);
      if (width <= 1024) expect(await rows(), `the canvas toolbar's rows at ${width} px`).toBe(1);
    }

    // Narrow: the side panels were closed; one opened lies over the canvas, which keeps its width.
    await resizeWindow(page, 900, 900);
    const layout = async () => ({
      narrow: await isNarrow(page),
      tree: await isShown(page, 'model'),
      palette: await isShown(page, 'palette'),
      canvas: Math.round((await panelBox(page, 'views')).width),
    });
    expect(await layout()).toEqual({ narrow: true, tree: false, palette: false, canvas: 900 });
    await bar.locator('button[data-command="toggle-explorer"]').click();
    await until(async () => (await layout()).tree === true, 'the tree shown');
    expect((await layout()).canvas).toBe(900);
    const tree = (await page.locator('model-explorer').boundingBox())!;
    expect(tree.x).toBe(0);
    // Over the canvas it has no tab: its header says what it is (WB-DD-15).
    const header = page.locator('model-explorer .explorer-header');
    expect(await header.innerText()).toMatch(/^Model/);
    await session.screenshot('workbench-narrow-tree-over-canvas');
    // Wide again: the panels shown before are shown again, beside the canvas; in the dock, the tab says Model.
    await resizeWindow(page, 1600, 1000);
    expect(await layout()).toEqual({ narrow: false, tree: true, palette: true, canvas: 1090 });
    expect(await header.innerText()).not.toMatch(/Model/);
    findings.push('narrow windows: nothing cut off the toolbar, ⋯ holding the rest; one-row canvas toolbar; panels over the canvas: ok');
  }, 120_000);

  it('closes ⋯ once the toolbar has room for everything, so that ⋯ is not open when the window is narrow again', async () => {
    const { page } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const more = page.locator('app-toolbar button[data-menu="more"]');
    const menu = page.locator('app-toolbar .dropdown.more');
    await resizeWindow(page, 768, 900);
    await more.click();
    await menu.waitFor({ state: 'visible' });
    // Wide: everything is in the bar, which has no ⋯.
    await resizeWindow(page, 1600, 900);
    await more.waitFor({ state: 'detached' });
    await resizeWindow(page, 768, 900);
    await more.waitFor({ state: 'visible' });
    expect(await more.getAttribute('aria-expanded')).toBe('false');
    expect(await menu.count()).toBe(0);
    findings.push('narrow windows: ⋯ closed once the toolbar has room for everything: ok');
  });
});

describe('the Linked.Archi mark (Req 15.16)', () => {
  it('sits at the bottom right of each diagram, a link to linked.archi, and is in no export', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const marks = page.locator('.la-diagram-host > linked-archi-mark');
    const link = marks.first().locator('a');
    await link.waitFor({ state: 'visible' });
    expect(await link.getAttribute('href')).toBe('https://linked.archi');
    expect(await link.getAttribute('target')).toBe('_blank');
    expect((await link.innerText()).trim()).toBe('linked.archi');
    // In the diagram's bottom-right corner, inside it.
    const host = (await page.locator('.la-diagram-host').first().boundingBox())!;
    const box = (await link.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(host.x + host.width);
    expect(box.x + box.width).toBeGreaterThan(host.x + host.width - 30);
    expect(box.y + box.height).toBeLessThanOrEqual(host.y + host.height);
    expect(box.y + box.height).toBeGreaterThan(host.y + host.height - 30);
    // What is on top at its middle is the mark: nothing covers it.
    const onTop = await page.evaluate(([x, y]) => {
      const top = document.elementFromPoint(x, y);
      return top?.tagName.toLowerCase();
    }, [box.x + box.width / 2, box.y + box.height / 2]);
    expect(onTop).toBe('linked-archi-mark');
    // Not in the picture exported, drawn from the diagram's SVG.
    const svg = await page.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.toSvg() as string);
    expect(svg).not.toContain('linked-archi-mark');
    expect(svg).not.toContain('>linked.archi<');
    await session.screenshot('workbench-linked-archi-mark');
    // Each pane its own, side by side.
    await page.locator('app-toolbar button[data-menu="split"]').click();
    await page.locator('app-toolbar .dropdown.split [data-value="side-by-side"]').click();
    await until(async () => (await panes(page)).length === 2, 'two panes');
    await until(async () => (await marks.count()) === 2, 'a mark in each pane');
    findings.push('Linked.Archi mark: at the bottom right of each diagram, a link to linked.archi, in no export: ok');
  }, 120_000);
});

describe('annotations over a diagram (AL-2, AL-3, AL-5)', () => {
  it('draws a note of an overlay above the diagram, with its highlight; the Annotations switch hides both, and is remembered', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const switchButton = page.locator('canvas-toolbar button[data-switch="annotations"]');
    // A model nobody annotates: no switch.
    expect(await switchButton.count()).toBe(0);
    const ids = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const VIS = 'https://meta.linked.archi/core-vis#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const views = app.components.viewManager;
      const make = (label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        return { iri, node: views.addElementToView(v, iri, { x, y: 100, width: 120, height: 55 }) };
      };
      const [portal, ledger] = [make('Portal', 100), make('Ledger', 500)];
      const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: portal.iri, targetIri: ledger.iri, modelIri: m }).iri;
      const line = views.addRelationshipToView(v, r);
      // The overlay, as the kernel writes it: a class and a name.
      const overlay = 'https://example.org/model/overlay/board';
      const term = (value: string) => ({ termType: 'NamedNode', value });
      const graph = { termType: 'DefaultGraph', value: '' };
      app.components.store.addQuads([
        { termType: 'Quad', value: '', subject: term(overlay), predicate: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'), object: term(VIS + 'Overlay'), graph },
        {
          termType: 'Quad', value: '',
          subject: term(overlay),
          predicate: term('http://www.w3.org/2004/02/skos/core#prefLabel'),
          object: { termType: 'Literal', value: 'Board', language: 'en', datatype: term('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString') },
          graph,
        },
      ]);
      // A note over the line, its line to Portal, and Portal highlighted.
      const note = views.addFigure(v, { kind: 'note', text: 'Ask about cost', bounds: { x: 260, y: 90, width: 140, height: 50 }, overlay });
      const toPortal = views.addConnector(v, { sourceNodeIri: note, targetNodeIri: portal.node });
      views.setOverlayAppearance(v, portal.node, overlay, { fillColor: '#fce8e6' });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { portal: portal.iri, line, r, note, toPortal };
    });
    await switchButton.waitFor({ state: 'visible' });
    expect(await switchButton.getAttribute('aria-pressed')).toBe('true');
    const facts = () =>
      page.evaluate(({ portal, r, note, toPortal }) => {
        const order = [...document.querySelectorAll('.djs-container .djs-element')].map((g) => g.getAttribute('data-element-id'));
        return {
          note: order.indexOf(note),
          toPortal: order.indexOf(toPortal),
          line: order.indexOf(r),
          fill: document.querySelector(`[data-element-iri="${portal}"] .la-shape-body`)?.getAttribute('fill'),
        };
      }, ids);

    // Shown: the note painted after — above — the diagram's line, and Portal highlighted.
    const shown = await facts();
    expect(shown.note).toBeGreaterThan(-1);
    expect(shown.line).toBeGreaterThan(-1);
    expect(shown.note).toBeGreaterThan(shown.line);
    expect(shown.toPortal).toBeGreaterThan(shown.note);
    expect(shown.fill).toBe('#fce8e6');
    await session.screenshot('workbench-annotations-shown');

    // Exported and copied as the canvas draws it, and said (AL-7): with the note while shown, without it while hidden.
    const menu = page.locator('.djs-popup.la-context-menu');
    const fromMenu = async (id: string) => {
      const host = (await page.locator('.la-diagram-host').boundingBox())!;
      await page.mouse.click(host.x + host.width - 60, host.y + host.height - 60, { button: 'right' });
      await menu.waitFor({ state: 'visible' });
      await menu.locator(`.entry[data-id="${id}"]`).click();
    };
    const exportSvg = async (): Promise<string> => {
      const [download] = await Promise.all([page.waitForEvent('download'), fromMenu('export-svg')]);
      return readFile((await download.path())!, 'utf8');
    };
    const said = (text: string) => page.locator('.la-toast-text', { hasText: text }).first().waitFor({ state: 'visible' });
    expect(await exportSvg()).toContain('Ask about cost');
    await said('Exported the view as SVG, with its annotations.');

    // Hidden: neither drawn; the diagram as it was; remembered.
    await switchButton.click();
    expect(await switchButton.getAttribute('aria-pressed')).toBe('false');
    const hidden = await facts();
    expect([hidden.note, hidden.toPortal]).toEqual([-1, -1]);
    expect(hidden.line).toBeGreaterThan(-1);
    expect(hidden.fill).not.toBe('#fce8e6');
    expect(await page.evaluate(() => localStorage.getItem('la-gram:canvas-annotations'))).toBe('false');
    await session.screenshot('workbench-annotations-hidden');
    expect(await exportSvg()).not.toContain('Ask about cost');
    await said('Exported the view as SVG, without its annotations, which are hidden.');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await fromMenu('copy-png');
    await said('Copied the view as PNG, without its annotations, which are hidden: paste it where you want it.');

    // Shown again, for the pages after.
    await switchButton.click();
    expect((await facts()).fill).toBe('#fce8e6');
    expect(await page.evaluate(() => localStorage.getItem('la-gram:canvas-annotations'))).toBe('true');
    findings.push('annotations: drawn above the diagram, highlight laid over, switch hides both, remembered: ok');
  }, 60_000);

  it('draws a note into Annotations over a group of the diagram, above it and not inside; a box let go under the note goes into the group (AL-1, AL-2, AL-15)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const views = app.components.viewManager;
      const make = (label: string, x: number, y: number) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        views.addElementToView(v, iri, { x, y, width: 120, height: 55 });
        return iri;
      };
      const portal = make('Portal', 60, 120);
      const group = views.addFigure(v, { kind: 'group', text: 'Back office', bounds: { x: 360, y: 60, width: 420, height: 300 } });
      const ledger = make('Ledger', 400, 120);
      views.setNodeParent(v, ledger, group);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { portal, group, ledger };
    });
    const nodes = () =>
      page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager
          .getNodes(app.session.activeViewIri)
          .map((n: any) => ({ node: n.nodeIri, element: n.elementIri, kind: n.figure?.kind, overlay: n.overlay, parent: n.parentNodeIri }));
      }) as Promise<Array<{ node: string; element?: string; kind?: string; overlay?: string; parent?: string }>>;
    const box = async (id: string) => (await page.locator(`.djs-shape[data-element-id="${id}"]`).boundingBox())!;
    const drawIn = page.locator('canvas-toolbar select[data-action="draw-in"]');
    // A model nobody annotates: Draw in offers the diagram, and the overlay its first annotation makes; no switch.
    expect(await drawIn.evaluate((s: HTMLSelectElement) => [...s.options].map((o) => o.textContent?.trim()))).toEqual(['Diagram', 'Annotations', 'New…']);
    expect(await page.locator('canvas-toolbar button[data-switch="annotations"]').count()).toBe(0);
    await drawIn.selectOption({ label: 'Annotations' });
    expect(await drawIn.evaluate((s: HTMLSelectElement) => s.classList.contains('annotating'))).toBe(true);

    // A note from the Shapes row let go over the group's empty corner: made in the overlay, which is made with it.
    if ((await page.locator('canvas-toolbar .figures').count()) === 0) await page.locator('canvas-toolbar button[data-switch="figures"]').click();
    const button = (await page.locator('canvas-toolbar .figures button[data-figure="note"]').boundingBox())!;
    const group = await box(ids.group);
    const at = { x: group.x + group.width - 110, y: group.y + group.height - 60 };
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x - 40, at.y, { steps: 8 });
    await page.mouse.move(at.x, at.y, { steps: 8 });
    await page.mouse.up();
    await until(async () => (await nodes()).some((n) => n.kind === 'note'), 'the note made');
    const note = (await nodes()).find((n) => n.kind === 'note')!;
    expect(note.overlay).toBeTruthy();
    // Above the group, not inside it: an annotation is in no node of the diagram.
    expect(note.parent).toBeUndefined();
    const overlays = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const term = (value: string) => ({ termType: 'NamedNode', value });
      return app.components.store
        .getQuads(null, term('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'), term('https://meta.linked.archi/core-vis#Overlay'), { termType: 'DefaultGraph', value: '' })
        .map((q: any) => q.subject.value);
    });
    expect(overlays).toEqual([note.overlay]);
    // The switch there now, on; Draw in on the overlay made.
    await page.locator('canvas-toolbar button[data-switch="annotations"]').waitFor({ state: 'visible' });
    expect(await drawIn.inputValue()).toBe(note.overlay);
    expect(await page.locator('.la-diagram-host').evaluate((host) => [...host.classList].filter((c) => c.startsWith('la-dragging')))).toEqual([]);
    await session.screenshot('workbench-annotations-drawn');

    // The diagram chosen, Portal dragged to the note's middle, over the group: into the group under the note, the
    // note taking no drop.
    await drawIn.selectOption({ label: 'Diagram' });
    const portal = await box(ids.portal);
    const target = await box(note.node);
    await page.mouse.move(portal.x + portal.width / 2, portal.y + portal.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2 - 30, target.y + target.height / 2, { steps: 8 });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
    await page.mouse.up();
    await until(async () => (await nodes()).find((n) => n.element === ids.portal)?.parent === ids.group, 'Portal in the group');
    expect((await nodes()).find((n) => n.kind === 'note')).toMatchObject({ overlay: note.overlay, parent: undefined });

    // Narrow, with the Annotations switch there too: Draw in is its pencil, and the canvas toolbar keeps to one row
    // (Req 15.15).
    const size = page.viewportSize()!;
    await drawIn.selectOption({ index: 1 });
    await resizeWindow(page, 390, 900);
    await until(
      () =>
        page.evaluate(() => {
          const items = [...document.querySelector('canvas-toolbar')!.shadowRoot!.querySelector('.toolbar')!.children];
          return items.at(-1)!.getBoundingClientRect().top < items[0]!.getBoundingClientRect().bottom;
        }),
      'the canvas toolbar on one row at 390 px',
    );
    expect(await page.locator('canvas-toolbar label.draw-in').getAttribute('class')).toBe('draw-in narrow');
    await session.screenshot('workbench-annotations-narrow');
    await resizeWindow(page, size.width, size.height);
    findings.push('annotations: a note drawn into Annotations over a group, the overlay made with it, above the group; a box under it into the group: ok');
  }, 60_000);

  it('highlights from the right-click menu and the pad, edited in the Appearance tab; a highlighter from the Shapes row; a note’s line drawn to a relationship’s line (AL-5, AL-6, AL-14)', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const ids = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const [m, v] = [app.session.modelIri, app.session.activeViewIri];
      const views = app.components.viewManager;
      const make = (label: string, x: number) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', m, { label }).value;
        return { iri, node: views.addElementToView(v, iri, { x, y: 100, width: 120, height: 55 }) };
      };
      const [portal, ledger] = [make('Portal', 100), make('Ledger', 500)];
      const r = app.components.relationshipManager.createQualifiedRelationship({ typeIri: AM4 + 'Serving', sourceIri: portal.iri, targetIri: ledger.iri, modelIri: m }).iri;
      const line = views.addRelationshipToView(v, r);
      const note = views.addFigure(v, { kind: 'note', text: 'Why nightly?', bounds: { x: 260, y: 260, width: 140, height: 50 } });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { portal: portal.iri, portalNode: portal.node, line, r, note };
    });
    const store = () =>
      page.evaluate(({ portalNode, line }) => {
        const app = (window as any).__LA_GRAM_APP__;
        const v = app.session.activeViewIri;
        const views = app.components.viewManager;
        return {
          portal: views.getNode(v, portalNode)?.overlayAppearances,
          line: views.getLinks(v).find((l: any) => l.linkIri === line)?.overlayAppearances,
          links: views.getLinks(v).map((l: any) => ({ link: l.linkIri, source: l.sourceNodeIri, target: l.targetNodeIri, overlay: l.overlay })),
          nodes: views.getNodes(v).map((n: any) => ({ node: n.nodeIri, figure: n.figure, overlay: n.overlay, bounds: n.bounds })),
        };
      }, ids) as Promise<{
        portal?: Record<string, Record<string, unknown>>;
        line?: Record<string, Record<string, unknown>>;
        links: Array<{ link: string; source: string; target: string; overlay?: string }>;
        nodes: Array<{ node: string; figure?: Record<string, unknown>; overlay?: string; bounds: { width: number; height: number } }>;
      }>;
    const fill = () => page.locator(`[data-element-iri="${ids.portal}"] .la-shape-body`).getAttribute('fill');
    const lineDrawn = page.locator(`.djs-connection[data-element-id="${ids.r}"] polyline.la-connection`);

    // Portal from its right-click menu: highlighted, the overlay made with it.
    const portalBox = (await page.locator(`.djs-shape[data-element-id="${ids.portal}"]`).boundingBox())!;
    await page.mouse.click(portalBox.x + portalBox.width / 2, portalBox.y + portalBox.height / 2, { button: 'right' });
    const menu = page.locator('.djs-popup.la-context-menu');
    await menu.waitFor({ state: 'visible' });
    await menu.locator('.entry[data-id="highlight"]').click();
    await until(async () => (await fill()) === '#fce8e6', 'Portal highlighted');
    expect(Object.values((await store()).portal ?? {})).toEqual([{ fillColor: '#fce8e6', lineColor: '#d93025' }]);
    await page.locator('canvas-toolbar button[data-switch="annotations"]').waitFor({ state: 'visible' });

    // The line from its pad: red and heavier; the pad then offers to take it away.
    const lineBox = (await page.locator(`.djs-connection[data-element-id="${ids.r}"]`).boundingBox())!;
    await page.mouse.click(lineBox.x + lineBox.width / 2, lineBox.y + lineBox.height / 2);
    const padHighlight = page.locator('.djs-context-pad .context-pad-highlight');
    await padHighlight.waitFor({ state: 'visible' });
    await padHighlight.click();
    await until(async () => (await lineDrawn.getAttribute('stroke')) === '#d93025', 'the line highlighted');
    expect(await lineDrawn.getAttribute('stroke-width')).toBe('3');
    await page.locator('.djs-context-pad .context-pad-remove-highlight').waitFor({ state: 'visible' });
    await session.screenshot('workbench-highlights');

    // Portal's highlight in the Appearance tab: the third scope, by default.
    await page.locator(`.djs-shape[data-element-id="${ids.portal}"]`).click();
    const panel = page.locator('property-panel');
    await panel.locator('.vtab[data-tab="appearance"]').click();
    await until(async () => (await panel.locator('.look-scope').textContent())?.includes('highlight') ?? false, 'the highlight’s scope');
    expect(await panel.locator('.look-highlight input').isChecked()).toBe(true);
    await panel.locator('.appearance-field[data-field="fillColor"] input[type="color"]').evaluate((input: HTMLInputElement) => {
      input.value = '#ffd6e0';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await until(async () => (await fill()) === '#ffd6e0', 'the highlight’s fill changed');
    expect(Object.values((await store()).portal ?? {})).toEqual([{ fillColor: '#ffd6e0', lineColor: '#d93025' }]);
    await session.screenshot('workbench-highlight-appearance');

    // The box cleared: the highlight taken away; ticked again: Portal highlighted as from the menu, the tab on it.
    const box = panel.locator('.look-highlight input');
    await box.uncheck();
    await until(async () => (await store()).portal === undefined, 'Portal’s highlight taken away');
    expect(await fill()).not.toBe('#ffd6e0');
    await box.check();
    await until(async () => (await fill()) === '#fce8e6', 'Portal highlighted from the box');
    expect(Object.values((await store()).portal ?? {})).toEqual([{ fillColor: '#fce8e6', lineColor: '#d93025' }]);
    expect((await panel.locator('.look-edit').textContent())?.trim()).toBe('Edit its own look');

    // Its highlight made yellow and saved as a style from the Style row: named in the dialog, Portal's highlight based
    // on it, drawn so.
    await panel.locator('.appearance-field[data-field="fillColor"] input[type="color"]').evaluate((input: HTMLInputElement) => {
      input.value = '#fff59d';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await until(async () => (await fill()) === '#fff59d', 'the highlight made yellow');
    expect(await panel.locator('.style-actions .style-save-own').count()).toBe(0);
    await panel.locator('.style-actions .style-save').click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    await dialog.locator('#la-form-name').fill('Marker');
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
    await until(async () => Object.values((await store()).portal ?? {})[0]?.basedOn !== undefined, 'the highlight based on the style');
    expect(Object.keys(Object.values((await store()).portal ?? {})[0] ?? {})).toEqual(['basedOn']);
    expect(await fill()).toBe('#fff59d');
    expect(await panel.locator('.style-choice option:checked').textContent()).toBe('Marker');
    await session.screenshot('workbench-highlight-style');

    // The diagram's note, its pad's line taken to the relationship's line: a line that ends on it (AL-14), Diagram chosen.
    await page.locator(`.djs-shape[data-element-id="${ids.note}"]`).click();
    const connect = page.locator('.djs-context-pad .context-pad-connect');
    await connect.waitFor({ state: 'visible' });
    await connect.click();
    const onLine = (await page.locator(`.djs-connection[data-element-id="${ids.r}"]`).boundingBox())!;
    await page.mouse.move(onLine.x + onLine.width / 2, onLine.y + onLine.height / 2, { steps: 12 });
    await page.mouse.down();
    await page.mouse.up();
    await until(async () => (await store()).links.some((l) => l.source === ids.note && l.target === ids.line), 'the note’s line on the line');
    expect((await store()).links.find((l) => l.source === ids.note)?.overlay).toBeUndefined();
    await session.screenshot('workbench-note-to-line');

    // A highlighter from the Shapes row, Annotations chosen: translucent, no outline, wide and low, an annotation.
    await page.locator('canvas-toolbar select[data-action="draw-in"]').selectOption({ label: 'Annotations' });
    if ((await page.locator('canvas-toolbar .figures').count()) === 0) await page.locator('canvas-toolbar button[data-switch="figures"]').click();
    const highlighter = (await page.locator('canvas-toolbar .figures button[data-figure="Highlighter"]').boundingBox())!;
    const ledgerBox = (await page.locator('.djs-shape .la-shape-label', { hasText: 'Ledger' }).first().boundingBox())!;
    await page.mouse.move(highlighter.x + highlighter.width / 2, highlighter.y + highlighter.height / 2);
    await page.mouse.down();
    await page.mouse.move(ledgerBox.x, ledgerBox.y + 160, { steps: 8 });
    await page.mouse.move(ledgerBox.x + ledgerBox.width / 2, ledgerBox.y + 160, { steps: 8 });
    await page.mouse.up();
    await until(async () => (await store()).nodes.some((n) => n.figure?.fillColor === '#ffeb3b66'), 'the highlighter made');
    const made = (await store()).nodes.find((n) => n.figure?.fillColor === '#ffeb3b66')!;
    expect(made.overlay).toBeTruthy();
    expect(made.figure).toMatchObject({ kind: 'shape', lineColor: '#ffeb3b00' });
    expect([made.bounds.width, made.bounds.height]).toEqual([160, 28]);
    const body = page.locator(`.djs-shape[data-element-id="${made.node}"] .la-shape-body`);
    expect([await body.getAttribute('fill'), await body.getAttribute('stroke')]).toEqual(['#ffeb3b66', '#ffeb3b00']);
    await session.screenshot('workbench-highlighter');
    findings.push('highlights: from the menu and the pad, edited as the third scope; the highlighter; a note’s line to a relationship’s line: ok');
  }, 60_000);
});

describe('pictures on a diagram (Req 3.49)', () => {
  it('places pictures dropped, pasted and chosen with Picture…: their size, no more than 320; a large one made smaller to keep, and said; undone in one step', async () => {
    const { page, session } = await openPage();
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    const pictures = () =>
      page.evaluate(() => {
        const app = (window as any).__LA_GRAM_APP__;
        return app.components.viewManager
          .getNodes(app.session.activeViewIri)
          .filter((n: any) => n.figure?.image)
          .map((n: any) => ({ node: n.nodeIri as string, figure: n.figure, bounds: n.bounds, overlay: n.overlay as string | undefined }));
      }) as Promise<Array<{ node: string; figure: Record<string, string>; bounds: { x: number; y: number; width: number; height: number }; overlay?: string }>>;
    const host = (await page.locator('.la-diagram-host').boundingBox())!;
    const at = { x: Math.round(host.x + host.width / 2), y: Math.round(host.y + host.height / 2) };

    // Two pictures made in the page: a red banner, 400 × 200; and noise, 1200 × 900, far over 200 KB as a PNG. Dragged
    // over the diagram, which shows it takes them; dropped where the pointer is.
    const cue = await page.evaluate(async ({ x, y }) => {
      const png = (width: number, height: number, noise: boolean) => {
        const canvas = document.createElement('canvas');
        Object.assign(canvas, { width, height });
        const context = canvas.getContext('2d')!;
        if (noise) {
          const pixels = context.createImageData(width, height);
          for (let i = 0; i < pixels.data.length; i++) pixels.data[i] = i % 4 === 3 ? 255 : Math.floor(Math.random() * 256);
          context.putImageData(pixels, 0, 0);
        } else {
          context.fillStyle = '#d93025';
          context.fillRect(0, 0, width, height);
        }
        return new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'));
      };
      const transfer = new DataTransfer();
      transfer.items.add(new File([await png(400, 200, false)], 'banner.png', { type: 'image/png' }));
      transfer.items.add(new File([await png(1200, 900, true)], 'noise.png', { type: 'image/png' }));
      const target = document.elementFromPoint(x, y)!;
      const fire = (type: string) =>
        target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
      fire('dragenter');
      fire('dragover');
      const shown = document.querySelector('.la-diagram-host')!.classList.contains('la-picture-drop');
      fire('drop');
      return { shown, after: document.querySelector('.la-diagram-host')!.classList.contains('la-picture-drop'), window: document.querySelector('.la-drop-target') !== null };
    }, at);
    expect(cue).toEqual({ shown: true, after: false, window: false });
    await until(async () => (await pictures()).length === 2, 'the two pictures placed', 30_000);
    const [banner, noise] = (await pictures()).sort((a, b) => a.bounds.x - b.bounds.x);
    expect(banner!.figure).toMatchObject({ kind: 'shape', fillColor: '#ffffff00', lineColor: '#ffffff00', imagePosition: 'Fill' });
    expect(banner!.figure.image).toMatch(/^data:image\/png;base64,/);
    // 320 on its longer side, with the room round a picture; the picture inside at the banner's proportions.
    expect([banner!.bounds.width, banner!.bounds.height]).toEqual([320, 163]);
    // The noise made smaller until it fits: kept in the model, under 200 KB, its proportions kept.
    const kept = noise!.figure.image!;
    expect(Math.floor((kept.length - kept.indexOf(',') - 1) * 0.75)).toBeLessThanOrEqual(200 * 1024);
    expect(noise!.bounds.width).toBe(320);
    expect((noise!.bounds.width - 6) / (noise!.bounds.height - 6)).toBeCloseTo(4 / 3, 1);
    await page.locator('.la-toast', { hasText: 'noise.png was over 200 KB, so it was made smaller to keep it in the model.' }).waitFor({ state: 'visible' });
    // Side by side, the row centred where they were dropped; drawn, filling their boxes.
    const left = (await page.locator(`.djs-shape[data-element-id="${banner!.node}"]`).boundingBox())!;
    const right = (await page.locator(`.djs-shape[data-element-id="${noise!.node}"]`).boundingBox())!;
    expect(Math.abs((left.x + right.x + right.width) / 2 - at.x)).toBeLessThan(3);
    const drawn = page.locator(`.djs-shape[data-element-id="${banner!.node}"] image.la-shape-image`);
    expect([await drawn.getAttribute('width'), await drawn.getAttribute('height'), await drawn.getAttribute('preserveAspectRatio')]).toEqual(['314', '157', 'none']);
    await session.screenshot('workbench-pictures');

    // Pasted, a screenshot say, where the pointer is.
    const pointer = { x: at.x, y: Math.round(host.y + 60) };
    await page.mouse.move(pointer.x, pointer.y);
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: 120, height: 80 });
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await until(async () => (await pictures()).length === 3, 'the pasted picture placed');
    const pasted = (await pictures()).find((p) => p.node !== banner!.node && p.node !== noise!.node)!;
    expect([pasted.bounds.width, pasted.bounds.height]).toEqual([126, 86]);
    const pastedBox = (await page.locator(`.djs-shape[data-element-id="${pasted.node}"]`).boundingBox())!;
    expect(Math.abs(pastedBox.x + pastedBox.width / 2 - pointer.x)).toBeLessThan(3);
    expect(Math.abs(pastedBox.y + pastedBox.height / 2 - pointer.y)).toBeLessThan(3);

    // Picture… in the Shapes row, after the highlighter, with Annotations chosen: into the overlay, made with it.
    if ((await page.locator('canvas-toolbar .figures').count()) === 0) await page.locator('canvas-toolbar button[data-switch="figures"]').click();
    await page.locator('canvas-toolbar select[data-action="draw-in"]').selectOption({ label: 'Annotations' });
    const icon = Buffer.from(
      await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        Object.assign(canvas, { width: 64, height: 64 });
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#1a73e8';
        context.beginPath();
        context.arc(32, 32, 30, 0, Math.PI * 2);
        context.fill();
        return canvas.toDataURL('image/png').split(',')[1]!;
      }),
      'base64',
    );
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('canvas-toolbar .figures button[data-figure="Picture"]').click()]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: icon });
    await until(async () => (await pictures()).length === 4, 'the chosen picture placed');
    const chosen = (await pictures()).find((p) => p.overlay)!;
    expect([chosen.bounds.width, chosen.bounds.height]).toEqual([70, 70]);
    await page.locator('canvas-toolbar button[data-switch="annotations"]').waitFor({ state: 'visible' });

    // Undone, the chosen one goes, and the overlay made with it; the two dropped together, in one step.
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await pictures()).length === 3, 'the chosen picture undone');
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await pictures()).length === 2, 'the pasted picture undone');
    await page.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    await until(async () => (await pictures()).length === 0, 'the dropped pictures undone together');
    findings.push('pictures: dropped, pasted and chosen; a large one made smaller to fit; undone a step each: ok');
  }, 90_000);
});

describe('a diagram opens with all of it in sight (Req 24.17)', () => {
  let page: Page;
  /** The views and elements that the tests use. */
  let ids: Record<'plan' | 'other' | 'small' | 'empty' | 'long' | 'west' | 'middle' | 'corner' | 'far', string>;

  /** What the diagram in use shows, in diagram coordinates, and the space around the diagram in pixels of the screen. */
  interface Shown {
    view: string;
    pane: string;
    scale: number;
    x: number;
    y: number;
    margins: { left: number; top: number; right: number; bottom: number };
  }
  const shown = () =>
    page.evaluate((): Shown => {
      const canvas = (window as any).__LA_GRAM_UI__.diagramCanvas;
      const v = canvas.getDiagram().get('canvas').viewbox();
      const px = (length: number) => Math.round(length * v.scale);
      return {
        view: canvas.currentView(),
        pane: `${Math.round(v.outer.width)} × ${Math.round(v.outer.height)}`,
        scale: v.scale,
        x: v.x,
        y: v.y,
        margins: {
          left: px(v.inner.x - v.x),
          top: px(v.inner.y - v.y),
          right: px(v.x + v.width - v.inner.x - v.inner.width),
          bottom: px(v.y + v.height - v.inner.y - v.inner.height),
        },
      };
    });
  /** Whether all of the diagram is in sight, in the middle, with the 24 px kept free around it. */
  const isWhole = ({ margins: m }: Shown) =>
    Math.min(m.left, m.top, m.right, m.bottom) >= 23 && Math.abs(m.left - m.right) <= 2 && Math.abs(m.top - m.bottom) <= 2;
  const place = ({ scale, x, y }: Shown) => [scale.toFixed(4), x.toFixed(1), y.toFixed(1)];

  /**
   * Opens a view and waits until it is drawn: in the tab in use, as a link does; in a new tab; or in the tab that shows
   * it already.
   */
  const open = async (view: string, where: 'link' | 'new tab' | 'its tab' = 'link') => {
    await page.evaluate(([how, iri]) => {
      const ui = (window as any).__LA_GRAM_UI__;
      if (how === 'link') return ui.runCommand({ command: 'open-view', value: iri });
      return how === 'new tab' ? ui.openInNewTab(iri) : ui.openInPlace(iri);
    }, [where, view]);
    await until(async () => (await shown()).view === view, 'the view drawn');
    await frames();
  };
  /** Lets the page lay out and draw: a canvas has its new size two to four frames after a change of the window. */
  const frames = () =>
    page.evaluate(() => new Promise<void>((resolve) => {
      let left = 8;
      const next = () => (left-- > 0 ? requestAnimationFrame(next) : resolve());
      next();
    }));
  /** Shows or hides the Model panel with its button, and waits until the canvas has another size. */
  const toggleModelPanel = async () => {
    const before = (await shown()).pane;
    await page.locator('app-toolbar button[data-command="toggle-explorer"]').click();
    await until(async () => (await shown()).pane !== before, 'the canvas in another size');
    await frames();
  };
  const shape = (iri: string) => page.locator(`.la-diagram-host:visible .djs-shape[data-element-id="${iri}"]`);
  const run = (command: string) => page.evaluate((c) => (window as any).__LA_GRAM_UI__.runCommand({ command: c }), command);
  const zoomToFit = async () => {
    const host = (await page.locator('.la-diagram-host:visible').boundingBox())!;
    await page.mouse.click(host.x + 6, host.y + 6, { button: 'right' });
    const menu = page.locator('.djs-popup.la-context-menu');
    await menu.waitFor({ state: 'visible' });
    await menu.locator('.entry[data-id="zoom-fit"]').click();
    await menu.waitFor({ state: 'hidden' });
    await frames();
  };

  beforeAll(async () => {
    ({ page } = await openPage());
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    ids = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const small = app.session.activeViewIri;
      const [plan, other, empty, long] = ['Plan', 'Other', 'Empty', 'Long'].map((label) => app.session.createView('Diagram', { label, open: false }));
      const make = (label: string, places: Array<[string, number, number]>) => {
        const iri = app.components.elementManager.createElement(AM4 + 'ApplicationComponent', app.session.modelIri, { label }).value;
        for (const [view, x, y] of places) app.components.viewManager.addElementToView(view, iri, { x, y, width: 160, height: 80 });
        return iri;
      };
      // Plan reaches from -300, -200 to 1660, 880: cut on every side at its origin. Long is shown at about 10 %.
      const west = make('West', [[plan, -300, -200], [other, 0, 0], [small, 100, 80], [long, 0, 0]]);
      const middle = make('Middle', [[plan, 600, 300], [long, 4000, 0]]);
      const corner = make('Corner', [[plan, 1500, -200]]);
      const far = make('Far', [[plan, 1500, 800], [other, 200, 2400], [long, 9000, 0]]);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return { plan, other, small, empty, long, west, middle, corner, far };
    });
  }, 120_000);

  it('opens a large diagram whole in the middle, and a small or an empty one at its origin at 100 %', async () => {
    await open(ids.plan, 'new tab');
    const plan = await shown();
    expect(plan.margins).toSatisfy(() => isWhole(plan));
    expect(plan.scale).toBeLessThan(1);
    for (const view of [ids.small, ids.empty]) {
      await open(view);
      expect(place(await shown())).toEqual(['1.0000', '0.0', '0.0']);
    }
  });

  it('opens a link’s diagram whole whatever the zoom before it, and goes back to a diagram as it was left', async () => {
    await open(ids.plan);
    const host = (await page.locator('.la-diagram-host:visible').boundingBox())!;
    await page.mouse.move(host.x + host.width / 2, host.y + host.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -240);
    await page.keyboard.up('Control');
    await frames();
    const zoomed = await shown();
    expect(isWhole(zoomed)).toBe(false);
    await open(ids.other);
    const other = await shown();
    expect(other.margins).toSatisfy(() => isWhole(other));

    await run('view-back');
    await until(async () => (await shown()).view === ids.plan, 'Plan again');
    await frames();
    expect(place(await shown())).toEqual(place(zoomed));
    // Forward to the one that was not moved, in a pane that is wider by now: whole again in the new size.
    await toggleModelPanel();
    await run('view-forward');
    await until(async () => (await shown()).view === ids.other, 'Other again');
    await frames();
    const again = await shown();
    expect(again.pane).not.toBe(other.pane);
    expect(again.margins).toSatisfy(() => isWhole(again));
    await toggleModelPanel();
  });

  it('keeps it whole in full screen and with a panel hidden, also after an element was clicked', async () => {
    await open(ids.plan);
    await zoomToFit();
    const before = await shown();
    await shape(ids.middle).click();
    expect(place(await shown())).toEqual(place(before));
    const tab = (await panes(page)).find((p) => p.inUse)!.id;
    await fullScreenButton(page, tab).click();
    await until(async () => (await shown()).pane !== before.pane, 'the diagram in full screen');
    await frames();
    const full = await shown();
    expect(full.scale).toBeGreaterThan(before.scale);
    expect(full.margins).toSatisfy(() => isWhole(full));
    await fullScreenButton(page, tab).click();
    await until(async () => (await shown()).pane === before.pane, 'the panels back');
    await frames();
    expect(place(await shown())).toEqual(place(before));
    await toggleModelPanel();
    const wider = await shown();
    expect(wider.margins).toSatisfy(() => isWhole(wider));
    await toggleModelPanel();
  });

  it('leaves it where it is once the person has scrolled or changed it, until Zoom to fit', async () => {
    const host = (await page.locator('.la-diagram-host:visible').boundingBox())!;
    await page.mouse.move(host.x + host.width / 2, host.y + host.height / 2);
    await page.mouse.wheel(0, 100);
    await frames();
    const scrolled = await shown();
    await toggleModelPanel();
    expect(place(await shown())).toEqual(place(scrolled));

    await zoomToFit();
    const fitted = await shown();
    expect(fitted.margins).toSatisfy(() => isWhole(fitted));
    // An element dragged: the canvas has not been moved, and the diagram is not fitted again.
    const box = (await shape(ids.middle).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y + 10, { steps: 4 });
    await page.mouse.move(x + 40, y + 20, { steps: 4 });
    await page.mouse.up();
    // diagram-js ignores a click within 400 ms of the end of a drag.
    await page.waitForTimeout(450);
    await toggleModelPanel();
    expect(place(await shown())).toEqual(place(fitted));

    await zoomToFit();
    await toggleModelPanel();
    const again = await shown();
    expect(again.margins).toSatisfy(() => isWhole(again));
    await toggleModelPanel();
  });

  it('does not move while a name is typed on the canvas, whose text box would close', async () => {
    const size = page.viewportSize()!;
    const before = await shown();
    await shape(ids.middle).dblclick();
    const box = page.locator('.djs-direct-editing-content');
    await box.waitFor({ state: 'visible' });
    await page.setViewportSize({ width: size.width, height: size.height - 150 });
    await until(async () => (await shown()).pane !== before.pane, 'the canvas lower');
    await frames();
    expect(await box.isVisible()).toBe(true);
    expect(place(await shown())).toEqual(place(before));
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'hidden' });
    await page.setViewportSize(size);
    await until(async () => (await shown()).pane === before.pane, 'the canvas as high as before');
    await frames();
  });

  it('does not move for a concept that is in sight, and moves for one that the find bar covers', async () => {
    const before = await shown();
    await page.locator(`model-explorer .row[data-iri="${ids.west}"]`).first().click();
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), ids.far);
    await until(async () => page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris().includes(iri), ids.far), 'Far selected');
    expect(place(await shown())).toEqual(place(before));

    await shape(ids.middle).click();
    await page.keyboard.press('ControlOrMeta+f');
    const bar = page.locator('.la-diagram-host:visible > find-bar');
    await bar.waitFor({ state: 'visible' });
    // West is at the top left, beside the bar, and Corner at the top right, under it.
    for (const name of ['Middle', 'West']) {
      await bar.locator('input').fill(name);
      const iri = name === 'West' ? ids.west : ids.middle;
      await until(async () => page.evaluate((x) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris().join() === x, iri), `${name} found`);
      expect(place(await shown())).toEqual(place(before));
    }
    await bar.locator('input').fill('Corner');
    const under = async () => {
      const [a, b] = [(await shape(ids.corner).boundingBox())!, (await bar.boundingBox())!];
      return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    };
    await until(async () => page.evaluate((iri) => (window as any).__LA_GRAM_UI__.diagramCanvas.selectedIris().includes(iri), ids.corner), 'Corner found');
    expect(await under()).toBe(false);
    await page.keyboard.press('Escape');
    await bar.waitFor({ state: 'hidden' });
  });

  it('shows a concept in the middle at 100 % when the diagram is shown smaller than 25 %', async () => {
    await open(ids.long);
    const long = await shown();
    expect(long.scale).toBeLessThan(0.25);
    await page.evaluate((iri) => (window as any).__LA_GRAM_UI__.selectConcept(iri), ids.middle);
    await until(async () => (await shown()).scale === 1, 'the diagram at 100 %');
    const host = (await page.locator('.la-diagram-host:visible').boundingBox())!;
    const body = (await shape(ids.middle).locator('.la-shape-body').first().boundingBox())!;
    expect(Math.abs(body.x + body.width / 2 - host.x - host.width / 2)).toBeLessThan(4);
    expect(Math.abs(body.y + body.height / 2 - host.y - host.height / 2)).toBeLessThan(4);
  });

  it('fits a diagram again that was changed while its tab was hidden, and when its annotations are hidden and shown', async () => {
    const note = await page.evaluate((view) => {
      const app = (window as any).__LA_GRAM_APP__;
      const term = (value: string) => ({ termType: 'NamedNode', value });
      const overlay = 'https://example.org/model/overlay/board';
      const type = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
      app.components.store.addQuads([
        { termType: 'Quad', value: '', subject: term(overlay), predicate: term(type), object: term('https://meta.linked.archi/core-vis#Overlay'), graph: { termType: 'DefaultGraph', value: '' } },
      ]);
      const iri = app.components.viewManager.addFigure(view, { kind: 'note', text: 'Far below', bounds: { x: 200, y: 3000, width: 140, height: 50 }, overlay });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return iri as string;
    }, ids.small);
    // Small has been open in the model's first tab since the start, and that tab is hidden.
    await open(ids.small, 'its tab');
    await until(async () => (await shape(note).count()) === 1, 'the note drawn');
    const withNote = await shown();
    expect(withNote.margins).toSatisfy(() => isWhole(withNote));
    const button = page.locator('canvas-toolbar button[data-switch="annotations"]');
    await button.click();
    await until(async () => (await shape(note).count()) === 0, 'the note hidden');
    expect(place(await shown())).toEqual(['1.0000', '0.0', '0.0']);
    await button.click();
    await until(async () => (await shape(note).count()) === 1, 'the note shown');
    expect(place(await shown())).toEqual(place(withNote));
  });

  it('keeps the zoom and scroll of a diagram whose model moves to another namespace', async () => {
    await open(ids.plan);
    const host = (await page.locator('.la-diagram-host:visible').boundingBox())!;
    await page.mouse.move(host.x + host.width / 2, host.y + host.height / 2);
    await page.mouse.wheel(0, 100);
    await frames();
    const before = await shown();
    await page.evaluate(() => (window as any).__LA_GRAM_APP__.setModelNamespace('https://example.org/moved/'));
    await until(async () => (await shown()).view.startsWith('https://example.org/moved/'), 'the view under its new IRI');
    await frames();
    expect(place(await shown())).toEqual(place(before));
  });

  it('shows a model whole that la-gram lays out as it opens', async () => {
    await page.evaluate(async () => {
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const parts = Array.from({ length: 24 }, (_, i) => `<https://example.org/chain/p${i}> a arch:Element, arch:ModelConcept, <${AM4}ApplicationComponent> ; arch:inModel <https://example.org/chain/m> ; skos:prefLabel "Part ${i}"@en .`);
      const flows = Array.from({ length: 23 }, (_, i) => `<https://example.org/chain/f${i}> a arch:QualifiedRelationship, arch:ModelConcept, <${AM4}Flow> ; arch:inModel <https://example.org/chain/m> ; arch:source <https://example.org/chain/p${i}> ; arch:target <https://example.org/chain/p${i + 1}> .`);
      const text = ['@prefix arch: <https://meta.linked.archi/core#> .', '@prefix skos: <http://www.w3.org/2004/02/skos/core#> .', '<https://example.org/chain/m> a arch:Model ; skos:prefLabel "Chain"@en .', ...parts, ...flows].join('\n');
      await (window as any).__LA_GRAM_UI__.openModelText(text, 'chain.ttl');
    });
    // Laid out by ELK, a chain is much wider than the grid that it is first drawn in.
    await until(async () => {
      const s = await shown();
      return (await page.locator('.la-diagram-host:visible .djs-shape').count()) >= 24 && s.scale < 0.4;
    }, 'the chain laid out');
    await frames();
    const laidOut = await shown();
    expect(laidOut.margins).toSatisfy(() => isWhole(laidOut));
    findings.push('a diagram opens whole: at once, by a link, in full screen, laid out; kept until moved or changed: ok');
  });
});

describe('a model whose diagrams have no positions (Req 21.9, 21.14)', () => {
  let page: Page;
  const NS = 'https://example.org/unplaced/';
  const PREFIXES = [
    `@prefix e: <${NS}> .`,
    '@prefix arch: <https://meta.linked.archi/core#> .',
    '@prefix v: <https://meta.linked.archi/core-vis#> .',
    '@prefix skos: <http://www.w3.org/2004/02/skos/core#> .',
    '@prefix am: <https://meta.linked.archi/archimate4/onto#> .',
  ];
  const at = (x: number, y: number) => ` ; v:bounds-x ${x}.0 ; v:bounds-y ${y}.0 ; v:bounds-w 120.0 ; v:bounds-h 55.0`;
  const diagram = (id: string, label: string) => `e:${id} a arch:View, arch:Diagram ; arch:inModel e:model ; skos:prefLabel "${label}"@en .`;
  /** An element and its shape in a view. `place` holds the triples of its position. */
  const element = (view: string, id: string, place = '') =>
    `e:${id} a arch:Element, arch:ModelConcept, am:ApplicationComponent ; arch:inModel e:model ; arch:inView e:${view} ; skos:prefLabel "${id}"@en . ` +
    `e:node-${id} a v:ArchNode ; v:view e:${view} ; v:archElement e:${id}${place} .`;
  /** A flow between two elements and its line in a view. */
  const flow = (view: string, id: string, from: string, to: string) =>
    `e:${id} a arch:QualifiedRelationship, arch:ModelConcept, am:Flow ; arch:inModel e:model ; arch:inView e:${view} ; arch:source e:${from} ; arch:target e:${to} . ` +
    `e:line-${id} a v:Link ; v:view e:${view} ; v:archRelationship e:${id} ; v:source e:node-${from} ; v:target e:node-${to} .`;
  /**
   * Three diagrams. *Joined* has five elements in a tree and *Loose* has thirty that no line joins, all without a
   * position. *Arranged* has one element with a position and one without.
   */
  const MODEL_TEXT = [
    ...PREFIXES,
    'e:model a arch:Model ; skos:prefLabel "Unplaced"@en .',
    diagram('joined', 'Joined'),
    diagram('loose', 'Loose'),
    diagram('arranged', 'Arranged'),
    ...['a', 'b', 'c', 'd', 'f'].map((id) => element('joined', id)),
    ...[['a', 'b'], ['a', 'c'], ['b', 'd'], ['b', 'f']].map(([from, to]) => flow('joined', `${from}-${to}`, from!, to!)),
    ...Array.from({ length: 30 }, (_, i) => element('loose', `part-${i}`)),
    element('arranged', 'kept', at(300, 200)),
    element('arranged', 'bare'),
  ].join('\n');

  interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  /** The boxes of a view's shapes in the model, by the IRI of the shape. */
  const boxes = (on: Page, view: string) =>
    on.evaluate((iri) => {
      const nodes = (window as any).__LA_GRAM_APP__.components.viewManager.getNodes(iri) as Array<{ nodeIri: string; bounds: Box }>;
      return Object.fromEntries(nodes.map((n) => [n.nodeIri, n.bounds])) as Record<string, Box>;
    }, NS + view);
  const overlapping = (drawn: Record<string, Box>) => {
    const all = Object.values(drawn);
    return all.some((a, i) => all.some((b, j) => i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
  };
  /** The boxes as the canvas in use draws them, and whether all of the diagram is in sight. */
  const drawn = (on: Page) =>
    on.evaluate(() => {
      const canvas = (window as any).__LA_GRAM_UI__.diagramCanvas;
      const { x, y, width, height, inner, scale } = canvas.getDiagram().get('canvas').viewbox();
      const shapes = canvas.getDiagram().get('elementRegistry').getAll().filter((s: any) => s.parent && !s.waypoints) as Box[];
      return {
        view: canvas.currentView() as string,
        scale: scale as number,
        places: new Set(shapes.map((s) => `${s.x},${s.y}`)).size,
        whole: inner.x >= x && inner.y >= y && inner.x + inner.width <= x + width && inner.y + inner.height <= y + height,
      };
    });
  const openText = (on: Page, text: string) => on.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'unplaced.ttl') as Promise<void>, text);
  const lastToast = (on: Page) => on.locator('.la-toasts .la-toast-text').last().innerText();
  const openView = async (on: Page, view: string) => {
    await on.evaluate((iri) => (window as any).__LA_GRAM_UI__.openInPlace(iri), NS + view);
    await until(async () => (await drawn(on)).view === NS + view, `${view} drawn`);
  };

  beforeAll(async () => {
    ({ page } = await openPage());
    await page.locator(PALETTE_ACTOR).waitFor({ state: 'visible', timeout: 30_000 });
    await openText(page, MODEL_TEXT);
  }, 120_000);

  it('lays out each of them as the model opens, and says how many', async () => {
    expect(await lastToast(page)).toMatch(/^Opened unplaced\.ttl: \d+ triples, 2 diagrams laid out\.$/);
    for (const [view, count] of [['joined', 5], ['loose', 30]] as const) {
      const placed = await boxes(page, view);
      expect(Object.keys(placed)).toHaveLength(count);
      expect(overlapping(placed)).toBe(false);
      await openView(page, view);
      await until(async () => (await drawn(page)).whole, `${view} in sight`);
      expect((await drawn(page)).places).toBe(count);
    }
  });

  it('places elements that no line joins in rows that can be read, and not in one long row', async () => {
    const all = Object.values(await boxes(page, 'loose'));
    expect(new Set(all.map((b) => b.y)).size).toBeGreaterThan(2);
    await openView(page, 'loose');
    expect((await drawn(page)).scale).toBeGreaterThan(0.5);
  });

  it('leaves a diagram as it is in which one shape has a position', async () => {
    const placed = await boxes(page, 'arranged');
    expect(placed[`${NS}node-kept`]).toEqual({ x: 300, y: 200, width: 120, height: 55 });
    expect(placed[`${NS}node-bare`]).toMatchObject({ x: 0, y: 0 });
  });

  it('counts as part of opening: nothing to save or to undo, and no concept is dated as modified', async () => {
    await openView(page, 'joined');
    const before = await boxes(page, 'joined');
    const state = await page.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const modified = { termType: 'NamedNode', value: 'http://purl.org/dc/terms/modified' };
      // The model is the default graph. The metamodels beside it have dates of their own.
      const dated = app.components.store.getQuads(null, modified).filter((q: any) => q.graph.termType === 'DefaultGraph');
      return { dirty: app.isDirty() as boolean, dated: dated.map((q: any) => q.subject.value) as string[] };
    });
    expect(state).toEqual({ dirty: false, dated: [] });
    await page.locator('.la-diagram-host:visible').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('ControlOrMeta+z');
    expect(await boxes(page, 'joined')).toEqual(before);
  });

  it('saves the positions with the model, and does not lay it out again', async () => {
    const before = { joined: await boxes(page, 'joined'), loose: await boxes(page, 'loose') };
    const saved = await page.evaluate(() => (window as any).__LA_GRAM_APP__.saveModel() as { text: string; fileName: string });
    await page.evaluate(({ text, fileName }) => (window as any).__LA_GRAM_UI__.openModelText(text, fileName), saved);
    expect(await lastToast(page)).toMatch(/^Opened .*: \d+ triples\.$/);
    expect({ joined: await boxes(page, 'joined'), loose: await boxes(page, 'loose') }).toEqual(before);
  });

  it('arranges a diagram without lines in rows too, with Arrange view…', async () => {
    await openView(page, 'loose');
    await page.evaluate((view) => {
      const app = (window as any).__LA_GRAM_APP__;
      for (const [i, n] of app.components.viewManager.getNodes(view).entries()) {
        app.components.viewManager.updateNodeBounds(view, n.nodeIri, { ...n.bounds, x: 200 + 5 * i, y: 100 + 5 * i });
      }
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }, `${NS}loose`);
    expect(overlapping(await boxes(page, 'loose'))).toBe(true);
    await page.locator('canvas-toolbar button[data-action="arrange-view"]').click();
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    await dialog.locator('.la-button.primary').click();
    await until(async () => !overlapping(await boxes(page, 'loose')), 'the layout', 30_000);
    const all = Object.values(await boxes(page, 'loose'));
    expect(new Set(all.map((b) => b.y)).size).toBeGreaterThan(2);
    // The drawing stays where its top left was.
    expect([Math.min(...all.map((b) => b.x)), Math.min(...all.map((b) => b.y))]).toEqual([200, 100]);
  });

  it('lays out a model that the page opens from its address too, one without any shape as well', async () => {
    const plain = [
      ...PREFIXES,
      'e:model a arch:Model ; skos:prefLabel "Chain"@en .',
      ...Array.from({ length: 5 }, (_, i) => `e:p${i} a arch:Element, arch:ModelConcept, am:ApplicationComponent ; arch:inModel e:model ; skos:prefLabel "Part ${i}"@en .`),
      ...Array.from({ length: 4 }, (_, i) => `e:r${i} a arch:QualifiedRelationship, arch:ModelConcept, am:Flow ; arch:inModel e:model ; arch:source e:p${i} ; arch:target e:p${i + 1} .`),
    ].join('\n');
    const openWithPage = async (text: string) => {
      const session = await openSession();
      sessions.push(session);
      await session.page.route('**/with-page.ttl', (route) => route.fulfill({ status: 200, contentType: 'text/turtle', body: text }));
      await session.page.goto(`${server.baseUrl}/index.html?model=with-page.ttl`, { waitUntil: 'load' });
      await waitForAppReady(session.page);
      return session.page;
    };
    const unplaced = await openWithPage(MODEL_TEXT);
    await until(async () => {
      const all = await boxes(unplaced, 'loose');
      return Object.keys(all).length === 30 && !overlapping(all);
    }, 'the diagrams laid out');
    expect(overlapping(await boxes(unplaced, 'joined'))).toBe(false);

    // Five elements in a chain are under each other, and in the session's grid beside each other.
    const chain = await openWithPage(plain);
    await until(async () => (await drawn(chain)).places === 5, 'the chain drawn');
    await until(async () => chain.evaluate(() => {
      const app = (window as any).__LA_GRAM_APP__;
      const ys = app.components.viewManager.getNodes(app.session.activeViewIri).map((n: any) => n.bounds.y);
      return new Set(ys).size === 5;
    }), 'the chain laid out');
    findings.push('diagrams without positions: laid out on opening, by a link too, in rows without lines, saved: ok');
  }, 90_000);
});
