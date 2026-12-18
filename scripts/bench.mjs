/**
 * The benchmark (Task 22): open models in the built web app, in Chrome, and
 * measure what a modeller waits for — opening the model, opening its largest
 * view, renaming an element in it, opening the model again over itself — and
 * the memory it holds.
 *
 *   npm run build:web
 *   node scripts/bench.mjs                      generated models of 10 000 … 500 000 triples
 *   node scripts/bench.mjs --sizes 10000,100000 [--view-size 1000] [--nesting 0.5]
 *   node scripts/bench.mjs path/to/model.ttl …  models of your own (Archisurance, say)
 *   node scripts/bench.mjs path/to/model.xml …  ArchiMate exchange files, imported
 *
 * Generated models (`bench-model.mjs`) are kept in `test-results/bench/`, with
 * the results as JSON; a table is printed. Model files are read where they are,
 * never copied. Chrome is the system's, as for the browser tests
 * (`LA_GRAM_CHROME` to name another). Each model gets a browser of its own.
 *
 * For each phase: how long until it was done — its last long task over, or what
 * it waits for there (the app ready, the view drawn), whichever is later — the
 * UI blocked (the long tasks, summed), the longest task, and the longest the UI
 * thread was held: the longest gap between two ticks of a 50 ms page timer,
 * tasks run back to back included. Then when the findings came (validation runs
 * in a worker, so they follow), the worker's timing as the console note gives
 * it (`[app] Validated …`, with the slowest rules), and the renderer's resident
 * memory, page and workers, at its peak: from the process tree of the Chrome
 * launched, sampled every 200 ms (`ps`: Linux and macOS).
 *
 * An exchange file (`.xml`) is imported as *File › Import ArchiMate exchange…*
 * imports it, into the app opened empty; its *Open* is the import, from the
 * file chosen. Opened again, over itself, it is imported again.
 *
 * The Graph tab (key decision 17), in four passes — animated and under reduced
 * motion, each at CPU rate 1 and throttled 4× — on every model at depths 1–5
 * round its most connected element, and on a graph model made for it
 * (`test-results/bench/graph.ttl`: a tree of each size from 100 to 3 000
 * elements), each tree drawn at depth 5 and, animated, a leaf dragged. How each
 * graph was laid out comes from the panel's `layoutStats()`; the frames from a
 * sampler of animation frames. The force layout's limits are read from the
 * throttled sweep, and checked by it:
 *
 *   node scripts/bench.mjs --graph              the graph model's sweep alone
 *
 * *Arrange view…* (the ELK task), on a model of one diagram of each size — 100,
 * 500 and 2 000 elements, every relationship between them drawn
 * (`test-results/bench/layout-<size>.ttl`) — at CPU rate 1 and throttled 4×: from
 * the dialog's *Arrange* to la-gram saying what it arranged, the UI blocked in
 * that time and the longest task, and whether ELK laid it out or the grid:
 *
 *   node scripts/bench.mjs --layout             the layout sweep alone
 *
 * Tabs (key design decision 120), on the bench view — the one diagram of
 * `layout-2000.ttl`, 2 000 elements and 4 000 relationships — with 1, 5 and 10
 * tabs on it: the memory after a collection (the JS heap, the DOM's nodes and
 * listeners, the renderer's resident memory) and the time of one edit and of one
 * selection, *Sync selection* on and off. With ten, the time to open a tab whose
 * view changed while it was not open. Then the model is opened again over
 * another, with one tab and with its ten kept: the time until settled, the memory
 * then, and the time to open one of its tabs not opened since:
 *
 *   node scripts/bench.mjs --tabs               the tabs pass alone
 *
 * After the results are written, the run fails (exit 1) when a sweep row was not
 * laid out as the limits say, a node limit is above 3 000, or a diagram of up to
 * 2 000 elements was placed in the grid at CPU rate 1.
 */
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { generateGraphModel, generateModel, GRAPH_SWEEP, graphTree } from './bench-model.mjs';
import { openTab } from '../tests/browser/shell.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'dist/web');
const OUT = path.join(ROOT, 'test-results/bench');
const DEFAULT_SIZES = [10000, 50000, 100000, 250000, 500000];
/** No long task for this long: the phase is over. */
const QUIET_MS = 2000;
/** How long to wait for anything at all. */
const LIMIT_MS = 30 * 60 * 1000;

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.ttl': 'text/turtle', '.trig': 'application/trig', '.nt': 'application/n-triples', '.nq': 'application/n-quads',
  '.jsonld': 'application/ld+json', '.rdf': 'application/rdf+xml', '.xml': 'application/xml',
};

function options(argv) {
  const value = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  // Options that take a value; --graph, --layout and --tabs take none.
  const flags = new Set(['--sizes', '--view-size', '--nesting', '--out']);
  const files = argv.filter((a, i) => !a.startsWith('--') && !flags.has(argv[i - 1]));
  const graph = argv.includes('--graph');
  const layout = argv.includes('--layout');
  const tabs = argv.includes('--tabs');
  const some = graph || layout || tabs;
  return {
    files,
    sizes: value('sizes') ? value('sizes').split(',').map(Number) : files.length > 0 || some ? [] : DEFAULT_SIZES,
    viewSize: Number(value('view-size') ?? 40),
    nesting: Number(value('nesting') ?? 0),
    // Each alone runs only its pass, several theirs and no models; none, the models and every pass.
    alone: some,
    graph: graph || !some,
    layout: layout || !some,
    tabs: tabs || !some,
    out: value('out') ?? path.join(OUT, `results-${new Date().toISOString().replace(/[:.]/g, '-')}.json`),
  };
}

/** A generated model's file, made when it is not there yet: named as `bench-model.mjs` names it. */
function generated(triples, viewSize, nesting) {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `model-${triples}${viewSize === 40 ? '' : `-view${viewSize}`}${nesting > 0 ? `-nest${nesting}` : ''}.ttl`);
  if (!existsSync(file)) writeFileSync(file, generateModel({ triples, viewSize, nesting }).text);
  return file;
}

/**
 * The resident memory of the largest renderer under this process, in MiB: Chrome is launched as its child, and a
 * page's workers are threads of its renderer. `null` where `ps` cannot say (Windows).
 */
function rendererMiB() {
  let rows;
  try {
    rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8' }).trim().split('\n');
  } catch {
    return null;
  }
  const children = new Map();
  for (const line of rows) {
    const [pid, ppid, rss, ...args] = line.trim().split(/\s+/);
    const row = { pid: Number(pid), rss: Number(rss), renderer: args.join(' ').includes('--type=renderer') };
    if (!children.has(Number(ppid))) children.set(Number(ppid), []);
    children.get(Number(ppid)).push(row);
  }
  let largest = 0;
  const walk = (pid) => {
    for (const child of children.get(pid) ?? []) {
      if (child.renderer) largest = Math.max(largest, child.rss);
      walk(child.pid);
    }
  };
  walk(process.pid);
  return Math.round(largest / 1024);
}

/** What the console note of a validation in the worker says (`slowValidationNote`), as numbers. */
function validationNote(text) {
  const m = /Validated (the whole model|\d+ nodes) in the worker in (\d+) ms: SHACL (\d+) ms, tables (\d+) ms, SPARQL-based rules (\d+) ms, references (\d+) ms(?:; slowest: (.*))?/.exec(text);
  if (!m) return null;
  return {
    whole: m[1] === 'the whole model',
    ms: Number(m[2]),
    shaclMs: Number(m[3]),
    tablesMs: Number(m[4]),
    sparqlMs: Number(m[5]),
    referencesMs: Number(m[6]),
    ...(m[7] ? { slowest: m[7] } : {}),
  };
}

/** The graph model's file (`bench-model.mjs` `generateGraphModel`), made when it is not there yet. */
function generatedGraph() {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'graph.ttl');
  if (!existsSync(file)) writeFileSync(file, generateGraphModel({ seed: 1 }).text);
  return file;
}

/** *Arrange view…*'s sizes: one diagram of each, every relationship between its elements drawn. */
const LAYOUT_SIZES = [100, 500, 2000];
/** *Arrange view…*'s passes: the CPU as it is, and throttled as the Graph tab's limits are measured. */
const LAYOUT_PASSES = [
  { name: 'CPU 1×', reducedMotion: false, rate: 1 },
  { name: 'CPU 4×', reducedMotion: false, rate: 4 },
];

/** A model of one diagram of `elements` elements (`bench-model.mjs`), made when it is not there yet. */
function generatedLayout(elements) {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `layout-${elements}.ttl`);
  if (!existsSync(file)) writeFileSync(file, generateModel({ elements, viewSize: elements }).text);
  return file;
}

/** The Graph tab's four passes. */
const PASSES = [
  { name: 'animated', reducedMotion: false, rate: 1 },
  { name: 'reduced motion', reducedMotion: true, rate: 1 },
  { name: 'animated, 4× CPU', reducedMotion: false, rate: 4 },
  { name: 'reduced motion, 4× CPU', reducedMotion: true, rate: 4 },
];
/** An animated pass of the sweep stops at the first size whose median frame interval passes this. */
const SWEEP_STOP_MS = 100;
/** The sweep's largest size: no node limit may be above it. */
const LIMIT_CEILING = 3000;
/** How long one Graph measurement may take before it is given up. */
const GRAPH_LIMIT_MS = 10 * 60 * 1000;

/** Emulate a pass: the reduced-motion preference and the CPU rate (through CDP). */
async function setPass(page, cdp, pass) {
  await page.emulateMedia({ reducedMotion: pass?.reducedMotion ? 'reduce' : null });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: pass?.rate ?? 1 });
}

/**
 * One Graph tab measurement, in the page (key design decision 17):
 * a frame sampler that records each animation frame's time and nothing else, the
 * call (select an element, or set the depth: both draw before they return), a wait
 * for `data-layout="settled"` polled every frame, two frames more; then the graph,
 * how it was laid out (`layoutStats()`), the time to rest, the frame intervals,
 * the longest task in the window and, when the simulation laid it out, its run.
 */
async function measureGraph(page, call) {
  return page.evaluate(
    async ([call, limitMs]) => {
      const ui = window.__LA_GRAM_UI__;
      const panel = ui.graphPanel;
      const cy = () => panel.shadowRoot.querySelector('.cy');
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const frames = [];
      let sampling = true;
      const sample = (t) => {
        frames.push(t);
        if (sampling) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      const start = performance.now();
      if (call.kind === 'select') {
        ui.selectConcept(call.iri);
        await panel.updateComplete;
      } else panel.setDepth(call.depth);
      const called = performance.now();
      let timedOut = false;
      while (cy().dataset.layout !== 'settled') {
        if (performance.now() - start > limitMs) {
          timedOut = true;
          break;
        }
        await frame();
      }
      await frame();
      await frame();
      sampling = false;
      const end = performance.now();
      // Long tasks are reported after they end: give the observer a moment.
      await new Promise((r) => setTimeout(r, 100));
      const stats = panel.layoutStats();
      // This call's run: a depth that reaches nothing more changes nothing drawn, starts no run, and leaves an
      // earlier run's figures, which started before the call.
      const run = stats.drawnBy === 'force' && stats.run && !(stats.run.startedAt < start) ? stats.run : undefined;
      const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
      const at = (q) => (intervals.length > 0 ? intervals[Math.min(intervals.length - 1, Math.floor(q * intervals.length))] : null);
      const tasks = window.__bench.tasks.filter(([t, d]) => t + d >= start && t <= end);
      // After the call: the frames of an animation or the slices of a layout laid out at once.
      const after = tasks.filter(([t]) => t >= called);
      return {
        elements: panel.graph?.nodes.length ?? 0,
        lines: panel.graph?.edges.length ?? 0,
        laidOut: stats.drawnBy === 'force' ? (run ? (run.mode === 'animate' ? 'animated' : 'at once') : 'unchanged') : stats.drawnBy,
        restMs: run?.endedAt !== undefined ? run.endedAt - start : called - start,
        // The call's own time: the walk, the drawing's update and what a selection does elsewhere. The time to
        // rest less this is the layout's own, which the animation limit's 3 s rule is about.
        callMs: called - start,
        medianFrameMs: at(0.5),
        p95FrameMs: at(0.95),
        longestTaskMs: Math.max(0, ...tasks.map(([, d]) => d)),
        longestAfterCallMs: Math.max(0, ...after.map(([, d]) => d)),
        ...(run ? { steps: run.steps, syncMs: run.syncMs, meanStepMs: run.steps > 0 ? run.computeMs / run.steps : null, alpha: run.alpha } : {}),
        ...(timedOut ? { timedOut } : {}),
        limits: stats.limits,
      };
    },
    [call, GRAPH_LIMIT_MS],
  );
}

/**
 * Drag a drawn element: pressed at its rendered centre, moved 200 px towards the
 * drawing's middle in 30 mouse steps, released; then a wait for rest. The frame
 * intervals while it is held. Not measured when its centre is outside the
 * drawing, or when `data-layout` did not read `running` while it was held: the
 * drag was not live (a live drag keeps the simulation running; a pan reports nothing).
 */
async function dragGraph(page, iri) {
  const box = await page.locator('graph-panel .cy').boundingBox();
  const centre = await page.evaluate((iri) => {
    const p = window.__LA_GRAM_UI__.graphPanel.drawnPositions('rendered').get(iri);
    return p ? { x: p.x, y: p.y } : null;
  }, iri);
  if (!box || !centre || centre.x < 0 || centre.y < 0 || centre.x > box.width || centre.y > box.height) return { measured: false, why: 'outside the drawing' };
  await page.evaluate(() => {
    const sampler = { frames: [], on: true };
    window.__benchDrag = sampler;
    const sample = (t) => {
      sampler.frames.push(t);
      if (sampler.on) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const from = { x: box.x + centre.x, y: box.y + centre.y };
  const toward = centre.x > box.width / 2 ? -1 : 1;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + toward * 200, from.y, { steps: 30 });
  const held = await page.evaluate(() => document.querySelector('graph-panel').shadowRoot.querySelector('.cy').dataset.layout);
  const frames = await page.evaluate(() => {
    window.__benchDrag.on = false;
    return window.__benchDrag.frames;
  });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('graph-panel').shadowRoot.querySelector('.cy').dataset.layout === 'settled', null, {
    timeout: GRAPH_LIMIT_MS,
    polling: 'raf',
  });
  if (held !== 'running') return { measured: false, why: 'not live' };
  const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
  const at = (q) => (intervals.length > 0 ? intervals[Math.min(intervals.length - 1, Math.floor(q * intervals.length))] : null);
  return { measured: true, medianFrameMs: at(0.5), p95FrameMs: at(0.95) };
}

/** Wait for the Graph tab at rest with a graph drawn. */
async function graphAtRest(page) {
  await page.waitForFunction(
    () => {
      const panel = window.__LA_GRAM_UI__.graphPanel;
      return (panel.graph?.nodes.length ?? 0) > 0 && panel.shadowRoot.querySelector('.cy')?.dataset.layout === 'settled';
    },
    null,
    { timeout: GRAPH_LIMIT_MS, polling: 'raf' },
  );
}

/** The depth walk: round the model's most connected element, depth 1 to 5, in each pass. */
async function graphWalk(page) {
  const hub = await page.evaluate(() => {
    const store = window.__LA_GRAM_APP__.components.store;
    const counts = new Map();
    for (const p of ['https://meta.linked.archi/core#source', 'https://meta.linked.archi/core#target'])
      for (const q of store.getQuads(null, { termType: 'NamedNode', value: p }, null))
        if (q.graph.termType === 'DefaultGraph' && q.object.termType === 'NamedNode') counts.set(q.object.value, (counts.get(q.object.value) ?? 0) + 1);
    let best = null;
    for (const [iri, n] of counts) if (!best || n > best.n) best = { iri, n };
    return best;
  });
  if (!hub) return null;
  // Two tasks, as a user's: the selection, then the tab, so the drawing is made with the tab shown.
  await page.evaluate((iri) => window.__LA_GRAM_UI__.selectConcept(iri), hub.iri);
  await openTab(page, 'graph', { timeout: LIMIT_MS });
  await graphAtRest(page);
  const cdp = await page.context().newCDPSession(page);
  const passes = [];
  try {
    for (const pass of PASSES) {
      await setPass(page, cdp, pass);
      const depths = [];
      for (let depth = 1; depth <= 5; depth++) depths.push({ depth, ...(await measureGraph(page, { kind: 'depth', depth })) });
      passes.push({ pass: pass.name, depths });
    }
  } finally {
    await setPass(page, cdp, undefined);
  }
  return { element: hub.iri, relationships: hub.n, passes };
}

/** Serve the built app and the model, on a port of its own. */
async function serve(modelFile) {
  const modelPath = `/model${path.extname(modelFile)}`;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const file = url.pathname === modelPath ? modelFile : path.join(WEB, decodeURIComponent(url.pathname));
    if (!file.startsWith(WEB) && file !== modelFile) return res.writeHead(404).end();
    let body;
    try {
      body = readFileSync(file);
    } catch {
      return res.writeHead(404).end('Not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}`, modelPath };
}

/**
 * In the page, before the app: the long tasks, the holds — each gap of more than 100 ms between two ticks of a 50 ms
 * timer, as `[start, length]` — when the app is ready, and each validation's findings.
 */
function instrument() {
  const bench = { tasks: [], holds: [], validations: [], ready: null };
  window.__bench = bench;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) bench.tasks.push([e.startTime, e.duration]);
  }).observe({ type: 'longtask', buffered: true });
  let tick = performance.now();
  setInterval(() => {
    const now = performance.now();
    if (now - tick > 100) bench.holds.push([tick, now - tick]);
    tick = now;
  }, 50);
  const poll = setInterval(() => {
    const app = window.__LA_GRAM_APP__;
    if (!app || !window.__LA_GRAM_MODULES__) return;
    clearInterval(poll);
    bench.ready = performance.now();
    app.components.eventBus.on('validation-updated', (e) => bench.validations.push({ at: performance.now(), count: e.detail?.resultCount ?? 0 }));
  }, 5);
}

/**
 * The page's main thread as `instrument` records it, and waits on it: `until` a test of the state holds; a `phase` from
 * `start` (page time) is over when no long task ran for a while after `doneAt`, and says how long it took, the UI
 * blocked, the longest task and the longest the UI was held; `findings`, those of the first validation published after
 * the `seen`th, `start` being when it was asked for.
 */
function watcher(page) {
  const now = () => page.evaluate(() => performance.now());
  const state = () =>
    page.evaluate(() => ({
      now: performance.now(),
      tasks: window.__bench?.tasks ?? [],
      holds: window.__bench?.holds ?? [],
      validations: window.__bench?.validations ?? [],
      ready: window.__bench?.ready,
    }));
  const until = async (test, what) => {
    const started = Date.now();
    for (;;) {
      const s = await state();
      if (test(s)) return s;
      if (Date.now() - started > LIMIT_MS) throw new Error(`Gave up waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const phase = async (start, doneAt) => {
    const s = await until((s) => {
      const lastEnd = Math.max(doneAt ?? start, ...s.tasks.filter(([t]) => t >= start).map(([t, d]) => t + d));
      return s.now - lastEnd >= QUIET_MS;
    }, 'the UI to settle');
    const tasks = s.tasks.filter(([t]) => t >= start);
    const end = Math.max(doneAt ?? start, ...tasks.map(([t, d]) => t + d));
    const holds = s.holds.filter(([t, d]) => t + d >= start && t <= end);
    return {
      ms: Math.round(end - start),
      blockedMs: Math.round(tasks.reduce((a, [, d]) => a + d, 0)),
      longestMs: Math.round(Math.max(0, ...tasks.map(([, d]) => d))),
      longestHoldMs: Math.round(Math.max(0, ...holds.map(([, d]) => d))),
    };
  };
  const findings = async (start, seen) => {
    const s = await until((s) => s.validations.length > seen, 'the findings');
    const v = s.validations[seen];
    return { findings: v.count, findingsAfterMs: Math.round(v.at - start) };
  };
  return { now, state, until, phase, findings };
}

/** Wait until the pane in use has drawn `n` shapes: the other panes' are in the page too (key design decision 118). */
async function drawnInUse(page, n) {
  await page.waitForFunction(
    (n) => (window.__LA_GRAM_UI__.panes().find((p) => p.inUse)?.element.querySelectorAll('.djs-shape').length ?? 0) >= n,
    n,
    { timeout: LIMIT_MS, polling: 'raf' },
  );
}

async function measureModel(file) {
  const exchange = path.extname(file).toLowerCase() === '.xml';
  const { server, base, modelPath } = await serve(file);
  const executablePath = process.env.LA_GRAM_CHROME;
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: ['--disable-gpu'] });
  // The renderer's resident memory: its peak until the model's findings came, and over the whole run.
  const memory = { peakOpenMiB: null, peakMiB: null, opening: true };
  const sampler = setInterval(() => {
    const mib = rendererMiB();
    if (mib === null) return;
    memory.peakMiB = Math.max(memory.peakMiB ?? 0, mib);
    if (memory.opening) memory.peakOpenMiB = Math.max(memory.peakOpenMiB ?? 0, mib);
  }, 200);
  try {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    await page.addInitScript(instrument);
    // The worker's timing, as the console note of a validation that took more than a second gives it.
    const notes = [];
    page.on('console', (message) => {
      const note = validationNote(message.text());
      if (note) notes.push(note);
    });
    page.on('crash', () => process.stderr.write('the page crashed … '));
    const { now, state, until, phase, findings } = watcher(page);

    // Opening, from navigation (page time 0) to the app ready and settled — or, an exchange file, the import into the
    // app opened empty, from the file chosen to the model in and settled. The file is given by path: Playwright
    // refuses a buffer over 50 MB.
    let open;
    let origin = 0;
    if (exchange) {
      await page.goto(`${base}/index.html`, { waitUntil: 'load' });
      await until((s) => s.ready !== null, 'the app');
      await page.locator('palette-panel .palette-item').first().waitFor({ state: 'attached', timeout: LIMIT_MS });
      await phase(0, await now());
      // The empty model has a view too: the import is in when the session holds another model.
      const empty = await page.evaluate(() => window.__LA_GRAM_APP__.session.modelIri);
      origin = await now();
      await page.locator('app-toolbar button[data-menu="file"]').click();
      const chooser = page.waitForEvent('filechooser');
      await page.locator('app-toolbar button[data-command="import-archimate"]').click();
      await (await chooser).setFiles(file);
      await page.waitForFunction(
        (empty) => {
          const app = window.__LA_GRAM_APP__;
          return app.session.modelIri && app.session.modelIri !== empty && app.components.viewManager.getViews().length > 0;
        },
        empty,
        { timeout: LIMIT_MS, polling: 200 },
      );
      open = await phase(origin, await now());
    } else {
      await page.goto(`${base}/index.html?model=${encodeURIComponent(base + modelPath)}`, { waitUntil: 'load' });
      const ready = (await until((s) => s.ready !== null, 'the app')).ready;
      open = await phase(0, ready);
    }
    // The model's findings: the last published once no validation is due or
    // running (the first may be the empty model the app starts with) — or, when
    // they were published before the app could be watched, the Validation
    // panel's count, at a time unknown.
    for (const started = Date.now(); Date.now() - started < LIMIT_MS; ) {
      if (!(await page.evaluate(() => window.__LA_GRAM_APP__.validationPending()))) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    memory.opening = false;
    const last = (await state()).validations.at(-1);
    const openFindings = last
      ? { findings: last.count, findingsAfterMs: Math.round(last.at - origin) }
      : { findings: await page.evaluate(() => document.querySelector('validation-panel')?.results?.length ?? null), findingsAfterMs: null };
    // The whole model's validation in the worker, as the console said it: the last such note by now.
    const validated = notes.filter((n) => n.whole).at(-1) ?? null;

    const facts = await page.evaluate(() => {
      const app = window.__LA_GRAM_APP__;
      const vm = app.components.viewManager;
      const views = vm.getViews().map((v) => ({ iri: v.iri, nodes: vm.getNodes(v.iri).length })).sort((a, b) => b.nodes - a.nodes);
      return { triples: app.components.store.modelSize?.() ?? null, views: views.length, largest: views[0] ?? null };
    });

    // Opening its largest view.
    let view = null;
    if (facts.largest && facts.largest.nodes > 0) {
      const start = await now();
      await page.evaluate((iri) => window.__LA_GRAM_UI__.runCommand({ command: 'open-view', value: iri }), facts.largest.iri);
      await drawnInUse(page, 1);
      view = { nodes: facts.largest.nodes, ...(await phase(start, await now())) };
    }

    // Renaming an element of it.
    let rename = null;
    const element = await page.evaluate(() => {
      const app = window.__LA_GRAM_APP__;
      return app.components.viewManager.getNodes(app.session.activeViewIri)[0]?.elementIri ?? null;
    });
    if (element) {
      const seen = (await state()).validations.length;
      const start = await now();
      await page.evaluate((iri) => {
        window.__LA_GRAM_APP__.components.eventBus.emit('property-edited', {
          elementIri: iri,
          property: 'http://www.w3.org/2004/02/skos/core#prefLabel',
          value: 'Renamed by the benchmark',
        });
      }, element);
      rename = { ...(await phase(start)), ...(await findings(start, seen)) };
    }

    // Opening it again, over itself — as File › Open over an open model does; an exchange file imported again.
    const again = await (async () => {
      const start = await now();
      await page.evaluate(
        async ([url, name, exchange]) => {
          const text = await (await fetch(url)).text();
          if (exchange) await window.__LA_GRAM_APP__.importArchiMate(text, name);
          else await window.__LA_GRAM_APP__.openModel(text, name);
        },
        [base + modelPath, path.basename(file), exchange],
      );
      return phase(start, await now());
    })();

    // The Graph tab round the most connected element, depth 1 to 5, in each pass.
    const graph = await graphWalk(page);

    const heapMB = await heaps(browser, page);
    const endMiB = rendererMiB();
    return {
      model: path.basename(file),
      ...(exchange ? { imported: true } : {}),
      ...facts,
      open: { ...open, ...openFindings },
      validated,
      view,
      rename,
      again,
      graph,
      heapMB,
      rendererMiB: { peakOpen: memory.peakOpenMiB, peak: memory.peakMiB, end: endMiB },
    };
  } finally {
    clearInterval(sampler);
    await browser.close();
    server.close();
  }
}

/**
 * The sweep on the graph model: the depth set to 5, each tree's root selected in
 * turn, smallest first — a first drawing of exactly the tree's size — and, in an
 * animated pass, its last element dragged. An animated pass stops at the first
 * size whose median frame passes 100 ms; the larger sizes are not measured.
 */
async function measureSweep(file) {
  const { server, base, modelPath } = await serve(file);
  const executablePath = process.env.LA_GRAM_CHROME;
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: ['--disable-gpu'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    await page.addInitScript(instrument);
    await page.goto(`${base}/index.html?model=${encodeURIComponent(base + modelPath)}`, { waitUntil: 'load' });
    const last = graphTree(GRAPH_SWEEP.at(-1)).root;
    await page.waitForFunction(
      (iri) => window.__bench?.ready != null && window.__LA_GRAM_APP__.components.store.getQuads({ termType: 'NamedNode', value: iri }, null, null).length > 0,
      last,
      { timeout: LIMIT_MS, polling: 500 },
    );
    // Validation runs in a worker; the sweep's frames are not to share the machine with it.
    for (const started = Date.now(); Date.now() - started < LIMIT_MS; ) {
      if (!(await page.evaluate(() => window.__LA_GRAM_APP__.validationPending()))) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await openTab(page, 'graph', { timeout: LIMIT_MS });
    await page.evaluate(() => window.__LA_GRAM_UI__.graphPanel.setDepth(5));
    const cdp = await page.context().newCDPSession(page);
    const rows = [];
    try {
      for (const pass of PASSES) {
        await setPass(page, cdp, pass);
        let stopped = false;
        for (const size of GRAPH_SWEEP) {
          const row = { size, pass: pass.name, reducedMotion: pass.reducedMotion, rate: pass.rate };
          if (stopped) {
            rows.push({ ...row, measured: false });
            continue;
          }
          const { root, leaf } = graphTree(size);
          const m = await measureGraph(page, { kind: 'select', iri: root });
          Object.assign(row, { measured: true }, m);
          if (!pass.reducedMotion) {
            if (m.medianFrameMs !== null && m.medianFrameMs > SWEEP_STOP_MS) {
              stopped = true;
              row.drag = { measured: false, why: `animation past ${SWEEP_STOP_MS} ms a frame` };
            } else row.drag = await dragGraph(page, leaf);
          }
          rows.push(row);
          process.stderr.write(`  ${size} elements, ${pass.name}: ${m.laidOut}, at rest in ${s(m.restMs)} s, p95 frame ${Math.round(m.p95FrameMs ?? 0)} ms\n`);
        }
      }
    } finally {
      await setPass(page, cdp, undefined);
    }
    const limits = await page.evaluate(() => window.__LA_GRAM_UI__.graphPanel.layoutStats()?.limits);
    return { model: path.basename(file), limits, rows };
  } finally {
    await browser.close();
    server.close();
  }
}

/**
 * *Arrange view…* on a model of one diagram (the ELK task): the diagram opened,
 * validation let finish, then in each pass the toolbar's *Arrange view…*, the
 * dialog's *Arrange* pressed in the page — the time taken from there to the
 * message saying what was arranged, the long tasks in between — and the diagram
 * checked for elements over one another. Each pass lays out the diagram the last
 * one laid out: the same input, the layout depending on no position.
 */
async function measureLayout(file) {
  const { server, base, modelPath } = await serve(file);
  const executablePath = process.env.LA_GRAM_CHROME;
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: ['--disable-gpu'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    await page.addInitScript(instrument);
    await page.goto(`${base}/index.html?model=${encodeURIComponent(base + modelPath)}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__bench?.ready != null && window.__LA_GRAM_APP__.components.viewManager.getViews().length > 0, null, {
      timeout: LIMIT_MS,
      polling: 500,
    });
    const view = await page.evaluate(() => {
      const vm = window.__LA_GRAM_APP__.components.viewManager;
      const v = vm.getViews().map((v) => ({ iri: v.iri, nodes: vm.getNodes(v.iri).length, links: vm.getLinks(v.iri).length })).sort((a, b) => b.nodes - a.nodes)[0];
      return v;
    });
    await page.evaluate((iri) => window.__LA_GRAM_UI__.runCommand({ command: 'open-view', value: iri }), view.iri);
    await drawnInUse(page, view.nodes);
    // Validation runs in a worker; the layout's is not to share the machine with it.
    for (const started = Date.now(); Date.now() - started < LIMIT_MS; ) {
      if (!(await page.evaluate(() => window.__LA_GRAM_APP__.validationPending()))) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const cdp = await page.context().newCDPSession(page);
    const rows = [];
    try {
      for (const pass of LAYOUT_PASSES) {
        await setPass(page, cdp, pass);
        await page.evaluate(() => document.querySelectorAll('.la-toast').forEach((t) => t.remove()));
        await page.locator('canvas-toolbar button[data-action="arrange-view"]').click({ timeout: LIMIT_MS });
        await page.locator('.la-dialog').waitFor({ state: 'visible', timeout: LIMIT_MS });
        const m = await page.evaluate(
          async ([viewIri, limitMs]) => {
            const frame = () => new Promise((r) => requestAnimationFrame(r));
            const said = () => [...document.querySelectorAll('.la-toast')].find((t) => t.textContent.startsWith('Arranged'));
            const start = performance.now();
            document.querySelector('.la-dialog .la-button.primary').click();
            while (!said()) {
              if (performance.now() - start > limitMs) return { timedOut: true };
              await frame();
            }
            const end = performance.now();
            // Long tasks are reported after they end: give the observer a moment.
            await new Promise((r) => setTimeout(r, 100));
            const tasks = window.__bench.tasks.filter(([t, d]) => t + d >= start && t <= end);
            const boxes = window.__LA_GRAM_APP__.components.viewManager.getNodes(viewIri).map((n) => n.bounds);
            let overlaps = 0;
            for (let i = 0; i < boxes.length; i++)
              for (let j = i + 1; j < boxes.length; j++) {
                const [a, b] = [boxes[i], boxes[j]];
                if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) overlaps++;
              }
            const message = said().textContent;
            return {
              ms: end - start,
              blockedMs: tasks.reduce((a, [, d]) => a + d, 0),
              longestTaskMs: Math.max(0, ...tasks.map(([, d]) => d)),
              engine: /grid/.test(message) ? 'grid' : 'elk',
              message,
              overlaps,
            };
          },
          [view.iri, LIMIT_MS],
        );
        rows.push({ pass: pass.name, rate: pass.rate, ...m });
        process.stderr.write(`  ${view.nodes} elements, ${pass.name}: ${m.timedOut ? 'timed out' : `${m.engine}, ${s(m.ms)} s, longest task ${Math.round(m.longestTaskMs)} ms`}\n`);
      }
    } finally {
      await setPass(page, cdp, undefined);
    }
    return { model: path.basename(file), elements: view.nodes, relationships: view.links, rows };
  } finally {
    await browser.close();
    server.close();
  }
}

/** The tabs pass's numbers of tabs on the bench view. */
const TAB_COUNTS = [1, 5, 10];
/** The bench view's model: one diagram of 2 000 elements and 4 000 relationships. */
const TABS_VIEW_ELEMENTS = 2000;

/**
 * Tabs on the bench view (key design decision 120): the view opened and validation let finish; then for 1, 5 and 10
 * tabs on it — each tab more opened as *Open in a new tab* opens one, drawn — the memory, and the time of one edit
 * and of one selection with *Sync selection* on and off. With ten, the time to open the first tab, its view changed
 * while it was not open. Then the model opened again over another, with one tab and with its ten kept (WB-23): the
 * time until settled, the memory then, and the time to open a tab of it not opened since.
 */
async function measureTabs(file) {
  const { server, base, modelPath } = await serve(file);
  const executablePath = process.env.LA_GRAM_CHROME;
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: ['--disable-gpu'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
    await page.addInitScript(instrument);
    page.on('crash', () => process.stderr.write('the page crashed … '));
    const { now, state, phase, findings } = watcher(page);
    await page.goto(`${base}/index.html?model=${encodeURIComponent(base + modelPath)}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__bench?.ready != null && window.__LA_GRAM_APP__.components.viewManager.getViews().length > 0, null, {
      timeout: LIMIT_MS,
      polling: 500,
    });
    const view = await page.evaluate(() => {
      const vm = window.__LA_GRAM_APP__.components.viewManager;
      const v = vm.getViews().map((v) => ({ iri: v.iri, nodes: vm.getNodes(v.iri), links: vm.getLinks(v.iri).length })).sort((a, b) => b.nodes.length - a.nodes.length)[0];
      return { iri: v.iri, nodes: v.nodes.length, links: v.links, elements: v.nodes.slice(0, 3).map((n) => n.elementIri) };
    });
    await page.evaluate((iri) => window.__LA_GRAM_UI__.runCommand({ command: 'open-view', value: iri }), view.iri);
    await drawnInUse(page, view.nodes);
    const idle = async () => {
      for (const started = Date.now(); Date.now() - started < LIMIT_MS; ) {
        if (!(await page.evaluate(() => window.__LA_GRAM_APP__.validationPending()))) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      await phase(await now());
    };
    await idle();
    const cdp = await page.context().newCDPSession(page);
    /** The memory after a collection: the JS heap (MB), the DOM's nodes and listeners, the renderer (MiB). */
    const memory = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      const heapMB = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6);
      const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
      return { heapMB, nodes, listeners: jsEventListeners, rendererMiB: rendererMiB() };
    };
    /**
     * One edit: an element of the view renamed, as the Properties tab renames it. The page's own time, until what it
     * set off in this task is done; then until the findings come and the UI has settled after them.
     */
    let renamed = 0;
    const edit = async () => {
      const seen = (await state()).validations.length;
      const start = await now();
      const pageMs = await page.evaluate(
        async ([iri, label]) => {
          const t0 = performance.now();
          window.__LA_GRAM_APP__.components.eventBus.emit('property-edited', {
            elementIri: iri,
            property: 'http://www.w3.org/2004/02/skos/core#prefLabel',
            value: label,
          });
          await new Promise((r) => setTimeout(r, 0));
          return performance.now() - t0;
        },
        [view.elements[0], `Renamed by the benchmark ${++renamed}`],
      );
      const found = await findings(start, seen);
      const settled = await phase(start, start + found.findingsAfterMs);
      return { pageMs: Math.round(pageMs), blockedMs: settled.blockedMs, ms: settled.ms, findingsAfterMs: found.findingsAfterMs };
    };
    /** One selection in the tab in use, the page's own time until what it set off is done: the median of five. */
    const select = () =>
      page.evaluate(async (iris) => {
        const ui = window.__LA_GRAM_UI__;
        const times = [];
        for (let i = 0; i < 5; i++) {
          const t0 = performance.now();
          ui.diagramCanvas.selectIris([iris[i % 2]]);
          await new Promise((r) => setTimeout(r, 0));
          times.push(performance.now() - t0);
        }
        ui.diagramCanvas.selectIris([]);
        await new Promise((r) => setTimeout(r, 0));
        return Math.round(times.sort((a, b) => a - b)[2] * 10) / 10;
      }, view.elements.slice(1));
    const syncSelection = (on) =>
      page.evaluate(async (on) => {
        const ui = window.__LA_GRAM_UI__;
        if (ui.appToolbar.syncSelection !== on) await ui.runCommand({ command: 'split', value: 'sync-selection' });
      }, on);
    /**
     * A tab put in use, as a press on it puts it: the page's own time until its view is drawn there, brought up to date,
     * and what that set off is done.
     */
    const open = (index) =>
      page.evaluate(
        async ([index, n]) => {
          const ui = window.__LA_GRAM_UI__;
          const shapes = () => ui.panes().find((p) => p.inUse)?.element.querySelectorAll('.djs-shape').length ?? 0;
          const t0 = performance.now();
          ui.usePane(index);
          while (shapes() < n || document.querySelector('.la-busy')) await new Promise((r) => requestAnimationFrame(r));
          await new Promise((r) => setTimeout(r, 0));
          return Math.round(performance.now() - t0);
        },
        [index, view.nodes],
      );
    /**
     * The model opened again over another, as *File › Open* opens it: the page's own time until its tabs are back —
     * `tabs` of them, the loader gone, the tab in use drawn — then until the UI has settled.
     */
    const reopen = async (tabs) => {
      await page.evaluate(() => {
        window.__LA_GRAM_UI__.views.flush();
        window.__LA_GRAM_APP__.newModel('Another');
      });
      await phase(await now());
      const start = await now();
      const pageMs = await page.evaluate(
        async ([url, name, tabs, n]) => {
          const ui = window.__LA_GRAM_UI__;
          const text = await (await fetch(url)).text();
          const t0 = performance.now();
          await window.__LA_GRAM_APP__.openModel(text, name);
          const back = () =>
            ui.panes().length === tabs &&
            !document.querySelector('.la-busy') &&
            (ui.panes().find((p) => p.inUse)?.element.querySelectorAll('.djs-shape').length ?? 0) >= n;
          while (!back()) await new Promise((r) => requestAnimationFrame(r));
          await new Promise((r) => setTimeout(r, 0));
          return Math.round(performance.now() - t0);
        },
        [base + modelPath, path.basename(file), tabs, view.nodes],
      );
      const settled = await phase(start, await now());
      await idle();
      return { pageMs, ms: settled.ms, blockedMs: settled.blockedMs };
    };
    const tabCount = () => page.evaluate(() => window.__LA_GRAM_UI__.panes().length);

    const reopenedOne = await reopen(1);
    process.stderr.write(`  opened again with one tab in ${s(reopenedOne.pageMs)} s\n`);
    const rows = [];
    for (const tabs of TAB_COUNTS) {
      while ((await tabCount()) < tabs) {
        await page.evaluate((iri) => window.__LA_GRAM_UI__.openInNewTab(iri), view.iri);
        await drawnInUse(page, view.nodes);
      }
      await idle();
      const row = { tabs, ...(await memory()), edit: await edit() };
      await syncSelection(true);
      row.selectOnMs = await select();
      await syncSelection(false);
      row.selectOffMs = await select();
      await syncSelection(true);
      rows.push(row);
      process.stderr.write(`  ${tabs} tabs: ${row.heapMB} MB heap, edit ${row.edit.pageMs} ms in the page\n`);
    }
    // The first tab, not open since the edit: brought up to date as it opens.
    await edit();
    const openStaleMs = await open(0);
    await idle();
    const reopenedTen = await reopen(TAB_COUNTS.at(-1));
    const restored = await memory();
    // A tab of those brought back, not opened since: the second, the first being in use.
    const openRestoredMs = await open(1);
    process.stderr.write(`  ten tabs kept, opened again in ${s(reopenedTen.pageMs)} s\n`);
    return {
      model: path.basename(file),
      elements: view.nodes,
      relationships: view.links,
      rows,
      openStaleMs,
      reopenedOne,
      reopenedTen,
      restored,
      openRestoredMs,
    };
  } finally {
    await browser.close();
    server.close();
  }
}

/** The heap after a collection, in MB: the page's, and each worker's. */
async function heaps(browser, page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const ui = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6);
  const workers = [];
  const session = await browser.newBrowserCDPSession();
  const { targetInfos } = await session.send('Target.getTargets');
  for (const target of targetInfos.filter((t) => t.type === 'worker')) {
    const { sessionId } = await session.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
    let id = 0;
    const call = (method) =>
      new Promise((resolve) => {
        const mine = ++id;
        const listen = (m) => {
          const message = JSON.parse(m.message);
          if (m.sessionId !== sessionId || message.id !== mine) return;
          session.off('Target.receivedMessageFromTarget', listen);
          resolve(message.result);
        };
        session.on('Target.receivedMessageFromTarget', listen);
        session.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: mine, method }) });
      });
    await call('HeapProfiler.collectGarbage');
    workers.push(Math.round((await call('Runtime.getHeapUsage')).usedSize / 1e6));
  }
  return { ui, workers };
}

const s = (ms) => (ms === null || ms === undefined ? '–' : (ms / 1000).toFixed(ms < 10000 ? 2 : 1));
const ms = (n, digits = 0) => (n === null || n === undefined ? '–' : n.toFixed(digits));
/** The models table's Graph column: depth 5 in the animated pass at CPU rate 1. */
function graphCell(r) {
  const d5 = r.graph?.passes.find((p) => p.pass === PASSES[0].name)?.depths.find((d) => d.depth === 5);
  return d5 ? `${d5.elements}, ${d5.laidOut}, ${s(d5.restMs)}, ${ms(d5.p95FrameMs)}` : '–';
}
function table(rows) {
  const lines = [
    '| Model | Triples | Open (s) | Longest task (s) | UI held at most (s) | Findings (after opening, s) | Validated in the worker: all, SPARQL-based rules (s) | Renderer at its peak: opening, in all (MiB) | Largest view: nodes, open (s) | Rename: UI blocked (ms) | Findings after rename (s) | Open again, over it (s) | Graph, depth 5: elements, laid out, at rest (s), p95 frame (ms) | Heap: UI + worker (MB) |',
    '|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|',
  ];
  for (const r of rows) {
    const validated = r.validated ? `${s(r.validated.ms)}, ${s(r.validated.sparqlMs)}` : '–';
    const renderer = r.rendererMiB.peak === null ? '–' : `${r.rendererMiB.peakOpen}, ${r.rendererMiB.peak}`;
    lines.push(
      `| ${r.model}${r.imported ? ' (imported)' : ''} | ${r.triples?.toLocaleString('en-GB') ?? '–'} | ${s(r.open.ms)} | ${s(r.open.longestMs)} | ${s(r.open.longestHoldMs)} | ${r.open.findings ?? '–'} (${s(r.open.findingsAfterMs)}) | ${validated} | ${renderer} | ${r.view ? `${r.view.nodes}, ${s(r.view.ms)}` : '–'} | ${r.rename?.blockedMs ?? '–'} | ${s(r.rename?.findingsAfterMs)} | ${s(r.again?.ms)} | ${graphCell(r)} | ${r.heapMB.ui} + ${r.heapMB.workers.join(' + ') || 0} |`,
    );
  }
  const slowest = rows.filter((r) => r.validated?.slowest).map((r) => `- ${r.model}: ${r.validated.slowest}`);
  if (slowest.length > 0) lines.push('', 'The slowest SPARQL-based rules of each whole validation:', '', ...slowest);
  return lines.join('\n');
}

/** The sweep: for each size and pass, how it was laid out, the time to rest, the frames, the longest task, the run, the drag. */
function sweepTable(sweep) {
  const lines = [
    `Graph sweep, ${sweep.model} (limits: animateMaxNodes ${sweep.limits?.animateMaxNodes}, liveDragMaxNodes ${sweep.limits?.liveDragMaxNodes}, forceMaxNodes ${sweep.limits?.forceMaxNodes})`,
    '',
    '| Elements | Pass | Laid out | At rest (s) | The call (s) | Median frame (ms) | p95 frame (ms) | Longest task (ms) | after the call (ms) | Steps | Mean step (ms) | Alpha | Drag p95 (ms) |',
    '|--:|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|',
  ];
  for (const r of sweep.rows) {
    if (!r.measured) {
      lines.push(`| ${r.size} | ${r.pass} | not measured | | | | | | | | | | |`);
      continue;
    }
    const drag = r.drag === undefined ? '' : r.drag.measured ? ms(r.drag.p95FrameMs) : `not measured (${r.drag.why})`;
    lines.push(
      `| ${r.size} | ${r.pass} | ${r.laidOut}${r.timedOut ? ' (timed out)' : ''} | ${s(r.restMs)} | ${s(r.callMs)} | ${ms(r.medianFrameMs)} | ${ms(r.p95FrameMs)} | ${ms(r.longestTaskMs)} | ${ms(r.longestAfterCallMs)} | ${r.steps ?? '–'} | ${ms(r.meanStepMs, 1)} | ${r.alpha === undefined ? '–' : r.alpha.toFixed(3)} | ${drag} |`,
    );
  }
  return lines.join('\n');
}

/** *Arrange view…*: for each diagram and pass, how it was laid out, the time taken, the UI blocked, the longest task. */
function layoutTable(layouts) {
  const lines = [
    'Arrange view',
    '',
    '| Elements | Relationships | Pass | Laid out by | Arranged in (s) | UI blocked (ms) | Longest task (ms) | Overlapping pairs |',
    '|--:|--:|---|---|--:|--:|--:|--:|',
  ];
  for (const l of layouts)
    for (const r of l.rows)
      lines.push(
        r.timedOut
          ? `| ${l.elements} | ${l.relationships} | ${r.pass} | timed out | | | | |`
          : `| ${l.elements} | ${l.relationships} | ${r.pass} | ${r.engine === 'elk' ? 'ELK' : 'the grid'} | ${s(r.ms)} | ${ms(r.blockedMs)} | ${ms(r.longestTaskMs)} | ${r.overlaps} |`,
      );
  return lines.join('\n');
}

/** Tabs on the bench view: the memory and the times for each number of tabs, then opening them and the model again. */
function tabsTable(t) {
  const lines = [
    `Tabs on the bench view (${t.elements.toLocaleString('en-GB')} elements, ${t.relationships.toLocaleString('en-GB')} relationships)`,
    '',
    '| Tabs | Heap (MB) | DOM nodes | Listeners | Renderer (MiB) | Edit: in the page (ms) | Edit: UI blocked, findings included (ms) | Selection, Sync selection on (ms) | Selection, off (ms) |',
    '|--:|--:|--:|--:|--:|--:|--:|--:|--:|',
  ];
  for (const r of t.rows)
    lines.push(
      `| ${r.tabs} | ${r.heapMB} | ${r.nodes.toLocaleString('en-GB')} | ${r.listeners.toLocaleString('en-GB')} | ${r.rendererMiB ?? '–'} | ${r.edit.pageMs} | ${r.edit.blockedMs} | ${r.selectOnMs} | ${r.selectOffMs} |`,
    );
  const last = t.rows.at(-1)?.tabs;
  lines.push(
    '',
    `- A tab opened, its view changed while it was not open (${last} tabs): ${t.openStaleMs} ms`,
    `- The model opened again, one tab: ${s(t.reopenedOne.pageMs)} s (UI blocked ${t.reopenedOne.blockedMs} ms)`,
    `- The model opened again, its ${last} tabs kept: ${s(t.reopenedTen.pageMs)} s (UI blocked ${t.reopenedTen.blockedMs} ms); then ${t.restored.heapMB} MB heap, ${t.restored.nodes.toLocaleString('en-GB')} DOM nodes, ${t.restored.listeners.toLocaleString('en-GB')} listeners, renderer ${t.restored.rendererMiB ?? '–'} MiB`,
    `- A tab of those opened, not opened since: ${t.openRestoredMs} ms`,
  );
  return lines.join('\n');
}

/** *Arrange view…*'s check: at CPU rate 1, a diagram of up to 2 000 elements laid out by ELK, nothing over anything. */
function layoutErrors(layouts) {
  const errors = [];
  for (const l of layouts)
    for (const r of l.rows.filter((r) => r.rate === 1)) {
      if (r.timedOut) errors.push(`${l.elements} elements, ${r.pass}: not arranged`);
      else if (r.engine !== 'elk') errors.push(`${l.elements} elements, ${r.pass}: placed in the grid (${r.message})`);
      else if (r.overlaps > 0) errors.push(`${l.elements} elements, ${r.pass}: ${r.overlaps} pairs of elements over one another`);
    }
  return errors;
}

/**
 * The sweep's checks: every row laid out as its limits say — animated up to
 * animateMaxNodes in an animated pass, laid out at once otherwise, in rings above
 * forceMaxNodes — and no node limit above the sweep's largest size.
 */
function sweepErrors(sweep) {
  const errors = [];
  const limits = sweep.limits;
  if (!limits) return [`${sweep.model}: the Graph tab gave no limits`];
  for (const name of ['animateMaxNodes', 'liveDragMaxNodes', 'forceMaxNodes'])
    if (!(limits[name] <= LIMIT_CEILING)) errors.push(`${name} is ${limits[name]}: above ${LIMIT_CEILING}, the sweep's largest size`);
  for (const r of sweep.rows.filter((r) => r.measured)) {
    const expected = r.size > limits.forceMaxNodes ? 'rings' : !r.reducedMotion && r.size <= limits.animateMaxNodes ? 'animated' : 'at once';
    if (r.timedOut) errors.push(`${r.size} elements, ${r.pass}: did not come to rest`);
    if (r.elements !== r.size) errors.push(`${r.size} elements, ${r.pass}: drew ${r.elements}`);
    if (r.laidOut !== expected) errors.push(`${r.size} elements, ${r.pass}: laid out ${r.laidOut}; the limits say ${expected}`);
  }
  return errors;
}

async function main() {
  const opts = options(process.argv.slice(2));
  if (!existsSync(path.join(WEB, 'index.html'))) {
    console.error('Build the web app first: npm run build:web');
    process.exit(1);
  }
  const files = opts.alone ? [] : [...opts.sizes.map((n) => generated(n, opts.viewSize, opts.nesting)), ...opts.files.map((f) => path.resolve(f))];
  const rows = [];
  for (const file of files) {
    process.stderr.write(`${path.basename(file)} … `);
    const row = await measureModel(file);
    process.stderr.write(`${row.imported ? 'imported' : 'opened'} in ${s(row.open.ms)} s\n`);
    rows.push(row);
  }
  // The graph model's sweep, after the other models (or alone, with --graph).
  const sweeps = [];
  if (opts.graph) {
    const graphFile = generatedGraph();
    process.stderr.write(`${path.basename(graphFile)}, the Graph tab's sweep …\n`);
    sweeps.push(await measureSweep(graphFile));
  }
  // Arrange view, last (or alone, with --layout).
  const layouts = [];
  if (opts.layout)
    for (const size of LAYOUT_SIZES) {
      const file = generatedLayout(size);
      process.stderr.write(`${path.basename(file)}, Arrange view …\n`);
      layouts.push(await measureLayout(file));
    }
  // Tabs on the bench view, last (or alone, with --tabs).
  let tabs = null;
  if (opts.tabs) {
    const file = generatedLayout(TABS_VIEW_ELEMENTS);
    process.stderr.write(`${path.basename(file)}, tabs …\n`);
    tabs = await measureTabs(file);
  }
  mkdirSync(path.dirname(opts.out), { recursive: true });
  writeFileSync(opts.out, JSON.stringify({ date: new Date().toISOString(), rows, sweeps, layouts, tabs }, null, 1));
  if (rows.length > 0) console.log(table(rows) + '\n');
  for (const sweep of sweeps) console.log(sweepTable(sweep) + '\n');
  if (layouts.length > 0) console.log(layoutTable(layouts) + '\n');
  if (tabs) console.log(tabsTable(tabs) + '\n');
  console.log(path.relative(ROOT, opts.out));
  // After the results are written, so that a run that fails keeps them.
  const errors = sweeps.flatMap(sweepErrors);
  if (errors.length > 0) console.error(`\nThe Graph tab's limits do not hold:\n${errors.map((e) => `- ${e}`).join('\n')}`);
  const layoutFailures = layoutErrors(layouts);
  if (layoutFailures.length > 0) console.error(`\nArrange view did not lay out:\n${layoutFailures.map((e) => `- ${e}`).join('\n')}`);
  if (errors.length > 0 || layoutFailures.length > 0) process.exit(1);
}

await main();
