// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppToolbar, STEPS, type CollabIndicator, type ToolbarCommandDetail } from '../app-toolbar.js';

/** Each item's width as the bar draws it — jsdom lays nothing out — and smaller once the bar has made it so. */
const WIDTHS: Array<[string, (e: Element) => number]> = [
  ['button.brand', (e) => (e.classList.contains('compact') ? 40 : 100)],
  ['button.model-name', (e) => (e.classList.contains('dot-only') ? 20 : 120)],
  ['button[data-menu="file"]', () => 50],
  ['button[data-menu="metamodels"]', () => 100],
  ['button[data-command="undo"]', () => 30],
  ['button[data-command="redo"]', () => 30],
  ['button[data-command="view-back"]', () => 30],
  ['button[data-command="view-forward"]', () => 30],
  ['button[data-menu="split"]', () => 30],
  ['select[aria-label="Viewpoint of the open view"]', () => 100],
  ['select[aria-label="Presentation context"]', () => 100],
  ['button[data-command="toggle-explorer"]', () => 40],
  ['button[data-command="toggle-palette"]', () => 40],
  ['button[data-command="toggle-rdf"]', () => 40],
  ['button[data-menu="more"]', () => 30],
  // The room's button is as wide as its dot when it is shown small. Otherwise it grows with the note beside the name.
  ['button.collab', (e) => (e.classList.contains('compact') ? 20 : 60 + 6 * (e.querySelector('.collab-note')?.textContent?.length ?? 0))],
];

/** How wide what the bar shows is: its items', not those in an open menu. */
function contentWidth(bar: AppToolbar): number {
  return WIDTHS.reduce(
    (sum, [selector, width]) =>
      sum + [...bar.shadowRoot!.querySelectorAll(selector)].filter((e) => !e.closest('.dropdown')).reduce((s, e) => s + width(e), 0),
    0,
  );
}

const VP = 'https://example.org/vp#';
const CTX = 'https://example.org/ctx#';

async function mount(width: number): Promise<{ bar: AppToolbar; resize: (to: number) => Promise<void> }> {
  const bar = document.createElement('app-toolbar');
  Object.assign(bar, {
    modelLabel: 'Acme online shop',
    viewpoints: [
      { iri: `${VP}Layered`, label: 'Layered' },
      { iri: `${VP}Service`, label: 'Service Realization' },
    ],
    activeViewpointIri: `${VP}Service`,
    presentationContexts: [{ iri: `${CTX}Executive`, label: 'Executive' }],
    backLabel: 'Context',
  });
  let available = width;
  Object.defineProperty(bar, 'clientWidth', { configurable: true, get: () => available });
  Object.defineProperty(bar, 'scrollWidth', { configurable: true, get: () => Math.max(available, contentWidth(bar)) });
  document.body.append(bar);
  await bar.updateComplete;
  await bar.fit();
  return {
    bar,
    resize: async (to: number) => {
      available = to;
      await bar.fit();
    },
  };
}

const $ = <T extends Element = HTMLElement>(bar: AppToolbar, selector: string) => bar.shadowRoot!.querySelector<T>(selector);
const commands = (bar: AppToolbar) => {
  const seen: ToolbarCommandDetail[] = [];
  bar.addEventListener('toolbar-command', (e) => seen.push((e as CustomEvent<ToolbarCommandDetail>).detail));
  return seen;
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the toolbar cuts nothing off (Req 15.7)', () => {
  it('takes the steps that make it fit, in order, as it narrows — and gives them back as it widens', async () => {
    // All of it: 900 px. No list of views, nor its ＋: each view has its tab over the canvas (VT-DD-4).
    const { bar, resize } = await mount(1100);
    expect(bar.steps).toEqual([]);
    expect($(bar, 'button[data-menu="more"]')).toBeNull();
    expect($(bar, 'select[aria-label="Open view"]')).toBeNull();
    expect($(bar, 'button[data-menu="new-view"]')).toBeNull();
    await resize(870);
    expect(bar.steps).toEqual(['compact']);
    expect($(bar, 'button.brand')!.classList.contains('compact')).toBe(true);
    expect($(bar, 'button.collab')!.classList.contains('compact')).toBe(true);
    await resize(770);
    expect(bar.steps).toEqual(['compact', 'presentation']);
    expect($(bar, 'select[aria-label="Presentation context"]')).toBeNull();
    expect($(bar, 'button[data-menu="more"]')).not.toBeNull();
    await resize(300);
    expect(bar.steps).toEqual([...STEPS]);
    for (const gone of ['button[data-menu="metamodels"]', 'button[data-command="view-back"]', 'button[data-menu="split"]', 'button[data-command="toggle-rdf"]', 'button.model-name']) {
      expect($(bar, gone)).toBeNull();
    }
    // What always stays.
    for (const kept of ['button.brand', 'button[data-menu="file"]', 'button[data-command="undo"]', 'button[data-command="redo"]', 'button[data-menu="more"]', 'button.collab']) {
      expect($(bar, kept)).not.toBeNull();
    }
    await resize(1100);
    expect(bar.steps).toEqual([]);
    expect($(bar, 'button[data-menu="metamodels"]')).not.toBeNull();
  });

  it('keeps the unsaved-changes dot when the name goes, and fits again when what it shows changes', async () => {
    const { bar } = await mount(300);
    expect($(bar, 'button.model-name')).toBeNull();
    bar.dirty = true;
    await bar.updateComplete;
    await bar.fit();
    const dot = $(bar, 'button.model-name.dot-only')!;
    expect(dot.querySelector('.dirty')).not.toBeNull();
    expect(dot.title).toBe('Acme online shop: unsaved changes — model settings');
  });

  it('closes a menu when it stops showing the menu’s button, so that the menu is not open when the button comes back', async () => {
    const { bar, resize } = await mount(400);
    const open = async (menu: string) => {
      $<HTMLButtonElement>(bar, `button[data-menu="${menu}"]`)!.click();
      await bar.updateComplete;
    };
    // ⋯ is open. A narrower bar still has ⋯, so the menu stays open.
    await open('more');
    await resize(390);
    expect($(bar, '.dropdown.more')).not.toBeNull();
    // Everything fits, so the bar has no ⋯. Narrow again, ⋯ is back, and closed.
    await resize(1100);
    expect($(bar, 'button[data-menu="more"]')).toBeNull();
    await resize(400);
    expect($(bar, 'button[data-menu="more"]')!.getAttribute('aria-expanded')).toBe('false');
    expect($(bar, '.dropdown.more')).toBeNull();

    // Metamodels is open when the bar gives it up into ⋯. Wide again, Metamodels is back, and closed.
    await resize(1100);
    await open('metamodels');
    expect($(bar, 'button[data-menu="metamodels"]')!.classList.contains('open')).toBe(true);
    await resize(400);
    expect($(bar, 'button[data-menu="metamodels"]')).toBeNull();
    await resize(1100);
    expect($(bar, 'button[data-menu="metamodels"]')!.classList.contains('open')).toBe(false);

    // The same for Split, which the bar gives up into ⋯ one step before Metamodels.
    await open('split');
    expect($(bar, '.dropdown.split')).not.toBeNull();
    await resize(400);
    expect($(bar, 'button[data-menu="split"]')).toBeNull();
    await resize(1100);
    expect($(bar, 'button[data-menu="split"]')).not.toBeNull();
    expect($(bar, '.dropdown.split')).toBeNull();

    // File always stays in the bar, and so does its open menu.
    await open('file');
    await resize(400);
    await resize(1100);
    expect($(bar, 'button[data-menu="file"]')!.classList.contains('open')).toBe(true);
  });

  it('keeps la-gram and Share named, Share a button, when they are shown small', async () => {
    const { bar } = await mount(1000);
    const brand = $(bar, 'button.brand')!;
    expect(brand.getAttribute('aria-label')).toBe('la-gram');
    const share = $<HTMLButtonElement>(bar, 'button.collab')!;
    expect(share.getAttribute('aria-label')).toBe('Not shared — click to collaborate');
    const seen = commands(bar);
    share.click();
    expect(seen).toEqual([{ command: 'share' }]);
  });

  it('shows the room, a note on its state beside the name, and the state as a sentence in the tooltip (key design decision 156)', async () => {
    const { bar } = await mount(2000);
    const ben = { name: 'ben', color: '#1a73e8' };
    bar.collab = { status: 'connected', room: 'Review One', peers: [ben], detail: 'Everything is saved on the server.' };
    await bar.updateComplete;
    const share = $<HTMLButtonElement>(bar, 'button.collab')!;
    const dot = () => [...share.querySelector('.dot')!.classList].filter((name) => name !== 'dot');
    const note = () => share.querySelector('.collab-note');
    expect(share.textContent).toContain('Review One');
    expect(dot()).toEqual(['connected']);
    // While everything is as it should be, the button has no words about it.
    expect(note()).toBeNull();
    expect(share.title).toBe('Room "Review One" — 1 other(s). Everything is saved on the server.');
    expect(share.getAttribute('aria-label')).toBe(share.title);

    // The server cannot save the room: a red dot and a red note (key design decision 141).
    const failed = 'The server has not saved the room since 12:00:00 (ENOSPC), and keeps trying.';
    bar.collab = {
      status: 'connected',
      room: 'Review One',
      peers: [ben],
      saveFailed: { since: '2026-12-22T12:00:00.000Z', code: 'ENOSPC' },
      note: 'not saved',
      detail: failed,
    };
    await bar.updateComplete;
    expect(note()!.textContent).toBe('not saved');
    expect(note()!.classList.contains('collab-warning')).toBe(true);
    expect(dot()).toEqual(['save-failed']);
    expect(share.title).toBe(`Room "Review One" — 1 other(s). ${failed}`);
    // The note is a part of the name, which a narrow window hides. The dot and the tooltip still say it.
    expect(note()!.parentElement!.classList.contains('collab-name')).toBe(true);

    // No connection: red as well. The window does not know who is in the room, so the others are not counted.
    const offline = 'No connection to the server. Your changes are kept in this window and sent once the server answers.';
    bar.collab = { status: 'disconnected', room: 'Review One', peers: [ben], note: 'offline', noteMore: 'changes not sent', detail: offline };
    await bar.updateComplete;
    expect(note()!.textContent).toBe('offline, changes not sent');
    expect(note()!.classList.contains('collab-warning')).toBe(true);
    expect(dot()).toEqual(['disconnected']);
    expect(share.title).toBe(`Room "Review One". ${offline}`);

    // A window that is joining has nothing wrong with it: a yellow dot, and a note that is no warning.
    bar.collab = { status: 'connecting', room: 'Review One', peers: [], note: 'joining…', detail: 'Joining the room on ws://localhost:1234.' };
    await bar.updateComplete;
    expect(note()!.textContent).toBe('joining…');
    expect(note()!.classList.contains('collab-warning')).toBe(false);
    expect(dot()).toEqual(['connecting']);
    expect(share.title).toBe('Room "Review One". Joining the room on ws://localhost:1234.');
  });

  it('leaves out the second half of the room’s note, then the note, before it takes a step: a note never costs the room’s name', async () => {
    // All of the bar is 900 px wide. The note adds 6 px for each of its characters.
    const { bar, resize } = await mount(1100);
    const offline: CollabIndicator = { status: 'disconnected', room: 'Review One', peers: [], note: 'offline', noteMore: 'changes not sent' };
    const note = () => $(bar, 'button.collab .collab-note')?.textContent;
    const named = () => !$(bar, 'button.collab')!.classList.contains('compact');
    const show = async (collab: CollabIndicator) => {
      bar.collab = collab;
      await bar.updateComplete;
      await bar.fit();
    };
    await show(offline);
    expect(note()).toBe('offline, changes not sent');
    expect(bar.steps).toEqual([]);

    // Too narrow for the whole note, and wide enough for its first half: 900 + 7 × 6 = 942 px.
    await resize(1000);
    expect(note()).toBe('offline');
    expect([bar.steps, named()]).toEqual([[], true]);

    // Too narrow for the first half as well. The bar has room for everything else, so it takes no step.
    await resize(930);
    expect(note()).toBeUndefined();
    expect([bar.steps, named()]).toEqual([[], true]);
    // The dot and the tooltip still say the state.
    expect($(bar, 'button.collab .dot')!.classList.contains('disconnected')).toBe(true);

    // The bar takes its first step where it would take it without a note.
    await resize(870);
    expect([bar.steps, named()]).toEqual([['compact'], false]);

    // The whole note comes back with the room for it.
    await resize(1100);
    expect(note()).toBe('offline, changes not sent');
    // A note of one part is left out whole.
    await show({ status: 'connected', room: 'Review One', peers: [], note: 'not saved' });
    expect(note()).toBe('not saved');
    await resize(950);
    expect(note()).toBeUndefined();
    expect([bar.steps, named()]).toEqual([[], true]);
  });

  it('is not fitted again when only the room’s tooltip changes, which it does with every change that the person makes', async () => {
    const { bar } = await mount(400);
    const saved: CollabIndicator = { status: 'connected', room: 'Review One', peers: [], detail: 'Everything is saved on the server.' };
    bar.collab = saved;
    await bar.updateComplete;
    await bar.fit();
    // An entry of ⋯ has the keyboard focus, as while a person goes through the menu with the arrow keys.
    $<HTMLButtonElement>(bar, 'button[data-menu="more"]')!.click();
    await bar.updateComplete;
    const entry = $(bar, '.dropdown.more button[data-command="toggle-palette"]')!;
    entry.focus();
    const fit = vi.spyOn(bar, 'fit');
    const show = async (collab: CollabIndicator) => {
      bar.collab = collab;
      await bar.updateComplete;
      // A fit that has started ends before the next change.
      await fit.mock.results.at(-1)?.value;
      return fit.mock.calls.length;
    };

    expect(await show({ ...saved, detail: 'Saving your changes.' })).toBe(0);
    expect($(bar, 'button.collab')!.title).toBe('Room "Review One" — 0 other(s). Saving your changes.');
    // The dot's colour and the room's address change nothing of the bar's width either.
    expect(await show({ ...saved, saveFailed: { since: '2026-12-25T10:00:00.000Z', code: 'ENOSPC' }, address: 'https://la-gram.example/?room=abc' })).toBe(0);
    // The entry is the one that had the focus, and has it still. A fit would have drawn another in its place.
    expect(bar.shadowRoot!.activeElement).toBe(entry);

    // Each change of what the button shows is fitted: a note, another person, another name, and no room.
    expect(await show({ ...saved, note: 'not saved' })).toBe(1);
    expect(await show({ ...saved, note: 'offline', noteMore: 'changes not sent' })).toBe(2);
    expect(await show({ ...saved, peers: [{ name: 'ben', color: '#1a73e8' }] })).toBe(3);
    expect(await show({ ...saved, room: 'Review Two' })).toBe(4);
    expect(await show({ status: 'off', peers: [] })).toBe(5);
  });
});

describe('the room’s menu (key design decision 153)', () => {
  const ADDRESS = 'https://la-gram.example/?room=abcdefghijklmnopqrstuvwxyz&ws=wss%3A%2F%2Frooms.example';
  const inRoom: CollabIndicator = { status: 'connected', room: 'Review One', peers: [{ name: 'ben', color: '#1a73e8' }] };

  /** Opens the room's menu, unless it is open, and returns its entries. */
  async function openMenu(bar: AppToolbar): Promise<HTMLButtonElement[]> {
    if (!$(bar, '.dropdown.room')) $<HTMLButtonElement>(bar, 'button[data-menu="room"]')!.click();
    await bar.updateComplete;
    return [...bar.shadowRoot!.querySelectorAll<HTMLButtonElement>('.dropdown.room button')];
  }

  it('opens under the room’s name, and each entry asks for what it names', async () => {
    const { bar } = await mount(2000);
    bar.collab = { ...inRoom, address: ADDRESS };
    await bar.updateComplete;
    const room = $<HTMLButtonElement>(bar, 'button.collab')!;
    expect(room.textContent!.replace(/\s+/g, ' ').trim()).toBe('Review One B ▾');
    expect(room.getAttribute('aria-expanded')).toBe('false');
    expect($(bar, '.dropdown.room')).toBeNull();
    const seen = commands(bar);

    const entries = await openMenu(bar);
    expect(seen).toEqual([]);
    expect(room.getAttribute('aria-expanded')).toBe('true');
    expect(entries.map((entry) => entry.textContent!.trim())).toEqual(['Room details…', 'Copy address', 'Leave the room']);
    expect(entries[1]!.title).toBe(ADDRESS);
    // A second click on the room's name closes the menu.
    room.click();
    await bar.updateComplete;
    expect($(bar, '.dropdown.room')).toBeNull();
    expect(seen).toEqual([]);

    for (const command of ['room-details', 'copy-room-address', 'leave-room']) {
      const [entry] = (await openMenu(bar)).filter((button) => button.dataset.command === command);
      entry!.click();
      await bar.updateComplete;
      // A choice closes the menu.
      expect($(bar, '.dropdown.room')).toBeNull();
    }
    expect(seen).toEqual([{ command: 'room-details' }, { command: 'copy-room-address' }, { command: 'leave-room' }]);
  });

  it('cannot copy the address of a room that the server has not saved yet, and says why', async () => {
    const { bar } = await mount(2000);
    bar.collab = { ...inRoom, status: 'connecting', peers: [] };
    await bar.updateComplete;
    const copy = (await openMenu(bar)).find((entry) => entry.dataset.command === 'copy-room-address')!;
    expect(copy.disabled).toBe(true);
    expect(copy.title).toBe('The room is being created. Its address can be copied once the server has saved the room.');

    // The entry is offered as soon as the room has its address, in the menu that is open.
    bar.collab = { ...inRoom, peers: [], address: ADDRESS };
    await bar.updateComplete;
    expect(copy.disabled).toBe(false);
    expect(copy.title).toBe(ADDRESS);
  });

  it('has “Delete the room…” after “Leave the room” where the server deletes a room for the people in it (key design decision 191)', async () => {
    const { bar } = await mount(2000);
    bar.collab = { ...inRoom, address: ADDRESS, deletable: true };
    await bar.updateComplete;
    const seen = commands(bar);

    const entries = await openMenu(bar);
    expect(entries.map((entry) => entry.textContent!.trim())).toEqual(['Room details…', 'Copy address', 'Leave the room', 'Delete the room…']);
    const entry = entries[3]!;
    expect(entry.disabled).toBe(false);
    expect(entry.hasAttribute('title')).toBe(false);
    entry.click();
    await bar.updateComplete;
    // The choice closes the menu. la-gram asks before it has the server delete the room.
    expect($(bar, '.dropdown.room')).toBeNull();
    expect(seen).toEqual([{ command: 'delete-room' }]);
  });

  it('greys “Delete the room…” out, and says why, until the server has saved the room and while the window has no connection', async () => {
    const { bar } = await mount(2000);
    bar.collab = { ...inRoom, peers: [], deletable: true };
    await bar.updateComplete;
    const entry = (await openMenu(bar)).find((button) => button.dataset.command === 'delete-room')!;
    expect(entry.disabled).toBe(true);
    expect(entry.title).toBe('The room is being created. It can be deleted once the server has saved the room.');

    bar.collab = { ...inRoom, status: 'disconnected', peers: [], address: ADDRESS, deletable: true };
    await bar.updateComplete;
    expect(entry.disabled).toBe(true);
    expect(entry.title).toBe('This window has no connection to the room at the moment, so it cannot delete the room.');

    // The entry can be chosen as soon as the connection is back, in the menu that is open.
    bar.collab = { ...inRoom, address: ADDRESS, deletable: true };
    await bar.updateComplete;
    expect(entry.disabled).toBe(false);
    expect(entry.hasAttribute('title')).toBe(false);
  });

  it('closes with Esc, which puts the focus back on the room’s name, and with the room', async () => {
    const { bar } = await mount(2000);
    bar.collab = { ...inRoom, address: ADDRESS };
    await bar.updateComplete;
    const [details] = await openMenu(bar);
    details!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    await bar.updateComplete;
    await bar.updateComplete;
    expect($(bar, '.dropdown.room')).toBeNull();
    expect(bar.shadowRoot!.activeElement).toBe($(bar, 'button[data-menu="room"]'));

    // The window leaves the room while the menu is open: Share has no menu, and the next room's is closed.
    await openMenu(bar);
    bar.collab = { status: 'off', peers: [] };
    await bar.updateComplete;
    expect($(bar, '.dropdown.room')).toBeNull();
    expect($(bar, 'button.collab')!.dataset.command).toBe('share');
    bar.collab = { ...inRoom, room: 'Review Two' };
    await bar.updateComplete;
    expect($(bar, 'button.collab')!.getAttribute('aria-expanded')).toBe('false');
    expect($(bar, '.dropdown.room')).toBeNull();
  });

  it('keeps the dot, the initials and the menu when the bar has no room for the room’s name', async () => {
    const { bar } = await mount(300);
    bar.collab = { ...inRoom, address: ADDRESS };
    await bar.updateComplete;
    await bar.fit();
    const room = $<HTMLButtonElement>(bar, 'button.collab')!;
    expect(room.classList.contains('compact')).toBe(true);
    expect(room.getAttribute('aria-label')).toBe('Room "Review One" — 1 other(s)');
    expect(room.querySelector('.dot.connected')).not.toBeNull();
    expect(room.querySelector('.peer')!.textContent!.trim()).toBe('B');
    expect((await openMenu(bar)).map((entry) => entry.dataset.command)).toEqual(['room-details', 'copy-room-address', 'leave-room']);
  });
});

describe('More (⋯) (Req 15.7)', () => {
  it('holds what the bar gave up, in its order: sections that open in place, then the panels ticked as shown', async () => {
    const { bar } = await mount(400);
    bar.explorerOpen = true;
    bar.paletteOpen = false;
    $<HTMLButtonElement>(bar, 'button[data-menu="more"]')!.click();
    await bar.updateComplete;
    const menu = $(bar, '.dropdown.more')!;
    expect(menu.classList.contains('to-left')).toBe(true);
    expect([...menu.querySelectorAll('[data-more]')].map((b) => b.getAttribute('data-more'))).toEqual([
      'metamodels',
      'split',
      'viewpoint',
      'presentation',
    ]);
    const entries = [...menu.children].filter((child) => child.tagName === 'BUTTON');
    expect(entries.map((b) => [b.querySelector('.label')!.textContent, b.querySelector('.check')!.textContent])).toEqual([
      ['Back to Context', '←'],
      ['Forward', '→'],
      ['Model tree', '✓'],
      ['Palette', ''],
      ['RDF panel', ''],
    ]);
    expect(menu.querySelector<HTMLButtonElement>('button[data-command="view-forward"]')!.disabled).toBe(true);
    expect(menu.querySelector('button[data-command="toggle-explorer"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('does what the bar does: a viewpoint, a presentation, a panel', async () => {
    const { bar } = await mount(400);
    const seen = commands(bar);
    const open = async () => {
      $<HTMLButtonElement>(bar, 'button[data-menu="more"]')!.click();
      await bar.updateComplete;
    };
    const section = async (id: string) => {
      $<HTMLButtonElement>(bar, `button[data-more="${id}"]`)!.click();
      await bar.updateComplete;
      return $(bar, `.more-section[data-section="${id}"] .section-items`)!;
    };
    await open();
    const viewpoints = await section('viewpoint');
    expect([...viewpoints.querySelectorAll('button')].map((b) => [b.querySelector('.label')!.textContent, b.getAttribute('aria-checked')])).toEqual([
      ['— none —', 'false'],
      ['Layered', 'false'],
      ['Service Realization', 'true'],
    ]);
    viewpoints.querySelectorAll<HTMLButtonElement>('button')[1].click();
    await bar.updateComplete;
    // The pick closes the menu.
    expect($(bar, '.dropdown.more')).toBeNull();
    await open();
    (await section('presentation')).querySelector<HTMLButtonElement>(`button[data-value="${CTX}Executive"]`)!.click();
    await open();
    $<HTMLButtonElement>(bar, '.dropdown.more button[data-command="toggle-palette"]')!.click();
    expect(seen).toEqual([
      { command: 'set-viewpoint', value: `${VP}Layered` },
      { command: 'set-context', value: `${CTX}Executive` },
      { command: 'toggle-palette' },
    ]);
  });

  it('from the keyboard: → opens a section at its first entry, ← or Esc closes it, Esc closes the menu', async () => {
    const { bar } = await mount(400);
    $<HTMLButtonElement>(bar, 'button[data-menu="more"]')!.click();
    await bar.updateComplete;
    const header = $<HTMLButtonElement>(bar, 'button[data-more="split"]')!;
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
    await bar.updateComplete;
    await bar.updateComplete;
    expect(header.getAttribute('aria-expanded')).toBe('true');
    const first = $(bar, '.more-section[data-section="split"] .section-items button')!;
    expect(bar.shadowRoot!.activeElement).toBe(first);
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    await bar.updateComplete;
    expect($(bar, '.more-section[data-section="split"] .section-items')).toBeNull();
    expect(bar.shadowRoot!.activeElement).toBe($(bar, 'button[data-more="split"]'));
    expect($(bar, '.dropdown.more')).not.toBeNull();
    $(bar, 'button[data-more="split"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    await bar.updateComplete;
    await bar.updateComplete;
    expect($(bar, '.dropdown.more')).toBeNull();
    expect(bar.shadowRoot!.activeElement).toBe($(bar, 'button[data-menu="more"]'));
  });

  it('keeps the keyboard focus when the bar fits again, so that Esc still closes the open menu', async () => {
    const { bar } = await mount(400);
    const more = () => $<HTMLButtonElement>(bar, 'button[data-menu="more"]')!;
    /** Changes what the bar shows, as a collaborator who renames the model does, and waits for the bar to fit again. */
    const fitAgain = async (modelLabel: string) => {
      bar.modelLabel = modelLabel;
      await bar.updateComplete;
      await bar.fit();
    };
    /** Presses Esc where the keyboard focus is: on the page's body when nothing in the bar has it. */
    const pressEscape = async () => {
      const target = bar.shadowRoot!.activeElement ?? document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
      await bar.updateComplete;
      await bar.updateComplete;
    };

    // A click on ⋯ in a browser focuses it; jsdom's click() does not.
    more().focus();
    more().click();
    await bar.updateComplete;
    await fitAgain('Acme online shop, renamed');
    expect($(bar, '.dropdown.more')).not.toBeNull();
    expect(bar.shadowRoot!.activeElement).toBe(more());
    await pressEscape();
    expect($(bar, '.dropdown.more')).toBeNull();

    // The focus was on an entry of the menu: it goes to the menu's button, where Esc closes the menu too.
    more().click();
    await bar.updateComplete;
    $(bar, '.dropdown.more button[data-command="toggle-palette"]')!.focus();
    await fitAgain('Acme online shop');
    expect($(bar, '.dropdown.more')).not.toBeNull();
    expect(bar.shadowRoot!.activeElement).toBe(more());
    await pressEscape();
    expect($(bar, '.dropdown.more')).toBeNull();

    // The menu is closed and ⋯ has the focus: Tab goes on from ⋯ after the bar has fitted again.
    expect(bar.shadowRoot!.activeElement).toBe(more());
    await fitAgain('Acme online shop, renamed again');
    expect(bar.shadowRoot!.activeElement).toBe(more());
  });
});
