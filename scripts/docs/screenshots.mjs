/**
 * The User guide's screenshots: la-gram's production web build, in Chrome,
 * with the documentation's example model open.
 *
 *   npm run build:web            first: the screenshots are of dist/web
 *   npm run docs:screenshots     writes docs-site/assets/screenshots/guide/<page>/*.png
 *
 * The model is docs-site/examples/shop.ttl, Acme's online shop, opened as the
 * published site opens it: /la-gram/?model=docs/examples/shop.ttl&assets=offline.
 * Gift wrapping is realized by nothing on purpose: validation-tab.png shows
 * the ServiceWithoutRealizationShape warning it raises, and the model says so
 * in its skos:editorialNote. Do not "fix" the model. The script waits for that
 * warning, and stops if it is gone.
 *
 * One shot, models-and-views/definitions.png, opens the example with definitions of its own
 * added (SHOP_DEFINITIONS, served beside it by this script alone): Model settings lists what a
 * model defines for itself only for a model that defines something, and the example defines
 * nothing. The example stays as it is: the kernel's interoperability fixture and la-gram-git's
 * check read it byte for byte.
 *
 * Each shot gets a browser context of its own, so nothing a shot leaves in
 * storage (a bottom tab, a panel's width) reaches the next. Every wait is for
 * a state, never for a time. The PNGs are written only once every shot has
 * succeeded, so a failed run leaves the committed ones as they were.
 *
 * Chrome is the system's (channel "chrome"), or the one LA_GRAM_CHROME names.
 *
 * Exit 0 when all of them are written; 1 when a shot fails (a wait timed out, the
 * page threw) or a file cannot be written; 2 when the build, the model or
 * Chrome is missing.
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WEB = path.join(ROOT, 'dist/web');
const EXAMPLES = path.join(ROOT, 'docs-site/examples');
const OUT = path.join(ROOT, 'docs-site/assets/screenshots');
const MODEL_PATH = '/la-gram/?model=docs/examples/shop.ttl&assets=offline';
/** Where this script serves the example with SHOP_DEFINITIONS added, and the page that opens it. */
const WITH_DEFINITIONS = '/la-gram/screenshots/shop-with-definitions.ttl';
const WITH_DEFINITIONS_PATH = '/la-gram/?model=screenshots/shop-with-definitions.ttl&assets=offline';
const SHOP = 'https://example.org/acme/shop/';
const VIEWPORT = { width: 1600, height: 1000 };
const SCALE = 2;
/** How long a state may take to arrive (the app's start gets longer). */
const WAIT_MS = 15_000;
const READY_MS = 30_000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  // Chrome refuses a streamed WebAssembly module served as anything else.
  '.wasm': 'application/wasm',
  '.ttl': 'text/turtle; charset=utf-8',
  '.trig': 'application/trig',
  '.nt': 'application/n-triples',
  '.nq': 'application/n-quads',
  '.jsonld': 'application/ld+json',
  '.rdf': 'application/rdf+xml',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** A wait or a step that did not happen: the shot and what it waited for. */
class ShotError extends Error {}

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** /la-gram/docs/examples/ is the example folder, as the published site has it; the rest of /la-gram/ is the build. */
function resolveFile(pathname) {
  const mounts = [
    ['/la-gram/docs/examples/', EXAMPLES],
    ['/la-gram/', WEB],
  ];
  for (const [prefix, root] of mounts) {
    if (!pathname.startsWith(prefix)) continue;
    const wanted = path.resolve(root, pathname.slice(prefix.length) || 'index.html');
    // Refuse anything that escapes the folder.
    if (wanted !== root && !wanted.startsWith(root + path.sep)) return { status: 403 };
    const file = isFile(wanted) ? wanted : isFile(path.join(wanted, 'index.html')) ? path.join(wanted, 'index.html') : null;
    return file ? { file } : { status: 404 };
  }
  return { status: 404 };
}

/** The build and the examples, and what this script makes: `made`, a text and its type by its path. */
async function startServer(made) {
  const server = createServer((request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      return response.writeHead(400).end('Bad Request');
    }
    if (pathname.includes('\0')) return response.writeHead(400).end('Bad Request');
    const entry = made.get(pathname);
    if (entry) {
      const body = Buffer.from(entry.body, 'utf8');
      response.writeHead(200, { 'Content-Type': entry.type, 'Content-Length': String(body.length), 'Cache-Control': 'no-store' });
      return response.end(body);
    }
    const { file, status } = resolveFile(pathname);
    if (!file) return response.writeHead(status).end(status === 403 ? 'Forbidden' : 'Not Found');
    response.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(statSync(file).size),
      'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(response);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/** The element of an IRI in the example, as the canvas draws it. */
const shape = (local) => `.la-diagram-host .djs-shape[data-element-id="${SHOP}${local}"]`;

/** Wait for `locator`, naming the shot and the selector if it does not come. */
async function waitFor(shot, locator, selector, state = 'visible', timeout = WAIT_MS) {
  try {
    await locator.first().waitFor({ state, timeout });
  } catch {
    throw new ShotError(`${shot}: timed out after ${timeout / 1000} s waiting for ${selector} (${state})`);
  }
}

/** Poll until `test(texts)` holds, where texts are the elements' innerText, trimmed. */
async function waitForText(shot, locator, selector, test, what, timeout = WAIT_MS) {
  const until = Date.now() + timeout;
  for (;;) {
    const texts = await locator.evaluateAll((elements) => elements.map((e) => e.innerText.trim())).catch(() => []);
    if (test(texts)) return texts;
    if (Date.now() > until) throw new ShotError(`${shot}: timed out after ${timeout / 1000} s waiting for ${selector} ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Open the example, or the shot's model, which is the example with more; wait for the app and for the diagram. */
async function commonLoad(shot, page, origin, modelPath = MODEL_PATH) {
  await page.goto(origin + modelPath, { waitUntil: 'load' });
  try {
    await page.waitForFunction(
      () => Boolean(window.__LA_GRAM_APP__?.loadedMetamodel) && Boolean(window.__LA_GRAM_UI__),
      null,
      { timeout: READY_MS },
    );
  } catch {
    throw new ShotError(`${shot}: timed out after ${READY_MS / 1000} s waiting for the app (window.__LA_GRAM_APP__.loadedMetamodel, window.__LA_GRAM_UI__)`);
  }
  await waitFor(shot, page.locator('palette-panel .palette-item'), 'palette-panel .palette-item', 'attached', READY_MS);
  await waitFor(shot, page.locator(shape('gift-wrapping')), shape('gift-wrapping'), 'attached');
  const shapes = page.locator('.la-diagram-host .djs-shape[data-element-id]');
  const until = Date.now() + WAIT_MS;
  while ((await shapes.count()) < 8) {
    if (Date.now() > until) throw new ShotError(`${shot}: timed out waiting for 8 .la-diagram-host .djs-shape[data-element-id], ${await shapes.count()} drawn`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Select an element as a user does: a click at the centre of its shape. */
async function select(shot, page, local) {
  const locator = page.locator(shape(local));
  await waitFor(shot, locator, shape(local));
  await locator.click();
}

/**
 * Show a bottom tab. A click on the tab already showing folds the panel, so the
 * tab is clicked only when it is not the one selected.
 */
async function showTab(shot, page, id) {
  const selector = `app-shell .tab[data-tab="${id}"]`;
  const tab = page.locator(selector);
  await waitFor(shot, tab, selector);
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  try {
    await page.locator(`${selector}[aria-selected="true"]`).waitFor({ state: 'visible', timeout: WAIT_MS });
  } catch {
    throw new ShotError(`${shot}: timed out waiting for ${selector}[aria-selected="true"]`);
  }
}

async function click(shot, page, selector) {
  const locator = page.locator(selector);
  await waitFor(shot, locator, selector);
  await locator.first().click();
}

/** The union of the boxes, grown by `padding` on every side, inside the viewport. */
async function clipOf(shot, page, selectors, padding) {
  const boxes = [];
  for (const selector of selectors) {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new ShotError(`${shot}: ${selector} has no box to clip to`);
    boxes.push(box);
  }
  const left = Math.max(0, Math.min(...boxes.map((b) => b.x)) - padding);
  const top = Math.max(0, Math.min(...boxes.map((b) => b.y)) - padding);
  const right = Math.min(VIEWPORT.width, Math.max(...boxes.map((b) => b.x + b.width)) + padding);
  const bottom = Math.min(VIEWPORT.height, Math.max(...boxes.map((b) => b.y + b.height)) + padding);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * What the example defines for itself in definitions.png, appended to it: 4 profiles, 6 property definitions and 1
 * list of values, a row of each kind the page describes. Microservice is a kind of Application Component; Costed is
 * for an Application Component or a Node, Customer-facing for a Service, with a priority from the list, and Seasonal
 * for any concept. Of the properties, four are a profile's, and two of no profile: Owner, which the model itself has,
 * and Review date, which nothing has. Every node is named: model data has no blank nodes.
 */
const SHOP_DEFINITIONS = `@prefix arch: <https://meta.linked.archi/core#>.
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix owl: <http://www.w3.org/2002/07/owl#>.
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>.
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#>.
@prefix schema: <https://schema.org/>.
@prefix sh: <http://www.w3.org/ns/shacl#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix xsd: <http://www.w3.org/2001/XMLSchema#>.
@prefix m: <${SHOP}>.
@prefix k: <https://example.org/acme/kinds#>.

k:Microservice a owl:Class; rdfs:subClassOf am4:ApplicationComponent; skos:prefLabel "Microservice"@en.
k:Costed a owl:Class; skos:prefLabel "Costed"@en.
k:CostedShape a sh:NodeShape; sh:targetClass k:Costed; sh:or k:CostedShape-or-1.
k:CostedShape-or-1 rdf:first k:CostedShape-component; rdf:rest k:CostedShape-or-2.
k:CostedShape-or-2 rdf:first k:CostedShape-node; rdf:rest rdf:nil.
k:CostedShape-component sh:class am4:ApplicationComponent.
k:CostedShape-node sh:class am4:Node.
k:CustomerFacing a owl:Class; skos:prefLabel "Customer-facing"@en.
k:CustomerFacingShape a sh:NodeShape; sh:targetClass k:CustomerFacing; sh:class am4:Service; sh:property k:CustomerFacingShape-priority.
k:CustomerFacingShape-priority sh:path k:priority; sh:in k:CustomerFacingShape-priority-1.
k:CustomerFacingShape-priority-1 rdf:first k:high; rdf:rest k:CustomerFacingShape-priority-2.
k:CustomerFacingShape-priority-2 rdf:first k:medium; rdf:rest k:CustomerFacingShape-priority-3.
k:CustomerFacingShape-priority-3 rdf:first k:low; rdf:rest rdf:nil.
k:Seasonal a owl:Class; skos:prefLabel "Seasonal"@en.
k:instances a owl:DatatypeProperty; skos:prefLabel "Instances"@en; arch:domainIncludes k:Microservice; rdfs:range xsd:integer.
k:monthlyCost a owl:DatatypeProperty; skos:prefLabel "Monthly cost"@en; arch:domainIncludes k:Costed; rdfs:range xsd:decimal; schema:rangeIncludes schema:MonetaryAmount.
k:priority a owl:ObjectProperty; skos:prefLabel "Priority"@en; arch:domainIncludes k:CustomerFacing.
k:availableUntil a owl:DatatypeProperty; skos:prefLabel "Available until"@en; arch:domainIncludes k:Seasonal; rdfs:range xsd:date.
k:owner a rdf:Property; skos:prefLabel "Owner"@en; rdfs:range xsd:string.
k:reviewDate a rdf:Property; skos:prefLabel "Review date"@en; rdfs:range xsd:date.
k:Priority a skos:ConceptScheme; skos:prefLabel "Priority"@en.
k:high a skos:Concept; skos:inScheme k:Priority; skos:prefLabel "High"@en.
k:medium a skos:Concept; skos:inScheme k:Priority; skos:prefLabel "Medium"@en.
k:low a skos:Concept; skos:inScheme k:Priority; skos:prefLabel "Low"@en.
m:payments a k:Microservice; k:instances 3.
m:web-shop a k:Costed; k:monthlyCost 1200.00.
m:shop-server a k:Costed; k:monthlyCost 340.00.
m:online-ordering a k:CustomerFacing; k:priority k:high.
m:card-payment a k:CustomerFacing; k:priority k:high.
m:gift-wrapping a k:CustomerFacing, k:Seasonal; k:priority k:low; k:availableUntil "2026-12-24"^^xsd:date.
m:model k:owner "Shop team".
`;

/** The shots of design §12: the steps after the common load, the waits, and the clip. */
const SHOTS = [
  {
    file: 'guide/index/workbench.png',
    async take() {
      return null;
    },
  },
  {
    file: 'guide/canvas/context-pad.png',
    async take(shot, page) {
      await select(shot, page, 'web-shop');
      await waitFor(shot, page.locator('.djs-context-pad.open'), '.djs-context-pad.open');
      return clipOf(shot, page, [shape('web-shop'), '.djs-context-pad.open'], 24);
    },
  },
  {
    file: 'guide/canvas/connect-existing-or-new.png',
    async take(shot, page) {
      // Card payment's Serving of Web shop taken off the view, then drawn again with the pad's Connect: asked first.
      const serving = `${SHOP}card-payment-serves-web-shop`;
      await page.evaluate((iri) => window.__LA_GRAM_UI__.diagramCanvas.selectIris([iri]), serving);
      await page.keyboard.press('Delete');
      await waitFor(shot, page.locator(`.la-diagram-host .djs-connection[data-element-id="${serving}"]`), 'the Serving’s line', 'detached');
      await select(shot, page, 'card-payment');
      await click(shot, page, '.djs-context-pad.open .context-pad-connect');
      const target = await page.locator(shape('web-shop')).first().boundingBox();
      if (!target) throw new ShotError(`${shot}: ${shape('web-shop')} has no box`);
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.up();
      await waitFor(shot, page.locator('.djs-popup .entry-header'), '.djs-popup .entry-header');
      await waitFor(shot, page.locator('.djs-popup .entry:has(.la-reuse-type)'), '.djs-popup .entry:has(.la-reuse-type)');
      return clipOf(shot, page, [shape('card-payment'), shape('web-shop'), '.djs-popup'], 24);
    },
  },
  {
    file: 'guide/appearance/appearance-tab.png',
    async take(shot, page) {
      await select(shot, page, 'web-shop');
      await showTab(shot, page, 'properties');
      await click(shot, page, 'property-panel .vtab[data-tab="appearance"]');
      await waitFor(shot, page.locator('property-panel .vtab[data-tab="appearance"][aria-selected="true"]'), 'property-panel .vtab[data-tab="appearance"][aria-selected="true"]');
      await waitFor(shot, page.locator('property-panel .pane[data-tab="appearance"]'), 'property-panel .pane[data-tab="appearance"]');
      return clipOf(shot, page, ['app-shell .panel-bottom'], 0);
    },
  },
  {
    file: 'guide/settings/styles-tab.png',
    async take(shot, page) {
      // Web shop's look saved as "Strategic", then given a look for executives in File › Settings… › Styles, open.
      const EXECUTIVE = 'https://meta.linked.archi/archimate4/presentation-contexts#ExecutiveContext';
      const colour = (locator, value) =>
        locator.evaluate((input, v) => {
          input.value = v;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }, value);
      await select(shot, page, 'web-shop');
      await showTab(shot, page, 'properties');
      await click(shot, page, 'property-panel .vtab[data-tab="appearance"]');
      const fill = 'property-panel .appearance-field[data-field="fillColor"] input[type="color"]';
      await waitFor(shot, page.locator(fill), fill);
      await colour(page.locator(fill).first(), '#ff6f00');
      await click(shot, page, 'property-panel .style-actions .style-save');
      const name = '.la-dialog #la-form-name';
      await waitFor(shot, page.locator(name), name);
      await page.locator(name).fill('Strategic');
      await click(shot, page, '.la-dialog .la-button.primary');
      await waitFor(shot, page.locator('.la-dialog'), '.la-dialog', 'detached');
      await click(shot, page, 'property-panel .style-actions .style-manage');
      const cell = `.la-dialog style-sets-editor .style-look[data-context="${EXECUTIVE}"]`;
      await waitFor(shot, page.locator(cell), cell);
      await page.locator(cell).first().click();
      const field = `.la-dialog style-sets-editor .style-look-editor[data-context="${EXECUTIVE}"] .appearance-field[data-field="fillColor"] input[type="color"]`;
      await waitFor(shot, page.locator(field), field);
      await colour(page.locator(field).first(), '#d93025');
      await waitFor(shot, page.locator(`${cell}[aria-pressed="true"] .look-preview:not([data-unset])`), `${cell} given a look`);
      return clipOf(shot, page, ['.la-dialog'], 0);
    },
  },
  {
    file: 'guide/validation/validation-tab.png',
    async take(shot, page) {
      await showTab(shot, page, 'validation');
      const selector = 'validation-panel .result-item.warning';
      try {
        await waitForText(
          shot,
          page.locator(selector),
          selector,
          (texts) => texts.some((t) => t.includes('Gift wrapping') && t.includes('is not realized by anything')),
          'naming Gift wrapping',
        );
      } catch (error) {
        if (!(error instanceof ShotError)) throw error;
        throw new ShotError(
          `${shot}: the planted warning on Gift wrapping is missing: see docs-site/examples/shop.ttl's editorial note (waited for ${selector})`,
        );
      }
      return clipOf(shot, page, ['app-shell .panel-bottom'], 0);
    },
  },
  {
    file: 'guide/sparql/questions-menu.png',
    async take(shot, page) {
      await showTab(shot, page, 'sparql');
      await click(shot, page, 'sparql-editor .questions-btn');
      await waitFor(shot, page.locator('sparql-editor .questions-menu'), 'sparql-editor .questions-menu');
      await waitFor(shot, page.locator('sparql-editor .questions-menu button.question'), 'sparql-editor .questions-menu button.question');
      return clipOf(shot, page, ['app-shell .panel-bottom', 'sparql-editor .questions-menu'], 0);
    },
  },
  {
    file: 'guide/graph/graph-tab.png',
    async take(shot, page) {
      await select(shot, page, 'web-shop');
      await showTab(shot, page, 'graph');
      await click(shot, page, 'graph-panel .depth button[data-depth="2"]');
      const layout = page.locator('graph-panel select[aria-label="Layout"]');
      await waitFor(shot, layout, 'graph-panel select[aria-label="Layout"]');
      // Force is live: at rest first, so that a choice that restarts it starts from the same place each time,
      // then at rest again, framed.
      const settled = 'graph-panel .cy[data-layout="settled"]';
      await waitFor(shot, page.locator(settled), settled, 'attached');
      await layout.selectOption('force');
      await waitFor(shot, page.locator(settled), settled, 'attached');
      await waitFor(shot, page.locator('graph-panel .cy canvas'), 'graph-panel .cy canvas', 'attached');
      await waitForText(shot, page.locator('graph-panel .root'), 'graph-panel .root', (t) => t.some((x) => x.startsWith('Web shop')), 'starting "Web shop"');
      await waitForText(
        shot,
        page.locator('graph-panel .stats'),
        'graph-panel .stats',
        (t) => t.some((x) => /^\d+ elements · \d+ relationships$/.test(x)),
        'matching "N elements · N relationships"',
      );
      return clipOf(shot, page, ['app-shell .panel-bottom'], 0);
    },
  },
  {
    file: 'guide/rdf-panel/rdf-panel.png',
    async take(shot, page) {
      await click(shot, page, 'app-toolbar button[data-command="toggle-rdf"]');
      await waitFor(shot, page.locator('rdf-panel'), 'rdf-panel');
      const scope = page.locator('rdf-panel select.scope');
      await waitFor(shot, scope, 'rdf-panel select.scope');
      const until = Date.now() + WAIT_MS;
      while ((await scope.inputValue()) !== 'view') {
        if (Date.now() > until) throw new ShotError(`${shot}: timed out waiting for rdf-panel select.scope to be "view"`);
        await new Promise((r) => setTimeout(r, 100));
      }
      await waitForText(shot, page.locator('rdf-panel .code'), 'rdf-panel .code', (t) => t.some((x) => x.includes('arch-vis:ArchNode')), 'containing arch-vis:ArchNode');
      return clipOf(shot, page, ['app-shell .panel-rdf'], 0);
    },
  },
  {
    file: 'guide/metamodels/metamodels-menu.png',
    async take(shot, page) {
      await click(shot, page, 'app-toolbar button[data-menu="metamodels"]');
      await waitFor(shot, page.locator('app-toolbar .dropdown'), 'app-toolbar .dropdown');
      // The Loaded heading, and at least one section of the catalogue below it.
      // The headings are uppercase by CSS, and innerText is what is rendered.
      await waitForText(
        shot,
        page.locator('app-toolbar .dropdown .group'),
        'app-toolbar .dropdown .group',
        (t) => t[0]?.toLowerCase() === 'loaded' && t.length >= 2,
        'headed "Loaded", with at least one more',
      );
      return clipOf(shot, page, ['app-toolbar button[data-menu="metamodels"]', 'app-toolbar .dropdown'], 24);
    },
  },
  {
    file: 'guide/model-tree/filter-options.png',
    async take(shot, page) {
      await click(shot, page, 'model-explorer .filter-options-btn');
      await waitFor(shot, page.locator('model-explorer .filter-options'), 'model-explorer .filter-options');
      await click(shot, page, 'model-explorer .filter-options [data-condition="in-no-view"] input');
      // What no view holds: the Shop server and Hosting, and the relationships from them.
      await waitForText(
        shot,
        page.locator('model-explorer .row[data-kind="element"] .label'),
        'model-explorer .row[data-kind="element"] .label',
        (t) => t.length === 2 && t.includes('Shop server') && t.includes('Hosting'),
        'to be Shop server and Hosting',
      );
      return clipOf(shot, page, ['model-explorer', 'model-explorer .filter-options'], 0);
    },
  },
  {
    file: 'guide/models-and-views/definitions.png',
    model: WITH_DEFINITIONS_PATH,
    async take(shot, page) {
      // The model's name in the toolbar opens Model settings, whose last part lists what the model defines.
      await click(shot, page, 'app-toolbar button.model-name');
      const dialog = '.la-dialog[aria-label="Model settings"]';
      await waitFor(shot, page.locator(dialog), dialog);
      // The headings are uppercase by CSS, and innerText is what is rendered.
      const headings = `${dialog} own-definitions-list h3`;
      await waitForText(
        shot,
        page.locator(headings),
        headings,
        (t) => t.map((x) => x.toLowerCase()).join(' | ') === 'profiles (4) | property definitions (6) | lists of values (1)',
        'to be Profiles (4), Property definitions (6) and Lists of values (1)',
      );
      // In a window this tall the dialog's body scrolls: scrolled to its end, and the part alone clipped, as wide as
      // the dialog, from just under the rule above its title to the end of its last table.
      await page.locator(`${dialog} .la-dialog-body`).evaluate((body) => body.scrollTo(0, body.scrollHeight));
      const frame = await page.locator(dialog).boundingBox();
      const heading = await page.locator(`${dialog} .la-form-section-title`, { hasText: 'Definitions' }).boundingBox();
      const list = await page.locator(`${dialog} own-definitions-list`).boundingBox();
      if (!frame || !heading || !list) throw new ShotError(`${shot}: Model settings, its Definitions title or its list has no box to clip to`);
      const top = heading.y - 8;
      return { x: frame.x, y: top, width: frame.width, height: list.y + list.height + 16 - top };
    },
  },
];

async function main() {
  if (!isFile(path.join(WEB, 'index.html'))) {
    console.error(`${path.relative(ROOT, path.join(WEB, 'index.html'))} is missing: run npm run build:web first.`);
    return 2;
  }
  if (!isFile(path.join(EXAMPLES, 'shop.ttl'))) {
    console.error(`${path.relative(ROOT, path.join(EXAMPLES, 'shop.ttl'))} is missing: the screenshots show that model.`);
    return 2;
  }
  const chrome = process.env.LA_GRAM_CHROME;
  const shop = readFileSync(path.join(EXAMPLES, 'shop.ttl'), 'utf8');
  const { server, origin } = await startServer(new Map([[WITH_DEFINITIONS, { type: TYPES['.ttl'], body: `${shop}\n${SHOP_DEFINITIONS}` }]]));
  let browser;
  try {
    try {
      browser = await chromium.launch({ ...(chrome ? { executablePath: chrome } : { channel: 'chrome' }), args: ['--disable-gpu'] });
    } catch (error) {
      console.error(
        `Chrome did not start (${chrome ? `LA_GRAM_CHROME=${chrome}` : "channel 'chrome'"}): ${error.message.split('\n')[0]}\n` +
          'Install Google Chrome, or set LA_GRAM_CHROME to the path of a Chrome or Chromium executable.',
      );
      return 2;
    }
    const taken = [];
    for (const { file, model, take } of SHOTS) {
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: SCALE, colorScheme: 'light' });
      try {
        // Nothing leaves the machine: the example is opened with assets=offline, and anything off-origin is refused.
        await context.route((url) => url.origin !== origin, (route) => route.abort('blockedbyclient'));
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(`${error.name}: ${error.message}`));
        await commonLoad(file, page, origin, model);
        const clip = await take(file, page);
        await page.evaluate(() => document.fonts.ready);
        const png = await page.screenshot(clip ? { clip } : {});
        if (errors.length > 0) throw new ShotError(`${file}: the page threw: ${errors.join('; ')}`);
        taken.push({ file, png });
      } catch (error) {
        // Playwright's own errors (a click that found nothing to click) are named after the shot too.
        if (error instanceof ShotError) throw error;
        throw new ShotError(`${file}: ${error.message.split('\n')[0]}`);
      } finally {
        await context.close();
      }
    }
    let total = 0;
    const written = [];
    try {
      for (const { file, png } of taken) {
        const target = path.join(OUT, file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, png);
        written.push(target);
        total += png.length;
        console.log(`${path.relative(ROOT, target)}  ${(png.length / 1024).toFixed(0)} KiB`);
      }
    } catch (error) {
      console.error(`Could not write a screenshot: ${error.message}`);
      if (written.length > 0) console.error(`Written before the error: ${written.map((w) => path.relative(ROOT, w)).join(', ')}`);
      return 1;
    }
    console.log(`${taken.length} screenshots, ${(total / 1024 / 1024).toFixed(2)} MiB, at ${VIEWPORT.width}×${VIEWPORT.height} × ${SCALE}`);
    return 0;
  } catch (error) {
    if (error instanceof ShotError) {
      console.error(error.message);
      return 1;
    }
    console.error(error);
    return 1;
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
