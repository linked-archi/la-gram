/**
 * The views in a dock of their own (WB-DD-14, Req 24): any number of panes, each a dock panel with a tab named after
 * its view, dragged by that tab beside, under or among another pane's tabs. `<la-views>` lies in the views panel,
 * under the canvas toolbar, which stays one over all the panes. Each place — a dockview group — shows its tabs, one
 * pane too, and ends in ＋, which asks `mount-ui` for the list of views (Req 24.4, 24.11; VT-DD-2, VT-DD-3). A tab's
 * right-click menu closes it, the other tabs of its place, or those to its right (Req 24.15, VT-DD-20).
 *
 * A pane's content is a `<slot>` of `<la-views>` (WB-DD-1): the pane stays its child, as `mount-ui` appends it, and
 * docking moves the slot. Every pane is rendered (dockview's `always`): one whose tab is not open is hidden where it is,
 * at its size, and never taken out of the page, so its diagram-js keeps its drawing and its listeners.
 *
 * Panels and panes don't mix: this is not the panels' dock (`dock.ts`), and dockview refuses a drop from another dock.
 *
 * The panes are kept per model, with *Sync selection*, in a record of their own (WB-23), restored when that model opens
 * again. Only this folder imports dockview (WB-DD-13).
 *
 * Full screen (Req 24.16, VT-DD-23): a double-click on a view's tab or on the empty part of a place's tab row, or ⤢ at
 * the row's right end, asks `mount-ui` for the views over the whole workspace, the panels hidden, and that place shown
 * alone among the views — dockview's maximized group, here as in the panels' dock. *⊞ All places* shows every place
 * again, still full screen; ⤡, Esc or a double-click on the place alone puts everything back.
 */
import {
  createDockview,
  themeLight,
  type DockviewApi,
  type DockviewGroupPanel,
  type GroupPanelPartInitParameters,
  type IContentRenderer,
  type IDockviewPanel,
  type IHeaderActionsRenderer,
  type ITabRenderer,
  type IWatermarkRenderer,
  type SerializedDockview,
  type TabPartInitParameters,
} from 'dockview';
import { LitElement, css, html, nothing, render, unsafeCSS } from 'lit';
import { customElement } from 'lit/decorators.js';
import { DOCK_CSS, DOCK_THEME_CLASS } from './theme.js';
import { LaTabMenu, type TabMenuAction, type TabMenuEntry } from './tab-menu.js';

/** Where a pane opens, from the pane in use (WB-21): beside it, under it, or as a tab in its group. */
export type PaneSide = 'beside' | 'below' | 'tab';

/** Where the panes are kept (WB-23); the editing session's are its own, as its arrangement is (Req 11.16). */
export const VIEWS_KEY = 'la-gram:views';
export const SESSION_VIEWS_KEY = 'la-gram:session-views';

/** The split's keys before the dock: *Sync selection* is read once into the record; then the three are removed. */
const OLD_SYNC_SELECTION_KEY = 'la-gram:split-sync-selection';
const OLD_KEYS = ['la-gram:split-orientation', 'la-gram:split-share', OLD_SYNC_SELECTION_KEY] as const;

const RECORD_VERSION = 1;
/** The models whose panes are kept, the last split first: one split after these forgets the oldest. */
export const KEPT_MODELS = 10;
/** Written this long after the last change, and at `pagehide`, as the panels' record is (WB-DD-7). */
const SAVE_DELAY = 300;
/** How far an arrow key moves a divider between panes: a share of its row or column (Req 24.2, WB-24). */
export const KEY_STEP = 0.05;

/** The class on the dock's element that carries the panes' look, over the panels' (`DOCK_THEME_CLASS`). */
const VIEWS_THEME_CLASS = 'la-gram-views';

/** One model's panes, as dockview keeps them: each pane's view is among its `params`. */
interface KeptPanes {
  readonly model: string;
  readonly dock: SerializedDockview;
}

/** The record (WB-23): *Sync selection*, and the panes of the models last split, the last first. */
interface ViewsRecord {
  readonly version: number;
  readonly syncSelection: boolean;
  readonly models: readonly KeptPanes[];
}

/** The panes kept for a model: each pane's id and view, and the one in use. `dock` is for {@link LaViews.restore}. */
export interface KeptArrangement {
  readonly panes: ReadonlyArray<{ readonly id: string; readonly view: string }>;
  readonly inUse: string | undefined;
  readonly dock: unknown;
}

/** What `<la-views>` says. */
export interface LaViewsEventMap {
  /** A pane was put in use from the dock: its tab pressed, or dropped somewhere. */
  'pane-use': CustomEvent<{ id: string }>;
  /** A pane's × was pressed, or its tab middle-clicked: `mount-ui` closes it. */
  'pane-close': CustomEvent<{ id: string }>;
  /** A place's ＋ was pressed (Req 24.11): `mount-ui` opens the list of views under `anchor`, for that place. */
  'view-list': CustomEvent<ViewListRequest>;
  /** The number of places changed, by la-gram or by a drag (Req 24.1): `mount-ui` shows whether the views are split. */
  'places-change': CustomEvent<{ count: number }>;
  /**
   * A pane's tab became the open one in its place — pressed, moved, or another tab of its place closed — by la-gram or
   * by the person: `mount-ui` brings the pane up to date (VT-DD-12).
   */
  'pane-shown': CustomEvent<{ id: string }>;
  /**
   * Full screen asked for (Req 24.16, VT-DD-23): on a place — a double-click on its tabs, or its ⤢ — or ended, `place`
   * left out — ⤡, or a double-click on the place shown alone. `mount-ui` maximizes the views, then shows that place
   * alone (`showAlone`), or restores them.
   */
  'full-screen': CustomEvent<FullScreenRequest>;
}

/** Where the list of views is asked for: the place, by its id, and its ＋, under which the list opens. */
export interface ViewListRequest {
  readonly place: string;
  readonly anchor: HTMLElement;
}

/** Full screen asked for on a place, by its id, or, with none, ended. */
export interface FullScreenRequest {
  readonly place?: string;
}

@customElement('la-views')
export class LaViews extends LitElement {
  static override styles = [
    unsafeCSS(DOCK_CSS),
    css`
      :host {
        display: block;
        position: relative;
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
      }
      .views-dock {
        position: absolute;
        inset: 0;
      }
      /* The panes' tab rows are lower than the panels' (Req 24.4): a pane's tab names its view, with its ×. A group
         whose pane is not in use shows its open tab in the text's colour; only the pane in use's is in the accent. */
      .${unsafeCSS(VIEWS_THEME_CLASS)} {
        --dv-tabs-and-actions-container-height: 28px;
        --dv-tabs-and-actions-container-font-size: 12px;
        --dv-inactivegroup-visiblepanel-tab-color: var(--la-text);
      }
      /* A pane's content: its slot, the pane filling it. */
      .pane-part {
        display: flex;
        width: 100%;
        height: 100%;
      }
      /* A pane whose tab is not open, clipped away whole where it is, at its size (WB-DD-14): dockview only makes it
         invisible, which an outline drawn visible — a selection's, a mark's — escapes, as does a diagram's SVG that
         takes the pointer whatever its visibility. */
      .pane-part.pane-hidden {
        clip-path: inset(50%);
      }
      /* What a pane opens over itself — diagram-js's menus, placed fixed at the pointer — reaches past it, over the
         panes and panels beside it, as with one pane before the panes were docked (Req 24.3, WB-DD-14). Dockview's
         overlay, where it draws a pane, contains its paint, is transformed for the GPU and stacks on its own: the
         menus were cut at the pane's edge, placed from its corner, and under a pane drawn after it. */
      .dv-render-overlay {
        contain: none;
        transform: none;
        will-change: auto;
        isolation: auto;
        z-index: auto;
      }
      ::slotted(*) {
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
      }
      .pane-tab-part {
        display: flex;
        align-items: center;
        height: 100%;
        max-width: 280px;
      }
      .pane-tab {
        border: 0;
        border-bottom: 2px solid transparent;
        background: none;
        font: inherit;
        height: 100%;
        box-sizing: border-box;
        padding: 0 4px 0 12px;
        color: inherit;
        cursor: pointer;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .pane-tab:last-child {
        padding-right: 12px;
      }
      /* The pane in use (Req 24.3): its tab in the accent colour. */
      .dv-groupview.dv-active-group .dv-tab.dv-active-tab .pane-tab {
        font-weight: 600;
      }
      .dv-groupview.dv-active-group .dv-tab.dv-active-tab .pane-tab-part {
        box-shadow: inset 0 -2px 0 var(--la-accent);
      }
      .pane-close {
        flex: none;
        border: 0;
        background: none;
        font: inherit;
        font-size: 15px;
        line-height: 1;
        padding: 2px 6px;
        margin-right: 4px;
        border-radius: 4px;
        color: var(--la-text-muted);
        cursor: pointer;
      }
      .pane-close:hover {
        color: var(--la-text);
        background: var(--la-tab-row-hover);
      }
      .pane-tab-copy {
        padding: 0 8px;
      }
      /* ＋ after a place's tabs (Req 24.11, VT-DD-3): as high as the row, and square. */
      .pane-open-part {
        display: flex;
        height: 100%;
      }
      .pane-open {
        flex: none;
        width: 28px;
        height: 100%;
        border: 0;
        background: none;
        font: inherit;
        font-size: 16px;
        line-height: 1;
        color: var(--la-text-muted);
        cursor: pointer;
      }
      .pane-open:hover,
      .pane-open[aria-expanded='true'] {
        color: var(--la-text);
        background: var(--la-tab-row-hover);
      }
      /* ⤢ ⤡ at the right end of a place's tab row, *⊞ All places* before ⤡ (Req 24.16, VT-DD-23): as high as the row,
         ⤡ in the accent colour, as the panels' ⤢ is when maximized. */
      .pane-full-part {
        display: flex;
        height: 100%;
      }
      .pane-full {
        flex: none;
        min-width: 28px;
        height: 100%;
        border: 0;
        background: none;
        font: inherit;
        font-size: 15px;
        line-height: 1;
        padding: 0 6px;
        color: var(--la-text-muted);
        cursor: pointer;
        white-space: nowrap;
      }
      .pane-full[data-action='all'] {
        font-size: 12px;
        padding: 0 8px;
      }
      .pane-full:hover {
        color: var(--la-text);
        background: var(--la-tab-row-hover);
      }
      .pane-full[aria-pressed='true'] {
        color: var(--la-accent);
      }
      /* The dividers between panes take the keys (WB-24): focused, in the accent. */
      .dv-sash:focus-visible {
        background-color: var(--la-accent);
        outline: none;
      }
    `,
  ];

  /** Where the record is kept: set before the first pane, to the editing session's own there. */
  recordKey = VIEWS_KEY;

  private readonly dockElement = document.createElement('div');
  private readonly api: DockviewApi;
  /** Each pane's tab, drawn again as the panes change: the last pane has no ×. */
  readonly tabs = new Set<PaneTab>();
  private record: ViewsRecord | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private modelIri: string | undefined;
  /** While above 0, nothing is said or kept: la-gram's own changes, a model opening. */
  private quiet = 0;
  /** How many places there were when last said (`places-change`). */
  private places = 0;
  /** The tab Tab reaches in a place, by the place's id, where ← → Home End moved it from the open tab (VT-DD-11). */
  private readonly stops = new Map<string, string>();
  /** A tab's menu, while one is open (Req 24.15): one at a time. */
  private menu: LaTabMenu | undefined;
  /** Each place's ⤢ ⤡ and *⊞ All places*, drawn again as full screen begins, ends or shows another place alone. */
  readonly fullScreenParts = new Set<FullScreenActions>();
  /** Whether the views are full screen (Req 24.16): the workbench has them maximized, as `mount-ui` says. */
  private full = false;
  /** Whether a change was not kept while a place was shown alone: it is kept once every place is shown again. */
  private keptLater = false;
  /** The dock's size as the place now alone was shown alone: the others keep the sizes they had then (`endAlone`). */
  private aloneAt: { width: number; height: number } | undefined;
  private readonly disposers: Array<() => void> = [];

  constructor() {
    super();
    this.dockElement.className = 'views-dock';
    this.api = createDockview(this.dockElement, {
      theme: { ...themeLight, name: 'la-gram-views', className: `${themeLight.className} ${DOCK_THEME_CLASS} ${VIEWS_THEME_CLASS}`, gap: 0 },
      createComponent: ({ id }) => new PaneContent(id, () => this.say('pane-shown', id)),
      defaultTabComponent: 'la-gram-pane',
      createTabComponent: () => new PaneTab(this),
      // ＋ right after the place's last tab shown (VT-DD-3): dockview lays out tabs, left actions, then the void.
      createLeftHeaderActionComponent: (group) => new OpenViewButton(this, group),
      // ⤢ ⤡ at the row's right end, after the void, as the panels have theirs (VT-DD-23).
      createRightHeaderActionComponent: (group) => new FullScreenActions(this, group),
      createWatermarkComponent: () => new NoWatermark(),
      // No menu of dockview's: its free items include Pop out and closing without la-gram (WB-DD-11). A tab's menu is
      // la-gram's own (`openTabMenu`, VT-DD-20).
      getTabContextMenuItems: () => [],
      // A pane is never taken out of the page: a tab not open is hidden, at its size (WB-DD-14).
      defaultRenderer: 'always',
      // The views stay among the views: none floats (WB-DD-10).
      disableFloatingGroups: true,
      // The window resized, each pane keeps its share of the room.
      proportionalLayout: true,
    });
    this.listen();
  }

  override render() {
    return html`${this.dockElement}`;
  }

  // ── The panes (WB-20, WB-21) ───────────────────────────────────────────

  /**
   * A pane in the dock, its element slotted: the first anywhere; else opened from the pane `from`, as `side` says —
   * beside it or under it, taking half its room as a tab dropped on that edge would, or as a tab in its place, right
   * after it (Req 24.12, VT-DD-5). It is the dock's active pane, as the pane in use is — but a tab opened `behind`
   * (Req 24.15): its place's open tab and the dock's active pane stay as they are.
   */
  addPane(id: string, element: HTMLElement, options: { title: string; view?: string; from?: string; side?: PaneSide; behind?: boolean }): void {
    this.slotPane(id, element);
    const params = options.view ? { view: options.view } : {};
    const from = options.from ? this.api.getPanel(options.from) : undefined;
    this.quietly(() => {
      if (!from) {
        this.api.addPanel({ id, component: 'pane', title: options.title, params });
        return;
      }
      const side = options.side ?? 'beside';
      const behind = side === 'tab' && options.behind === true;
      // A tab after the one it is opened from, not last in the row: the view one was in stays beside the new one.
      const after = side === 'tab' ? { index: from.group.panels.indexOf(from) + 1 } : {};
      const panel = this.api.addPanel({
        id,
        component: 'pane',
        title: options.title,
        params,
        position: { referencePanel: from, direction: 'within', ...after },
        ...(side === 'tab' && !behind ? {} : { inactive: true }),
      });
      // Moved out of the group as a drop moves a tab, the new group takes half the pane's room (dockview's
      // `Sizing.Split`), the other panes keeping theirs; added beside it, the whole row would share out evenly.
      if (side !== 'tab') panel.api.moveTo({ group: from.group, position: side === 'below' ? 'bottom' : 'right' });
      if (!behind) panel.api.setActive();
    });
    this.refresh();
    this.scheduleSave();
  }

  /** A pane's element slotted where the dock draws it: a pane the dock holds already, restored (WB-23). */
  slotPane(id: string, element: HTMLElement): void {
    element.slot = id;
    if (element.parentNode !== this) this.append(element);
  }

  /**
   * A pane out of the dock; `mount-ui` disposes of its element, and puts in use the pane it chooses (Req 24.4,
   * VT-DD-6). Left to itself, dockview would make the closed tab's place the active one, and open the tab it chose
   * there, with no word to `mount-ui`: the record would keep a pane in use that is not.
   */
  removePane(id: string): void {
    const panel = this.api.getPanel(id);
    // Dockview passes `skipSetActiveGroup` on to the group at run time, though its API does not declare it.
    const remove = this.api.removePanel.bind(this.api) as (panel: IDockviewPanel, options: { skipSetActiveGroup: boolean }) => void;
    const alone = this.alone;
    // Its place going with it, dockview shows every place as it takes the place out (its grid's `removeView`): they are
    // shown first, each at its size (`endAlone`), and the one shown alone, still there, is shown alone again (Req 24.16).
    if (alone !== undefined && panel?.group.panels.length === 1) this.endAlone();
    if (panel) this.quietly(() => remove(panel, { skipSetActiveGroup: true }));
    const still = alone === undefined ? undefined : this.api.getGroup(alone)?.activePanel;
    if (still && this.alone === undefined && this.api.groups.length > 1) this.makeAlone(still);
    this.refresh();
    this.scheduleSave();
  }

  /** A pane's tab, its view's name, and the view it shows, which the record keeps (WB-23). */
  setPane(id: string, pane: { title: string; view: string | undefined }): void {
    const panel = this.api.getPanel(id);
    if (!panel) return;
    if (panel.title !== pane.title) panel.api.setTitle(pane.title);
    const params = (panel.params ?? {}) as { view?: unknown };
    if (pane.view && params.view !== pane.view) {
      panel.api.updateParameters({ view: pane.view });
      this.scheduleSave();
    }
  }

  /**
   * The pane in use (WB-22): the dock's active pane, its tab in the accent colour, its tab open. A place shown alone,
   * full screen, is the pane in use's: a pane of another place put in use — a view named, open there — shows its place
   * alone instead (Req 24.16).
   */
  usePane(id: string): void {
    const panel = this.api.getPanel(id);
    if (!panel) return;
    // A pane of another place put in use, its place is shown alone instead: every place shown first, each at its size
    // (`endAlone`), as dockview would show them putting it in use; its place alone once it is in use, as dockview,
    // putting another place in use, says the open tab of the place it leaves is shown, hidden or not.
    const alone = this.alone;
    const elsewhere = alone !== undefined && alone !== panel.group.id;
    if (elsewhere) this.endAlone();
    if (this.api.activePanel !== panel) this.quietly(() => panel.api.setActive());
    if (elsewhere) this.makeAlone(panel);
  }

  /** Whether a pane's tab is the open one in its group. */
  isOpen(id: string): boolean {
    const panel = this.api.getPanel(id);
    return panel !== undefined && panel.group.activePanel === panel;
  }

  /**
   * Whether a pane is shown, as dockview says to its content: its tab the open one in its place. One not shown waits to
   * be brought up to date until it is (`pane-shown`, VT-DD-12); one not in the dock is not shown.
   */
  isShown(id: string): boolean {
    return this.api.getPanel(id)?.api.isVisible ?? false;
  }

  /**
   * Whether Tab reaches a pane's tab (VT-DD-11): one tab per place — the one ← → Home End moved to, else the open one.
   * Every tab is drawn by this one rule, so a tab drawn again, renamed or opened, leaves its place neither two stops
   * nor none.
   */
  isStop(id: string): boolean {
    const panel = this.api.getPanel(id);
    if (!panel) return false;
    const { group } = panel;
    const moved = this.stops.get(group.id);
    const stop = moved !== undefined && group.panels.some((p) => p.id === moved) ? moved : group.activePanel?.id;
    return stop === id;
  }

  /** Tab's stop in a pane's place moved to its tab — by ← → Home End — or, a tab having opened, to the open tab. */
  moveStop(id: string, to: 'here' | 'open'): void {
    const place = this.placeOf(id);
    if (place === undefined) return;
    if (to === 'here') this.stops.set(place, id);
    else this.stops.delete(place);
    this.refresh();
  }

  /** Whether two panes share a group, as tabs. */
  sameGroup(a: string, b: string): boolean {
    const first = this.api.getPanel(a);
    return first !== undefined && first.group === this.api.getPanel(b)?.group;
  }

  /** The panes in the dock, by id: its groups in their order, and each group's tabs in theirs. */
  paneIds(): string[] {
    return this.api.groups.flatMap((group) => group.panels.map((panel) => panel.id));
  }

  // ── The places (Req 24.1, VT-DD-7) ─────────────────────────────────────

  /** How many places the panes are in — dockview's groups: the views are split while there is more than one. */
  get placeCount(): number {
    return this.api.groups.length;
  }

  /** The place a pane is in, by its group's id. */
  placeOf(id: string): string | undefined {
    return this.api.getPanel(id)?.group.id;
  }

  /** The pane whose tab is open in a place. */
  openTabOf(place: string): string | undefined {
    return this.api.getGroup(place)?.activePanel?.id;
  }

  /** The panes of a place, in their tabs' order. */
  panesOf(place: string): string[] {
    return this.api.getGroup(place)?.panels.map((panel) => panel.id) ?? [];
  }

  /**
   * *All tabs in one place* (Req 24.1, VT-DD-7): the tabs of every other place moved, in order, after those of the
   * pane in use's place, none closed. The pane in use stays in use, its tab open: dockview opens a moved place's open
   * tab in the place it joins.
   */
  join(inUse: string): void {
    const panel = this.api.getPanel(inUse);
    if (!panel) return;
    const target = panel.group;
    this.quietly(() => {
      for (const group of this.api.groups.filter((g) => g !== target)) {
        group.api.moveTo({ group: target, position: 'center', skipSetActive: true });
      }
      panel.api.setActive();
    });
    this.refresh();
    this.scheduleSave();
  }

  // ── Full screen (Req 24.16, VT-DD-23) ──────────────────────────────────

  /**
   * Whether the views are full screen, over the whole workspace, the panels hidden: `mount-ui` says so as the workbench
   * has the views maximized. Ended, a place shown alone is shown with the others again.
   */
  get fullScreen(): boolean {
    return this.full;
  }

  set fullScreen(on: boolean) {
    if (on === this.full) return;
    this.full = on;
    if (!on) {
      this.endAlone();
      this.keepWhatChanged();
    }
    this.refreshFullScreen();
  }

  /** The place shown alone, full screen, by its id; none while every place is shown. */
  get alone(): string | undefined {
    return this.api.hasMaximizedGroup() ? this.api.groups.find((g) => g.api.isMaximized())?.id : undefined;
  }

  /**
   * Full screen, a place shown alone — its open tab put in use, as a press on it does, so that what acts on the view in
   * use acts on the one in sight — or, with none given, every place shown again. Nothing while not full screen, and no
   * place alone where there is one place: nothing else would be hidden.
   */
  showAlone(place?: string): void {
    if (!this.full) return;
    const open = place === undefined ? undefined : this.api.getGroup(place)?.activePanel;
    const target = open && this.api.groups.length > 1 ? open : undefined;
    // Another place alone is shown with the others first, each at its size: dockview, putting the open tab in use,
    // would show them as they are now.
    if (this.alone !== target?.group.id) this.endAlone();
    if (target) {
      this.choose(target.id);
      if (!target.group.api.isMaximized()) this.makeAlone(target);
    } else {
      this.keepWhatChanged();
    }
    this.refreshFullScreen();
  }

  /**
   * A place's tabs double-clicked: not full screen, full screen asked for on that place; full screen with every place
   * shown, that place alone; that place alone, or the only one, full screen ended.
   */
  toggleFullScreen(place: string): void {
    if (!this.full) this.askFullScreen(place);
    else if (this.api.groups.length > 1 && this.alone !== place) this.showAlone(place);
    else this.askFullScreen(undefined);
  }

  /** Full screen asked of `mount-ui`, on a place, or ended: the workbench maximizes and restores the views (WB-DD-3). */
  askFullScreen(place: string | undefined): void {
    this.dispatchEvent(new CustomEvent('full-screen', { detail: (place === undefined ? {} : { place }) satisfies FullScreenRequest }));
  }

  /** Each place's ⤢ ⤡ and *⊞ All places* drawn again. */
  private refreshFullScreen(): void {
    for (const part of this.fullScreenParts) part.refresh();
  }

  /**
   * A pane's place shown alone (dockview's maximized group), the dock laid out at its size now first: the views have
   * just been laid over the workspace, of which dockview hears in the next frame. What changed is kept first, every
   * place in sight: nothing is while one is alone (`scheduleSave`).
   */
  private makeAlone(panel: IDockviewPanel): void {
    this.keepWhatChanged();
    this.flush();
    const size = this.sizeNow();
    this.quietly(() => {
      this.api.layout(size.width, size.height);
      this.api.maximizeGroup(panel);
    });
    this.aloneAt = size;
  }

  /**
   * Every place shown again, as each was before one was shown alone. Dockview keeps the places it hides at their sizes
   * while the one alone takes all the dock gains or loses — the views laid over the workspace, the window resized — and
   * shows them at those sizes: the dock is laid out at its size then, every place shown, then at its size now, the
   * places sharing it as they shared it then (VT-DD-23).
   */
  private endAlone(): void {
    if (!this.api.hasMaximizedGroup()) return;
    const now = this.sizeNow();
    const then = this.aloneAt ?? now;
    this.aloneAt = undefined;
    this.quietly(() => {
      this.api.layout(then.width, then.height);
      this.api.exitMaximizedGroup();
      this.api.layout(now.width, now.height);
    });
  }

  /**
   * The dock's size now, as its element has it: dockview hears of a change from its `ResizeObserver`, in the next
   * frame. As last laid out, while the element has none: hidden, or not laid out (jsdom).
   */
  private sizeNow(): { width: number; height: number } {
    const [width, height] = [Math.round(this.dockElement.clientWidth), Math.round(this.dockElement.clientHeight)];
    return width > 0 && height > 0 ? { width, height } : { width: this.api.width, height: this.api.height };
  }

  // ── Kept per model (WB-23) ─────────────────────────────────────────────

  /**
   * The model the panes are of, which they are kept under. Set to nothing while another model opens, so that what
   * closes then is not kept as that model's: a change due for the last one is kept first.
   */
  get model(): string | undefined {
    return this.modelIri;
  }

  set model(iri: string | undefined) {
    if (iri === this.modelIri) return;
    if (this.saveTimer !== undefined) this.save();
    this.modelIri = iri;
  }

  /** *Sync selection* (Req 24.8): on unless switched off, kept with the panes. */
  get syncSelection(): boolean {
    return this.readRecord().syncSelection;
  }

  set syncSelection(on: boolean) {
    this.writeRecord({ ...this.readRecord(), syncSelection: on });
  }

  /** The panes kept for a model, if any: each with its view, and the one that was in use. */
  kept(model: string): KeptArrangement | undefined {
    const entry = this.readRecord().models.find((m) => m.model === model);
    if (!entry) return undefined;
    const panes = Object.values(entry.dock.panels ?? {}).flatMap((panel) => {
      const view = (panel?.params as { view?: unknown } | undefined)?.view;
      return typeof panel?.id === 'string' && typeof view === 'string' ? [{ id: panel.id, view }] : [];
    });
    return panes.length > 0 ? { panes, inUse: activePaneOf(entry.dock), dock: entry.dock } : undefined;
  }

  /**
   * The arrangement kept put back, in place of the panes there are; `false` if dockview refuses it, the panes as they
   * were. The panes it holds are `mount-ui`'s to make and slot.
   */
  restore(kept: KeptArrangement): boolean {
    const before = this.api.toJSON();
    let restored = true;
    this.quietly(() => {
      try {
        // Anything dockview refuses throws, and dockview empties the dock (WB-DD-7).
        this.api.fromJSON(kept.dock as SerializedDockview);
      } catch {
        restored = false;
        try {
          this.api.fromJSON(before);
        } catch {
          this.api.clear();
        }
      }
    });
    this.refresh();
    return restored;
  }

  /** The record, written now if a change is due: before the page goes, and when `mount-ui` is disposed. */
  flush(): void {
    if (this.saveTimer !== undefined) this.save();
  }

  /** The panes kept soon as they are now, under the model: once a model's panes are settled. */
  keep(): void {
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.quiet > 0 || !this.modelIri) return;
    // A place shown alone, full screen, nothing is kept (VT-DD-23): dockview's record would keep it alone, where a
    // reload starts with every place shown, as it starts with no panel maximized (WB-5); and to read the grid, dockview
    // shows every place for a moment, the panes hidden there brought up to date for nothing (VT-DD-12). What changed
    // meanwhile is kept once every place is shown again.
    if (this.alone !== undefined) {
      this.keptLater = true;
      return;
    }
    this.keptLater = false;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY);
  }

  /** What changed while a place was shown alone, kept now that every place is shown. */
  private keepWhatChanged(): void {
    if (this.keptLater) this.scheduleSave();
  }

  private save(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const model = this.modelIri;
    if (!model) return;
    // Never a place alone in the record: what is due then — none should be, `makeAlone` writing it first — is kept with
    // the rest, later.
    if (this.alone !== undefined) {
      this.keptLater = true;
      return;
    }
    const record = this.readRecord();
    const others = record.models.filter((m) => m.model !== model);
    // One pane is no split to come back: the model opens on its view as any does, and its place goes to another's.
    const models = this.api.panels.length > 1 ? [{ model, dock: this.api.toJSON() }, ...others] : others;
    this.writeRecord({ ...record, models: models.slice(0, KEPT_MODELS) });
  }

  private readRecord(): ViewsRecord {
    if (this.record) return this.record;
    const read = parseRecord(stored(this.recordKey));
    if (read) return (this.record = read);
    // None yet: *Sync selection* as the split kept it, and the split's keys gone (WB-DD-7's migration).
    const record: ViewsRecord = { version: RECORD_VERSION, syncSelection: stored(OLD_SYNC_SELECTION_KEY) !== 'false', models: [] };
    for (const key of OLD_KEYS) unstore(key);
    this.record = record;
    return record;
  }

  private writeRecord(record: ViewsRecord): void {
    this.record = record;
    try {
      globalThis.localStorage?.setItem(this.recordKey, JSON.stringify(record));
    } catch {
      /* not kept: fine */
    }
  }

  // ── Listening ─────────────────────────────────────────────────────────

  private listen(): void {
    const api = this.api;
    this.disposers.push(
      disposable(
        api.onDidActivePanelChange((e) => {
          // A pane's tab pressed, or a pane dropped: the pane in use follows. la-gram's own changes say nothing.
          if (e.panel && e.origin === 'user' && this.quiet === 0) this.say('pane-use', e.panel.id);
          this.scheduleSave();
        }),
      ),
      disposable(
        api.onDidLayoutChange(() => {
          this.scheduleSave();
          // A tab dragged to an edge, or a place's last tab dragged among another's, changes the places with the same
          // pane in use, of which dockview says nothing: Split, the outline and *All tabs in one place* follow the
          // number of places (Req 24.1, 24.3). Said after la-gram's own changes too, which is harmless.
          const places = api.groups.length;
          if (places === this.places) return;
          this.places = places;
          // *⊞ All places* is there while there is more than one.
          this.refreshFullScreen();
          this.dispatchEvent(new CustomEvent('places-change', { detail: { count: places } }));
        }),
      ),
      disposable(api.onDidAddPanel(() => this.refresh())),
      disposable(api.onDidRemovePanel(() => this.refresh())),
      // A place shown alone, or every place again: by la-gram, or by dockview as a place comes or goes (VT-DD-23).
      disposable(api.onDidMaximizedGroupChange(() => this.refreshFullScreen())),
    );
    // Delete and Backspace on a tab would close its pane, with no word to `mount-ui` (dockview's `_closeTab`): stopped.
    // A pane closes by its ×.
    const onKeyDown = (e: KeyboardEvent): void => {
      const sash = sashOf(e);
      if (sash) {
        this.onDividerKey(e, sash);
        return;
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.composedPath().some((t) => t instanceof HTMLElement && t.classList.contains('dv-tab'))) e.stopPropagation();
    };
    // A double-click on a divider shares its row's room equally (Req 24.2, WB-24). On a view's tab, or on the empty part
    // of a place's tab row, it is full screen's (Req 24.16, VT-DD-23) — not on ×, ＋ or the row's buttons, whose two
    // clicks did their own.
    const onDblClick = (e: MouseEvent): void => {
      const sash = sashOf(e);
      if (sash) {
        shareEqually(sash);
        return;
      }
      const path = e.composedPath().filter((t): t is HTMLElement => t instanceof HTMLElement);
      if (path.some((t) => t instanceof HTMLButtonElement && !t.classList.contains('pane-tab'))) return;
      const on = path.find((t) => t.classList.contains('dv-void-container') || (t.classList.contains('dv-tab') && t.querySelector('.pane-tab[data-pane]')));
      const place = on && this.api.groups.find((g) => g.element.contains(on));
      if (place) this.toggleFullScreen(place.id);
    };
    // A right-click on a tab, or the menu key on it, opens its menu (Req 24.15, VT-DD-20): anywhere on dockview's tab,
    // its edges too. Not on a tab's copy in ∨'s list, which has no id.
    const onContextMenu = (e: MouseEvent): void => {
      const tab = e.composedPath().find((t): t is HTMLElement => t instanceof HTMLElement && t.classList.contains('dv-tab'));
      const button = tab?.querySelector<HTMLButtonElement>('.pane-tab[data-pane]');
      if (!tab || !button?.dataset.pane) return;
      e.preventDefault();
      // Opened from the keyboard, the event's point is on the focused tab, or nowhere: the menu opens under the tab.
      const box = tab.getBoundingClientRect();
      const onTab = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
      this.openTabMenu(button.dataset.pane, button, onTab && box.width > 0 ? { x: e.clientX, y: e.clientY } : undefined);
    };
    // Dockview's groups, contents and tabs take the focus, and it focuses them itself: la-gram's keys and clipboard
    // would miss what comes from them (WB-DD-17). They take none, but the dividers, which take la-gram's keys.
    const focusable = (): void => {
      for (const el of this.dockElement.querySelectorAll<HTMLElement>('[tabindex]')) {
        if (!el.classList.contains('dv-sash') && [...el.classList].some((c) => c.startsWith('dv-'))) el.removeAttribute('tabindex');
      }
      for (const sash of this.dockElement.querySelectorAll<HTMLElement>('.dv-sash')) asDivider(sash);
    };
    const focusWatch = new MutationObserver(focusable);
    focusWatch.observe(this.dockElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['tabindex', 'class'] });
    focusable();
    const onPageHide = (): void => this.flush();
    this.dockElement.addEventListener('keydown', onKeyDown, true);
    this.dockElement.addEventListener('dblclick', onDblClick);
    this.dockElement.addEventListener('contextmenu', onContextMenu);
    globalThis.addEventListener?.('pagehide', onPageHide);
    this.disposers.push(
      () => focusWatch.disconnect(),
      () => this.dockElement.removeEventListener('keydown', onKeyDown, true),
      () => this.dockElement.removeEventListener('dblclick', onDblClick),
      () => this.dockElement.removeEventListener('contextmenu', onContextMenu),
      () => globalThis.removeEventListener?.('pagehide', onPageHide),
    );
  }

  /** ← and → (↑ and ↓ between panes one above the other) move a focused divider by {@link KEY_STEP} (Req 24.2). */
  private onDividerKey(e: KeyboardEvent, sash: HTMLElement): void {
    const across = sashAxis(sash) === 'x';
    const back = across ? e.key === 'ArrowLeft' : e.key === 'ArrowUp';
    const on = across ? e.key === 'ArrowRight' : e.key === 'ArrowDown';
    if (!back && !on) return;
    e.preventDefault();
    e.stopPropagation();
    const row = sash.closest<HTMLElement>('.dv-split-view-container');
    const size = row ? (across ? row.getBoundingClientRect().width : row.getBoundingClientRect().height) : 0;
    if (size > 0) dragSash(sash, (on ? 1 : -1) * KEY_STEP * size);
  }

  /**
   * The tabs drawn again: the last pane's has no × (Req 24.4). The tab row is shown with one pane too (VT-DD-2): its
   * tab names the open view, which no list in the top bar does any more, and its ＋ opens another.
   */
  private refresh(): void {
    for (const tab of this.tabs) tab.refresh();
  }

  /** How many panes there are. */
  get paneCount(): number {
    return this.api.panels.length;
  }

  /** A pane's tab closed by its ×, or by a middle-click on it (WB-20, Req 24.4). */
  askToClose(id: string): void {
    this.say('pane-close', id);
  }

  /** A place's ＋ pressed (Req 24.11): the list of views asked for, under it. */
  askForList(place: string, anchor: HTMLElement): void {
    this.dispatchEvent(new CustomEvent('view-list', { detail: { place, anchor } satisfies ViewListRequest }));
  }

  /** A pane's tab chosen by the keyboard (Enter, Space): its pane put in use, as a press on it does. */
  choose(id: string): void {
    const panel = this.api.getPanel(id);
    if (!panel || this.api.activePanel === panel) return;
    this.quietly(() => panel.api.setActive());
    this.say('pane-use', id);
  }

  // ── A tab's menu (Req 24.15, VT-DD-20) ────────────────────────────────

  /**
   * A tab's menu opened, at `at` — the pointer — or under the tab: *Close*, but on the last tab; *Close the other tabs*
   * and *Close the tabs to the right*, those of its place, while it has any.
   */
  openTabMenu(id: string, tab: HTMLElement, at?: { x: number; y: number }): void {
    const place = this.placeOf(id);
    if (place === undefined) return;
    this.menu?.close(false);
    const tabs = this.panesOf(place);
    const entries: TabMenuEntry[] = [
      { action: 'close', label: 'Close', disabled: this.paneCount < 2 },
      { action: 'close-others', label: 'Close the other tabs', disabled: tabs.length < 2 },
      { action: 'close-right', label: 'Close the tabs to the right', disabled: tabs.indexOf(id) === tabs.length - 1 },
    ];
    const menu = new LaTabMenu();
    menu.entries = entries;
    menu.label = this.api.getPanel(id)?.title ?? '';
    menu.addEventListener('tab-menu-choose', (e) => this.closeTabs(id, (e as CustomEvent<{ action: TabMenuAction }>).detail.action));
    menu.addEventListener('tab-menu-closed', () => {
      if (this.menu === menu) this.menu = undefined;
    });
    this.menu = menu;
    menu.open(tab, at);
  }

  /**
   * What a tab's menu chose: the tab closed, or the other tabs of its place, or those to its right there, each as its ×
   * closes it, through `mount-ui` (`pane-close`), which may close none. When the pane in use, or the place's open tab,
   * is among those closed, the tab is put in use first: no other tab comes into use, to be drawn, only to close. The
   * focus, on the tab closed, goes to its place's open tab.
   */
  private closeTabs(id: string, action: TabMenuAction): void {
    const place = this.placeOf(id);
    if (place === undefined) return;
    const tabs = this.panesOf(place);
    const closing = action === 'close' ? [id] : action === 'close-others' ? tabs.filter((t) => t !== id) : tabs.slice(tabs.indexOf(id) + 1);
    if (closing.length === 0 || (action === 'close' && this.paneCount < 2)) return;
    const inUse = this.api.activePanel?.id;
    const open = this.openTabOf(place);
    if (action !== 'close' && closing.some((t) => t === inUse || t === open)) this.choose(id);
    for (const each of closing) this.askToClose(each);
    const focused = this.shadowRoot?.activeElement;
    if (focused && focused.isConnected) return;
    const to = this.api.getPanel(id) ? id : (this.openTabOf(place) ?? this.api.activePanel?.id);
    const buttons = this.shadowRoot ? [...this.shadowRoot.querySelectorAll<HTMLButtonElement>('.pane-tab[data-pane]')] : [];
    buttons.find((button) => button.dataset.pane === to)?.focus();
  }

  /** Change the dock without saying so or keeping it: la-gram's own changes, and a model opening. */
  quietly(change: () => void): void {
    this.quiet++;
    try {
      change();
    } finally {
      this.quiet--;
    }
  }

  private say(type: keyof LaViewsEventMap, id: string): void {
    this.dispatchEvent(new CustomEvent(type, { detail: { id } }));
  }

  dispose(): void {
    this.flush();
    this.menu?.close(false);
    for (const off of this.disposers.splice(0)) off();
    this.api.dispose();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'la-views': LaViews;
  }
}

/**
 * A pane's content: its slot (WB-DD-1). The pane itself stays a child of `<la-views>`. Its tab not open, the content is
 * clipped away (`pane-hidden`), not only hidden as dockview hides it; opened, `shown` is called, the dock saying so
 * (`pane-shown`, VT-DD-12).
 */
class PaneContent implements IContentRenderer {
  readonly element = document.createElement('div');
  private visibility: { dispose(): void } | undefined;

  constructor(
    readonly id: string,
    private readonly shown: () => void,
  ) {
    this.element.className = 'pane-part';
    const slot = document.createElement('slot');
    slot.name = id;
    this.element.append(slot);
  }

  init(params: GroupPanelPartInitParameters): void {
    const hide = (hidden: boolean): void => void this.element.classList.toggle('pane-hidden', hidden);
    hide(!params.api.isVisible);
    this.visibility = params.api.onDidVisibilityChange((e) => {
      hide(!e.isVisible);
      if (e.isVisible) this.shown();
    });
  }

  dispose(): void {
    this.visibility?.dispose();
  }
}

/**
 * A pane's tab (WB-20, Req 24.4): its view's name, a catalog's and a matrix's with its kind, and × (*Close this tab*) —
 * but on the last pane, which a middle-click does not close either. Dockview opens a tab on a primary button's
 * `pointerdown`, and a drag of the tab moves its pane.
 *
 * Tab reaches one tab per place (VT-DD-11): the open one and its ×; the others take the focus from ← → Home End, which
 * carry the stop along the row. With ten tabs open, Tab would otherwise stop twenty times.
 */
class PaneTab implements ITabRenderer {
  readonly element = document.createElement('div');
  private id = '';
  private title = '';
  private location: TabPartInitParameters['tabLocation'] = 'header';
  private readonly unsubscribe: Array<() => void> = [];

  constructor(private readonly views: LaViews) {
    this.element.className = 'pane-tab-part';
    // A middle-click closes the tab (Req 24.4): dockview opens and drags tabs by the primary button only. The press is
    // kept from starting the browser's autoscroll, where it has one.
    const onMouseDown = (e: MouseEvent): void => {
      if (e.button === 1 && this.location === 'header') e.preventDefault();
    };
    const onAuxClick = (e: MouseEvent): void => {
      if (e.button !== 1 || this.location !== 'header') return;
      e.preventDefault();
      if (this.views.paneCount > 1) this.views.askToClose(this.id);
    };
    this.element.addEventListener('mousedown', onMouseDown);
    this.element.addEventListener('auxclick', onAuxClick);
    this.unsubscribe.push(
      () => this.element.removeEventListener('mousedown', onMouseDown),
      () => this.element.removeEventListener('auxclick', onAuxClick),
    );
  }

  init(params: TabPartInitParameters): void {
    this.id = params.api.id;
    this.title = params.title ?? params.api.title ?? '';
    this.location = params.tabLocation;
    const title = params.api.onDidTitleChange((e) => {
      this.title = e.title;
      this.refresh();
    });
    // Its tab opened: Tab's stop in its place goes to it, from wherever ← → had moved it.
    const visibility = params.api.onDidVisibilityChange((e) => {
      if (e.isVisible) this.views.moveStop(this.id, 'open');
      else this.refresh();
    });
    this.unsubscribe.push(
      () => title.dispose(),
      () => visibility.dispose(),
    );
    this.views.tabs.add(this);
    this.refresh();
  }

  refresh(): void {
    // The overflow list draws the tab again: the copy has no hooks, so the tests find one tab per pane.
    if (this.location !== 'header') {
      render(html`<span class="pane-tab-copy">${this.title}</span>`, this.element);
      return;
    }
    const closable = this.views.paneCount > 1;
    const stop = this.views.isStop(this.id) ? '0' : '-1';
    render(
      html`<button
          class="pane-tab"
          data-pane=${this.id}
          title=${this.title}
          tabindex=${stop}
          @click=${(e: MouseEvent) => this.onClick(e)}
          @keydown=${(e: KeyboardEvent) => this.onKey(e)}
        >
          ${this.title}
        </button>
        ${closable
          ? html`<button
              class="pane-close"
              title="Close this tab"
              aria-label=${`Close ${this.title}`}
              tabindex=${stop}
              @pointerdown=${(e: Event) => e.stopPropagation()}
              @click=${(e: Event) => {
                e.stopPropagation();
                this.views.askToClose(this.id);
              }}
            >
              ×
            </button>`
          : nothing}`,
      this.element,
    );
  }

  /** A click from the keyboard (Enter, Space) has no press before it: the pane is put in use now. */
  private onClick(e: MouseEvent): void {
    if (e.detail === 0) this.views.choose(this.id);
  }

  /** ← and →, Home and End move along the row's tabs (WB-11), as the panels' tabs do, and carry its Tab stop. */
  private onKey(e: KeyboardEvent): void {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    // Alt+← and Alt+→ are Back and Forward (Req 11.11), from a focused tab too: left to the page.
    if (!keys.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const row = this.element.closest('.dv-tabs-container');
    const buttons = row ? [...row.querySelectorAll<HTMLButtonElement>('.pane-tab')] : [];
    const at = buttons.indexOf(e.currentTarget as HTMLButtonElement);
    if (at < 0) return;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : e.key === 'ArrowLeft' ? Math.max(0, at - 1) : Math.min(buttons.length - 1, at + 1);
    e.preventDefault();
    e.stopPropagation();
    const to = buttons[next];
    if (!to?.dataset.pane) return;
    this.views.moveStop(to.dataset.pane, 'here');
    to.focus();
  }

  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.views.tabs.delete(this);
    render(nothing, this.element);
  }
}

/**
 * ＋ after a place's tabs (Req 24.11, VT-DD-3): the list of views asked for, under it, to open one in that place or make
 * one there. Its press is its own, as ×'s is: pressing it puts no pane in use. Nor does it take the focus from an open
 * list's field, which would close the list before ＋'s click could close it.
 */
class OpenViewButton implements IHeaderActionsRenderer {
  readonly element = document.createElement('div');

  constructor(
    private readonly views: LaViews,
    private readonly group: DockviewGroupPanel,
  ) {
    this.element.className = 'pane-open-part';
  }

  init(): void {
    render(
      html`<button
        class="pane-open"
        title="Open a view"
        aria-label="Open a view"
        aria-haspopup="listbox"
        aria-expanded="false"
        @pointerdown=${(e: Event) => e.stopPropagation()}
        @mousedown=${(e: Event) => e.preventDefault()}
        @click=${(e: MouseEvent) => {
          e.stopPropagation();
          this.views.askForList(this.group.id, e.currentTarget as HTMLElement);
        }}
      >
        ＋
      </button>`,
      this.element,
    );
  }

  dispose(): void {
    render(nothing, this.element);
  }
}

/**
 * A place's buttons at the right end of its tab row (Req 24.16, VT-DD-23): ⤢ (*Full screen*), which asks for the views
 * over the workspace with this place alone; full screen, ⤡ (*Leave full screen*), and, on the place shown alone while
 * there are others, *⊞ All places*, which shows them all, still full screen. Its press is its own, as ＋'s is.
 */
class FullScreenActions implements IHeaderActionsRenderer {
  readonly element = document.createElement('div');

  constructor(
    private readonly views: LaViews,
    private readonly group: DockviewGroupPanel,
  ) {
    this.element.className = 'pane-full-part';
  }

  init(): void {
    this.views.fullScreenParts.add(this);
    this.refresh();
  }

  refresh(): void {
    const full = this.views.fullScreen;
    const alone = full && this.views.alone === this.group.id && this.views.placeCount > 1;
    const stop = (e: Event): void => e.stopPropagation();
    render(
      html`${alone
          ? html`<button
              class="pane-full"
              data-action="all"
              title="Show every place, still full screen"
              aria-label="All places"
              @pointerdown=${stop}
              @click=${(e: Event) => {
                e.stopPropagation();
                this.views.showAlone();
              }}
            >
              ⊞ All places
            </button>`
          : nothing}<button
          class="pane-full"
          data-action="full-screen"
          title=${full ? 'Leave full screen (Esc)' : 'Full screen: this place over the workspace'}
          aria-label=${full ? 'Leave full screen' : 'Full screen'}
          aria-pressed=${full ? 'true' : 'false'}
          @pointerdown=${stop}
          @click=${(e: Event) => {
            e.stopPropagation();
            this.views.askFullScreen(full ? undefined : this.group.id);
          }}
        >
          ${full ? '⤡' : '⤢'}
        </button>`,
      this.element,
    );
  }

  dispose(): void {
    this.views.fullScreenParts.delete(this);
    render(nothing, this.element);
  }
}

/** No watermark: the views always hold a pane. */
class NoWatermark implements IWatermarkRenderer {
  readonly element = document.createElement('div');

  init(): void {
    /* nothing to show */
  }
}

// ── The dividers between panes (Req 24.2, WB-24) ──────────────────────────

/**
 * A divider between panes, which dockview draws as a sash taking the pointer only: focusable, named and turned as
 * the split's divider was, so that its keys reach it.
 */
function asDivider(sash: HTMLElement): void {
  const vertical = sashAxis(sash) === 'x';
  if (sash.getAttribute('tabindex') !== '0') sash.setAttribute('tabindex', '0');
  if (sash.getAttribute('role') !== 'separator') sash.setAttribute('role', 'separator');
  const orientation = vertical ? 'vertical' : 'horizontal';
  if (sash.getAttribute('aria-orientation') !== orientation) sash.setAttribute('aria-orientation', orientation);
  if (sash.getAttribute('aria-label') !== 'Divider between the places') sash.setAttribute('aria-label', 'Divider between the places');
  const title = 'Drag to share the room; double-click to share it equally';
  if (sash.title !== title) sash.title = title;
}

/** The divider an event is on, if any. */
function sashOf(e: Event): HTMLElement | undefined {
  const first = e.composedPath()[0];
  return first instanceof HTMLElement && first.classList.contains('dv-sash') ? first : undefined;
}

/** Which way a divider moves: along `x` between panes side by side, along `y` between panes one above the other. */
function sashAxis(sash: HTMLElement): 'x' | 'y' {
  return sash.closest('.dv-split-view-container')?.classList.contains('dv-vertical') ? 'y' : 'x';
}

/**
 * A divider moved by `delta` pixels as a drag moves it: dockview's sash takes a press and the moves after it, and keeps
 * each pane within its bounds.
 */
function dragSash(sash: HTMLElement, delta: number): void {
  const box = sash.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const along = sashAxis(sash) === 'x';
  const to = { clientX: along ? x + delta : x, clientY: along ? y : y + delta };
  const Pointer: typeof MouseEvent = globalThis.PointerEvent ?? MouseEvent;
  const doc = sash.ownerDocument;
  sash.dispatchEvent(new Pointer('pointerdown', { bubbles: true, composed: true, button: 0, clientX: x, clientY: y }));
  doc.dispatchEvent(new Pointer('pointermove', { bubbles: true, ...to }));
  doc.dispatchEvent(new Pointer('pointerup', { bubbles: true, ...to }));
}

/**
 * The room of a divider's row (or column) shared equally between its panes, each divider dragged in turn to its
 * place: the first after the first share, the next after the second, and so on.
 */
function shareEqually(sash: HTMLElement): void {
  const row = sash.closest<HTMLElement>('.dv-split-view-container');
  if (!row) return;
  const along = sashAxis(sash) === 'x';
  const start = (el: Element): number => (along ? el.getBoundingClientRect().left : el.getBoundingClientRect().top);
  const middle = (el: Element): number => {
    const box = el.getBoundingClientRect();
    return along ? box.left + box.width / 2 : box.top + box.height / 2;
  };
  const views = [...row.querySelectorAll<HTMLElement>(':scope > .dv-view-container > .dv-view.visible')];
  const sashes = [...row.querySelectorAll<HTMLElement>(':scope > .dv-sash-container > .dv-sash')];
  const box = row.getBoundingClientRect();
  const size = along ? box.width : box.height;
  const count = views.length;
  if (count < 2 || !(size > 0)) return;
  // In order along the row, each to its place: moving one leaves the ones before it where they were put.
  const ordered = sashes.sort((a, b) => middle(a) - middle(b));
  ordered.forEach((each, k) => {
    const target = start(row) + (size * (k + 1)) / count;
    const delta = target - middle(each);
    if (Math.abs(delta) >= 1) dragSash(each, delta);
  });
}

// ── The record ─────────────────────────────────────────────────────────────

/** The pane that was in use in a kept arrangement: its active group's open pane. */
function activePaneOf(dock: SerializedDockview): string | undefined {
  const target = dock.activeGroup;
  let found: string | undefined;
  const visit = (node: unknown): void => {
    if (found !== undefined || !node || typeof node !== 'object') return;
    const n = node as { type?: unknown; data?: unknown };
    if (n.type === 'leaf') {
      const data = n.data as { id?: unknown; activeView?: unknown } | undefined;
      if (data && data.id === target && typeof data.activeView === 'string') found = data.activeView;
    } else if (Array.isArray(n.data)) {
      for (const child of n.data) visit(child);
    }
  };
  visit(dock.grid?.root);
  return found;
}

/** A record read, or `undefined` for none, one of another form or one broken. */
function parseRecord(text: string | undefined): ViewsRecord | undefined {
  if (!text) return undefined;
  try {
    const value = JSON.parse(text) as Partial<ViewsRecord>;
    if (value?.version !== RECORD_VERSION || !Array.isArray(value.models)) return undefined;
    const models = value.models.filter(
      (m): m is KeptPanes => typeof m?.model === 'string' && typeof m.dock === 'object' && m.dock !== null && typeof m.dock.grid === 'object',
    );
    return { version: RECORD_VERSION, syncSelection: value.syncSelection !== false, models };
  } catch {
    return undefined;
  }
}

function stored(key: string): string | undefined {
  try {
    return globalThis.localStorage?.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

function unstore(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    /* nothing to remove */
  }
}

function disposable(d: { dispose(): void }): () => void {
  return () => d.dispose();
}

