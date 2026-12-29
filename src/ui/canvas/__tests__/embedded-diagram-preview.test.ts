// @vitest-environment jsdom

/**
 * The read-only preview a host mounts (Req 25): it draws the saved view, and gives back the SVG it mounted, for a host
 * that writes the drawing out, as rdf2docs does while it writes a site.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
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
import { renderDiagramPreview } from '../embedded-diagram-preview.js';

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
