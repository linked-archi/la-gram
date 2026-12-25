/**
 * Collaboration in la-gram's window: create or join a room, keep the model in sync, show who is here.
 *
 * ```
 * ?room=<id>               join the room with this id, on ws://localhost:1234
 * ?room=<id>&ws=wss://…    on another server
 * ?room=<id>&user=Ana      with the name that the others see
 * ```
 *
 * Without `?room`, nothing connects. The toolbar's "Share" asks for a name, then creates a room with a new id and
 * puts the window's model in it. Once the server has saved the room, the address bar gets `room=<id>`, and that
 * address is the invitation (key design decisions 135, 136 and 146).
 *
 * The pieces:
 *
 * - `src/rooms/client/room-connection.ts` creates and joins rooms, and uses no part of this window (key design
 *   decision 134). It keeps the store's default graph and the room's Y.Doc equal through `RdfYjsBinding`, whose
 *   header describes the document shape and the conflict rule. It publishes each client's name, colour, open view and
 *   selection through Yjs *awareness*. Hocuspocus is the transport. The server is in `src/rooms/server/`, and
 *   `server/collab-server.mjs` starts it.
 * - This module is the window's part. It reads the room from the address bar, handles the toolbar's "Share" and
 *   its indicator, reports the server's refusals, and highlights and locks on this canvas what the others have
 *   selected, so that two people do not drag the same box.
 */

import type { App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { INTENTS, MAX_ROOM_NAME, PROTOCOL, REFUSALS, isRoomId, isRoomName, type RoomIntent, type SaveFailure } from '../rooms/protocol.js';
import { joinRoom, newRoomId, type PresenceState, type RoomConnection, type RoomRefusal } from '../rooms/client/room-connection.js';
import { domDialogs } from '../ui/dialogs.js';

export type { PresenceState } from '../rooms/client/room-connection.js';

/** Default collaboration server. */
export const DEFAULT_COLLAB_SERVER = 'ws://localhost:1234';

/** CSS marker for concepts another collaborator has selected. */
export const REMOTE_SELECTION_MARKER = 'la-remote-selected';

/** Options for {@link startCollaboration}. */
export interface CollaborationOptions {
  /** The room to join, from `?room=`. A value that is not a room id is reported, and nothing connects. */
  room?: string;
  serverUrl?: string;
  userName?: string;
}

/** Handle on the running collaboration. */
export interface Collaboration {
  isConnected(): boolean;
  /** Creates a room with the window's model, as the toolbar's "Share" does. */
  create(name: string): void;
  /** Joins the room with the id `room`. The window's model becomes the room's. */
  join(room: string): void;
  leave(): void;
  /** Id of the room, or `undefined` outside a room. */
  room(): string | undefined;
  /** What every connected client (this one included) currently publishes. */
  presence(): Array<PresenceState & { clientId: number; self: boolean }>;
}

/** Returns the time of an ISO 8601 timestamp as the browser writes times, or the timestamp if it is not one. */
function timeOf(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString();
}

/**
 * Adopts the model of a room that has a damaged line, and leaves out the repairs that `ModelSession.adopt` makes to a
 * model that lacks something. What this model lacks may be in the damaged line, and a repair would still be in the room
 * once the line is corrected. For example, a box whose type is in the damaged line is taken for an element of an older
 * format, and its position is removed. If the model does need a repair, the next person who joins after the correction
 * makes it.
 *
 * A model without a diagram still gets one, in the room, so that everybody draws in the same diagram.
 */
function adoptWithoutRepairs(app: App, store: ObservableRdfStore): void {
  const { session, components } = app;
  // The session cannot adopt a model without repairing it, so the repairs are made and taken back. The room gets
  // neither, because changes whose origin is `remote` are not sent.
  store.withOrigin('remote', () => store.applyDiff(store.record(() => session.adopt({ emit: false })), true));
  const viewIri = session.ensureView();
  components.eventBus.emit('model-loaded', { modelIri: session.modelIri, viewIri });
  components.eventBus.emit('view-opened', { viewIri });
}

/** Wire collaboration into a mounted app. Connects only when a room is given or chosen. */
export function startCollaboration(app: App, ui: MountedUi, options: CollaborationOptions = {}): Collaboration {
  const { eventBus } = app.components;
  const store = app.components.store;
  const serverUrl = options.serverUrl ?? DEFAULT_COLLAB_SERVER;
  const userName = options.userName ?? `Guest ${Math.floor(Math.random() * 900 + 100)}`;

  let connection: RoomConnection | null = null;
  let roomId: string | undefined;
  let roomName: string | undefined;
  /** Whether the room has a saved revision, so that its address can be given to others. */
  let roomExists = false;
  let status: 'off' | 'connecting' | 'connected' | 'disconnected' = 'off';
  let saveFailed: SaveFailure | undefined;
  let peers: Array<{ name: string; color: string }> = [];
  let selection: string[] = [];

  const setIndicator = () => {
    ui.appToolbar.collab = {
      status,
      ...(roomId ? { room: roomName ?? roomId } : {}),
      peers,
      ...(saveFailed ? { saveFailed } : {}),
    };
    eventBus.emit('collab-status', { status, room: roomId });
  };

  /** Re-read the others' presence: highlight and lock what they hold. */
  const onAwareness = () => {
    if (!connection) return;
    peers = [];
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
    setIndicator();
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

  /** The address that opens this room in la-gram: the page with `room`, and `ws` when the server is not the default. */
  const invitation = (id: string): string => {
    // A room's id needs no encoding. A query may hold ":" and "/" as they are, so the server's address keeps them,
    // and reads as it was typed.
    const ws = encodeURIComponent(serverUrl).replace(/%3A/g, ':').replace(/%2F/g, '/');
    const query = serverUrl === DEFAULT_COLLAB_SERVER ? `room=${id}` : `room=${id}&ws=${ws}`;
    return `${window.location.origin}${window.location.pathname}?${query}`;
  };

  /** Puts the room's id in the address bar, so that a reload joins the room and the address can be shared. */
  const showInAddressBar = (id: string) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('room') === id) return;
    url.searchParams.set('room', id);
    window.history.replaceState(null, '', url);
  };

  /** Says once why the window is not in the room, and what to do (key design decision 146). */
  const report = (refusal: RoomRefusal, intent: RoomIntent, id: string) => {
    const title = refusal.code === REFUSALS.generation ? 'Left the room' : intent === INTENTS.create ? 'Cannot share the model' : 'Cannot join the room';
    const newer = refusal.protocols?.length && refusal.protocols.every((p) => p > PROTOCOL);
    const lines: Record<string, string[]> = {
      [REFUSALS.protocol]: newer
        ? [`The collaboration server at ${serverUrl} is newer than this la-gram.`, 'Reload the page, or update la-gram, to use it.']
        : [
            `The collaboration server at ${serverUrl} is older than this la-gram, or is not la-gram's.`,
            'Whoever runs the server has to update it.',
          ],
      [REFUSALS.invalidRoom]: [
        `"${id}" is not a room's id. A room's id has 16 to 64 lowercase letters, digits and hyphens.`,
        'Check the address that you were given.',
      ],
      [REFUSALS.roomMissing]: [
        `The server at ${serverUrl} has no room with the id ${id}.`,
        'Check the address that you were given. Its "ws" must name the server that the room is on.',
      ],
      [REFUSALS.roomExists]: [`A room with the id ${id} exists already.`, 'Share the model again to create a new room.'],
      [REFUSALS.generation]: [
        'The room was replaced on the server, and your latest changes could not go into it.',
        'They are still in this window. Save the model (File › Save) before you join the room again.',
      ],
      [REFUSALS.roomUnavailable]: [
        `The server at ${serverUrl} cannot read the room's files.`,
        'Whoever runs the server can find the reason in its log.',
      ],
    };
    void domDialogs.info(title, lines[refusal.code] ?? [refusal.message]);
  };

  const start = (id: string, intent: RoomIntent, name?: string) => {
    if (!(store instanceof ObservableRdfStore)) {
      console.warn('[collab] The store is not observable; collaboration is unavailable.');
      return;
    }
    leave();
    if (!isRoomId(id)) {
      report({ code: REFUSALS.invalidRoom, message: `"${id}" is not a room id.` }, intent, id);
      return;
    }
    roomId = id;
    roomName = name || undefined;
    roomExists = false;
    app.collaborationRoom = id;
    app.collaborationRoomName = roomName ?? id;
    app.collaborationUser = userName;
    status = 'connecting';
    saveFailed = undefined;
    setIndicator();
    connection = joinRoom(store, {
      serverUrl,
      room: id,
      intent,
      ...(name !== undefined ? { name } : {}),
      userName,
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
      onRoom: (room) => {
        roomName = room.name || undefined;
        app.collaborationRoomName = roomName ?? id;
        saveFailed = room.saveFailed;
        setIndicator();
      },
      onSynced: ({ adopted, damaged }) => {
        // The room's model replaced ours: adopt it (model resource, views).
        if (adopted && damaged) adoptWithoutRepairs(app, store);
        else if (adopted) app.session.adopt({ emit: true });
        status = 'connected';
        // A room that the window joins exists once the server has accepted the window.
        if (intent === INTENTS.join && !roomExists) {
          roomExists = true;
          showInAddressBar(id);
        }
        onAwareness();
      },
      onSaved: () => {
        // A room that the window creates exists once its first revision is saved.
        if (!roomExists) {
          roomExists = true;
          showInAddressBar(id);
        }
        saveFailed = undefined;
        setIndicator();
      },
      onSaveFailed: (failure) => {
        saveFailed = failure;
        setIndicator();
      },
      onRefused: (refusal) => {
        leave();
        report(refusal, intent, id);
      },
      onPresence: onAwareness,
    });
  };

  const create = (name: string) => start(newRoomId(), INTENTS.create, name);
  const join = (id: string) => start(id, INTENTS.join);

  function leave(): void {
    connection?.leave();
    connection = null;
    roomId = undefined;
    roomName = undefined;
    roomExists = false;
    app.collaborationRoom = undefined;
    app.collaborationRoomName = undefined;
    app.collaborationUser = undefined;
    status = 'off';
    saveFailed = undefined;
    peers = [];
    ui.setLockedIris(new Set());
    ui.setCanvasMarkers(REMOTE_SELECTION_MARKER, new Set());
    setIndicator();
  }

  // The toolbar's "Share": name a new room, and create it with the window's model.
  const onShareRequest = async (event: { detail?: Record<string, unknown> }) => {
    if (event.detail?.request !== 'share') return;
    if (roomId) {
      await domDialogs.info('Collaborating', [
        `Room: ${roomName ?? roomId}`,
        `Server: ${serverUrl}`,
        `Status: ${status}${saveFailed ? `, not saved since ${timeOf(saveFailed.since)} (${saveFailed.code})` : ''}`,
        ...(roomExists
          ? ['Share this address with your collaborators:', invitation(roomId)]
          : ['The room is being created. Its address is shown here once the server has saved it.']),
      ]);
      return;
    }
    const answer = await domDialogs.prompt('Share this model', 'Room name', app.session.modelLabel() || 'Model');
    const name = answer?.trim();
    if (!name) return;
    if (!isRoomName(name)) {
      await domDialogs.info('Cannot share the model', [`A room's name has at most ${MAX_ROOM_NAME} characters.`]);
      return;
    }
    create(name);
  };

  eventBus.on('selection-changed', onSelection);
  eventBus.on('view-opened', publish);
  eventBus.on('collab-status', onShareRequest);

  if (options.room !== undefined) join(options.room);
  else setIndicator();

  return {
    isConnected: () => status === 'connected',
    create,
    join,
    leave,
    room: () => roomId,
    presence: () => connection?.presence() ?? [],
  };
}
