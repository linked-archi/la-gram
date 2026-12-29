// @vitest-environment jsdom

/**
 * The read-only preview a host mounts (Req 25): it draws the saved view, and gives back the SVG it mounted, for a host
 * that writes the drawing out, as rdf2docs does while it writes a site.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { SparqlPaletteGenerator } from '@linked.archi/kernel/metamodel-manager/palette-generator.js';
import type { PaletteDefinition } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { ModelSession } from '@linked.archi/kernel/model-manager/model-session.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { installJsdomSvgSupport } from '../../__tests__/jsdom-svg-support.js';
import { renderCompleteDiagramPreview, renderDiagramPreview } from '../embedded-diagram-preview.js';
import { forgetGlyphInsides } from '../glyph-insides.js';
import { RENDER_CLASSES } from '../rdf-renderer.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';

let base: OxigraphRdfStore;
let palette: PaletteDefinition;

beforeAll(async () => {
  base = new OxigraphRdfStore();
  const loader = new N3MetamodelLoader(new N3TtlParser(), base);
  await loader.loadCoreAssets();
  const loaded = await loader.loadBundledMetamodel();
  palette = new SparqlPaletteGenerator(base).generatePalette(loaded.metamodelIri, {
    ...(loaded.notationSetIri ? { defaultNotationSetIris: [loaded.notationSetIri] } : {}),
  });
}, 60_000);

afterAll(() => base.dispose());

it('gives back the SVG it mounts, the saved view drawn in it', () => {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const views = new OxigraphViewManager(store);
  const { modelIri, viewIri } = new ModelSession(store, elements, views).newModel({ label: 'Preview' });
  const element = elements.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', modelIri, { label: 'CRM' });
  views.addElementToView(viewIri, element.value, { x: 40, y: 40, width: 120, height: 55 });
  const host = document.createElement('div');
  document.body.append(host);

  const svg = renderDiagramPreview(host, { store, modelIri, viewIri, palette, label: 'Preview' });

  expect(svg).toBe(host.querySelector('la-gram-diagram-preview')?.shadowRoot?.querySelector('svg'));
  expect(svg.getAttribute('aria-label')).toBe('Preview');
  expect(svg.querySelector(`[data-element-iri="${element.value}"]`)).not.toBeNull();
  host.remove();
});

it('gives back the same SVG each time it draws a view, with the markers of its lines’ ends in it (Req 14.1)', () => {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const views = new OxigraphViewManager(store);
  const { modelIri, viewIri } = new ModelSession(store, elements, views).newModel({ label: 'Preview' });
  const place = (type: string, label: string, x: number) => {
    const iri = elements.createElement(`${AM4}${type}`, modelIri, { label }).value;
    views.addElementToView(viewIri, iri, { x, y: 40, width: 120, height: 55 });
    return iri;
  };
  const sourceIri = place('BusinessActor', 'Purchasing', 40);
  const targetIri = place('Role', 'Buyer', 340);
  // An assignment has a decoration at each end.
  const assignment = new OxigraphRelationshipManager(store).createQualifiedRelationship({ typeIri: `${AM4}Assignment`, sourceIri, targetIri });
  views.addRelationshipToView(viewIri, assignment.iri);
  const host = document.createElement('div');
  document.body.append(host);
  // Each drawing is made on a new canvas. The marker ids in the SVG must not depend on the canvas, so that a site that
  // is written again gets the same files.
  const draw = () => renderDiagramPreview(host, { store, modelIri, viewIri, palette, label: 'Preview' });
  const first = draw().outerHTML;
  const svg = draw();
  const line = svg.querySelector('.la-connection')!;
  const markers = ['la-marker-CircleDot-source-000000', 'la-marker-ClosedArrowhead-target-000000'];

  expect(svg.outerHTML).toBe(first);
  expect([...svg.querySelectorAll('marker')].map((marker) => marker.id)).toEqual(markers);
  expect(['marker-start', 'marker-end'].map((end) => line.getAttribute(end))).toEqual(markers.map((id) => `url(#${id})`));
  host.remove();
});

it('draws the diagram alone unless the host names overlays, then those alone, their highlights with them (AL-8)', () => {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const views = new OxigraphViewManager(store);
  const { modelIri, viewIri } = new ModelSession(store, elements, views).newModel({ label: 'Preview' });
  const element = elements.createElement('https://meta.linked.archi/archimate4/onto#ApplicationComponent', modelIri, { label: 'CRM' });
  const node = views.addElementToView(viewIri, element.value, { x: 40, y: 40, width: 120, height: 55 });
  const overlay = (name: string) => {
    const made = newOverlayChange(store, modelIri, name);
    store.addQuads(made.add);
    return made.iri;
  };
  const board = overlay('Board');
  const workshop = overlay('Workshop');
  views.addFigure(viewIri, { kind: 'note', text: 'Ask about cost', bounds: { x: 200, y: 40, width: 120, height: 40 }, overlay: board });
  views.addFigure(viewIri, { kind: 'note', text: 'An idea', bounds: { x: 200, y: 120, width: 120, height: 40 }, overlay: workshop });
  views.setOverlayAppearance(viewIri, node, board, { fillColor: '#fce8e6' });
  const host = document.createElement('div');
  document.body.append(host);
  const drawn = (options: { overlays?: string[] }) => {
    const svg = renderDiagramPreview(host, { store, modelIri, viewIri, palette, label: 'Preview', ...options });
    return { text: svg.textContent ?? '', markup: svg.outerHTML };
  };

  const told = drawn({});
  expect(told.text).toContain('CRM');
  expect(told.text).not.toContain('Ask about cost');
  expect(told.text).not.toContain('An idea');
  expect(told.markup.toLowerCase()).not.toContain('#fce8e6');

  const board1 = drawn({ overlays: [board] });
  expect(board1.text).toContain('Ask about cost');
  expect(board1.text).not.toContain('An idea');
  expect(board1.markup.toLowerCase()).toContain('#fce8e6');
  host.remove();
});

it('draws the first overlay by name on top, whatever order the host names them in (Req 3.51)', () => {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const views = new OxigraphViewManager(store);
  const { modelIri, viewIri } = new ModelSession(store, elements, views).newModel({ label: 'Preview' });
  const element = elements.createElement(`${AM4}ApplicationComponent`, modelIri, { label: 'CRM' });
  const node = views.addElementToView(viewIri, element.value, { x: 40, y: 40, width: 120, height: 55 });
  const host = document.createElement('div');
  document.body.append(host);
  const overlays = ['Sprint 10', 'Sprint 2'].map((name, i) => {
    const made = newOverlayChange(store, modelIri, name);
    store.addQuads(made.add);
    views.addFigure(viewIri, { kind: 'note', text: `Note of ${name}`, bounds: { x: 200, y: 40, width: 160, height: 40 }, overlay: made.iri });
    views.setOverlayAppearance(viewIri, node, made.iri, { fillColor: ['#fce8e6', '#e6f4ea'][i]! });
    return made.iri;
  });
  const drawn = (named: string[]) => {
    const svg = renderDiagramPreview(host, { store, modelIri, viewIri, palette, label: 'Preview', overlays: named });
    const text = svg.textContent ?? '';
    return [text.indexOf('Note of Sprint 2') > text.indexOf('Note of Sprint 10'), svg.outerHTML.toLowerCase().includes('#e6f4ea')];
  };
  // The note painted last is on top, and its overlay's highlight is the one that is seen.
  expect(drawn(overlays)).toEqual([true, true]);
  expect(drawn([...overlays].reverse())).toEqual([true, true]);
  host.remove();
});

describe('a complete drawing (Req 25.3)', () => {
  const ASSETS = 'https://example.org/assets/';
  /** What a drawing has once everything in it has been loaded, and what it has before. */
  const COMPLETE = { iconFilledIn: true, picture: true, lineEnds: ['published', 'published'] };
  const AT_ONCE = { iconFilledIn: false, picture: false, lineEnds: ['built-in', 'built-in'] };

  let host: HTMLElement;
  let pictures = 0;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
    forgetGlyphInsides();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /**
   * Answers everything that the drawings load. `fetch` gets the kernel's icons and line ends, and `Image` a picture of
   * 40 by 20 pixels. `found` says whether there is a file at an address, or promises to say so later.
   */
  function serve(found: (address: string) => boolean | Promise<boolean> = () => true): void {
    const file = (address: string) => readFileSync(join('node_modules/@linked.archi/kernel/assets', address.slice(ASSETS.length)), 'utf8');
    vi.stubGlobal('fetch', async (address: string) => {
      const ok = await found(address);
      return { ok, text: async () => (ok ? file(address) : '') };
    });
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 40;
        naturalHeight = 20;
        onload?: () => void;
        onerror?: () => void;
        set src(address: string) {
          void Promise.resolve(found(address)).then((ok) => (ok ? this.onload?.() : this.onerror?.()));
        }
      },
    );
  }

  /** An answer that is given when `give` is called. */
  function answerLater(): { answer: Promise<boolean>; give: (found: boolean) => void } {
    let give!: (found: boolean) => void;
    const answer = new Promise<boolean>((resolve) => (give = resolve));
    return { answer, give };
  }

  /**
   * A view with everything that has to be loaded: an actor drawn as its icon, a role with a picture in its box, and
   * between them an assignment, which has a decoration at each end. `newPicture` gives the role a picture that no
   * drawing has loaded yet, and returns its address.
   */
  function diagram() {
    const store = new ObservableRdfStore(base);
    const elements = new OxigraphElementManager(store);
    const views = new OxigraphViewManager(store);
    const { modelIri, viewIri } = new ModelSession(store, elements, views).newModel({ label: 'Preview' });
    const sourceIri = elements.createElement(`${AM4}BusinessActor`, modelIri, { label: 'Purchasing' }).value;
    const targetIri = elements.createElement(`${AM4}Role`, modelIri, { label: 'Buyer' }).value;
    const actor = views.addElementToView(viewIri, sourceIri, { x: 40, y: 40, width: 60, height: 60 });
    const role = views.addElementToView(viewIri, targetIri, { x: 340, y: 40, width: 120, height: 55 });
    const newPicture = () => {
      const address = `https://example.org/pictures/${++pictures}.png`;
      views.setAppearance(viewIri, role, { image: address });
      return address;
    };
    views.setAppearance(viewIri, actor, { renderingMode: 'IconCentric' });
    newPicture();
    const assignment = new OxigraphRelationshipManager(store).createQualifiedRelationship({ typeIri: `${AM4}Assignment`, sourceIri, targetIri });
    views.addRelationshipToView(viewIri, assignment.iri);
    const options = { store, modelIri, viewIri, palette, label: 'Preview', resolveAsset: (path: string) => `${ASSETS}${path}` };
    return { options, newPicture };
  }

  const loadedIn = (svg: SVGElement) => ({
    iconFilledIn: svg.querySelector(`.${RENDER_CLASSES.iconInsides}`) !== null,
    picture: svg.querySelector(`.${RENDER_CLASSES.image}`) !== null,
    lineEnds: [...svg.querySelectorAll('marker')].map((marker) => marker.getAttribute('data-source')),
  });

  const shown = () => host.querySelector('la-gram-diagram-preview')?.shadowRoot;

  it('has the filled icons, the pictures and the published line ends, which a drawing made at once lacks', async () => {
    serve();
    const atOnce = renderDiagramPreview(host, diagram().options);
    expect(loadedIn(atOnce)).toEqual(AT_ONCE);
    forgetGlyphInsides();

    const svg = await renderCompleteDiagramPreview(host, diagram().options);

    expect(loadedIn(svg)).toEqual(COMPLETE);
    expect(svg.getAttribute('aria-label')).toBe('Preview');
    expect([...shown()!.children]).toEqual([svg]);
  });

  it('is complete as well when the host asks for several drawings at a time', async () => {
    serve();
    const { options } = diagram();
    const hosts = [host, host.cloneNode() as HTMLElement, host.cloneNode() as HTMLElement];
    document.body.append(...hosts);
    const drawings = await Promise.all(hosts.map((each) => renderCompleteDiagramPreview(each, options)));
    hosts.forEach((each) => each.remove());
    expect(drawings.map(loadedIn)).toEqual([COMPLETE, COMPLETE, COMPLETE]);
  });

  it('is the same whichever part of it arrives first', async () => {
    const drawings: string[] = [];
    const { options, newPicture } = diagram();
    const orders: Array<[last: RegExp, before: typeof COMPLETE]> = [
      [/actor\.svg$/, { ...COMPLETE, iconFilledIn: false }],
      [/pictures/, { ...COMPLETE, picture: false }],
      [/markers/, { ...COMPLETE, lineEnds: AT_ONCE.lineEnds }],
    ];
    for (const [last, before] of orders) {
      const { answer, give } = answerLater();
      serve((address) => !last.test(address) || answer);
      const picture = newPicture();
      const drawing = renderCompleteDiagramPreview(host, options);
      await vi.waitFor(() => expect(loadedIn(shown()!.querySelector('svg')!)).toEqual(before));
      give(true);
      const svg = await drawing;
      expect(loadedIn(svg)).toEqual(COMPLETE);
      drawings.push(svg.outerHTML.replaceAll(picture, 'picture'));
      forgetGlyphInsides();
    }
    expect(new Set(drawings).size).toBe(1);
  });

  it('looks like a drawing made at once when nothing can be loaded, and is no error', async () => {
    serve(() => false);
    const { options } = diagram();
    const svg = await renderCompleteDiagramPreview(host, options);
    expect(loadedIn(svg)).toEqual(AT_ONCE);
    expect(svg.outerHTML).toBe(renderDiagramPreview(host, options).outerHTML);
  });

  it('keeps an icon that the browser cannot show, as a drawing made at once does', async () => {
    const { answer, give } = answerLater();
    serve(() => answer);
    const drawing = renderCompleteDiagramPreview(host, diagram().options);
    const icon = shown()!.querySelector(`.${RENDER_CLASSES.icon}`)!;
    icon.dispatchEvent(new Event('error'));
    give(false);
    expect((await drawing).querySelectorAll(`.${RENDER_CLASSES.icon}`)).toHaveLength(1);
  });

  it('waits 10 seconds at most, and the next one does not wait for the same files until they arrive', async () => {
    vi.useFakeTimers();
    const { answer, give } = answerLater();
    serve(() => answer);
    const { options } = diagram();
    let finished = false;
    const drawing = renderCompleteDiagramPreview(host, options).finally(() => (finished = true));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(finished).toBe(true);
    expect(loadedIn(await drawing)).toEqual(AT_ONCE);

    // No time passes here, so a drawing that waited would never be finished.
    expect(loadedIn(await renderCompleteDiagramPreview(host, options))).toEqual(AT_ONCE);

    // The files arrive after all. The next drawing waits for its line ends again, which each drawing loads for itself.
    give(true);
    await vi.advanceTimersByTimeAsync(0);
    const lineEnds = answerLater();
    serve(() => lineEnds.answer);
    const next = renderCompleteDiagramPreview(host, options);
    await vi.advanceTimersByTimeAsync(5_000);
    lineEnds.give(true);
    expect(loadedIn(await next)).toEqual(COMPLETE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not take the place of a drawing that the host asked for later', async () => {
    const { answer, give } = answerLater();
    const slow = diagram();
    const slowPicture = slow.newPicture();
    serve((address) => address !== slowPicture || answer);
    const earlier = renderCompleteDiagramPreview(host, slow.options);
    const later = await renderCompleteDiagramPreview(host, diagram().options);
    give(true);
    expect(loadedIn(await earlier)).toEqual(COMPLETE);
    expect(host.children).toHaveLength(1);
    expect([...shown()!.children]).toEqual([later]);
  });

  it('is refused for a view that is not a diagram, and leaves the host empty', async () => {
    serve();
    const { options } = diagram();
    await expect(renderCompleteDiagramPreview(host, { ...options, viewIri: options.modelIri })).rejects.toThrow('not a diagram');
    expect(host.children).toHaveLength(0);
  });

  it('is refused when it cannot be drawn again with what has been loaded, and leaves the host empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    serve();
    const { options } = diagram();
    let drawn = false;
    const resolveAsset = (path: string) => {
      if (drawn) throw new Error('No assets any more.');
      return options.resolveAsset(path);
    };
    const drawing = renderCompleteDiagramPreview(host, { ...options, resolveAsset });
    drawn = true;
    await expect(drawing).rejects.toThrow('No assets any more.');
    expect(host.children).toHaveLength(0);
  });
});
