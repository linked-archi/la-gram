/**
 * Step 2: screen recording, one clip per scene, paced to its narration.
 *
 *   npm run build:web && node scripts/video/record.mjs [scene-id …]
 *
 * Same set-up as scripts/docs/screenshots.mjs: the production web build, the
 * shop example, system Chrome. Each scene gets its own context (a clean app),
 * a visible cursor that glides to what it clicks, and is held until its
 * narration (build/video/durations.json) has been spoken.
 * Writes build/video/clips/<id>.webm and build/video/trims.json (load time to cut).
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SCENES } from './scenes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WEB = path.join(ROOT, 'dist/web');
const EXAMPLES = path.join(ROOT, 'docs-site/examples');
const OUT = path.join(ROOT, 'build/video');
const CLIPS = path.join(OUT, 'clips');
const MODEL_PATH = '/la-gram/?model=docs/examples/shop.ttl&assets=offline';
const SHOP = 'https://example.org/acme/shop/';
const SIZE = { width: 1920, height: 1080 };
const TAIL_MS = 800;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.ttl': 'text/turtle', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.trig': 'application/trig' };

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
function resolveFile(p) {
  for (const [prefix, root] of [['/la-gram/docs/examples/', EXAMPLES], ['/la-gram/', WEB]]) {
    if (!p.startsWith(prefix)) continue;
    const f = path.resolve(root, p.slice(prefix.length) || 'index.html');
    if (!f.startsWith(root)) return null;
    return isFile(f) ? f : isFile(path.join(f, 'index.html')) ? path.join(f, 'index.html') : null;
  }
  return null;
}
async function startServer() {
  const server = createServer((req, res) => {
    const file = resolveFile(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/** A cursor Playwright's video otherwise lacks, with a ring on each click. */
const CURSOR = () => {
  const add = () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:22px;height:22px;margin:-11px 0 0 -11px;' +
      'border-radius:50%;background:rgba(255,80,40,.35);border:2px solid rgba(255,80,40,.9);transition:transform .15s;left:-50px;top:-50px';
    document.body.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { c.style.transform = 'scale(.6)'; }, true);
    addEventListener('mouseup', () => { c.style.transform = 'scale(1)'; }, true);
  };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add();
};

const pauseFn = (ms) => new Promise((r) => setTimeout(r, ms));
function helpers(page) {
  let pos = { x: SIZE.width / 2, y: SIZE.height / 2 };
  const glideClick = async (locator) => {
    await locator.waitFor({ state: 'visible', timeout: 15_000 });
    const b = await locator.boundingBox();
    const to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await page.mouse.move(to.x, to.y, { steps: 25 });
    pos = to;
    await pauseFn(250);
    await locator.click();
    await pauseFn(900);
  };
  const shape = (local) => `.la-diagram-host .djs-shape[data-element-id="${SHOP}${local}"]`;
  return {
    page, shape, pause: pauseFn,
    click: (sel) => glideClick(page.locator(sel).first()),
    select: (local) => glideClick(page.locator(shape(local)).first()),
    async showTab(id) {
      const tab = page.locator(`app-shell .tab[data-tab="${id}"]`);
      if ((await tab.getAttribute('aria-selected')) !== 'true') await glideClick(tab);
    },
  };
}

async function main() {
  if (!isFile(path.join(WEB, 'index.html'))) { console.error('dist/web is missing: run npm run build:web first.'); return 2; }
  const durFile = path.join(OUT, 'durations.json');
  const durations = existsSync(durFile) ? JSON.parse(readFileSync(durFile, 'utf8')) : {};
  const only = process.argv.slice(2);
  mkdirSync(CLIPS, { recursive: true });
  const trimsFile = path.join(OUT, 'trims.json');
  const trims = existsSync(trimsFile) ? JSON.parse(readFileSync(trimsFile, 'utf8')) : {};
  const { server, origin } = await startServer();
  const browser = await chromium.launch(process.env.LA_GRAM_CHROME ? { executablePath: process.env.LA_GRAM_CHROME } : { channel: 'chrome' });
  try {
    for (const scene of SCENES) {
      if (only.length && !only.includes(scene.id)) continue;
      const tmp = path.join(CLIPS, 'tmp-' + scene.id);
      const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: tmp, size: SIZE } });
      await context.addInitScript(CURSOR);
      const page = await context.newPage();
      const t0 = Date.now();
      await page.goto(origin + MODEL_PATH);
      await page.waitForFunction(() => window.__LA_GRAM_APP__?.loadedMetamodel && window.__LA_GRAM_UI__, null, { timeout: 30_000 });
      await page.locator('.la-diagram-host .djs-shape[data-element-id]').nth(7).waitFor({ state: 'attached', timeout: 15_000 });
      await pauseFn(500);
      const start = Date.now();
      trims[scene.id] = (start - t0) / 1000;
      await scene.steps(helpers(page));
      const target = (durations[scene.id] ?? 4) * 1000 + TAIL_MS;
      const left = target - (Date.now() - start);
      if (left > 0) await pauseFn(left);
      const video = page.video();
      await context.close();
      renameSync(await video.path(), path.join(CLIPS, scene.id + '.webm'));
      console.log(`${scene.id}: recorded ${((Date.now() - start) / 1000).toFixed(1)} s`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  writeFileSync(trimsFile, JSON.stringify(trims, null, 2));
  return 0;
}
process.exitCode = await main();
