/**
 * Collaboration in la-gram's window: join a room, keep the model in sync, show who is here.
 *
 * ```
 * ?room=shop            join room "shop" on ws://localhost:1234
 * ?room=shop&ws=wss://… another server
 * ?room=shop&user=Ana   the name the others see
 * ```
 *
 * Without `?room`, nothing connects; the toolbar's "Share" asks for a room
 * name, puts it in the URL and joins — pushing the current model into the room
 * when the room is new, or taking the room's model when it already has one.
 *
 * The pieces:
 *
 * - `src/rooms/client/room-connection.ts` joins the room and uses no part of this window (key design decision 134).
 *   It keeps the store's default graph and the room's Y.Doc equal through `RdfYjsBinding`, whose header describes the
 *   document shape and the conflict rule. It publishes each client's name, colour, open view and selection through
 *   Yjs *awareness*. Hocuspocus is the transport. The server is in `src/rooms/server/`, and
 *   `server/collab-server.mjs` starts it.
 * - This module is the window's part. It reads the room from the address bar, handles the toolbar's "Share" and
 *   its indicator, and highlights and locks on this canvas what the others have selected, so that two people do
 *   not drag the same box.
 */

import type { App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import type { SeedPolicy } from '../rooms/client/rdf-yjs-binding.js';
import { joinRoom, type PresenceState, type RoomConnection } from '../rooms/client/room-connection.js';
import { domDialogs } from '../ui/dialogs.js';

export type { PresenceState } from '../rooms/client/room-connection.js';

/** Default collaboration server. */
export const DEFAULT_COLLAB_SERVER = 'ws://localhost:1234';

/** CSS marker for concepts another collaborator has selected. */
export const REMOTE_SELECTION_MARKER = 'la-remote-selected';

/** Options for {@link startCollaboration}. */
export interface CollaborationOptions {
  room?: string;
  serverUrl?: string;
  userName?: string;
}

/** Handle on the running collaboration. */
export interface Collaboration {
  isConnected(): boolean;
  /** Join a room (the "Share" action). */
  join(room: string, policy?: SeedPolicy): void;
  leave(): void;
  room(): string | undefined;
  /** What every connected client (this one included) currently publishes. */
  presence(): Array<PresenceState & { clientId: number; self: boolean }>;
}

/** Wire collaboration into a mounted app. Connects only when a room is given or chosen. */
export function startCollaboration(app: App, ui: MountedUi, options: CollaborationOptions = {}): Collaboration {
  const { eventBus } = app.components;
  const store = app.components.store;
  const serverUrl = options.serverUrl ?? DEFAULT_COLLAB_SERVER;
  const userName = options.userName ?? `Guest ${Math.floor(Math.random() * 900 + 100)}`;

  let connection: RoomConnection | null = null;
  let currentRoom: string | undefined;
  let status: 'off' | 'connecting' | 'connected' | 'disconnected' = 'off';
  let selection: string[] = [];

  const setIndicator = (peers: Array<{ name: string; color: string }> = []) => {
    ui.appToolbar.collab = { status, ...(currentRoom ? { room: currentRoom } : {}), peers };
    eventBus.emit('collab-status', { status, room: currentRoom });
  };

  /** Re-read the others' presence: highlight and lock what they hold. */
  const onAwareness = () => {
    if (!connection) return;
    const peers: Array<{ name: string; color: string }> = [];
    const held = new Set<string>();
    for (const peer of connection.presence()) {
      if (peer.self) continue;
      // A client that is not la-gram may publish no name or no selection, so both are treated as optional.
      const s: Partial<PresenceState> = peer;
      if (!s.user) continue;
      peers.push(s.user);
      for (const iri of s.selection ?? []) held.add(iri);
    }
    // In both panes when the canvas is split (Req 24).
    ui.setCanvasMarkers(REMOTE_SELECTION_MARKER, held);
    ui.setLockedIris(held);
    setIndicator(peers);
    eventBus.emit('peers-changed', { peers, held: [...held] });
  };

  const publish = () => {
    connection?.publish({ viewIri: app.session.activeViewIri, selection });
  };

  const onSelection = (event: { detail?: Record<string, unknown> }) => {
    const iris = (event.detail?.iris as string[] | undefined) ?? (event.detail?.iri ? [event.detail.iri as string] : []);
    selection = iris.filter(Boolean);
    publish();
  };

  const join = (room: string, policy: SeedPolicy = 'prefer-room') => {
    if (!(store instanceof ObservableRdfStore)) {
      console.warn('[collab] The store is not observable; collaboration is unavailable.');
      return;
    }
    leave();
    currentRoom = room;
    app.collaborationRoom = room;
    app.collaborationUser = userName;
    status = 'connecting';
    setIndicator();
    connection = joinRoom(store, {
      serverUrl,
      room,
      userName,
      policy,
      presence: { viewIri: app.session.activeViewIri, selection },
      singleValued: () => app.singleValued(),
      onRemoteChange: () => {
        // A collaborator moved the model to another namespace (or replaced it):
        // follow it to its new IRIs before redrawing.
        app.session.resync();
        eventBus.emit('model-changed', { origin: 'remote' });
      },
      onStatus: (s) => {
        status = s;
        setIndicator();
      },
      onSynced: ({ adopted }) => {
        // The room's model replaced ours: adopt it (model resource, views).
        if (adopted) app.session.adopt({ emit: true });
        status = 'connected';
        onAwareness();
      },
      onPresence: onAwareness,
    });
  };

  function leave(): void {
    connection?.leave();
    connection = null;
    currentRoom = undefined;
    app.collaborationRoom = undefined;
    app.collaborationUser = undefined;
    status = 'off';
    ui.setLockedIris(new Set());
    ui.setCanvasMarkers(REMOTE_SELECTION_MARKER, new Set());
    setIndicator();
  }

  // The toolbar's "Share": pick a room, put it in the URL, join with our model.
  const onShareRequest = async (event: { detail?: Record<string, unknown> }) => {
    if (event.detail?.request !== 'share') return;
    if (currentRoom) {
      const url = window.location.href;
      await domDialogs.info('Collaborating', [
        `Room: ${currentRoom}`,
        `Server: ${serverUrl}`,
        `Status: ${status}`,
        'Share this address with your collaborators:',
        url,
      ]);
      return;
    }
    const room = await domDialogs.prompt('Share this model', 'Room name', `model-${Math.random().toString(36).slice(2, 8)}`);
    if (!room) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', room);
    window.history.replaceState(null, '', url);
    join(room, 'prefer-room');
  };

  eventBus.on('selection-changed', onSelection);
  eventBus.on('view-opened', publish);
  eventBus.on('collab-status', onShareRequest);

  if (options.room) join(options.room);
  else setIndicator();

  return {
    isConnected: () => status === 'connected',
    join,
    leave,
    room: () => currentRoom,
    presence: () => connection?.presence() ?? [],
  };
}
