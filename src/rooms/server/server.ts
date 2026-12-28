/**
 * la-gram's collaboration server: a Hocuspocus (Yjs) WebSocket server whose documents are RDF models, one for each
 * room. The room's id is the document's name.
 *
 * A client sends a token at every connection, with the protocol it speaks and whether it creates the room or joins
 * it (key design decisions 136 and 137). The server reads the token before it loads the room and before it applies
 * anything that the client sent. It refuses the client with a code when the room cannot be created or joined as
 * asked, and it sends an accepted client the `room` message.
 *
 * `storage.ts` keeps each room in a folder of its own (key design decision 139). The server saves a room shortly after
 * its edits settle, and tells every client of the room which revision it saved, or that the save failed (key design
 * decision 141). A room whose save failed stays in memory, and the save is tried again until it succeeds.
 *
 * When the server starts, `migration.ts` moves the rooms of earlier versions, which were files named after the room,
 * into folders (key design decision 143). `commands.ts` holds the commands that work on the data folder while no
 * server uses it: `migrate`, `compact` and `restore`.
 *
 * The server also answers plain HTTP, from the rooms' saved files:
 *
 *   GET /rooms             every room, as JSON
 *   GET /rooms/<id>        one room, as JSON, with whether its last save failed
 *   GET /rooms/<id>.nt     the room's last saved revision as N-Triples, as its model.nt holds it
 *   GET /rooms/<id>.trig   the same revision as TriG, as its model.trig holds it
 *   GET /rooms/<id>.ttl    the same revision as Turtle
 *
 * `bin.ts` starts it: as the program of the package `@linked.archi/rooms-server`, or from a checkout of la-gram (key
 * design decision 163).
 */
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { Server, type Document } from '@hocuspocus/server';
import {
  GENERATION_ID,
  INTENTS,
  MESSAGES,
  PROTOCOL,
  REFUSALS,
  covers,
  isRoomId,
  isRoomName,
  isStateVector,
  readMessage,
  type Refusal,
  type RefusalCode,
  type RoomMessage,
  type RoomToken,
  type SaveFailedMessage,
  type SaveFailure,
  type SavedMessage,
  type StateVector,
} from '../protocol.js';
import { DataFolderLock, LOCK_REFRESH_MS } from './data-lock.js';
import { nodeFiles, type RoomFiles } from './files.js';
import { migrateRooms } from './migration.js';
import { RoomWriter } from './room-snapshot.js';
import {
  RoomStorage,
  RoomStorageError,
  linesOf,
  loggedMessageOf,
  vectorOf,
  type ListedRoom,
  type OpenedRoom,
  type RoomRecord,
} from './storage.js';

/** The protocols that this server speaks. */
const SPOKEN = [PROTOCOL];
/**
 * Longest wait for a creating client's model to arrive after its `created` message, in milliseconds. The model
 * arrives before the message on the same connection, so the wait ends at once unless the server is very busy.
 */
const CREATED_WAIT_MS = 10_000;
/** Wait before a failed save is tried again the first time, in milliseconds. It doubles after each failure. */
const RETRY_FIRST_MS = 1_000;
/** Longest wait between two tries of a failed save, in milliseconds. */
const RETRY_MAX_MS = 60_000;
/** Start of every line that the server logs. */
export const LOG = '[rooms-server]';
/**
 * Address that the server listens on when it is given none. Only programs on the same computer reach it. The server
 * checks nobody, so whoever starts it decides whether a network may reach it (key design decision 164).
 */
const THIS_COMPUTER = '127.0.0.1';
const CORS = { 'Access-Control-Allow-Origin': '*' };

/** Where a room server listens and keeps its rooms. */
export interface RoomServerOptions {
  /** TCP port of the WebSocket and HTTP server. With 0, the system chooses a free port. */
  port: number;
  /**
   * Address of the network interface to listen on, or a host name that stands for one. By default `127.0.0.1`, which
   * only this computer reaches. `0.0.0.0` stands for every interface.
   */
  address?: string;
  /** Folder that holds the rooms' folders. The server creates it when it starts. */
  dataDir: string;
  /** The file operations. Node's by default. A test gives files that fail. */
  files?: RoomFiles;
  /** Reports what the person who runs the server should know. By default it writes to the standard output. */
  log?: (message: string) => void;
  /**
   * Whether the server stops when the process gets SIGINT, SIGQUIT or SIGTERM, and then ends the process. True by
   * default. A test that runs the server in its own process sets it to false.
   */
  stopOnSignals?: boolean;
}

/** A running room server. */
export interface RoomServer {
  /** TCP port the server listens on. */
  readonly port: number;
  /** IP address the server listens on. `0.0.0.0` and `::` stand for every network interface. */
  readonly address: string;
  /** Saves every room, closes the connections, and releases the data folder. */
  stop(): Promise<void>;
}

/** A room that the server holds in memory: one that a client has joined, or one that a client is creating. */
interface LiveRoom {
  readonly id: string;
  readonly name: string;
  /** The last saved revision. Left out while the room is being created. */
  record?: RoomRecord;
  /** The Yjs state read from the room's files, until the room's document is loaded with it. */
  state?: Uint8Array;
  /** The room's document, once it is loaded. */
  document?: Document;
  /**
   * The connection that creates the room, until the room's first revision is saved. `closed` is set when that
   * connection ends: another `create` of the same id may then take its place.
   */
  creator?: { socketId: string; closed: boolean };
  /** Set once the creating client has sent `created`, after which the room's first revision can be saved. */
  created: boolean;
  /** Set while the room's saves fail. */
  failure?: SaveFailure;
  /** Timer of the next try of a failed save. */
  retry?: ReturnType<typeof setTimeout>;
  /** Wait before the next try of a failed save, in milliseconds. */
  retryDelay: number;
  /** The room's last save, which the next save waits for. */
  saving?: Promise<void>;
}

/**
 * Refuses a client: throws what Hocuspocus sends the client as the reason for refusing its token. The thrown object
 * has no `message`, so Hocuspocus does not log each refusal as an error.
 */
function refuse(code: RefusalCode, message: string, more: Partial<Refusal> = {}): never {
  const refusal: Refusal = { code, message, ...more };
  throw { reason: JSON.stringify(refusal) };
}

/**
 * Reads a client's token. Refuses the client as `protocol` if the token is not a protocol 2 token: a client of an
 * earlier protocol sends an empty token.
 */
function readToken(token: string): RoomToken {
  let value: unknown;
  try {
    value = JSON.parse(token);
  } catch {
    value = undefined;
  }
  const fields = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  if (fields.protocol !== PROTOCOL) {
    refuse(REFUSALS.protocol, `This server speaks protocol ${SPOKEN.join(', ')}.`, { protocols: SPOKEN });
  }
  if (fields.intent !== INTENTS.create && fields.intent !== INTENTS.join) {
    refuse(REFUSALS.protocol, `A token's intent is "${INTENTS.create}" or "${INTENTS.join}".`, { protocols: SPOKEN });
  }
  return {
    protocol: PROTOCOL,
    intent: fields.intent,
    ...(fields.name !== undefined ? { name: fields.name as string } : {}),
    ...(fields.generation !== undefined ? { generation: fields.generation as string } : {}),
  };
}

function codeOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | undefined)?.code;
}

/**
 * Returns a message with a full stop at its end, so that a log line can go on with another sentence. A message of the
 * file system, such as `EACCES: permission denied, open '…'`, has none.
 */
function sentence(message: string): string {
  return /[.!?]$/.test(message.trim()) ? message.trim() : `${message.trim()}.`;
}

/**
 * Returns what a client may be told of an error. A room storage's own error says what is wrong with the room's
 * files. An error of the file system gives only its code, because its message holds the server's paths. Any other
 * error, such as a model with a damaged line that cannot be written as TriG, is described only in the server's log.
 */
function describe(err: unknown): string {
  if (err instanceof RoomStorageError) return err.message;
  const code = codeOf(err);
  return code ? `The server's file system answered ${code}.` : 'The server failed, and its log says why.';
}

/** Returns the parts of a room's record that `GET /rooms` lists. */
function summaryOf(room: ListedRoom) {
  const { id, name, generation, revision, saved, stateBytes } = room;
  return { id, name, generation, revision, saved, stateBytes };
}

/** Answers an HTTP request. */
function reply(response: ServerResponse, status: number, headers: Record<string, string>, body?: string | Uint8Array): void {
  response.writeHead(status, { ...CORS, ...headers });
  response.end(body);
}

function replyJson(response: ServerResponse, status: number, value: unknown): void {
  reply(response, status, { 'Content-Type': 'application/json' }, JSON.stringify(value));
}

/** Returns whether a request's `If-None-Match` names the entity tag. */
function matches(request: IncomingMessage, etag: string): boolean {
  const header = request.headers['if-none-match'];
  if (!header) return false;
  const tags = header.split(',').map((tag) => tag.trim());
  return tags.includes('*') || tags.includes(etag) || tags.includes(`W/${etag}`);
}

/** Returns a path segment decoded, or `undefined` if it is not valid percent-encoding. */
function decoded(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/**
 * Starts a room server, and returns it once it listens. Before it listens, it moves the rooms of earlier versions of
 * the server into folders (key design decision 143).
 *
 * Throws `DataFolderLockedError` if another process uses the data folder, and an error that says why if the rooms of
 * an earlier version cannot be moved, if the system reports that the port is in use, or if this computer does not have
 * the address.
 */
export async function startRoomServer(options: RoomServerOptions): Promise<RoomServer> {
  const { dataDir } = options;
  const files = options.files ?? nodeFiles;
  const log = options.log ?? ((message: string) => console.log(`${LOG} ${message}`));
  const lock = await DataFolderLock.take(dataDir, { files });
  /** Writes each room's model as la-gram writes it. */
  const writer = new RoomWriter();
  const storage = new RoomStorage({ dataDir, files, log, trigOf: (lines) => writer.write(lines) });

  // Another process that took the lock over found this server's lock not refreshed, so it uses the rooms now. This
  // server must not write to them any more (key design decision 139). The refresh starts before the rooms of an
  // earlier version move, because moving many of them takes longer than the time after which a lock counts as left.
  const refresh = setInterval(() => {
    lock.refresh().catch((err: unknown) => {
      console.error(`${LOG} ${err instanceof Error ? err.message : String(err)} This server stops without saving.`);
      process.exit(1);
    });
  }, LOCK_REFRESH_MS);
  refresh.unref();

  try {
    await migrateRooms({ dataDir, storage, files, log });
  } catch (err) {
    clearInterval(refresh);
    await lock.release();
    writer.dispose();
    throw new Error(
      'The rooms of an earlier version of the server could not be moved into folders, so the server does not start. ' +
        sentence(err instanceof Error ? err.message : String(err)),
    );
  }
  /** The rooms that clients are in or are creating, by id. */
  const rooms = new Map<string, LiveRoom>();
  /** The document of each room that is being unloaded, by id, from `beforeUnloadDocument` to `afterUnloadDocument`. */
  const unloading = new Map<string, Document>();
  /** The last authentication of each room, so that two authentications of one room never interleave. */
  const authentications = new Map<string, Promise<unknown>>();

  /** Runs a task once the room's earlier authentications have finished. */
  const serialized = <T>(id: string, task: () => Promise<T>): Promise<T> => {
    const run = (authentications.get(id) ?? Promise.resolve()).then(task);
    const done = run.then(
      () => undefined,
      () => undefined,
    );
    authentications.set(id, done);
    void done.then(() => {
      if (authentications.get(id) === done) authentications.delete(id);
    });
    return run;
  };

  /** Sends a message to every client of a room. */
  const broadcast = (document: Document, message: SavedMessage | SaveFailedMessage): void => {
    document.broadcastStateless(JSON.stringify(message));
  };

  const roomMessage = (room: LiveRoom): RoomMessage => ({
    type: MESSAGES.room,
    id: room.id,
    name: room.name,
    ...(room.record ? { generation: room.record.generation } : {}),
    revision: room.record?.revision ?? 0,
    stateVector: room.record?.stateVector ?? {},
    ...(room.failure ? { saveFailed: room.failure } : {}),
  });

  /**
   * Returns a room to join: the one in memory, or else the one on disk, which it opens. Refuses the client as
   * `room-missing` if no room has the id, and as `room-unavailable` if the room's files cannot be read.
   */
  const roomToJoin = async (id: string): Promise<LiveRoom> => {
    const known = rooms.get(id);
    if (known) return known;
    let opened: OpenedRoom | undefined;
    try {
      opened = await storage.open(id);
    } catch (err) {
      log(`Room ${id} cannot be opened: ${err instanceof Error ? err.message : String(err)}`);
      refuse(REFUSALS.roomUnavailable, describe(err));
    }
    if (!opened) refuse(REFUSALS.roomMissing, `No room with the id ${id} has been created.`);
    const { record, state } = opened;
    const room: LiveRoom = { id, name: record.name, record, state, created: true, retryDelay: RETRY_FIRST_MS };
    rooms.set(id, room);
    logOpened(id, opened);
    return room;
  };

  const logOpened = (id: string, { record, triples, how }: OpenedRoom): void => {
    const ending = { loaded: '.', finished: ', with a save that had stopped finished.', 'new-generation': ', in a new generation.' };
    log(
      `Room ${id} ("${record.name}") loaded: revision ${record.revision} of generation ${record.generation}, ` +
        `${triples} triples${ending[how]}`,
    );
  };

  /** Accepts a token, or refuses it, for the room `id`. */
  const authenticate = async (id: string, token: RoomToken, socketId: string): Promise<void> => {
    if (token.intent === INTENTS.join) {
      const room = await roomToJoin(id);
      if (!room.record) refuse(REFUSALS.roomMissing, `Room ${id} is being created, and has no saved revision yet.`);
      if (token.generation !== undefined && token.generation !== room.record.generation) {
        refuse(REFUSALS.generation, `Room ${id} is in generation ${room.record.generation}.`, { generation: room.record.generation });
      }
      return;
    }
    const known = rooms.get(id);
    // A room that its creating client left before the room's first revision was saved may be taken over. The client
    // that takes it over is most likely the same client, connecting again.
    const abandoned = known !== undefined && !known.record && known.creator?.closed === true;
    if ((known && !abandoned) || (!known && (await storage.exists(id)))) {
      refuse(REFUSALS.roomExists, `A room with the id ${id} has been created already, or is being created.`);
    }
    const name = token.name ?? '';
    if (known && abandoned) known.creator = { socketId, closed: false };
    else rooms.set(id, { id, name, creator: { socketId, closed: false }, created: false, retryDelay: RETRY_FIRST_MS });
  };

  /**
   * Saves a room, or reports why it could not, and tries again later. A save starts after the room's previous save has
   * ended, because each save starts from the record that the previous one wrote.
   */
  const save = (room: LiveRoom, document: Document): Promise<void> => {
    const run = (room.saving ?? Promise.resolve()).then(() => saveNow(room, document));
    room.saving = run;
    return run;
  };

  /** Saves a room now. Never throws. */
  const saveNow = async (room: LiveRoom, document: Document): Promise<void> => {
    // A room being created has nothing to save until its creator has put its model in it.
    if (!room.record && !room.created) return;
    const before = room.record;
    try {
      const record = before
        ? await storage.save(room.id, before.generation, document)
        : await storage.create(room.id, room.name, document);
      room.record = record;
      room.creator = undefined;
      const recovered = room.failure !== undefined;
      room.failure = undefined;
      clearTimeout(room.retry);
      room.retry = undefined;
      room.retryDelay = RETRY_FIRST_MS;
      if (!before) log(`Room ${room.id} ("${room.name}") created: generation ${record.generation}, ${linesOf(document).length} triples.`);
      if (recovered) log(`Room ${room.id} is saved again, as revision ${record.revision}.`);
      if (recovered || before?.revision !== record.revision || before.generation !== record.generation) {
        const { generation, revision, stateVector } = record;
        broadcast(document, { type: MESSAGES.saved, generation, revision, stateVector });
      }
    } catch (err) {
      const code = codeOf(err) ?? (err instanceof RoomStorageError ? err.code : 'error');
      room.failure = { since: room.failure?.since ?? new Date().toISOString(), code };
      log(
        `Room ${room.id} could not be saved: ${sentence(err instanceof Error ? err.message : String(err))} ` +
          `It is tried again in ${room.retryDelay / 1000} s, and stays in memory until it is saved.`,
      );
      broadcast(document, { type: MESSAGES.saveFailed, ...room.failure });
      retryLater(room, document);
    }
  };

  /**
   * Tries a failed save again after the room's wait, which doubles each time up to `RETRY_MAX_MS` (key design
   * decision 141). Once the save succeeds, a room that no client is in any more is unloaded, because it was kept in
   * memory for that save alone.
   */
  const retryLater = (room: LiveRoom, document: Document): void => {
    if (room.retry) return;
    room.retry = setTimeout(() => {
      room.retry = undefined;
      void save(room, document).then(() => {
        if (!room.failure && document.getConnectionsCount() === 0) void server.hocuspocus.unloadDocument(document);
      });
    }, room.retryDelay);
    room.retryDelay = Math.min(room.retryDelay * 2, RETRY_MAX_MS);
  };

  /** Waits until a document holds what a state vector says, or until `CREATED_WAIT_MS` has passed. */
  const arrived = (document: Document, vector: StateVector): Promise<void> =>
    new Promise((resolve) => {
      if (covers(vectorOf(document), vector)) return resolve();
      const done = () => {
        clearTimeout(timer);
        document.off('update', check);
        resolve();
      };
      const check = () => {
        if (covers(vectorOf(document), vector)) done();
      };
      const timer = setTimeout(done, CREATED_WAIT_MS);
      document.on('update', check);
    });

  /** Answers `GET /rooms`, `GET /rooms/<id>` and `GET /rooms/<id>.nt`, `.trig` and `.ttl`. */
  const answer = async (request: IncomingMessage, response: ServerResponse, id: string | undefined, format?: string) => {
    if (id === undefined) {
      replyJson(response, 200, { rooms: (await storage.list()).map(summaryOf) });
      return;
    }
    const missing = () => replyJson(response, 404, { error: `No room with the id ${id} has been created.` });
    if (!isRoomId(id)) return missing();
    if (!format) {
      const room = await storage.room(id);
      if (!room) return missing();
      const { stateVector: _vector, sha256: _hashes, format: _layout, ...fields } = room;
      replyJson(response, 200, { ...fields, saveFailed: rooms.get(id)?.failure ?? null });
      return;
    }
    const revision = await storage.readRevision(id);
    if (!revision) return missing();
    // The entity tag is the SHA-256 of model.nt, for each of the three formats (key design decision 141).
    const etag = `"${createHash('sha256').update(revision.nt).digest('hex')}"`;
    if (matches(request, etag)) return reply(response, 304, { ETag: etag });
    if (format === 'nt') {
      reply(response, 200, { 'Content-Type': 'application/n-triples; charset=utf-8', ETag: etag }, revision.nt);
      return;
    }
    const lines = new TextDecoder().decode(revision.nt).split('\n').filter((line) => line.trim());
    if (format === 'trig') {
      const trig = revision.trig ?? (await writer.write(lines));
      reply(response, 200, { 'Content-Type': 'application/trig; charset=utf-8', ETag: etag }, trig);
      return;
    }
    reply(response, 200, { 'Content-Type': 'text/turtle; charset=utf-8', ETag: etag }, await writer.write(lines, 'turtle'));
  };

  const address = options.address ?? THIS_COMPUTER;
  const server = new Server({
    port: options.port,
    address,
    quiet: true,
    stopOnSignals: options.stopOnSignals ?? true,
    // Save shortly after edits settle, and at least every 10 s during a burst.
    debounce: 1500,
    maxDebounce: 10000,
    // Pass each change on at once, by itself, before the next message is read. Of two clients that change a room at
    // the same moment, the one whose change is taken second then receives the other's change before its own change
    // comes back, and the other client does not. That client alone settles the two (key design decision 159). With
    // a delay, Hocuspocus would send both clients the two changes as one, and neither could tell.
    flushDelay: false,

    /** Checks a client's token before anything the client sent is applied (key design decision 137). */
    async onAuthenticate({ token, documentName, socketId }) {
      const request = readToken(token);
      if (!isRoomId(documentName)) refuse(REFUSALS.invalidRoom, `"${documentName}" is not a room id.`);
      if (request.intent === INTENTS.create && !isRoomName(request.name)) {
        refuse(REFUSALS.invalidRoom, 'A room needs a name of at most 200 characters.');
      }
      if (request.generation !== undefined && !GENERATION_ID.test(request.generation)) {
        refuse(REFUSALS.protocol, `"${request.generation}" is not a generation's id.`, { protocols: SPOKEN });
      }
      await serialized(documentName, () => authenticate(documentName, request, socketId));
    },

    /** Loads a room's document with the state read from its files. A room being created starts empty. */
    async onLoadDocument({ document, documentName }) {
      // The room is no longer in memory if its last document was unloaded after the client was accepted.
      const room = rooms.get(documentName) ?? (await serialized(documentName, () => roomToJoin(documentName)));
      let state = room.state;
      room.state = undefined;
      if (!state && room.record) {
        // An earlier document of the room took the state read from its files, and that document is being unloaded.
        // Its files hold all of it, because Hocuspocus saves a document before it unloads it.
        const opened = await serialized(documentName, () => storage.open(documentName));
        if (!opened) refuse(REFUSALS.roomMissing, `No room with the id ${documentName} has been created.`);
        logOpened(documentName, opened);
        room.record = opened.record;
        state = opened.state;
      }
      room.document = document;
      return state;
    },

    /** Tells an accepted client what the room is (key design decision 137). */
    async connected({ documentName, connection }) {
      const room = rooms.get(documentName);
      if (room) connection.sendStateless(JSON.stringify(roomMessage(room)));
    },

    /** Saves the room once its creator has said that its model is in the room (key design decision 136). */
    async onStateless({ connection, documentName, document, payload }) {
      const message = readMessage(payload);
      if (message?.type !== MESSAGES.created || !isStateVector(message.stateVector)) return;
      const room = rooms.get(documentName);
      // Only the connection that creates the room may say so, and only once.
      if (!room || room.record || room.created || room.creator?.socketId !== connection.socketId) return;
      await arrived(document, message.stateVector);
      room.created = true;
      await save(room, document);
    },

    async onStoreDocument({ document, documentName }) {
      const room = rooms.get(documentName);
      if (room) await save(room, document);
    },

    async onDisconnect({ documentName, socketId }) {
      const creator = rooms.get(documentName)?.creator;
      if (creator?.socketId === socketId) creator.closed = true;
    },

    /** Keeps a room in memory while its saves fail, so that its changes are not lost (key design decision 141). */
    async beforeUnloadDocument({ documentName, document }) {
      // Hocuspocus keeps the document when this hook throws. The object has no `message`, so nothing is logged.
      if (rooms.get(documentName)?.failure) throw { reason: 'The room has changes that are not saved.' };
      unloading.set(documentName, document);
    },

    async afterUnloadDocument({ documentName }) {
      const document = unloading.get(documentName);
      unloading.delete(documentName);
      const room = rooms.get(documentName);
      // Another client may have begun to create the room again meanwhile, in an entry of its own.
      if (room && room.document === document) {
        clearTimeout(room.retry);
        rooms.delete(documentName);
      }
    },

    /** Answers plain HTTP from the rooms' saved files, for tools that do not speak Yjs. */
    async onRequest({ request, response }) {
      let url: URL;
      try {
        url = new URL(request.url ?? '/', 'http://localhost');
      } catch {
        // The target of the request, such as `//`, is not a URL. If this hook threw the error, Hocuspocus would throw it
        // again, and nothing would catch it, so the process would end. A hook that throws `null` only keeps Hocuspocus
        // from answering the request itself.
        replyJson(response, 400, { error: 'The address in the request cannot be read.' });
        throw null;
      }
      const match = /^\/rooms(?:\/([^/]*?)(?:\.(nt|trig|ttl))?)?$/.exec(url.pathname);
      if (!match) return;
      const id = match[1] === undefined ? undefined : (decoded(match[1]) ?? '');
      try {
        await answer(request, response, id, match[2]);
      } catch (err) {
        log(`The answer to GET ${url.pathname} failed: ${loggedMessageOf(err)}`);
        if (!response.headersSent) replyJson(response, 500, { error: describe(err) });
      }
      // Hocuspocus answers a request itself unless the hook throws.
      throw null;
    },

    async onDestroy() {
      clearInterval(refresh);
      await lock.release();
      writer.dispose();
    },
  });

  /** The server's open sockets, WebSocket connections included. */
  const sockets = new Set<Socket>();
  server.httpServer.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });

  try {
    await new Promise<void>((resolve, reject) => {
      // Hocuspocus does not handle the event by which Node says that the server cannot listen, such as on a port that
      // another program uses. Without a listener, the event ends the process with a stack trace.
      server.httpServer.once('error', reject);
      server.listen().then(() => {
        server.httpServer.off('error', reject);
        resolve();
      }, reject);
    });
  } catch (err) {
    clearInterval(refresh);
    await lock.release();
    writer.dispose();
    const code = codeOf(err);
    if (code === 'EADDRINUSE') {
      throw new Error(
        `Port ${options.port} is already in use, so the server does not start. Stop the program that uses it, or set ` +
          'PORT to another port.',
      );
    }
    // An IP address of another computer, or a name that stands for no address.
    if (code === 'EADDRNOTAVAIL' || code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
      throw new Error(
        `This computer has no address ${address}, so the server does not start. Set HOST to 127.0.0.1 for this ` +
          'computer alone, or to 0.0.0.0 for every network interface.',
      );
    }
    throw err;
  }
  return {
    port: server.address.port,
    address: server.address.address,
    stop: async () => {
      // Close the sockets as a process that ends would. Hocuspocus only tells each client that its room is closed,
      // and a client that is told so keeps its socket and waits. A client whose socket closes connects again by
      // itself, to whichever server listens next. Each room is saved before it is unloaded.
      server.httpServer.close();
      for (const socket of sockets) socket.destroy();
      await server.destroy();
    },
  };
}
