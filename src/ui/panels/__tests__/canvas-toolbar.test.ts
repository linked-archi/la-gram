// @vitest-environment jsdom
/**
 * `canvas-toolbar` — the strip above the diagram holding the global tools.
 *
 * Mounted for real, and driven by clicks on its buttons, because the two things
 * worth asserting are both behavioural: that a click forwards the raw event (which
 * diagram-js's drag-driven tools seed themselves from), and that the pressed state
 * follows what `ToolManager` reports rather than what was last clicked.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CanvasToolbar, type ToolbarToolDetail } from '../canvas-toolbar.js';
import { CANVAS_TOOLS, toolFromManagerName } from '../../canvas/canvas-tools.js';
import { ANOTHER_OVERLAY, NEW_OVERLAY } from '../../canvas/annotating.js';
import { FIGURE_CHOICES } from '../../figure-bar.js';

let toolbar: CanvasToolbar;

async function mount(): Promise<CanvasToolbar> {
  toolbar = document.createElement('canvas-toolbar');
  document.body.appendChild(toolbar);
  await toolbar.updateComplete;
  return toolbar;
}

function root(): ShadowRoot {
  const shadow = toolbar.shadowRoot;
  if (!shadow) throw new Error('canvas-toolbar has no shadow root');
  return shadow;
}

/** The tools' buttons — not the switch after them. */
const buttons = (): HTMLButtonElement[] =>
  Array.from(root().querySelectorAll('button[data-tool]')) as HTMLButtonElement[];

const namesSwitch = (): HTMLButtonElement => {
  const found = root().querySelector<HTMLButtonElement>('button[data-switch="relationship-names"]');
  if (!found) throw new Error('no Relationship names switch');
  return found;
};

const button = (tool: string): HTMLButtonElement => {
  const found = buttons().find((b) => b.dataset.tool === tool);
  if (!found) throw new Error(`no toolbar button for "${tool}"`);
  return found;
};

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  toolbar?.remove();
});

describe('CanvasToolbar', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('canvas-toolbar')).toBe(CanvasToolbar);
  });

  it('offers exactly the canvas tools, in order', async () => {
    await mount();
    expect(buttons().map((b) => b.dataset.tool)).toEqual(CANVAS_TOOLS.map((t) => t.tool));
    expect(buttons().map((b) => b.textContent?.trim())).toEqual(
      CANVAS_TOOLS.map((t) => t.glyph),
    );
  });

  it('is reachable without a mouse', async () => {
    // Real `<button>`s inside a `role="toolbar"`, so keyboard operation and the
    // accessible name come for free rather than needing ARIA wiring.
    await mount();
    expect(root().querySelector('[role="toolbar"]')).not.toBeNull();
    for (const info of CANVAS_TOOLS) {
      expect(button(info.tool).getAttribute('aria-label')).toBe(info.title);
      expect(button(info.tool).type).toBe('button');
    }
  });

  it('reports the tool and forwards the raw click', async () => {
    // Forwarding matters: `GlobalConnect.start(event, autoActivate)` and
    // `LassoTool.activateSelection(event, autoActivate)` seed `Dragging` from it.
    await mount();
    const seen: ToolbarToolDetail[] = [];
    toolbar.addEventListener('toolbar-tool', (e) => {
      seen.push((e as CustomEvent<ToolbarToolDetail>).detail);
    });

    button('lasso').click();

    expect(seen).toHaveLength(1);
    expect(seen[0].tool).toBe('lasso');
    expect(seen[0].sourceEvent).toBeInstanceOf(MouseEvent);
    expect(seen[0].sourceEvent.type).toBe('click');
  });

  it('crosses the shadow boundary, so a listener on the host hears it', async () => {
    await mount();
    const seen: string[] = [];
    document.body.addEventListener('toolbar-tool', (e) => {
      seen.push((e as CustomEvent<ToolbarToolDetail>).detail.tool);
    });

    button('hand').click();

    expect(seen).toEqual(['hand']);
  });

  it('presses the button for the armed tool, and only that one', async () => {
    await mount();
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
    ]);

    toolbar.activeTool = 'hand';
    await toolbar.updateComplete;
    expect(button('hand').getAttribute('aria-pressed')).toBe('true');
    expect(button('lasso').getAttribute('aria-pressed')).toBe('false');

    // Not inferred from clicks: the state is whatever it is told, which is what
    // lets a tool diagram-js dropped on its own stop showing as active.
    toolbar.activeTool = undefined;
    await toolbar.updateComplete;
    expect(buttons().every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('the switches are pictures, each named in its tooltip and to a screen reader, with no words on the toolbar', async () => {
    await mount();
    const switches = Array.from(root().querySelectorAll<HTMLButtonElement>('button.switch'));
    expect(switches.map((b) => b.dataset['switch'])).toEqual(['relationship-names', 'notation-only', 'figures']);
    expect(switches.map((b) => b.getAttribute('aria-label'))).toEqual(['Relationship names', 'Notation only', 'Shapes']);
    for (const button of switches) {
      expect(button.title.startsWith(`${button.getAttribute('aria-label')} — `)).toBe(true);
      expect(button.querySelector('svg')).not.toBeNull();
      // Only the Shapes switch's ▸, which says it opens a row.
      expect(button.textContent?.replace(/[▸▾]/g, '').trim()).toBe('');
    }
    // Notation only: a box and a paint drop, struck through while it is on.
    const notation = switches[1]!;
    expect(notation.querySelector('line.struck')).toBeNull();
    toolbar.notationOnly = true;
    await toolbar.updateComplete;
    expect([notation.getAttribute('aria-pressed'), notation.querySelector('line.struck') !== null]).toEqual(['true', true]);
    // The Shapes row open: the switch shows it, pressed and ▾.
    const shapes = switches[2]!;
    expect([shapes.getAttribute('aria-expanded'), shapes.textContent?.trim()]).toEqual(['false', '▸']);
    toolbar.figuresOpen = true;
    await toolbar.updateComplete;
    expect([shapes.getAttribute('aria-expanded'), shapes.textContent?.trim()]).toEqual(['true', '▾']);
  });

  it('has a Relationship names switch after the tools: off by default, asking for the other state, pressed as it is told', async () => {
    await mount();
    expect(namesSwitch().getAttribute('aria-label')).toBe('Relationship names');
    expect(namesSwitch().getAttribute('aria-pressed')).toBe('false');
    const asked: boolean[] = [];
    document.body.addEventListener('relationship-names', (e) => asked.push((e as CustomEvent<{ shown: boolean }>).detail.shown));

    namesSwitch().click();
    expect(asked).toEqual([true]);
    // Not flipped by the click itself: the host decides, and tells it.
    expect(namesSwitch().getAttribute('aria-pressed')).toBe('false');

    toolbar.relationshipNames = true;
    await toolbar.updateComplete;
    expect(namesSwitch().getAttribute('aria-pressed')).toBe('true');
    namesSwitch().click();
    expect(asked).toEqual([true, false]);
  });

  it('has an Annotations switch only while the model has an overlay: on by default, asking for the other state (AL-3)', async () => {
    await mount();
    const annotations = () => root().querySelector<HTMLButtonElement>('button[data-switch="annotations"]');
    // A model nobody annotates: the toolbar as it was.
    expect(annotations()).toBeNull();
    toolbar.hasAnnotations = true;
    await toolbar.updateComplete;
    const switches = Array.from(root().querySelectorAll<HTMLButtonElement>('button.switch'));
    expect(switches.map((b) => b.dataset['switch'])).toEqual(['relationship-names', 'annotations', 'notation-only', 'figures']);
    expect(annotations()!.getAttribute('aria-label')).toBe('Annotations');
    expect(annotations()!.title.startsWith('Annotations — ')).toBe(true);
    expect(annotations()!.querySelector('svg')).not.toBeNull();
    expect(annotations()!.getAttribute('aria-pressed')).toBe('true');

    const asked: boolean[] = [];
    document.body.addEventListener('annotations', (e) => asked.push((e as CustomEvent<{ shown: boolean }>).detail.shown));
    annotations()!.click();
    expect(asked).toEqual([false]);
    // Not flipped by the click itself: the host decides, and tells it.
    expect(annotations()!.getAttribute('aria-pressed')).toBe('true');
    toolbar.annotations = false;
    await toolbar.updateComplete;
    expect(annotations()!.getAttribute('aria-pressed')).toBe('false');
    annotations()!.click();
    expect(asked).toEqual([false, true]);

    // The last overlay deleted: the switch gone.
    toolbar.hasAnnotations = false;
    await toolbar.updateComplete;
    expect(annotations()).toBeNull();
  });

  it('has a menu beside the Annotations switch with a tick for each overlay, only while the model has several (Req 3.51)', async () => {
    await mount();
    const [board, workshop] = ['https://example.org/m/overlay/1', 'https://example.org/m/overlay/2'];
    const toggle = () => root().querySelector<HTMLButtonElement>('button[data-action="overlays-menu"]');
    const annotations = () => root().querySelector<HTMLButtonElement>('button[data-switch="annotations"]')!;
    const items = () => Array.from(root().querySelectorAll<HTMLButtonElement>('.overlays-menu [role="menuitemcheckbox"]'));
    const listed = () => items().map((item) => [item.querySelector('span:last-child')!.textContent, item.getAttribute('aria-checked')]);
    toolbar.hasAnnotations = true;
    toolbar.overlays = [{ iri: board, name: 'Board', shown: true }];
    await toolbar.updateComplete;
    // The switch does all that one overlay needs.
    expect(toggle()).toBeNull();

    toolbar.overlays = [{ iri: board, name: 'Board', shown: true }, { iri: workshop, name: 'Workshop', shown: false }];
    await toolbar.updateComplete;
    expect([toggle()?.getAttribute('aria-expanded'), items().length]).toEqual(['false', 0]);
    expect(annotations().title).toBe('Annotations — 1 of 2 shown. Press to hide them; ▾ shows and hides each');
    toggle()!.click();
    await toolbar.updateComplete;
    expect(toggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(listed()).toEqual([['Board', 'true'], ['Workshop', 'false']]);

    // Each item asks for its other state. The host decides, and the menu stays open to change another one.
    const asked: unknown[] = [];
    document.body.addEventListener('overlay-shown', (event) => asked.push((event as CustomEvent).detail));
    items()[1]!.click();
    items()[0]!.click();
    expect(asked).toEqual([{ overlay: workshop, shown: true }, { overlay: board, shown: false }]);
    toolbar.overlays = [{ iri: board, name: 'Board', shown: false }, { iri: workshop, name: 'Workshop', shown: false }];
    toolbar.annotations = false;
    await toolbar.updateComplete;
    expect(listed()).toEqual([['Board', 'false'], ['Workshop', 'false']]);
    expect(annotations().title).toBe('Annotations — 0 of 2 shown. Press to show them; ▾ shows and hides each');

    // Another menu closes this one.
    root().querySelector<HTMLButtonElement>('button[data-action="arrange-menu"]')!.click();
    await toolbar.updateComplete;
    expect([toolbar.overlaysMenuOpen, items().length]).toEqual([false, 0]);

    // Only one overlay is left while the menu is open. The menu is not open again when there are two.
    toggle()!.click();
    await toolbar.updateComplete;
    const both = toolbar.overlays;
    toolbar.overlays = both.slice(0, 1);
    await toolbar.updateComplete;
    expect(toggle()).toBeNull();
    toolbar.overlays = both;
    await toolbar.updateComplete;
    expect([toggle()?.getAttribute('aria-expanded'), items().length]).toEqual(['false', 0]);
  });

  it('ends the menu of the Annotations switch with Rename or delete…, unless the host has no dialog for it (Req 3.52)', async () => {
    await mount();
    toolbar.hasAnnotations = true;
    toolbar.overlays = ['Board', 'Workshop'].map((name) => ({ iri: `https://example.org/m/overlay/${name}`, name, shown: true }));
    toolbar.overlaysMenuOpen = true;
    await toolbar.updateComplete;
    const last = () => [...root().querySelectorAll<HTMLButtonElement>('.overlays-menu button')].at(-1)!;
    let asked = 0;
    document.body.addEventListener('manage-overlays', () => (asked += 1));
    expect([last().dataset['menu'], last().getAttribute('role')]).toEqual(['manage-overlays', 'menuitem']);
    last().click();
    await toolbar.updateComplete;
    expect([asked, toolbar.overlaysMenuOpen]).toEqual([1, false]);

    toolbar.managesOverlays = false;
    toolbar.overlaysMenuOpen = true;
    await toolbar.updateComplete;
    expect([last().dataset['overlay'], root().querySelector('.overlays-menu hr')]).toEqual(['https://example.org/m/overlay/Workshop', null]);
  });

  it('has Draw in before the Annotations switch, also while the model has no overlay: Diagram, or the overlays, the one chosen tinted (AL-1)', async () => {
    await mount();
    const select = () => root().querySelector<HTMLSelectElement>('select[data-action="draw-in"]')!;
    const options = () => Array.from(select().options).map((o) => [o.value, o.textContent?.trim(), o.selected]);
    // A model nobody annotates: the diagram, and the overlay its first annotation makes.
    expect(select().getAttribute('aria-label')).toBe('Draw in');
    expect((select().closest('label') as HTMLElement).title.startsWith('Draw in — ')).toBe(true);
    expect(options()).toEqual([
      ['', 'Diagram', true],
      [NEW_OVERLAY, 'Annotations', false],
      [ANOTHER_OVERLAY, 'New…', false],
    ]);
    expect(select().classList.contains('annotating')).toBe(false);
    toolbar.hasAnnotations = true;
    await toolbar.updateComplete;
    // Just before the switch it chooses for.
    expect(select().closest('label')!.nextElementSibling?.getAttribute('data-switch')).toBe('annotations');

    const asked: string[] = [];
    document.body.addEventListener('draw-in', (e) => asked.push((e as CustomEvent<{ target: string }>).detail.target));
    select().value = NEW_OVERLAY;
    select().dispatchEvent(new Event('change'));
    expect(asked).toEqual([NEW_OVERLAY]);

    // The host decides, and tells it: the model's overlays, one of them chosen.
    toolbar.drawingTargets = [
      { value: 'https://example.org/m/overlay/1', label: 'Board' },
      { value: 'https://example.org/m/overlay/2', label: 'Workshop' },
    ];
    toolbar.drawingInto = 'https://example.org/m/overlay/2';
    await toolbar.updateComplete;
    expect(options()).toEqual([
      ['', 'Diagram', false],
      ['https://example.org/m/overlay/1', 'Board', false],
      ['https://example.org/m/overlay/2', 'Workshop', true],
      [ANOTHER_OVERLAY, 'New…', false],
    ]);
    expect(select().classList.contains('annotating')).toBe(true);
    // *New…* asks for another overlay. It is no place to draw in, so the one chosen stays chosen (Req 3.52).
    let another = 0;
    document.body.addEventListener('new-overlay', () => (another += 1));
    select().value = ANOTHER_OVERLAY;
    select().dispatchEvent(new Event('change'));
    expect([another, asked, select().value]).toEqual([1, [NEW_OVERLAY], 'https://example.org/m/overlay/2']);
    toolbar.drawingInto = '';
    await toolbar.updateComplete;
    expect([select().value, select().classList.contains('annotating')]).toEqual(['', false]);
  });

  it('shows neither Draw in nor the Annotations switch, and no highlighter in the Shapes row, while the Annotations module is off (Req 3.50)', async () => {
    await mount();
    toolbar.hasAnnotations = true;
    toolbar.figuresOpen = true;
    await toolbar.updateComplete;
    const drawIn = () => root().querySelector('select[data-action="draw-in"]');
    const annotations = () => root().querySelector('button[data-switch="annotations"]');
    const switches = () => Array.from(root().querySelectorAll<HTMLButtonElement>('button.switch')).map((b) => b.dataset['switch']);
    const figures = () => Array.from(root().querySelectorAll<HTMLButtonElement>('.figures button')).map((b) => b.dataset['figure']);
    expect([Boolean(drawIn()), Boolean(annotations())]).toEqual([true, true]);
    expect(figures().slice(0, 5)).toEqual(['group', 'note', 'Highlighter', 'Picture', 'Rectangle']);

    toolbar.annotating = false;
    await toolbar.updateComplete;
    expect([drawIn(), annotations()]).toEqual([null, null]);
    expect(switches()).toEqual(['relationship-names', 'notation-only', 'figures']);
    // Without the highlighter, *Picture…* follows the note, and the shapes follow *Picture…*.
    expect(figures().slice(0, 4)).toEqual(['group', 'note', 'Picture', 'Rectangle']);
    expect(figures()).toHaveLength(FIGURE_CHOICES.length);
    expect(root().querySelectorAll('input.picture-files')).toHaveLength(1);

    toolbar.annotating = true;
    await toolbar.updateComplete;
    expect([Boolean(drawIn()), Boolean(annotations())]).toEqual([true, true]);
    expect(switches()).toEqual(['relationship-names', 'annotations', 'notation-only', 'figures']);
    expect(figures()).toHaveLength(FIGURE_CHOICES.length + 1);
  });

  it('offers Arrange view… as an icon beside the format painter, a button the size of the tools', async () => {
    await mount();
    const arrange = root().querySelector<HTMLButtonElement>('button[data-action="arrange-view"]')!;
    // An icon, no words: the words made it wider than its 26px and ran over the format painter.
    expect(arrange.textContent?.trim()).toBe('');
    expect(arrange.querySelector('svg')).not.toBeNull();
    expect(arrange.classList.contains('switch')).toBe(false);
    expect(arrange.getAttribute('aria-label')).toBe('Arrange view…');
    expect(arrange.previousElementSibling?.getAttribute('data-action')).toBe('format-painter');
    let asked = 0;
    document.body.addEventListener('arrange-view', () => asked++);
    arrange.click();
    expect(asked).toBe(1);
  });

  it('opens the four arrange dialogs from the menu beside Arrange view (Req 22.1)', async () => {
    await mount();
    const toggle = root().querySelector<HTMLButtonElement>('button[data-action="arrange-menu"]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    await toolbar.updateComplete;
    const items = Array.from(root().querySelectorAll<HTMLButtonElement>('.menu button'));
    expect(items.map((b) => b.textContent?.trim())).toEqual(['Arrange view…', 'Arrange relationships…', 'Align to grid…', 'Sizes…']);
    const dialogs: string[] = [];
    let view = 0;
    document.body.addEventListener('arrange-dialog', (e) => dialogs.push((e as CustomEvent<{ dialog: string }>).detail.dialog));
    document.body.addEventListener('arrange-view', () => view++);
    items[3].click();
    await toolbar.updateComplete;
    // Picking closes the menu.
    expect(root().querySelector('.menu')).toBeNull();
    toggle.click();
    await toolbar.updateComplete;
    root().querySelector<HTMLButtonElement>('.menu button[data-menu="arrange-view"]')!.click();
    expect([dialogs, view]).toEqual([['sizes'], 1]);
  });

  it('offers the quick actions, each enabled once enough is selected (Req 22.1)', async () => {
    await mount();
    const quick = (action: string) => root().querySelector<HTMLButtonElement>(`button[data-quick="${action}"]`)!;
    const asked: string[] = [];
    document.body.addEventListener('arrange-quick', (e) => asked.push((e as CustomEvent<{ action: string }>).detail.action));
    // Nothing selected: what acts on the whole view is offered; aligning, distributing and matching are not.
    expect(['align-left', 'distribute-horizontal', 'match-width', 'default-size', 'align-to-grid', 'arrange-relationships'].map((a) => quick(a).disabled)).toEqual([
      true, true, true, false, false, false,
    ]);
    toolbar.arrangeSelected = 2;
    await toolbar.updateComplete;
    expect([quick('align-left').disabled, quick('distribute-vertical').disabled, quick('match-size').disabled]).toEqual([false, true, false]);
    toolbar.arrangeSelected = 3;
    await toolbar.updateComplete;
    quick('distribute-vertical').click();
    quick('align-bottom').click();
    expect(asked).toEqual(['distribute-vertical', 'align-bottom']);
  });

  it('Fit to text: on the whole view or the selected, its tooltip naming what it last was set to change (Req 22.13)', async () => {
    await mount();
    const fit = () => root().querySelector<HTMLButtonElement>('button[data-quick="fit-text"]')!;
    expect(fit().disabled).toBe(false);
    expect(fit().getAttribute('aria-label')).toBe('Fit to text');
    expect(fit().title).toContain('width and height');
    toolbar.fitDimension = 'height';
    await toolbar.updateComplete;
    expect(fit().title).toContain('height only');
    const asked: string[] = [];
    document.body.addEventListener('arrange-quick', (e) => asked.push((e as CustomEvent<{ action: string }>).detail.action));
    fit().click();
    expect(asked).toEqual(['fit-text']);
  });

  it('Fit to text’s ▾: the three ways of the right-click menu, the one the button uses marked; one picked, once (Req 22.13)', async () => {
    await mount();
    const toggle = root().querySelector<HTMLButtonElement>('button[data-action="fit-menu"]')!;
    expect(toggle.disabled).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    // Opening it closes the arrange menu: one menu at a time.
    root().querySelector<HTMLButtonElement>('button[data-action="arrange-menu"]')!.click();
    await toolbar.updateComplete;
    toggle.click();
    await toolbar.updateComplete;
    const menus = root().querySelectorAll('.menu');
    expect([menus.length, menus[0]!.getAttribute('aria-label')]).toEqual([1, 'Fit to text']);
    const items = Array.from(root().querySelectorAll<HTMLButtonElement>('.menu button'));
    expect(items.map((b) => b.textContent?.trim())).toEqual(['Fit to text', 'Fit width to text', 'Fit height to text']);
    expect(items.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);

    const picked: string[] = [];
    document.body.addEventListener('fit-to-text', (e) => picked.push((e as CustomEvent<{ dimension: string }>).detail.dimension));
    items[2]!.click();
    await toolbar.updateComplete;
    expect(picked).toEqual(['height']);
    // Picking closes the menu.
    expect(root().querySelector('.menu')).toBeNull();

    // Esc closes it, too — and only it: not the page's Esc, which would put back the views full screen (Req 24.16).
    toggle.click();
    await toolbar.updateComplete;
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(esc);
    await toolbar.updateComplete;
    expect([toolbar.fitMenuOpen, esc.defaultPrevented]).toEqual([false, true]);
    // No menu open: Esc is the page's.
    const free = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  });

  it('Match size’s ▾: what the match buttons match to, the one they use marked; picked, it resizes nothing (Req 22.15)', async () => {
    await mount();
    const toggle = root().querySelector<HTMLButtonElement>('button[data-action="match-menu"]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Match to');
    // Beside Match size, and enabled with nothing selected: what to match to is picked before selecting.
    expect(toggle.previousElementSibling?.getAttribute('data-quick')).toBe('match-size');
    expect(toggle.disabled).toBe(false);
    toggle.click();
    await toolbar.updateComplete;
    const menus = root().querySelectorAll('.menu');
    expect([menus.length, menus[0]!.getAttribute('aria-label')]).toEqual([1, 'Match to']);
    const items = Array.from(root().querySelectorAll<HTMLButtonElement>('.menu button'));
    expect(items.map((b) => b.textContent?.trim())).toEqual(['To the largest', 'To the smallest', 'To the median']);
    expect(items.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);

    const picked: string[] = [];
    const quick: string[] = [];
    document.body.addEventListener('match-reference', (e) => picked.push((e as CustomEvent<{ reference: string }>).detail.reference));
    document.body.addEventListener('arrange-quick', (e) => quick.push((e as CustomEvent<{ action: string }>).detail.action));
    items[1]!.click();
    await toolbar.updateComplete;
    expect(picked).toEqual(['smallest']);
    expect(quick).toEqual([]);
    expect(root().querySelector('.menu')).toBeNull();

    // The host keeps it: the buttons say so, and the menu marks it.
    toolbar.sizeReference = 'smallest';
    await toolbar.updateComplete;
    expect(root().querySelector('button[data-quick="match-height"]')!.getAttribute('title')).toContain('to the smallest');
    toggle.click();
    await toolbar.updateComplete;
    expect([...root().querySelectorAll('.menu button')].map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    // Opening another closes it: one menu at a time.
    root().querySelector<HTMLButtonElement>('button[data-action="fit-menu"]')!.click();
    await toolbar.updateComplete;
    expect([...root().querySelectorAll('.menu')].map((m) => m.getAttribute('aria-label'))).toEqual(['Fit to text']);
  });

  it('Line shape: disabled until a line is selected, then a menu of the four shapes, each picked once (Req 22.9)', async () => {
    await mount();
    const button = root().querySelector<HTMLButtonElement>('button[data-action="line-shape-menu"]')!;
    expect(button.getAttribute('aria-label')).toBe('Line shape');
    expect(button.disabled).toBe(true);
    toolbar.linesSelected = 1;
    await toolbar.updateComplete;
    expect(button.disabled).toBe(false);

    // Opening it closes the arrange menu.
    root().querySelector<HTMLButtonElement>('button[data-action="arrange-menu"]')!.click();
    await toolbar.updateComplete;
    button.click();
    await toolbar.updateComplete;
    expect(root().querySelector('button[data-action="arrange-menu"]')!.getAttribute('aria-expanded')).toBe('false');
    const items = Array.from(root().querySelectorAll<HTMLButtonElement>('.menu button[data-line-shape]'));
    expect(items.map((b) => b.textContent?.trim())).toEqual(['Straight', 'Right angles', 'Horizontal first', 'Vertical first']);
    expect(items.every((b) => b.querySelector('svg'))).toBe(true);

    const picked: string[] = [];
    document.body.addEventListener('line-shape', (e) => picked.push((e as CustomEvent<{ shape: string }>).detail.shape));
    items[2].click();
    await toolbar.updateComplete;
    expect(picked).toEqual(['horizontal-first']);
    expect(root().querySelector('.menu')).toBeNull();

    // The selection gone, the menu closes.
    button.click();
    await toolbar.updateComplete;
    toolbar.linesSelected = 0;
    await toolbar.updateComplete;
    await toolbar.updateComplete;
    expect(root().querySelector('.menu')).toBeNull();
  });

  it('Order: disabled until an element or a figure is selected, then a menu of the four (DO-3)', async () => {
    await mount();
    const button = root().querySelector<HTMLButtonElement>('button[data-action="order-menu"]')!;
    expect(button.getAttribute('aria-label')).toBe('Order');
    expect(button.disabled).toBe(true);
    toolbar.arrangeSelected = 1;
    await toolbar.updateComplete;
    button.click();
    await toolbar.updateComplete;
    const items = Array.from(root().querySelectorAll<HTMLButtonElement>('.menu button[data-order]'));
    expect(items.map((b) => b.textContent?.trim())).toEqual(['Bring to front', 'Bring forward', 'Send backward', 'Send to back']);
    const asked: string[] = [];
    document.body.addEventListener('drawing-order', (e) => asked.push((e as CustomEvent<{ change: string }>).detail.change));
    items[3].click();
    await toolbar.updateComplete;
    expect(asked).toEqual(['back']);
    expect(root().querySelector('.menu')).toBeNull();
    // Nothing selected any more: closed.
    button.click();
    await toolbar.updateComplete;
    toolbar.arrangeSelected = 0;
    await toolbar.updateComplete;
    expect(root().querySelector('.menu')).toBeNull();
  });

  it('🔍 asks for the search of the diagram (Req 23.2)', async () => {
    await mount();
    const button = root().querySelector<HTMLButtonElement>('button[data-action="search"]')!;
    expect(button.getAttribute('aria-label')).toBe('Search the diagram');
    expect(button.title).toContain('Ctrl+F');
    let asked = 0;
    document.body.addEventListener('canvas-search', () => asked++);
    button.click();
    expect(asked).toBe(1);
  });

  it('says in the match and grid buttons what their dialogs last chose', async () => {
    await mount();
    const title = (action: string) => root().querySelector(`button[data-quick="${action}"]`)!.getAttribute('title');
    expect(title('match-width')).toContain('to the largest');
    expect(title('align-to-grid')).toContain('20 px');
    toolbar.sizeReference = 'median';
    toolbar.grid = { grid: 40, axis: 'y' };
    await toolbar.updateComplete;
    expect(title('match-width')).toContain('to the median');
    expect(title('align-to-grid')).toContain('40 px, down');
  });

  describe('one row while it can (Req 15.15)', () => {
    /** Fit the toolbar as though it kept to one row from fold `fits` on: jsdom lays nothing out. */
    async function foldedTo(fits: number): Promise<void> {
      await mount();
      const bar = root().querySelector<HTMLElement>('.toolbar')!;
      Object.defineProperty(bar, 'clientWidth', { configurable: true, get: () => 600 });
      (toolbar as unknown as { _wraps: () => boolean })._wraps = () => toolbar.folds.length < fits;
      await toolbar.fit();
    }
    const inRow = (selector: string) => root().querySelector(`.toolbar > ${selector}, .toolbar > .arrange > ${selector}`) !== null;
    const openArrange = async () => {
      root().querySelector<HTMLButtonElement>('button[data-action="arrange-menu"]')!.click();
      await toolbar.updateComplete;
      return root().querySelector<HTMLElement>('.menu.arrange-menu')!;
    };

    it('holds every button while it fits', async () => {
      await foldedTo(0);
      expect(toolbar.folds).toEqual([]);
      expect(inRow('button[data-quick="align-left"]')).toBe(true);
      const menu = await openArrange();
      expect([...menu.querySelectorAll('button')].map((b) => b.textContent!.trim())).toEqual([
        'Arrange view…',
        'Arrange relationships…',
        'Align to grid…',
        'Sizes…',
      ]);
    });

    it('folds align and distribute, then the sizes, the grid and relationships, into the ▾ beside Arrange view, each in a section', async () => {
      await foldedTo(2);
      expect(toolbar.folds).toEqual(['align', 'sizes']);
      for (const action of ['align-left', 'distribute-vertical', 'match-width', 'fit-text', 'align-to-grid', 'arrange-relationships']) {
        expect(inRow(`button[data-quick="${action}"]`)).toBe(false);
      }
      // Line shape and Order keep their buttons.
      expect(root().querySelector('button[data-action="line-shape-menu"]')).not.toBeNull();
      const menu = await openArrange();
      expect([...menu.querySelectorAll('.menu-group')].map((g) => g.textContent)).toEqual(['Align', 'Distribute', 'Size', 'Grid and relationships']);
      // Fit to text by its ways, as its own menu has them; Match size followed by what it matches to.
      expect([...menu.querySelectorAll('button[data-fit]')].map((b) => b.getAttribute('data-fit'))).toEqual(['both', 'width', 'height']);
      const matchTo = [...menu.querySelectorAll<HTMLButtonElement>('button[data-match]')];
      expect(matchTo.map((b) => [b.getAttribute('data-match'), b.getAttribute('aria-checked')])).toEqual([
        ['largest', 'true'],
        ['smallest', 'false'],
        ['median', 'false'],
      ]);
      expect(matchTo[0]!.previousElementSibling?.getAttribute('data-quick')).toBe('match-size');
      // Enabled as their buttons: two to align, three to distribute.
      const entry = (action: string) => menu.querySelector<HTMLButtonElement>(`button[data-quick="${action}"]`)!;
      expect([entry('align-left').disabled, entry('distribute-horizontal').disabled, entry('default-size').disabled]).toEqual([true, true, false]);
      toolbar.arrangeSelected = 2;
      await toolbar.updateComplete;
      expect([entry('align-left').disabled, entry('distribute-horizontal').disabled]).toEqual([false, true]);
      const picked: string[] = [];
      toolbar.addEventListener('arrange-quick', (e) => picked.push((e as CustomEvent<{ action: string }>).detail.action));
      entry('align-left').click();
      await toolbar.updateComplete;
      expect(picked).toEqual(['align-left']);
      expect(root().querySelector('.menu.arrange-menu')).toBeNull();
    });

    it('fits once shown, after a fit asked while it was hidden: the run that ended at once is not taken for one under way', async () => {
      await mount();
      // Hidden: no width, so nothing to measure, and the run ends before its first await.
      await toolbar.fit();
      expect(toolbar.folds).toEqual([]);
      // Shown, too narrow for every button: the next fit folds.
      const bar = root().querySelector<HTMLElement>('.toolbar')!;
      Object.defineProperty(bar, 'clientWidth', { configurable: true, get: () => 600 });
      (toolbar as unknown as { _wraps: () => boolean })._wraps = () => toolbar.folds.length < 2;
      await toolbar.fit();
      expect(toolbar.folds).toEqual(['align', 'sizes']);
    });

    it('folds Line shape and Order third, as sections enabled by what is selected', async () => {
      await foldedTo(3);
      expect(toolbar.folds).toEqual(['align', 'sizes', 'lines']);
      expect(root().querySelector('button[data-action="line-shape-menu"]')).toBeNull();
      expect(root().querySelector('button[data-action="order-menu"]')).toBeNull();
      let menu = await openArrange();
      expect([...menu.querySelectorAll('.menu-group')].map((g) => g.textContent).slice(-2)).toEqual(['Line shape', 'Order']);
      expect(menu.querySelector<HTMLButtonElement>('button[data-line-shape="straight"]')!.disabled).toBe(true);
      toolbar.linesSelected = 1;
      await toolbar.updateComplete;
      menu = root().querySelector<HTMLElement>('.menu.arrange-menu')!;
      const shapes: string[] = [];
      toolbar.addEventListener('line-shape', (e) => shapes.push((e as CustomEvent<{ shape: string }>).detail.shape));
      menu.querySelector<HTMLButtonElement>('button[data-line-shape="straight"]')!.click();
      expect(shapes).toEqual(['straight']);
      // Search and the switches stay.
      expect(root().querySelector('button[data-action="search"]')).not.toBeNull();
      expect(root().querySelector('button[data-switch="figures"]')).not.toBeNull();
      expect(root().querySelector('.draw-in')!.classList.contains('narrow')).toBe(false);
    });

    it('narrows Draw in to its pencil last, its list still there with its choices (AL-1)', async () => {
      await foldedTo(4);
      expect(toolbar.folds).toEqual(['align', 'sizes', 'lines', 'draw-in']);
      const label = root().querySelector('.draw-in')!;
      expect(label.classList.contains('narrow')).toBe(true);
      expect([...label.querySelectorAll('option')].map((option) => option.textContent)).toEqual(['Diagram', 'Annotations', 'New…']);
      expect(inRow('.draw-in')).toBe(true);
    });

    it('fits the row again when the Annotations module is switched on or off, and when the model gets its first overlay or loses its last one (Req 3.50)', async () => {
      await mount();
      toolbar.annotating = false;
      await toolbar.updateComplete;
      const bar = root().querySelector<HTMLElement>('.toolbar')!;
      Object.defineProperty(bar, 'clientWidth', { configurable: true, get: () => 600 });
      const wrapsWhile = (wide: () => boolean) => {
        (toolbar as unknown as { _wraps: () => boolean })._wraps = () => wide() && toolbar.folds.length < 1;
      };
      // jsdom lays nothing out, so the test says when the row wraps. The row wraps while the module is on, until one
      // fold is taken.
      wrapsWhile(() => toolbar.annotating);
      await toolbar.fit();
      expect(toolbar.folds).toEqual([]);
      // Below, the test changes `annotating` and `hasAnnotations` and waits for the folds to change. It does not call
      // fit() between a change and the wait, so the toolbar has to measure its row again by itself.
      toolbar.annotating = true;
      await vi.waitFor(() => expect(toolbar.folds).toEqual(['align']));
      toolbar.annotating = false;
      await vi.waitFor(() => expect(toolbar.folds).toEqual([]));

      // The same for the *Annotations* switch, which joins the row when the model gets its first overlay.
      toolbar.annotating = true;
      await vi.waitFor(() => expect(toolbar.folds).toEqual(['align']));
      // From here on the row wraps while the model has an overlay. Call fit() once, so that the toolbar starts with
      // no fold. Without this call, the fold that was taken above would satisfy the assertion that follows
      // `toolbar.hasAnnotations = true`, even if the toolbar did not measure its row again.
      wrapsWhile(() => toolbar.hasAnnotations);
      await toolbar.fit();
      expect(toolbar.folds).toEqual([]);
      toolbar.hasAnnotations = true;
      await vi.waitFor(() => expect(toolbar.folds).toEqual(['align']));
      toolbar.hasAnnotations = false;
      await vi.waitFor(() => expect(toolbar.folds).toEqual([]));
    });
  });
});

describe('toolFromManagerName', () => {
  it('maps every diagram-js tool name back to this app\'s id', () => {
    // The names differ — diagram-js calls the connect tool `global-connect` — so a
    // toolbar that assumed they matched would never highlight it.
    for (const info of CANVAS_TOOLS) {
      expect(toolFromManagerName(info.toolManagerName)).toBe(info.tool);
    }
    expect(CANVAS_TOOLS.find((t) => t.tool === 'connect')?.toolManagerName).toBe('global-connect');
  });

  it('reads "no tool armed" from null, undefined and an unknown name', () => {
    expect(toolFromManagerName(null)).toBeNull();
    expect(toolFromManagerName(undefined)).toBeNull();
    expect(toolFromManagerName('space-tool')).toBeNull();
  });
});
