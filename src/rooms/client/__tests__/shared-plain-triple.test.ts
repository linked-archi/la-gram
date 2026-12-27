/**
 * Two relationships between the same two elements, in a room (key design decision 161).
 *
 * Two flows from Billing to Portal, Invoices and Payments, both reify one plain triple, `billing flowsTo portal`. The
 * model has that triple exactly while one of its relationships reifies it. The room's document holds the triple in
 * the entry of each flow, so one person can delete or change Invoices while another person changes Payments, and
 * neither change takes the triple from the other flow or writes the other flow's entry.
 *
 * The clients, Ana's and Ben's, talk through a relay that behaves as the collaboration server does (`relay.ts`). In
 * the tests of two changes, both change the model before either change is passed on, and the test decides which
 * change the server takes first.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { modelNameOf } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { GROUPS_MAP, TRIPLES_MAP, groupLines, groupValue } from '../../protocol.js';
import { Relay, missingReferences, sayCollision, type RelayClient } from './relay.js';

const { namedNode, quad, defaultGraph } = DataFactory;
const nn = (iri: string) => namedNode(iri) as unknown as NamedNode;
const MODEL_GRAPH = defaultGraph() as unknown as NamedNode;
const EX = 'https://example.org/shop/';
const AM = 'https://meta.linked.archi/archimate4/onto#';
const MODEL = `${EX}model`;
const BILLING = `${EX}billing`;
const PORTAL = `${EX}portal`;
const CRM = `${EX}crm`;
const COMPONENT = `${AM}ApplicationComponent`;
const FLOW = `${AM}Flow`;
const FLOWS = `${AM}flowsTo`;
const SERVING = `${AM}Serving`;
const SERVES = `${AM}serves`;
const SIZE = { width: 120, height: 55 };

/**
 * What the metamodel says of the two relationship classes, as ArchiMate's ontology says it: the plain predicate of
 * each class, and the predicate that leads from a source to a relationship of the class. It is in a graph of its own,
 * which a room does not share, so each client has it.
 */
const METAMODEL: Quad[] = [
  [FLOW, `${NAMESPACES.rdfs}subClassOf`, IRI.QualifiedRelationship],
  [FLOW, IRI.unqualifiedForm, FLOWS],
  [`${AM}qualifiedFlow`, `${NAMESPACES.rdfs}range`, FLOW],
  [`${AM}qualifiedFlow`, IRI.unqualifiedForm, FLOWS],
  [SERVING, `${NAMESPACES.rdfs}subClassOf`, IRI.QualifiedRelationship],
  [SERVING, IRI.unqualifiedForm, SERVES],
  [`${AM}qualifiedServing`, `${NAMESPACES.rdfs}range`, SERVING],
  [`${AM}qualifiedServing`, IRI.unqualifiedForm, SERVES],
].map(([s, p, o]) => quad(namedNode(s!), namedNode(p!), namedNode(o!), namedNode('urn:la-gram:test/metamodel')) as unknown as Quad);

/** The relationships of the tests, by the names that the model gives them. */
type Name = 'Invoices' | 'Payments' | 'Refunds';

/**
 * The two orders in which the relationships' IRIs can sort. The kernel and the binding go through relationships in the
 * order of their IRIs, and a fault of this kind showed only when the relationship that changed came first. So every
 * test is made in both orders, with IRIs that the test sets.
 */
const ORDERS: ReadonlyArray<{ said: string; iris: Record<Name, string> }> = [
  {
    said: 'the IRI of Invoices sorts first',
    iris: { Invoices: `${EX}relationship-1`, Payments: `${EX}relationship-2`, Refunds: `${EX}relationship-3` },
  },
  {
    said: 'the IRI of Invoices sorts last',
    iris: { Invoices: `${EX}relationship-3`, Payments: `${EX}relationship-2`, Refunds: `${EX}relationship-1` },
  },
];

const rooms: Relay[] = [];
afterEach(() => {
  while (rooms.length) rooms.pop()?.close();
});

interface World {
  room: Relay;
  ana: RelayClient;
  ben: RelayClient;
  /** The diagram that shows every element and every relationship. */
  overview: string;
  iris: Record<Name, string>;
}

/** Makes a client of a room that has the metamodel and an empty model. */
function clientOf(room: Relay, id: number): RelayClient {
  const client = room.client(id);
  client.store.addQuads(METAMODEL as never);
  return client;
}

/**
 * Draws a relationship from Billing as a person draws one on the diagram Overview: the relationship, and its line.
 *
 * @param c The client of the person who draws.
 */
function draw(w: Pick<World, 'overview' | 'iris'>, c: RelayClient, name: Name, type = FLOW, target = PORTAL): void {
  const iri = w.iris[name];
  c.relationships.createQualifiedRelationship({ iri, typeIri: type, sourceIri: BILLING, targetIri: target, modelIri: MODEL, label: name });
  c.views.addRelationshipToView(w.overview, iri);
}

/**
 * Gives a client this model: the application components Billing, Portal and CRM, each with a box on the diagram
 * Overview, and the flows from Billing to Portal that `flows` names, each with its line. Returns the diagram.
 */
function shop(c: RelayClient, iris: Record<Name, string>, flows: readonly Name[]): string {
  c.store.addQuads([quad(namedNode(MODEL), namedNode(IRI.rdfType), namedNode(IRI.Model))] as never);
  const overview = c.views.createView('Diagram', undefined, { label: 'Overview', modelIri: MODEL }).value;
  const components: ReadonlyArray<[iri: string, label: string, x: number]> = [
    [BILLING, 'Billing', 100],
    [PORTAL, 'Portal', 400],
    [CRM, 'CRM', 700],
  ];
  for (const [iri, label, x] of components) {
    c.elements.createElement(COMPONENT, MODEL, { iri, label });
    c.views.addElementToView(overview, iri, { x, y: 100, ...SIZE });
  }
  for (const name of flows) draw({ overview, iris }, c, name);
  return overview;
}

/**
 * Makes a room with the clients of Ana and Ben. Ana creates the room from the model of {@link shop} with the flow
 * Invoices, and Ben joins it.
 *
 * @param idAna Ana's Yjs client id. Of two clients that set the same entry, Yjs keeps the entry of the greater id.
 */
function world(idAna: number, idBen: number, iris: Record<Name, string>): World {
  const room = new Relay();
  rooms.push(room);
  const ana = clientOf(room, idAna);
  const ben = clientOf(room, idBen);
  const overview = shop(ana, iris, ['Invoices']);
  room.open(ana);
  room.join(ben);
  return { room, ana, ben, overview, iris };
}

/**
 * Makes a gesture of a person on a client, as one change of its store. A room connection sends everything that its
 * store changes in one run of the program as one change, so a gesture reaches the room whole. The bindings of a relay
 * send each change of the store by itself, so a test makes the gesture in one batch.
 */
const change = (c: RelayClient, make: () => void) => c.store.batch(make);

/** Something that a person does to a relationship, on the client `c`. */
type Gesture = (w: World, c: RelayClient) => void;
const draws = (name: Name, type = FLOW, target = PORTAL): Gesture => (w, c) => draw(w, c, name, type, target);
const deletes = (name: Name): Gesture => (w, c) => c.relationships.deleteRelationship(w.iris[name]);
const makes = (name: Name, type: string): Gesture => (w, c) => void c.relationships.retypeRelationship(w.iris[name], type);
const reconnects = (name: Name, target: string): Gesture => (w, c) => {
  c.relationships.reconnectRelationship(w.iris[name], BILLING, target);
  // The canvas redraws the relationship's lines between its new ends in the same gesture.
  c.views.refreshLinksOf(w.iris[name]);
};

/** Makes Ana's gestures as one change that both clients have before a test goes on. */
function both(w: World, ...gestures: Gesture[]): void {
  change(w.ana, () => gestures.forEach((gesture) => gesture(w, w.ana)));
  w.room.pass(w.ana);
  w.room.drain();
}

/** Returns the last part of an IRI: `flowsTo` for ArchiMate's `…/onto#flowsTo`. */
const local = (iri: string) => iri.slice(Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/')) + 1);
const objectsOf = (c: RelayClient, subject: string, predicate: string) =>
  c.store.getQuads(nn(subject), nn(predicate), null, MODEL_GRAPH).map((q) => q.object);

/**
 * Returns the relationships of a client's model, each as `Invoices: Flow from Billing to Portal`. A relationship with
 * two types or two ends would show both, joined with `+`.
 */
function relationshipsOf(c: RelayClient): string[] {
  const subjects = new Set<string>();
  for (const predicate of [IRI.source, IRI.target, IRI.reifies]) {
    for (const q of c.store.getQuads(null, nn(predicate), null, MODEL_GRAPH)) subjects.add(q.subject.value);
  }
  const names = (iris: string[]) => iris.map((iri) => modelNameOf(c.store, iri) ?? iri).join('+');
  const values = (subject: string, predicate: string) => objectsOf(c, subject, predicate).map((o) => o.value);
  return [...subjects]
    .map((iri) => {
      const types = values(iri, IRI.rdfType).map(local).sort().join('+');
      return `${modelNameOf(c.store, iri) ?? iri}: ${types} from ${names(values(iri, IRI.source))} to ${names(values(iri, IRI.target))}`;
    })
    .sort();
}

/** Returns the plain triples of a client's model, each as `Billing flowsTo Portal`. */
function plainTriplesOf(c: RelayClient): string[] {
  return [FLOWS, SERVES]
    .flatMap((predicate) => c.store.getQuads(null, nn(predicate), null, MODEL_GRAPH))
    .map((q) => `${modelNameOf(c.store, q.subject.value)} ${local(q.predicate.value)} ${modelNameOf(c.store, q.object.value)}`)
    .sort();
}

/**
 * Returns what breaks the rule in a client's model, one sentence for each fault: a relationship that does not reify
 * exactly the triple of its type and its ends, a relationship whose triple the model does not have, and a plain
 * triple that no relationship reifies. Returns an empty list for a model that keeps the rule.
 */
function faultsOf(c: RelayClient): string[] {
  const faults: string[] = [];
  const reified = new Set<string>();
  const subjects = new Set(c.store.getQuads(null, nn(IRI.source), null, MODEL_GRAPH).map((q) => q.subject.value));
  for (const q of c.store.getQuads(null, nn(IRI.reifies), null, MODEL_GRAPH)) subjects.add(q.subject.value);
  for (const iri of [...subjects].sort()) {
    const name = modelNameOf(c.store, iri) ?? iri;
    const [types, sources, targets, terms] = [IRI.rdfType, IRI.source, IRI.target, IRI.reifies].map((p) => objectsOf(c, iri, p));
    const pointers = c.store.getQuads(null, null, nn(iri), MODEL_GRAPH).filter((q) => local(q.predicate.value).startsWith('qualified'));
    const counts = `${types!.length} type, ${sources!.length} source, ${targets!.length} target, ${terms!.length} reified triple, ${pointers.length} qualified predicate`;
    if (counts !== '1 type, 1 source, 1 target, 1 reified triple, 1 qualified predicate') {
      faults.push(`${name} has ${counts}`);
      continue;
    }
    const type = types![0]!.value;
    const plain = type === FLOW ? FLOWS : SERVES;
    const term = terms![0] as unknown as Quad;
    const wanted = [sources![0]!.value, plain, targets![0]!.value];
    const said = term.termType === 'Quad' ? [term.subject.value, term.predicate.value, term.object.value] : [];
    if (said.join(' ') !== wanted.join(' ')) faults.push(`${name} does not reify the triple of its type and its ends`);
    if (pointers[0]!.predicate.value !== `${AM}qualified${local(type)}` || pointers[0]!.subject.value !== wanted[0]) {
      faults.push(`${name} is not reached from its source by the qualified predicate of its type`);
    }
    reified.add(wanted.join(' '));
    if (c.store.getQuads(nn(wanted[0]!), nn(wanted[1]!), nn(wanted[2]!), MODEL_GRAPH).length === 0) {
      faults.push(`${name} has no plain triple`);
    }
  }
  for (const predicate of [FLOWS, SERVES]) {
    for (const q of c.store.getQuads(null, nn(predicate), null, MODEL_GRAPH)) {
      if (!reified.has(`${q.subject.value} ${predicate} ${q.object.value}`)) {
        faults.push(`no relationship reifies ${modelNameOf(c.store, q.subject.value)} ${local(predicate)} ${modelNameOf(c.store, q.object.value)}`);
      }
    }
  }
  return faults;
}

/** Returns the collisions that a client's binding reported, one list of texts for each report. */
const reportsOf = (c: RelayClient) => c.reports.map((report) => report.collisions.map(sayCollision));

/** The plain triple of the flows from Billing to Portal, as a line of the room's document. */
const FLOWS_TO_PORTAL = `<${BILLING}> <${FLOWS}> <${PORTAL}>`;
const SERVES_PORTAL = `<${BILLING}> <${SERVES}> <${PORTAL}>`;
/** Returns the key of the entry that holds a relationship's connection. */
const entryKey = (iri: string) => `connection <${iri}>`;
/** Returns the lines of a relationship's entry in a document, or `undefined` if the document has no such entry. */
function entryOf(doc: Y.Doc, iri: string): string[] | undefined {
  const value = doc.getMap<string>(GROUPS_MAP).get(entryKey(iri));
  return value === undefined ? undefined : groupLines(value);
}
/** Returns whether a relationship's entry in a document holds a line. */
const holds = (doc: Y.Doc, iri: string, line: string) => entryOf(doc, iri)?.includes(line) ?? false;

describe.each(ORDERS)('two changes made at the same moment to relationships between the same two elements, when $said', ({ iris }) => {
  /** What a case starts with, the change of each person, and what both clients must end with. */
  interface Case {
    /** What Ana draws before the two changes, so that both clients have it. The room has the flow Invoices already. */
    given?: Gesture;
    ana: Gesture[];
    ben: Gesture[];
    /** The relationships that both models end with. */
    relationships: string[];
    /** The plain triples that both models end with. */
    plain: string[];
    /**
     * The relationship that Ana deleted while Ben changed it, as the clients name it. The deletion is kept, and the
     * client that settles tells its person. Left out where the two changes do not meet.
     */
    lost?: string;
  }

  const cases: Record<string, Case> = {
    // One person draws a flow beside a relationship that the other person deletes, changes or draws at that moment.
    // The new flow has to have its plain triple afterwards, whichever of the IRIs sorts first.
    'Ana deletes Invoices while Ben draws the flow Payments beside it': {
      ana: [deletes('Invoices')],
      ben: [draws('Payments')],
      relationships: ['Payments: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal'],
    },
    'Ana makes Invoices a serving while Ben draws the flow Payments beside it': {
      ana: [makes('Invoices', SERVING)],
      ben: [draws('Payments')],
      relationships: ['Invoices: Serving from Billing to Portal', 'Payments: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal', 'Billing serves Portal'],
    },
    'Ana reconnects Invoices to CRM while Ben draws the flow Payments beside it': {
      ana: [reconnects('Invoices', CRM)],
      ben: [draws('Payments')],
      relationships: ['Invoices: Flow from Billing to CRM', 'Payments: Flow from Billing to Portal'],
      plain: ['Billing flowsTo CRM', 'Billing flowsTo Portal'],
    },
    'Ana deletes Invoices and Payments while Ben draws the flow Refunds beside them': {
      given: draws('Payments'),
      ana: [deletes('Invoices'), deletes('Payments')],
      ben: [draws('Refunds')],
      relationships: ['Refunds: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal'],
    },
    'Ana draws the flow Payments while Ben draws the flow Refunds': {
      ana: [draws('Payments')],
      ben: [draws('Refunds')],
      relationships: ['Invoices: Flow from Billing to Portal', 'Payments: Flow from Billing to Portal', 'Refunds: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal'],
    },
    // One person deletes a flow while the other person deletes or changes the flow beside it, or deletes the same
    // flow. The plain triple has to go with the last flow that reifies it, and not before. Nobody is told of a
    // collision, because both changes are kept.
    'Ana deletes Invoices while Ben deletes Payments': {
      given: draws('Payments'),
      ana: [deletes('Invoices')],
      ben: [deletes('Payments')],
      relationships: [],
      plain: [],
    },
    'Ana and Ben both delete Invoices, and Payments stays': {
      given: draws('Payments'),
      ana: [deletes('Invoices')],
      ben: [deletes('Invoices')],
      relationships: ['Payments: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal'],
    },
    'Ana deletes Invoices while Ben makes Payments a serving': {
      given: draws('Payments'),
      ana: [deletes('Invoices')],
      ben: [makes('Payments', SERVING)],
      relationships: ['Payments: Serving from Billing to Portal'],
      plain: ['Billing serves Portal'],
    },
    'Ana deletes Invoices while Ben reconnects Payments to CRM': {
      given: draws('Payments'),
      ana: [deletes('Invoices')],
      ben: [reconnects('Payments', CRM)],
      relationships: ['Payments: Flow from Billing to CRM'],
      plain: ['Billing flowsTo CRM'],
    },
    'Ana deletes Invoices and Payments while Ben deletes Invoices': {
      given: draws('Payments'),
      ana: [deletes('Invoices'), deletes('Payments')],
      ben: [deletes('Invoices')],
      relationships: [],
      plain: [],
    },
    // The three cases in which one person deletes a relationship that the other changes. Ben's change makes the two
    // relationships reify one triple, and nothing is left of it.
    'Ana deletes the flow Invoices and the serving Payments while Ben makes Invoices a serving': {
      given: draws('Payments', SERVING),
      ana: [deletes('Invoices'), deletes('Payments')],
      ben: [makes('Invoices', SERVING)],
      relationships: [],
      plain: [],
      lost: 'relationship "Invoices" from "Billing" to "Portal"',
    },
    'Ana deletes the flow Invoices and the serving Payments while Ben makes Payments a flow': {
      given: draws('Payments', SERVING),
      ana: [deletes('Invoices'), deletes('Payments')],
      ben: [makes('Payments', FLOW)],
      relationships: [],
      plain: [],
      lost: 'relationship "Payments" from "Billing" to "Portal"',
    },
    'Ana deletes Invoices, to Portal, and Payments, to CRM, while Ben reconnects Payments to Portal': {
      given: draws('Payments', FLOW, CRM),
      ana: [deletes('Invoices'), deletes('Payments')],
      ben: [reconnects('Payments', PORTAL)],
      relationships: [],
      plain: [],
      lost: 'relationship "Payments" from "Billing" to "Portal"',
    },
    // Each person changes one of two relationships that reify the same triple before the changes or after them. Both
    // changes have to be kept in all four ways, and nobody is told of a collision.
    'Ana makes Invoices a serving while Ben makes Payments a serving': {
      given: draws('Payments'),
      ana: [makes('Invoices', SERVING)],
      ben: [makes('Payments', SERVING)],
      relationships: ['Invoices: Serving from Billing to Portal', 'Payments: Serving from Billing to Portal'],
      plain: ['Billing serves Portal'],
    },
    'Ana makes Invoices a serving while Ben reconnects Payments to CRM': {
      given: draws('Payments'),
      ana: [makes('Invoices', SERVING)],
      ben: [reconnects('Payments', CRM)],
      relationships: ['Invoices: Serving from Billing to Portal', 'Payments: Flow from Billing to CRM'],
      plain: ['Billing flowsTo CRM', 'Billing serves Portal'],
    },
    'Ana makes the serving Payments a flow while Ben makes the flow Invoices a serving': {
      given: draws('Payments', SERVING),
      ana: [makes('Payments', FLOW)],
      ben: [makes('Invoices', SERVING)],
      relationships: ['Invoices: Serving from Billing to Portal', 'Payments: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal', 'Billing serves Portal'],
    },
    'Ana reconnects Payments from CRM to Portal while Ben deletes Invoices': {
      given: draws('Payments', FLOW, CRM),
      ana: [reconnects('Payments', PORTAL)],
      ben: [deletes('Invoices')],
      relationships: ['Payments: Flow from Billing to Portal'],
      plain: ['Billing flowsTo Portal'],
    },
  };

  /**
   * The four ways in which the two changes can reach the server and be merged by Yjs: either change first, and either
   * client with the greater id.
   */
  const WAYS = [
    { first: 'Ana', ids: [5, 9], said: 'the server takes Ana’s change first and Ben’s client has the greater id' },
    { first: 'Ana', ids: [9, 5], said: 'the server takes Ana’s change first and Ana’s client has the greater id' },
    { first: 'Ben', ids: [5, 9], said: 'the server takes Ben’s change first and Ben’s client has the greater id' },
    { first: 'Ben', ids: [9, 5], said: 'the server takes Ben’s change first and Ana’s client has the greater id' },
  ] as const;

  describe.each(Object.keys(cases))('%s', (name) => {
    const expected = cases[name]!;
    const outcome = expected.lost ? 'keeps the deletion, and tells the client that settles once' : 'keeps both changes, and tells nobody';

    // A loop and not `it.each`, because Vitest shortens a long `$said` in a test's name, and two of the four ways
    // would then have the same name in a report.
    for (const { first, ids, said } of WAYS) {
      it(`${outcome}, when ${said}`, () => {
        const w = world(ids[0], ids[1], iris);
        if (expected.given) both(w, expected.given);
        for (const c of [w.ana, w.ben]) expect(faultsOf(c)).toEqual([]);

        change(w.ana, () => expected.ana.forEach((gesture) => gesture(w, w.ana)));
        change(w.ben, () => expected.ben.forEach((gesture) => gesture(w, w.ben)));
        const [settler, other] = first === 'Ana' ? [w.ben, w.ana] : [w.ana, w.ben];
        w.room.pass(other);
        w.room.pass(settler);
        // Everything that a client writes after the two changes. Only a client that settles a collision writes.
        const written = w.room.drain();

        expect(w.ben.keys()).toEqual(w.ana.keys());
        for (const c of [w.ana, w.ben]) {
          expect(relationshipsOf(c)).toEqual(expected.relationships);
          expect(plainTriplesOf(c)).toEqual(expected.plain);
          expect(faultsOf(c)).toEqual([]);
          expect(missingReferences(c.store)).toEqual([]);
        }
        expect([w.ana.binding.changesInFlight, w.ben.binding.changesInFlight]).toEqual([0, 0]);

        expect(reportsOf(other)).toEqual([]);
        if (!expected.lost) {
          expect(reportsOf(settler)).toEqual([]);
          expect(written).toBe(0);
          return;
        }
        // Ben's client says what Ben lost. Ana's client says that her deletion took a change of somebody else with it.
        expect(reportsOf(settler)).toEqual([[`${settler === w.ben ? 'own' : 'other'} deleted ${expected.lost}, changed`]]);
        expect(settler.reports[0]!.by).toEqual([other.id]);
        expect(written).toBe(1);
      });
    }
  });
});

describe.each(ORDERS)('the entries of two flows between the same two elements in the room’s document, when $said', ({ iris }) => {
  /** Makes a room from a model that has the flows Invoices and Payments already. Ana's client creates it. */
  function roomOfTwoFlows(): World {
    const room = new Relay();
    rooms.push(room);
    const ana = clientOf(room, 5);
    const ben = clientOf(room, 9);
    const overview = shop(ana, iris, ['Invoices', 'Payments']);
    room.open(ana);
    room.join(ben);
    return { room, ana, ben, overview, iris };
  }

  /**
   * Passes on the one change that a client has waiting, and returns the keys of `groups` that the change set or
   * deleted, sorted.
   */
  function entriesWrittenBy(w: World, c: RelayClient): string[] {
    const keys = new Set<string>();
    const groups = w.room.server.getMap<string>(GROUPS_MAP);
    const note = (event: Y.YMapEvent<string>) => event.keysChanged.forEach((key) => keys.add(key));
    groups.observe(note);
    try {
      expect(w.room.pass(c)).toBe(true);
      expect(w.room.drain()).toBe(0);
    } finally {
      groups.unobserve(note);
    }
    return [...keys].sort();
  }

  /** Returns the keys among `keys` that are entries of relationships' connections. */
  const connections = (keys: string[]) => keys.filter((key) => key.startsWith('connection '));

  it('holds the plain triple in the entry of each flow, in a room that is made from a model with both', () => {
    const w = roomOfTwoFlows();
    for (const doc of [w.room.server, w.ben.doc]) {
      expect(holds(doc, iris.Invoices, FLOWS_TO_PORTAL)).toBe(true);
      expect(holds(doc, iris.Payments, FLOWS_TO_PORTAL)).toBe(true);
      expect(doc.getMap(TRIPLES_MAP).has(FLOWS_TO_PORTAL)).toBe(false);
    }
    // The model has the triple once.
    expect(w.ben.keys().filter((line) => line === FLOWS_TO_PORTAL)).toHaveLength(1);
    expect(w.ben.keys()).toEqual(w.ana.keys());
    expect(faultsOf(w.ben)).toEqual([]);
  });

  it('puts the plain triple into the entry of a second flow that is drawn in the room, and does not write the first flow’s entry', () => {
    const w = world(5, 9, iris);
    const invoices = w.room.server.getMap<string>(GROUPS_MAP).get(entryKey(iris.Invoices));
    change(w.ben, () => draw(w, w.ben, 'Payments'));
    expect(connections(entriesWrittenBy(w, w.ben))).toEqual([entryKey(iris.Payments)]);

    expect(holds(w.room.server, iris.Payments, FLOWS_TO_PORTAL)).toBe(true);
    expect(w.room.server.getMap<string>(GROUPS_MAP).get(entryKey(iris.Invoices))).toBe(invoices);
    expect(w.ana.keys()).toEqual(w.ben.keys());
    expect(faultsOf(w.ana)).toEqual([]);
  });

  it('writes only the entry of a flow that is made a serving, and leaves the plain triple of the flows in the other entry', () => {
    const w = roomOfTwoFlows();
    change(w.ana, () => makes('Invoices', SERVING)(w, w.ana));
    expect(connections(entriesWrittenBy(w, w.ana))).toEqual([entryKey(iris.Invoices)]);

    expect(holds(w.room.server, iris.Invoices, SERVES_PORTAL)).toBe(true);
    expect(holds(w.room.server, iris.Invoices, FLOWS_TO_PORTAL)).toBe(false);
    expect(holds(w.room.server, iris.Payments, FLOWS_TO_PORTAL)).toBe(true);
    expect(plainTriplesOf(w.ben)).toEqual(['Billing flowsTo Portal', 'Billing serves Portal']);
    expect(faultsOf(w.ben)).toEqual([]);
  });

  it('deletes only the entry of a flow that is deleted, and the model keeps the plain triple for the other flow', () => {
    const w = roomOfTwoFlows();
    change(w.ana, () => deletes('Invoices')(w, w.ana));
    expect(connections(entriesWrittenBy(w, w.ana))).toEqual([entryKey(iris.Invoices)]);

    expect(entryOf(w.room.server, iris.Invoices)).toBeUndefined();
    expect(holds(w.room.server, iris.Payments, FLOWS_TO_PORTAL)).toBe(true);
    expect(relationshipsOf(w.ben)).toEqual(['Payments: Flow from Billing to Portal']);
    expect(plainTriplesOf(w.ben)).toEqual(['Billing flowsTo Portal']);
    expect(faultsOf(w.ben)).toEqual([]);
  });

  /**
   * A room that an earlier version of la-gram wrote, in which the entry of one flow has the plain triple and the
   * entry of the other flow does not. Such a room is not migrated. It reads as the same model, and the entry that
   * lacks the triple gains it when the flow that holds it is deleted or changed.
   */
  describe.each(['Invoices', 'Payments'] as const)('in an older room, in which only the entry of %s holds the plain triple', (holder) => {
    const lacking = holder === 'Invoices' ? 'Payments' : 'Invoices';

    /** Makes the older room, and lets the clients of Ana and Ben join it. */
    function olderRoom(): World {
      // A model with both flows, written as a room is written now.
      const seed = new Relay();
      rooms.push(seed);
      const author = clientOf(seed, 1);
      const overview = shop(author, iris, ['Invoices', 'Payments']);
      seed.open(author);
      // The same document without the triple in one of the two entries.
      const older = new Y.Doc();
      Y.applyUpdate(older, Y.encodeStateAsUpdate(seed.server));
      const groups = older.getMap<string>(GROUPS_MAP);
      const lines = groupLines(groups.get(entryKey(iris[lacking])));
      expect(lines).toContain(FLOWS_TO_PORTAL);
      groups.set(entryKey(iris[lacking]), groupValue(lines.filter((line) => line !== FLOWS_TO_PORTAL)));

      const room = new Relay();
      rooms.push(room);
      Y.applyUpdate(room.server, Y.encodeStateAsUpdate(older));
      const ana = clientOf(room, 5);
      const ben = clientOf(room, 9);
      room.join(ana);
      room.join(ben);
      return { room, ana, ben, overview, iris };
    }

    it('reads the same model, with the plain triple once and both flows', () => {
      const w = olderRoom();
      expect(holds(w.room.server, iris[holder], FLOWS_TO_PORTAL)).toBe(true);
      expect(holds(w.room.server, iris[lacking], FLOWS_TO_PORTAL)).toBe(false);
      for (const c of [w.ana, w.ben]) {
        expect(relationshipsOf(c)).toEqual(['Invoices: Flow from Billing to Portal', 'Payments: Flow from Billing to Portal']);
        expect(plainTriplesOf(c)).toEqual(['Billing flowsTo Portal']);
        expect(faultsOf(c)).toEqual([]);
      }
    });

    it(`gives the entry of ${lacking} the plain triple when ${holder} is deleted`, () => {
      const w = olderRoom();
      change(w.ana, () => deletes(holder)(w, w.ana));
      expect(connections(entriesWrittenBy(w, w.ana))).toEqual([entryKey(iris[holder]), entryKey(iris[lacking])].sort());

      expect(entryOf(w.room.server, iris[holder])).toBeUndefined();
      expect(holds(w.room.server, iris[lacking], FLOWS_TO_PORTAL)).toBe(true);
      for (const c of [w.ana, w.ben]) {
        expect(relationshipsOf(c)).toEqual([`${lacking}: Flow from Billing to Portal`]);
        expect(plainTriplesOf(c)).toEqual(['Billing flowsTo Portal']);
        expect(faultsOf(c)).toEqual([]);
      }
    });

    it(`gives the entry of ${lacking} the plain triple when ${holder} is made a serving`, () => {
      const w = olderRoom();
      change(w.ana, () => makes(holder, SERVING)(w, w.ana));
      expect(connections(entriesWrittenBy(w, w.ana))).toEqual([entryKey(iris[holder]), entryKey(iris[lacking])].sort());

      expect(holds(w.room.server, iris[holder], FLOWS_TO_PORTAL)).toBe(false);
      expect(holds(w.room.server, iris[lacking], FLOWS_TO_PORTAL)).toBe(true);
      for (const c of [w.ana, w.ben]) {
        expect(plainTriplesOf(c)).toEqual(['Billing flowsTo Portal', 'Billing serves Portal']);
        expect(faultsOf(c)).toEqual([]);
      }
    });

    it(`leaves the plain triple in the entry of ${holder} when ${lacking} is deleted`, () => {
      const w = olderRoom();
      change(w.ana, () => deletes(lacking)(w, w.ana));
      expect(connections(entriesWrittenBy(w, w.ana))).toEqual([entryKey(iris[lacking])]);

      expect(holds(w.room.server, iris[holder], FLOWS_TO_PORTAL)).toBe(true);
      for (const c of [w.ana, w.ben]) {
        expect(relationshipsOf(c)).toEqual([`${holder}: Flow from Billing to Portal`]);
        expect(plainTriplesOf(c)).toEqual(['Billing flowsTo Portal']);
        expect(faultsOf(c)).toEqual([]);
      }
    });
  });
});
