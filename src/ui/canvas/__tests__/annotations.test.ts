// @vitest-environment jsdom

/**
 * Annotations on the canvas (core-vis 0.13's overlays; AL-1 to AL-3, AL-5, AL-10, AL-14, AL-15), against the real
 * managers and the bundled ArchiMate 4.0 metamodel: what is in an overlay drawn above the diagram's shapes and lines; a
 * line on a line drawn, in the overlay and out of it; the overlay's highlights laid over the diagram; all of it left
 * out, and drawn again, by the *Annotations* switch; a collaborator's figure taken into the overlay drawn above. Then
 * the making of them: a note and a line drawn where *Draw in* says, the model's overlay made with the first; a drag
 * dropped into its own layer only; a figure moved into the annotations and out by the right-click menu.
 *
 * Several overlays: the order they are drawn in, each hidden by itself, an annotation whose overlay is not in the model,
 * and undo and redo of what is hidden (Req 3.51).
 *
 * The tests also cover the *Annotations* module switched off. The canvas then draws no annotation and no highlight,
 * and offers no action on them (Req 3.50). A line that was not drawn when it was copied is never pasted as part of the
 * diagram.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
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
import { deleteOverlayChange, newOverlayChange, overlaysOf, renameOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { newNamedStyleChange, newStyleSetChange } from '@linked.archi/kernel/model-manager/style-sets.js';
import type { ContextMenuAction } from '../rdf-context-menu-provider.js';
import { NEW_OVERLAY, hasLooseAnnotations } from '../annotating.js';
import { HIGHLIGHTER } from '../../figure-bar.js';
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
  businessObject?: {
    iri?: string;
    nodeIri?: string;
    linkIri?: string;
    kind?: string;
    overlay?: string;
    appearance?: Record<string, unknown>;
    highlight?: Record<string, unknown>;
  };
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
  return { canvas, store, views, modelIri, viewIri, overlay: overlay.iri, shopNode, servingLine, diagramNote, diagramNoteLine, group, note, toShop, toLine, drawnOf, runs, named, painted };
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

  it('draws the overlays a host names alone, their highlights with them — none, one, or every one (AL-8)', () => {
    const f = mount();
    const workshop = newOverlayChange(f.store, f.modelIri, 'Workshop');
    f.store.addQuads(workshop.add);
    const idea = f.views.addFigure(f.viewIri, { kind: 'note', text: 'An idea', bounds: { x: 600, y: 300, width: 120, height: 40 }, overlay: workshop.iri });
    f.views.setOverlayAppearance(f.viewIri, f.shopNode, workshop.iri, { fillColor: '#e6f4ea' });
    f.canvas.syncFromStore();
    const look = (iri: string) => f.drawnOf(iri)?.businessObject?.appearance ?? {};
    const drawn = () => [f.group, f.note, f.toShop, idea].filter((iri) => f.drawnOf(iri)).map((iri) => (iri === idea ? 'idea' : iri === f.toShop ? 'to shop' : iri === f.note ? 'note' : 'group'));

    f.canvas.setOverlaysShown([workshop.iri]);
    expect(drawn()).toEqual(['idea']);
    // Workshop's highlight alone: Board's line colour is not laid over Web shop.
    expect(look(f.shopNode)).toMatchObject({ fillColor: '#e6f4ea' });
    expect(look(f.shopNode).lineColor).toBeUndefined();
    expect(f.canvas.annotationsShown()).toBe(false);

    f.canvas.setOverlaysShown([]);
    expect(drawn()).toEqual([]);
    expect(look(f.shopNode).fillColor).toBeUndefined();

    f.canvas.setOverlaysShown('all');
    expect(drawn()).toEqual(['group', 'note', 'to shop', 'idea']);
    expect(f.canvas.annotationsShown()).toBe(true);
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

  it('draws no annotation and no highlight while the Annotations module is off, whatever the Annotations switch or the host asks for, and does not change the model (Req 3.50)', () => {
    const f = mount();
    const look = (iri: string) => f.drawnOf(iri)?.businessObject?.appearance ?? {};
    expect([f.canvas.annotatingOn(), f.canvas.annotationsShown()]).toEqual([true, true]);

    f.canvas.setAnnotating(false);
    expect([f.canvas.annotatingOn(), f.canvas.annotationsShown()]).toEqual([false, false]);
    // No annotation and no highlight is drawn, found by a search or exported. The diagram's own note and the line from
    // that note are still drawn.
    expect([f.group, f.note, f.toShop, f.toLine].map((iri) => f.drawnOf(iri))).toEqual([undefined, undefined, undefined, undefined]);
    expect([look(f.shopNode).fillColor, look(f.servingLine).lineColor]).toEqual([undefined, undefined]);
    expect([f.named(0), f.named(1), f.named(2), f.named(3)]).toEqual([['diagram note', 'payments', 'shop'], ['diagram note line', 'serving'], [], []]);
    expect(f.canvas.search('Ask about cost').count).toBe(0);
    f.canvas.endSearch();
    expect(f.canvas.toSvg()).not.toContain('Ask about cost');

    // While the module is off, the *Annotations* switch and the overlays named by a host change nothing.
    f.canvas.setAnnotationsShown(false);
    f.canvas.setAnnotationsShown(true);
    f.canvas.setOverlaysShown([f.overlay]);
    expect([f.drawnOf(f.group), look(f.shopNode).fillColor, f.canvas.annotationsShown()]).toEqual([undefined, undefined, false]);
    // The model is unchanged, because switching the module off changes only what is drawn.
    expect(f.views.getNodes(f.viewIri).filter((n) => n.overlay)).toHaveLength(2);
    expect(Object.keys(f.views.getNode(f.viewIri, f.shopNode)?.overlayAppearances ?? {})).toEqual([f.overlay]);

    // When the module is on again, the canvas draws the overlays named last: first the one overlay, then all of them.
    f.canvas.setAnnotating(true);
    expect(look(f.shopNode)).toMatchObject({ fillColor: '#fce8e6', lineColor: '#d93025' });
    expect(f.named(3)).toEqual(['to line', 'to shop']);
    expect(inOrder(f.runs())).toBe(true);
    expect(f.canvas.annotationsShown()).toBe(false);
    f.canvas.setOverlaysShown('all');
    expect(f.canvas.annotationsShown()).toBe(true);
    expect(f.canvas.toSvg()).toContain('Ask about cost');

    // A canvas that is not visible is told with `redraw` false. It keeps its drawing until the next `syncFromStore()`.
    f.canvas.setAnnotating(false, false);
    expect([f.canvas.annotatingOn(), Boolean(f.drawnOf(f.note))]).toEqual([false, true]);
    f.canvas.syncFromStore();
    expect(f.drawnOf(f.note)).toBeUndefined();
    f.canvas.setAnnotating(true, false);
    expect([f.canvas.annotatingOn(), f.drawnOf(f.note)]).toEqual([true, undefined]);
    f.canvas.syncFromStore();
    expect(Boolean(f.drawnOf(f.note))).toBe(true);
  });
});

/**
 * A model nobody has annotated: Web shop serving Payments, the diagram's note on that line, a group *Back office*
 * holding Ledger, and an empty group *Ideas* to drop into. The right-click menu's actions and the notices are
 * recorded.
 */
function mountPlain() {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const relationships = new OxigraphRelationshipManager(store);
  const views = new OxigraphViewManager(store);
  const session = new ModelSession(store, elements, views);
  const { modelIri, viewIri } = session.newModel({ label: 'Plain' });
  const shop = elements.createElement(COMPONENT, modelIri, { label: 'Web shop' }).value;
  const payments = elements.createElement(COMPONENT, modelIri, { label: 'Payments' }).value;
  const ledger = elements.createElement(COMPONENT, modelIri, { label: 'Ledger' }).value;
  const shopNode = views.addElementToView(viewIri, shop, { x: 0, y: 0, width: 120, height: 55 });
  const paymentsNode = views.addElementToView(viewIri, payments, { x: 400, y: 0, width: 120, height: 55 });
  const serving = relationships.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: shop, targetIri: payments }).iri;
  const servingLine = views.addRelationshipToView(viewIri, serving)!;
  const diagramNote = views.addFigure(viewIri, { kind: 'note', text: 'Settled in 2026', bounds: { x: 200, y: 200, width: 120, height: 40 } });
  const diagramNoteLine = views.addConnector(viewIri, { sourceNodeIri: diagramNote, targetNodeIri: servingLine })!;
  const backOffice = views.addFigure(viewIri, { kind: 'group', text: 'Back office', bounds: { x: 0, y: 400, width: 300, height: 200 } });
  views.addElementToView(viewIri, ledger, { x: 40, y: 460, width: 120, height: 55 });
  views.setNodeParent(viewIri, ledger, backOffice);
  const ideas = views.addFigure(viewIri, { kind: 'group', text: 'Ideas', bounds: { x: 600, y: 300, width: 400, height: 300 } });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const actions: string[][] = [];
  const notices: string[] = [];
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
    onContextAction: (action, iri, ...overlay) => actions.push([action, iri, ...(overlay as string[])]),
    onNotice: (message) => notices.push(message),
    describeElement: (iri) => {
      const types = store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type')).map((q) => q.object.value);
      const typeIri = types.find((t) => t !== NAMESPACES.arch + 'QualifiedRelationship') ?? types[0];
      return { typeIri, label: labelOf(store, iri), modelName: modelNameOf(store, iri) };
    },
  });
  mounted = canvas;
  canvas.showView(viewIri);
  const service = <T,>(name: string): T => (canvas.getDiagram() as unknown as { get(n: string): T }).get(name);
  const registry = () => service<{ get(id: string): Drawn | undefined; getGraphics(element: unknown): SVGElement; getAll(): Drawn[] }>('elementRegistry');
  const root = () => service<{ getRootElement(): Drawn }>('canvas').getRootElement();
  const keyOf = (d: Drawn) => d.businessObject?.linkIri ?? d.businessObject?.nodeIri ?? d.businessObject?.iri ?? d.id;
  const drawnOf = (iri: string) => registry().getAll().find((d) => keyOf(d) === iri || d.id === iri);
  const commandStack = service<{ undo(): void; redo(): void }>('commandStack');
  /** A pointer event at a point of the canvas. */
  const pointer = (x: number, y: number, type = 'mousemove') =>
    service<{ createEvent(data: Record<string, unknown>): unknown }>('eventBus').createEvent({
      type,
      target: service<{ getContainer(): HTMLElement }>('canvas').getContainer(),
      clientX: x,
      clientY: y,
      offsetX: x,
      offsetY: y,
      button: 0,
    });
  const dragging = () => service<{ move(e: unknown): void; hover(e: { element: unknown; gfx: unknown }): void; end(): void }>('dragging');
  /**
   * A drag begun by `start`, let go at `at` over `over` — the root unless said; `during` sees the canvas before the
   * drop.
   */
  const drop = (start: (event: unknown) => void, at: { x: number; y: number }, over?: Drawn, during?: () => void) => {
    start(pointer(10, 10, 'dragstart'));
    dragging().move(pointer(at.x, at.y));
    const target = over ?? root();
    dragging().hover({ element: target, gfx: registry().getGraphics(target) });
    dragging().move(pointer(at.x + 5, at.y + 5));
    during?.();
    dragging().end();
  };
  /** A line drawn as the connect gesture draws it: the rules' answer handed to `modeling.connect`. */
  const connect = (source: Drawn, target: Drawn) =>
    service<{ connect(s: unknown, t: unknown, attrs: unknown): Drawn }>('modeling').connect(
      source,
      target,
      service<{ allowed(action: string, context: unknown): unknown }>('rules').allowed('connection.create', { source, target }),
    );
  const menuOn = (iri: string) =>
    (canvas as unknown as { contextMenuActions(target: unknown): ContextMenuAction[] }).contextMenuActions(drawnOf(iri));
  const newNodes = (before: readonly string[]) => views.getNodes(viewIri).filter((n) => !before.includes(n.nodeIri));
  return {
    canvas, container, store, views, modelIri, viewIri, shopNode, paymentsNode, servingLine, diagramNote, diagramNoteLine, backOffice, ideas,
    actions, notices, service, registry, root, drawnOf, commandStack, drop, connect, menuOn, newNodes,
  };
}

const COMPONENT_TYPE = COMPONENT;

describe('making annotations', () => {
  it('draws a note from the Shapes row into the overlay chosen, made with it where the model has none: one undoable step (AL-1, AL-15)', () => {
    const f = mountPlain();
    expect(overlaysOf(f.store)).toEqual([]);
    f.canvas.setDrawingInto(NEW_OVERLAY);
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 700, y: 100 });

    const [overlay] = overlaysOf(f.store);
    expect(overlay).toMatchObject({ name: 'Annotations', members: 1 });
    const [made] = f.newNodes(before);
    expect(made).toMatchObject({ overlay: overlay!.iri, figure: { kind: 'note' } });
    // Drawn as an annotation: above the diagram, in its run.
    expect(f.drawnOf(made!.nodeIri)?.businessObject?.overlay).toBe(overlay!.iri);
    expect(f.root().children?.at(-1)?.businessObject?.iri).toBe(made!.nodeIri);

    // One step: undone, neither the note nor the overlay; redone, both, as they were.
    f.commandStack.undo();
    expect([overlaysOf(f.store), f.newNodes(before)]).toEqual([[], []]);
    f.commandStack.redo();
    expect(overlaysOf(f.store).map((o) => o.iri)).toEqual([overlay!.iri]);
    expect(f.newNodes(before).map((n) => n.overlay)).toEqual([overlay!.iri]);
  });

  it('draws into the diagram with Diagram chosen, and makes no overlay; an element added with an overlay chosen is the diagram’s (AL-1, AL-15)', () => {
    const f = mountPlain();
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 700, y: 100 });
    const [note] = f.newNodes(before);
    expect(note?.overlay).toBeUndefined();
    f.connect(f.drawnOf(note!.nodeIri)!, f.drawnOf(f.paymentsNode)!);
    expect(f.views.getLinks(f.viewIri).filter((l) => l.overlay)).toEqual([]);
    expect(overlaysOf(f.store)).toEqual([]);

    f.canvas.setDrawingInto(NEW_OVERLAY);
    const now = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreate(COMPONENT_TYPE, event), { x: 700, y: 500 });
    const [element] = f.newNodes(now);
    expect(element?.elementIri).toBeTruthy();
    expect(element?.overlay).toBeUndefined();
    expect(overlaysOf(f.store)).toEqual([]);
  });

  it('draws a line from a figure into the overlay chosen, or into its end’s overlay whatever is chosen (AL-1)', () => {
    const f = mountPlain();
    // A line between the diagram's note and Payments, Annotations chosen: the overlay made with it, the line in it.
    f.canvas.setDrawingInto(NEW_OVERLAY);
    const line = f.connect(f.drawnOf(f.diagramNote)!, f.drawnOf(f.paymentsNode)!);
    const [overlay] = overlaysOf(f.store);
    expect(overlay?.name).toBe('Annotations');
    expect(f.views.getLinks(f.viewIri).find((l) => l.linkIri === line.id)?.overlay).toBe(overlay!.iri);
    expect(line.businessObject?.overlay).toBe(overlay!.iri);
    // Above the diagram's lines: the last of the root's children.
    expect(f.root().children?.at(-1)).toBe(line);
    f.commandStack.undo();
    expect(overlaysOf(f.store)).toEqual([]);
    f.commandStack.redo();

    // From an annotation, Diagram chosen: in the annotation's overlay all the same, as the kernel writes it.
    f.canvas.setDrawingInto(undefined);
    f.canvas.makeAnnotations([f.diagramNote]);
    const fromAnnotation = f.connect(f.drawnOf(f.diagramNote)!, f.drawnOf(f.shopNode)!);
    expect(f.views.getLinks(f.viewIri).find((l) => l.linkIri === fromAnnotation.id)?.overlay).toBe(overlay!.iri);
    expect(fromAnnotation.businessObject?.overlay).toBe(overlay!.iri);
  });

  it('drops what is dragged into its own layer only: the other layer marked, and the canvas told, until the drop (AL-2)', () => {
    const f = mountPlain();
    f.canvas.setDrawingInto(NEW_OVERLAY);
    const rules = f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
    let during: { classes: string[]; marked: number; intoGroup: unknown } | undefined;
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 700, y: 400 }, undefined, () => {
      const shape = f.service<{ context(): { data?: { shape?: Drawn } } }>('dragging').context().data?.shape;
      during = {
        classes: [...f.container.classList].filter((c) => c.startsWith('la-dragging')),
        marked: f.container.querySelectorAll('.djs-element.la-annotation').length,
        // An annotation is not put inside a group of the diagram (AL-2), as the kernel would not write it so.
        intoGroup: rules.allowed('shape.create', { shape, target: f.drawnOf(f.ideas) }),
      };
    });
    expect(during).toEqual({ classes: ['la-dragging-annotations'], marked: 0, intoGroup: false });
    expect(f.container.className).not.toContain('la-dragging');
    const [note] = f.newNodes(before);
    expect(note?.overlay).toBeTruthy();

    // The diagram's group dragged: the annotation marked, so that it takes no drop meanwhile; unmarked after.
    let marked: string[] = [];
    f.drop(
      (event) => f.service<{ start(e: unknown, shape: unknown): void }>('move').start(event, f.drawnOf(f.ideas)),
      { x: 750, y: 450 },
      undefined,
      () => {
        marked = [...f.container.querySelectorAll('.djs-element.la-annotation')].map((g) => g.getAttribute('data-element-id')!);
        expect([...f.container.classList]).toContain('la-dragging-diagram');
      },
    );
    expect(marked).toEqual([note!.nodeIri]);
    expect(f.container.querySelectorAll('.la-annotation')).toHaveLength(0);
    expect(f.container.className).not.toContain('la-dragging');
  });

  it('moves a figure into the annotations and out by the right-click menu, with what is inside it and its lines: one undoable step each (AL-10)', () => {
    const f = mountPlain();
    // Diagram chosen: into the model's overlay, made in the same step.
    expect(f.menuOn(f.diagramNote).map((a) => a.id)).toContain('make-annotation');
    expect(f.menuOn(f.diagramNote).map((a) => a.id)).not.toContain('make-diagram');
    f.menuOn(f.diagramNote).find((a) => a.id === 'make-annotation')!.run();
    expect(f.actions).toEqual([['make-annotation', f.diagramNote]]);
    f.canvas.makeAnnotations([f.diagramNote]);
    const [overlay] = overlaysOf(f.store);
    const nodeOf = (iri: string) => f.views.getNodes(f.viewIri).find((n) => n.nodeIri === iri);
    const linkOf = (iri: string) => f.views.getLinks(f.viewIri).find((l) => l.linkIri === iri);
    expect([nodeOf(f.diagramNote)?.overlay, linkOf(f.diagramNoteLine)?.overlay]).toEqual([overlay!.iri, overlay!.iri]);
    // Drawn as one: its shape and its line in the annotations' runs.
    expect([f.drawnOf(f.diagramNote)?.businessObject?.overlay, f.drawnOf(f.diagramNoteLine)?.businessObject?.overlay]).toEqual([overlay!.iri, overlay!.iri]);
    expect(f.menuOn(f.diagramNote).map((a) => a.id)).toEqual(expect.arrayContaining(['make-diagram']));
    expect(f.menuOn(f.diagramNote).map((a) => a.id)).not.toContain('make-annotation');
    f.commandStack.undo();
    expect([overlaysOf(f.store), nodeOf(f.diagramNote)?.overlay, f.drawnOf(f.diagramNote)?.businessObject?.overlay]).toEqual([[], undefined, undefined]);
    f.commandStack.redo();

    // Out again, with its line; the overlay stays, empty.
    f.canvas.makePartOfDiagram([f.diagramNote]);
    expect([nodeOf(f.diagramNote)?.overlay, linkOf(f.diagramNoteLine)?.overlay]).toEqual([undefined, undefined]);
    expect(f.drawnOf(f.diagramNote)?.businessObject?.overlay).toBeUndefined();
    expect(overlaysOf(f.store)).toHaveLength(1);
    f.commandStack.undo();
    expect(nodeOf(f.diagramNote)?.overlay).toBe(overlay!.iri);

    // A group with a note inside: both go; a figure taken out of the diagram's group is drawn inside nothing.
    const inside = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Inside', bounds: { x: 650, y: 350, width: 120, height: 40 }, parentIri: f.ideas });
    f.canvas.syncFromStore();
    f.canvas.makeAnnotations([f.ideas]);
    expect([nodeOf(f.ideas)?.overlay, nodeOf(inside)?.overlay]).toEqual([overlay!.iri, overlay!.iri]);
    expect((f.drawnOf(inside) as { parent?: Drawn }).parent).toBe(f.drawnOf(f.ideas));
    f.canvas.makePartOfDiagram([inside]);
    expect(nodeOf(inside)?.overlay).toBeUndefined();
    expect(nodeOf(inside)?.parentNodeIri).toBeUndefined();
    expect((f.drawnOf(inside) as { parent?: Drawn }).parent).toBe(f.root());
  });

  it('keeps a group that holds an element in the diagram, says why, and makes no overlay for it (AL-10, AL-15)', () => {
    const f = mountPlain();
    expect(f.menuOn(f.backOffice).map((a) => a.id)).toContain('make-annotation');
    f.canvas.makeAnnotations([f.backOffice]);
    expect(f.notices).toEqual(['It stays part of the diagram: it holds an element or a view reference, which are the diagram’s.']);
    expect(overlaysOf(f.store)).toEqual([]);
    // With others: those that can go, go, in one step; the notice counts the rest.
    f.canvas.makeAnnotations([f.backOffice, f.diagramNote]);
    expect(f.notices.at(-1)).toBe('1 of them stay part of the diagram: each holds an element or a view reference, which are the diagram’s.');
    expect(f.views.getNodes(f.viewIri).filter((n) => n.overlay).map((n) => n.nodeIri)).toEqual([f.diagramNote]);
    // Asked of the kernel once the overlay is there.
    f.canvas.makeAnnotations([f.backOffice]);
    expect(f.notices.at(-1)).toBe('It stays part of the diagram: it holds an element or a view reference, which are the diagram’s.');
  });

  it('offers no action on annotations while the Annotations module is off, and adds new items to the diagram even if an overlay was chosen in Draw in (Req 3.50)', () => {
    const f = mountPlain();
    const select = (...iris: string[]) => f.service<{ select(elements: unknown): void }>('selection').select(iris.map((iri) => f.drawnOf(iri)));
    const ofAnnotations = (iri: string) => f.menuOn(iri).map((a) => a.id).filter((id) => /highlight|annotation|make-diagram/.test(id));
    const pad = (iri: string) => Object.keys(f.canvas.contextPadProvider.getContextPadEntries(f.drawnOf(iri) as never));
    /** Returns the entries of the context pad that is open on the selection, as the pad shows them now. */
    const shown = () => Object.keys(f.service<{ _current?: { entries: Record<string, unknown> } }>('contextPad')._current?.entries ?? {});
    select(f.paymentsNode);
    // While the module is on, the pad and the right-click menu offer *Highlight* for the selection, and the menu
    // offers *Make an annotation* for a figure of the diagram.
    expect([ofAnnotations(f.paymentsNode), ofAnnotations(f.ideas)]).toEqual([['highlight'], ['make-annotation', 'highlight']]);
    expect([pad(f.paymentsNode).includes('highlight'), shown().includes('highlight')]).toEqual([true, true]);
    expect(f.canvas.selectedAppearance()!.overlay).toEqual({ iri: NEW_OVERLAY, name: 'Annotations' });
    f.canvas.setDrawingInto(NEW_OVERLAY);

    f.canvas.setAnnotating(false);
    // The pad that is open on Payments no longer has *Highlight*. The right-click menus have neither *Highlight* nor
    // *Make an annotation*.
    expect([shown().includes('highlight'), pad(f.paymentsNode).includes('highlight')]).toEqual([false, false]);
    select(f.paymentsNode);
    expect(f.canvas.highlightChoices()).toEqual({});
    expect([ofAnnotations(f.paymentsNode), ofAnnotations(f.ideas), ofAnnotations(f.servingLine)]).toEqual([[], [], []]);
    // The Appearance tab is given no overlay, so it offers no highlight to tick or to edit.
    expect(f.canvas.selectedAppearance()!.overlay).toBeUndefined();
    expect(f.canvas.selectedAppearance('overlay')!.scope).toBe('every');
    // New items go into the diagram. The overlay chosen before is dropped, and choosing one has no effect while the
    // module is off.
    expect(f.canvas.drawingTarget()).toBeUndefined();
    f.canvas.setDrawingInto(NEW_OVERLAY);
    expect(f.canvas.drawingTarget()).toBeUndefined();
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 700, y: 100 });
    expect(f.newNodes(before).map((n) => n.overlay)).toEqual([undefined]);
    // Calling the methods directly creates nothing either: no overlay, no highlight and no annotation.
    f.canvas.highlightSelected();
    f.canvas.makeAnnotations([f.ideas]);
    f.canvas.writeHighlight([f.paymentsNode], NEW_OVERLAY, { fillColor: '#ffd6e0' });
    expect(overlaysOf(f.store)).toEqual([]);
    expect(f.views.getNode(f.viewIri, f.paymentsNode)?.overlayAppearances).toBeUndefined();

    f.canvas.setAnnotating(true);
    select(f.paymentsNode);
    expect([ofAnnotations(f.paymentsNode), ofAnnotations(f.ideas)]).toEqual([['highlight'], ['make-annotation', 'highlight']]);
    expect(shown()).toContain('highlight');
    expect(f.canvas.selectedAppearance()!.overlay).toEqual({ iri: NEW_OVERLAY, name: 'Annotations' });
  });

  it('names the overlay a figure goes into where the model has several (AL-10)', () => {
    const f = mountPlain();
    for (const name of ['Board', 'Workshop']) f.store.addQuads(newOverlayChange(f.store, f.modelIri, name).add);
    const [board, workshop] = overlaysOf(f.store);
    expect(f.menuOn(f.diagramNote).find((a) => a.id === 'make-annotation')?.label).toBe('Make an annotation in Board');
    f.canvas.setDrawingInto(workshop!.iri);
    expect(f.menuOn(f.diagramNote).find((a) => a.id === 'make-annotation')?.label).toBe('Make an annotation in Workshop');
    f.canvas.makeAnnotations([f.diagramNote]);
    expect(f.views.getNodes(f.viewIri).find((n) => n.nodeIri === f.diagramNote)?.overlay).toBe(workshop!.iri);
    expect(board).toBeTruthy();
  });
});

describe('making highlights', () => {
  /** What is selected on the canvas: these, by node or link. */
  const select = (f: ReturnType<typeof mountPlain>, ...iris: string[]) =>
    f.service<{ select(elements: unknown, add?: boolean): void }>('selection').select(iris.map((iri) => f.drawnOf(iri)));
  const highlightOf = (f: ReturnType<typeof mountPlain>, iri: string) => {
    const info = f.views.getNodes(f.viewIri).find((n) => n.nodeIri === iri) ?? f.views.getLinks(f.viewIri).find((l) => l.linkIri === iri);
    return info?.overlayAppearances;
  };
  const look = (f: ReturnType<typeof mountPlain>, iri: string) => f.drawnOf(iri)?.businessObject?.appearance ?? {};

  it('highlights what is selected from the right-click menu, the overlay made with the first: one undoable step (AL-5, AL-15)', () => {
    const f = mountPlain();
    select(f, f.paymentsNode);
    const menu = () => f.menuOn(f.paymentsNode).filter((a) => a.id === 'highlight' || a.id === 'remove-highlight');
    expect(menu().map((a) => [a.id, a.label])).toEqual([['highlight', 'Highlight']]);
    menu()[0]!.run();
    expect(f.actions.at(-1)?.[0]).toBe('highlight');
    f.canvas.highlightSelected();
    const [overlay] = overlaysOf(f.store);
    expect(overlay?.name).toBe('Annotations');
    expect(highlightOf(f, f.paymentsNode)).toEqual({ [overlay!.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } });
    // Drawn over its look while the annotations are shown.
    expect(look(f, f.paymentsNode)).toMatchObject({ fillColor: '#fce8e6', lineColor: '#d93025' });
    expect(menu().map((a) => a.id)).toEqual(['remove-highlight']);
    // Hidden, not drawn, and not offered to take away.
    f.canvas.setAnnotationsShown(false);
    expect(look(f, f.paymentsNode).fillColor).toBeUndefined();
    select(f, f.paymentsNode);
    expect(menu().map((a) => a.id)).toEqual(['highlight']);
    f.canvas.setAnnotationsShown(true);
    // One step: the overlay goes with it.
    f.commandStack.undo();
    expect([overlaysOf(f.store), highlightOf(f, f.paymentsNode), look(f, f.paymentsNode).fillColor]).toEqual([[], undefined, undefined]);
    f.commandStack.redo();
    expect(look(f, f.paymentsNode)).toMatchObject({ fillColor: '#fce8e6' });
  });

  it('gives a line a red heavier than it is drawn, a figure the box’s highlight, several in one step — an annotation none (AL-5)', () => {
    const f = mountPlain();
    f.views.setAppearance(f.viewIri, f.servingLine, { lineWidth: 3 });
    f.canvas.syncFromStore();
    select(f, f.servingLine, f.diagramNoteLine, f.diagramNote);
    expect(f.canvas.highlightChoices()).toEqual({ highlight: 'Highlight' });
    f.canvas.highlightSelected();
    const [overlay] = overlaysOf(f.store);
    expect(highlightOf(f, f.servingLine)).toEqual({ [overlay!.iri]: { lineColor: '#d93025', lineWidth: 4 } });
    expect(highlightOf(f, f.diagramNoteLine)).toEqual({ [overlay!.iri]: { lineColor: '#d93025', lineWidth: 3 } });
    expect(highlightOf(f, f.diagramNote)).toEqual({ [overlay!.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } });
    expect(look(f, f.servingLine)).toMatchObject({ lineColor: '#d93025', lineWidth: 4 });
    f.commandStack.undo();
    expect([f.servingLine, f.diagramNoteLine, f.diagramNote].map((iri) => highlightOf(f, iri))).toEqual([undefined, undefined, undefined]);
    f.commandStack.redo();

    // What is highlighted already keeps its highlight; the rest is given one.
    select(f, f.servingLine, f.shopNode);
    expect(f.canvas.highlightChoices()).toEqual({ highlight: 'Highlight', remove: 'Remove highlight' });
    f.canvas.highlightSelected();
    expect(highlightOf(f, f.servingLine)).toEqual({ [overlay!.iri]: { lineColor: '#d93025', lineWidth: 4 } });
    expect(highlightOf(f, f.shopNode)).toEqual({ [overlay!.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } });

    // An annotation is the overlay's own: no highlight, by the menu or the pad.
    f.canvas.makeAnnotations([f.ideas]);
    select(f, f.ideas);
    expect(f.canvas.highlightChoices()).toEqual({});
    expect(f.menuOn(f.ideas).map((a) => a.id)).not.toContain('highlight');
    expect(Object.keys(f.canvas.contextPadProvider.getContextPadEntries(f.drawnOf(f.ideas) as never))).not.toContain('highlight');
  });

  it('offers Highlight, then Remove highlight, on the pad of what is selected, through the host (AL-5)', () => {
    const f = mountPlain();
    const pad = (iri: string) => f.canvas.contextPadProvider.getContextPadEntries(f.drawnOf(iri) as never);
    // Not selected: nothing to offer for it.
    expect(pad(f.paymentsNode)['highlight']).toBeUndefined();
    select(f, f.paymentsNode);
    expect(pad(f.paymentsNode)['highlight']?.title).toBe('Highlight');
    (pad(f.paymentsNode)['highlight']!.action as () => void)();
    expect(f.actions.at(-1)?.[0]).toBe('highlight');
    // The pad open on it, its entries asked for again after the change the store led; undone, again.
    const shown = () => Object.keys(f.service<{ _current?: { entries: Record<string, unknown> } }>('contextPad')._current?.entries ?? {});
    expect(shown()).toContain('highlight');
    f.canvas.highlightSelected();
    expect([shown().includes('highlight'), shown().includes('remove-highlight')]).toEqual([false, true]);
    f.commandStack.undo();
    expect([shown().includes('highlight'), shown().includes('remove-highlight')]).toEqual([true, false]);
    f.commandStack.redo();
    expect(pad(f.paymentsNode)['highlight']).toBeUndefined();
    expect(pad(f.paymentsNode)['remove-highlight']?.title).toBe('Remove highlight');
    (pad(f.paymentsNode)['remove-highlight']!.action as () => void)();
    expect(f.actions.at(-1)?.[0]).toBe('remove-highlight');
    // A relationship's line, and a line from a note, have it too.
    select(f, f.servingLine);
    expect(pad(f.servingLine)['highlight']?.title).toBe('Highlight');
    select(f, f.diagramNoteLine);
    expect(pad(f.diagramNoteLine)['highlight']?.title).toBe('Highlight');
  });

  it('takes away the highlight of one overlay, as one step: the one that the entry or the Appearance tab names (AL-5)', () => {
    const f = mountPlain();
    for (const name of ['Board', 'Workshop']) f.store.addQuads(newOverlayChange(f.store, f.modelIri, name).add);
    const [board, workshop] = overlaysOf(f.store);
    select(f, f.paymentsNode);
    expect(f.canvas.highlightChoices()).toEqual({ highlight: 'Highlight in Board' });
    // The Appearance tab's box ticked: in the overlay it names, whatever drawing goes to.
    f.canvas.highlightSelected(board!.iri);
    expect(Object.keys(highlightOf(f, f.paymentsNode) ?? {})).toEqual([board!.iri]);
    f.commandStack.undo();
    select(f, f.paymentsNode);
    f.canvas.setDrawingInto(workshop!.iri);
    expect(f.canvas.highlightChoices()).toEqual({ highlight: 'Highlight in Workshop' });
    f.canvas.highlightSelected();
    expect(Object.keys(highlightOf(f, f.paymentsNode) ?? {})).toEqual([workshop!.iri]);
    f.views.setOverlayAppearance(f.viewIri, f.paymentsNode, board!.iri, { fillColor: '#e6f4ea' });
    f.canvas.syncFromStore();

    f.canvas.setOverlaysShown([board!.iri]);
    select(f, f.paymentsNode);
    f.canvas.removeSelectedHighlights();
    expect(Object.keys(highlightOf(f, f.paymentsNode) ?? {})).toEqual([workshop!.iri]);
    f.commandStack.undo();
    f.canvas.setOverlaysShown('all');
    select(f, f.paymentsNode);
    // The Appearance tab's box cleared: the overlay it names alone.
    f.canvas.removeSelectedHighlights(workshop!.iri);
    expect(Object.keys(highlightOf(f, f.paymentsNode) ?? {})).toEqual([board!.iri]);
    f.commandStack.undo();
    select(f, f.paymentsNode);
    expect(f.canvas.highlightChoices()).toEqual({ remove: 'Remove highlight in Workshop' });
    f.canvas.removeSelectedHighlights();
    expect(Object.keys(highlightOf(f, f.paymentsNode) ?? {})).toEqual([board!.iri]);
    expect(look(f, f.paymentsNode).fillColor).toBe('#e6f4ea');
    f.commandStack.undo();
    expect(Object.keys(highlightOf(f, f.paymentsNode) ?? {}).sort()).toEqual([board!.iri, workshop!.iri].sort());
  });

  it('draws the highlight over the notation with Notation only on, the look set on the diagram left out (AL-5)', () => {
    const f = mountPlain();
    f.views.setAppearance(f.viewIri, f.paymentsNode, { fillColor: '#b5c9ff' });
    f.views.setAppearance(f.viewIri, f.shopNode, { fillColor: '#b5c9ff' });
    f.canvas.syncFromStore();
    select(f, f.paymentsNode, f.servingLine);
    f.canvas.highlightSelected();
    const body = (iri: string) => f.registry().getGraphics(f.drawnOf(iri)).querySelector('.la-shape-body')?.getAttribute('fill');
    const stroke = (iri: string) => f.registry().getGraphics(f.drawnOf(iri)).querySelector('polyline.la-connection')?.getAttribute('stroke');
    expect(body(f.paymentsNode)).toBe('#fce8e6');
    f.canvas.setNotationOnly(true);
    // Highlighted: the highlight over the notation; not: the notation alone.
    expect(body(f.paymentsNode)).toBe('#fce8e6');
    expect(f.drawnOf(f.paymentsNode)?.businessObject?.highlight).toEqual({ fillColor: '#fce8e6', lineColor: '#d93025' });
    const notationFill = body(f.shopNode);
    expect(notationFill).not.toBe('#b5c9ff');
    expect(stroke(f.servingLine)).toBe('#d93025');
    expect(f.registry().getGraphics(f.drawnOf(f.servingLine)).querySelector('polyline.la-connection')?.getAttribute('stroke-width')).toBe('3');
    // Hidden, the notation alone.
    f.canvas.setAnnotationsShown(false);
    expect(body(f.paymentsNode)).toBe(notationFill);
    expect(f.drawnOf(f.paymentsNode)?.businessObject?.highlight).toBeUndefined();
  });

  it('edits a highlight in the Appearance tab’s third scope, the default for what is highlighted (AL-5)', () => {
    const f = mountPlain();
    // Nothing highlighted: the look for every presentation, the annotations offered — the overlay to be made.
    select(f, f.paymentsNode);
    const plain = f.canvas.selectedAppearance()!;
    expect(plain.scope).toBe('every');
    expect(plain.overlay).toEqual({ iri: NEW_OVERLAY, name: 'Annotations' });
    expect(plain.style).toBeDefined();
    // A change that sets nothing makes no overlay.
    f.canvas.writeHighlight([f.paymentsNode], NEW_OVERLAY, { fillColor: null });
    expect(overlaysOf(f.store)).toEqual([]);
    const inScope = f.canvas.selectedAppearance('overlay')!;
    // The Style row, a highlight in a style being one (AL-5): on none.
    expect([inScope.scope, inScope.own, inScope.style]).toEqual(['overlay', {}, { look: {} }]);
    // What it is drawn with under it, for its fields: the notation's fill.
    expect(inScope.defaults.fillColor).toBe(plain.defaults.fillColor);
    f.canvas.writeHighlight([f.paymentsNode], NEW_OVERLAY, { fillColor: '#ffd6e0' });
    const [overlay] = overlaysOf(f.store);
    expect(highlightOf(f, f.paymentsNode)).toEqual({ [overlay!.iri]: { fillColor: '#ffd6e0' } });
    expect(look(f, f.paymentsNode).fillColor).toBe('#ffd6e0');
    // Highlighted: its highlight by default; its own look in the scope of every presentation.
    const highlighted = f.canvas.selectedAppearance()!;
    expect([highlighted.scope, highlighted.own, highlighted.overlay]).toEqual(['overlay', { fillColor: '#ffd6e0' }, { iri: overlay!.iri, name: 'Annotations', highlighted: true }]);
    // Its own look edited: the box still says it is highlighted.
    expect(f.canvas.selectedAppearance('every')!.own).toEqual({});
    expect(f.canvas.selectedAppearance('every')!.overlay?.highlighted).toBe(true);
    // Hidden, not drawn: not highlighted, for the box.
    f.canvas.setAnnotationsShown(false);
    expect(f.canvas.selectedAppearance()!.overlay?.highlighted).toBeUndefined();
    f.canvas.setAnnotationsShown(true);
    f.commandStack.undo();
    expect(overlaysOf(f.store)).toEqual([]);
    f.commandStack.redo();
    // Every value taken back: no highlight, nothing left of its style.
    f.canvas.writeHighlight([f.paymentsNode], overlay!.iri, { fillColor: null });
    expect(highlightOf(f, f.paymentsNode)).toBeUndefined();
    // An annotation has no third scope.
    f.canvas.makeAnnotations([f.ideas]);
    select(f, f.ideas);
    expect(f.canvas.selectedAppearance()!.overlay).toBeUndefined();
    expect(f.canvas.selectedAppearance('overlay')!.scope).toBe('every');
  });

  it('draws a highlight in one of the model’s styles, its own values over it, and shows the style in its scope (AL-5)', () => {
    const f = mountPlain();
    const apply = (change: { remove: unknown[]; add: unknown[] }) => {
      if (change.remove.length > 0) f.store.removeQuads(change.remove as never);
      if (change.add.length > 0) f.store.addQuads(change.add as never);
    };
    const set = newStyleSetChange(f.store, f.modelIri, 'Standard styles');
    apply(set);
    const marker = newNamedStyleChange(set.iri, 'Marker', { fillColor: '#fff59d', lineColor: '#f9a825' });
    apply(marker);
    select(f, f.paymentsNode);
    // Based on the style, the overlay made with it: drawn with the style's look.
    f.canvas.writeHighlight([f.paymentsNode], NEW_OVERLAY, { basedOn: marker.iri });
    const [overlay] = overlaysOf(f.store);
    expect(highlightOf(f, f.paymentsNode)).toEqual({ [overlay!.iri]: { basedOn: marker.iri } });
    expect(look(f, f.paymentsNode)).toMatchObject({ fillColor: '#fff59d', lineColor: '#f9a825' });
    // Its scope: the Style row on the style, what the style gives as its defaults; no look of its concept's to save.
    select(f, f.paymentsNode);
    const inScope = f.canvas.selectedAppearance()!;
    expect([inScope.scope, inScope.style?.basedOn, inScope.style?.concept, inScope.defaults.fillColor]).toEqual(['overlay', marker.iri, undefined, '#fff59d']);
    expect(inScope.style?.look).toEqual({ fillColor: '#fff59d', lineColor: '#f9a825' });
    // A value of its own over the style's.
    f.canvas.writeHighlight([f.paymentsNode], overlay!.iri, { lineColor: '#d93025' });
    expect(look(f, f.paymentsNode)).toMatchObject({ fillColor: '#fff59d', lineColor: '#d93025' });
    // Notation only: the highlight in its style over the notation.
    f.canvas.setNotationOnly(true);
    expect(f.drawnOf(f.paymentsNode)?.businessObject?.highlight).toEqual({ fillColor: '#fff59d', lineColor: '#d93025' });
    f.canvas.setNotationOnly(false);
    // Its own look's scope keeps its own Style row: the concept's look offered there.
    expect(f.canvas.selectedAppearance('every')!.style?.concept).toBeDefined();
  });

  it('paints a look and leaves the highlights where they are (AL-5)', () => {
    const f = mountPlain();
    f.views.setAppearance(f.viewIri, f.shopNode, { fillColor: '#b5c9ff' });
    f.canvas.syncFromStore();
    select(f, f.paymentsNode);
    f.canvas.highlightSelected();
    const [overlay] = overlaysOf(f.store);
    const paint = (iri: string) => (f.canvas as unknown as { paint(element: unknown): void }).paint(f.drawnOf(iri));
    const own = (iri: string) => f.views.getNodes(f.viewIri).find((n) => n.nodeIri === iri)?.appearance;
    // Web shop's look onto Payments: its own look given, its highlight kept.
    f.canvas.toggleFormatPainter();
    paint(f.shopNode);
    paint(f.paymentsNode);
    expect(own(f.paymentsNode)).toMatchObject({ fillColor: '#b5c9ff' });
    expect(highlightOf(f, f.paymentsNode)).toEqual({ [overlay!.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } });
    f.canvas.stopFormatPainter();
    // Payments' look onto Ledger: its own look, not its highlight.
    f.views.setAppearance(f.viewIri, f.paymentsNode, { fillColor: '#ffd6e0' });
    f.canvas.syncFromStore();
    f.canvas.toggleFormatPainter();
    paint(f.paymentsNode);
    paint(f.shopNode);
    expect(own(f.shopNode)).toMatchObject({ fillColor: '#ffd6e0' });
    expect(highlightOf(f, f.shopNode)).toBeUndefined();
  });

  it('draws a note’s line to a relationship’s line, and moves one’s end onto it — not onto a line from a note (AL-14)', () => {
    const f = mountPlain();
    const rules = f.service<{ allowed(action: string, context: unknown): unknown }>('rules');
    const serving = f.drawnOf(f.servingLine)!;
    expect(rules.allowed('connection.create', { source: f.drawnOf(f.ideas), target: serving })).toMatchObject({ connector: true });
    expect(rules.allowed('connection.create', { source: f.drawnOf(f.ideas), target: f.drawnOf(f.diagramNoteLine) })).toBe(false);
    const line = f.connect(f.drawnOf(f.ideas)!, serving);
    const link = () => f.views.getLinks(f.viewIri).find((l) => l.linkIri === line.id);
    expect([link()?.sourceNodeIri, link()?.targetNodeIri]).toEqual([f.ideas, f.servingLine]);
    expect(f.drawnOf(line.id)?.target).toBe(serving);
    f.commandStack.undo();
    expect(link()).toBeUndefined();
    f.commandStack.redo();
    expect(link()?.targetNodeIri).toBe(f.servingLine);

    // A line from the group to Web shop, its end moved onto the line.
    const toShop = f.connect(f.drawnOf(f.ideas)!, f.drawnOf(f.shopNode)!);
    expect(rules.allowed('connection.reconnect', { connection: toShop, source: f.drawnOf(f.ideas), target: serving })).toMatchObject({ connector: true });
    f.service<{ reconnectEnd(connection: unknown, target: unknown, point: unknown): void }>('modeling').reconnectEnd(toShop, serving, { x: 260, y: 27 });
    expect(f.views.getLinks(f.viewIri).find((l) => l.linkIri === toShop.id)?.targetNodeIri).toBe(f.servingLine);
    f.commandStack.undo();
    expect(f.views.getLinks(f.viewIri).find((l) => l.linkIri === toShop.id)?.targetNodeIri).toBe(f.shopNode);
  });

  it('makes a highlighter from the Shapes row: a translucent rectangle with no outline, wide and low, where Draw in says (AL-6)', () => {
    const f = mountPlain();
    f.canvas.setDrawingInto(NEW_OVERLAY);
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('shape', `${NAMESPACES['arch-vis']}Rectangle`, event, HIGHLIGHTER), { x: 700, y: 100 });
    const [made] = f.newNodes(before);
    const [overlay] = overlaysOf(f.store);
    expect(made?.overlay).toBe(overlay!.iri);
    expect(made?.figure).toMatchObject({ kind: 'shape', shapeType: `${NAMESPACES['arch-vis']}Rectangle`, fillColor: '#ffeb3b66', lineColor: '#ffeb3b00' });
    expect([made?.bounds.width, made?.bounds.height]).toEqual([160, 28]);
    f.commandStack.undo();
    expect([f.newNodes(before), overlaysOf(f.store)]).toEqual([[], []]);
  });
});

describe('several overlays (Req 3.51)', () => {
  type Mounted = ReturnType<typeof mountPlain>;
  const [RED, GREEN] = ['#fce8e6', '#e6f4ea'];
  const newOverlay = (f: Mounted, name: string): string => {
    const change = newOverlayChange(f.store, f.modelIri, name);
    f.store.addQuads(change.add);
    return change.iri;
  };
  /** Two overlays with overlapping notes, a line from the note of *Board*, and Payments highlighted by both. */
  const mountTwo = () => {
    const f = mountPlain();
    // The one that comes second by name is made first, so that the order of making is not the order expected.
    const workshop = newOverlay(f, 'Team workshop');
    const board = newOverlay(f, 'Board, January');
    const note = (text: string, overlay: string, x: number) =>
      f.views.addFigure(f.viewIri, { kind: 'note', text, bounds: { x, y: 120, width: 140, height: 40 }, overlay });
    const boardNote = note('New provider from March', board, 400);
    const teamNote = note('Who owns the refunds?', workshop, 420);
    const boardLine = f.views.addConnector(f.viewIri, { sourceNodeIri: boardNote, targetNodeIri: f.paymentsNode })!;
    f.views.setOverlayAppearance(f.viewIri, f.paymentsNode, board, { fillColor: RED, lineColor: '#d93025' });
    f.views.setOverlayAppearance(f.viewIri, f.paymentsNode, workshop, { fillColor: GREEN, lineColor: '#188038' });
    f.canvas.syncFromStore();
    return { ...f, board, workshop, boardNote, teamNote, boardLine };
  };
  const keyOf = (drawn: Drawn) => drawn.businessObject?.linkIri ?? drawn.businessObject?.nodeIri ?? drawn.businessObject?.iri;
  /** Checks whether each of `upper` is drawn above each of `lower`. */
  const above = (f: Mounted, upper: string[], lower: string[]) => {
    const order = (f.root().children ?? []).map(keyOf);
    const at = (iris: string[]) => iris.map((iri) => order.indexOf(iri));
    return at(lower).every((i) => i >= 0) && Math.min(...at(upper)) > Math.max(...at(lower));
  };
  const fill = (f: Mounted) => f.drawnOf(f.paymentsNode)?.businessObject?.appearance?.fillColor;
  const select = (f: Mounted, ...iris: string[]) =>
    f.service<{ select(elements: unknown): void }>('selection').select(iris.map((iri) => f.drawnOf(iri)));
  const highlightedBy = (f: Mounted, node: string) => Object.keys(f.views.getNode(f.viewIri, node)?.overlayAppearances ?? {}).sort();
  /** Removes the statements about an overlay and leaves what is in it, as a merge without the merge driver can. */
  const loseOverlay = (f: Mounted, overlay: string) => {
    f.store.removeQuads(f.store.getQuads(nn(overlay), null, null));
    f.canvas.syncFromStore();
  };

  it('draws the first one by name on top, with its lines and its highlight, and follows a new name', () => {
    const f = mountTwo();
    expect(above(f, [f.boardNote, f.boardLine], [f.teamNote])).toBe(true);
    expect(above(f, [f.teamNote], [f.servingLine])).toBe(true);
    expect(fill(f)).toBe(RED);

    // *Bring to front* moves the lower note within its own overlay only.
    select(f, f.teamNote);
    f.canvas.reorderSelection('front');
    expect(above(f, [f.boardNote, f.boardLine], [f.teamNote])).toBe(true);

    // A collaborator gives the other one a name that comes first. The canvas draws both in their new order.
    const renamed = renameOverlayChange(f.store, f.workshop, 'A workshop');
    f.store.removeQuads(renamed.remove);
    f.store.addQuads(renamed.add);
    f.canvas.syncFromStore();
    expect(above(f, [f.teamNote], [f.boardNote, f.boardLine])).toBe(true);
    expect(fill(f)).toBe(GREEN);

    // A figure that is added now goes above all of the lower overlay as well.
    f.canvas.setDrawingInto(f.workshop);
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 700, y: 100 });
    expect(above(f, [f.newNodes(before)[0]!.nodeIri], [f.boardNote, f.boardLine])).toBe(true);
    f.canvas.setDrawingInto(f.board);
    const then = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 720, y: 100 });
    expect(above(f, [f.teamNote], [f.newNodes(then)[0]!.nodeIri])).toBe(true);
  });

  it('leaves out the hidden ones only, their highlights included', () => {
    const f = mountTwo();
    const drawn = () => [Boolean(f.drawnOf(f.boardNote)), Boolean(f.drawnOf(f.boardLine)), Boolean(f.drawnOf(f.teamNote)), fill(f)];
    expect([drawn(), f.canvas.annotationsShown()]).toEqual([[true, true, true, RED], true]);
    f.canvas.setAnnotationsShown(true, true, [f.board]);
    expect([drawn(), f.canvas.annotationsShown()]).toEqual([[false, false, true, GREEN], false]);
    expect(f.canvas.toSvg()).not.toContain('New provider');
    f.canvas.setAnnotationsShown(true, true, [f.workshop]);
    expect(drawn()).toEqual([true, true, false, RED]);
    f.canvas.setAnnotationsShown(false, true, [f.workshop]);
    expect(drawn()).toEqual([false, false, false, undefined]);
    // An overlay of another model that is hidden changes nothing here.
    f.canvas.setAnnotationsShown(true, true, ['https://example.org/other/overlay/1']);
    expect([drawn(), f.canvas.annotationsShown()]).toEqual([[true, true, true, RED], true]);
    // A canvas that is not visible keeps its drawing until it is next synced.
    f.canvas.setAnnotationsShown(true, false, [f.board]);
    expect(Boolean(f.drawnOf(f.boardNote))).toBe(true);
    f.canvas.syncFromStore();
    expect(drawn()).toEqual([false, false, true, GREEN]);
  });

  it('makes an annotation and a highlight in the first overlay that is shown while Draw in is on Diagram', () => {
    const f = mountTwo();
    const label = () => f.menuOn(f.diagramNote).find((action) => action.id === 'make-annotation')?.label;
    select(f, f.shopNode);
    expect([f.canvas.overlayForAnnotations(), label(), f.canvas.highlightChoices().highlight]).toEqual([
      f.board, 'Make an annotation in Board, January', 'Highlight in Board, January',
    ]);
    f.canvas.setAnnotationsShown(true, true, [f.board]);
    select(f, f.shopNode);
    expect([f.canvas.overlayForAnnotations(), label(), f.canvas.highlightChoices().highlight]).toEqual([
      f.workshop, 'Make an annotation in Team workshop', 'Highlight in Team workshop',
    ]);
    expect(f.canvas.selectedAppearance()?.overlay?.iri).toBe(f.workshop);
    f.canvas.highlightSelected();
    expect(highlightedBy(f, f.shopNode)).toEqual([f.workshop]);
    f.canvas.makeAnnotations([f.diagramNote]);
    expect(f.views.getNode(f.viewIri, f.diagramNote)?.overlay).toBe(f.workshop);
    // The first of all while none is shown, and the one chosen in *Draw in* whatever is shown.
    f.canvas.setAnnotationsShown(false, true, [f.board]);
    expect(f.canvas.overlayForAnnotations()).toBe(f.board);
    f.canvas.setAnnotationsShown(true);
    f.canvas.setDrawingInto(f.workshop);
    expect(f.canvas.overlayForAnnotations()).toBe(f.workshop);
  });

  it('gives a highlight in the overlay that the Appearance tab names, also to a box that another one highlights', () => {
    const f = mountTwo();
    f.views.setOverlayAppearance(f.viewIri, f.shopNode, f.board, { fillColor: RED });
    f.canvas.syncFromStore();
    select(f, f.shopNode);
    f.canvas.highlightSelected();
    expect(highlightedBy(f, f.shopNode)).toEqual([f.board]);
    f.canvas.highlightSelected(f.workshop);
    expect(highlightedBy(f, f.shopNode)).toEqual([f.board, f.workshop].sort());
  });

  it('draws an annotation and a highlight whose overlay is not in the model while the switch is on, and lets a person repair both', () => {
    const f = mountTwo();
    f.views.setOverlayAppearance(f.viewIri, f.shopNode, f.workshop, { fillColor: GREEN });
    expect(hasLooseAnnotations(f.store)).toBe(false);
    loseOverlay(f, f.workshop);
    const shop = () => f.drawnOf(f.shopNode)?.businessObject?.appearance?.fillColor;
    expect(hasLooseAnnotations(f.store)).toBe(true);
    // Drawn above the diagram, and below the overlay that the model has.
    expect(above(f, [f.boardNote, f.boardLine], [f.teamNote])).toBe(true);
    expect(above(f, [f.teamNote], [f.servingLine])).toBe(true);
    expect([shop(), fill(f)]).toEqual([GREEN, RED]);
    f.canvas.setAnnotationsShown(true, true, [f.board]);
    expect([Boolean(f.drawnOf(f.teamNote)), shop(), fill(f)]).toEqual([true, GREEN, GREEN]);
    f.canvas.setAnnotationsShown(false);
    expect([Boolean(f.drawnOf(f.teamNote)), shop(), fill(f)]).toEqual([false, undefined, undefined]);
    f.canvas.setAnnotationsShown(true);

    // The Appearance tab offers the overlay that the model has, because the other one cannot be edited.
    select(f, f.shopNode);
    expect(f.canvas.selectedAppearance()?.overlay?.iri).toBe(f.board);
    expect(f.canvas.highlightChoices()).toEqual({ remove: 'Remove highlight' });
    f.canvas.removeSelectedHighlights();
    expect([highlightedBy(f, f.shopNode), shop()]).toEqual([[], undefined]);
    select(f, f.paymentsNode);
    f.canvas.removeSelectedHighlights(f.workshop);
    expect(f.menuOn(f.teamNote).map((action) => action.id)).toContain('make-diagram');
    f.canvas.makePartOfDiagram([f.teamNote]);
    expect([f.views.getNode(f.viewIri, f.teamNote)?.overlay, Boolean(f.drawnOf(f.teamNote))]).toEqual([undefined, true]);
    expect(hasLooseAnnotations(f.store)).toBe(false);
  });

  it('gives what a new annotation needs when the only overlay is not in the model: a new overlay', () => {
    const f = mountPlain();
    const gone = newOverlay(f, 'Board');
    const note = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Ask Finance', bounds: { x: 420, y: 120, width: 140, height: 40 }, overlay: gone });
    loseOverlay(f, gone);
    expect([Boolean(f.drawnOf(note)), f.canvas.overlayForAnnotations(), overlaysOf(f.store)]).toEqual([true, undefined, []]);
    f.canvas.makeAnnotations([f.diagramNote]);
    const [made] = overlaysOf(f.store);
    expect([made?.name, f.views.getNode(f.viewIri, f.diagramNote)?.overlay === made?.iri]).toEqual(['Annotations', true]);
    expect(above(f, [f.diagramNote], [note])).toBe(true);
  });

  describe('Highlight and Remove highlight act on one overlay, and name it (Req 3.53)', () => {
    const [BOARD, TEAM] = ['Board, January', 'Team workshop'];
    const highlight = (f: Mounted, node: string, overlay: string) => {
      f.views.setOverlayAppearance(f.viewIri, node, overlay, { fillColor: GREEN });
      f.canvas.syncFromStore();
    };

    it('takes away the highlight that is seen first while Draw in is on Diagram, and leaves the one under it', () => {
      const f = mountTwo();
      select(f, f.paymentsNode);
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${BOARD}` });
      expect(f.menuOn(f.paymentsNode).find((action) => action.id === 'remove-highlight')?.label).toBe(`Remove highlight in ${BOARD}`);
      f.canvas.removeSelectedHighlights();
      expect([highlightedBy(f, f.paymentsNode), fill(f)]).toEqual([[f.workshop], GREEN]);
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${TEAM}` });
      f.canvas.removeSelectedHighlights();
      expect([highlightedBy(f, f.paymentsNode), f.canvas.highlightChoices()]).toEqual([[], { highlight: `Highlight in ${BOARD}` }]);
      f.commandStack.undo();
      f.commandStack.undo();
      expect(highlightedBy(f, f.paymentsNode)).toEqual([f.board, f.workshop].sort());
    });

    it('acts on the overlay chosen in Draw in, else on the one on top', () => {
      const f = mountTwo();
      f.canvas.setDrawingInto(f.workshop);
      select(f, f.paymentsNode);
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${TEAM}` });
      f.canvas.removeSelectedHighlights();
      expect([highlightedBy(f, f.paymentsNode), fill(f)]).toEqual([[f.board], RED]);
      // The chosen one does not highlight it now. It can give its own, and the other one's can be taken away.
      expect(f.canvas.highlightChoices()).toEqual({ highlight: `Highlight in ${TEAM}`, remove: `Remove highlight in ${BOARD}` });
      f.canvas.highlightSelected();
      expect(highlightedBy(f, f.paymentsNode)).toEqual([f.board, f.workshop].sort());
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${TEAM}` });
    });

    it('leaves the highlight of a hidden overlay alone', () => {
      const f = mountTwo();
      f.canvas.setAnnotationsShown(true, true, [f.board]);
      select(f, f.paymentsNode);
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${TEAM}` });
      f.canvas.removeSelectedHighlights();
      expect(highlightedBy(f, f.paymentsNode)).toEqual([f.board]);
    });

    it('acts on each of several that are selected, in the one overlay', () => {
      const f = mountTwo();
      highlight(f, f.shopNode, f.workshop);
      select(f, f.shopNode, f.paymentsNode);
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${BOARD}` });
      f.canvas.removeSelectedHighlights();
      expect([highlightedBy(f, f.shopNode), highlightedBy(f, f.paymentsNode)]).toEqual([[f.workshop], [f.workshop]]);
      f.canvas.removeSelectedHighlights();
      expect([highlightedBy(f, f.shopNode), highlightedBy(f, f.paymentsNode)]).toEqual([[], []]);
      // One step for both.
      f.commandStack.undo();
      expect([highlightedBy(f, f.shopNode), highlightedBy(f, f.paymentsNode)]).toEqual([[f.workshop], [f.workshop]]);
      // Only what the chosen overlay does not highlight yet is given a highlight.
      f.canvas.setDrawingInto(f.board);
      f.views.setOverlayAppearance(f.viewIri, f.shopNode, f.board, { fillColor: GREEN });
      f.canvas.syncFromStore();
      expect(f.canvas.highlightChoices().highlight).toBe(`Highlight in ${BOARD}`);
      f.canvas.highlightSelected();
      expect(f.views.getNode(f.viewIri, f.shopNode)?.overlayAppearances?.[f.board]?.fillColor).toBe(GREEN);
      expect(f.views.getNode(f.viewIri, f.paymentsNode)?.overlayAppearances?.[f.board]?.fillColor).toBe(RED);
    });

    it('takes away a highlight whose overlay is not in the model after those that are, and gives it no name', () => {
      const f = mountTwo();
      const third = newOverlay(f, 'Zoning');
      loseOverlay(f, f.workshop);
      select(f, f.paymentsNode);
      expect(f.canvas.highlightChoices()).toEqual({ remove: `Remove highlight in ${BOARD}` });
      f.canvas.removeSelectedHighlights();
      expect([highlightedBy(f, f.paymentsNode), f.canvas.highlightChoices()]).toEqual([[f.workshop], { remove: 'Remove highlight' }]);
      f.canvas.removeSelectedHighlights();
      expect(highlightedBy(f, f.paymentsNode)).toEqual([]);
      // A choice in *Draw in* that the model does not have any more counts as *Diagram*.
      highlight(f, f.shopNode, third);
      f.canvas.setDrawingInto(f.workshop);
      select(f, f.shopNode);
      expect(f.canvas.highlightChoices()).toEqual({ remove: 'Remove highlight in Zoning' });
    });

    it('changes the entry on the pad when another overlay is chosen in Draw in', () => {
      const f = mountTwo();
      highlight(f, f.shopNode, f.board);
      select(f, f.shopNode);
      const shown = () => {
        const { entries } = f.service<{ _current: { entries: Record<string, { title: string }> } }>('contextPad')._current;
        return [entries['highlight']?.title, entries['remove-highlight']?.title];
      };
      expect(shown()).toEqual([undefined, `Remove highlight in ${BOARD}`]);
      f.canvas.setDrawingInto(f.workshop);
      expect(shown()).toEqual([`Highlight in ${TEAM}`, undefined]);
      f.canvas.setDrawingInto(undefined);
      expect(shown()).toEqual([undefined, `Remove highlight in ${BOARD}`]);
    });

    it('opens the Appearance tab on the overlay that Remove highlight names, and on another one when asked', () => {
      const f = mountTwo();
      select(f, f.paymentsNode);
      const tab = (scope?: 'every' | 'overlay', overlay?: string) => {
        const { scope: opened, overlay: about, own } = f.canvas.selectedAppearance(scope, overlay)!;
        return [opened, about?.name, about?.highlighted ?? false, own.fillColor];
      };
      expect(f.canvas.selectedAppearance()!.overlays).toEqual([{ iri: f.board, name: BOARD }, { iri: f.workshop, name: TEAM }]);
      expect(tab()).toEqual(['overlay', BOARD, true, RED]);
      expect(tab(undefined, f.workshop)).toEqual(['overlay', TEAM, true, GREEN]);
      expect(tab('every', f.workshop)).toEqual(['every', TEAM, true, undefined]);
      f.canvas.setDrawingInto(f.workshop);
      expect(tab()).toEqual(['overlay', TEAM, true, GREEN]);
      expect(tab(undefined, f.board)).toEqual(['overlay', BOARD, true, RED]);
      // An overlay that does not highlight it: the look under the highlights.
      const third = newOverlay(f, 'Zoning');
      f.canvas.syncFromStore();
      expect(tab(undefined, third)).toEqual(['every', 'Zoning', false, undefined]);
      // One that the model does not have is not taken.
      loseOverlay(f, third);
      expect(tab(undefined, third)).toEqual(['overlay', TEAM, true, GREEN]);
      // Nothing highlighted: the one that *Highlight* names.
      select(f, f.shopNode);
      expect(tab()).toEqual(['every', TEAM, false, undefined]);
      // One overlay left in the model: no list.
      loseOverlay(f, f.workshop);
      expect(f.canvas.selectedAppearance()!.overlays).toBeUndefined();
    });
  });

  describe('Move to ‹name› (Req 3.53)', () => {
    const overlayOf = (f: Mounted, iri: string) =>
      [...f.views.getNodes(f.viewIri).map((n) => [n.nodeIri, n.overlay]), ...f.views.getLinks(f.viewIri).map((l) => [l.linkIri, l.overlay])].find(([key]) => key === iri)?.[1];
    const moves = (f: Mounted, iri: string) => f.menuOn(iri).filter((action) => action.id.startsWith('move-annotation'));
    const labels = (f: Mounted, iri: string) => moves(f, iri).map((action) => action.label);
    const JOINED = 'a line joins it to an annotation that is not selected. Select both, or delete the line.';

    it('moves a note with its line to the other overlay, as one step', () => {
      const f = mountTwo();
      expect(labels(f, f.boardNote)).toEqual(['Move to Team workshop']);
      const ids = f.menuOn(f.boardNote).map((action) => action.id);
      expect(ids.indexOf('make-diagram')).toBe(ids.indexOf('move-annotation-0') + 1);
      moves(f, f.boardNote)[0]!.run();
      expect(f.actions.at(-1)).toEqual(['move-annotation', f.boardNote, f.workshop]);
      const statements = f.store.getQuads(null, null, null).length;
      f.canvas.moveAnnotations([f.boardNote], f.workshop);
      expect([f.boardNote, f.boardLine].map((iri) => overlayOf(f, iri))).toEqual([f.workshop, f.workshop]);
      expect(f.store.getQuads(null, null, null)).toHaveLength(statements);
      expect([f.drawnOf(f.boardNote)?.businessObject?.overlay, f.drawnOf(f.boardLine)?.businessObject?.overlay]).toEqual([f.workshop, f.workshop]);
      expect([labels(f, f.boardNote), f.notices]).toEqual([['Move to Board, January'], []]);
      f.commandStack.undo();
      expect([f.boardNote, f.boardLine].map((iri) => overlayOf(f, iri))).toEqual([f.board, f.board]);
      f.commandStack.redo();
      expect([f.boardNote, f.boardLine].map((iri) => overlayOf(f, iri))).toEqual([f.workshop, f.workshop]);
    });

    it('moves two notes that a line joins together only, and says why one alone stays', () => {
      const f = mountTwo();
      const other = f.views.addFigure(f.viewIri, { kind: 'note', text: 'From April', bounds: { x: 400, y: 200, width: 140, height: 40 }, overlay: f.board });
      const between = f.views.addConnector(f.viewIri, { sourceNodeIri: f.boardNote, targetNodeIri: other })!;
      const third = f.views.addFigure(f.viewIri, { kind: 'note', text: 'From May', bounds: { x: 400, y: 280, width: 140, height: 40 }, overlay: f.board });
      f.canvas.syncFromStore();
      const places = () => [f.boardNote, other, between, f.boardLine, third].map((iri) => overlayOf(f, iri) === f.board);
      f.canvas.moveAnnotations([f.boardNote], f.workshop);
      expect([places(), f.notices]).toEqual([[true, true, true, true, true], [`It stays where it is: ${JOINED}`]]);
      // One of two is joined to a note that is not selected, so both stay.
      f.canvas.moveAnnotations([other, third], f.workshop);
      expect([places(), f.notices.at(-1)]).toEqual([
        [true, true, true, true, true],
        'They stay where they are: a line joins one of them to an annotation that is not selected. Select that one as well, or delete the line.',
      ]);
      select(f, f.boardNote, other);
      expect(labels(f, f.boardNote)).toEqual(['Move to Team workshop']);
      f.canvas.moveAnnotations([f.boardNote, other], f.workshop);
      expect([places(), f.notices.length]).toEqual([[false, false, false, false, true], 2]);
      f.commandStack.undo();
      expect(places()).toEqual([true, true, true, true, true]);
    });

    it('moves what is inside a group with it, and leaves a group that holds an element where it is', () => {
      const f = mountTwo();
      const group = f.views.addFigure(f.viewIri, { kind: 'group', text: 'Options', bounds: { x: 600, y: 300, width: 200, height: 120 }, overlay: f.board });
      const inside = f.views.addFigure(f.viewIri, { kind: 'note', text: 'Buy', bounds: { x: 620, y: 340, width: 100, height: 40 }, parentIri: group, overlay: f.board });
      f.canvas.syncFromStore();
      f.canvas.moveAnnotations([group], f.workshop);
      expect([overlayOf(f, group), overlayOf(f, inside)]).toEqual([f.workshop, f.workshop]);
      expect((f.drawnOf(inside) as { parent?: Drawn }).parent).toBe(f.drawnOf(group));
      // Another tool can write an element into a group of an overlay.
      f.store.addQuads(f.store.getQuads(null, null, nn(group)).filter((q) => q.subject.value === inside).map(({ predicate, object, graph }) => ({ termType: 'Quad', value: '', subject: nn(f.shopNode), predicate, object, graph }) as Quad));
      f.canvas.syncFromStore();
      f.canvas.moveAnnotations([group], f.board);
      expect([overlayOf(f, group), f.notices]).toEqual([f.workshop, ['It stays where it is: it holds an element or a view reference, which are the diagram’s.']]);
    });

    it('moves an annotation whose own overlay is not in the model, to any that is', () => {
      const f = mountTwo();
      loseOverlay(f, f.workshop);
      expect(labels(f, f.teamNote)).toEqual(['Move to Board, January']);
      f.canvas.moveAnnotations([f.teamNote], f.board);
      expect([overlayOf(f, f.teamNote), hasLooseAnnotations(f.store)]).toEqual([f.board, true]);
      select(f, f.paymentsNode);
      f.canvas.removeSelectedHighlights(f.workshop);
      expect(hasLooseAnnotations(f.store)).toBe(false);
      // An overlay that is gone by the time it is chosen takes nothing, and neither does the one that the note is in. No
      // notice says that a line is the reason.
      f.canvas.moveAnnotations([f.teamNote], f.workshop);
      f.canvas.moveAnnotations([f.teamNote], f.board);
      expect([overlayOf(f, f.teamNote), f.notices]).toEqual([f.board, []]);
    });

    it('is offered for annotations alone, while the model has another overlay and the module is on', () => {
      const f = mountTwo();
      expect([labels(f, f.diagramNote), labels(f, f.shopNode), labels(f, f.boardLine)]).toEqual([[], [], []]);
      // Selected together with a note of the diagram, which stays in the diagram.
      select(f, f.diagramNote, f.boardNote);
      expect(labels(f, f.diagramNote)).toEqual(['Move to Team workshop']);
      f.canvas.moveAnnotations([f.diagramNote, f.boardNote], f.workshop);
      expect([overlayOf(f, f.diagramNote), overlayOf(f, f.boardNote)]).toEqual([undefined, f.workshop]);
      f.commandStack.undo();
      // Notes of both overlays: either can take all of them.
      select(f, f.teamNote, f.boardNote);
      expect(labels(f, f.teamNote)).toEqual(['Move to Board, January', 'Move to Team workshop']);
      f.canvas.moveAnnotations([f.teamNote, f.boardNote], f.workshop);
      expect([overlayOf(f, f.teamNote), overlayOf(f, f.boardNote)]).toEqual([f.workshop, f.workshop]);
      f.canvas.setAnnotating(false);
      f.canvas.moveAnnotations([f.teamNote], f.board);
      expect(overlayOf(f, f.teamNote)).toBe(f.workshop);
      f.canvas.setAnnotating(true);
      loseOverlay(f, f.board);
      expect(labels(f, f.teamNote)).toEqual([]);
    });

    it('is one entry that opens a list when there are four other overlays or more', async () => {
      const f = mountTwo();
      newOverlay(f, 'Sprint 10');
      newOverlay(f, 'Sprint 2');
      expect(labels(f, f.boardNote)).toEqual(['Move to Sprint 2', 'Move to Sprint 10', 'Move to Team workshop']);
      newOverlay(f, 'Zoning');
      expect(moves(f, f.boardNote).map((action) => [action.id, action.label])).toEqual([['move-annotation', 'Move to…']]);
      const popup = f.service<{ isOpen(): boolean; close(): void }>('popupMenu');
      expect(popup.isOpen()).toBe(false);
      moves(f, f.boardNote)[0]!.run();
      // waitFor gives up after one second by default. On a slow machine, such as a CI runner, garbage collection can
      // hold up the menu for longer than that.
      await vi.waitFor(() => expect(popup.isOpen()).toBe(true), { timeout: 10_000 });
      popup.close();
      const list = f.canvas.moveAnnotationMenuProvider.getPopupMenuEntries(f.drawnOf(f.boardNote)) as Record<string, { label: string; action(): void }>;
      expect(Object.values(list).map((entry) => entry.label)).toEqual(['Move to Sprint 2', 'Move to Sprint 10', 'Move to Team workshop', 'Move to Zoning']);
      Object.values(list)[2]!.action();
      expect(f.actions.at(-1)).toEqual(['move-annotation', f.boardNote, f.workshop]);
      // With notes of two overlays selected, the list has the overlay of each as well.
      select(f, f.boardNote, f.teamNote);
      const both = f.canvas.moveAnnotationMenuProvider.getPopupMenuEntries(f.drawnOf(f.boardNote)) as typeof list;
      expect(Object.values(both).map((entry) => entry.label)).toEqual(['Move to Board, January', 'Move to Sprint 2', 'Move to Sprint 10', 'Move to Team workshop', 'Move to Zoning']);
    });
  });
});

/** The ways to hide the annotations of an overlay, and to show them again. */
const WAYS_TO_HIDE: Array<[string, (f: { canvas: DiagramCanvas; overlay: string }, hidden: boolean) => void]> = [
  ['the Annotations switch', ({ canvas }, hidden) => canvas.setAnnotationsShown(!hidden)],
  ['the tick of their overlay', ({ canvas, overlay }, hidden) => canvas.setAnnotationsShown(true, true, hidden ? [overlay] : [])],
  ['the Annotations module', ({ canvas }, hidden) => canvas.setAnnotating(!hidden)],
];

describe.each(WAYS_TO_HIDE)('undo and redo while annotations are hidden by %s (Req 3.51)', (_by, hide) => {
  /** Mounts the plain model with one note drawn into a new overlay. */
  const mountNote = () => {
    const f = mountPlain();
    f.canvas.setDrawingInto(NEW_OVERLAY);
    const before = f.views.getNodes(f.viewIri).map((n) => n.nodeIri);
    f.drop((event) => f.canvas.startCreateFigure('note', undefined, event), { x: 700, y: 100 });
    const note = f.newNodes(before)[0]!.nodeIri;
    const inModel = () => f.views.getNode(f.viewIri, note);
    const modeling = f.service<{ moveElements(shapes: unknown[], delta: { x: number; y: number }): void; removeElements(shapes: unknown[]): void }>('modeling');
    return { ...f, overlay: overlaysOf(f.store)[0]!.iri, note, inModel, modeling, drawn: () => Boolean(f.drawnOf(note)) };
  };

  it('puts a note back in the model without drawing it, and draws it when it is shown again', () => {
    const f = mountNote();
    f.commandStack.undo();
    expect([f.inModel(), f.drawn()]).toEqual([undefined, false]);
    hide(f, true);
    f.commandStack.redo();
    expect([Boolean(f.inModel()), f.drawn()]).toEqual([true, false]);
    hide(f, false);
    expect(f.drawn()).toBe(true);
  });

  it('moves a note in the model that was moved before it was hidden', () => {
    const f = mountNote();
    const start = f.inModel()!.bounds.x;
    f.modeling.moveElements([f.drawnOf(f.note)], { x: 50, y: 0 });
    f.commandStack.undo();
    hide(f, true);
    f.commandStack.redo();
    expect([f.inModel()!.bounds.x, f.drawn()]).toEqual([start + 50, false]);
    f.commandStack.undo();
    expect([f.inModel()!.bounds.x, f.drawn()]).toEqual([start, false]);
    hide(f, false);
    expect((f.drawnOf(f.note) as unknown as { x: number }).x).toBe(start);
  });

  it('deletes a note again that was deleted before it was hidden, and brings it back', () => {
    const f = mountNote();
    f.modeling.removeElements([f.drawnOf(f.note)]);
    expect(f.inModel()).toBeUndefined();
    f.commandStack.undo();
    hide(f, true);
    f.commandStack.redo();
    expect([f.inModel(), f.drawn()]).toEqual([undefined, false]);
    hide(f, false);
    expect(f.drawn()).toBe(false);
    f.commandStack.undo();
    expect([Boolean(f.inModel()), f.drawn(), overlaysOf(f.store).length]).toEqual([true, true, 1]);
  });
});

describe('copying two items that a line of an overlay joins (Req 3.50)', () => {
  /** What the system clipboard holds, by type. A copy reaches another window through it alone. */
  const clipboard = new Map<string, string>();
  /** Fires the browser's copy or paste event on the page. */
  const fire = (type: 'copy' | 'paste') => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const data = { files: [], items: [], types: [...clipboard.keys()], getData: (kind: string) => clipboard.get(kind) ?? '', setData: (kind: string, value: string) => void clipboard.set(kind, value) };
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.dispatchEvent(event);
  };

  /**
   * Makes a new model. Its diagram has an element and a note, and neither is an annotation. If `joined` is true, a line
   * joins the two, and that line is an annotation in the overlay *Board*.
   */
  const newModel = (joined: boolean) => {
    const store = new ObservableRdfStore(base);
    const elements = new OxigraphElementManager(store);
    const views = new OxigraphViewManager(store);
    const { modelIri, viewIri } = new ModelSession(store, elements, views).newModel({ label: 'Test' });
    const element = elements.createElement(COMPONENT, modelIri, { label: 'Web shop' }).value;
    const node = views.addElementToView(viewIri, element, { x: 0, y: 0, width: 120, height: 55 });
    const note = views.addFigure(viewIri, { kind: 'note', text: 'Settled in 2026', bounds: { x: 300, y: 0, width: 120, height: 40 } });
    const board = newOverlayChange(store, modelIri, 'Board');
    store.addQuads(board.add);
    if (joined) views.addConnector(viewIri, { sourceNodeIri: note, targetNodeIri: node }, undefined, undefined, board.iri);
    return { store, elements, views, modelIri, viewIri, overlay: board.iri, ends: [node, note] };
  };

  /** Opens a window on `model`, in place of the window before. Nothing has been copied in the new window. */
  const openWindow = (model: ReturnType<typeof newModel>) => {
    const { store, elements, views, modelIri, viewIri, overlay } = model;
    mounted?.destroy();
    const canvas = new DiagramCanvas({
      container: document.body.appendChild(document.createElement('div')),
      eventBus: new EventBus(),
      elementManager: elements,
      relationshipManager: new OxigraphRelationshipManager(store),
      paletteDefinition: palette,
      modelIri,
      classClosure: buildClassClosure(base),
      rdfStore: store,
      viewManager: views,
      changeStore: store,
      clipboard: { source: () => ({ metamodelIris: [] }), prefixes: () => ({}) },
    });
    mounted = canvas;
    canvas.showView(viewIri);
    const service = <T,>(name: string): T => (canvas.getDiagram() as unknown as { get(n: string): T }).get(name);
    const drawn = () => service<{ getAll(): Drawn[] }>('elementRegistry').getAll();
    return {
      canvas,
      overlay,
      copyEnds: () => {
        service<{ select(shapes: Drawn[]): void }>('selection').select(drawn().filter((d) => model.ends.includes(d.businessObject?.nodeIri ?? d.businessObject?.iri ?? '')));
        fire('copy');
      },
      undo: () => service<{ undo(): void }>('commandStack').undo(),
      redo: () => service<{ redo(): void }>('commandStack').redo(),
      /** Says how many nodes the view has and, for each line, what the line is part of and whether it is drawn. */
      view: () => ({
        nodes: views.getNodes(viewIri).length,
        lines: views.getLinks(viewIri).map(({ linkIri, overlay: of }) => {
          const part = of === undefined ? 'diagram' : of === overlay ? 'Board' : of;
          return `${part}, ${drawn().some((d) => d.businessObject?.linkIri === linkIri || d.businessObject?.iri === linkIri) ? 'drawn' : 'not drawn'}`;
        }),
      }),
    };
  };
  const statements = (store: ObservableRdfStore) =>
    modelQuads(store)
      .map((q) => [q.subject.value, q.predicate.value, q.object.termType, q.object.value].join(' '))
      .sort();

  beforeEach(() => clipboard.clear());

  describe.each(WAYS_TO_HIDE)('while the line is hidden by %s', (_by, hide) => {
    it.each(['the same window', 'another window'])('keeps the pasted line an annotation when the ends are pasted into the same model in %s while the module is off', (where) => {
      const model = newModel(true);
      let f = openWindow(model);
      hide(f, true);
      f.copyEnds();
      if (where === 'another window') f = openWindow(model);
      f.canvas.setAnnotating(false);
      const before = statements(model.store);

      fire('paste');
      expect(f.view()).toEqual({ nodes: 4, lines: ['Board, not drawn', 'Board, not drawn'] });
      const pasted = statements(model.store);
      f.undo();
      expect([f.view(), statements(model.store)]).toEqual([{ nodes: 2, lines: ['Board, not drawn'] }, before]);
      f.redo();
      expect([f.view().nodes, statements(model.store)]).toEqual([4, pasted]);

      // The line is an annotation like any other: it is drawn when annotations are shown again.
      f.canvas.setAnnotating(true);
      f.canvas.setAnnotationsShown(true, true, []);
      expect(f.view()).toEqual({ nodes: 4, lines: ['Board, drawn', 'Board, drawn'] });
    });

    it.each(['on', 'off'])('leaves the line out of another model, which does not have its overlay, while the module is %s there', (there) => {
      const f = openWindow(newModel(true));
      hide(f, true);
      f.copyEnds();
      // The other model has an overlay with the same name, but it is not the same overlay.
      const other = openWindow(newModel(false));
      other.canvas.setAnnotating(there === 'on');
      fire('paste');
      expect(other.view()).toEqual({ nodes: 4, lines: [] });
    });

    it('leaves the line out when its overlay has been deleted since the copy', () => {
      const model = newModel(true);
      const f = openWindow(model);
      hide(f, true);
      f.copyEnds();
      model.store.removeQuads(deleteOverlayChange(model.store, model.views, model.overlay).remove);
      fire('paste');
      expect(f.view()).toEqual({ nodes: 4, lines: [] });
    });
  });

  it('makes the line part of the diagram if it was drawn when it was copied, in the same model while the module is off and in another model', () => {
    const model = newModel(true);
    const f = openWindow(model);
    f.copyEnds();
    f.canvas.setAnnotating(false);
    fire('paste');
    expect(f.view()).toEqual({ nodes: 4, lines: expect.arrayContaining(['Board, not drawn', 'diagram, drawn']) });
    const other = openWindow(newModel(false));
    fire('paste');
    expect(other.view()).toEqual({ nodes: 4, lines: ['diagram, drawn'] });
  });
});

describe('drawing’s look by presentation (Req 3.21)', () => {
  const EXECUTIVE = 'https://example.org/presentations#Executive';
  const DEVELOPER = 'https://example.org/presentations#Developer';
  const select = (f: ReturnType<typeof mountPlain>, ...iris: string[]) =>
    f.service<{ select(elements: unknown, add?: boolean): void }>('selection').select(iris.map((iri) => f.drawnOf(iri)));
  const choose = (f: ReturnType<typeof mountPlain>, context: string | undefined) => {
    f.canvas.notationStyles.activePresentationContext = context;
    f.canvas.notationStyles.activePresentationContextLabel = context ? 'Executive' : undefined;
  };

  it('edits a figure’s and a note’s line’s look for every presentation, its looks for each given beside; says where one is drawn in its place', () => {
    const f = mountPlain();
    f.views.setAppearance!(f.viewIri, f.diagramNote, { fillColor: '#fff59d' });
    f.views.setAppearance!(f.viewIri, f.diagramNote, { fillColor: '#b5c9ff', lineColor: '#1a73e8' }, EXECUTIVE);
    choose(f, EXECUTIVE);
    select(f, f.diagramNote);
    const note = f.canvas.selectedAppearance()!;
    // Its look for every presentation, though one is chosen and has a look of its own: said, not edited.
    expect([note.scope, note.own.fillColor, note.contextLook]).toEqual(['every', '#fff59d', true]);
    expect(note.byPresentation!.looks).toEqual({ [EXECUTIVE]: { fillColor: '#b5c9ff', lineColor: '#1a73e8' } });
    // What it is drawn with for executives where theirs sets nothing: its look for every presentation, over its defaults.
    expect(note.byPresentation!.under[EXECUTIVE]).toMatchObject({ fillColor: '#fff59d', fontSize: note.defaults.fontSize });
    expect(note.byPresentation!.every.fillColor).toBe('#fff59d');
    // Asked for the presentation's scope, still every presentation's: drawing has none other.
    expect(f.canvas.selectedAppearance('context')!.scope).toBe('every');
    // For developers, nothing of its own there: nothing to say.
    choose(f, DEVELOPER);
    expect(f.canvas.selectedAppearance()!.contextLook).toBeUndefined();

    // A note's line, the same; a relationship's line keeps the presentation's scope, and none by presentation.
    f.views.setAppearance!(f.viewIri, f.diagramNoteLine, { lineColor: '#7a0019' }, EXECUTIVE);
    f.views.setAppearance!(f.viewIri, f.servingLine, { lineColor: '#7a0019' }, EXECUTIVE);
    choose(f, EXECUTIVE);
    select(f, f.diagramNoteLine);
    const line = f.canvas.selectedAppearance()!;
    expect([line.scope, line.contextLook, line.byPresentation?.looks]).toEqual(['every', true, { [EXECUTIVE]: { lineColor: '#7a0019' } }]);
    select(f, f.servingLine);
    const relationship = f.canvas.selectedAppearance()!;
    expect([relationship.scope, relationship.contextLook, relationship.byPresentation]).toEqual(['context', undefined, undefined]);
    // In the scope of every presentation, its look for executives drawn in place of the fields': said.
    expect(f.canvas.selectedAppearance('every')!.contextLook).toBe(true);
    // A figure and an element's placement together: the scopes of an element's, none by presentation.
    select(f, f.diagramNote, f.paymentsNode);
    expect(f.canvas.selectedAppearance()!.byPresentation).toBeUndefined();
  });

  it('takes a shape’s shape for what it is, not a look of its own for every presentation', () => {
    const f = mountPlain();
    const shape = f.views.addFigure(f.viewIri, { kind: 'shape', shapeType: `${NAMESPACES['arch-vis']}Ellipse`, text: 'Zone', bounds: { x: 600, y: 700, width: 120, height: 80 } });
    f.canvas.syncFromStore();
    choose(f, EXECUTIVE);
    // With an element's placement after it — the scopes an element's has — the presentation's, as nothing else is set.
    select(f, shape, f.paymentsNode);
    expect(f.canvas.selectedAppearance()!.scope).toBe('context');
  });
});
