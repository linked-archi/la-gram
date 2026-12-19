/**
 * What the browser tests and the scripts do to the panels round the views, in one place: open a tab, fold it, lay a
 * panel over the workspace, dock it elsewhere, float it, a panel's box, resize a panel, narrow the window (WB-DD-4).
 * And to the panes in the views' own dock: a pane's tab, its ×, its box, the dividers, a pane moved by its tab, the
 * views full screen (WB-DD-14, Req 24.16).
 *
 * Where the panels are drawn and the handles they are dragged by are the dock's and the shell's, and change with its
 * layout: a spec or a script asks here, so such a change is made here once. What is on screen is asked of the app's
 * workbench (`window.__LA_GRAM_UI__.workbench`, WB-DD-3), not read from the shell's markup; a gesture is a user's, on
 * the dock's sashes and buttons and the shell's handles.
 *
 * Plain JavaScript, so that Node runs the scripts as they are (`scripts/docs/screenshots.mjs`,
 * `scripts/video/record.mjs`, `scripts/bench.mjs`); `shell.d.mts` types it for the specs.
 */

/** Narrower than this, in pixels, the side panels lie over the views (Req 15.13): the shell's `NARROW_SHELL`. */
export const NARROW = 1100;

/** How long a state may take to come about. */
const WAIT_MS = 15_000;

const SHELL = 'app-shell';

/**
 * The element each panel's content is drawn in: in the dock, or over the views while narrow. A tab's is its group in
 * the dock, which holds its tabs.
 */
const PANELS = new Map([
  ['model', '.panel-explorer'],
  ['guide', '.panel-explorer .explorer-guide'],
  ['views', '.panel-canvas'],
  ['palette', '.panel-palette'],
  ['rdf', '.panel-rdf'],
]);

/** The side panels: narrow, they lie over the views, out of the dock, each with a handle of the shell's own. */
const SIDE = new Set(['model', 'palette', 'rdf']);

/** A panel's group in the dock, in the shell: its tab row, its buttons and its content (WB-DD-4). */
function inGroup(id) {
  return `.dv-groupview[data-panels~="${id}"]`;
}

/** A panel's group in the dock. */
function groupSelector(id) {
  return `${SHELL} ${inGroup(id)}`;
}

/**
 * The edge each panel grows by, the axis it is dragged along, and the way along it that grows the panel: the tree
 * grows by its right edge, the palette and the RDF panel by their left edge, the guide and the tabs under the views by
 * their top edge.
 */
const EDGES = new Map([
  ['model', { edge: 'right', axis: 'x', grows: 1 }],
  ['guide', { edge: 'top', axis: 'y', grows: -1 }],
  ['palette', { edge: 'left', axis: 'x', grows: -1 }],
  ['rdf', { edge: 'left', axis: 'x', grows: -1 }],
]);
const TABS_EDGE = { edge: 'top', axis: 'y', grows: -1 };

/** A tab under the views, by its panel's id; every one of them without an id. */
export function tabSelector(id) {
  return id === undefined ? `${SHELL} .tab` : `${SHELL} .tab[data-tab="${id}"]`;
}

/** A panel's tab in the dock, in whichever group it is: a tab under the views, or a side panel's. */
export function panelTabSelector(id) {
  return `${SHELL} .dock-tab-part > button[data-panel="${id}"]`;
}

/** The element a panel is drawn in; for a tab, its group in the dock. */
export function panelSelector(id) {
  return `${SHELL} ${PANELS.get(id) ?? inGroup(id)}`;
}

/** Ask the app's workbench in the page. */
function ask(page, question, id) {
  return page.evaluate(([q, panel]) => window.__LA_GRAM_UI__.workbench[q](panel), [question, id]);
}

/** Whether a panel is shown: not hidden, on screen or not. */
export const isShown = (page, id) => ask(page, 'isShown', id);
/** Whether a panel is on screen: shown, its tab open, not folded, not covered by a panel laid over the workspace. */
export const isVisible = (page, id) => ask(page, 'isVisible', id);
/** Whether a panel's group is folded to its tab row; `guide`, whether *About ‹type›* is folded. */
export const isFolded = (page, id) => ask(page, 'isFolded', id);
/** Whether a panel's group is laid over the workspace. */
export const isMaximized = (page, id) => ask(page, 'isMaximized', id);
/** Whether the side panels lie over the views (Req 15.13). */
export const isNarrow = (page) => page.evaluate(() => window.__LA_GRAM_UI__.workbench.narrow);
/**
 * Whether a panel floats over the workspace, in a window of its own (WB-6). Where a panel is the workbench does not
 * say: the dock's floating window holding its group does.
 */
export const isFloating = async (page, id) => (await page.locator(`${SHELL} .dv-resize-container ${inGroup(id)}`).count()) > 0;

/**
 * Whether what is drawn at the middle of a panel's box is the panel: no other lies over it there, as a floating panel
 * lies over the views. From what is drawn there up to the panel, through the slots that show its content.
 */
export async function isOnTop(page, id) {
  const box = await page.locator(panelSelector(id)).first().boundingBox();
  if (!box) return false;
  return page.evaluate(
    ([inner, x, y]) => {
      const root = document.querySelector('app-shell').shadowRoot;
      const panel = root.querySelector(inner);
      for (let n = root.elementFromPoint(x, y); n; n = n.assignedSlot ?? n.parentNode ?? n.host) if (n === panel) return true;
      return false;
    },
    [PANELS.get(id) ?? inGroup(id), box.x + box.width / 2, box.y + box.height / 2],
  );
}

/**
 * Poll until `test` holds. From Node, by Node's timer: a page whose clock a test has taken over (`page.clock`) is
 * waited on all the same.
 */
async function until(test, what, timeout) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await test()) return;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeout / 1000} s waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * Open a panel's tab, as a user does: a click on it, unless its panel is on screen already. A click on the tab already
 * open folds its group, or unfolds it when folded. `click` clicks in place of Playwright's own (the video's gliding
 * cursor).
 */
export async function openTab(page, id, { timeout = WAIT_MS, click } = {}) {
  if (!(await isVisible(page, id))) {
    const tab = page.locator(panelTabSelector(id));
    if (click) await click(tab);
    else await tab.click({ timeout });
  }
  await until(() => isVisible(page, id), `the ${id} tab on screen`, timeout);
}

/** Fold a panel's group by its open tab, as a user does: the tab is opened first if it is not. */
export async function foldTab(page, id, { timeout = WAIT_MS } = {}) {
  await openTab(page, id, { timeout });
  await page.locator(panelTabSelector(id)).click({ timeout });
  await until(() => isFolded(page, id), `the ${id} tab folded`, timeout);
}

/** Fold a panel's group to its tab row by ▾ in its header, or unfold it by ▴, as a user does (WB-DD-5). */
export async function foldGroup(page, id, folded = true, { timeout = WAIT_MS } = {}) {
  if ((await isFolded(page, id)) !== folded) await page.locator(`${groupSelector(id)} .group-action[data-action="fold"]`).click({ timeout });
  await until(async () => (await isFolded(page, id)) === folded, `the ${id} panel ${folded ? 'folded' : 'unfolded'}`, timeout);
}

/**
 * Dock a panel elsewhere by dragging its tab, as a user does (WB-2): onto another panel's group, `tabs` to be a tab
 * there, or `left`, `right`, `top` or `bottom` to be a group of its own on that side of it, as the drop's overlay
 * shows. A floating panel docks again so.
 */
export async function dockPanel(page, id, onto, where, { timeout = WAIT_MS } = {}) {
  const tab = page.locator(panelTabSelector(id));
  if (where === 'tabs') {
    await tab.dragTo(page.locator(`${groupSelector(onto)} .dv-void-container`), { timeout });
    await until(async () => (await page.locator(`${groupSelector(onto)}[data-panels~="${id}"]`).count()) > 0, `the ${id} panel among the ${onto} panel's tabs`, timeout);
    return;
  }
  const target = page.locator(`${groupSelector(onto)} .dv-content-container`);
  const box = await target.boundingBox();
  if (!box) throw new Error(`the ${onto} panel's group is not drawn: nothing to drop onto`);
  // In the band along the edge where a drop docks beside the group, clear of the dock's own edge, where it docks at
  // the dock's side.
  const inset = 24;
  const at = {
    left: { x: inset, y: box.height / 2 },
    right: { x: box.width - inset, y: box.height / 2 },
    top: { x: box.width / 2, y: inset },
    bottom: { x: box.width / 2, y: box.height - inset },
  }[where];
  if (!at) throw new Error(`no such place to dock: ${where}`);
  await tab.dragTo(target, { targetPosition: at, timeout });
  await until(
    async () => (await page.locator(groupSelector(id)).count()) > 0 && (await page.locator(`${groupSelector(id)}[data-panels~="${onto}"]`).count()) === 0 && !(await isFloating(page, id)),
    `the ${id} panel docked ${where} of the ${onto} panel`,
    timeout,
  );
}

/**
 * Dock a panel at an edge of the workspace by dragging its tab there, as a user does (WB-2): a group of its own along
 * the whole edge.
 */
export async function dockAtEdge(page, id, where, { timeout = WAIT_MS } = {}) {
  const dock = page.locator(`${SHELL} .dock`);
  const box = await dock.boundingBox();
  if (!box) throw new Error('the dock is not drawn: nothing to drop onto');
  // In the band along the dock's own edge where a drop docks at the workspace's side, 10 px wide.
  const inset = 4;
  const at = {
    left: { x: inset, y: box.height / 2 },
    right: { x: box.width - inset, y: box.height / 2 },
    top: { x: box.width / 2, y: inset },
    bottom: { x: box.width / 2, y: box.height - inset },
  }[where];
  if (!at) throw new Error(`no such edge to dock at: ${where}`);
  await page.locator(panelTabSelector(id)).dragTo(dock, { targetPosition: at, timeout });
  const along = where === 'left' || where === 'right' ? 'height' : 'width';
  await until(
    async () => {
      const group = await page.locator(groupSelector(id)).boundingBox();
      return group !== null && Math.abs(group[along] - box[along]) <= 2 && !(await isFloating(page, id));
    },
    `the ${id} panel docked along the workspace's ${where} edge`,
    timeout,
  );
}

/** Float a panel over the workspace by ⧉ in its group's header, as a user does (WB-DD-10): its tab opened first. */
export async function floatPanel(page, id, { timeout = WAIT_MS } = {}) {
  await openTab(page, id, { timeout });
  await page.locator(`${groupSelector(id)} .group-action[data-action="float"]`).click({ timeout });
  await until(() => isFloating(page, id), `the ${id} panel floating`, timeout);
}

/** Float a panel by dragging its tab with Shift held, as a user does (WB-6), `by` pixels from where its tab is. */
export async function floatByDragging(page, id, by, { timeout = WAIT_MS } = {}) {
  const box = await page.locator(panelTabSelector(id)).boundingBox();
  if (!box) throw new Error(`the ${id} panel's tab is not drawn`);
  const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 10 });
    await page.mouse.up();
  } finally {
    await page.keyboard.up('Shift');
  }
  await until(() => isFloating(page, id), `the ${id} panel floating`, timeout);
}

/** Move a floating panel by its tab row's empty part, as a user does (WB-DD-10): `by` pixels, within the window. */
export async function moveFloating(page, id, by) {
  const box = await page.locator(`${groupSelector(id)} .dv-void-container`).boundingBox();
  if (!box) throw new Error(`the ${id} panel's tab row has no room to take it by`);
  const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Dockview takes the window by where the first move after the press is: made where the press was.
  await page.mouse.move(from.x, from.y);
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 10 });
  await page.mouse.up();
}

/**
 * Lay a panel's group over the workspace by its ⤢, unless it is already (WB-DD-9): a tab's, its tab opened first; a
 * side panel's, which must be shown. `doubleClick`, by a double-click on its tab row's empty part instead (WB-5).
 * Narrow, the RDF panel lies over the views, out of the dock, and is laid over the workspace by its own ⤢. Esc, or ⤡,
 * puts it back.
 */
export async function maximize(page, id, { timeout = WAIT_MS, doubleClick = false } = {}) {
  if (id === 'views') throw new Error('the views have no ⤢ of the panel: each place has its own, fullScreenButton (Req 24.16)');
  if (id === 'guide') throw new Error('the guide has no ⤢: it is part of the tree');
  if (!(await isMaximized(page, id))) {
    if (SIDE.has(id) && (await isNarrow(page))) {
      if (id !== 'rdf') throw new Error(`narrow, the ${id} panel has no ⤢: only the RDF panel is laid over the workspace`);
      await page.locator('rdf-panel button.maximize').click({ timeout });
    } else {
      if (!SIDE.has(id)) await openTab(page, id, { timeout });
      if (doubleClick) await page.locator(`${groupSelector(id)} .dv-void-container`).dblclick({ timeout });
      else await page.locator(`${groupSelector(id)} .group-action[data-action="maximize"]`).click({ timeout });
    }
  }
  await until(() => isMaximized(page, id), `the ${id} panel over the workspace`, timeout);
}

/**
 * Put a panel's group laid over the workspace back, as a user does (WB-5): by ⤡ in its header (`button`), by `Escape`,
 * or by a double-click on its tab row's empty part (`double-click`).
 */
export async function restoreGroup(page, id, by = 'button', { timeout = WAIT_MS } = {}) {
  if (by === 'Escape') await page.keyboard.press('Escape');
  else if (by === 'double-click') await page.locator(`${groupSelector(id)} .dv-void-container`).dblclick({ timeout });
  else await page.locator(`${groupSelector(id)} .group-action[data-action="maximize"]`).click({ timeout });
  await until(async () => !(await isMaximized(page, id)), `the ${id} panel put back`, timeout);
}

/** A panel's box, in the page's pixels. */
export async function panelBox(page, id) {
  const box = await page.locator(panelSelector(id)).first().boundingBox();
  if (!box) throw new Error(`the ${id} panel has no box: it is not drawn`);
  return box;
}

/**
 * Drag a panel's edge by `by` pixels, as a user does: a positive `by` grows it, a negative one shrinks it, within the
 * sizes the dock allows. A group in the dock is dragged by the dock's sash on its edge; the guide, and a side panel
 * lying over the views while narrow, by the shell's own handle. The views are not resized: they take the room left.
 */
export async function resizePanel(page, id, by) {
  if (id === 'views') throw new Error('the views are not resized: they take the room the panels leave');
  const { edge, axis, grows } = EDGES.get(id) ?? TABS_EDGE;
  // Whole pixels, so the panel moves by `by` exactly.
  const moved = Math.round(by) * grows;
  if (moved === 0) return;
  const own = id === 'guide' || (SIDE.has(id) && (await isNarrow(page)));
  const box = await page.locator(own ? `${SHELL} .resizer[data-panel="${id}"]` : groupSelector(id)).boundingBox();
  if (!box) throw new Error(`the ${id} panel has no edge to drag: hidden, folded or laid over the workspace`);
  // The handle's middle; a group's edge, where the dock's sash lies across it.
  const x = Math.round(own || edge === 'top' ? box.x + box.width / 2 : edge === 'right' ? box.x + box.width : box.x);
  const y = Math.round(own || edge !== 'top' ? box.y + box.height / 2 : box.y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(axis === 'x' ? x + moved : x, axis === 'y' ? y + moved : y, { steps: 6 });
  await page.mouse.up();
}

/**
 * Resize the window, and wait for the workbench to have laid the side panels over the views or beside them, and for
 * the dock to have followed: it lays itself out when its `ResizeObserver` reports, before the next frame is drawn.
 */
export async function resizeWindow(page, width, height) {
  await page.setViewportSize({ width, height });
  const narrow = width < NARROW;
  await until(async () => (await isNarrow(page)) === narrow, `the workbench ${narrow ? 'narrow' : 'wide'} at ${width} px`, WAIT_MS);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

// ── The panes, in the views' own dock (WB-DD-14) ─────────────────────────────────────────────────────────────────

/** The views' dock, under the canvas toolbar: each pane is its child, slotted where it lays the pane's panel. */
const VIEWS = 'la-views';

/** A pane's tab in the views' dock, by its pane's id (`window.__LA_GRAM_UI__.panes()`): its view's name. */
export function paneTabSelector(id) {
  return `${VIEWS} .pane-tab[data-pane="${id}"]`;
}

/** A pane's ×, *Close this tab*, beside its tab; the last pane has none. */
export function paneCloseSelector(id) {
  return `${paneTabSelector(id)} + .pane-close`;
}

/** The place a pane is in: its group in the views' dock, its tab row with its tabs and its buttons, and its panes. */
function placeOf(page, id) {
  return page.locator(`${VIEWS} .dv-groupview`, { has: page.locator(`.pane-tab[data-pane="${id}"]`) });
}

/** ＋ after the tabs of the place a pane is in (Req 24.11): *Open a view*. */
export function openViewButton(page, id) {
  return placeOf(page, id).locator('.pane-open');
}

/**
 * The empty part of the tab row of the place a pane is in, after its tabs and ＋: a double-click there, or on a tab,
 * lays the views over the workspace, that place alone (Req 24.16).
 */
export function tabRowSpace(page, id) {
  return placeOf(page, id).locator('.dv-void-container');
}

/** ⤢ at the right end of the tab row of the place a pane is in (Req 24.16): the views full screen, that place alone; ⤡ then. */
export function fullScreenButton(page, id) {
  return placeOf(page, id).locator('.pane-full[data-action="full-screen"]');
}

/** *⊞ All places*, in the tab row of the place shown alone, full screen (Req 24.16): every place shown again. */
export function allPlacesButton(page) {
  return page.locator(`${VIEWS} .pane-full[data-action="all"]`);
}

/** The panes shown, by their ids, in the order la-gram opened them: each place's open tab; the place alone's only. */
export const shownPanes = (page) =>
  page.evaluate(() => window.__LA_GRAM_UI__.panes().flatMap((p) => (p.shown ? [p.id] : [])));

/** The list of views ＋ opens, drawn in the document. */
export const VIEW_LIST = 'la-view-list';

/** The pane in use, by its id. */
const paneInUse = async (page) => (await panes(page)).find((p) => p.inUse)?.id;

/**
 * Open a view from ＋ after the tabs of the pane in use's place, as a user does (Req 24.11): its row in the list
 * chosen — its tab there brought forward, else a new tab after the open one — and put in use.
 */
export async function openFromList(page, viewIri, { timeout = WAIT_MS } = {}) {
  await openViewButton(page, await paneInUse(page)).click({ timeout });
  await page.locator(`${VIEW_LIST} [data-view="${viewIri}"]`).click({ timeout });
  await until(async () => (await panes(page)).find((p) => p.inUse)?.viewIri === viewIri, `the view ${viewIri} in use`, timeout);
}

/**
 * Make a view from ＋ after the tabs of the pane in use's place (Req 24.11): its *New …* entry chosen. The name and the
 * viewpoint are asked next; the view opens in a new tab after the open one.
 */
export async function newViewFromList(page, kind, { timeout = WAIT_MS } = {}) {
  await openViewButton(page, await paneInUse(page)).click({ timeout });
  await page.locator(`${VIEW_LIST} [data-make="${kind}"]`).click({ timeout });
}

/** Close every tab but the one in use, by their ×: one pane left, as before a view was opened in a new tab. */
export async function closeOtherTabs(page, { timeout = WAIT_MS } = {}) {
  for (const p of await panes(page)) {
    if (!p.inUse) await page.locator(paneCloseSelector(p.id)).click({ timeout });
  }
  await until(async () => (await panes(page)).length === 1, 'one tab', timeout);
}

/** The tabs of each place, by their panes' ids, in the order they are drawn: a new tab comes after the open one (Req 24.12). */
export const tabRows = (page) =>
  page.locator(`${VIEWS} .dv-groupview`).evaluateAll((groups) => groups.map((g) => [...g.querySelectorAll('.pane-tab')].map((t) => t.dataset.pane)));

/** The element a pane is drawn in: its own, slotted where the views' dock lays its panel. */
export function paneSelector(id) {
  return `${VIEWS} > .la-pane[slot="${id}"]`;
}

/**
 * The pane in use's element, as it is now: what a test reads or presses there, when other tabs hold diagrams, catalogs
 * and matrices of their own.
 */
export async function inUsePane(page) {
  return page.locator(paneSelector(await paneInUse(page)));
}

/** The dividers between panes, focusable (WB-24): dockview's sashes in the views' dock, those drawn. */
export function paneDividers(page) {
  return page.locator(`${VIEWS} .dv-sash[role="separator"]`).filter({ visible: true });
}

/** The panes, in the order la-gram opened them: each one's id, its view, and whether it is the pane in use. */
export const panes = (page) =>
  page.evaluate(() => window.__LA_GRAM_UI__.panes().map((p) => ({ id: p.id, viewIri: p.viewIri, inUse: p.inUse })));

/** A pane's box, as it is drawn. */
export async function paneBox(page, id) {
  const box = await page.locator(paneSelector(id)).boundingBox();
  if (!box) throw new Error(`the pane ${id} has no box: it is not drawn`);
  return box;
}

/** Whether two panes share a place, as tabs. */
const sameGroup = (page, a, b) => page.evaluate(([x, y]) => window.__LA_GRAM_UI__.views.sameGroup(x, y), [a, b]);

/**
 * Move a pane by dragging its tab, as a user does (WB-20): onto another pane, `tabs` to be a tab among its tabs, or
 * `left`, `right`, `top` or `bottom` to lie on that side of it, as the drop's overlay shows.
 */
export async function dockPane(page, id, onto, where, { timeout = WAIT_MS } = {}) {
  const tab = page.locator(paneTabSelector(id));
  if (where === 'tabs') {
    await tab.dragTo(tabRowSpace(page, onto), { timeout });
    await until(() => sameGroup(page, id, onto), `the pane ${id} among the pane ${onto}'s tabs`, timeout);
    return;
  }
  const box = await paneBox(page, onto);
  // In the band along the pane's edge where a drop lies beside it.
  const inset = 24;
  const at = {
    left: { x: inset, y: box.height / 2 },
    right: { x: box.width - inset, y: box.height / 2 },
    top: { x: box.width / 2, y: inset },
    bottom: { x: box.width / 2, y: box.height - inset },
  }[where];
  if (!at) throw new Error(`no such place to put a pane: ${where}`);
  await tab.dragTo(page.locator(paneSelector(onto)), { targetPosition: at, timeout });
  const lies = async () => {
    if (await sameGroup(page, id, onto)) return false;
    const [moved, other] = [await page.locator(paneSelector(id)).boundingBox(), await page.locator(paneSelector(onto)).boundingBox()];
    if (!moved || !other) return false;
    return {
      left: moved.x + moved.width <= other.x + 2,
      right: moved.x >= other.x + other.width - 2,
      top: moved.y + moved.height <= other.y + 2,
      bottom: moved.y >= other.y + other.height - 2,
    }[where];
  };
  await until(lies, `the pane ${id} ${where} of the pane ${onto}`, timeout);
}
