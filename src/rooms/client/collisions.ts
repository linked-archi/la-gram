/**
 * Settles what this client and another client of a room changed at the same moment (key design decision 159).
 *
 * Yjs merges two such changes, and its merge can hold what neither person made: the new name of an element that the
 * other person deleted, a line that ends at a box which is gone, or a line that is not drawn between the elements that
 * its relationship connects. One of the two clients puts that right. It is the client that receives the other's
 * change while the server has not acknowledged its own, because only that client knows both changes for what they
 * are. The binding calls a change that the server is not known to hold a change *in flight*, and asks this module
 * each time another client's change arrives while it has one.
 *
 * The rules:
 *
 * - **A deletion stands.** What the other side did to the deleted thing at that moment goes with it. The kernel's own
 *   deletion says what belongs to the thing. It is asked on a read view of the store in which the triples that both
 *   sides removed are in the model again, so that the thing is whole, with everything that both sides added to it.
 *   For a concept and a relationship it is asked about the store as it is too, because the whole model can give a
 *   relationship two classes. For a relationship, the store is asked without the other relationships that were
 *   deleted, so that none of them keeps a plain triple for another. Whatever of its answers the store still holds is
 *   removed.
 *   When an overlay is deleted, what the other side made in it goes with it. A note that was somewhere else before and
 *   that the other side moved into the overlay goes back to where it was, because the deletion was never about it.
 * - **Of two values, the one that was kept stands.** Yjs keeps one client's value of a unit, and the binding keeps one
 *   value of a property that takes a single value. Nothing more is written. If the value of this client was lost,
 *   its person is told.
 * - **A relationship's lines are drawn between its ends.** When both sides wrote a relationship's connection, the
 *   kernel attaches each of its lines to the elements that the relationship connects now.
 * - **A route goes with the reconnection that wrote it.** When a change of a relationship's ends is lost, the routes
 *   that were written with it go back to what they were before.
 *
 * Only a view, an overlay, a concept of the model, a relationship, a box and a line are settled as deleted things. A
 * resource that only belongs to one of them, such as a style, goes with its owner. So two people who change two parts
 * of one style at the same moment both keep their part.
 */

import { DataFactory, Store as N3Store } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { quadKey, type ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { unitKey, unitOfKey } from '@linked.archi/kernel/rdf-engine/model-units.js';
import { collectElementQuads, collectRelationshipQuads } from '@linked.archi/kernel/model-manager/cascade.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { modelNameOf } from '@linked.archi/kernel/model-manager/model-queries.js';
import { deleteOverlayChange, isOverlay } from '@linked.archi/kernel/model-manager/overlays.js';
import { BOUNDS_PREDICATES, IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { groupLines } from '../protocol.js';

const nn = (iri: string) => DataFactory.namedNode(iri) as unknown as NamedNode;
/** The graph that holds the model. */
const MODEL = DataFactory.defaultGraph() as unknown as NamedNode;
const BOUNDS: ReadonlySet<string> = new Set(BOUNDS_PREDICATES);

/** A change of this client that the server is not known to hold. */
export interface ChangeInFlight {
  /** The id that the document had for this client when the change was made. Yjs can give a document another id. */
  client: number;
  /** The client's clock in the document after the change. The server holds the change once it has this clock. */
  clock: number;
  /** The triples that the change added to the model and removed from it. */
  added: readonly Quad[];
  removed: readonly Quad[];
  /**
   * The lines that the change wrote into the document: each key that it set in `triples`, and every line of each
   * entry of `groups` that it set. A line of such an entry is listed whether or not the change gave it another value.
   */
  lines: ReadonlySet<string>;
  /** The entries of `groups` that the change set or deleted, by their key. */
  entries: ReadonlyMap<string, WrittenEntry>;
}

/** What a change did to one entry of `groups`. */
export interface WrittenEntry {
  /** The entry's value after the change. `undefined` if the change deleted the entry. */
  value: string | undefined;
  /** The entry's value before the change. `undefined` if the entry did not exist. */
  before: string | undefined;
}

/** A change that another client made, as this client's store took it. */
export interface RemoteChange {
  added: readonly Quad[];
  removed: readonly Quad[];
  /** The lines that each entry of `groups` held here before the change, by the key of every entry that it touched. */
  entries: ReadonlyMap<string, readonly string[]>;
}

/** What a thing of a collision is. A box and a line are on one diagram, and show an element or a relationship. */
export type CollisionSubjectKind = 'view' | 'overlay' | 'concept' | 'relationship' | 'box' | 'line';

/** The thing that two changes collided on. */
export interface CollisionSubject {
  iri: string;
  is: CollisionSubjectKind;
  /**
   * Its name, or an empty string if it has none. A box has the name of the element that it shows, and a line the name
   * of its relationship.
   */
  label: string;
  /** For a relationship and a line, the names of the relationship's source and target. */
  ends?: [string, string];
  /** For a box and a line, the name of the view that it is on, or was on. */
  view?: string;
  /** For a view, whether it is a diagram, a catalog or a matrix. */
  viewKind?: 'Diagram' | 'Catalog' | 'Matrix';
}

/**
 * What a change did to a thing.
 *
 * - `placed`: put the thing on a diagram.
 * - `connected`: made a relationship that starts or ends at the thing, or drew a line to it.
 * - `changed`: anything else, and several of these at once.
 */
export type CollisionAct = 'renamed' | 'moved' | 'resized' | 'placed' | 'connected' | 'changed';

/** Two changes made at the same moment, of which one was lost. */
export interface Collision {
  /** Whose change was lost: this client's own, or the other client's. */
  lost: 'own' | 'other';
  /**
   * - `deleted`: one side deleted the thing, or took it off a diagram, while the other side changed it.
   * - `overwritten`: both sides changed the same part of the thing, and one side's value was kept.
   */
  kind: 'deleted' | 'overwritten';
  what: CollisionSubject;
  /** What the lost change had done to the thing. `changed` for a change of the other client. */
  did: CollisionAct;
  /** For `overwritten`, what the change that was kept did to the thing. */
  kept?: CollisionAct;
  /**
   * For an overlay that the other side deleted, whether something that the lost change had moved into the overlay is
   * back where it was.
   */
  movedBack?: boolean;
}

/** What {@link settle} found, and what {@link carryOut} has to write. */
export interface Settlement {
  /** The triples that are left of deleted things. */
  remove: Quad[];
  /** The triples that put things back in the overlay that they were in, before they were moved into a deleted one. */
  putBack: Quad[];
  /** The routes that go back to what they were, by the key of their entry of `groups`, each with the lines to hold. */
  routes: Map<string, readonly string[]>;
  /** The relationships whose lines have to be attached to their ends again. */
  refresh: string[];
  collisions: Collision[];
}

function refuse(): never {
  throw new Error('This view of the model is read only.');
}

/**
 * Returns a read view of `store` in which the triples of `back` are in the model again. None of `back` may be in
 * the store. The view answers a question about another graph as the store does. The store's own triples come first in
 * each answer, so a reader that takes the first value of a property takes the value that the model has now.
 */
function withBack(store: RdfStore, back: readonly Quad[]): RdfStore {
  if (back.length === 0) return store;
  // The store keeps its copy of the model in a store of the same kind, so the triples are held here as they are there.
  const again = new N3Store();
  again.addQuads(back as never);
  return {
    getQuads: (subject, predicate, object, graph) => {
      const held = store.getQuads(subject, predicate, object, graph);
      // The interface types a graph as a named node, and the model's graph is passed as one.
      if (graph && (graph as { termType: string }).termType !== 'DefaultGraph') return held;
      const put = again.getQuads(subject ?? null, predicate ?? null, (object ?? null) as never, MODEL as never) as unknown as Quad[];
      return put.length === 0 ? held : [...held, ...put];
    },
    addQuads: refuse,
    removeQuads: refuse,
    query: refuse,
    update: refuse,
  };
}

/**
 * Returns a read view of `store` in which the model says nothing about the subjects in `gone`. The view answers a
 * question about another graph as the store does.
 */
function withoutSubjects(store: RdfStore, gone: ReadonlySet<string>): RdfStore {
  if (gone.size === 0) return store;
  return {
    getQuads: (subject, predicate, object, graph) =>
      store.getQuads(subject, predicate, object, graph).filter((q) => q.graph.termType !== 'DefaultGraph' || !gone.has(q.subject.value)),
    addQuads: refuse,
    removeQuads: refuse,
    query: refuse,
    update: refuse,
  };
}

/** Returns a read view of `store` in which the model does not have the triples of `gone`. */
function withoutQuads(store: RdfStore, gone: readonly Quad[]): RdfStore {
  if (gone.length === 0) return store;
  const keys = new Set(gone.map(quadKey));
  return {
    getQuads: (subject, predicate, object, graph) =>
      store.getQuads(subject, predicate, object, graph).filter((q) => q.graph.termType !== 'DefaultGraph' || !keys.has(quadKey(q))),
    addQuads: refuse,
    removeQuads: refuse,
    query: refuse,
    update: refuse,
  };
}

/** Returns the store's reading and writing alone, so that a manager made over it keeps nothing of what it read. */
function plain(store: RdfStore): RdfStore {
  return {
    getQuads: (subject, predicate, object, graph) => store.getQuads(subject, predicate, object, graph),
    addQuads: (quads) => store.addQuads(quads),
    removeQuads: (quads) => store.removeQuads(quads),
    query: refuse,
    update: refuse,
  };
}

/** Returns the IRI that an N-Triples term names, or `undefined` for a blank node or a triple term. */
const iriOf = (term: string) => (term.startsWith('<') && !term.startsWith('<<') ? term.slice(1, -1) : undefined);

/** Returns the IRI of the subject of a unit, from the unit's key. */
function subjectOfUnit(key: string): string | undefined {
  const subject = unitOfKey(key)?.subject;
  return subject ? iriOf(subject) : undefined;
}

/** Returns the IRIs that some triples are about and refer to, and the IRIs of the subjects of some units. */
function touchedBy(quads: readonly Quad[], unitKeys: Iterable<string>): Set<string> {
  const touched = new Set<string>();
  for (const q of quads) {
    if (q.subject.termType === 'NamedNode') touched.add(q.subject.value);
    if (q.object.termType === 'NamedNode') touched.add(q.object.value);
  }
  for (const key of unitKeys) {
    const iri = subjectOfUnit(key);
    if (iri) touched.add(iri);
  }
  return touched;
}

/** Returns the IRIs that some triples are about. */
function subjectsOf(quads: readonly Quad[]): Set<string> {
  const subjects = new Set<string>();
  for (const q of quads) if (q.subject.termType === 'NamedNode') subjects.add(q.subject.value);
  return subjects;
}

/** The kinds of thing, in the order in which they are settled: a thing comes before what can belong to it. */
const KINDS: readonly CollisionSubjectKind[] = ['view', 'overlay', 'concept', 'relationship', 'box', 'line'];

/**
 * Reads what the things of a model are and what they are called.
 *
 * @param model The model to read. For a deleted thing, this is a view of the store in which the thing is whole.
 * @param nameOf Returns the name of a thing, or an empty string.
 */
function reader(model: RdfStore, nameOf: (iri: string | undefined) => string) {
  const about = (iri: string) => model.getQuads(nn(iri), null, null, MODEL);
  const objectOf = (iri: string, predicate: string) => about(iri).find((q) => q.predicate.value === predicate)?.object.value;

  /** Returns what a thing is, or `undefined` for a resource that only belongs to a thing, such as a style. */
  const kindOf = (iri: string): CollisionSubjectKind | undefined => {
    const said = about(iri);
    const says = (predicate: string) => said.some((q) => q.predicate.value === predicate);
    const isA = (type: string) => said.some((q) => q.predicate.value === IRI.rdfType && q.object.value === type);
    if (says(IRI.visView)) return isA(IRI.Link) ? 'line' : 'box';
    if (isA(IRI.View)) return 'view';
    if (isA(IRI.Overlay)) return 'overlay';
    if (says(IRI.source) || says(IRI.target) || says(IRI.reifies)) return 'relationship';
    if (says(IRI.inModel)) return 'concept';
    return undefined;
  };

  /** Describes a thing for a message. A box and a line are described by what they show. */
  const describe = (iri: string, kind: CollisionSubjectKind): CollisionSubject => {
    if (kind === 'view') {
      const types = about(iri)
        .filter((q) => q.predicate.value === IRI.rdfType)
        .map((q) => q.object.value);
      const viewKind = types.includes(IRI.Catalog) ? 'Catalog' : types.includes(IRI.Matrix) ? 'Matrix' : 'Diagram';
      return { iri, is: kind, label: nameOf(iri), viewKind };
    }
    if (kind === 'concept' || kind === 'overlay') return { iri, is: kind, label: nameOf(iri) };
    const relationship = kind === 'line' ? objectOf(iri, IRI.archRelationship) : kind === 'relationship' ? iri : undefined;
    const ends: Pick<CollisionSubject, 'ends'> = relationship
      ? { ends: [nameOf(objectOf(relationship, IRI.source)), nameOf(objectOf(relationship, IRI.target))] }
      : {};
    if (kind === 'relationship') return { iri, is: kind, label: nameOf(iri), ...ends };
    const shown = kind === 'line' ? relationship : (objectOf(iri, IRI.archElement) ?? objectOf(iri, IRI.referencesView));
    // A figure, such as a note or a group, shows nothing and has its own text.
    return { iri, is: kind, label: nameOf(shown) || nameOf(iri), ...ends, view: nameOf(objectOf(iri, IRI.visView)) };
  };

  /**
   * Describes the thing that a person knows a unit by: the unit's subject, or the relationship of a line, because a
   * line's route and ends are its relationship's to the person who changed them. Returns `undefined` for the unit of a
   * resource that is no thing of its own.
   */
  const describeUnit = (iri: string): CollisionSubject | undefined => {
    const kind = kindOf(iri);
    if (!kind) return undefined;
    const relationship = kind === 'line' ? objectOf(iri, IRI.archRelationship) : undefined;
    return relationship ? describe(relationship, 'relationship') : describe(iri, kind);
  };

  return { about, objectOf, kindOf, describe, describeUnit };
}

/** Returns the width and the height that the lines of a box's bounds give, as one text. */
function sizeIn(lines: readonly string[]): string {
  return lines
    .filter((line) => line.includes(`<${IRI.boundsW}>`) || line.includes(`<${IRI.boundsH}>`))
    .sort()
    .join('\n');
}

/** Returns what a change did to a box, from the lines of the box's bounds before the change and after it. */
function boundsAct(before: readonly string[] | undefined, after: readonly string[]): CollisionAct {
  if (!before || before.length === 0) return 'placed';
  return sizeIn(after) === sizeIn(before) ? 'moved' : 'resized';
}

/** One side of a collision. */
interface Side {
  /** The keys of the triples that the side removed. */
  removed: ReadonlySet<string>;
  /** The lines that the side wrote, which the other side's deletion therefore could not know. */
  wrote: ReadonlySet<string>;
}

/**
 * Compares the changes of this client that are in flight with a change of another client that the store has just
 * taken, and returns what has to be written to settle them. It writes nothing itself.
 *
 * @param entryNow Returns the value that an entry of `groups` has in the document now.
 */
export function settle(
  store: RdfStore,
  inFlight: readonly ChangeInFlight[],
  remote: RemoteChange,
  entryNow: (key: string) => string | undefined,
): Settlement {
  const settlement: Settlement = { remove: [], putBack: [], routes: new Map(), refresh: [], collisions: [] };

  // What this client wrote in flight. Of several changes to one entry, the first says what the entry held before, and
  // the last what this client gave it.
  const ownLines = new Set<string>();
  const ownEntries = new Map<string, WrittenEntry & { change: ChangeInFlight }>();
  for (const change of inFlight) {
    for (const line of change.lines) ownLines.add(line);
    for (const [key, entry] of change.entries) {
      const first = ownEntries.get(key);
      ownEntries.set(key, { value: entry.value, before: first ? first.before : entry.before, change });
    }
  }
  const ownAdded = inFlight.flatMap((change) => change.added);
  const ownRemoved = inFlight.flatMap((change) => change.removed);
  // The binding writes some entries again as they are, with another entry. Such an entry outlives the other client's
  // deletion as a changed one does, so its lines are removed in the same way. But its person changed nothing there.
  const copied = new Set<string>();
  for (const entry of ownEntries.values()) {
    if (entry.value !== undefined && entry.value === entry.before) for (const line of groupLines(entry.value)) copied.add(line);
  }
  /** Returns whether a triple is one that this client's person added or gave another value, in flight. */
  const changedByOwn = (q: Quad) => ownLines.has(quadKey(q)) && !copied.has(quadKey(q));

  // The things that one side removed triples about and the other side touched, and the entries that both wrote. Two
  // changes that have neither did not meet, which is the usual case, and nothing more is read for them.
  const touchedByOwn = touchedBy(ownAdded, ownEntries.keys());
  const touchedByOther = touchedBy(remote.added, remote.entries.keys());
  const removedByOther = [...subjectsOf(remote.removed)].filter((iri) => touchedByOwn.has(iri));
  const removedByOwn = [...subjectsOf(ownRemoved)].filter((iri) => touchedByOther.has(iri));
  const shared = [...remote.entries.keys()].filter((key) => ownEntries.has(key));
  if (removedByOther.length === 0 && removedByOwn.length === 0 && shared.length === 0) return settlement;

  const has = (q: Quad) => store.getQuads(q.subject as NamedNode, q.predicate as NamedNode, q.object as NamedNode, MODEL).length > 0;
  const own: Side = { removed: new Set(ownRemoved.map(quadKey)), wrote: ownLines };
  const other: Side = { removed: new Set(remote.removed.map(quadKey)), wrote: new Set(remote.added.map(quadKey)) };

  // The model with what both sides removed in it again.
  const back = new Map<string, Quad>();
  for (const q of [...remote.removed, ...ownRemoved]) if (!has(q)) back.set(quadKey(q), q);
  const whole = withBack(store, [...back.values()]);
  const views = new OxigraphViewManager(whole);
  // The name that a thing has now, or the name that it had when it was deleted.
  const { about, objectOf, kindOf, describe, describeUnit } = reader(whole, (iri) =>
    iri ? (modelNameOf(store, iri) ?? modelNameOf(whole, iri) ?? '') : '',
  );

  /**
   * Returns whether `side` deleted the thing: the store holds none of the statements that a thing of its kind has for as
   * long as it is in the model, and the side removed one of them. A change of the thing removes none of them. A box
   * and a line name their view, and the others their model. An overlay names no model, so it is known by its type. A
   * view or a relationship that names no model is known by its type or by its ends.
   */
  const deletedBy = (side: Side, iri: string, kind: CollisionSubjectKind): boolean => {
    const said = about(iri);
    const stating = (...predicates: string[]) => said.filter((q) => predicates.includes(q.predicate.value));
    let anchors = kind === 'box' || kind === 'line' ? stating(IRI.visView) : stating(IRI.inModel);
    if (anchors.length === 0 && (kind === 'view' || kind === 'overlay')) anchors = stating(IRI.rdfType);
    if (anchors.length === 0 && kind === 'relationship') anchors = stating(IRI.source, IRI.target);
    return anchors.length > 0 && !anchors.some(has) && anchors.some((q) => side.removed.has(quadKey(q)));
  };

  /**
   * Returns what the kernel's deletion of the thing removes from the whole model. For a concept and a relationship,
   * it also returns what the deletion removes from the store as it is.
   *
   * The second question is for a relationship whose type one side changed while the other side deleted it. A
   * relationship stands for a plain triple from its source to its target, with the predicate of its class, and the
   * kernel's deletion removes that triple. The kernel reads one class: of two, the more specific one, or the first by
   * IRI. In the whole model such a relationship has the class of both sides, so the kernel can choose the class that
   * the relationship had before, whose plain triple the store no longer holds. In the store as it is, the
   * relationship has its new class alone, and the kernel names the plain triple that is left.
   *
   * For a relationship, the store is asked without the other relationships that were deleted. Two relationships of
   * one class between the same two elements stand for one plain triple, and the kernel's deletion of one of them
   * leaves that triple for the other. When both were deleted and the other side changed both, each would keep the
   * triple for the other, and it would stay.
   *
   * For an overlay, the whole model is asked without what the other side moved into it ({@link movedInto}). The
   * statements that say so are part of the answer.
   *
   * @param deletedToo The relationships that one side deleted.
   */
  const belongingTo = (iri: string, kind: CollisionSubjectKind, deletedToo: ReadonlySet<string>, moved: readonly Quad[]): Quad[] => {
    const view = kind === 'box' || kind === 'line' ? objectOf(iri, IRI.visView) : undefined;
    let quads: Quad[];
    if (kind === 'view') quads = views.collectViewQuads(iri);
    else if (kind === 'overlay') {
      const before = withoutQuads(whole, moved);
      quads = [...moved, ...deleteOverlayChange(before, new OxigraphViewManager(before), iri).remove];
    }
    else if (kind === 'concept') quads = [...collectElementQuads(whole, iri), ...collectElementQuads(store, iri)];
    else if (kind === 'relationship') {
      const others = new Set(deletedToo);
      others.delete(iri);
      quads = [...collectRelationshipQuads(whole, iri), ...collectRelationshipQuads(withoutSubjects(store, others), iri)];
    } else if (!view) quads = [];
    else quads = kind === 'box' ? views.collectNodeQuads(view, iri) : views.collectLinkQuads(view, iri);
    // The two answers have most of their triples in common, so each triple is kept once.
    const inModel = new Map<string, Quad>();
    for (const q of quads) if (q.graph.termType === 'DefaultGraph') inModel.set(quadKey(q), q);
    return [...inModel.values()];
  };

  /**
   * Returns the statements by which a side moved a note, a shape, a group or a line into an overlay at the moment when
   * the other side deleted the overlay. The store no longer has such a statement if the side then moved the thing out
   * again. What the side made in the overlay is not among them, unless the side moved it out again.
   */
  const movedInto = (overlay: string, changes: readonly Pick<RemoteChange, 'added'>[]): Quad[] =>
    changes.flatMap(({ added }) => {
      const made = new Set(added.filter((q) => q.predicate.value === IRI.visView).map((q) => q.subject.value));
      return added.filter((q) => q.predicate.value === IRI.inOverlay && q.object.value === overlay && !(made.has(q.subject.value) && has(q)));
    });

  /**
   * Returns the statement that puts a thing back in the overlay that it was in before a side moved it. Returns
   * `undefined` if the thing was part of the diagram, or if the model no longer has that overlay.
   */
  const placeBefore = (thing: string, changes: readonly Pick<RemoteChange, 'removed'>[]): Quad | undefined =>
    changes
      .flatMap(({ removed }) => removed)
      .filter((q) => q.subject.value === thing && q.predicate.value === IRI.inOverlay && isOverlay(store, q.object.value))
      .at(-1);

  /**
   * Returns the thing that a message names for a deleted box or line: the element or the relationship that it showed, if
   * the same side deleted that too, else its view, if the side deleted the view, else the overlay that it was in, if the
   * side deleted the overlay, else the box or the line itself.
   */
  const named = (side: Side, iri: string, kind: CollisionSubjectKind): { iri: string; kind: CollisionSubjectKind } => {
    if (kind !== 'box' && kind !== 'line') return { iri, kind };
    const shown = kind === 'box' ? objectOf(iri, IRI.archElement) : objectOf(iri, IRI.archRelationship);
    const shownKind = shown ? kindOf(shown) : undefined;
    if (shown && shownKind && deletedBy(side, shown, shownKind)) return { iri: shown, kind: shownKind };
    const view = objectOf(iri, IRI.visView);
    if (view && kindOf(view) === 'view' && deletedBy(side, view, 'view')) return { iri: view, kind: 'view' };
    const overlay = about(iri).find((q) => q.predicate.value === IRI.inOverlay && deletedBy(side, q.object.value, 'overlay'))?.object.value;
    if (overlay) return { iri: overlay, kind: 'overlay' };
    return { iri, kind };
  };

  /** Returns what this client did to a box whose bounds it wrote in flight. */
  const ownBoundsAct = (key: string): CollisionAct => {
    const entry = ownEntries.get(key);
    return entry ? boundsAct(entry.before === undefined ? undefined : groupLines(entry.before), groupLines(entry.value)) : 'changed';
  };

  /**
   * Returns what this client had done, in flight, to a thing that the other client deleted. `left` is what the store
   * still holds of the thing.
   */
  const ownActOn = (thing: { iri: string; kind: CollisionSubjectKind }, left: readonly Quad[]): CollisionAct => {
    if (thing.kind === 'view') return 'changed';
    if (thing.kind === 'overlay') {
      // Its name alone says what was done. Anything else was done to what is in it.
      const lost = left.filter(changedByOwn);
      return lost.every((q) => q.subject.value === thing.iri && q.predicate.value === IRI.prefLabel) ? 'renamed' : 'changed';
    }
    const acts = new Set<CollisionAct>();
    /** Returns whether this client made, in flight, the unit of this kind that `subject` has. */
    const made = (kind: 'connection' | 'ends', subject: string) => {
      const entry = ownEntries.get(unitKey({ kind, subject: `<${subject}>` }));
      return entry !== undefined && entry.before === undefined;
    };
    for (const q of left.filter(changedByOwn)) {
      const predicate = q.predicate.value;
      if (predicate === IRI.prefLabel && q.subject.value === thing.iri) acts.add('renamed');
      else if (BOUNDS.has(predicate)) acts.add(ownBoundsAct(unitKey({ kind: 'bounds', subject: `<${q.subject.value}>` })));
      else if (predicate === IRI.source || predicate === IRI.target) acts.add(made('connection', q.subject.value) ? 'connected' : 'changed');
      else if (predicate === IRI.visSource || predicate === IRI.visTarget) acts.add(made('ends', q.subject.value) ? 'connected' : 'changed');
    }
    // A new box is written with its bounds, and a new relationship with its line, so these two say what was done.
    for (const first of ['connected', 'placed'] as const) if (acts.has(first)) return first;
    return acts.size === 1 ? [...acts][0]! : 'changed';
  };

  // ── A deletion on one side ──────────────────────────────────────────────

  const deleted: Array<{ iri: string; kind: CollisionSubjectKind; side: Side }> = [];
  for (const [side, candidates] of [
    [other, removedByOther],
    [own, removedByOwn],
  ] as const) {
    for (const iri of candidates) {
      const kind = kindOf(iri);
      if (kind && deletedBy(side, iri, kind)) deleted.push({ iri, kind, side });
    }
  }
  deleted.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.iri < b.iri ? -1 : 1));
  const deletedRelationships = new Set(deleted.filter((thing) => thing.kind === 'relationship').map((thing) => thing.iri));

  const removing = new Set<string>();
  const told = new Set<string>();
  const tell = (collision: Collision) => {
    const key = `${collision.lost} ${collision.what.iri}`;
    if (told.has(key)) return;
    told.add(key);
    settlement.collisions.push(collision);
  };
  /** Returns whether a view draws a thing, once the triples that were found so far are removed. */
  const isDrawn = (iri: string) => store.getQuads(nn(iri), nn(IRI.visView), null, MODEL).some((q) => !removing.has(quadKey(q)));
  for (const thing of deleted) {
    const changes = thing.side === other ? inFlight : [remote];
    const moved = thing.kind === 'overlay' ? movedInto(thing.iri, changes) : [];
    const left = belongingTo(thing.iri, thing.kind, deletedRelationships, moved).filter(has);
    const fresh = left.filter((q) => !removing.has(quadKey(q)));
    // Nothing is left that an earlier thing does not take with it.
    if (fresh.length === 0) continue;
    // The other side wrote none of it at that moment, so the two changes did not meet here.
    const writer = thing.side === other ? own : other;
    if (!left.some((q) => writer.wrote.has(quadKey(q)))) continue;
    for (const q of fresh) {
      removing.add(quadKey(q));
      settlement.remove.push(q);
    }
    // A thing that was moved into a deleted overlay goes back, unless something else that was deleted takes it along.
    const kept = moved.filter(has).map((q) => q.subject.value).filter(isDrawn);
    settlement.putBack.push(...kept.flatMap((iri) => placeBefore(iri, changes) ?? []));
    // What this client had left there can be an entry that it only wrote again. Then its person has lost nothing.
    if (thing.side === other && !left.some(changedByOwn)) continue;
    const what = named(thing.side, thing.iri, thing.kind);
    tell({
      lost: thing.side === other ? 'own' : 'other',
      kind: 'deleted',
      what: describe(what.iri, what.kind),
      did: thing.side === other ? ownActOn(what, left) : 'changed',
      ...(kept.length > 0 ? { movedBack: true } : {}),
    });
  }

  // ── An entry that both sides wrote ──────────────────────────────────────

  /** Returns whether the store still has the thing that a unit belongs to, once the triples above are removed. */
  const stays = (iri: string) => store.getQuads(nn(iri), null, null, MODEL).some((q) => !removing.has(quadKey(q)));
  /** The relationships whose connection this client's change lost, and those whose connection the other's change lost. */
  const lostOwnEnds: Array<{ relationship: string; change: ChangeInFlight }> = [];
  const lostOtherEnds: string[] = [];
  const endsIn = (value: string | undefined) =>
    groupLines(value)
      .filter((line) => line.includes(`<${IRI.source}>`) || line.includes(`<${IRI.target}>`))
      .sort()
      .join('\n');

  for (const key of shared) {
    const mine = ownEntries.get(key)!;
    const unit = unitOfKey(key);
    const iri = subjectOfUnit(key);
    // A deletion of this client is settled above.
    if (!unit || !iri || mine.value === undefined) continue;
    if (unit.kind === 'connection') settlement.refresh.push(iri);
    const now = entryNow(key);
    if (now === mine.value) {
      if (unit.kind === 'connection') lostOtherEnds.push(iri);
      continue;
    }
    // This client wrote the entry again as it was, with another entry, so it has lost nothing here.
    if (now === undefined || mine.value === mine.before || !stays(iri)) continue;
    if (unit.kind === 'connection' && endsIn(mine.value) !== endsIn(mine.before)) lostOwnEnds.push({ relationship: iri, change: mine.change });
    const what = describeUnit(iri);
    if (!what) continue;
    const isBounds = unit.kind === 'bounds';
    tell({
      lost: 'own',
      kind: 'overwritten',
      what,
      did: isBounds ? ownBoundsAct(key) : 'changed',
      // Both changes started from the entry as it was before this client's, so that is what the other's is compared with.
      kept: isBounds ? boundsAct(mine.before === undefined ? undefined : groupLines(mine.before), groupLines(now)) : 'changed',
    });
  }

  // ── The routes of a reconnection that was lost ──────────────────────────

  /** Returns the lines that draw a relationship, and the lines that end on those, as the store has them. */
  const linesOf = (relationship: string): Set<string> => {
    const lines = new Set(store.getQuads(null, nn(IRI.archRelationship), nn(relationship), MODEL).map((q) => q.subject.value));
    for (const line of lines) {
      for (const end of [IRI.visSource, IRI.visTarget]) {
        for (const q of store.getQuads(null, nn(end), nn(line), MODEL)) lines.add(q.subject.value);
      }
    }
    return lines;
  };
  /** Returns whether a line was in the model before a change that added these triples. */
  const olderThan = (line: string, added: readonly Quad[]) => !added.some((q) => q.subject.value === line && q.predicate.value === IRI.visView);
  /** Returns the line whose route an entry holds, if the line is one of `lines` and stays in the model. */
  const routeOf = (key: string, lines: ReadonlySet<string>): string | undefined => {
    const line = unitOfKey(key)?.kind === 'route' ? subjectOfUnit(key) : undefined;
    return line && lines.has(line) && stays(line) ? line : undefined;
  };

  for (const { relationship, change } of lostOwnEnds) {
    const lines = linesOf(relationship);
    for (const [key, entry] of change.entries) {
      const line = routeOf(key, lines);
      // A route that somebody has changed since is left as it is.
      if (!line || entry.value === entry.before || entryNow(key) !== entry.value || !olderThan(line, change.added)) continue;
      settlement.routes.set(key, groupLines(entry.before));
    }
  }
  for (const relationship of lostOtherEnds) {
    const lines = linesOf(relationship);
    for (const [key, before] of remote.entries) {
      const line = routeOf(key, lines);
      // A route that this client wrote in flight, and that Yjs kept, is not the other client's.
      if (!line || entryNow(key) === ownEntries.get(key)?.value || !olderThan(line, remote.added)) continue;
      if (groupLines(entryNow(key)).sort().join('\n') !== [...before].sort().join('\n')) settlement.routes.set(key, before);
    }
  }
  return settlement;
}

/** What {@link carryOut} did. */
export interface SettlementWritten {
  /**
   * The collisions to report: those of the settlement, and each relationship whose line this client drew in flight and
   * the settlement had to take away.
   */
  collisions: Collision[];
  /** The triples that the settlement added to the model and removed from it. */
  added: Quad[];
  removed: Quad[];
}

/**
 * Writes a settlement to the store, as one change. The change has no stamp, because it is nobody's edit, and it is
 * made outside the canvas's commands, so it is in no undo step. The binding sends it to the room as any change of
 * this client.
 *
 * @param inFlight The changes that were in flight when the settlement was found.
 * @param toQuads Returns the triples of some lines of the document.
 * @param linesNow Returns the lines that an entry of `groups` holds now.
 */
export function carryOut(
  store: ObservableRdfStore,
  settlement: Settlement,
  inFlight: readonly ChangeInFlight[],
  toQuads: (lines: readonly string[]) => Quad[],
  linesNow: (key: string) => readonly string[],
): SettlementWritten {
  const collisions = [...settlement.collisions];
  if (settlement.remove.length === 0 && settlement.routes.size === 0 && settlement.refresh.length === 0) {
    return { collisions, added: [], removed: [] };
  }
  const views = new OxigraphViewManager(plain(store));
  const has = (subject: string, predicate: string) => store.getQuads(nn(subject), nn(predicate), null, MODEL).length > 0;
  const name = (iri: string | undefined) => (iri ? (modelNameOf(store, iri) ?? '') : '');
  const { added, removed } = store.record(() =>
    store.withoutStamps(() =>
      store.batch(() => {
        if (settlement.remove.length > 0) store.removeQuads(settlement.remove);
        if (settlement.putBack.length > 0) store.addQuads(settlement.putBack);
        for (const [key, lines] of settlement.routes) {
          const wanted = new Set(lines);
          const held = linesNow(key);
          const stale = toQuads(held.filter((line) => !wanted.has(line)));
          const missing = toQuads(lines.filter((line) => !held.includes(line)));
          if (stale.length > 0) store.removeQuads(stale);
          if (missing.length > 0) store.addQuads(missing);
        }
        for (const relationship of settlement.refresh) {
          if (!has(relationship, IRI.source) || !has(relationship, IRI.target)) continue;
          // The lines of the relationship that this client drew in flight.
          const drawn = inFlight
            .flatMap((change) => change.added)
            .filter((q) => q.predicate.value === IRI.archRelationship && q.object.value === relationship)
            .map((q) => q.subject.value)
            .filter((line) => has(line, IRI.visView));
          views.refreshLinksOf(relationship);
          // A line that this client drew is gone, because the diagram does not show what the relationship connects now.
          if (!drawn.some((line) => !has(line, IRI.visView))) continue;
          if (collisions.some((c) => c.lost === 'own' && c.what.iri === relationship)) continue;
          const end = (predicate: string) => store.getQuads(nn(relationship), nn(predicate), null, MODEL)[0]?.object.value;
          collisions.push({
            lost: 'own',
            kind: 'overwritten',
            what: { iri: relationship, is: 'relationship', label: name(relationship), ends: [name(end(IRI.source)), name(end(IRI.target))] },
            did: 'connected',
            kept: 'changed',
          });
        }
      }),
    ),
  );
  return { collisions, added, removed };
}

/**
 * Returns the collisions for the values that the binding retracted after another client's change, because their
 * property takes one value: each value that this client wrote in flight is a change of its person that was lost to
 * the other client's value.
 *
 * @param retracted The triples that the binding retracted.
 * @param known The collisions found so far for the same change. A thing that one of them names is not named again.
 */
export function lostValues(
  store: RdfStore,
  inFlight: readonly ChangeInFlight[],
  retracted: readonly Quad[],
  known: readonly Collision[],
): Collision[] {
  const { describeUnit } = reader(store, (iri) => (iri ? (modelNameOf(store, iri) ?? '') : ''));
  const collisions: Collision[] = [];
  const named = new Set(known.filter((c) => c.lost === 'own').map((c) => c.what.iri));
  for (const q of retracted) {
    if (q.subject.termType !== 'NamedNode' || !inFlight.some((change) => change.lines.has(quadKey(q)))) continue;
    const what = describeUnit(q.subject.value);
    if (!what || named.has(what.iri)) continue;
    named.add(what.iri);
    const act: CollisionAct = q.predicate.value === IRI.prefLabel && what.iri === q.subject.value ? 'renamed' : 'changed';
    collisions.push({ lost: 'own', kind: 'overwritten', what, did: act, kept: act });
  }
  return collisions;
}
