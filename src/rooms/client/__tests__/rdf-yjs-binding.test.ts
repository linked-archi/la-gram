import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import * as Y from 'yjs';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { groupByUnit } from '@linked.archi/kernel/rdf-engine/model-units.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { RdfYjsBinding, keysToQuads } from '../rdf-yjs-binding.js';
import { Relay } from './relay.js';
import { GROUPS_MAP, INTENTS, MARKS_MAP, TRIPLES_MAP, groupLines, groupValue } from '../../protocol.js';
import { SingleValued, type QuadSource } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { Parser, Store } from 'n3';

const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;
const MODEL = 'urn:la-gram:model/test';
const TYPE = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';

/** Two Y.Docs wired to each other, as a server would relay them. */
function linkedDocs(): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'relay') Y.applyUpdate(b, update, 'relay');
  });
  b.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'relay') Y.applyUpdate(a, update, 'relay');
  });
  return [a, b];
}

/** A client: store + managers + binding. */
function client(doc: Y.Doc, singleValued?: SingleValued) {
  const base = new OxigraphRdfStore();
  const store = new ObservableRdfStore(base);
  const remoteEvents: number[] = [];
  const binding = new RdfYjsBinding(store, doc, {
    onRemoteChange: (c) => remoteEvents.push(c.added.length + c.removed.length),
    ...(singleValued ? { singleValued: () => singleValued } : {}),
  });
  return {
    base,
    store,
    binding,
    remoteEvents,
    elements: new OxigraphElementManager(store),
    views: new OxigraphViewManager(store),
    relationships: new OxigraphRelationshipManager(store),
    keys: () => modelQuads(store).map(quadKey).sort(),
  };
}

/** Returns the lines of both maps of a room's document, sorted. A line that is in two places is listed twice. */
function roomLines(doc: Y.Doc): string[] {
  const lines = [...doc.getMap(TRIPLES_MAP).keys()];
  doc.getMap<string>(GROUPS_MAP).forEach((value) => lines.push(...groupLines(value)));
  return lines.sort();
}

/** Returns the lines of a document's entry in `groups`, sorted. Returns an empty list if the entry does not exist. */
function entry(doc: Y.Doc, key: string): string[] {
  return groupLines(doc.getMap<string>(GROUPS_MAP).get(key)).sort();
}

/**
 * Returns the layout that the units of a client's model give: the value of each entry of `groups`, by its key, and
 * the keys of `triples`, as the kernel sorts the model into units.
 */
function layoutOf(keys: string[]): { groups: Map<string, string>; triples: string[] } {
  const { units, others } = groupByUnit(keys.map((key) => `${key} .`));
  const strip = (line: string) => line.slice(0, -2);
  return {
    groups: new Map([...units].map(([key, lines]) => [key, groupValue(lines.map(strip))])),
    triples: others.map(strip).sort(),
  };
}

/** Returns the layout of a room's document: the value of each entry of `groups`, by its key, and the keys of `triples`. */
function layoutIn(doc: Y.Doc): { groups: Map<string, string>; triples: string[] } {
  return {
    groups: new Map([...doc.getMap<string>(GROUPS_MAP).entries()]),
    triples: [...doc.getMap(TRIPLES_MAP).keys()].sort(),
  };
}

const SERVING = 'https://meta.linked.archi/archimate4/onto#Serving';
const SERVES = 'https://meta.linked.archi/archimate4/onto#serves';
const FLOW = 'https://meta.linked.archi/archimate4/onto#Flow';
const FLOWS = 'https://meta.linked.archi/archimate4/onto#flowsTo';

/**
 * Adds to a client's store the metamodel's statements that a serving relationship reifies `serves` and a flow
 * relationship `flowsTo`, so that a reconnection or a retype moves that triple too. They are in a graph of their own,
 * which the room does not share.
 */
function addMappings(c: Pick<ReturnType<typeof client>, 'store'>): void {
  const { quad, namedNode } = DataFactory;
  const graph = namedNode('urn:la-gram:test/metamodel');
  c.store.addQuads([
    quad(namedNode(SERVING), namedNode(IRI.unqualifiedForm), namedNode(SERVES), graph),
    quad(namedNode(FLOW), namedNode(IRI.unqualifiedForm), namedNode(FLOWS), graph),
  ] as never);
}

/**
 * Draws a model on a client: three application components and a serving relationship from the first to the second,
 * all on one diagram, with the relationship's line drawn along two bend points.
 */
function drawModel(c: Pick<ReturnType<typeof client>, 'elements' | 'relationships' | 'views'>) {
  const billing = c.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
  const portal = c.elements.createElement(TYPE, MODEL, { label: 'Portal' }).value;
  const crm = c.elements.createElement(TYPE, MODEL, { label: 'CRM' }).value;
  const serving = c.relationships.createQualifiedRelationship({
    typeIri: SERVING,
    predicateIri: SERVES,
    sourceIri: billing,
    targetIri: portal,
    modelIri: MODEL,
  }).iri;
  const view = c.views.createView('Diagram', undefined, { modelIri: MODEL }).value;
  const nodes = {
    billing: c.views.addElementToView(view, billing, { x: 0, y: 0, width: 120, height: 55 }),
    portal: c.views.addElementToView(view, portal, { x: 400, y: 0, width: 120, height: 55 }),
    crm: c.views.addElementToView(view, crm, { x: 0, y: 200, width: 120, height: 55 }),
  };
  const link = c.views.addRelationshipToView(view, serving, [
    { x: 200, y: 27 },
    { x: 300, y: 27 },
  ]) as string;
  return { billing, portal, crm, serving, view, nodes, link };
}

/** Sends each document's changes that the other has not had, both ways, as two clients that connect again do. */
function exchange(da: Y.Doc, db: Y.Doc): void {
  Y.applyUpdate(db, Y.encodeStateAsUpdate(da, Y.encodeStateVector(db)));
  Y.applyUpdate(da, Y.encodeStateAsUpdate(db, Y.encodeStateVector(da)));
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function pair() {
  const [da, db] = linkedDocs();
  const a = client(da);
  const b = client(db);
  cleanups.push(() => {
    a.binding.stop();
    b.binding.stop();
    a.base.dispose();
    b.base.dispose();
  });
  return { a, b };
}

describe('keysToQuads', () => {
  const store = new ObservableRdfStore(new OxigraphRdfStore());

  it('round-trips quads through their N-Triples keys, literals and blank nodes included', () => {
    const quads = [
      DataFactory.quad(DataFactory.namedNode('urn:s'), DataFactory.namedNode('urn:p'), DataFactory.literal('Ünïcode "quoted"\nline', 'en')),
      DataFactory.quad(DataFactory.namedNode('urn:s'), DataFactory.namedNode('urn:p'), DataFactory.literal('12.5', DataFactory.namedNode(NAMESPACES.xsd + 'double'))),
      DataFactory.quad(DataFactory.blankNode('b1'), DataFactory.namedNode('urn:p'), DataFactory.namedNode('urn:o')),
    ];
    const keys = quads.map((q) => quadKey(q as never));
    expect(keys.map((k) => keysToQuads(store, [k])).map((qs) => quadKey(qs[0]))).toEqual(keys);
  });

  it('round-trips an RDF 1.2 triple term (a relationship’s rdf:reifies), nested ones too', () => {
    const { namedNode, quad } = DataFactory;
    const triple = quad(namedNode('urn:a'), namedNode('urn:p'), namedNode('urn:b'));
    const quads = [
      quad(namedNode('urn:r'), namedNode(NAMESPACES.rdf + 'reifies'), triple),
      quad(namedNode('urn:q'), namedNode(NAMESPACES.rdf + 'reifies'), quad(namedNode('urn:r'), namedNode('urn:says'), triple)),
    ];
    const keys = quads.map((q) => quadKey(q as never));
    expect(keys[0]).toBe('<urn:r> <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( <urn:a> <urn:p> <urn:b> )>>');
    const back = keysToQuads(store, keys);
    expect(back.map((q) => quadKey(q))).toEqual(keys);
    expect(back[0].object.termType).toBe('Quad');
  });
});

describe('RdfYjsBinding', () => {
  it('an edit on one client appears on the other, and nothing echoes back', () => {
    const { a, b } = pair();
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);

    const el = a.elements.createElement(TYPE, MODEL, { label: 'Order Service' }).value;

    expect(b.keys()).toEqual(a.keys());
    expect(b.store.getQuads(nn(el)).length).toBeGreaterThan(0);
    expect(b.remoteEvents.length).toBe(1);
    // A's own change came back to A as nothing.
    expect(a.remoteEvents.length).toBe(0);

    b.elements.deleteElement(el);
    expect(a.store.getQuads(nn(el))).toHaveLength(0);
  });

  it('puts the model of the client that creates a room into it, and gives it to a client that joins', () => {
    const { a, b } = pair();
    a.elements.createElement(TYPE, MODEL, { label: 'Local on A' });
    b.elements.createElement(TYPE, MODEL, { label: 'Local on B (discarded)' });

    expect(a.binding.start(INTENTS.create)).toBe(false);
    expect(b.binding.start(INTENTS.join)).toBe(true);

    expect(b.keys()).toEqual(a.keys());
    expect(b.keys().join('\n')).toContain('Local on A');
    expect(b.keys().join('\n')).not.toContain('Local on B');
    expect(a.remoteEvents).toEqual([]);
  });

  it('changes nothing in the store of a client that joins with the room’s triples already', () => {
    const { a, b } = pair();
    a.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    a.binding.start(INTENTS.create);
    b.store.addQuads(modelQuads(a.store));
    const changes: number[] = [];
    b.store.subscribe((change) => changes.push(change.added.length + change.removed.length));

    expect(b.binding.start(INTENTS.join)).toBe(false);
    expect(changes).toEqual([]);
    expect(b.remoteEvents).toEqual([]);
    expect(b.keys()).toEqual(a.keys());
  });

  it('changes only the triples that differ in the store of a client that joins', () => {
    const { a, b } = pair();
    const kept = a.elements.createElement(TYPE, MODEL, { label: 'Kept' }).value;
    a.binding.start(INTENTS.create);
    b.store.addQuads(modelQuads(a.store).filter((q) => q.subject.value === kept));
    b.elements.createElement(TYPE, MODEL, { label: 'Only on B' });
    const room = a.keys();
    const differing = b.keys().filter((key) => !room.includes(key)).length + room.filter((key) => !b.keys().includes(key)).length;
    expect(differing).toBeGreaterThan(0);

    expect(b.binding.start(INTENTS.join)).toBe(true);
    expect(b.keys()).toEqual(room);
    expect(b.remoteEvents).toEqual([differing]);
  });

  it('marks each change of a client in the document, so that a deletion alone advances the client’s clock', () => {
    const [doc] = linkedDocs();
    const a = client(doc);
    cleanups.push(() => {
      a.binding.stop();
      a.base.dispose();
    });
    a.binding.start(INTENTS.create);
    const el = a.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    const clock = () => Y.decodeStateVector(Y.encodeStateVector(doc)).get(doc.clientID) ?? 0;
    const before = clock();

    a.elements.deleteElement(el);

    expect(roomLines(doc)).toEqual(a.keys());
    expect(clock()).toBeGreaterThan(before);
    expect([...doc.getMap(MARKS_MAP).keys()]).toEqual([String(doc.clientID)]);
  });

  it('concurrent moves of the same node converge to one set of bounds on both clients', () => {
    const [da, db] = [new Y.Doc(), new Y.Doc()];
    const a = client(da);
    const b = client(db);
    cleanups.push(() => {
      a.binding.stop();
      b.binding.stop();
      a.base.dispose();
      b.base.dispose();
    });
    // Same starting state on both, then offline.
    a.binding.start(INTENTS.create);
    const el = a.elements.createElement(TYPE, MODEL).value;
    const view = a.views.createView('Diagram', undefined, { modelIri: MODEL }).value;
    a.views.addElementToView(view, el, { x: 0, y: 0, width: 120, height: 55 });
    Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
    b.binding.start(INTENTS.join);

    // Both move the node while disconnected.
    a.views.updateNodeBounds(view, el, { x: 100, y: 0, width: 120, height: 55 });
    b.views.updateNodeBounds(view, el, { x: 300, y: 50, width: 120, height: 55 });

    // Reconnect: exchange everything.
    Y.applyUpdate(db, Y.encodeStateAsUpdate(da, Y.encodeStateVector(db)));
    Y.applyUpdate(da, Y.encodeStateAsUpdate(db, Y.encodeStateVector(da)));
    // Normalisation retracts losers as local changes; relay those too.
    Y.applyUpdate(db, Y.encodeStateAsUpdate(da, Y.encodeStateVector(db)));
    Y.applyUpdate(da, Y.encodeStateAsUpdate(db, Y.encodeStateVector(da)));

    const boundsX = (c: typeof a) =>
      c.store.getQuads(null, nn(NAMESPACES['arch-vis'] + 'bounds-x')).filter((q) => q.graph.termType === 'DefaultGraph');
    expect(boundsX(a)).toHaveLength(1);
    expect(boundsX(b)).toHaveLength(1);
    expect(a.keys()).toEqual(b.keys());
    expect(roomLines(da)).toEqual(a.keys());
  });

  // Two faults that are repaired, each written as tests of the behaviour that the repair gives. The steps run in
  // `beforeEach` and the tests only compare, so a step that throws is not mistaken for the fault. The first test of each
  // pair proves that the steps ran.
  describe('two moves of one node that both clients made while disconnected', () => {
    let positions: { a: string; b: string };

    beforeEach(() => {
      const [da, db] = [new Y.Doc(), new Y.Doc()];
      const a = client(da);
      const b = client(db);
      cleanups.push(() => {
        a.binding.stop();
        b.binding.stop();
        a.base.dispose();
        b.base.dispose();
      });
      // Both clients start from the same model, then lose the connection.
      a.binding.start(INTENTS.create);
      const el = a.elements.createElement(TYPE, MODEL).value;
      const view = a.views.createView('Diagram', undefined, { modelIri: MODEL }).value;
      a.views.addElementToView(view, el, { x: 0, y: 0, width: 120, height: 55 });
      Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
      b.binding.start(INTENTS.join);

      a.views.updateNodeBounds(view, el, { x: 100, y: 300, width: 120, height: 55 });
      b.views.updateNodeBounds(view, el, { x: 300, y: 100, width: 120, height: 55 });

      // The clients connect again and exchange everything. They exchange a second time because each client retracts
      // the values that lose, and those retractions are changes too.
      for (let i = 0; i < 2; i++) {
        Y.applyUpdate(db, Y.encodeStateAsUpdate(da, Y.encodeStateVector(db)));
        Y.applyUpdate(da, Y.encodeStateAsUpdate(db, Y.encodeStateVector(da)));
      }
      const position = (c: typeof a) => {
        const bounds = c.views.getNode(view, el)!.bounds;
        return `${bounds.x},${bounds.y}`;
      };
      positions = { a: position(a), b: position(b) };
    });

    it('end at one position, the same on both clients', () => {
      expect(positions.a).toBe(positions.b);
    });

    // A node's bounds are one entry of the document, and Yjs keeps one client's entry, so x and y come from the same
    // move. Settled one value at a time, on the greatest value of each, the node would end at 300,300.
    it('end at a position that one of the two editors chose', () => {
      expect(['100,300', '300,100']).toContain(positions.a);
    });
  });

  describe('a client that creates a room and a client that joins it at the same moment, each with a model of its own', () => {
    const MODEL_CLASS = NAMESPACES.arch + 'Model';
    let models: { a: string[]; b: string[] };

    beforeEach(() => {
      const [da, db] = [new Y.Doc(), new Y.Doc()];
      const a = client(da);
      const b = client(db);
      cleanups.push(() => {
        a.binding.stop();
        b.binding.stop();
        a.base.dispose();
        b.base.dispose();
      });
      const { quad, namedNode } = DataFactory;
      const aModel = (iri: string) => quad(namedNode(iri), namedNode(NAMESPACES.rdf + 'type'), namedNode(MODEL_CLASS)) as never;
      a.store.addQuads([aModel('urn:la-gram:model/of-a')]);
      b.store.addQuads([aModel('urn:la-gram:model/of-b')]);

      // Each client finds the room empty, before it has heard of the other. Only the client that creates the room puts
      // its model into it (key design decision 136).
      a.binding.start(INTENTS.create);
      b.binding.start(INTENTS.join);
      Y.applyUpdate(db, Y.encodeStateAsUpdate(da, Y.encodeStateVector(db)));
      Y.applyUpdate(da, Y.encodeStateAsUpdate(db, Y.encodeStateVector(da)));

      const modelsOf = (c: typeof a) =>
        c.store
          .getQuads(null, nn(NAMESPACES.rdf + 'type'), nn(MODEL_CLASS))
          .filter((q) => q.graph.termType === 'DefaultGraph')
          .map((q) => q.subject.value)
          .sort();
      models = { a: modelsOf(a), b: modelsOf(b) };
    });

    it('end with the same models as each other', () => {
      expect(models.a.length).toBeGreaterThan(0);
      expect(models.a).toEqual(models.b);
    });

    it('end with one model in the room', () => {
      expect(models.a).toHaveLength(1);
    });
  });

  describe('with the metamodels’ single values', () => {
    const EX = 'https://example.org/vocab#';
    const rules = SingleValued.from(
      new Store(
        new Parser().parse(`
          @prefix ex: <${EX}> . @prefix sh: <http://www.w3.org/ns/shacl#> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
          ex:colour a owl:FunctionalProperty .
          ex:ElementShape a sh:NodeShape ; sh:targetClass ex:Element ; sh:property [ sh:path ex:owner ; sh:maxCount 1 ] .`),
      ) as unknown as QuadSource,
    );

    /** Both clients set `values` on `subject` while offline, then reconnect. */
    function concurrently(subject: string, typeIri: string, predicate: string, values: [string, string]) {
      const [da, db] = [new Y.Doc(), new Y.Doc()];
      const a = client(da, rules);
      const b = client(db, rules);
      cleanups.push(() => {
        a.binding.stop();
        b.binding.stop();
        a.base.dispose();
        b.base.dispose();
      });
      const { quad, namedNode, literal } = DataFactory;
      a.binding.start(INTENTS.create);
      a.store.addQuads([quad(namedNode(subject), namedNode(NAMESPACES.rdf + 'type'), namedNode(typeIri)) as never]);
      Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
      b.binding.start(INTENTS.join);
      a.store.addQuads([quad(namedNode(subject), namedNode(predicate), literal(values[0])) as never]);
      b.store.addQuads([quad(namedNode(subject), namedNode(predicate), literal(values[1])) as never]);
      for (let i = 0; i < 2; i++) {
        Y.applyUpdate(db, Y.encodeStateAsUpdate(da, Y.encodeStateVector(db)));
        Y.applyUpdate(da, Y.encodeStateAsUpdate(db, Y.encodeStateVector(da)));
      }
      const values_ = (c: typeof a) => c.store.getQuads(nn(subject), nn(predicate)).map((q) => q.object.value).sort();
      return { a: values_(a), b: values_(b) };
    }

    it('settle the model’s dcterms:modified to the later stamp', () => {
      const { a, b } = concurrently('urn:m', 'https://meta.linked.archi/core#Model', 'http://purl.org/dc/terms/modified', [
        '2026-11-05T10:15:00.000Z',
        '2026-11-05T14:30:00.000Z',
      ]);
      expect(a).toEqual(['2026-11-05T14:30:00.000Z']);
      expect(b).toEqual(a);
    });

    it('settle a functional property to one value on both clients', () => {
      const { a, b } = concurrently('urn:x', `${EX}Team`, `${EX}colour`, ['red', 'blue']);
      expect(a).toHaveLength(1);
      expect(b).toEqual(a);
    });

    it('settle a property capped for a class on its instances, and leave it alone on another class', () => {
      const element = concurrently('urn:e', `${EX}Element`, `${EX}owner`, ['ann', 'bob']);
      expect(element.a).toHaveLength(1);
      expect(element.b).toEqual(element.a);
      const team = concurrently('urn:t', `${EX}Team`, `${EX}owner`, ['ann', 'bob']);
      expect(team.a).toEqual(['ann', 'bob']);
      expect(team.b).toEqual(['ann', 'bob']);
    });
  });
});

describe('RdfYjsBinding and a damaged line in the room', () => {
  const LABEL = '<http://www.w3.org/2000/01/rdf-schema#label>';

  it.each([
    ['whose text is cut short', `<https://example.org/order-service> ${LABEL} "Order serv`],
    ['without an object', `<https://example.org/order-service> ${LABEL}`],
    ['with a relative IRI', `<order-service> ${LABEL} "Order service"@en`],
    ['that is a note', 'TODO: add the order service'],
    // n3 reads the triples of the last two lines, and the store refuses them.
    ['whose IRI has a % that is not part of an escape', `<https://example.org/discount-10%> ${LABEL} "Discount"@en`],
    ['with a language tag of one letter', `<https://example.org/order-service> ${LABEL} "Order service"@e`],
  ])('gives a joining client the whole model except a line %s', (_case, damaged) => {
    const { a, b } = pair();
    drawModel(a);
    a.binding.start(INTENTS.create);
    a.binding.stop();
    a.binding.doc.getMap(TRIPLES_MAP).set(damaged, true);

    expect(b.binding.start(INTENTS.join)).toBe(true);
    expect(b.keys()).toEqual(a.keys());
    expect(b.binding.damaged).toBe(true);

    // The client's own changes reach the room, and the damaged line stays there, so that it can be corrected.
    b.elements.createElement(TYPE, MODEL, { label: 'Added by B' });
    expect(roomLines(b.binding.doc)).toEqual([...b.keys(), damaged].sort());

    // The line is gone when the client connects again.
    b.binding.stop();
    a.binding.doc.getMap(TRIPLES_MAP).delete(damaged);
    expect(b.binding.start(INTENTS.join)).toBe(false);
    expect(b.binding.damaged).toBe(false);
  });

  it('applies the other changes of a transaction that brings or removes a damaged line', () => {
    const { a, b } = pair();
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);
    const triples = a.binding.doc.getMap(TRIPLES_MAP);
    const damaged = `<https://example.org/order-service> ${LABEL} "Order serv`;
    const [first, second] = ['Billing', 'Portal'].map((label) => `<https://example.org/${label}> ${LABEL} "${label}"@en`);

    a.binding.doc.transact(() => {
      triples.set(damaged, true);
      triples.set(first, true);
    });
    expect(b.keys()).toEqual([first]);
    // The damaged line stays in the room, so that it can be corrected.
    expect(triples.has(damaged)).toBe(true);
    a.binding.doc.transact(() => {
      triples.delete(damaged);
      triples.set(second, true);
    });
    expect(b.keys()).toEqual([first, second]);
    // A transaction that changes only a damaged line changes nothing in the store.
    triples.set(damaged, true);
    expect(b.remoteEvents).toEqual([1, 1]);
  });

  it('leaves out a damaged line in an entry of groups, and keeps the line in the room until a client changes that entry', () => {
    const { a, b } = pair();
    const { billing, view } = drawModel(a);
    a.binding.start(INTENTS.create);
    a.binding.stop();
    const groups = a.binding.doc.getMap<string>(GROUPS_MAP);
    const key = [...groups.keys()].find((name) => name.startsWith('bounds '))!;
    groups.set(key, groupValue([...groupLines(groups.get(key)), 'TODO: check the width']));

    b.binding.start(INTENTS.join);
    expect(b.keys()).toEqual(a.keys());
    expect(groupLines(groups.get(key))).toContain('TODO: check the width');

    // The client writes the whole entry again from its store, which does not have the damaged line.
    for (const x of [40, 80]) {
      b.views.updateNodeBounds(view, billing, { x, y: 10, width: 120, height: 55 });
      expect(layoutIn(b.binding.doc)).toEqual(layoutOf(b.keys()));
    }
  });

  it.each([
    ['a note', 'TODO: check the width'],
    ['the type of a triple term that is cut short', `<<(<urn:a><urn:b>"c <${IRI.rdfType}> <urn:C>`],
    ['the source of a triple term that is cut short', `<<(<urn:a><urn:b>"c <${IRI.visSource}> <urn:C>`],
  ])('writes only the entry of a node that moves, when that entry has a damaged line that is %s', (_case, damaged) => {
    const { a, b } = pair();
    const { billing, view, nodes } = drawModel(a);
    a.binding.start(INTENTS.create);
    a.binding.stop();
    const groups = a.binding.doc.getMap<string>(GROUPS_MAP);
    const key = `bounds <${nodes.billing}>`;
    groups.set(key, groupValue([...groupLines(groups.get(key)), damaged]));

    b.binding.start(INTENTS.join);
    const written = new Set<string>();
    groups.observe((event) => event.keysChanged.forEach((name) => written.add(name)));
    b.views.updateNodeBounds(view, billing, { x: 40, y: 10, width: 120, height: 55 });
    // A term that cannot be read matches nothing in the store. If it matched everything, the client would also write
    // the entries of the relationship.
    expect([...written]).toEqual([key]);
  });

  it('keeps a damaged line that is both in triples and in an entry of groups, when a client changes that entry', () => {
    const { a, b } = pair();
    const { billing, view, nodes } = drawModel(a);
    a.binding.start(INTENTS.create);
    a.binding.stop();
    const damaged = 'TODO: check the width';
    const groups = a.binding.doc.getMap<string>(GROUPS_MAP);
    const key = `bounds <${nodes.billing}>`;
    groups.set(key, groupValue([...groupLines(groups.get(key)), damaged]));
    a.binding.doc.getMap(TRIPLES_MAP).set(damaged, true);

    b.binding.start(INTENTS.join);
    b.views.updateNodeBounds(view, billing, { x: 40, y: 10, width: 120, height: 55 });
    expect(roomLines(b.binding.doc)).toEqual([...b.keys(), damaged].sort());
  });

  it('removes a line that is in both maps when its number changes, also when the store writes that number in another way', () => {
    const { a, b } = pair();
    const { billing, view, nodes } = drawModel(a);
    a.binding.start(INTENTS.create);
    a.binding.stop();
    const groups = a.binding.doc.getMap<string>(GROUPS_MAP);
    const key = `bounds <${nodes.billing}>`;
    const lines = groupLines(groups.get(key)).map((line) => line.replace('"120"', '"120.0"'));
    groups.set(key, groupValue(lines));
    a.binding.doc.getMap(TRIPLES_MAP).set(lines.find((line) => line.includes('"120.0"'))!, true);

    b.binding.start(INTENTS.join);
    b.views.updateNodeBounds(view, billing, { x: 0, y: 0, width: 160, height: 55 });
    expect(roomLines(b.binding.doc)).toEqual(b.keys());
  });

  it('can be started again after a start that failed, and then follows the room', () => {
    const { a, b } = pair();
    a.elements.createElement(TYPE, MODEL, { label: 'Order service' });
    a.binding.start(INTENTS.create);
    const unsubscribe = b.store.subscribe(() => {
      throw new Error('a listener of the store failed');
    });
    expect(() => b.binding.start(INTENTS.join)).toThrow('a listener of the store failed');
    expect(b.binding.started).toBe(false);
    unsubscribe();
    // The start that failed left no listener behind, so neither client gets the other's changes until B starts again.
    b.elements.createElement(TYPE, MODEL, { label: 'Early change of B' });
    a.elements.createElement(TYPE, MODEL, { label: 'Early change of A' });
    expect(a.keys().join('\n')).not.toContain('Early change of B');
    expect(b.keys().join('\n')).not.toContain('Early change of A');

    b.binding.start(INTENTS.join);
    expect(b.binding.started).toBe(true);
    b.elements.createElement(TYPE, MODEL, { label: 'Added by B' });
    a.elements.createElement(TYPE, MODEL, { label: 'Added by A' });
    expect(a.keys()).toEqual(b.keys());
    expect(a.keys().join('\n')).toContain('Added by B');
    expect(b.keys().join('\n')).toContain('Added by A');

    // After a stop, neither client gets the other's changes.
    b.binding.stop();
    b.elements.createElement(TYPE, MODEL, { label: 'Late change of B' });
    a.elements.createElement(TYPE, MODEL, { label: 'Late change of A' });
    expect(a.keys().join('\n')).not.toContain('Late change of B');
    expect(b.keys().join('\n')).not.toContain('Late change of A');
  });
});

// Key design decision 142: a unit of the model is one entry of the document's `groups`.
describe('RdfYjsBinding and the units of the model', () => {
  const iri = (value: string) => `<${value}>`;

  it('puts each unit of the model in one entry of groups and every other triple in triples, and gives both to a client that joins', () => {
    const { a, b } = pair();
    const m = drawModel(a);
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);

    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
    expect(roomLines(a.binding.doc)).toEqual(a.keys());
    expect(b.keys()).toEqual(a.keys());
    const doc = a.binding.doc;
    expect(entry(doc, `bounds ${iri(m.nodes.billing)}`)).toHaveLength(4);
    expect(entry(doc, `ends ${iri(m.link)}`)).toHaveLength(2);
    // The points line, two lines for each of the two cells, and three for each of the two points.
    expect(entry(doc, `route ${iri(m.link)}`)).toHaveLength(11);
    expect(entry(doc, `connection ${iri(m.serving)}`)).toContain(`${iri(m.billing)} ${iri(SERVES)} ${iri(m.portal)}`);
    expect(entry(doc, `types ${iri(m.billing)}`)).toEqual([`${iri(m.billing)} ${iri(IRI.rdfType)} ${iri(TYPE)}`]);
  });

  it('sends a move of a node as one entry, which the other client takes whole', () => {
    const { a, b } = pair();
    const m = drawModel(a);
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);
    const triplesBefore = [...a.binding.triples.keys()].sort();

    a.views.updateNodeBounds(m.view, m.billing, { x: 40, y: 80, width: 160, height: 70 });

    expect(b.views.getNode(m.view, m.billing)?.bounds).toEqual({ x: 40, y: 80, width: 160, height: 70 });
    expect(entry(a.binding.doc, `bounds ${iri(m.nodes.billing)}`).join('\n')).toContain('"160"');
    expect([...a.binding.triples.keys()].sort()).toEqual(triplesBefore);
    expect(b.keys()).toEqual(a.keys());
    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
  });

  it('adds a line’s route as an entry when the line gets bend points, and removes the entry when it loses them', () => {
    const { a, b } = pair();
    const m = drawModel(a);
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);

    a.views.updateLinkWaypoints(m.view, m.serving, []);
    expect(a.binding.groups.has(`route ${iri(m.link)}`)).toBe(false);
    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
    expect(b.keys()).toEqual(a.keys());

    a.views.updateLinkWaypoints(m.view, m.serving, [
      { x: 200, y: 27 },
      { x: 250, y: 120 },
      { x: 300, y: 27 },
    ]);
    // The points line, two lines for each of the three cells, and three for each of the three points.
    expect(entry(a.binding.doc, `route ${iri(m.link)}`)).toHaveLength(16);
    expect(b.keys()).toEqual(a.keys());
    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
  });

  it('moves the triples that a unit no longer holds to where they belong now, so that the document keeps every triple of the model', () => {
    const { a, b } = pair();
    const m = drawModel(a);
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);
    const route = entry(a.binding.doc, `route ${iri(m.link)}`);

    // Without its points triple, the line has no route, and the list of bend points belongs to nothing.
    const points = a.store.getQuads(nn(m.link), nn(IRI.points), null, DataFactory.defaultGraph() as never);
    expect(points).toHaveLength(1);
    a.store.removeQuads(points);

    expect(a.binding.groups.has(`route ${iri(m.link)}`)).toBe(false);
    // The cells' triples go to triples, and each point's type to a types entry of its own.
    const rest = route.filter((line) => line !== quadKey(points[0]));
    expect(rest.length).toBeGreaterThan(0);
    for (const line of rest) expect(roomLines(a.binding.doc)).toContain(line);
    expect(rest.some((line) => a.binding.triples.has(line))).toBe(true);
    expect(roomLines(a.binding.doc)).toEqual(a.keys());
    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
    expect(b.keys()).toEqual(a.keys());
  });

  it('removes the entries of an element, its node, its relationship and the relationship’s line when the element is deleted', () => {
    const { a, b } = pair();
    const m = drawModel(a);
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);

    b.elements.deleteElement(m.billing);

    const groups = a.binding.groups;
    for (const key of [
      `types ${iri(m.billing)}`,
      `bounds ${iri(m.nodes.billing)}`,
      `connection ${iri(m.serving)}`,
      `ends ${iri(m.link)}`,
      `route ${iri(m.link)}`,
    ]) {
      expect(groups.has(key)).toBe(false);
    }
    expect(groups.has(`bounds ${iri(m.nodes.portal)}`)).toBe(true);
    expect(a.keys()).toEqual(b.keys());
    expect(a.keys().some((key) => key.includes(m.billing) || key.includes(m.serving))).toBe(false);
    expect(roomLines(a.binding.doc)).toEqual(a.keys());
  });

  // A reconnection changes a relationship's connection and its line's ends. Settled one triple at a time, two
  // reconnections at different ends would leave the relationship between the new source of one and the new target of
  // the other, which neither person made.
  describe('two reconnections of one relationship at different ends, made while disconnected', () => {
    let result: {
      a: string[];
      b: string[];
      ends: [string, string] | undefined;
      lineEnds: [string, string] | undefined;
      expectedLineEnds: [string, string] | undefined;
      connections: { a: string[]; b: string[]; after: string[] };
      layoutMatches: boolean;
      m: ReturnType<typeof drawModel>;
    };

    beforeEach(() => {
      const [da, db] = [new Y.Doc(), new Y.Doc()];
      const a = client(da);
      const b = client(db);
      cleanups.push(() => {
        a.binding.stop();
        b.binding.stop();
        a.base.dispose();
        b.base.dispose();
      });
      for (const c of [a, b]) addMappings(c);
      const m = drawModel(a);
      a.binding.start(INTENTS.create);
      Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
      b.binding.start(INTENTS.join);

      // A moves the relationship's source to CRM. B moves its target to CRM.
      a.store.batch(() => {
        a.relationships.reconnectRelationship(m.serving, m.crm, m.portal);
        a.views.refreshLinksOf(m.serving);
      });
      b.store.batch(() => {
        b.relationships.reconnectRelationship(m.serving, m.billing, m.crm);
        b.views.refreshLinksOf(m.serving);
      });
      const key = `connection ${iri(m.serving)}`;
      const before = { a: entry(da, key), b: entry(db, key) };
      for (let i = 0; i < 2; i++) exchange(da, db);

      const relationship = a.relationships.getRelationship(m.serving);
      const link = a.views.getLinks(m.view).find((l) => l.relationshipIri === m.serving);
      const nodeOf = (element: string) => a.views.getNode(m.view, element)?.nodeIri ?? '';
      result = {
        a: a.keys(),
        b: b.keys(),
        ends: relationship ? [relationship.sourceIri, relationship.targetIri] : undefined,
        lineEnds: link ? [link.sourceNodeIri, link.targetNodeIri] : undefined,
        expectedLineEnds: relationship ? [nodeOf(relationship.sourceIri), nodeOf(relationship.targetIri)] : undefined,
        connections: { ...before, after: entry(da, key) },
        layoutMatches: JSON.stringify([...layoutIn(da).groups].sort()) === JSON.stringify([...layoutOf(a.keys()).groups].sort()),
        m,
      };
    });

    it('end with the same model on both clients', () => {
      expect(result.a).toEqual(result.b);
    });

    it('end with the relationship between the ends that one of the two people chose', () => {
      const { m } = result;
      expect([
        [m.crm, m.portal],
        [m.billing, m.crm],
      ]).toContainEqual(result.ends);
    });

    it('end with the line drawn between the nodes of the relationship’s ends', () => {
      expect(result.lineEnds).toBeDefined();
      expect(result.lineEnds).toEqual(result.expectedLineEnds);
    });

    it('end with the relationship’s connection as one of the two people left it, the triple it reifies included', () => {
      const { connections, m } = result;
      expect(connections.a).not.toEqual(connections.b);
      expect([connections.a, connections.b]).toContainEqual(connections.after);
      const [source, target] = result.ends ?? ['', ''];
      expect(connections.after).toContain(`${iri(source)} ${iri(SERVES)} ${iri(target)}`);
      // The old triple, from Billing to Portal, is gone, and no other triple says that anything serves anything.
      expect(result.a.filter((key) => key.includes(` ${iri(SERVES)} `) && !key.includes('<<('))).toEqual([
        `${iri(source)} ${iri(SERVES)} ${iri(target)}`,
      ]);
      expect(result.a).not.toContain(`${iri(m.billing)} ${iri(SERVES)} ${iri(m.portal)}`);
    });

    it('end with every unit in one entry, as the kernel sorts the model', () => {
      expect(result.layoutMatches).toBe(true);
    });
  });

  // A retype writes only the relationship's connection, and a reconnection writes the connection and the line's ends.
  // Unless the retyping client writes the ends too, Yjs settles the two entries apart, and when the retype wins the
  // connection, the line is drawn to an element that the relationship does not connect.
  it.each([
    ['the client that reconnects', 9, 5],
    ['the client that retypes', 5, 9],
  ])(
    'keeps a relationship’s line drawn between its ends after a retype and a reconnection made while disconnected, when %s has the greater id',
    (_greater, reconnecting, retyping) => {
      const [da, db] = [new Y.Doc(), new Y.Doc()];
      da.clientID = reconnecting;
      db.clientID = retyping;
      const a = client(da);
      const b = client(db);
      cleanups.push(() => {
        a.binding.stop();
        b.binding.stop();
        a.base.dispose();
        b.base.dispose();
      });
      for (const c of [a, b]) addMappings(c);
      const m = drawModel(a);
      a.binding.start(INTENTS.create);
      Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
      b.binding.start(INTENTS.join);

      a.store.batch(() => {
        a.relationships.reconnectRelationship(m.serving, m.billing, m.crm);
        a.views.refreshLinksOf(m.serving);
      });
      b.store.batch(() => b.relationships.retypeRelationship(m.serving, FLOW));
      for (let i = 0; i < 3; i++) exchange(da, db);

      expect(a.keys()).toEqual(b.keys());
      const relationship = a.relationships.getRelationship(m.serving)!;
      const link = a.views.getLinks(m.view).find((l) => l.relationshipIri === m.serving)!;
      const nodeOf = (element: string) => a.views.getNode(m.view, element)?.nodeIri;
      expect([link.sourceNodeIri, link.targetNodeIri]).toEqual([nodeOf(relationship.sourceIri), nodeOf(relationship.targetIri)]);
      // The client with the greater id wins both entries: the reconnection keeps the old type, the retype the old target.
      const expected = reconnecting > retyping ? [SERVING, m.crm] : [FLOW, m.portal];
      expect([relationship.classIri, relationship.targetIri]).toEqual(expected);
      expect(layoutIn(da)).toEqual(layoutOf(a.keys()));
    },
  );

  /**
   * Draws the serving relationship on a second diagram on one client while the other client moves the relationship's
   * target to CRM, at the same moment, in a room whose clients settle such changes (key design decision 159). Returns
   * both clients' models, the relationship's ends, and for each line of the relationship, the nodes that the line is
   * drawn between and the nodes that show the relationship's ends on the line's diagram.
   *
   * @param drawing The Yjs client id of the client that draws. Yjs keeps the entry of the client with the greater id.
   * @param first The client whose change the server takes first. The other client settles the two changes.
   */
  function drawWhileReconnecting(drawing: number, reconnecting: number, first: 'drawing' | 'reconnecting') {
    const room = new Relay();
    cleanups.push(() => room.close());
    const a = room.client(reconnecting);
    const b = room.client(drawing);
    for (const c of [a, b]) addMappings(c);
    const m = drawModel(a);
    const other = a.views.createView('Diagram', undefined, { modelIri: MODEL, label: 'Other diagram' }).value;
    for (const [element, x] of [
      [m.billing, 0],
      [m.portal, 400],
      [m.crm, 800],
    ] as const) {
      a.views.addElementToView(other, element, { x, y: 0, width: 120, height: 55 });
    }
    room.open(a);
    room.join(b);

    a.store.batch(() => {
      a.relationships.reconnectRelationship(m.serving, m.billing, m.crm);
      a.views.refreshLinksOf(m.serving);
    });
    b.store.batch(() => b.views.addRelationshipToView(other, m.serving));
    for (const client of first === 'reconnecting' ? [a, b] : [b, a]) room.pass(client);
    room.drain();

    const relationship = a.relationships.getRelationship(m.serving);
    const lines = [m.view, other].map((view) => {
      const link = a.views.getLinks(view).find((l) => l.relationshipIri === m.serving);
      const nodeOf = (element: string | undefined) => (element ? a.views.getNode(view, element)?.nodeIri : undefined);
      return {
        drawn: link ? [link.sourceNodeIri, link.targetNodeIri] : undefined,
        between: [nodeOf(relationship?.sourceIri), nodeOf(relationship?.targetIri)],
      };
    });
    return { m, a: a.keys(), b: b.keys(), ends: relationship ? [relationship.sourceIri, relationship.targetIri] : undefined, lines };
  }

  describe.each(['drawing', 'reconnecting'] as const)(
    'a relationship that one client draws on another diagram while another client reconnects it, when the server takes the change of the %s client first',
    (first) => {
      it('keeps its old ends, and is drawn between them on every diagram, when the client that draws has the greater id', () => {
        const { m, a, b, ends, lines } = drawWhileReconnecting(9, 5, first);
        expect(a).toEqual(b);
        // The client that draws writes the relationship's connection and the ends of both of its lines, because they are
        // written together. Both clients write the connection and the ends of the first diagram's line, and the client
        // that draws wins both, so the reconnection is lost.
        expect(ends).toEqual([m.billing, m.portal]);
        expect(lines.map((line) => line.drawn)).toEqual(lines.map((line) => line.between));
      });

      it('is reconnected, and is drawn between its new ends on every diagram, when the client that reconnects has the greater id', () => {
        const { m, a, b, ends, lines } = drawWhileReconnecting(5, 9, first);
        expect(a).toEqual(b);
        expect(ends).toEqual([m.billing, m.crm]);
        // The client that reconnects never had the new line, so it never wrote the new line's ends. The client that
        // settles the two changes attaches the new line to the element that the relationship ends at now.
        expect(lines.map((line) => line.drawn !== undefined)).toEqual([true, true]);
        expect(lines.map((line) => line.drawn)).toEqual(lines.map((line) => line.between));
      });
    },
  );

  it('writes a line that a local change added without looking for the line in the store again', () => {
    const { a, b } = pair();
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);
    const { quad, namedNode, literal } = DataFactory;
    const label = quad(namedNode('urn:e'), namedNode(IRI.prefLabel), literal('Billing', 'en'));
    // The store finds nothing when asked for the label, as with a term written in another form than the one it holds.
    const getQuads = a.store.getQuads.bind(a.store);
    const lookup = vi
      .spyOn(a.store, 'getQuads')
      .mockImplementation((s, p, o, g) => ((o as { value?: string } | null | undefined)?.value === 'Billing' ? [] : getQuads(s, p, o, g)));
    cleanups.push(() => lookup.mockRestore());

    a.store.addQuads([label as never]);

    expect(b.keys()).toEqual([quadKey(label as never)]);
    expect([...a.binding.triples.keys()]).toEqual([quadKey(label as never)]);
  });

  it('sends a literal with a base direction with its direction', () => {
    const { a, b } = pair();
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);
    const [label] = new Parser({ format: 'N-Triples' }).parse(`<urn:e> <${IRI.prefLabel}> "اسم"@ar--rtl .`);

    a.store.addQuads([label as never]);

    const [held] = b.store.getQuads(nn('urn:e'), null, null, DataFactory.defaultGraph() as never);
    expect((held?.object as { direction?: string } | undefined)?.direction).toBe('rtl');
    expect(b.keys()).toEqual(a.keys());
    expect(roomLines(a.binding.doc)).toEqual(a.keys());
  });

  it('keeps the store and the document alike when another client answers a change before the transaction that sent it ends', () => {
    // linkedDocs relays an update from inside the transaction that made it, so B's answer reaches A inside A's transaction.
    const { a, b } = pair();
    a.binding.start(INTENTS.create);
    const el = a.elements.createElement(TYPE, MODEL).value;
    const view = a.views.createView('Diagram', undefined, { modelIri: MODEL }).value;
    a.views.addElementToView(view, el, { x: 500, y: 0, width: 120, height: 55 });
    b.binding.start(INTENTS.join);
    const move = a.store.record(() => a.views.updateNodeBounds(view, el, { x: 200, y: 200, width: 120, height: 55 }));
    b.views.updateNodeBounds(view, el, { x: 100, y: 300, width: 120, height: 55 });

    // Undoing the move puts A's old bounds back beside B's. B keeps one value of each and sends the change at once.
    a.store.applyDiff(move, true);

    expect(roomLines(a.binding.doc)).toEqual(a.keys());
    expect(roomLines(b.binding.doc)).toEqual(b.keys());
    expect(b.keys()).toEqual(a.keys());
  });

  it('keeps a triple that two entries hold until neither of them holds it', () => {
    // Two clients that change what a triple belongs to at the same time can each put it in another entry.
    const [doc, writer] = linkedDocs();
    const a = client(doc);
    cleanups.push(() => {
      a.binding.stop();
      a.base.dispose();
    });
    a.binding.start(INTENTS.create);
    const line = '<urn:t> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <urn:C>';
    const groups = writer.getMap<string>(GROUPS_MAP);
    const has = () => a.keys().includes(line);

    writer.transact(() => {
      groups.set('types <urn:t>', line);
      groups.set('connection <urn:t>', line);
    });
    expect(has()).toBe(true);
    groups.delete('connection <urn:t>');
    expect(has()).toBe(true);
    groups.delete('types <urn:t>');
    expect(has()).toBe(false);
  });

  it('leaves the store alone when a transaction moves a triple from triples into an entry of groups', () => {
    const [doc, writer] = linkedDocs();
    const a = client(doc);
    cleanups.push(() => {
      a.binding.stop();
      a.base.dispose();
    });
    a.binding.start(INTENTS.create);
    const line = '<urn:t> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <urn:C>';
    writer.getMap(TRIPLES_MAP).set(line, true);
    expect(a.remoteEvents).toEqual([1]);

    writer.transact(() => {
      writer.getMap(TRIPLES_MAP).delete(line);
      writer.getMap<string>(GROUPS_MAP).set('types <urn:t>', line);
    });

    expect(a.keys()).toEqual([line]);
    expect(a.remoteEvents).toEqual([1]);
  });

  it('sorts a change of thousands of triples into units as it sorts a small one', () => {
    const { a, b } = pair();
    a.binding.start(INTENTS.create);
    b.binding.start(INTENTS.join);
    let first = '';
    let view = '';
    // 300 elements, each with 4 triples of its own and 7 of its node: more than the binding reads one triple at a time.
    a.store.batch(() => {
      view = a.views.createView('Diagram', undefined, { modelIri: MODEL }).value;
      for (let i = 0; i < 300; i++) {
        const el = a.elements.createElement(TYPE, MODEL, { label: `Component ${i}` }).value;
        if (i === 0) first = el;
        a.views.addElementToView(view, el, { x: (i % 20) * 140, y: Math.floor(i / 20) * 80, width: 120, height: 55 });
      }
    });
    expect(a.keys().length).toBeGreaterThan(3_000);
    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
    expect(b.keys()).toEqual(a.keys());

    a.views.updateNodeBounds(view, first, { x: 1, y: 2, width: 120, height: 55 });
    expect(b.views.getNode(view, first)?.bounds).toEqual({ x: 1, y: 2, width: 120, height: 55 });
    expect(layoutIn(a.binding.doc)).toEqual(layoutOf(a.keys()));
  });
});

// The store reports a gesture of a person as several changes. A box that is moved is its old place removed and its new
// place added. The binding of a room connection sends them as one change, so that the others never have a part of a
// gesture, and a client that settles compares whole gestures (key design decision 159).
describe('RdfYjsBinding that gathers the changes of one run', () => {
  const { quad, namedNode, literal } = DataFactory;
  const SIZE = { width: 120, height: 55 };

  /**
   * A room with the client A, which has a diagram with the box of Billing, and the client B, which has joined. A's
   * binding gathers changes unless `gatherChanges` is false. `sent` holds the changes that A's document has made since.
   */
  function room(gatherChanges = true) {
    const relay = new Relay();
    cleanups.push(() => relay.close());
    const a = relay.client(5, { gatherChanges });
    const b = relay.client(9);
    const view = a.views.createView('Diagram', undefined, { modelIri: MODEL, label: 'Overview' }).value;
    const billing = a.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    a.views.addElementToView(view, billing, { x: 100, y: 100, ...SIZE });
    relay.open(a);
    relay.join(b);
    const sent: Uint8Array[] = [];
    a.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'relay') sent.push(update);
    });
    return { relay, a, b, view, billing, sent };
  }
  /** Gives Billing another name in two changes of the store: the old name removed, then the new name added. */
  function rename(c: { store: ObservableRdfStore }, billing: string, name: string): void {
    const label = (text: string) => quad(namedNode(billing), namedNode(IRI.prefLabel), literal(text, 'en')) as never;
    c.store.removeQuads(c.store.getQuads(nn(billing), nn(IRI.prefLabel)) as never);
    c.store.addQuads([label(name)]);
  }
  const placeOf = (c: { views: OxigraphViewManager }, view: string, billing: string) => {
    const bounds = c.views.getNode(view, billing)?.bounds;
    return bounds ? `${bounds.x},${bounds.y}` : undefined;
  };

  it('sends what the store changes in one run as one change, when the run ends', async () => {
    const { relay, a, b, view, billing, sent } = room();
    const told = b.remote.length;

    rename(a, billing, 'Invoicing');
    a.views.updateNodeBounds(view, billing, { x: 300, y: 200, ...SIZE });
    expect(sent).toHaveLength(0);
    expect(a.binding.changesInFlight).toBe(0);

    await Promise.resolve();

    expect(sent).toHaveLength(1);
    expect(a.binding.changesInFlight).toBe(1);
    relay.drain();
    expect(b.keys()).toEqual(a.keys());
    expect(placeOf(b, view, billing)).toBe('300,200');
    // The other client is told once, of the whole gesture.
    expect(b.remote).toHaveLength(told + 1);
  });

  it('sends each change of the store at once when it does not gather', () => {
    const { a, billing, sent } = room(false);

    rename(a, billing, 'Invoicing');

    expect(sent).toHaveLength(2);
    expect(a.binding.changesInFlight).toBe(2);
  });

  it('counts what waits, and says when a change starts to wait and when it has been written', async () => {
    const relay = new Relay();
    cleanups.push(() => relay.close());
    const store = relay.client(5).store;
    const doc = new Y.Doc();
    /** What the binding said, each time with the number of changes that the document had made by then. */
    const said: string[] = [];
    let sent = 0;
    doc.on('update', () => sent++);
    const binding = new RdfYjsBinding(store, doc, { gatherChanges: true, onWaiting: (waiting) => said.push(`${waiting ? 'waiting' : 'written'} after ${sent}`) });
    binding.start(INTENTS.create);
    cleanups.push(() => binding.stop());
    const label = (text: string) => quad(namedNode('urn:e'), namedNode(IRI.prefLabel), literal(text, 'en')) as never;
    sent = 0;

    store.addQuads([label('Billing')]);
    store.addQuads([label('Invoicing')]);
    expect(binding.changesWaiting).toBe(2);
    expect(said).toEqual(['waiting after 0']);

    await Promise.resolve();
    expect(binding.changesWaiting).toBe(0);
    expect(said).toEqual(['waiting after 0', 'written after 1']);

    // A run that leaves the model as it was is told too, although the document does not change.
    store.removeQuads([label('Billing')]);
    store.addQuads([label('Billing')]);
    await Promise.resolve();
    expect(said).toEqual(['waiting after 0', 'written after 1', 'waiting after 1', 'written after 1']);
  });

  it('writes what waits into the document when it is stopped', async () => {
    const { a, billing, sent } = room();

    rename(a, billing, 'Invoicing');
    a.binding.stop();

    expect(sent).toHaveLength(1);
    expect(roomLines(a.doc)).toEqual(a.keys());
    await Promise.resolve();
    expect(sent).toHaveLength(1);
  });

  it('sends nothing for a run that leaves the model as it was', async () => {
    const { a, billing, sent } = room();
    const before = a.keys();

    rename(a, billing, 'Invoicing');
    rename(a, billing, 'Billing');
    await Promise.resolve();

    expect(a.keys()).toEqual(before);
    expect(roomLines(a.doc)).toEqual(before);
    // Not the client's mark either, which would make the client wait for a save of nothing.
    expect(sent).toHaveLength(0);
    expect(a.binding.changesInFlight).toBe(0);
  });

  it('writes a change that waits before a change of another client that arrives in the same run, so that it is not lost', async () => {
    const { relay, a, b, view, billing, sent } = room();

    b.store.batch(() => b.views.updateNodeBounds(view, billing, { x: 500, y: 100, ...SIZE }));
    a.views.updateNodeBounds(view, billing, { x: 100, y: 400, ...SIZE });
    // B's move reaches A while A's own move still waits. A browser cannot do this: it takes a message of the server
    // only after the run has ended.
    relay.drain();
    // A's move was written after B's, so it stands. Written from a store that had taken B's move over its own, it
    // would have been a mix of the two places.
    expect(sent).toHaveLength(1);
    expect(placeOf(a, view, billing)).toBe('100,400');

    await Promise.resolve();
    relay.drain();

    expect(sent).toHaveLength(1);
    expect(placeOf(b, view, billing)).toBe('100,400');
    expect(b.keys()).toEqual(a.keys());
    expect(layoutIn(a.doc)).toEqual(layoutOf(a.keys()));
  });
});
