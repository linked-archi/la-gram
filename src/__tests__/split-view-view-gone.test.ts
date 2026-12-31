// @vitest-environment jsdom

/**
 * A view that is gone closes its tabs (Req 24.7, VT-DD-8), end to end: the one tab's view deleted elsewhere, and a
 * change of the whole model (Req 9.14) — a checkpoint restored, a merge, undo and redo — that takes the view in use
 * away. Each test mounts an app of its own.
 */

import { describe, it, expect, vi } from 'vitest';
import type { App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { reconcile } from '../git/git-merge.js';
import { startMerging } from '../git/merge-support.js';
import { quadsOf, snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { declaredNamespaceQuads, namespaceQuads, planNamespaceChange, readModelNamespace } from '@linked.archi/kernel/model-manager/model-namespace.js';
import { AM4, dialogs, mountedApp, settled } from './split-view-support.js';

installJsdomSvgSupport();

/** The names on the tabs. */
const titlesOf = (ui: MountedUi) => [...ui.views.shadowRoot!.querySelectorAll('.pane-tab')].map((t) => t.textContent!.trim());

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

  it('makes no view when none is left: a notice takes its place until somebody makes a view, which the tab opens', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      const notice = () => mounted.panes()[0]!.element.querySelector('.la-no-view');
      expect(notice()).toBeNull();
      views.deleteView(own.session.activeViewIri!);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(views.getViews()).toEqual([]);
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([undefined]);
      expect(notice()?.textContent).toContain('This model has no view.');
      expect(titlesOf(mounted)).toEqual(['No view']);

      const made = views.createView('Diagram', undefined, { label: 'Landscape', modelIri: own.session.modelIri! }).value;
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(own.session.activeViewIri).toBe(made);
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([made]);
      expect(notice()).toBeNull();
      expect(titlesOf(mounted)).toEqual(['Landscape']);
    } finally {
      dispose();
    }
  }, 60_000);

  it('writes nothing about a view that is gone while the model has none', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      views.deleteView(own.session.activeViewIri!);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      const lines = () => modelQuads(own.components.store).length;
      const before = lines();
      const viewpoint = own.components.viewpointManager.getViewpoints()[0]!.iri;
      await mounted.runCommand({ command: 'set-viewpoint', value: viewpoint });
      const drag = vi.spyOn(mounted.panes()[0]!.canvas, 'startCreate');
      const sourceEvent = new MouseEvent('mousedown');
      mounted.palettePanel.dispatchEvent(new CustomEvent('palette-drag-start', { detail: { iri: `${AM4}ApplicationComponent`, kind: 'element', sourceEvent } }));
      await settled();
      expect(drag).not.toHaveBeenCalled();
      expect(lines()).toBe(before);
    } finally {
      dispose();
    }
  }, 60_000);

  it('hides the drawing toolbar while the model has none, and asks for a diagram when an element is placed or the view is exported or copied', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const { elementManager, eventBus, viewManager } = own.components;
      const modelIri = own.session.modelIri!;
      const element = elementManager.createElement(`${AM4}ApplicationComponent`, modelIri, { label: 'Web shop' }).value;
      viewManager.deleteView(own.session.activeViewIri!);
      eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(mounted.canvasToolbar.style.visibility).toBe('hidden');

      vi.mocked(dialogs.toast).mockClear();
      mounted.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'add-to-view', iri: element, kind: 'element' } }));
      await mounted.runCommand({ command: 'export-svg' });
      await mounted.runCommand({ command: 'copy-svg' });
      expect(vi.mocked(dialogs.toast).mock.calls.map(([message]) => message)).toEqual([
        'Open a diagram view to place it in.',
        'Open a diagram view to export it.',
        'Open a diagram view to copy it.',
      ]);
      // There is no diagram to search, so Ctrl+F opens the browser's own search.
      const find = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(find);
      expect(find.defaultPrevented).toBe(false);

      viewManager.createView('Diagram', undefined, { label: 'Landscape', modelIri });
      eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      expect(mounted.canvasToolbar.style.visibility).toBe('');
    } finally {
      dispose();
    }
  }, 60_000);

  it('opens the first diagram made with the notice’s button in the tab that showed none', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    try {
      const views = own.components.viewManager;
      views.deleteView(own.session.activeViewIri!);
      own.components.eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      vi.mocked(dialogs.prompt).mockResolvedValueOnce('Landscape');
      mounted.panes()[0]!.element.querySelector<HTMLButtonElement>('.la-no-view button')!.click();
      await vi.waitFor(() => expect(views.getViews().map((v) => v.label)).toEqual(['Landscape']));
      await settled();
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([views.getViews()[0]!.iri]);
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

  it('hands a restore over to a diagram the checkpoint keeps, opened in the tab in use, not to a catalog’s tab', async () => {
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
      expect(restoreSaid()).toContain('It cannot be undone, because it removes the catalog in use: open a diagram first to be able to undo it.');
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

  it('records nothing on the one tab that shows no view, as the model has none, and its dialog says so: a view the change brings opens in it', async () => {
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
      expect(tabs(ui)).toEqual([[undefined, true]]);
      const gone = 'It cannot be undone, because no view is open.';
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

  it('records a restore on the catalog in use that the checkpoint keeps, as its dialog says: undo and redo there', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const catalog = own.session.createView('Catalog', { label: 'Inventory', open: false });
      await ui.runCommand({ command: 'open-view', value: catalog });
      // Asked before the version is read, *Open this version* cannot know whether it has the catalog.
      expect(ui.wholeChangeUndo('it')).toBe(
        'Undo, in the view in use after it, takes it back while that view stays open. If the version has neither the catalog in use nor one of the model\'s diagrams, it cannot be undone.',
      );
      await checkpoint(ui);
      const since = madeElsewhere(own, 'Since');
      own.components.viewManager.addMember!(catalog, since);
      const rows = async (): Promise<string[]> => {
        await ui.catalogView.updateComplete;
        return [...ui.catalogView.shadowRoot!.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')!.textContent!.trim());
      };
      await restoreOver(own, ui, ui.historyPanel.commits[0]!.id, since);
      expect(restoreSaid()).toContain('Undo, in the catalog in use after it, takes the restore back while that catalog stays open.');
      expect(tabs(ui)).toEqual([[catalog, true]]);
      expect(await rows()).toEqual([]);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(has(own, since)).toBe(true);
      expect(await rows()).toEqual(['Since']);
      await ui.runCommand({ command: 'redo' });
      await settled();
      expect(has(own, since)).toBe(false);
      expect(tabs(ui)).toEqual([[catalog, true]]);
    } finally {
      dispose();
    }
  }, 60_000);

  it('hands a restore over to a diagram when the catalog in use goes with it, and undo there brings the catalog back', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const main = own.session.activeViewIri!;
      await checkpoint(ui);
      const going = own.session.createView('Catalog', { label: 'Going', open: false });
      await ui.runCommand({ command: 'open-view', value: going });
      await restoreNewest(own, ui, going);
      expect(restoreSaid()).toContain('Undo, in the diagram in use after it, takes the restore back while that diagram stays open.');
      expect(tabs(ui)).toEqual([[main, true]]);
      await ui.runCommand({ command: 'undo' });
      expect(own.components.viewManager.getView(going)).toBeDefined();
    } finally {
      dispose();
    }
  }, 60_000);

  it('records nothing with a matrix in use that the checkpoint keeps, as its dialog says, and undo changes nothing', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    try {
      const matrix = own.session.createView('Matrix', { label: 'Who does what', open: false });
      await ui.runCommand({ command: 'open-view', value: matrix });
      expect(ui.wholeChangeUndo('it')).toBe('With a matrix in use it may not be undoable: open a diagram first to be able to undo it.');
      await checkpoint(ui);
      const since = madeElsewhere(own, 'Since');
      await restoreOver(own, ui, ui.historyPanel.commits[0]!.id, since);
      expect(restoreSaid()).toContain('With a matrix in use it cannot be undone: open a diagram first to be able to undo it.');
      expect(tabs(ui)).toEqual([[matrix, true]]);
      await ui.runCommand({ command: 'undo' });
      await settled();
      expect(has(own, since)).toBe(false);
    } finally {
      dispose();
    }
  }, 60_000);

  it('records a merge and a conflict’s side, chosen with a catalog in use, as steps of the catalog: undo takes back one after the other', async () => {
    const { app: own, ui, dispose } = await mountedApp();
    const { support, panel, stop } = startMerging(own, ui);
    try {
      const { store } = own.components;
      const shop = madeElsewhere(own, 'Shop');
      const catalog = own.session.createView('Catalog', { label: 'Inventory', open: false });
      await ui.runCommand({ command: 'open-view', value: catalog });
      const base = snapshotOf(modelQuads(store));
      const renamed = (name: string) => base.map((line) => (line.startsWith(`<${shop}> `) ? line.replace('"Shop"', `"${name}"`) : line)).sort();
      /** The element's name in the model, and how many conflicts are left to choose. */
      const state = () => [modelQuads(store).find((q) => q.subject.value === shop && q.predicate.value === IRI.prefLabel)?.object.value, support.unresolved()];

      // Ana renames the element here, and Ben in the repository. The merge keeps the name from before, until one is chosen.
      support.replace(renamed('Shop online'));
      expect(state()).toEqual(['Shop online', 0]);
      const { conflicts } = reconcile(support, base, renamed('Shop online'), renamed('Webshop'), 'main');
      support.conflicts(conflicts, { branch: 'main', commit: 'abcdef1234567' });
      expect(state()).toEqual(['Shop', 1]);
      panel.dispatchEvent(new CustomEvent('conflict-pick', { detail: { index: 0, side: 'theirs' } }));
      expect(state()).toEqual(['Webshop', 0]);

      await ui.runCommand({ command: 'undo' });
      expect(state()).toEqual(['Shop', 1]);
      await ui.runCommand({ command: 'undo' });
      expect(state()[0]).toBe('Shop online');
      await ui.runCommand({ command: 'undo' });
      expect(state()[0]).toBe('Shop');
      await settled();
      expect(tabs(ui)).toEqual([[catalog, true]]);
    } finally {
      stop();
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
