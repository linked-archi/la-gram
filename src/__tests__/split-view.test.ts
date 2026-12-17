// @vitest-environment jsdom

/**
 * The views at once (Req 24), end to end: the real `createApp()` mounted by the real
 * `mountUi()`, split from the toolbar's command, the menus' *Open beside* and *Open in a new tab*,
 * the panes and their tabs pressed as a modeller presses them (WB-20..WB-23).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import type { DiagramCanvas } from '../ui/canvas/diagram-canvas.js';
import type { DockviewApi } from 'dockview';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const MARKER = 'la-selected-elsewhere';
const SKOS_PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';

let app: App;
let ui: MountedUi;

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const dialogs: Dialogs = {
    prompt: vi.fn(async () => null),
    form: vi.fn(async () => null),
    confirm: vi.fn(async () => true),
    choose: vi.fn(async () => null),
    info: vi.fn(async () => undefined),
    toast: vi.fn(),
  };
  const root = document.createElement('div');
  document.body.append(root);
  ui = mountUi(app, root, { dialogs, pickFile: async () => null, saveFile: () => undefined });
  app.announceLoadedMetamodel();
}, 60_000);

afterAll(() => ui.dispose());

/** After the task that changed the model: the other panes are brought up to date then (SV-DD-2). */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const press = (element: Element) => element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
const keysOf = (canvas: DiagramCanvas) =>
  (canvas.getDiagram() as unknown as { get(name: string): { getBinding(): unknown } }).get('keyboard').getBinding();
const marked = (canvas: DiagramCanvas, iri: string, marker = MARKER): boolean => {
  const diagram = canvas.getDiagram() as unknown as { get(name: string): unknown };
  const registry = diagram.get('elementRegistry') as { getAll(): Array<{ businessObject?: { iri?: string } }> };
  const djs = diagram.get('canvas') as { hasMarker(element: unknown, marker: string): boolean };
  const shapes = registry.getAll().filter((e) => e.businessObject?.iri === iri);
  return shapes.length > 0 && shapes.every((s) => djs.hasMarker(s, marker));
};

// The views' dock (WB-DD-14): its tabs, rows and contents are in its shadow root.
const dockRoot = () => ui.views.shadowRoot!;
const tabOf = (pane: { id: string }) => dockRoot().querySelector<HTMLButtonElement>(`.pane-tab[data-pane="${pane.id}"]`)!;
const titles = () => [...dockRoot().querySelectorAll('.pane-tab')].map((t) => t.textContent!.trim());
const closeOf = (pane: { id: string }) => tabOf(pane).parentElement!.querySelector<HTMLButtonElement>('.pane-close')!;
const contentOf = (pane: { id: string }) => dockRoot().querySelector(`slot[name="${pane.id}"]`)!.parentElement!;
const tabRowsShown = () => [...dockRoot().querySelectorAll<HTMLElement>('.dv-tabs-and-actions-container')].map((r) => r.style.display !== 'none');
/**
 * The panes' groups as dockview lays them out: a `row` side by side, a `column` one above the other, each group its
 * panes' ids. A row or column of one, which dockview may keep as panes close, is the one it holds.
 */
type GridNode = { type: 'leaf' | 'branch'; data: any };
const arrangement = () => {
  const { root, orientation } = (ui.views as unknown as { api: DockviewApi }).api.toJSON().grid;
  const walk = (node: GridNode, across: boolean): unknown => {
    if (node.type === 'leaf') return node.data.views.join(' ');
    const children = node.data.map((n: GridNode) => walk(n, !across));
    return children.length === 1 ? children[0] : { [across ? 'row' : 'column']: children };
  };
  return walk(root as GridNode, orientation === 'HORIZONTAL');
};
/** Dockview opens a pressed tab a frame later, a drag of it having had the chance to start. */
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const pressTab = async (pane: { id: string }) => {
  tabOf(pane).closest('.dv-tab')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
  await frame();
};
const treeAction = (action: string, iri: string) =>
  ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action, iri, kind: 'view' } }));

/** An element of the model, placed in `viewIri`. */
const placed = (viewIri: string, label: string, x = 100): string => {
  const iri = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label }).value;
  app.components.viewManager.addElementToView(viewIri, iri, { x, y: 100, width: 120, height: 55 });
  app.components.eventBus.emit('model-changed', { origin: 'test' });
  return iri;
};

describe('the views at once (Req 24)', () => {
  let main: string;
  let detail: string;
  let shared: string;

  it('splits side by side: a pane more on the same view, in use, each pane its own canvas and tab (SV-1, SV-6, WB-20)', async () => {
    main = app.session.activeViewIri!;
    app.session.renameView(main, 'Main');
    shared = placed(main, 'Web Shop');
    expect(ui.panes()).toHaveLength(1);
    expect(ui.appToolbar.split).toBe(false);
    // One pane: no tab row, nothing marked in use.
    expect(tabRowsShown()).toEqual([false]);
    expect(ui.panes()[0]!.element.classList.contains('la-pane-in-use')).toBe(false);

    await ui.runCommand({ command: 'split', value: 'side-by-side' });
    const [first, second] = ui.panes();
    expect(ui.panes()).toHaveLength(2);
    expect(ui.appToolbar.split).toBe(true);
    expect(first!.viewIri).toBe(main);
    expect(second!.viewIri).toBe(main);
    expect(second!.inUse).toBe(true);
    expect(ui.diagramCanvas).toBe(second!.canvas);
    expect(first!.canvas).not.toBe(second!.canvas);
    // Beside it, in a group of its own.
    expect(arrangement()).toEqual({ row: [first!.id, second!.id] });
    // Each draws the view.
    expect(first!.canvas.getElement(shared)).toBeDefined();
    expect(second!.canvas.getElement(shared)).toBeDefined();
    // Tabs: the view's name; the pane in use marked.
    expect(tabRowsShown()).toEqual([true, true]);
    expect(titles()).toEqual(['Main', 'Main']);
    expect(second!.element.classList.contains('la-pane-in-use')).toBe(true);
    expect(first!.element.classList.contains('la-pane-in-use')).toBe(false);
    // Only the pane in use takes the keys (SV-DD-2).
    expect(keysOf(second!.canvas)).toBe(document);
    expect(keysOf(first!.canvas)).toBeFalsy();
  });

  it('opens a view in the pane in use; pressing another, or its tab, puts it in use, with its view, history and keys (SV-3)', async () => {
    detail = app.session.createView('Diagram', { label: 'Detail', open: false });
    await ui.runCommand({ command: 'open-view', value: detail });
    let [first, second] = ui.panes();
    expect(second!.viewIri).toBe(detail);
    expect(first!.viewIri).toBe(main);
    expect(app.session.activeViewIri).toBe(detail);
    expect(ui.appToolbar.activeViewIri).toBe(detail);
    // Its own history: back to Main.
    expect(ui.appToolbar.backLabel).toBe('Main');
    expect(tabOf(second!).textContent!.trim()).toBe('Detail');

    const drawn = first!.canvas.getDiagram();
    press(first!.element);
    [first, second] = ui.panes();
    expect(first!.inUse).toBe(true);
    expect(app.session.activeViewIri).toBe(main);
    expect(ui.appToolbar.activeViewIri).toBe(main);
    expect(ui.diagramCanvas).toBe(first!.canvas);
    // Drawn already: the same diagram, not drawn again.
    expect(first!.canvas.getDiagram()).toBe(drawn);
    expect(first!.canvas.getElement(shared)).toBeDefined();
    // The first pane's history has nothing before Main.
    expect(ui.appToolbar.backLabel).toBe('');
    expect(keysOf(first!.canvas)).toBe(document);
    expect(keysOf(second!.canvas)).toBeFalsy();
    expect(first!.element.classList.contains('la-pane-in-use')).toBe(true);

    // Its tab pressed: the same (WB-22).
    await pressTab(second!);
    expect(ui.panes()[1]!.inUse).toBe(true);
    expect(app.session.activeViewIri).toBe(detail);
    expect(keysOf(second!.canvas)).toBe(document);
    press(first!.element);
  });

  it('shows a change in every pane at once, and the events about the open view only in its own (SV-7, SV-DD-2)', async () => {
    const [first, second] = ui.panes();
    // The second pane on Main too.
    press(second!.element);
    await ui.runCommand({ command: 'open-view', value: main });
    press(first!.element);
    expect(ui.panes().map((p) => p.viewIri)).toEqual([main, main]);

    // Added to the view in the store: drawn in the pane in use at once, in the other after the task.
    const added = placed(main, 'Payments', 400);
    expect(first!.canvas.getElement(added)).toBeDefined();
    await settled();
    expect(second!.canvas.getElement(added)).toBeDefined();

    // Renamed as the property panel renames: the App writes it and says so; every pane says so.
    app.components.eventBus.emit('property-edited', { elementIri: added, property: SKOS_PREF_LABEL, value: 'Payments Hub', language: 'en' });
    await settled();
    expect(second!.canvas.getElement(added)?.label).toBe('Payments Hub');

    // A palette drop goes into the open view, Main, in the pane in use; the other pane, on Detail, does not draw it.
    press(second!.element);
    await ui.runCommand({ command: 'open-view', value: detail });
    press(first!.element);
    app.components.eventBus.emit('palette-drag', { typeIri: `${AM4}ApplicationService`, modelIri: app.session.modelIri, x: 50, y: 300 });
    await settled();
    const dropped = app.components.viewManager.getNodes(main).map((n) => n.elementIri).find((iri) => ![shared, added].includes(iri))!;
    expect(first!.canvas.getElement(dropped)).toBeDefined();
    expect(second!.canvas.getElement(dropped)).toBeUndefined();
    expect(app.components.viewManager.getNodes(detail)).toHaveLength(0);

    // Deleted from the model: gone from every pane.
    app.components.elementManager.deleteElement(added);
    app.components.eventBus.emit('element-deleted', { iri: added, elementIri: added });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await settled();
    expect(first!.canvas.getElement(added)).toBeUndefined();
  });

  it('outlines in the other pane what is selected in the pane in use — until Sync selection is off (SV-8)', async () => {
    const [first, second] = ui.panes();
    press(second!.element);
    await ui.runCommand({ command: 'open-view', value: main });
    press(first!.element);
    first!.canvas.selectIris([shared]);
    expect(ui.propertyPanel.selectedIri).toBe(shared);
    expect(marked(second!.canvas, shared)).toBe(true);
    // Never in the pane in use itself.
    expect(marked(first!.canvas, shared)).toBe(false);

    // The other pane in use: its own selection (none) shown, and the marks go the other way.
    press(second!.element);
    expect(marked(second!.canvas, shared)).toBe(false);
    second!.canvas.selectIris([shared]);
    expect(marked(first!.canvas, shared)).toBe(true);

    await ui.runCommand({ command: 'split', value: 'sync-selection' });
    expect(ui.appToolbar.syncSelection).toBe(false);
    expect(marked(first!.canvas, shared)).toBe(false);
    await ui.runCommand({ command: 'split', value: 'sync-selection' });
    expect(ui.appToolbar.syncSelection).toBe(true);
    expect(marked(first!.canvas, shared)).toBe(true);
    second!.canvas.selectIris([]);
  });

  it('opens a pane under the pane in use, outlining in every other, and closes the other panes (SV-1, WB-21, WB-22)', async () => {
    const [first, second] = ui.panes();
    await ui.runCommand({ command: 'split', value: 'stacked' });
    expect(ui.panes()).toHaveLength(3);
    const third = ui.panes()[2]!;
    expect(third.inUse).toBe(true);
    expect(third.viewIri).toBe(second!.viewIri);
    // Under the pane it opens from, in a group of its own.
    expect(arrangement()).toEqual({ row: [first!.id, { column: [second!.id, third.id] }] });
    expect(titles()).toEqual(['Main', 'Main', 'Main']);
    // What the pane in use selects, outlined in each other pane.
    third.canvas.selectIris([shared]);
    expect(marked(first!.canvas, shared)).toBe(true);
    expect(marked(second!.canvas, shared)).toBe(true);
    expect(marked(third.canvas, shared)).toBe(false);
    third.canvas.selectIris([]);

    await ui.runCommand({ command: 'split', value: 'close' });
    expect(ui.panes()).toHaveLength(1);
    expect(ui.panes()[0]!.canvas).toBe(third.canvas);
    expect(ui.appToolbar.split).toBe(false);
    expect(ui.panes()[0]!.element.classList.contains('la-pane-in-use')).toBe(false);
    expect(tabRowsShown()).toEqual([false]);
    expect([first!.element.isConnected, second!.element.isConnected]).toEqual([false, false]);
    // Its keys still bound: the one canvas takes them.
    expect(keysOf(third.canvas)).toBe(document);
  });

  it('opens a view beside from the model tree and from a view reference: in the pane beside, or a pane more (SV-5, WB-21)', async () => {
    treeAction('open-view-beside', detail);
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(2));
    await settled();
    let [first, second] = ui.panes();
    expect(first!.viewIri).toBe(main);
    expect(second!.viewIri).toBe(detail);
    expect(second!.inUse).toBe(true);
    expect(ui.views.sameGroup(first!.id, second!.id)).toBe(false);

    // From a reference in Main: into the pane beside, which is put in use — no pane more.
    await ui.runCommand({ command: 'open-view', value: main });
    press(first!.element);
    app.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:n', viewIri: detail, beside: true });
    await settled();
    [first, second] = ui.panes();
    expect(ui.panes()).toHaveLength(2);
    expect(second!.inUse).toBe(true);
    expect(second!.viewIri).toBe(detail);
    expect(first!.viewIri).toBe(main);
  });

  it('opens a view in a new tab among the pane in use’s, the pane it covers clipped away (WB-21, WB-DD-14)', async () => {
    const [first, second] = ui.panes();
    press(first!.element);
    treeAction('open-view-in-new-tab', detail);
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(3));
    await settled();
    const third = ui.panes()[2]!;
    expect(third.inUse).toBe(true);
    expect(third.viewIri).toBe(detail);
    expect(arrangement()).toEqual({ row: [`${first!.id} ${third.id}`, second!.id] });
    expect(titles()).toEqual(['Main', 'Detail', 'Detail']);
    // The pane under it: not open, clipped away, still in the page with its drawing.
    expect(ui.views.isOpen(first!.id)).toBe(false);
    expect(contentOf(first!).classList.contains('pane-hidden')).toBe(true);
    expect(contentOf(third).classList.contains('pane-hidden')).toBe(false);
    expect(first!.element.isConnected).toBe(true);
    expect(first!.canvas.getElement(shared)).toBeDefined();

    // From a reference: another tab, the same way.
    app.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:n', viewIri: main, newTab: true });
    await settled();
    expect(ui.panes()).toHaveLength(4);
    const fourth = ui.panes()[3]!;
    expect(fourth.inUse).toBe(true);
    expect(fourth.viewIri).toBe(main);
    expect(ui.views.sameGroup(fourth.id, third.id)).toBe(true);

    // *Open beside* now: the pane beside, in another group — not a tab of its own group, though used since.
    treeAction('open-view-beside', main);
    await settled();
    expect(ui.panes()).toHaveLength(4);
    expect(ui.panes()[1]!.inUse).toBe(true);
    expect(ui.panes()[1]!.viewIri).toBe(main);

    // The first's tab pressed: open again, and in use.
    await pressTab(first!);
    expect(ui.panes()[0]!.inUse).toBe(true);
    expect(app.session.activeViewIri).toBe(main);
    expect(contentOf(first!).classList.contains('pane-hidden')).toBe(false);
    ui.closeOtherPanes();
    expect(ui.panes()).toHaveLength(1);
  });

  it('closes the pane of a view deleted, and a pane by its tab’s ×, the one used before it put in use (SV-4, SV-7, WB-21)', async () => {
    const [one] = ui.panes();
    await ui.split('side-by-side');
    await ui.split('side-by-side');
    const [, two, doomed] = ui.panes();
    // A view deleted: its pane closes.
    const extra = app.session.createView('Diagram', { label: 'Extra', open: false });
    await ui.runCommand({ command: 'open-view', value: extra });
    expect(ui.panes()[2]!.viewIri).toBe(extra);
    press(two!.element);
    app.session.deleteView(extra);
    await settled();
    expect(ui.panes().map((p) => p.id)).toEqual([one!.id, two!.id]);
    expect(doomed!.element.isConnected).toBe(false);

    // Three panes again; used: the second, then the third, then the first.
    await ui.split('side-by-side');
    const four = ui.panes()[2]!;
    press(one!.element);
    press(four.element);
    press(two!.element);
    // The pane in use closed by its tab's ×: the one used before it is put in use — not the first.
    closeOf(two!).click();
    expect(ui.panes()).toHaveLength(2);
    expect(ui.panes().find((p) => p.inUse)!.canvas).toBe(four.canvas);
    expect(app.session.activeViewIri).toBe(four.viewIri);
    // A pane not in use closed: the one in use stays.
    closeOf(one!).click();
    expect(ui.panes()).toHaveLength(1);
    expect(ui.panes()[0]!.canvas).toBe(four.canvas);
    expect(ui.panes()[0]!.inUse).toBe(true);
  });

  it('shows a catalog in a pane, the canvas toolbar only over a diagram in use (SV-6)', async () => {
    const catalog = app.session.createView('Catalog', { label: 'Inventory', open: false });
    await ui.openBeside(catalog);
    const [first, second] = ui.panes();
    expect(second!.kind).toBe('catalog');
    expect(second!.element.querySelector('catalog-view')!.hidden).toBe(false);
    expect(second!.element.querySelector<HTMLElement>('.la-diagram-host')!.hidden).toBe(true);
    expect(ui.canvasToolbar.hidden).toBe(true);
    expect(tabOf(second!).textContent!.trim()).toBe('Inventory (catalog)');
    press(first!.element);
    expect(ui.canvasToolbar.hidden).toBe(false);
    expect(ui.activeCanvasView()).toBe('diagram');
    // Sync selection: the catalog marks the row of what the diagram in use has selected.
    first!.canvas.selectIris([shared]);
    expect(second!.element.querySelector('catalog-view')!.selectedIri).toBe(shared);
    first!.canvas.selectIris([]);
    expect(second!.element.querySelector('catalog-view')!.selectedIri).toBe('');
    press(second!.element);
    expect(ui.activeCanvasView()).toBe('catalog');
    press(first!.element);
    ui.closeOtherPanes();
  });

  it('marks and locks what collaborators hold in every pane, a pane opened later too', async () => {
    ui.setCanvasMarkers('la-remote-selected', new Set([shared]));
    ui.setLockedIris(new Set([shared]));
    await ui.split('side-by-side');
    for (const p of ui.panes()) expect(marked(p.canvas, shared, 'la-remote-selected')).toBe(true);
    ui.setCanvasMarkers('la-remote-selected', new Set());
    ui.setLockedIris(new Set());
    for (const p of ui.panes()) expect(marked(p.canvas, shared, 'la-remote-selected')).toBe(false);
  });

  let moved: { text: string; fileName: string };
  let movedViews: string[];

  it('keeps the panes when the model moves to another namespace, and closes them when another model opens (SV-9)', async () => {
    const [, second] = ui.panes();
    press(second!.element);
    await ui.runCommand({ command: 'open-view', value: detail });
    press(ui.panes()[0]!.element);
    const namespace = 'https://example.org/moved/';
    app.setModelNamespace(namespace, { rename: true });
    await settled();
    expect(ui.panes()).toHaveLength(2);
    movedViews = ui.panes().map((p) => p.viewIri!);
    expect(movedViews.every((v) => v.startsWith(namespace))).toBe(true);
    expect(movedViews[1]).toBe(namespace + detail.slice(detail.indexOf('view/')));
    expect(ui.panes()[1]!.canvas.currentView()).toBe(movedViews[1]);
    moved = app.saveModel();

    app.newModel('Another');
    await settled();
    expect(ui.panes()).toHaveLength(1);
    expect(ui.appToolbar.split).toBe(false);
    expect(ui.panes()[0]!.viewIri).toBe(app.session.activeViewIri);
  });

  it('puts a model’s panes back when it opens again: each on its view, the one in use as it was (WB-23)', async () => {
    await app.openModel(moved.text, moved.fileName);
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(2));
    await settled();
    expect(ui.panes().map((p) => p.viewIri)).toEqual(movedViews);
    expect(ui.panes().map((p) => p.inUse)).toEqual([true, false]);
    expect(app.session.activeViewIri).toBe(movedViews[0]);
    for (const p of ui.panes()) expect(p.canvas.currentView()).toBe(p.viewIri);
    expect(titles()).toEqual(['Main', 'Detail']);
    expect(arrangement()).toEqual({ row: ui.panes().map((p) => p.id) });
    expect(keysOf(ui.panes()[0]!.canvas)).toBe(document);
    expect(keysOf(ui.panes()[1]!.canvas)).toBeFalsy();

    // A view gone since it was kept: its pane is not put back.
    const temp = app.session.createView('Diagram', { label: 'Temp', open: false });
    await ui.openInNewTab(temp);
    expect(ui.panes()).toHaveLength(3);
    app.newModel('Yet another');
    await settled();
    await app.openModel(moved.text, moved.fileName);
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(2));
    await settled();
    expect(ui.panes().map((p) => p.viewIri)).toEqual(movedViews);
    expect(ui.views.paneIds()).toHaveLength(2);
  });

  it('splits from the top bar: Split beside the View list, its menu opening panes (SV-1, WB-21)', async () => {
    ui.closeOtherPanes();
    const bar = ui.appToolbar.shadowRoot!;
    const open = async () => {
      bar.querySelector<HTMLButtonElement>('button[data-menu="split"]')!.click();
      await ui.appToolbar.updateComplete;
      return bar.querySelector('.dropdown.split')!;
    };
    const entries = (menu: Element) =>
      [...menu.querySelectorAll('button')].map((b) => ({
        label: b.querySelector('.label')!.textContent,
        checked: b.getAttribute('aria-checked'),
        disabled: b.disabled,
      }));
    // Beside the View list's ＋.
    const button = bar.querySelector('button[data-menu="split"]')!;
    expect(button.parentElement!.previousElementSibling!.querySelector('[data-menu="new-view"]')).not.toBeNull();
    expect(button.getAttribute('aria-label')).toBe('Split');
    await ui.appToolbar.updateComplete;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    let menu = await open();
    expect(entries(menu)).toEqual([
      { label: 'Side by side', checked: null, disabled: false },
      { label: 'One above the other', checked: null, disabled: false },
      { label: 'Close the other panes', checked: null, disabled: true },
      { label: 'Sync selection', checked: 'true', disabled: false },
    ]);
    menu.querySelector<HTMLButtonElement>('[data-value="stacked"]')!.click();
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(2));
    await ui.appToolbar.updateComplete;
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(JSON.stringify(arrangement())).toContain('"column":');
    menu = await open();
    expect(entries(menu).map((e) => [e.label, e.checked, e.disabled])).toEqual([
      ['Side by side', null, false],
      ['One above the other', null, false],
      ['Close the other panes', null, false],
      ['Sync selection', 'true', false],
    ]);
    menu.querySelector<HTMLButtonElement>('[data-value="close"]')!.click();
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(1));
  });
});

describe('a drag carried into the pane it reaches (Req 24.10)', () => {
  /** diagram-js's dragging, in manual mode: jsdom lays nothing out, so the pointer's place and what is under it are told. */
  type Dragging = {
    setOptions(options: { manual?: boolean }): void;
    context(): { prefix: string; data?: { context?: { shapes?: unknown[] } } } | null | undefined;
    hover(event: { element: unknown; gfx: unknown }): void;
    move(event: MouseEvent, activate?: boolean): void;
    end(): void;
  };
  type Shape = { businessObject?: { iri?: string }; waypoints?: unknown };
  const djs = (canvas: DiagramCanvas) => canvas.getDiagram() as unknown as { get<T>(name: string): T };
  const dragging = (canvas: DiagramCanvas) => djs(canvas).get<Dragging>('dragging');
  const shapeOf = (canvas: DiagramCanvas, iri: string) =>
    djs(canvas).get<{ getAll(): Shape[] }>('elementRegistry').getAll().find((s) => s.businessObject?.iri === iri && !s.waypoints)!;
  const pointer = (x = 300, y = 200) => new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: x, clientY: y, buttons: 1 });
  /** The pointer, the button held, comes over a pane's diagram. */
  const reach = (pane: { element: HTMLElement }) => pane.element.querySelector('.la-diagram-host svg')!.dispatchEvent(pointer());
  /** Let go over a pane's diagram, on its background. */
  const letGo = (canvas: DiagramCanvas) => {
    const root = djs(canvas).get<{ getRootElement(): unknown }>('canvas').getRootElement();
    dragging(canvas).hover({ element: root, gfx: djs(canvas).get<{ getGraphics(e: unknown): unknown }>('elementRegistry').getGraphics(root) });
    dragging(canvas).move(pointer(320, 220));
    dragging(canvas).end();
  };
  /** Placements moved on a pane's diagram, the first held: pressed on its graphics. */
  const moveOn = (canvas: DiagramCanvas, iris: string[]) => {
    canvas.selectIris(iris);
    const held = shapeOf(canvas, iris[0]!);
    const pressed = new MouseEvent('mousedown', { clientX: 60, clientY: 60, button: 0 });
    Object.defineProperty(pressed, 'target', { value: djs(canvas).get<{ getGraphics(e: unknown): Element }>('elementRegistry').getGraphics(held) });
    djs(canvas).get<{ start(event: MouseEvent, shape: unknown, activate: boolean): void }>('move').start(pressed, held, true);
  };
  const elementsIn = (view: string) => app.components.viewManager.getNodes(view).map((n) => n.elementIri);
  const count = (list: string[], iri: string) => list.filter((i) => i === iri).length;

  let from: string;
  let into: string;

  beforeAll(async () => {
    ui.closeOtherPanes();
    from = app.session.createView('Diagram', { label: 'Carried from', open: false });
    into = app.session.createView('Diagram', { label: 'Carried into', open: false });
    await ui.runCommand({ command: 'open-view', value: from });
    await ui.openBeside(into);
    expect(ui.panes().map((p) => p.viewIri)).toEqual([from, into]);
    for (const p of ui.panes()) dragging(p.canvas).setOptions({ manual: true });
  });

  it('puts the pane a palette entry is dragged onto in use, and places the entry in its view when let go there', async () => {
    const [first, second] = ui.panes();
    press(first!.element);
    expect(ui.diagramCanvas).toBe(first!.canvas);
    const before = elementsIn(into).length;
    ui.palettePanel.dispatchEvent(
      new CustomEvent('palette-drag-start', {
        detail: { iri: `${AM4}BusinessActor`, label: 'Business Actor', kind: 'element', sourceEvent: new MouseEvent('mousedown', { clientX: 10, clientY: 10, button: 0 }) },
      }),
    );
    expect(dragging(first!.canvas).context()?.prefix).toBe('create');

    reach(second!);
    expect(ui.panes()[1]!.inUse).toBe(true);
    expect(ui.diagramCanvas).toBe(second!.canvas);
    expect(app.session.activeViewIri).toBe(into);
    // Ended where it began, begun again here.
    expect(dragging(first!.canvas).context()).toBeFalsy();
    expect(dragging(second!.canvas).context()?.prefix).toBe('create');

    letGo(second!.canvas);
    await settled();
    expect(elementsIn(from)).toEqual([]);
    expect(elementsIn(into)).toHaveLength(before + 1);
  });

  it('carries a model tree row dragged with a catalog in use onto the first pane’s diagram it reaches; let go, nothing', async () => {
    const [first, second] = ui.panes();
    press(first!.element);
    const row = placed(from, 'Dragged by its row');
    const catalog = app.session.createView('Catalog', { label: 'Carried list', open: false });
    await ui.runCommand({ command: 'open-view', value: catalog });
    expect(ui.activeCanvasView()).toBe('catalog');
    const dragRow = () =>
      ui.modelExplorer.dispatchEvent(
        new CustomEvent('explorer-drag-start', { detail: { iri: row, kind: 'element', sourceEvent: new MouseEvent('mousemove', { clientX: 10, clientY: 10, buttons: 1 }) } }),
      );

    // Let go before it reaches a diagram: over.
    dragRow();
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    reach(second!);
    expect(ui.panes()[0]!.inUse).toBe(true);

    dragRow();
    reach(second!);
    expect(ui.panes()[1]!.inUse).toBe(true);
    expect(dragging(second!.canvas).context()?.prefix).toBe('create');
    letGo(second!.canvas);
    await settled();
    expect(count(elementsIn(into), row)).toBe(1);

    press(first!.element);
    await ui.runCommand({ command: 'open-view', value: from });
  });

  it('places what is moved onto a pane on another view there — one element as the tree places it, several as pasted — and moves them on back in their own', async () => {
    const [first, second] = ui.panes();
    press(first!.element);
    const [one, x, y] = [placed(from, 'Moved alone', 400), placed(from, 'Moved X', 600), placed(from, 'Moved Y', 800)];
    const placedBefore = elementsIn(from).length;

    // One element: placed as the tree places it, its relationships asked about.
    moveOn(first!.canvas, [one]);
    reach(second!);
    expect(ui.panes()[1]!.inUse).toBe(true);
    letGo(second!.canvas);
    await settled();
    expect(count(elementsIn(into), one)).toBe(1);

    // Two: as a paste places them, the same elements; the pane moved from keeps them where they were.
    press(first!.element);
    moveOn(first!.canvas, [x, y]);
    reach(second!);
    expect(dragging(first!.canvas).context()).toBeFalsy();
    expect(dragging(second!.canvas).context()?.prefix).toBe('create');
    letGo(second!.canvas);
    await settled();
    expect([count(elementsIn(into), x), count(elementsIn(into), y)]).toEqual([1, 1]);
    expect(elementsIn(from)).toHaveLength(placedBefore);
    // Selected where they were placed. The pane moved from has its selection back, without a context pad: one on the
    // page, the pane in use's.
    expect(new Set(second!.canvas.selectedIris())).toEqual(new Set([x, y]));
    expect(new Set(first!.canvas.selectedIris())).toEqual(new Set([x, y]));
    expect(first!.element.querySelector('.djs-context-pad.open')).toBeNull();
    expect(second!.element.querySelector('.djs-context-pad.open')).not.toBeNull();

    // Over the other pane and back: a move again, of the same two, and nothing placed anywhere.
    press(first!.element);
    const inInto = elementsIn(into).length;
    moveOn(first!.canvas, [x, y]);
    reach(second!);
    reach(first!);
    expect(ui.panes()[0]!.inUse).toBe(true);
    expect(dragging(second!.canvas).context()).toBeFalsy();
    const moving = dragging(first!.canvas).context();
    expect(moving?.prefix).toBe('shape.move');
    expect((moving?.data?.context?.shapes as Shape[]).map((s) => s.businessObject?.iri).sort()).toEqual([x, y].sort());
    letGo(first!.canvas);
    await settled();
    expect(elementsIn(from)).toHaveLength(placedBefore);
    expect(elementsIn(into)).toHaveLength(inInto);
  });
});
