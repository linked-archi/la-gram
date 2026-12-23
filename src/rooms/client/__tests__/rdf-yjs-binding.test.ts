import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import * as Y from 'yjs';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { RdfYjsBinding, keysToQuads } from '../rdf-yjs-binding.js';
import { INTENTS, MARKS_MAP, TRIPLES_MAP } from '../../protocol.js';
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
    keys: () => modelQuads(store).map(quadKey).sort(),
  };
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
  it('round-trips quads through their N-Triples keys, literals and blank nodes included', () => {
    const quads = [
      DataFactory.quad(DataFactory.namedNode('urn:s'), DataFactory.namedNode('urn:p'), DataFactory.literal('Ünïcode "quoted"\nline', 'en')),
      DataFactory.quad(DataFactory.namedNode('urn:s'), DataFactory.namedNode('urn:p'), DataFactory.literal('12.5', DataFactory.namedNode(NAMESPACES.xsd + 'double'))),
      DataFactory.quad(DataFactory.blankNode('b1'), DataFactory.namedNode('urn:p'), DataFactory.namedNode('urn:o')),
    ];
    const keys = quads.map((q) => quadKey(q as never));
    expect(keys.map((k) => keysToQuads([k])).map((qs) => quadKey(qs[0]))).toEqual(keys);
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
    const back = keysToQuads(keys);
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

    expect(doc.getMap(TRIPLES_MAP).size).toBe(a.keys().length);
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
    expect(da.getMap(TRIPLES_MAP).size).toBe(a.keys().length);
  });

  // A known fault, written as a test of the behaviour that a repair must give, and a fault that is repaired. A test
  // marked `it.fails` passes while its assertion fails and fails once the assertion holds, so remove `.fails` in the
  // change that repairs the fault. The steps run in `beforeEach` and the tests only compare, so a step that throws is
  // not mistaken for the known fault. The ordinary test of each pair proves that the steps ran.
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

    // The binding settles x and y separately, each on its greatest value, so the node ends at 300,300.
    it.fails('end at a position that one of the two editors chose', () => {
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
