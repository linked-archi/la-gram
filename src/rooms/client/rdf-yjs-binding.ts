/**
 * Real-time collaboration on the model: the store's default graph ⇄ a Y.Doc.
 *
 * ## What is shared
 *
 * The *model* — every triple of the default graph, geometry included. Not the
 * canvas: diagram-js state is a projection of the store (`DiagramCanvas.
 * syncFromStore`), so sharing the store is sharing everything, and a client that
 * shows a different view, or no canvas at all, still participates. This is the
 * "CRDT is the truth at runtime; RDF is the truth at rest" principle with
 * nothing in between.
 *
 * ## Shape of the document
 *
 * Two maps hold the model. A triple that belongs to a unit is in `groups`, and
 * every other triple is in `triples` (key design decision 142).
 *
 * - `triples` is a `Y.Map<true>` keyed by the triple's canonical N-Triples form
 *   (`quadKey`). An RDF graph *is* a set of triples, and a map used as a set is
 *   the CRDT for a set: concurrent adds of different triples merge, and an add
 *   and a remove of the same triple resolve deterministically. The server writes
 *   each key to `model.nt` as it is, with ` .` after it. Blank-node labels travel
 *   verbatim (the model layer mints none, but imported files may carry them).
 * - `groups` has one entry for each unit, a group of triples that only make
 *   sense together: a node's bounds, a line's route, a line's ends, a
 *   relationship's connection, a concept's types. The kernel finds the units,
 *   as it does for the Git merge (`rdf-engine/model-units.ts`). An entry is keyed
 *   by the unit's kind and subject, and its value is the unit's lines. When two
 *   clients change one unit at the same time, Yjs keeps one client's entry, so a
 *   node ends where one person put it rather than at a mix of two moves.
 *
 * A relationship's connection and the ends of each line that shows it are
 * written together, even when only one of them changed. When two clients set
 * the same entries at the same time, Yjs keeps the same client's version of
 * each, so the relationship's lines stay drawn between the elements that it
 * connects. This holds for the lines that both clients have. A line that one
 * client draws while another client changes the relationship is written by the
 * first client alone, so it can stay drawn to an element that the relationship
 * no longer connects. A line's route is not one of these entries. A
 * reconnection made on the canvas also lays out the relationship's lines again, on
 * every diagram, and writes their routes. So when the reconnection is lost, each
 * line keeps its new route and can bend at the element that it was reconnected to.
 * A reconnection also removes the relationship's line from a diagram that does not
 * show the new element, and that line is not drawn again when the reconnection is
 * lost.
 *
 * Writing an entry that did not change has a price:
 * - When one person changes a relationship's type or ends, and another person
 *   changes the shapes that one of its lines is drawn between, only one of the
 *   two changes is kept. A rename or a style is not in these entries, so it is
 *   kept beside such a change, and so are a line's bend points beside a change
 *   of type.
 * - Yjs keeps an entry that one client sets while another client deletes it.
 *   So a line that one person deletes while another changes its relationship
 *   comes back with its two ends alone. A relationship that one person deletes
 *   while another draws it comes back with the triples of its connection, such
 *   as its type and its ends, but without its name.
 *
 * ## Single-valued properties
 *
 * A set CRDT keeps both values when two people change the same property at once
 * — two English labels after concurrent renames. After every remote change the
 * binding therefore normalises the properties that take one value (or one per
 * language): it keeps the greatest key and retracts the others, locally and in
 * the document. Every client applies the same rule to the same set, so they
 * converge without coordinating. (Selecting a concept also locks it for the
 * others — see `presence.ts` — which makes such races rare in the first place.)
 *
 * Which properties those are is defined once, for the room and the Git merge
 * alike (`rdf-engine/single-valued.ts`): built-in rules, and the loaded
 * metamodels' functional properties and `sh:maxCount 1` / `sh:uniqueLang`
 * shapes, these for the classes the shapes target.
 *
 * ## Echo prevention
 *
 * Local changes are pushed in a transaction with {@link LOCAL_ORIGIN}; remote
 * ones are applied to the store under origin `remote`, which the store listener
 * ignores. Neither side ever re-sends what it just received.
 *
 * ## Marks
 *
 * Each local transaction also sets this client's entry in the `marks` map. A
 * deletion alone does not advance the client's clock in the document's state
 * vector, and setting the mark does, so the server's `saved` message can show
 * that a deletion was saved (key design decision 141).
 */

import * as Y from 'yjs';
import { DataFactory, Parser as N3Parser } from 'n3';
import type { NamedNode, Quad, Term } from '@rdfjs/types';
import { quadKey, type ObservableRdfStore, type StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { SingleValued, languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import {
  ModelUnits,
  POINTING_PREDICATES,
  groupByUnit,
  indexLines,
  unitKey,
  unitOfKey,
  type ModelLines,
  type ModelUnit,
} from '@linked.archi/kernel/rdf-engine/model-units.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { GROUPS_MAP, INTENTS, MARKS_MAP, TRIPLES_MAP, groupLines, groupValue, readLines, type RoomIntent } from '../protocol.js';

/** Transaction origin of changes this client made. */
export const LOCAL_ORIGIN = 'la-gram:local';

const nn = (iri: string) => DataFactory.namedNode(iri) as unknown as NamedNode;
const RDF_TYPE = nn(IRI.rdfType);
/** The predicate that links a diagram line to the relationship it shows. */
const ARCH_RELATIONSHIP = nn(IRI.archRelationship);
/** The graph that holds the model. The store answers a query on it from its own copy of the model. */
const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
/** The predicates of the lines that the kernel reads by their object (`ModelLines.pointingAt`). */
const POINTING = POINTING_PREDICATES.map(nn);
/**
 * Number of changed triples above which the binding reads the whole model into one index, rather than asking the
 * store about each triple. An import that replaces a model of 100,000 triples changes every one of them.
 */
const LARGE_CHANGE = 2_000;

/** Returns a key of the document as the kernel reads a line: the key, followed by ` .`. */
const lineOf = (key: string) => `${key} .`;
/** Returns the key of the document for a line that the kernel gave. */
const keyOf = (line: string) => line.slice(0, -2);

/**
 * Returns the triples of each key, in the order of the keys, as quads of the default graph. A damaged key has none, so
 * that it does not keep the other triples from the store. An example is a line of the room's `model.nt` that was cut
 * short by hand. The key stays in the document, and the server logs it when it opens the room.
 */
function readKeys(store: ObservableRdfStore, keys: readonly string[]): Quad[][] {
  return readLines(keys, (text) => {
    // `blankNodePrefix: ''` keeps blank-node labels as they are, so the same
    // label names the same node on every client.
    const quads = new N3Parser({ format: 'N-Triples', blankNodePrefix: '' }).parse(text) as unknown as Quad[];
    // The store refuses some triples that n3 reads. An example is a triple with the IRI
    // `https://example.org/discount-10%`, because two hexadecimal digits have to follow a `%`. If such a triple were
    // added together with others, the store would miss some of the others too.
    store.inner.check?.(quads);
    return quads;
  });
}

/** Returns the triples of the document's keys. A damaged key has none. `store` only checks the triples and stays as it is. */
export function keysToQuads(store: ObservableRdfStore, keys: readonly string[]): Quad[] {
  return readKeys(store, keys).flat();
}

/** Returns an IRI or a blank node as an N-Triples term, as `quadKey` writes it and the kernel names a unit's subject. */
const termText = (term: Term) => (term.termType === 'BlankNode' ? `_:${term.value}` : `<${term.value}>`);

/**
 * Returns the RDF term that an N-Triples term stands for, which is an IRI, a blank node or a triple term. Returns
 * `undefined` for a triple term that cannot be read, which only a damaged key has.
 */
function termOf(store: ObservableRdfStore, text: string): Term | undefined {
  if (text.startsWith('<<')) return keysToQuads(store, [`<urn:x> <urn:x> ${text}`])[0]?.object;
  if (text.startsWith('_:')) return DataFactory.blankNode(text.slice(2)) as unknown as Term;
  return DataFactory.namedNode(text.slice(1, -1)) as unknown as Term;
}

/** Returns the keys among `keys` whose triples the store's model has. The model never has a damaged key. */
function inModel(store: ObservableRdfStore, keys: readonly string[]): Set<string> {
  const has = (q: Quad) =>
    store.getQuads(q.subject as NamedNode, q.predicate as NamedNode, q.object as NamedNode, DEFAULT_GRAPH).length > 0;
  const found = new Set<string>();
  readKeys(store, keys).forEach((quads, i) => {
    if (quads.length > 0 && quads.every(has)) found.add(keys[i]);
  });
  return found;
}

/** Returns the store's model as the kernel reads a model. Each call asks the store again. */
function storeLines(store: ObservableRdfStore): ModelLines {
  const lines = (quads: Quad[]) => quads.map((q) => lineOf(quadKey(q)));
  return {
    about: (subject) => {
      const term = termOf(store, subject) as NamedNode | undefined;
      return term ? lines(store.getQuads(term, null, null, DEFAULT_GRAPH)) : [];
    },
    pointingAt: (object) => {
      const term = termOf(store, object) as NamedNode | undefined;
      return term ? POINTING.flatMap((predicate) => lines(store.getQuads(null, predicate, term, DEFAULT_GRAPH))) : [];
    },
    has: (line) => inModel(store, [keyOf(line)]).size > 0,
  };
}

/** Options for {@link RdfYjsBinding}. */
export interface RdfYjsBindingOptions {
  /** Called after remote changes were applied to the store. */
  onRemoteChange?: (change: StoreChange) => void;
  /**
   * Which properties take one value, or one per language: the loaded
   * metamodels' rules as well as the built-in ones. Asked at each remote change,
   * so a metamodel loaded during the session counts. The built-in rules when
   * absent.
   */
  singleValued?: () => SingleValued;
}

export class RdfYjsBinding {
  readonly triples: Y.Map<true>;
  /** The model's units, one entry for each, keyed by the unit's key, whose value is the unit's lines (key design decision 142). */
  readonly groups: Y.Map<string>;
  /** This client's marks, one entry for each client id, which every local transaction sets. */
  private readonly marks: Y.Map<true>;
  /** The lines of each entry of `groups`, by the entry's key, as this client last read or wrote the entry. */
  private readonly unitLines = new Map<string, readonly string[]>();
  /**
   * The keys of the entries of `groups` that hold a line, by the line. A line is in two entries only after two clients
   * changed what the line belongs to at the same time.
   */
  private readonly holders = new Map<string, string[]>();
  private unsubscribe: (() => void) | null = null;
  private readonly onTransaction: (tx: Y.Transaction) => void;
  private running = false;
  /** Whether the room had a damaged key when the store last took the room's model. */
  private damagedKeys = false;

  constructor(
    private readonly store: ObservableRdfStore,
    readonly doc: Y.Doc,
    private readonly options: RdfYjsBindingOptions = {},
  ) {
    this.triples = doc.getMap<true>(TRIPLES_MAP);
    this.groups = doc.getMap<string>(GROUPS_MAP);
    this.marks = doc.getMap<true>(MARKS_MAP);
    this.onTransaction = (tx) => this.onRemote(tx);
  }

  /** Whether the binding has been started and not stopped. */
  get started(): boolean {
    return this.running;
  }

  /**
   * Whether the room had a damaged line when this client last joined it, so that the store's model lacks what that line
   * says. False for a room that this client created.
   */
  get damaged(): boolean {
    return this.damagedKeys;
  }

  /**
   * Starts syncing the store and the document. Call it once the provider has synced with the server and the server
   * has accepted the client, so that the room's content is known (key design decision 137).
   *
   * - With `create`, the document receives the store's model, and the store does not change.
   * - With `join`, the store takes the room's model, and the document does not change. A join never fills the room
   *   (key design decision 136).
   *
   * Returns true if the store's model changed, which happens only with `join` when the store held other triples
   * than the room. Calling it again while the binding runs does nothing, and returns false. If it throws, the binding
   * does not run, and a later call starts it again.
   */
  start(intent: RoomIntent): boolean {
    if (this.running) return false;
    this.running = true;
    let adopted = false;
    try {
      if (intent === INTENTS.create) this.fill();
      else adopted = this.adopt();
    } catch (err) {
      this.running = false;
      throw err;
    }
    // After each transaction rather than on each map, because one transaction can move a line from one map to the other.
    this.doc.on('afterTransaction', this.onTransaction);
    this.unsubscribe = this.store.subscribe((change) => this.onLocal(change));
    return adopted;
  }

  /** Stop syncing; the store keeps what it has. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.doc.off('afterTransaction', this.onTransaction);
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Makes the document's model that of the store, for a room that this client creates. */
  private fill(): void {
    const { units, others } = groupByUnit(modelQuads(this.store).map((q) => lineOf(quadKey(q))));
    const plain = new Set(others.map(keyOf));
    const entries = new Map([...units].map(([key, lines]) => [key, groupValue(lines.map(keyOf))]));
    this.transactLocal(() => {
      for (const key of [...this.triples.keys()]) if (!plain.has(key)) this.triples.delete(key);
      for (const key of plain) if (!this.triples.has(key)) this.triples.set(key, true);
      for (const key of [...this.groups.keys()]) if (!entries.has(key)) this.groups.delete(key);
      for (const [key, value] of entries) if (this.groups.get(key) !== value) this.groups.set(key, value);
    });
    this.readGroups();
  }

  /**
   * Makes the store's model the room's, which is the lines of both maps, for a room that this client joins. Changes
   * only the triples that differ, and returns whether any did.
   */
  private adopt(): boolean {
    this.readGroups();
    const room = new Set<string>([...this.triples.keys(), ...this.holders.keys()]);
    const local = modelQuads(this.store);
    const localKeys = new Set(local.map((q) => quadKey(q)));
    const removed = local.filter((q) => !room.has(quadKey(q)));
    // The store never has a damaged key, so every damaged key of the room is among the keys that are read here.
    const missing = readKeys(this.store, [...room].filter((key) => !localKeys.has(key)));
    this.damagedKeys = missing.some((quads) => quads.length === 0);
    const added = missing.flat();
    if (removed.length === 0 && added.length === 0) return false;
    this.store.withOrigin('remote', () =>
      this.store.batch(() => {
        if (removed.length > 0) this.store.removeQuads(removed);
        if (added.length > 0) this.store.addQuads(added);
      }),
    );
    this.options.onRemoteChange?.({ added, removed, origin: 'remote' });
    return true;
  }

  /** Reads every entry of `groups` into `unitLines` and `holders`. */
  private readGroups(): void {
    this.unitLines.clear();
    this.holders.clear();
    this.groups.forEach((value, key) => this.index(key, groupLines(value)));
  }

  /** Records that the entry `key` of `groups` holds `lines` now. An empty list means that the entry no longer exists. */
  private index(key: string, lines: readonly string[]): void {
    for (const line of this.unitLines.get(key) ?? []) {
      const held = this.holders.get(line);
      if (!held) continue;
      const remaining = held.filter((k) => k !== key);
      if (remaining.length === 0) this.holders.delete(line);
      else this.holders.set(line, remaining);
    }
    if (lines.length === 0) {
      this.unitLines.delete(key);
      return;
    }
    this.unitLines.set(key, lines);
    for (const line of lines) {
      const held = this.holders.get(line);
      if (!held) this.holders.set(line, [key]);
      else if (!held.includes(key)) held.push(key);
    }
  }

  /** Changes the document as this client, and sets this client's mark in the same transaction. */
  private transactLocal(change: () => void): void {
    this.doc.transact(() => {
      change();
      this.marks.set(String(this.doc.clientID), true);
    }, LOCAL_ORIGIN);
  }

  /**
   * A change made here: forward it to the room. A line that belongs to no unit is set or deleted in `triples`. Each
   * unit that the change touched is written again whole, from the store, in its entry of `groups`.
   */
  private onLocal(change: StoreChange): void {
    if (change.origin === 'remote') return;
    // An empty change would set the mark alone, and make the client wait for a save of nothing.
    if (change.added.length === 0 && change.removed.length === 0) return;
    const index =
      change.added.length + change.removed.length > LARGE_CHANGE ? indexLines(modelQuads(this.store).map((q) => lineOf(quadKey(q)))) : undefined;
    const found = new ModelUnits(index ?? storeLines(this.store));
    const addedKeys = new Set(change.added.map((q) => quadKey(q)));
    const removedKeys = new Set(change.removed.map((q) => quadKey(q)));

    // The lines whose place in the document may change, each with the key of the unit it belongs to now, and the
    // units to write again. A unit is written again with every line it held and every line it has now, and so is the
    // unit of each of those lines. A line that moves to another unit, such as a concept's type when the concept
    // becomes a relationship, brings that unit in as well. So does a relationship's connection or a line's ends, for
    // the entries that are written with it (partnersOf).
    const assigned = new Map<string, string | undefined>();
    const written = new Set<string>();
    const paired = new Set<string>();
    const queue: string[] = [];
    const consider = (key: string) => {
      if (assigned.has(key)) return;
      const unit = found.unitOf(lineOf(key));
      const unitAt = unit ? unitKey(unit) : undefined;
      assigned.set(key, unitAt);
      if (unitAt) queue.push(unitAt);
      for (const held of this.holders.get(key) ?? []) queue.push(held);
    };
    for (const key of removedKeys) consider(key);
    for (const key of addedKeys) consider(key);
    while (queue.length > 0) {
      const key = queue.pop() as string;
      if (written.has(key)) continue;
      written.add(key);
      for (const line of this.unitLines.get(key) ?? []) consider(line);
      const unit = unitOfKey(key);
      if (!unit) continue;
      for (const line of found.linesOf(unit)) consider(keyOf(line));
      for (const partner of this.partnersOf(unit)) {
        paired.add(key);
        paired.add(partner);
        queue.push(partner);
      }
    }

    // The store reports a change's own lines as it holds them, so a line that the change added and did not remove is
    // in the model, and a line that it removed and did not add is not. The store is asked only about the other lines.
    const keys = [...assigned.keys()];
    const unsure = keys.filter((key) => addedKeys.has(key) === removedKeys.has(key));
    const held = index ? new Set(unsure.filter((key) => index.has(lineOf(key)))) : inModel(this.store, unsure);
    const present = (key: string) => held.has(key) || (addedKeys.has(key) && !removedKeys.has(key));
    // Each line goes to the unit it belongs to, as when the room was filled, so that no line is in two entries.
    const entries = new Map<string, string[]>([...written].map((key) => [key, []]));
    for (const [line, unitAt] of assigned) if (unitAt && present(line)) entries.get(unitAt)?.push(line);
    this.transactLocal(() => {
      for (const [line, unitAt] of assigned) {
        if (unitAt === undefined && present(line)) {
          if (!this.triples.has(line)) this.triples.set(line, true);
        } else if (this.triples.has(line)) {
          // A damaged line has no triples, so the model never has it. It stays here, so that it can be corrected.
          const damaged = !present(line) && !removedKeys.has(line) && keysToQuads(this.store, [line]).length === 0;
          if (!damaged) this.triples.delete(line);
        }
      }
      for (const [key, lines] of entries) {
        if (lines.length === 0) {
          if (this.groups.has(key)) this.groups.delete(key);
        } else {
          // A relationship's connection and the ends of its lines are set even when unchanged. When two clients set
          // the same entries at the same time, Yjs keeps the same client's version of each, so a line that both
          // clients have stays drawn between the elements that its relationship connects (key design decision 142).
          const value = groupValue(lines);
          if (paired.has(key) || this.groups.get(key) !== value) this.groups.set(key, value);
        }
      }
      // Yjs calls the listeners of the end of a transaction before transact returns, and a relay can apply another
      // client's answer from one of them. So the records of the entries are brought up to date inside the transaction.
      for (const [key, lines] of entries) this.index(key, lines);
    });
  }

  /**
   * Returns the keys of the entries of `groups` that are written together with the entry of `unit`. For a
   * relationship's connection, these are the ends of each diagram line that shows the relationship. For a line's ends,
   * this is the connection of the relationship that the line shows. Returns an empty list for any other unit.
   */
  private partnersOf(unit: ModelUnit): string[] {
    const subject = termOf(this.store, unit.subject) as NamedNode | undefined;
    if (!subject) return [];
    if (unit.kind === 'connection') {
      return this.store
        .getQuads(null, ARCH_RELATIONSHIP, subject, DEFAULT_GRAPH)
        .map((q) => unitKey({ kind: 'ends', subject: termText(q.subject) }));
    }
    if (unit.kind === 'ends') {
      return this.store
        .getQuads(subject, ARCH_RELATIONSHIP, null, DEFAULT_GRAPH)
        .filter((q) => q.object.termType === 'NamedNode' || q.object.termType === 'BlankNode')
        .map((q) => unitKey({ kind: 'connection', subject: termText(q.object) }));
    }
    return [];
  }

  /**
   * A change made elsewhere: apply it here, then settle single-valued properties. The store takes a line out only when
   * neither map holds it any more, because one transaction can move a line from one map to the other.
   */
  private onRemote(tx: Y.Transaction): void {
    if (tx.origin === LOCAL_ORIGIN) return;
    let changedTriples: Set<string | null> | undefined;
    let changedGroups: Set<string | null> | undefined;
    for (const [type, keys] of tx.changed) {
      // TypeScript types the keys of `tx.changed` as `AbstractType`, which does not overlap with `Y.Map`, so each key is
      // compared with the two maps as `unknown`. The comparison is still by identity.
      const changedType: unknown = type;
      if (changedType === this.triples) changedTriples = keys;
      else if (changedType === this.groups) changedGroups = keys;
    }
    if (!changedTriples && !changedGroups) return;
    const lines = new Set<string>();
    for (const key of changedTriples ?? []) if (key !== null) lines.add(key);
    for (const key of changedGroups ?? []) {
      if (key === null) continue;
      for (const line of this.unitLines.get(key) ?? []) lines.add(line);
      const now = groupLines(this.groups.get(key));
      for (const line of now) lines.add(line);
      this.index(key, now);
    }
    // The store still holds the model as the document had it before this transaction.
    const keys = [...lines];
    let had: Set<string>;
    if (keys.length > LARGE_CHANGE) {
      const model = new Set(modelQuads(this.store).map((q) => quadKey(q)));
      had = new Set(keys.filter((key) => model.has(key)));
    } else {
      had = inModel(this.store, keys);
    }
    const added: string[] = [];
    const removed: string[] = [];
    for (const key of keys) {
      const now = this.triples.has(key) || this.holders.has(key);
      if (now && !had.has(key)) added.push(key);
      else if (!now && had.has(key)) removed.push(key);
    }
    const addedQuads = keysToQuads(this.store, added);
    const removedQuads = keysToQuads(this.store, removed);
    if (addedQuads.length === 0 && removedQuads.length === 0) return;
    this.store.withOrigin('remote', () =>
      this.store.batch(() => {
        if (removedQuads.length > 0) this.store.removeQuads(removedQuads);
        if (addedQuads.length > 0) this.store.addQuads(addedQuads);
      }),
    );
    this.normalize(addedQuads);
    this.options.onRemoteChange?.({ added: addedQuads, removed: removedQuads, origin: 'remote' });
  }

  /**
   * Retract all but one value of each single-valued property the change touched.
   * Deterministic (greatest key wins), so every client ends in the same state.
   */
  private normalize(touched: Quad[]): void {
    const rules = this.options.singleValued?.() ?? SingleValued.builtIn();
    const groups = new Map<string, { subject: Quad['subject']; predicate: Quad['predicate'] }>();
    for (const q of touched) {
      if (rules.mayLimit(q.predicate.value)) groups.set(`${q.subject.termType}:${q.subject.value}\u0000${q.predicate.value}`, q);
    }
    if (groups.size === 0) return;
    const losers: Quad[] = [];
    for (const { subject, predicate } of groups.values()) {
      const values = this.store
        .getQuads(subject as NamedNode, predicate as NamedNode)
        .filter((q) => q.graph.termType === 'DefaultGraph');
      if (values.length < 2) continue;
      const limit = rules.limitOf(predicate.value, () => this.typesOf(subject));
      if (!limit) continue;
      // One per language: group by language; one overall: a single group.
      const byLang = new Map<string, Quad[]>();
      for (const q of values) {
        const lang = limit === 'one-per-language' ? languageOf(q.object) : '';
        const list = byLang.get(lang) ?? [];
        list.push(q);
        byLang.set(lang, list);
      }
      for (const list of byLang.values()) {
        if (list.length < 2) continue;
        const sorted = [...list].sort((a, b) => (quadKey(a) < quadKey(b) ? 1 : -1));
        losers.push(...sorted.slice(1));
      }
    }
    if (losers.length === 0) return;
    // A local change: the store listener forwards the retraction to the room.
    this.store.removeQuads(losers);
  }

  /** A subject's types in the model. */
  private typesOf(subject: Quad['subject']): string[] {
    return this.store
      .getQuads(subject as NamedNode, RDF_TYPE)
      .filter((q) => q.graph.termType === 'DefaultGraph' && q.object.termType === 'NamedNode')
      .map((q) => q.object.value);
  }
}
