/**
 * A room without a network, for the tests of what two clients change at the same moment.
 *
 * The relay stands for la-gram's collaboration server and for the connections to it. Like the server, it takes one
 * change at a time and sends that change to every client, the client that made it included, before it takes the next.
 * Like the room connection, it tells a client's binding that the server holds a change when the change comes back to
 * that client.
 *
 * A client's changes wait until the test passes them on. So a test lets two clients change the model "at the same
 * moment", and then decides in which order the server takes the two changes.
 */
import * as Y from 'yjs';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey, type StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { ValidationEngine } from '@linked.archi/kernel/rdf-engine/validation-engine.js';
import { encodeQuads } from '@linked.archi/kernel/rdf-engine/term-codec.js';
import type { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { RdfYjsBinding } from '../rdf-yjs-binding.js';
import type { Collision } from '../collisions.js';
import { INTENTS } from '../../protocol.js';

/** The origin of the transactions in which a client's document takes what the relay sends. */
const FROM_RELAY = 'relay';
/** Number of changes after which {@link Relay.drain} gives up, because the clients keep answering each other. */
const MOST_PASSED = 200;

/** The collisions that a binding reported for one change of another client. */
export interface CollisionReport {
  collisions: Collision[];
  /** The Yjs client ids of the clients that made the other change. */
  by: number[];
}

/** A client of a {@link Relay}: a store, the kernel's managers over it, and a binding to the client's document. */
export interface RelayClient {
  /** The client's Yjs client id. */
  id: number;
  doc: Y.Doc;
  base: OxigraphRdfStore;
  store: ObservableRdfStore;
  binding: RdfYjsBinding;
  elements: OxigraphElementManager;
  views: OxigraphViewManager;
  relationships: OxigraphRelationshipManager;
  /** What the binding reported through `onCollisions`, oldest first. */
  reports: CollisionReport[];
  /** What the binding reported through `onRemoteChange`, oldest first. */
  remote: Array<{ change: StoreChange; by: number[] }>;
  /** Number of changes of this client that the server has taken. */
  sent: number;
  /** Returns the client's model as sorted N-Triples lines without the final dot. */
  keys(): string[];
}

/** What a test can set for a client of a relay. */
export interface RelayClientOptions {
  /** Whether the client's binding settles changes made at the same moment. True unless given. */
  settle?: boolean;
  /**
   * Whether the client's binding sends what the store changes in one run of the program as one change, as the
   * binding of a room connection does. A test then waits for the end of the run before it passes the change on.
   */
  gatherChanges?: boolean;
  /** The properties that take one value. The kernel's built-in rules unless given. */
  singleValued?: SingleValued;
}

/** What the relay keeps for a client besides what a test sees. */
interface Line {
  client: RelayClient;
  /** The client's changes that the server has not taken, oldest first. */
  waiting: Uint8Array[];
  connected: boolean;
}

export class Relay {
  /** The server's copy of the room's document. */
  readonly server = new Y.Doc();
  private readonly lines: Line[] = [];

  /** Makes a client with an empty model. It is in no room until it opens one or joins. */
  client(id: number, options: RelayClientOptions = {}): RelayClient {
    const doc = new Y.Doc();
    doc.clientID = id;
    const base = new OxigraphRdfStore();
    const store = new ObservableRdfStore(base);
    const reports: CollisionReport[] = [];
    const remote: RelayClient['remote'] = [];
    const { singleValued } = options;
    const binding = new RdfYjsBinding(store, doc, {
      settle: options.settle ?? true,
      ...(options.gatherChanges ? { gatherChanges: true } : {}),
      onCollisions: (collisions, by) => reports.push({ collisions: [...collisions], by: [...by] }),
      onRemoteChange: (change, by) => remote.push({ change, by: [...by] }),
      ...(singleValued ? { singleValued: () => singleValued } : {}),
    });
    const client: RelayClient = {
      id,
      doc,
      base,
      store,
      binding,
      elements: new OxigraphElementManager(store),
      views: new OxigraphViewManager(store),
      relationships: new OxigraphRelationshipManager(store),
      reports,
      remote,
      sent: 0,
      keys: () => modelQuads(store).map(quadKey).sort(),
    };
    const line: Line = { client, waiting: [], connected: true };
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== FROM_RELAY) line.waiting.push(update);
    });
    this.lines.push(line);
    return client;
  }

  /** Creates the room from a client's model, and gives the server all of it. */
  open(creator: RelayClient): void {
    creator.binding.start(INTENTS.create);
    this.drain();
    creator.sent = 0;
  }

  /** Gives a client the room as the server holds it, and starts the client's binding on it. */
  join(client: RelayClient): void {
    Y.applyUpdate(client.doc, Y.encodeStateAsUpdate(this.server), FROM_RELAY);
    client.binding.start(INTENTS.join);
  }

  /**
   * Lets the server take the oldest change of `from` that it has not taken, and send it to every connected client.
   * Returns false if `from` has no such change or is not connected.
   */
  pass(from: RelayClient): boolean {
    const line = this.lineOf(from);
    if (!line.connected) return false;
    const update = line.waiting.shift();
    if (!update) return false;
    this.take(from, update);
    return true;
  }

  /**
   * Passes changes on until no connected client has one waiting, taking one change of each client in turn.
   * Returns the number of changes that it passed on.
   */
  drain(): number {
    let passed = 0;
    for (let again = true; again; ) {
      again = false;
      for (const { client } of this.lines) {
        if (!this.pass(client)) continue;
        again = true;
        passed += 1;
        if (passed > MOST_PASSED) throw new Error(`The clients still answer each other after ${MOST_PASSED} changes.`);
      }
    }
    return passed;
  }

  /** Cuts a client's connection. The client's changes wait, and it receives none, until {@link mend}. */
  cut(client: RelayClient): void {
    this.lineOf(client).connected = false;
  }

  /**
   * Connects a client again, as the room connection and the server do it. The server says what it holds. The client
   * sends everything that the server lacks as one change, and then takes everything that it lacks itself as one change.
   * The server passes the client's change on after that.
   */
  mend(client: RelayClient): void {
    const line = this.lineOf(client);
    line.connected = true;
    const held = Y.encodeStateVector(this.server);
    client.binding.acknowledge(Y.decodeStateVector(held));
    const lacking = line.waiting.length > 0 ? Y.encodeStateAsUpdate(client.doc, held) : undefined;
    line.waiting.length = 0;
    Y.applyUpdate(client.doc, Y.encodeStateAsUpdate(this.server, Y.encodeStateVector(client.doc)), FROM_RELAY);
    if (lacking) this.take(client, lacking);
  }

  /** Stops every client's binding and frees its store. */
  close(): void {
    for (const { client } of this.lines) {
      client.binding.stop();
      client.base.dispose();
    }
  }

  private lineOf(client: RelayClient): Line {
    const line = this.lines.find((candidate) => candidate.client === client);
    if (!line) throw new Error('The client is not one of this relay.');
    return line;
  }

  /** The server takes a change of `from`, and sends it to every connected client, `from` included. */
  private take(from: RelayClient, update: Uint8Array): void {
    from.sent += 1;
    Y.applyUpdate(this.server, update);
    const holds = Y.parseUpdateMeta(update).to;
    for (const { client, connected } of this.lines) {
      if (!connected) continue;
      // The room connection reads a change that comes from the server before the client's document takes it.
      client.binding.acknowledge(holds);
      Y.applyUpdate(client.doc, update, FROM_RELAY);
    }
  }
}

/**
 * Returns the kernel's findings of references to something that a store's model does not have, each as the IRI that
 * refers and the property that it refers by. An example is a line that ends at a box which is gone.
 */
export function missingReferences(store: ObservableRdfStore): string[] {
  const engine = new ValidationEngine({ sparql: false });
  try {
    engine.setup({ shapes: [], hierarchy: [], outsideTypes: [], unqualifiedForms: [], tables: null });
    engine.load(encodeQuads(modelQuads(store)));
    // Only a finding about a reference has no shape.
    return engine
      .validate()
      .results.filter((result) => result.sourceShape === '')
      .map((result) => `${result.focusNode} ${result.resultPath}`);
  } finally {
    engine.dispose();
  }
}

/**
 * Returns a collision as one line of text, for a test to compare. Two examples:
 *
 * - `own deleted concept "Billing", renamed`
 * - `own overwritten box "Billing" on "Overview", moved, kept resized`
 */
export function sayCollision(collision: Collision): string {
  const { what } = collision;
  const ends = what.ends ? ` from "${what.ends[0]}" to "${what.ends[1]}"` : '';
  const view = what.view === undefined ? '' : ` on "${what.view}"`;
  const kept = collision.kept ? `, kept ${collision.kept}` : '';
  return `${collision.lost} ${collision.kind} ${what.is} "${what.label}"${ends}${view}, ${collision.did}${kept}`;
}
