/**
 * The workbench: the panels around the views, as the rest of la-gram asks for them (WB-DD-3).
 *
 * `mount-ui` shows, hides, folds and maximizes a panel through it, by the panel's id, and hears what changed. It never
 * asks where a panel is: `AppShell` lays the panels out, and how is its own.
 */

/**
 * A panel, by its id: la-gram's own, or a tab a module added ({@link Workbench.addPanel}).
 *
 * - `model`: the model tree, with *About ‹type›* under it, `guide`, which folds on its own;
 * - `views`: the canvas, always shown; laid over the workspace, the views are full screen (Req 24.16);
 * - `palette` and `rdf`: beside the views, each shown or hidden;
 * - `properties`, `validation`, `sparql`, `graph` and `history`: the tabs under the views, which are never hidden.
 */
export type PanelId =
  | 'model'
  | 'guide'
  | 'views'
  | 'palette'
  | 'rdf'
  | 'properties'
  | 'validation'
  | 'sparql'
  | 'graph'
  | 'history'
  | (string & {});

/**
 * What changed ({@link Workbench.onDidChange}), once the workbench is all in its new state: what is so now is asked
 * of it.
 */
export type WorkbenchChange =
  /** A panel shown or hidden. */
  | { readonly type: 'shown'; readonly id: PanelId; readonly shown: boolean }
  /** A tab opened in its group. */
  | { readonly type: 'opened'; readonly id: PanelId }
  /** A panel's group folded to its tab row or unfolded; `guide`, *About ‹type›* to its header. */
  | { readonly type: 'folded'; readonly id: PanelId; readonly folded: boolean }
  /** A panel's group laid over the workspace, or put back: `id` is `undefined` then. */
  | { readonly type: 'maximized'; readonly id: PanelId | undefined }
  /** A module's panel added or taken away. */
  | { readonly type: 'panels' }
  /** Narrower than 1100 px, or wide again (Req 15.13). */
  | { readonly type: 'narrow'; readonly narrow: boolean }
  /**
   * A panel came on screen or went off it by no change above: the dock drawn at its size, a panel docked elsewhere or
   * floated. What is on screen is asked.
   */
  | { readonly type: 'arranged' };

/** The panels, by id: what `mount-ui` does to them, and asks of them (WB-DD-3). */
export interface Workbench {
  /** Show a panel: shown, its tab open, its group unfolded. */
  show(id: PanelId): void;
  /** Hide a panel, in its place (WB-DD-6). The views, *About ‹type›* and the tabs under the views are not hidden. */
  hide(id: PanelId): void;
  /** Whether a panel is shown: not hidden, on screen or not. */
  isShown(id: PanelId): boolean;
  /**
   * Whether a panel is on screen now: shown, its tab open, its group not folded, and not covered by another group laid
   * over the workspace. A panel that works only while seen (the graph, the history) asks this.
   */
  isVisible(id: PanelId): boolean;
  /** Whether a panel's group is folded to its tab row; `guide`, whether *About ‹type›* is folded to its header. */
  isFolded(id: PanelId): boolean;
  /** Fold a panel's group to its tab row, or unfold it; `guide` folds *About ‹type›* (WB-DD-5). */
  fold(id: PanelId, folded: boolean): void;
  /** Whether a panel's group is laid over the workspace. */
  isMaximized(id: PanelId): boolean;
  /** Lay a panel's group over the workspace, the panel shown and its tab open: one group at a time (WB-DD-9). */
  maximize(id: PanelId): void;
  /** Put the group laid over the workspace back. */
  restore(): void;
  /**
   * A small count on a panel's tab (the violations on Validation); none for `undefined`. `said` is what assistive
   * technology reads after the tab's name, *Validation, 3 violations* (WB-14); without it, the text is.
   */
  setBadge(id: PanelId, text?: string, said?: string): void;
  /** The count on a panel's tab, if any. */
  badge(id: PanelId): string | undefined;
  /**
   * A module's panel: a tab under the views, after la-gram's own. The shell's child whose `slot` is the id is shown
   * in it.
   */
  addPanel(tab: { id: string; label: string }): void;
  /**
   * Take a module's panel away, and its count; if its tab was open, another of its group opens. Its place is kept: added
   * again, it comes back there (WB-7).
   */
  removePanel(id: string): void;
  /**
   * The modules have started. A module's panel kept in the arrangement holds its place until then, so that its tab,
   * open when kept, stays open; one no module has added by now is put away in its place until one does (WB-DD-7).
   */
  modulesStarted(): void;
  /** The default arrangement again, with the tree and the palette shown (WB-8). */
  resetArrangement(): void;
  /** Whether the arrangement kept could not be restored, so the default was put in its place: to say once (WB-7). */
  readonly restoreFailed: boolean;
  /** Narrower than 1100 px: the side panels lie over the views (Req 15.13). Said by a `narrow` change. */
  readonly narrow: boolean;
  /** Hear each change, as it happens. Returns what stops it. */
  onDidChange(listener: (change: WorkbenchChange) => void): () => void;
}
