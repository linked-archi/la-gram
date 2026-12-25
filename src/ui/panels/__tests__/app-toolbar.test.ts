// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { AppToolbar, STEPS, type ToolbarCommandDetail } from '../app-toolbar.js';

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
  ['button.collab', (e) => (e.classList.contains('compact') ? 20 : 60)],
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
