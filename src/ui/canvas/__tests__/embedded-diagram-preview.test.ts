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
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { ModelSession } from '@linked.archi/kernel/model-manager/model-session.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { installJsdomSvgSupport } from '../../__tests__/jsdom-svg-support.js';
import { renderDiagramPreview } from '../embedded-diagram-preview.js';

installJsdomSvgSupport();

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
