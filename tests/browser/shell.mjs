/**
 * What the browser tests and the scripts do to the panels round the views, in one place: open a tab, fold it, lay a
 * panel over the workspace, a panel's box, resize a panel, narrow the window (WB-DD-4).
 *
 * Where the panels are drawn and the handles they are dragged by are the shell's own, and change with its layout: a
 * spec or a script asks here, so such a change is made here once. What is on screen is asked of the app's workbench
 * (`window.__LA_GRAM_UI__.workbench`, WB-DD-3), not read from the shell's markup; a gesture is a user's, on the
 * shell's handles.
 *
 * Plain JavaScript, so that Node runs the scripts as they are (`scripts/docs/screenshots.mjs`,
 * `scripts/video/record.mjs`, `scripts/bench.mjs`); `shell.d.mts` types it for the specs.
 */

/** Narrower than this, in pixels, the side panels lie over the views (Req 15.13): the shell's `NARROW_SHELL`. */
export const NARROW = 1100;

/** How long a state may take to come about. */
const WAIT_MS = 15_000;

const SHELL = 'app-shell';

/** The element each panel is drawn in. A tab's is the panel under the views, which holds the tabs. */
const PANELS = new Map([
  ['model', '.panel-explorer'],
  ['guide', '.explorer-guide'],
  ['views', '.panel-canvas'],
  ['palette', '.panel-palette'],
  ['rdf', '.panel-rdf'],
]);
const TABS_PANEL = '.panel-bottom';

/**
 * Each panel's resize handle (`data-panel`), the axis it is dragged along, and the way along it that grows the panel:
 * the tree grows by its right edge, the palette and the RDF panel by their left edge, the guide and the panel under
 * the views by their top edge.
 */
const HANDLES = new Map([
  ['model', { handle: 'explorer', axis: 'x', grows: 1 }],
  ['guide', { handle: 'guide', axis: 'y', grows: -1 }],
  ['palette', { handle: 'palette', axis: 'x', grows: -1 }],
  ['rdf', { handle: 'rdf', axis: 'x', grows: -1 }],
]);
const TABS_HANDLE = { handle: 'bottom', axis: 'y', grows: -1 };

/** A tab under the views, by its panel's id; every one of them without an id. */
export function tabSelector(id) {
  return id === undefined ? `${SHELL} .tab` : `${SHELL} .tab[data-tab="${id}"]`;
}

/** The element a panel is drawn in; for a tab, the panel under the views. */
export function panelSelector(id) {
  return `${SHELL} ${PANELS.get(id) ?? TABS_PANEL}`;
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
 * Open a tab under the views, as a user does: a click on it, unless its panel is on screen already. A click on the
 * tab already open folds its panel, or unfolds it when folded. `click` clicks in place of Playwright's own (the
 * video's gliding cursor).
 */
export async function openTab(page, id, { timeout = WAIT_MS, click } = {}) {
  if (!(await isVisible(page, id))) {
    const tab = page.locator(tabSelector(id));
    if (click) await click(tab);
    else await tab.click({ timeout });
  }
  await until(() => isVisible(page, id), `the ${id} tab on screen`, timeout);
}

/** Fold the panel under the views by its open tab, as a user does: the tab is opened first if it is not. */
export async function foldTab(page, id, { timeout = WAIT_MS } = {}) {
  await openTab(page, id, { timeout });
  await page.locator(tabSelector(id)).click({ timeout });
  await until(() => isFolded(page, id), `the ${id} tab folded`, timeout);
}

/**
 * Lay a panel over the workspace by its ⤢, unless it is already: a tab's group, its tab opened first, or the RDF
 * panel, which must be shown. Esc, or ⤡, puts it back.
 */
export async function maximize(page, id, { timeout = WAIT_MS } = {}) {
  if (id === 'rdf') {
    if (!(await isMaximized(page, id))) await page.locator('rdf-panel button.maximize').click({ timeout });
  } else if (PANELS.has(id)) {
    throw new Error(`the ${id} panel has no ⤢: the RDF panel and the panel under the views are laid over the workspace`);
  } else {
    await openTab(page, id, { timeout });
    if (!(await isMaximized(page, id))) await page.locator(`${SHELL} .fold[data-action="maximize"]`).click({ timeout });
  }
  await until(() => isMaximized(page, id), `the ${id} panel over the workspace`, timeout);
}

/** A panel's box, in the page's pixels. */
export async function panelBox(page, id) {
  const box = await page.locator(panelSelector(id)).first().boundingBox();
  if (!box) throw new Error(`the ${id} panel has no box: it is not drawn`);
  return box;
}

/**
 * Drag a panel's edge by `by` pixels, as a user does: a positive `by` grows it, a negative one shrinks it, within the
 * sizes the shell allows. The views are not resized: they take the room left.
 */
export async function resizePanel(page, id, by) {
  if (id === 'views') throw new Error('the views are not resized: they take the room the panels leave');
  const { handle, axis, grows } = HANDLES.get(id) ?? TABS_HANDLE;
  // Whole pixels, so the panel moves by `by` exactly.
  const moved = Math.round(by) * grows;
  if (moved === 0) return;
  const box = await page.locator(`${SHELL} .resizer[data-panel="${handle}"]`).boundingBox();
  if (!box) throw new Error(`the ${id} panel has no edge to drag: hidden, folded or laid over the workspace`);
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(axis === 'x' ? x + moved : x, axis === 'y' ? y + moved : y, { steps: 6 });
  await page.mouse.up();
}

/** Resize the window, and wait for the workbench to have laid the side panels over the views or beside them. */
export async function resizeWindow(page, width, height) {
  await page.setViewportSize({ width, height });
  const narrow = width < NARROW;
  await until(async () => (await isNarrow(page)) === narrow, `the workbench ${narrow ? 'narrow' : 'wide'} at ${width} px`, WAIT_MS);
}
