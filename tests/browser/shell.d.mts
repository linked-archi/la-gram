/** The types of `shell.mjs`, for the specs: what they do to the panels round the views, in one place. */

import type { Locator, Page } from 'playwright';
import type { PanelId } from '../../src/ui/workbench.js';

export type { PanelId };

/** Narrower than this, in pixels, the side panels lie over the views (Req 15.13): the shell's `NARROW_SHELL`. */
export declare const NARROW: number;

/** A tab under the views, by its panel's id; every one of them without an id. */
export declare function tabSelector(id?: PanelId): string;
/** The element a panel is drawn in; for a tab, the panel under the views. */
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

export interface WaitOptions {
  /** How long the state may take to come about, in milliseconds: 15 000 unless said. */
  timeout?: number;
}

export interface OpenTabOptions extends WaitOptions {
  /** Clicks the tab in place of Playwright's own click. */
  click?: (tab: Locator) => Promise<void>;
}

/**
 * Open a tab under the views, as a user does: a click on it, unless its panel is on screen already. A click on the
 * tab already open folds its panel, or unfolds it when folded.
 */
export declare function openTab(page: Page, id: PanelId, options?: OpenTabOptions): Promise<void>;
/** Fold the panel under the views by its open tab, as a user does: the tab is opened first if it is not. */
export declare function foldTab(page: Page, id: PanelId, options?: WaitOptions): Promise<void>;
/**
 * Lay a panel over the workspace by its ⤢, unless it is already: a tab's group, its tab opened first, or the RDF
 * panel, which must be shown.
 */
export declare function maximize(page: Page, id: PanelId, options?: WaitOptions): Promise<void>;

/** A panel's box, in the page's pixels. */
export declare function panelBox(page: Page, id: PanelId): Promise<{ x: number; y: number; width: number; height: number }>;
/**
 * Drag a panel's edge by `by` pixels, as a user does: a positive `by` grows it, a negative one shrinks it, within the
 * sizes the shell allows. The views are not resized.
 */
export declare function resizePanel(page: Page, id: PanelId, by: number): Promise<void>;
/** Resize the window, and wait for the workbench to have laid the side panels over the views or beside them. */
export declare function resizeWindow(page: Page, width: number, height: number): Promise<void>;
