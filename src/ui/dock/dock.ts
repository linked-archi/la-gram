/**
 * The panels in a dock (dockview): docked, tabbed, folded, maximized and floated, and kept as one arrangement.
 *
 * A dock panel's content is a `<slot>` of `<app-shell>` (WB-DD-1): the panels stay the shell's children, as `mount-ui`
 * puts them, and docking moves the slots, never the panels. Only this folder imports dockview (WB-DD-13): were it to
 * go, this folder and `app-shell.ts` change, and nothing else.
 */
import {
  createDockview,
  themeLight,
  type DockviewApi,
  type DockviewGroupPanel,
  type IDockviewPanel,
  type SerializedDockview,
} from 'dockview';
import type { TemplateResult } from 'lit';
import { foldingRow, keptSizes, type Grid, type Kept } from './grid.js';
import { GroupActions, LaTab, SlotContent, type Part } from './parts.js';
import { DOCK_THEME_CLASS, TAB_ROW_HEIGHT } from './theme.js';

/** What the dock asks of the shell it lies in. */
export interface DockHost {
  /** A panel's content: the element the tests know, holding the panel's slots (WB-DD-1, WB-DD-4). */
  content(id: string): TemplateResult;
  /**
   * A panel's tab: its label, and its badge with what is read for it (WB-14); `undefined` for an id the shell doesn't
   * know (a module's, not added yet).
   */
  label(id: string): { label: string; badge?: string; said?: string } | undefined;
  /** Whether a panel is a tab under the views, la-gram's or a module's. */
  isTab(id: string): boolean;
  /** Something in the dock changed: a tab opened, a group folded, hidden, maximized, the arrangement, its size. */
  changed(): void;
  /** The shell's own part of the record, kept with the dock's. */
  keep(): unknown;
}

/** The default arrangement (WB-1): what the first start takes from the shell's old keys (WB-DD-7, migration). */
export interface DockDefaults {
  /** The tabs under the views, in order. */
  readonly tabs: readonly string[];
  readonly openTab: string;
  readonly tabsFolded: boolean;
  readonly modelWidth: number;
  readonly paletteWidth: number;
  readonly rdfWidth: number;
  readonly tabsHeight: number;
}

/** What makes a dock: where its record is kept, and how small each panel may be (WB-9). */
export interface DockOptions {
  /** The record's `localStorage` key (WB-DD-7). */
  readonly key: string;
  /** The default arrangement, and the panels the dock holds of la-gram's own. */
  readonly defaults: DockDefaults;
  /** The least width and height of a panel's group, by panel; a group keeps its panels' largest. */
  readonly least: Readonly<Record<string, { readonly width?: number; readonly height?: number }>>;
}

/** Where a panel taken out of the dock goes back (WB-DD-6): its group and place among the tabs, or its floating box. */
export type HiddenPlace =
  | { readonly group: string; readonly index: number; readonly open: boolean; readonly instead?: string }
  | { readonly floating: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } };

/** The arrangement, kept per browser (WB-DD-7). */
export interface DockRecord {
  readonly version: number;
  /** Dockview's own form (`api.toJSON()`), with no group maximized. */
  readonly dock: SerializedDockview;
  /** Folded groups, by id, each with the height it unfolds to (WB-DD-5): dockview keeps no constraints. */
  readonly folded: Record<string, number>;
  /** Panels taken out of a group they shared, or out of a floating group, with where they go back (WB-DD-6). */
  readonly hidden: Record<string, HiddenPlace>;
  /** The shell's own part. */
  readonly shell?: unknown;
}

export const RECORD_VERSION = 1;
/** Written this long after the last change, and at `pagehide` (WB-DD-7). */
const SAVE_DELAY = 300;
/** The least height a group unfolds to. */
const UNFOLD_MIN = 120;
/** A group's least size when none of its panels says one: dockview's own. */
const LEAST = { width: 100, height: 100 };
/** No limit: what dockview takes for "unbounded" (it ignores `undefined`). */
const UNBOUNDED = Number.MAX_SAFE_INTEGER;
/** A floating panel's least size when floated by ⧉. */
const FLOAT_LEAST = { width: 320, height: 240 };

/**
 * A group's size to keep, along the way it keeps it. One that `yields` takes it where there is room, and gives way,
 * down to its least, where the others' sizes and the views' least leave it less.
 */
type Held = Map<DockviewGroupPanel, { kept: Kept; size: number; yields?: boolean }>;

/**
 * The size a group has of its own: in the grid, along the way it keeps it (`keptSizes`), its other way being the
 * views' or the dock's; floating, both ways.
 */
type OwnSize = Partial<Record<Kept, number>>;

/**
 * A user's drag under way: the sizes before it, the group its drop splits, the size of its own the group dragged from
 * had, for a drop at the workspace's edge, and the panels opened in each group.
 */
interface Dragged {
  readonly kept: Held;
  readonly split: string | undefined;
  readonly edge: OwnSize | undefined;
  readonly opened: ReadonlyMap<string, readonly string[]>;
}

/** A group's constraints, all four set: dockview's explicit ones can be changed, never taken off. */
interface Constraints {
  minimumWidth: number;
  maximumWidth: number;
  minimumHeight: number;
  maximumHeight: number;
}

/** The dock: one dockview, in the element the shell places in its shadow root, holding today's frame by default. */
export class Dock {
  /** The dock's element: the shell places it, and the dock fills it. */
  readonly element = document.createElement('div');
  readonly api: DockviewApi;
  /** Every part drawn from the shell's state: contents, tabs, a group's buttons. */
  readonly parts = new Set<Part>();
  /**
   * Whether the dock has been laid out at its element's size, as its `ResizeObserver` reports it: until then nothing in
   * it is on screen, and a panel told it is would lay itself out in no room (the Graph's Cytoscape throws then).
   */
  drawn = false;
  /** Whether a record was kept but could not be restored, so the default was put instead (WB-DD-7). */
  readonly restoreFailed: boolean;
  /** The shell's part of the record restored, if any. */
  readonly keptShell: unknown;

  /** Folded groups, by id, with the height each unfolds to (WB-DD-5). */
  private readonly folded = new Map<string, number>();
  /** Groups la-gram hid, each holding one panel (WB-DD-6). */
  private readonly hiddenGroups = new Set<string>();
  /** Panels taken out of a group they shared, or out of a floating group, with where they go back (WB-DD-6). */
  private readonly hiddenPanels = new Map<string, HiddenPlace>();
  /** Each group's constraints as last set, by id. */
  private readonly constraints = new Map<string, string>();
  /** The panels opened in each group, by group id, the last first: a panel taken out opens the one before it. */
  private readonly opened = new Map<string, string[]>();
  /** Each group's watch on the panel opened in it, by group id. */
  private readonly groupWatches = new Map<string, () => void>();
  /** The other groups' sizes when one was maximized, put back when it is restored. */
  private beforeMaximize: Held | undefined;
  /** The groups the maximized group folds with, by id, as they were: maximized, the grid cannot be read (WB-5). */
  private maximizedRow: string[] | undefined;
  /**
   * A drop about to be made: the sizes as they are, the group it splits (a drop on its edge, where it shares its room
   * with the panel dropped), and at the workspace's edge, the size of its own the group dragged from has. Read as the
   * drop begins: a drop at the workspace's edge makes its group before the move (dockview's `orthogonalize`), which
   * has squeezed the other groups by the time the move begins.
   */
  private dropping: Omit<Dragged, 'opened'> | undefined;
  /** While a user's drag changes the arrangement: what `Dragged` says. */
  private dragged: Dragged | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** While held (narrow), the record is not written: the side panels are hidden for the window, not by the user. */
  private recordHeld = false;
  /** While the dock is being made, or a change is under way, nothing is said. */
  private quiet = true;
  private readonly disposers: Array<() => void> = [];
  /** Disposed: the record was written then, and is written no more (`save`); disposed again, nothing is done. */
  private disposed = false;

  constructor(
    readonly host: DockHost,
    private readonly options: DockOptions,
  ) {
    this.element.className = 'dock';
    this.api = createDockview(this.element, {
      theme: { ...themeLight, name: 'la-gram', className: `${themeLight.className} ${DOCK_THEME_CLASS}`, gap: 0 },
      createComponent: ({ id }) => new SlotContent(id, this),
      defaultTabComponent: 'la-gram',
      createTabComponent: () => new LaTab(this),
      createRightHeaderActionComponent: (group) => new GroupActions(this, group),
      // No menu: dockview's free items include Pop out, which la-gram doesn't offer (WB-DD-11).
      getTabContextMenuItems: () => [],
      floatingGroupBounds: 'boundedWithinViewport',
      // A floating window is moved by its tab row's empty part, as a docked group is, not by a blank bar (WB-DD-10).
      floatingGroupDragHandle: 'tabbar',
      proportionalLayout: false,
      // The dock is laid out by la-gram, which keeps the panels' sizes (WB-DD-16), not by dockview's own observer.
      disableAutoResizing: true,
    });
    const kept = readRecord(options.key);
    const record = kept && 'record' in kept ? kept.record : undefined;
    // The grid has no size until laid out, and sizes given before are lost: it is laid out first, at the size the
    // record was kept at, or the window's, and at its own size once drawn, the views taking the difference.
    const size = record ? { width: record.dock.grid.width, height: record.dock.grid.height } : nominalSize();
    this.api.layout(Math.max(1, size.width), Math.max(1, size.height), true);
    const restored = record !== undefined && this.restoreRecord(record);
    if (!restored) this.defaultArrangement(options.defaults);
    // A record kept but of another form, broken, or refused by dockview gives the default, and that is said (WB-7).
    this.restoreFailed = kept !== undefined && !restored;
    this.keptShell = restored ? record?.shell : undefined;
    this.listen();
    this.quiet = false;
    this.markGroups();
  }

  // ── Making and keeping the arrangement (WB-1, WB-DD-7) ────────────────

  /** Today's frame (WB-1): the tree left, the views, the tabs under them, the palette and the RDF panel right. */
  private defaultArrangement(d: DockDefaults): void {
    const api = this.api;
    // Made where every default size fits beside the views' least, the RDF panel's too though it is hidden: held in less
    // room, some would be squeezed to their least. Then laid out at the dock's size, the views taking the difference.
    const { width, height } = api;
    const least = this.options.least['views'] ?? {};
    api.layout(
      Math.max(width, d.modelWidth + d.paletteWidth + d.rdfWidth + (least.width ?? LEAST.width)),
      Math.max(height, d.tabsHeight + (least.height ?? LEAST.height)),
    );
    const views = api.addPanel({ id: 'views', component: 'views', title: 'Views' });
    // The views take no tabs and have no tab row; their edges take drops (WB-DD-15).
    views.group.header.hidden = true;
    views.group.locked = true;
    const model = api.addPanel({ id: 'model', component: 'model', title: this.title('model'), position: { referencePanel: 'views', direction: 'left' } });
    const [first, ...rest] = d.tabs;
    let tabs: DockviewGroupPanel | undefined;
    if (first) {
      tabs = api.addPanel({ id: first, component: first, title: this.title(first), position: { referencePanel: 'views', direction: 'below' } }).group;
      for (const id of rest) {
        api.addPanel({ id, component: id, title: this.title(id), position: { referenceGroup: tabs, direction: 'within' }, inactive: true });
      }
    }
    // Absolute positions, at the dock's right edge: full height. Dockview types `direction` there as an object.
    const right = { direction: 'right' as never };
    const palette = api.addPanel({ id: 'palette', component: 'palette', title: this.title('palette'), position: right });
    const rdf = api.addPanel({ id: 'rdf', component: 'rdf', title: this.title('rdf'), position: right });
    this.applyConstraints();
    // A group added at an absolute position shares the row out evenly (dockview's `Sizing.Distribute`): the sizes are
    // set once all are in, the views taking what is left.
    const sizes: Held = new Map([
      [model.group, { kept: 'width', size: d.modelWidth }],
      [palette.group, { kept: 'width', size: d.paletteWidth }],
      [rdf.group, { kept: 'width', size: d.rdfWidth }],
    ]);
    if (tabs) sizes.set(tabs, { kept: 'height', size: d.tabsHeight });
    this.holdAt(sizes);
    api.getPanel(d.openTab)?.api.setActive();
    views.api.setActive();
    // The RDF panel is hidden until opened (Req 11.5a), at its width.
    this.hiddenGroups.add(rdf.group.id);
    this.keepingSizes(() => rdf.group.api.setVisible(false));
    if (d.tabsFolded && first) this.fold(first, true);
    this.keepingSizes(() => api.layout(width, height));
  }

  /** The kept arrangement; `false` when it could not be restored (WB-DD-7). */
  private restoreRecord(record: DockRecord): boolean {
    try {
      // Anything dockview refuses throws, and dockview empties the dock (WB-DD-7).
      this.api.fromJSON(record.dock);
      // A record without the views is no arrangement la-gram can use.
      if (!this.panel('views')) throw new Error('no views');
      if (this.api.hasMaximizedGroup()) this.api.exitMaximizedGroup();
      for (const group of this.api.groups) if (group.api.location.type === 'grid' && !group.api.isVisible) this.hiddenGroups.add(group.id);
      for (const [id, height] of Object.entries(record.folded)) {
        if (this.api.groups.some((g) => g.id === id) && typeof height === 'number') this.folded.set(id, height);
      }
      for (const [id, place] of Object.entries(record.hidden)) {
        if (!this.panel(id) && isPlace(place)) this.hiddenPanels.set(id, place);
      }
      // la-gram's own panels the record has not, as after an update that added one: at their default place.
      for (const id of ['model', 'palette', 'rdf', ...this.options.defaults.tabs]) {
        if (!this.panel(id) && !this.hiddenPanels.has(id)) this.addAtDefault(id);
      }
      this.applyConstraints();
      return true;
    } catch {
      this.api.clear();
      this.folded.clear();
      this.hiddenGroups.clear();
      this.hiddenPanels.clear();
      this.constraints.clear();
      return false;
    }
  }

  /** The default arrangement again, with the tree and the palette shown (WB-8); a module's tabs with la-gram's. */
  reset(moduleTabs: readonly string[] = []): void {
    this.quietly(() => {
      if (this.api.hasMaximizedGroup()) this.api.exitMaximizedGroup();
      this.beforeMaximize = undefined;
      this.api.clear();
      this.folded.clear();
      this.hiddenGroups.clear();
      this.hiddenPanels.clear();
      this.constraints.clear();
      const d = this.options.defaults;
      // At the dock's size: it is laid out at it after.
      this.defaultArrangement({ ...d, tabs: [...d.tabs, ...moduleTabs.filter((id) => !d.tabs.includes(id))] });
    });
    this.onChange();
  }

  /** Written after {@link SAVE_DELAY} without a change, and at `pagehide`. */
  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY);
  }

  /**
   * The record, written now. Not while held (narrow) or while a group is maximized: a reload starts restored (WB-5).
   * Nor once disposed: it was written then, the dock's last, and nothing of dockview disposed is read after.
   */
  save(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.disposed || this.recordHeld || this.api.hasMaximizedGroup()) return;
    const dock = this.api.toJSON();
    const record: DockRecord = {
      version: RECORD_VERSION,
      dock,
      folded: Object.fromEntries(this.folded),
      hidden: Object.fromEntries(this.hiddenPanels),
      shell: this.host.keep(),
    };
    try {
      globalThis.localStorage?.setItem(this.options.key, JSON.stringify(record));
    } catch {
      /* not kept: fine */
    }
  }

  /**
   * While held, the record is not written: a write due is made first, so that the last change is kept. Released, it is
   * written soon, once the shell has put back what it held for.
   */
  holdRecord(held: boolean): void {
    if (held === this.recordHeld) return;
    if (held) this.flushSave();
    this.recordHeld = held;
    if (!held) this.scheduleSave();
  }

  /** A write due made now: before the record is held or a group maximized, which would skip it. */
  private flushSave(): void {
    if (this.saveTimer !== undefined) this.save();
  }

  // ── Listening ─────────────────────────────────────────────────────────

  private listen(): void {
    const api = this.api;
    this.disposers.push(
      disposable(api.onDidLayoutChange(() => this.onChange())),
      disposable(api.onDidActivePanelChange(() => this.onChange())),
      disposable(
        api.onDidMaximizedGroupChange((e) => {
          // Restored by dockview itself (a drop), not by `restore()`: the other groups' sizes are put back all the same.
          if (!e.isMaximized && !api.hasMaximizedGroup() && this.beforeMaximize) {
            const kept = this.beforeMaximize;
            this.beforeMaximize = undefined;
            this.holdAt(kept);
          }
          this.onChange();
        }),
      ),
      // A user's drag (a tab or a group dropped, or floated with Shift) moves room as dockview does: what a group leaving
      // frees goes to the last group of its row, the tree say, rather than to the views. The sizes before it are held
      // after it, as la-gram's own changes hold them (WB-DD-16). Dockview tags its API's changes `api`: la-gram's own.
      disposable(
        api.onWillDrop((e) => {
          const data = e.getData();
          // Something not dockview's dropped (a file) moves nothing.
          const kept = this.quiet || !data ? undefined : this.measure();
          const dropping = kept && {
            kept,
            split: e.kind === 'content' && e.position !== 'center' ? e.group?.id : undefined,
            edge: e.kind === 'edge' && data ? this.ownSize(data.groupId, kept) : undefined,
          };
          this.dropping = dropping;
          // Dockview moves what is dropped before it returns, or not at all (a tab dropped where it was): read later,
          // the sizes would undo what was done since.
          if (dropping) {
            queueMicrotask(() => {
              if (this.dropping === dropping) this.dropping = undefined;
            });
          }
        }),
      ),
      disposable(
        api.onWillMutateLayout((e) => {
          const dropping = this.dropping;
          this.dropping = undefined;
          if (e.origin === 'user' && !this.quiet) {
            this.dragged = {
              kept: dropping?.kept ?? this.measure(),
              split: dropping?.split,
              edge: dropping?.edge,
              opened: new Map(this.opened),
            };
          }
        }),
      ),
      disposable(
        api.onDidMutateLayout(() => {
          const dragged = this.dragged;
          this.dragged = undefined;
          if (dragged) this.keepAfterDrag(dragged);
        }),
      ),
      disposable(api.onDidAddGroup((group) => this.watchGroup(group))),
      disposable(api.onDidRemoveGroup((group) => {
        this.folded.delete(group.id);
        this.hiddenGroups.delete(group.id);
        this.constraints.delete(group.id);
        this.opened.delete(group.id);
        this.groupWatches.get(group.id)?.();
        this.groupWatches.delete(group.id);
      })),
      () => {
        for (const off of this.groupWatches.values()) off();
        this.groupWatches.clear();
      },
    );
    for (const group of api.groups) this.watchGroup(group);
    // The dock follows its element's size, the views taking the difference (WB-DD-16).
    const resized = new ResizeObserver(() => this.fitToElement());
    resized.observe(this.element);
    this.disposers.push(() => resized.disconnect());
    // Delete and Backspace on a tab would close its panel, with no check (dockview's `_closeTab`): stopped (Req 11.6).
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.composedPath().some((t) => t instanceof HTMLElement && t.classList.contains('dv-tab'))) e.stopPropagation();
    };
    // A double-click on the empty part of a tab row maximizes or restores its group (WB-DD-9).
    const onDblClick = (e: MouseEvent): void => {
      const row = e.composedPath().find((t): t is HTMLElement => t instanceof HTMLElement && t.classList.contains('dv-void-container'));
      const group = row && this.api.groups.find((g) => g.element.contains(row));
      const open = group?.activePanel?.id;
      if (!group || !open) return;
      if (group.api.isMaximized()) this.restore();
      else this.maximize(open);
    };
    // Dockview's groups, contents and tabs take the focus (`tabIndex`), and it focuses them itself: a key then comes
    // from them rather than from the page, and la-gram's own (copy and paste, Ctrl+F) miss it. They take none, as
    // nothing around the panels did in the grid (WB-DD-17).
    const unfocusable = (): void => {
      for (const el of this.element.querySelectorAll<HTMLElement>('[tabindex]')) {
        if ([...el.classList].some((c) => c.startsWith('dv-')) && !el.closest('.dock-part')) el.removeAttribute('tabindex');
      }
    };
    const focusWatch = new MutationObserver(unfocusable);
    focusWatch.observe(this.element, { subtree: true, childList: true, attributes: true, attributeFilter: ['tabindex'] });
    unfocusable();
    const onPageHide = (): void => this.save();
    this.element.addEventListener('keydown', onKeyDown, true);
    this.element.addEventListener('dblclick', onDblClick);
    globalThis.addEventListener?.('pagehide', onPageHide);
    this.disposers.push(
      () => focusWatch.disconnect(),
      () => this.element.removeEventListener('keydown', onKeyDown, true),
      () => this.element.removeEventListener('dblclick', onDblClick),
      () => globalThis.removeEventListener?.('pagehide', onPageHide),
    );
  }

  /** The panels opened in a group noted, the last first, from the one open now. */
  private watchGroup(group: DockviewGroupPanel): void {
    if (this.groupWatches.has(group.id)) return;
    const note = (id: string | undefined): void => {
      if (id) this.opened.set(group.id, [id, ...(this.opened.get(group.id) ?? []).filter((other) => other !== id)]);
    };
    note(group.activePanel?.id);
    const watch = group.api.onDidActivePanelChange((e) => note(e.panel?.id));
    this.groupWatches.set(group.id, () => watch.dispose());
  }

  /** Laid out at its element's size, once drawn and as it changes, the views taking the difference (WB-DD-16). */
  private fitToElement(): void {
    const { clientWidth, clientHeight } = this.element;
    if (clientWidth === 0 || clientHeight === 0) return;
    const first = !this.drawn;
    if (!first && clientWidth === this.api.width && clientHeight === this.api.height) return;
    // Maximized, the other groups are hidden: their sizes come back on restore, the views taking any difference then.
    if (this.api.hasMaximizedGroup()) this.api.layout(clientWidth, clientHeight);
    else this.keepingSizes(() => this.api.layout(clientWidth, clientHeight));
    this.drawn = true;
    if (first) this.onChange();
  }

  /** Something changed: the groups marked, the parts drawn again, the shell told, the record written soon. */
  private onChange(): void {
    if (this.quiet) return;
    this.quietly(() => this.applyConstraints());
    this.markGroups();
    this.refresh();
    this.host.changed();
    this.scheduleSave();
  }

  /**
   * A change of several steps, said once when done: a click in the dock (a tab, a group's button) as well as a call
   * from the shell. Said step by step, a listener would hear a tab opened while its group was still folded.
   */
  private changing(change: () => void): void {
    this.quietly(change);
    this.onChange();
  }

  /** A change made with nothing said until it is done. */
  private quietly(change: () => void): void {
    const was = this.quiet;
    this.quiet = true;
    try {
      change();
    } finally {
      this.quiet = was;
    }
  }

  /** Each group marked with what it holds and whether it is folded: a folded group draws no content (WB-DD-5). */
  private markGroups(): void {
    for (const group of this.api.groups) {
      group.element.classList.toggle('la-folded', this.folded.has(group.id));
      group.element.dataset['panels'] = group.panels.map((p) => p.id).join(' ');
    }
  }

  /** Each part drawn again from the shell's state: contents, tabs, buttons. */
  refresh(): void {
    for (const part of [...this.parts]) part.refresh();
  }

  // ── Sizes (WB-DD-16, WB-9) ────────────────────────────────────────────

  /** A group's constraints: its panels' least sizes, the views' for theirs; folded, held at its tab row (WB-DD-5). */
  private constraintsOf(group: DockviewGroupPanel): Constraints {
    const least = (side: 'width' | 'height'): number =>
      Math.max(LEAST[side], ...group.panels.map((p) => this.options.least[p.id]?.[side] ?? 0));
    if (this.folded.has(group.id)) {
      const row = this.rowHeight(group);
      return { minimumWidth: least('width'), maximumWidth: UNBOUNDED, minimumHeight: row, maximumHeight: row };
    }
    return { minimumWidth: least('width'), maximumWidth: UNBOUNDED, minimumHeight: least('height'), maximumHeight: UNBOUNDED };
  }

  /** Every group's constraints, where they changed or `force`d (after a size was held). */
  private applyConstraints(force: Iterable<DockviewGroupPanel> = []): void {
    const forced = new Set(force);
    for (const group of this.api.groups) {
      const constraints = this.constraintsOf(group);
      const key = JSON.stringify(constraints);
      if (!forced.has(group) && this.constraints.get(group.id) === key) continue;
      this.constraints.set(group.id, key);
      group.api.setConstraints(constraints);
    }
  }

  /** A folded group's height: its tab row's. */
  private rowHeight(group: DockviewGroupPanel): number {
    return group.element.querySelector<HTMLElement>('.dv-tabs-and-actions-container')?.offsetHeight || TAB_ROW_HEIGHT;
  }

  private viewsGroup(): DockviewGroupPanel | undefined {
    return this.panel('views')?.group;
  }

  /** The grid as dockview serializes it: its public form. Never while a group is maximized, which it undoes to read. */
  private grid(): Grid | undefined {
    return this.api.hasMaximizedGroup() ? undefined : (this.api.toJSON().grid as unknown as Grid);
  }

  /** The size each group beside the views keeps now, along the way it keeps it (`keptSizes`). */
  private measure(except: ReadonlySet<string> = new Set()): Held {
    const grid = this.grid();
    const views = this.viewsGroup();
    const held: Held = new Map();
    if (!grid || !views) return held;
    for (const [id, kept] of keptSizes(grid, views.id)) {
      const group = this.api.groups.find((g) => g.id === id);
      if (!group || except.has(id)) continue;
      held.set(group, { kept, size: kept === 'width' ? group.api.width : group.api.height });
    }
    return held;
  }

  /**
   * Groups held at sizes, the views taking the difference: each held in turn (its least and most size the one given),
   * so that what holding one moves goes to a group not held yet, then to the views; then each let go, to its own
   * constraints. Dockview gives what a change frees or takes to the last group in a row, and no option says otherwise.
   */
  private holdAt(held: Held): void {
    if (held.size === 0) return;
    this.quietly(() => {
      const inGrid = (group: DockviewGroupPanel): boolean =>
        this.api.groups.includes(group) && group.api.location.type === 'grid';
      for (const [group, { kept, size, yields }] of held) {
        if (!inGrid(group)) continue;
        const own = this.constraintsOf(group);
        const least = yields ? Math.min(size, kept === 'width' ? own.minimumWidth : own.minimumHeight) : size;
        group.api.setConstraints(
          kept === 'width' ? { minimumWidth: least, maximumWidth: size } : { minimumHeight: least, maximumHeight: size },
        );
      }
      // Given less, one that yields grows to its size, taking from the views down to their least: its constraints only
      // bound it, and the others are held by now.
      for (const [group, { kept, size, yields }] of held) {
        if (!yields || !inGrid(group) || (kept === 'width' ? group.api.width : group.api.height) >= size) continue;
        group.api.setSize(kept === 'width' ? { width: size } : { height: size });
      }
      this.applyConstraints([...held.keys()].filter((g) => this.api.groups.includes(g)));
    });
  }

  /**
   * A change that moves room, the other groups keeping their sizes and the views taking the difference (WB-DD-16):
   * the window resized, a group hidden, shown, floated or docked at an edge. A group the change brings into the grid
   * (shown again, docked) keeps the size the change gave it: dockview takes its room from the last groups of its row,
   * and holding the others at theirs would take it back from the group last in the row.
   */
  private keepingSizes(change: () => void, kept: Held = this.measure()): void {
    const before = new Set([...this.measure().keys()].map((g) => g.id));
    this.quietly(change);
    const held: Held = new Map(kept);
    for (const [group, size] of this.measure()) if (!before.has(group.id) && !held.has(group)) held.set(group, size);
    this.holdAt(held);
  }

  /**
   * After a user's drag, each group keeps the size it had along the way it keeps it, but the group a drop split, which
   * shares its room with the panel dropped as the drop's overlay showed. A group the drag made keeps the size it was
   * given, or what the others leave of it. Made by a drop at the workspace's edge, it is as big across that edge as
   * the group dragged from was of its own (`ownSize`): a tab from under the views as high as its row, a side panel as
   * wide as it was, a floating one as its window. Dockview gives it an equal share of the workspace, half of it for a
   * first group at an edge; it keeps that where the group dragged from had no size of its own that way. The views
   * take the difference (WB-DD-16).
   *
   * A group whose open panel was dragged away opens the one opened in it before, as when la-gram takes one out
   * (`openedBefore`): dockview's choice would be the panel it used last, a tab added unopened among them.
   */
  private keepAfterDrag({ kept, split, edge, opened }: Dragged): void {
    const now = this.measure();
    const held: Held = new Map();
    // Held first, a group the drag made gives way to those held after it (`holdAt`).
    for (const [group, size] of now) {
      if (!kept.has(group)) held.set(group, { kept: size.kept, size: edge?.[size.kept] ?? size.size, yields: true });
    }
    for (const [group, size] of kept) if (group.id !== split && now.get(group)?.kept === size.kept) held.set(group, size);
    this.holdAt(held);
    for (const group of this.api.groups) {
      const before = opened.get(group.id) ?? [];
      if (before.length === 0 || group.panels.some((p) => p.id === before[0])) continue;
      const next = before.map((id) => group.panels.find((p) => p.id === id)).find((p) => p !== undefined);
      if (next && group.activePanel !== next) next.api.setActive();
    }
  }

  /** A panel's group set to a size, the others keeping theirs and the views taking the difference. */
  setSize(id: string, size: { width?: number; height?: number }): void {
    const group = this.panel(id)?.group;
    if (!group || group.api.location.type !== 'grid' || this.hiddenGroups.has(group.id) || this.folded.has(group.id)) return;
    const held = this.measure(new Set([group.id]));
    if (size.width !== undefined) held.set(group, { kept: 'width', size: size.width });
    else if (size.height !== undefined) held.set(group, { kept: 'height', size: size.height });
    this.changing(() => this.holdAt(held));
  }

  /** A panel's group's size now: its width and height. */
  sizeOf(id: string): { width: number; height: number } | undefined {
    const group = this.panel(id)?.group;
    return group ? { width: group.api.width, height: group.api.height } : undefined;
  }

  /**
   * The size a group has of its own (`OwnSize`), from the sizes measured (`kept`): folded, the height it unfolds to
   * (WB-DD-5); floating, its window's box, as dockview sets it on the window. The group in it is laid out at that box
   * only once drawn: until then, it says 100 × 0.
   */
  private ownSize(groupId: string, kept: Held): OwnSize | undefined {
    const group = this.api.groups.find((g) => g.id === groupId);
    if (!group) return undefined;
    if (group.api.location.type === 'floating') {
      const box = group.element.closest<HTMLElement>('.dv-resize-container')?.style;
      const [width, height] = [Number.parseFloat(box?.width ?? ''), Number.parseFloat(box?.height ?? '')];
      return { ...(width > 0 ? { width } : {}), ...(height > 0 ? { height } : {}) };
    }
    const own = kept.get(group);
    if (!own) return undefined;
    return own.kept === 'width' ? { width: own.size } : { height: this.folded.get(group.id) ?? own.size };
  }

  // ── Panels ────────────────────────────────────────────────────────────

  private panel(id: string): IDockviewPanel | undefined {
    return this.api.getPanel(id);
  }

  private title(id: string): string {
    return this.host.label(id)?.label ?? id;
  }

  /** The panels in the dock now, by id. */
  ids(): string[] {
    return this.api.panels.map((p) => p.id);
  }

  /** Whether the panel is in the dock and not hidden by la-gram (WB-DD-6). */
  isShown(id: string): boolean {
    const panel = this.panel(id);
    return panel !== undefined && !this.hiddenGroups.has(panel.group.id);
  }

  /** Whether its tab is the open one in its group, shown or not, folded or not. */
  isOpen(id: string): boolean {
    const panel = this.panel(id);
    return panel !== undefined && panel.group.activePanel === panel;
  }

  /**
   * Whether the panel is on screen: the dock drawn, its tab open, its group shown and not folded, and no other group
   * maximized over it. A floating group lies over a maximized one.
   */
  isVisible(id: string): boolean {
    const panel = this.panel(id);
    if (!this.drawn || !panel || panel.group.activePanel !== panel) return false;
    const group = panel.group;
    if (this.hiddenGroups.has(group.id) || this.folded.has(group.id)) return false;
    const maximized = this.maximizedGroup();
    return maximized === undefined || maximized === group || group.api.location.type === 'floating';
  }

  /** Shown or hidden in place (WB-DD-6): alone in its group, the group is hidden; sharing one, it is taken out. */
  setShown(id: string, shown: boolean): void {
    if (shown === this.isShown(id)) return;
    this.changing(() => {
      // Over a maximized group, nothing is shown or hidden: it is restored first, and the others are in sight.
      if (this.api.hasMaximizedGroup()) this.restore();
      const panel = this.panel(id);
      if (shown) {
        if (panel) {
          const group = panel.group;
          this.hiddenGroups.delete(group.id);
          // Shown again at the size it had: dockview keeps it while hidden.
          this.keepingSizes(() => group.api.setVisible(true));
        } else {
          const place = this.hiddenPanels.get(id);
          this.hiddenPanels.delete(id);
          this.addBack(id, place);
        }
        return;
      }
      if (!panel) return;
      const group = panel.group;
      if (group.panels.length === 1 && group.api.location.type === 'grid') {
        this.hiddenGroups.add(group.id);
        this.keepingSizes(() => group.api.setVisible(false));
      } else if (group.api.location.type === 'floating' && group.panels.length === 1) {
        const box = this.boxOf(group);
        this.hiddenPanels.set(id, { floating: box });
        this.api.removePanel(panel);
      } else {
        const open = group.activePanel === panel;
        const index = group.panels.indexOf(panel);
        const next = open ? this.openedBefore(group, panel) : undefined;
        this.api.removePanel(panel, { removeEmptyGroup: false });
        if (next && group.activePanel !== next) next.api.setActive();
        this.hiddenPanels.set(id, { group: group.id, index, open, ...(open && group.activePanel ? { instead: group.activePanel.id } : {}) });
      }
    });
  }

  /**
   * The panel to open in a group when its open one is taken out: the one opened in it before, else its first.
   * Dockview's own choice is the panel it used last, and a tab added unopened counts as used there: a module's tab
   * added would open in place of the one the user had open.
   */
  private openedBefore(group: DockviewGroupPanel, panel: IDockviewPanel): IDockviewPanel | undefined {
    const others = group.panels.filter((p) => p !== panel);
    const before = (this.opened.get(group.id) ?? []).map((id) => others.find((p) => p.id === id)).find((p) => p !== undefined);
    return before ?? others[0];
  }

  /** A floating group's box, in the dock's pixels. */
  private boxOf(group: DockviewGroupPanel): { x: number; y: number; width: number; height: number } {
    const dock = this.element.getBoundingClientRect();
    const box = group.element.getBoundingClientRect();
    return { x: Math.round(box.left - dock.left), y: Math.round(box.top - dock.top), width: Math.round(box.width), height: Math.round(box.height) };
  }

  /**
   * A panel back where it was taken out: in its group at its place among the tabs, opened if it was open and the tab
   * opened in its stead still is; in its floating box; or, its group gone, at its default place.
   */
  private addBack(id: string, place: HiddenPlace | undefined): void {
    const title = this.title(id);
    if (place && 'floating' in place) {
      const { x, y, width, height } = place.floating;
      this.api.addPanel({ id, component: id, title, floating: { x, y, width, height } });
      return;
    }
    const group = place && this.api.groups.find((g) => g.id === place.group);
    if (!place || !group) {
      this.addAtDefault(id);
      return;
    }
    const instead = group.activePanel?.id;
    const open = place.open && (place.instead === undefined || place.instead === instead);
    this.api.addPanel({ id, component: id, title, position: { referenceGroup: group, direction: 'within', index: place.index }, inactive: !open });
  }

  /** A panel at its default place: the tree at the dock's left edge, a side panel at its right, a tab with the tabs. */
  private addAtDefault(id: string): void {
    const title = this.title(id);
    const d = this.options.defaults;
    if (id === 'model' || id === 'palette' || id === 'rdf') {
      const direction = (id === 'model' ? 'left' : 'right') as never;
      const kept = this.measure();
      const panel = this.api.addPanel({ id, component: id, title, position: { direction } });
      kept.set(panel.group, { kept: 'width', size: id === 'model' ? d.modelWidth : id === 'palette' ? d.paletteWidth : d.rdfWidth });
      this.holdAt(kept);
      return;
    }
    const sibling = this.tabsGroup(id);
    if (sibling) {
      this.api.addPanel({ id, component: id, title, position: { referenceGroup: sibling, direction: 'within' }, inactive: true });
      return;
    }
    const kept = this.measure();
    const panel = this.api.addPanel({ id, component: id, title, position: { referencePanel: 'views', direction: 'below' } });
    kept.set(panel.group, { kept: 'height', size: d.tabsHeight });
    this.holdAt(kept);
  }

  /** The group a tab goes in: the one holding *Properties*, or any shown group of tabs under the views in the grid. */
  private tabsGroup(except: string): DockviewGroupPanel | undefined {
    const shownTabs = this.api.panels.filter(
      (p) => p.id !== except && this.host.isTab(p.id) && p.group.api.location.type === 'grid' && !this.hiddenGroups.has(p.group.id),
    );
    return (shownTabs.find((p) => p.id === 'properties') ?? shownTabs[0])?.group;
  }

  /** Its tab opened, its group unfolded; a group la-gram hid is shown first. */
  open(id: string): void {
    const panel = this.panel(id);
    if (!panel) return;
    this.changing(() => {
      if (this.hiddenGroups.has(panel.group.id)) this.setShown(id, true);
      if (panel.group.activePanel !== panel) panel.api.setActive();
      if (this.isFolded(id)) this.fold(id, false);
    });
  }

  /**
   * A module's tab, now that the module has added it (WB-DD-7): back at its place if the dock kept one, opened if it
   * was open; otherwise with the other tabs under the views.
   */
  addTab(id: string): void {
    const panel = this.panel(id);
    this.changing(() => {
      if (panel) {
        panel.api.setTitle(this.title(id));
        if (this.hiddenGroups.has(panel.group.id)) this.setShown(id, true);
      } else if (this.hiddenPanels.has(id)) {
        const place = this.hiddenPanels.get(id);
        this.hiddenPanels.delete(id);
        this.addBack(id, place);
      } else {
        this.addAtDefault(id);
      }
    });
  }

  /** A module's tab taken away: hidden in place, so that it comes back there (WB-7). */
  removeTab(id: string): void {
    this.setShown(id, false);
  }

  /**
   * The modules have started: a panel kept in the record that no module has added is hidden in place, until one does
   * (WB-DD-7). Until now it held its place, so that the tab opened in it stayed open.
   */
  settle(): void {
    this.changing(() => {
      for (const panel of [...this.api.panels]) {
        if (panel.id !== 'views' && !this.host.label(panel.id)) this.setShown(panel.id, false);
      }
    });
  }

  // ── Folding (WB-DD-5) ────────────────────────────────────────────────

  isFolded(id: string): boolean {
    const panel = this.panel(id);
    return panel !== undefined && this.folded.has(panel.group.id);
  }

  /**
   * The groups that fold with this panel's: its row, under a group above or under it; none for the views. Maximized,
   * the maximized group's row as it was, so that folding it puts it back (WB-5), and none for the others.
   */
  private row(id: string): DockviewGroupPanel[] | undefined {
    const group = this.panel(id)?.group;
    const views = this.viewsGroup();
    if (!group || !views || id === 'views' || group.api.location.type !== 'grid') return undefined;
    const maximized = this.maximizedGroup();
    const ids = maximized ? (maximized === group ? this.maximizedRow : undefined) : foldingRowOf(this.grid(), group.id, views.id);
    return ids?.map((g) => this.api.groups.find((x) => x.id === g)).filter((g): g is DockviewGroupPanel => g !== undefined);
  }

  /** Whether the panel's group folds: it does when folded, or when a group lies above or under it. */
  canFold(id: string): boolean {
    return this.isFolded(id) || this.row(id) !== undefined;
  }

  /** Its group folded to its tab row, with the groups beside it, or unfolded to the height it had (WB-DD-5). */
  fold(id: string, folded: boolean): void {
    const panel = this.panel(id);
    if (!panel || folded === this.isFolded(id)) return;
    this.changing(() => {
      // Folding a maximized group restores it (WB-5).
      if (folded && this.api.hasMaximizedGroup()) this.restore();
      // Unfolding, the row folded with it; were the arrangement changed meanwhile, the group alone.
      const row = folded ? this.row(id) : (this.row(id)?.filter((g) => this.folded.has(g.id)) ?? [panel.group]);
      if (!row || row.length === 0) return;
      const others = this.measure(new Set(row.map((g) => g.id)));
      if (folded) {
        const height = Math.max(UNFOLD_MIN, panel.group.api.height);
        for (const group of row) this.folded.set(group.id, height);
        this.keepingSizes(() => this.applyConstraints(row), others);
      } else {
        const height = this.folded.get(panel.group.id) ?? UNFOLD_MIN;
        for (const group of row) this.folded.delete(group.id);
        this.keepingSizes(() => {
          this.applyConstraints(row);
          panel.group.api.setSize({ height });
        }, others);
      }
    });
  }

  // ── Maximizing and floating (WB-DD-9, WB-DD-10) ───────────────────────

  private maximizedGroup(): DockviewGroupPanel | undefined {
    return this.api.hasMaximizedGroup() ? this.api.groups.find((g) => g.api.isMaximized()) : undefined;
  }

  /** The panel whose group is maximized, if any: its open tab. */
  maximized(): string | undefined {
    return this.maximizedGroup()?.activePanel?.id;
  }

  /** Whether the panel's group is maximized. */
  isMaximized(id: string): boolean {
    const group = this.panel(id)?.group;
    return group !== undefined && this.maximizedGroup() === group;
  }

  /** Its group over the whole dock, its tab open; maximizing unfolds it. A floating group isn't maximized. */
  maximize(id: string): void {
    const panel = this.panel(id);
    if (!panel || panel.group.api.location.type !== 'grid') return;
    this.changing(() => {
      // One group at a time: another maximized is put back first, the others at their sizes, so the grid can be read.
      if (this.api.hasMaximizedGroup() && !this.isMaximized(id)) this.restore();
      if (this.hiddenGroups.has(panel.group.id)) this.setShown(id, true);
      if (this.isFolded(id)) this.fold(id, false);
      if (panel.group.activePanel !== panel) panel.api.setActive();
      if (this.isMaximized(id)) return;
      this.beforeMaximize = this.measure();
      this.maximizedRow = this.row(id)?.map((g) => g.id);
      // Maximized, the record is not written: a change just made is written first.
      this.flushSave();
      this.api.maximizeGroup(panel);
    });
  }

  /** The maximized group put back, the others at the sizes they had. */
  restore(): void {
    if (!this.api.hasMaximizedGroup()) return;
    const kept = this.beforeMaximize ?? new Map();
    this.beforeMaximize = undefined;
    this.changing(() => this.keepingSizes(() => this.api.exitMaximizedGroup(), kept));
  }

  /** Floated over the workspace: the panel, or its group when it is alone there. The views never float. */
  float(id: string): void {
    const panel = this.panel(id);
    if (!panel || id === 'views' || panel.group.api.location.type !== 'grid') return;
    this.changing(() => {
      if (this.api.hasMaximizedGroup()) this.restore();
      if (this.isFolded(id)) this.fold(id, false);
      const group = panel.group;
      const box = { width: Math.max(FLOAT_LEAST.width, group.api.width), height: Math.max(FLOAT_LEAST.height, group.api.height) };
      const kept = this.measure(new Set([group.id]));
      this.keepingSizes(() => this.api.addFloatingGroup(group.panels.length === 1 ? group : panel, box), kept);
    });
  }

  /** Whether the panel floats. */
  isFloating(id: string): boolean {
    return this.panel(id)?.group.api.location.type === 'floating';
  }

  /**
   * The record written, then the dock let go: its listeners, the window's `pagehide` among them, and dockview's, whose
   * drop targets it keeps for every page. Either would keep the dock, its host and what the panels show from being
   * collected once la-gram is taken off the page.
   */
  dispose(): void {
    if (this.disposed) return;
    this.save();
    this.disposed = true;
    for (const off of this.disposers.splice(0)) off();
    this.api.dispose();
  }
}

/** The groups a group folds with in a grid (`foldingRow`); none where there is no grid to read. */
function foldingRowOf(grid: Grid | undefined, group: string, views: string): string[] | undefined {
  return grid ? foldingRow(grid, group, views) : undefined;
}

/** The window's size less the toolbar's row: where the dock will be, before it is drawn. */
function nominalSize(): { width: number; height: number } {
  return { width: globalThis.innerWidth || 1280, height: Math.max(1, (globalThis.innerHeight || 800) - 44) };
}

function isPlace(value: unknown): value is HiddenPlace {
  if (typeof value !== 'object' || value === null) return false;
  const place = value as Record<string, unknown>;
  if ('floating' in place) {
    const box = place['floating'] as Record<string, unknown> | null;
    return typeof box === 'object' && box !== null && ['x', 'y', 'width', 'height'].every((k) => typeof box[k] === 'number');
  }
  return typeof place['group'] === 'string' && typeof place['index'] === 'number' && typeof place['open'] === 'boolean';
}

/**
 * The kept record: `undefined` when there is none, `broken` when one is kept that is not of this form or cannot be
 * read (WB-DD-7).
 */
export function readRecord(key: string): { record: DockRecord } | { broken: true } | undefined {
  let text: string | null | undefined;
  try {
    text = globalThis.localStorage?.getItem(key);
  } catch {
    return undefined; /* storage unavailable (private mode, sandbox): nothing kept */
  }
  if (!text) return undefined;
  try {
    const record = JSON.parse(text) as Partial<DockRecord>;
    if (record.version !== RECORD_VERSION || typeof record.dock !== 'object' || record.dock === null) return { broken: true };
    const grid = (record.dock as Partial<SerializedDockview>).grid;
    if (typeof grid !== 'object' || grid === null || typeof grid.width !== 'number' || typeof grid.height !== 'number') return { broken: true };
    return {
      record: {
        version: RECORD_VERSION,
        dock: record.dock,
        folded: typeof record.folded === 'object' && record.folded !== null ? record.folded : {},
        hidden: typeof record.hidden === 'object' && record.hidden !== null ? record.hidden : {},
        shell: record.shell,
      },
    };
  } catch {
    return { broken: true };
  }
}

function disposable(d: { dispose(): void }): () => void {
  return () => d.dispose();
}
