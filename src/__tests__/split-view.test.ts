// @vitest-environment jsdom

/**
 * The views at once (Req 24), end to end: the real `createApp()` mounted by the real
 * `mountUi()`, split from the toolbar's command, the menus' *Open beside* and *Open in a new tab*,
 * the panes and their tabs pressed as a modeller presses them (WB-20..WB-23).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { mountUi, VIOLATION_MARKER, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { DiagramCanvas } from '../ui/canvas/diagram-canvas.js';
import type { DockviewApi } from 'dockview';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { LaViews, SESSION_VIEWS_KEY } from '../ui/dock/views.js';
import { MemoryStorage } from '../git/__tests__/memory-storage.js';
import { startMerging } from '../git/merge-support.js';
import { quadsOf, snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { IRI, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { declaredNamespaceQuads, namespaceQuads, planNamespaceChange, readModelNamespace } from '@linked.archi/kernel/model-manager/model-namespace.js';
import * as Y from 'yjs';
import { RdfYjsBinding } from '../collab/rdf-yjs-binding.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { ModelIO } from '@linked.archi/kernel/import-export/model-io.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const MARKER = 'la-selected-elsewhere';
const SKOS_PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';

let app: App;
let ui: MountedUi;
/** The dialogs: nothing answered, and yes to what is confirmed, unless a test answers otherwise. */
const dialogs: Dialogs = {
  prompt: vi.fn(async () => null),
  form: vi.fn(async () => null),
  confirm: vi.fn(async () => true),
  choose: vi.fn(async () => null),
  info: vi.fn(async () => undefined),
  toast: vi.fn(),
};

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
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

/** An element of the model, placed in the view in use as one step on its tab's undo stack. */
const placedAsStep = (label: string): { view: string; iri: string } => {
  const view = app.session.activeViewIri!;
  const iri = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label }).value;
  ui.diagramCanvas.recordChange(() => app.components.viewManager.addElementToView(view, iri, { x: 600, y: 300, width: 120, height: 55 }));
  return { view, iri };
};
const inView = (view: string, iri: string) => app.components.viewManager.getNodes(view).some((n) => n.elementIri === iri);
/** A change from elsewhere — a collaborator's, Git's — in the store, with no word but that the model changed. */
const changedElsewhere = (change: () => void) => {
  change();
  app.components.eventBus.emit('model-changed', { origin: 'remote' });
};

/** The ＋ of the place a pane's tab is in (Req 24.11). */
const plusOf = (pane: { id: string }) =>
  [...dockRoot().querySelectorAll<HTMLElement>('.dv-groupview')]
    .find((group) => group.querySelector(`.pane-tab[data-pane="${pane.id}"]`))!
    .querySelector<HTMLButtonElement>('.pane-open')!;
/** The list under a ＋, while it is open. */
const viewList = () => document.querySelector('la-view-list') as (HTMLElement & { here: ReadonlySet<string>; updateComplete: Promise<boolean> }) | null;
/** Chosen from the list under a pane's place's ＋: a view by its IRI, or a kind of view to make. */
const chooseUnder = async (pane: { id: string }, choice: { view: string } | { make: string }) => {
  plusOf(pane).click();
  await viewList()!.updateComplete;
  const row = 'view' in choice ? `[data-view="${choice.view}"]` : `[data-make="${choice.make}"]`;
  viewList()!.shadowRoot!.querySelector<HTMLElement>(row)!.click();
};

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
    // One pane: its tab shown — its view's name, no × — and nothing marked in use (Req 24.4, VT-DD-2).
    expect(tabRowsShown()).toEqual([true]);
    expect(titles()).toEqual(['Main']);
    expect(closeOf(ui.panes()[0]!)).toBeNull();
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
    // Its own history: back to Main.
    expect(ui.appToolbar.backLabel).toBe('Main');
    expect(tabOf(second!).textContent!.trim()).toBe('Detail');

    const drawn = first!.canvas.getDiagram();
    press(first!.element);
    [first, second] = ui.panes();
    expect(first!.inUse).toBe(true);
    expect(app.session.activeViewIri).toBe(main);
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

  it('opens a pane under the pane in use, outlining in every other, and puts all the tabs in one place (SV-1, WB-21, WB-22, VT-DD-7)', async () => {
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

    await ui.runCommand({ command: 'split', value: 'join' });
    // Every tab in the pane in use's place, after its own, none closed; the pane in use still in use, its tab open.
    expect(ui.panes()).toHaveLength(3);
    expect(arrangement()).toEqual(`${third.id} ${first!.id} ${second!.id}`);
    expect(ui.panes().find((p) => p.inUse)!.canvas).toBe(third.canvas);
    expect(ui.views.isOpen(third.id)).toBe(true);
    // One place: not split, no pane outlined.
    expect(ui.appToolbar.split).toBe(false);
    expect(ui.panes().some((p) => p.element.classList.contains('la-pane-in-use'))).toBe(false);
    expect(tabRowsShown()).toEqual([true]);
    expect([first!.element.isConnected, second!.element.isConnected]).toEqual([true, true]);
    // Its keys still bound: the canvas in use takes them.
    expect(keysOf(third.canvas)).toBe(document);
    ui.closeOtherPanes();
    expect(ui.panes()).toHaveLength(1);
  });

  it('opens a view beside from the model tree and from a view reference: in a tab of the place beside, or a place more (SV-5, WB-21, Req 24.5)', async () => {
    treeAction('open-view-beside', detail);
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(2));
    await settled();
    const [first, second] = ui.panes();
    expect(first!.viewIri).toBe(main);
    expect(second!.viewIri).toBe(detail);
    expect(second!.inUse).toBe(true);
    expect(ui.views.sameGroup(first!.id, second!.id)).toBe(false);

    // From a reference in Main to Detail, which has its tab beside: that tab put in use — no tab more.
    press(first!.element);
    app.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:n', viewIri: detail, beside: true });
    await settled();
    expect(ui.panes()).toHaveLength(2);
    expect(second!.inUse).toBe(true);
    // To Main, which has no tab there: a new tab after the open one there, the view it shows kept (VT-DD-17).
    press(first!.element);
    app.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:n', viewIri: main, beside: true });
    await settled();
    const third = ui.panes()[2]!;
    expect(ui.panes().map((p) => p.viewIri)).toEqual([main, detail, main]);
    expect(third.inUse).toBe(true);
    expect(arrangement()).toEqual({ row: [first!.id, `${second!.id} ${third.id}`] });
    closeOf(third).click();
    expect(ui.panes().map((p) => [p.viewIri, p.inUse])).toEqual([
      [main, false],
      [detail, true],
    ]);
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

    // *Open beside* now: a tab in the place beside — not in the pane in use's own place, whose tabs were used since — the
    // view shown there kept (Req 24.5, VT-DD-17).
    treeAction('open-view-beside', main);
    await settled();
    expect(ui.panes()).toHaveLength(5);
    const fifth = ui.panes()[4]!;
    expect(fifth.inUse).toBe(true);
    expect(fifth.viewIri).toBe(main);
    expect(ui.views.sameGroup(fifth.id, second!.id)).toBe(true);
    expect(ui.panes()[1]!.viewIri).toBe(detail);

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

  it('puts in use, as the tab in use closes, the tab used last in its place, else the pane used last (Req 24.4, VT-DD-6)', async () => {
    const [a] = ui.panes();
    await ui.openInNewTab(detail);
    const b = ui.panes()[1]!;
    await ui.split('side-by-side');
    const c = ui.panes()[2]!;
    expect(ui.views.sameGroup(a!.id, b.id)).toBe(true);
    // Used: A, then C, then B — B's tab open again in A's place. Put in use as the keyboard puts them: a press on a
    // tab in another place puts that place's open tab in use first.
    ui.usePane(0);
    ui.usePane(2);
    ui.usePane(1);
    expect(ui.panes().find((p) => p.inUse)!.id).toBe(b.id);
    expect(ui.views.isOpen(b.id)).toBe(true);
    closeOf(b).click();
    // A, in B's place — not C, though used since A.
    expect(ui.panes().find((p) => p.inUse)!.id).toBe(a!.id);
    expect(ui.views.isOpen(a!.id)).toBe(true);
    expect(app.session.activeViewIri).toBe(a!.viewIri);
    // The last tab of its place closed: the pane used last, elsewhere.
    closeOf(a!).click();
    expect(ui.panes().map((p) => [p.id, p.inUse])).toEqual([[c.id, true]]);
    await ui.runCommand({ command: 'open-view', value: main });
  });

  it('keeps the tab’s undo steps when the view in use is opened again (VT-DD-9 e)', async () => {
    const { view, iri } = placedAsStep('Kept on opening');
    expect(inView(view, iri)).toBe(true);
    // Opened again from the tree, as the tree's double-click opens it.
    ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-activate', { detail: { iri: view, kind: 'view' } }));
    await ui.runCommand({ command: 'open-view', value: view });
    await settled();
    await ui.runCommand({ command: 'undo' });
    expect(inView(view, iri)).toBe(false);
  });

  it('keeps the tab’s undo steps when the view in use is renamed or given a viewpoint, and renames its tab (VT-DD-9 f)', async () => {
    const { view, iri } = placedAsStep('Kept on renaming');
    app.session.renameView(view, 'Main renamed');
    expect(titles()).toEqual(['Main renamed']);
    const viewpoint = app.components.viewpointManager.getViewpoints()[0]!.iri;
    app.session.setViewpoint(view, viewpoint);
    expect(ui.appToolbar.activeViewpointIri).toBe(viewpoint);
    app.session.setViewpoint(view, undefined);
    await settled();
    await ui.runCommand({ command: 'undo' });
    expect(inView(view, iri)).toBe(false);
    app.session.renameView(view, 'Main');
  });

  it('renames a tab as its view is renamed elsewhere, one pane’s too (VT-DD-9 b)', async () => {
    expect(ui.panes()).toHaveLength(1);
    const view = app.session.activeViewIri!;
    changedElsewhere(() => app.components.viewManager.renameView(view, 'Renamed elsewhere'));
    await settled();
    expect(titles()).toEqual(['Renamed elsewhere']);
    changedElsewhere(() => app.components.viewManager.renameView(view, 'Main'));
    await settled();
    expect(titles()).toEqual(['Main']);
  });

  it('closes the tab of the view in use when its view goes elsewhere, or, alone, opens another view in it (Req 24.7, VT-DD-8)', async () => {
    const going = app.session.createView('Diagram', { label: 'Going', open: false });
    await ui.openInNewTab(going);
    const [first, second] = ui.panes();
    expect(second!.inUse).toBe(true);
    changedElsewhere(() => app.components.viewManager.deleteView(going));
    await settled();
    expect(ui.panes().map((p) => [p.id, p.inUse])).toEqual([[first!.id, true]]);
    expect(app.session.activeViewIri).toBe(first!.viewIri);

    // Alone: another view of the model opens in it.
    const alone = app.session.createView('Diagram', { label: 'Alone', open: false });
    await ui.runCommand({ command: 'open-view', value: alone });
    changedElsewhere(() => app.components.viewManager.deleteView(alone));
    await settled();
    const now = app.session.activeViewIri!;
    expect(now).not.toBe(alone);
    expect(app.components.viewManager.getView(now)).toBeDefined();
    expect(ui.panes().map((p) => p.viewIri)).toEqual([now]);
    await ui.runCommand({ command: 'open-view', value: main });
  });

  it('deletes the view in use from the tree as a step of the tab that takes over, which undo brings back (Req 24.7, VT-DD-8)', async () => {
    const doomed = app.session.createView('Diagram', { label: 'Doomed', open: false });
    await ui.openInNewTab(doomed);
    const [first] = ui.panes();
    treeAction('delete-view', doomed);
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(1));
    expect(ui.panes()[0]!.id).toBe(first!.id);
    expect(ui.panes()[0]!.inUse).toBe(true);
    expect(app.session.activeViewIri).toBe(main);
    expect(app.components.viewManager.getView(doomed)).toBeUndefined();
    // One step back in the tab in use: the view is in the model again; its tab stays closed.
    await ui.runCommand({ command: 'undo' });
    expect(app.components.viewManager.getView(doomed)).toBeDefined();
    expect(ui.panes()).toHaveLength(1);
    app.session.deleteView(doomed);
  });

  it('shows a catalog in a pane, the canvas toolbar’s tools only over a diagram in use, its room kept (SV-6, VT-DD-10)', async () => {
    const catalog = app.session.createView('Catalog', { label: 'Inventory', open: false });
    await ui.openBeside(catalog);
    const [first, second] = ui.panes();
    expect(second!.kind).toBe('catalog');
    expect(second!.element.querySelector('catalog-view')!.hidden).toBe(false);
    expect(second!.element.querySelector<HTMLElement>('.la-diagram-host')!.hidden).toBe(true);
    // Its room kept, empty: the tabs under it stay where they are.
    expect(ui.canvasToolbar.hidden).toBe(false);
    expect(ui.canvasToolbar.style.visibility).toBe('hidden');
    expect(tabOf(second!).textContent!.trim()).toBe('Inventory (catalog)');
    press(first!.element);
    expect(ui.canvasToolbar.style.visibility).toBe('');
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

  it('splits from the top bar: Split after Back and Forward, its menu opening panes and putting the tabs in one place (SV-1, WB-21, VT-DD-4)', async () => {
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
    // After Back and Forward: the View list and its ＋ are gone, the tabs and their ＋ in their place.
    const button = bar.querySelector('button[data-menu="split"]')!;
    expect(button.parentElement!.previousElementSibling!.getAttribute('data-command')).toBe('view-forward');
    expect(bar.querySelector('select[aria-label="Open view"]')).toBeNull();
    expect(bar.querySelector('[data-menu="new-view"]')).toBeNull();
    expect(button.getAttribute('aria-label')).toBe('Split');
    await ui.appToolbar.updateComplete;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    let menu = await open();
    expect(entries(menu)).toEqual([
      { label: 'Side by side', checked: null, disabled: false },
      { label: 'One above the other', checked: null, disabled: false },
      { label: 'All tabs in one place', checked: null, disabled: true },
      { label: 'Sync selection', checked: 'true', disabled: false },
    ]);
    // In the words la-gram shows, tabs and places (VT-DD-21).
    expect([...menu.querySelectorAll('button')].map((b) => b.title).filter((title) => /\bpanes?\b/.test(title))).toEqual([]);
    menu.querySelector<HTMLButtonElement>('[data-value="stacked"]')!.click();
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(2));
    await ui.appToolbar.updateComplete;
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(JSON.stringify(arrangement())).toContain('"column":');
    menu = await open();
    expect(entries(menu).map((e) => [e.label, e.checked, e.disabled])).toEqual([
      ['Side by side', null, false],
      ['One above the other', null, false],
      ['All tabs in one place', null, false],
      ['Sync selection', 'true', false],
    ]);
    menu.querySelector<HTMLButtonElement>('[data-value="join"]')!.click();
    await vi.waitFor(() => expect(ui.views.placeCount).toBe(1));
    expect(ui.panes()).toHaveLength(2);
    ui.closeOtherPanes();
  });

  it('is split while a tab dragged to an edge has a place of its own, the pane in use outlined, and not once it is back (Req 24.1, VT-DD-7)', async () => {
    expect(ui.panes()).toHaveLength(1);
    const dragged = app.session.createView('Diagram', { label: 'Dragged', open: false });
    await ui.openInNewTab(dragged);
    const [stays, moving] = ui.panes();
    expect(moving!.inUse).toBe(true);
    expect(ui.appToolbar.split).toBe(false);
    // The tab in use dropped on the right of its own place, as dockview moves it: the pane in use is the same one.
    const { api } = ui.views as unknown as { api: DockviewApi };
    const panel = api.getPanel(moving!.id)!;
    panel.api.moveTo({ group: panel.group, position: 'right' });
    await settled();
    await ui.appToolbar.updateComplete;
    expect(ui.views.placeCount).toBe(2);
    expect(ui.panes().find((p) => p.inUse)!.id).toBe(moving!.id);
    expect(ui.appToolbar.split).toBe(true);
    expect(moving!.element.classList.contains('la-pane-in-use')).toBe(true);
    // Dropped back among the other's tabs: one place, nothing outlined.
    panel.api.moveTo({ group: api.getPanel(stays!.id)!.group, position: 'center' });
    await settled();
    await ui.appToolbar.updateComplete;
    expect(ui.views.placeCount).toBe(1);
    expect(ui.appToolbar.split).toBe(false);
    expect(moving!.element.classList.contains('la-pane-in-use')).toBe(false);
    ui.usePane(0);
    ui.closeOtherPanes();
    app.session.deleteView(dragged);
  });

  it('opens what is chosen under the ＋ of a place not in use in that place, and makes a view there (Req 24.11, 24.12)', async () => {
    expect(ui.panes()).toHaveLength(1);
    const beside = app.session.createView('Diagram', { label: 'Beside', open: false });
    await ui.split('side-by-side', beside);
    const [a, b] = ui.panes();
    expect(a!.place).not.toBe(b!.place);
    ui.usePane(0);
    // B's ＋: its list marks the views with a tab in B; pressed again, it closes its list.
    plusOf(b!).click();
    expect([...viewList()!.here]).toEqual([beside]);
    plusOf(b!).click();
    expect(viewList()).toBeNull();
    // A's view chosen there: a new tab in B after its open tab, in use.
    await chooseUnder(b!, { view: a!.viewIri! });
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(3));
    const c = ui.panes()[2]!;
    expect(c.viewIri).toBe(a!.viewIri);
    expect(ui.views.panesOf(b!.place!)).toEqual([b!.id, c.id]);
    expect(c.inUse).toBe(true);
    // With A in use, a new diagram made under B's ＋: in a new tab in B.
    ui.usePane(0);
    vi.mocked(dialogs.prompt).mockResolvedValueOnce('Made in B');
    await chooseUnder(b!, { make: 'Diagram' });
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(4));
    const d = ui.panes()[3]!;
    expect(app.components.viewManager.getView(d.viewIri!)?.label).toBe('Made in B');
    expect(ui.views.panesOf(b!.place!)).toEqual([b!.id, c.id, d.id]);
    expect(d.inUse).toBe(true);
    ui.usePane(0);
    ui.closeOtherPanes();
    for (const view of [beside, d.viewIri!]) app.session.deleteView(view);
  });

  it('makes the view asked for under a place’s ＋ after the tab open there once it is named, its tab then closed meanwhile (Req 24.11)', async () => {
    expect(ui.panes()).toHaveLength(1);
    const kept = app.session.createView('Diagram', { label: 'Kept in P', open: false });
    const going = app.session.createView('Diagram', { label: 'Going from P', open: false });
    // P: Kept, then Going, open; the pane in use in another place.
    await ui.split('side-by-side', kept);
    await ui.openInNewTab(going);
    const inP = ui.panes().find((p) => p.viewIri === kept)!;
    const place = inP.place!;
    ui.usePane(0);
    let name!: (value: string | null) => void;
    vi.mocked(dialogs.prompt).mockImplementationOnce(() => new Promise((resolve) => (name = resolve)));
    await chooseUnder(inP, { make: 'Diagram' });
    await settled();
    // While it is named, Going deleted elsewhere: its tab closes, and Kept is P's open tab.
    changedElsewhere(() => app.components.viewManager.deleteView(going));
    await settled();
    expect(ui.views.panesOf(place)).toEqual([inP.id]);
    name('Made in P');
    await vi.waitFor(() => expect(ui.panes()).toHaveLength(3));
    const made = ui.panes()[2]!;
    expect(app.components.viewManager.getView(made.viewIri!)?.label).toBe('Made in P');
    expect(ui.views.panesOf(place)).toEqual([inP.id, made.id]);
    ui.usePane(0);
    ui.closeOtherPanes();
    for (const view of [kept, made.viewIri!]) app.session.deleteView(view);
  });

  it('restores a checkpoint without the view in use as a step of the tab that takes over, which undo takes back (Req 9.14, VT-DD-8)', async () => {
    const history = ui.historyPanel;
    const views = app.components.viewManager;
    ui.workbench.show('history');
    const checkpoint = async (message: string) => {
      const before = history.commits.length;
      history.dispatchEvent(new CustomEvent('history-commit', { detail: { message } }));
      await vi.waitFor(() => expect(history.commits.length).toBe(before + 1));
    };
    const restore = async (going: string) => {
      history.dispatchEvent(new CustomEvent('history-restore', { detail: { id: history.commits[0]!.id } }));
      await vi.waitFor(() => expect(views.getView(going)).toBeUndefined());
      await settled();
    };

    // One tab, on a view made since the checkpoint: another view of the model opens in it.
    expect(ui.panes()).toHaveLength(1);
    await checkpoint('Before the view');
    const fresh = app.session.createView('Diagram', { label: 'Fresh', open: false });
    await ui.runCommand({ command: 'open-view', value: fresh });
    const worked = placed(fresh, 'Worked on');
    await restore(fresh);
    const now = app.session.activeViewIri!;
    expect(views.getView(now)).toBeDefined();
    expect(ui.panes().map((p) => p.viewIri)).toEqual([now]);
    await ui.runCommand({ command: 'undo' });
    expect(views.getView(fresh)).toBeDefined();
    expect(inView(fresh, worked)).toBe(true);

    // Beside a tab whose view the checkpoint has: that tab put in use, and its own step stays under the restore's.
    const { view: keep, iri: step } = placedAsStep('Placed before the checkpoint');
    await checkpoint('Before the second view');
    const fresh2 = app.session.createView('Diagram', { label: 'Fresh 2', open: false });
    await ui.openInNewTab(fresh2);
    const [kept] = ui.panes();
    await restore(fresh2);
    expect(ui.panes().map((p) => [p.id, p.inUse])).toEqual([[kept!.id, true]]);
    expect(app.session.activeViewIri).toBe(keep);
    await ui.runCommand({ command: 'undo' });
    expect(views.getView(fresh2)).toBeDefined();
    expect(inView(keep, step)).toBe(true);
    await ui.runCommand({ command: 'undo' });
    expect(inView(keep, step)).toBe(false);
    for (const view of [fresh, fresh2]) app.session.deleteView(view);
    // Main, under the IRI it has since the model moved, and the bottom panel's first tab, as before.
    await ui.runCommand({ command: 'open-view', value: movedViews[0]! });
    expect(titles()).toEqual(['Main']);
    ui.workbench.show('properties');
  });

  it('takes a merge that removes the view in use as a step of the tab that takes over, which undo takes back (VT-DD-8)', async () => {
    const views = app.components.viewManager;
    const { support, stop } = startMerging(app, ui);
    try {
      const theirs = app.session.createView('Diagram', { label: 'Deleted in the other version', open: false });
      await ui.openInNewTab(theirs);
      const [first] = ui.panes();
      // The merged version: the model without that view.
      support.replace(snapshotOf(modelQuads(app.components.store)).filter((line) => !line.includes(`<${theirs}>`)));
      await settled();
      expect(views.getView(theirs)).toBeUndefined();
      expect(ui.panes().map((p) => [p.id, p.inUse])).toEqual([[first!.id, true]]);
      await ui.runCommand({ command: 'undo' });
      expect(views.getView(theirs)).toBeDefined();
      app.session.deleteView(theirs);
    } finally {
      stop();
    }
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

describe('the editing session’s view (Req 24.9, VT-DD-9 d)', () => {
  it('is in use once the kept panes are back, not the pane that was in use when they were kept', async () => {
    // A model of two diagrams, as a host hands it over.
    const source = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
    const first = source.session.activeViewIri!;
    const second = source.session.createView('Diagram', { label: 'Second', open: false });
    const modelIri = source.session.modelIri!;
    const quads = modelQuads(source.components.store);
    // Kept in the editing session's own record: both, the second in use. Node's own `localStorage` stub shadows jsdom's
    // here; a store in memory stands in.
    vi.stubGlobal('localStorage', new MemoryStorage());
    const kept = new LaViews();
    kept.recordKey = SESSION_VIEWS_KEY;
    document.body.append(kept);
    await kept.updateComplete;
    kept.model = modelIri;
    kept.addPane('kept-1', document.createElement('div'), { title: 'First', view: first });
    kept.addPane('kept-2', document.createElement('div'), { title: 'Second', view: second, from: 'kept-1', side: 'tab' });
    kept.flush();
    expect(kept.kept(modelIri)?.inUse).toBe('kept-2');
    kept.dispose();
    kept.remove();

    // The editor opens the model on the first.
    const editing = await createApp({ assetMode: 'offline', validationDelayMs: 0, newModel: false, recordEdits: true });
    editing.openEditingSnapshot(quads, modelIri, first);
    const root = document.createElement('div');
    document.body.append(root);
    const dialogs: Dialogs = {
      prompt: vi.fn(async () => null),
      form: vi.fn(async () => null),
      confirm: vi.fn(async () => true),
      choose: vi.fn(async () => null),
      info: vi.fn(async () => undefined),
      toast: vi.fn(),
    };
    const mounted = mountUi(editing, root, { editingSession: true, dialogs, pickFile: async () => null, saveFile: () => undefined });
    try {
      await vi.waitFor(() => expect(mounted.panes()).toHaveLength(2));
      await settled();
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([first, second]);
      expect(editing.session.activeViewIri).toBe(first);
      expect(mounted.panes().find((p) => p.inUse)!.viewIri).toBe(first);
    } finally {
      mounted.dispose();
      root.remove();
      vi.unstubAllGlobals();
    }
  });
});

/** An app of its own, mounted: for a test that changes which views the model has, or opens another model. */
const mountedApp = async (): Promise<{ app: App; ui: MountedUi; dispose(): void }> => {
  const own = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  const mounted = mountUi(own, root, { dialogs, pickFile: async () => null, saveFile: () => undefined });
  own.announceLoadedMetamodel();
  return {
    app: own,
    ui: mounted,
    dispose: () => {
      mounted.dispose();
      root.remove();
    },
  };
};

describe('the one tab’s view deleted elsewhere (Req 24.7, VT-DD-8)', () => {
  it('opens another of the model’s views in it, the catalog the only one left, and makes none', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      const only = own.session.activeViewIri!;
      expect(views.getViews().map((v) => v.iri)).toEqual([only]);
      const catalog = own.session.createView('Catalog', { label: 'Inventory', open: false });
      // A collaborator deletes the diagram. A view made here would reach the room, one from each tab showing it.
      views.deleteView(only);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(views.getViews().map((v) => v.iri)).toEqual([catalog]);
      expect(own.session.activeViewIri).toBe(catalog);
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([catalog]);
    } finally {
      dispose();
    }
    // An app made in the test: as long as on CI, for a loaded machine.
  }, 60_000);

  it('opens a diagram left before a catalog, though the catalog’s name comes first', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      const only = own.session.activeViewIri!;
      const catalog = own.session.createView('Catalog', { label: 'Applications', open: false });
      const diagram = own.session.createView('Diagram', { label: 'Landscape', open: false });
      expect(views.getViews().map((v) => v.iri).indexOf(catalog)).toBeLessThan(views.getViews().map((v) => v.iri).indexOf(diagram));
      views.deleteView(only);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(own.session.activeViewIri).toBe(diagram);
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([diagram]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('makes no view when none is left: the tab stays as it is', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      const only = own.session.activeViewIri!;
      views.deleteView(only);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(views.getViews()).toEqual([]);
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([only]);
    } finally {
      dispose();
    }
  }, 60_000);
});

describe('a change of the whole model that takes the view in use away (Req 9.14, VT-DD-8)', () => {
  const checkpoint = async (ui: MountedUi) => {
    const history = ui.historyPanel;
    const before = history.commits.length;
    history.dispatchEvent(new CustomEvent('history-commit', { detail: { message: 'Checkpoint' } }));
    await vi.waitFor(() => expect(history.commits.length).toBe(before + 1));
  };
  /** The checkpoint `id` restored, `going` gone with it. */
  const restoreTo = async (own: App, ui: MountedUi, id: string, going: string) => {
    ui.historyPanel.dispatchEvent(new CustomEvent('history-restore', { detail: { id } }));
    await vi.waitFor(() => expect(own.components.viewManager.getView(going)).toBeUndefined());
    await settled();
  };
  /** The newest checkpoint restored, `going` gone with it. */
  const restoreNewest = (own: App, ui: MountedUi, going: string) => restoreTo(own, ui, ui.historyPanel.commits[0]!.id, going);
  /** A checkpoint saved, and its id. */
  const checkpointId = async (ui: MountedUi): Promise<string> => {
    await checkpoint(ui);
    return ui.historyPanel.commits[0]!.id;
  };
  /** An element placed in the view in use, as a step of its tab's. */
  const placedAsStepIn = (own: App, ui: MountedUi, label: string): string => {
    const view = own.session.activeViewIri!;
    const iri = own.components.elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label }).value;
    expect(ui.diagramCanvas.recordChange(() => own.components.viewManager.addElementToView(view, iri, { x: 100, y: 100, width: 120, height: 55 }))).toBe(true);
    return iri;
  };
  const placedIn = (own: App, view: string, iri: string) => own.components.viewManager.getNodes(view).some((n) => n.elementIri === iri);
  const tabs = (ui: MountedUi) => ui.panes().map((p) => [p.viewIri, p.inUse]);
  const titlesOf = (ui: MountedUi) => [...ui.views.shadowRoot!.querySelectorAll('.pane-tab')].map((t) => t.textContent!.trim());
  /** What the restore's dialog said, asked last. */
  const restoreSaid = () => String(vi.mocked(dialogs.confirm).mock.calls.at(-1)?.[1]);
  /** A change from elsewhere — a collaborator's — in the store, with no word but that the model changed. */
  const elsewhere = (own: App, change: () => void) => {
    change();
    own.components.eventBus.emit('model-changed', { origin: 'remote' });
  };
  /** One tab, or two with `withCatalog`, on `Fresh`, made since the checkpoint; the checkpoint's diagram deleted since. */
  const heldAfterRestore = async (own: App, ui: MountedUi, withCatalog = false) => {
    const main = own.session.activeViewIri!;
    const catalog = withCatalog ? own.session.createView('Catalog', { label: 'Inventory', open: false }) : undefined;
    await checkpoint(ui);
    const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
    await ui.runCommand({ command: 'open-view', value: fresh });
    if (catalog) {
      await ui.openInNewTab(catalog);
      ui.usePane(0);
    }
    own.session.deleteView(main);
    await settled();
    const worked = placedAsStepIn(own, ui, 'Worked on');
    await restoreNewest(own, ui, fresh);
    return { main, catalog, fresh, worked };
  };

  it('hands a restore over to a diagram the checkpoint keeps, opened in the tab in use, not to a catalog’s tab, which records nothing', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const catalog = own.session.createView('Catalog', { label: 'Inventory', open: false });
      await ui.runCommand({ command: 'open-view', value: catalog });
      await checkpoint(ui);
      const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
      await ui.openInNewTab(fresh);
      const worked = placedAsStepIn(own, ui, 'Worked on');
      await restoreNewest(own, ui, fresh);
      expect(tabs(ui)).toEqual([
        [catalog, false],
        [main, true],
      ]);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      expect(placedIn(own, fresh, worked)).toBe(true);
    } finally {
      dispose();
    }
  }, 60_000);

  it('hands a merge over to a diagram the merged version keeps, not to a catalog’s tab', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    const { support, stop } = startMerging(own, ui);
    try {
      const main = own.session.activeViewIri!;
      const catalog = own.session.createView('Catalog', { label: 'Inventory', open: false });
      await ui.runCommand({ command: 'open-view', value: catalog });
      const theirs = own.session.createView('Diagram', { label: 'Deleted in the other version', open: false });
      await ui.openInNewTab(theirs);
      support.replace(snapshotOf(modelQuads(own.components.store)).filter((line) => !line.includes(`<${theirs}>`)));
      await settled();
      expect(tabs(ui)).toEqual([
        [catalog, false],
        [main, true],
      ]);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(theirs)).toBeDefined();
    } finally {
      stop();
      dispose();
    }
  }, 60_000);

  it('leaves the one tab on its view gone when the checkpoint keeps no view the model has now, so that undo takes the restore back', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const { fresh, worked } = await heldAfterRestore(own, ui);
      expect(restoreSaid()).toContain('Undo, in the diagram in use after it, takes the restore back while that diagram stays open.');
      // Held, the tab keeps its view's name.
      expect(tabs(ui)).toEqual([[fresh, true]]);
      expect(titlesOf(ui)).toEqual(['Fresh']);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      expect(placedIn(own, fresh, worked)).toBe(true);
      // Another view opened in it, the tab holds nothing: that view deleted elsewhere, another opens in it.
      const next = own.session.createView('Diagram', { label: 'Next', open: false });
      await ui.runCommand({ command: 'open-view', value: next });
      own.components.viewManager.deleteView(next);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(tabs(ui)).toEqual([[fresh, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('holds again on redo; once undo has brought the view back, holds nothing: deleted elsewhere then, another view opens in the one tab', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const { fresh } = await heldAfterRestore(own, ui);
      await ui.runCommand({ command: 'undo' });
      await ui.runCommand({ command: 'redo' });
      await settled();
      expect(own.components.viewManager.getView(fresh)).toBeUndefined();
      expect(tabs(ui)).toEqual([[fresh, true]]);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      const other = own.session.createView('Diagram', { label: 'Other', open: false });
      elsewhere(own, () => own.components.viewManager.deleteView(fresh));
      await settled();
      expect(tabs(ui)).toEqual([[other, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('with another tab, holds nothing once undo has brought the view back: deleted elsewhere then, its tab closes', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const { catalog, fresh } = await heldAfterRestore(own, ui, true);
      expect(tabs(ui)).toEqual([
        [fresh, true],
        [catalog, false],
      ]);
      await ui.runCommand({ command: 'undo' });
      await settled();
      elsewhere(own, () => own.components.viewManager.deleteView(fresh));
      await settled();
      expect(tabs(ui)).toEqual([[catalog, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('holds through a second change that keeps no diagram either, so that undo, step after step, takes both back', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const withMain = await checkpointId(ui);
      const other = own.session.createView('Diagram', { label: 'Other', open: false });
      await ui.runCommand({ command: 'open-view', value: other });
      own.session.deleteView(main);
      await settled();
      const withOther = await checkpointId(ui);
      const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
      await ui.runCommand({ command: 'open-view', value: fresh });
      own.session.deleteView(other);
      await settled();
      const worked = placedAsStepIn(own, ui, 'Worked on');
      await restoreTo(own, ui, withMain, fresh);
      await restoreTo(own, ui, withOther, main);
      expect(tabs(ui)).toEqual([[fresh, true]]);
      // The second taken back: the tab holds on, its view taken away by the first.
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(own.components.viewManager.getView(main)).toBeDefined();
      expect(tabs(ui)).toEqual([[fresh, true]]);
      expect(titlesOf(ui)).toEqual(['Fresh']);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      expect(placedIn(own, fresh, worked)).toBe(true);
    } finally {
      dispose();
    }
  }, 60_000);

  it('holds nothing once a later change has brought the view back: deleted elsewhere then, another view opens in the one tab', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const withMain = await checkpointId(ui);
      const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
      await ui.runCommand({ command: 'open-view', value: fresh });
      own.session.deleteView(main);
      await settled();
      placedAsStepIn(own, ui, 'Worked on');
      const withFresh = await checkpointId(ui);
      await restoreTo(own, ui, withMain, fresh);
      expect(tabs(ui)).toEqual([[fresh, true]]);
      // Brought back by a restore recorded in the tab, not by undo.
      await restoreTo(own, ui, withFresh, main);
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      const other = own.session.createView('Diagram', { label: 'Other', open: false });
      elsewhere(own, () => own.components.viewManager.deleteView(fresh));
      await settled();
      expect(tabs(ui)).toEqual([[other, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('closes the tab that holds as another tab is put in use, the step with it, and the panels follow the tab put in use', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const { catalog, fresh } = await heldAfterRestore(own, ui, true);
      expect(titlesOf(ui)).toEqual(['Fresh', 'Inventory (catalog)']);
      ui.usePane(1);
      await settled();
      expect(tabs(ui)).toEqual([[catalog, true]]);
      expect(own.session.activeViewIri).toBe(catalog);
      expect(ui.activeCanvasView()).toBe('catalog');
      expect(own.components.viewManager.getView(fresh)).toBeUndefined();
    } finally {
      dispose();
    }
  }, 60_000);

  it('holds nothing once another model opens: its view in use deleted elsewhere, another of its views opens', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      await heldAfterRestore(own, ui);
      own.newModel('Other');
      await settled();
      const first = own.session.activeViewIri!;
      const second = own.session.createView('Diagram', { label: 'Second', open: false });
      elsewhere(own, () => own.components.viewManager.deleteView(first));
      await settled();
      expect(tabs(ui)).toEqual([[second, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('records nothing with a catalog in use and no diagram kept, as its dialog says: the tab goes as any whose view goes', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      own.session.createView('Catalog', { label: 'Kept catalog', open: false });
      await checkpoint(ui);
      const going = own.session.createView('Catalog', { label: 'Going', open: false });
      await ui.runCommand({ command: 'open-view', value: going });
      own.session.deleteView(main);
      await settled();
      await restoreNewest(own, ui, going);
      await settled();
      expect(restoreSaid()).toContain('With a catalog or a matrix in use it cannot be undone: open a diagram first to be able to undo it.');
      // The one tab's view gone: a diagram first, the one the checkpoint brought back.
      expect(tabs(ui)).toEqual([[main, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('opens a diagram the checkpoint keeps in the tab in use without taking a maximized History tab out of its room', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      await checkpoint(ui);
      const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
      await ui.runCommand({ command: 'open-view', value: fresh });
      ui.workbench.show('history');
      ui.workbench.maximize('history');
      await settled();
      expect(ui.workbench.isMaximized('history')).toBe(true);
      await restoreNewest(own, ui, fresh);
      expect(tabs(ui)).toEqual([[main, true]]);
      expect(ui.workbench.isMaximized('history')).toBe(true);
    } finally {
      dispose();
    }
  }, 60_000);

  it('hands over, and the tabs follow, when a change takes the model statement away with no other model in its place', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const store = own.components.store;
      const model = own.session.modelIri!;
      const main = own.session.activeViewIri!;
      const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
      const third = own.session.createView('Diagram', { label: 'Third', open: false });
      await ui.openInNewTab(fresh);
      await ui.openInNewTab(third);
      ui.usePane(1);
      const removed = snapshotOf(modelQuads(store)).filter((line) => line.startsWith(`<${model}> `) || line.includes(`<${fresh}>`));
      expect(ui.recordWholeChange({ removed, added: [] }, () => store.removeQuads(quadsOf(removed)))).toBe(true);
      await settled();
      // The tab used last before it, on a diagram the change keeps, put in use, the step its own; the gone view's closed.
      expect(tabs(ui)).toEqual([
        [main, false],
        [third, true],
      ]);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      expect(modelQuads(store).some((q) => q.subject.value === model && q.object.value === IRI.Model)).toBe(true);
    } finally {
      dispose();
    }
  }, 60_000);

  it('keeps the model statement of a Git version that has none, as opening that file adopts one, the tabs following', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    const { support, stop } = startMerging(own, ui);
    try {
      const store = own.components.store;
      const model = own.session.modelIri!;
      const main = own.session.activeViewIri!;
      const second = own.session.createView('Diagram', { label: 'Second', open: false });
      await ui.openInNewTab(second);
      ui.usePane(0);
      // The file before la-gram first saved it: no statement of the model's own, and no `second`.
      support.replace(snapshotOf(modelQuads(store)).filter((line) => !line.startsWith(`<${model}> `) && !line.includes(`<${second}>`)));
      await settled();
      expect(modelQuads(store).some((q) => q.subject.value === model && q.object.value === IRI.Model)).toBe(true);
      expect(own.session.modelIri).toBe(model);
      expect(tabs(ui)).toEqual([[main, true]]);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(second)).toBeDefined();
    } finally {
      stop();
      dispose();
    }
  }, 60_000);

  it('so too with two tabs on views made since the checkpoint: the other closes, and undo brings both views back', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      await checkpoint(ui);
      const first = own.session.createView('Diagram', { label: 'First', open: false });
      const second = own.session.createView('Diagram', { label: 'Second', open: false });
      await ui.runCommand({ command: 'open-view', value: first });
      await ui.openInNewTab(second);
      own.session.deleteView(main);
      await settled();
      const worked = placedAsStepIn(own, ui, 'Worked on');
      await restoreNewest(own, ui, second);
      expect(tabs(ui)).toEqual([[second, true]]);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(first)).toBeDefined();
      expect(own.components.viewManager.getView(second)).toBeDefined();
      expect(placedIn(own, second, worked)).toBe(true);
    } finally {
      dispose();
    }
  }, 60_000);

  it('keeps the view in use in use, under its new IRI, when a merge moves the model, a view outside its namespace in another tab (DD-41)', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    const { support, stop } = startMerging(own, ui);
    try {
      const store = own.components.store;
      const views = own.components.viewManager;
      const model = own.session.modelIri!;
      const { namespace: from, prefix } = readModelNamespace(store, model);
      const outside = views.createView('Diagram', undefined, { iri: 'https://other.example/views/zebra', label: 'Zebra', modelIri: model }).value;
      const middle = own.session.createView('Diagram', { label: 'Middle', open: false });
      await ui.runCommand({ command: 'open-view', value: outside });
      await ui.openInNewTab(middle);
      // The other version: the model moved to another namespace, as Model settings moves it.
      const to = 'https://example.org/moved/shop/';
      const plan = planNamespaceChange(store, model, from, to);
      const removed = new Set(snapshotOf([...declaredNamespaceQuads(store, model), ...plan.remove]));
      const added = snapshotOf([...plan.add, ...namespaceQuads(plan.mapping.get(model)!, to, prefix)]);
      support.replace([...new Set([...snapshotOf(modelQuads(store)).filter((line) => !removed.has(line)), ...added])].sort());
      await settled();
      await settled();
      expect(tabs(ui)).toEqual([
        [outside, false],
        [`${to}${middle.slice(from.length)}`, true],
      ]);
    } finally {
      stop();
      dispose();
    }
  }, 60_000);

  /** Whether the model has statements about `iri`. */
  const has = (own: App, iri: string) => modelQuads(own.components.store).some((q) => q.subject.value === iri);
  /** An element made in the store, as from elsewhere: no step of a tab's. */
  const madeElsewhere = (own: App, label: string) =>
    own.components.elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label }).value;
  /** The checkpoint `id` restored, the element `since`, made after it, gone with it. */
  const restoreOver = async (own: App, ui: MountedUi, id: string, since: string) => {
    ui.historyPanel.dispatchEvent(new CustomEvent('history-restore', { detail: { id } }));
    await vi.waitFor(() => expect(has(own, since)).toBe(false));
    await settled();
  };

  it('records a second restore on the tab that holds, as a step more, and opens no view the restore keeps there: undo takes both back', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const { main, fresh, worked } = await heldAfterRestore(own, ui);
      expect(own.components.viewManager.getView(main)).toBeDefined();
      expect(ui.wholeChangeUndo('it')).toBe('Undo, in the diagram in use after it, takes it back while that diagram stays open.');
      const since = madeElsewhere(own, 'Since');
      await restoreOver(own, ui, ui.historyPanel.commits[0]!.id, since);
      expect(restoreSaid()).toContain('Undo, in the diagram in use after it, takes the restore back while that diagram stays open.');
      expect(tabs(ui)).toEqual([[fresh, true]]);
      expect(titlesOf(ui)).toEqual(['Fresh']);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(own.components.viewManager.getView(fresh)).toBeUndefined();
      expect(tabs(ui)).toEqual([[fresh, true]]);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(own.components.viewManager.getView(fresh)).toBeDefined();
      expect(placedIn(own, fresh, worked)).toBe(true);
    } finally {
      dispose();
    }
  }, 60_000);

  it('records nothing on the one tab left on a view gone before, with no view left, and its dialog says so: a view the change brings opens in it', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      const main = own.session.activeViewIri!;
      const withMain = await checkpointId(ui);
      const fresh = own.session.createView('Diagram', { label: 'Fresh', open: false });
      await ui.runCommand({ command: 'open-view', value: fresh });
      own.session.deleteView(main);
      await settled();
      elsewhere(own, () => views.deleteView(fresh));
      await settled();
      expect(views.getViews()).toEqual([]);
      expect(tabs(ui)).toEqual([[fresh, true]]);
      const gone = 'It cannot be undone: the view of the tab in use is gone.';
      expect(ui.wholeChangeUndo('it')).toBe(gone);
      // A merge's change: run, and recorded nowhere.
      let made = '';
      expect(ui.recordWholeChange({ removed: [], added: [] }, () => void (made = madeElsewhere(own, 'Merged')))).toBe(false);
      expect(has(own, made)).toBe(true);
      await restoreOver(own, ui, withMain, made);
      expect(restoreSaid()).toContain(gone);
      expect(tabs(ui)).toEqual([[main, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('records nothing with a catalog in use that the checkpoint keeps, as its dialog says, and undo changes nothing', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const catalog = own.session.createView('Catalog', { label: 'Inventory', open: false });
      await ui.runCommand({ command: 'open-view', value: catalog });
      expect(ui.wholeChangeUndo('it')).toBe('With a catalog or a matrix in use it may not be undoable: open a diagram first to be able to undo it.');
      await checkpoint(ui);
      const since = madeElsewhere(own, 'Since');
      await restoreOver(own, ui, ui.historyPanel.commits[0]!.id, since);
      expect(restoreSaid()).toContain('With a catalog or a matrix in use it cannot be undone: open a diagram first to be able to undo it.');
      expect(tabs(ui)).toEqual([[catalog, true]]);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(has(own, since)).toBe(false);
    } finally {
      dispose();
    }
  }, 60_000);

  it('hands over to the tab used last in the place of the tab in use, before one used later in another place', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const store = own.components.store;
      const going = own.session.createView('Diagram', { label: 'Going', open: false });
      const same = own.session.createView('Diagram', { label: 'Same place', open: false });
      const other = own.session.createView('Diagram', { label: 'Other place', open: false });
      await ui.runCommand({ command: 'open-view', value: going });
      await ui.openInNewTab(same);
      ui.usePane(0);
      await ui.split('side-by-side', other);
      ui.usePane(0);
      await settled();
      const placeOf = (view: string) => ui.panes().find((p) => p.viewIri === view)!.place;
      expect(placeOf(same)).toBe(placeOf(going));
      expect(placeOf(other)).not.toBe(placeOf(going));
      // Used last before the tab in use: the other place's, then the same place's.
      const removed = snapshotOf(modelQuads(store)).filter((line) => line.includes(`<${going}>`));
      expect(ui.recordWholeChange({ removed, added: [] }, () => store.removeQuads(quadsOf(removed)))).toBe(true);
      await settled();
      expect(ui.panes().find((p) => p.inUse)?.viewIri).toBe(same);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(going)).toBeDefined();
    } finally {
      dispose();
    }
  }, 60_000);
});

describe('a model opened that conforms to a metamodel not loaded (Req 24.9)', () => {
  /** A model file of `model`, conforming to ArchiMate 3.2 or 4.0, with one element and the `views` given. */
  const modelFile = (model: string, archimate: 3 | 4, views = '') => {
    const [metamodel, onto] =
      archimate === 3
        ? ['https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2', 'https://meta.linked.archi/archimate3/onto#']
        : ['https://meta.linked.archi/archimate4/metamodel#ArchiMate4', 'https://meta.linked.archi/archimate4/onto#'];
    return `
@base <${model}/> .
@prefix arch: <https://meta.linked.archi/core#> .
@prefix am: <${onto}> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<graph/model> {
  <${model}> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <${metamodel}> .
}
<graph/semantic> {
  <element/teller> a am:BusinessActor, arch:Element, arch:ModelConcept ; arch:inModel <${model}> ; skos:prefLabel "Teller"@en .
  ${views}
}
`;
  };
  /** A view of `model`'s, of a kind, in its file. */
  const viewIn = (model: string, view: string, kind: 'Diagram' | 'Catalog') =>
    `<${view}> a arch:View, arch:${kind}, arch:ModelConcept ; arch:inModel <${model}> ; skos:prefLabel "${kind}"@en .`;

  let own: App;
  let mounted: MountedUi;
  let dispose: () => void;
  let left: string;
  let leftNamespace: string;
  /** The model each view is opened in, as it opens. */
  const openedIn: Array<string | undefined> = [];
  const onOpened = () => openedIn.push(own.session.modelIri);

  beforeAll(async () => {
    // The tabs kept per model, in a store of the test's own: Node's `localStorage` shadows jsdom's.
    vi.stubGlobal('localStorage', new MemoryStorage());
    ({ app: own, ui: mounted, dispose } = await mountedApp());
    own.components.eventBus.on('view-opened', onOpened);
    left = own.session.modelIri!;
    leftNamespace = own.session.namespace()!.namespace;
  }, 60_000);

  afterAll(() => {
    own.components.eventBus.off('view-opened', onOpened);
    dispose();
    vi.unstubAllGlobals();
  });

  const inModel = (view: string) =>
    own.components.store.getQuads(nn(view) as never, nn(IRI.inModel) as never, null, null).map((q) => q.object.value);
  /** `model`'s file opened: a view opened only once the model is the session's, the view it opens on its own. */
  const opens = async (model: string, text: string): Promise<string> => {
    openedIn.length = 0;
    const opened = await own.openModel(text, 'shop.trig');
    await settled();
    await settled();
    expect(opened.modelIri).toBe(model);
    expect(openedIn.length).toBeGreaterThan(0);
    expect(openedIn.every((m) => m === model)).toBe(true);
    expect(opened.viewIri.startsWith(`${model}/view/`)).toBe(true);
    expect(inModel(opened.viewIri)).toEqual([model]);
    expect(own.saveModel('trig').text).not.toContain(leftNamespace);
    return opened.viewIri;
  };

  it('makes a view for an ArchiMate 3.2 model with none, opened while 4.0 is loaded, in that model, and keeps the tabs of the model left', async () => {
    const first = own.session.activeViewIri!;
    const second = own.session.createView('Diagram', { label: 'Second', open: false });
    await mounted.split('side-by-side', second);
    mounted.views.flush();
    expect(mounted.views.kept(left)?.panes.map((p) => p.view)).toEqual([first, second]);
    await opens('https://example.org/la/model/shop', modelFile('https://example.org/la/model/shop', 3));
    mounted.views.flush();
    expect(mounted.views.kept(left)?.panes.map((p) => p.view)).toEqual([first, second]);
  });

  it('makes a view for an ArchiMate 4.0 model whose one view is a catalog, opened while 3.2 is loaded, in that model', async () => {
    const model = 'https://example.org/la/model/shop2';
    const catalog = `${model}/view/list`;
    expect(await opens(model, modelFile(model, 4, viewIn(model, catalog, 'Catalog')))).not.toBe(catalog);
  });

  it('opens the diagram of an ArchiMate 3.2 model, opened while 4.0 is loaded, once the model is the session’s', async () => {
    const model = 'https://example.org/la/model/shop3';
    const diagram = `${model}/view/main`;
    expect(await opens(model, modelFile(model, 3, viewIn(model, diagram, 'Diagram')))).toBe(diagram);
  });

  it('opens and draws no view while a file of the same model opens, one conforming to a metamodel not loaded', async () => {
    // The model open, on ArchiMate 3.2 (the test before opened it); its file of the same IRI, on 4.0, not loaded, with a
    // diagram the tab in use does not show.
    expect(own.loadedMetamodels().map((m) => m.metamodelIri)).not.toContain('https://meta.linked.archi/archimate4/metamodel#ArchiMate4');
    const model = own.session.modelIri!;
    const other = `${model}/view/other`;
    expect(own.session.activeViewIri).not.toBe(other);
    // From the call until the session adopts the model — told by `adopt` itself, not by the flag the guard reads.
    let reading = false;
    const opening: string[] = [];
    const onOpening = () => {
      if (reading) opening.push('view-opened');
    };
    own.components.eventBus.on('view-opened', onOpening);
    const showView = DiagramCanvas.prototype.showView;
    const drawn = vi.spyOn(DiagramCanvas.prototype, 'showView').mockImplementation(function (this: DiagramCanvas, ...args: Parameters<DiagramCanvas['showView']>) {
      if (reading) opening.push('drawn');
      return showView.apply(this, args);
    });
    const adopt = own.session.adopt;
    const adopting = vi.spyOn(own.session, 'adopt').mockImplementation((...args: Parameters<App['session']['adopt']>) => {
      reading = false;
      return adopt.apply(own.session, args);
    });
    try {
      reading = true;
      const opened = await own.openModel(modelFile(model, 4, viewIn(model, other, 'Diagram')), 'shop.trig');
      await settled();
      expect(adopting).toHaveBeenCalledTimes(1);
      expect(opened.viewIri).toBe(other);
      expect(opening).toEqual([]);
      expect(own.session.activeViewIri).toBe(other);
    } finally {
      adopting.mockRestore();
      drawn.mockRestore();
      own.components.eventBus.off('view-opened', onOpening);
    }
  });
});

describe('a collaborator in the room opening another model (Req 24.9)', () => {
  beforeAll(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterAll(() => vi.unstubAllGlobals());

  it('keeps the tabs of the model left as they were, though the model reaches the room as two updates: removed, then the new one', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    // This peer and a collaborator, each bound to the room's document, each update relayed in a task of its own, as a
    // server relays it.
    const peerDoc = new Y.Doc();
    const otherDoc = new Y.Doc();
    const relayed: string[] = [];
    otherDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'relay') return;
      relayed.push('update');
      setTimeout(() => Y.applyUpdate(peerDoc, update, 'relay'), 0);
    });
    peerDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'relay') Y.applyUpdate(otherDoc, update, 'relay');
    });
    // As `collab/start.ts` binds this peer.
    own.collaborationRoom = 'shop';
    const peer = new RdfYjsBinding(own.components.store as unknown as ObservableRdfStore, peerDoc, {
      singleValued: () => own.singleValued(),
      onRemoteChange: () => {
        own.session.resync();
        own.components.eventBus.emit('model-changed', { origin: 'remote' });
      },
    });
    peer.start('push-local');
    const otherStore = new ObservableRdfStore(new OxigraphRdfStore());
    const other = new RdfYjsBinding(otherStore, otherDoc, {});
    other.start('prefer-room');
    try {
      const left = own.session.modelIri!;
      const first = own.session.activeViewIri!;
      const second = own.session.createView('Diagram', { label: 'Second', open: false });
      await mounted.split('side-by-side', second);
      await settled();
      await settled();
      mounted.views.flush();
      relayed.length = 0;
      const model = 'https://example.org/la/model/shop';
      new ModelIO(otherStore).load(
        `
@prefix arch: <https://meta.linked.archi/core#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<${model}> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
<${model}/view/main> a arch:View, arch:Diagram, arch:ModelConcept ; arch:inModel <${model}> ; skos:prefLabel "Main"@en .
`,
        'shop.ttl',
      );
      expect(relayed).toHaveLength(2);
      for (let i = 0; i < 6; i++) await settled();
      mounted.views.flush();
      expect(own.session.modelIri).toBe(model);
      expect(mounted.views.kept(left)?.panes.map((p) => p.view)).toEqual([first, second]);
    } finally {
      peer.stop();
      other.stop();
      own.collaborationRoom = undefined;
      dispose();
    }
  }, 60_000);
});

describe('a tab not open waits (Req 24.14, VT-DD-12)', () => {
  beforeAll(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterAll(() => vi.unstubAllGlobals());

  /** An element of `own`'s model placed in `viewIri`, as a collaborator's change arrives: the store, then a word. */
  const placeIn = (own: App, viewIri: string, label: string, x = 100): string => {
    const iri = own.components.elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label }).value;
    own.components.viewManager.addElementToView(viewIri, iri, { x, y: 100, width: 120, height: 55 });
    own.components.eventBus.emit('model-changed', { origin: 'remote' });
    return iri;
  };
  const tabIn = (mounted: MountedUi, pane: { id: string }) =>
    mounted.views.shadowRoot!.querySelector<HTMLElement>(`.pane-tab[data-pane="${pane.id}"]`)!;
  const closeIn = (mounted: MountedUi, pane: { id: string }) => tabIn(mounted, pane).parentElement!.querySelector<HTMLButtonElement>('.pane-close')!;
  const pressTabIn = async (mounted: MountedUi, pane: { id: string }) => {
    tabIn(mounted, pane).closest('.dv-tab')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
    await frame();
  };

  it('keeps a tab not open as it was, and brings it up to date as it is shown: the changes, the outlines, the marks', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const web = placeIn(own, main, 'Web Shop');
      // Main in two tabs of one place, the second open; and beside them, in a place of its own, in use.
      await mounted.openInNewTab(main);
      await mounted.split('side-by-side');
      await settled();
      const [hidden, open, inUse] = mounted.panes();
      expect([hidden!.shown, open!.shown, inUse!.shown, inUse!.inUse]).toEqual([false, true, true, true]);
      const synced = vi.spyOn(hidden!.canvas, 'syncFromStore');
      const walked = vi.spyOn(hidden!.canvas, 'setMarkers');

      // A change from elsewhere: drawn in the panes shown; the tab not open waits.
      const added = placeIn(own, main, 'Payments', 400);
      await settled();
      expect(open!.canvas.getElement(added)).toBeDefined();
      expect(hidden!.canvas.getElement(added)).toBeUndefined();
      expect(mounted.panes()[0]!.stale).toBe(true);
      // Selected in the pane in use: outlined in the pane shown, not in the tab not open.
      inUse!.canvas.selectIris([web]);
      expect(marked(open!.canvas, web)).toBe(true);
      expect(marked(hidden!.canvas, web)).toBe(false);
      // A violation, an element with no name: marked in the panes shown.
      own.components.store.removeQuads(own.components.store.getQuads(nn(web), nn(SKOS_PREF_LABEL)));
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(marked(open!.canvas, web, VIOLATION_MARKER)).toBe(true);
      expect(marked(hidden!.canvas, web, VIOLATION_MARKER)).toBe(false);
      expect(synced).not.toHaveBeenCalled();
      expect(walked).not.toHaveBeenCalled();

      // The tab open in its place closed: the tab not open shows there, brought up to date, the other pane still in use.
      closeIn(mounted, open!).click();
      await settled();
      expect(mounted.panes().map((p) => [p.id, p.shown, p.stale, p.inUse])).toEqual([
        [hidden!.id, true, false, false],
        [inUse!.id, true, false, true],
      ]);
      expect(synced).toHaveBeenCalledTimes(1);
      expect(hidden!.canvas.getElement(added)).toBeDefined();
      expect(marked(hidden!.canvas, web)).toBe(true);
      expect(marked(hidden!.canvas, web, VIOLATION_MARKER)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('opens a tab not open at its zoom, selection and undo steps, with what changed meanwhile', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const web = placeIn(own, main, 'Web Shop');
      // A step to undo in the first tab, and Web Shop selected there.
      const stepped = own.components.elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label: 'Stepped' }).value;
      mounted.diagramCanvas.recordChange(() => own.components.viewManager.addElementToView(main, stepped, { x: 600, y: 300, width: 120, height: 55 }));
      mounted.diagramCanvas.selectIris([web]);
      const [first] = mounted.panes();
      const viewport = first!.canvas.viewport();
      await mounted.openInNewTab(main);
      expect(mounted.panes()[0]!.shown).toBe(false);
      const added = placeIn(own, main, 'Payments', 400);
      await settled();
      expect(first!.canvas.getElement(added)).toBeUndefined();

      await pressTabIn(mounted, first!);
      expect(mounted.panes()[0]!.inUse).toBe(true);
      expect(first!.canvas.getElement(added)).toBeDefined();
      expect(first!.canvas.selectedIris()).toEqual([web]);
      expect(first!.canvas.viewport()).toEqual(viewport);
      await mounted.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getNodes(main).some((n) => n.elementIri === stepped)).toBe(false);
    } finally {
      dispose();
    }
  });

  it('closes a tab not open at once when its view is deleted elsewhere (Req 24.7)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const doomed = own.session.createView('Diagram', { label: 'Doomed', open: false });
      await mounted.openInNewTab(doomed);
      mounted.usePane(0);
      expect(mounted.panes().map((p) => p.shown)).toEqual([true, false]);
      own.components.viewManager.deleteView(doomed);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(mounted.panes()).toHaveLength(1);
      expect(mounted.views.paneIds()).toHaveLength(1);
    } finally {
      dispose();
    }
  });

  it('outlines nothing, walking no pane, on a selection with Sync selection off: the outlines taken off once (SV-8)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const web = placeIn(own, main, 'Web Shop');
      await mounted.split('side-by-side');
      const [other, inUse] = mounted.panes();
      inUse!.canvas.selectIris([web]);
      expect(marked(other!.canvas, web)).toBe(true);
      await mounted.runCommand({ command: 'split', value: 'sync-selection' });
      expect(marked(other!.canvas, web)).toBe(false);
      const walked = vi.spyOn(other!.canvas, 'setMarkers');
      inUse!.canvas.selectIris([]);
      inUse!.canvas.selectIris([web]);
      expect(walked).not.toHaveBeenCalled();
      // On again: outlined at once.
      await mounted.runCommand({ command: 'split', value: 'sync-selection' });
      expect(marked(other!.canvas, web)).toBe(true);
    } finally {
      dispose();
    }
  });

  it('brings a model’s tabs back drawn where shown, the others as they are first opened (Req 24.9)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const web = placeIn(own, main, 'Web Shop');
      const detail = own.session.createView('Diagram', { label: 'Detail', open: false });
      // Main and Detail as tabs of one place, Detail's open; Main beside them, in use.
      await mounted.openInNewTab(detail);
      await mounted.split('side-by-side', main);
      await settled();
      mounted.views.flush();
      const saved = own.saveModel();
      own.newModel('Another');
      await settled();

      await own.openModel(saved.text, saved.fileName);
      await vi.waitFor(() => expect(mounted.panes()).toHaveLength(3));
      await settled();
      const byView = (view: string, shown: boolean) => mounted.panes().find((p) => p.viewIri === view && p.shown === shown)!;
      const waiting = byView(main, false);
      expect(mounted.panes().map((p) => [p.viewIri, p.shown, p.drawn, p.inUse])).toEqual(
        expect.arrayContaining([
          [main, false, false, false],
          [detail, true, true, false],
          [main, true, true, true],
        ]),
      );
      expect(waiting.canvas.currentView()).toBeUndefined();
      expect(byView(detail, true).canvas.currentView()).toBe(detail);
      // Each tab named, the one not drawn too.
      expect([...mounted.views.shadowRoot!.querySelectorAll('.pane-tab')].map((t) => t.textContent!.trim()).sort()).toEqual(['Default View', 'Default View', 'Detail']);

      // Its tab pressed: drawn, in use, its own history begun at its view.
      await pressTabIn(mounted, waiting);
      const now = mounted.panes().find((p) => p.id === waiting.id)!;
      expect([now.drawn, now.inUse, now.shown]).toEqual([true, true, true]);
      expect(waiting.canvas.currentView()).toBe(main);
      expect(waiting.canvas.getElement(web)).toBeDefined();
      expect(own.session.activeViewIri).toBe(main);
      expect(mounted.appToolbar.backLabel).toBe('');
    } finally {
      dispose();
    }
  });

  it('draws a large view under the loader when its tab first opens, the model moved to another namespace meanwhile (Req 11.13, SV-9)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const large = own.session.createView('Diagram', { label: 'Large', open: false });
      for (let i = 0; i < 500; i++) {
        const iri = own.components.elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label: `Part ${i}` }).value;
        own.components.viewManager.addElementToView(large, iri, { x: (i % 25) * 140, y: Math.floor(i / 25) * 80, width: 120, height: 55 });
      }
      await mounted.openInNewTab(large);
      await vi.waitFor(() => expect(mounted.panes()[1]!.drawn).toBe(true));
      await mounted.openInNewTab(main);
      expect(mounted.panes()[1]!.shown).toBe(false);

      // Moved: the tab not open is on its view under its new IRI, drawn when it opens.
      const namespace = 'https://example.org/large/';
      own.setModelNamespace(namespace, { rename: true });
      await settled();
      const [, waiting] = mounted.panes();
      expect(waiting!.viewIri!.startsWith(namespace)).toBe(true);
      expect(waiting!.drawn).toBe(false);

      await pressTabIn(mounted, waiting!);
      expect(document.querySelector('.la-busy')?.textContent).toContain('Opening Large (500 shapes)');
      await vi.waitFor(() => expect(mounted.panes()[1]!.drawn).toBe(true), { timeout: 10_000 });
      expect(document.querySelector('.la-busy')).toBeNull();
      expect(waiting!.canvas.currentView()).toBe(waiting!.viewIri);
      expect(waiting!.element.querySelectorAll('.djs-shape')).toHaveLength(500);
    } finally {
      dispose();
    }
  }, 60_000);
});

describe('where a view opens (Req 24.13, VT-DD-13)', () => {
  beforeAll(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterAll(() => vi.unstubAllGlobals());

  const tabsIn = (mounted: MountedUi) => [...mounted.views.shadowRoot!.querySelectorAll('.pane-tab')].map((t) => t.textContent!.trim());
  const pressTabIn = async (mounted: MountedUi, pane: { id: string }) => {
    mounted.views
      .shadowRoot!.querySelector(`.pane-tab[data-pane="${pane.id}"]`)!
      .closest('.dv-tab')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
    await frame();
  };
  /** A row of the model tree double-clicked. */
  const doubleClicked = (mounted: MountedUi, iri: string, kind = 'view') =>
    mounted.modelExplorer.dispatchEvent(new CustomEvent('explorer-activate', { detail: { iri, kind } }));
  const inUse = (mounted: MountedUi) => mounted.panes().find((p) => p.inUse)!;

  it('opens a view named — a double-click or Open in the tree, Appears in views — in its tab, else in a new tab after the tab in use, no visit of the tab before (Rule 1)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const first = own.session.createView('Diagram', { label: 'First', open: false });
      const second = own.session.createView('Catalog', { label: 'Second', open: false });
      const mainPane = mounted.panes()[0]!;
      // Double-clicked in the tree: a new tab, put in use; Main's tab keeps its view, and has nothing to go back to.
      doubleClicked(mounted, first);
      await vi.waitFor(() => expect(mounted.panes()).toHaveLength(2));
      expect(mounted.panes().map((p) => [p.viewIri, p.inUse])).toEqual([
        [main, false],
        [first, true],
      ]);
      expect(own.session.activeViewIri).toBe(first);
      expect(mounted.appToolbar.backLabel).toBe('');
      await pressTabIn(mounted, mainPane);
      expect(own.session.activeViewIri).toBe(main);
      expect(mounted.appToolbar.backLabel).toBe('');
      // *Open* in the tree's menu: a new tab after the tab in use, Main's, not after the last.
      mounted.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'open-view', iri: second, kind: 'view' } }));
      await vi.waitFor(() => expect(mounted.panes()).toHaveLength(3));
      expect(tabsIn(mounted)).toEqual(['Default View', 'Second (catalog)', 'First']);
      // Named again, from the tree, then from *Appears in views*: its tab put in use, no tab more.
      doubleClicked(mounted, first);
      await settled();
      expect(mounted.panes()).toHaveLength(3);
      expect(own.session.activeViewIri).toBe(first);
      mounted.propertyPanel.dispatchEvent(new CustomEvent('panel-open-view', { detail: { viewIri: main }, bubbles: true, composed: true }));
      await settled();
      expect(mounted.panes()).toHaveLength(3);
      expect(inUse(mounted).id).toBe(mainPane.id);
      expect(mounted.appToolbar.backLabel).toBe('');
    } finally {
      dispose();
    }
  }, 60_000);

  it('looks for a view’s tab in the place in use first, else the one used last elsewhere (VT-DD-14)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const detail = own.session.createView('Diagram', { label: 'Detail', open: false });
      const left = mounted.panes()[0]!;
      // A place on the right, Detail in a tab there.
      await mounted.split('side-by-side');
      const right = mounted.panes()[1]!;
      await mounted.openInNewTab(detail);
      const rightDetail = mounted.panes()[2]!;
      expect(mounted.views.sameGroup(right.id, rightDetail.id)).toBe(true);
      // From the left place: Detail's tab elsewhere, put in use there.
      press(left.element);
      doubleClicked(mounted, detail);
      await settled();
      expect(mounted.panes()).toHaveLength(3);
      expect(inUse(mounted).id).toBe(rightDetail.id);
      // Detail in a tab of the left place too, the right one used since: from the left place, the left one.
      press(left.element);
      await mounted.openInNewTab(detail);
      const leftDetail = mounted.panes()[3]!;
      expect(mounted.views.sameGroup(left.id, leftDetail.id)).toBe(true);
      press(rightDetail.element);
      await pressTabIn(mounted, left);
      expect(inUse(mounted).id).toBe(left.id);
      doubleClicked(mounted, detail);
      await settled();
      expect(mounted.panes()).toHaveLength(4);
      expect(inUse(mounted).id).toBe(leftDetail.id);
    } finally {
      dispose();
    }
  }, 60_000);

  it('follows a link in the tab in use — a view reference, Zoom in — and ← comes back (Rule 2)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const detail = own.session.createView('Diagram', { label: 'Detail', open: false });
      const refined = own.session.createView('Diagram', { label: 'Refined', open: false });
      own.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:reference', viewIri: detail });
      await settled();
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([detail]);
      expect(mounted.appToolbar.backLabel).toBe('Default View');
      own.components.eventBus.emit('open-view', { viewIri: refined });
      await settled();
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([refined]);
      await mounted.runCommand({ command: 'view-back' });
      expect(own.session.activeViewIri).toBe(detail);
      await mounted.runCommand({ command: 'view-back' });
      expect(own.session.activeViewIri).toBe(main);
    } finally {
      dispose();
    }
  }, 60_000);

  it('reveals a concept in a tab whose diagram has it, the one used last, else in a new tab on the first diagram by name that has it', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const zeta = own.session.createView('Diagram', { label: 'Zeta', open: false });
      const alpha = own.session.createView('Diagram', { label: 'alpha', open: false });
      const iri = own.components.elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label: 'Shown elsewhere' }).value;
      for (const view of [zeta, alpha]) own.components.viewManager.addElementToView(view, iri, { x: 100, y: 100, width: 120, height: 55 });
      own.components.eventBus.emit('model-changed', { origin: 'test' });
      await settled();
      const mainPane = mounted.panes()[0]!;
      // Double-clicked in the tree, no tab having it: the first diagram by name, whatever its case, in a new tab.
      doubleClicked(mounted, iri, 'element');
      await vi.waitFor(() => expect(mounted.diagramCanvas.selectedIris()).toEqual([iri]));
      expect(mounted.panes()).toHaveLength(2);
      expect(inUse(mounted).viewIri).toBe(alpha);
      // Zeta in a tab too, used last; from Main's tab, a finding of it clicked: Zeta's tab, no tab more.
      await mounted.openInNewTab(zeta);
      const zetaPane = mounted.panes()[2]!;
      await pressTabIn(mounted, mainPane);
      expect(inUse(mounted).id).toBe(mainPane.id);
      mounted.validationPanel.dispatchEvent(new CustomEvent('validation-navigate', { detail: { focusNodeIri: iri } }));
      await vi.waitFor(() => expect(inUse(mounted).id).toBe(zetaPane.id));
      await vi.waitFor(() => expect(mounted.diagramCanvas.selectedIris()).toEqual([iri]));
      expect(mounted.panes()).toHaveLength(3);
    } finally {
      dispose();
    }
  }, 60_000);
});

describe('keys and gestures for tabs (Req 24.15, VT-DD-20)', () => {
  beforeAll(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterAll(() => vi.unstubAllGlobals());

  const tabsIn = (mounted: MountedUi) => [...mounted.views.shadowRoot!.querySelectorAll('.pane-tab')].map((t) => t.textContent!.trim());
  const inUse = (mounted: MountedUi) => mounted.panes().find((p) => p.inUse)!;
  const pressTabIn = async (mounted: MountedUi, pane: { id: string }) => {
    mounted.views
      .shadowRoot!.querySelector(`.pane-tab[data-pane="${pane.id}"]`)!
      .closest('.dv-tab')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
    await frame();
  };

  it('puts the next or the previous tab of the place in use in use, the last’s next the first, and closes the tab in use, the last tab staying (the desktop app’s menus)', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const first = own.session.createView('Diagram', { label: 'First', open: false });
      const second = own.session.createView('Catalog', { label: 'Second', open: false });
      await mounted.openInNewTab(first);
      await mounted.openInNewTab(second);
      expect(tabsIn(mounted)).toEqual(['Default View', 'First', 'Second (catalog)']);
      expect(inUse(mounted).viewIri).toBe(second);
      // From the last, the first; back from the first, the last; then the one before.
      await mounted.runCommand({ command: 'next-tab' });
      expect(inUse(mounted).viewIri).toBe(main);
      expect(own.session.activeViewIri).toBe(main);
      await mounted.runCommand({ command: 'previous-tab' });
      expect(inUse(mounted).viewIri).toBe(second);
      await mounted.runCommand({ command: 'previous-tab' });
      expect(inUse(mounted).viewIri).toBe(first);
      expect(own.session.activeViewIri).toBe(first);
      // A place of its own beside, one tab: its tabs alone are gone along, so nothing changes.
      await mounted.split('side-by-side');
      const beside = inUse(mounted);
      expect(mounted.views.placeCount).toBe(2);
      await mounted.runCommand({ command: 'next-tab' });
      expect(inUse(mounted).id).toBe(beside.id);
      // *Close tab*: the tab in use, and the one used last comes into use — here, First's in the other place.
      await mounted.runCommand({ command: 'close-tab' });
      expect(mounted.panes()).toHaveLength(3);
      expect(inUse(mounted).viewIri).toBe(first);
      await mounted.runCommand({ command: 'close-tab' });
      await mounted.runCommand({ command: 'close-tab' });
      expect(mounted.panes()).toHaveLength(1);
      // The last tab stays, its view with it.
      const last = inUse(mounted);
      await mounted.runCommand({ command: 'close-tab' });
      expect(mounted.panes().map((p) => p.id)).toEqual([last.id]);
      expect(own.session.activeViewIri).toBe(last.viewIri);
    } finally {
      dispose();
    }
  }, 60_000);

  it('runs the desktop app’s menu commands — not under a dialog, nothing else — and stops listening when disposed', async () => {
    const own = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
    let send: ((command: string) => void) | undefined;
    const stop = vi.fn();
    vi.stubGlobal('laGramDesktop', {
      onMenuCommand: (listener: (command: string) => void) => {
        send = listener;
        return stop;
      },
    });
    const root = document.createElement('div');
    document.body.append(root);
    let mounted: MountedUi;
    try {
      mounted = mountUi(own, root, { dialogs, pickFile: async () => null, saveFile: () => undefined });
    } finally {
      // Only the menus' listener is wanted of the desktop app: the rest runs as in a browser.
      vi.stubGlobal('laGramDesktop', undefined);
    }
    own.announceLoadedMetamodel();
    try {
      const main = own.session.activeViewIri!;
      const first = own.session.createView('Diagram', { label: 'First', open: false });
      await mounted.openInNewTab(first);
      expect(send).toBeTypeOf('function');
      send!('next-tab');
      await settled();
      expect(inUse(mounted).viewIri).toBe(main);
      // Not one of the menus' commands: left.
      send!('open-model');
      send!('split');
      await settled();
      expect(mounted.panes()).toHaveLength(2);
      // Under a dialog, the keys are the dialog's: nothing closes behind it.
      const dialog = document.createElement('div');
      dialog.className = 'la-dialog';
      document.body.append(dialog);
      send!('close-tab');
      await settled();
      expect(mounted.panes()).toHaveLength(2);
      dialog.remove();
      send!('close-tab');
      await settled();
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([first]);
    } finally {
      mounted.dispose();
      root.remove();
    }
    expect(stop).toHaveBeenCalledTimes(1);
  }, 60_000);

  it('opens a view middle-clicked — its row in the tree, a reference, its link in Properties — in a new tab after the tab in use and those opened behind from it, not put in use, drawn when first opened', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      const first = own.session.createView('Diagram', { label: 'First', open: false });
      const second = own.session.createView('Catalog', { label: 'Second', open: false });
      const mainPane = mounted.panes()[0]!;
      // A view's row in the tree: a tab after the tab in use; Main's stays in use and open, the new one not drawn.
      mounted.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'open-view-behind', iri: first, kind: 'view' } }));
      await settled();
      expect(tabsIn(mounted)).toEqual(['Default View', 'First']);
      expect(mounted.panes().map((p) => [p.viewIri, p.inUse, p.shown, p.drawn])).toEqual([
        [main, true, true, true],
        [first, false, false, false],
      ]);
      expect(own.session.activeViewIri).toBe(main);
      // A view's link in Properties, then a reference to Main, which has a tab: each a new tab, after those before it.
      mounted.propertyPanel.dispatchEvent(new CustomEvent('panel-open-view', { detail: { viewIri: second, behind: true }, bubbles: true, composed: true }));
      own.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:n', viewIri: main, behind: true });
      await settled();
      expect(tabsIn(mounted)).toEqual(['Default View', 'First', 'Second (catalog)', 'Default View']);
      expect(inUse(mounted).id).toBe(mainPane.id);
      expect(mounted.appToolbar.backLabel).toBe('');
      // Opened, a tab is drawn, as any tab first shown (VT-DD-12), with nothing to go back to.
      const firstPane = mounted.panes()[1]!;
      await pressTabIn(mounted, firstPane);
      await vi.waitFor(() => expect(mounted.panes()[1]!.drawn).toBe(true));
      expect(own.session.activeViewIri).toBe(first);
      expect(mounted.appToolbar.backLabel).toBe('');
      // Another tab put in use: the next one opened behind goes right after it.
      mounted.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'open-view-behind', iri: second, kind: 'view' } }));
      await settled();
      expect(tabsIn(mounted)).toEqual(['Default View', 'First', 'Second (catalog)', 'Second (catalog)', 'Default View']);
      expect(inUse(mounted).id).toBe(firstPane.id);
      // A view not in the model: said so, no tab.
      own.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:n', viewIri: 'urn:gone', behind: true });
      await settled();
      expect(mounted.panes()).toHaveLength(5);
      expect(dialogs.toast).toHaveBeenLastCalledWith('The view this reference opens is not in the model.', 'warning');
    } finally {
      dispose();
    }
  }, 60_000);

  it('keeps a middle-click on la-gram’s own links in the page: la-gram opens in no other browser tab', async () => {
    const { ui: mounted, dispose } = await mountedApp();
    try {
      const middle = (href: string, button = 1) => {
        const link = document.createElement('a');
        link.setAttribute('href', href);
        // Anywhere in la-gram, a panel's shadow root too: the Properties tab's links are there.
        mounted.propertyPanel.shadowRoot!.append(link);
        const e = new MouseEvent('auxclick', { bubbles: true, composed: true, cancelable: true, button });
        link.dispatchEvent(e);
        link.remove();
        return e.defaultPrevented;
      };
      expect(middle('#')).toBe(true);
      // A link to a page is the browser's to open; and only the middle button is la-gram's.
      expect(middle('https://example.org/')).toBe(false);
      expect(middle('#', 2)).toBe(false);
    } finally {
      dispose();
    }
  }, 60_000);
});
