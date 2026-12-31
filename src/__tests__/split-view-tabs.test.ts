// @vitest-environment jsdom

/**
 * The views' tabs (Req 24.13–24.15), end to end: a tab not open waits, where a view opens, and the keys and gestures
 * for tabs. Each test mounts an app of its own.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { mountUi, VIOLATION_MARKER, type MountedUi } from '../ui/mount-ui.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { MemoryStorage } from '../git/__tests__/memory-storage.js';
import { nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { AM4, SKOS_PREF_LABEL, dialogs, frame, marked, mountedApp, press, settled } from './split-view-support.js';

installJsdomSvgSupport();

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

  it('runs the desktop app’s menu commands — not under a dialog or the loader, nothing else — and stops listening when disposed', async () => {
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
      // Nor behind the loader, such as the one over a window that joins a room.
      const loader = mounted.cover('Joining the room…');
      send!('close-tab');
      await settled();
      expect(mounted.panes()).toHaveLength(2);
      loader.close();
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

  describe('the concept that a link under Appears in views belongs to', () => {
    /** Mounts an app whose first diagram has *Web Shop*, selected there, and adds a view of `kind` that has it too. */
    const withSecondView = async (kind: 'Diagram' | 'Catalog') => {
      const { app: own, ui: mounted, dispose } = await mountedApp();
      const { elementManager, viewManager, eventBus } = own.components;
      const made = (label: string) => elementManager.createElement(`${AM4}ApplicationComponent`, own.session.modelIri!, { label }).value;
      const [web, payments] = [made('Web Shop'), made('Payments')];
      const main = own.session.activeViewIri!;
      const second = own.session.createView(kind, { label: 'Second', open: false });
      viewManager.addElementToView(main, web, { x: 100, y: 100, width: 120, height: 55 });
      for (const [i, iri] of [web, payments].entries()) {
        if (kind === 'Diagram') viewManager.addElementToView(second, iri, { x: 100 + 300 * i, y: 100, width: 120, height: 55 });
        else viewManager.addMember!(second, iri);
      }
      eventBus.emit('model-changed', { origin: 'remote' });
      await settled();
      mounted.diagramCanvas.selectIris([web]);
      /** Follows the link as the Properties tab asks for it. */
      const follow = async (behind: boolean): Promise<void> => {
        const detail = { viewIri: second, iri: web, ...(behind ? { behind } : {}) };
        mounted.propertyPanel.dispatchEvent(new CustomEvent('panel-open-view', { detail, bubbles: true, composed: true }));
        await settled();
      };
      return { own, mounted, dispose, main, second, web, payments, follow };
    };

    it('is selected in a diagram opened behind once, when its tab is first opened', async () => {
      const { own, mounted, dispose, main, second, web, payments, follow } = await withSecondView('Diagram');
      try {
        await follow(true);
        const [first, opened] = mounted.panes();
        expect([first!.viewIri, first!.inUse, opened!.viewIri, opened!.drawn]).toEqual([main, true, second, false]);
        expect(mounted.propertyPanel.selectedIri).toBe(web);

        await pressTabIn(mounted, opened!);
        expect(inUse(mounted).viewIri).toBe(second);
        expect(opened!.canvas.selectedIris()).toEqual([web]);
        expect(mounted.propertyPanel.selectedIri).toBe(web);
        expect(mounted.modelExplorer.selectedIri).toBe(web);

        // From then on the tab keeps its own selection, as every tab does.
        opened!.canvas.selectIris([payments]);
        await pressTabIn(mounted, first!);
        await pressTabIn(mounted, opened!);
        expect(opened!.canvas.selectedIris()).toEqual([payments]);
        expect(mounted.propertyPanel.selectedIri).toBe(payments);
        expect(own.session.activeViewIri).toBe(second);
      } finally {
        dispose();
      }
    }, 60_000);

    it('is selected in a catalog too: its row, after a click and after a middle-click', async () => {
      const { mounted, dispose, second, web, payments, follow } = await withSecondView('Catalog');
      try {
        await follow(false);
        expect(inUse(mounted).viewIri).toBe(second);
        expect([mounted.catalogView.selectedIri, mounted.propertyPanel.selectedIri]).toEqual([web, web]);

        mounted.usePane(0);
        await settled();
        await follow(true);
        const opened = mounted.panes().at(-1)!;
        expect([inUse(mounted).id, opened.viewIri, opened.drawn]).toEqual([mounted.panes()[0]!.id, second, false]);
        await pressTabIn(mounted, opened);
        expect(inUse(mounted).id).toBe(opened.id);
        expect([mounted.catalogView.selectedIri, mounted.propertyPanel.selectedIri]).toEqual([web, web]);

        // Once only: another row picked, the tab left and opened again, and the panels show the catalog, as before.
        mounted.catalogView.dispatchEvent(new CustomEvent('catalog-select', { detail: { iri: payments } }));
        expect(mounted.propertyPanel.selectedIri).toBe(payments);
        mounted.usePane(0);
        await pressTabIn(mounted, opened);
        expect(mounted.propertyPanel.selectedIri).toBe(second);
      } finally {
        dispose();
      }
    }, 60_000);

    it.each(['Diagram', 'Catalog'] as const)('is not selected in a view that has lost it before the tab is opened (%s): the view is', async (kind) => {
      const { own, mounted, dispose, second, web, follow } = await withSecondView(kind);
      try {
        await follow(true);
        const { viewManager, elementManager, eventBus } = own.components;
        if (kind === 'Diagram') viewManager.removeElementFromView(second, web);
        else elementManager.deleteElement(web);
        eventBus.emit('model-changed', { origin: 'remote' });
        await settled();
        const opened = mounted.panes().at(-1)!;
        await pressTabIn(mounted, opened);
        expect(opened.canvas.selectedIris()).toEqual([]);
        expect(mounted.propertyPanel.selectedIri).toBe(second);
      } finally {
        dispose();
      }
    }, 60_000);

    it('is selected under its new IRI when the model has moved to another namespace before the tab is opened', async () => {
      const { own, mounted, dispose, web, follow } = await withSecondView('Diagram');
      try {
        await follow(true);
        const from = own.session.namespace()!.namespace;
        const to = 'https://example.org/moved/';
        own.setModelNamespace(to, { prefix: 'm', rename: true });
        await settled();
        const opened = mounted.panes().at(-1)!;
        expect(opened.drawn).toBe(false);
        await pressTabIn(mounted, opened);
        const moved = to + web.slice(from.length);
        expect(opened.canvas.selectedIris()).toEqual([moved]);
        expect(mounted.propertyPanel.selectedIri).toBe(moved);
      } finally {
        dispose();
      }
    }, 60_000);
  });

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
