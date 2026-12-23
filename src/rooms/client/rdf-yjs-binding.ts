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
 * One `Y.Map<true>` named `triples`, keyed by the triple's canonical N-Triples
 * form (`quadKey`). An RDF graph *is* a set of triples, and a map-as-set is the
 * CRDT for a set: concurrent adds of different triples merge, an add and a
 * remove of the same triple resolve deterministically, and the keys are valid
 * N-Triples lines, so the server can persist the document as an `.nt` file
 * without understanding Yjs or RDF. Blank-node labels travel verbatim (the
 * model layer mints none, but imported files may carry them).
 *
 * ## Single-valued properties
 *
 * A set CRDT keeps both values when two people change the same property at once
 * — two `arch-vis:bounds-x` after concurrent moves, two English labels after
 * concurrent renames. After every remote change the binding therefore
 * normalises the properties that take one value (or one per language): it keeps
 * the greatest key and retracts the others, locally and in the document. Every
 * client applies the same rule to the same set, so they converge without
 * coordinating. (Selecting a concept also locks it for the others — see
 * `presence.ts` — which makes such races rare in the first place.)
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
import type { NamedNode, Quad } from '@rdfjs/types';
import { quadKey, type ObservableRdfStore, type StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { SingleValued, languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { INTENTS, MARKS_MAP, TRIPLES_MAP, type RoomIntent } from '../protocol.js';

/** Transaction origin of changes this client made. */
export const LOCAL_ORIGIN = 'la-gram:local';

const RDF_TYPE = DataFactory.namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode;

/** Parse N-Triples keys back into quads (default graph). */
export function keysToQuads(keys: Iterable<string>): Quad[] {
  const text = [...keys].map((k) => `${k} .`).join('\n');
  if (!text) return [];
  // `blankNodePrefix: ''` keeps blank-node labels as they are, so the same
  // label names the same node on every client.
  return new N3Parser({ format: 'N-Triples', blankNodePrefix: '' }).parse(text) as unknown as Quad[];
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
  /** This client's marks, one entry for each client id, which every local transaction sets. */
  private readonly marks: Y.Map<true>;
  private unsubscribe: (() => void) | null = null;
  private readonly observer: (event: Y.YMapEvent<true>, tx: Y.Transaction) => void;
  private running = false;

  constructor(
    private readonly store: ObservableRdfStore,
    readonly doc: Y.Doc,
    private readonly options: RdfYjsBindingOptions = {},
  ) {
    this.triples = doc.getMap<true>(TRIPLES_MAP);
    this.marks = doc.getMap<true>(MARKS_MAP);
    this.observer = (event, tx) => this.onRemote(event, tx);
  }

  /** Whether the binding has been started and not stopped. */
  get started(): boolean {
    return this.running;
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
   * than the room. Calling it again while the binding runs does nothing, and returns false.
   */
  start(intent: RoomIntent): boolean {
    if (this.running) return false;
    this.running = true;
    const adopted = intent === INTENTS.create ? (this.fill(), false) : this.adopt();
    this.triples.observe(this.observer);
    this.unsubscribe = this.store.subscribe((change) => this.onLocal(change));
    return adopted;
  }

  /** Stop syncing; the store keeps what it has. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.triples.unobserve(this.observer);
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Makes the document's triples those of the store, for a room that this client creates. */
  private fill(): void {
    const local = new Map(modelQuads(this.store).map((q) => [quadKey(q), q]));
    this.transactLocal(() => {
      for (const key of [...this.triples.keys()]) if (!local.has(key)) this.triples.delete(key);
      for (const key of local.keys()) if (!this.triples.has(key)) this.triples.set(key, true);
    });
  }

  /**
   * Makes the store's model the room's, for a room that this client joins. Changes only the triples that differ,
   * and returns whether any did.
   */
  private adopt(): boolean {
    const local = modelQuads(this.store);
    const localKeys = new Set(local.map((q) => quadKey(q)));
    const removed = local.filter((q) => !this.triples.has(quadKey(q)));
    const added = keysToQuads([...this.triples.keys()].filter((key) => !localKeys.has(key)));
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

  /** Changes the document as this client, and sets this client's mark in the same transaction. */
  private transactLocal(change: () => void): void {
    this.doc.transact(() => {
      change();
      this.marks.set(String(this.doc.clientID), true);
    }, LOCAL_ORIGIN);
  }

  /** A change made here: forward it to the room. */
  private onLocal(change: StoreChange): void {
    if (change.origin === 'remote') return;
    // An empty change would set the mark alone, and make the client wait for a save of nothing.
    if (change.added.length === 0 && change.removed.length === 0) return;
    this.transactLocal(() => {
      for (const q of change.removed) this.triples.delete(quadKey(q));
      for (const q of change.added) this.triples.set(quadKey(q), true);
    });
  }

  /** A change made elsewhere: apply it here, then settle single-valued properties. */
  private onRemote(event: Y.YMapEvent<true>, tx: Y.Transaction): void {
    if (tx.origin === LOCAL_ORIGIN) return;
    const added: string[] = [];
    const removed: string[] = [];
    for (const [key, change] of event.changes.keys) {
      if (change.action === 'delete') removed.push(key);
      else if (change.action === 'add') added.push(key);
    }
    if (added.length === 0 && removed.length === 0) return;
    const addedQuads = keysToQuads(added);
    const removedQuads = keysToQuads(removed);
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
