// @vitest-environment jsdom

/**
 * Annotations on the canvas (core-vis 0.13's overlays; AL-2, AL-3, AL-5, AL-14), against the real managers and the
 * bundled ArchiMate 4.0 metamodel: what is in an overlay drawn above the diagram's shapes and lines; a line on a
 * line drawn, in the overlay and out of it; the overlay's highlights laid over the diagram; all of it left out, and
 * drawn again, by the *Annotations* switch; a collaborator's figure taken into the overlay drawn above.
 */

import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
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
import { labelOf, modelNameOf, modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { EventBus } from '../../event-bus.js';
import { DiagramCanvas } from '../diagram-canvas.js';
import { buildClassClosure } from '../relationship-resolution.js';
import { installJsdomSvgSupport } from '../../__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const COMPONENT = `${AM4}ApplicationComponent`;
const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;

let base: OxigraphRdfStore;
let palette: PaletteDefinition;

beforeAll(async () => {
  base = new OxigraphRdfStore();
  const loaded = await new N3MetamodelLoader(new N3TtlParser(), base).loadBundledMetamodel();
  palette = new SparqlPaletteGenerator(base).generatePalette(loaded.metamodelIri);
}, 60_000);

afterAll(() => base.dispose());

let mounted: DiagramCanvas | undefined;
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.innerHTML = '';
  const data = modelQuads(base);
  if (data.length > 0) base.removeQuads(data);
});

interface Drawn {
  id: string;
  businessObject?: { iri?: string; nodeIri?: string; linkIri?: string; kind?: string; overlay?: string; appearance?: Record<string, unknown> };
  children?: Drawn[];
  waypoints?: unknown;
  source?: Drawn;
  target?: Drawn;
}

/**
 * What the published example has, in la-gram's own words: Web shop serving Payments, and a note of the diagram's on
 * that line; over them, the overlay *Board*, with a group holding a note, the note's line to Web shop and to the
 * Serving line, and highlights on Web shop and on the line.
 */
function mount() {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const relationships = new OxigraphRelationshipManager(store);
  const views = new OxigraphViewManager(store);
  const session = new ModelSession(store, elements, views);
  const { modelIri, viewIri } = session.newModel({ label: 'Test' });
  const shop = elements.createElement(COMPONENT, modelIri, { label: 'Web shop' }).value;
  const payments = elements.createElement(COMPONENT, modelIri, { label: 'Payments' }).value;
  const shopNode = views.addElementToView(viewIri, shop, { x: 0, y: 0, width: 120, height: 55 });
  views.addElementToView(viewIri, payments, { x: 400, y: 0, width: 120, height: 55 });
  const serving = relationships.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: shop, targetIri: payments }).iri;
  const servingLine = views.addRelationshipToView(viewIri, serving)!;
  const diagramNote = views.addFigure(viewIri, { kind: 'note', text: 'Settled in 2026', bounds: { x: 200, y: 200, width: 120, height: 40 } });
  const diagramNoteLine = views.addConnector(viewIri, { sourceNodeIri: diagramNote, targetNodeIri: servingLine })!;

  const overlay = newOverlayChange(store, modelIri, 'Board');
  store.addQuads(overlay.add);
  const group = views.addFigure(viewIri, { kind: 'group', text: 'Questions', bounds: { x: 0, y: 300, width: 400, height: 200 }, overlay: overlay.iri });
  const note = views.addFigure(viewIri, {
    kind: 'note',
    text: 'Ask about cost',
    bounds: { x: 20, y: 340, width: 140, height: 50 },
    parentIri: group,
    overlay: overlay.iri,
  });
  const toShop = views.addConnector(viewIri, { sourceNodeIri: note, targetNodeIri: shopNode })!;
  const toLine = views.addConnector(viewIri, { sourceNodeIri: note, targetNodeIri: servingLine })!;
  views.setOverlayAppearance(viewIri, shopNode, overlay.iri, { fillColor: '#fce8e6', lineColor: '#d93025' });
  views.setOverlayAppearance(viewIri, servingLine, overlay.iri, { lineColor: '#d0021b' });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const canvas = new DiagramCanvas({
    container,
    eventBus: new EventBus(),
    elementManager: elements,
    relationshipManager: relationships,
    paletteDefinition: palette,
    modelIri,
    classClosure: buildClassClosure(base),
    rdfStore: store,
    viewManager: views,
    changeStore: store,
    describeElement: (iri) => {
      const types = store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type')).map((q) => q.object.value);
      const typeIri = types.find((t) => t !== NAMESPACES.arch + 'QualifiedRelationship') ?? types[0];
      return { typeIri, label: labelOf(store, iri), modelName: modelNameOf(store, iri) };
    },
  });
  mounted = canvas;
  canvas.showView(viewIri);
  const service = <T,>(name: string): T => (canvas.getDiagram() as unknown as { get(n: string): T }).get(name);
  const root = () => service<{ getRootElement(): Drawn }>('canvas').getRootElement();
  const names: Record<string, string> = {
    [shopNode]: 'shop',
    [servingLine]: 'serving',
    [diagramNote]: 'diagram note',
    [diagramNoteLine]: 'diagram note line',
    [group]: 'group',
    [note]: 'note',
    [toShop]: 'to shop',
    [toLine]: 'to line',
  };
  const all = () => service<{ getAll(): Drawn[] }>('elementRegistry').getAll();
  const keyOf = (d: Drawn) => d.businessObject?.linkIri ?? d.businessObject?.nodeIri ?? d.businessObject?.iri ?? d.id;
  /** What is drawn for a node or a link of the view. */
  const drawnOf = (iri: string) => all().find((d) => keyOf(d) === iri || d.id === iri);
  /** The root's children, by run: the diagram's shapes (0), its lines (1), the annotations (2), their lines (3). */
  const runs = () => (root().children ?? []).map((c) => (c.waypoints ? 1 : 0) + (c.businessObject?.overlay ? 2 : 0));
  const named = (run: number) =>
    (root().children ?? [])
      .filter((c) => (c.waypoints ? 1 : 0) + (c.businessObject?.overlay ? 2 : 0) === run)
      .map((c) => names[keyOf(c)] ?? (c.businessObject?.nodeIri ? 'payments' : c.id))
      .sort();
  /** The graphics in the SVG's order — what is painted above what — by name. */
  const painted = () =>
    [...container.querySelectorAll<SVGElement>('.djs-element')]
      .map((g) => service<{ get(id: string): Drawn }>('elementRegistry').get(g.getAttribute('data-element-id')!))
      .map((d) => (d ? names[keyOf(d)] : undefined))
      .filter((name): name is string => Boolean(name));
  return { canvas, store, views, viewIri, overlay: overlay.iri, shopNode, servingLine, diagramNote, diagramNoteLine, group, note, toShop, toLine, drawnOf, runs, named, painted };
}

const inOrder = (runs: number[]) => runs.every((run, i) => i === 0 || runs[i - 1]! <= run);

describe('annotations on the canvas', () => {
  it('draws what is in an overlay above every shape and line of the diagram — in the canvas and in the SVG (AL-2)', () => {
    const f = mount();
    expect(inOrder(f.runs())).toBe(true);
    expect([f.named(0), f.named(1), f.named(2), f.named(3)]).toEqual([
      ['diagram note', 'payments', 'shop'],
      ['diagram note line', 'serving'],
      ['group'],
      ['to line', 'to shop'],
    ]);
    // The note inside its group, which is an annotation too.
    expect((f.drawnOf(f.note) as { parent?: Drawn }).parent?.id).toBe(f.drawnOf(f.group)!.id);
    const painted = f.painted();
    const lastOfDiagram = Math.max(...['shop', 'serving', 'diagram note', 'diagram note line'].map((n) => painted.indexOf(n)));
    const firstAnnotation = Math.min(...['group', 'note', 'to shop', 'to line'].map((n) => painted.indexOf(n)));
    expect(lastOfDiagram).toBeLessThan(firstAnnotation);
  });

  it('draws a line that ends on a line, in the overlay and out of it (AL-14)', () => {
    const f = mount();
    const serving = f.drawnOf(f.servingLine)!;
    expect(f.drawnOf(f.toLine)?.target).toBe(serving);
    expect(f.drawnOf(f.diagramNoteLine)?.target).toBe(serving);
    expect(f.drawnOf(f.toLine)?.businessObject?.overlay).toBe(f.overlay);
    expect(f.drawnOf(f.diagramNoteLine)?.businessObject?.overlay).toBeUndefined();
  });

  it('lays the overlay’s highlights over the diagram while it is shown, and takes them off while it is hidden (AL-5, AL-3)', () => {
    const f = mount();
    const look = (iri: string) => f.drawnOf(iri)?.businessObject?.appearance ?? {};
    expect(look(f.shopNode)).toMatchObject({ fillColor: '#fce8e6', lineColor: '#d93025' });
    expect(look(f.servingLine)).toMatchObject({ lineColor: '#d0021b' });

    f.canvas.setAnnotationsShown(false);
    expect(f.canvas.annotationsShown()).toBe(false);
    expect(look(f.shopNode).fillColor).toBeUndefined();
    expect(look(f.servingLine).lineColor).toBeUndefined();
    // Not on the canvas: not drawn, not selected, not found.
    expect([f.group, f.note, f.toShop, f.toLine].map((iri) => f.drawnOf(iri))).toEqual([undefined, undefined, undefined, undefined]);
    expect(f.canvas.search('Ask about cost').count).toBe(0);
    f.canvas.endSearch();
    // The exports draw what the canvas draws (AL-7).
    expect(f.canvas.toSvg()).not.toContain('Ask about cost');
    // The diagram as it was, its note's line on the line too.
    expect([f.named(0), f.named(1), f.named(2), f.named(3)]).toEqual([['diagram note', 'payments', 'shop'], ['diagram note line', 'serving'], [], []]);
    // The model as it was: hiding is drawing only.
    expect(f.views.getNodes(f.viewIri).filter((n) => n.overlay)).toHaveLength(2);

    f.canvas.setAnnotationsShown(true);
    expect(look(f.shopNode)).toMatchObject({ fillColor: '#fce8e6' });
    expect(f.named(3)).toEqual(['to line', 'to shop']);
    expect(inOrder(f.runs())).toBe(true);
    expect(f.canvas.search('Ask about cost').count).toBe(1);
    expect(f.canvas.toSvg()).toContain('Ask about cost');
  });

  it('draws a figure a collaborator took into the overlay above the diagram, with its line (AL-2)', () => {
    const f = mount();
    f.views.setOverlay(f.viewIri, f.diagramNote, f.overlay);
    f.canvas.syncFromStore();
    expect(f.drawnOf(f.diagramNote)?.businessObject?.overlay).toBe(f.overlay);
    expect(inOrder(f.runs())).toBe(true);
    expect([f.named(0), f.named(2)]).toEqual([['payments', 'shop'], ['diagram note', 'group']]);
    expect(f.named(3)).toContain('diagram note line');

    // And out of it again.
    f.views.setOverlay(f.viewIri, f.diagramNote, undefined);
    f.canvas.syncFromStore();
    expect(f.drawnOf(f.diagramNote)?.businessObject?.overlay).toBeUndefined();
    expect(inOrder(f.runs())).toBe(true);
    expect(f.named(0)).toEqual(['diagram note', 'payments', 'shop']);
  });
});
