/**
 * Joins a collaboration room without using any part of la-gram's window.
 *
 * This module is the part of collaboration that every client of a room needs:
 *
 * - {@link RdfYjsBinding} keeps the model in the store equal to the room's Yjs document. Its header describes the
 *   shape of the document and the rule for conflicting edits.
 * - Hocuspocus carries the changes to and from the collaboration server.
 * - Yjs awareness tells each client who else is in the room: their name, colour, open view and selection.
 *
 * la-gram's own window (the canvas, the toolbar, the dialogs and the address bar) is handled in `start.ts`, which
 * joins a room through this module. Another editor that has only the kernel's `ObservableRdfStore` can join the
 * same room in the same way.
 *
 * For that reason this module and the binding import only the kernel, Yjs, n3, the Hocuspocus provider and
 * `../protocol.ts`, and nothing from the app (key design decision 134). `src/rooms/__tests__/room-boundary.test.ts`
 * checks the imports, and `__tests__/room-connection.test.ts` joins a room from Node, where there is no DOM.
 */

import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import type { ObservableRdfStore, StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import type { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { RdfYjsBinding, type SeedPolicy } from './rdf-yjs-binding.js';

/** Colours for collaborators. A client's colour is chosen by its Yjs client id. */
const PEER_COLORS = ['#e8710a', '#9334e6', '#12b5cb', '#d93025', '#188038', '#1a73e8', '#f538a0', '#795548'];

/** The presence information that a client publishes about itself to the others in the room. */
export interface PresenceState {
  user: { name: string; color: string };
  viewIri?: string;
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

/** State of the connection to the collaboration server. */
export type RoomStatus = 'connecting' | 'connected' | 'disconnected';

/** Options for {@link joinRoom}. */
export interface RoomConnectionOptions {
  /** Address of the collaboration server, starting with `ws://` or `wss://`. */
  serverUrl: string;
  /** Name of the room to join. */
  room: string;
  /** Name shown to the other clients in the room. */
  userName: string;
  /** Decides which model is kept at the first sync, the store's or the room's. The default is `'prefer-room'`. */
  policy?: SeedPolicy;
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
  /** Called when the connection to the server changes state. */
  onStatus?: (status: RoomStatus) => void;
  /**
   * Called when the client has received the room's content and the store has started to follow the room. It is
   * called again after each reconnect.
   *
   * `adopted` is true if the room already held a model and the policy is `'prefer-room'`. The room's model then
   * replaced the model in the store, so the caller has to read the model again.
   */
  onSynced?: (synced: { adopted: boolean }) => void;
  /** Called after a change made by another client has been applied to the store. */
  onRemoteChange?: (change: StoreChange) => void;
  /** Called when the presence of any client in the room changes, including this client's own. */
  onPresence?: () => void;
}

/** A joined room. */
export interface RoomConnection {
  /** Name of the joined room. */
  readonly room: string;
  /** Publishes this client's open view and selection to the others. Does nothing after {@link leave}. */
  publish(presence: OwnPresence): void;
  /** Returns the presence of every client in the room, including this one. Returns an empty list after {@link leave}. */
  presence(): RoomPeer[];
  /** Stops following the room and closes the connection. The store keeps the model it has. Calling it again does nothing. */
  leave(): void;
}

/**
 * Joins the room `options.room` on the server `options.serverUrl`. After the first sync, every change to the model
 * in `store` is sent to the room, and every change from the room is applied to `store`.
 *
 * A store can follow only one room at a time, so the caller must leave the previous room first.
 */
export function joinRoom(store: ObservableRdfStore, options: RoomConnectionOptions): RoomConnection {
  const policy = options.policy ?? 'prefer-room';
  const doc = new Y.Doc();
  const color = PEER_COLORS[doc.clientID % PEER_COLORS.length];
  const binding = new RdfYjsBinding(store, doc, {
    ...(options.singleValued ? { singleValued: options.singleValued } : {}),
    ...(options.onRemoteChange ? { onRemoteChange: options.onRemoteChange } : {}),
  });
  let left = false;

  const provider = new HocuspocusProvider({
    url: options.serverUrl,
    name: options.room,
    document: doc,
    onStatus: ({ status }: { status: string }) => {
      options.onStatus?.(status === 'connected' ? 'connected' : status === 'connecting' ? 'connecting' : 'disconnected');
    },
    onSynced: () => {
      if (left) return;
      const hadRoomContent = binding.triples.size > 0;
      binding.start(policy);
      options.onSynced?.({ adopted: hadRoomContent && policy === 'prefer-room' });
    },
  } as ConstructorParameters<typeof HocuspocusProvider>[0]);

  const publish = (presence: OwnPresence) => {
    if (left) return;
    provider.awareness?.setLocalStateField('viewIri', presence.viewIri);
    provider.awareness?.setLocalStateField('selection', presence.selection);
  };
  const onChange = () => options.onPresence?.();

  // Publish this client's name, colour, view and selection before listening for presence changes.
  // Otherwise `onPresence` would be called for the client's own first values.
  provider.awareness?.setLocalStateField('user', { name: options.userName, color });
  if (options.presence) publish(options.presence);
  provider.awareness?.on('change', onChange);

  return {
    room: options.room,
    publish,
    presence: () => {
      const awareness = provider.awareness;
      // After leaving, the old awareness object still lists the other clients, so return an empty list explicitly.
      if (left || !awareness) return [];
      return [...awareness.getStates()].map(([clientId, state]) => ({
        ...(state as PresenceState),
        clientId,
        self: clientId === awareness.clientID,
      }));
    },
    leave: () => {
      if (left) return;
      left = true;
      binding.stop();
      provider.awareness?.off('change', onChange);
      provider.destroy();
      doc.destroy();
    },
  };
}
