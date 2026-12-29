// @vitest-environment jsdom
/**
 * Annotations moved to another overlay, and highlights given and taken away in one overlay, in the window (Req 3.53): the
 * right-click menu shows the overlay that something goes into, and the *Appearance* tab has a list of the overlays.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import type { App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { AM4, dialogs, mountedApp, settled } from './split-view-support.js';

installJsdomSvgSupport();

const [RED, GREEN] = ['#fce8e6', '#e6f4ea'];

let app: App;
let ui: MountedUi;
let dispose: () => void;
let view: string;
let shop: string;
/** The box of Shop, which *Board* and *Team workshop* both highlight. */
let box: string;
let board: string;
let sprint: string;
let workshop: string;
let note: string;

beforeAll(async () => {
  ({ app, ui, dispose } = await mountedApp());
  const { store, elementManager, viewManager: views, eventBus } = app.components;
  const model = app.session.modelIri!;
  view = app.session.activeViewIri!;
  const overlay = (name: string) => {
    const made = newOverlayChange(store, model, name);
    store.addQuads(made.add);
    return made.iri;
  };
  [workshop, sprint, board] = [overlay('Team workshop'), overlay('Sprint 10'), overlay('Board')];
  shop = elementManager.createElement(`${AM4}ApplicationComponent`, model, { label: 'Shop' }).value;
  box = views.addElementToView(view, shop, { x: 100, y: 100, width: 120, height: 55 });
  views.setOverlayAppearance!(view, box, board, { fillColor: RED });
  views.setOverlayAppearance!(view, box, workshop, { fillColor: GREEN });
  note = views.addFigure!(view, { kind: 'note', text: 'Ask Finance', bounds: { x: 300, y: 100, width: 140, height: 40 }, overlay: board });
  eventBus.emit('model-changed', { origin: 'test' });
  await settled();
}, 60_000);

afterAll(() => dispose());

let before: string[];
beforeEach(async () => {
  ui.diagramCanvas.selectIris([]);
  ui.selectConcept(undefined);
  chooseDrawIn('');
  show(board, sprint, workshop);
  before = lines();
  await settled();
});

const lines = () => snapshotOf(modelQuads(app.components.store));
const send = (name: string, detail: unknown) => ui.canvasToolbar.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
const chooseDrawIn = (target: string) => send('draw-in', { target });
const shown = () => ui.canvasToolbar.overlays.filter((overlay) => overlay.shown).map(({ name }) => name);
/** Ticks these overlays, and clears the ticks of the others. */
const show = (...overlays: string[]) => {
  for (const overlay of overlays) send('overlay-shown', { overlay, shown: true });
  for (const { iri } of ui.canvasToolbar.overlays) if (!overlays.includes(iri)) send('overlay-shown', { overlay: iri, shown: false });
};
/** Undoes one step, after which the model is as it was when the test began. */
const undone = async () => {
  await ui.runCommand({ command: 'undo' });
  expect(lines()).toEqual(before);
};
const menuOn = (iri: string) => {
  const drawn = ui.diagramCanvas.getDiagram()!.get<{ find(f: (e: { businessObject?: { iri?: string } }) => boolean): unknown }>('elementRegistry').find((e) => e.businessObject?.iri === iri);
  return Object.values(ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(drawn)) as Array<{ label: string; action(): void }>;
};
const choose = (iri: string, label: string) => menuOn(iri).find((entry) => entry.label === label)!.action();
const highlights = () => app.components.viewManager.getNode(view, box)?.overlayAppearances ?? {};

/** What the scope bar of the *Appearance* tab shows: the box, the overlay in the list, and the fill that the tab edits. */
const tab = async () => {
  await ui.propertyPanel.updateComplete;
  const root = ui.propertyPanel.shadowRoot!;
  const list = root.querySelector<HTMLSelectElement>('select.look-overlay')!;
  return {
    ticked: root.querySelector<HTMLInputElement>('.look-highlight input')!.checked,
    overlay: list.selectedOptions[0]!.textContent,
    fill: ui.propertyPanel.appearance?.own.fillColor,
  };
};
const chooseInTab = async (overlay: string) => {
  await ui.propertyPanel.updateComplete;
  const list = ui.propertyPanel.shadowRoot!.querySelector<HTMLSelectElement>('select.look-overlay')!;
  list.value = overlay;
  list.dispatchEvent(new Event('change'));
};
const pressBox = async () => {
  await ui.propertyPanel.updateComplete;
  ui.propertyPanel.shadowRoot!.querySelector<HTMLInputElement>('.look-highlight input')!.click();
};
const openTab = async () => {
  ui.diagramCanvas.selectIris([shop]);
  await ui.propertyPanel.updateComplete;
  ui.propertyPanel.shadowRoot!.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
  await settled();
};

describe('the right-click menu (Req 3.53)', () => {
  it('shows a hidden overlay before a note is moved into it', async () => {
    show(board);
    choose(note, 'Move to Team workshop');
    expect(app.components.viewManager.getNode(view, note)?.overlay).toBe(workshop);
    expect(shown()).toEqual(['Board', 'Team workshop']);
    expect(menuOn(note).map((entry) => entry.label)).toContain('Move to Board');
    await undone();
  });

  it('takes away the highlight of the overlay that the entry names, and leaves the other', async () => {
    ui.diagramCanvas.selectIris([shop]);
    choose(shop, 'Remove highlight in Board');
    expect(Object.keys(highlights())).toEqual([workshop]);
    await undone();
  });
});

describe('the list of Highlight in, in the Appearance tab (Req 3.53)', () => {
  it('opens on the highlight that is seen, and edits the one of the overlay chosen', async () => {
    await openTab();
    const list = ui.propertyPanel.shadowRoot!.querySelector<HTMLSelectElement>('select.look-overlay')!;
    expect([...list.options].map((option) => option.textContent)).toEqual(['Board', 'Sprint 10', 'Team workshop']);
    expect(await tab()).toEqual({ ticked: true, overlay: 'Board', fill: RED });
    await chooseInTab(workshop);
    expect(await tab()).toEqual({ ticked: true, overlay: 'Team workshop', fill: GREEN });
    ui.propertyPanel.dispatchEvent(new CustomEvent('appearance-change', { detail: { changes: { fillColor: '#123456' }, overlay: workshop } }));
    expect([highlights()[board]?.fillColor, highlights()[workshop]?.fillColor]).toEqual([RED, '#123456']);
    expect(await tab()).toEqual({ ticked: true, overlay: 'Team workshop', fill: '#123456' });
    await undone();
    expect(await tab()).toEqual({ ticked: true, overlay: 'Team workshop', fill: GREEN });
    // Another selection begins on the default again.
    ui.diagramCanvas.selectIris([]);
    await openTab();
    expect((await tab()).overlay).toBe('Board');
  });

  it('stays on the overlay whose box is cleared or ticked, also while another one highlights the same thing', async () => {
    await openTab();
    await pressBox();
    expect([Object.keys(highlights()), await tab()]).toEqual([[workshop], { ticked: false, overlay: 'Board', fill: undefined }]);
    await undone();
    await chooseInTab(sprint);
    expect(await tab()).toEqual({ ticked: false, overlay: 'Sprint 10', fill: undefined });
    await pressBox();
    expect(Object.keys(highlights()).sort()).toEqual([board, sprint, workshop].sort());
    expect(await tab()).toEqual({ ticked: true, overlay: 'Sprint 10', fill: RED });
    await undone();
  });

  it('stays on the overlay of the default when its last value is taken away, or its own look is edited', async () => {
    await openTab();
    ui.propertyPanel.dispatchEvent(new CustomEvent('appearance-change', { detail: { changes: { fillColor: null }, overlay: board } }));
    expect([Object.keys(highlights()), await tab()]).toEqual([[workshop], { ticked: false, overlay: 'Board', fill: undefined }]);
    await undone();
    ui.propertyPanel.dispatchEvent(new CustomEvent('look-scope-change', { detail: { everyContext: true } }));
    expect([ui.propertyPanel.appearance?.scope, await tab()]).toEqual(['every', { ticked: true, overlay: 'Board', fill: undefined }]);
    ui.propertyPanel.dispatchEvent(new CustomEvent('look-scope-change', { detail: { everyContext: true, overlay: true } }));
    expect(await tab()).toEqual({ ticked: true, overlay: 'Board', fill: RED });
  });

  it('shows a hidden overlay that is chosen in the list, and leaves one that is hidden', async () => {
    show(board);
    await openTab();
    await chooseInTab(workshop);
    expect([shown(), await tab()]).toEqual([['Board', 'Team workshop'], { ticked: true, overlay: 'Team workshop', fill: GREEN }]);
    show(board);
    expect(await tab()).toEqual({ ticked: true, overlay: 'Board', fill: RED });
    show(sprint);
    expect(await tab()).toEqual({ ticked: false, overlay: 'Sprint 10', fill: undefined });
    // An overlay that is shown again highlights Shop, so the tab is on that highlight.
    show(sprint, workshop);
    expect(await tab()).toEqual({ ticked: true, overlay: 'Team workshop', fill: GREEN });
  });

  it('shows the highlight of an overlay that is chosen while the look under a highlight is edited', async () => {
    await openTab();
    ui.propertyPanel.dispatchEvent(new CustomEvent('look-scope-change', { detail: { everyContext: true } }));
    await chooseInTab(workshop);
    expect([ui.propertyPanel.appearance?.scope, await tab()]).toEqual(['overlay', { ticked: true, overlay: 'Team workshop', fill: GREEN }]);
  });

  it('goes back to the default when another presentation is chosen', async () => {
    await openTab();
    await chooseInTab(workshop);
    app.components.eventBus.emit('presentation-context-changed', { origin: 'test' });
    expect((await tab()).overlay).toBe('Board');
  });

  it('is on an overlay that is made with New… for what no overlay highlights', async () => {
    show(sprint);
    await openTab();
    vi.mocked(dialogs.form).mockResolvedValueOnce({ name: 'Zoning' });
    send('new-overlay', undefined);
    await vi.waitFor(async () => expect((await tab()).overlay).toBe('Zoning'));
    const list = ui.propertyPanel.shadowRoot!.querySelector<HTMLSelectElement>('select.look-overlay')!;
    expect([...list.options].map((option) => option.textContent)).toEqual(['Board', 'Sprint 10', 'Team workshop', 'Zoning']);
    await undone();
  });

  it('follows Draw in', async () => {
    await openTab();
    chooseDrawIn(workshop);
    expect(await tab()).toEqual({ ticked: true, overlay: 'Team workshop', fill: GREEN });
    await chooseInTab(board);
    expect((await tab()).overlay).toBe('Board');
    chooseDrawIn('');
    chooseDrawIn(workshop);
    expect((await tab()).overlay).toBe('Team workshop');
    // The look under the highlight stays in the tab.
    ui.propertyPanel.dispatchEvent(new CustomEvent('look-scope-change', { detail: { everyContext: true } }));
    chooseDrawIn('');
    expect([ui.propertyPanel.appearance?.scope, (await tab()).overlay]).toEqual(['every', 'Board']);
  });
});
