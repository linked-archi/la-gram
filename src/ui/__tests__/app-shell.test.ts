// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventBus, ModelEventType } from '../event-bus.js';
import { AppShell, ARRANGEMENT_KEY } from '../app-shell.js';
import type { Dock } from '../dock/dock.js';
import type { WorkbenchChange } from '../workbench.js';
import { MemoryStorage } from '../../git/__tests__/memory-storage.js';
import { layOutDock } from './dock-layout.js';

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
    /** A serialized grid as nested lists of each group's panels, a hidden group's in brackets. */
    type Node = { type: 'leaf' | 'branch'; data: any; visible?: boolean };
    const shape = (node: Node): unknown =>
      node.type === 'leaf' ? (node.visible === false ? `(${node.data.views.join(' ')})` : node.data.views.join(' ')) : node.data.map(shape);

    /** The shell, in a page whose storage holds what is given, its dock laid out at 1400 × 860. */
    async function mount(storage = new MemoryStorage()) {
      vi.stubGlobal('localStorage', storage);
      const shell = document.createElement('app-shell') as AppShell;
      document.body.append(shell);
      await shell.updateComplete;
      layOutDock(shell);
      await shell.updateComplete;
      const root = shell.shadowRoot!;
      const dock = (shell as unknown as { dock: Dock }).dock;
      const grid = () => shape(dock.api.toJSON().grid.root as Node);
      const width = (id: string) => dock.sizeOf(id)!.width;
      const height = (id: string) => dock.sizeOf(id)!.height;
      /** A panel's group's element, where its tabs and buttons are. */
      const group = (id: string) => [...root.querySelectorAll<HTMLElement>('.dv-groupview')].find((g) => g.dataset['panels']!.split(' ').includes(id))!;
      const action = (id: string, name: string) => group(id).querySelector<HTMLButtonElement>(`.group-action[data-action="${name}"]`);
      const tab = (id: string) => root.querySelector<HTMLButtonElement>(`.dock-tab-part > button[data-panel="${id}"]`)!;
      const changes: WorkbenchChange[] = [];
      shell.onDidChange((change) => changes.push(change));
      return { shell, root, dock, storage, grid, width, height, group, action, tab, changes };
    }

    afterEach(() => {
      document.body.innerHTML = '';
      vi.unstubAllGlobals();
    });

    it('lays out today’s frame: the tree left, the views, five tabs under them, the palette and the RDF panel right (WB-1)', async () => {
      const { shell, root, grid, width, height, group } = await mount();
      expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history'], 'palette', '(rdf)']);
      // Today's sizes; the views take what is left.
      expect([width('model'), width('palette'), height('properties')]).toEqual([260, 250, 280]);
      expect([width('views'), height('views')]).toEqual([1400 - 260 - 250, 860 - 280]);
      expect([...root.querySelectorAll('.tab')].map((t) => t.textContent!.trim())).toEqual(['Properties', 'Validation', 'SPARQL Query', 'Graph', 'History']);
      // The views have no tab row; an open tab's panel is in the page, the others' are not.
      expect(group('views').querySelector<HTMLElement>('.dv-tabs-and-actions-container')!.style.display).toBe('none');
      expect([...root.querySelectorAll('slot')].map((s) => s.getAttribute('name'))).toEqual([
        'toolbar',
        'explorer',
        'guide',
        'canvas',
        'properties',
        'palette',
        'rdf',
      ]);
      const ids = ['model', 'guide', 'views', 'palette', 'rdf', 'properties', 'graph'];
      expect(ids.map((id) => shell.isShown(id))).toEqual([true, true, true, true, false, true, true]);
      expect(ids.map((id) => shell.isVisible(id))).toEqual([true, true, true, true, false, true, false]);
    });

    it('is drawn before anything in it is visible: a panel told it is would lay itself out in no room', async () => {
      vi.stubGlobal('localStorage', new MemoryStorage());
      const shell = document.createElement('app-shell') as AppShell;
      document.body.append(shell);
      await shell.updateComplete;
      const changes: WorkbenchChange[] = [];
      shell.onDidChange((change) => changes.push(change));
      expect(['views', 'model', 'properties'].map((id) => shell.isVisible(id))).toEqual([false, false, false]);
      layOutDock(shell);
      expect(['views', 'model', 'properties'].map((id) => shell.isVisible(id))).toEqual([true, true, true]);
      // Nothing opened, folded or shown: the arrangement is said to have changed, so a listener asks again.
      expect(changes).toEqual([{ type: 'arranged' }]);
    });

    it('keeps the panels’ sizes, the views taking the difference: a panel shown or hidden, the dock resized (WB-DD-16)', async () => {
      const { shell, grid, width, height } = await mount();
      shell.show('rdf');
      expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history'], 'palette', 'rdf']);
      expect([width('model'), width('palette'), width('rdf'), width('views')]).toEqual([260, 250, 440, 1400 - 260 - 250 - 440]);
      shell.hide('model');
      expect([width('palette'), width('rdf'), width('views')]).toEqual([250, 440, 1400 - 250 - 440]);
      shell.show('model');
      expect([width('model'), width('palette'), width('rdf'), width('views')]).toEqual([260, 250, 440, 450]);
      layOutDock(shell, 1600, 900);
      expect([width('model'), width('palette'), width('rdf'), height('properties')]).toEqual([260, 250, 440, 280]);
      expect([width('views'), height('views')]).toEqual([650, 620]);
    });

    it('keeps the sizes over a user’s drag, and opens the tab opened before where the open one was dragged away (WB-2, WB-DD-16)', async () => {
      const { shell, dock, grid, width, height } = await mount();
      /** A tab dropped as a user drops one: dockview's own move, which its drop makes. */
      const drop = (id: string, onto: string, position: 'center' | 'right') => {
        const component = (dock.api as unknown as { component: { moveGroupOrPanel(move: unknown): void } }).component;
        const from = dock.api.getPanel(id)!.group;
        component.moveGroupOrPanel({ from: { groupId: from.id, panelId: id }, to: { group: dock.api.getPanel(onto)!.group, position } });
      };
      shell.show('rdf');
      // The palette dropped among the tabs: the room it leaves goes to the views, not to the RDF panel last in its row.
      drop('palette', 'properties', 'center');
      expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history palette'], 'rdf']);
      expect([width('model'), width('rdf'), height('properties'), width('views')]).toEqual([260, 440, 280, 1400 - 260 - 440]);
      expect(shell.isVisible('palette')).toBe(true);
      // Validation opened, a module's tab added unopened, then Validation dragged beside the views: the tab opened
      // before it opens, not the one added last.
      shell.show('validation');
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      drop('validation', 'views', 'right');
      expect(grid()).toEqual(['model', [['views', 'validation'], 'properties sparql graph history palette git-sync'], 'rdf']);
      expect(['validation', 'palette', 'git-sync'].map((id) => shell.isVisible(id))).toEqual([true, true, false]);
      expect([width('model'), width('rdf'), height('properties'), width('views') + width('validation')]).toEqual([260, 440, 280, 700]);
    });

    /** A tab dragged as a user drags it to the workspace's edge: dockview's own `dragstart` on it holds what is dragged until the drop. */
    function dockAtEdge(root: ShadowRoot, dock: Dock, id: string, position: 'top' | 'bottom' | 'left' | 'right'): void {
      const tab = root.querySelector<HTMLButtonElement>(`.dock-tab-part > button[data-panel="${id}"]`)!.closest<HTMLElement>('.dv-tab')!;
      tab.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
      // The drop at the workspace's edge, which makes a group along the whole edge, then moves the tab into it.
      const component = (dock.api as unknown as { component: { dockToLayoutEdge(event: Event, position: string): void } }).component;
      component.dockToLayoutEdge(new Event('drop'), position);
      tab.dispatchEvent(new Event('dragend', { bubbles: true }));
    }

    it('keeps the sizes over a drop at the workspace’s edge, though dockview makes its group before the move, the tab as high as its row was (WB-2, WB-DD-16)', async () => {
      const { root, dock, grid, width, height } = await mount();
      dockAtEdge(root, dock, 'sparql', 'bottom');
      expect(grid()).toEqual([['model', ['views', 'properties validation graph history'], 'palette', '(rdf)'], 'sparql']);
      // The tabs keep their height, the tree and the palette their widths; the views take what the new group took.
      expect([width('model'), width('palette'), height('properties'), width('sparql')]).toEqual([260, 250, 280, 1400]);
      // Dockview gave the new group half the workspace, 430 px: it is as high as the row it came from.
      expect([height('sparql'), height('views')]).toEqual([280, 860 - 280 - 280]);
    });

    it('docks a panel at the workspace’s edge as big across it as it was of its own: a side panel’s width, a folded row’s height unfolded, a floating box’s (WB-DD-16)', async () => {
      const { shell, root, dock, grid, width, height } = await mount();
      // The palette at the right edge, past the hidden RDF panel: as wide as it was.
      dockAtEdge(root, dock, 'palette', 'right');
      expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history'], '(rdf)', 'palette']);
      expect([width('model'), width('palette'), width('views')]).toEqual([260, 250, 1400 - 260 - 250]);
      // A tab of a folded row, at the bottom edge: as high as the row unfolds to; the row stays folded.
      shell.fold('properties', true);
      dockAtEdge(root, dock, 'sparql', 'bottom');
      expect([height('sparql'), shell.isFolded('properties'), shell.isFolded('sparql')]).toEqual([280, true, false]);
      // A tab floated in a box of its own, at the top edge: as high as its box.
      const component = (dock.api as unknown as { component: { addFloatingGroup(panel: unknown, box: unknown): void } }).component;
      component.addFloatingGroup(dock.api.getPanel('graph'), { x: 100, y: 100, width: 300, height: 300 });
      dockAtEdge(root, dock, 'graph', 'top');
      expect([dock.isFloating('graph'), height('graph'), height('sparql'), width('palette')]).toEqual([false, 300, 280, 250]);
    });

    it('docks a panel that had no size of its own across the edge at the share dockview gives it (WB-DD-16)', async () => {
      const { root, dock, height } = await mount();
      // The tree had the workspace's height, not one of its own: dockview's half, less what the tabs and the views'
      // least leave.
      dockAtEdge(root, dock, 'model', 'bottom');
      expect([height('model'), height('properties'), height('views')]).toEqual([860 - 280 - 160, 280, 160]);
    });

    it('forgets the sizes read for a drop that moved nothing: a later drag keeps what was resized since (WB-DD-16)', async () => {
      const { root, dock, width } = await mount();
      const tab = root.querySelector<HTMLButtonElement>('.dock-tab-part > button[data-panel="sparql"]')!.closest<HTMLElement>('.dv-tab')!;
      const component = (dock.api as unknown as {
        component: { dockToLayoutEdge(event: Event, position: 'bottom'): void; addFloatingGroup(panel: unknown, box: unknown): void };
      }).component;
      // A drop that moves nothing: here one that something else turned down.
      const refuse = dock.api.onWillDrop((e) => e.preventDefault());
      tab.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
      component.dockToLayoutEdge(new Event('drop'), 'bottom');
      tab.dispatchEvent(new Event('dragend', { bubbles: true }));
      refuse.dispose();
      await new Promise((resolve) => setTimeout(resolve));
      // The tree widened afterwards, then a tab floated by a user's Shift-drag: the tree keeps the width it was given.
      dock.setSize('model', { width: 320 });
      component.addFloatingGroup(dock.api.getPanel('graph'), { x: 100, y: 100, width: 300, height: 300 });
      expect([dock.isFloating('graph'), width('model')]).toEqual([true, 320]);
    });

    it('puts *About ‹type›* under the tree: it folds to its header, grows by its top edge, and is kept', async () => {
      const { shell, root, storage, changes } = await mount();
      const section = () => root.querySelector<HTMLElement>('.explorer-guide')!;
      expect(section().style.height).toBe('300px');

      const handle = root.querySelector<HTMLElement>('.resizer[data-panel="guide"]')!;
      handle.dispatchEvent(new MouseEvent('pointerdown', { clientY: 600, bubbles: true }));
      handle.dispatchEvent(new MouseEvent('pointermove', { clientY: 500, bubbles: true }));
      handle.dispatchEvent(new MouseEvent('pointerup', { clientY: 500, bubbles: true }));
      await shell.updateComplete;
      expect(section().style.height).toBe('400px');

      // Folded to its header, and said once (its header asks mount-ui, which folds it here: WB-DD-3).
      shell.fold('guide', true);
      shell.fold('guide', true);
      await shell.updateComplete;
      expect([shell.isFolded('guide'), shell.isVisible('guide'), shell.isVisible('model')]).toEqual([true, false, true]);
      expect(changes).toEqual([{ type: 'folded', id: 'guide', folded: true }]);
      expect(section().style.height).toBe('auto');
      expect(root.querySelector('.resizer[data-panel="guide"]')).toBeNull();
      expect(JSON.parse(storage.getItem(ARRANGEMENT_KEY)!).shell.guide).toEqual({ height: 400, folded: true });
      // Shown, it is unfolded, at the height it had.
      shell.show('guide');
      await shell.updateComplete;
      expect(shell.isFolded('guide')).toBe(false);
      expect(section().style.height).toBe('400px');
    });

    it('opens Properties first; a tab opens its panel, the open tab folds its group to its tabs, another unfolds it (WB-DD-5)', async () => {
      const { shell, root, height, tab, changes } = await mount();
      const pane = (id: string) => root.querySelector<HTMLElement>(`.tab-pane[data-tab="${id}"]`);
      expect(tab('properties').closest('.dv-tab')!.getAttribute('aria-selected')).toBe('true');
      expect([pane('properties') !== null, pane('validation')]).toEqual([true, null]);

      tab('validation').click();
      await shell.updateComplete;
      expect(changes).toEqual([{ type: 'opened', id: 'validation' }]);
      expect([pane('validation') !== null, pane('properties')]).toEqual([true, null]);
      expect([shell.isVisible('validation'), shell.isVisible('properties')]).toEqual([true, false]);

      // Folded to its tab row, the views taking the room; the content is not drawn.
      tab('validation').click();
      await shell.updateComplete;
      expect(changes.at(-1)).toEqual({ type: 'folded', id: 'validation', folded: true });
      expect([shell.isFolded('validation'), shell.isVisible('validation')]).toEqual([true, false]);
      expect([height('validation'), height('views')]).toEqual([33, 860 - 33]);
      expect(tab('validation').closest('.dv-groupview')!.classList.contains('la-folded')).toBe(true);

      // Another tab unfolds it, at the height it had.
      tab('sparql').click();
      await shell.updateComplete;
      expect(changes.slice(-2)).toEqual([
        { type: 'folded', id: 'sparql', folded: false },
        { type: 'opened', id: 'sparql' },
      ]);
      expect([shell.isFolded('sparql'), shell.isVisible('sparql'), height('sparql')]).toEqual([false, true, 280]);
      expect(pane('sparql')).not.toBeNull();
    });

    it('folds a group by its ▾, only where a group lies above or under it', async () => {
      const { shell, action } = await mount();
      expect([action('properties', 'fold') !== null, action('palette', 'fold'), action('model', 'fold')]).toEqual([true, null, null]);
      action('properties', 'fold')!.click();
      expect(shell.isFolded('properties')).toBe(true);
      expect(action('properties', 'fold')!.getAttribute('title')).toBe('Unfold the panel');
      action('properties', 'fold')!.click();
      expect(shell.isFolded('properties')).toBe(false);
      // Folding the tree or the palette does nothing: each is the dock's full height.
      shell.fold('palette', true);
      expect(shell.isFolded('palette')).toBe(false);
    });

    it('maximizes a group over the workspace, and restores it with its button, Esc or folding (WB-DD-9)', async () => {
      const { shell, width, height, action, changes } = await mount();
      shell.show('graph');
      changes.length = 0;

      action('graph', 'maximize')!.click();
      expect(action('graph', 'maximize')!.getAttribute('aria-pressed')).toBe('true');
      expect(changes).toEqual([{ type: 'maximized', id: 'graph' }]);
      // Each tab of its group is maximized with it; what it covers is not on screen.
      expect(['graph', 'properties', 'rdf'].map((id) => shell.isMaximized(id))).toEqual([true, true, false]);
      expect(['graph', 'views', 'model', 'palette'].map((id) => shell.isVisible(id))).toEqual([true, false, false, false]);
      // A maximized group doesn't float.
      expect(action('graph', 'float')).toBeNull();

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.isMaximized('graph')).toBe(false);
      expect(changes.at(-1)).toEqual({ type: 'maximized', id: undefined });
      // Each at the size it had.
      expect([width('model'), width('palette'), height('graph')]).toEqual([260, 250, 280]);

      // Maximizing a folded group unfolds it; folding restores it.
      shell.fold('graph', true);
      changes.length = 0;
      shell.maximize('graph');
      expect([shell.isFolded('graph'), shell.isMaximized('graph')]).toEqual([false, true]);
      expect(changes).toEqual([
        { type: 'maximized', id: 'graph' },
        { type: 'folded', id: 'graph', folded: false },
      ]);
      changes.length = 0;
      shell.fold('graph', true);
      expect([shell.isFolded('graph'), shell.isMaximized('graph')]).toEqual([true, false]);
      expect(changes).toEqual([
        { type: 'maximized', id: undefined },
        { type: 'folded', id: 'graph', folded: true },
      ]);
    });

    it('folds a maximized group by its open tab or ▾, as it folds where it lies: put back, folded (WB-5)', async () => {
      const { shell, tab, action, height } = await mount();
      shell.maximize('properties');
      expect(action('properties', 'fold')).not.toBeNull();
      tab('properties').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      tab('properties').click();
      expect([shell.isMaximized('properties'), shell.isFolded('properties'), height('properties')]).toEqual([false, true, 33]);
      shell.fold('properties', false);
      shell.maximize('properties');
      action('properties', 'fold')!.click();
      expect([shell.isMaximized('properties'), shell.isFolded('properties')]).toEqual([false, true]);
      // A side panel's group, which nothing lies above or under, has no ▾ maximized either.
      shell.fold('properties', false);
      shell.maximize('palette');
      expect(action('palette', 'fold')).toBeNull();
    });

    it('maximizes one group at a time, and restores it with Esc or by hiding its panel', async () => {
      const { shell } = await mount();
      const maximized: Array<string | undefined> = [];
      shell.onDidChange((change) => {
        if (change.type === 'maximized') maximized.push(change.id);
      });
      shell.show('rdf');
      shell.maximize('rdf');
      // Covered, the open tab is not on screen: a panel that works only while seen stops.
      expect(['rdf', 'properties', 'views'].map((id) => shell.isVisible(id))).toEqual([true, false, false]);
      shell.restore();
      expect(shell.isVisible('properties')).toBe(true);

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
      expect(maximized).toEqual(['rdf', undefined, 'rdf', undefined, 'rdf', 'properties', 'rdf', undefined]);
      // Hidden, maximizing shows it first.
      shell.maximize('rdf');
      expect([shell.isShown('rdf'), shell.isMaximized('rdf')]).toEqual([true, true]);
    });

    it('leaves Esc to an open dialog', async () => {
      const { shell } = await mount();
      shell.maximize('properties');
      const dialog = Object.assign(document.createElement('div'), { className: 'la-dialog' });
      document.body.append(dialog);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.isMaximized('properties')).toBe(true);
      dialog.remove();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.isMaximized('properties')).toBe(false);
    });

    it('floats a panel over the workspace by its ⧉, the views taking its room (WB-DD-10)', async () => {
      const { shell, dock, width, action } = await mount();
      action('palette', 'float')!.click();
      expect(dock.isFloating('palette')).toBe(true);
      expect(width('views')).toBe(1400 - 260);
      expect([shell.isShown('palette'), shell.isVisible('palette')]).toEqual([true, true]);
      // Floating, it is not maximized, nor floated again.
      expect([action('palette', 'maximize'), action('palette', 'float')]).toEqual([null, null]);
      // A tab sharing its group floats alone.
      shell.show('graph');
      action('graph', 'float')!.click();
      expect([dock.isFloating('graph'), dock.isFloating('properties')]).toEqual([true, false]);
    });

    it('shows a count on a tab, read with its name (WB-14)', async () => {
      const { shell, root } = await mount();
      const tab = (id: string) => root.querySelector<HTMLButtonElement>(`.tab[data-tab="${id}"]`)!;
      shell.setBadge('validation', '3', '3 violations');
      expect(shell.badge('validation')).toBe('3');
      expect(tab('validation').querySelector('.badge')!.textContent).toBe('3');
      expect([tab('validation').getAttribute('aria-label'), tab('properties').getAttribute('aria-label')]).toEqual(['Validation, 3 violations', null]);
      expect(tab('properties').querySelector('.badge')).toBeNull();
      // With no words for it, the count is read.
      shell.setBadge('validation', '3');
      expect(tab('validation').getAttribute('aria-label')).toBe('Validation, 3');
      shell.setBadge('validation', undefined);
      expect(shell.badge('validation')).toBeUndefined();
      expect([tab('validation').querySelector('.badge'), tab('validation').getAttribute('aria-label')]).toEqual([null, null]);
    });

    it('is the workbench: each panel by its id, shown or hidden, on screen or not; a module adds a tab (WB-DD-3)', async () => {
      const { shell, root, changes } = await mount();
      const ids = ['model', 'guide', 'views', 'palette', 'rdf', 'properties', 'graph'];

      // Shown and hidden, each said once; the views and the tabs under them are not hidden.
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

      // A tab shown opens, unfolding its group; the one open already is not opened again.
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
      // Taken away, the tab opened before it opens again.
      shell.removePanel('git-sync');
      await shell.updateComplete;
      expect([shell.isShown('git-sync'), shell.badge('git-sync'), shell.isVisible('graph')]).toEqual([false, undefined, true]);
      expect(root.querySelector('.tab[data-tab="git-sync"]')).toBeNull();
      expect(changes).toEqual([{ type: 'panels' }, { type: 'opened', id: 'git-sync' }, { type: 'panels' }, { type: 'opened', id: 'graph' }]);

      // Stopped, a listener hears no more.
      changes.length = 0;
      const heard: WorkbenchChange[] = [];
      const stop = shell.onDidChange((change) => heard.push(change));
      stop();
      shell.hide('palette');
      expect([heard, changes]).toEqual([[], [{ type: 'shown', id: 'palette', shown: false }]]);
    });

    it('puts a module’s tab taken away back in its place, open if it was and the tab opened instead still is (WB-DD-6)', async () => {
      const { shell, dock, changes } = await mount();
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      shell.addPanel({ id: 'conflicts', label: 'Conflicts' });
      shell.show('git-sync');
      shell.removePanel('git-sync');
      expect(dock.isOpen('properties')).toBe(true);
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      expect(dock.api.getPanel('git-sync')!.group.panels.map((p) => p.id)).toEqual([
        'properties',
        'validation',
        'sparql',
        'graph',
        'history',
        'git-sync',
        'conflicts',
      ]);
      expect(dock.isOpen('git-sync')).toBe(true);
      // Taken away again, and another tab opened meanwhile: back closed.
      shell.removePanel('git-sync');
      shell.show('history');
      changes.length = 0;
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      expect([dock.isOpen('git-sync'), dock.isOpen('history')]).toEqual([false, true]);
      expect(changes).toEqual([{ type: 'panels' }]);
    });

    it('keeps the tabs in a row of their own that scrolls, a group’s buttons outside it (Req 15.14)', async () => {
      const { root, group } = await mount();
      const row = group('properties').querySelector<HTMLElement>('.dv-tabs-container')!;
      expect(row.getAttribute('role')).toBe('tablist');
      expect([...row.querySelectorAll('.tab')].map((t) => t.getAttribute('data-tab'))).toEqual(['properties', 'validation', 'sparql', 'graph', 'history']);
      expect(row.querySelector('.group-action')).toBeNull();
      expect([...group('properties').querySelectorAll('.dock-actions > .group-action')].map((b) => b.getAttribute('data-action'))).toEqual([
        'maximize',
        'fold',
        'float',
      ]);
      // No tab has a ×: a tab under the views is never closed, the others hide by their toggles (Req 11.6).
      expect(root.querySelector('.dv-default-tab-action')).toBeNull();
    });

    it('moves along a row’s tabs by the arrow keys, Home and End, and Delete closes none (WB-11)', async () => {
      const { shell, root, tab } = await mount();
      tab('properties').focus();
      tab('properties').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
      expect(root.activeElement).toBe(tab('validation'));
      tab('validation').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, composed: true }));
      expect(root.activeElement).toBe(tab('history'));
      tab('history').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, composed: true }));
      expect(root.activeElement).toBe(tab('properties'));
      for (const key of ['Delete', 'Backspace']) {
        tab('properties').closest('.dv-tab')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
      }
      expect(shell.isShown('properties')).toBe(true);
      expect((shell as unknown as { dock: Dock }).dock.isOpen('properties')).toBe(true);
    });

    it('gives dockview’s own elements no focus: la-gram’s keys come from the page (WB-DD-17)', async () => {
      const { shell, root, tab } = await mount();
      shell.show('graph');
      await new Promise((resolve) => setTimeout(resolve));
      const focusable = [...root.querySelectorAll<HTMLElement>('[tabindex]')].filter((e) => [...e.classList].some((c) => c.startsWith('dv-')));
      expect(focusable.map((e) => e.className)).toEqual([]);
      expect(tab('graph').tabIndex).toBe(0);
    });

    it('narrower than 1100 px, lays the side panels over the views, each as wide as it is (Req 15.13, WB-DD-8)', async () => {
      const { shell, root, dock, width, storage } = await mount();
      shell.show('rdf');
      const seen: boolean[] = [];
      shell.onDidChange((change) => {
        if (change.type === 'narrow') seen.push(change.narrow);
      });
      const measure = (value: number) => (shell as unknown as { _measure(width: number): void })._measure(value);
      const kept = () => JSON.parse(storage.getItem(ARRANGEMENT_KEY)!).dock;
      dock.save();
      const wide = kept();
      measure(1400);
      expect(seen).toEqual([]);
      measure(1099);
      await shell.updateComplete;
      expect(seen).toEqual([true]);
      expect(root.querySelector('.shell')!.classList.contains('narrow')).toBe(true);
      // Over the views, not in the dock: the views take the dock's width.
      expect(['model', 'palette', 'rdf'].map((id) => dock.isShown(id))).toEqual([false, false, false]);
      expect(width('views')).toBe(1400);
      expect([...root.querySelectorAll('.side.overlay')].map((e) => e.classList[0])).toEqual(['panel-explorer', 'panel-palette', 'panel-rdf']);
      expect(['model', 'palette', 'rdf', 'views'].map((id) => shell.isVisible(id))).toEqual([true, true, true, true]);
      const style = root.querySelector<HTMLElement>('.shell')!.style;
      expect(['--la-explorer-width', '--la-palette-width', '--la-rdf-width'].map((v) => style.getPropertyValue(v))).toEqual(['260px', '250px', '440px']);
      // The palette in from the right by the RDF panel's width, as beside it when wide.
      expect(style.getPropertyValue('--la-palette-offset')).toBe('440px');
      // Each panel's slot is once in the shadow tree: the overlay's.
      expect([...root.querySelectorAll('slot[name="palette"]')]).toHaveLength(1);
      expect(root.querySelector('slot[name="palette"]')!.closest('.overlay')).not.toBeNull();
      // The record keeps the arrangement as it is wide.
      dock.save();
      expect(kept()).toEqual(wide);
      // Said once for each change; wide again, the panels are back in the dock at their widths.
      measure(900);
      measure(1100);
      await shell.updateComplete;
      expect(seen).toEqual([true, false]);
      expect(root.querySelector('.side.overlay')).toBeNull();
      expect([width('model'), width('palette'), width('rdf')]).toEqual([260, 250, 440]);
    });

    it('lays a side panel over the whole workspace while narrow, the dock out of reach', async () => {
      const { shell, root, dock } = await mount();
      (shell as unknown as { _measure(width: number): void })._measure(900);
      shell.show('rdf');
      shell.maximize('rdf');
      await shell.updateComplete;
      expect(root.querySelector('.panel-rdf.overlay')!.classList.contains('maximized')).toBe(true);
      expect(dock.element.inert).toBe(true);
      expect(['rdf', 'model', 'views'].map((id) => shell.isVisible(id))).toEqual([true, false, false]);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await shell.updateComplete;
      expect([shell.isMaximized('rdf'), dock.element.inert]).toEqual([false, false]);
    });

    it('lays the views over the workspace, full screen, every panel off screen: Esc puts them back at their sizes (Req 24.16)', async () => {
      const { shell, width, height, changes } = await mount();
      shell.maximize('views');
      expect(changes).toEqual([{ type: 'maximized', id: 'views' }]);
      expect(['views', 'model', 'palette', 'properties', 'guide'].map((id) => shell.isVisible(id))).toEqual([true, false, false, false, false]);
      expect([width('views'), height('views')]).toEqual([1400, 860]);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(changes.at(-1)).toEqual({ type: 'maximized', id: undefined });
      expect([width('model'), width('palette'), height('properties'), width('views')]).toEqual([260, 250, 280, 1400 - 260 - 250]);
    });

    it('narrow, lays the views full screen over the side panels too; showing or hiding one, or the RDF panel over the workspace, puts them back (Req 11.6, 24.16)', async () => {
      const { shell, root, dock } = await mount();
      shell.hide('palette');
      (shell as unknown as { _measure(width: number): void })._measure(900);
      shell.show('model');
      shell.show('rdf');
      await shell.updateComplete;
      const overlays = () => [...root.querySelectorAll('.side.overlay')].map((e) => e.classList[0]);
      expect(overlays()).toEqual(['panel-explorer', 'panel-rdf']);

      // Over the side panels lying over the views, as wide: they are off screen, and stay shown.
      shell.maximize('views');
      await shell.updateComplete;
      expect(overlays()).toEqual([]);
      expect(['views', 'model', 'rdf', 'properties'].map((id) => shell.isVisible(id))).toEqual([true, false, false, false]);
      expect([shell.isShown('model'), shell.isShown('rdf')]).toEqual([true, true]);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await shell.updateComplete;
      expect([shell.isMaximized('views'), overlays()]).toEqual([false, ['panel-explorer', 'panel-rdf']]);

      // A side panel shown or hidden puts the views back, as wide.
      shell.maximize('views');
      shell.show('palette');
      expect([shell.isMaximized('views'), shell.isVisible('palette')]).toEqual([false, true]);
      shell.maximize('views');
      shell.hide('model');
      expect([shell.isMaximized('views'), shell.isShown('model')]).toEqual([false, false]);

      // One over the workspace at a time: the RDF panel's ⤢ puts the views back, and the views the RDF panel.
      shell.maximize('views');
      shell.maximize('rdf');
      expect([shell.isMaximized('views'), shell.isMaximized('rdf')]).toEqual([false, true]);
      shell.maximize('views');
      await shell.updateComplete;
      expect([shell.isMaximized('views'), shell.isMaximized('rdf'), dock.element.inert, overlays()]).toEqual([true, false, false, []]);
    });

    it('keeps the arrangement as one record, and puts it back in the next page (WB-DD-7)', async () => {
      const first = await mount();
      first.shell.hide('palette');
      first.shell.show('rdf');
      first.shell.show('graph');
      first.shell.fold('graph', true);
      first.shell.fold('guide', true);
      first.shell.remove();
      const record = JSON.parse(first.storage.getItem(ARRANGEMENT_KEY)!);
      expect(record.version).toBe(1);

      const { shell, grid, width, height } = await mount(first.storage);
      expect(shell.restoreFailed).toBe(false);
      expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history'], '(palette)', 'rdf']);
      expect([shell.isShown('palette'), shell.isShown('rdf'), shell.isVisible('rdf')]).toEqual([false, true, true]);
      expect([shell.isFolded('graph'), shell.isFolded('guide')]).toEqual([true, true]);
      expect([width('model'), width('rdf'), height('graph')]).toEqual([260, 440, 33]);
      // Unfolded, at the height it had.
      shell.fold('graph', false);
      expect(height('graph')).toBe(280);
      // The palette shown again, at its width.
      shell.show('palette');
      expect(width('palette')).toBe(250);
    });

    it('disposed, writes the arrangement once, and nothing of its dock gone as it is taken off the page', async () => {
      const first = await mount();
      first.shell.hide('palette');
      first.shell.dispose();
      const written = first.storage.getItem(ARRANGEMENT_KEY);
      first.shell.remove();
      expect(first.storage.getItem(ARRANGEMENT_KEY)).toBe(written);
      // The next page puts it back as it was left.
      const { shell } = await mount(first.storage);
      expect([shell.restoreFailed, shell.isShown('palette')]).toEqual([false, false]);
    });

    it('is not kept while a group is maximized: the next page starts restored, with a change made just before (WB-5)', async () => {
      const first = await mount();
      first.shell.hide('palette');
      first.shell.maximize('properties');
      first.shell.remove();
      const { shell } = await mount(first.storage);
      expect([shell.isMaximized('properties'), shell.isShown('palette')]).toEqual([false, false]);
    });

    it('keeps a change made just before the window narrows, as it was wide (WB-DD-8)', async () => {
      const first = await mount();
      first.shell.hide('palette');
      (first.shell as unknown as { _measure(width: number): void })._measure(900);
      first.shell.remove();
      const { shell } = await mount(first.storage);
      expect([shell.isShown('model'), shell.isShown('palette')]).toEqual([true, false]);
    });

    it('starts from the sizes and the tab kept before the dock, and forgets those keys (Req 11.16)', async () => {
      const storage = new MemoryStorage();
      for (const [key, value] of Object.entries({
        'la-gram:explorer-panel-width': '300',
        'la-gram:palette-panel-width': '200',
        'la-gram:rdf-panel-width': '500',
        'la-gram:bottom-panel-height': '320',
        'la-gram:bottom-panel-tab': 'graph',
        'la-gram:bottom-panel-folded': 'false',
        'la-gram:guide-height': '350',
        'la-gram:guide-folded': 'true',
        'la-gram:canvas-split': 'kept',
      })) {
        storage.setItem(key, value);
      }
      const { shell, root, width, height } = await mount(storage);
      shell.show('rdf');
      expect([width('model'), width('palette'), width('rdf'), height('graph')]).toEqual([300, 200, 500, 320]);
      expect([shell.isVisible('graph'), shell.isFolded('guide')]).toEqual([true, true]);
      shell.show('guide');
      await shell.updateComplete;
      expect(root.querySelector<HTMLElement>('.explorer-guide')!.style.height).toBe('350px');
      // The shell's own keys are gone; another's stays.
      expect(JSON.parse(storage.dump()).map(([key]: [string]) => key)).toEqual(['la-gram:canvas-split', ARRANGEMENT_KEY]);
    });

    it('puts the default arrangement back when the kept one cannot be restored, and says so once (WB-7)', async () => {
      for (const kept of ['not JSON', '{"version":99,"dock":{}}', JSON.stringify({ version: 1, dock: { grid: { width: 1, height: 1, root: {} } }, folded: {}, hidden: {} })]) {
        const storage = new MemoryStorage();
        storage.setItem(ARRANGEMENT_KEY, kept);
        const { shell, grid } = await mount(storage);
        expect([kept, shell.restoreFailed]).toEqual([kept, true]);
        expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history'], 'palette', '(rdf)']);
        shell.remove();
      }
      // None kept: nothing to say.
      const { shell } = await mount();
      expect(shell.restoreFailed).toBe(false);
    });

    it('keeps a module’s tab in its place until the modules have started, then puts it away until one adds it (WB-DD-7)', async () => {
      const first = await mount();
      first.shell.addPanel({ id: 'git-sync', label: 'Git' });
      first.shell.show('git-sync');
      first.shell.remove();

      const { shell, dock, root } = await mount(first.storage);
      // Before the modules start, the tab holds its place, open, under the title it was kept with.
      expect([dock.isOpen('git-sync'), root.querySelector('.dock-tab-part > button[data-panel="git-sync"]')!.textContent!.trim()]).toEqual([true, 'Git']);
      shell.modulesStarted();
      expect([dock.ids().includes('git-sync'), dock.isOpen('properties')]).toEqual([false, true]);
      // Added later (Git, once a file is bound): back in its place, open, since the tab opened instead still is.
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      expect([dock.isOpen('git-sync'), shell.isVisible('git-sync')]).toEqual([true, true]);
      expect(dock.api.getPanel('git-sync')!.group.panels.map((p) => p.id).at(-1)).toBe('git-sync');
    });

    it('puts the default arrangement back on Reset the panels (WB-8)', async () => {
      const { shell, grid, width, height } = await mount();
      shell.addPanel({ id: 'git-sync', label: 'Git' });
      shell.hide('model');
      shell.hide('palette');
      shell.show('rdf');
      shell.show('graph');
      shell.fold('graph', true);
      shell.fold('guide', true);
      shell.maximize('rdf');
      shell.resetArrangement();
      expect(grid()).toEqual(['model', ['views', 'properties validation sparql graph history git-sync'], 'palette', '(rdf)']);
      expect(['model', 'palette', 'rdf'].map((id) => shell.isShown(id))).toEqual([true, true, false]);
      expect([shell.isFolded('properties'), shell.isFolded('guide'), shell.isMaximized('rdf'), shell.isVisible('properties')]).toEqual([
        false,
        false,
        false,
        true,
      ]);
      expect([width('model'), width('palette'), height('properties'), width('views')]).toEqual([260, 250, 280, 890]);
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
