/** Which diagrams of a model have no positions, and how such a diagram is given to the layout (Req 21.9). */
import { describe, it, expect, beforeEach } from 'vitest';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { BOUNDS_PREDICATES, IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { DataFactory } from 'n3';
import { hasSize, unplacedDiagrams } from '../unplaced.js';
import { viewLayoutInput } from '../view-layout.js';

const MODEL = 'https://model.example.com/m/model';
const COMPONENT = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';

let store: ObservableRdfStore;
let elements: OxigraphElementManager;
let views: OxigraphViewManager;

const view = (type: 'Diagram' | 'Catalog' = 'Diagram') => views.createView(type, undefined, { modelIri: MODEL }).value;
const place = (viewIri: string, x = 10, y = 20) => {
  const iri = elements.createElement(COMPONENT, MODEL, { label: 'A' }).value;
  views.addElementToView(viewIri, iri, { x, y, width: 120, height: 55 });
  return views.getNodes(viewIri).find((n) => n.elementIri === iri)!.nodeIri;
};
/** Takes away what the model says of a shape's place and size, or only the predicates given. */
const forget = (nodeIri: string, predicates: readonly string[] = BOUNDS_PREDICATES) => {
  for (const p of predicates) store.removeQuads(store.getQuads(DataFactory.namedNode(nodeIri), DataFactory.namedNode(p)));
};

beforeEach(() => {
  store = new ObservableRdfStore(new OxigraphRdfStore());
  elements = new OxigraphElementManager(store);
  views = new OxigraphViewManager(store);
});

describe('the diagrams without positions', () => {
  it('finds a diagram in which no shape has a position, and no other', () => {
    const [pile, arranged, empty] = [view(), view(), view()];
    for (let i = 0; i < 3; i++) forget(place(pile));
    place(arranged);
    expect(unplacedDiagrams(store, views)).toEqual([pile]);
    expect(views.getNodes(empty)).toEqual([]);
  });

  it('leaves out a diagram in which one shape has a position, even at the origin', () => {
    const mixed = view();
    forget(place(mixed));
    place(mixed, 0, 0);
    expect(unplacedDiagrams(store, views)).toEqual([]);
  });

  it('finds a diagram whose shapes have a size and no position', () => {
    const pile = view();
    forget(place(pile), [IRI.boundsX, IRI.boundsY]);
    expect(unplacedDiagrams(store, views)).toEqual([pile]);
  });

  it('does not count annotations: one with a position does not make a diagram arranged', () => {
    const { iri: overlay, add } = newOverlayChange(store, MODEL, 'Board');
    store.addQuads(add);
    const pile = view();
    forget(place(pile));
    views.addFigure(pile, { kind: 'note', text: 'Look here', bounds: { x: 300, y: 300, width: 140, height: 50 }, overlay });
    expect(unplacedDiagrams(store, views)).toEqual([pile]);
  });
});

describe('such a diagram as the layout gets it', () => {
  it('starts at the default origin, with the sizes given for its shapes', () => {
    const pile = view();
    const sized = place(pile);
    forget(sized, [IRI.boundsX, IRI.boundsY]);
    const bare = place(pile);
    forget(bare);
    const nodes = views.getNodes(pile);
    expect(nodes.map((n) => [n.nodeIri, hasSize(store, n)]).sort()).toEqual([[sized, true], [bare, false]].sort());

    const context = { views, typeOf: () => COMPONENT, labelOf: () => 'A', isAssociation: () => false, nameBand: 34 };
    const { input, origin } = viewLayoutInput({ ...context, sizeOf: (n) => (hasSize(store, n) ? n.bounds : { width: 200, height: 90 }) }, pile);
    expect(origin).toEqual({ x: 40, y: 40 });
    expect(input.nodes.find((n) => n.id === sized)).toMatchObject({ width: 120, height: 55 });
    expect(input.nodes.find((n) => n.id === bare)).toMatchObject({ width: 200, height: 90 });
  });
});
