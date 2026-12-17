// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventBus, ModelEventType } from '../event-bus.js';
import { AppShell } from '../app-shell.js';
import type { WorkbenchChange } from '../workbench.js';

describe('AppShell', () => {
  it('exports the AppShell class', () => {
    expect(AppShell).toBeDefined();
    expect(typeof AppShell).toBe('function');
  });

  it('has static styles defined', () => {
    expect((AppShell as any).styles).toBeDefined();
  });

  it('extends LitElement (has render method on prototype)', () => {
    expect(typeof AppShell.prototype.render).toBe('function');
  });

  it('has connectedCallback and disconnectedCallback', () => {
    expect(typeof AppShell.prototype.connectedCallback).toBe('function');
    expect(typeof AppShell.prototype.disconnectedCallback).toBe('function');
  });

  describe('layout', () => {
    async function mount(props: Partial<AppShell> = {}) {
      const shell = document.createElement('app-shell') as AppShell;
      Object.assign(shell, props);
      document.body.append(shell);
      await shell.updateComplete;
      const root = shell.shadowRoot!;
      const grid = () => root.querySelector<HTMLElement>('.shell')!;
      return { shell, root, grid };
    }

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('has the model tree on the left, the palette and RDF on the right, five tabs under the canvas', async () => {
      const { root } = await mount();
      expect([...root.querySelectorAll('slot')].map((s) => s.getAttribute('name'))).toEqual([
        'toolbar',
        'explorer',
        'guide',
        'canvas',
        'properties',
        'validation',
        'sparql',
        'graph',
        'history',
        'palette',
        'rdf',
      ]);
      expect([...root.querySelectorAll('.tab')].map((t) => t.textContent!.trim())).toEqual([
        'Properties',
        'Validation',
        'SPARQL Query',
        'Graph',
        'History',
      ]);
      // Resize handles: the tree's right edge, the guide's and the bottom panel's top edges, the right panels' left edges.
      expect([...root.querySelectorAll('.resizer')].map((r) => `${r.getAttribute('data-panel')} ${r.className}`)).toEqual([
        'explorer resizer vertical at-right',
        'guide resizer horizontal',
        'bottom resizer horizontal',
        'palette resizer vertical',
        'rdf resizer vertical',
      ]);
    });

    it('shows the model tree by default; it hides, and widens when its right edge is dragged right', async () => {
      const { shell, root, grid } = await mount({ explorerWidth: 260 });
      expect(grid().classList.contains('explorer-open')).toBe(true);
      expect(grid().style.getPropertyValue('--la-explorer-column')).toBe('260px');

      const handle = root.querySelector<HTMLElement>('.resizer[data-panel="explorer"]')!;
      handle.dispatchEvent(new MouseEvent('pointerdown', { clientX: 260, bubbles: true }));
      handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 340, bubbles: true }));
      handle.dispatchEvent(new MouseEvent('pointerup', { clientX: 340, bubbles: true }));
      await shell.updateComplete;
      expect(shell.explorerWidth).toBe(340);
      expect(grid().style.getPropertyValue('--la-explorer-column')).toBe('340px');

      shell.explorerOpen = false;
      await shell.updateComplete;
      expect(grid().classList.contains('explorer-open')).toBe(false);
      expect(grid().style.getPropertyValue('--la-explorer-column')).toBe('0px');
    });

    it('puts the guide under the tree: it folds to its header, and grows by its top edge', async () => {
      const { shell, root } = await mount({ guideFolded: false, guideHeight: 300 });
      const section = () => root.querySelector<HTMLElement>('.explorer-guide')!;
      expect(section().style.height).toBe('300px');

      const handle = root.querySelector<HTMLElement>('.resizer[data-panel="guide"]')!;
      handle.dispatchEvent(new MouseEvent('pointerdown', { clientY: 600, bubbles: true }));
      handle.dispatchEvent(new MouseEvent('pointermove', { clientY: 500, bubbles: true }));
      handle.dispatchEvent(new MouseEvent('pointerup', { clientY: 500, bubbles: true }));
      await shell.updateComplete;
      expect(shell.guideHeight).toBe(400);

      // Folded to its header, and said once (its header asks mount-ui, which folds it here: WB-DD-3).
      const changes: WorkbenchChange[] = [];
      shell.onDidChange((change) => changes.push(change));
      shell.fold('guide', true);
      shell.fold('guide', true);
      await shell.updateComplete;
      expect([shell.isFolded('guide'), shell.isVisible('guide'), shell.isVisible('model')]).toEqual([true, false, true]);
      expect(changes).toEqual([{ type: 'folded', id: 'guide', folded: true }]);
      expect(section().style.height).toBe('auto');
      expect(root.querySelector('.resizer[data-panel="guide"]')).toBeNull();
      // Shown, it is unfolded, at the height it had.
      shell.show('guide');
      await shell.updateComplete;
      expect(shell.isFolded('guide')).toBe(false);
      expect(section().style.height).toBe('400px');
    });

    it('maximizes the bottom panel over the workspace, and restores it with the button, Esc or folding', async () => {
      const { shell, root, grid } = await mount({ bottomTab: 'graph', bottomFolded: false });
      const button = () => root.querySelector<HTMLButtonElement>('.fold[data-action="maximize"]')!;
      const changes: WorkbenchChange[] = [];
      shell.onDidChange((change) => changes.push(change));

      button().click();
      await shell.updateComplete;
      expect(grid().classList.contains('bottom-maximized')).toBe(true);
      expect(button().getAttribute('aria-pressed')).toBe('true');
      // What it covers cannot be reached meanwhile; there is nothing to drag.
      expect(root.querySelector('.panel-canvas')!.hasAttribute('inert')).toBe(true);
      expect(root.querySelector('.resizer[data-panel="bottom"]')).toBeNull();
      expect(changes).toEqual([{ type: 'maximized', id: 'graph' }]);
      // Each tab's group is the bottom panel; what it covers is not on screen.
      expect(['graph', 'properties', 'rdf'].map((id) => shell.isMaximized(id))).toEqual([true, true, false]);
      expect(['graph', 'views', 'model', 'palette'].map((id) => shell.isVisible(id))).toEqual([true, false, false, false]);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await shell.updateComplete;
      expect(shell.isMaximized('graph')).toBe(false);
      expect(changes.at(-1)).toEqual({ type: 'maximized', id: undefined });
      expect(grid().classList.contains('bottom-maximized')).toBe(false);
      expect(root.querySelector('.panel-canvas')!.hasAttribute('inert')).toBe(false);

      // Maximizing a folded panel unfolds it; folding restores it.
      shell.fold('graph', true);
      changes.length = 0;
      shell.maximize('graph');
      await shell.updateComplete;
      expect([shell.isFolded('graph'), shell.isMaximized('graph')]).toEqual([false, true]);
      expect(changes).toEqual([
        { type: 'folded', id: 'graph', folded: false },
        { type: 'maximized', id: 'graph' },
      ]);
      changes.length = 0;
      shell.fold('graph', true);
      await shell.updateComplete;
      expect([shell.isFolded('graph'), shell.isMaximized('graph')]).toEqual([true, false]);
      expect(changes).toEqual([
        { type: 'maximized', id: undefined },
        { type: 'folded', id: 'graph', folded: true },
      ]);
      expect(grid().classList.contains('bottom-maximized')).toBe(false);
    });

    it('maximizes the RDF panel, one panel at a time, and restores it with Esc or by hiding it', async () => {
      const { shell, root, grid } = await mount({ rdfOpen: true, bottomTab: 'properties', bottomFolded: false });
      const maximized: Array<string | undefined> = [];
      shell.onDidChange((change) => {
        if (change.type === 'maximized') maximized.push(change.id);
      });

      shell.maximize('rdf');
      await shell.updateComplete;
      expect(grid().classList.contains('rdf-maximized')).toBe(true);
      for (const covered of ['.panel-canvas', '.panel-bottom', '.panel-palette', '.panel-explorer']) {
        expect(root.querySelector(covered)!.hasAttribute('inert'), covered).toBe(true);
      }
      expect(root.querySelector('.resizer[data-panel="rdf"]')).toBeNull();
      // Covered, the open tab is not on screen: a panel that works only while seen stops.
      expect(['rdf', 'properties', 'views'].map((id) => shell.isVisible(id))).toEqual([true, false, false]);
      shell.restore();
      await shell.updateComplete;
      expect(grid().classList.contains('rdf-maximized')).toBe(false);
      expect(shell.isVisible('properties')).toBe(true);

      // Esc restores it; maximizing the bottom panel puts it back, and the other way round; hiding it does too.
      shell.maximize('rdf');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.isMaximized('rdf')).toBe(false);
      shell.maximize('rdf');
      shell.maximize('properties');
      expect([shell.isMaximized('rdf'), shell.isMaximized('properties')]).toEqual([false, true]);
      shell.maximize('rdf');
      expect([shell.isMaximized('rdf'), shell.isMaximized('properties')]).toEqual([true, false]);
      shell.hide('rdf');
      expect([shell.isShown('rdf'), shell.isMaximized('rdf')]).toEqual([false, false]);
      expect(maximized).toEqual(['rdf', undefined, 'rdf', undefined, 'rdf', undefined, 'properties', undefined, 'rdf', undefined]);
      // Hidden by its property, it is put back as well.
      shell.maximize('rdf');
      shell.rdfOpen = false;
      await shell.updateComplete;
      expect(shell.rdfMaximized).toBe(false);
      // Hidden, maximizing shows it first.
      shell.maximize('rdf');
      expect([shell.isShown('rdf'), shell.isMaximized('rdf')]).toEqual([true, true]);
    });

    it('leaves Esc to an open dialog', async () => {
      const { shell } = await mount({ bottomFolded: false });
      shell.maximize('properties');
      const dialog = Object.assign(document.createElement('div'), { className: 'la-dialog' });
      document.body.append(dialog);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.isMaximized('properties')).toBe(true);
      dialog.remove();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.isMaximized('properties')).toBe(false);
    });

    it('shows the palette and hides the RDF panel by default; each column follows its switch and width', async () => {
      const { shell, grid } = await mount({ paletteWidth: 250, rdfWidth: 440 });
      expect(grid().classList.contains('palette-open')).toBe(true);
      expect(grid().classList.contains('rdf-open')).toBe(false);
      expect(grid().style.getPropertyValue('--la-palette-column')).toBe('250px');
      expect(grid().style.getPropertyValue('--la-rdf-column')).toBe('0px');

      shell.paletteOpen = false;
      shell.rdfOpen = true;
      await shell.updateComplete;
      expect(grid().classList.contains('palette-open')).toBe(false);
      expect(grid().style.getPropertyValue('--la-palette-column')).toBe('0px');
      expect(grid().style.getPropertyValue('--la-rdf-column')).toBe('440px');
    });

    it('opens Properties first; a tab opens its pane, the open tab folds the panel to its tabs', async () => {
      const { shell, root, grid } = await mount({ bottomTab: 'properties', bottomFolded: false, bottomHeight: 280 });
      const pane = (id: string) => root.querySelector<HTMLElement>(`.tab-pane[data-tab="${id}"]`)!;
      const tab = (id: string) => root.querySelector<HTMLButtonElement>(`.tab[data-tab="${id}"]`)!;
      expect(tab('properties').getAttribute('aria-selected')).toBe('true');
      expect(pane('properties').hidden).toBe(false);
      expect(pane('validation').hidden).toBe(true);
      expect(grid().style.getPropertyValue('--la-bottom-row')).toBe('280px');

      const changes: WorkbenchChange[] = [];
      shell.onDidChange((change) => changes.push(change));
      tab('validation').click();
      await shell.updateComplete;
      expect(changes).toEqual([{ type: 'opened', id: 'validation' }]);
      expect(pane('validation').hidden).toBe(false);
      expect(pane('properties').hidden).toBe(true);
      expect([shell.isVisible('validation'), shell.isVisible('properties')]).toEqual([true, false]);

      tab('validation').click();
      await shell.updateComplete;
      expect(changes.at(-1)).toEqual({ type: 'folded', id: 'validation', folded: true });
      expect([shell.isFolded('validation'), shell.isVisible('validation')]).toEqual([true, false]);
      expect(root.querySelector<HTMLElement>('.tab-body')!.hidden).toBe(true);
      expect(grid().style.getPropertyValue('--la-bottom-row')).toBe('auto');

      // Another tab unfolds it.
      tab('sparql').click();
      await shell.updateComplete;
      expect(changes.at(-1)).toEqual({ type: 'opened', id: 'sparql' });
      expect([shell.isFolded('sparql'), shell.isVisible('sparql')]).toEqual([false, true]);
      expect(pane('sparql').hidden).toBe(false);
    });

    it('shows a count on a tab', async () => {
      const { shell, root } = await mount();
      shell.setBadge('validation', '3');
      await shell.updateComplete;
      expect(shell.badge('validation')).toBe('3');
      expect(root.querySelector('.tab[data-tab="validation"] .badge')!.textContent).toBe('3');
      expect(root.querySelector('.tab[data-tab="properties"] .badge')).toBeNull();
      shell.setBadge('validation', undefined);
      await shell.updateComplete;
      expect(shell.badge('validation')).toBeUndefined();
      expect(root.querySelector('.tab[data-tab="validation"] .badge')).toBeNull();
    });

    it('is the workbench: each panel by its id, shown or hidden, on screen or not; a module adds a tab (WB-DD-3)', async () => {
      const { shell, root } = await mount({ bottomTab: 'properties', bottomFolded: false, guideFolded: false });
      const changes: WorkbenchChange[] = [];
      const stop = shell.onDidChange((change) => changes.push(change));
      const ids = ['model', 'guide', 'views', 'palette', 'rdf', 'properties', 'graph'];
      // At first: the tree, the canvas, the palette and Properties on screen; the RDF panel hidden; every tab there.
      expect(ids.map((id) => shell.isShown(id))).toEqual([true, true, true, true, false, true, true]);
      expect(ids.map((id) => shell.isVisible(id))).toEqual([true, true, true, true, false, true, false]);

      // Shown and hidden, each said once; the canvas and the tabs under it are not hidden.
      shell.hide('model');
      shell.hide('model');
      shell.show('rdf');
      shell.hide('views');
      shell.hide('properties');
      expect(changes).toEqual([
        { type: 'shown', id: 'model', shown: false },
        { type: 'shown', id: 'rdf', shown: true },
      ]);
      expect(ids.map((id) => shell.isShown(id))).toEqual([false, false, true, true, true, true, true]);
      expect([shell.explorerOpen, shell.rdfOpen]).toEqual([false, true]);

      // A tab shown opens, unfolding the panel; the one open already is not opened again.
      shell.fold('properties', true);
      changes.length = 0;
      shell.show('graph');
      shell.show('graph');
      expect(changes).toEqual([
        { type: 'folded', id: 'graph', folded: false },
        { type: 'opened', id: 'graph' },
      ]);
      expect([shell.isVisible('graph'), shell.isVisible('properties'), shell.isFolded('graph')]).toEqual([true, false, false]);

      // The guide shown shows the tree too, unfolded.
      shell.fold('guide', true);
      shell.show('guide');
      expect([shell.isShown('model'), shell.isFolded('guide'), shell.isVisible('guide')]).toEqual([true, false, true]);

      // A module's tab: after la-gram's own, its slot named by its id, with its count; its count goes with it.
      changes.length = 0;
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      shell.show('git-sync');
      shell.setBadge('git-sync', '2');
      await shell.updateComplete;
      expect([...root.querySelectorAll('.tab')].map((t) => t.getAttribute('data-tab'))).toEqual([
        'properties',
        'validation',
        'sparql',
        'graph',
        'history',
        'git-sync',
      ]);
      expect(root.querySelector('.tab-pane[data-tab="git-sync"] slot')!.getAttribute('name')).toBe('git-sync');
      expect([shell.isShown('git-sync'), shell.isVisible('git-sync'), shell.badge('git-sync')]).toEqual([true, true, '2']);
      shell.removePanel('git-sync');
      await shell.updateComplete;
      expect([shell.isShown('git-sync'), shell.badge('git-sync'), shell.isVisible('properties')]).toEqual([false, undefined, true]);
      expect(root.querySelector('.tab[data-tab="git-sync"]')).toBeNull();
      expect(changes).toEqual([{ type: 'panels' }, { type: 'opened', id: 'git-sync' }, { type: 'panels' }]);

      // Stopped, a listener hears no more.
      stop();
      shell.hide('palette');
      expect(changes).toHaveLength(3);
    });

    it('keeps the tabs in a strip of their own that scrolls, Maximize and Fold outside it (Req 15.14)', async () => {
      const { root } = await mount();
      const strip = root.querySelector<HTMLElement>('.tabs > .tab-strip')!;
      expect(strip.getAttribute('role')).toBe('tablist');
      expect([...strip.querySelectorAll('.tab')].map((t) => t.getAttribute('data-tab'))).toEqual(['properties', 'validation', 'sparql', 'graph', 'history']);
      expect(strip.querySelector('.fold')).toBeNull();
      expect(root.querySelectorAll('.tabs > .fold')).toHaveLength(2);
    });

    it('narrower than 1100 px, lays the side panels over the canvas: no columns beside it, each panel as wide as it is (Req 15.13)', async () => {
      const { shell, grid } = await mount({ explorerWidth: 300, paletteWidth: 250, rdfWidth: 440, rdfOpen: true });
      const seen: boolean[] = [];
      shell.onDidChange((change) => {
        if (change.type === 'narrow') seen.push(change.narrow);
      });
      const measure = (width: number) => (shell as unknown as { _measure(width: number): void })._measure(width);
      measure(1400);
      expect(seen).toEqual([]);
      measure(1099);
      await shell.updateComplete;
      expect(shell.narrow).toBe(true);
      expect(seen).toEqual([true]);
      expect(grid().classList.contains('narrow')).toBe(true);
      const style = grid().style;
      expect(['--la-explorer-column', '--la-palette-column', '--la-rdf-column'].map((v) => style.getPropertyValue(v))).toEqual(['0px', '0px', '0px']);
      expect(['--la-explorer-width', '--la-palette-width', '--la-rdf-width'].map((v) => style.getPropertyValue(v))).toEqual(['300px', '250px', '440px']);
      // The palette in from the right by the RDF panel's width, as beside it when wide.
      expect(style.getPropertyValue('--la-palette-offset')).toBe('440px');
      // Said once for each change.
      measure(900);
      measure(1100);
      await shell.updateComplete;
      expect(seen).toEqual([true, false]);
      expect(grid().classList.contains('narrow')).toBe(false);
      expect(style.getPropertyValue('--la-explorer-column')).toBe('300px');
    });
  });

  describe('event bus wiring logic', () => {
    // Test the connect/disconnect logic by simulating what the lifecycle does.
    // We extract the private handler and test the wiring pattern.

    const ALL_EVENTS: ModelEventType[] = [
      'element-created',
      'element-deleted',
      'element-updated',
      'relationship-created',
      'relationship-deleted',
      'selection-changed',
      'model-loaded',
      'model-saved',
      'metamodel-loaded',
      'validation-updated',
    ];

    it('connectedCallback registers listeners for all event types', () => {
      const bus = new EventBus();
      // Create a fake shell-like object with the handler
      const requestUpdate = vi.fn();
      const handler = (_e: any) => { requestUpdate(); };

      // Simulate what connectedCallback does
      for (const type of ALL_EVENTS) {
        bus.on(type, handler);
      }

      for (const type of ALL_EVENTS) {
        expect(bus.listenerCount(type)).toBe(1);
      }
    });

    it('disconnectedCallback removes all listeners', () => {
      const bus = new EventBus();
      const handler = vi.fn();

      for (const type of ALL_EVENTS) {
        bus.on(type, handler);
      }
      for (const type of ALL_EVENTS) {
        bus.off(type, handler);
      }

      for (const type of ALL_EVENTS) {
        expect(bus.listenerCount(type)).toBe(0);
      }
    });

    it('model events trigger the handler', () => {
      const bus = new EventBus();
      const handler = vi.fn();

      for (const type of ALL_EVENTS) {
        bus.on(type, handler);
      }

      bus.emit('element-created', { iri: 'ex:1' });
      bus.emit('model-loaded');

      expect(handler).toHaveBeenCalledTimes(2);
    });
  });
});
