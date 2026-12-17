/**
 * The dock's look (WB-DD-12): dockview's CSS, and la-gram's colours over its light theme.
 *
 * Both go into `<app-shell>`'s shadow root with the shell's styles: dockview's ESM build injects no CSS, and the
 * document's would not reach the shadow root.
 */
import dockviewCss from 'dockview/dist/styles/dockview.css?raw';

/** A tab row's height: dockview's, la-gram's tabs and a folded group's (WB-DD-5). */
export const TAB_ROW_HEIGHT = 33;

/** The class on the dock's element that carries la-gram's look; dockview's light theme is under it. */
export const DOCK_THEME_CLASS = 'la-gram-dock';

/**
 * Dockview's variables that la-gram's look sets, from the shell's colours (`--la-*` on `<app-shell>`): 18 of its
 * 126, the ones the spike found to matter. The rest keep the light theme's values. A page that sets the shell's
 * colours sets the dock's with them.
 */
const LA_GRAM_DOCK = `
.${DOCK_THEME_CLASS} {
  --dv-group-view-background-color: var(--la-surface);
  --dv-tabs-and-actions-container-background-color: var(--la-tab-row);
  --dv-tabs-and-actions-container-height: ${TAB_ROW_HEIGHT}px;
  --dv-tabs-and-actions-container-font-size: 13px;
  --dv-activegroup-visiblepanel-tab-background-color: var(--la-surface);
  --dv-activegroup-hiddenpanel-tab-background-color: var(--la-tab-row);
  --dv-inactivegroup-visiblepanel-tab-background-color: var(--la-surface);
  --dv-inactivegroup-hiddenpanel-tab-background-color: var(--la-tab-row);
  --dv-activegroup-visiblepanel-tab-color: var(--la-accent);
  --dv-activegroup-hiddenpanel-tab-color: var(--la-text-muted);
  --dv-inactivegroup-visiblepanel-tab-color: var(--la-accent);
  --dv-inactivegroup-hiddenpanel-tab-color: var(--la-text-muted);
  --dv-tab-divider-color: transparent;
  --dv-separator-border: var(--la-line);
  --dv-sash-color: transparent;
  --dv-active-sash-color: color-mix(in srgb, var(--la-accent) 25%, transparent);
  --dv-drag-over-background-color: color-mix(in srgb, var(--la-accent) 12%, transparent);
  --dv-drag-over-border-color: var(--la-accent);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}
/* la-gram's tab is the whole tab: dockview's padding goes. */
.${DOCK_THEME_CLASS} .dv-tab {
  padding: 0;
}
/* A line under each tab row, as under the tabs of the panel under the views. */
.${DOCK_THEME_CLASS} .dv-tabs-and-actions-container {
  border-bottom: 1px solid var(--la-line);
  box-sizing: border-box;
}
/* A folded group draws no content, as a folded bottom panel drew none (WB-DD-5): in the one row it keeps, a panel
   would be counted as shown. */
.${DOCK_THEME_CLASS} .la-folded .dv-content-container {
  display: none;
}
/* A hidden group draws nothing (WB-DD-3, visible means drawn). Dockview gives it no room but leaves its content laid
   out in a sliver at the edge, where it would be counted as shown and Tab would still reach its controls. */
.${DOCK_THEME_CLASS} .dv-split-view-container > .dv-view-container > .dv-view:not(.visible) {
  display: none;
}
`;

/** Dockview's CSS and la-gram's look, as one text for the shell's styles. */
export const DOCK_CSS = dockviewCss + LA_GRAM_DOCK;
