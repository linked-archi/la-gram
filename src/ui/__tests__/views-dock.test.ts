// @vitest-environment jsdom
/**
 * The views' dock (WB-DD-14, Req 24): `<la-views>` on its own, its panes plain elements — what `mount-ui` gives it.
 * jsdom lays nothing out: the dock is laid out at 1000 × 600 by its API, as its `ResizeObserver` would in a page.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DockviewApi } from 'dockview';
import { KEPT_MODELS, KEY_STEP, LaViews, SESSION_VIEWS_KEY, VIEWS_KEY, type FullScreenRequest, type ViewListRequest } from '../dock/views.js';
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
  const pluses = () => [...root.querySelectorAll<HTMLButtonElement>('.dv-left-actions-container .pane-open')];
  const events: string[] = [];
  views.addEventListener('pane-use', (e) => events.push(`use:${(e as CustomEvent<{ id: string }>).detail.id}`));
  views.addEventListener('pane-close', (e) => events.push(`close:${(e as CustomEvent<{ id: string }>).detail.id}`));
  views.addEventListener('view-list', (e) => events.push(`list:${(e as CustomEvent<ViewListRequest>).detail.place}`));
  return { views, api, root, storage, element, grid, width, height, tab, close, content, tabRows, pluses, events };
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
    // One pane: its tab row shown too (Req 24.4, VT-DD-2).
    expect(tabRows().map((r) => r.style.display)).toEqual(['']);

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

  it('opens a new tab right after the tab it is opened from, not last in its place (Req 24.12, VT-DD-5)', async () => {
    const { views, grid, element } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'a', side: 'tab' });
    expect(grid()).toEqual(['a c b']);
    views.addPane('d', element('D'), { title: 'D', from: 'b', side: 'tab' });
    expect(grid()).toEqual(['a c b d']);
    expect(views.panesOf(views.placeOf('a')!)).toEqual(['a', 'c', 'b', 'd']);
    expect(views.openTabOf(views.placeOf('a')!)).toBe('d');
    expect(views.placeCount).toBe(1);
  });

  it('opens a tab behind after the tab it is opened from, its place’s open tab and the pane in use as they were (Req 24.15)', async () => {
    const { views, api, grid, element, events } = await mount();
    const shown: string[] = [];
    views.addEventListener('pane-shown', (e) => shown.push((e as CustomEvent<{ id: string }>).detail.id));
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    shown.length = 0;
    views.addPane('c', element('C'), { title: 'C', from: 'a', side: 'tab', behind: true });
    views.addPane('d', element('D'), { title: 'D', from: 'c', side: 'tab', behind: true });
    expect(grid()).toEqual(['a c d', 'b']);
    // B, beside, stays in use; A stays the open tab of its place; C and D are not shown, so not drawn (VT-DD-12).
    expect(api.activePanel?.id).toBe('b');
    expect(views.openTabOf(views.placeOf('a')!)).toBe('a');
    expect(['a', 'b', 'c', 'd'].map((id) => views.isShown(id))).toEqual([true, true, false, false]);
    expect(shown).toEqual([]);
    expect(events).toEqual([]);
    // `behind` is for a tab: a pane beside is opened as ever, the dock's active pane.
    views.addPane('e', element('E'), { title: 'E', from: 'b', side: 'beside', behind: true });
    expect(api.activePanel?.id).toBe('e');
  });

  it('opens a tab’s own menu on a right-click on it: Close, Close the other tabs, Close the tabs to the right, of its place (Req 24.15, VT-DD-20)', async () => {
    const { views, api, root, element, tab, events } = await mount();
    const menu = () => document.querySelector('la-tab-menu') as (HTMLElement & { updateComplete: Promise<boolean> }) | null;
    const entries = () =>
      [...menu()!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map((b) => [b.textContent!.trim(), b.getAttribute('aria-disabled')]);
    const choose = (name: string) =>
      [...menu()!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent!.trim() === name)!.click();
    const rightClick = async (target: Element) => {
      const e = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, button: 2, clientX: 5, clientY: 5 });
      target.dispatchEvent(e);
      await menu()?.updateComplete;
      return e;
    };
    // One tab: its menu, each entry said not to be chosen now; chosen, nothing.
    views.addPane('a', element('A'), { title: 'A' });
    expect((await rightClick(tab('a')!)).defaultPrevented).toBe(true);
    expect(entries()).toEqual([
      ['Close', 'true'],
      ['Close the other tabs', 'true'],
      ['Close the tabs to the right', 'true'],
    ]);
    expect(menu()!.shadowRoot!.querySelector('[role="menu"]')!.getAttribute('aria-label')).toBe('A');
    choose('Close');
    expect(menu()).not.toBeNull();
    expect(events).toEqual([]);

    // Four tabs, B in use: C's menu, by a right-click on dockview's tab around its button.
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'tab' });
    views.addPane('d', element('D'), { title: 'D', from: 'c', side: 'tab' });
    views.usePane('b');
    await rightClick(tab('c')!.closest('.dv-tab')!);
    // One menu at a time; dockview's own stays empty.
    expect(document.querySelectorAll('la-tab-menu')).toHaveLength(1);
    expect(root.querySelector('.dv-context-menu')).toBeNull();
    expect(entries()).toEqual([
      ['Close', 'false'],
      ['Close the other tabs', 'false'],
      ['Close the tabs to the right', 'false'],
    ]);
    // Its first entry has the focus.
    expect(menu()!.shadowRoot!.activeElement?.textContent?.trim()).toBe('Close');
    // To the right: D, through `mount-ui`; B, in use and open, stays so.
    choose('Close the tabs to the right');
    expect(menu()).toBeNull();
    expect(events).toEqual(['close:d']);
    expect(api.activePanel?.id).toBe('b');
    events.length = 0;
    // The others: C put in use first, B being in use and among them; then A, B and D closed, in their order.
    await rightClick(tab('c')!);
    choose('Close the other tabs');
    expect(events).toEqual(['use:c', 'close:a', 'close:b', 'close:d']);
    expect(api.activePanel?.id).toBe('c');
    events.length = 0;
    // Close: the tab itself, as its × does.
    await rightClick(tab('a')!);
    choose('Close');
    expect(events).toEqual(['close:a']);
    // The last tab of its place has none to its right.
    await rightClick(tab('d')!);
    expect(entries()[2]).toEqual(['Close the tabs to the right', 'true']);
  });

  it('moves along its menu by ↑ ↓ Home End, and closes it by Esc, Tab or a press outside, the focus back on the tab but for the press (VT-DD-20)', async () => {
    const { views, element, tab } = await mount();
    const menu = () => document.querySelector('la-tab-menu') as (HTMLElement & { updateComplete: Promise<boolean> }) | null;
    const focused = () => menu()!.shadowRoot!.activeElement?.textContent?.trim();
    const key = (name: string) =>
      menu()!.shadowRoot!.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }));
    const open = async (id: string) => {
      tab(id)!.focus();
      // The menu key on the focused tab: the event's point is not on it, so the menu opens under the tab.
      tab(id)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true }));
      await menu()!.updateComplete;
    };
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    await open('a');
    expect(focused()).toBe('Close');
    key('ArrowDown');
    expect(focused()).toBe('Close the other tabs');
    key('End');
    expect(focused()).toBe('Close the tabs to the right');
    key('ArrowDown');
    expect(focused()).toBe('Close');
    key('ArrowUp');
    expect(focused()).toBe('Close the tabs to the right');
    key('Home');
    expect(focused()).toBe('Close');
    // Esc: closed, the focus back on the tab.
    key('Escape');
    expect(menu()).toBeNull();
    expect(views.shadowRoot!.activeElement).toBe(tab('a'));
    // Tab, likewise.
    await open('a');
    key('Tab');
    expect(menu()).toBeNull();
    expect(views.shadowRoot!.activeElement).toBe(tab('a'));
    // B's menu: nothing to its right, said so, and still reached by the keys; chosen by Enter's click, nothing.
    await open('b');
    key('End');
    expect(focused()).toBe('Close the tabs to the right');
    expect(menu()!.shadowRoot!.activeElement!.getAttribute('aria-disabled')).toBe('true');
    (menu()!.shadowRoot!.activeElement as HTMLButtonElement).click();
    expect(menu()).not.toBeNull();
    // A press outside: closed, the focus left to the press.
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
    expect(menu()).toBeNull();
  });

  it('ends each place’s tabs in ＋, which asks for the list of views under it and puts no pane in use (Req 24.11, VT-DD-3)', async () => {
    const { views, api, element, pluses, events } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    expect(pluses()).toHaveLength(1);
    const [plus] = pluses();
    expect(plus!.getAttribute('aria-label')).toBe('Open a view');
    expect(plus!.getAttribute('aria-haspopup')).toBe('listbox');
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    expect(pluses()).toHaveLength(2);
    expect(views.placeCount).toBe(2);
    expect(api.activePanel?.id).toBe('b');

    // The first place's ＋: pressed, then clicked — the list asked for that place, the pane in use left as it is.
    const first = pluses().find((button) => button.closest('.dv-groupview')!.contains(views.shadowRoot!.querySelector('[data-pane="a"]')))!;
    const pressed = new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0, cancelable: true });
    first.dispatchEvent(pressed);
    const down = new MouseEvent('mousedown', { bubbles: true, composed: true, button: 0, cancelable: true });
    first.dispatchEvent(down);
    // It keeps the focus where it is: in the list's field, while one is open.
    expect(down.defaultPrevented).toBe(true);
    first.click();
    expect(api.activePanel?.id).toBe('b');
    expect(events).toEqual([`list:${views.placeOf('a')}`]);
  });

  it('closes a tab by a middle-click on it, but not the last, nor from the overflow list (Req 24.4)', async () => {
    const { views, api, tab, events } = await mount();
    const middle = (target: Element, type: 'mousedown' | 'auxclick') => {
      const e = new MouseEvent(type, { bubbles: true, composed: true, button: 1, cancelable: true });
      target.dispatchEvent(e);
      return e;
    };
    views.addPane('a', views.ownerDocument.createElement('div'), { title: 'A' });
    middle(tab('a')!, 'auxclick');
    expect(events).toEqual([]);
    views.addPane('b', views.ownerDocument.createElement('div'), { title: 'B', from: 'a', side: 'tab' });
    // No autoscroll begun by the press.
    expect(middle(tab('a')!, 'mousedown').defaultPrevented).toBe(true);
    middle(tab('a')!, 'auxclick');
    expect(events).toEqual(['close:a']);
    // The secondary button closes nothing.
    tab('b')!.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, composed: true, button: 2 }));
    expect(events).toEqual(['close:a']);
    // Nor does a middle-click on the tab's copy in ∨'s list, which dockview draws with the same renderer.
    const copy = (api.getPanel('b') as unknown as { view: { createTabRenderer(at: string): { element: HTMLElement } } }).view.createTabRenderer(
      'headerOverflow',
    );
    document.body.append(copy.element);
    expect(middle(copy.element, 'mousedown').defaultPrevented).toBe(false);
    middle(copy.element, 'auxclick');
    expect(events).toEqual(['close:a']);
  });

  it('lets Tab reach the open tab of each place and its ×; ← → Home End carry the stop along the row (VT-DD-11)', async () => {
    const { views, tab, close, element } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'beside' });
    const stops = () => ['a', 'b', 'c'].map((id) => [tab(id)!.getAttribute('tabindex'), close(id)!.getAttribute('tabindex')].join(' '));
    expect(stops()).toEqual(['-1 -1', '0 0', '0 0']);
    // ← from B: A focused, the stop on it.
    tab('b')!.focus();
    tab('b')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }));
    expect(views.shadowRoot!.activeElement).toBe(tab('a'));
    expect(stops()).toEqual(['0 0', '-1 -1', '0 0']);
    // Its tab opened: the stop on the open tab again.
    views.usePane('b');
    views.usePane('a');
    expect(stops()).toEqual(['0 0', '-1 -1', '0 0']);
    views.usePane('b');
    expect(stops()).toEqual(['-1 -1', '0 0', '0 0']);
  });

  it('moves the focus and the Tab stop by ← → Home End, and keeps one stop a place as tabs open or are renamed (VT-DD-11)', async () => {
    const { views, root, element, tab, close } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'tab' });
    const stops = () => ['a', 'b', 'c'].map((id) => [tab(id)!.getAttribute('tabindex'), close(id)!.getAttribute('tabindex')].join(' '));
    const key = (id: string, k: string) => tab(id)!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true }));
    expect(stops()).toEqual(['-1 -1', '-1 -1', '0 0']);
    tab('c')!.focus();
    key('c', 'Home');
    expect(root.activeElement).toBe(tab('a'));
    expect(stops()).toEqual(['0 0', '-1 -1', '-1 -1']);
    key('a', 'ArrowRight');
    expect(root.activeElement).toBe(tab('b'));
    expect(stops()).toEqual(['-1 -1', '0 0', '-1 -1']);
    // B renamed: drawn again, it keeps the stop the arrow gave it, and the place has one.
    views.setPane('b', { title: 'B renamed', view: undefined });
    expect(stops()).toEqual(['-1 -1', '0 0', '-1 -1']);
    key('b', 'End');
    expect(root.activeElement).toBe(tab('c'));
    expect(stops()).toEqual(['-1 -1', '-1 -1', '0 0']);
    // Moved to A, then another tab opened: the stop is the open tab's alone.
    key('c', 'Home');
    views.usePane('b');
    expect(stops()).toEqual(['-1 -1', '0 0', '-1 -1']);
  });

  it('gives the stop back to the open tab when the tab that had it closes or goes to a place of its own (VT-DD-11)', async () => {
    const { views, api, element, tab, close } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'tab' });
    views.addPane('d', element('D'), { title: 'D', from: 'c', side: 'tab' });
    const stops = (ids: string[]) => ids.map((id) => [tab(id)!.getAttribute('tabindex'), close(id)!.getAttribute('tabindex')].join(' '));
    const key = (id: string, k: string) => tab(id)!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true }));
    // D open; Home gives A the stop, and A closes: the open tab has it again.
    key('d', 'Home');
    expect(stops(['a', 'b', 'c', 'd'])).toEqual(['0 0', '-1 -1', '-1 -1', '-1 -1']);
    views.removePane('a');
    expect(stops(['b', 'c', 'd'])).toEqual(['-1 -1', '-1 -1', '0 0']);
    // Home gives B the stop, and B is dragged to a place of its own: each place has one, D's and B's.
    key('d', 'Home');
    const b = api.getPanel('b')!;
    b.api.moveTo({ group: b.group, position: 'right' });
    await settled();
    expect(views.placeCount).toBe(2);
    expect(stops(['c', 'd'])).toEqual(['-1 -1', '0 0']);
    expect(stops(['b'])).toEqual(['0 0']);
  });

  it('leaves Alt+← and Alt+→ to the page from a focused tab: Back and Forward (Req 11.11)', async () => {
    const { views, root, element, tab } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    tab('b')!.focus();
    let heard = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey) heard++;
    };
    window.addEventListener('keydown', onKey);
    try {
      const alt = new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, composed: true, cancelable: true });
      tab('b')!.dispatchEvent(alt);
      expect(alt.defaultPrevented).toBe(false);
      expect(heard).toBe(1);
      expect(root.activeElement).toBe(tab('b'));
    } finally {
      window.removeEventListener('keydown', onKey);
    }
  });

  it('says when the number of places changes, by a drag too, the pane in use as it was (Req 24.1)', async () => {
    const { views, api, element } = await mount();
    const counts: number[] = [];
    views.addEventListener('places-change', (e) => counts.push((e as CustomEvent<{ count: number }>).detail.count));
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    await settled();
    expect(counts).toEqual([1]);
    // B, in use, dropped on its place's right edge: a place more, and B still in use, which dockview says nothing of.
    const b = api.getPanel('b')!;
    b.api.moveTo({ group: b.group, position: 'right' });
    await settled();
    expect(views.placeCount).toBe(2);
    expect(api.activePanel?.id).toBe('b');
    expect(counts).toEqual([1, 2]);
    // Dropped among A's tabs again: one place.
    b.api.moveTo({ group: api.getPanel('a')!.group, position: 'center' });
    await settled();
    expect(views.placeCount).toBe(1);
    expect(counts).toEqual([1, 2, 1]);
  });

  it('closes a tab without putting its place in use: la-gram chooses the pane in use (VT-DD-6)', async () => {
    const { views, api, element, events } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'beside' });
    expect(api.activePanel?.id).toBe('c');
    // B, open in the other place, closed: A opens there, and C stays in use.
    views.removePane('b');
    expect(views.isOpen('a')).toBe(true);
    expect(api.activePanel?.id).toBe('c');
    expect(api.activeGroup?.id).toBe(views.placeOf('c'));
    // A place's last tab closed: the place goes, and C stays in use.
    views.removePane('a');
    expect(views.placeCount).toBe(1);
    expect(api.activePanel?.id).toBe('c');
    expect(events).toEqual([]);
  });

  it('says when a pane’s tab opens — put in use, pressed, its place’s open tab closed — and which panes are shown (VT-DD-12)', async () => {
    const { views, element, tab } = await mount();
    const shown: string[] = [];
    views.addEventListener('pane-shown', (e) => shown.push((e as CustomEvent<{ id: string }>).detail.id));
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'beside' });
    expect(['a', 'b', 'c', 'gone'].map((id) => views.isShown(id))).toEqual([false, true, true, false]);
    shown.length = 0;

    // Put in use by la-gram, quietly: said all the same, the pane being due its changes.
    views.usePane('a');
    expect(shown).toEqual(['a']);
    expect(['a', 'b'].map((id) => views.isShown(id))).toEqual([true, false]);
    // Pressed.
    tab('b')!.closest('.dv-tab')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(shown).toEqual(['a', 'b']);
    // Its place's open tab closed: the tab that opens there, not put in use.
    views.usePane('c');
    views.removePane('b');
    expect(shown).toEqual(['a', 'b', 'a']);
    expect(views.isShown('a')).toBe(true);
    // Shown already: nothing said.
    views.usePane('a');
    views.usePane('c');
    expect(shown).toEqual(['a', 'b', 'a']);
  });

  it('puts every tab in one place, in order after the pane in use’s, closing none (Req 24.1, VT-DD-7)', async () => {
    const { views, api, grid, element, events } = await mount();
    views.addPane('a', element('A'), { title: 'A' });
    views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
    views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'below' });
    views.addPane('d', element('D'), { title: 'D', from: 'a', side: 'tab' });
    views.usePane('b');
    expect(views.placeCount).toBe(3);
    views.join('b');
    expect(views.placeCount).toBe(1);
    expect(grid()).toEqual(['b a d c']);
    expect(api.activePanel?.id).toBe('b');
    expect(views.isOpen('b')).toBe(true);
    expect(events).toEqual([]);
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
    expect(sash.getAttribute('aria-label')).toBe('Divider between the places');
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

  describe('full screen (Req 24.16, VT-DD-23)', () => {
    /** A double-click, as the browser sends it. */
    const dblclick = (target: Element) => target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    /** What the dock asks of `mount-ui`: full screen on a place, by its id, or ended (`undefined`). */
    const asked = (views: LaViews) => {
      const said: Array<string | undefined> = [];
      views.addEventListener('full-screen', (e) => said.push((e as CustomEvent<FullScreenRequest>).detail.place));
      return said;
    };

    it('is asked for on a place by a double-click on a view’s tab or on its row’s empty part, or by ⤢ — not by ×, ＋, the row’s buttons or a divider', async () => {
      const { views, api, root, element, tab, close, pluses } = await mount();
      const said = asked(views);
      views.addPane('a', element('A'), { title: 'A' });
      views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'tab' });
      views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'beside' });
      await settled();
      const [left, right] = [views.placeOf('a')!, views.placeOf('c')!];
      const row = (id: string) => tab(id)!.closest('.dv-groupview')!;
      const full = (id: string) => row(id).querySelector<HTMLButtonElement>('.pane-full[data-action="full-screen"]')!;
      // A view's tab, open or not; the empty part of a row.
      dblclick(tab('a')!);
      dblclick(row('c').querySelector('.dv-void-container')!);
      // ⤢ at the row's right end, after the empty part. Pressed, it puts no pane in use: its click asks.
      expect(full('c').parentElement!.parentElement!.classList.contains('dv-right-actions-container')).toBe(true);
      expect([full('a').textContent!.trim(), full('a').getAttribute('aria-label'), full('a').title, full('a').getAttribute('aria-pressed')]).toEqual([
        '⤢',
        'Full screen',
        'Full screen: this place over the workspace',
        'false',
      ]);
      full('b').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, button: 0 }));
      expect(api.activePanel?.id).toBe('c');
      full('b').click();
      expect(said).toEqual([left, right, left]);
      // ×, ＋ and ⤢ double-clicked: their two clicks did their own. A divider double-clicked shares the room.
      dblclick(close('a')!);
      dblclick(pluses()[0]!);
      dblclick(full('a'));
      dblclick(root.querySelector('.dv-sash')!);
      expect(said).toEqual([left, right, left]);
      expect(views.fullScreen).toBe(false);
    });

    it('shows a place alone, its open tab in use; ⊞ All places shows every place again; a double-click shows one alone, then ends it', async () => {
      const { views, api, element, tab, events } = await mount();
      const said = asked(views);
      views.addPane('a', element('A'), { title: 'A' });
      views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
      views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'below' });
      await settled();
      const row = (id: string) => tab(id)!.closest('.dv-groupview')!;
      const buttons = (id: string) => [...row(id).querySelectorAll<HTMLButtonElement>('.pane-full')].map((b) => b.textContent!.trim());
      const shown = () => ['a', 'b', 'c'].map((id) => views.isShown(id));

      // Not full screen: no place alone.
      views.showAlone(views.placeOf('a'));
      expect([views.alone, shown()]).toEqual([undefined, [true, true, true]]);

      // As `mount-ui` does once the workbench has the views maximized: A's place alone, A put in use, as a press does.
      views.fullScreen = true;
      views.showAlone(views.placeOf('a'));
      expect([views.alone, shown(), api.activePanel?.id]).toEqual([views.placeOf('a'), [true, false, false], 'a']);
      expect(events).toEqual(['use:a']);
      expect(buttons('a')).toEqual(['⊞ All places', '⤡']);
      const restore = row('a').querySelector<HTMLButtonElement>('[data-action="full-screen"]')!;
      expect([restore.getAttribute('aria-label'), restore.title, restore.getAttribute('aria-pressed')]).toEqual(['Leave full screen', 'Leave full screen (Esc)', 'true']);
      expect(row('a').querySelector('[data-action="all"]')!.getAttribute('aria-label')).toBe('All places');

      // ⊞ All places: every place, still full screen, each row with ⤡ alone.
      row('a').querySelector<HTMLButtonElement>('[data-action="all"]')!.click();
      expect([views.fullScreen, views.alone, shown()]).toEqual([true, undefined, [true, true, true]]);
      expect(['a', 'b', 'c'].map(buttons)).toEqual([['⤡'], ['⤡'], ['⤡']]);

      // A double-click on C's tab: its place alone, C in use — asking `mount-ui` nothing.
      dblclick(tab('c')!);
      expect([views.alone, shown(), api.activePanel?.id]).toEqual([views.placeOf('c'), [false, false, true], 'c']);
      expect(said).toEqual([]);
      // On the place alone, a double-click ends full screen, as its ⤡ does: `mount-ui` restores the views.
      dblclick(tab('c')!);
      row('c').querySelector<HTMLButtonElement>('[data-action="full-screen"]')!.click();
      expect(said).toEqual([undefined, undefined]);

      // Ended: every place shown, each row's ⤢ back.
      views.fullScreen = false;
      expect([views.alone, shown()]).toEqual([undefined, [true, true, true]]);
      expect(['a', 'b', 'c'].map(buttons)).toEqual([['⤢'], ['⤢'], ['⤢']]);
    });

    it('keeps the place alone the pane in use’s, and alone as another place goes; a place more shows every place', async () => {
      const { views, element, tab } = await mount();
      const said = asked(views);
      views.addPane('a', element('A'), { title: 'A' });
      views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
      views.addPane('c', element('C'), { title: 'C', from: 'b', side: 'beside' });
      await settled();
      views.fullScreen = true;
      views.showAlone(views.placeOf('a'));
      // B, in another place, put in use — a view named, open there: its place shown alone instead.
      views.usePane('b');
      expect([views.alone, ['a', 'b', 'c'].map((id) => views.isShown(id))]).toEqual([views.placeOf('b'), [false, true, false]]);
      // Another place's last tab closed — its view deleted: B's place still alone, which dockview would not keep.
      views.removePane('c');
      expect([views.alone, views.isShown('a'), views.isShown('b')]).toEqual([views.placeOf('b'), false, true]);
      // A place more — a view opened beside: every place shown, the new one in use.
      views.addPane('d', element('D'), { title: 'D', from: 'b', side: 'beside' });
      expect([views.alone, ['a', 'b', 'd'].map((id) => views.isShown(id))]).toEqual([undefined, [true, true, true]]);
      // The place alone gone with its last tab: every place shown.
      views.showAlone(views.placeOf('d'));
      views.removePane('d');
      expect([views.alone, views.isShown('a'), views.isShown('b')]).toEqual([undefined, true, true]);
      // One place: none alone, nothing else to hide, and a double-click on its tabs ends full screen.
      views.join('b');
      views.showAlone(views.placeOf('b'));
      expect(views.alone).toBeUndefined();
      dblclick(tab('b')!);
      expect(said).toEqual([undefined]);
    });

    it('shows every place again as it was, sharing the dock as before, though the dock grew and shrank while one was alone', async () => {
      const { views, api, element, width } = await mount();
      views.addPane('a', element('A'), { title: 'A' });
      views.addPane('b', element('B'), { title: 'B', from: 'a', side: 'beside' });
      // Three tenths of the row and seven: not shared equally, as every place shown again by itself would be.
      api.getPanel('a')!.group.api.setSize({ width: 300 });
      expect([width('a'), width('b')]).toEqual([300, 700]);
      views.fullScreen = true;
      views.showAlone(views.placeOf('a'));
      // Laid over the workspace, the dock grows, which dockview hears of in the next frame: the place alone takes it all.
      api.layout(1600, 900);
      expect(width('a')).toBe(1600);
      // *⊞ All places*: three tenths and seven of the dock as it is now.
      views.showAlone();
      expect([width('a'), width('b')]).toEqual([480, 1120]);
      // B alone, the window narrowed meanwhile, then full screen ended and the dock as it was: each place as it was.
      views.showAlone(views.placeOf('b'));
      api.layout(1400, 900);
      views.fullScreen = false;
      api.layout(1000, 600);
      expect([width('a'), width('b')]).toEqual([300, 700]);
      // Alone again, the window resized; the pane in use moved to the other place, which is shown alone instead: put
      // back, each place as it was.
      views.fullScreen = true;
      views.showAlone(views.placeOf('a'));
      api.layout(1600, 900);
      views.usePane('b');
      expect(views.alone).toBe(views.placeOf('b'));
      views.fullScreen = false;
      api.layout(1000, 600);
      expect([width('a'), width('b')]).toEqual([300, 700]);
    });

    it('keeps the panes as ever, but nothing while a place is alone: a change due is kept as it is shown alone, what changed once every place is shown again (WB-5)', async () => {
      // A key of its own: a dock of an earlier test, not disposed, writes its record where the storage is now.
      const key = 'la-gram:views-full-screen';
      const { views, storage, element } = await mount(new MemoryStorage(), key);
      type Kept = { model: string; dock: { grid: { maximizedNode?: unknown }; panels: Record<string, unknown> } };
      const written = () => (JSON.parse(storage.getItem(key)!) as { models: Kept[] }).models.find((m) => m.model === 'urn:model:1')!.dock;
      const kept = () => Object.keys(written().panels).sort();
      const delay = () => new Promise((resolve) => setTimeout(resolve, 400));
      views.model = 'urn:model:1';
      views.addPane('a', element('A'), { title: 'A', view: 'urn:view:1' });
      views.fullScreen = true;
      // Full screen, every place shown: a place more is kept as ever, once the delay has gone by.
      views.addPane('b', element('B'), { title: 'B', view: 'urn:view:2', from: 'a', side: 'beside' });
      expect(storage.getItem(key)).toBeNull();
      await delay();
      expect(kept()).toEqual(['a', 'b']);
      // A tab more, due: kept as its place is shown alone. A tab more then: nothing kept, the delay gone by.
      views.addPane('c', element('C'), { title: 'C', view: 'urn:view:3', from: 'a', side: 'tab' });
      views.showAlone(views.placeOf('a'));
      expect(kept()).toEqual(['a', 'b', 'c']);
      views.addPane('d', element('D'), { title: 'D', view: 'urn:view:4', from: 'c', side: 'tab' });
      await delay();
      views.flush();
      expect(kept()).toEqual(['a', 'b', 'c']);
      // *⊞ All places*: what changed is kept, every place shown.
      views.showAlone();
      views.flush();
      expect(kept()).toEqual(['a', 'b', 'c', 'd']);
      expect(written().grid.maximizedNode).toBeUndefined();
      // Alone again, a tab closed; full screen ended: kept.
      views.showAlone(views.placeOf('a'));
      views.removePane('d');
      views.flush();
      expect(kept()).toEqual(['a', 'b', 'c', 'd']);
      views.fullScreen = false;
      views.flush();
      expect(kept()).toEqual(['a', 'b', 'c']);
      expect(written().grid.maximizedNode).toBeUndefined();
    });
  });
});
