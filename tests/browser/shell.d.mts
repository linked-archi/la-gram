/** The types of `shell.mjs`, for the specs: what they do to the panels round the views, and to the panes, in one place. */

import type { Locator, Page } from 'playwright';
import type { PanelId } from '../../src/ui/workbench.js';

export type { PanelId };

/** Narrower than this, in pixels, the side panels lie over the views (Req 15.13): the shell's `NARROW_SHELL`. */
export declare const NARROW: number;

/** A tab under the views, by its panel's id; every one of them without an id. */
export declare function tabSelector(id?: PanelId): string;
/** A panel's tab in the dock, in whichever group it is: a tab under the views, or a side panel's. */
export declare function panelTabSelector(id: PanelId): string;
/** The element a panel is drawn in; for a tab, its group in the dock. */
export declare function panelSelector(id: PanelId): string;

/** Whether a panel is shown: not hidden, on screen or not. */
export declare function isShown(page: Page, id: PanelId): Promise<boolean>;
/** Whether a panel is on screen: shown, its tab open, not folded, not covered by a panel laid over the workspace. */
export declare function isVisible(page: Page, id: PanelId): Promise<boolean>;
/** Whether a panel's group is folded to its tab row; `guide`, whether *About ‹type›* is folded. */
export declare function isFolded(page: Page, id: PanelId): Promise<boolean>;
/** Whether a panel's group is laid over the workspace. */
export declare function isMaximized(page: Page, id: PanelId): Promise<boolean>;
/** Whether the side panels lie over the views (Req 15.13). */
export declare function isNarrow(page: Page): Promise<boolean>;
/** Whether a panel floats over the workspace, in a window of its own (WB-6). */
export declare function isFloating(page: Page, id: PanelId): Promise<boolean>;
/** Whether what is drawn at the middle of a panel's box is the panel: no other lies over it there. */
export declare function isOnTop(page: Page, id: PanelId): Promise<boolean>;

export interface WaitOptions {
  /** How long the state may take to come about, in milliseconds: 15 000 unless said. */
  timeout?: number;
}

export interface OpenTabOptions extends WaitOptions {
  /** Clicks the tab in place of Playwright's own click. */
  click?: (tab: Locator) => Promise<void>;
}

/**
 * Open a panel's tab, as a user does: a click on it, unless its panel is on screen already. A click on the tab already
 * open folds its group, or unfolds it when folded.
 */
export declare function openTab(page: Page, id: PanelId, options?: OpenTabOptions): Promise<void>;
/** Fold a panel's group by its open tab, as a user does: the tab is opened first if it is not. */
export declare function foldTab(page: Page, id: PanelId, options?: WaitOptions): Promise<void>;
/** Fold a panel's group to its tab row by ▾ in its header, or unfold it by ▴ (`folded` false), as a user does. */
export declare function foldGroup(page: Page, id: PanelId, folded?: boolean, options?: WaitOptions): Promise<void>;

/** Where a panel is docked, against another's group: among its tabs, or on one side of it. */
export type DockPlace = 'tabs' | 'left' | 'right' | 'top' | 'bottom';
/**
 * Dock a panel elsewhere by dragging its tab, as a user does (WB-2): onto another panel's group, `tabs` to be a tab
 * there, or a side to be a group of its own there. A floating panel docks again so.
 */
export declare function dockPanel(page: Page, id: PanelId, onto: PanelId, where: DockPlace, options?: WaitOptions): Promise<void>;
/** Dock a panel at an edge of the workspace by dragging its tab there, as a user does (WB-2): a group of its own along it. */
export declare function dockAtEdge(page: Page, id: PanelId, where: Exclude<DockPlace, 'tabs'>, options?: WaitOptions): Promise<void>;
/** Float a panel over the workspace by ⧉ in its group's header, as a user does: its tab opened first. */
export declare function floatPanel(page: Page, id: PanelId, options?: WaitOptions): Promise<void>;
/** Float a panel by dragging its tab with Shift held, as a user does (WB-6), `by` pixels from where its tab is. */
export declare function floatByDragging(page: Page, id: PanelId, by: { x: number; y: number }, options?: WaitOptions): Promise<void>;
/** Move a floating panel by its tab row's empty part, as a user does: `by` pixels, within the window. */
export declare function moveFloating(page: Page, id: PanelId, by: { x: number; y: number }): Promise<void>;
/**
 * Lay a panel's group over the workspace by its ⤢, unless it is already (WB-DD-9): a tab's, its tab opened first; a
 * side panel's, which must be shown. `doubleClick`, by a double-click on its tab row's empty part instead. Narrow, the
 * RDF panel is laid over the workspace by its own ⤢. Not the views: each place has its own ⤢, `fullScreenButton`.
 */
export declare function maximize(page: Page, id: PanelId, options?: WaitOptions & { doubleClick?: boolean }): Promise<void>;
/** Put a panel's group laid over the workspace back, as a user does: by ⤡, by Esc, or by a double-click on its tab row. */
export declare function restoreGroup(page: Page, id: PanelId, by?: 'button' | 'Escape' | 'double-click', options?: WaitOptions): Promise<void>;

/** A panel's box, in the page's pixels. */
export declare function panelBox(page: Page, id: PanelId): Promise<{ x: number; y: number; width: number; height: number }>;
/**
 * Drag a panel's edge by `by` pixels, as a user does: a positive `by` grows it, a negative one shrinks it, within the
 * sizes the dock allows: a group in the dock by the dock's sash, the guide and a side panel over the views by the
 * shell's handle. The views are not resized.
 */
export declare function resizePanel(page: Page, id: PanelId, by: number): Promise<void>;
/**
 * Resize the window, and wait for the workbench to have laid the side panels over the views or beside them, and for
 * the dock to have followed.
 */
export declare function resizeWindow(page: Page, width: number, height: number): Promise<void>;

/** A pane's tab in the views' dock, by its pane's id (`window.__LA_GRAM_UI__.panes()`): its view's name. */
export declare function paneTabSelector(id: string): string;
/** A pane's ×, *Close this tab*, beside its tab; the last pane has none. */
export declare function paneCloseSelector(id: string): string;
/** ＋ after the tabs of the place a pane is in (Req 24.11): *Open a view*. */
export declare function openViewButton(page: Page, id: string | undefined): Locator;
/**
 * The empty part of the tab row of the place a pane is in, after its tabs and ＋: a double-click there, or on a tab,
 * lays the views over the workspace, that place alone (Req 24.16).
 */
export declare function tabRowSpace(page: Page, id: string): Locator;
/** ⤢ at the right end of the tab row of the place a pane is in (Req 24.16): the views full screen, that place alone; ⤡ then. */
export declare function fullScreenButton(page: Page, id: string): Locator;
/** *⊞ All places*, in the tab row of the place shown alone, full screen (Req 24.16): every place shown again. */
export declare function allPlacesButton(page: Page): Locator;
/** The panes shown, by their ids, in the order la-gram opened them: each place's open tab; the place alone's only. */
export declare function shownPanes(page: Page): Promise<string[]>;
/** The list of views ＋ opens, drawn in the document. */
export declare const VIEW_LIST: string;
/**
 * Open a view from ＋ after the tabs of the pane in use's place, as a user does (Req 24.11): its row in the list
 * chosen — its tab there brought forward, else a new tab after the open one — and put in use.
 */
export declare function openFromList(page: Page, viewIri: string, options?: WaitOptions): Promise<void>;
/**
 * Make a view from ＋ after the tabs of the pane in use's place (Req 24.11): its *New …* entry chosen. The name and the
 * viewpoint are asked next; the view opens in a new tab after the open one.
 */
export declare function newViewFromList(page: Page, kind: 'Diagram' | 'Catalog' | 'Matrix', options?: WaitOptions): Promise<void>;
/** Close every tab but the one in use, by their ×: one pane left, as before a view was opened in a new tab. */
export declare function closeOtherTabs(page: Page, options?: WaitOptions): Promise<void>;
/** The tabs of each place, by their panes' ids, in the order they are drawn: a new tab comes after the open one (Req 24.12). */
export declare function tabRows(page: Page): Promise<string[][]>;
/** The element a pane is drawn in: its own, slotted where the views' dock lays its panel. */
export declare function paneSelector(id: string): string;
/**
 * The pane in use's element, as it is now: what a test reads or presses there, when other tabs hold diagrams, catalogs
 * and matrices of their own.
 */
export declare function inUsePane(page: Page): Promise<Locator>;
/** The dividers between panes, focusable (WB-24): dockview's sashes in the views' dock, those drawn. */
export declare function paneDividers(page: Page): Locator;
/** The panes, in the order la-gram opened them: each one's id, its view, and whether it is the pane in use. */
export declare function panes(page: Page): Promise<Array<{ id: string; viewIri?: string; inUse: boolean }>>;
/** A pane's box, as it is drawn. */
export declare function paneBox(page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }>;
/**
 * Move a pane by dragging its tab, as a user does (WB-20): onto another pane, `tabs` to be a tab among its tabs, or a
 * side to lie on that side of it.
 */
export declare function dockPane(page: Page, id: string, onto: string, where: DockPlace, options?: WaitOptions): Promise<void>;
