import { LitElement, html, css, nothing, unsafeCSS, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { EventBus, ModelEventType, ModelEvent } from './event-bus.js';
import { Dock, type DockHost } from './dock/dock.js';
import { DOCK_CSS } from './dock/theme.js';
import type { PanelId, Workbench, WorkbenchChange } from './workbench.js';

/**
 * Main application shell providing the layout for la-gram: the {@link Workbench}, which is how the rest of la-gram
 * shows, hides, folds and maximizes its panels, by their ids (WB-DD-3).
 *
 * Under the toolbar's row is one dock (dockview, `./dock/`), in the shell's shadow root. By default it holds today's
 * frame (WB-1):
 *
 * ```
 * ┌──────────────────────── toolbar ─────────────────────────┐
 * │ model    │ views                       │ palette │ rdf    │
 * │ (tree,   │─────────────────────────────│         │ (hidden│
 * │  About   │ Properties|Validation|SPARQL|Graph|…  │  until │
 * │  ‹type›) │                             │         │ opened)│
 * └──────────┴─────────────────────────────┴─────────┴────────┘
 * ```
 *
 * Every panel but the views is docked elsewhere by dragging its tab, floated, folded against a group above or under
 * it, and maximized over the workspace; the arrangement is kept per browser, as one record (WB-DD-7). A dock panel's
 * content is a `<slot>` of the shell (WB-DD-1): the panels stay its children, as `mount-ui` appends them.
 *
 * *About ‹type›* lies under the tree in the model panel, folding to its header and resized by its top edge, as before.
 *
 * Narrower than {@link NARROW_SHELL} (Req 15.13), the shell is `narrow`: the model tree, the palette and the RDF panel
 * lie over the views, each against its edge, wherever they are docked when wide (WB-DD-8). It says so when it changes
 * (a `narrow` change); the host closes the panels then, and shows them again when it is wide.
 */

/** Narrower than this, the side panels lie over the canvas (Req 15.13). */
export const NARROW_SHELL = 1100;

/** Room a side panel lying over the canvas leaves beside it, at its widest. */
const OVERLAY_MARGIN = 48;

/** The panels the toolbar's toggles show and hide; narrow, they lie over the views. */
type SidePanel = 'model' | 'palette' | 'rdf';
const SIDE_PANELS: readonly SidePanel[] = ['model', 'palette', 'rdf'];

function isSide(id: PanelId): id is SidePanel {
  return (SIDE_PANELS as readonly string[]).includes(id);
}

/** The labels of the panels that are not tabs under the views. */
const PANEL_LABELS: Record<string, string> = { model: 'Model', views: 'Views', palette: 'Palette', rdf: 'RDF' };

/** The tabs under the views, la-gram's own, in order. */
const BOTTOM_TABS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'properties', label: 'Properties' },
  { id: 'validation', label: 'Validation' },
  { id: 'sparql', label: 'SPARQL Query' },
  { id: 'graph', label: 'Graph' },
  { id: 'history', label: 'History' },
];

/** The sizes of today's frame (Req 11.7) and the least each panel keeps (WB-9). */
const SIZES = {
  model: { initial: 260, min: 160 },
  palette: { initial: 250, min: 180 },
  rdf: { initial: 440, min: 280 },
  tabs: { initial: 280, min: 120 },
  views: { minWidth: 240, minHeight: 160 },
};

/** Height limits of *About ‹type›* under the tree. */
const GUIDE = {
  initial: 300,
  min: 90,
  /** Room kept for the tree above it. */
  treeMin: 120,
};

/** Where the arrangement is kept (WB-DD-7); the editing session's is its own (Req 11.16). */
export const ARRANGEMENT_KEY = 'la-gram:workbench';
export const SESSION_ARRANGEMENT_KEY = 'la-gram:session-workbench';

/**
 * The keys the shell kept before the dock: read once into the first arrangement, then removed (Req 11.16). The
 * split's three are the split's own, and stay.
 */
const OLD_KEYS = {
  modelWidth: 'la-gram:explorer-panel-width',
  paletteWidth: 'la-gram:palette-panel-width',
  rdfWidth: 'la-gram:rdf-panel-width',
  tabsHeight: 'la-gram:bottom-panel-height',
  openTab: 'la-gram:bottom-panel-tab',
  tabsFolded: 'la-gram:bottom-panel-folded',
  guideHeight: 'la-gram:guide-height',
  guideFolded: 'la-gram:guide-folded',
} as const;

/** Read a remembered value; `undefined` when absent or storage is unavailable. */
function stored(key: string): string | undefined {
  try {
    return globalThis.localStorage?.getItem(key) ?? undefined;
  } catch {
    return undefined; /* storage unavailable (private mode, sandbox) */
  }
}

/** A remembered size, when it is a number at least `min`. */
function storedSize(key: string, initial: number, min: number): number {
  const value = Number(stored(key));
  return Number.isFinite(value) && value >= min ? value : initial;
}

/** The shell's own part of the arrangement: *About ‹type›*, and each side panel's width when it lies over the views. */
interface ShellState {
  guide: { height: number; folded: boolean };
  overlay: Record<SidePanel, number>;
}

/** The shell's part read back from the record, each value checked; what is missing or wrong is the default. */
function shellStateFrom(kept: unknown, fallback: ShellState): ShellState {
  const k = (typeof kept === 'object' && kept !== null ? kept : {}) as { guide?: Partial<ShellState['guide']>; overlay?: Partial<ShellState['overlay']> };
  const size = (value: unknown, min: number, initial: number): number => (typeof value === 'number' && Number.isFinite(value) && value >= min ? value : initial);
  return {
    guide: {
      height: size(k.guide?.height, GUIDE.min, fallback.guide.height),
      folded: typeof k.guide?.folded === 'boolean' ? k.guide.folded : fallback.guide.folded,
    },
    overlay: {
      model: size(k.overlay?.model, SIZES.model.min, fallback.overlay.model),
      palette: size(k.overlay?.palette, SIZES.palette.min, fallback.overlay.palette),
      rdf: size(k.overlay?.rdf, SIZES.rdf.min, fallback.overlay.rdf),
    },
  };
}

/** What a drag handle resizes: *About ‹type›*, or a side panel lying over the views. */
type Resizable = SidePanel | 'guide';

/** Pointer handlers of a resize handle. */
interface ResizeHandlers {
  start?: (e: PointerEvent) => void;
  move?: (e: PointerEvent) => void;
  end?: (e: PointerEvent) => void;
}

/** A drag handle: on *About ‹type›*'s top edge, or on a side panel's inner edge when it lies over the views. */
function resizeHandle(panel: Resizable, on: ResizeHandlers = {}) {
  const edge = panel === 'guide' ? 'horizontal' : panel === 'model' ? 'vertical at-right' : 'vertical';
  return html`<div
    class="resizer ${edge}"
    data-panel=${panel}
    title="Drag to resize"
    @pointerdown=${on.start}
    @pointermove=${on.move}
    @pointerup=${on.end}
    @pointercancel=${on.end}
  ></div>`;
}

/** What is so of each panel, compared before and after a change to say what changed (WB-DD-3). */
interface Snapshot {
  narrow: boolean;
  maximized: string | undefined;
  panels: Map<string, { shown: boolean; open: boolean; folded: boolean; visible: boolean }>;
}

@customElement('app-shell')
export class AppShell extends LitElement implements Workbench {
  static override styles = [
    unsafeCSS(DOCK_CSS),
    css`
      /* The shell's colours, each named once, by its role (WB-DD-12): whatever draws the shell takes them from here, the
         dock's look among them; a page may set them on <app-shell>, and the panels inherit them. */
      :host {
        --la-accent: #1a73e8;
        --la-line: #dadce0;
        --la-surface: #fff;
        --la-tab-row: #f8f9fa;
        --la-tab-row-hover: #f1f3f4;
        --la-text: #202124;
        --la-text-muted: #5f6368;
        display: block;
        width: 100%;
        height: 100%;
      }

      .shell {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        overflow: hidden;
      }
      .panel-toolbar {
        flex: 0 0 auto;
      }
      .dock-area {
        position: relative;
        flex: 1 1 auto;
        min-height: 0;
      }
      .dock {
        position: absolute;
        inset: 0;
      }

      /* ── A panel's content in the dock (WB-DD-1) ── */
      .dock-part {
        height: 100%;
      }
      .dock-content {
        position: relative;
        height: 100%;
        overflow: hidden;
        box-sizing: border-box;
      }
      .tab-pane ::slotted(*) {
        height: 100%;
        box-sizing: border-box;
      }
      /* The tree and the palette scroll inside, so their handles stay put. */
      .side-body {
        height: 100%;
        overflow: auto;
      }
      /* The tree over *About ‹type›*; the tree takes what the guide leaves. */
      .explorer-column {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .explorer-tree {
        flex: 1 1 auto;
        min-height: 0;
        overflow: auto;
      }
      .explorer-guide {
        flex: 0 0 auto;
        position: relative;
        min-height: 0;
      }
      .explorer-guide ::slotted(*) {
        height: 100%;
      }

      /* ── Tabs: la-gram's button fills dockview's tab (WB-DD-4) ── */
      .dock-tab-part {
        display: flex;
        height: 100%;
      }
      .dock-tab-part > button {
        border: 0;
        border-bottom: 2px solid transparent;
        background: none;
        font: inherit;
        font-size: 13px;
        padding: 7px 14px 6px;
        height: 100%;
        box-sizing: border-box;
        color: var(--la-text-muted);
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
      }
      .dock-tab-part > button:hover {
        color: var(--la-text);
        background: var(--la-tab-row-hover);
      }
      /* The open tab is underlined in the accent, as the tabs under the views were (WB-12). */
      .dv-tab.dv-active-tab .dock-tab-part > button {
        color: var(--la-accent);
        border-bottom-color: var(--la-accent);
        font-weight: 500;
      }
      .dock-tab-copy {
        padding: 0 8px;
      }
      .badge {
        font-size: 11px;
        line-height: 16px;
        min-width: 16px;
        padding: 0 5px;
        border-radius: 8px;
        background: #d93025;
        color: #fff;
        text-align: center;
      }

      /* ── A group's buttons, right of its tabs: ⤢ ⤡, ▾ ▴ and ⧉ ── */
      .dock-actions {
        display: flex;
        align-items: stretch;
        height: 100%;
      }
      .group-action {
        border: 0;
        background: none;
        color: var(--la-text-muted);
        cursor: pointer;
        padding: 0 8px;
        font-size: 14px;
      }
      .group-action:hover {
        color: var(--la-text);
      }
      .group-action[data-action='maximize'] {
        font-size: 16px;
      }
      .group-action[data-action='fold'] {
        font-size: 12px;
        padding: 0 12px;
      }
      .group-action[data-action='maximize'][aria-pressed='true'] {
        color: var(--la-accent);
      }

      /* ── Narrow (Req 15.13, WB-DD-8): a side panel shown lies over the dock, against its edge, with a shadow — the
         palette in from the right by the RDF panel's width when both are shown, as beside it otherwise ── */
      .side.overlay {
        display: block;
        position: absolute;
        top: 0;
        bottom: 0;
        z-index: 8;
        overflow: hidden;
        background: var(--la-surface);
        box-shadow: 0 0 18px rgba(0, 0, 0, 0.2);
      }
      .overlay.panel-explorer {
        left: 0;
        width: var(--la-explorer-width, 260px);
        border-right: 1px solid var(--la-line);
      }
      .overlay.panel-palette {
        right: var(--la-palette-offset, 0px);
        width: var(--la-palette-width, 250px);
        border-left: 1px solid var(--la-line);
      }
      .overlay.panel-rdf {
        right: 0;
        width: var(--la-rdf-width, 440px);
        border-left: 1px solid var(--la-line);
      }
      .overlay.panel-rdf.maximized {
        left: 0;
        width: auto;
        z-index: 10;
        border-left: 0;
        box-shadow: none;
      }

      .resizer {
        position: absolute;
        z-index: 5;
      }
      .resizer.vertical {
        left: 0;
        top: 0;
        bottom: 0;
        width: 6px;
        cursor: col-resize;
      }
      .resizer.vertical.at-right {
        left: auto;
        right: 0;
      }
      .resizer.horizontal {
        left: 0;
        right: 0;
        top: 0;
        height: 5px;
        cursor: row-resize;
      }
      .resizer:hover,
      .resizer.dragging {
        background: color-mix(in srgb, var(--la-accent) 25%, transparent);
      }
    `,
  ];

  /**
   * Where the arrangement is kept (WB-DD-7). The editing session keeps its own (Req 11.16): `mount-ui` sets it before
   * asking the workbench anything, since the dock is made, and the record read, when it is first asked.
   */
  arrangementKey = ARRANGEMENT_KEY;

  /**
   * Whether the shell is narrower than {@link NARROW_SHELL}: the side panels then lie over the views (Req 15.13). Set
   * from the shell's width as it changes, said by a `narrow` change.
   */
  @property({ type: Boolean, reflect: true }) narrow = false;

  @property({ attribute: false })
  eventBus: EventBus = new EventBus();

  /** The side panels shown: docked when wide, over the views when narrow. */
  private readonly _shown = new Set<SidePanel>();
  /** *About ‹type›* under the tree: its height unfolded, and whether it is folded to its header. */
  private _guide = { height: GUIDE.initial, folded: false };
  /** Each side panel's width when it lies over the views (narrow). */
  private _overlay: Record<SidePanel, number> = { model: SIZES.model.initial, palette: SIZES.palette.initial, rdf: SIZES.rdf.initial };
  /** The side panel laid over the whole workspace while narrow, if any: the dock is under the overlay then. */
  private _overlayMaximized: SidePanel | undefined;
  /** A small count on a tab (the violations on Validation), by panel, with what is read for it (`setBadge`). */
  private _badges: Record<string, { text: string; said?: string }> = {};
  /** Tabs modules added, after la-gram's own (`addPanel`); each shows the shell's child whose `slot` is its id. */
  private _moduleTabs: Array<{ id: string; label: string }> = [];

  private _dock: Dock | undefined;
  private _drag: { panel: Resizable; start: number; startSize: number } | null = null;
  private _resizeObserver: ResizeObserver | undefined;
  private readonly _listeners = new Set<(change: WorkbenchChange) => void>();
  /** What was so when last said, to say what changed (WB-DD-3). */
  private _last: Snapshot | undefined;
  /** While a change is under way, nothing is said until it is done; then what changed is said once. */
  private _batching = 0;
  private _saying = false;
  private _sayAgain = false;
  /** Changes said before what the comparison finds: a module's panel added or taken away. */
  private _pending: WorkbenchChange[] = [];

  // ── The dock ─────────────────────────────────────────────────────────

  /** The dock, made when first asked for: by then `arrangementKey` is set. */
  private get dock(): Dock {
    return (this._dock ??= this._makeDock());
  }

  private readonly _dockHost: DockHost = {
    content: (id) => this._content(id),
    label: (id) => {
      const tab = this._tabs().find((t) => t.id === id);
      if (tab) return { label: tab.label, badge: this._badges[id]?.text, said: this._badges[id]?.said };
      return PANEL_LABELS[id] ? { label: PANEL_LABELS[id] } : undefined;
    },
    isTab: (id) => this._isTab(id),
    changed: () => this._say(),
    keep: (): ShellState => ({ guide: { ...this._guide }, overlay: { ...this._overlay } }),
  };

  /**
   * The dock, its arrangement restored from the record, or the default one. With no record, the default takes the
   * sizes, the open tab and the folds the shell kept before, and those keys are removed (Req 11.16).
   */
  private _makeDock(): Dock {
    const tabs = BOTTOM_TABS.map((t) => t.id);
    const openTab = stored(OLD_KEYS.openTab);
    const dock = new Dock(this._dockHost, {
      key: this.arrangementKey,
      defaults: {
        tabs,
        openTab: openTab && tabs.includes(openTab) ? openTab : 'properties',
        tabsFolded: stored(OLD_KEYS.tabsFolded) === 'true',
        modelWidth: storedSize(OLD_KEYS.modelWidth, SIZES.model.initial, SIZES.model.min),
        paletteWidth: storedSize(OLD_KEYS.paletteWidth, SIZES.palette.initial, SIZES.palette.min),
        rdfWidth: storedSize(OLD_KEYS.rdfWidth, SIZES.rdf.initial, SIZES.rdf.min),
        tabsHeight: storedSize(OLD_KEYS.tabsHeight, SIZES.tabs.initial, SIZES.tabs.min),
      },
      least: {
        views: { width: SIZES.views.minWidth, height: SIZES.views.minHeight },
        model: { width: SIZES.model.min },
        palette: { width: SIZES.palette.min },
        rdf: { width: SIZES.rdf.min },
        ...Object.fromEntries(tabs.map((id) => [id, { height: SIZES.tabs.min }])),
      },
    });
    const migrated: ShellState = {
      guide: { height: storedSize(OLD_KEYS.guideHeight, GUIDE.initial, GUIDE.min), folded: stored(OLD_KEYS.guideFolded) === 'true' },
      overlay: {
        model: storedSize(OLD_KEYS.modelWidth, SIZES.model.initial, SIZES.model.min),
        palette: storedSize(OLD_KEYS.paletteWidth, SIZES.palette.initial, SIZES.palette.min),
        rdf: storedSize(OLD_KEYS.rdfWidth, SIZES.rdf.initial, SIZES.rdf.min),
      },
    };
    const state = shellStateFrom(dock.keptShell, migrated);
    this._guide = state.guide;
    this._overlay = state.overlay;
    for (const side of SIDE_PANELS) if (dock.isShown(side)) this._shown.add(side);
    try {
      for (const key of Object.values(OLD_KEYS)) globalThis.localStorage?.removeItem(key);
    } catch {
      /* storage unavailable: nothing to remove */
    }
    this._dock = dock;
    dock.refresh();
    return dock;
  }

  /** Whether the arrangement kept could not be restored, and the default was put instead: said once (WB-7). */
  get restoreFailed(): boolean {
    return this.dock.restoreFailed;
  }

  // ── The workbench (WB-DD-3) ──────────────────────────────────────────

  onDidChange(listener: (change: WorkbenchChange) => void): () => void {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  show(id: PanelId): void {
    this._batch(() => {
      if (id === 'guide') {
        this.show('model');
        this._setGuideFolded(false);
        return;
      }
      if (isSide(id)) {
        // Narrow, it lies over the views: shown, it puts back a group laid over the workspace, as shown in the dock it
        // does (Req 11.6).
        if (this.narrow && !this._shown.has(id)) this.dock.restore();
        this._shown.add(id);
        if (!this.narrow) {
          this.dock.setShown(id, true);
          this.dock.open(id);
        }
        this.requestUpdate();
        return;
      }
      if (this._isTab(id)) this.dock.open(id);
    });
  }

  hide(id: PanelId): void {
    // The views, the guide and the tabs under the views are not hidden: a tab has no ×, its group folds (WB-DD-6).
    if (!isSide(id) || !this._shown.has(id)) return;
    this._batch(() => {
      this._shown.delete(id);
      if (this._overlayMaximized === id) this._overlayMaximized = undefined;
      // Narrow, it lay over the views: hidden, it puts back a group laid over the workspace, as hidden in the dock it
      // does (Req 11.6).
      if (this.narrow) this.dock.restore();
      else this.dock.setShown(id, false);
      this.requestUpdate();
    });
  }

  isShown(id: PanelId): boolean {
    if (id === 'guide') return this._shown.has('model');
    if (isSide(id)) return this._shown.has(id);
    return id === 'views' || this._isTab(id);
  }

  isVisible(id: PanelId): boolean {
    if (!this.dock.drawn) return false;
    if (id === 'guide') return !this._guide.folded && this.isVisible('model');
    // Narrow, a side panel lies over the views — unless one is laid over the whole workspace: the RDF panel, or a group
    // of the dock, the views full screen among them, which covers the side panels as it does wide (Req 11.6, 24.16).
    if (this.narrow && isSide(id)) {
      return this._shown.has(id) && (this._overlayMaximized === undefined ? this.dock.maximized() === undefined : this._overlayMaximized === id);
    }
    // A side panel laid over the whole workspace, narrow, covers the dock.
    if (this.narrow && this._overlayMaximized !== undefined) return false;
    return this.dock.isVisible(id);
  }

  isFolded(id: PanelId): boolean {
    if (id === 'guide') return this._guide.folded;
    return this.dock.isFolded(id);
  }

  fold(id: PanelId, folded: boolean): void {
    if (id === 'guide') this._batch(() => this._setGuideFolded(folded));
    else this._batch(() => this.dock.fold(id, folded));
  }

  isMaximized(id: PanelId): boolean {
    if (this.narrow && isSide(id)) return this._overlayMaximized === id;
    return this.dock.isMaximized(id);
  }

  maximize(id: PanelId): void {
    this._batch(() => {
      this.show(id);
      // Narrow, a side panel lies over the dock: the shell lays it over the whole of it. One at a time (WB-DD-9): a group
      // of the dock laid over the workspace is put back first, and the other way round.
      if (this.narrow && isSide(id)) {
        this.dock.restore();
        this._overlayMaximized = id;
        this.requestUpdate();
        return;
      }
      if (this._overlayMaximized !== undefined) {
        this._overlayMaximized = undefined;
        this.requestUpdate();
      }
      this.dock.maximize(id);
    });
  }

  restore(): void {
    this._batch(() => {
      if (this._overlayMaximized !== undefined) {
        this._overlayMaximized = undefined;
        this.requestUpdate();
      }
      this.dock.restore();
    });
  }

  setBadge(id: PanelId, text?: string, said?: string): void {
    const { [id]: _old, ...others } = this._badges;
    this._badges = text ? { ...others, [id]: { text, ...(said ? { said } : {}) } } : others;
    this.dock.refresh();
  }

  badge(id: PanelId): string | undefined {
    return this._badges[id]?.text;
  }

  addPanel({ id, label }: { id: string; label: string }): void {
    this._batch(() => {
      this._moduleTabs = [...this._moduleTabs.filter((t) => t.id !== id), { id, label }];
      this.dock.addTab(id);
      this._pending.push({ type: 'panels' });
    });
  }

  removePanel(id: string): void {
    if (!this._moduleTabs.some((t) => t.id === id)) return;
    this._batch(() => {
      this.setBadge(id, undefined);
      // Put away in its place, so that it comes back there when the module adds it again (WB-7).
      this.dock.removeTab(id);
      this._moduleTabs = this._moduleTabs.filter((t) => t.id !== id);
      this.dock.refresh();
      this._pending.push({ type: 'panels' });
    });
  }

  /** The modules have started: a module's panel kept in the arrangement that none has added waits put away (WB-DD-7). */
  modulesStarted(): void {
    this._batch(() => this.dock.settle());
  }

  /** The default arrangement again, with the tree and the palette shown (WB-8). */
  resetArrangement(): void {
    this._batch(() => {
      this._overlayMaximized = undefined;
      this.dock.reset(this._moduleTabs.map((t) => t.id));
      this._shown.clear();
      this._shown.add('model').add('palette');
      // Narrow, the side panels lie over the views: the dock's are hidden until wide.
      if (this.narrow) for (const side of SIDE_PANELS) this.dock.setShown(side, false);
      this._guide = { height: GUIDE.initial, folded: false };
      this._overlay = { model: SIZES.model.initial, palette: SIZES.palette.initial, rdf: SIZES.rdf.initial };
      this.dock.refresh();
      this.dock.save();
      this.requestUpdate();
    });
  }

  // ── Saying what changed (WB-DD-3) ────────────────────────────────────

  /** A change made with nothing said until it is done; then what changed is said once. */
  private _batch(change: () => void): void {
    this._batching++;
    try {
      change();
    } finally {
      this._batching--;
    }
    this._say();
  }

  private _ids(): string[] {
    return ['model', 'guide', 'views', 'palette', 'rdf', ...this._tabs().map((t) => t.id)];
  }

  private _snapshot(): Snapshot {
    const panels: Snapshot['panels'] = new Map();
    const dock = this.dock;
    for (const id of this._ids()) {
      panels.set(id, {
        shown: this.isShown(id),
        open: id !== 'guide' && dock.isOpen(id),
        folded: this.isFolded(id),
        visible: this.isVisible(id),
      });
    }
    return { narrow: this.narrow, maximized: this._overlayMaximized ?? dock.maximized(), panels };
  }

  /**
   * Say what changed since last said, once the shell is all in its new state, so that a listener asking what is so is
   * told. At once, not after the next render: a listener's own work (the graph laid out, the toolbar's toggles) is due
   * in the same frame. Nothing is said when nothing changed. A listener's own change is said after the others have
   * heard this one.
   */
  private _say(): void {
    if (this._batching > 0 || !this._dock) return;
    if (this._saying) {
      this._sayAgain = true;
      return;
    }
    this._saying = true;
    try {
      do {
        this._sayAgain = false;
        const before = this._last;
        const now = this._snapshot();
        this._last = now;
        // Narrow, a group of the dock laid over the workspace, or put back, takes the side panels off, or puts them back.
        if (before && before.maximized !== now.maximized) this.requestUpdate();
        const changes = [...this._pending.splice(0), ...(before ? compare(before, now) : [])];
        for (const change of changes) for (const listener of [...this._listeners]) listener(change);
      } while (this._sayAgain);
    } finally {
      this._saying = false;
    }
  }

  // ── The shell's own state ─────────────────────────────────────────────

  /** The tabs under the views, la-gram's then the modules'. */
  private _tabs(): ReadonlyArray<{ id: string; label: string }> {
    return [...BOTTOM_TABS, ...this._moduleTabs];
  }

  /** Whether an id names a tab under the views: la-gram's own, or a module's. */
  private _isTab(id: PanelId): boolean {
    return this._tabs().some((t) => t.id === id);
  }

  /** Fold *About ‹type›* to its header, or unfold it; kept with the arrangement. */
  private _setGuideFolded(folded: boolean): void {
    if (folded === this._guide.folded) return;
    this._guide = { ...this._guide, folded };
    this.dock.refresh();
    this.requestUpdate();
    this.dock.save();
  }

  /** The shell's width: narrow below {@link NARROW_SHELL} — said when it changes (a `narrow` change). */
  private _measure(width: number): void {
    const narrow = width > 0 && width < NARROW_SHELL;
    if (narrow === this.narrow) return;
    this._batch(() => {
      this.narrow = narrow;
      // Narrow, the side panels lie over the views wherever they are docked: the dock's are put away in their places,
      // and the record is not written meanwhile, so that it keeps the arrangement as it is wide (WB-DD-8).
      this.dock.holdRecord(narrow);
      for (const side of SIDE_PANELS) this.dock.setShown(side, !narrow && this._shown.has(side));
      if (!narrow) this._overlayMaximized = undefined;
      this.dock.refresh();
      this.requestUpdate();
    });
  }

  /** Esc restores a maximized panel — unless a dialog or a menu took the key first. */
  private _onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (this._overlayMaximized === undefined && this.dock.maximized() === undefined) return;
    if (document.querySelector('.la-dialog, .djs-popup')) return;
    this.restore();
  };

  // ── Resizing *About ‹type›*, and a side panel over the views ──────────

  private _size(panel: Resizable): number {
    return panel === 'guide' ? this._guide.height : this._overlay[panel];
  }

  private _setSize(panel: Resizable, size: number): void {
    if (panel === 'guide') this._guide = { ...this._guide, height: size };
    else this._overlay = { ...this._overlay, [panel]: size };
    this.dock.refresh();
    this.requestUpdate();
  }

  /** How small and how large a panel may be dragged. */
  private _limits(panel: Resizable): { min: number; max: number } {
    if (panel === 'guide') {
      const column = this.renderRoot.querySelector<HTMLElement>('.explorer-column')?.clientHeight || (globalThis.innerHeight ?? 900) - 44;
      return { min: GUIDE.min, max: Math.max(GUIDE.min, column - GUIDE.treeMin) };
    }
    // Lying over the views (Req 15.13), a panel leaves a strip beside it.
    const width = this.clientWidth || (globalThis.innerWidth ?? NARROW_SHELL);
    return { min: SIZES[panel].min, max: Math.max(SIZES[panel].min, width - OVERLAY_MARGIN) };
  }

  private _onResizeStart = (e: PointerEvent): void => {
    const handle = e.currentTarget as HTMLElement;
    const panel = handle.dataset['panel'] as Resizable;
    e.preventDefault();
    this._drag = { panel, start: panel === 'guide' ? e.clientY : e.clientX, startSize: this._size(panel) };
    handle.setPointerCapture?.(e.pointerId);
    handle.classList.add('dragging');
  };

  private _onResizeMove = (e: PointerEvent): void => {
    if (!this._drag) return;
    const { panel, start, startSize } = this._drag;
    // Dragging the top edge up, or the left edge left, makes the panel larger; the tree's edge is on its right.
    const moved = (panel === 'guide' ? e.clientY : e.clientX) - start;
    const wanted = startSize + (panel === 'model' ? moved : -moved);
    const { min, max } = this._limits(panel);
    this._setSize(panel, Math.min(max, Math.max(min, wanted)));
  };

  private _onResizeEnd = (e: PointerEvent): void => {
    if (!this._drag) return;
    this._drag = null;
    (e.currentTarget as Element).classList.remove('dragging');
    this.dock.save();
  };

  private readonly _resize: ResizeHandlers = {
    start: this._onResizeStart,
    move: this._onResizeMove,
    end: this._onResizeEnd,
  };

  // ── Lifecycle ─────────────────────────────────────────────────────────

  /** All event types the shell listens to for reactive re-renders. */
  private static readonly WATCHED_EVENTS: ModelEventType[] = [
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
    'view-opened',
    'views-changed',
  ];

  override connectedCallback(): void {
    super.connectedCallback();
    for (const evt of AppShell.WATCHED_EVENTS) {
      this.eventBus.on(evt, this._onModelChange);
    }
    globalThis.addEventListener?.('keydown', this._onKeyDown);
    // Its own width, not the window's: a host may give la-gram part of a window. Laying the panels over the views never
    // changes the shell's size, so nothing observed changes in the frame it is observed.
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver((entries) => this._measure(entries[0]?.contentRect.width ?? this.clientWidth));
      this._resizeObserver.observe(this);
    }
    // What is so, from now on compared to say what changed.
    this._last ??= this._snapshot();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const evt of AppShell.WATCHED_EVENTS) {
      this.eventBus.off(evt, this._onModelChange);
    }
    globalThis.removeEventListener?.('keydown', this._onKeyDown);
    this._resizeObserver?.disconnect();
    this._resizeObserver = undefined;
    this._dock?.save();
  }

  /**
   * The dock let go, for good, as la-gram is taken off the page (`mountUi`'s dispose): its listener on the window and
   * dockview's drop targets would keep the shell, its panels and the app from being collected. Not on disconnecting,
   * which a shell moved in the page does too, and which writes the record only. The dock is kept, disposed, so that
   * nothing asked of the shell after makes another.
   */
  dispose(): void {
    this._dock?.dispose();
  }

  private _onModelChange = (_event: ModelEvent): void => {
    this.requestUpdate();
  };

  // ── Drawing ───────────────────────────────────────────────────────────

  /** A docked panel's content: the element the tests know, holding the panel's slots (WB-DD-1, WB-DD-4). */
  private _content(id: string): TemplateResult {
    const narrow = this.narrow === true;
    // Narrow, the overlay has the side panels' slots; the dock's are renamed, so each name is once in the tree (WB-DD-8).
    const slot = (name: string): string => (narrow ? `${name}-docked` : name);
    switch (id) {
      case 'model':
        return html`<div class=${narrow ? 'dock-content' : 'panel-explorer dock-content'}>${this._explorerColumn(slot)}</div>`;
      case 'views':
        return html`<div class="panel-canvas dock-content"><slot name="canvas"></slot></div>`;
      case 'palette':
        return html`<div class=${narrow ? 'dock-content' : 'panel-palette dock-content'}>
          <div class="side-body"><slot name=${slot('palette')}></slot></div>
        </div>`;
      case 'rdf':
        return html`<div class=${narrow ? 'dock-content' : 'panel-rdf dock-content'}><slot name=${slot('rdf')}></slot></div>`;
      default:
        // A tab under the views, or a module's before it adds it: the shell's child whose slot is its id.
        return html`<div class="tab-pane dock-content" data-tab=${id}><slot name=${id}></slot></div>`;
    }
  }

  /** The tree over *About ‹type›*. */
  private _explorerColumn(slot: (name: string) => string = (name) => name): TemplateResult {
    const folded = this._guide.folded;
    return html`<div class="explorer-column">
      <div class="explorer-tree"><slot name=${slot('explorer')}></slot></div>
      <div class="explorer-guide" style=${folded ? 'height: auto' : `height: ${this._guide.height}px`}>
        ${folded ? nothing : resizeHandle('guide', this._resize)}
        <slot name=${slot('guide')}></slot>
      </div>
    </div>`;
  }

  override render() {
    const narrow = this.narrow === true;
    const dock = this.dock;
    const overlay = this._overlay;
    const sizes =
      `--la-explorer-width: ${overlay.model}px; --la-palette-width: ${overlay.palette}px; --la-rdf-width: ${overlay.rdf}px; ` +
      `--la-palette-offset: ${this._shown.has('rdf') ? overlay.rdf : 0}px;`;
    const rdfMaximized = this._overlayMaximized === 'rdf';
    // Under a side panel laid over the whole workspace, the dock is out of reach until it is restored.
    dock.element.inert = narrow && this._overlayMaximized !== undefined;
    // A group of the dock laid over the workspace — the views full screen among them — covers the side panels lying
    // over the views, as it covers them wide: they are drawn again as it is restored (Req 11.6, 24.16).
    const overlays = narrow && (this._overlayMaximized !== undefined || dock.maximized() === undefined);
    return html`
      <div class="shell ${narrow ? 'narrow' : ''}" style=${sizes}>
        <div class="panel-toolbar"><slot name="toolbar"></slot></div>
        <div class="dock-area">
          ${dock.element}
          ${overlays && this._shown.has('model')
            ? html`<div class="panel-explorer side overlay">${resizeHandle('model', this._resize)}${this._explorerColumn()}</div>`
            : nothing}
          ${overlays && this._shown.has('palette')
            ? html`<div class="panel-palette side overlay">
                ${resizeHandle('palette', this._resize)}
                <div class="side-body"><slot name="palette"></slot></div>
              </div>`
            : nothing}
          ${overlays && this._shown.has('rdf')
            ? html`<div class="panel-rdf side overlay ${rdfMaximized ? 'maximized' : ''}">
                ${rdfMaximized ? nothing : resizeHandle('rdf', this._resize)}
                <slot name="rdf"></slot>
              </div>`
            : nothing}
        </div>
      </div>
    `;
  }
}

/** What changed between two snapshots, in the order a listener hears it. */
function compare(before: Snapshot, now: Snapshot): WorkbenchChange[] {
  const changes: WorkbenchChange[] = [];
  if (before.narrow !== now.narrow) changes.push({ type: 'narrow', narrow: now.narrow });
  const was = (id: string) => before.panels.get(id);
  for (const [id, p] of now.panels) {
    if (id === 'guide') continue;
    if (was(id) && was(id)!.shown !== p.shown) changes.push({ type: 'shown', id, shown: p.shown });
  }
  if (before.maximized !== now.maximized) changes.push({ type: 'maximized', id: now.maximized });
  for (const [id, p] of now.panels) {
    const w = was(id);
    // A group's fold, said once, with its open tab; the guide's on its own.
    if (w && w.folded !== p.folded && (id === 'guide' || p.open)) changes.push({ type: 'folded', id, folded: p.folded });
  }
  for (const [id, p] of now.panels) {
    const w = was(id);
    if (w && !w.open && p.open) changes.push({ type: 'opened', id });
  }
  if (changes.length === 0) {
    for (const [id, p] of now.panels) {
      const w = was(id);
      if (w && w.visible !== p.visible) {
        changes.push({ type: 'arranged' });
        break;
      }
    }
  }
  return changes;
}

declare global {
  interface HTMLElementTagNameMap {
    'app-shell': AppShell;
  }
}
