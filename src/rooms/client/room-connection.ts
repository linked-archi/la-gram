/**
 * Creates or joins a collaboration room without using any part of la-gram's window.
 *
 * This module is the part of collaboration that every client of a room needs:
 *
 * - {@link RdfYjsBinding} keeps the model in the store equal to the room's Yjs document. Its header describes the
 *   shape of the document and the rule for conflicting edits.
 * - Hocuspocus carries the changes to and from the collaboration server.
 * - Yjs awareness tells each client who else is in the room: their name, colour, open view and selection.
 * - `../protocol.ts` describes what the client and the server say to each other besides Yjs's messages: the token
 *   that the client sends at every connection, the server's refusals, the messages about saved revisions, and those
 *   with which a client has the server delete its room.
 *
 * la-gram's own window (the canvas, the toolbar, the dialogs and the address bar) is handled in `start.ts`, which
 * creates and joins rooms through this module. Another editor that has only the kernel's `ObservableRdfStore` can
 * use rooms in the same way.
 *
 * For that reason this module and the binding import only the kernel, Yjs, n3, the Hocuspocus provider and
 * `../protocol.ts`, and nothing from the app (key design decision 134). `src/rooms/__tests__/room-boundary.test.ts`
 * checks the imports, and `__tests__/room-connection.test.ts` uses a room from Node, where there is no DOM.
 */

import * as Y from 'yjs';
import {
  HocuspocusProvider,
  MessageType,
  WebSocketStatus,
  type onCloseParameters,
  type onMessageParameters,
} from '@hocuspocus/provider';
import type { ObservableRdfStore, StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import type { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import {
  INTENTS,
  MESSAGES,
  PROTOCOL,
  REFUSALS,
  isRoomId,
  isStateVector,
  isUserName,
  readMessage,
  type CreatedMessage,
  type DeleteRoomMessage,
  type Refusal,
  type RefusalCode,
  type RoomIntent,
  type RoomToken,
  type SaveFailure,
  type StateVector,
} from '../protocol.js';
import { watchConnections } from './blocked-server.js';
import type { Collision } from './collisions.js';
import { RdfYjsBinding } from './rdf-yjs-binding.js';

/** Colours for collaborators. A client's colour is chosen by its Yjs client id. */
const PEER_COLORS = ['#e8710a', '#9334e6', '#12b5cb', '#d93025', '#188038', '#1a73e8', '#f538a0', '#795548'];

/**
 * Longest wait for the server's `room` message after the first sync, in milliseconds. A server that does not speak
 * protocol 2 accepts any token and never sends the message (key design decision 137).
 */
export const ROOM_MESSAGE_TIMEOUT_MS = 10_000;

/**
 * Wait, in milliseconds, before a client that lost its connection while it created a room asks the server again whether
 * it can go on.
 */
const CREATOR_RETRY_MS = 1_000;

/**
 * Longest wait for the server's answer to a request to delete the room, in milliseconds. The server first ends a save
 * of the room that has begun, which takes longest for a large model on a slow disk.
 */
export const DELETE_ROOM_TIMEOUT_MS = 30_000;

/**
 * The number that a Yjs sync message starts with, for the two kinds that this module reads. The package
 * `y-protocols` defines the numbers. Step 1 carries the state vector of the sender's document, which says how much
 * of each client's changes that document holds. An update carries changes.
 */
const SYNC = { step1: 0, update: 2 } as const;

/** The code with which a server closes a connection that sent it a larger message than it takes (RFC 6455). */
const MESSAGE_TOO_LARGE = 1009;

/** What a client says about itself to the others in the room. */
export interface PresenceState {
  /** The name of the client's person, and the colour in which the others show this person. */
  user: { name: string; color: string };
  /** IRI of the view that the client has open. Left out when no view is open. */
  viewIri?: string;
  /** IRIs of the concepts that the client has selected. Empty until the client has published a selection. */
  selection: string[];
}

/** The part of a client's presence that changes while it is in the room. */
export interface OwnPresence {
  /** IRI of the view the client has open, or `undefined` when no view is open. */
  viewIri: string | undefined;
  /** IRIs of the concepts the client has selected. */
  selection: string[];
}

/** One client in the room, as returned by {@link RoomConnection.presence}. `self` is true for this client. */
export type RoomPeer = PresenceState & { clientId: number; self: boolean };

/**
 * State of the connection to the collaboration server. `connected` means that the server has accepted the client and
 * that the store follows the room.
 */
export type RoomStatus = 'connecting' | 'connected' | 'disconnected';

/**
 * The values of {@link RoomChanges}. The module writes them in this statement alone, and uses them from here.
 * `saved` is also the type of a message of the protocol, and the client may write a value of the protocol nowhere
 * else, so that it cannot declare one again by mistake (`room-boundary.test.ts`).
 */
const CHANGES = { saved: 'saved', sent: 'sent', waiting: 'waiting' } as const;

/**
 * How far this client's own changes to the room's model have got (key design decision 156):
 *
 * - `saved`: the server has saved every one of them.
 * - `sent`: the server has acknowledged every one of them, and has not said yet that it has saved them all. The server
 *   saves a room shortly after its last change.
 * - `waiting`: the server has not acknowledged every one of them. The store holds them, and the client sends them again
 *   at its next connection.
 *
 * The model of a room that the client creates counts as a change of the client until the server has saved the room.
 * A change that the client makes while it has no connection stays `waiting` until the server has saved it, because
 * the client cannot tell when the server acknowledges a change that it sends over a later connection.
 */
export type RoomChanges = (typeof CHANGES)[keyof typeof CHANGES];

/** A room as the server describes it when it accepts the client. */
export interface RoomInfo {
  id: string;
  /** The room's name, shown beside its id. */
  name: string;
  /** The room's generation. Left out while the room is being created. */
  generation?: string;
  /** Number of the last saved revision. It is 0 while the room is being created. */
  revision: number;
  /** Set when the room's last save failed. */
  saveFailed?: SaveFailure;
  /**
   * True if the server deletes the room when a client that is in it asks for that, which
   * {@link RoomConnection.deleteRoom} does. Left out otherwise.
   */
  deletable?: boolean;
}

/** A revision of the room that the server has saved. */
export interface RoomRevision {
  generation: string;
  revision: number;
}

/** Why a client left a room that it did not ask to leave. */
export interface RoomRefusal extends Refusal {
  /**
   * True if the client held changes that the server had not saved. Those changes are still in the store, and the room
   * may not have them.
   */
  unsaved?: boolean;
  /**
   * Set if the client left because somebody who was in the room had the server delete it. The refusal's code is then
   * `room-missing`. `by` is the name that this person showed in the room, and is left out if the server passed none on.
   */
  deleted?: { by?: string };
}

/** The error with which {@link RoomConnection.deleteRoom} rejects. Its message says why the room is not deleted. */
export class DeleteRoomError extends Error {
  /**
   * True if the server wrote the message. A program that shows the message should say so, because the address of a
   * room can name anybody's server.
   */
  readonly fromServer: boolean;

  constructor(message: string, fromServer = false) {
    super(message);
    this.name = 'DeleteRoomError';
    this.fromServer = fromServer;
  }
}

/** Options for {@link joinRoom}. */
export interface RoomConnectionOptions {
  /** Address of the collaboration server, starting with `ws://` or `wss://`. */
  serverUrl: string;
  /** Id of the room. `newRoomId` makes one for a room to create. */
  room: string;
  /**
   * `create` makes a new room with the id and puts the store's model in it. `join` joins a room that has been
   * created, and the store takes the room's model (key design decision 136).
   */
  intent: RoomIntent;
  /** Name of the room to create, shown beside its id. Used with `create` only. Empty if left out. */
  name?: string;
  /** Name shown to the other clients in the room. {@link RoomConnection.setUserName} changes it later. */
  userName: string;
  /**
   * Open view and selection to publish as soon as the client joins. If left out, the client publishes only its
   * name and colour until {@link RoomConnection.publish} is called.
   */
  presence?: OwnPresence;
  /**
   * Returns the rules for properties that take one value, or one value per language. The binding asks at every
   * remote change. If left out, the binding uses the built-in rules.
   */
  singleValued?: () => SingleValued;
  /**
   * Called when the connection to the server changes state. The first call, with `connecting`, comes while
   * {@link joinRoom} still runs. Every other callback comes after it has returned.
   */
  onStatus?: (status: RoomStatus) => void;
  /** Called each time the server accepts the client, with what the room is. */
  onRoom?: (room: RoomInfo) => void;
  /**
   * Called when the server has accepted the client and the store has started to follow the room. It is called again
   * after each reconnect.
   *
   * `adopted` is true if the store's model changed to the room's, which happens only when the client joins a room
   * whose model differs from the store's. The caller then has to read the model again.
   *
   * `damaged` is true if the room that the client joins has a damaged line, so that the store's model lacks what that
   * line says. The caller must not add to the room or remove from it because of what the model lacks: the line is still
   * in the room, and can be corrected on the server.
   */
  onSynced?: (synced: { adopted: boolean; damaged: boolean }) => void;
  /** Called when the server has saved a revision of the room. */
  onSaved?: (saved: RoomRevision) => void;
  /** Called when the server could not save the room. The server tries again, and `onSaved` is called once it can. */
  onSaveFailed?: (failure: SaveFailure) => void;
  /** Called with the new value of {@link RoomConnection.changes} each time the value has changed. */
  onChanges?: (changes: RoomChanges) => void;
  /**
   * Called once if the client leaves the room without {@link RoomConnection.leave}: the server refused the client or
   * cut it off because of a message that was too large, the browser does not let the page connect to the server, or the
   * server did not send the `room` message within `roomMessageTimeout`. The store keeps the model it has.
   */
  onRefused?: (refusal: RoomRefusal) => void;
  /**
   * Called after a change made by other clients has been applied to the store. `change` also holds what this client
   * wrote to settle that change with changes of its own (see `onCollisions`).
   *
   * It is also called when the store takes the room's model, before `onSynced`. `by` is empty then.
   *
   * @param by The names that the people who made the change have shown in the room, each name once. A person whom this
   *   client never saw in the room has no name, so the list can be empty.
   */
  onRemoteChange?: (change: StoreChange, by: readonly string[]) => void;
  /**
   * Called when this client and another client changed the same thing at the same moment, and one of the two changes
   * was lost (key design decision 159). Each collision says what was changed, whose change was lost and what that
   * change did. The store holds the settled model by then, and `onRemoteChange` has been called for it.
   *
   * Only one of the two clients is told. The other one sees an ordinary change.
   *
   * @param by The names of the people who made the other change, as for `onRemoteChange`.
   */
  onCollisions?: (collisions: readonly Collision[], by: readonly string[]) => void;
  /** Called when the presence of any client in the room changes, including this client's own. */
  onPresence?: () => void;
  /**
   * Longest wait for the server to say which room this is, after a sync, in milliseconds. 10,000 by default
   * ({@link ROOM_MESSAGE_TIMEOUT_MS}).
   */
  roomMessageTimeout?: number;
  /**
   * Longest wait for the server's answer to {@link RoomConnection.deleteRoom}, in milliseconds. 30,000 by default
   * ({@link DELETE_ROOM_TIMEOUT_MS}).
   */
  deleteTimeout?: number;
}

/** A room that the client is in. */
export interface RoomConnection {
  /** Id of the room. */
  readonly room: string;
  /**
   * Name of the room as the server gives it. Until the server has accepted the client, the name given to create the
   * room, or `undefined` for a join.
   */
  readonly name: string | undefined;
  /** Publishes this client's open view and selection to the others. Does nothing after {@link leave}. */
  publish(presence: OwnPresence): void;
  /**
   * Changes the name that the other clients see for this client. They learn the new name at once, and the client keeps
   * its colour. Does nothing after {@link leave}.
   */
  setUserName(userName: string): void;
  /**
   * Returns the presence of every client in the room, including this one. A client that does not say its name is left
   * out. Returns an empty list after {@link leave}.
   */
  presence(): RoomPeer[];
  /**
   * Returns whether the store holds changes made in this client that the server has not reported saved. A room that
   * the client creates has unsaved changes until its first revision is saved.
   */
  unsaved(): boolean;
  /** How far this client's own changes have got. After {@link leave}, how far they had got by then. */
  readonly changes: RoomChanges;
  /** Stops following the room and closes the connection. The store keeps the model it has. Calling it again does nothing. */
  leave(): void;
  /**
   * Has the server delete the room, for everybody (key design decision 191). The server tells every client that is in
   * the room, ends their connections, and deletes everything that it keeps of the room. Each client keeps the model
   * that its store has. The other clients learn of the deletion through `onRefused`.
   *
   * Resolves once the server has deleted the room. This client is out of the room by then, as after {@link leave}, and
   * its `onRefused` is not called.
   *
   * Rejects with a {@link DeleteRoomError} if the room is not deleted, or if the client cannot tell whether it is. The
   * error's message is written for the person who asked:
   * - the client is not in the room, has no connection to it at the moment, or is still creating it;
   * - the server does not delete rooms for its clients ({@link RoomInfo.deletable} is not set);
   * - the server could not delete the room, and says why;
   * - the server did not answer within `deleteTimeout`;
   * - the client left the room before the server answered.
   *
   * In the last two cases the server may still delete the room. If it does while this client is in the room, the
   * client learns of it through `onRefused`, as the other clients do.
   *
   * A client that loses its connection goes on waiting for the answer, and connects again as usual. Its request may
   * have reached the server, or the lost connection may still deliver it, so the client does not send the request a
   * second time.
   *
   * A second call before the server has answered returns the promise of the first.
   */
  deleteRoom(): Promise<void>;
}

/** One Yjs document and its connection. A client that has to start over in a room starts a new session. */
interface Session {
  readonly doc: Y.Doc;
  readonly binding: RdfYjsBinding;
  provider: HocuspocusProvider;
  /** The client ids that the document has used for this client's own changes. Yjs may change a document's id. */
  readonly local: Set<number>;
  /**
   * The name that each other client last showed in the room, by its Yjs client id. A client's presence goes when the
   * client leaves, and all of it goes each time this client's connection ends. The name stays here, so that a change
   * which arrives later can still be given its person's name.
   */
  readonly names: Map<number, string>;
  /** Set when the current connection has synced. */
  synced: boolean;
  /** Set when the server has accepted the current connection and sent the `room` message. */
  accepted: boolean;
  /**
   * Whether the provider says that it is connected. It says so from the server's first message on a socket until that
   * socket closes, and sends a change at once only in that time.
   */
  online: boolean;
  /** Number of this client's messages with changes that the server has not acknowledged, as the provider counts them. */
  unacknowledged: number;
  /**
   * Set when a change of this client has to reach the server over a later connection: the change was made while the
   * socket was not open, or the socket closed before the server had acknowledged the change. Cleared once the server
   * has saved every change of this client.
   *
   * While it is set, `unacknowledged` cannot say that the server has every change. At a new connection the provider
   * sets its count to one, for the message in which the client sends everything that the server lacks. The provider
   * also sends the messages that it could not send before, and the server acknowledges each of them. So the count can
   * reach zero before the server has acknowledged the last message.
   */
  late: boolean;
  /** Timer of the wait for the `room` message. */
  timer?: ReturnType<typeof setTimeout>;
  /** Timer of the wait before the client asks the server again. */
  retry?: ReturnType<typeof setTimeout>;
  /**
   * Set once the server has said that it has deleted the room. The server ends the connection next, which is then no
   * lost connection to report.
   */
  ended?: boolean;
}

/** A request to delete the room that the server has not answered yet. */
interface Deletion {
  /** The number that the client gave the request, which the server repeats if it answers that the room is not deleted. */
  readonly request: number;
  /** What `deleteRoom` returned for the request. */
  readonly promise: Promise<void>;
  resolve(): void;
  reject(reason: DeleteRoomError): void;
  /** Timer of the wait for the server's answer. */
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Returns a document's state vector as the messages carry it. */
function vectorOf(doc: Y.Doc): StateVector {
  return Object.fromEntries([...Y.decodeStateVector(Y.encodeStateVector(doc))].map(([client, clock]) => [String(client), clock]));
}

/**
 * Returns what a client says about itself, from its Yjs awareness state, or `undefined` if it does not say its name.
 *
 * Awareness passes on whatever a client publishes, so each part is checked here. A client also publishes its name
 * before the rest: la-gram publishes its view and its selection only once it has the room's model.
 */
function readPresence(state: Record<string, unknown> | undefined): PresenceState | undefined {
  const user = state?.user as Partial<Record<'name' | 'color', unknown>> | null | undefined;
  if (typeof user?.name !== 'string') return undefined;
  return {
    user: { name: user.name, color: typeof user.color === 'string' ? user.color : PEER_COLORS[0]! },
    ...(typeof state?.viewIri === 'string' ? { viewIri: state.viewIri } : {}),
    selection: Array.isArray(state?.selection) ? state.selection.filter((iri) => typeof iri === 'string') : [],
  };
}

/**
 * Returns whether a room server can have this address, which is a URL that starts with `ws://` or `wss://`.
 *
 * Newer browsers and Node.js also open a WebSocket at an `https://` address. Older browsers do not, so such an address
 * does not count as a server's.
 */
export function isServerUrl(address: string): boolean {
  try {
    return ['ws:', 'wss:'].includes(new URL(address).protocol);
  } catch {
    return false;
  }
}

const CODES: readonly string[] = Object.values(REFUSALS);

/** Reads the reason that the server gave for refusing the client. */
function readRefusal(reason: string): Refusal {
  const message = readJson(reason);
  if (typeof message?.code === 'string' && typeof message.message === 'string') {
    return {
      // A newer server can refuse a client for a reason that this client does not know. The server's words explain it
      // (key design decision 185).
      code: CODES.includes(message.code) ? (message.code as RefusalCode) : REFUSALS.unknown,
      message: message.message,
      ...(Array.isArray(message.protocols) ? { protocols: message.protocols.filter(Number.isInteger) as number[] } : {}),
      ...(typeof message.generation === 'string' ? { generation: message.generation } : {}),
    };
  }
  // A server that does not speak protocol 2 may refuse a token with a reason of its own.
  return { code: REFUSALS.protocol, message: `The server refused the connection: ${reason}` };
}

function readJson(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Creates or joins the room `options.room` on the server `options.serverUrl`. Once the server has accepted the client
 * and the first sync is done, every change to the model in `store` is sent to the room, and every change from the
 * room is applied to `store`.
 *
 * A store can follow only one room at a time, so the caller must leave the previous room first.
 *
 * Throws if `options.room` is not a room id (`isRoomId`), or if `options.serverUrl` cannot be a server's address
 * ({@link isServerUrl}).
 */
export function joinRoom(store: ObservableRdfStore, options: RoomConnectionOptions): RoomConnection {
  const timeout = options.roomMessageTimeout ?? ROOM_MESSAGE_TIMEOUT_MS;
  const deleteTimeout = options.deleteTimeout ?? DELETE_ROOM_TIMEOUT_MS;
  /** What the client asks for at its next connection. A client that created the room joins it once it is saved. */
  let intent: RoomIntent = options.intent;
  /** Whether the server has accepted this client as the room's creator, and has not said yet that the room is saved. */
  let creating = false;
  /** The room's generation, once the server has said it. */
  let generation: string | undefined;
  /** The state vector of the room's last saved revision. */
  let savedVector: StateVector = {};
  let name = intent === INTENTS.create ? (options.name ?? '') : undefined;
  let own = options.presence;
  let userName = options.userName;
  let status: RoomStatus | undefined;
  let left = false;
  /** Whether the client has had a connection to the server, so that the browser does let the page connect to it. */
  let reached = false;
  /**
   * Whether the last start of the binding failed for a client that joins. The store can have taken the room's model
   * before the failure, so the next call of `onSynced` says that the model changed.
   */
  let unreported = false;
  /** Whether the binding has started, so that the room's document holds this client's model, or the store the room's. */
  let started = false;
  /**
   * The value of `changes` that the caller knows. A client that creates the room starts with its whole model to send,
   * and a client that joins starts with no change of its own.
   */
  let told: RoomChanges = options.intent === INTENTS.create ? CHANGES.waiting : CHANGES.saved;
  let color: string | undefined;
  let session: Session;
  /** Whether the server has said that it deletes the room for a client that asks. */
  let deletable = false;
  /** The client's request to delete the room, until the server has answered it. */
  let deletion: Deletion | undefined;
  /** How many times the client has asked the server to delete the room. The last request has this number. */
  let requests = 0;

  const report = (next: RoomStatus): void => {
    if (left || next === status) return;
    status = next;
    options.onStatus?.(next);
  };

  /** The token, read again at each connection, so that it says what the client knows then (key design decision 137). */
  const token = (): string => {
    const value: RoomToken = {
      protocol: PROTOCOL,
      intent,
      ...(intent === INTENTS.create ? { name: options.name ?? '', triples: store.modelSize() } : {}),
      ...(generation !== undefined ? { generation } : {}),
    };
    return JSON.stringify(value);
  };

  const onChange = () => options.onPresence?.();

  const publishTo = (s: Session, presence: OwnPresence): void => {
    s.provider.awareness?.setLocalStateField('viewIri', presence.viewIri);
    s.provider.awareness?.setLocalStateField('selection', presence.selection);
  };

  /**
   * Makes this client and the others see each other again as soon as this client has a new connection.
   *
   * Yjs awareness counts the changes of each client's presence, and takes a presence only if its count is higher than
   * the last one it had from that client. When a connection ends, the server drops this client's presence and this
   * client drops the others', but both keep the counts. At the next connection each sends what the other has had
   * before, with the same counts, so neither takes it. A client would then be missing until its presence changes or is
   * renewed, up to 18 seconds later, and in that time its selection would lock nothing (key design decision 158).
   *
   * So this client forgets the others' counts, and sends its own presence with a higher count.
   */
  const showAgain = (s: Session): void => {
    const { awareness } = s.provider;
    if (!awareness) return;
    for (const client of [...awareness.meta.keys()]) {
      if (client !== awareness.clientID) awareness.meta.delete(client);
    }
    awareness.setLocalState(awareness.getLocalState());
  };

  const unsaved = (): boolean => {
    // The binding writes a change of the store into the document at the end of the run that made it. Until then the
    // change is in the store alone.
    if (session.binding.changesWaiting > 0) return true;
    const vector = Y.decodeStateVector(Y.encodeStateVector(session.doc));
    return [...session.local].some((client) => (vector.get(client) ?? 0) > (savedVector[String(client)] ?? 0));
  };

  const changes = (): RoomChanges => {
    // The room has nothing of the model of a client that creates it until the binding has put the model in the room's
    // document. From then on the document holds a change of this client, whatever the model holds, because the
    // binding sets the client's mark with it.
    if (options.intent === INTENTS.create && !started) return CHANGES.waiting;
    if (!unsaved()) return CHANGES.saved;
    // A change that the binding has not written into the document cannot have been sent.
    if (session.binding.changesWaiting > 0) return CHANGES.waiting;
    return session.late || session.unacknowledged > 0 ? CHANGES.waiting : CHANGES.sent;
  };

  /** Calls `onChanges` if `changes` has another value than the caller knows. */
  const tell = (): void => {
    if (left) return;
    const next = changes();
    if (next === told) return;
    told = next;
    options.onChanges?.(next);
  };

  const close = (s: Session): void => {
    clearTimeout(s.timer);
    clearTimeout(s.retry);
    s.binding.stop();
    s.provider.awareness?.off('change', onChange);
    s.provider.destroy();
    s.doc.destroy();
  };

  /**
   * Ends the wait for the server's answer to a request to delete the room: with the reason for which the room is not
   * deleted, or without one once the room is deleted. Does nothing if the client waits for no such answer.
   */
  const settle = (error?: DeleteRoomError): void => {
    const waiting = deletion;
    if (!waiting) return;
    deletion = undefined;
    clearTimeout(waiting.timer);
    if (error) waiting.reject(error);
    else waiting.resolve();
  };

  const leave = (): void => {
    if (left) return;
    left = true;
    watch.stop();
    close(session);
    // The server may still delete the room, and this client would not hear of it.
    if (deletion) {
      settle(new DeleteRoomError('The room was left before the server answered, so it is not known whether the room is deleted.'));
    }
  };

  const leaveWith = (refusal: RoomRefusal): void => {
    if (left) return;
    const allSaved = changes() === CHANGES.saved;
    leave();
    options.onRefused?.({ ...refusal, ...(allSaved ? {} : { unsaved: true }) });
  };

  /**
   * Leaves a room that the server has deleted (key design decision 191). The client that asked for the deletion
   * learns of it from `deleteRoom`, and every other client from `onRefused`.
   *
   * @param by The name that the person who deleted the room showed in the room, if the server passed one on.
   */
  const leaveDeleted = (by?: string): void => {
    if (deletion) {
      const waiting = deletion;
      deletion = undefined;
      clearTimeout(waiting.timer);
      leave();
      waiting.resolve();
      return;
    }
    leaveWith({
      code: REFUSALS.roomMissing,
      message: `${by ?? 'Somebody'} deleted the room.`,
      deleted: by ? { by } : {},
    });
  };

  /**
   * Returns whether the provider's socket is open. The provider keeps a message that it is given while its socket is
   * not open, and sends the message once it has connected again, however much later that is.
   */
  const socketIsOpen = (s: Session): boolean =>
    s.provider.configuration.websocketProvider.webSocket?.readyState === WebSocket.OPEN;

  const deleteRoom = (): Promise<void> => {
    if (deletion) return deletion.promise;
    // The client asks only over a socket that is open, so that the provider never keeps the request for a later
    // connection. A client can still count as accepted while its socket is closing: the provider closes a socket over
    // which it has heard nothing for a while, and reports the end of the connection only once the socket has closed.
    const reason = left
      ? 'The room has been left, so it cannot be deleted from here.'
      : !session.accepted || !socketIsOpen(session)
        ? 'There is no connection to the room at the moment.'
        : intent === INTENTS.create
          ? 'The room is being created, so the server has nothing to delete yet.'
          : !deletable
            ? 'The server does not delete a room for the people in it.'
            : undefined;
    if (reason) return Promise.reject(new DeleteRoomError(reason));
    let resolve: () => void = () => undefined;
    let reject: (reason: DeleteRoomError) => void = () => undefined;
    const promise = new Promise<void>((done, failed) => {
      resolve = done;
      reject = failed;
    });
    const timer = setTimeout(() => {
      const waited = `The server has not answered within ${deleteTimeout / 1000} s`;
      settle(new DeleteRoomError(`${waited}, so it is not known whether the room is deleted.`));
    }, deleteTimeout);
    const request = ++requests;
    deletion = { request, promise, resolve, reject, timer };
    const message: DeleteRoomMessage = { type: MESSAGES.deleteRoom, request, ...(isUserName(userName) ? { by: userName } : {}) };
    session.provider.sendStateless(JSON.stringify(message));
    return promise;
  };

  /** Starts the binding once the current connection has synced and the server has sent the `room` message. */
  const ready = (s: Session): void => {
    if (!s.synced) return;
    if (!s.accepted) {
      s.timer ??= setTimeout(() => {
        if (s !== session) return;
        leaveWith({
          code: REFUSALS.protocol,
          message: `The server did not say which room this is within ${timeout / 1000} s, so it does not speak protocol ${PROTOCOL}.`,
        });
      }, timeout);
      return;
    }
    clearTimeout(s.timer);
    s.timer = undefined;
    let adopted: boolean;
    try {
      adopted = s.binding.start(intent) || unreported;
      unreported = false;
    } catch (err) {
      unreported = intent === INTENTS.join;
      throw err;
    }
    started = true;
    tell();
    // A client that creates the room says so at each connection until the room is saved. The server forgets a room
    // that is being created when its creator's connection ends (key design decision 136).
    if (intent === INTENTS.create) {
      const created: CreatedMessage = { type: MESSAGES.created, stateVector: vectorOf(s.doc) };
      s.provider.sendStateless(JSON.stringify(created));
    }
    report('connected');
    options.onSynced?.({ adopted, damaged: s.binding.damaged });
  };

  /** Handles a message of the protocol (key design decisions 137 and 141). */
  const received = (s: Session, payload: string): void => {
    const message = readMessage(payload);
    if (message?.type === MESSAGES.room) {
      const { id, revision, stateVector } = message;
      if (typeof id !== 'string' || typeof message.name !== 'string' || typeof revision !== 'number' || !isStateVector(stateVector)) return;
      const failure = readSaveFailure(message.saveFailed);
      const room: RoomInfo = {
        id,
        name: message.name,
        ...(typeof message.generation === 'string' ? { generation: message.generation } : {}),
        revision,
        ...(failure ? { saveFailed: failure } : {}),
        ...(message.deletable === true ? { deletable: true } : {}),
      };
      name = room.name;
      if (room.generation !== undefined) generation = room.generation;
      savedVector = stateVector;
      if (!unsaved()) s.late = false;
      s.accepted = true;
      creating = intent === INTENTS.create;
      deletable = room.deletable === true;
      // A client that waits for the answer to its request to delete the room goes on waiting. This message says that
      // the client has connected again and that the room is there, but the server may still get the request, because
      // the connection that the client has lost can deliver the request late.
      options.onRoom?.(room);
      tell();
      ready(s);
    } else if (message?.type === MESSAGES.saved) {
      const { revision, stateVector } = message;
      if (typeof message.generation !== 'string' || typeof revision !== 'number' || !isStateVector(stateVector)) return;
      generation = message.generation;
      savedVector = stateVector;
      if (!unsaved()) s.late = false;
      // The room exists once its first revision is saved, so a client that created it joins it from then on.
      intent = INTENTS.join;
      creating = false;
      options.onSaved?.({ generation: message.generation, revision });
      tell();
    } else if (message?.type === MESSAGES.saveFailed) {
      const failure = readSaveFailure(message);
      if (failure) options.onSaveFailed?.(failure);
    } else if (message?.type === MESSAGES.roomDeleted) {
      s.ended = true;
      const by = isUserName(message.by) ? message.by.trim() : undefined;
      // Outside the provider's own call, as after a refusal.
      setTimeout(() => {
        if (s === session && !left) leaveDeleted(by);
      }, 0);
    } else if (message?.type === MESSAGES.deleteFailed) {
      // The answer to an earlier request, for which the client has stopped waiting, says nothing about the request
      // that the client waits for now.
      if (!deletion || message.request !== deletion.request) return;
      const reason = typeof message.message === 'string' && message.message.trim() ? message.message : 'The server gave no reason.';
      settle(new DeleteRoomError(reason, true));
    }
  };

  /**
   * Reads a message of the server, before the provider applies it, for how much the server holds of this client's
   * changes, and tells the binding. The binding settles a change of another client with those of its own changes that
   * the server did not hold when it took the other's, so it has to know which those are (key design decision 159).
   *
   * - At each connection the server sends the state vector of its document.
   * - The server sends each change that it takes to every client in the room, the client that made the change
   *   included. So a change of this client comes back before any change that the server took after it.
   */
  const heard = (s: Session, message: onMessageParameters['message']): void => {
    if (s.binding.changesInFlight === 0) return;
    try {
      // A message starts with the name of its document. This connection has one document.
      message.readVarString();
      if (message.readVarUint() !== MessageType.Sync) return;
      const kind: number = message.readVarUint();
      if (kind === SYNC.step1) s.binding.acknowledge(Y.decodeStateVector(message.readVarUint8Array()));
      else if (kind === SYNC.update) s.binding.acknowledge(Y.parseUpdateMeta(message.readVarUint8Array()).to);
    } catch {
      // The provider reads the message after this, and reports a message that cannot be read.
    }
  };

  /** Sends the client's token again over the connection that is open, and then the document, as at a new connection. */
  const askAgain = (s: Session): void => {
    void s.provider.sendToken().then(() => {
      if (s === session && !left) s.provider.startSync();
    });
  };

  /**
   * Handles a refusal of the client that is creating the room and lost its connection before the server said that the
   * room is saved. The room is this client's own, because it made the room's id, so the client goes on instead of
   * leaving (key design decision 152). Returns whether it does.
   */
  const goesOnCreating = (code: RefusalCode): boolean => {
    if (!creating) return false;
    if (code === REFUSALS.roomExists) {
      // The room has been saved, or is about to be.
      intent = INTENTS.join;
      askAgain(session);
      return true;
    }
    if (code === REFUSALS.roomMissing) {
      // The room is not saved yet, and the server takes the client's lost connection for one that is still open. It
      // saves the room, or notices that the connection has ended and accepts the client as the creator again.
      intent = INTENTS.create;
      const s = session;
      s.retry = setTimeout(() => {
        if (s === session && !left) askAgain(s);
      }, CREATOR_RETRY_MS);
      return true;
    }
    return false;
  };

  const refused = (reason: string): void => {
    const refusal = readRefusal(reason);
    // The client lost its connection after it had asked the server to delete the room, and the server has deleted it.
    if (deletion && refusal.code === REFUSALS.roomMissing) return leaveDeleted();
    if (goesOnCreating(refusal.code)) return;
    if (refusal.code !== REFUSALS.generation || unsaved()) return leaveWith(refusal);
    // The room has a new generation since this client was last in it (key design decision 140). The server saved
    // everything that this client changed, so the client joins again with a new document, and takes the room's model
    // as any join does.
    close(session);
    generation = undefined;
    savedVector = {};
    open();
    tell();
  };

  /**
   * Leaves the room after the server closed the connection because of a message that was too large. The provider would
   * connect again and send the same message again, about once a second and for ever (key design decision 185).
   */
  const cutOff = (): void => {
    leaveWith({
      code: REFUSALS.tooLarge,
      message: `The ${intent === INTENTS.create ? 'model' : 'change'} is larger than the server takes.`,
    });
  };

  const open = (): void => {
    const doc = new Y.Doc();
    color ??= PEER_COLORS[doc.clientID % PEER_COLORS.length];
    /** Returns the names of the clients with these Yjs client ids, each name once, without the clients that showed none. */
    const namesOf = (clients: readonly number[]): string[] => [
      ...new Set(clients.map((client) => s.names.get(client)).filter((name): name is string => name !== undefined)),
    ];
    const binding = new RdfYjsBinding(store, doc, {
      // Every client of a room settles. Of two clients that change the same thing at the same moment, the one whose
      // change the server takes second has to, and either can be that one (key design decision 159).
      settle: true,
      // A gesture of a person is several changes of the store. The room gets it as one, so that the others never
      // have half of it, and a client that settles compares whole gestures.
      gatherChanges: true,
      // The provider reports a change once it is in the document. The person's change counts from the moment that it
      // is made, and a run that leaves the model as it was puts nothing in the document.
      onWaiting: () => {
        if (s === session) tell();
      },
      ...(options.singleValued ? { singleValued: options.singleValued } : {}),
      onRemoteChange: (change, by) => options.onRemoteChange?.(change, namesOf(by)),
      onCollisions: (collisions, by) => options.onCollisions?.(collisions, namesOf(by)),
    });
    const s: Session = {
      doc,
      binding,
      local: new Set(),
      names: new Map(),
      synced: false,
      accepted: false,
      online: false,
      unacknowledged: 0,
      late: false,
    } as Session;
    session = s;
    doc.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.local) s.local.add(doc.clientID);
    });
    // The provider can only keep a change that is made without an open socket for its next connection. This handler is
    // registered before the provider's own, so `late` is set when the provider reports that it counts the change.
    doc.on('update', (_update: Uint8Array, _origin: unknown, _doc: Y.Doc, tr: Y.Transaction) => {
      if (tr.local && !s.online) s.late = true;
    });
    s.provider = new HocuspocusProvider({
      url: options.serverUrl,
      name: options.room,
      document: doc,
      token,
      WebSocketPolyfill: watch.WebSocket,
      onStatus: ({ status: next }) => {
        if (s !== session || s.ended) return;
        if (next !== WebSocketStatus.Connected) {
          s.synced = false;
          s.accepted = false;
          clearTimeout(s.timer);
          s.timer = undefined;
          // The provider sends the token itself at the next connection.
          clearTimeout(s.retry);
          // The server may not have received a change that it has not acknowledged. It forgets a room that is being
          // created when its creator's connection ends, and with the room every change (key design decision 136).
          if (s.online && (s.unacknowledged > 0 || creating)) s.late = true;
        }
        s.online = next === WebSocketStatus.Connected;
        reached ||= s.online;
        if (s.online) showAgain(s);
        report(next === WebSocketStatus.Disconnected ? 'disconnected' : 'connecting');
        tell();
      },
      onUnsyncedChanges: ({ number }) => {
        if (s !== session) return;
        s.unacknowledged = number;
        tell();
      },
      onSynced: () => {
        if (s !== session) return;
        s.synced = true;
        ready(s);
      },
      onStateless: ({ payload }) => {
        if (s === session) received(s, payload);
      },
      onAuthenticationFailed: ({ reason }) => {
        // The provider keeps its socket open after a refusal. It is closed after the provider has handled the
        // message, outside the provider's own call.
        setTimeout(() => {
          if (s === session && !left) refused(reason);
        }, 0);
      },
    });
    // Registered on the provider itself. A handler in the options would also be called by the provider's socket, with
    // the socket's own event, which has no message to read.
    s.provider.on('message', ({ message }: onMessageParameters) => {
      if (s === session) heard(s, message);
    });
    s.provider.on('close', ({ event }: onCloseParameters) => {
      if (event.code !== MESSAGE_TOO_LARGE) return;
      // Outside the provider's own call, as after a refusal.
      setTimeout(() => {
        if (s === session && !left) cutOff();
      }, 0);
    });
    // Publish this client's name, colour, view and selection before listening for presence changes.
    // Otherwise `onPresence` would be called for the client's own first values.
    s.provider.awareness?.setLocalStateField('user', { name: userName, color });
    if (own) publishTo(s, own);
    s.provider.awareness?.on('change', onChange);
    s.provider.awareness?.on('change', ({ added, updated }: { added: number[]; updated: number[] }) => {
      const states = s.provider.awareness?.getStates();
      for (const client of [...added, ...updated]) {
        const name = readPresence(states?.get(client))?.user.name;
        if (name) s.names.set(client, name);
      }
    });
  };

  if (!isRoomId(options.room)) {
    // The server refuses such an id too. Refusing it here keeps the client from connecting at all.
    throw new Error(`"${options.room}" is not a room id.`);
  }
  if (!isServerUrl(options.serverUrl)) {
    // The provider would try such an address again and again, and report nothing.
    throw new Error(
      `"${options.serverUrl}" is not the address of a room server. The address has to start with ws:// or wss://, as in ws://localhost:1234.`,
    );
  }
  const watch = watchConnections(options.serverUrl, (refusal) => {
    // The first try is made while `joinRoom` still runs. The refusal is reported once the caller has the connection.
    setTimeout(() => {
      // A client that has been connected goes on trying, because it may hold changes that the room does not have yet.
      if (!reached) leaveWith(refusal);
    }, 0);
  });
  open();

  return {
    room: options.room,
    get name() {
      return name;
    },
    publish: (presence) => {
      if (left) return;
      own = presence;
      publishTo(session, presence);
    },
    setUserName: (next) => {
      if (left || next === userName) return;
      // Kept for the next document too: a client that has to start over in the room publishes its name again.
      userName = next;
      session.provider.awareness?.setLocalStateField('user', { name: userName, color });
    },
    presence: () => {
      const awareness = session.provider.awareness;
      // After leaving, the old awareness object still lists the other clients, so return an empty list explicitly.
      if (left || !awareness) return [];
      return [...awareness.getStates()].flatMap(([clientId, state]) => {
        const presence = readPresence(state);
        return presence ? [{ ...presence, clientId, self: clientId === awareness.clientID }] : [];
      });
    },
    unsaved,
    get changes() {
      return changes();
    },
    leave,
    deleteRoom,
  };
}

/** Returns the failed save that a part of a message describes, or `undefined` if it does not describe one. */
function readSaveFailure(value: unknown): SaveFailure | undefined {
  const { since, code, message } = (value ?? {}) as Record<string, unknown>;
  if (typeof since !== 'string' || typeof code !== 'string') return undefined;
  return { since, code, ...(typeof message === 'string' ? { message } : {}) };
}
