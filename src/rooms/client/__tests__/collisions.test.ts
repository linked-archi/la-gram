/**
 * What becomes of two changes that two clients of a room make at the same moment (key design decision 159).
 *
 * The clients talk through a relay that behaves as the collaboration server does (`relay.ts`). In each test the two
 * clients change the model before either change is passed on, and the test decides which change the server takes
 * first. The client whose change the server takes second receives the other's change while its own is in flight, so
 * that client settles the two.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Term } from '@rdfjs/types';
import type { RdfDiff } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { modelNameOf } from '@linked.archi/kernel/model-manager/model-queries.js';
import { deleteOverlayChange, newOverlayChange, overlaysOf, renameOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { EditProvenance, PROVENANCE_TERMS } from '@linked.archi/kernel/model-manager/provenance.js';
import { Relay, missingReferences, sayCollision, type RelayClient } from './relay.js';

const { namedNode, literal, quad, defaultGraph } = DataFactory;
const nn = (iri: string) => namedNode(iri) as unknown as NamedNode;
const MODEL_GRAPH = defaultGraph() as unknown as NamedNode;
const MODEL = 'urn:la-gram:model/test';
const AM = 'https://meta.linked.archi/archimate4/onto#';
const COMPONENT = `${AM}ApplicationComponent`;
const FLOW = `${AM}Flow`;
const FLOWS = `${AM}flowsTo`;
const SERVING = `${AM}Serving`;
const SERVES = `${AM}serves`;
const SIZE = { width: 120, height: 55 };
/** The route of the flow's line on Overview when the model is made. */
const STRAIGHT = [
  { x: 220, y: 127 },
  { x: 400, y: 127 },
];

/** Returns an English name as the model holds one. */
const named = (text: string) => literal(text, 'en') as unknown as Term;

const rooms: Relay[] = [];
afterEach(() => {
  while (rooms.length) rooms.pop()?.close();
});

type ElementName = 'billing' | 'portal' | 'crm' | 'ledger';

/**
 * Makes a room with two clients, A and B, that both hold this model:
 *
 * - the diagrams Overview and Details;
 * - the application components Billing, Portal, CRM and Ledger, each with a box on Overview, and with a box on Details
 *   if `onDetails` lists it;
 * - a flow from Billing to Portal that has no name, drawn on Overview as a straight line.
 *
 * @param idA The Yjs client id of A. Of two clients that set the same entry, Yjs keeps the entry of the greater id.
 */
function world(idA: number, idB: number, onDetails: readonly ElementName[] = []) {
  const room = new Relay();
  rooms.push(room);
  const a = room.client(idA);
  const b = room.client(idB);
  for (const c of [a, b]) {
    // The metamodel says which plain triple each kind of relationship stands for. It is in a graph of its own, which
    // the room does not share, so each client has it.
    const metamodel = namedNode('urn:la-gram:test/metamodel');
    c.store.addQuads([
      quad(namedNode(FLOW), namedNode(IRI.unqualifiedForm), namedNode(FLOWS), metamodel),
      quad(namedNode(SERVING), namedNode(IRI.unqualifiedForm), namedNode(SERVES), metamodel),
    ] as never);
  }
  a.store.addQuads([quad(namedNode(MODEL), namedNode(IRI.rdfType), namedNode(IRI.Model))] as never);
  const overview = a.views.createView('Diagram', undefined, { label: 'Overview', modelIri: MODEL }).value;
  const details = a.views.createView('Diagram', undefined, { label: 'Details', modelIri: MODEL }).value;
  const component = (name: ElementName, label: string, x: number) => {
    const iri = a.elements.createElement(COMPONENT, MODEL, { label }).value;
    a.views.addElementToView(overview, iri, { x, y: 100, ...SIZE });
    if (onDetails.includes(name)) a.views.addElementToView(details, iri, { x, y: 100, ...SIZE });
    return iri;
  };
  const billing = component('billing', 'Billing', 100);
  const portal = component('portal', 'Portal', 400);
  const crm = component('crm', 'CRM', 700);
  const ledger = component('ledger', 'Ledger', 1000);
  const flow = a.relationships.createQualifiedRelationship({
    typeIri: FLOW,
    predicateIri: FLOWS,
    sourceIri: billing,
    targetIri: portal,
    modelIri: MODEL,
  }).iri;
  a.views.addRelationshipToView(overview, flow, STRAIGHT);
  room.open(a);
  room.join(b);
  return { room, a, b, overview, details, billing, portal, crm, ledger, flow };
}
type World = ReturnType<typeof world>;

/** Returns the name that a client's model has for a thing, or `undefined`. */
const nameOf = (c: RelayClient, iri: string) => modelNameOf(c.store, iri);
/** Returns the collisions that a client's binding reported, one list of texts for each report. */
const reportsOf = (c: RelayClient) => c.reports.map((report) => report.collisions.map(sayCollision));
/** Returns the names of the elements that a client's model has at the two ends of the flow. */
function endsOf(w: World, c: RelayClient): string {
  const flow = c.relationships.getRelationship(w.flow);
  return flow ? `${nameOf(c, flow.sourceIri)} to ${nameOf(c, flow.targetIri)}` : 'no relationship';
}
/**
 * Returns how a client's model draws the flow on a diagram: the names of the elements whose boxes the line is drawn
 * between, and the line's bend points. Returns `no line` if the diagram does not show the flow.
 */
function lineOn(w: World, c: RelayClient, view: string): string {
  const link = c.views.getLinks(view).find((l) => l.relationshipIri === w.flow);
  if (!link) return 'no line';
  const shown = (node: string) => {
    const element = c.views.getNodes(view).find((n) => n.nodeIri === node)?.elementIri;
    return element ? nameOf(c, element) : 'nothing';
  };
  const route = (link.waypoints ?? []).map((p) => `${p.x},${p.y}`).join(' ');
  return `${shown(link.sourceNodeIri)} to ${shown(link.targetNodeIri)}${route ? ` by ${route}` : ''}`;
}

/**
 * Makes a gesture of a person on a client, as one change of its store. A room connection sends everything that its
 * store changes in one run of the program as one change, so a gesture reaches the room whole. The bindings of a relay
 * send each change of the store by itself, so a test makes the gesture in one batch.
 */
const change = (c: RelayClient, make: () => void) => c.store.batch(make);

/** Passes the two changes on, the change of `first` first, and then everything that the clients write after them. */
function deliver(w: World, first: RelayClient): void {
  const second = first === w.a ? w.b : w.a;
  w.room.pass(first);
  w.room.pass(second);
  w.room.drain();
}

/**
 * The four ways in which a deletion by A and an edit by B can reach the server and be merged by Yjs: either change
 * first, and either client with the greater id.
 */
const WAYS = [
  { first: 'deletion', ids: [5, 9], said: 'the server takes the deletion first and the client that edits has the greater id' },
  { first: 'deletion', ids: [9, 5], said: 'the server takes the deletion first and the client that deletes has the greater id' },
  { first: 'edit', ids: [5, 9], said: 'the server takes the edit first and the client that edits has the greater id' },
  { first: 'edit', ids: [9, 5], said: 'the server takes the edit first and the client that deletes has the greater id' },
] as const;

describe('a deletion and an edit made at the same moment', () => {
  /** What A does. */
  const deletions: Record<string, (w: World) => void> = {
    'deletes the element Billing': (w) => w.a.elements.deleteElement(w.billing),
    'deletes the relationship from Billing to Portal': (w) => w.a.relationships.deleteRelationship(w.flow),
    'deletes the diagram Overview': (w) => w.a.views.deleteView(w.overview),
    'takes Billing off the diagram Overview': (w) => w.a.views.removeElementFromView(w.overview, w.billing),
  };

  /** What B does, and what a client's model still has of it afterwards, in words. */
  const edits: Record<string, { make: (w: World) => void; left: (w: World, c: RelayClient) => string }> = {
    'renames Billing': {
      make: (w) => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')),
      left: (w, c) => (nameOf(c, w.billing) === 'Invoicing' ? 'the name' : 'nothing'),
    },
    'moves Billing': {
      make: (w) => w.b.views.updateNodeBounds(w.overview, w.billing, { x: 100, y: 300, ...SIZE }),
      left: (w, c) => (c.views.getNode(w.overview, w.billing)?.bounds.y === 300 ? 'the move' : 'nothing'),
    },
    'adds Billing to the diagram Details': {
      make: (w) => w.b.views.addElementToView(w.details, w.billing, { x: 10, y: 10, ...SIZE }),
      left: (w, c) => (c.views.getNode(w.details, w.billing) ? 'the box' : 'nothing'),
    },
    'relates CRM to Billing and draws the relationship': {
      make: (w) => {
        const serving = w.b.relationships.createQualifiedRelationship({
          typeIri: SERVING,
          predicateIri: SERVES,
          sourceIri: w.crm,
          targetIri: w.billing,
          modelIri: MODEL,
        }).iri;
        w.b.views.addRelationshipToView(w.overview, serving, [
          { x: 700, y: 127 },
          { x: 220, y: 127 },
        ]);
      },
      left: (w, c) => {
        const serving = c.store.getQuads(null, nn(IRI.source), nn(w.crm), MODEL_GRAPH)[0]?.subject.value;
        if (!serving) return 'nothing';
        return c.views.getLinks(w.overview).some((l) => l.relationshipIri === serving) ? 'the relationship and its line' : 'the relationship';
      },
    },
    'renames the relationship': {
      make: (w) => w.b.elements.updateProperty(w.flow, IRI.prefLabel, named('pays')),
      left: (w, c) => (nameOf(c, w.flow) === 'pays' ? 'the name' : 'nothing'),
    },
    'reconnects the relationship to CRM': {
      make: (w) => {
        w.b.relationships.reconnectRelationship(w.flow, w.billing, w.crm);
        w.b.views.refreshLinksOf(w.flow);
      },
      left: (w, c) => (c.relationships.getRelationship(w.flow)?.targetIri === w.crm ? 'the new end' : 'nothing'),
    },
    'bends the line of the relationship': {
      make: (w) =>
        w.b.views.updateLinkWaypoints(w.overview, w.flow, [
          { x: 220, y: 127 },
          { x: 300, y: 50 },
          { x: 400, y: 127 },
        ]),
      left: (w, c) => (lineOn(w, c, w.overview).includes('300,50') ? 'the bend' : 'nothing'),
    },
    'adds a new element to the diagram Overview': {
      make: (w) => {
        const archive = w.b.elements.createElement(COMPONENT, MODEL, { label: 'Archive' }).value;
        w.b.views.addElementToView(w.overview, archive, { x: 10, y: 400, ...SIZE });
      },
      left: (w, c) => {
        const archive = c.store.getQuads(null, nn(IRI.prefLabel), named('Archive') as NamedNode, MODEL_GRAPH)[0]?.subject.value;
        if (!archive) return 'nothing';
        return c.views.getNode(w.overview, archive) ? 'the element and its box' : 'the element';
      },
    },
  };

  /** What is expected of one deletion and one edit. */
  interface Outcome {
    /**
     * The thing that the two changes met on, and what the edit had done to it, as the client of the person who edited
     * reports them. Left out where the two changes do not meet.
     */
    met?: [thing: string, did: string];
    /** The thing that the client of the person who deleted names, where that is another thing. */
    deleterNames?: string;
    /** What the model keeps of the edit. */
    left: string;
  }

  const FLOW_UNNAMED = 'relationship "" from "Billing" to "Portal"';
  const outcomes: Record<string, Record<string, Outcome>> = {
    'deletes the element Billing': {
      'renames Billing': { met: ['concept "Invoicing"', 'renamed'], left: 'nothing' },
      'moves Billing': { met: ['concept "Billing"', 'moved'], left: 'nothing' },
      'adds Billing to the diagram Details': { met: ['concept "Billing"', 'placed'], left: 'nothing' },
      'relates CRM to Billing and draws the relationship': { met: ['concept "Billing"', 'connected'], left: 'nothing' },
      'renames the relationship': { met: ['relationship "pays" from "Billing" to "Portal"', 'renamed'], left: 'nothing' },
      'reconnects the relationship to CRM': { met: ['concept "Billing"', 'changed'], left: 'nothing' },
      'bends the line of the relationship': { met: [FLOW_UNNAMED, 'changed'], left: 'nothing' },
      'adds a new element to the diagram Overview': { left: 'the element and its box' },
    },
    'deletes the relationship from Billing to Portal': {
      'renames Billing': { left: 'the name' },
      'moves Billing': { left: 'the move' },
      'adds Billing to the diagram Details': { left: 'the box' },
      'relates CRM to Billing and draws the relationship': { left: 'the relationship and its line' },
      'renames the relationship': { met: ['relationship "pays" from "Billing" to "Portal"', 'renamed'], left: 'nothing' },
      'reconnects the relationship to CRM': { met: ['relationship "" from "Billing" to "CRM"', 'changed'], left: 'nothing' },
      'bends the line of the relationship': { met: [FLOW_UNNAMED, 'changed'], left: 'nothing' },
      'adds a new element to the diagram Overview': { left: 'the element and its box' },
    },
    'deletes the diagram Overview': {
      'renames Billing': { left: 'the name' },
      'moves Billing': { met: ['view "Overview"', 'changed'], left: 'nothing' },
      'adds Billing to the diagram Details': { left: 'the box' },
      'relates CRM to Billing and draws the relationship': { met: ['view "Overview"', 'changed'], left: 'the relationship' },
      'renames the relationship': { left: 'the name' },
      'reconnects the relationship to CRM': { met: ['view "Overview"', 'changed'], left: 'the new end' },
      'bends the line of the relationship': { met: ['view "Overview"', 'changed'], left: 'nothing' },
      'adds a new element to the diagram Overview': { met: ['view "Overview"', 'changed'], left: 'the element' },
    },
    'takes Billing off the diagram Overview': {
      'renames Billing': { left: 'the name' },
      'moves Billing': { met: ['box "Billing" on "Overview"', 'moved'], left: 'nothing' },
      'adds Billing to the diagram Details': { left: 'the box' },
      'relates CRM to Billing and draws the relationship': { met: ['box "Billing" on "Overview"', 'connected'], left: 'the relationship' },
      'renames the relationship': { left: 'the name' },
      'reconnects the relationship to CRM': {
        met: ['line "" from "Billing" to "CRM" on "Overview"', 'changed'],
        deleterNames: 'box "Billing" on "Overview"',
        left: 'the new end',
      },
      'bends the line of the relationship': { met: ['line "" from "Billing" to "Portal" on "Overview"', 'changed'], left: 'nothing' },
      'adds a new element to the diagram Overview': { left: 'the element and its box' },
    },
  };

  describe.each(Object.keys(deletions))('when one person %s', (deletion) => {
    describe.each(Object.keys(edits))('while another person %s', (edit) => {
      const expected = outcomes[deletion]![edit]!;

      it.each(WAYS)(
        `keeps the deletion, and ${expected.met ? 'tells the client that settles what was lost' : 'keeps the edit too'}, when $said`,
        ({ first, ids }) => {
          const w = world(ids[0], ids[1]);
          const before = w.a.keys();
          change(w.a, () => deletions[deletion]!(w));
          const deletionAlone = w.a.keys();
          change(w.b, () => edits[edit]!.make(w));
          deliver(w, first === 'deletion' ? w.a : w.b);

          expect(w.b.keys()).toEqual(w.a.keys());
          // Nothing is left of what the deletion removed, and nothing refers to it.
          const subjectOf = (line: string) => line.slice(0, line.indexOf(' '));
          const stays = new Set(deletionAlone.map(subjectOf));
          const gone = [...new Set(before.map(subjectOf))].filter((subject) => !stays.has(subject));
          expect(gone.length).toBeGreaterThan(0);
          expect(w.a.keys().filter((line) => gone.some((subject) => line.includes(subject)))).toEqual([]);
          expect(missingReferences(w.a.store)).toEqual([]);
          expect(edits[edit]!.left(w, w.a)).toBe(expected.left);
          if (expected.left === 'nothing') expect(w.a.keys()).toEqual(deletionAlone);
          expect([w.a.binding.changesInFlight, w.b.binding.changesInFlight]).toEqual([0, 0]);

          // The client whose change the server took second saw both changes. It alone writes, and it alone is told.
          const [settler, other] = first === 'deletion' ? [w.b, w.a] : [w.a, w.b];
          expect(reportsOf(other)).toEqual([]);
          if (!expected.met) {
            expect(reportsOf(settler)).toEqual([]);
            expect([settler.sent, other.sent]).toEqual([1, 1]);
            return;
          }
          const [thing, did] = expected.met;
          const report = settler === w.b ? `own deleted ${thing}, ${did}` : `other deleted ${expected.deleterNames ?? thing}, changed`;
          expect(reportsOf(settler)).toEqual([[report]]);
          expect(settler.reports[0]!.by).toEqual([other.id]);
          expect([settler.sent, other.sent]).toEqual([2, 1]);
        },
      );
    });
  });

  /**
   * Two things that B can do to the relationship alone, with what B's client reports that B did. The table above has
   * neither. A change of type gives the relationship another plain triple, from Billing to Portal, and that triple
   * names neither the relationship nor anything else that the deletion removes.
   */
  const relationshipEdits: Record<string, { make: (w: World) => void; did: string }> = {
    'changes its type': { make: (w) => w.b.relationships.retypeRelationship(w.flow, SERVING), did: 'changed' },
    'draws it on the diagram Details': { make: (w) => w.b.views.addRelationshipToView(w.details, w.flow, STRAIGHT), did: 'connected' },
  };

  describe.each(Object.keys(relationshipEdits))('when one person deletes the relationship while another person %s', (edit) => {
    it.each(WAYS)('keeps the deletion with nothing left of the edit, and tells the client that settles what was lost, when $said', ({ first, ids }) => {
      const w = world(ids[0], ids[1], ['billing', 'portal']);
      change(w.a, () => w.a.relationships.deleteRelationship(w.flow));
      const deletionAlone = w.a.keys();
      change(w.b, () => relationshipEdits[edit]!.make(w));
      deliver(w, first === 'deletion' ? w.a : w.b);

      expect(w.b.keys()).toEqual(w.a.keys());
      expect(w.a.keys()).toEqual(deletionAlone);
      expect(missingReferences(w.a.store)).toEqual([]);
      expect([w.a.binding.changesInFlight, w.b.binding.changesInFlight]).toEqual([0, 0]);

      const [settler, other] = first === 'deletion' ? [w.b, w.a] : [w.a, w.b];
      const report = settler === w.b ? `own deleted ${FLOW_UNNAMED}, ${relationshipEdits[edit]!.did}` : `other deleted ${FLOW_UNNAMED}, changed`;
      expect(reportsOf(other)).toEqual([]);
      expect(reportsOf(settler)).toEqual([[report]]);
      expect(settler.reports[0]!.by).toEqual([other.id]);
      expect([settler.sent, other.sent]).toEqual([2, 1]);
    });
  });

  /**
   * Gives both clients a second flow from Billing to Portal, and returns it. Two relationships of one type between the
   * same two elements stand for one plain triple, and the kernel's deletion of one of them leaves that triple for the
   * other.
   */
  function secondFlow(w: World): string {
    let flow = '';
    change(w.a, () => {
      flow = w.a.relationships.createQualifiedRelationship({
        typeIri: FLOW,
        predicateIri: FLOWS,
        sourceIri: w.billing,
        targetIri: w.portal,
        modelIri: MODEL,
      }).iri;
    });
    w.room.pass(w.a);
    w.room.drain();
    return flow;
  }

  /**
   * What A deletes and what B does to both flows at that moment, with the relationship that the clients report for each
   * flow. After B's change the two flows stand for one plain triple again, another one than before.
   */
  const twoFlows: Record<string, { remove: (w: World, flows: string[]) => void; make: (w: World, flows: string[]) => void; reported: string }> = {
    'deletes both flows while another person changes the type of both': {
      remove: (w, flows) => flows.forEach((flow) => w.a.relationships.deleteRelationship(flow)),
      make: (w, flows) => flows.forEach((flow) => w.b.relationships.retypeRelationship(flow, SERVING)),
      reported: 'relationship "" from "Billing" to "Portal"',
    },
    'deletes both flows while another person reconnects both to CRM': {
      remove: (w, flows) => flows.forEach((flow) => w.a.relationships.deleteRelationship(flow)),
      make: (w, flows) =>
        flows.forEach((flow) => {
          w.b.relationships.reconnectRelationship(flow, w.billing, w.crm);
          w.b.views.refreshLinksOf(flow);
        }),
      reported: 'relationship "" from "Billing" to "CRM"',
    },
    'deletes Billing while another person makes both flows start at CRM and changes their type': {
      remove: (w) => w.a.elements.deleteElement(w.billing),
      make: (w, flows) =>
        flows.forEach((flow) => {
          w.b.relationships.reconnectRelationship(flow, w.crm, w.portal);
          w.b.views.refreshLinksOf(flow);
          w.b.relationships.retypeRelationship(flow, SERVING);
        }),
      reported: 'relationship "" from "CRM" to "Portal"',
    },
  };

  describe.each(Object.keys(twoFlows))('when one person %s', (name) => {
    it.each(WAYS)('keeps the deletion with nothing left of the edit, not even the plain triple of the two flows, when $said', ({ first, ids }) => {
      const w = world(ids[0], ids[1]);
      const flows = [w.flow, secondFlow(w)];
      change(w.a, () => twoFlows[name]!.remove(w, flows));
      const deletionAlone = w.a.keys();
      change(w.b, () => twoFlows[name]!.make(w, flows));
      deliver(w, first === 'deletion' ? w.a : w.b);

      expect(w.b.keys()).toEqual(w.a.keys());
      expect(w.a.keys()).toEqual(deletionAlone);
      expect(missingReferences(w.a.store)).toEqual([]);
      expect([w.a.binding.changesInFlight, w.b.binding.changesInFlight]).toEqual([0, 0]);

      // Each flow is a change of its own that was lost.
      const [settler, other] = first === 'deletion' ? [w.b, w.a] : [w.a, w.b];
      const report = `${settler === w.b ? 'own' : 'other'} deleted ${twoFlows[name]!.reported}, changed`;
      expect(reportsOf(other)).toEqual([]);
      expect(reportsOf(settler)).toEqual([[report, report]]);
    });
  });
});

describe('an overlay that one person deletes while another person uses it', () => {
  const NOTE = { width: 100, height: 40 };

  /**
   * Adds two overlays to the model of {@link world}, both drawn on Overview: Board, with a note and a line from the note
   * to Portal, and Workshop, with a note. A third note is part of the diagram. Every client has them.
   */
  function annotated(ids: readonly [number, number]) {
    const w = world(ids[0], ids[1]);
    const overlay = (name: string) => {
      const made = newOverlayChange(w.a.store, MODEL, name);
      w.a.store.addQuads(made.add);
      return made.iri;
    };
    const [board, workshop] = [overlay('Board'), overlay('Workshop')];
    const note = (text: string, x: number, target?: string) =>
      w.a.views.addFigure(w.overview, { kind: 'note', text, bounds: { x, y: 300, ...NOTE }, ...(target ? { overlay: target } : {}) });
    const boardNote = note('For the board', 0, board);
    const teamNote = note('For the team', 200, workshop);
    const plainNote = note('Of the diagram', 600);
    w.a.views.addConnector(w.overview, { sourceNodeIri: boardNote, targetNodeIri: w.a.views.getNode(w.overview, w.portal)!.nodeIri });
    w.room.drain();
    return { ...w, board, workshop, boardNote, teamNote, plainNote };
  }
  type Annotated = ReturnType<typeof annotated>;

  /** Writes a change that a function of the kernel returned. */
  const write = (c: RelayClient, { remove, add }: { remove: Parameters<typeof c.store.removeQuads>[0]; add: Parameters<typeof c.store.addQuads>[0] }) => {
    c.store.removeQuads(remove);
    c.store.addQuads(add);
  };
  const remove = (w: Annotated, c: RelayClient, overlay: string) => write(c, deleteOverlayChange(c.store, c.views, overlay));
  /** Draws a note in Workshop as B, and returns the note's IRI. */
  const drawNote = (w: Annotated) =>
    w.b.views.addFigure(w.overview, { kind: 'note', text: 'Ask Finance', bounds: { x: 400, y: 300, ...NOTE }, overlay: w.workshop });
  const connect = (w: Annotated, sourceNodeIri: string, targetNodeIri: string) => void w.b.views.addConnector(w.overview, { sourceNodeIri, targetNodeIri });

  /**
   * Returns the overlays of a client's model and what Overview draws of them: each note, each line from a note, and
   * each highlight, with the name of the overlay that it is in, or *diagram*.
   */
  function drawnBy(w: Annotated, c: RelayClient): string[] {
    const overlays = new Map(overlaysOf(c.store).map(({ iri, name }) => [iri, name]));
    const place = (overlay: string | undefined) => (overlay ? (overlays.get(overlay) ?? 'an overlay that is gone') : 'diagram');
    const nodes = c.views.getNodes(w.overview);
    const text = (iri: string) => nodes.find((n) => n.nodeIri === iri)?.figure?.text ?? 'a box';
    return [
      [...overlays.values()].sort().join(' and '),
      ...nodes.filter((n) => n.figure).map((n) => `${n.figure!.text} in ${place(n.overlay)}`).sort(),
      ...c.views.getLinks(w.overview).filter((l) => l.relationshipIri !== w.flow).map((l) => `line from ${text(l.sourceNodeIri)} in ${place(l.overlay)}`).sort(),
      ...nodes.flatMap((n) => Object.keys(n.overlayAppearances ?? {}).map((o) => `highlight in ${place(o)}`)),
    ];
  }
  /** What is left when only Workshop and what was in it are gone. */
  const WITHOUT_WORKSHOP = ['Board', 'For the board in Board', 'Of the diagram in diagram', 'line from For the board in Board'];

  /** What B does to the overlay that A deletes, the overlay's name for B, and what the report says of B's change. */
  const uses: Record<string, { make: (w: Annotated) => void; name?: string; did?: 'renamed' | 'changed'; movedBack?: boolean }> = {
    'draws a note in it': { make: (w) => void drawNote(w) },
    'draws a note in it, with a line to Portal': {
      make: (w) => connect(w, drawNote(w), w.b.views.getNode(w.overview, w.portal)!.nodeIri),
    },
    'highlights Portal in it': {
      make: (w) => w.b.views.setOverlayAppearance(w.overview, w.b.views.getNode(w.overview, w.portal)!.nodeIri, w.workshop, { fillColor: '#e6f4ea' }),
    },
    'moves its note on the diagram': { make: (w) => w.b.views.updateNodeBounds(w.overview, w.teamNote, { x: 200, y: 500, ...NOTE }) },
    'renames it': { make: (w) => write(w.b, renameOverlayChange(w.b.store, w.workshop, 'Workshop in March')), name: 'Workshop in March', did: 'renamed' },
    'renames it and draws a note in it': {
      make: (w) => {
        write(w.b, renameOverlayChange(w.b.store, w.workshop, 'Workshop in March'));
        drawNote(w);
      },
      name: 'Workshop in March',
    },
    'moves the note of Board into it': { make: (w) => w.b.views.setOverlay(w.overview, w.boardNote, w.workshop), movedBack: true },
    'makes the note of the diagram an annotation in it': { make: (w) => w.b.views.setOverlay(w.overview, w.plainNote, w.workshop), movedBack: true },
    'moves the note of Board into it, and joins it to a new note': {
      make: (w) => {
        w.b.views.setOverlay(w.overview, w.boardNote, w.workshop);
        connect(w, drawNote(w), w.boardNote);
      },
      movedBack: true,
    },
  };

  describe.each(Object.entries(uses))('while the other person %s', (_, { make, name = 'Workshop', did = 'changed', movedBack }) => {
    it.each(WAYS)('deletes it with everything made in it, and gives back what was moved into it, when $said', ({ first, ids }) => {
      const w = annotated(ids);
      change(w.a, () => remove(w, w.a, w.workshop));
      change(w.b, () => make(w));

      deliver(w, first === 'deletion' ? w.a : w.b);

      expect(w.a.keys()).toEqual(w.b.keys());
      expect(drawnBy(w, w.a)).toEqual(WITHOUT_WORKSHOP);
      expect(w.a.keys().filter((key) => key.includes(w.workshop))).toEqual([]);
      expect(missingReferences(w.a.store)).toEqual([]);
      // The client that settles reports it: B when the server took the deletion first, and otherwise A.
      const [settles, other] = first === 'deletion' ? [w.b, w.a] : [w.a, w.b];
      const reported = settles.reports.flatMap((report) => report.collisions);
      expect(reported.map(sayCollision)).toEqual([first === 'deletion' ? `own deleted overlay "${name}", ${did}` : `other deleted overlay "${name}", changed`]);
      expect(reported[0]!.movedBack).toBe(movedBack);
      expect(other.reports).toEqual([]);
    });
  });

  it.each(WAYS)('deletes its note although the other person moved the note to Board, when $said', ({ first, ids }) => {
    const w = annotated(ids);
    change(w.a, () => remove(w, w.a, w.workshop));
    change(w.b, () => w.b.views.setOverlay(w.overview, w.teamNote, w.board));

    deliver(w, first === 'deletion' ? w.a : w.b);

    expect(w.a.keys()).toEqual(w.b.keys());
    expect(drawnBy(w, w.a)).toEqual(WITHOUT_WORKSHOP);
    expect(missingReferences(w.a.store)).toEqual([]);
    const reported = [...w.a.reports, ...w.b.reports].flatMap((report) => report.collisions.map(sayCollision));
    expect(reported).toEqual([`${first === 'deletion' ? 'own' : 'other'} deleted overlay "Workshop", changed`]);
  });

  it.each(WAYS)('gives nothing back to an overlay that is gone too, and no note that is deleted, when $said', ({ first, ids }) => {
    for (const alsoDeletes of ['the note', 'Board'] as const) {
      const w = annotated(ids);
      change(w.a, () => {
        if (alsoDeletes === 'Board') remove(w, w.a, w.board);
        else w.a.store.removeQuads(w.a.views.collectNodeQuads(w.overview, w.boardNote));
        remove(w, w.a, w.workshop);
      });
      change(w.b, () => w.b.views.setOverlay(w.overview, w.boardNote, w.workshop));

      deliver(w, first === 'deletion' ? w.a : w.b);

      expect(w.a.keys()).toEqual(w.b.keys());
      expect(drawnBy(w, w.a)).toEqual([alsoDeletes === 'Board' ? '' : 'Board', 'Of the diagram in diagram']);
      expect(w.a.keys().filter((key) => key.includes(w.boardNote) || key.includes(w.workshop))).toEqual([]);
      expect([...w.a.reports, ...w.b.reports].flatMap((report) => report.collisions).filter((c) => c.movedBack)).toEqual([]);
    }
  });

  it.each(WAYS)('gives back a note that the other person made in one change and moved in the next, when $said', ({ first, ids }) => {
    const w = annotated(ids);
    change(w.a, () => remove(w, w.a, w.workshop));
    let made = '';
    change(w.b, () => {
      made = w.b.views.addFigure(w.overview, { kind: 'note', text: 'Written on the train', bounds: { x: 0, y: 500, ...NOTE }, overlay: w.board });
    });
    change(w.b, () => w.b.views.setOverlay(w.overview, made, w.workshop));

    // The server takes the changes of B one at a time.
    if (first === 'deletion') w.room.pass(w.a);
    w.room.drain();

    expect(w.a.keys()).toEqual(w.b.keys());
    expect(drawnBy(w, w.b)).toContain('Written on the train in Board');
    expect(w.b.keys().filter((key) => key.includes(w.workshop))).toEqual([]);
  });

  describe('when the other person changes the same note twice', () => {
    /** B moves the note of Board into Workshop, and then does `next`. */
    const twice = (ways: (typeof WAYS)[number], next: (w: Annotated) => void) => {
      const w = annotated(ways.ids);
      change(w.a, () => remove(w, w.a, w.workshop));
      change(w.b, () => w.b.views.setOverlay(w.overview, w.boardNote, w.workshop));
      change(w.b, () => next(w));
      if (ways.first === 'deletion') w.room.pass(w.a);
      w.room.drain();
      expect(w.a.keys()).toEqual(w.b.keys());
      expect(w.b.keys().filter((key) => key.includes(w.workshop))).toEqual([]);
      return drawnBy(w, w.b);
    };

    it.each(WAYS)('leaves a note in the diagram that was moved out of the overlay again, when $said', (way) => {
      const out = (w: Annotated) => {
        w.b.views.setOverlay(w.overview, w.boardNote, undefined);
        // Something is left in the overlay, so there is something to settle.
        drawNote(w);
      };
      expect(twice(way, out)).toEqual([
        'Board',
        'For the board in diagram',
        'Of the diagram in diagram',
        'line from For the board in diagram',
      ]);
    });

    it.each(WAYS)('leaves a new note in the diagram that was made in the overlay and moved out of it, when $said', ({ first, ids }) => {
      const w = annotated(ids);
      change(w.a, () => remove(w, w.a, w.workshop));
      let note = '';
      change(w.b, () => void (note = drawNote(w)));
      change(w.b, () => {
        w.b.views.setOverlay(w.overview, note, undefined);
        // Something is left in the overlay, so there is something to settle.
        drawNote(w);
      });

      if (first === 'deletion') w.room.pass(w.a);
      w.room.drain();

      expect(w.a.keys()).toEqual(w.b.keys());
      expect(w.b.keys().filter((key) => key.includes(w.workshop))).toEqual([]);
      expect(w.b.views.getNode(w.overview, note)).toBeDefined();
      expect(drawnBy(w, w.b).filter((said) => said.endsWith('in diagram'))).toHaveLength(2);
    });

    it.each(WAYS)('makes a note part of the diagram whose earlier overlay the person deleted, when $said', (way) => {
      expect(twice(way, (w) => remove(w, w.b, w.board))).toEqual([
        '',
        'For the board in diagram',
        'Of the diagram in diagram',
        'line from For the board in diagram',
      ]);
    });
  });

  it.each(WAYS)('deletes a line that the other person drew over to a new note in it, and leaves nothing of the line, when $said', ({ first, ids }) => {
    const w = annotated(ids);
    const line = w.b.views.getLinks(w.overview).find((l) => l.sourceNodeIri === w.boardNote)!.linkIri;
    change(w.a, () => remove(w, w.a, w.workshop));
    change(w.b, () => w.b.views.reconnectConnector(w.overview, line, { sourceNodeIri: drawNote(w), targetNodeIri: w.b.views.getNode(w.overview, w.portal)!.nodeIri }));

    deliver(w, first === 'deletion' ? w.a : w.b);

    expect(w.a.keys()).toEqual(w.b.keys());
    expect(w.a.keys().filter((key) => key.includes(line) || key.includes(w.workshop))).toEqual([]);
    expect(drawnBy(w, w.a)).toEqual(['Board', 'For the board in Board', 'Of the diagram in diagram']);
  });

  it('names the diagram when it is deleted together with the overlay', () => {
    const w = annotated([5, 9]);
    change(w.a, () => {
      remove(w, w.a, w.workshop);
      w.a.views.deleteView(w.overview);
    });
    change(w.b, () => void drawNote(w));

    deliver(w, w.a);

    expect(w.a.keys()).toEqual(w.b.keys());
    expect(w.b.keys().filter((key) => key.includes(w.overview) || key.includes(w.workshop))).toEqual([]);
    expect(w.b.reports.flatMap((report) => report.collisions.map(sayCollision))).toEqual(['own deleted view "Overview", changed']);
  });

  it('tells nobody about an overlay that nobody else used', () => {
    const w = annotated([5, 9]);
    change(w.a, () => remove(w, w.a, w.workshop));
    change(w.b, () => w.b.views.updateNodeBounds(w.overview, w.boardNote, { x: 0, y: 500, ...NOTE }));

    deliver(w, w.a);

    expect(w.a.keys()).toEqual(w.b.keys());
    expect(drawnBy(w, w.a)).toEqual(WITHOUT_WORKSHOP);
    expect([...w.a.reports, ...w.b.reports]).toEqual([]);
  });

  it.each(WAYS)('keeps one of two names given at the same moment, and tells the person whose client settles it if their name was lost, when $said', ({ first, ids }) => {
    const w = annotated(ids);
    change(w.a, () => write(w.a, renameOverlayChange(w.a.store, w.workshop, 'Workshop of Ana')));
    change(w.b, () => write(w.b, renameOverlayChange(w.b.store, w.workshop, 'Workshop of Ben')));

    deliver(w, first === 'deletion' ? w.a : w.b);

    expect(w.a.keys()).toEqual(w.b.keys());
    // Of two names, the binding keeps the one that sorts last, whichever client it is from.
    expect(overlaysOf(w.a.store).map(({ name }) => name)).toEqual(['Board', 'Workshop of Ben']);
    const told = (c: RelayClient) => c.reports.flatMap((report) => report.collisions.map(sayCollision));
    expect([told(w.a), told(w.b)]).toEqual([first === 'edit' ? ['own overwritten overlay "Workshop of Ben", renamed, kept renamed'] : [], []]);
  });
});

describe('two edits of the same thing made at the same moment', () => {
  /** The four ways in which a change by A and a change by B can reach the server and be merged by Yjs. */
  const ORDERS = [
    { first: 'A', ids: [5, 9], said: 'the server takes the first person’s change first and the second person’s client has the greater id' },
    { first: 'A', ids: [9, 5], said: 'the server takes the first person’s change first and the first person’s client has the greater id' },
    { first: 'B', ids: [5, 9], said: 'the server takes the second person’s change first and the second person’s client has the greater id' },
    { first: 'B', ids: [9, 5], said: 'the server takes the second person’s change first and the first person’s client has the greater id' },
  ] as const;

  /**
   * Makes the two changes, passes them on, and returns what a test compares.
   *
   * - `winner` is the client with the greater id, whose entry Yjs keeps, and `loser` is the other client.
   * - `settler` is the client whose change the server took second, and `other` is the other client.
   */
  function collide(
    way: (typeof ORDERS)[number],
    changeA: (w: World) => void,
    changeB: (w: World) => void,
    onDetails: readonly ElementName[] = [],
  ) {
    const w = world(way.ids[0], way.ids[1], onDetails);
    change(w.a, () => changeA(w));
    change(w.b, () => changeB(w));
    deliver(w, way.first === 'A' ? w.a : w.b);
    expect(w.b.keys()).toEqual(w.a.keys());
    expect(missingReferences(w.a.store)).toEqual([]);
    expect([w.a.binding.changesInFlight, w.b.binding.changesInFlight]).toEqual([0, 0]);
    const [winner, loser] = w.a.id > w.b.id ? [w.a, w.b] : [w.b, w.a];
    const [settler, other] = way.first === 'A' ? [w.b, w.a] : [w.a, w.b];
    return { w, winner, loser, settler, other };
  }

  /** Returns the bounds that a client's model has for Billing's box on Overview, as `x,y,width,height`. */
  const boxOf = (w: World, c: RelayClient) => Object.values(c.views.getNode(w.overview, w.billing)?.bounds ?? {}).join(',');

  describe.each(ORDERS)('when $said', (way) => {
    it('keeps one of two moves of a box, and tells the person whose move was lost if their client settles', () => {
      const { w, winner, loser, settler, other } = collide(
        way,
        (w) => w.a.views.updateNodeBounds(w.overview, w.billing, { x: 100, y: 300, ...SIZE }),
        (w) => w.b.views.updateNodeBounds(w.overview, w.billing, { x: 300, y: 100, ...SIZE }),
      );

      expect(boxOf(w, w.a)).toBe(winner === w.a ? '100,300,120,55' : '300,100,120,55');
      expect(reportsOf(other)).toEqual([]);
      expect(reportsOf(settler)).toEqual(settler === loser ? [['own overwritten box "Billing" on "Overview", moved, kept moved']] : []);
      // Neither client writes anything to settle two moves.
      expect([w.a.sent, w.b.sent]).toEqual([1, 1]);
    });

    it('says which of a move and a resize was kept', () => {
      const { w, winner, loser, settler } = collide(
        way,
        (w) => w.a.views.updateNodeBounds(w.overview, w.billing, { x: 100, y: 300, ...SIZE }),
        (w) => w.b.views.updateNodeBounds(w.overview, w.billing, { x: 100, y: 100, width: 200, height: 80 }),
      );

      expect(boxOf(w, w.a)).toBe(winner === w.a ? '100,300,120,55' : '100,100,200,80');
      const lost = loser === w.a ? 'moved, kept resized' : 'resized, kept moved';
      expect(reportsOf(settler)).toEqual(settler === loser ? [[`own overwritten box "Billing" on "Overview", ${lost}`]] : []);
    });

    it('keeps one of two names, and tells the person whose name was lost if their client settles', () => {
      const { w, settler, other } = collide(
        way,
        (w) => w.a.elements.updateProperty(w.billing, IRI.prefLabel, named('Accounts')),
        (w) => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')),
      );

      // Of two values of a property that takes one value, every client keeps the one that sorts last, whoever wrote it.
      expect(nameOf(w.a, w.billing)).toBe('Invoicing');
      expect(reportsOf(other)).toEqual([]);
      expect(reportsOf(settler)).toEqual(settler === w.a ? [['own overwritten concept "Invoicing", renamed, kept renamed']] : []);
    });

    it('keeps both a new name and a move of one element, and tells nobody', () => {
      const { w } = collide(
        way,
        (w) => w.a.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')),
        (w) => w.b.views.updateNodeBounds(w.overview, w.billing, { x: 300, y: 100, ...SIZE }),
      );

      expect(nameOf(w.a, w.billing)).toBe('Invoicing');
      expect(boxOf(w, w.a)).toBe('300,100,120,55');
      expect([reportsOf(w.a), reportsOf(w.b)]).toEqual([[], []]);
    });

    it('keeps one of two bends of a line', () => {
      const bend = (c: RelayClient, w: World, y: number) =>
        c.views.updateLinkWaypoints(w.overview, w.flow, [STRAIGHT[0]!, { x: 300, y }, STRAIGHT[1]!]);
      const { w, winner, loser, settler } = collide(
        way,
        (w) => bend(w.a, w, 50),
        (w) => bend(w.b, w, 250),
      );

      expect(lineOn(w, w.a, w.overview)).toBe(`Billing to Portal by 220,127 300,${winner === w.a ? 50 : 250} 400,127`);
      const report = 'own overwritten relationship "" from "Billing" to "Portal", changed, kept changed';
      expect(reportsOf(settler)).toEqual(settler === loser ? [[report]] : []);
    });
  });

  describe('a relationship that two people reconnect', () => {
    /** Moves the flow's target to an element on one client, as the canvas does it: with the line laid out again. */
    const reconnect = (c: RelayClient, w: World, target: string, bend: { x: number; y: number }, end: number) => {
      c.relationships.reconnectRelationship(w.flow, w.billing, target);
      c.views.refreshLinksOf(w.flow);
      c.views.updateLinkWaypoints(w.overview, w.flow, [STRAIGHT[0]!, bend, { x: end, y: 127 }]);
    };

    it.each(ORDERS)(
      'ends at the element that one of them chose, drawn along that person’s route, when $said',
      (way) => {
        const { w, winner, loser, settler } = collide(
          way,
          (w) => reconnect(w.a, w, w.crm, { x: 500, y: 50 }, 700),
          (w) => reconnect(w.b, w, w.ledger, { x: 600, y: 300 }, 1000),
        );

        const [end, route] = winner === w.a ? ['CRM', '220,127 500,50 700,127'] : ['Ledger', '220,127 600,300 1000,127'];
        expect(endsOf(w, w.a)).toBe(`Billing to ${end}`);
        expect(lineOn(w, w.a, w.overview)).toBe(`Billing to ${end} by ${route}`);
        const report = `own overwritten relationship "" from "Billing" to "${end}", changed, kept changed`;
        expect(reportsOf(settler)).toEqual(settler === loser ? [[report]] : []);
      },
    );
  });

  describe('a relationship that one person reconnects while another changes its type', () => {
    it.each(ORDERS)(
      'is as one of them left it, with the line’s old route if the reconnection was lost, when $said',
      (way) => {
        const { w, winner, loser, settler } = collide(
          way,
          (w) => {
            w.a.relationships.reconnectRelationship(w.flow, w.billing, w.crm);
            w.a.views.refreshLinksOf(w.flow);
            w.a.views.updateLinkWaypoints(w.overview, w.flow, [STRAIGHT[0]!, { x: 500, y: 50 }, { x: 700, y: 127 }]);
          },
          (w) => w.b.relationships.retypeRelationship(w.flow, SERVING),
        );

        const flow = w.a.relationships.getRelationship(w.flow);
        if (winner === w.a) {
          expect([flow?.classIri, endsOf(w, w.a)]).toEqual([FLOW, 'Billing to CRM']);
          expect(lineOn(w, w.a, w.overview)).toBe('Billing to CRM by 220,127 500,50 700,127');
        } else {
          // The route was written with the reconnection, so it goes back with it.
          expect([flow?.classIri, endsOf(w, w.a)]).toEqual([SERVING, 'Billing to Portal']);
          expect(lineOn(w, w.a, w.overview)).toBe('Billing to Portal by 220,127 400,127');
        }
        const end = winner === w.a ? 'CRM' : 'Portal';
        const report = `own overwritten relationship "" from "Billing" to "${end}", changed, kept changed`;
        expect(reportsOf(settler)).toEqual(settler === loser ? [[report]] : []);
      },
    );
  });

  describe('a relationship that one person draws on another diagram while another person reconnects it', () => {
    const reconnectToCrm = (w: World) => {
      w.a.relationships.reconnectRelationship(w.flow, w.billing, w.crm);
      w.a.views.refreshLinksOf(w.flow);
      w.a.views.updateLinkWaypoints(w.overview, w.flow, [STRAIGHT[0]!, { x: 500, y: 50 }, { x: 700, y: 127 }]);
    };
    const drawOnDetails = (w: World) => w.b.views.addRelationshipToView(w.details, w.flow);

    it.each(ORDERS)(
      'is drawn between its ends on both diagrams, when $said',
      (way) => {
        const { w, winner, loser, settler } = collide(way, reconnectToCrm, drawOnDetails, ['billing', 'portal', 'crm']);

        // The client that draws writes the relationship's connection again as it was, with the new line's ends. So Yjs
        // keeps either the reconnection or the old ends, and the line on Details is drawn between whichever it kept.
        const end = winner === w.a ? 'CRM' : 'Portal';
        expect(endsOf(w, w.a)).toBe(`Billing to ${end}`);
        expect(lineOn(w, w.a, w.details)).toBe(`Billing to ${end}`);
        expect(lineOn(w, w.a, w.overview)).toBe(winner === w.a ? 'Billing to CRM by 220,127 500,50 700,127' : 'Billing to Portal by 220,127 400,127');
        // Only the person who reconnected can have lost something.
        const report = 'own overwritten relationship "" from "Billing" to "Portal", changed, kept changed';
        expect(reportsOf(settler)).toEqual(settler === w.a && loser === w.a ? [[report]] : []);
      },
    );

    it.each(ORDERS)(
      'loses the new line if its diagram does not show the element that it now ends at, when $said',
      (way) => {
        const { w, winner, loser, settler } = collide(way, reconnectToCrm, drawOnDetails, ['billing', 'portal']);

        if (winner === w.a) {
          expect(endsOf(w, w.a)).toBe('Billing to CRM');
          expect(lineOn(w, w.a, w.details)).toBe('no line');
        } else {
          expect(endsOf(w, w.a)).toBe('Billing to Portal');
          expect(lineOn(w, w.a, w.details)).toBe('Billing to Portal');
        }
        const lostLine = 'own overwritten relationship "" from "Billing" to "CRM", connected, kept changed';
        const lostEnds = 'own overwritten relationship "" from "Billing" to "Portal", changed, kept changed';
        const expected = settler !== loser ? [] : settler === w.b ? [[lostLine]] : [[lostEnds]];
        expect(reportsOf(settler)).toEqual(expected);
      },
    );
  });

  it('removes what is left of a line that one person takes off a diagram while another changes the type of its relationship, and tells nobody', () => {
    for (const way of ORDERS) {
      const { w } = collide(
        way,
        (w) => w.a.views.removeRelationshipFromView(w.overview, w.flow),
        (w) => w.b.relationships.retypeRelationship(w.flow, SERVING),
      );

      expect(lineOn(w, w.a, w.overview), way.said).toBe('no line');
      expect(w.a.relationships.getRelationship(w.flow)?.classIri, way.said).toBe(SERVING);
      // The client that changes the type writes the line's ends again as they were. Nobody changed the line.
      const lost = [...w.a.reports, ...w.b.reports].flatMap((report) => report.collisions).filter((c) => c.lost === 'own');
      expect(lost, way.said).toEqual([]);
    }
  });
});

// la-gram writes the date of an edit on the diagram or the element that the edit changed. Two people who change different
// things of one diagram therefore write two dates on it, of which the room keeps the later one. No change is lost with
// the other date.
describe('two edits with a date each, made at the same moment', () => {
  const NOTE = 'http://www.w3.org/2004/02/skos/core#note';
  const EARLIER = '2026-01-01T12:00:00Z';
  const LATER = '2026-01-01T12:00:05Z';

  /** Has a client date its edits as la-gram does, each with the time `at`. */
  function dateEdits(c: RelayClient, person: string, at: string): void {
    const provenance = new EditProvenance(c.store, {
      software: { iri: 'https://example.org/program', name: 'Program' },
      modelIri: () => MODEL,
      namespace: () => 'https://example.org/m/',
      editor: () => ({ name: person }),
      now: () => new Date(at),
    });
    c.store.setStamper((diff) => provenance.stamp(diff));
  }

  /** Returns the dates that a client's model has for the last edit of a diagram or an element. */
  const datesOf = (c: RelayClient, iri: string) =>
    [IRI.dctermsModified, PROVENANCE_TERMS.generatedAtTime].flatMap((date) => c.store.getQuads(nn(iri), nn(date)).map((q) => q.object.value));

  describe.each([
    { first: 'A', earlier: 'A' },
    { first: 'A', earlier: 'B' },
    { first: 'B', earlier: 'A' },
    { first: 'B', earlier: 'B' },
  ] as const)('when the server takes the edit of $first first and the edit of $earlier has the earlier date', ({ first, earlier }) => {
    /** Makes the two edits, passes them on, and returns the world in which both clients have the same model. */
    function collide(editOfA: (w: World) => void, editOfB: (w: World) => void): World {
      const w = world(5, 9);
      dateEdits(w.a, 'Ana', earlier === 'A' ? EARLIER : LATER);
      dateEdits(w.b, 'Ben', earlier === 'B' ? EARLIER : LATER);
      change(w.a, () => editOfA(w));
      change(w.b, () => editOfB(w));
      deliver(w, first === 'A' ? w.a : w.b);
      expect(w.b.keys()).toEqual(w.a.keys());
      return w;
    }

    it('keeps the moves of two boxes of one diagram, with the later date, and tells nobody', () => {
      const w = collide(
        (w) => w.a.views.updateNodeBounds(w.overview, w.billing, { x: 100, y: 300, ...SIZE }),
        (w) => w.b.views.updateNodeBounds(w.overview, w.portal, { x: 400, y: 500, ...SIZE }),
      );

      expect([w.billing, w.portal].map((iri) => w.a.views.getNode(w.overview, iri)?.bounds.y)).toEqual([300, 500]);
      expect(datesOf(w.a, w.overview)).toEqual([LATER, LATER]);
      expect([reportsOf(w.a), reportsOf(w.b)]).toEqual([[], []]);
    });

    it('keeps a new name and a note of one element, with the later date, and tells nobody', () => {
      const w = collide(
        (w) => w.a.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')),
        (w) => w.b.elements.updateProperty(w.billing, NOTE, named('Ask for the costs')),
      );

      expect(nameOf(w.a, w.billing)).toBe('Invoicing');
      expect(w.a.store.getQuads(nn(w.billing), nn(NOTE)).map((q) => q.object.value)).toEqual(['Ask for the costs']);
      expect(datesOf(w.a, w.billing)).toEqual([LATER, LATER]);
      expect([reportsOf(w.a), reportsOf(w.b)]).toEqual([[], []]);
    });

    it('keeps one of two names whatever their dates, and tells nobody whose name is kept that it was lost', () => {
      const w = collide(
        (w) => w.a.elements.updateProperty(w.billing, IRI.prefLabel, named('Accounts')),
        (w) => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')),
      );

      // Of two names every client keeps the one that sorts last, which is B's here. A is told only if A's client
      // settles, and it does when the server takes the edit of B first.
      expect(nameOf(w.a, w.billing)).toBe('Invoicing');
      expect(reportsOf(w.b)).toEqual([]);
      expect(reportsOf(w.a)).toEqual(first === 'B' ? [['own overwritten concept "Invoicing", renamed, kept renamed']] : []);
    });
  });
});

describe('a binding that settles', () => {
  it('keeps a change in flight until the server holds it', () => {
    const w = world(5, 9);

    change(w.b, () => w.b.views.updateNodeBounds(w.overview, w.billing, { x: 300, y: 100, ...SIZE }));
    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));
    expect(w.b.binding.changesInFlight).toBe(2);
    w.room.pass(w.b);
    expect(w.b.binding.changesInFlight).toBe(1);
    w.room.pass(w.b);
    expect(w.b.binding.changesInFlight).toBe(0);
  });

  it('does not settle a change of another client that was made after the server took its own', () => {
    const w = world(5, 9);

    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));
    w.room.drain();
    change(w.a, () => w.a.elements.deleteElement(w.billing));
    w.room.drain();

    expect([reportsOf(w.a), reportsOf(w.b)]).toEqual([[], []]);
    expect([w.a.sent, w.b.sent]).toEqual([1, 1]);
    expect(w.b.keys()).toEqual(w.a.keys());
  });

  it('keeps what it knows of its changes in flight for a client id that the acknowledgement does not name', () => {
    const w = world(5, 9);
    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));

    w.b.binding.acknowledge(new Map([[w.a.id, 1_000]]));

    expect(w.b.binding.changesInFlight).toBe(1);
  });

  it('forgets its changes in flight when it stops', () => {
    const w = world(5, 9);
    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));

    w.b.binding.stop();

    expect(w.b.binding.changesInFlight).toBe(0);
  });

  it('writes the settlement without a stamp, because it is nobody’s edit', () => {
    const w = world(5, 9);
    const stamped: RdfDiff[] = [];
    w.b.store.setStamper((diff) => stamped.push(diff));

    change(w.a, () => w.a.elements.deleteElement(w.billing));
    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));
    expect(stamped).toHaveLength(1);
    deliver(w, w.a);

    // The client of the person who renamed has removed the new name, and that removal is no edit of theirs.
    expect(w.b.sent).toBe(2);
    expect(stamped).toHaveLength(1);
  });

  it('tells its window of another client’s change and of the settlement as one change', () => {
    const w = world(5, 9);
    change(w.a, () => w.a.elements.deleteElement(w.billing));
    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));
    const told = w.b.remote.length;
    w.room.pass(w.a);

    expect(w.b.remote).toHaveLength(told + 1);
    const { change: seen, by } = w.b.remote[told]!;
    expect(by).toEqual([w.a.id]);
    // The new name is among what the window has to take away, though the other client never removed it.
    const newName = seen.removed.filter((q) => q.subject.value === w.billing && q.object.value === 'Invoicing');
    expect(newName).toHaveLength(1);
    expect(seen.added).toEqual([]);
    expect(w.b.keys().filter((line) => line.includes(w.billing))).toEqual([]);
  });

  it('settles everything that happened while it was cut off, and reports it once', () => {
    const w = world(5, 9);
    w.room.cut(w.b);
    change(w.b, () => w.b.elements.updateProperty(w.billing, IRI.prefLabel, named('Invoicing')));
    change(w.b, () => w.b.views.updateNodeBounds(w.overview, w.portal, { x: 400, y: 300, ...SIZE }));
    change(w.b, () => w.b.views.updateNodeBounds(w.overview, w.crm, { x: 700, y: 300, ...SIZE }));
    change(w.a, () => w.a.elements.deleteElement(w.billing));
    change(w.a, () => w.a.views.removeElementFromView(w.overview, w.portal));
    w.room.drain();
    expect(w.b.binding.changesInFlight).toBe(3);

    w.room.mend(w.b);
    w.room.drain();

    expect(w.b.keys()).toEqual(w.a.keys());
    expect(missingReferences(w.a.store)).toEqual([]);
    expect(reportsOf(w.b)).toEqual([['own deleted concept "Invoicing", renamed', 'own deleted box "Portal" on "Overview", moved']]);
    expect(w.b.reports[0]!.by).toEqual([w.a.id]);
    expect(reportsOf(w.a)).toEqual([]);
    // The move of CRM met nothing, so it is kept.
    expect(w.a.views.getNode(w.overview, w.crm)?.bounds.y).toBe(300);
    expect(w.b.binding.changesInFlight).toBe(0);
  });
});

describe('a binding that does not settle', () => {
  it('keeps nothing in flight, and leaves the merge of two changes as Yjs made it', () => {
    const room = new Relay();
    rooms.push(room);
    const a = room.client(5, { settle: false });
    const b = room.client(9, { settle: false });
    const billing = a.elements.createElement(COMPONENT, MODEL, { label: 'Billing' }).value;
    room.open(a);
    room.join(b);

    change(a, () => a.elements.deleteElement(billing));
    change(b, () => b.elements.updateProperty(billing, IRI.prefLabel, named('Invoicing')));
    expect(b.binding.changesInFlight).toBe(0);
    room.pass(a);
    room.pass(b);
    room.drain();

    // The deleted element keeps its new name and nothing else.
    expect(a.keys()).toEqual([`<${billing}> <${IRI.prefLabel}> "Invoicing"@en`]);
    expect(b.keys()).toEqual(a.keys());
    expect([a.reports, b.reports]).toEqual([[], []]);
  });
});
