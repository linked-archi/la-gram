// @vitest-environment jsdom
/**
 * The model's overlays made, renamed and deleted in the window (Req 3.52): *New…* in *Draw in*, the list in *Model
 * settings*, the question before a deletion, the lock in a room, and the overlay's name in *Properties*. The dialogs
 * are the real ones, answered by their fields and buttons.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { newOverlayChange, overlaysOf, renameOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { createApp, type App } from '../app.js';
import { domDialogs } from '../ui/dialogs.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import { ANOTHER_OVERLAY } from '../ui/canvas/annotating.js';
import { NO_LOCKS, locksOf } from '../ui/locks.js';
import type { OverlaysEditor } from '../ui/panels/overlays-editor.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { AM4, dialogs, mountedApp, settled } from './split-view-support.js';

installJsdomSvgSupport();

let app: App;
let ui: MountedUi;
let dispose: () => void;
let model: string;
let view: string;
/** The element that the diagram draws. */
let shop: string;

beforeAll(async () => {
  ({ app, ui, dispose } = await mountedApp());
  model = app.session.modelIri!;
  view = app.session.activeViewIri!;
  const { elementManager, viewManager, eventBus } = app.components;
  shop = elementManager.createElement(`${AM4}ApplicationComponent`, model, { label: 'Shop' }).value;
  viewManager.addElementToView(view, shop, { x: 100, y: 100, width: 120, height: 55 });
  eventBus.emit('model-changed', { origin: 'test' });
  await settled();
}, 60_000);

afterAll(() => dispose());

/** The lines of the model without an overlay. */
let plain: string[];
beforeEach(() => {
  vi.mocked(dialogs.form).mockImplementation(domDialogs.form);
  vi.mocked(dialogs.confirm).mockImplementation(domDialogs.confirm);
  vi.mocked(dialogs.toast).mockClear();
  plain = lines();
});

afterEach(async () => {
  expect(document.querySelectorAll('.la-dialog')).toHaveLength(0);
  ui.setLocks(NO_LOCKS);
  ui.setAnnotations(true);
  while (overlaysOf(app.components.store).length > 0) await ui.runCommand({ command: 'undo' });
  expect(lines()).toEqual(plain);
  ui.canvasToolbar.dispatchEvent(new CustomEvent('draw-in', { detail: { target: '' } }));
});

const lines = () => snapshotOf(modelQuads(app.components.store));
const names = () => ui.canvasToolbar.overlays.map(({ name }) => name);
const said = () => vi.mocked(dialogs.toast).mock.calls.map(([message]) => String(message));

/** The dialog that is open last. */
const dialog = () => [...document.querySelectorAll<HTMLElement>('.la-dialog')].at(-1)!;
const title = () => dialog().querySelector('.la-dialog-title')!.textContent;
const problem = () => dialog().querySelector<HTMLElement>('.la-dialog-error')!;
/** Presses a button of the open dialog, and waits for what la-gram does then. */
const answer = async (label: string) => {
  [...dialog().querySelectorAll<HTMLButtonElement>('.la-dialog-footer button')].find((b) => b.textContent === label)!.click();
  await settled();
};

const drawIn = () => ui.canvasToolbar.shadowRoot!.querySelector<HTMLSelectElement>('select[data-action="draw-in"]')!;
/** Chooses *New…* in *Draw in*, which opens the dialog. */
const chooseNew = async () => {
  await ui.canvasToolbar.updateComplete;
  drawIn().value = ANOTHER_OVERLAY;
  drawIn().dispatchEvent(new Event('change'));
  await settled();
};
const typeName = (name: string) => {
  dialog().querySelector<HTMLInputElement>('input[name="name"]')!.value = name;
};
/** Makes an overlay with *New…*, and returns its IRI. */
const make = async (name: string): Promise<string> => {
  await chooseNew();
  typeName(name);
  await answer('Create');
  await ui.canvasToolbar.updateComplete;
  return ui.canvasToolbar.overlays.find((overlay) => overlay.name === name)!.iri;
};
/** Draws a note in an overlay as one step to undo, and returns the note's IRI. */
const note = (overlay: string, y = 300): string => {
  let iri = '';
  ui.diagramCanvas.recordChange(() => {
    iri = app.components.viewManager.addFigure!(view, { kind: 'note', text: 'Ask Finance', bounds: { x: 100, y, width: 140, height: 40 }, overlay });
  });
  return iri;
};
const highlight = (overlay: string) => {
  const { viewManager } = app.components;
  ui.diagramCanvas.recordChange(() => viewManager.setOverlayAppearance!(view, viewManager.getNode(view, shop)!.nodeIri, overlay, { fillColor: '#fce8e6' }));
};

const editor = () => dialog().querySelector<OverlaysEditor>('overlays-editor');
const row = (iri: string) => editor()!.shadowRoot!.querySelector(`[data-overlay="${iri}"]`)!;
const rename = (iri: string, name: string) => {
  const input = row(iri).querySelector('input')!;
  input.value = name;
  input.dispatchEvent(new Event('input'));
};
const mark = async (iri: string) => {
  row(iri).querySelector('button')!.click();
  await editor()!.updateComplete;
};
/** Opens *Model settings* from the top bar. */
const openSettings = async () => {
  void ui.runCommand({ command: 'model-settings' });
  await settled();
  await editor()?.updateComplete;
};

describe('New… in Draw in', () => {
  it('is the last entry, and makes an overlay at once with the name given, as one step to undo', async () => {
    await ui.canvasToolbar.updateComplete;
    expect([...drawIn().options].map((o) => o.textContent!.trim())).toEqual(['Diagram', 'Annotations', 'New…']);

    await chooseNew();
    expect(title()).toBe('New annotations');
    // Nothing is chosen until the overlay is made.
    expect([drawIn().value, names()]).toEqual(['', []]);
    typeName('  Board ');
    await answer('Create');

    const [board] = overlaysOf(app.components.store);
    expect(board).toMatchObject({ name: 'Board', members: 0, highlights: 0 });
    await ui.canvasToolbar.updateComplete;
    expect([ui.canvasToolbar.drawingInto, drawIn().value, ui.diagramCanvas.drawingTarget()]).toEqual([board!.iri, board!.iri, board!.iri]);
    expect([...drawIn().options].map((o) => o.textContent!.trim())).toEqual(['Diagram', 'Board', 'New…']);

    await ui.runCommand({ command: 'undo' });
    expect(lines()).toEqual(plain);
    await ui.runCommand({ command: 'redo' });
    expect(names()).toEqual(['Board']);
  });

  it('leaves Draw in and the model as they were when it is cancelled', async () => {
    const board = await make('Board');
    const before = lines();
    await chooseNew();
    await ui.canvasToolbar.updateComplete;
    expect(drawIn().value).toBe(board);
    typeName('Workshop');
    await answer('Cancel');
    expect([lines(), ui.canvasToolbar.drawingInto, drawIn().value]).toEqual([before, board, board]);
  });

  it('asks for a name that no other overlay of the model has', async () => {
    await make('Team workshop');
    await chooseNew();
    typeName('  ');
    await answer('Create');
    expect([problem().hidden, problem().textContent]).toEqual([false, 'The annotations need a name.']);
    typeName('team Workshop ');
    await answer('Create');
    expect(problem().textContent).toBe('The model has annotations named "Team workshop" already. Choose them in Draw in, or give another name.');
    typeName('Board');
    await answer('Create');
    expect(names()).toEqual(['Board', 'Team workshop']);
  });

  it('shows the annotations again, because nobody draws in what is hidden', async () => {
    ui.canvasToolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: false } }));
    await make('Board');
    expect(ui.canvasToolbar.annotations).toBe(true);
  });
});

describe('the list in Model settings', () => {
  it('is there only while the model has an overlay and the Annotations module is on', async () => {
    await openSettings();
    expect(editor()).toBeNull();
    await answer('Cancel');

    const board = await make('Board');
    const workshop = await make('Workshop');
    note(workshop);
    note(workshop, 400);
    highlight(workshop);
    await openSettings();
    const held = (iri: string) => row(iri).querySelector('.holds')!.textContent;
    expect([held(board), held(workshop)]).toEqual(['nothing yet', '2 annotations and 1 highlight in 1 diagram']);
    expect(dialog().querySelector('[data-section="annotations"], .la-form-row.custom')).not.toBeNull();
    await answer('Cancel');

    ui.setAnnotations(false);
    await openSettings();
    expect(editor()).toBeNull();
    await answer('Cancel');
  });

  it('opens at the list from Rename or delete…, the last entry of the switch’s menu', async () => {
    const board = await make('Board');
    await make('Workshop');
    const root = ui.canvasToolbar.shadowRoot!;
    root.querySelector<HTMLButtonElement>('button[data-action="overlays-menu"]')!.click();
    await ui.canvasToolbar.updateComplete;
    const entries = [...root.querySelectorAll<HTMLButtonElement>('.overlays-menu button')];
    expect(entries.map((entry) => entry.querySelector('span:last-child')!.textContent)).toEqual(['Board', 'Workshop', 'Rename or delete…']);
    entries.at(-1)!.click();
    await settled();
    await editor()!.updateComplete;
    expect([title(), ui.canvasToolbar.overlaysMenuOpen]).toEqual(['Model settings', false]);
    expect(editor()!.closest('.la-form-row')!.classList.contains('focused')).toBe(true);
    expect(editor()!.shadowRoot!.activeElement).toBe(row(board).querySelector('input'));
    await answer('Cancel');
  });

  it('renames and deletes with Apply, after a question, all of it one step to undo', async () => {
    const board = await make('Board');
    const workshop = await make('Workshop');
    const review = await make('Review');
    note(workshop);
    highlight(workshop);
    const before = lines();
    await openSettings();
    rename(board, 'Board, 14 January');
    await mark(workshop);
    await mark(review);
    // Nothing is written before Apply.
    expect(lines()).toEqual(before);
    await answer('Apply');

    // Only what holds something is asked about.
    expect([title(), dialog().querySelector('.la-dialog-body')!.textContent]).toEqual([
      'Delete annotations',
      expect.stringContaining('Delete "Workshop" with everything in it? The diagrams stay as they are.'),
    ]);
    expect(dialog().textContent).toContain('Workshop: 1 annotation and 1 highlight in 1 diagram');
    expect(dialog().textContent).not.toContain('Review');
    expect(lines()).toEqual(before);
    await answer('Delete');

    expect(names()).toEqual(['Board, 14 January']);
    expect(lines().filter((line) => line.includes(workshop) || line.includes(review))).toEqual([]);
    expect(app.components.viewManager.getNodes(view).map((n) => n.elementIri)).toEqual([shop]);
    // What was drawn into is gone, so what is drawn next is part of the diagram.
    expect(ui.canvasToolbar.drawingInto).toBe('');
    await ui.runCommand({ command: 'undo' });
    expect(lines()).toEqual(before);
    await ui.runCommand({ command: 'redo' });
    expect(names()).toEqual(['Board, 14 January']);
  });

  it('names all that hold something in one question', async () => {
    const [board, workshop] = [await make('Board'), await make('Workshop')];
    note(board);
    note(workshop);
    await openSettings();
    await mark(board);
    await mark(workshop);
    await answer('Apply');
    expect(dialog().textContent).toContain('Delete "Board" and "Workshop" with everything in them?');
    await answer('Delete');
    expect(names()).toEqual([]);
  });

  it('deletes empty annotations without a question', async () => {
    const board = await make('Board');
    await openSettings();
    await mark(board);
    await answer('Apply');
    expect([document.querySelector('.la-dialog'), names()]).toEqual([null, []]);
  });

  it('keeps the overlay when the question is cancelled, and gives the new names all the same', async () => {
    const [board, workshop] = [await make('Board'), await make('Workshop')];
    const drawn = note(workshop);
    await openSettings();
    rename(board, 'Board, 14 January');
    await mark(workshop);
    await answer('Apply');
    await answer('Cancel');
    expect(names()).toEqual(['Board, 14 January', 'Workshop']);
    expect(app.components.viewManager.getNode(view, drawn)?.overlay).toBe(workshop);
    expect(said()).toEqual([]);
  });

  it('does not give the name of an overlay to another one when the first stays after all', async () => {
    const [board, workshop] = [await make('Board'), await make('Workshop')];
    note(workshop);
    await openSettings();
    rename(board, 'Workshop');
    await mark(workshop);
    await answer('Apply');
    await answer('Cancel');
    expect(names()).toEqual(['Board', 'Workshop']);
    expect(said()).toEqual(['The model still has annotations named "Workshop", so no others were given that name.']);
  });

  it('refuses an empty name, and a name that another overlay has', async () => {
    const [board] = [await make('Board'), await make('Workshop')];
    await openSettings();
    rename(board, ' ');
    await answer('Apply');
    expect(problem().textContent).toBe('The annotations need a name.');
    rename(board, 'workshop');
    await answer('Apply');
    expect(problem().textContent).toBe('The model has annotations named "workshop" already. Give another name.');
    await answer('Cancel');
    expect(names()).toEqual(['Board', 'Workshop']);
  });

  it('writes nothing when nothing was edited', async () => {
    await make('Board');
    const before = lines();
    await openSettings();
    await answer('Apply');
    expect(lines()).toEqual(before);
    // The last step to undo is still *New…*.
    await ui.runCommand({ command: 'undo' });
    expect(names()).toEqual([]);
  });
});

describe('in a room', () => {
  const anaHas = (iri: string) => ui.setLocks(locksOf([{ user: { name: 'Ana' }, viewIri: view, selection: [iri] }]));

  it('keeps an overlay while somebody else has something of it selected, and gives the new names', async () => {
    const [board, workshop] = [await make('Board'), await make('Workshop')];
    const drawn = note(workshop);
    anaHas(drawn);
    await openSettings();
    rename(board, 'Board, 14 January');
    await mark(workshop);
    await answer('Apply');
    // It is refused before the question.
    expect(document.querySelector('.la-dialog')).toBeNull();
    expect(said()).toEqual(['Ana has something selected that this would change.']);
    expect(names()).toEqual(['Board, 14 January', 'Workshop']);
  });

  it('keeps it as well when somebody selects something of it while the question is open', async () => {
    const workshop = await make('Workshop');
    const drawn = note(workshop);
    await openSettings();
    await mark(workshop);
    await answer('Apply');
    anaHas(drawn);
    await answer('Delete');
    expect(said()).toHaveLength(1);
    expect(names()).toEqual(['Workshop']);
  });

  it('does not write back the name of an overlay that somebody else renames while the dialog is open', async () => {
    const [board, workshop] = [await make('Board'), await make('Workshop')];
    await openSettings();
    rename(board, 'Board, 14 January');
    const { store, eventBus } = app.components;
    const theirs = renameOverlayChange(store, workshop, 'Workshop in March');
    ui.diagramCanvas.recordChange(() => {
      store.removeQuads(theirs.remove);
      store.addQuads(theirs.add);
    });
    eventBus.emit('model-changed', { origin: 'remote' });
    await answer('Apply');
    expect(names()).toEqual(['Board, 14 January', 'Workshop in March']);
  });
});

describe('the heading of Properties', () => {
  it('names the overlay of an annotation when the model has several', async () => {
    const heading = async () => {
      await ui.propertyPanel.updateComplete;
      return ui.propertyPanel.shadowRoot!.querySelector('.panel-header span')!.textContent!.trim();
    };
    const workshop = await make('Team workshop');
    ui.selectConcept(note(workshop));
    expect(await heading()).toBe('Note · annotation');
    const board = await make('Board');
    expect(await heading()).toBe('Note · annotation in Team workshop');
    await openSettings();
    rename(workshop, 'Workshop');
    await answer('Apply');
    expect(await heading()).toBe('Note · annotation in Workshop');
    await openSettings();
    await mark(board);
    await answer('Apply');
    expect(await heading()).toBe('Note · annotation');
    ui.selectConcept(undefined);
  });
});

it('renames and deletes the overlays before it moves the model to another namespace', async () => {
  const other = await mountedApp();
  try {
    const { store } = other.app.components;
    const add = (name: string) => {
      const made = newOverlayChange(store, other.app.session.modelIri, name);
      store.addQuads(made.add);
      return made.iri;
    };
    const [board, workshop] = [add('Board'), add('Workshop')];
    other.app.components.eventBus.emit('model-changed', { origin: 'test' });
    void other.ui.runCommand({ command: 'model-settings' });
    await settled();
    await editor()!.updateComplete;
    rename(board, 'Board, 14 January');
    await mark(workshop);
    dialog().querySelector<HTMLInputElement>('input[name="namespace"]')!.value = 'https://example.org/la/shop/';
    await answer('Apply');
    expect(overlaysOf(store)).toMatchObject([{ iri: board.replace(/^.*\/overlay\//, 'https://example.org/la/shop/overlay/'), name: 'Board, 14 January' }]);
  } finally {
    other.dispose();
  }
}, 60_000);

it('has no Rename or delete… in the workspace’s editing session, which has no Model settings', async () => {
  const session = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  const mounted = mountUi(session, root, { dialogs, pickFile: async () => null, saveFile: () => undefined, editingSession: true });
  try {
    expect([mounted.canvasToolbar.managesOverlays, ui.canvasToolbar.managesOverlays]).toEqual([false, true]);
  } finally {
    mounted.dispose();
    root.remove();
  }
}, 60_000);
