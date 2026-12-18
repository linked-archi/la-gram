// @vitest-environment jsdom
/**
 * The list of views under a place's ＋ (Req 24.11, VT-DD-3): `<la-view-list>` on its own, opened under a button as the
 * views' dock opens it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../view-list.js';
import type { LaViewList, ViewListChoice } from '../view-list.js';

const VIEWS = [
  { iri: 'urn:v:main', label: 'Main', type: 'Diagram' },
  { iri: 'urn:v:apps', label: 'Applications', type: 'Diagram' },
  { iri: 'urn:v:who', label: 'Who is who', type: 'Catalog' },
  { iri: 'urn:v:map', label: 'Apps by process', type: 'Matrix' },
  { iri: 'urn:v:untitled', label: '', type: 'Diagram' },
];

/** The list, open under a ＋ of its own, the views in a tab here marked; and what it chose, and whether it closed. */
async function open(here: string[] = ['urn:v:main']) {
  const anchor = document.createElement('button');
  anchor.setAttribute('aria-expanded', 'false');
  document.body.append(anchor);
  const list = document.createElement('la-view-list') as LaViewList;
  list.views = VIEWS;
  list.here = new Set(here);
  const chosen: ViewListChoice[] = [];
  let closed = 0;
  list.addEventListener('view-list-choose', (e) => chosen.push((e as CustomEvent<ViewListChoice>).detail));
  list.addEventListener('view-list-closed', () => closed++);
  list.open(anchor);
  await list.updateComplete;
  await list.updateComplete;
  const root = list.shadowRoot!;
  const field = root.querySelector('input')!;
  const rows = () =>
    [...root.querySelectorAll<HTMLElement>('.group, .option')].map((row) =>
      row.classList.contains('group') ? `# ${row.textContent!.trim()}` : `${row.querySelector('.name')!.textContent!.trim()}${row.querySelector('.here') ? ' ●' : ''}`,
    );
  const active = () => root.querySelector('.option.active .name')?.textContent?.trim();
  const key = async (k: string, shiftKey = false) => {
    const e = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, composed: true, cancelable: true });
    field.dispatchEvent(e);
    await list.updateComplete;
    return e;
  };
  const type = async (text: string) => {
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await list.updateComplete;
  };
  return { list, anchor, root, field, rows, active, key, type, chosen, closed: () => closed };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<la-view-list>', () => {
  it('lists the views by kind and name, those with a tab here marked, then the New … entries (Req 24.11)', async () => {
    const { list, anchor, root, field, rows } = await open();
    expect(list.parentElement).toBe(document.body);
    expect(anchor.getAttribute('aria-expanded')).toBe('true');
    expect(root.activeElement).toBe(field);
    expect(rows()).toEqual([
      '# Diagrams',
      'Applications',
      'Main ●',
      'Untitled view',
      '# Catalogs',
      'Who is who',
      '# Matrices',
      'Apps by process',
      'New diagram…',
      'New catalog…',
      'New matrix…',
    ]);
    expect(root.querySelector('[data-view="urn:v:main"]')!.getAttribute('aria-label')).toBe('Main, has a tab here');
  });

  it('narrows the list as one types, the New … entries staying', async () => {
    const { rows, type, root } = await open();
    await type('app');
    expect(rows()).toEqual(['# Diagrams', 'Applications', '# Matrices', 'Apps by process', 'New diagram…', 'New catalog…', 'New matrix…']);
    expect(root.querySelector('.hint')!.textContent).toBe('');
    await type('nothing like it');
    expect(rows()).toEqual(['New diagram…', 'New catalog…', 'New matrix…']);
    // Said by a status outside the list, whose rows are options only.
    expect(root.querySelector('.hint')!.textContent).toBe('No view by that name.');
    expect(root.querySelector('.hint')!.getAttribute('role')).toBe('status');
    expect(root.querySelector('[role="listbox"] .hint')).toBeNull();
    expect([...root.querySelectorAll('[role="listbox"] hr')].map((hr) => hr.getAttribute('role'))).toEqual(['none']);
  });

  it('names each row to assistive technology with its kind, as its tab does, and whether it has a tab here', async () => {
    const list = document.createElement('la-view-list') as LaViewList;
    list.views = [
      { iri: 'urn:v:inventory', label: 'Inventory', type: 'Diagram' },
      { iri: 'urn:v:inventory-list', label: 'Inventory', type: 'Catalog' },
      { iri: 'urn:v:inventory-map', label: 'Inventory', type: 'Matrix' },
    ];
    list.here = new Set(['urn:v:inventory-list']);
    list.open(document.body.appendChild(document.createElement('button')));
    await list.updateComplete;
    const names = [...list.shadowRoot!.querySelectorAll('[role="option"][data-view]')].map((row) => row.getAttribute('aria-label'));
    expect(names).toEqual(['Inventory', 'Inventory (catalog), has a tab here', 'Inventory (matrix)']);
  });

  it('leaves the keys to an input method while it composes a name: its Enter commits the name, choosing nothing', async () => {
    const { list, key, type, field, chosen } = await open();
    await type('ざいこ');
    const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, composed: true, cancelable: true });
    field.dispatchEvent(composing);
    expect(composing.defaultPrevented).toBe(false);
    // Safari's: the composition ended, its Enter still with the input method's key code.
    const safari = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(safari, 'keyCode', { value: 229 });
    field.dispatchEvent(safari);
    await list.updateComplete;
    expect(chosen).toEqual([]);
    expect(list.isConnected).toBe(true);
    // Then Enter chooses as ever.
    await key('Enter');
    expect(chosen).toHaveLength(1);
  });

  it('keeps the keys an input method composes from the page too: its Esc cancels the name, and closes nothing', async () => {
    const { list, field, closed } = await open();
    const reached: string[] = [];
    const onPage = (e: KeyboardEvent): void => void reached.push(e.key);
    document.addEventListener('keydown', onPage);
    try {
      const composing = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, composed: true, cancelable: true });
      field.dispatchEvent(composing);
      await list.updateComplete;
      expect(composing.defaultPrevented).toBe(false);
      expect(reached).toEqual([]);
      expect(list.isConnected).toBe(true);
      expect(closed()).toBe(0);
      // Safari's: the composition ended, its Esc still with the input method's key code.
      const safari = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
      Object.defineProperty(safari, 'keyCode', { value: 229 });
      field.dispatchEvent(safari);
      expect(reached).toEqual([]);
      expect(closed()).toBe(0);
      // A key the list leaves to the page, no name being composed, still reaches it.
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, composed: true, cancelable: true }));
      expect(reached).toEqual(['s']);
    } finally {
      document.removeEventListener('keydown', onPage);
    }
  });

  it('moves along the list with ↑ ↓ and chooses with Enter: a view, or a kind of view to make', async () => {
    const first = await open();
    expect(first.active()).toBe('Applications');
    await first.key('ArrowDown');
    expect(first.active()).toBe('Main');
    await first.key('ArrowUp');
    await first.key('ArrowUp');
    // Round to the last.
    expect(first.active()).toBe('New matrix…');
    const enter = await first.key('Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(first.chosen).toEqual([{ kind: 'Matrix' }]);
    expect(first.list.isConnected).toBe(false);
    expect(first.anchor.getAttribute('aria-expanded')).toBe('false');
    // Closed, the focus back on ＋.
    expect(document.activeElement).toBe(first.anchor);

    document.body.innerHTML = '';
    const second = await open();
    await second.type('who');
    await second.key('Enter');
    expect(second.chosen).toEqual([{ viewIri: 'urn:v:who' }]);
  });

  it('chooses a row by a click, the focus kept in its field until then', async () => {
    const { root, chosen, list } = await open();
    const row = root.querySelector<HTMLElement>('[data-make="Catalog"]')!;
    const down = new MouseEvent('mousedown', { bubbles: true, composed: true, cancelable: true });
    row.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    row.click();
    expect(chosen).toEqual([{ kind: 'Catalog' }]);
    expect(list.isConnected).toBe(false);
  });

  it('closes on Esc and on Tab, the focus back on ＋; on a press outside, the focus left where it went', async () => {
    const esc = await open();
    const e = await esc.key('Escape');
    // Only the list closes: not what the page does on Esc.
    expect(e.defaultPrevented).toBe(true);
    expect(esc.list.isConnected).toBe(false);
    expect(esc.closed()).toBe(1);
    expect(document.activeElement).toBe(esc.anchor);
    expect(esc.chosen).toEqual([]);

    document.body.innerHTML = '';
    const tab = await open();
    await tab.key('Tab', true);
    expect(tab.list.isConnected).toBe(false);
    expect(document.activeElement).toBe(tab.anchor);

    document.body.innerHTML = '';
    const outside = await open();
    const elsewhere = document.createElement('div');
    document.body.append(elsewhere);
    elsewhere.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
    expect(outside.list.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(outside.anchor);
    expect(outside.anchor.getAttribute('aria-expanded')).toBe('false');

    // A press on its own ＋ leaves it to ＋'s click, which toggles it (`mount-ui`).
    document.body.innerHTML = '';
    const own = await open();
    own.anchor.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
    expect(own.list.isConnected).toBe(true);
    own.list.close();
    expect(own.list.isConnected).toBe(false);
  });
});
