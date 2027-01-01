/**
 * Collaboration in la-gram's window: create, join or leave a room, keep the model in sync, show who is here.
 *
 * ```
 * ?room=<id>               join the room with this id, on the site's server
 * ?room=<id>&ws=wss://…    on another server
 * ?room=<id>&user=Ana      with the name that the others see
 * ```
 *
 * The site's server is the one that the deployment names in `la-gram.config.json` (Req 19.9, key design decision 184),
 * and `ws://localhost:1234` if it names none.
 *
 * Without `?room`, nothing connects. The toolbar's "Share" asks for a name, then creates a room with a new id and
 * puts the window's model in it. Once the server has saved the room, the address bar gets `room=<id>`, and that
 * address is the invitation (key design decisions 135, 136 and 146).
 *
 * A room is joined by its address alone. In a room, the toolbar's button opens the room's menu: "Room details…",
 * "Copy address" and "Leave the room" (key design decision 153). On a server that deletes a room for the people in it,
 * the menu also has "Delete the room…" (key design decision 191).
 *
 * The pieces:
 *
 * - `src/rooms/client/room-connection.ts` creates and joins rooms, and uses no part of this window (key design
 *   decision 134). It keeps the store's default graph and the room's Y.Doc equal through `RdfYjsBinding`, whose
 *   header describes the document shape and the conflict rule. It publishes each client's name, colour, open view and
 *   selection through Yjs *awareness*. Hocuspocus is the transport. The server is in `src/rooms/server/`, and its
 *   `bin.ts` starts it.
 * - This module is the window's part. It reads the room from the address bar, handles the toolbar's "Share", the
 *   room's menu and the indicator, reports the server's refusals, tells the others the person's name, and
 *   highlights and locks on this canvas what the others have selected, so that two people do not drag the same box.
 * - `room-model.ts` takes the room's model, as it is, when the window joins, and follows what the others change.
 * - `join-cover.ts` covers the window until it has the room's model.
 * - `room-state.ts` puts the state of the room and of the person's changes into the words that the window shows.
 * - `collision-words.ts` words what the person is told when somebody else changed the same thing at the same moment
 *   and the person's change was lost, or deleted what the person was dragging (key design decision 159).
 */

import type { App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import type { RoomsConfig } from '../config.js';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { ObservableRdfStore, type StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { modelNameOf } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import {
  DeleteRoomError,
  INTENTS,
  MAX_ROOM_NAME,
  PROTOCOL,
  REFUSALS,
  isRoomId,
  isRoomName,
  isServerUrl,
  joinRoom,
  newRoomId,
  type OwnPresence,
  type PresenceState,
  type RefusalCode,
  type RoomConnection,
  type RoomIntent,
  type RoomRefusal,
  type RoomStatus,
  type SaveFailure,
} from '../rooms/client/index.js';
import { domDialogs, type DetailBlock } from '../ui/dialogs.js';
import { NO_LOCKS, locksOf } from '../ui/locks.js';
import { collisionWords, dragWords, type DragLoss } from './collision-words.js';
import { coverWhileJoining, type JoinCover } from './join-cover.js';
import { modelOfRoom } from './room-model.js';
import { changesAtRisk, roomState, type RoomFacts, type RoomState } from './room-state.js';

export type { PresenceState } from '../rooms/client/index.js';

/** The collaboration server of a window when neither its address nor the deployment names one. */
export const DEFAULT_COLLAB_SERVER = 'ws://localhost:1234';

/** CSS marker for concepts another collaborator has selected. */
export const REMOTE_SELECTION_MARKER = 'la-remote-selected';

/** Options for {@link startCollaboration}. */
export interface CollaborationOptions {
  /** The room to join, from `?room=`. A value that is not a room id is reported, and nothing connects. */
  room?: string;
  /**
   * Address of the collaboration server, from `?ws=`. If left out, the window uses the deployment's server, or
   * {@link DEFAULT_COLLAB_SERVER} if the deployment names none. An address that cannot be a server's is reported when
   * the window is to join or to create a room, and nothing connects.
   */
  serverUrl?: string;
  /** The server that the deployment names in its configuration, and what it tells people about that server (Req 19.9). */
  deployment?: RoomsConfig;
  /**
   * The name that the others in a room see, from `?user=`. If left out, they see the name that the person has given
   * la-gram (`App.editorName`), else *Guest* and three digits.
   */
  userName?: string;
}

/** Handle on the running collaboration. */
export interface Collaboration {
  /** Returns whether the window is connected to its room. A window that joins is connected once it has the room's model. */
  isConnected(): boolean;
  /** Creates a room with the window's model, as the toolbar's "Share" does. */
  create(name: string): void;
  /** Joins the room with the id `room`. The window's model becomes the room's. */
  join(room: string): void;
  /** Leaves the room. The window keeps the model that it has, and the address bar stays as it is. */
  leave(): void;
  /** Id of the room, or `undefined` outside a room. */
  room(): string | undefined;
  /**
   * Returns whether the room may lose changes that were made in this window: the server has not acknowledged every one
   * of them, or it has acknowledged them and cannot save the room (key design decision 157).
   *
   * Returns `undefined` while the window's model is not a room's, so that its unsaved changes are the window's own to
   * keep. That is outside a room, while the window joins one, and until the server has saved a room that the window
   * creates.
   */
  changesAtRisk(): boolean | undefined;
  /** What every connected client (this one included) currently publishes. */
  presence(): Array<PresenceState & { clientId: number; self: boolean }>;
}

/** Shows a dialog with these sentences, each in a paragraph of its own, until the user closes it. */
async function tell(title: string, sentences: string[]): Promise<void> {
  await domDialogs.details?.(
    title,
    sentences.map((text) => ({ kind: 'text', text })),
  );
}

/** Wire collaboration into a mounted app. Connects only when a room is given or chosen. */
export function startCollaboration(app: App, ui: MountedUi, options: CollaborationOptions = {}): Collaboration {
  const { eventBus } = app.components;
  const store = app.components.store;
  /** The site's server: the one of every window whose address names none. */
  const siteServer = options.deployment?.server ?? DEFAULT_COLLAB_SERVER;
  const serverUrl = options.serverUrl ?? siteServer;
  /** What the deployment tells people about its server. Empty for a window on another server. */
  const notice = serverUrl === options.deployment?.server ? options.deployment.notice : [];
  /** The name of a person about whom la-gram knows nothing. It stays the same for as long as the window is open. */
  const guest = `Guest ${Math.floor(Math.random() * 900 + 100)}`;
  /**
   * Returns the name that the others in a room see for this person: the one from `?user=`, else the name that the
   * person's edits are recorded under, else the guest's name (key design decision 155).
   */
  const userName = (): string => options.userName?.trim() || app.editorName() || guest;

  let connection: RoomConnection | null = null;
  /** What covers the window while it joins, until the room's model has replaced the window's. */
  let joining: JoinCover | undefined;
  let roomId: string | undefined;
  let roomName: string | undefined;
  /** Whether the room has a saved revision, so that its address can be given to others. */
  let roomExists = false;
  /** Whether the room's server deletes the room for somebody who is in it (key design decision 191). */
  let roomDeletable = false;
  /** Whether the window creates the room that it is in. If not, it joined the room. */
  let creates = false;
  /**
   * `connecting` until the window is in its room for the first time. From then on `connected`, or `disconnected` while
   * it has no connection to the server, which includes the time in which it tries to connect again.
   */
  let status: 'off' | 'connecting' | 'connected' | 'disconnected' = 'off';
  let saveFailed: SaveFailure | undefined;
  let peers: Array<{ name: string; color: string }> = [];
  let selection: string[] = [];

  /**
   * The address that opens this room in la-gram: the page with `room`, and with `ws` when the server is not the site's
   * own. Without `ws`, the address still opens the room after the site's server has moved to another address (key
   * design decision 184).
   */
  const invitation = (id: string): string => {
    // A room's id needs no encoding. A query may hold ":" and "/" as they are, so the server's address keeps them,
    // and reads as it was typed.
    const ws = encodeURIComponent(serverUrl).replace(/%3A/g, ':').replace(/%2F/g, '/');
    const query = serverUrl === siteServer ? `room=${id}` : `room=${id}&ws=${ws}`;
    return `${window.location.origin}${window.location.pathname}?${query}`;
  };

  /** Returns what the window knows about its room, or `undefined` outside a room. */
  const facts = (): RoomFacts | undefined =>
    status === 'off'
      ? undefined
      : { status, creates, serverUrl, changes: connection?.changes ?? 'saved', ...(saveFailed ? { saveFailed } : {}) };

  /** The words of the room's state that the toolbar shows, to tell when they change. */
  let shown = '';
  const wordsOf = (state: RoomState | undefined): string => (state ? [state.note, state.noteMore, state.detail].join('\n') : '');

  /** Shows the room and its state in the toolbar's button (key design decision 156). */
  const showIndicator = () => {
    const known = facts();
    const state = known ? roomState(known) : undefined;
    shown = wordsOf(state);
    ui.appToolbar.collab = {
      status,
      ...(roomId ? { room: roomName ?? roomId } : {}),
      peers,
      ...(saveFailed ? { saveFailed } : {}),
      ...(state?.note ? { note: state.note } : {}),
      ...(state?.noteMore ? { noteMore: state.noteMore } : {}),
      ...(state ? { detail: state.detail } : {}),
      ...(roomId && roomExists ? { address: invitation(roomId) } : {}),
      ...(roomId && roomDeletable ? { deletable: true } : {}),
    };
  };

  const setIndicator = () => {
    showIndicator();
    eventBus.emit('collab-status', { status, room: roomId });
  };

  /**
   * Shows the room's state again if its words are no longer those in the toolbar. The connection reports each step of
   * every change that the person makes, and most steps leave the words as they are.
   */
  const onChanges = () => {
    const known = facts();
    if (!known) return;
    if (wordsOf(roomState(known)) !== shown) showIndicator();
  };

  /**
   * Re-reads the others' presence: highlights what they have selected, and gives the window their locks, with which
   * it refuses to move, resize, delete, re-route or retype what one of them has selected (Req 7.9).
   */
  const onAwareness = () => {
    if (!connection) return;
    peers = [];
    const others: PresenceState[] = [];
    for (const peer of connection.presence()) {
      if (peer.self) continue;
      peers.push(peer.user);
      others.push(peer);
    }
    const locks = locksOf(others);
    const held = new Set(locks.selected.keys());
    // In both panes when the canvas is split (Req 24).
    ui.setCanvasMarkers(REMOTE_SELECTION_MARKER, held);
    ui.setLocks(locks);
    setIndicator();
    eventBus.emit('peers-changed', { peers, held: [...held] });
  };

  /** Returns what the others in the room learn about this window: the view that it has open, and what is selected. */
  const ownPresence = (): OwnPresence => {
    // The session goes on naming a view that somebody else has deleted while the model has no other view.
    const viewIri = app.session.activeViewIri;
    const isThere = viewIri !== undefined && app.components.viewManager.getView(viewIri) !== undefined;
    return { viewIri: isThere ? viewIri : undefined, selection };
  };

  const publish = () => {
    connection?.publish(ownPresence());
  };

  /**
   * Returns the names of what a drag held when the canvas ended it. The model has no name any more for a thing that
   * `change` deleted, so that name is read from the triples that the change removed.
   */
  const lossOf = (lost: NonNullable<ReturnType<MountedUi['endDragOfGone']>>, change: StoreChange): DragLoss => {
    const inModel = (iri: string): boolean =>
      store.getQuads(DataFactory.namedNode(iri) as unknown as NamedNode, null, null, DataFactory.defaultGraph() as unknown as NamedNode).length > 0;
    const nameRemoved = (iri: string): string =>
      change.removed.find((q) => q.subject.value === iri && q.predicate.value === IRI.prefLabel)?.object.value ?? '';
    const nameOf = (iri: string): string => (inModel(iri) ? (modelNameOf(store, iri) ?? '') : nameRemoved(iri));
    return {
      ...(lost.view !== undefined ? { view: nameRemoved(lost.view) } : {}),
      held: lost.held.map(nameOf),
      over: lost.over.map(nameOf),
      // The message is about what the drag was changing, and only without any such thing about what it was over.
      inModel: (lost.held.length > 0 ? lost.held : lost.over).every(inModel),
    };
  };

  const onSelection = (event: { detail?: Record<string, unknown> }) => {
    const iris = (event.detail?.iris as string[] | undefined) ?? (event.detail?.iri ? [event.detail.iri as string] : []);
    selection = iris.filter(Boolean);
    publish();
  };

  /** Puts the room's id in the address bar, so that a reload joins the room and the address can be shared. */
  const showInAddressBar = (id: string) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('room') === id) return;
    url.searchParams.set('room', id);
    window.history.replaceState(null, '', url);
  };

  /**
   * Takes the room's id out of the address bar, so that a reload does not join the room again. The rest of the address
   * stays: `ws` names the window's server, on which "Share" creates the next room (key design decision 153).
   */
  const removeFromAddressBar = () => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    window.history.replaceState(null, '', url);
  };

  /** Returns the title of the dialog that says why the window is not in a room that it was to create or to join. */
  const titleOf = (intent: RoomIntent): string => (intent === INTENTS.create ? 'Cannot share the model' : 'Cannot join the room');

  /**
   * Returns whether `ws` in the page's address can be the address of a server. If it cannot, says so in a dialog. The
   * window would otherwise wait for an answer from a server that it never asks (key design decision 166).
   */
  const hasServer = (intent: RoomIntent): boolean => {
    if (isServerUrl(serverUrl)) return true;
    void tell(titleOf(intent), [
      `"${serverUrl}" is not the address of a collaboration server. The address has to start with ws:// or wss://, as in wss://collab.example.org.`,
      'Check "ws" in the address of this page.',
    ]);
    return false;
  };

  /**
   * Returns the sentences that say why the server or the browser refused the window, and what to do (key design decision
   * 146).
   */
  const reasonsOf = (refusal: RoomRefusal, id: string): string[] => {
    const newer = refusal.protocols?.length && refusal.protocols.every((p) => p > PROTOCOL);
    // A link can name any server, so the dialog says that these words are not la-gram's own (key design decision 185).
    const itsReason = [`The server at ${serverUrl} gives this reason:`, refusal.message];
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
        `The server at ${serverUrl} has no room with the id ${id}. The room may have been deleted.`,
        'Check the address that you were given. If the room is on another server, "ws" in the address has to name that server.',
      ],
      [REFUSALS.roomExists]: [`A room with the id ${id} exists already.`, 'Share the model again to create a new room.'],
      [REFUSALS.roomUnavailable]: [
        `The server at ${serverUrl} cannot read the room's files.`,
        'Whoever runs the server can find the reason in its log.',
      ],
      [REFUSALS.tooLarge]: itsReason,
      [REFUSALS.tooManyRooms]: itsReason,
      [REFUSALS.unknown]: itsReason,
      // A page on https:// cannot use a server on another computer without TLS, so the dialog says what it needs. If
      // the browser has another reason, the dialog shows the refusal's own message (key design decision 168).
      ...(window.location.protocol === 'https:' && new URL(serverUrl).protocol === 'ws:'
        ? {
            [REFUSALS.serverBlocked]: [
              `The browser does not let this page connect to the collaboration server at ${serverUrl}.`,
              'This page was opened over https://, so it needs a server whose address starts with wss://.',
              'Name such a server with "ws" in the address of this page, as in ws=wss://collab.example.org.',
            ],
          }
        : {}),
    };
    return lines[refusal.code] ?? [refusal.message];
  };

  /** Says once why the window is not in the room that it was to create or to join. */
  const report = (refusal: RoomRefusal, intent: RoomIntent, id: string): void => {
    void tell(titleOf(intent), reasonsOf(refusal, id));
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
    if (!hasServer(intent)) return;
    roomId = id;
    roomName = name || undefined;
    roomExists = false;
    roomDeletable = false;
    creates = intent === INTENTS.create;
    app.collaborationRoom = id;
    app.collaborationRoomName = roomName ?? id;
    app.collaborationUser = userName();
    status = 'connecting';
    saveFailed = undefined;
    setIndicator();

    /** State of the connection. The window shows it once it has the room's model. */
    let link: RoomStatus = 'connecting';
    /** Whether the connection has been `connected`, so that the window has been in the room. */
    let wasConnected = false;
    /** Whether the window shows the room's model. The window that creates the room does from the start. */
    let hasModel = intent === INTENTS.create;
    /** Whether the window is taking the room's model. */
    let taking = false;
    const cover = hasModel ? undefined : coverWhileJoining(ui.cover, serverUrl, () => leave());
    joining = cover;

    const showStatus = () => {
      // Once the window has been in the room, a connection that it tries again is no connection to the person, who
      // can go on editing meanwhile (key design decision 156).
      status = !hasModel || !wasConnected ? 'connecting' : link === 'connected' ? 'connected' : 'disconnected';
      setIndicator();
    };

    /** Shows the room's address once the server has a saved revision of the room, so that the address leads somewhere. */
    const onExists = () => {
      if (roomExists) return;
      roomExists = true;
      showInAddressBar(id);
    };

    const model = modelOfRoom(app, ui.report, () => connection === own);

    /** Takes the room's model, which has replaced the window's in the store, and uncovers the window. */
    const takeModel = async (damaged: boolean) => {
      taking = true;
      cover?.replaced();
      joining = undefined;
      try {
        if (!(await model.take())) {
          await keepCopy(damaged);
          return;
        }
        hasModel = true;
        // The window can have left the room meanwhile. It then keeps the model as its own.
        if (connection !== own) return;
        onExists();
        showStatus();
        publish();
        onAwareness();
      } catch (err: unknown) {
        // The window may show only a part of the model, so nothing that is done in it may reach the room.
        if (connection === own) leave();
        ui.report(`Could not open the room's model: ${err instanceof Error ? err.message : String(err)}`, 'error', { sticky: true });
      } finally {
        taking = false;
        cover?.close();
      }
    };

    /** Leaves a room that has no model resource, and keeps what it holds as a copy (key design decision 150). */
    const keepCopy = async (damaged: boolean) => {
      const label = roomName ?? id;
      if (connection === own) leave();
      await app.openStoredModel(label);
      void tell('Left the room', [
        `The room "${label}" does not say what its model is (it has no arch:Model), so la-gram cannot edit it.`,
        ...(damaged ? ["Some of the room's lines are damaged. Whoever runs the server can correct them."] : []),
        'What the room holds is open here as a copy of your own. Changes to the copy do not reach the room.',
      ]);
    };

    const own = joinRoom(store, {
      serverUrl,
      room: id,
      intent,
      ...(name !== undefined ? { name } : {}),
      userName: userName(),
      // A window that joins has a view of the room's model only once it has that model.
      ...(hasModel ? { presence: ownPresence() } : {}),
      singleValued: () => app.singleValued(),
      onRemoteChange: (change, by) => {
        // Until the window has the room's model, there is nothing on the screen to bring up to date.
        if (!hasModel) return;
        // A drag that holds what the change deleted cannot be let go, so it ends before the window follows the change.
        const lost = ui.endDragOfGone();
        model.follow(change);
        if (lost) ui.report(dragWords(lossOf(lost, change), by), 'warning', { sticky: true });
      },
      onCollisions: (collisions, by) => {
        // A collision that the room client finds while the window is getting its connection back is about a change
        // that the person made without a connection, so the message says "While you were offline".
        const words = hasModel ? collisionWords(collisions, by, link !== 'connected') : undefined;
        // Kept until it is closed, because the person has lost something and may be looking elsewhere.
        if (words) ui.report(words, 'warning', { sticky: true });
      },
      onStatus: (next) => {
        link = next;
        if (next === 'connected') wasConnected = true;
        showStatus();
      },
      onChanges,
      onRoom: (room) => {
        cover?.answered();
        roomName = room.name || undefined;
        app.collaborationRoomName = roomName ?? id;
        roomDeletable = room.deletable === true;
        saveFailed = room.saveFailed;
        // The window that created the room learns here that the room is saved, if it had lost its connection before.
        if (hasModel && room.revision > 0) onExists();
        setIndicator();
      },
      onSynced: ({ adopted, damaged }) => {
        if (!hasModel) {
          if (!taking) void takeModel(damaged);
          return;
        }
        // The window joined again and the room had another model by then. The view, its zoom and the undo steps stay.
        if (adopted) model.follow();
        onAwareness();
      },
      onSaved: () => {
        // A room that the window creates exists once its first revision is saved.
        if (hasModel) onExists();
        saveFailed = undefined;
        setIndicator();
      },
      onSaveFailed: (failure) => {
        saveFailed = failure;
        setIndicator();
      },
      onRefused: (refusal) => {
        const wasInRoom = roomExists;
        leave();
        // The address of a room that somebody has deleted leads nowhere, so a reload must not try it.
        if (refusal.deleted) removeFromAddressBar();
        if (wasInRoom) void offerWaysOn(id, refusal);
        else report(refusal, intent, id);
      },
      onPresence: onAwareness,
    });
    connection = own;
  };

  const create = (name: string) => start(newRoomId(), INTENTS.create, name);
  const join = (id: string) => start(id, INTENTS.join);

  function leave(): void {
    connection?.leave();
    connection = null;
    joining?.close();
    joining = undefined;
    roomId = undefined;
    roomName = undefined;
    roomExists = false;
    roomDeletable = false;
    creates = false;
    app.collaborationRoom = undefined;
    app.collaborationRoomName = undefined;
    app.collaborationUser = undefined;
    status = 'off';
    saveFailed = undefined;
    peers = [];
    ui.setLocks(NO_LOCKS);
    ui.setCanvasMarkers(REMOTE_SELECTION_MARKER, new Set());
    setIndicator();
  }

  /**
   * The toolbar's "Share": names a new room, and creates it with the window's model. Returns whether it started to
   * create a room, which it does not when the person gives no name.
   */
  const share = async (): Promise<boolean> => {
    // Checked before the name is asked for, so that nobody types one in vain.
    if (!hasServer(INTENTS.create)) return false;
    // The page's address can come from somebody else, and with it the server that gets the model. The dialog shows only
    // the host, as the browser reads it, because the rest of the address can hold any words (key design decision 184).
    const sentences =
      serverUrl === siteServer
        ? notice
        : [`The model goes to the server at ${new URL(serverUrl).host}, which the address of this page names.`];
    const answer = await domDialogs.prompt('Share this model', 'Room name', app.session.modelLabel() || 'Model', { sentences });
    const name = answer?.trim();
    if (!name) return false;
    if (!isRoomName(name)) {
      await tell(titleOf(INTENTS.create), [`A room's name has at most ${MAX_ROOM_NAME} characters.`]);
      return false;
    }
    create(name);
    return true;
  };

  /**
   * Returns the ways on for a person whose window is out of its room: `create` to share the model as a new room, and
   * `join` to join the room again. A way that the server would refuse as well is `false` (key design decision 186).
   */
  const waysAfter = (code: RefusalCode): { create: boolean; join: boolean } => {
    // A server that speaks another protocol takes nothing from this window.
    if (code === REFUSALS.protocol) return { create: false, join: false };
    // A new room would get the whole model, and with it the change that is too large.
    return { create: code !== REFUSALS.tooLarge, join: code !== REFUSALS.roomMissing };
  };

  /** Returns the sentences that say why the window is out of the room that it was in, and what the person can do. */
  const leftRoomWords = (refusal: RoomRefusal, id: string): string[] => {
    const { code, unsaved } = refusal;
    const { create, join } = waysAfter(code);
    if (unsaved && (code === REFUSALS.generation || code === REFUSALS.tooLarge)) {
      // The refusal is about the person's latest changes, so the sentences are about them.
      return [
        code === REFUSALS.generation
          ? 'The room was replaced on the server, and your latest changes could not go into it.'
          : `Your latest changes are too large for the server at ${serverUrl}, so they could not go into the room.`,
        'They are still in this window, which is no longer in the room.',
        `You can save the model with them as a file, ${create ? 'share it as a new room, ' : ''}or join the room again without them.`,
      ];
    }
    const why = refusal.deleted
      ? [`${refusal.deleted.by ?? 'Somebody'} deleted the room.`]
      : code === REFUSALS.roomMissing
        ? [`The server at ${serverUrl} no longer has the room.`]
        : reasonsOf(refusal, id);
    return [
      ...why,
      'The model is still in this window, which is no longer in the room.',
      `You can save the model as a file${create ? ', or share it as a new room' : ''}${join ? ', or join the room again' : ''}.`,
    ];
  };

  /**
   * Tells the person why the window is out of the room that it was in, and offers the ways on (key design decisions 157
   * and 186).
   *
   * The dialog comes back after a way that leaves the window outside a room, so that the person can save a copy first
   * and then choose how to go on.
   */
  const offerWaysOn = async (id: string, refusal: RoomRefusal): Promise<void> => {
    const { create, join: joinAgain } = waysAfter(refusal.code);
    // The window is in a room again once the person has chosen one of the ways into a room.
    while (!roomId) {
      const way = await domDialogs.ask('Left the room', leftRoomWords(refusal, id), [
        { value: 'save', label: 'Save a copy…', primary: true },
        ...(create ? [{ value: 'create', label: 'Create a new room' }] : []),
        ...(joinAgain ? [{ value: 'join', label: 'Join the room again' }] : []),
      ]);
      if (way === 'save') {
        await ui.runCommand({ command: 'save' });
        // Without a way into a room there is nothing left to choose.
        if (!create && !joinAgain) return;
      } else if (way === 'create') {
        await share();
      } else if (way === 'join') {
        // Nothing can be lost if the server has saved every change of this window.
        const sure =
          !refusal.unsaved ||
          (await domDialogs.confirm(
            'Join the room again',
            "Joining replaces the model in this window with the room's. " +
              'Your latest changes, which the room does not have, are lost unless you have saved a copy.',
            { confirmLabel: 'Join the room again', danger: true },
          ));
        if (sure && !roomId) join(id);
      } else {
        return;
      }
    }
  };

  /** "Room details…": the room, its server, the state of the connection, the person's name there, and the address. */
  const showDetails = async (): Promise<void> => {
    if (!roomId) return;
    const address = roomExists ? invitation(roomId) : undefined;
    const name = userName();
    const blocks: DetailBlock[] = [
      {
        kind: 'rows',
        rows: [
          ['Room', roomName ?? roomId],
          ['Server', serverUrl],
          ['Status', roomState(facts()!).detail],
        ],
      },
      ...notice.map((text): DetailBlock => ({ kind: 'text', text, links: true })),
      // Only a person with no name of their own needs to be told where to give one.
      { kind: 'text', text: `The others see you as ${name}.${name === guest ? ' To give your name, choose File › Settings… › You.' : ''}` },
      ...(address
        ? ([
            { kind: 'text', text: 'Whoever opens this address joins the room:' },
            { kind: 'text', text: address },
          ] satisfies DetailBlock[])
        : ([{ kind: 'text', text: 'The room is being created. Its address is shown here once the server has saved it.' }] satisfies DetailBlock[])),
    ];
    await domDialogs.details?.('Room details', blocks, address ? { copy: { label: 'Copy address', text: address } } : {});
  };

  /** "Copy address": puts the room's address on the clipboard, for the person to pass on. */
  const copyAddress = async (): Promise<void> => {
    if (!roomId) return;
    if (!roomExists) {
      ui.report('The room is being created. Its address can be copied once the server has saved the room.', 'warning');
      return;
    }
    const address = invitation(roomId);
    try {
      // A page that is not served over HTTPS has no clipboard, and a browser can refuse to write to it.
      const clipboard = globalThis.navigator?.clipboard;
      if (!clipboard) throw new Error('This page cannot write to the clipboard.');
      await clipboard.writeText(address);
      ui.report("The room's address is copied. Whoever opens it joins the room.");
    } catch {
      ui.report(`Could not copy the room's address. It is: ${address}`, 'warning', { sticky: true });
    }
  };

  /**
   * "Leave the room": the window keeps the model as a copy of the person's own, and the room is no longer in the address
   * bar (key design decision 153).
   */
  const leaveRoom = async (): Promise<void> => {
    if (!roomId) return;
    const label = roomName ?? roomId;
    const known = facts();
    if (roomExists && known && changesAtRisk(known)) {
      const room = connection;
      const leaveAnyway = await domDialogs.confirm(
        'Leave the room',
        (known.changes === 'waiting'
          ? 'Your last changes have not reached the room. If you leave now, the room does not get them.'
          : 'The server cannot save the room at the moment, so the room may lose your last changes.') +
          ' This window keeps them, in its copy of the model.',
        { confirmLabel: 'Leave the room', danger: true },
      );
      // The window can be out of the room by the time the person answers, if the server refused it meanwhile.
      if (!leaveAnyway || connection !== room) return;
    }
    leave();
    removeFromAddressBar();
    ui.report(`You left the room "${label}". This window keeps the model as a copy of your own, and what you change in it stays here.`);
  };

  /**
   * "Delete the room…": the server deletes the room for everybody, and each window keeps the model that it has (Req
   * 7.11, key design decision 191). la-gram asks first, because a deleted room cannot be brought back.
   */
  const deleteRoom = async (): Promise<void> => {
    const room = connection;
    if (!roomId || !room) return;
    // The toolbar greys the entry out in the first two cases, and has no entry in the third. All three are checked
    // again, because the room's state can change between the moment that the menu opens and the choice.
    if (!roomExists) {
      ui.report('The room is being created. It can be deleted once the server has saved the room.', 'warning');
      return;
    }
    if (status !== 'connected') {
      ui.report('This window has no connection to the room at the moment, so it cannot delete the room.', 'warning');
      return;
    }
    if (!roomDeletable) {
      ui.report('The server does not delete a room for the people in it.', 'warning');
      return;
    }
    const label = roomName ?? roomId;
    // Only the host is shown, as the browser reads it, because the rest of the address can hold any words (key design
    // decision 184).
    const sure = await domDialogs.confirm(
      'Delete the room',
      `Delete the room "${label}"? The server at ${new URL(serverUrl).host} deletes the room for everybody, and its address stops working. ` +
        'This cannot be undone. Every window that is in the room keeps the model.',
      { confirmLabel: 'Delete the room', danger: true },
    );
    // The window can be out of the room by the time the person answers, if somebody else deleted the room meanwhile.
    if (!sure || connection !== room) return;
    try {
      await room.deleteRoom();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      // A link can name any server, so the dialog says when the words are the server's own (key design decision 185).
      const fromServer = err instanceof DeleteRoomError && err.fromServer;
      void tell('Cannot delete the room', fromServer ? [`The server at ${serverUrl} gives this reason:`, reason] : [reason]);
      return;
    }
    // The connection has left the room by itself. The window follows, unless it is in another room by now.
    if (connection === room) {
      leave();
      removeFromAddressBar();
    }
    ui.report(`The room "${label}" is deleted. This window keeps the model as a copy of your own.`);
  };

  /** The toolbar's commands: "Share" outside a room, and the entries of the room's menu inside one. */
  const onRequest = (event: { detail?: Record<string, unknown> }): void => {
    switch (event.detail?.request) {
      case 'share':
        // Inside a room there is nothing to share, so the command shows the room.
        void (roomId ? showDetails() : share());
        return;
      case 'room-details':
        void showDetails();
        return;
      case 'copy-room-address':
        void copyAddress();
        return;
      case 'leave-room':
        void leaveRoom();
        return;
      case 'delete-room':
        void deleteRoom();
        return;
    }
  };

  /** Tells the others in the room the person's name again, once what la-gram knows about the person has changed. */
  const onEditorChanged = (): void => {
    if (!connection) return;
    const name = userName();
    app.collaborationUser = name;
    connection.setUserName(name);
  };

  eventBus.on('selection-changed', onSelection);
  eventBus.on('view-opened', publish);
  eventBus.on('collab-status', onRequest);
  eventBus.on('editor-changed', onEditorChanged);

  if (options.room !== undefined) join(options.room);
  else setIndicator();

  return {
    isConnected: () => status === 'connected',
    create,
    join,
    leave,
    room: () => roomId,
    changesAtRisk: () => {
      const known = roomExists ? facts() : undefined;
      return known ? changesAtRisk(known) : undefined;
    },
    presence: () => connection?.presence() ?? [],
  };
}
