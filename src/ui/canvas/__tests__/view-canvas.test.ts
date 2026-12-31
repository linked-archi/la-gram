// @vitest-environment jsdom

/**
 * The canvas working in views, against the real managers, the real bundled
 * ArchiMate 4.0 metamodel and a recording store.
 *
 * What is under test is the model/view contract:
 *
 * - a view is drawn *from the store*, and external changes are reconciled;
 * - creating on the canvas makes an element in the model *and* a node in the
 *   open view; undo takes both away, redo brings back the same IRI;
 * - moving writes the node's bounds, and undo puts the old bounds back;
 * - delete removes from the **view** — the element stays in the model;
 * - "delete from model" removes it everywhere, and one undo restores it all;
 * - placing an existing element draws its relationships to what is placed;
 * - a drawn relationship is a qualified resource with a link in the view.
 */

import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import * as Y from 'yjs';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { namedStyleChange, newNamedStyleChange, newStyleSetChange } from '@linked.archi/kernel/model-manager/style-sets.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { SparqlPaletteGenerator } from '@linked.archi/kernel/metamodel-manager/palette-generator.js';
import type { PaletteDefinition } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { ModelSession } from '@linked.archi/kernel/model-manager/model-session.js';
import { labelOf, modelNameOf, modelQuads, readModelContents, typeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { describeCanvasConcept } from '../canvas-model-readers.js';
import { EventBus } from '../../event-bus.js';
import { DiagramCanvas, OUTSIDE_VIEWPOINT_MARKER, SAME_CONCEPT_MARKER } from '../diagram-canvas.js';
import { MOVE_LINK_LABEL_COMMAND } from '../rdf-link-label.js';
import { drawnRoute } from '../reconnected-lines.js';
import { linePath } from '../line-outline.js';
import { relationshipEntryId } from '../rdf-replace-menu-provider.js';
import { reuseTypeEntryId } from '../reuse-relationship.js';
import { PAIR_CONNECT_MENU_ID } from '../rdf-pair-connect-menu-provider.js';
import { buildClassClosure } from '../relationship-resolution.js';
import { installJsdomSvgSupport } from '../../__tests__/jsdom-svg-support.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { T, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { RdfYjsBinding } from '../../../rooms/client/rdf-yjs-binding.js';
import { INTENTS } from '../../../rooms/protocol.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const COMPONENT = `${AM4}ApplicationComponent`;
const ACTOR = `${AM4}BusinessActor`;
const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;

let base: OxigraphRdfStore;
let palette: PaletteDefinition;

beforeAll(async () => {
  base = new OxigraphRdfStore();
  const loader = new N3MetamodelLoader(new N3TtlParser(), base);
  // The core first, as the app loads it: its notation draws Has Part and Refines, which nesting may stand for (VC-DD-5).
  await loader.loadCoreAssets();
  const loaded = await loader.loadBundledMetamodel();
  palette = new SparqlPaletteGenerator(base).generatePalette(loaded.metamodelIri, {
    ...(loaded.notationSetIri ? { defaultNotationSetIris: [loaded.notationSetIri] } : {}),
  });
}, 60_000);

afterAll(() => base.dispose());

let mounted: DiagramCanvas | undefined;
afterEach(async () => {
  mounted?.destroy();
  mounted = undefined;
  document.body.innerHTML = '';
  const data = modelQuads(base);
  if (data.length > 0) base.removeQuads(data);
  // Let the event loop turn, so that Node can free memory. Oxigraph registers a clean-up for every quad and every term
  // that it returns, more than 100,000 in most tests here, and Node runs the clean-ups only when the event loop turns.
  // Most of these tests are synchronous and follow each other without a turn, so millions of clean-ups would wait. On
  // Node 22, which CI uses, each garbage collection would then take longer, and the file more than ten times as long.
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function mount(extra: Partial<ConstructorParameters<typeof DiagramCanvas>[0]> = {}) {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const relationships = new OxigraphRelationshipManager(store);
  const views = new OxigraphViewManager(store);
  const eventBus = new EventBus();
  const session = new ModelSession(store, elements, views);
  const { modelIri, viewIri } = session.newModel({ label: 'Test' });
  const confirm = vi.fn(() => true);
  const container = document.createElement('div');
  document.body.appendChild(container);

  const canvas = new DiagramCanvas({
    container,
    eventBus,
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
    confirmDeleteFromModel: confirm,
    ...extra,
  });
  mounted = canvas;
  canvas.showView(viewIri);

  const service = <T,>(name: string): T =>
    (canvas.getDiagram() as unknown as { get(n: string): T }).get(name);

  /** Create a new element the way the palette does: an IRI-less shape through `modeling`. */
  const createOnCanvas = (typeIri: string, label: string, at: { x: number; y: number }) => {
    const factory = service<{ createShape(a: Record<string, unknown>): { id: string } }>('elementFactory');
    const shape = factory.createShape({
      width: 120,
      height: 55,
      businessObject: { iri: '', typeIri, label, kind: 'element' },
    });
    const root = service<{ getRootElement(): unknown }>('canvas').getRootElement();
    service<{ createShape(s: unknown, p: unknown, parent: unknown): { id: string } }>('modeling').createShape(
      shape,
      at,
      root,
    );
    return shape.id;
  };

  return {
    store,
    elements,
    relationships,
    views,
    session,
    canvas,
    container,
    modelIri,
    viewIri,
    confirm,
    eventBus,
    service,
    createOnCanvas,
    commandStack: service<{ undo(): void; redo(): void; canUndo(): boolean; canRedo(): boolean }>('commandStack'),
  };
}

type Route = Array<{ x: number; y: number }>;
type Drawn = {
  x: number;
  y: number;
  width: number;
  height: number;
  source?: Drawn;
  target?: Drawn;
  waypoints?: Route;
  businessObject?: { iri: string; linkIri?: string; nodeIri?: string };
};
type Fixture = ReturnType<typeof mount>;
const all = (f: Fixture) => f.service<{ getAll(): Drawn[] }>('elementRegistry').getAll();
const lineOf = (f: Fixture, linkIri: string) => all(f).find((e) => e.waypoints && e.businessObject?.linkIri === linkIri)!;
const shapeAt = (f: Fixture, at: string) => all(f).find((e) => !e.waypoints && e.businessObject && `${e.x},${e.y}` === at)!;
const text = (route: Route) => route.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ');
const route = (points: string): Route => points.split(' ').map((p) => ({ x: Number(p.split(',')[0]), y: Number(p.split(',')[1]) }));
/** The positions of the shapes a line is drawn between, and its route. */
const drawn = (f: Fixture, linkIri: string) => {
  const { source, target, waypoints } = lineOf(f, linkIri);
  return [`${source!.x},${source!.y}`, `${target!.x},${target!.y}`, text(waypoints!)];
};
/** The same, as the store has it. */
const stored = (f: Fixture, linkIri: string, viewIri = f.viewIri) => {
  const link = f.views.getLinks(viewIri).find((l) => l.linkIri === linkIri)!;
  const at = (nodeIri: string) => {
    const { x, y } = f.views.getNodes(viewIri).find((n) => n.nodeIri === nodeIri)!.bounds;
    return `${x},${y}`;
  };
  return [at(link.sourceNodeIri), at(link.targetNodeIri), text(link.waypoints)];
};
const statements = (f: Fixture) => modelQuads(f.store).map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`).sort();
const place = (f: Fixture, elementIri: string, at: string, viewIri = f.viewIri, another = false) => {
  const [{ x, y }] = route(at);
  f.views.addElementToView(viewIri, elementIri, { x, y, width: 120, height: 55 }, another ? { another } : undefined);
};
/** The IRI of the node placed at a position. */
const nodeAt = (f: Fixture, at: string, viewIri = f.viewIri) =>
  f.views.getNodes(viewIri).find((n) => `${n.bounds.x},${n.bounds.y}` === at)!.nodeIri;
/** The stored route of a line. */
const storedRoute = (f: Fixture, linkIri: string, viewIri = f.viewIri) =>
  text(f.views.getLinks(viewIri).find((l) => l.linkIri === linkIri)!.waypoints);
/** Drops an end of a line on the middle of a shape, as dragging its handle there does. */
const moveEnd = (f: Fixture, linkIri: string, end: 'reconnectStart' | 'reconnectEnd', shape: Drawn) =>
  f
    .service<Record<typeof end, (line: unknown, shape: unknown, point: unknown) => void>>('modeling')
    [end](lineOf(f, linkIri), shape, { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 });

/** Draws a line between a note and another line, starting at either of them. The points are given from the note. */
const joinNote = (f: Fixture, from: 'note' | 'line', note: string, linkIri: string, points: string, viewIri = f.viewIri, iri?: string) => {
  const waypoints = points ? route(points) : undefined;
  return from === 'note'
    ? f.views.addConnector(viewIri, { sourceNodeIri: note, targetNodeIri: linkIri }, waypoints, iri)!
    : f.views.addConnector(viewIri, { sourceNodeIri: linkIri, targetNodeIri: note }, waypoints?.reverse(), iri)!;
};
/** The points of such a line, in the order from the note to the other line. */
const fromNote = (points: string, from: 'note' | 'line') => (from === 'note' ? points : points.split(' ').reverse().join(' '));

/** A and B, joined by a relationship drawn in the open diagram. C is placed too. */
const scene = (extra: Parameters<typeof mount>[0] = {}) => {
  const f = mount(extra);
  const [a, b, c] = ['A', 'B', 'C'].map((label) => f.elements.createElement(COMPONENT, f.modelIri, { label }).value);
  place(f, a, '100,100');
  place(f, b, '400,100');
  place(f, c, '400,400');
  f.canvas.syncFromStore();
  const line = f.service<{ connect(source: unknown, target: unknown): Drawn }>('modeling').connect(shapeAt(f, '100,100'), shapeAt(f, '400,100'));
  return { f, a, b, c, relationship: line.businessObject!.iri, link: line.businessObject!.linkIri! };
};
/** Another diagram with the three elements and the relationship, drawn along `points`. */
const secondDiagram = ({ f, a, b, c, relationship }: ReturnType<typeof scene>, points: string, cAt = '0,300') => {
  const view = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
  place(f, a, '0,0', view);
  place(f, b, '300,0', view);
  place(f, c, cAt, view);
  f.views.addRelationshipToView(view, relationship, route(points));
  return { view, link: f.views.getLinks(view)[0].linkIri };
};
/** Draws the relationship a second time in the open diagram, between second placements of A and B. Its line has no route. */
const drawAgain = ({ f, a, b, relationship }: ReturnType<typeof scene>, iri?: string) => {
  place(f, a, '100,600', f.viewIri, true);
  place(f, b, '400,600', f.viewIri, true);
  const ends = { sourceNodeIri: nodeAt(f, '100,600'), targetNodeIri: nodeAt(f, '400,600') };
  return f.views.addRelationshipToView(f.viewIri, relationship, undefined, ends, { another: true, ...(iri ? { iri } : {}) })!;
};

describe('the canvas in view mode', () => {
  it('draws a view from the store, route included', () => {
    const f = mount();
    const a = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const b = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const rel = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: b, targetIri: a });
    f.views.addElementToView(f.viewIri, a, { x: 0, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, b, { x: 300, y: 0, width: 120, height: 55 });
    f.views.addRelationshipToView(f.viewIri, rel.iri, [
      { x: 300, y: 27 },
      { x: 200, y: 100 },
      { x: 120, y: 27 },
    ]);

    f.canvas.showView(f.viewIri);

    expect(f.canvas.getElement(a)?.label).toBe('Web');
    expect(f.canvas.getElement(b)?.bounds).toMatchObject({ x: 300, y: 0 });
    const connection = f.service<{ get(id: string): { waypoints: unknown[]; businessObject: { typeIri: string } } }>(
      'elementRegistry',
    ).get(rel.iri);
    expect(connection.businessObject.typeIri).toBe(`${AM4}Serving`);
    expect(connection.waypoints).toHaveLength(3);
    expect(f.commandStack.canUndo()).toBe(false);
  });

  it('creating makes an element in the model and a node in the view; undo removes both; redo restores the same IRI', () => {
    const f = mount();
    const iri = f.createOnCanvas(COMPONENT, 'Order Service', { x: 200, y: 100 });

    // Minted in the model's namespace, `{ns}model` → `{ns}element/…` (DD-41).
    expect(iri).toMatch(new RegExp(`^${f.modelIri.replace(/model$/, '')}element/`));
    expect(labelOf(f.store, iri)).toBe('Order Service');
    // The node agrees with the drawn shape (centred on the drop point).
    expect(f.views.getNode(f.viewIri, iri)?.bounds).toEqual(f.canvas.getElement(iri)?.bounds);

    f.commandStack.undo();
    expect(f.store.getQuads(nn(iri))).toHaveLength(0);
    expect(f.views.getNodes(f.viewIri)).toHaveLength(0);

    f.commandStack.redo();
    expect(labelOf(f.store, iri)).toBe('Order Service');
    expect(f.views.getNode(f.viewIri, iri)).toBeDefined();
    expect(f.canvas.getElement(iri)).toBeDefined();
  });

  it('moving writes the node bounds, and undo puts the old ones back', () => {
    const f = mount();
    const iri = f.createOnCanvas(COMPONENT, 'X', { x: 100, y: 100 });
    const before = f.views.getNode(f.viewIri, iri)!.bounds;
    const shape = f.service<{ get(id: string): unknown }>('elementRegistry').get(iri);

    f.service<{ moveElements(e: unknown[], d: unknown): void }>('modeling').moveElements([shape], { x: 50, y: 25 });
    expect(f.views.getNode(f.viewIri, iri)!.bounds).toMatchObject({ x: before.x + 50, y: before.y + 25 });

    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, iri)!.bounds).toEqual(before);
  });

  it.each([
    ['moved', { x: 400, y: 300 }],
    ['moved up or down', { y: 300 }],
    ['resized', { width: 200 }],
  ])('undo leaves a shape as another tab or another person has left it since, and draws it: %s', (_, since) => {
    const f = mount();
    const iri = f.elements.createElement(COMPONENT, f.modelIri, { label: 'X' }).value;
    f.views.addElementToView(f.viewIri, iri, { x: 100, y: 100, width: 120, height: 55 });
    f.canvas.syncFromStore();
    const shape = f.service<{ get(id: string): unknown }>('elementRegistry').get(iri);
    // The step moves the shape, and makes it higher.
    f.service<{ resizeShape(e: unknown, b: unknown): void }>('modeling').resizeShape(shape, { x: 150, y: 100, width: 120, height: 90 });
    const theirs = { ...f.views.getNode(f.viewIri, iri)!.bounds, ...since };
    f.views.updateNodeBounds(f.viewIri, iri, theirs);
    f.canvas.syncFromStore();
    const statements = () => modelQuads(f.store).map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`).sort();
    const found = statements();

    f.commandStack.undo();
    // The position and the size of a shape are taken back together or not at all (key design decision 160). Taken
    // back one by one, the shape would get a place and a size that nobody gave it.
    expect(f.views.getNode(f.viewIri, iri)!.bounds).toEqual(theirs);
    expect(f.canvas.getElement(iri)?.bounds).toEqual(theirs);
    f.commandStack.redo();
    expect(statements()).toEqual(found);
    expect(f.canvas.getElement(iri)?.bounds).toEqual(theirs);
  });

  it('undo draws the whole diagram again only if something else has changed the model since the view was opened', () => {
    const described = vi.fn(() => ({ typeIri: COMPONENT, label: 'X' }));
    const f = mount({ describeElement: described });
    const iri = f.createOnCanvas(COMPONENT, 'X', { x: 100, y: 100 });
    /** Moves the shape, takes the move back, and returns how often the canvas asked what an element is, as it does for each one it draws. */
    const drawnFor = () => {
      const shape = f.service<{ get(id: string): unknown }>('elementRegistry').get(iri);
      const asked = (act: () => void) => {
        described.mockClear();
        act();
        return described.mock.calls.length;
      };
      return [asked(() => f.service<{ moveElements(e: unknown[], d: unknown): void }>('modeling').moveElements([shape], { x: 50, y: 25 })), asked(() => f.commandStack.undo())];
    };
    expect(drawnFor()).toEqual([0, 0]);
    // The canvas draws the diagram again after an edit in a panel. That edit is a step of its own.
    f.canvas.recordChange(() => f.elements.updateProperty(iri, NAMESPACES.skos + 'prefLabel', DataFactory.literal('Y', 'en') as never));
    expect(drawnFor()).toEqual([0, 0]);
    f.canvas.syncFromStore();
    expect(drawnFor()).toEqual([0, 1]);
    f.canvas.showView(f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value);
    f.canvas.showView(f.viewIri);
    expect(drawnFor()).toEqual([0, 0]);
  });

  it('delete removes from the view only; the element stays in the model; undo restores the node', () => {
    const f = mount();
    const iri = f.createOnCanvas(COMPONENT, 'Keep me', { x: 100, y: 100 });
    const shape = f.service<{ get(id: string): unknown }>('elementRegistry').get(iri);

    f.service<{ removeElements(e: unknown[]): void }>('modeling').removeElements([shape]);

    expect(f.canvas.getElement(iri)).toBeUndefined();
    expect(f.views.getNode(f.viewIri, iri)).toBeUndefined();
    expect(labelOf(f.store, iri)).toBe('Keep me');
    expect(f.store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'))).toHaveLength(1);

    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, iri)).toBeDefined();
    expect(f.canvas.getElement(iri)).toBeDefined();
  });

  it('delete from model removes it from every view with its relationships, after confirming; one undo restores all', () => {
    const f = mount();
    const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
    const b = f.createOnCanvas(COMPONENT, 'B', { x: 400, y: 100 });
    const rel = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b });
    f.views.addRelationshipToView(f.viewIri, rel.iri);
    const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    f.views.addElementToView(other, a);
    f.canvas.syncFromStore();
    const before = modelQuads(f.store).length;

    expect(f.canvas.deleteFromModel(a)).toBe(true);

    expect(f.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ iri: a, kind: 'element', label: 'A', views: [f.viewIri, other].sort() }),
    );
    expect(f.store.getQuads(nn(a))).toHaveLength(0);
    expect(f.views.getNode(other, a)).toBeUndefined();
    expect(f.store.getQuads(nn(rel.iri))).toHaveLength(0);
    expect(f.canvas.getElement(a)).toBeUndefined();

    f.commandStack.undo();
    expect(modelQuads(f.store).length).toBe(before);
    expect(f.views.getNode(other, a)).toBeDefined();
    expect(f.canvas.getElement(a)).toBeDefined();
  });

  it('does nothing when the model delete is not confirmed', () => {
    const f = mount();
    const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
    f.confirm.mockReturnValueOnce(false);
    expect(f.canvas.deleteFromModel(a)).toBe(false);
    expect(f.store.getQuads(nn(a)).length).toBeGreaterThan(0);
  });

  it('placing an existing element draws its relationships to what is already placed', () => {
    const f = mount();
    const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
    const b = f.elements.createElement(COMPONENT, f.modelIri, { label: 'B' }).value;
    const rel = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: b, targetIri: a });

    expect(f.canvas.placeExisting(b, { x: 400, y: 100 })).toBe(true);

    expect(f.views.getNode(f.viewIri, b)).toBeDefined();
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([rel.iri]);
    expect(f.canvas.getRelationships().has(rel.iri)).toBe(true);
    // Still one element: a placement, not a copy.
    expect(f.store.getQuads(nn(b), nn(NAMESPACES.rdf + 'type'))).toHaveLength(1);

    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, b)).toBeUndefined();
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(f.store.getQuads(nn(rel.iri)).length).toBeGreaterThan(0);
  });

  describe('placed from the model tree, its relationships drawn once asked (Req 10.28)', () => {
    /** A, B placed; C in the model, served by A, serving B, and a note's association to that serving. */
    const scene = (answer: boolean) => {
      const ask = vi.fn(async () => answer);
      const f = mount({ confirmDrawRelationships: ask });
      const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
      const b = f.createOnCanvas(COMPONENT, 'B', { x: 100, y: 300 });
      const c = f.elements.createElement(COMPONENT, f.modelIri, { label: 'C' }).value;
      const served = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: c });
      const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: c, targetIri: b });
      // Ending on a relationship drawn with it: drawn after it.
      const onServing = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri: a, targetIri: served.iri });
      // Its other end in no view: nothing to draw.
      const lonely = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Lonely' }).value;
      f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: c, targetIri: lonely });
      const links = () => f.views.getLinks(f.viewIri).map((l) => l.relationshipIri).sort();
      return { f, ask, a, b, c, rels: [served.iri, serving.iri, onServing.iri], links };
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('asks once it is placed, with what would be drawn, and draws all of it in the placement’s undo step', async () => {
      const { f, ask, c, rels, links } = scene(true);
      expect(f.canvas.placeExisting(c, { x: 400, y: 200 }, { askToDraw: true })).toBe(true);
      // Placed, nothing drawn yet: asked first.
      expect(f.views.getNode(f.viewIri, c)).toBeDefined();
      expect(links()).toEqual([]);
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      const [question] = ask.mock.calls[0] as unknown as [{ iri: string; relationships: Array<{ iri: string }> }];
      expect(question.iri).toBe(c);
      // Its own first, then the one ending on one of them.
      const asked = question.relationships.map((r) => r.iri);
      expect([...asked].sort()).toEqual([...rels].sort());
      expect(asked.at(-1)).toBe(rels[2]);
      expect(links()).toEqual([...rels].sort());
      // One undo takes the placement and its lines back; one redo brings them all again.
      f.commandStack.undo();
      expect(f.views.getNode(f.viewIri, c)).toBeUndefined();
      expect(links()).toEqual([]);
      f.commandStack.redo();
      expect(f.views.getNode(f.viewIri, c)).toBeDefined();
      expect(links()).toEqual([...rels].sort());
      // Not asked again on redo.
      expect(ask).toHaveBeenCalledTimes(1);
    });

    it('draws none when told so, and leaves the placement as one step', async () => {
      const { f, ask, c, links } = scene(false);
      f.canvas.placeExisting(c, { x: 400, y: 200 }, { askToDraw: true });
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      expect(links()).toEqual([]);
      f.commandStack.undo();
      expect(f.views.getNode(f.viewIri, c)).toBeUndefined();
    });

    it('asks nothing with nothing to draw, or when not placed from the tree', async () => {
      const { f, ask, c, rels, links } = scene(true);
      const alone = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Alone' }).value;
      f.canvas.placeExisting(alone, { x: 600, y: 200 }, { askToDraw: true });
      await settle();
      expect(ask).not.toHaveBeenCalled();
      expect(f.views.getNode(f.viewIri, alone)).toBeDefined();
      // Placed by the canvas itself — the + menu's Existing relationships — drawn at once.
      f.canvas.placeExisting(c, { x: 400, y: 200 });
      expect(links()).toEqual([...rels].sort());
      await settle();
      expect(ask).not.toHaveBeenCalled();
    });

    it('draws nothing when the view changed while asking', async () => {
      let answer: (yes: boolean) => void = () => undefined;
      const ask = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
      const f = mount({ confirmDrawRelationships: ask });
      const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
      const c = f.elements.createElement(COMPONENT, f.modelIri, { label: 'C' }).value;
      f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: c });
      f.canvas.placeExisting(c, { x: 400, y: 200 }, { askToDraw: true });
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
      f.canvas.showView(other);
      answer(true);
      await settle();
      expect(f.views.getLinks(f.viewIri)).toEqual([]);
      expect(f.views.getLinks(other)).toEqual([]);
    });

    /** An element's row dragged from the model tree and let go on the diagram at `at`, as the tree hands it over. */
    const dragFromTree = (f: ReturnType<typeof mount>, iri: string, at: { x: number; y: number }) => {
      const event = (x: number, y: number, type = 'mousemove') =>
        f.service<{ createEvent(data: Record<string, unknown>): unknown }>('eventBus').createEvent({
          type,
          target: f.container,
          clientX: x,
          clientY: y,
          offsetX: x,
          offsetY: y,
          button: 0,
        });
      const dragging = f.service<{ setOptions(o: unknown): void; move(e: unknown): void; hover(e: unknown): void; end(): void }>('dragging');
      const root = f.service<{ getRootElement(): unknown }>('canvas').getRootElement();
      const registry = f.service<{ getGraphics(e: unknown): unknown }>('elementRegistry');
      dragging.setOptions({ manual: true });
      f.canvas.startPlaceExisting(iri, event(5, 5, 'mousedown'), { askToDraw: true });
      dragging.move(event(at.x - 10, at.y - 10));
      dragging.hover({ element: root, gfx: registry.getGraphics(root) });
      dragging.move(event(at.x, at.y));
      dragging.end();
    };

    it('placed again, asks about every relationship with what the view shows, drawn or not — drawn to the new placement, in its step', async () => {
      const ask = vi.fn(async () => true);
      const f = mount({ confirmDrawRelationships: ask });
      const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
      const b = f.createOnCanvas(COMPONENT, 'B', { x: 100, y: 300 });
      // A serves B, drawn; A flows to B, which the view does not draw.
      const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b }).iri;
      expect(f.canvas.drawExistingRelationship(serving)).toBe(true);
      const flow = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Flow`, sourceIri: a, targetIri: b }).iri;
      const placementsOfA = () => f.views.getNodes(f.viewIri).filter((n) => n.elementIri === a);

      dragFromTree(f, a, { x: 500, y: 200 });
      expect(placementsOfA()).toHaveLength(2);
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      const [question] = ask.mock.calls[0] as unknown as [{ iri: string; again?: boolean; relationships: Array<{ iri: string }> }];
      expect(question.iri).toBe(a);
      expect(question.again).toBe(true);
      expect(question.relationships.map((r) => r.iri).sort()).toEqual([flow, serving].sort());
      // Both from the one just placed; the Serving drawn where it was as well.
      const second = placementsOfA().find((n) => n.bounds.x > 300)!;
      const linksOf = (rel: string) => f.views.getLinks(f.viewIri).filter((l) => l.relationshipIri === rel);
      expect(linksOf(flow).map((l) => l.sourceNodeIri)).toEqual([second.nodeIri]);
      expect(linksOf(serving)).toHaveLength(2);
      expect(linksOf(serving).map((l) => l.sourceNodeIri)).toContain(second.nodeIri);
      // One undo takes the placement and its lines back.
      f.commandStack.undo();
      expect(placementsOfA()).toHaveLength(1);
      expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([serving]);
    });

    it('placed again with everything drawn, asks still — and draws it once more, to the new placement', async () => {
      const ask = vi.fn(async () => true);
      const f = mount({ confirmDrawRelationships: ask });
      const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
      const b = f.createOnCanvas(COMPONENT, 'B', { x: 100, y: 300 });
      const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b }).iri;
      f.canvas.drawExistingRelationship(serving);
      dragFromTree(f, a, { x: 500, y: 200 });
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      const [question] = ask.mock.calls[0] as unknown as [{ again?: boolean; relationships: Array<{ iri: string }> }];
      expect(question.again).toBe(true);
      expect(question.relationships.map((r) => r.iri)).toEqual([serving]);
      const placements = f.views.getNodes(f.viewIri).filter((n) => n.elementIri === a);
      expect(placements).toHaveLength(2);
      const second = placements.find((n) => n.bounds.x > 300)!;
      const links = f.views.getLinks(f.viewIri).filter((l) => l.relationshipIri === serving);
      expect(links).toHaveLength(2);
      expect(links.map((l) => l.sourceNodeIri)).toContain(second.nodeIri);
    });

    it('placed again and answered no, the new placement has no lines', async () => {
      const ask = vi.fn(async () => false);
      const f = mount({ confirmDrawRelationships: ask });
      const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
      const b = f.createOnCanvas(COMPONENT, 'B', { x: 100, y: 300 });
      const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b }).iri;
      f.canvas.drawExistingRelationship(serving);
      dragFromTree(f, a, { x: 500, y: 200 });
      await settle();
      expect(ask).toHaveBeenCalledTimes(1);
      expect(f.views.getNodes(f.viewIri).filter((n) => n.elementIri === a)).toHaveLength(2);
      expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([serving]);
    });
  });

  describe('Draw relationships…: those the view does not draw, drawn later, those chosen (Req 10.29)', () => {
    /** A, B placed; C placed from the tree and its lines declined: A serves C, C serves B, A associated with that serving. */
    const scene = async () => {
      const ask = vi.fn(async () => false);
      const asked: Array<[string, string]> = [];
      const f = mount({ confirmDrawRelationships: ask, onContextAction: (action, iri) => void asked.push([action, iri]) });
      const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
      const b = f.createOnCanvas(COMPONENT, 'B', { x: 100, y: 300 });
      const c = f.elements.createElement(COMPONENT, f.modelIri, { label: 'C' }).value;
      const served = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: c }).iri;
      const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: c, targetIri: b }).iri;
      const onServed = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri: a, targetIri: served }).iri;
      f.canvas.placeExisting(c, { x: 400, y: 200 }, { askToDraw: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(ask).toHaveBeenCalledTimes(1);
      const registry = f.service<{ get(id: string): unknown; getAll(): Array<{ waypoints?: unknown; businessObject?: { iri?: string } }> }>('elementRegistry');
      const placementOf = (iri: string) => registry.getAll().find((e) => !e.waypoints && e.businessObject?.iri === iri)!;
      const menuOf = (target: unknown) => f.canvas.contextMenuProvider.getPopupMenuEntries(target);
      const select = (...iris: string[]) => f.service<{ select(e: unknown): void }>('selection').select(iris.map(placementOf));
      const links = () => f.views.getLinks(f.viewIri).map((l) => l.relationshipIri).sort();
      return { f, a, b, c, served, serving, onServed, asked, placementOf, menuOf, select, links };
    };

    it('is on the right-click menu of an element whose relationships with what the view shows it does not draw, and of the empty canvas', async () => {
      const { f, c, asked, placementOf, menuOf, select } = await scene();
      const alone = f.createOnCanvas(COMPONENT, 'Alone', { x: 600, y: 100 });
      select(c);
      const entry = menuOf(placementOf(c))['draw-relationships'];
      expect(entry?.label).toBe('Draw relationships…');
      entry!.action(undefined);
      expect(asked).toEqual([['draw-relationships', c]]);
      // Related to nothing the view shows: not offered.
      select(alone);
      expect(menuOf(placementOf(alone))['draw-relationships']).toBeUndefined();
      // The empty canvas: the whole view's.
      const root = f.service<{ getRootElement(): unknown }>('canvas').getRootElement();
      menuOf(root)['draw-relationships']!.action(undefined);
      expect(asked.at(-1)).toEqual(['draw-view-relationships', f.viewIri]);
    });

    it('lists what the placement would have drawn, and draws those chosen as one undoable step', async () => {
      const { f, c, served, serving, onServed, select, links } = await scene();
      select(c);
      const found = f.canvas.relationshipsNotDrawn('selection')!;
      expect(found.concepts).toEqual([c]);
      expect(found.again).toBeUndefined();
      // Its own, then the one ending on one of them.
      const listed = found.relationships.map((r) => r.iri);
      expect([...listed].sort()).toEqual([served, serving, onServed].sort());
      expect(listed.at(-1)).toBe(onServed);
      expect(f.canvas.drawRelationshipsNotDrawn(found, new Set([serving]))).toEqual({ drawn: 1, left: 0 });
      expect(links()).toEqual([serving]);
      // What is left is offered again, the one drawn not.
      expect(f.canvas.relationshipsNotDrawn('selection')!.relationships.map((r) => r.iri).sort()).toEqual([served, onServed].sort());
      f.commandStack.undo();
      expect(links()).toEqual([]);
      expect(f.views.getNode(f.viewIri, c)).toBeDefined();
    });

    it('does not draw one ending on a relationship left out, and says so', async () => {
      const { f, c, onServed, select, links } = await scene();
      select(c);
      const found = f.canvas.relationshipsNotDrawn('selection')!;
      expect(f.canvas.drawRelationshipsNotDrawn(found, new Set([onServed]))).toEqual({ drawn: 0, left: 1 });
      expect(links()).toEqual([]);
    });

    it('of several selected, each one’s once; of the empty canvas, every one the view does not draw', async () => {
      const { f, a, b, c, served, serving, onServed, select, links } = await scene();
      select(a, b);
      const ofTwo = f.canvas.relationshipsNotDrawn('selection')!;
      expect(ofTwo.concepts).toEqual([a, b]);
      expect([...ofTwo.relationships.map((r) => r.iri)].sort()).toEqual([served, serving, onServed].sort());
      const whole = f.canvas.relationshipsNotDrawn('view')!;
      expect(whole.placements).toBeUndefined();
      expect([...whole.relationships.map((r) => r.iri)].sort()).toEqual([served, serving, onServed].sort());
      expect(f.canvas.drawRelationshipsNotDrawn(whole, new Set([served, serving, onServed]))).toEqual({ drawn: 3, left: 0 });
      expect(links()).toEqual([served, serving, onServed].sort());
      expect(f.canvas.relationshipsNotDrawn('view')!.relationships).toEqual([]);
      f.commandStack.undo();
      expect(links()).toEqual([]);
    });

    it('as the view is when answered: one drawn meanwhile drawn once, nothing in another view', async () => {
      const { f, c, served, serving, select, links } = await scene();
      select(c);
      const found = f.canvas.relationshipsNotDrawn('selection')!;
      f.canvas.drawExistingRelationship(serving);
      expect(f.canvas.drawRelationshipsNotDrawn(found, new Set([served, serving]))).toEqual({ drawn: 1, left: 1 });
      expect(links()).toEqual([served, serving].sort());
      const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
      const view = f.viewIri;
      const again = f.canvas.relationshipsNotDrawn('view')!;
      f.canvas.showView(other);
      expect(f.canvas.drawRelationshipsNotDrawn(again, new Set(again.relationships.map((r) => r.iri)))).toEqual({ drawn: 0, left: 1 });
      expect(f.views.getLinks(other)).toEqual([]);
      expect(f.views.getLinks(view).map((l) => l.relationshipIri).sort()).toEqual([served, serving].sort());
    });

    it('a further placement: what is not drawn at it, drawn to it', async () => {
      const { f, a, served } = await scene();
      f.canvas.drawExistingRelationship(served);
      const node = f.views.addElementToView(f.viewIri, a, { x: 700, y: 400, width: 120, height: 55 }, { another: true });
      f.canvas.syncFromStore();
      const second = f
        .service<{ getAll(): Array<{ waypoints?: unknown; businessObject?: { iri?: string; nodeIri?: string } }> }>('elementRegistry')
        .getAll()
        .find((e) => !e.waypoints && e.businessObject?.nodeIri === node)!;
      f.service<{ select(e: unknown): void }>('selection').select(second);
      const found = f.canvas.relationshipsNotDrawn('selection')!;
      expect(found.again).toBe(true);
      // Drawn at the first placement, not at this one.
      expect(found.relationships.map((r) => r.iri)).toContain(served);
      expect(f.canvas.drawRelationshipsNotDrawn(found, new Set([served]))).toEqual({ drawn: 1, left: 0 });
      const lines = f.views.getLinks(f.viewIri).filter((l) => l.relationshipIri === served);
      expect(lines).toHaveLength(2);
      expect(lines.map((l) => l.sourceNodeIri)).toContain(node);
    });
  });

  it('draws an existing relationship into the view when both ends are placed, undoably', () => {
    const f = mount();
    const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
    const b = f.createOnCanvas(COMPONENT, 'B', { x: 400, y: 100 });
    const rel = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b });
    const lonely = f.elements.createElement(COMPONENT, f.modelIri).value;
    const unplaced = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: lonely });

    expect(f.canvas.drawExistingRelationship(unplaced.iri)).toBe(false);
    expect(f.canvas.drawExistingRelationship(rel.iri)).toBe(true);
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([rel.iri]);

    f.commandStack.undo();
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    // The relationship itself was never touched.
    expect(f.store.getQuads(nn(rel.iri)).length).toBeGreaterThan(0);
  });

  it('reattaching a connection end moves the relationship in the model and in other views; undo restores', () => {
    const f = mount();
    const a = f.createOnCanvas(ACTOR, 'A', { x: 100, y: 100 });
    const b = f.createOnCanvas(ACTOR, 'B', { x: 400, y: 100 });
    const c = f.createOnCanvas(ACTOR, 'C', { x: 400, y: 300 });
    const registry = f.service<{ get(id: string): any }>('elementRegistry');
    const connection = f.service<{ connect(s: unknown, t: unknown): any }>('modeling').connect(registry.get(a), registry.get(b));
    const relIri = connection.businessObject.iri as string;
    const predicate = f.relationships.getRelationship(relIri)!.predicateIri!;
    // Another view shows A and B and the relationship, but not C.
    const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    f.views.addElementToView(other, a);
    f.views.addElementToView(other, b);
    f.views.addRelationshipToView(other, relIri);

    const target = registry.get(c);
    f.service<{ reconnectEnd(conn: unknown, t: unknown, p: unknown): void }>('modeling').reconnectEnd(
      connection,
      target,
      { x: target.x + target.width / 2, y: target.y + target.height / 2 },
    );

    expect(f.relationships.getRelationship(relIri)).toMatchObject({ sourceIri: a, targetIri: c });
    expect(f.store.getQuads(nn(a), nn(predicate), nn(c))).toHaveLength(1);
    expect(f.store.getQuads(nn(a), nn(predicate), nn(b))).toHaveLength(0);
    const [link] = f.views.getLinks(f.viewIri);
    expect(link).toMatchObject({ relationshipIri: relIri, targetElementIri: c });
    // C is not in the other view, so the link there had to go.
    expect(f.views.getLinks(other)).toEqual([]);

    f.commandStack.undo();
    expect(f.relationships.getRelationship(relIri)).toMatchObject({ sourceIri: a, targetIri: b });
    expect(f.store.getQuads(nn(a), nn(predicate), nn(b))).toHaveLength(1);
    expect(f.views.getLinks(other).map((l) => l.relationshipIri)).toEqual([relIri]);
  });

  it('connecting writes a qualified relationship and a link, and persists the route', () => {
    const f = mount();
    const a = f.createOnCanvas(ACTOR, 'Customer', { x: 100, y: 100 });
    const b = f.createOnCanvas(ACTOR, 'Clerk', { x: 400, y: 100 });
    const registry = f.service<{ get(id: string): unknown }>('elementRegistry');

    const connection = f.service<{ connect(s: unknown, t: unknown): { businessObject: { iri: string } } }>(
      'modeling',
    ).connect(registry.get(a), registry.get(b));

    const relIri = connection.businessObject.iri;
    expect(relIri).toMatch(new RegExp(`^${f.modelIri.replace(/model$/, '')}relationship/`));
    expect(f.store.getQuads(nn(relIri), nn(NAMESPACES.arch + 'source')).map((q) => q.object.value)).toEqual([a]);
    const [link] = f.views.getLinks(f.viewIri);
    expect(link.relationshipIri).toBe(relIri);
    expect(link.waypoints.length).toBeGreaterThanOrEqual(2);
  });

  it('a relationship that redo draws again has the same link, so later changes to its line are redone too', () => {
    const f = mount();
    const a = f.createOnCanvas(ACTOR, 'Customer', { x: 100, y: 100 });
    const b = f.createOnCanvas(ACTOR, 'Clerk', { x: 400, y: 100 });
    const registry = f.service<{ get(id: string): unknown }>('elementRegistry');
    const modeling = f.service<{ connect(s: unknown, t: unknown): unknown; updateWaypoints(line: unknown, route: unknown): void }>('modeling');
    const statements = () => modelQuads(f.store).map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`).sort();
    const undrawn = statements();
    const line = modeling.connect(registry.get(a), registry.get(b));
    modeling.updateWaypoints(line, [{ x: 160, y: 100 }, { x: 250, y: 200 }, { x: 340, y: 100 }]);
    const bent = statements();
    expect(f.views.getLinks(f.viewIri)[0].waypoints).toContainEqual({ x: 250, y: 200 });

    f.commandStack.undo();
    f.commandStack.undo();
    expect(statements()).toEqual(undrawn);
    f.commandStack.redo();
    f.commandStack.redo();
    expect(statements()).toEqual(bent);
  });

  it('reconciles with changes made elsewhere (a collaborator, the model tree)', () => {
    const f = mount();
    const a = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Remote' }).value;
    f.views.addElementToView(f.viewIri, a, { x: 10, y: 10, width: 120, height: 55 });
    f.canvas.syncFromStore();
    expect(f.canvas.getElement(a)?.label).toBe('Remote');

    f.views.updateNodeBounds(f.viewIri, a, { x: 90, y: 10, width: 120, height: 55 });
    f.elements.updateProperty(a, NAMESPACES.skos + 'prefLabel', DataFactory.literal('Renamed', 'en') as never);
    f.canvas.syncFromStore();
    expect(f.canvas.getElement(a)).toMatchObject({ label: 'Renamed', bounds: { x: 90 } });

    f.views.removeElementFromView(f.viewIri, a);
    f.canvas.syncFromStore();
    expect(f.canvas.getElement(a)).toBeUndefined();
    // Store-led changes never land on the undo stack.
    expect(f.commandStack.canUndo()).toBe(false);
  });

  it('lays out a line with no stored route again when the store moves an element it ends at, also on undo and redo', () => {
    const f = mount();
    const [a, b] = ['A', 'B'].map((label) => f.elements.createElement(COMPONENT, f.modelIri, { label }).value);
    f.views.addElementToView(f.viewIri, a, { x: 0, y: 0, width: 120, height: 60 });
    f.views.addElementToView(f.viewIri, b, { x: 400, y: 0, width: 120, height: 60 });
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Why', bounds: { x: 300, y: 300, width: 120, height: 60 } });
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b }).iri;
    const { nodeIri, bounds } = f.views.getNode(f.viewIri, b)!;
    const line = f.views.addRelationshipToView(f.viewIri, serving)!;
    const noteLine = f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: nodeIri }, [{ x: 420, y: 330 }, { x: 460, y: 330 }, { x: 460, y: 60 }])!;
    f.canvas.syncFromStore();
    type Line = { waypoints?: Array<{ x: number; y: number }>; businessObject?: { linkIri?: string } };
    const lines = f.service<{ getAll(): Line[] }>('elementRegistry').getAll().filter((e) => e.waypoints);
    const routes = () =>
      [line, noteLine].map((link) => lines.find((l) => l.businessObject?.linkIri === link)!.waypoints!.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '));
    const before = ['120,30 400,30', '420,330 460,330 460,60'];
    const after = ['60,60 60,600', '330,360 90,600'];
    expect(routes()).toEqual(before);

    // This is what *Arrange view* writes (`applyViewLayout`) when the note is an annotation: B moved, the relationship's
    // line routed, and no route for the note's line.
    f.canvas.recordChange(() => {
      f.views.updateNodeBounds(f.viewIri, nodeIri, { ...bounds, x: 0, y: 600 });
      f.views.updateLinkWaypoints(f.viewIri, line, [{ x: 60, y: 60 }, { x: 60, y: 600 }]);
      f.views.updateLinkWaypoints(f.viewIri, noteLine, []);
    });
    expect(routes()).toEqual(after);
    f.commandStack.undo();
    expect(routes()).toEqual(before);
    f.commandStack.redo();
    expect(routes()).toEqual(after);
  });

  it('greys out shapes whose type the view viewpoint does not include', () => {
    const f = mount();
    const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
    const b = f.createOnCanvas(ACTOR, 'B', { x: 400, y: 100 });
    f.canvas.setViewpointFilter((typeIri) => typeIri === COMPONENT);
    const canvas = f.service<{ hasMarker(e: unknown, m: string): boolean }>('canvas');
    const registry = f.service<{ get(id: string): unknown }>('elementRegistry');
    expect(canvas.hasMarker(registry.get(a), OUTSIDE_VIEWPOINT_MARKER)).toBe(false);
    expect(canvas.hasMarker(registry.get(b), OUTSIDE_VIEWPOINT_MARKER)).toBe(true);
  });
});

describe('the lines of a relationship that is reconnected', () => {
  it('follow a reconnection made by another person: the line stays selected, and gets its new end and route', () => {
    const { f, a, c, relationship, link } = scene();
    const line = lineOf(f, link);
    const selection = f.service<{ select(e: unknown): void; get(): unknown[] }>('selection');
    selection.select(line);

    f.relationships.reconnectRelationship(relationship, a, c);
    f.views.refreshLinksOf(relationship);
    f.views.updateLinkWaypoints(f.viewIri, link, route('187,155 433,400'));
    f.canvas.syncFromStore();

    expect(drawn(f, link)).toEqual(['100,100', '400,400', '187,155 433,400']);
    expect(lineOf(f, link)).toBe(line);
    expect(selection.get()).toEqual([line]);
    expect([...f.canvas.getRelationships().values()]).toEqual([expect.objectContaining({ sourceIri: a, targetIri: c })]);
  });

  it.each(['undone', 'undone and redone'] as const)('are drawn as they are stored when a bend made before the reconnection is %s', (how) => {
    const { f, a, c, relationship, link } = scene();
    f.service<{ updateWaypoints(line: unknown, points: Route): void }>('modeling').updateWaypoints(lineOf(f, link), route('220,128 310,300 400,128'));
    // In another tab, or by another person.
    f.relationships.reconnectRelationship(relationship, a, c);
    f.views.refreshLinksOf(relationship);
    f.views.updateLinkWaypoints(f.viewIri, link, route('220,128 310,300 420,400'));
    f.canvas.syncFromStore();
    const reconnected = statements(f);

    f.commandStack.undo();
    // The ends and the route of a line are taken back together or not at all (key design decision 160). The other
    // change gave the line another end and another route, so the line stays as that change left it.
    expect(statements(f)).toEqual(reconnected);
    if (how === 'undone and redone') {
      f.commandStack.redo();
      expect(statements(f)).toEqual(reconnected);
    }
    const shown = drawn(f, link);
    f.canvas.syncFromStore();
    expect(drawn(f, link)).toEqual(shown);
    expect(shown).toEqual(['100,100', '400,400', '220,128 310,300 420,400']);
    // The end of the route was the second point when the bend was made, and the third one when the line was reconnected.
    const properties = modelQuads(f.store).filter((q) => q.subject.value.startsWith(`${link}-point-`)).map((q) => `${q.subject.value} ${q.predicate.value}`);
    expect(properties).toEqual([...new Set(properties)]);
    expect(properties).toHaveLength(9);
  });

  it('are drawn again when the element they ended at leaves the diagram in the same change', () => {
    const { f, a, b, c, relationship, link } = scene();
    f.relationships.reconnectRelationship(relationship, a, c);
    f.views.refreshLinksOf(relationship);
    f.views.updateLinkWaypoints(f.viewIri, link, route('187,155 433,400'));
    f.views.removeElementFromView(f.viewIri, b);
    f.canvas.syncFromStore();
    expect(drawn(f, link)).toEqual(['100,100', '400,400', '187,155 433,400']);
  });

  it.each([
    ['a straight line', 'reconnectEnd', '120,27 300,27', '0,300', ['0,0', '0,300', '60,55 60,300']],
    ['a straight line whose start is moved', 'reconnectStart', '120,27 300,27', '0,300', ['0,300', '300,0', '88,300 333,55']],
    ['a line with bends, which stay', 'reconnectEnd', '120,27 200,40 200,100 360,55', '0,300', ['0,0', '0,300', '120,27 200,40 200,100 77,300']],
    ['a right-angled line, which stays right-angled', 'reconnectEnd', '60,55 60,150 360,150 360,55', '200,300', ['0,0', '200,300', '60,55 60,150 260,150 260,300']],
    ['a line stored without its ends', 'reconnectEnd', '200,150 260,150', '0,300', ['0,0', '0,300', '91,55 200,150 260,150 91,300']],
    ['a line stored with one bend, on the edge of its source', 'reconnectEnd', '120,40', '0,300', ['0,0', '0,300', '120,40 66,300']],
    ['a line stored with one point, inside its source', 'reconnectEnd', '100,20', '0,300', ['0,0', '0,300', '60,55 60,300']],
    ['a line stored with an end 3 pixels off its source, and a bend 4 pixels off its target', 'reconnectEnd', '123,27 200,100 296,40', '0,300', ['0,0', '0,300', '120,28 200,100 296,40 83,300']],
    ['a line between elements that touch', 'reconnectEnd', '120,27 300,27', '120,0', ['0,0', '120,0', '120,28 120,28']],
  ] as const)('no longer run to the old element in another diagram: %s', (_, end, before, cAt, after) => {
    const s = scene();
    const { f } = s;
    const other = secondDiagram(s, before, cAt);
    const was = statements(f);
    moveEnd(f, s.link, end, shapeAt(f, '400,400'));
    const now = statements(f);
    expect(stored(f, other.link, other.view)).toEqual(after);

    f.commandStack.undo();
    expect(statements(f)).toEqual(was);
    f.commandStack.redo();
    expect(statements(f)).toEqual(now);
    f.canvas.showView(other.view);
    expect(drawn(f, other.link)).toEqual(after);
  });

  it.each([
    ['apart', '300,0'],
    ['overlapping', '90,30'],
  ])('have their stored routes read as the canvas draws them, between elements that are %s', (_, bAt) => {
    const { f, a, b, relationship } = scene();
    const view = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    place(f, a, '0,0', view);
    place(f, b, bAt, view);
    const link = f.views.addRelationshipToView(view, relationship)!;
    f.canvas.showView(view);
    const [source, target] = [a, b].map((element) => f.views.getNode(view, element)!.bounds);
    const routes = [
      [],
      // From one edge to the other: up to 3 pixels off, with bends, and across the elements.
      ...['120,27 300,27', '117,27 303,27', '123,27 200,90 297,27', '60,55 60,150 360,150 360,55', '0,27 420,27', '120,40 90,40'].map(route),
      // Ends 4 and 20 pixels off, which are bends, and ends inside an element.
      ...['124,27 200,90 296,27', '140,27 280,27', '116,27 200,90 304,27', '60,27 360,27', '60,27 200,90 300,27', '100,40 200,90'].map(route),
      // One point: in one element, in the other, in neither, on an edge, and between the two.
      ...['30,20', '320,20', '200,40', '120,40', '300,40', '100,40', '200,200'].map(route),
    ];
    const drawnByCanvas = routes.map((points) => {
      f.views.updateLinkWaypoints(view, link, points);
      f.canvas.syncFromStore();
      return `${text(points)}: ${text(lineOf(f, link).waypoints!)}`;
    });
    expect(routes.map((points) => `${text(points)}: ${text(drawnRoute(points, source, target))}`)).toEqual(drawnByCanvas);
  });

  it('take a name moved off the middle, and a note’s line, with them in another diagram', () => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, '120,27 300,27');
    f.views.setLinkLabel(view, link, { x: 180, y: 60, width: 60, height: 14 });
    const note = f.views.addFigure(view, { kind: 'note', text: 'Why', bounds: { x: 400, y: 300, width: 100, height: 60 } });
    const noteLine = f.views.addConnector(view, { sourceNodeIri: note, targetNodeIri: link }, route('420,300 165,27'))!;

    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));

    // The name was 40 below the middle of the line, and still is. The note's line still ends a quarter of the way along it.
    expect(f.views.getLinks(view).find((l) => l.linkIri === link)!.label).toMatchObject({ x: 30, y: 211 });
    expect(storedRoute(f, noteLine, view)).toBe('400,303 60,116');
  });

  it('take a name with them in another diagram where they have no stored route', () => {
    const { f, a, b, c, relationship, link } = scene();
    const view = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    place(f, a, '0,0', view);
    f.views.addElementToView(view, b, { x: 600, y: 0, width: 600, height: 400 });
    place(f, c, '0,600', view);
    const other = f.views.addRelationshipToView(view, relationship)!;
    f.views.setLinkLabel(view, other, { x: 346, y: 123, width: 28, height: 14 });
    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'));
    // The line ran from 120,40 to 600,139, and the name was 40 below its middle. The line runs from 60,55 to 60,600 now.
    expect(f.views.getLinks(view)[0].label).toMatchObject({ x: 46, y: 361 });
  });

  it('keep the text and the style that another program gave their name in another diagram', () => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, '120,27 300,27');
    f.views.setLinkLabel(view, link, { x: 180, y: 60, width: 60, height: 14 });
    const label = f.store.getQuads(nn(link), T.visLabel)[0].object as NamedNode;
    f.store.addQuads([triple(label, T.prefLabel, DataFactory.literal('supplies', 'en') as never), triple(label, T.visStyle, nn('https://example.org/style'))]);

    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect(f.views.getLinks(view)[0].label).toMatchObject({ x: 30, y: 211 });
    expect([T.prefLabel, T.visStyle].map((p) => f.store.getQuads(label, p)[0]?.object.value)).toEqual(['supplies', 'https://example.org/style']);
  });

  it('keep a note’s line at their middle in another diagram, where its stored route has no point for its end on them', () => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, '120,27 300,27');
    const note = f.views.addFigure(view, { kind: 'note', text: 'Why', bounds: { x: 400, y: 300, width: 100, height: 60 } });
    const noteLine = f.views.addConnector(view, { sourceNodeIri: note, targetNodeIri: link }, route('420,300 420,100'))!;
    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));
    // The last point stored is a bend, so it stays. A converted ArchiMate exchange file stores a note's line like this.
    expect(storedRoute(f, noteLine, view)).toBe('420,300 420,100 60,178');
  });

  it.each([
    ['from the far edge of its element, so that it crosses the element', '300,0', '0,27 300,27', '0,27 300,27', '75,27', '400,303 60,116'],
    ['from the middle of one element to the middle of the other', '300,0', '60,27 360,27', '120,27 300,27', '165,27', '400,303 60,116'],
    ['as one point inside both elements, which overlap', '90,30', '100,40', '120,47 150,58', '135,52', '400,310 60,177'],
  ] as const)('take a note’s line with them in another diagram where their route is stored %s', (_, bAt, points, drawnBefore, noteEnd, noteLineAfter) => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, points);
    f.views.updateNodeBounds(view, nodeAt(f, '300,0', view), { ...route(bAt)[0], width: 120, height: 55 });
    const note = f.views.addFigure(view, { kind: 'note', text: 'Why', bounds: { x: 400, y: 300, width: 100, height: 60 } });
    const noteLine = f.views.addConnector(view, { sourceNodeIri: note, targetNodeIri: link }, route(`420,300 ${noteEnd}`))!;
    f.canvas.showView(view);
    expect([link, noteLine].map((linkIri) => text(lineOf(f, linkIri).waypoints!))).toEqual([drawnBefore, `420,300 ${noteEnd}`]);
    f.canvas.showView(f.viewIri);

    // The note's line ends as far along the line as before: a quarter of the way, or about halfway in the last case.
    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect([link, noteLine].map((linkIri) => storedRoute(f, linkIri, view))).toEqual(['60,55 60,300', noteLineAfter]);
  });

  it.each(['note', 'line'] as const)('keep a right-angled line right-angled where its bend would fall on them, in both diagrams: drawn from the %s', (from) => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, '120,27 300,27');
    const noteLine = (viewIri: string, y: number, lineIri: string, points: string) => {
      const note = f.views.addFigure(viewIri, { kind: 'note', text: 'Why', bounds: { x: 600, y, width: 100, height: 60 } });
      return joinNote(f, from, note, lineIri, points, viewIri);
    };
    // Each bend is level with the point halfway along the line after the reconnection.
    const here = noteLine(f.viewIri, 248, s.link, '600,278 310,278 310,128');
    const there = noteLine(view, 148, link, '600,178 210,178 210,27');
    f.canvas.syncFromStore();
    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect(fromNote(storedRoute(f, here), from)).toBe('600,278 310,278');
    expect(fromNote(storedRoute(f, there, view), from)).toBe('600,178 60,178');
  });

  it.each(['note', 'line'] as const)('turn a straight line at right angles when its end on them is no longer level or in line with the note: drawn from the %s', (from) => {
    const { f, link } = scene();
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Why', bounds: { x: 215, y: 500, width: 100, height: 60 } });
    const noteLine = joinNote(f, from, note, link, '265,500 265,128');
    f.canvas.syncFromStore();
    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect(fromNote(storedRoute(f, noteLine), from)).toBe('265,500 265,358 248,358 248,216');
  });

  it('take a note’s line that has no stored route with them', () => {
    const { f, a, c, relationship, link } = scene();
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Why', bounds: { x: 100, y: 300, width: 100, height: 60 } });
    const noteLine = f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: link })!;
    f.canvas.syncFromStore();
    f.relationships.reconnectRelationship(relationship, a, c);
    f.views.refreshLinksOf(relationship);
    f.views.updateLinkWaypoints(f.viewIri, link, route('187,155 433,400'));
    f.canvas.syncFromStore();
    expect(text(lineOf(f, noteLine).waypoints!)).toBe('200,314 310,278');
  });

  it.each(['note', 'line'] as const)('can have no length: a line between a note and one of them is still drawn, from the %s', (from) => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, '120,27 300,27', '120,0');
    const note = f.views.addFigure(view, { kind: 'note', text: 'Why', bounds: { x: 60, y: 300, width: 100, height: 60 } });
    const noteLine = joinNote(f, from, note, link, '', view);
    // In this diagram C touches A, so the line between them starts and ends at one point.
    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));
    f.canvas.showView(view);
    expect(fromNote(text(lineOf(f, noteLine).waypoints!), from)).toBe('111,300 120,28');
  });

  it.each(['note', 'line'] as const)('take a line to a note with them, in whatever order the lines are read: drawn from the %s', (from) => {
    const s = scene();
    const { f, link } = s;
    // The kernel reads lines in the order of their IRIs: the note's line first, the relationship's second line last.
    const second = drawAgain(s, `${f.viewIri}#link-z`);
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Why', bounds: { x: 250, y: 300, width: 100, height: 60 } });
    const noteLine = joinNote(f, from, note, link, '300,300 310,127', f.viewIri, `${f.viewIri}#link-0`);
    const noteRoute = () => fromNote(text(lineOf(f, noteLine).waypoints!), from);
    f.canvas.showView(undefined);
    f.canvas.showView(f.viewIri);
    expect(noteRoute()).toBe('300,300 310,127');

    moveEnd(f, second, 'reconnectEnd', shapeAt(f, '400,400'));
    expect(drawn(f, link)).toEqual(['100,100', '400,400', '187,155 432,400']);
    expect(noteRoute()).toBe('305,300 310,278');
    f.commandStack.undo();
    expect(noteRoute()).toBe('300,300 310,127');
  });

  it('keep their end on another relationship’s line where it was, in a diagram that stores no route for that line', () => {
    const s = scene();
    const { f, b, c, relationship } = s;
    // C is associated with the relationship, so the line of the association ends on the line of the relationship.
    const association = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri: c, targetIri: relationship }).iri;
    const here = f.views.addRelationshipToView(f.viewIri, association, route('430,400 310,128'))!;
    f.canvas.syncFromStore();
    const { view, link } = secondDiagram(s, '120,27 300,27');
    f.views.updateLinkWaypoints(view, link, []);
    const there = f.views.addRelationshipToView(view, association, route('60,300 165,27'))!;

    // The association is reconnected, to B. Its other end stays a quarter of the way along the relationship's line.
    moveEnd(f, here, 'reconnectStart', shapeAt(f, '400,100'));
    expect(f.views.getLinks(view).find((l) => l.linkIri === there)!.sourceElementIri).toBe(b);
    expect(storedRoute(f, there, view)).toBe('300,28 165,28');
  });

  it('leave a diagram that does not show the new element, with the lines that end on them, and undo brings them back', () => {
    const { f, a, b, relationship, link } = scene();
    const view = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    place(f, a, '0,0', view);
    place(f, b, '300,0', view);
    const other = f.views.addRelationshipToView(view, relationship, route('120,27 300,27'))!;
    const note = f.views.addFigure(view, { kind: 'note', text: 'Why', bounds: { x: 400, y: 300, width: 100, height: 60 } });
    joinNote(f, 'note', note, other, '420,300 165,27', view);
    const was = statements(f);

    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'));
    const now = statements(f);
    expect(f.views.getLinks(view)).toEqual([]);
    expect(now.filter((statement) => statement.includes(other))).toEqual([]);
    f.commandStack.undo();
    expect(statements(f)).toEqual(was);
    f.commandStack.redo();
    expect(statements(f)).toEqual(now);
  });

  it('leave the canvas while the line they end on cannot be drawn, and are drawn again once it can', () => {
    const { f, a, b, c, relationship, link } = scene();
    const associate = (targetIri: string) => f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri: c, targetIri }).iri;
    const attach = (iri: string, sourceIri: string, targetIri: string) => {
      f.relationships.reconnectRelationship(iri, sourceIri, targetIri);
      f.views.refreshLinksOf(iri);
    };
    // Two relationships of another program that end on each other, so neither line can be drawn.
    const one = associate(relationship);
    const two = associate(one);
    for (const iri of [one, two]) f.views.addRelationshipToView(f.viewIri, iri);
    attach(one, c, two);
    attach(relationship, a, one);
    f.canvas.syncFromStore();
    expect(lineOf(f, link)).toBeUndefined();

    attach(relationship, a, b);
    f.canvas.syncFromStore();
    expect(drawn(f, link).slice(0, 2)).toEqual(['100,100', '400,100']);
  });

  it('follow in a diagram where another program made two lines that end on each other', () => {
    const s = scene();
    const { f } = s;
    const { view, link } = secondDiagram(s, '120,27 300,27');
    const note = f.views.addFigure(view, { kind: 'note', text: 'Why', bounds: { x: 400, y: 300, width: 100, height: 60 } });
    const one = joinNote(f, 'note', note, link, '420,300 165,27', view);
    const two = joinNote(f, 'note', note, one, '420,300 300,150', view);
    f.store.removeQuads(f.store.getQuads(nn(one), T.visSource));
    f.store.addQuads([triple(nn(one), T.visSource, nn(two))]);
    moveEnd(f, s.link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect(storedRoute(f, link, view)).toBe('60,55 60,300');
  });

  it('all follow in the open diagram when the relationship is drawn twice, and on undo and redo', () => {
    const s = scene();
    const { f, link } = s;
    const second = drawAgain(s);
    f.canvas.syncFromStore();
    const before = [drawn(f, link), drawn(f, second)];
    const after = [
      ['100,100', '400,400', '187,155 432,400'],
      ['100,600', '400,400', '202,600 420,455'],
    ];

    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect([drawn(f, link), drawn(f, second)]).toEqual(after);
    // A line that had no stored route is not given one.
    expect([stored(f, link), stored(f, second)]).toEqual([after[0], ['100,600', '400,400', '']]);
    f.commandStack.undo();
    expect([drawn(f, link), drawn(f, second)]).toEqual(before);
    f.commandStack.redo();
    expect([drawn(f, link), drawn(f, second)]).toEqual(after);
  });

  it.each([
    ['end', 'first'],
    ['end', 'second'],
    ['start', 'first'],
    ['start', 'second'],
  ] as const)('keep their other ends at their placements when the relationship is drawn twice: the %s of the %s line moved', (end, which) => {
    const s = scene();
    const { f, link } = s;
    const second = drawAgain(s);
    f.canvas.syncFromStore();
    const was = statements(f);
    moveEnd(f, which === 'first' ? link : second, end === 'end' ? 'reconnectEnd' : 'reconnectStart', shapeAt(f, '400,400'));
    const now = statements(f);
    const joined = [link, second].map((linkIri) => stored(f, linkIri).slice(0, 2).join(' > '));
    expect(joined).toEqual(end === 'end' ? ['100,100 > 400,400', '100,600 > 400,400'] : ['400,400 > 400,100', '400,400 > 400,600']);
    f.commandStack.undo();
    expect(statements(f)).toEqual(was);
    f.commandStack.redo();
    expect(statements(f)).toEqual(now);
  });

  /** D and E, each associated with the relationship, and an association `between` those two associations. */
  const associations = ({ f, relationship }: ReturnType<typeof scene>) => {
    const [d, e] = ['D', 'E'].map((label) => f.elements.createElement(COMPONENT, f.modelIri, { label }).value);
    const associate = (sourceIri: string, targetIri: string) =>
      f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri, targetIri }).iri;
    const [fromD, fromE] = [associate(d, relationship), associate(e, relationship)];
    return { d, e, fromD, fromE, between: associate(fromD, fromE) };
  };

  it('take with them, in another diagram, a line that joins two lines that end on them', () => {
    const s = scene();
    const { f, a, b, c, relationship, link } = s;
    const { d, e, fromD, fromE, between } = associations(s);
    const view = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    // The relationship runs from left to right here, and will run from top to bottom.
    for (const [element, at] of [[a, '0,0'], [b, '520,0'], [c, '0,455'], [d, '800,200'], [e, '800,600']]) place(f, element, at, view);
    const lines = [
      f.views.addRelationshipToView(view, relationship, route('120,27 520,27'))!,
      f.views.addRelationshipToView(view, fromD, route('800,227 220,27'))!,
      f.views.addRelationshipToView(view, fromE, route('800,627 420,27'))!,
      f.views.addRelationshipToView(view, between, route('510,127 610,327'))!,
    ];
    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'));
    expect(lines.map((linkIri) => storedRoute(f, linkIri, view))).toEqual([
      '60,55 60,455',
      // D's line ends a quarter of the way along the relationship's line, and E's three quarters of the way.
      '800,223 60,155',
      '800,608 60,355',
      // The line between them joins their middles.
      '430,189 430,482',
    ]);
  });

  it('take with them, in the open diagram, a line that joins two of them and a line that joins two lines that end on them', () => {
    const s = scene();
    const { f, link } = s;
    const second = drawAgain(s);
    const { d, e, fromD, fromE, between } = associations(s);
    place(f, d, '700,-200');
    place(f, e, '0,900');
    const lines = [
      f.views.addRelationshipToView(f.viewIri, fromD, route('720,-145 310,128'), { targetNodeIri: link })!,
      f.views.addRelationshipToView(f.viewIri, fromE, route('83,900 310,628'), { targetNodeIri: second })!,
      f.views.addRelationshipToView(f.viewIri, between, route('515,-8 197,764'))!,
      // Only another program makes a line that joins two lines of one relationship.
      f.views.addConnector(f.viewIri, { sourceNodeIri: link, targetNodeIri: second }, route('310,128 250,400 310,628'))!,
    ];
    f.canvas.syncFromStore();
    const was = statements(f);
    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'));
    // The relationship's lines run from 187,155 to 432,400 and from 202,600 to 420,455 now. The first two lines end at
    // the middles of those, the third runs between the middles of the first two, and the fourth keeps its bend.
    const after = ['720,-145 310,278', '78,900 311,528', '515,66 195,713', '310,278 250,400 311,528'];
    expect(lines.map((linkIri) => storedRoute(f, linkIri))).toEqual(after);
    expect(lines.map((linkIri) => text(lineOf(f, linkIri).waypoints!))).toEqual(after);
    f.commandStack.undo();
    expect(statements(f)).toEqual(was);
  });

  it.each([
    ['reconnectEnd', '400,400', ['100,100', '400,400']],
    ['reconnectEnd', '700,100', ['100,100', '700,100']],
    ['reconnectStart', '400,400', ['400,400', '400,100']],
    ['reconnectStart', '700,100', ['700,100', '400,100']],
  ] as const)('end at the placement they are dropped on, of an element placed twice: %s at %s', (end, at, joined) => {
    const { f, c, link } = scene();
    place(f, c, '700,100', f.viewIri, true);
    f.canvas.syncFromStore();
    moveEnd(f, link, end, shapeAt(f, at));
    expect(stored(f, link).slice(0, 2)).toEqual(joined);
    f.canvas.syncFromStore();
    expect(drawn(f, link).slice(0, 2)).toEqual(joined);
  });

  it('are not written in another diagram when an end is dropped on another placement of the same element', () => {
    const { f, a, b, relationship, link } = scene();
    place(f, b, '700,100', f.viewIri, true);
    f.canvas.syncFromStore();
    const view = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    place(f, a, '0,0', view);
    place(f, b, '300,0', view);
    place(f, b, '300,300', view, true);
    // `refreshLinksOf` would attach this line to the first placement of B, so the line is given the other one.
    const first = f.views.getNode(view, b)!.nodeIri;
    const other = f.views.getNodes(view).find((n) => n.elementIri === b && n.nodeIri !== first)!.nodeIri;
    const otherLine = f.views.addRelationshipToView(view, relationship, route('120,27 300,27'), { targetNodeIri: other })!;
    // The diagram also shows another relationship, which has other ends. That is no reason to write in it.
    const reply = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: b, targetIri: a }).iri;
    f.views.addRelationshipToView(view, reply, route('300,40 120,40'));
    const written = new Set<string>();
    f.store.subscribe(({ added, removed }) => [...added, ...removed].forEach((q) => written.add(q.subject.value)));

    moveEnd(f, link, 'reconnectEnd', shapeAt(f, '700,100'));
    expect(stored(f, link).slice(0, 2)).toEqual(['100,100', '700,100']);
    expect(written).toContain(link);
    expect(written).not.toContain(otherLine);
  });

  it.each([
    ['onto the first line', 'first', 'target'],
    ['onto the second line', 'second', 'target'],
    ['from the first line', 'first', 'source'],
    ['from the second line', 'second', 'source'],
  ] as const)('are told apart by a new relationship, which ends on the line that was picked: drawn %s', (_, which, end) => {
    const s = scene();
    const { f } = s;
    const lines = { first: s.link, second: drawAgain(s) };
    f.canvas.syncFromStore();
    const [line, shape] = [lineOf(f, lines[which]), shapeAt(f, '400,400')];
    const modeling = f.service<{ connect(source: unknown, target: unknown): Drawn }>('modeling');
    const made = end === 'target' ? modeling.connect(shape, line) : modeling.connect(line, shape);
    const link = f.views.getLinks(f.viewIri).find((l) => l.linkIri === made.businessObject!.linkIri)!;
    expect(end === 'target' ? link.targetNodeIri : link.sourceNodeIri).toBe(lines[which]);
  });

  it('cannot be a new end of the relationship, nor can a line that ends on one of them', () => {
    const s = scene();
    const { f, a, c, relationship, link } = s;
    // An Association may end on a relationship, so its type refuses none of the lines below.
    f.canvas.retypeRelationship(relationship, `${AM4}Association`);
    const second = drawAgain(s);
    const associate = (sourceIri: string, targetIri: string) => {
      const iri = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri, targetIri }).iri;
      return f.views.addRelationshipToView(f.viewIri, iri)!;
    };
    const [onOneOfThem, elsewhere] = [associate(c, relationship), associate(c, a)];
    f.canvas.syncFromStore();
    const rules = f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
    const allowed = (end: Drawn) => rules.allowed('connection.reconnect', { connection: lineOf(f, link), source: lineOf(f, link).source, target: end });
    expect([lineOf(f, second), lineOf(f, onOneOfThem)].map(allowed)).toEqual([false, false]);
    expect(allowed(lineOf(f, elsewhere))).toBeTruthy();
    expect(allowed(shapeAt(f, '400,400'))).toBeTruthy();
  });

  it('can be moved onto the line of another relationship only if their relationship’s type may end on a relationship (Req 4.10)', () => {
    const { f, a, c, relationship, link } = scene();
    const other = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri: c, targetIri: a }).iri;
    const elsewhere = f.views.addRelationshipToView(f.viewIri, other)!;
    const rules = f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
    const allowedAs = (typeIri: string) => {
      f.canvas.retypeRelationship(relationship, typeIri);
      f.canvas.syncFromStore();
      const line = lineOf(f, link);
      expect((line.businessObject as { typeIri?: string }).typeIri).toBe(typeIri);
      return Boolean(rules.allowed('connection.reconnect', { connection: line, source: line.source, target: lineOf(f, elsewhere) }));
    };
    // ArchiMate permits an Association from an element to a relationship, and no Serving.
    expect(['Serving', 'Association', 'Flow', 'DirectedAssociation'].map((type) => allowedAs(`${AM4}${type}`))).toEqual([false, true, false, true]);
  });

  it.each(['400,100', '700,100'])('keep the end that is not moved at its placement, of an element placed twice: %s', (at) => {
    const { f, b, relationship } = scene();
    place(f, b, '700,100', f.viewIri, true);
    f.canvas.syncFromStore();
    f.views.removeRelationshipFromView(f.viewIri, relationship);
    f.canvas.syncFromStore();
    f.views.addRelationshipToView(f.viewIri, relationship, undefined, { sourceNodeIri: nodeAt(f, '100,100'), targetNodeIri: nodeAt(f, at) });
    f.canvas.syncFromStore();
    const link = f.views.getLinks(f.viewIri)[0].linkIri;
    moveEnd(f, link, 'reconnectStart', shapeAt(f, '400,400'));
    expect(stored(f, link).slice(0, 2)).toEqual(['400,400', at]);
  });
});

describe('undo, redo and drags when something else changes the model', () => {
  type Scene = ReturnType<typeof scene>;
  const modelingOf = (f: Fixture) =>
    f.service<{
      moveElements(shapes: unknown[], delta: unknown): void;
      resizeShape(shape: unknown, bounds: unknown): void;
      removeElements(elements: unknown[]): void;
      updateWaypoints(line: unknown, route: Route): void;
    }>('modeling');
  /** Everything that the canvas draws: each shape with its box, and each line with its route. */
  const picture = (f: Fixture) =>
    all(f)
      .filter((e) => e.businessObject?.iri)
      .map((e) => (e.waypoints ? `${e.businessObject!.linkIri} ${text(e.waypoints)}` : `${e.businessObject!.nodeIri} ${e.x},${e.y} ${e.width}x${e.height}`))
      .sort();
  /** Opens the diagram again. That empties the list of undo steps. */
  const openAgain = (f: Fixture) => {
    f.canvas.showView(undefined);
    f.canvas.showView(f.viewIri);
  };
  /** Checks that the diagram is drawn as it is when it is opened again. */
  const expectDrawnAsStored = (f: Fixture) => {
    const shown = picture(f);
    openAgain(f);
    expect(picture(f)).toEqual(shown);
  };

  it.each<[string, (s: Scene) => void]>([
    ['moves an element', ({ f }) => modelingOf(f).moveElements([shapeAt(f, '400,100')], { x: 50, y: 0 })],
    ['makes an element larger', ({ f }) => modelingOf(f).resizeShape(shapeAt(f, '400,100'), { x: 400, y: 100, width: 200, height: 90 })],
    ['takes the element at the start of a line off the diagram', ({ f }) => modelingOf(f).removeElements([shapeAt(f, '100,100')])],
    ['takes a line off the diagram', ({ f, link }) => modelingOf(f).removeElements([lineOf(f, link)])],
    ['moves the end of a line', ({ f, link }) => moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'))],
  ])('the canvas still takes edits after undo and redo of a step that %s, when another tab has deleted the element at the end of the line since', (_, act) => {
    const s = scene();
    const { f, b, c } = s;
    act(s);
    f.elements.deleteElement(b);
    f.canvas.syncFromStore();

    f.commandStack.undo();
    // The canvas is also told of whatever else is changed in the other tab in the meantime.
    f.canvas.syncFromStore();
    f.commandStack.redo();
    const told = vi.fn();
    f.eventBus.on('model-changed', told);
    modelingOf(f).moveElements([shapeAt(f, '400,400')], { x: 0, y: 50 });
    expect(f.views.getNode(f.viewIri, c)!.bounds).toMatchObject({ x: 400, y: 450 });
    expect(told).toHaveBeenCalledTimes(1);
    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, c)!.bounds).toMatchObject({ x: 400, y: 400 });
    expectDrawnAsStored(f);
  });

  it('the canvas still takes edits after the redo of its only step, when another tab has deleted the element since the undo', () => {
    const { f, b } = scene();
    openAgain(f);
    modelingOf(f).moveElements([shapeAt(f, '400,100')], { x: 50, y: 0 });
    f.commandStack.undo();
    f.elements.deleteElement(b);
    f.canvas.syncFromStore();
    f.commandStack.redo();
    const told = vi.fn();
    f.eventBus.on('model-changed', told);
    modelingOf(f).moveElements([shapeAt(f, '400,400')], { x: 0, y: 50 });
    expect(told).toHaveBeenCalledTimes(1);
    expectDrawnAsStored(f);
  });

  it('the canvas still takes edits after undo, redo and undo of a relationship that was put on the diagram, when another tab has changed something since', () => {
    const { f, b, c } = scene();
    openAgain(f);
    const { iri } = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: b, targetIri: c, modelIri: f.modelIri });
    f.canvas.drawExistingRelationship(iri);
    f.views.updateNodeBounds(f.viewIri, nodeAt(f, '100,100'), { x: 100, y: 50, width: 120, height: 55 });
    f.canvas.syncFromStore();
    for (const undoOrRedo of ['undo', 'redo', 'undo'] as const) f.commandStack[undoOrRedo]();
    const told = vi.fn();
    f.eventBus.on('model-changed', told);
    modelingOf(f).removeElements([shapeAt(f, '400,100')]);
    expect(told).toHaveBeenCalledTimes(1);
    expectDrawnAsStored(f);
  });

  it('a line follows a move that is made again after its undo as it did the first time, when another tab has changed something since', () => {
    const { f, link, c } = scene();
    const moveDown = () => modelingOf(f).moveElements([shapeAt(f, '400,100')], { x: 0, y: 200 });
    moveDown();
    const first = storedRoute(f, link);
    expect(first.split(' ')).toHaveLength(2);
    f.elements.updateProperty(c, `${NAMESPACES.skos}prefLabel`, DataFactory.literal('Billing', 'en') as never);
    f.canvas.syncFromStore();
    f.commandStack.undo();
    moveDown();
    expect(storedRoute(f, link)).toBe(first);
  });

  it('undo keeps a drawn element that another tab uses by now, takes back its box in this diagram, and says so', () => {
    const notices: string[] = [];
    const s: ReturnType<typeof scene> = scene({
      onNotice: (message) => void notices.push(message),
      nameOfHeld: (held) => labelOf(s.f.store, held),
    });
    const { f, c } = s;
    const { view } = secondDiagram(s, '120,27 300,27');
    const iri = f.createOnCanvas(COMPONENT, 'Order', { x: 800, y: 100 });
    const box = f.views.getNode(f.viewIri, iri)!.nodeIri;
    // The other tab gives the element another name, and draws a relationship from it on the second diagram.
    f.elements.updateProperty(iri, `${NAMESPACES.skos}prefLabel`, DataFactory.literal('Billing', 'en') as never);
    place(f, iri, '600,0', view);
    const { iri: serving } = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: iri, targetIri: c, modelIri: f.modelIri });
    f.views.addRelationshipToView(view, serving, route('600,27 120,327'));
    f.canvas.syncFromStore();
    const found = statements(f);

    f.commandStack.undo();
    // The second diagram shows the element and a relationship starts at it, so it stays (key design decision 160).
    // Only what the step made in this diagram goes: the box, and the statement that the element is in this diagram.
    const ofThisDiagram = (statement: string) => statement.startsWith(`${box} `) || statement === `${iri} ${NAMESPACES.arch}inView ${f.viewIri}`;
    expect(statements(f)).toEqual(found.filter((statement) => !ofThisDiagram(statement)));
    expect(f.canvas.getElement(iri)).toBeUndefined();
    expect(notices).toEqual(['“Billing” was kept, because something else uses it by now.']);

    f.commandStack.redo();
    expect(statements(f)).toEqual(found);
    expect(f.canvas.getElement(iri)?.label).toBe('Billing');
    expect(notices).toHaveLength(1);
  });

  it('undo keeps the box of a drawn element at which a line of another tab starts, and the canvas goes on showing both', () => {
    const notices: string[] = [];
    const s: ReturnType<typeof scene> = scene({
      onNotice: (message) => void notices.push(message),
      nameOfHeld: (held) => labelOf(s.f.store, held),
    });
    const { f, c } = s;
    const iri = f.createOnCanvas(COMPONENT, 'Order', { x: 800, y: 100 });
    // The other tab draws a relationship from the new element to C, in this diagram.
    const { iri: serving } = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: iri, targetIri: c, modelIri: f.modelIri });
    const link = f.views.addRelationshipToView(f.viewIri, serving)!;
    f.canvas.syncFromStore();
    const found = statements(f);
    const shapes = () => all(f).filter((e) => !e.waypoints && e.businessObject?.iri === iri);

    f.commandStack.undo();
    // diagram-js takes the shape off when it undoes the step that drew it. The model keeps the box, because the line
    // starts at it (key design decision 160), so the canvas draws the box again.
    expect(statements(f)).toEqual(found);
    expect(shapes()).toHaveLength(1);
    expect(lineOf(f, link)).toBeDefined();
    expect(notices).toEqual(['“Order” was kept, because something else uses it by now.']);

    f.commandStack.redo();
    expect(statements(f)).toEqual(found);
    expect(shapes()).toHaveLength(1);
    // The canvas still takes edits of the shape.
    const { x, y } = f.views.getNode(f.viewIri, iri)!.bounds;
    f.service<{ moveElements(e: unknown[], d: unknown): void }>('modeling').moveElements(shapes(), { x: 10, y: 20 });
    expect(f.views.getNode(f.viewIri, iri)!.bounds).toMatchObject({ x: x + 10, y: y + 20 });
    f.commandStack.undo();
    expect(statements(f)).toEqual(found);
  });

  it('undo takes a drawn element away with the name and the look that another tab has given it since, and redo brings them back', () => {
    const { f } = scene();
    const before = statements(f);
    const iri = f.createOnCanvas(COMPONENT, 'Order', { x: 800, y: 100 });
    // Both belong to the element and its box, so they are no reason to keep it.
    f.elements.updateProperty(iri, `${NAMESPACES.skos}prefLabel`, DataFactory.literal('Billing', 'en') as never);
    f.views.setAppearance(f.viewIri, iri, { fillColor: '#ff0000' });
    f.canvas.syncFromStore();
    const found = statements(f);
    f.commandStack.undo();
    expect(statements(f)).toEqual(before);
    f.commandStack.redo();
    expect(statements(f)).toEqual(found);
    expect(f.canvas.getElement(iri)?.label).toBe('Billing');
  });

  it('redo brings a drawn relationship back once, with the end and the route that it got since', () => {
    const { f, a, c, relationship, link } = scene();
    f.relationships.reconnectRelationship(relationship, a, c);
    f.views.refreshLinksOf(relationship);
    f.views.updateLinkWaypoints(f.viewIri, link, route('187,155 433,400'));
    f.canvas.syncFromStore();
    const found = statements(f);
    f.commandStack.undo();
    expect(f.store.getQuads(nn(relationship))).toEqual([]);
    expect(lineOf(f, link)).toBeUndefined();
    f.commandStack.redo();
    expect(statements(f)).toEqual(found);
    expect(drawn(f, link)).toEqual(['100,100', '400,400', '187,155 433,400']);
    expect([...f.canvas.getRelationships().values()]).toEqual([expect.objectContaining({ relationshipIri: relationship, sourceIri: a, targetIri: c })]);
  });

  it.each(['element', 'relationship'] as const)('undo and redo of a drawn %s do not bring it back when another tab has deleted it since', (what) => {
    const { f, relationship } = scene();
    if (what === 'element') f.elements.deleteElement(f.createOnCanvas(COMPONENT, 'Order', { x: 800, y: 100 }));
    else f.relationships.deleteRelationship(relationship);
    f.canvas.syncFromStore();
    const found = statements(f);
    f.commandStack.undo();
    expect(statements(f)).toEqual(found);
    f.commandStack.redo();
    expect(statements(f)).toEqual(found);
    expectDrawnAsStored(f);
  });

  it('undo and redo of a new type keep the type that another tab has chosen since, in the model and on the line', () => {
    const { f, relationship, link } = scene();
    f.canvas.retypeRelationship(relationship, `${AM4}Flow`);
    f.relationships.retypeRelationship(relationship, `${AM4}Triggering`);
    f.canvas.syncFromStore();
    const found = statements(f);
    for (const undoOrRedo of ['undo', 'redo'] as const) {
      f.commandStack[undoOrRedo]();
      expect(statements(f)).toEqual(found);
      expect(lineOf(f, link).businessObject).toMatchObject({ iri: relationship, typeIri: `${AM4}Triggering` });
      expect([...f.canvas.getRelationships().values()].map(({ typeIri }) => typeIri)).toEqual([`${AM4}Triggering`]);
    }
  });

  /** A relationship drawn in the open diagram, with a check that the model, its line and the canvas's list have its type. */
  const typed = () => {
    const { f, c, relationship, link } = scene();
    const expectType = (typeIri: string) => {
      expect(f.relationships.getRelationship(relationship)?.classIri).toBe(typeIri);
      expect(lineOf(f, link).businessObject).toMatchObject({ iri: relationship, typeIri });
      expect([...f.canvas.getRelationships().values()]).toEqual([expect.objectContaining({ relationshipIri: relationship, typeIri })]);
    };
    return { f, c, relationship, expectType, first: f.relationships.getRelationship(relationship)!.classIri, flow: `${AM4}Flow` };
  };

  it('a relationship has its new type again after both the drawing and the change of type are undone and redone, when another tab has changed something since', () => {
    const { f, c, relationship, expectType, first, flow } = typed();
    f.canvas.retypeRelationship(relationship, flow);
    f.elements.updateProperty(c, `${NAMESPACES.skos}prefLabel`, DataFactory.literal('Billing', 'en') as never);
    f.canvas.syncFromStore();
    f.commandStack.undo();
    expectType(first);
    f.commandStack.undo();
    f.commandStack.redo();
    expectType(first);
    f.commandStack.redo();
    expectType(flow);
  });

  it('a relationship can get another type after redo has drawn it again', () => {
    const { f, relationship, expectType, first, flow } = typed();
    f.commandStack.undo();
    expect(f.canvas.getRelationships().size).toBe(0);
    f.commandStack.redo();
    expectType(first);
    f.canvas.retypeRelationship(relationship, flow);
    expectType(flow);
    f.commandStack.undo();
    expectType(first);
    f.commandStack.redo();
    expectType(flow);
  });

  it('undo of a picture leaves nothing of it in the model', () => {
    const { f } = scene();
    const before = statements(f);
    f.canvas.placePictures([{ uri: 'data:image/png;base64,iVBORw0KGgo=', size: { width: 100, height: 50 } } as never], { x: 700, y: 700 });
    const placed = statements(f);
    f.commandStack.undo();
    expect(statements(f)).toEqual(before);
    f.commandStack.redo();
    expect(statements(f)).toEqual(placed);
  });

  it('undo leaves the box open in which a name is being typed, and can be followed by redo', () => {
    const { f, c } = scene();
    modelingOf(f).moveElements([shapeAt(f, '400,400')], { x: 50, y: 0 });
    f.canvas.syncFromStore();
    f.service<{ select(e: unknown): void }>('selection').select(shapeAt(f, '100,100'));
    const directEditing = f.service<{ activate(e: unknown): boolean; isActive(): boolean }>('directEditing');
    expect(directEditing.activate(shapeAt(f, '100,100'))).toBe(true);
    (f.container.querySelector('.djs-direct-editing-content') as HTMLElement & { innerText: string }).innerText = 'Ap';
    f.commandStack.undo();
    expect(directEditing.isActive()).toBe(true);
    expect(f.views.getNode(f.viewIri, c)!.bounds).toMatchObject({ x: 400, y: 400 });
    expect(f.commandStack.canRedo()).toBe(true);
  });

  /** Starts to drag a new bend out of a line at one point, or the line's end, and takes the pointer to another point. */
  const drag = (f: Fixture, linkIri: string, what: 'bend' | 'end', from: string, to: string) => {
    const pointer = (at: string) => new MouseEvent('mousemove', { clientX: route(at)[0]!.x, clientY: route(at)[0]!.y });
    const dragging = f.service<{
      setOptions(options: unknown): void;
      hover(event: { element: unknown }): void;
      move(event: unknown): void;
      end(): void;
      cancel(): void;
    }>('dragging');
    dragging.setOptions({ manual: true, threshold: 0 });
    f.service<{ start(event: unknown, line: unknown, index: number, insert: boolean): void }>('bendpointMove').start(pointer(from), lineOf(f, linkIri), 1, what === 'bend');
    dragging.move(pointer(to));
    return dragging;
  };

  it.each([
    ['with a stored route', '310,128', '310,200'],
    ['with no stored route', '310,628', '310,700'],
  ])('a bend that is dragged out of a line %s stays while another person changes something else in the diagram', (_, from, to) => {
    const s = scene();
    const { f } = s;
    const second = drawAgain(s);
    const line = from === '310,128' ? s.link : second;
    f.canvas.syncFromStore();
    const dragging = drag(f, line, 'bend', from, to);
    const preview = text(lineOf(f, line).waypoints!);
    expect(preview.split(' ')).toHaveLength(3);

    f.views.updateNodeBounds(f.viewIri, nodeAt(f, '400,400'), { x: 400, y: 450, width: 120, height: 55 });
    f.canvas.syncFromStore();
    expect(text(lineOf(f, line).waypoints!)).toBe(preview);
    dragging.cancel();
    expect(lineOf(f, line).waypoints).toHaveLength(2);
  });

  describe('a line has the route that another person gave it while it was dragged', () => {
    const newer = '220,128 310,50 400,128';
    /** Starts a drag in a diagram without any undo step, and gives the line another route from elsewhere. */
    const dragAcrossAChange = (what: 'bend' | 'end', from: string, to: string) => {
      const { f, link } = scene();
      openAgain(f);
      const dragging = drag(f, link, what, from, to);
      f.views.updateLinkWaypoints(f.viewIri, link, route(newer));
      f.canvas.syncFromStore();
      const expectNewer = () => expect([storedRoute(f, link), text(lineOf(f, link).waypoints!)]).toEqual([newer, newer]);
      return { f, link, dragging, expectNewer };
    };

    it('once the drag is given up', () => {
      const { dragging, expectNewer } = dragAcrossAChange('bend', '310,128', '310,300');
      dragging.cancel();
      expectNewer();
    });

    it('once the bend is dropped and that is undone', () => {
      const { f, link, dragging, expectNewer } = dragAcrossAChange('bend', '310,128', '310,300');
      dragging.end();
      expect(storedRoute(f, link)).toContain('310,300');
      f.commandStack.undo();
      expectNewer();
    });

    it('once its end is dropped where it cannot go', () => {
      const { f, dragging, expectNewer } = dragAcrossAChange('end', '400,128', '160,128');
      dragging.hover({ element: shapeAt(f, '100,100') });
      dragging.end();
      expect(f.commandStack.canUndo()).toBe(false);
      expectNewer();
    });
  });
});

describe('a drag that holds what somebody else in the room deletes (key design decision 159)', () => {
  type Scene = ReturnType<typeof scene>;
  type Dragging = {
    setOptions(options: unknown): void;
    context(): { prefix: string; active?: boolean } | null | undefined;
    hover(event: { element: unknown; gfx: unknown }): void;
    move(event: unknown): void;
    end(): void;
    cancel(): void;
  };
  /** Returns the diagram's dragging, set so that a test moves the pointer itself and every move counts as a drag. */
  const draggingOf = (f: Fixture) => {
    const dragging = f.service<Dragging>('dragging');
    dragging.setOptions({ manual: true, threshold: 0 });
    return dragging;
  };
  /** Returns a pointer event at a point of the diagram, as diagram-js passes one on. */
  const pointer = (f: Fixture, x: number, y: number, type = 'mousemove') =>
    f.service<{ createEvent(data: Record<string, unknown>): unknown }>('eventBus').createEvent({
      type,
      target: f.container,
      clientX: x,
      clientY: y,
      offsetX: x,
      offsetY: y,
      button: 0,
    });
  /** Takes the pointer of a drag over a shape. */
  const over = (f: Fixture, dragging: Dragging, shape: Drawn) =>
    dragging.hover({ element: shape, gfx: f.service<{ getGraphics(e: unknown): unknown }>('elementRegistry').getGraphics(shape) });
  /** Starts to move the box at a position, and takes the pointer to a point. */
  const move = (f: Fixture, from: string, to: [number, number]) => {
    const dragging = draggingOf(f);
    const shape = shapeAt(f, from);
    f.service<{ start(event: unknown, shape: unknown, activate: boolean): void }>('move').start(pointer(f, shape.x + 60, shape.y + 27, 'mousedown'), shape, true);
    dragging.move(pointer(f, ...to));
    return dragging;
  };
  /** Starts to draw a line from the box at a position, and takes the pointer to a point. */
  const draw = (f: Fixture, from: string, to: [number, number]) => {
    const dragging = draggingOf(f);
    const shape = shapeAt(f, from);
    f.service<{ start(event: unknown, shape: unknown, activate: boolean): void }>('connect').start(pointer(f, shape.x + 60, shape.y + 27, 'mousedown'), shape, true);
    dragging.move(pointer(f, ...to));
    return dragging;
  };
  /** Starts to bend the scene's line, or to move its end, as the tests of a line's route do. */
  const bend = (f: Fixture, link: string, insert: boolean, to: [number, number]) => {
    const dragging = draggingOf(f);
    f.service<{ start(event: unknown, line: unknown, index: number, insert: boolean): void }>('bendpointMove').start(
      pointer(f, insert ? 310 : 400, 128, 'mousedown'),
      lineOf(f, link),
      1,
      insert,
    );
    dragging.move(pointer(f, ...to));
    return dragging;
  };

  /**
   * Each kind of drag, with what somebody else deletes during it and what the canvas says that the drag held. A, B and
   * C are the scene's elements, and D is an element that the diagram does not show.
   */
  const cases: Array<[string, (s: Scene, d: string) => void, (s: Scene, d: string) => void, (s: Scene, d: string) => { held: string[]; over: string[] }]> = [
    ['a move of a box', ({ f }) => move(f, '100,100', [300, 300]), ({ f, a }) => f.elements.deleteElement(a), ({ a }) => ({ held: [a], over: [] })],
    [
      'a move of several boxes, one of which is deleted',
      ({ f }) => {
        f.service<{ select(shapes: unknown[]): void }>('selection').select([shapeAt(f, '100,100'), shapeAt(f, '400,400')]);
        move(f, '100,100', [300, 300]);
      },
      ({ f, c }) => f.elements.deleteElement(c),
      ({ c }) => ({ held: [c], over: [] }),
    ],
    [
      'a move of a box that is taken off the diagram',
      ({ f }) => move(f, '100,100', [300, 300]),
      ({ f, a }) => f.views.removeElementFromView(f.viewIri, a),
      ({ a }) => ({ held: [a], over: [] }),
    ],
    [
      'a move of a box onto a box that is deleted',
      ({ f }) => {
        const dragging = move(f, '100,100', [420, 420]);
        over(f, dragging, shapeAt(f, '400,400'));
        dragging.move(pointer(f, 430, 420));
      },
      ({ f, c }) => f.elements.deleteElement(c),
      ({ c }) => ({ held: [], over: [c] }),
    ],
    [
      'a resize of a box',
      ({ f }) => {
        const dragging = draggingOf(f);
        f.service<{ activate(event: unknown, shape: unknown, direction: string): void }>('resize').activate(pointer(f, 220, 155, 'mousedown'), shapeAt(f, '100,100'), 'se');
        dragging.move(pointer(f, 260, 200));
      },
      ({ f, a }) => f.elements.deleteElement(a),
      ({ a }) => ({ held: [a], over: [] }),
    ],
    [
      'a new bend of a line',
      ({ f, link }) => bend(f, link, true, [310, 300]),
      ({ f, relationship }) => f.relationships.deleteRelationship(relationship),
      ({ relationship }) => ({ held: [relationship], over: [] }),
    ],
    [
      'a move of a line’s end',
      ({ f, link }) => bend(f, link, false, [400, 300]),
      ({ f, relationship }) => f.relationships.deleteRelationship(relationship),
      ({ relationship }) => ({ held: [relationship], over: [] }),
    ],
    [
      'a line that is being drawn from a box',
      ({ f }) => draw(f, '100,100', [300, 300]),
      ({ f, a }) => f.elements.deleteElement(a),
      ({ a }) => ({ held: [a], over: [] }),
    ],
    [
      'a line that is being drawn to a box',
      ({ f }) => {
        const dragging = draw(f, '100,100', [420, 420]);
        over(f, dragging, shapeAt(f, '400,400'));
        dragging.move(pointer(f, 430, 420));
      },
      ({ f, c }) => f.elements.deleteElement(c),
      ({ c }) => ({ held: [], over: [c] }),
    ],
    [
      'an element that is being placed from the model tree',
      ({ f }, d) => {
        const dragging = draggingOf(f);
        f.canvas.startPlaceExisting(d, pointer(f, 5, 5, 'mousedown'), { askToDraw: true });
        dragging.move(pointer(f, 300, 300));
      },
      ({ f }, d) => f.elements.deleteElement(d),
      (_s, d) => ({ held: [d], over: [] }),
    ],
  ];

  it.each(cases)('ends %s, as Esc does, says what the drag held, and leaves the canvas ready for the next edit', (_, start, remove, expected) => {
    const s = scene();
    const { f, c } = s;
    const d = f.elements.createElement(COMPONENT, f.modelIri, { label: 'D' }).value;
    const dragging = f.service<Dragging>('dragging');
    start(s, d);
    expect(dragging.context()?.active).toBe(true);

    remove(s, d);
    const after = statements(f);
    const lost = f.canvas.endDragOfGone();

    expect(lost).toEqual(expected(s, d));
    expect(dragging.context()).toBeFalsy();
    // The end of the drag writes nothing: what it would have done is given up.
    expect(statements(f)).toEqual(after);
    f.canvas.syncFromStore();
    const drawnNow = all(f)
      .map((e) => e.businessObject?.iri)
      .filter(Boolean);
    for (const iri of [...lost!.held, ...lost!.over]) expect(drawnNow).not.toContain(iri);
    // The canvas is out of the drag, so it takes an edit. C's box is there unless C is what was deleted.
    const still = f.views.getNode(f.viewIri, c);
    if (still) {
      f.service<{ moveElements(shapes: unknown[], delta: unknown): void }>('modeling').moveElements([shapeAt(f, '400,400')], { x: 10, y: 0 });
      expect(f.views.getNode(f.viewIri, c)!.bounds.x).toBe(410);
    }
  });

  it('is ended when the canvas is drawn from the store, whoever asks for that', () => {
    const { f, a } = scene();
    const dragging = move(f, '100,100', [300, 300]);

    f.elements.deleteElement(a);
    f.canvas.syncFromStore();

    expect(dragging.context()).toBeFalsy();
    expect(all(f).some((e) => e.businessObject?.iri === a)).toBe(false);
  });

  it('is ended with the name of the diagram when the diagram is deleted', () => {
    const { f, a } = scene();
    const dragging = move(f, '100,100', [300, 300]);

    f.views.deleteView(f.viewIri);
    const lost = f.canvas.endDragOfGone();

    expect(lost).toEqual({ view: f.viewIri, held: [a], over: [] });
    expect(dragging.context()).toBeFalsy();
  });

  it('goes on when what was deleted is something else', () => {
    const { f, c } = scene();
    const dragging = move(f, '100,100', [300, 300]);

    f.elements.deleteElement(c);
    expect(f.canvas.endDragOfGone()).toBeUndefined();
    f.canvas.syncFromStore();

    expect(dragging.context()?.prefix).toBe('shape.move');
    dragging.cancel();
  });

  it('is ended without anything to tell when the pointer was pressed and has not moved', () => {
    const { f, a } = scene();
    const dragging = draggingOf(f);
    const shape = shapeAt(f, '100,100');
    f.service<{ start(event: unknown, shape: unknown): void }>('move').start(pointer(f, 160, 127, 'mousedown'), shape);
    expect(dragging.context()?.active).toBeFalsy();

    f.elements.deleteElement(a);

    expect(f.canvas.endDragOfGone()).toBeUndefined();
    expect(dragging.context()).toBeFalsy();
  });

  it('is nothing to end when nobody drags', () => {
    const { f, a } = scene();
    f.elements.deleteElement(a);
    expect(f.canvas.endDragOfGone()).toBeUndefined();
  });
});

// The canvas writes a gesture as several changes of the store: a reconnection as six. The room client sends everything
// that the store changes in one run of the program as one change, so that the others in a room get a gesture whole, and a
// client that settles two changes made at the same moment compares whole gestures (key design decision 159). That holds
// for a gesture only while the canvas makes all of it in one run.
describe('a gesture on the canvas, as a room gets it', () => {
  type Scene = ReturnType<typeof scene>;
  const modeling = (f: Fixture) =>
    f.service<{
      moveElements(shapes: unknown[], delta: unknown): void;
      removeElements(shapes: unknown[]): void;
      connect(source: unknown, target: unknown): Drawn;
      resizeShape(shape: unknown, bounds: unknown): void;
      updateWaypoints(line: unknown, points: unknown): void;
    }>('modeling');
  const gestures: Array<[string, (s: Scene) => void]> = [
    ['an element deleted from the model', ({ f, a }) => void f.canvas.deleteFromModel(a)],
    ['a relationship deleted from the model', ({ f, relationship }) => void f.canvas.deleteFromModel(relationship)],
    ['a line reconnected to another element', ({ f, link }) => moveEnd(f, link, 'reconnectEnd', shapeAt(f, '400,400'))],
    ['a relationship drawn', ({ f }) => void modeling(f).connect(shapeAt(f, '100,100'), shapeAt(f, '400,400'))],
    ['a box moved with its line', ({ f }) => modeling(f).moveElements([shapeAt(f, '100,100')], { x: 0, y: 80 })],
    ['a box resized', ({ f }) => modeling(f).resizeShape(shapeAt(f, '100,100'), { x: 100, y: 100, width: 200, height: 90 })],
    ['a line bent', ({ f, link }) => modeling(f).updateWaypoints(lineOf(f, link), route('220,127 310,300 400,127'))],
    ['a box taken off the diagram with its line', ({ f }) => modeling(f).removeElements([shapeAt(f, '100,100')])],
    ['a new element', ({ f }) => void f.createOnCanvas(COMPONENT, 'New', { x: 700, y: 100 })],
  ];

  it.each(gestures)('%s is one change of the room, and so is its undo and its redo', async (_name, gesture) => {
    const s = scene();
    const doc = new Y.Doc();
    const binding = new RdfYjsBinding(s.f.store, doc, { settle: true, gatherChanges: true });
    binding.start(INTENTS.create);
    let sent = 0;
    doc.on('update', () => sent++);
    /** Waits until the program has handled everything that the last step started, and returns the changes sent so far. */
    const sentAfterwards = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      return sent;
    };
    try {
      gesture(s);
      // Nothing is sent before the run has ended.
      expect(sent).toBe(0);
      expect(await sentAfterwards()).toBe(1);
      expect(binding.changesInFlight).toBe(1);

      s.f.commandStack.undo();
      expect(await sentAfterwards()).toBe(2);
      s.f.commandStack.redo();
      expect(await sentAfterwards()).toBe(3);
      expect(binding.changesInFlight).toBe(3);
    } finally {
      binding.stop();
      doc.destroy();
    }
  });
});

describe('nesting', () => {
  const NODE = `${AM4}Node`;
  const SOFTWARE = `${AM4}SystemSoftware`;
  type Shape = { id: string; x: number; y: number; width: number; height: number; parent?: { id: string } };

  /** Draw an element from the store, at the given bounds. */
  const place = (f: ReturnType<typeof mount>, typeIri: string, label: string, bounds: { x: number; y: number; width: number; height: number }) => {
    const iri = f.elements.createElement(typeIri, f.modelIri, { label }).value;
    f.views.addElementToView(f.viewIri, iri, bounds);
    return iri;
  };
  const shapeOf = (f: ReturnType<typeof mount>, iri: string) => f.service<{ get(id: string): Shape }>('elementRegistry').get(iri);
  const contains = (outer: Shape, inner: Shape) =>
    inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

  it('an element created inside another is drawn and stored inside it; the container grows to hold it; undo takes both back', () => {
    const f = mount();
    const server = f.createOnCanvas(NODE, 'Server', { x: 300, y: 200 });
    const before = f.views.getNode(f.viewIri, server)!.bounds;
    const factory = f.service<{ createShape(a: Record<string, unknown>): Shape }>('elementFactory');
    const shape = factory.createShape({ width: 120, height: 55, businessObject: { iri: '', typeIri: SOFTWARE, label: 'Linux', kind: 'element' } });
    f.service<{ createShape(s: unknown, p: unknown, parent: unknown): unknown }>('modeling').createShape(shape, { x: 300, y: 205 }, shapeOf(f, server));
    const linux = shape.id;

    expect(f.views.getNode(f.viewIri, linux)?.parentElementIri).toBe(server);
    expect(shapeOf(f, linux).parent?.id).toBe(server);
    expect(contains(shapeOf(f, server), shapeOf(f, linux))).toBe(true);
    expect(f.views.getNode(f.viewIri, server)!.bounds).toEqual(f.canvas.getElement(server)?.bounds);

    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, linux)).toBeUndefined();
    expect(f.views.getNode(f.viewIri, server)!.bounds).toEqual(before);
  });

  it('moving an element into another nests it, the container carries it, and moving it out un-nests it', () => {
    const f = mount();
    const server = place(f, NODE, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, SOFTWARE, 'Linux', { x: 600, y: 100, width: 120, height: 55 });
    f.canvas.showView(f.viewIri);
    const modeling = f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void }>('modeling');

    modeling.moveElements([shapeOf(f, linux)], { x: -450, y: 60 }, shapeOf(f, server));
    expect(f.views.getNode(f.viewIri, linux)?.parentElementIri).toBe(server);

    modeling.moveElements([shapeOf(f, server)], { x: 40, y: 0 });
    expect(f.views.getNode(f.viewIri, linux)!.bounds.x).toBe(190);

    const root = f.service<{ getRootElement(): unknown }>('canvas').getRootElement();
    modeling.moveElements([shapeOf(f, linux)], { x: 500, y: 0 }, root);
    expect(f.views.getNode(f.viewIri, linux)?.parentElementIri).toBeUndefined();

    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, linux)?.parentElementIri).toBe(server);
  });

  it('a drop into an element offers what the nesting may stand for; the one picked is created, not drawn, undoably', async () => {
    const f = mount();
    const server = place(f, NODE, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, SOFTWARE, 'Linux', { x: 600, y: 100, width: 120, height: 55 });
    f.canvas.showView(f.viewIri);
    f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void }>('modeling').moveElements(
      [shapeOf(f, linux)],
      { x: -450, y: 60 },
      shapeOf(f, server),
    );
    await Promise.resolve();

    const entries = f.canvas.nestMenuProvider.getPopupMenuEntries(undefined) as Record<string, { label: string; description: string; action(): void }>;
    const labels = Object.values(entries).map((e) => e.label);
    expect(labels).toContain('Composition');
    expect(labels).not.toContain('Serving');
    expect(labels.at(-1)).toBe('None');
    const composition = Object.values(entries).find((e) => e.label === 'Composition')!;
    expect(composition.description).toBe('Server → Linux');

    composition.action();
    const related = f.relationships.getRelationshipsOf!(linux);
    expect(related.map((r) => [r.classIri, r.sourceIri, r.targetIri])).toEqual([[`${AM4}Composition`, server, linux]]);
    expect(f.views.getLinks(f.viewIri)).toHaveLength(0);

    f.commandStack.undo();
    expect(f.relationships.getRelationshipsOf!(linux)).toHaveLength(0);
  });

  it('a drop into an element that no loaded language relates to it offers the core’s two: Has Part, the inner a part, and Refines (VC-DD-5)', async () => {
    const f = mount();
    const server = place(f, NODE, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const thing = place(f, 'https://example.org/lang#Thing', 'Thing', { x: 600, y: 100, width: 120, height: 55 });
    f.canvas.showView(f.viewIri);
    f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void }>('modeling').moveElements(
      [shapeOf(f, thing)],
      { x: -450, y: 60 },
      shapeOf(f, server),
    );
    await Promise.resolve();

    const entries = f.canvas.nestMenuProvider.getPopupMenuEntries(undefined) as Record<string, { label: string; description: string; action(): void }>;
    expect(Object.values(entries).map((e) => e.label)).toEqual(['Has Part', 'Refines', 'None']);
    expect(Object.values(entries).slice(0, 2).map((e) => e.description)).toEqual(['Server → Thing', 'Thing → Server']);
    entries['la-nest-0']!.action();
    expect(f.relationships.getRelationshipsOf!(thing).map((r) => [r.classIri, r.sourceIri, r.targetIri])).toEqual([
      [NAMESPACES.arch + 'HasPart', server, thing],
    ]);
    expect(f.views.getLinks(f.viewIri)).toHaveLength(0);
  });

  it('draws nodes inside their containers from the store, and follows when the store moves one out', () => {
    const f = mount();
    const server = place(f, NODE, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, SOFTWARE, 'Linux', { x: 150, y: 160, width: 120, height: 55 });
    f.views.setNodeParent(f.viewIri, linux, server);
    f.canvas.showView(f.viewIri);
    expect(shapeOf(f, linux).parent?.id).toBe(server);

    f.views.setNodeParent(f.viewIri, linux, undefined);
    f.canvas.syncFromStore();
    expect(shapeOf(f, linux).parent?.id).not.toBe(server);

    // Removing a container from the view leaves what was inside it drawn.
    f.views.setNodeParent(f.viewIri, linux, server);
    f.canvas.syncFromStore();
    f.views.removeElementFromView(f.viewIri, server);
    f.canvas.syncFromStore();
    expect(shapeOf(f, linux)).toBeDefined();
    expect(f.views.getNode(f.viewIri, linux)?.parentElementIri).toBeUndefined();
  });

  it('a junction holds nothing', () => {
    const f = mount();
    const junction = place(f, `${AM4}AndJunction`, 'J', { x: 100, y: 100, width: 15, height: 15 });
    const linux = place(f, SOFTWARE, 'Linux', { x: 300, y: 100, width: 120, height: 55 });
    f.canvas.showView(f.viewIri);
    const rules = f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
    expect(rules.allowed('elements.move', { shapes: [shapeOf(f, linux)], target: shapeOf(f, junction) })).toBe(false);
  });
});

describe('a relationship drawn onto a relationship', () => {
  type Point = { x: number; y: number };
  type Drawn = { waypoints: Point[]; target?: unknown; businessObject: { iri: string } };

  /** Distance from `p` to the polyline through `points`. */
  function offLine(p: Point, points: readonly Point[]): number {
    let best = Infinity;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
    }
    return best;
  }

  /** Web → API (Serving) drawn in the view; Clerk placed below it, not yet connected. */
  function scene() {
    const f = mount();
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const clerk = f.elements.createElement(ACTOR, f.modelIri, { label: 'Clerk' }).value;
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: web, targetIri: api }).iri;
    f.views.addElementToView(f.viewIri, web, { x: 0, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, api, { x: 400, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, clerk, { x: 200, y: 300, width: 120, height: 55 });
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.showView(f.viewIri);
    const registry = f.service<{ get(id: string): Drawn | undefined }>('elementRegistry');
    const association = palette.relationshipTypes.find((r) => r.iri === `${AM4}Association`);
    if (!association) throw new Error('the bundled metamodel has no Association');
    // As the connect tool's drop on a line does: the end snapped onto the line.
    const drawn = f.service<{ connect(s: unknown, t: unknown, attrs: unknown, hints: unknown): Drawn }>('modeling').connect(
      registry.get(clerk),
      registry.get(serving),
      { typeIri: association.iri, unqualifiedPredicateIri: association.unqualifiedPredicateIri },
      { connectionStart: { x: 260, y: 327 }, connectionEnd: { x: 200, y: 27 } },
    );
    return { f, web, api, clerk, serving, registry, carried: drawn.businessObject.iri };
  }

  it('is a relationship in the model whose target is the relationship, and a link in the view ending on its link', () => {
    const { f, serving, carried } = scene();
    expect(f.store.getQuads(nn(carried), nn(NAMESPACES.arch + 'target')).map((q) => q.object.value)).toEqual([serving]);
    const links = f.views.getLinks(f.viewIri);
    const servingLink = links.find((l) => l.relationshipIri === serving);
    expect(links.find((l) => l.relationshipIri === carried)).toMatchObject({
      targetElementIri: serving,
      targetNodeIri: servingLink?.linkIri,
    });
  });

  it('is drawn again, docked on the line, when the view is reopened', () => {
    const { f, serving, carried, registry } = scene();
    const saved = f.views.getLinks(f.viewIri).find((l) => l.relationshipIri === carried)?.waypoints ?? [];
    expect(saved.length).toBeGreaterThanOrEqual(2);

    const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    f.canvas.showView(other);
    expect(registry.get(carried)).toBeUndefined();
    f.canvas.showView(f.viewIri);
    const line = registry.get(serving);
    const redrawn = registry.get(carried);
    expect(redrawn?.target).toBe(line);
    const end = redrawn!.waypoints[redrawn!.waypoints.length - 1];
    expect(offLine(end, line!.waypoints)).toBeLessThan(1);
    expect(end).toMatchObject(saved[saved.length - 1]);
  });

  it('keeps its saved end on the line when the line moves', () => {
    const { f, api, serving, carried, registry } = scene();
    f.service<{ moveElements(e: unknown[], d: Point): void }>('modeling').moveElements([registry.get(api)], { x: 0, y: 200 });
    const lineRoute = f.views.getLinks(f.viewIri).find((l) => l.relationshipIri === serving)?.waypoints ?? [];
    const route = f.views.getLinks(f.viewIri).find((l) => l.relationshipIri === carried)?.waypoints ?? [];
    expect(offLine(route[route.length - 1], lineRoute)).toBeLessThan(1);
  });

  it('goes from the view with the relationship it ends on', () => {
    const { f, serving, registry } = scene();
    f.service<{ removeElements(e: unknown[]): void }>('modeling').removeElements([registry.get(serving)]);
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    f.commandStack.undo();
    expect(f.views.getLinks(f.viewIri)).toHaveLength(2);
  });

  it('is drawn with the element it starts at when that element is placed in the view', () => {
    const { f, clerk, serving, carried, registry } = scene();
    f.service<{ removeElements(e: unknown[]): void }>('modeling').removeElements([registry.get(clerk)]);
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([serving]);
    expect(f.canvas.placeExisting(clerk, { x: 260, y: 327 })).toBe(true);
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([serving, carried]);
  });
});

describe('a relationship’s multiplicity on its line', () => {
  it('is drawn by each end from the model, under ArchiMate’s properties or the core’s, and follows a change made elsewhere', () => {
    // As la-gram describes a concept: its multiplicity read through the loaded languages' subproperties (kernel KD-18).
    const closure = typeClosure(base);
    const f = mount({ describeElement: (iri) => describeCanvasConcept(base, iri, closure) });
    const claim = f.elements.createElement(`${AM4}BusinessObject`, f.modelIri, { label: 'Claim' }).value;
    const policy = f.elements.createElement(`${AM4}BusinessObject`, f.modelIri, { label: 'Policy' }).value;
    const association = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Association`, sourceIri: claim, targetIri: policy }).iri;
    const value = (property: string, text: string) => DataFactory.quad(nn(association), nn(property), DataFactory.literal(text));
    f.store.addQuads([value(`${AM4}sourceMultiplicity`, '*') as never, value(`${AM4}targetMultiplicity`, '1') as never]);
    f.views.addElementToView(f.viewIri, claim, { x: 0, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, policy, { x: 400, y: 0, width: 120, height: 55 });
    f.views.addRelationshipToView(f.viewIri, association);
    f.canvas.showView(f.viewIri);
    const drawn = () =>
      [...(f.container.querySelector(`[data-element-id="${association}"]`)?.querySelectorAll('.la-connection-multiplicity') ?? [])].map(
        (t) => `${t.getAttribute('data-end')} ${t.textContent}`,
      );

    // Drawn with names hidden: it is what the relationship says, as its ends are.
    expect(f.canvas.relationshipNamesShown()).toBe(false);
    expect(drawn()).toEqual(['source *', 'target 1']);
    expect(f.canvas.toSvg()).toContain('la-connection-multiplicity');

    // Changed elsewhere — the property panel, a collaborator — under the core's own property this time.
    f.store.removeQuads([value(`${AM4}targetMultiplicity`, '1') as never]);
    f.store.addQuads([value(`${NAMESPACES.arch}targetMultiplicity`, '0..1') as never]);
    f.canvas.syncFromStore();
    expect(drawn()).toEqual(['source *', 'target 0..1']);

    // Taken away: gone from the line.
    f.store.removeQuads([value(`${AM4}sourceMultiplicity`, '*') as never, value(`${NAMESPACES.arch}targetMultiplicity`, '0..1') as never]);
    f.canvas.syncFromStore();
    expect(drawn()).toEqual([]);
  });
});

describe('a relationship’s name on its line', () => {
  const PREF_LABEL = NAMESPACES.skos + 'prefLabel';

  it('is drawn when names are shown, follows a rename made elsewhere, and is renamed and removed on the line, undoably', () => {
    const f = mount();
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: api, targetIri: web }).iri;
    const name = (value: string) => DataFactory.quad(nn(serving), nn(PREF_LABEL), DataFactory.literal(value, 'en'));
    f.store.addQuads([name('Serves pages') as never]);
    f.views.addElementToView(f.viewIri, web, { x: 0, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, api, { x: 400, y: 0, width: 120, height: 55 });
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.showView(f.viewIri);
    const drawnName = () =>
      [...(f.container.querySelector(`[data-element-id="${serving}"]`)?.querySelectorAll('.la-connection-label tspan') ?? [])]
        .map((t) => t.textContent)
        .join(' ');

    // Hidden until switched on.
    expect(f.canvas.relationshipNamesShown()).toBe(false);
    expect(drawnName()).toBe('');
    f.canvas.setRelationshipNamesShown(true);
    expect(drawnName()).toBe('Serves pages');
    // The export's crop takes the name in.
    expect(f.canvas.toSvg()).toContain('Serves pages');
    // The export is an XML document: no interaction chrome, the line's end marker defined in it (Req 14.1).
    const exported = new DOMParser().parseFromString(f.canvas.toSvg(), 'image/svg+xml');
    expect(exported.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(exported.documentElement.getAttribute('viewBox')).toMatch(/^-?\d+ -?\d+ \d+ \d+$/);
    expect(exported.querySelectorAll('.djs-hit, .djs-outline')).toHaveLength(0);
    const ends = [...exported.querySelectorAll('[marker-end], [marker-start]')].map(
      (line) => (line.getAttribute('marker-end') ?? line.getAttribute('marker-start'))!.slice(5, -1),
    );
    expect(ends.length).toBeGreaterThan(0);
    for (const id of ends) expect(exported.getElementById(id)?.localName).toBe('marker');

    // Renamed elsewhere — the property panel, the model tree's dialog, a collaborator.
    f.store.removeQuads([name('Serves pages') as never]);
    f.store.addQuads([name('Serves all pages') as never]);
    f.canvas.syncFromStore();
    expect(drawnName()).toBe('Serves all pages');

    // Renamed on the line: the box opens with the name in it.
    const connection = f.service<{ get(id: string): unknown }>('elementRegistry').get(serving);
    const directEditing = f.service<{ activate(e: unknown): boolean; complete(): void; isActive(): boolean }>('directEditing');
    const typeIn = (current: string, text: string) => {
      expect(directEditing.activate(connection)).toBe(true);
      const box = f.container.querySelector('.djs-direct-editing-content') as HTMLElement & { innerText: string };
      expect(box.innerText).toBe(current);
      box.innerText = text;
      directEditing.complete();
    };
    typeIn('Serves all pages', 'Serves the web');
    expect(modelNameOf(f.store, serving)).toBe('Serves the web');
    expect(drawnName()).toBe('Serves the web');
    f.commandStack.undo();
    expect(modelNameOf(f.store, serving)).toBe('Serves all pages');
    expect(drawnName()).toBe('Serves all pages');
    f.commandStack.redo();
    expect(drawnName()).toBe('Serves the web');

    // Emptied: the name is removed; undo brings it back.
    typeIn('Serves the web', '');
    expect(modelNameOf(f.store, serving)).toBeUndefined();
    expect(drawnName()).toBe('');
    f.commandStack.undo();
    expect(modelNameOf(f.store, serving)).toBe('Serves the web');
    expect(drawnName()).toBe('Serves the web');

    // Switched off: gone from the line, kept in the model.
    f.canvas.setRelationshipNamesShown(false);
    expect(drawnName()).toBe('');
    expect(modelNameOf(f.store, serving)).toBe('Serves the web');
  });

  it('is read from the model alone', () => {
    const f = mount();
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: api, targetIri: web }).iri;
    const elsewhere = nn('https://example.org/some-graph');
    f.store.addQuads([DataFactory.quad(nn(serving), nn(PREF_LABEL), DataFactory.literal('From another graph', 'en'), elsewhere as never) as never]);
    expect(modelNameOf(f.store, serving)).toBeUndefined();
    expect(labelOf(f.store, serving)).toBe('From another graph');
    f.store.removeQuads(f.store.getQuads(null, null, null, elsewhere));
  });
});

describe('a relationship’s name moved on its line', () => {
  const PREF_LABEL = NAMESPACES.skos + 'prefLabel';

  function scene() {
    const f = mount();
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: api, targetIri: web }).iri;
    f.store.addQuads([DataFactory.quad(nn(serving), nn(PREF_LABEL), DataFactory.literal('Serves pages', 'en')) as never]);
    f.views.addElementToView(f.viewIri, web, { x: 0, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, api, { x: 400, y: 0, width: 120, height: 55 });
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.showView(f.viewIri);
    f.canvas.setRelationshipNamesShown(true);
    const registry = f.service<{ get(id: string): any }>('elementRegistry');
    const line = () => registry.get(serving);
    const kept = () => f.views.getLinks(f.viewIri)[0].label;
    const centreOf = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const middle = () => {
      const w = line().waypoints as Array<{ x: number; y: number }>;
      return { x: (w[0].x + w[w.length - 1].x) / 2, y: (w[0].y + w[w.length - 1].y) / 2 };
    };
    const drawnX = () =>
      Number(f.container.querySelector(`[data-element-id="${serving}"] .la-connection-label text`)?.getAttribute('x'));
    /** Within a pixel: the view keeps whole pixels. */
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    const move = (offset: { x: number; y: number } | undefined) =>
      f.service<{ execute(c: string, ctx: unknown): void }>('commandStack').execute(MOVE_LINK_LABEL_COMMAND, { connection: line(), offset });
    return { f, web, api, serving, registry, line, kept, centreOf, middle, drawnX, move, near };
  }

  it('is kept in the view where it was put, as one undoable step', () => {
    const { f, kept, centreOf, middle, drawnX, move, line, near } = scene();
    expect(kept()).toBeUndefined();
    const before = drawnX();

    move({ x: 30, y: -40 });
    expect(line().businessObject.labelOffset).toEqual({ x: 30, y: -40 });
    expect(drawnX()).toBeCloseTo(before + 30);
    const centre = centreOf(kept()!);
    near(centre.x - middle().x, 30);
    near(centre.y - middle().y, -40);

    f.commandStack.undo();
    expect(kept()).toBeUndefined();
    expect(line().businessObject.labelOffset).toBeUndefined();
    expect(drawnX()).toBeCloseTo(before);
    f.commandStack.redo();
    expect(kept()).toBeDefined();
    expect(drawnX()).toBeCloseTo(before + 30);

    // Back to the middle: the label node goes; undo puts it back.
    move(undefined);
    expect(kept()).toBeUndefined();
    expect(drawnX()).toBeCloseTo(before);
    f.commandStack.undo();
    expect(kept()).toBeDefined();
  });

  it('follows its line when an end moves, in the same step, and is drawn there when the view is reopened', () => {
    const { f, api, registry, kept, centreOf, middle, move, line, near } = scene();
    move({ x: 0, y: -40 });
    f.service<{ moveElements(e: unknown[], d: unknown): void }>('modeling').moveElements([registry.get(api)], { x: 0, y: 200 });
    // Kept at the same offset from the middle of the re-laid route.
    const centre = centreOf(kept()!);
    near(centre.x - middle().x, 0);
    near(centre.y - middle().y, -40);
    // One undo takes the move and the name's new place back together.
    const movedTo = kept();
    f.commandStack.undo();
    expect(kept()).not.toEqual(movedTo);
    f.commandStack.redo();
    expect(kept()).toEqual(movedTo);

    // Reopened: the same offset, read from the view.
    f.canvas.showView(f.viewIri);
    const offset = line().businessObject.labelOffset;
    near(offset.x, 0);
    near(offset.y, -40);
  });

  it('follows a move made elsewhere — a collaborator, or an edit undone', () => {
    const { f, serving, drawnX, line, middle } = scene();
    const m = middle();
    f.views.setLinkLabel(f.viewIri, serving, { x: m.x + 50 - 45, y: m.y + 60 - 6, width: 90, height: 12 });
    f.canvas.syncFromStore();
    expect(line().businessObject.labelOffset).toEqual({ x: 50, y: 60 });
    expect(drawnX()).toBeCloseTo(m.x + 50);
    f.views.setLinkLabel(f.viewIri, serving, undefined);
    f.canvas.syncFromStore();
    expect(line().businessObject.labelOffset).toBeUndefined();
  });
});

describe('what is drawn above what', () => {
  const NODE = `${AM4}Node`;
  type El = { id: string; waypoints?: unknown; parent?: El; children?: El[]; x: number; y: number; width: number; height: number };

  /** An element placed in the open view from the store — as a collaborator's edit arrives — and drawn, as the app syncs. */
  const place = (f: ReturnType<typeof mount>, typeIri: string, label: string, bounds: { x: number; y: number; width: number; height: number }) => {
    const iri = f.elements.createElement(typeIri, f.modelIri, { label }).value;
    f.views.addElementToView(f.viewIri, iri, bounds);
    f.canvas.syncFromStore();
    return iri;
  };
  const registryOf = (f: ReturnType<typeof mount>) =>
    f.service<{ get(id: string): El; getAll(): El[]; getGraphics(e: El): SVGElement }>('elementRegistry');
  const rootOf = (f: ReturnType<typeof mount>) => f.service<{ getRootElement(): El }>('canvas').getRootElement();
  const modelingOf = (f: ReturnType<typeof mount>) =>
    f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void; connect(s: unknown, t: unknown): El }>('modeling');

  /** What is out of place: a line not the root's, or drawn before — under — a shape, nested ones included. */
  const misplaced = (f: ReturnType<typeof mount>): string[] => {
    const registry = registryOf(f);
    const root = rootOf(f);
    const all = registry.getAll().filter((e) => e !== root);
    const lines = all.filter((e) => e.waypoints);
    const shapes = all.filter((e) => !e.waypoints);
    const out: string[] = [];
    for (const line of lines) {
      if (line.parent !== root) out.push(`${line.id} is not the root's`);
      const drawn = registry.getGraphics(line);
      for (const shape of shapes) {
        if (!(registry.getGraphics(shape).compareDocumentPosition(drawn) & 4 /* FOLLOWING */)) out.push(`${line.id} under ${shape.id}`);
      }
    }
    return out;
  };

  /** Two elements and a relationship between them, drawn. */
  const linked = () => {
    const f = mount();
    const web = place(f, COMPONENT, 'Web', { x: 100, y: 100, width: 120, height: 55 });
    const api = place(f, COMPONENT, 'API', { x: 600, y: 100, width: 120, height: 55 });
    const rel = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: api, targetIri: web });
    f.views.addRelationshipToView(f.viewIri, rel.iri);
    f.canvas.showView(f.viewIri);
    return { f, web, api };
  };

  it('a shape moved over a line stays under it', () => {
    const { f } = linked();
    const box = place(f, NODE, 'Box', { x: 300, y: 300, width: 200, height: 150 });
    expect(misplaced(f)).toEqual([]);
    modelingOf(f).moveElements([registryOf(f).get(box)], { x: 0, y: -260 });
    expect(misplaced(f)).toEqual([]);
  });

  it('a shape created after a line, or added by a collaborator, is drawn under it', () => {
    const { f } = linked();
    f.createOnCanvas(NODE, 'New', { x: 400, y: 120 });
    expect(misplaced(f)).toEqual([]);
    place(f, NODE, 'Theirs', { x: 380, y: 60, width: 160, height: 120 });
    expect(misplaced(f)).toEqual([]);
  });

  it('nesting an element, or taking it out, keeps the lines above; a line from a nested element is the root’s', () => {
    // As the nesting tests above: a Node holds System Software.
    const f = mount();
    const server = place(f, NODE, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, `${AM4}SystemSoftware`, 'Linux', { x: 600, y: 100, width: 120, height: 55 });
    const app = place(f, COMPONENT, 'App', { x: 600, y: 400, width: 120, height: 55 });
    const rel = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: linux, targetIri: app });
    f.views.addRelationshipToView(f.viewIri, rel.iri);
    f.canvas.showView(f.viewIri);
    const modeling = modelingOf(f);

    modeling.moveElements([registryOf(f).get(linux)], { x: -450, y: 60 }, registryOf(f).get(server));
    expect(registryOf(f).get(linux).parent?.id).toBe(server);
    expect(misplaced(f)).toEqual([]);

    const other = place(f, COMPONENT, 'Other', { x: 700, y: 250, width: 120, height: 55 });
    modeling.connect(registryOf(f).get(linux), registryOf(f).get(other));
    expect(misplaced(f)).toEqual([]);

    // The container moved: its lines laid out again with it, after it in the drawing.
    modeling.moveElements([registryOf(f).get(server)], { x: 30, y: 0 });
    expect(misplaced(f)).toEqual([]);
    modeling.moveElements([registryOf(f).get(linux)], { x: 500, y: 0 }, rootOf(f));
    expect(registryOf(f).get(linux).parent?.id).toBe(rootOf(f).id);
    expect(misplaced(f)).toEqual([]);
    f.commandStack.undo();
    expect(misplaced(f)).toEqual([]);
  });
});

describe("a container's name", () => {
  type El = { id: string; x: number; y: number; width: number; height: number; parent?: { id: string } };
  const place = (f: ReturnType<typeof mount>, typeIri: string, label: string, bounds: { x: number; y: number; width: number; height: number }) => {
    const iri = f.elements.createElement(typeIri, f.modelIri, { label }).value;
    f.views.addElementToView(f.viewIri, iri, bounds);
    f.canvas.syncFromStore();
    return iri;
  };
  const registryOf = (f: ReturnType<typeof mount>) =>
    f.service<{ get(id: string): El; getGraphics(e: El): SVGElement }>('elementRegistry');
  /** Where the container's name is drawn, from its top: the first line's baseline. */
  const nameAt = (f: ReturnType<typeof mount>, iri: string) => {
    const text = registryOf(f).getGraphics(registryOf(f).get(iri)).querySelector('text');
    return Number(text?.getAttribute('y') ?? text?.querySelector('tspan')?.getAttribute('y'));
  };
  /** A Node, Server, holding System Software, Linux — nested by a move, as on the canvas. */
  const nested = () => {
    const f = mount();
    const server = place(f, `${AM4}Node`, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, `${AM4}SystemSoftware`, 'Linux', { x: 600, y: 100, width: 120, height: 55 });
    const middle = nameAt(f, server);
    f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void }>('modeling').moveElements(
      [registryOf(f).get(linux)],
      { x: -450, y: 100 },
      registryOf(f).get(server),
    );
    expect(registryOf(f).get(linux).parent?.id).toBe(server);
    return { f, server, linux, middle };
  };

  it('is at the top once something is inside — and still there when the view is opened again', () => {
    const { f, server, middle } = nested();
    const top = nameAt(f, server);
    expect(top).toBeLessThan(40);
    expect(middle).toBeGreaterThan(80);

    const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    f.canvas.showView(other);
    f.canvas.showView(f.viewIri);
    expect(nameAt(f, server)).toBe(top);
  });

  it('goes back to the middle when a collaborator takes out what was inside', () => {
    const { f, server, linux, middle } = nested();
    f.views.removeElementFromView(f.viewIri, linux);
    f.canvas.syncFromStore();
    expect(nameAt(f, server)).toBe(middle);
  });

  it('is never covered: what is dropped into its band makes the container grow above it', () => {
    const f = mount();
    const server = place(f, `${AM4}Node`, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, `${AM4}SystemSoftware`, 'Linux', { x: 600, y: 100, width: 120, height: 55 });
    // Dropped 32 px below the container's top: inside the 34 px band the name takes
    // (the trigger was 30 px, and the second line went under what was dropped).
    f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void }>('modeling').moveElements(
      [registryOf(f).get(linux)],
      { x: -450, y: 32 },
      registryOf(f).get(server),
    );
    const outer = registryOf(f).get(server);
    const inner = registryOf(f).get(linux);
    expect(inner.parent?.id).toBe(server);
    // Two lines of the name, and the padding round them, fit above it.
    expect(inner.y - outer.y).toBeGreaterThanOrEqual(2 * Math.round(11 * 1.2) + 2 * 4);
  });
});

describe('an element drawn as its icon (Req 2.14)', () => {
  it('a view saved as a picture takes in its name under the icon, outside the icon’s box — not where its name is over it', () => {
    const f = mount();
    const actor = f.elements.createElement(ACTOR, f.modelIri, { label: 'Clerk at the branch counter' }).value;
    const node = f.views.addElementToView(f.viewIri, actor, { x: 0, y: 0, width: 80, height: 80 });
    f.views.setAppearance(f.viewIri, node, { renderingMode: 'IconCentric' });
    f.canvas.syncFromStore();
    const crop = () => f.canvas.toSvgElement(20)!.getAttribute('viewBox')!.split(' ').map(Number);
    // Its name under the box, wider than the icon: the crop reaches past the 20 px round the icon's box, down and across.
    const [x, y, width, height] = crop();
    expect(x).toBeLessThan(-20);
    expect(x + width).toBeGreaterThan(100);
    expect(y).toBe(-20);
    expect(y + height).toBeGreaterThan(80 + 20 + 20);
    // Over the icon: the crop is the box's, with its padding.
    f.views.setAppearance(f.viewIri, node, { textPosition: 'top' });
    f.canvas.syncFromStore();
    expect(crop()).toEqual([-20, -20, 120, 120]);
  });
});

describe('what a nesting shows', () => {
  const NODE = `${AM4}Node`;
  const SOFTWARE = `${AM4}SystemSoftware`;
  type El = { id: string; parent?: { id: string } };
  type Entries = Record<string, { label: string; action(): void }>;
  const place = (f: ReturnType<typeof mount>, typeIri: string, label: string, bounds: { x: number; y: number; width: number; height: number }) => {
    const iri = f.elements.createElement(typeIri, f.modelIri, { label }).value;
    f.views.addElementToView(f.viewIri, iri, bounds);
    f.canvas.syncFromStore();
    return iri;
  };
  const registryOf = (f: ReturnType<typeof mount>) => f.service<{ get(id: string): El | undefined }>('elementRegistry');
  const rootOf = (f: ReturnType<typeof mount>) => f.service<{ getRootElement(): El }>('canvas').getRootElement();
  const move = (f: ReturnType<typeof mount>, iri: string, delta: { x: number; y: number }, into?: string) =>
    f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void }>('modeling').moveElements(
      [registryOf(f).get(iri)],
      delta,
      into ? registryOf(f).get(into) : rootOf(f),
    );
  /** What the view says of a relationship: whether it is the view's, and whether it has a line there. */
  const inView = (f: ReturnType<typeof mount>, rel: string) => ({
    theViews: f.views.viewsContaining(rel).includes(f.viewIri),
    line: f.views.getLinks(f.viewIri).some((l) => l.relationshipIri === rel),
    drawn: Boolean(registryOf(f).get(rel)),
  });
  const serverAndLinux = () => {
    const f = mount();
    const server = place(f, NODE, 'Server', { x: 100, y: 100, width: 300, height: 200 });
    const linux = place(f, SOFTWARE, 'Linux', { x: 600, y: 100, width: 120, height: 55 });
    return { f, server, linux };
  };

  it('the relationship picked for a nesting is the view’s, shown by it; taken out, it is drawn; back in, hidden — each undoable', async () => {
    const { f, server, linux } = serverAndLinux();
    move(f, linux, { x: -450, y: 60 }, server);
    await Promise.resolve();
    const entries = f.canvas.nestMenuProvider.getPopupMenuEntries(undefined) as Entries;
    Object.values(entries).find((e) => e.label === 'Composition')!.action();
    const [composition] = f.relationships.getRelationshipsOf!(linux);
    expect(inView(f, composition!.iri)).toEqual({ theViews: true, line: false, drawn: false });

    move(f, linux, { x: 500, y: 0 });
    expect(registryOf(f).get(linux)?.parent?.id).toBe(rootOf(f).id);
    expect(inView(f, composition!.iri)).toEqual({ theViews: true, line: true, drawn: true });

    f.commandStack.undo();
    expect(inView(f, composition!.iri)).toEqual({ theViews: true, line: false, drawn: false });
    f.commandStack.redo();
    expect(inView(f, composition!.iri)).toEqual({ theViews: true, line: true, drawn: true });

    move(f, linux, { x: -500, y: 0 }, server);
    expect(inView(f, composition!.iri)).toEqual({ theViews: true, line: false, drawn: false });
    f.commandStack.undo();
    expect(inView(f, composition!.iri)).toEqual({ theViews: true, line: true, drawn: true });
  });

  it('nesting hides every line between the element and its container, either way, and keeps them the view’s; taken out, they are drawn again', async () => {
    const { f, server, linux } = serverAndLinux();
    const composition = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Composition`, sourceIri: server, targetIri: linux });
    // From the child to the container: not one nesting may stand for, hidden all the same.
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: linux, targetIri: server });
    f.views.addRelationshipToView(f.viewIri, composition.iri);
    f.views.addRelationshipToView(f.viewIri, serving.iri);
    f.canvas.syncFromStore();
    expect(inView(f, composition.iri).drawn).toBe(true);
    expect(inView(f, serving.iri).drawn).toBe(true);

    move(f, linux, { x: -450, y: 60 }, server);
    await Promise.resolve();
    expect(inView(f, composition.iri)).toEqual({ theViews: true, line: false, drawn: false });
    expect(inView(f, serving.iri)).toEqual({ theViews: true, line: false, drawn: false });

    f.commandStack.undo();
    expect(inView(f, composition.iri)).toEqual({ theViews: true, line: true, drawn: true });
    expect(inView(f, serving.iri)).toEqual({ theViews: true, line: true, drawn: true });

    f.commandStack.redo();
    move(f, linux, { x: 500, y: 0 });
    expect(inView(f, composition.iri)).toEqual({ theViews: true, line: true, drawn: true });
    expect(inView(f, serving.iri)).toEqual({ theViews: true, line: true, drawn: true });
  });

  it('a relationship the model has between the two that the view does not show stays out of it, nested or not', async () => {
    const { f, server, linux } = serverAndLinux();
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: linux, targetIri: server });
    move(f, linux, { x: -450, y: 60 }, server);
    await Promise.resolve();
    expect(inView(f, serving.iri)).toEqual({ theViews: false, line: false, drawn: false });
    move(f, linux, { x: 500, y: 0 });
    expect(inView(f, serving.iri)).toEqual({ theViews: false, line: false, drawn: false });
  });

  it('nested as the model was opened, taken out: what the nesting stood for is drawn, not what it could not', () => {
    const { f, server, linux } = serverAndLinux();
    // Nested in the store, as a converted model is opened: nothing says what the nesting stands for.
    const composition = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Composition`, sourceIri: server, targetIri: linux });
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: linux, targetIri: server });
    f.views.updateNodeBounds(f.viewIri, linux, { x: 150, y: 160, width: 120, height: 55 });
    f.views.setNodeParent!(f.viewIri, linux, server);
    f.canvas.syncFromStore();
    expect(registryOf(f).get(linux)?.parent?.id).toBe(server);
    expect(inView(f, composition.iri).theViews).toBe(false);

    move(f, linux, { x: 500, y: 0 });
    // The composition is what the nesting showed; the serving, the view never did.
    expect(inView(f, composition.iri)).toEqual({ theViews: true, line: true, drawn: true });
    expect(inView(f, serving.iri)).toEqual({ theViews: false, line: false, drawn: false });
    f.commandStack.undo();
    expect(inView(f, composition.iri)).toEqual({ theViews: false, line: false, drawn: false });
  });
});

describe('drawing a relationship the model already has', () => {
  type El = { id: string };
  type Entries = Record<string, { label: string; description: string; action(): void }>;
  const SERVING = `${AM4}Serving`;
  const place = (f: ReturnType<typeof mount>, label: string, x: number) => {
    const iri = f.elements.createElement(COMPONENT, f.modelIri, { label }).value;
    f.views.addElementToView(f.viewIri, iri, { x, y: 100, width: 120, height: 55 });
    f.canvas.syncFromStore();
    return iri;
  };
  const registryOf = (f: ReturnType<typeof mount>) => f.service<{ get(id: string): El | undefined }>('elementRegistry');
  /** A line drawn from one to the other, typed Serving, as a connect drag ends. */
  const draw = (f: ReturnType<typeof mount>, from: string, to: string) => {
    const serving = palette.relationshipTypes.find((t) => t.iri === SERVING)!;
    return f
      .service<{ connect(s: unknown, t: unknown, attrs: unknown): El | undefined }>('modeling')
      .connect(registryOf(f).get(from), registryOf(f).get(to), { typeIri: serving.iri, unqualifiedPredicateIri: serving.unqualifiedPredicateIri });
  };
  const servingOf = (f: ReturnType<typeof mount>, from: string) =>
    f.relationships.getRelationshipsOf!(from).filter((r) => r.classIri === SERVING && r.sourceIri === from);
  /** API serves Web in the model — drawn in no view. */
  const known = () => {
    const f = mount();
    const api = place(f, 'API', 100);
    const web = place(f, 'Web', 500);
    const existing = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    return { f, api, web, existing };
  };

  it('asks first: nothing is drawn or made until answered; the existing one is then drawn here, undoably', async () => {
    const { f, api, web, existing } = known();
    expect(draw(f, api, web)).toBeUndefined();
    expect(servingOf(f, api)).toHaveLength(1);
    expect(registryOf(f).get(existing)).toBeUndefined();

    await Promise.resolve();
    const entries = Object.values(f.canvas.reuseMenuProvider.getPopupMenuEntries(undefined) as Entries);
    expect(entries.map((e) => [e.label, e.description])).toEqual([
      ['Use the existing Serving', 'API → Web'],
      ['New Serving', 'API → Web'],
    ]);
    entries[0]!.action();
    expect(servingOf(f, api)).toHaveLength(1);
    expect(registryOf(f).get(existing)).toBeDefined();
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([existing]);

    f.commandStack.undo();
    expect(registryOf(f).get(existing)).toBeUndefined();
    expect(servingOf(f, api)).toHaveLength(1);
  });

  it('or makes a new one, as the line asked', async () => {
    const { f, api, web, existing } = known();
    draw(f, api, web);
    await Promise.resolve();
    Object.values(f.canvas.reuseMenuProvider.getPopupMenuEntries(undefined) as Entries).find((e) => e.label === 'New Serving')!.action();
    const all = servingOf(f, api).map((r) => r.iri);
    expect(all).toHaveLength(2);
    const made = all.find((iri) => iri !== existing)!;
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([made]);
  });

  it('does not ask when it is drawn here already, or runs the other way', () => {
    const { f, api, web, existing } = known();
    // The other way round: Web serves API is another relationship.
    expect(draw(f, web, api)).toBeDefined();
    f.views.addRelationshipToView(f.viewIri, existing);
    f.canvas.syncFromStore();
    expect(draw(f, api, web)).toBeDefined();
    expect(f.canvas.reuseMenuProvider.pending).toBeUndefined();
  });

  describe('drawn with no type chosen — the pad’s Connect — between two the model relates (Req 4.20)', () => {
    /** A connect drag from the pad's arrow, as a person draws one: no type chosen. */
    const connect = (f: ReturnType<typeof mount>, from: string, to: string) => {
      const dragging = f.service<{ setOptions(o: unknown): void; move(e: unknown): void; hover(e: unknown): void; end(): void }>('dragging');
      const registry = f.service<{ get(id: string): unknown; getGraphics(e: unknown): unknown }>('elementRegistry');
      const at = (x: number, y: number, type = 'mousemove') =>
        f.service<{ createEvent(data: Record<string, unknown>): unknown }>('eventBus').createEvent({
          type,
          target: f.container,
          clientX: x,
          clientY: y,
          offsetX: x,
          offsetY: y,
          button: 0,
        });
      dragging.setOptions({ manual: true });
      f.canvas.startConnect(from, at(160, 127, 'dragstart'), false);
      dragging.move(at(540, 120));
      dragging.hover({ element: registry.get(to), gfx: registry.getGraphics(registry.get(to)) });
      dragging.move(at(560, 127));
      dragging.end();
    };
    type MenuEntries = Record<string, { label: string; description: string; className: string; group?: { id: string; name: string }; action(): void }>;
    const menu = (f: ReturnType<typeof mount>) => f.canvas.reuseMenuProvider.getPopupMenuEntries(undefined) as unknown as MenuEntries;
    const lines = (f: ReturnType<typeof mount>) => [...f.canvas.getRelationships().values()];

    it('asks before drawing: what the model has between them first, then every type the pair permits; the existing one, picked, is drawn — one step', async () => {
      const { f, api, web, existing } = known();
      connect(f, api, web);
      // Nothing drawn, nothing made.
      expect(lines(f)).toEqual([]);
      expect(servingOf(f, api).map((r) => r.iri)).toEqual([existing]);
      await Promise.resolve();
      const entries = Object.values(menu(f));
      expect(entries[0]).toMatchObject({ label: 'Use the existing Serving', description: 'API → Web', group: { name: 'In the model' } });
      // Then the types, as Change relationship type lists them, best first.
      const types = entries.slice(1);
      expect(types.every((e) => e.group?.name === 'New: API → Web')).toBe(true);
      const ranked = f.relationships.getValidRelationships(COMPONENT, COMPONENT).map((t) => t.label);
      expect(types.map((e) => e.label)).toEqual(ranked);
      expect(ranked.length).toBeGreaterThan(2);

      entries[0]!.action();
      expect(servingOf(f, api).map((r) => r.iri)).toEqual([existing]);
      expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([existing]);
      f.commandStack.undo();
      expect(f.views.getLinks(f.viewIri)).toEqual([]);
      expect(f.commandStack.canUndo()).toBe(false);
    });

    it('a type picked there that the model relates them by asks as a line of it: Use the existing, or New', async () => {
      const { f, api, web, existing } = known();
      connect(f, api, web);
      await Promise.resolve();
      menu(f)[reuseTypeEntryId(SERVING)]!.action();
      await Promise.resolve();
      const asked = Object.values(menu(f));
      expect(asked.map((e) => [e.label, e.description])).toEqual([
        ['Use the existing Serving', 'API → Web'],
        ['New Serving', 'API → Web'],
      ]);
      asked[1]!.action();
      expect(servingOf(f, api)).toHaveLength(2);
      expect(lines(f).map((l) => l.typeIri)).toEqual([SERVING]);
      f.commandStack.undo();
      expect(servingOf(f, api).map((r) => r.iri)).toEqual([existing]);
      expect(f.commandStack.canUndo()).toBe(false);
    });

    it('a type picked there that the model does not relate them by is drawn at once, as picked', async () => {
      const { f, api, web } = known();
      connect(f, api, web);
      await Promise.resolve();
      menu(f)[reuseTypeEntryId(`${AM4}Flow`)]!.action();
      expect(f.canvas.reuseMenuProvider.pending).toBeUndefined();
      expect(lines(f).map((l) => l.typeIri)).toEqual([`${AM4}Flow`]);
      expect(servingOf(f, api)).toHaveLength(1);
    });

    it('what the model has the other way is offered too, and drawn its own way', async () => {
      const f = mount();
      const api = place(f, 'API', 100);
      const web = place(f, 'Web', 500);
      const back = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Flow`, sourceIri: web, targetIri: api }).iri;
      connect(f, api, web);
      expect(lines(f)).toEqual([]);
      await Promise.resolve();
      const first = Object.values(menu(f))[0]!;
      expect([first.label, first.description]).toEqual(['Use the existing Flow', 'Web → API']);
      first.action();
      const [link] = f.views.getLinks(f.viewIri);
      expect(link).toMatchObject({ relationshipIri: back, sourceElementIri: web, targetElementIri: api });
    });

    it('closed with Esc, draws nothing', async () => {
      const { f, api, web } = known();
      connect(f, api, web);
      await Promise.resolve();
      expect(f.service<{ isOpen(): boolean }>('popupMenu').isOpen()).toBe(true);
      f.service<{ close(): void }>('popupMenu').close();
      expect(lines(f)).toEqual([]);
      expect(f.views.getLinks(f.viewIri)).toEqual([]);
    });

    it('between two the model does not relate, draws the best-ranked and opens Change relationship type on it, as before', () => {
      const f = mount();
      const api = place(f, 'API', 100);
      const web = place(f, 'Web', 500);
      connect(f, api, web);
      expect(f.canvas.reuseMenuProvider.pending).toBeUndefined();
      expect(lines(f)).toHaveLength(1);
      expect(f.service<{ isOpen(): boolean }>('popupMenu').isOpen()).toBe(true);
    });
  });

  describe('a type picked in the menu the drawing opened, which the model came to relate them by meanwhile (Req 4.2, 4.20)', () => {
    /** A connect drag from the pad's arrow, as a person draws one: no type chosen, the best-ranked drawn. */
    const connect = (f: ReturnType<typeof mount>, from: string, to: string) => {
      const dragging = f.service<{ setOptions(o: unknown): void; move(e: unknown): void; hover(e: unknown): void; end(): void }>('dragging');
      const registry = f.service<{ get(id: string): unknown; getGraphics(e: unknown): unknown }>('elementRegistry');
      const at = (x: number, y: number, type = 'mousemove') =>
        f.service<{ createEvent(data: Record<string, unknown>): unknown }>('eventBus').createEvent({
          type,
          target: f.container,
          clientX: x,
          clientY: y,
          offsetX: x,
          offsetY: y,
          button: 0,
        });
      dragging.setOptions({ manual: true });
      f.canvas.startConnect(from, at(160, 127, 'dragstart'), false);
      dragging.move(at(540, 120));
      dragging.hover({ element: registry.get(to), gfx: registry.getGraphics(registry.get(to)) });
      dragging.move(at(560, 127));
      dragging.end();
      const [connectionId, drawn] = [...f.canvas.getRelationships()][0]!;
      return { connectionId, drawn };
    };
    const pick = (f: ReturnType<typeof mount>, connectionId: string, typeIri: string) => {
      const line = f.service<{ get(id: string): unknown }>('elementRegistry').get(connectionId);
      (f.canvas.replaceMenuProvider.getPopupMenuEntries(line as never)[relationshipEntryId(typeIri)] as { action(e: unknown): void }).action(undefined);
    };
    const menuOpen = (f: ReturnType<typeof mount>) => f.service<{ isOpen(): boolean }>('popupMenu').isOpen();
    /** API and Web, which the model does not relate, connected; then API serves Web in the model — a collaborator's, say. */
    const drawnThenRelated = () => {
      const f = mount();
      const api = place(f, 'API', 100);
      const web = place(f, 'Web', 500);
      const { connectionId, drawn } = connect(f, api, web);
      const existing = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
      return { f, api, web, existing, connectionId, drawn };
    };

    it('asks when the model relates the two by it: the existing one takes the place of the line drawn, one step', async () => {
      const { f, api, existing, connectionId, drawn } = drawnThenRelated();
      // The best-ranked type drawn — not Serving — and the type menu open on it.
      expect(drawn.typeIri).not.toBe(SERVING);
      expect(f.canvas.reuseMenuProvider.pending).toBeUndefined();
      expect(menuOpen(f)).toBe(true);

      pick(f, connectionId, SERVING);
      await Promise.resolve();
      const entries = Object.values(f.canvas.reuseMenuProvider.getPopupMenuEntries(undefined) as Entries);
      expect(entries.map((e) => [e.label, e.description])).toEqual([
        ['Use the existing Serving', 'API → Web'],
        ['New Serving', 'API → Web'],
      ]);
      expect(menuOpen(f)).toBe(true);
      entries[0]!.action();

      // The line drawn and the relationship it made, gone; the existing one drawn between the same two.
      expect(f.relationships.getRelationshipsOf!(api).map((r) => r.iri)).toEqual([existing]);
      expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([existing]);
      expect(registryOf(f).get(existing)).toBeDefined();
      f.commandStack.undo();
      expect(f.views.getLinks(f.viewIri)).toEqual([]);
      expect(f.relationships.getRelationshipsOf!(api).map((r) => r.iri)).toEqual([existing]);
      expect(f.commandStack.canUndo()).toBe(false);
    });

    it('or a new one: the line retyped, in the drawing’s undo step', async () => {
      const { f, api, existing, connectionId } = drawnThenRelated();
      pick(f, connectionId, SERVING);
      await Promise.resolve();
      Object.values(f.canvas.reuseMenuProvider.getPopupMenuEntries(undefined) as Entries).find((e) => e.label === 'New Serving')!.action();
      expect(servingOf(f, api)).toHaveLength(2);
      expect([...f.canvas.getRelationships().values()][0]!.typeIri).toBe(SERVING);
      f.commandStack.undo();
      expect(servingOf(f, api).map((r) => r.iri)).toEqual([existing]);
      expect(f.views.getLinks(f.viewIri)).toEqual([]);
      expect(f.commandStack.canUndo()).toBe(false);
    });

    it('asks nothing for a type the model does not relate them by: retyped at once', () => {
      const { f, connectionId } = drawnThenRelated();
      pick(f, connectionId, `${AM4}Flow`);
      expect(f.canvas.reuseMenuProvider.pending).toBeUndefined();
      expect([...f.canvas.getRelationships().values()][0]!.typeIri).toBe(`${AM4}Flow`);
    });
  });
});

describe('figures: groups, shapes and notes', () => {
  const VIS_NS = NAMESPACES['arch-vis'];
  type El = { id: string; x: number; y: number; width: number; height: number; parent?: El; businessObject?: { iri: string; kind?: string; label?: string } };
  const registryOf = (f: ReturnType<typeof mount>) =>
    f.service<{ get(id: string): El | undefined; getGraphics(e: El): SVGElement }>('elementRegistry');
  const rootOf = (f: ReturnType<typeof mount>) => f.service<{ getRootElement(): El }>('canvas').getRootElement();
  const drawFigure = (f: ReturnType<typeof mount>, figure: { kind: 'group' | 'shape' | 'note'; shapeType?: string }, at: { x: number; y: number }, into?: El) => {
    const shape = f.service<{ createShape(a: Record<string, unknown>): El }>('elementFactory').createShape({
      width: 200,
      height: 120,
      businessObject: { iri: '', typeIri: '', kind: 'figure', figure },
    });
    f.service<{ createShape(s: unknown, p: unknown, parent: unknown): El }>('modeling').createShape(shape, at, into ?? rootOf(f));
    return shape;
  };

  it('are drawn from the store as figures — a group with its tab, a shape of its core-vis type, a note — not as elements', () => {
    const f = mount();
    const group = f.views.addFigure(f.viewIri, { kind: 'group', text: 'Back office', bounds: { x: 0, y: 0, width: 400, height: 300 } });
    const ellipse = f.views.addFigure(f.viewIri, { kind: 'shape', shapeType: VIS_NS + 'Ellipse', text: 'Idea', bounds: { x: 500, y: 0, width: 120, height: 80 } });
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Ask the CFO', bounds: { x: 700, y: 0, width: 185, height: 80 } });
    f.canvas.syncFromStore();
    const gfx = (iri: string) => registryOf(f).getGraphics(registryOf(f).get(iri)!);
    expect(gfx(group).querySelector('[data-figure="group"]')?.textContent).toBe('Back office');
    expect(gfx(ellipse).querySelector('[data-figure="shape"] ellipse')).not.toBeNull();
    expect(gfx(note).querySelector('[data-figure="note"]')?.textContent).toBe('Ask the CFO');
    // No element behind them: the model tree has nothing of them.
    const { elements, relationships, unclassified } = readModelContents(f.store, []);
    expect([...elements, ...relationships, ...unclassified]).toEqual([]);
  });

  it('drawn on the canvas, one is written in the view in the same command: undo takes it back, redo the same one', () => {
    const f = mount();
    const shape = drawFigure(f, { kind: 'shape', shapeType: VIS_NS + 'Diamond' }, { x: 300, y: 200 });
    const iri = shape.id;
    expect(iri).toMatch(/#node-/);
    expect(f.views.getNodes(f.viewIri).map((n) => [n.elementIri, n.figure?.shapeType])).toEqual([[iri, VIS_NS + 'Diamond']]);
    expect(f.views.getNode(f.viewIri, iri)?.bounds).toEqual({ x: 200, y: 140, width: 200, height: 120 });
    f.commandStack.undo();
    expect(f.views.getNodes(f.viewIri)).toEqual([]);
    f.commandStack.redo();
    expect(f.views.getNodes(f.viewIri).map((n) => n.elementIri)).toEqual([iri]);
  });

  it('a group holds elements: dropped in, carried with it, written as inside it; deleted, it goes and undo brings it back', () => {
    const f = mount();
    const group = drawFigure(f, { kind: 'group' }, { x: 300, y: 250 });
    const app = f.elements.createElement(COMPONENT, f.modelIri, { label: 'App' }).value;
    f.views.addElementToView(f.viewIri, app, { x: 700, y: 100, width: 120, height: 55 });
    f.canvas.syncFromStore();
    const modeling = f.service<{ moveElements(e: unknown[], d: unknown, target?: unknown): void; removeElements(e: unknown[]): void }>('modeling');
    modeling.moveElements([registryOf(f).get(app)], { x: -440, y: 160 }, registryOf(f).get(group.id));
    expect(f.views.getNode(f.viewIri, app)?.parentElementIri).toBe(group.id);
    modeling.moveElements([registryOf(f).get(group.id)], { x: 50, y: 0 });
    expect(f.views.getNode(f.viewIri, app)?.bounds.x).toBe(310);

    modeling.removeElements([registryOf(f).get(group.id)]);
    expect(f.views.getNode(f.viewIri, group.id)).toBeUndefined();
    f.commandStack.undo();
    expect(f.views.getNode(f.viewIri, group.id)?.figure?.kind).toBe('group');
    expect(f.views.getNode(f.viewIri, app)?.parentElementIri).toBe(group.id);
  });

  it('is drawn in its own colours, else its kind’s, and redrawn when they change', () => {
    const f = mount();
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'n', bounds: { x: 0, y: 0, width: 185, height: 80 } });
    f.canvas.syncFromStore();
    const body = () => registryOf(f).getGraphics(registryOf(f).get(note)!).querySelector('.la-shape-body');
    expect(body()?.getAttribute('fill')).toBe('#fff7b3');
    f.views.setFigureColours(f.viewIri, note, { fillColor: '#ffd6e0', lineColor: '#7a0019' });
    f.canvas.syncFromStore();
    expect([body()?.getAttribute('fill'), body()?.getAttribute('stroke')]).toEqual(['#ffd6e0', '#7a0019']);
    f.views.setFigureColours(f.viewIri, note, { fillColor: null });
    f.canvas.syncFromStore();
    expect(body()?.getAttribute('fill')).toBe('#fff7b3');
  });

  it('based on a named style (core-vis 0.11): drawn with its values where it sets none, and again when the style changes', () => {
    const f = mount();
    const apply = (change: { remove: Quad[]; add: Quad[] }) => {
      if (change.remove.length > 0) f.store.removeQuads(change.remove);
      if (change.add.length > 0) f.store.addQuads(change.add);
    };
    const set = newStyleSetChange(f.store, f.modelIri, 'Standard styles');
    apply(set);
    const style = newNamedStyleChange(set.iri, 'Decision', { fillColor: '#e8f0fe', lineColor: '#1a73e8' });
    apply(style);
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'n', bounds: { x: 0, y: 0, width: 185, height: 80 } });
    f.views.setAppearance(f.viewIri, note, { lineColor: '#7a0019', basedOn: style.iri });
    f.canvas.syncFromStore();
    const body = () => registryOf(f).getGraphics(registryOf(f).get(note)!).querySelector('.la-shape-body');
    expect([body()?.getAttribute('fill'), body()?.getAttribute('stroke')]).toEqual(['#e8f0fe', '#7a0019']);
    // The style changed, by a collaborator or in the panel: drawn so, the note's own line colour kept.
    apply(namedStyleChange(f.store, style.iri, { fillColor: '#fce8e6' }));
    f.canvas.syncFromStore();
    expect([body()?.getAttribute('fill'), body()?.getAttribute('stroke')]).toEqual(['#fce8e6', '#7a0019']);
    // Based on nothing again: its kind's fill.
    f.views.setAppearance(f.viewIri, note, { basedOn: null });
    f.canvas.syncFromStore();
    expect(body()?.getAttribute('fill')).toBe('#fff7b3');
  });

  it('its text, changed by a collaborator, is drawn', () => {
    const f = mount();
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Draft', bounds: { x: 0, y: 0, width: 185, height: 80 } });
    f.canvas.syncFromStore();
    f.views.setFigureText(f.viewIri, note, 'Final');
    f.canvas.syncFromStore();
    expect(registryOf(f).getGraphics(registryOf(f).get(note)!).textContent).toBe('Final');
  });

  it('is no end of a relationship — a line to one stands for none — and a note holds nothing', () => {
    const f = mount();
    const shape = drawFigure(f, { kind: 'shape', shapeType: VIS_NS + 'Rectangle' }, { x: 300, y: 200 });
    const note = drawFigure(f, { kind: 'note' }, { x: 700, y: 200 });
    const app = f.elements.createElement(COMPONENT, f.modelIri, { label: 'App' }).value;
    f.views.addElementToView(f.viewIri, app, { x: 300, y: 500, width: 120, height: 55 });
    f.canvas.syncFromStore();
    const rules = f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
    const el = registryOf(f).get(app)!;
    expect(rules.allowed('connection.create', { source: el, target: registryOf(f).get(shape.id) })).toMatchObject({ connector: true, typeIri: '' });
    expect(rules.allowed('connection.create', { source: registryOf(f).get(shape.id), target: el })).toMatchObject({ connector: true });
    expect(rules.allowed('elements.move', { target: registryOf(f).get(note.id), shapes: [el] })).toBe(false);
    expect(rules.allowed('elements.move', { target: registryOf(f).get(shape.id), shapes: [el] })).toBe(true);
  });
});

describe('lines from a note: drawing, no relationship', () => {
  const SERVING = `${AM4}Serving`;
  type El = {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    waypoints?: Array<{ x: number; y: number }>;
    source?: El;
    target?: El;
    businessObject?: { iri: string; kind?: string; linkIri?: string };
  };
  const registryOf = (f: ReturnType<typeof mount>) =>
    f.service<{ get(id: string): El | undefined; getAll(): El[]; getGraphics(e: El): SVGElement }>('elementRegistry');
  const modelingOf = (f: ReturnType<typeof mount>) =>
    f.service<{
      connect(s: unknown, t: unknown, attrs?: unknown): El | undefined;
      removeElements(e: unknown[]): void;
      reconnectEnd(c: unknown, t: unknown, dockingOrPoints: unknown): void;
      moveElements(e: unknown[], d: unknown): void;
    }>('modeling');
  const rulesOf = (f: ReturnType<typeof mount>) => f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
  /** A note, and two components: API serving Web. */
  const scene = () => {
    const f = mount();
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Owned by team A', bounds: { x: 0, y: 0, width: 185, height: 80 } });
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    f.views.addElementToView(f.viewIri, api, { x: 400, y: 0, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, web, { x: 400, y: 300, width: 120, height: 55 });
    f.canvas.syncFromStore();
    return { f, note, api, web };
  };
  /** Draw a line as the connect gesture does: the rules' answer handed to `modeling.connect`. */
  const draw = (f: ReturnType<typeof mount>, source: El, target: El) =>
    modelingOf(f).connect(source, target, rulesOf(f).allowed('connection.create', { source, target }));

  it('leaves the canvas while the line it ends on cannot be drawn, and is drawn again once its end can be drawn', () => {
    const { f, note, api } = scene();
    const line = f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: api })!;
    // Two lines of another program that end on each other, so neither can be drawn.
    const one = f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: api })!;
    const two = f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: one })!;
    f.store.removeQuads(f.store.getQuads(nn(one), T.visTarget));
    f.store.addQuads([triple(nn(one), T.visTarget, nn(two))]);
    const linesDrawn = () => {
      const before = modelQuads(f.store).length;
      f.canvas.syncFromStore();
      expect(modelQuads(f.store)).toHaveLength(before);
      return [line, one, two].map((iri) => registryOf(f).get(iri) !== undefined);
    };
    expect(linesDrawn()).toEqual([true, false, false]);
    f.views.reconnectConnector(f.viewIri, line, { sourceNodeIri: note, targetNodeIri: one });
    expect(linesDrawn()).toEqual([false, false, false]);
    f.views.reconnectConnector(f.viewIri, line, { sourceNodeIri: note, targetNodeIri: api });
    expect(linesDrawn()).toEqual([true, false, false]);
  });

  it('drawn from a note to an element, is a link of the view with no relationship: undo takes it back, redo the same one', () => {
    const { f, note, api } = scene();
    const before = f.relationships.getRelationshipsOf?.(api)?.length ?? 0;
    const line = draw(f, registryOf(f).get(note)!, registryOf(f).get(api)!)!;
    expect(line.businessObject?.kind).toBe('connector');
    expect(line.id).toMatch(/#link-/);
    const [link] = f.views.getLinks(f.viewIri);
    expect(link).toMatchObject({ linkIri: line.id, relationshipIri: line.id, connector: true, sourceNodeIri: note, targetElementIri: api });
    // Its route is written as a relationship's is.
    expect(link.waypoints.length).toBeGreaterThan(0);
    // Nothing in the model, nothing the view shows.
    expect(f.relationships.getRelationshipsOf?.(api)?.length ?? 0).toBe(before);
    expect([...f.views.placedIn(f.viewIri)]).not.toContain(line.id);
    expect(registryOf(f).getGraphics(line).querySelector('.la-connector')?.getAttribute('stroke-dasharray')).toBe('4 3');
    f.commandStack.undo();
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(registryOf(f).get(line.id)).toBeUndefined();
    f.commandStack.redo();
    expect(f.views.getLinks(f.viewIri).map((l) => l.linkIri)).toEqual([line.id]);
  });

  it('is drawn from the store, kept up as it is re-routed or re-pointed, and goes with its note', () => {
    const { f, note, api, web } = scene();
    const link = f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: api })!;
    f.canvas.syncFromStore();
    const line = () => registryOf(f).get(link);
    expect([line()?.source?.id, line()?.target?.id, line()?.businessObject?.kind]).toEqual([note, api, 'connector']);
    f.views.updateLinkWaypoints(f.viewIri, link, [{ x: 100, y: 80 }, { x: 100, y: 200 }, { x: 400, y: 200 }]);
    f.canvas.syncFromStore();
    expect(line()?.waypoints).toContainEqual({ x: 100, y: 200 });
    f.views.reconnectConnector(f.viewIri, link, { sourceNodeIri: note, targetNodeIri: web });
    f.canvas.syncFromStore();
    expect(line()?.target?.id).toBe(web);
    // Pointed back at API, while the element it ended at leaves the diagram in the same change.
    f.views.reconnectConnector(f.viewIri, link, { sourceNodeIri: note, targetNodeIri: api });
    f.views.removeElementFromView(f.viewIri, web);
    f.canvas.syncFromStore();
    expect(line()?.target?.id).toBe(api);
    modelingOf(f).removeElements([registryOf(f).get(note)]);
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(line()).toBeUndefined();
  });

  it('deleted, only it goes; moved to another element, it is re-pointed there; not onto a relationship’s end', () => {
    const { f, note, api, web } = scene();
    const serving = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.syncFromStore();
    const line = draw(f, registryOf(f).get(note)!, registryOf(f).get(api)!)!;
    const rules = rulesOf(f);
    // Its end may go to any element or figure; a relationship's end not onto the note.
    expect(rules.allowed('connection.reconnect', { connection: line, source: registryOf(f).get(note), target: registryOf(f).get(web) })).toMatchObject({ connector: true });
    expect(rules.allowed('connection.reconnect', { connection: line, source: registryOf(f).get(api), target: registryOf(f).get(web) })).toBe(false);
    const servingLine = registryOf(f).get(serving)!;
    expect(rules.allowed('connection.reconnect', { connection: servingLine, source: registryOf(f).get(note), target: registryOf(f).get(web) })).toBe(false);
    modelingOf(f).reconnectEnd(line, registryOf(f).get(web), { x: 460, y: 327 });
    expect(f.views.getLinks(f.viewIri).find((l) => l.connector)?.targetElementIri).toBe(web);
    f.commandStack.undo();
    expect(f.views.getLinks(f.viewIri).find((l) => l.connector)?.targetElementIri).toBe(api);
    modelingOf(f).removeElements([registryOf(f).get(line.id)]);
    expect(f.views.getLinks(f.viewIri).map((l) => l.relationshipIri)).toEqual([serving]);
    expect(f.views.placedIn(f.viewIri).has(serving)).toBe(true);
  });

  it('a line taken off by the store leaves its ends: an end deleted here after deletes no ghost of it', () => {
    const { f, api, web } = scene();
    const serving = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.syncFromStore();
    // A collaborator takes the line off the view.
    f.views.removeRelationshipFromView(f.viewIri, serving);
    f.canvas.syncFromStore();
    expect(() => modelingOf(f).removeElements([registryOf(f).get(api)])).not.toThrow();
    expect(f.views.getNode(f.viewIri, api)).toBeUndefined();
  });

  it('between two elements, a line is a relationship still; with a relationship type picked, none to a note', () => {
    const { f, note, api, web } = scene();
    const rules = rulesOf(f);
    expect(rules.allowed('connection.create', { source: registryOf(f).get(api), target: registryOf(f).get(web) })).toMatchObject({ typeIri: expect.stringContaining(AM4) });
    expect(rules.allowed('connection.start', { source: registryOf(f).get(note) })).toBe(true);
    expect(rules.allowed('connection.create', { source: registryOf(f).get(note), target: registryOf(f).get(note) })).toBe(false);
    f.canvas.setPreferredRelationshipType?.(SERVING);
    expect(rules.allowed('connection.create', { source: registryOf(f).get(note), target: registryOf(f).get(api) })).toBe(false);
  });

  it('is copied with its view, between the copies of its ends', () => {
    const { f, note, api } = scene();
    f.views.addConnector(f.viewIri, { sourceNodeIri: note, targetNodeIri: api }, [{ x: 185, y: 40 }, { x: 400, y: 27 }]);
    const copy = f.views.duplicateView(f.viewIri).value;
    const [link] = f.views.getLinks(copy);
    const copiedNote = f.views.getNodes(copy).find((n) => n.figure)!.nodeIri;
    expect(link).toMatchObject({ connector: true, sourceNodeIri: copiedNote, targetElementIri: api, waypoints: [{ x: 185, y: 40 }, { x: 400, y: 27 }] });
  });
});

describe('a reference to another view, made and used on the canvas (Req 3.23)', () => {
  type El = {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    parent?: El;
    waypoints?: unknown;
    businessObject?: { iri: string; kind?: string; label?: string; named?: boolean };
  };
  type Fixture = ReturnType<typeof mount>;
  const IN_VIEW = NAMESPACES.arch + 'inView';
  const registryOf = (f: Fixture) => f.service<{ get(id: string): El | undefined; getGraphics(e: El): SVGElement }>('elementRegistry');
  const rootOf = (f: Fixture) => f.service<{ getRootElement(): El }>('canvas').getRootElement();
  const modelingOf = (f: Fixture) =>
    f.service<{
      moveElements(e: unknown[], d: unknown, target?: unknown): void;
      connect(s: unknown, t: unknown, attrs: unknown): El | undefined;
    }>('modeling');
  const rulesOf = (f: Fixture) => f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
  const references = (f: Fixture) => f.views.getNodes(f.viewIri).filter((n) => n.figure?.kind === 'reference');
  const presentedIn = (f: Fixture, viewIri: string) => f.store.getQuads(nn(viewIri), nn(IN_VIEW)).map((q) => q.object.value);
  const textOf = (f: Fixture, iri: string) => registryOf(f).getGraphics(registryOf(f).get(iri)!).textContent;
  /** A pointer event on the canvas, as the model tree hands one over. */
  const pointer = (f: Fixture, x: number, y: number, type = 'mousemove') =>
    f.service<{ createEvent(data: Record<string, unknown>): unknown }>('eventBus').createEvent({
      type,
      target: f.container,
      clientX: x,
      clientY: y,
      offsetX: x,
      offsetY: y,
      button: 0,
    });
  /** A view's row dragged from the model tree and let go over `over` — the diagram or a shape — or, none, off the canvas. */
  const dragView = (f: Fixture, viewIri: string, over: El | undefined, at = { x: 200, y: 450 }, options: { askToDraw?: boolean } = {}) => {
    const dragging = f.service<{ setOptions(o: unknown): void; move(e: unknown): void; hover(e: unknown): void; end(): void }>('dragging');
    dragging.setOptions({ manual: true });
    f.canvas.startCreateReference(viewIri, pointer(f, 5, 5, 'mousedown'), options);
    dragging.move(pointer(f, at.x - 10, at.y - 10));
    if (over) dragging.hover({ element: over, gfx: registryOf(f).getGraphics(over) });
    dragging.move(pointer(f, at.x, at.y));
    dragging.end();
  };
  /** The open view, "Payments" to reference, and "Shop", an element big enough to hold a reference. */
  const scene = (extra: Parameters<typeof mount>[0] = {}) => {
    const f = mount(extra);
    const payments = f.views.createView('Diagram', undefined, { modelIri: f.modelIri, label: 'Payments' }).value;
    const shop = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Shop' }).value;
    f.views.addElementToView(f.viewIri, shop, { x: 400, y: 100, width: 300, height: 200 });
    f.canvas.syncFromStore();
    return { f, payments, shop };
  };
  const placed = (f: Fixture, viewIri: string, y = 450) =>
    f.views.addFigure(f.viewIri, { kind: 'reference', view: viewIri, bounds: { x: 0, y, width: 120, height: 55 } });

  it('one of two references to a view selected, the other is marked: its view drawn twice (Req 3.14, 3.23)', () => {
    const { f, payments } = scene();
    const [a, b] = [placed(f, payments, 450), placed(f, payments, 600)];
    f.canvas.syncFromStore();
    const [one, two] = [registryOf(f).get(a)!, registryOf(f).get(b)!];
    const canvas = f.service<{ hasMarker(e: unknown, m: string): boolean }>('canvas');
    f.service<{ select(e: unknown): void }>('selection').select(one);
    expect([canvas.hasMarker(one, SAME_CONCEPT_MARKER), canvas.hasMarker(two, SAME_CONCEPT_MARKER)]).toEqual([false, true]);
  });

  it('dragged from the tree onto the diagram, is made where it is let go: 120 × 55, no text of its own, its view presented there, selected; one undo (VR-1, VR-3)', () => {
    const { f, payments } = scene();
    dragView(f, payments, rootOf(f));
    const [made] = references(f);
    expect(made?.figure).toEqual({ kind: 'reference', view: payments });
    expect([made!.bounds.width, made!.bounds.height]).toEqual([120, 55]);
    expect(Math.abs(made!.bounds.x + 60 - 200)).toBeLessThanOrEqual(1);
    expect(presentedIn(f, payments)).toEqual([f.viewIri]);
    // Drawn with its view's name — named as its view is, no text of its own (VC-DD-4) — and of its view's class.
    expect(textOf(f, made!.nodeIri)).toBe('Payments');
    expect(registryOf(f).get(made!.nodeIri)?.businessObject).toMatchObject({
      label: 'Payments',
      named: true,
      nodeIri: made!.nodeIri,
      typeIri: NAMESPACES.arch + 'Diagram',
    });
    expect(registryOf(f).get(made!.nodeIri)?.businessObject).not.toHaveProperty('labelText');
    expect(f.canvas.selectedIris()).toEqual([made!.nodeIri]);
    f.commandStack.undo();
    expect(references(f)).toEqual([]);
    expect(presentedIn(f, payments)).toEqual([]);
    f.commandStack.redo();
    expect(references(f).map((n) => n.nodeIri)).toEqual([made!.nodeIri]);
  });

  it('dragged from the tree keeping the selection, let go off the canvas: nothing is selected again — without it, the selection is cleared and put back (Req 10.23)', () => {
    const { f, payments, shop } = scene();
    const dragging = f.service<{ setOptions(o: unknown): void; move(e: unknown): void; end(): void }>('dragging');
    dragging.setOptions({ manual: true });
    const said: string[][] = [];
    f.service<{ on(e: string, cb: (event: { newSelection?: Array<{ id: string }> }) => void): void }>('eventBus').on(
      'selection.changed',
      (event) => said.push((event.newSelection ?? []).map((element) => element.id)),
    );
    const dragOff = (options?: { keepSelection: boolean }) => {
      f.canvas.startCreateReference(payments, pointer(f, 5, 5, 'mousedown'), options);
      dragging.move(pointer(f, 190, 440));
      dragging.move(pointer(f, 200, 450));
      // Let go over nothing the canvas takes: the model tree, where the drop is a move.
      dragging.end();
    };
    f.canvas.selectIris([shop]);
    said.length = 0;
    dragOff({ keepSelection: true });
    expect(said).toEqual([]);
    expect(f.canvas.selectedIris()).toEqual([shop]);
    expect(references(f)).toEqual([]);
    // diagram-js's own way: cleared as the drag starts, selected again as it ends — which the tree followed.
    dragOff();
    expect(said).toEqual([[], [shop]]);
  });

  it('let go in an element’s box, a group or a shape, is drawn and kept inside it, moves with it and comes out when dragged out; nothing goes in it (VR-5)', async () => {
    const { f, payments, shop } = scene();
    dragView(f, payments, registryOf(f).get(shop), { x: 550, y: 220 });
    const [made] = references(f);
    expect(made?.parentElementIri).toBe(shop);
    const reference = registryOf(f).get(made!.nodeIri)!;
    expect(reference.parent?.id).toBe(shop);
    // In an element's box it asks what the nesting stands for (VC-5): answered None, it is only drawn there.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const popup = f.service<{ isOpen(): boolean }>('popupMenu');
    expect(popup.isOpen()).toBe(true);
    (f.canvas.nestMenuProvider.getPopupMenuEntries(reference) as Record<string, { action: () => void }>)['la-nest-none']!.action();
    expect(popup.isOpen()).toBe(false);
    const x = f.views.getNode(f.viewIri, made!.nodeIri)!.bounds.x;
    modelingOf(f).moveElements([registryOf(f).get(shop)], { x: 40, y: 0 });
    expect(f.views.getNode(f.viewIri, made!.nodeIri)!.bounds.x).toBe(x + 40);
    modelingOf(f).moveElements([reference], { x: -500, y: 400 }, rootOf(f));
    expect(f.views.getNode(f.viewIri, made!.nodeIri)?.parentElementIri).toBeUndefined();
    expect(rulesOf(f).allowed('elements.move', { target: reference, shapes: [registryOf(f).get(shop)] })).toBe(false);
    // A group and a shape hold one too.
    const group = f.views.addFigure(f.viewIri, { kind: 'group', text: 'G', bounds: { x: 0, y: 700, width: 400, height: 260 } });
    const ellipse = f.views.addFigure(f.viewIri, { kind: 'shape', shapeType: NAMESPACES['arch-vis'] + 'Ellipse', bounds: { x: 500, y: 700, width: 300, height: 200 } });
    f.canvas.syncFromStore();
    dragView(f, payments, registryOf(f).get(group), { x: 200, y: 850 });
    dragView(f, payments, registryOf(f).get(ellipse), { x: 650, y: 800 });
    const holders = references(f).filter((n) => n.nodeIri !== made!.nodeIri).map((n) => n.parentElementIri);
    expect(holders).toEqual(expect.arrayContaining([group, ellipse]));
  });

  it('the open view’s own row makes nothing on its own diagram, and says why when let go there (VR-1)', () => {
    const notices: string[] = [];
    const { f } = scene({ onNotice: (message) => void notices.push(message) });
    dragView(f, f.viewIri, rootOf(f));
    expect(references(f)).toEqual([]);
    expect(notices).toEqual(["This is the open view: drag it onto another view's diagram to reference it."]);
    // Let go off the canvas — in the tree, on a folder — it says nothing.
    dragView(f, f.viewIri, undefined);
    expect(notices).toHaveLength(1);
    expect(f.commandStack.canUndo()).toBe(false);
  });

  it('the tree’s Reference in the open view: made at the centre of the visible area, selected, one undoable step (VR-2)', () => {
    const { f, payments } = scene();
    expect(f.canvas.placeReference(f.viewIri)).toBe(false);
    expect(f.canvas.placeReference(payments)).toBe(true);
    const [made] = references(f);
    const box = f.service<{ viewbox(): { x: number; y: number; width: number; height: number } }>('canvas').viewbox();
    expect(Math.abs(made!.bounds.x + 60 - Math.round(box.x + box.width / 2))).toBeLessThanOrEqual(1);
    expect(made?.figure).toEqual({ kind: 'reference', view: payments });
    expect(f.canvas.selectedIris()).toEqual([made!.nodeIri]);
    f.commandStack.undo();
    expect(references(f)).toEqual([]);
  });

  it('is named as its view is now — renamed in the tree, by a collaborator, by F2 on it — and draws its own text, an empty one too, in its place (VR-4, VC-2)', () => {
    const { f, payments } = scene();
    const node = placed(f, payments);
    const second = placed(f, payments, 600);
    f.canvas.syncFromStore();
    expect(textOf(f, node)).toBe('Payments');
    // Renamed in the tree, and by a collaborator: nothing else asked to redraw it.
    f.session.renameView(payments, 'Payments v2');
    expect(textOf(f, node)).toBe('Payments v2');
    f.views.renameView(payments, 'Payments v3');
    expect(textOf(f, node)).toBe('Payments v3');
    // F2 on it renames the view — every reference to it — in one undoable step, and never to nothing.
    const prefLabel = nn(NAMESPACES.skos + 'prefLabel');
    const editor = f.service<{ update(element: unknown, text: string): void }>('rdfLabelEditingProvider');
    editor.update(registryOf(f).get(node), 'Payment flows');
    expect(f.views.getView(payments)?.label).toBe('Payment flows');
    expect([textOf(f, node), textOf(f, second)]).toEqual(['Payment flows', 'Payment flows']);
    expect(f.store.getQuads(nn(node), prefLabel)).toEqual([]);
    editor.update(registryOf(f).get(node), '');
    expect(f.views.getView(payments)?.label).toBe('Payment flows');
    f.commandStack.undo();
    expect(f.views.getView(payments)?.label).toBe('Payments v3');
    expect([textOf(f, node), textOf(f, second)]).toEqual(['Payments v3', 'Payments v3']);
    // Its own text — the property panel's Text — drawn in place of the name, which F2 still renames.
    f.views.setFigureText(f.viewIri, node, 'See also');
    f.canvas.syncFromStore();
    expect(textOf(f, node)).toBe('See also');
    expect(registryOf(f).get(node)?.businessObject).toMatchObject({ label: 'Payments v3', labelText: 'See also' });
    f.session.renameView(payments, 'Payments v4');
    expect([textOf(f, node), textOf(f, second)]).toEqual(['See also', 'Payments v4']);
    // An empty one of its own draws nothing.
    f.store.removeQuads(f.store.getQuads(nn(node), prefLabel));
    f.store.addQuads([DataFactory.quad(nn(node), prefLabel, DataFactory.literal('', 'en')) as never]);
    f.canvas.syncFromStore();
    expect(f.views.getNode(f.viewIri, node)?.figure?.text).toBe('');
    expect(textOf(f, node)).toBe('');
    // With none of its own — the panel's × — it shows the view's name again.
    f.views.setFigureText(f.viewIri, node, undefined);
    f.canvas.syncFromStore();
    expect(textOf(f, node)).toBe('Payments v4');
    expect(registryOf(f).get(node)?.businessObject).not.toHaveProperty('labelText');
  });

  it('a note’s, a group’s or a shape’s text emptied on the canvas goes: nothing drawn, undoably', () => {
    const { f } = scene();
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Draft', bounds: { x: 0, y: 450, width: 185, height: 80 } });
    f.canvas.syncFromStore();
    const editor = f.service<{ update(element: unknown, text: string): void }>('rdfLabelEditingProvider');
    editor.update(registryOf(f).get(note), '');
    expect(f.store.getQuads(nn(note), nn(NAMESPACES.skos + 'prefLabel'))).toEqual([]);
    expect(textOf(f, note)).toBe('');
    f.commandStack.undo();
    expect(textOf(f, note)).toBe('Draft');
  });

  it('follows a collaborator: drawn as they made it, pointed at another view, taken off (VR-12)', () => {
    const { f, payments } = scene();
    const orders = f.views.createView('Diagram', undefined, { modelIri: f.modelIri, label: 'Orders' }).value;
    const node = placed(f, payments);
    f.canvas.syncFromStore();
    expect(textOf(f, node)).toBe('Payments');
    f.views.setReferenceView(f.viewIri, node, orders);
    f.canvas.syncFromStore();
    expect(textOf(f, node)).toBe('Orders');
    f.views.removeElementFromView(f.viewIri, node);
    f.canvas.syncFromStore();
    expect(registryOf(f).get(node)).toBeUndefined();
  });

  it('double-clicked, or Open view on its pad or in its menu, asks to open the view it opens — not to rename it (VR-7)', () => {
    const bus = new EventBus();
    const asked: unknown[] = [];
    bus.on('open-referenced-view', (event) => void asked.push(event.detail));
    const { f, payments } = scene({ eventBus: bus });
    const node = placed(f, payments);
    f.canvas.syncFromStore();
    const reference = registryOf(f).get(node)!;
    f.service<{ fire(type: string, data: unknown): void }>('eventBus').fire('element.dblclick', {
      element: reference,
      gfx: registryOf(f).getGraphics(reference),
      originalEvent: new MouseEvent('dblclick'),
    });
    expect(asked).toEqual([{ nodeIri: node, viewIri: payments }]);
    expect(f.service<{ isActive(): boolean }>('directEditing').isActive()).toBe(false);
    const pad = f.canvas.contextPadProvider.getContextPadEntries(reference as never);
    expect(Object.keys(pad)).toEqual(['delete', 'connect', 'open-view']);
    expect(pad['open-view']!.title).toBe('Open view');
    (pad['open-view']!.action as () => void)();
    const menu = f.canvas.contextMenuProvider.getPopupMenuEntries(reference);
    // Its menu renames its view, too (VC-2).
    expect(Object.keys(menu)).toEqual(['open-view', 'open-view-beside', 'open-view-in-new-tab', 'rename', 'delete']);
    expect(menu['open-view']!.label).toBe('Open view');
    menu['open-view']!.action(undefined);
    expect(asked).toHaveLength(3);
    // *Open beside*: in the pane beside the pane in use, or a pane more (Req 24, WB-21).
    expect(menu['open-view-beside']!.label).toBe('Open beside');
    menu['open-view-beside']!.action(undefined);
    expect(asked[3]).toEqual({ nodeIri: node, viewIri: payments, beside: true });
    // *Open in a new tab*: a pane more, a tab among the pane in use's (WB-21).
    expect(menu['open-view-in-new-tab']!.label).toBe('Open in a new tab');
    menu['open-view-in-new-tab']!.action(undefined);
    expect(asked[4]).toEqual({ nodeIri: node, viewIri: payments, newTab: true });
    // A note has no Open view.
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'n', bounds: { x: 0, y: 700, width: 185, height: 80 } });
    f.canvas.syncFromStore();
    expect(Object.keys(f.canvas.contextPadProvider.getContextPadEntries(registryOf(f).get(note) as never))).toEqual(['delete', 'connect']);
  });

  it('middle-clicked — pressed and let go on it by the middle button, the canvas not dragged — asks to open its view behind (Req 24.15)', () => {
    const bus = new EventBus();
    const asked: unknown[] = [];
    bus.on('open-referenced-view', (event) => void asked.push(event.detail));
    const { f, payments, shop } = scene({ eventBus: bus });
    const node = placed(f, payments);
    f.canvas.syncFromStore();
    const gfxOf = (iri: string) => registryOf(f).getGraphics(registryOf(f).get(iri)!) as unknown as SVGElement;
    // As the browser sends them: on the shape's drawing, to diagram-js's own listeners.
    const click = (down: string, up: string, options: { button?: number; moved?: number } = {}) => {
      const { button = 1, moved = 0 } = options;
      gfxOf(down).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button, clientX: 100, clientY: 100 }));
      gfxOf(up).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button, clientX: 100 + moved, clientY: 100 }));
    };
    click(node, node, { moved: 4 });
    expect(asked).toEqual([{ nodeIri: node, viewIri: payments, behind: true }]);
    // Moved past where the middle button drags the canvas; let go elsewhere; the primary button; an element: nothing.
    click(node, node, { moved: 30 });
    click(node, shop);
    click(node, node, { button: 0 });
    click(shop, shop);
    expect(asked).toHaveLength(1);
  });

  it('connects to an element by a relationship with the view as its end — the core’s, where no language relates them; undoably (VC-3)', () => {
    const { f, payments, shop } = scene();
    const node = placed(f, payments);
    f.canvas.syncFromStore();
    const reference = registryOf(f).get(node)!;
    const element = registryOf(f).get(shop)!;
    const rules = rulesOf(f);
    expect(f.canvas.contextPadProvider.getContextPadEntries(reference as never)['connect']?.title).toBe('Connect');
    // ArchiMate relates no view: the core's own, Association first (Req 4.21).
    const attrs = rules.allowed('connection.create', { source: element, target: reference }) as { typeIri: string; candidates: Array<{ iri: string }> };
    expect(attrs.typeIri).toBe(NAMESPACES.arch + 'Association');
    expect(attrs.candidates.map((c) => c.iri)).toEqual(['Association', 'DependsOn', 'HasPart', 'Refines'].map((t) => NAMESPACES.arch + t));
    const line = modelingOf(f).connect(element, reference, attrs)!;
    expect(line.businessObject?.kind).toBe('relationship');
    const [relationship] = f.relationships.getRelationshipsOf(payments);
    expect(relationship).toMatchObject({ sourceIri: shop, targetIri: payments, classIri: NAMESPACES.arch + 'Association' });
    expect(f.views.getLinks(f.viewIri)).toEqual([
      expect.objectContaining({ relationshipIri: relationship!.iri, targetNodeIri: node, targetElementIri: payments }),
    ]);
    expect(line.businessObject?.iri).toBe(relationship!.iri);
    f.commandStack.undo();
    expect(f.relationships.getRelationshipsOf(payments)).toEqual([]);
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    f.commandStack.redo();
    expect(f.relationships.getRelationshipsOf(payments).map((r) => r.iri)).toEqual([relationship!.iri]);
    // Taken off the view, the reference goes with its line; the relationship stays in the model (VC-8).
    (f.canvas.contextPadProvider.getContextPadEntries(registryOf(f).get(node) as never)['delete']!.action as () => void)();
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(f.relationships.getRelationshipsOf(payments).map((r) => r.iri)).toEqual([relationship!.iri]);
  });

  it('a type picked in the palette is drawn when the pair permits it; a line from a note to it stands for no relationship (VC-3)', () => {
    const { f, payments, shop } = scene();
    const node = placed(f, payments);
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'n', bounds: { x: 0, y: 700, width: 185, height: 80 } });
    f.canvas.syncFromStore();
    const [reference, element] = [registryOf(f).get(node)!, registryOf(f).get(shop)!];
    const rules = rulesOf(f);
    f.canvas.setPreferredRelationshipType(`${AM4}Serving`);
    expect(rules.allowed('connection.create', { source: element, target: reference })).toBe(false);
    f.canvas.setPreferredRelationshipType(NAMESPACES.arch + 'Refines');
    const refines = rules.allowed('connection.create', { source: reference, target: element });
    expect(refines).toMatchObject({ typeIri: NAMESPACES.arch + 'Refines' });
    // Drawn from the reference it was drawn from, where the view is referenced twice.
    const another = placed(f, payments, 300);
    f.canvas.syncFromStore();
    modelingOf(f).connect(registryOf(f).get(another), element, refines);
    expect(f.views.getLinks(f.viewIri)).toEqual([expect.objectContaining({ sourceNodeIri: another, sourceElementIri: payments, targetElementIri: shop })]);
    expect(f.store.getQuads(nn(payments), nn(NAMESPACES.arch + 'refines')).map((q) => q.object.value)).toEqual([shop]);
    f.commandStack.undo();
    f.canvas.setPreferredRelationshipType(undefined);
    const attrs = rules.allowed('connection.create', { source: registryOf(f).get(note), target: reference });
    expect(attrs).toMatchObject({ connector: true, typeIri: '' });
    modelingOf(f).connect(registryOf(f).get(note), reference, attrs);
    expect(f.views.getLinks(f.viewIri)).toEqual([expect.objectContaining({ connector: true, sourceElementIri: note, targetNodeIri: node })]);
    expect(f.relationships.getRelationshipsOf(payments)).toEqual([]);
  });

  it('made, draws its view’s relationships to what the diagram shows, in the same undo step (VC-4)', () => {
    const { f, payments, shop } = scene();
    const refines = f.relationships.createQualifiedRelationship({
      typeIri: NAMESPACES.arch + 'Refines',
      predicateIri: NAMESPACES.arch + 'refines',
      sourceIri: payments,
      targetIri: shop,
      modelIri: f.modelIri,
    }).iri;
    dragView(f, payments, rootOf(f));
    const [made] = references(f);
    expect(f.views.getLinks(f.viewIri)).toEqual([expect.objectContaining({ relationshipIri: refines, sourceNodeIri: made!.nodeIri, targetElementIri: shop })]);
    expect(registryOf(f).get(refines)?.waypoints).toBeDefined();
    f.commandStack.undo();
    expect(references(f)).toEqual([]);
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(f.relationships.getRelationshipsOf(payments).map((r) => r.iri)).toEqual([refines]);
  });

  it('dragged from the tree, asks first whether to draw its view’s relationships, as an element does (VC-4, Req 10.28)', async () => {
    const ask = vi.fn(async () => true);
    const { f, payments, shop } = scene({ confirmDrawRelationships: ask });
    const refines = f.relationships.createQualifiedRelationship({
      typeIri: NAMESPACES.arch + 'Refines',
      predicateIri: NAMESPACES.arch + 'refines',
      sourceIri: payments,
      targetIri: shop,
      modelIri: f.modelIri,
    }).iri;
    dragView(f, payments, rootOf(f), undefined, { askToDraw: true });
    const [made] = references(f);
    expect(made).toBeDefined();
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ask).toHaveBeenCalledWith({ iri: payments, relationships: [expect.objectContaining({ iri: refines })] });
    expect(f.views.getLinks(f.viewIri)).toEqual([expect.objectContaining({ relationshipIri: refines, sourceNodeIri: made!.nodeIri, targetElementIri: shop })]);
    f.commandStack.undo();
    expect(references(f)).toEqual([]);
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
  });

  it('let go in an element’s box, asks what the nesting stands for: Refines, made and shown by it; taken out, drawn as a line (VC-5)', async () => {
    const { f, payments, shop } = scene();
    dragView(f, payments, registryOf(f).get(shop), { x: 550, y: 220 });
    const [made] = references(f);
    const reference = registryOf(f).get(made!.nodeIri)!;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.service<{ isOpen(): boolean }>('popupMenu').isOpen()).toBe(true);
    const offers = f.canvas.nestMenuProvider.getPopupMenuEntries(reference) as Record<string, { label: string; description: string; action: () => void }>;
    // The core's two that nesting may draw: the view a part of the element, the view refining it.
    expect(Object.keys(offers)).toEqual(['la-nest-0', 'la-nest-1', 'la-nest-none']);
    expect([offers['la-nest-0']!.label, offers['la-nest-0']!.description]).toEqual(['Has Part', 'Shop → Payments']);
    expect([offers['la-nest-1']!.label, offers['la-nest-1']!.description]).toEqual(['Refines', 'Payments → Shop']);
    offers['la-nest-1']!.action();
    const [refines] = f.relationships.getRelationshipsOf(payments);
    expect(refines).toMatchObject({ sourceIri: payments, targetIri: shop, classIri: NAMESPACES.arch + 'Refines' });
    expect(f.store.getQuads(nn(payments), nn(NAMESPACES.arch + 'refines')).map((q) => q.object.value)).toEqual([shop]);
    // Shown by the nesting: the view's, with no line.
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(presentedIn(f, refines!.iri)).toEqual([f.viewIri]);
    // Taken out of the box: drawn as a line, in the same step as the move.
    modelingOf(f).moveElements([reference], { x: -500, y: 400 }, rootOf(f));
    expect(f.views.getLinks(f.viewIri)).toEqual([expect.objectContaining({ relationshipIri: refines!.iri, sourceNodeIri: made!.nodeIri })]);
    f.commandStack.undo();
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    f.commandStack.undo();
    expect(f.relationships.getRelationshipsOf(payments)).toEqual([]);
  });

  it('let go in an element’s box and answered Has Part, records the view as a part of the element, shown by the nesting (VC-5)', async () => {
    const { f, payments, shop } = scene();
    dragView(f, payments, registryOf(f).get(shop), { x: 550, y: 220 });
    const [made] = references(f);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const offers = f.canvas.nestMenuProvider.getPopupMenuEntries(registryOf(f).get(made!.nodeIri)!) as Record<string, { label: string; action: () => void }>;
    expect(offers['la-nest-0']!.label).toBe('Has Part');
    offers['la-nest-0']!.action();
    const [hasPart] = f.relationships.getRelationshipsOf(payments);
    expect(hasPart).toMatchObject({ sourceIri: shop, targetIri: payments, classIri: NAMESPACES.arch + 'HasPart' });
    expect(f.store.getQuads(nn(shop), nn(NAMESPACES.arch + 'hasPart')).map((q) => q.object.value)).toEqual([payments]);
    // Shown by the nesting, the part inside the whole: no line.
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
    expect(presentedIn(f, hasPart!.iri)).toEqual([f.viewIri]);
    f.commandStack.undo();
    expect(f.relationships.getRelationshipsOf(payments)).toEqual([]);
  });

  it('is selected when its view is — in the tree, by its link — and tells which reference is selected (VC-1)', () => {
    const { f, payments } = scene();
    const node = placed(f, payments);
    const second = placed(f, payments, 600);
    f.canvas.syncFromStore();
    expect(f.canvas.reveal(payments)).toBe(true);
    expect(f.canvas.selectedIris().sort()).toEqual([node, second].sort());
    expect(f.canvas.selectedReference()).toEqual({ nodeIri: expect.any(String), viewIri: payments });
    f.canvas.selectIris([second]);
    expect(f.canvas.selectedReference()).toEqual({ nodeIri: second, viewIri: payments });
    f.canvas.selectIris([]);
    expect(f.canvas.selectedReference()).toBeUndefined();
  });

  it('zooms in from an element or a relationship a view refines, drawn or not: the one opens, several are listed by name (VC-6)', () => {
    const bus = new EventBus();
    const opened: unknown[] = [];
    bus.on('open-view', (event) => void opened.push(event.detail));
    const { f, payments, shop } = scene({ eventBus: bus });
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    f.views.addElementToView(f.viewIri, api, { x: 0, y: 100, width: 120, height: 55 });
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: api, targetIri: shop }).iri;
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.syncFromStore();
    const padOf = (iri: string) => f.canvas.contextPadProvider.getContextPadEntries(registryOf(f).get(iri) as never);
    const menuOf = (iri: string) => f.canvas.contextMenuProvider.getPopupMenuEntries(registryOf(f).get(iri));
    expect(padOf(shop)['zoom-in']).toBeUndefined();
    // Payments refines Shop, with no reference to it drawn; another tool's Overview is what the line is refined into.
    const quadOf = (s: string, p: string, o: string) => DataFactory.quad(nn(s), nn(p), nn(o)) as never;
    f.store.addQuads([quadOf(payments, NAMESPACES.arch + 'refines', shop)]);
    const overview = f.views.createView('Diagram', undefined, { modelIri: f.modelIri, label: 'Overview' }).value;
    f.store.addQuads([quadOf(serving, NAMESPACES.arch + 'refinedInto', overview)]);
    expect(padOf(shop)['zoom-in']?.title).toBe('Zoom in');
    (padOf(shop)['zoom-in']!.action as (event: unknown) => void)(new MouseEvent('click'));
    expect(opened).toEqual([{ viewIri: payments }]);
    expect(menuOf(shop)['zoom-in-0']?.label).toBe('Zoom in: Payments');
    (padOf(serving)['zoom-in']!.action as (event: unknown) => void)(new MouseEvent('click'));
    expect(opened).toEqual([{ viewIri: payments }, { viewIri: overview }]);
    // Refined by two: the pad's lists them, by name, and the one picked opens.
    f.store.addQuads([quadOf(overview, NAMESPACES.arch + 'refines', shop)]);
    (padOf(shop)['zoom-in']!.action as (event: unknown) => void)(new MouseEvent('click'));
    expect(f.service<{ isOpen(): boolean }>('popupMenu').isOpen()).toBe(true);
    const listed = f.canvas.zoomMenuProvider.getPopupMenuEntries(registryOf(f).get(shop)) as Record<string, { label: string; action: () => void }>;
    expect(Object.values(listed).map((entry) => entry.label)).toEqual(['Overview', 'Payments']);
    listed['la-zoom-0']!.action();
    expect(opened.at(-1)).toEqual({ viewIri: overview });
    expect(f.service<{ isOpen(): boolean }>('popupMenu').isOpen()).toBe(false);
    expect(Object.values(menuOf(shop)).map((entry) => entry.label).filter((label) => label.startsWith('Zoom in'))).toEqual([
      'Zoom in: Overview',
      'Zoom in: Payments',
    ]);
  });

  it('is deleted as any figure — its pad, its menu — its view leaving the holder with its last reference there; undo brings both back (VR-9)', () => {
    const { f, payments } = scene();
    const first = placed(f, payments);
    const second = placed(f, payments, 600);
    f.canvas.syncFromStore();
    (f.canvas.contextPadProvider.getContextPadEntries(registryOf(f).get(first) as never)['delete']!.action as () => void)();
    expect(presentedIn(f, payments)).toEqual([f.viewIri]);
    f.canvas.contextMenuProvider.getPopupMenuEntries(registryOf(f).get(second))['delete']!.action(undefined);
    expect(references(f)).toEqual([]);
    expect(presentedIn(f, payments)).toEqual([]);
    f.commandStack.undo();
    expect(presentedIn(f, payments)).toEqual([f.viewIri]);
    expect(references(f).map((n) => n.nodeIri)).toEqual([second]);
  });
});

describe('an element placed more than once in a view', () => {
  const SERVING = `${AM4}Serving`;
  type El = {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    waypoints?: unknown;
    source?: El;
    businessObject?: { iri: string; nodeIri?: string; label?: string; typeIri?: string };
  };
  const registryOf = (f: ReturnType<typeof mount>) =>
    f.service<{ get(id: string): El | undefined; getAll(): El[] }>('elementRegistry');
  const placementsOf = (f: ReturnType<typeof mount>, iri: string) =>
    registryOf(f).getAll().filter((e) => !e.waypoints && e.businessObject?.iri === iri);
  const modelingOf = (f: ReturnType<typeof mount>) =>
    f.service<{
      createShape(s: unknown, p: unknown, parent: unknown): El;
      moveElements(e: unknown[], d: unknown, target?: unknown): void;
      removeElements(e: unknown[]): void;
      connect(s: unknown, t: unknown, attrs: unknown): El | undefined;
    }>('modeling');
  const rootOf = (f: ReturnType<typeof mount>) => f.service<{ getRootElement(): El }>('canvas').getRootElement();
  /** API (placed twice from the store) and Web, API serving Web. */
  const twice = () => {
    const f = mount();
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const first = f.views.addElementToView(f.viewIri, api, { x: 100, y: 100, width: 120, height: 55 });
    const second = f.views.addElementToView(f.viewIri, api, { x: 100, y: 400, width: 120, height: 55 }, { another: true });
    const webNode = f.views.addElementToView(f.viewIri, web, { x: 500, y: 400, width: 120, height: 55 });
    f.canvas.syncFromStore();
    return { f, api, web, first, second, webNode };
  };

  it('is drawn once a placement, each its node; a line joins the placements its link names', () => {
    const { f, api, web, first, second, webNode } = twice();
    const serving = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    f.views.addRelationshipToView(f.viewIri, serving, undefined, { sourceNodeIri: second, targetNodeIri: webNode });
    f.canvas.syncFromStore();
    const placed = placementsOf(f, api);
    expect(placed.map((p) => p.businessObject?.nodeIri).sort()).toEqual(f.views.getNodes(f.viewIri).filter((n) => n.elementIri === api).map((n) => n.nodeIri).sort());
    // The element's IRI keys its first placement as the kernel reads the view — by node IRI (DD-45) — the other its
    // node: which one that is depends on the nodes' random IRIs, not on the order they were added in.
    const [, later] = [first, second].sort();
    expect(placed.map((p) => p.id).sort()).toEqual([api, later].sort());
    expect(registryOf(f).get(serving)?.source?.businessObject?.nodeIri).toBe(second);
  });

  it('one placement selected, the others are marked, not selected — as the selection, and the placements, change (Req 3.14)', () => {
    const { f, api, web, first, second } = twice();
    const third = f.views.addElementToView(f.viewIri, api, { x: 300, y: 250, width: 120, height: 55 }, { another: true });
    f.canvas.syncFromStore();
    const at = (node: string) => placementsOf(f, api).find((p) => p.businessObject?.nodeIri === node)!;
    const [one, two, three] = [at(first), at(second), at(third)];
    const [webShape] = placementsOf(f, web);
    const selection = f.service<{ select(e: unknown): void; get(): El[] }>('selection');
    const canvas = f.service<{ hasMarker(e: unknown, m: string): boolean }>('canvas');
    const marked = () => [one, two, three, webShape].map((shape) => registryOf(f).get(shape!.id) === shape && canvas.hasMarker(shape, SAME_CONCEPT_MARKER));

    selection.select(one);
    expect(selection.get()).toEqual([one]);
    expect(marked()).toEqual([false, true, true, false]);
    // Two of them selected: the third alone marked.
    selection.select([one, two]);
    expect(marked()).toEqual([false, false, true, false]);
    // Every placement selected, as the tree selects the element: none left to mark.
    f.canvas.selectIris([api]);
    expect(marked()).toEqual([false, false, false, false]);
    // Something else selected, or nothing: no mark.
    selection.select(one);
    selection.select(webShape);
    expect(marked()).toEqual([false, false, false, false]);
    selection.select(one);
    selection.select([]);
    expect(marked()).toEqual([false, false, false, false]);

    // A placement taken away, and given back by undo: marked again.
    selection.select(one);
    modelingOf(f).removeElements([three]);
    expect(placementsOf(f, api)).toHaveLength(2);
    expect(canvas.hasMarker(two, SAME_CONCEPT_MARKER)).toBe(true);
    f.commandStack.undo();
    const back = at(third);
    expect(canvas.hasMarker(back, SAME_CONCEPT_MARKER)).toBe(true);
    // One made from the store while one is selected — a collaborator's — is marked too.
    const fourth = f.views.addElementToView(f.viewIri, api, { x: 700, y: 250, width: 120, height: 55 }, { another: true });
    f.canvas.syncFromStore();
    expect(canvas.hasMarker(at(fourth), SAME_CONCEPT_MARKER)).toBe(true);
    expect(selection.get()).toEqual([one]);
  });

  it('dragged in again, it gets another placement, with no lines of its own; undo takes that one back', () => {
    const f = mount();
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    f.views.addElementToView(f.viewIri, api, { x: 100, y: 100, width: 120, height: 55 });
    f.views.addElementToView(f.viewIri, web, { x: 500, y: 100, width: 120, height: 55 });
    const serving = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    f.views.addRelationshipToView(f.viewIri, serving);
    f.canvas.syncFromStore();

    const shape = f.service<{ createShape(a: Record<string, unknown>): El }>('elementFactory').createShape({
      id: api,
      width: 120,
      height: 55,
      businessObject: { iri: api, typeIri: COMPONENT, label: 'API', kind: 'element', placeExisting: true },
    });
    modelingOf(f).createShape(shape, { x: 160, y: 450 }, rootOf(f));
    expect(placementsOf(f, api)).toHaveLength(2);
    expect(shape.id).toBe(shape.businessObject?.nodeIri);
    expect(f.views.getNodes(f.viewIri).filter((n) => n.elementIri === api)).toHaveLength(2);
    expect(f.views.getLinks(f.viewIri)).toHaveLength(1);

    f.commandStack.undo();
    expect(placementsOf(f, api)).toHaveLength(1);
    expect(f.views.getNodes(f.viewIri).filter((n) => n.elementIri === api)).toHaveLength(1);
  });

  it('each placement moves on its own, and is deleted on its own: the element leaves the view with its last', () => {
    const { f, api, first, second } = twice();
    const secondShape = placementsOf(f, api).find((p) => p.businessObject?.nodeIri === second)!;
    modelingOf(f).moveElements([secondShape], { x: 50, y: 0 });
    expect(f.views.getNode(f.viewIri, second)?.bounds.x).toBe(150);
    expect(f.views.getNode(f.viewIri, first)?.bounds.x).toBe(100);

    modelingOf(f).removeElements([secondShape]);
    expect(f.views.getNodes(f.viewIri).filter((n) => n.elementIri === api).map((n) => n.nodeIri)).toEqual([first]);
    expect(f.views.viewsContaining(api)).toContain(f.viewIri);
    f.commandStack.undo();
    expect(f.views.getNodes(f.viewIri).filter((n) => n.elementIri === api)).toHaveLength(2);

    for (const placement of placementsOf(f, api)) modelingOf(f).removeElements([placement]);
    expect(f.views.viewsContaining(api)).not.toContain(f.viewIri);
  });

  it('a line drawn from a placement is drawn from it', () => {
    const { f, api, web, second } = twice();
    const secondShape = placementsOf(f, api).find((p) => p.businessObject?.nodeIri === second)!;
    const serving = palette.relationshipTypes.find((t) => t.iri === SERVING)!;
    modelingOf(f).connect(secondShape, placementsOf(f, web)[0], { typeIri: serving.iri, unqualifiedPredicateIri: serving.unqualifiedPredicateIri });
    const [link] = f.views.getLinks(f.viewIri);
    expect(link?.sourceNodeIri).toBe(second);
  });

  it('selected, every placement is; renamed or retyped, every placement shows it', async () => {
    const { f, api } = twice();
    f.canvas.reveal(api);
    expect(f.service<{ get(): El[] }>('selection').get().map((e) => e.businessObject?.nodeIri).length).toBe(2);

    f.elements.updateProperty(api, NAMESPACES.skos + 'prefLabel', DataFactory.literal('Gateway', 'en') as never);
    f.canvas.syncFromStore();
    expect(placementsOf(f, api).map((p) => p.businessObject?.label)).toEqual(['Gateway', 'Gateway']);

    await f.canvas.retypeElement(api, `${AM4}ApplicationInterface`);
    expect(placementsOf(f, api).map((p) => p.businessObject?.typeIri)).toEqual([`${AM4}ApplicationInterface`, `${AM4}ApplicationInterface`]);

    // Renamed on the canvas, on one placement: both show it, and undo takes both back.
    f.service<{ execute(c: string, ctx: unknown): void }>('commandStack').execute('rdf.element.relabel', { element: placementsOf(f, api)[0], label: 'Edge' });
    expect(placementsOf(f, api).map((p) => p.businessObject?.label)).toEqual(['Edge', 'Edge']);
    f.commandStack.undo();
    expect(placementsOf(f, api).map((p) => p.businessObject?.label)).toEqual(['Gateway', 'Gateway']);
  });
});

describe('an element typed with classes beside its type (Req 2.28)', () => {
  it('changes type by its type, drawn in the view or not: the type is replaced, the classes beside it stay', async () => {
    const K = 'https://example.org/depot/kinds#';
    const BESIDE = [`${K}Inspected`, 'https://warehouse.example.org/kinds#Insured'];
    const RDF_TYPE = nn(NAMESPACES.rdf + 'type');
    // As la-gram describes a concept, by the classes the model declares too.
    let closure = typeClosure(base);
    const f = mount({ describeElement: (iri) => describeCanvasConcept(base, iri, closure) });
    // Inspected is under more classes than any element type is.
    f.store.addQuads(
      ['Checked', 'Dated', 'Signed', 'Filed', 'Stamped', 'Listed', 'Kept'].map(
        (above) => DataFactory.quad(nn(`${K}Inspected`), nn(NAMESPACES.rdfs + 'subClassOf'), nn(K + above)) as never,
      ),
    );
    const typed = (label: string) => {
      const iri = f.elements.createElement(`${AM4}Equipment`, f.modelIri, { label }).value;
      f.store.addQuads(BESIDE.map((beside) => DataFactory.quad(nn(iri), RDF_TYPE, nn(beside)) as never));
      return iri;
    };
    const [drawn, listed] = [typed('Scanner'), typed('Scales')];
    closure = typeClosure(base);
    expect(closure(`${K}Inspected`).length).toBeGreaterThan(closure(`${AM4}Equipment`).length);
    f.views.addElementToView(f.viewIri, drawn, { x: 100, y: 100, width: 120, height: 55 });
    f.canvas.showView(f.viewIri);
    const typesOf = (iri: string) => f.store.getQuads(nn(iri), RDF_TYPE).map((q) => q.object.value).sort();

    await f.canvas.retypeElement(drawn, `${AM4}Facility`);
    expect(typesOf(drawn)).toEqual([...BESIDE, `${AM4}Facility`].sort());
    expect(f.canvas.getElement(drawn)?.typeIri).toBe(`${AM4}Facility`);
    f.commandStack.undo();
    expect(typesOf(drawn)).toEqual([...BESIDE, `${AM4}Equipment`].sort());
    expect(f.canvas.getElement(drawn)?.typeIri).toBe(`${AM4}Equipment`);

    // In no view: changed in the model, the same.
    await f.canvas.retypeElement(listed, `${AM4}Facility`);
    expect(typesOf(listed)).toEqual([...BESIDE, `${AM4}Facility`].sort());
  });
});

describe('a line’s outline along the line (Req 11.14)', () => {
  type El = { id: string; waypoints?: Array<{ x: number; y: number }> };

  it('linePath: through the points in their order', () => {
    expect(linePath([{ x: 0, y: 0 }, { x: 10, y: 5 }, { x: 10, y: 40 }])).toBe('M 0 0 L 10 5 L 10 40');
  });

  it('is a path through the line’s waypoints, not the box around them, and follows the line as it changes', () => {
    const f = mount();
    const a = f.createOnCanvas(COMPONENT, 'A', { x: 100, y: 100 });
    const b = f.createOnCanvas(COMPONENT, 'B', { x: 400, y: 300 });
    const serving = f.relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, sourceIri: a, targetIri: b }).iri;
    f.canvas.drawExistingRelationship(serving);
    const registry = f.service<{ get(id: string): El; getGraphics(e: El): SVGElement }>('elementRegistry');
    const line = registry.get(serving);
    const outline = () => registry.getGraphics(line).querySelectorAll('.djs-outline');
    // One outline, a path along the diagonal: no rectangle, nor its sizes.
    expect(outline()).toHaveLength(1);
    const path = outline()[0]!;
    expect(path.localName).toBe('path');
    expect(path.getAttribute('d')).toBe(linePath(line.waypoints!));
    expect(['x', 'y', 'width', 'height'].map((name) => path.getAttribute(name))).toEqual([null, null, null, null]);
    expect(path.getAttribute('fill')).toBe('none');

    // An end moved: the line, and its outline, follow.
    const before = path.getAttribute('d');
    f.service<{ moveElements(e: unknown[], d: unknown): void }>('modeling').moveElements([registry.get(b)], { x: 0, y: 120 });
    expect(outline()).toHaveLength(1);
    expect(outline()[0]!.getAttribute('d')).toBe(linePath(registry.get(serving).waypoints!));
    expect(outline()[0]!.getAttribute('d')).not.toBe(before);
    // An export leaves it out, as every outline.
    expect(new DOMParser().parseFromString(f.canvas.toSvg(), 'image/svg+xml').querySelectorAll('.djs-outline')).toHaveLength(0);
  });
});

describe('a relationship drawn more than once in a view', () => {
  const SERVING = `${AM4}Serving`;
  type El = {
    id: string;
    waypoints?: unknown;
    source?: El;
    target?: El;
    businessObject?: { iri: string; nodeIri?: string; linkIri?: string; label?: string; typeIri?: string };
  };
  type Entries = Record<string, { label: string; action(): void }>;
  const registryOf = (f: ReturnType<typeof mount>) => f.service<{ getAll(): El[] }>('elementRegistry');
  const linesOf = (f: ReturnType<typeof mount>, iri: string) => registryOf(f).getAll().filter((e) => e.waypoints && e.businessObject?.iri === iri);
  const placementsOf = (f: ReturnType<typeof mount>, iri: string) =>
    registryOf(f).getAll().filter((e) => !e.waypoints && e.businessObject?.iri === iri);
  /** API placed twice, Web once; API serves Web, drawn from API's first placement. */
  const scene = () => {
    const f = mount();
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const first = f.views.addElementToView(f.viewIri, api, { x: 100, y: 100, width: 120, height: 55 });
    const second = f.views.addElementToView(f.viewIri, api, { x: 100, y: 400, width: 120, height: 55 }, { another: true });
    const webNode = f.views.addElementToView(f.viewIri, web, { x: 500, y: 250, width: 120, height: 55 });
    const serving = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    f.views.addRelationshipToView(f.viewIri, serving, undefined, { sourceNodeIri: first, targetNodeIri: webNode });
    f.canvas.syncFromStore();
    const at = (node: string) => placementsOf(f, api).find((p) => p.businessObject?.nodeIri === node)!;
    return { f, api, web, first, second, webNode, serving, at };
  };
  const drawFrom = (f: ReturnType<typeof mount>, from: El, to: El) => {
    const type = palette.relationshipTypes.find((t) => t.iri === SERVING)!;
    return f
      .service<{ connect(s: unknown, t: unknown, attrs: unknown): El | undefined }>('modeling')
      .connect(from, to, { typeIri: type.iri, unqualifiedPredicateIri: type.unqualifiedPredicateIri });
  };

  it('drawn from the other placement, the relationship the model has is offered — and drawn again there, undoably', async () => {
    const { f, api, web, second, serving, at } = scene();
    expect(drawFrom(f, at(second), placementsOf(f, web)[0]!)).toBeUndefined();
    await Promise.resolve();
    const entries = Object.values(f.canvas.reuseMenuProvider.getPopupMenuEntries(undefined) as Entries);
    entries.find((e) => e.label === 'Use the existing Serving')!.action();

    expect(f.relationships.getRelationshipsOf!(api).filter((r) => r.classIri === SERVING)).toHaveLength(1);
    expect(linesOf(f, serving)).toHaveLength(2);
    const links = f.views.getLinks(f.viewIri).filter((l) => l.relationshipIri === serving);
    expect(links.map((l) => l.sourceNodeIri)).toContain(second);
    f.commandStack.undo();
    expect(linesOf(f, serving)).toHaveLength(1);
    expect(f.views.getLinks(f.viewIri)).toHaveLength(1);
  });

  it('one of its lines selected, the others are marked, not selected (Req 3.14)', () => {
    const { f, web, second, serving } = scene();
    f.canvas.drawExistingRelationship(serving, {
      source: placementsOf(f, f.views.getNode(f.viewIri, second)!.elementIri).find((p) => p.businessObject?.nodeIri === second) as never,
      target: placementsOf(f, web)[0] as never,
    });
    const [a, b] = linesOf(f, serving);
    const selection = f.service<{ select(e: unknown): void; get(): El[] }>('selection');
    const canvas = f.service<{ hasMarker(e: unknown, m: string): boolean }>('canvas');
    selection.select(a);
    expect(selection.get()).toEqual([a]);
    expect([canvas.hasMarker(a, SAME_CONCEPT_MARKER), canvas.hasMarker(b, SAME_CONCEPT_MARKER)]).toEqual([false, true]);
    selection.select([]);
    expect(canvas.hasMarker(b, SAME_CONCEPT_MARKER)).toBe(false);
  });

  it('between the same placements again, nothing is asked: that is another relationship', () => {
    const { f, web, first, serving, at } = scene();
    expect(drawFrom(f, at(first), placementsOf(f, web)[0]!)).toBeDefined();
    expect(f.canvas.reuseMenuProvider.pending).toBeUndefined();
    expect(linesOf(f, serving)).toHaveLength(1);
  });

  it('each line is its own: deleted on its own, the relationship leaving the view with its last; reopened, each between its placements', () => {
    const { f, web, second, webNode, serving } = scene();
    f.canvas.drawExistingRelationship(serving, { source: placementsOf(f, f.views.getNode(f.viewIri, second)!.elementIri).find((p) => p.businessObject?.nodeIri === second) as never, target: placementsOf(f, web)[0] as never });
    expect(linesOf(f, serving)).toHaveLength(2);

    const other = f.views.createView('Diagram', undefined, { modelIri: f.modelIri }).value;
    f.canvas.showView(other);
    f.canvas.showView(f.viewIri);
    const lines = linesOf(f, serving);
    expect(lines.map((l) => l.source?.businessObject?.nodeIri).sort()).toEqual(
      f.views.getLinks(f.viewIri).map((l) => l.sourceNodeIri).sort(),
    );
    expect(lines.every((l) => l.target?.businessObject?.nodeIri === webNode)).toBe(true);

    const modeling = f.service<{ removeElements(e: unknown[]): void }>('modeling');
    modeling.removeElements([lines.find((l) => l.source?.businessObject?.nodeIri === second)]);
    expect(f.views.getLinks(f.viewIri).filter((l) => l.relationshipIri === serving)).toHaveLength(1);
    expect(f.views.viewsContaining(serving)).toContain(f.viewIri);
    modeling.removeElements(linesOf(f, serving));
    expect(f.views.viewsContaining(serving)).not.toContain(f.viewIri);
  });

  it('selected, every line is; renamed on one line, every line shows it', () => {
    const { f, web, second, serving, at } = scene();
    f.canvas.drawExistingRelationship(serving, { source: at(second) as never, target: placementsOf(f, web)[0] as never });
    f.canvas.reveal(serving);
    expect(f.service<{ get(): El[] }>('selection').get().filter((e) => e.waypoints)).toHaveLength(2);
    f.service<{ execute(c: string, ctx: unknown): void }>('commandStack').execute('rdf.element.relabel', { element: linesOf(f, serving)[0], label: 'Calls' });
    expect(linesOf(f, serving).map((l) => l.businessObject?.label)).toEqual(['Calls', 'Calls']);
  });
});

describe('no relationship from an element to itself (Req 4.25)', () => {
  const SERVING = `${AM4}Serving`;
  type El = { id: string; waypoints?: unknown; businessObject?: { iri: string; nodeIri?: string } };
  const registryOf = (f: ReturnType<typeof mount>) => f.service<{ get(id: string): El | undefined; getAll(): El[] }>('elementRegistry');
  const placementsOf = (f: ReturnType<typeof mount>, iri: string) =>
    registryOf(f).getAll().filter((e) => !e.waypoints && e.businessObject?.iri === iri);
  /** API placed twice — the second big enough to hold the first — and Web once. */
  const scene = () => {
    const f = mount();
    const api = f.elements.createElement(COMPONENT, f.modelIri, { label: 'API' }).value;
    const web = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web' }).value;
    const first = f.views.addElementToView(f.viewIri, api, { x: 100, y: 100, width: 120, height: 55 });
    const second = f.views.addElementToView(f.viewIri, api, { x: 100, y: 400, width: 320, height: 220 }, { another: true });
    f.views.addElementToView(f.viewIri, web, { x: 600, y: 100, width: 120, height: 55 });
    f.canvas.syncFromStore();
    const at = (node: string) => placementsOf(f, api).find((p) => p.businessObject?.nodeIri === node)!;
    return { f, api, web, first: at(first), second: at(second), webShape: placementsOf(f, web)[0]! };
  };
  const rulesOf = (f: ReturnType<typeof mount>) => f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
  const modelingOf = (f: ReturnType<typeof mount>) =>
    f.service<{
      connect(s: unknown, t: unknown, attrs?: unknown): El | undefined;
      moveElements(e: unknown[], d: unknown, target?: unknown): void;
    }>('modeling');

  it('the rules refuse a line from a placement to itself, or to another placement of its element; modeling makes none', () => {
    const { f, api, first, second, webShape } = scene();
    expect(rulesOf(f).allowed('connection.create', { source: first, target: first })).toBe(false);
    expect(rulesOf(f).allowed('connection.create', { source: first, target: second })).toBe(false);
    expect(rulesOf(f).allowed('connection.create', { source: first, target: webShape })).toBeTruthy();
    // Asked for with a type, as a menu asks: nothing either.
    const serving = palette.relationshipTypes.find((t) => t.iri === SERVING)!;
    expect(modelingOf(f).connect(first, second, { typeIri: serving.iri, unqualifiedPredicateIri: serving.unqualifiedPredicateIri })).toBeUndefined();
    expect(modelingOf(f).connect(second, second)).toBeUndefined();
    expect(f.relationships.getRelationshipsOf!(api)).toEqual([]);
    expect(f.views.getLinks(f.viewIri)).toEqual([]);
  });

  it('an end moved onto another placement of the element at the other end is refused', () => {
    const { f, api, web, first, second } = scene();
    const serving = f.relationships.createQualifiedRelationship({ typeIri: SERVING, sourceIri: api, targetIri: web }).iri;
    f.canvas.drawExistingRelationship(serving);
    const line = registryOf(f).getAll().find((e) => e.waypoints && e.businessObject?.iri === serving)!;
    expect(rulesOf(f).allowed('connection.reconnect', { connection: line, source: first, target: second })).toBe(false);
  });

  it('two placements of one element selected have no Connect these two…', () => {
    const { f, first, second, webShape } = scene();
    const popupMenu = f.service<{ isEmpty(target: unknown, id: string): boolean }>('popupMenu');
    expect(popupMenu.isEmpty([first, second], PAIR_CONNECT_MENU_ID)).toBe(true);
    expect(popupMenu.isEmpty([first, webShape], PAIR_CONNECT_MENU_ID)).toBe(false);
  });

  it('moved into another placement of itself, it offers nothing the nesting may stand for', async () => {
    const { f, first, second, webShape } = scene();
    const offered = () => Object.values(f.canvas.nestMenuProvider.getPopupMenuEntries(undefined) as Record<string, { label: string; action(): void }>);
    // Web moved in: what the nesting may stand for is offered…
    modelingOf(f).moveElements([webShape], { x: -440, y: 320 }, second);
    await Promise.resolve();
    expect(offered().map((e) => e.label)).toContain('Composition');
    offered().find((e) => e.label === 'None')!.action();
    // …API, nothing.
    modelingOf(f).moveElements([first], { x: 60, y: 380 }, second);
    await Promise.resolve();
    expect(offered()).toEqual([]);
    expect(f.service<{ isOpen(): boolean }>('popupMenu').isOpen()).toBe(false);
  });
});

describe('the canvas of the pane not in use (Req 24; split view SV-DD-2)', () => {
  it('takes no keys, follows none of the events about the open view, says nothing of its selection — and does again in use', () => {
    const bus = new EventBus();
    const said: unknown[] = [];
    bus.on('selection-changed', (event) => void said.push(event.detail));
    const f = mount({ eventBus: bus });
    const keyboard = f.service<{ getBinding(): unknown }>('keyboard');
    expect(keyboard.getBinding()).toBe(document);
    const drawn = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Drawn' }).value;
    f.views.addElementToView(f.viewIri, drawn, { x: 0, y: 0, width: 120, height: 55 });
    f.canvas.syncFromStore();
    said.length = 0;

    f.canvas.setInUse(false);
    expect(f.canvas.isInUse()).toBe(false);
    expect(keyboard.getBinding()).toBeFalsy();
    // Another view's palette drop, a delete from another view: not this canvas's.
    bus.emit('element-created', { iri: 'urn:x:elsewhere', typeIri: COMPONENT, bounds: { x: 300, y: 0, width: 120, height: 55 } });
    bus.emit('element-deleted', { iri: drawn });
    expect(f.canvas.getElement('urn:x:elsewhere')).toBeUndefined();
    expect(f.canvas.getElement(drawn)).toBeDefined();
    f.canvas.selectIris([drawn]);
    expect(said).toEqual([]);

    f.canvas.setInUse(true);
    expect(keyboard.getBinding()).toBe(document);
    f.canvas.selectIris([]);
    expect(said).toHaveLength(1);
  });

  it('takes its listeners off the app event bus when destroyed: a pane closed leaves nothing behind', () => {
    const bus = new EventBus();
    const f = mount({ eventBus: bus });
    const listening = () =>
      (['element-created', 'element-deleted', 'element-updated', 'relationship-created', 'relationship-deleted'] as const).map(
        (type) => (bus as unknown as { listeners: Map<string, Set<unknown>> }).listeners.get(type)?.size ?? 0,
      );
    expect(listening()).toEqual([1, 1, 1, 1, 1]);
    f.canvas.destroy();
    mounted = undefined;
    expect(listening()).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('a relationship’s type changed from outside the canvas (Req 4.23)', () => {
  it('offers the types its ends permit, best first, and changes to one of them only — in place, its IRI kept', () => {
    const f = mount();
    const actor = f.elements.createElement(ACTOR, f.modelIri, { label: 'Clerk' }).value;
    const component = f.elements.createElement(COMPONENT, f.modelIri, { label: 'Web shop' }).value;
    const serving = `${AM4}Serving`;
    const rel = f.relationships.createQualifiedRelationship!({ typeIri: serving, sourceIri: component, targetIri: actor, modelIri: f.modelIri }).iri;
    const offered = f.canvas.relationshipTypeChoices(rel).map((t) => t.iri);
    expect(offered).toContain(serving);
    expect(offered).toEqual(f.relationships.getValidRelationships(COMPONENT, ACTOR).map((t) => t.iri));
    // Not drawn: in the store. A type the ends do not permit is refused, nothing changed.
    expect(f.canvas.retypeRelationship(rel, `${AM4}Specialization`)).toBe(false);
    expect(f.relationships.getRelationship!(rel)?.classIri).toBe(serving);
    const other = offered.find((iri) => iri !== serving)!;
    expect(f.canvas.retypeRelationship(rel, other)).toBe(true);
    expect(f.relationships.getRelationship!(rel)).toMatchObject({ iri: rel, classIri: other, sourceIri: component, targetIri: actor });
    // Its own type again: nothing to do.
    expect(f.canvas.retypeRelationship(rel, other)).toBe(false);
    // Recorded on the open view's undo stack.
    f.commandStack.undo();
    expect(f.relationships.getRelationship!(rel)?.classIri).toBe(serving);
    // No relationship of that IRI (a bare triple has none): nothing offered.
    expect(f.canvas.relationshipTypeChoices('urn:x:no-such-relationship')).toEqual([]);
  });
});
