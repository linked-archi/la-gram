// @vitest-environment jsdom
/**
 * The views' dock (WB-DD-14, Req 24): `<la-views>` on its own, its panes plain elements — what `mount-ui` gives it.
 * jsdom lays nothing out: the dock is laid out at 1000 × 600 by its API, as its `ResizeObserver` would in a page.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DockviewApi } from 'dockview';
import { KEPT_MODELS, KEY_STEP, LaViews, SESSION_VIEWS_KEY, VIEWS_KEY } from '../dock/views.js';
import { MemoryStorage } from '../../git/__tests__/memory-storage.js';

/** A serialized grid as nested lists, each group its panes' ids. */
type Node = { type: 'leaf' | 'branch'; data: any };
const shape = (node: Node): unknown => (node.type === 'leaf' ? node.data.views.join(' ') : node.data.map(shape));

/** `<la-views>` in a page whose storage holds what is given, laid out at 1000 × 600. */
async function mount(storage = new MemoryStorage(), recordKey?: string) {
  vi.stubGlobal('localStorage', storage);
  const views = new LaViews();
  if (recordKey) views.recordKey = recordKey;
  document.body.append(views);
  await views.updateComplete;
  const api = (views as unknown as { api: DockviewApi }).api;
  api.layout(1000, 600);
  const root = views.shadowRoot!;
  const element = (name: string) => {
    const el = document.createElement('div');
    el.className = 'la-pane';
    el.textContent = name;
    return el;
  };
  const grid = () => shape(api.toJSON().grid.root as Node);
  const width = (id: string) => api.getPanel(id)!.group.width;
  const height = (id: string) => api.getPanel(id)!.group.height;
  const tab = (id: string) => root.querySelector<HTMLButtonElement>(`.pane-tab[data-pane="${id}"]`);
  const close = (id: string) => tab(id)?.parentElement?.querySelector<HTMLButtonElement>('.pane-close') ?? null;
  const content = (id: string) => root.querySelector<HTMLSlotElement>(`slot[name="${id}"]`)!.parentElement!;
  const tabRows = () => [...root.querySelectorAll<HTMLElement>('.dv-tabs-and-actions-container')];
  const events: string[] = [];
  views.addEventListener('pane-use', (e) => events.push(`use:${(e as CustomEvent<{ id: string }>).detail.id}`));
  views.addEventListener('pane-close', (e) => events.push(`close:${(e as CustomEvent<{ id: string }>).detail.id}`));
  return { views, api, root, storage, element, grid, width, height, tab, close, content, tabRows, events };
}

/** The tasks dockview leaves: its overlays are placed in an animation frame. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('<la-views>', () => {
  it('opens a pane beside, under, or as a tab of the pane it opens from, taking half its room (WB-20, WB-21)', async () => {
    const { views, api, grid, width, height, element, tabRows, content } = await mount();
    const a = element('A');
    views.addPane('a', a, { title: 'A' });
    expect(grid()).toEqual(['a']);
    // Its element stays a child of the dock, slotted where the dock draws it (WB-DD-1).
    expect(a.parentElement).toBe(views);
    expect(a.slot).toBe('a');
    // One pane: no tab row (Req 24.4).
    expect(tabRows().map((r) => r.style.display)).toEqual(['none']);

    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    expect(grid()).toEqual(['a', 'b']);
    expect([width('a'), width('b')]).toEqual([500, 500]);
    expect(api.activePanel?.id).toBe('b');
    expect(tabRows().map((r) => r.style.display)).toEqual(['', '']);

    // Half the room of the pane it opens from; the others keep theirs.
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'beside' });
    expect(grid()).toEqual(['a', 'b', 'c']);
    expect([width('a'), width('b'), width('c')]).toEqual([500, 250, 250]);

    views.addPane('d', element('D'), { title: 'D', from: 'c', side: 'below' });
    expect(grid()).toEqual(['a', 'b', ['c', 'd']]);
    expect([height('c'), height('d')]).toEqual([height('a') / 2, height('a') / 2]);
    expect(api.activePanel?.id).toBe('d');

    views.addPane('e', element('E'), { title: 'E', from: 'a', side: 'tab' });
    expect(grid()).toEqual(['a e', 'b', ['c', 'd']]);
    expect(api.activePanel?.id).toBe('e');
    expect(views.paneIds()).toEqual(['a', 'e', 'b', 'c', 'd']);
    expect(views.sameGroup('a', 'e')).toBe(true);
    expect(views.sameGroup('a', 'b')).toBe(false);
    expect([views.isOpen('a'), views.isOpen('e')]).toEqual([false, true]);
    // A pane whose tab is not open is clipped away, not taken out of the page (WB-DD-14).
    await settled();
    expect(content('a').classList.contains('pane-hidden')).toBe(true);
    expect(content('e').classList.contains('pane-hidden')).toBe(false);
    expect(a.isConnected).toBe(true);
    views.usePane('a');
    expect(content('a').classList.contains('pane-hidden')).toBe(false);
    expect(content('e').classList.contains('pane-hidden')).toBe(true);
  });

  it('puts a pane in use without a word, and says when a tab is pressed or chosen by the keyboard (SV-3, WB-22)', async () => {
    const { views, api, root, element, tab, events } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    views.usePane('a');
    expect(api.activePanel?.id).toBe('a');
    expect(events).toEqual([]);

    // A press on a tab: dockview opens it, and the dock says so.
    tab('b')!.closest('.dv-tab')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
    expect(api.activePanel?.id).toBe('b');
    expect(events).toEqual(['use:b']);

    // Enter or Space on a tab is a click with no press before it.
    tab('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }));
    expect(api.activePanel?.id).toBe('a');
    expect(events).toEqual(['use:b', 'use:a']);

    // A tab not open in its group: dockview opens it a frame after the press, a drag of it having had the chance to start.
    views.addPane('c', element('C'), { title: 'C', from: 'a', side: 'tab' });
    expect(views.isOpen('a')).toBe(false);
    tab('a')!.closest('.dv-tab')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(api.activePanel?.id).toBe('a');
    expect(views.isOpen('a')).toBe(true);
    expect(events).toEqual(['use:b', 'use:a', 'use:a']);

    // The tab's title follows its view's name.
    views.setPane('a', { title: 'Main', view: 'urn:view:main' });
    expect(tab('a')!.textContent!.trim()).toBe('Main');
    expect(root.querySelectorAll('.pane-tab')).toHaveLength(3);
  });

  it('closes a pane only through la-gram: its × asks, Delete on its tab does nothing, the last has no × (WB-20)', async () => {
    const { views, api, element, tab, close, events } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    expect(close('a')).toBeNull();
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    expect(close('a')).not.toBeNull();
    expect(close('b')!.getAttribute('aria-label')).toBe('Close B');

    close('b')!.click();
    expect(events).toEqual(['close:b']);
    // `mount-ui` closes it: the dock does not on its own.
    expect(api.panels).toHaveLength(2);

    // On its button, and on dockview's own tab around it, which would close the pane with no word.
    for (const key of ['Delete', 'Backspace']) {
      for (const target of [tab('b')!, tab('b')!.closest('.dv-tab')!]) {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
      }
    }
    expect(api.panels).toHaveLength(2);
    expect(events).toEqual(['close:b']);

    views.removePane('b');
    expect(api.panels.map((p) => p.id)).toEqual(['a']);
    expect(close('a')).toBeNull();
  });

  it('keeps a model’s panes once split — the last split first, at most ten — and forgets them closed to one (WB-23)', async () => {
    const { views, storage, element } = await mount();
    views.addPane('a', element('A'), { title: 'A', view: 'urn:view:1' });
    // No model yet: nothing kept.
    views.addPane('b', element('B'), { title: 'B', view: 'urn:view:2', from: 'a', side: 'beside' });
    views.flush();
    expect(storage.getItem(VIEWS_KEY)).toBeNull();

    views.model = 'urn:model:1';
    views.keep();
    views.flush();
    expect(views.kept('urn:model:1')).toEqual({
      panes: [
        { id: 'a', view: 'urn:view:1' },
        { id: 'b', view: 'urn:view:2' },
      ],
      inUse: 'b',
      dock: expect.any(Object),
    });

    // The view a pane shows changes: kept.
    views.setPane('a', { title: 'Other', view: 'urn:view:3' });
    views.flush();
    expect(views.kept('urn:model:1')!.panes[0]).toEqual({ id: 'a', view: 'urn:view:3' });

    // Other models split after it: the oldest goes past ten.
    for (let i = 2; i <= KEPT_MODELS + 1; i++) {
      views.model = `urn:model:${i}`;
      views.keep();
      views.flush();
    }
    const record = JSON.parse(storage.getItem(VIEWS_KEY)!) as { models: Array<{ model: string }> };
    expect(record.models.map((m) => m.model)).toEqual(Array.from({ length: KEPT_MODELS }, (_, k) => `urn:model:${KEPT_MODELS + 1 - k}`));
    expect(views.kept('urn:model:1')).toBeUndefined();

    // Closed to one pane: no split to come back to.
    views.removePane('b');
    views.flush();
    expect(views.kept(`urn:model:${KEPT_MODELS + 1}`)).toBeUndefined();

    // Switching models keeps what was due for the last one first.
    views.addPane('c', element('C'), { title: 'C', view: 'urn:view:4', from: 'a', side: 'below' });
    views.model = 'urn:model:x';
    expect(views.kept(`urn:model:${KEPT_MODELS + 1}`)!.panes.map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('puts a kept arrangement back, or, refused, leaves the panes as they were (WB-23)', async () => {
    const storage = new MemoryStorage();
    const first = await mount(storage);
    first.views.model = 'urn:model:1';
    first.views.addPane('a', first.element('A'), { title: 'A', view: 'urn:view:1' });
    first.views.addPane('b', first.element('B'), { title: 'B', view: 'urn:view:2', from: 'a', side: 'beside' });
    first.views.addPane('c', first.element('C'), { title: 'C', view: 'urn:view:3', from: 'b', side: 'below' });
    first.views.usePane('b');
    first.views.flush();
    first.views.dispose();
    document.body.innerHTML = '';

    const { views, api, grid, element, tab } = await mount(storage);
    views.addPane('x', element('X'), { title: 'X' });
    const kept = views.kept('urn:model:1')!;
    expect(kept.inUse).toBe('b');
    expect(views.restore(kept)).toBe(true);
    expect(grid()).toEqual(['a', ['b', 'c']]);
    expect(tab('b')!.textContent!.trim()).toBe('B');
    // The panes' elements are `mount-ui`'s to make and slot.
    const b = element('B');
    views.slotPane('b', b);
    expect(b.slot).toBe('b');
    expect(b.parentElement).toBe(views);

    const broken = { ...kept, dock: { grid: { root: { type: 'leaf', data: { views: ['nowhere'] } } }, panels: {} } };
    expect(views.restore(broken)).toBe(false);
    expect(grid()).toEqual(['a', ['b', 'c']]);
    expect(api.panels).toHaveLength(3);
  });

  it('reads Sync selection from the split’s keys once, removing them; the editing session keeps its own (Req 24.8)', async () => {
    const storage = new MemoryStorage();
    storage.setItem('la-gram:split-sync-selection', 'false');
    storage.setItem('la-gram:split-orientation', 'stacked');
    storage.setItem('la-gram:split-share', '0.3');
    const { views } = await mount(storage);
    expect(views.syncSelection).toBe(false);
    expect(['la-gram:split-sync-selection', 'la-gram:split-orientation', 'la-gram:split-share'].map((k) => storage.getItem(k))).toEqual([
      null,
      null,
      null,
    ]);
    views.syncSelection = true;
    expect(JSON.parse(storage.getItem(VIEWS_KEY)!).syncSelection).toBe(true);

    document.body.innerHTML = '';
    const session = await mount(storage, SESSION_VIEWS_KEY);
    session.views.syncSelection = false;
    expect(JSON.parse(storage.getItem(SESSION_VIEWS_KEY)!).syncSelection).toBe(false);
    expect(JSON.parse(storage.getItem(VIEWS_KEY)!).syncSelection).toBe(true);
  });

  it('takes the keys on its dividers only, and moves a divider by them (Req 24.2, WB-24, WB-DD-17)', async () => {
    const { views, root, element, width } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    await settled();
    const sash = root.querySelector<HTMLElement>('.dv-sash')!;
    expect(sash.getAttribute('tabindex')).toBe('0');
    expect(sash.getAttribute('role')).toBe('separator');
    expect(sash.getAttribute('aria-orientation')).toBe('vertical');
    // Dockview's own groups, tabs and contents take no focus.
    const focusable = [...root.querySelectorAll<HTMLElement>('[tabindex]')].filter((el) => [...el.classList].some((c) => c.startsWith('dv-')));
    expect(focusable.every((el) => el.classList.contains('dv-sash'))).toBe(true);

    // The row's size, which jsdom does not lay out.
    const row = sash.closest<HTMLElement>('.dv-split-view-container')!;
    row.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => ({}) });
    sash.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
    expect(width('a')).toBe(500 + KEY_STEP * 1000);
    sash.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }));
    sash.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }));
    expect(width('a')).toBe(500 - KEY_STEP * 1000);
    // ↑ and ↓ move a divider between panes one above the other only.
    sash.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }));
    expect(width('a')).toBe(500 - KEY_STEP * 1000);
  });
});
