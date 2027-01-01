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
 * `limits.ts` holds what the server takes at most. The server refuses to create a room whose model is too large, and
 * one room more than it takes. If a room's model grows too large in use, the server saves the room only once the model
 * is smaller again (key design decisions 187 and 188). It also deletes the rooms that nobody has changed for a number
 * of days, if whoever runs it has set one (key design decision 189). A client that is in a room can have the server
 * delete the room, unless whoever runs the server has set that nobody can (key design decision 191).
 *
 * When the server starts, `migration.ts` moves the rooms of earlier versions, which were files named after the room,
 * into folders (key design decision 143). `commands.ts` holds the commands that work on the data folder while no
 * server uses it: `migrate`, `compact`, `restore` and `delete`.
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
import { Server, type Connection, type Document } from '@hocuspocus/server';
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
  isUserName,
  readMessage,
  type DeleteFailedMessage,
  type Refusal,
  type RefusalCode,
  type RoomDeletedMessage,
  type RoomMessage,
  type RoomToken,
  type SaveFailedMessage,
  type SaveFailure,
  type SavedMessage,
  type StateVector,
} from '../protocol.js';
import { DataFolderLock, LOCK_REFRESH_MS } from './data-lock.js';
import { nodeFiles, type RoomFiles } from './files.js';
import { DEFAULT_MAX_TRIPLES, inDays, largestSize, tooManyRooms, tooManyTriples, type RoomLimits } from './limits.js';
import { deleteOldFiles, migrateRooms } from './migration.js';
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
/**
 * Time after which a room that is in memory without a document leaves it again, in milliseconds. Hocuspocus loads a
 * room's document right after it has accepted a client, so a room that has none by then has no client.
 */
const LOAD_WAIT_MS = 1_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The code and the reason with which the server closes the socket of a client whose room it has deleted (RFC 6455). */
const ROOM_DELETED = { code: 1000, reason: 'The room is deleted.' };
/** Start of every line that the server logs. */
export const LOG = '[rooms-server]';
/**
 * Address that the server listens on when it is given none. Only programs on the same computer reach it. The server
 * checks nobody, so whoever starts it decides whether a network may reach it (key design decision 164).
 */
const THIS_COMPUTER = '127.0.0.1';
const CORS = { 'Access-Control-Allow-Origin': '*' };

/** Where a room server listens and keeps its rooms, and what it takes at most. */
export interface RoomServerOptions extends RoomLimits {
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
  /** Time from one search for rooms to delete to the next, in milliseconds. By default an hour. A test sets less. */
  searchEvery?: number;
  /** Returns the current time. A test moves it on. */
  now?: () => Date;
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
  /**
   * Set once the server has begun to delete the room for a client. The server saves nothing of the room from then on,
   * and keeps the room's document in memory until it knows whether the room is deleted. Cleared again if the room
   * could not be deleted.
   */
  deleting?: boolean;
  /**
   * Set after the server could not delete the room, until the server has saved the room again. The changes that
   * clients made while the server tried to delete the room are not saved until then.
   */
  resuming?: boolean;
  /**
   * The `room-deleted` message that the room's clients were sent, once the room is deleted. The room stays in memory
   * until its document is unloaded, so that a client cannot join or create it meanwhile.
   */
  deleted?: string;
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
  // A number of triples that is no number is passed over, as if the client had not sent it. The model itself is
  // checked when the server saves the room.
  const triples = fields.triples as number;
  return {
    protocol: PROTOCOL,
    intent: fields.intent,
    ...(fields.name !== undefined ? { name: fields.name as string } : {}),
    ...(Number.isSafeInteger(triples) && triples >= 0 ? { triples } : {}),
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

/** Returns whether an error says that a model is too large to be saved. */
function isTooLarge(err: unknown): err is RoomStorageError {
  return err instanceof RoomStorageError && err.code === REFUSALS.tooLarge;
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
  const { dataDir, maxTriples = DEFAULT_MAX_TRIPLES, maxRooms, deleteAfterDays, deletableBy = 'everybody' } = options;
  const files = options.files ?? nodeFiles;
  const log = options.log ?? ((message: string) => console.log(`${LOG} ${message}`));
  const now = options.now ?? (() => new Date());
  const lock = await DataFolderLock.take(dataDir, { files });
  /** Writes each room's model as la-gram writes it. */
  const writer = new RoomWriter();
  const trigOf = (lines: string[]) => writer.write(lines);
  const storage = new RoomStorage({ dataDir, files, log, now, trigOf, maxTriples });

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
    // A room of an earlier version moves whatever its size, so it moves through a storage without a limit.
    await migrateRooms({ dataDir, storage: new RoomStorage({ dataDir, files, log, now, trigOf }), files, log, now });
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

  /**
   * Adds a room to those in memory, and takes it out again after `LOAD_WAIT_MS` if it has no document by then.
   * Hocuspocus loads none for a client that is refused, or whose connection ends while the server checks its token, and
   * it calls no hook then. The room would stay in memory for ever, and count as a room that somebody is in.
   */
  const addRoom = (room: LiveRoom): void => {
    rooms.set(room.id, room);
    const timer = setTimeout(() => {
      if (!room.document && rooms.get(room.id) === room) rooms.delete(room.id);
    }, LOAD_WAIT_MS);
    timer.unref();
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
    ...(deletableBy === 'everybody' ? { deletable: true } : {}),
  });

  /**
   * Returns a room to join: the one in memory, or else the one on disk, which it opens. Refuses the client as
   * `room-missing` if no room has the id, and as `room-unavailable` if the room's files cannot be read.
   */
  const roomToJoin = async (id: string): Promise<LiveRoom> => {
    const known = rooms.get(id);
    // A room that is deleted stays in memory until its document is unloaded.
    if (known?.deleted !== undefined) refuse(REFUSALS.roomMissing, `No room with the id ${id} has been created.`);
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
    addRoom(room);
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
    const tooLarge = tooManyTriples(token.triples ?? 0, maxTriples);
    if (tooLarge) refuse(REFUSALS.tooLarge, tooLarge);
    if (!known && maxRooms !== undefined) {
      // A room that is being created has no folder yet, so the rooms in memory count as well. Nothing may be awaited
      // from here until the new room is among them, so that two clients cannot both create the last room.
      const all = new Set([...(await storage.ids()), ...rooms.keys()]);
      if (all.size >= maxRooms) refuse(REFUSALS.tooManyRooms, tooManyRooms(maxRooms, deleteAfterDays));
    }
    const creator = { socketId, closed: false };
    if (known) known.creator = creator;
    else addRoom({ id, name: token.name ?? '', creator, created: false, retryDelay: RETRY_FIRST_MS });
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

  /**
   * Returns whether a room's document has to stay in memory after the last client has left the room.
   *
   * The document stays while the server goes on trying to save the room's changes. The server does not go on if the
   * model is too large, because only the people in the room can make the model smaller.
   *
   * The document also stays while the server deletes the room's files. If the server cannot delete them, the room goes
   * on, and only the document has the changes that are not saved yet. So the document stays until the server has
   * saved the room again (key design decision 191).
   */
  const isKept = (room: LiveRoom): boolean => {
    if (room.deleting) return room.deleted === undefined;
    return room.resuming === true || (room.failure !== undefined && room.failure.code !== REFUSALS.tooLarge);
  };

  /**
   * Unloads a room's document if no client is in the room and nothing keeps the document in memory. Hocuspocus tries
   * to unload a document only when its last client leaves, so the server does it here for a document that it kept
   * longer than that.
   */
  const release = (room: LiveRoom, document: Document): void => {
    if (!isKept(room) && document.getConnectionsCount() === 0) void server.hocuspocus.unloadDocument(document);
  };

  /** Saves a room now. Never throws. */
  const saveNow = async (room: LiveRoom, document: Document): Promise<void> => {
    // The server is deleting the room's files, or has deleted them. A save would fail once the room's `room.json` is
    // gone, and the people in the room would read that the room is not saved just before they read that it is deleted.
    if (room.deleting) return;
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
      const since = room.failure?.since ?? now().toISOString();
      if (isTooLarge(err)) {
        // The next change saves the room again, so there is no timer, and only the first failure is logged.
        const message = `${err.message} The server saves the room once the model is small enough.`;
        if (room.failure?.code !== err.code) log(`Room ${room.id} is not saved. ${message}`);
        room.failure = { since, code: err.code, message };
        broadcast(document, { type: MESSAGES.saveFailed, ...room.failure });
        return;
      }
      const code = codeOf(err) ?? (err instanceof RoomStorageError ? err.code : 'error');
      room.failure = { since, code };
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
    if (room.retry || room.deleting) return;
    room.retry = setTimeout(() => {
      room.retry = undefined;
      void save(room, document).then(() => release(room, document));
    }, room.retryDelay);
    room.retryDelay = Math.min(room.retryDelay * 2, RETRY_MAX_MS);
  };

  /** The last call of `deleteOldFiles`, which the next call waits for. */
  let oldFiles: Promise<unknown> = Promise.resolve();

  /**
   * Deletes the files that `legacy/` keeps of a room of an earlier version, once the deletion before this one has
   * ended. Each deletion writes the one list of those rooms again, and two rooms can be deleted at the same moment.
   * Without the wait, one deletion would write the list that it read before the other changed it, or fail because
   * the other has moved the file that both write.
   */
  const deleteOldFilesOf = (id: string): Promise<boolean> => {
    const run = oldFiles.then(() => deleteOldFiles(dataDir, files, id));
    oldFiles = run.catch(() => undefined);
    return run;
  };

  /** Whether the server is about to stop, so that it begins to delete no other room. */
  let stopping = false;
  /** The last search for old rooms. The server stops only once it has ended. */
  let searching: Promise<void> = Promise.resolve();
  /** Timer of the searches for old rooms. */
  let search: ReturnType<typeof setInterval> | undefined;

  /**
   * Deletes each room that nobody has changed for `days` days, unless somebody is in it (key design decision 189).
   * Never throws.
   */
  const deleteOldRooms = async (days: number): Promise<void> => {
    const time = now().getTime() - days * DAY_MS;
    const ids = await storage.ids().catch((err: unknown) => {
      log(`The server could not search for rooms to delete: ${sentence(err instanceof Error ? err.message : String(err))}`);
      return [];
    });
    for (const id of ids) {
      if (stopping) return;
      try {
        // A client that asks for the room meanwhile waits for this task, and then learns that there is no such room.
        await serialized(id, async () => {
          if (rooms.has(id) || !(await storage.unchangedSince(id, time))) return;
          await deleteOldFilesOf(id);
          const deleted = await storage.delete(id);
          const name = deleted?.name === undefined ? '' : ` ("${deleted.name}")`;
          log(`Room ${id}${name} is deleted, because nobody has changed it for ${inDays(days)}.`);
        });
      } catch (err) {
        log(`Room ${id} is not deleted: ${sentence(err instanceof Error ? err.message : String(err))}`);
      }
    }
  };

  /**
   * Takes a client out of a room that is deleted: tells it so, and ends its connection. A client that does not know
   * the message connects again by itself, and is then refused because there is no such room.
   */
  const sendAway = (connection: Connection, message: string): void => {
    connection.sendStateless(message);
    // Hocuspocus takes the connection out of the room's document at once, and unloads the document after the last one.
    connection.close(ROOM_DELETED);
    // Hocuspocus leaves the socket open, and a client whose socket stays open would wait in a room that is gone.
    connection.webSocket.close(ROOM_DELETED.code, ROOM_DELETED.reason);
  };

  /** The deletions that clients have asked for and that have not ended. The server stops only once they have. */
  const deletions = new Set<Promise<void>>();

  /**
   * Deletes a room for a client that is in it, and takes everybody out of the room (key design decision 191). Never
   * throws.
   *
   * The deletion runs in the room's queue. A client that asks for the room meanwhile waits. It is then refused
   * because there is no such room, or joins the room if the room goes on.
   *
   * The server deletes the room's files before it tells anybody, so that nobody is told of a deletion that failed.
   * After a failure that leaves the room's `room.json`, the room goes on as it was, and the client that asked is told
   * why. Without `room.json` the folder is no room any more, so the room is deleted whatever error followed, and the
   * log says that files may be left.
   *
   * The room's document stays in memory until the server knows which of the two it is, even if everybody leaves the
   * room meanwhile (`isKept`). The server then saves a room that goes on. Once nobody is in the room, it unloads the
   * document, whether the room is deleted or goes on.
   *
   * @param asking The connection of the client that asked.
   * @param by The name that the person who asked shows in the room, which everybody in the room is told.
   * @param request The number that the client gave its request, which the server repeats if the room is not deleted.
   */
  const deleteFor = async (id: string, asking: Connection, by: string | undefined, request: number | undefined): Promise<void> => {
    const notDeleted = (message: string): void => {
      const failed: DeleteFailedMessage = { type: MESSAGES.deleteFailed, message, ...(request !== undefined ? { request } : {}) };
      asking.sendStateless(JSON.stringify(failed));
    };
    if (deletableBy !== 'everybody') return notDeleted('This server does not delete a room for the people in it.');
    const run = async (): Promise<void> => {
      const room = rooms.get(id);
      // Another client of the room asked first, or the server is stopping. A server that stops gives up its data
      // folder once the deletions that it has begun have ended, so it begins no other.
      if (room?.deleting || stopping) return;
      if (room && !room.record) return notDeleted(`Room ${id} has no saved revision yet, so there is nothing to delete.`);
      if (room) {
        room.deleting = true;
        clearTimeout(room.retry);
        room.retry = undefined;
        // A save that has begun writes the room's files, so it ends before they are deleted. It never fails.
        await room.saving;
      }
      /** The error that ended the deletion after the room's `room.json` was deleted, as a sentence. */
      let left: string | undefined;
      /** Set once the storage has deleted the room's `room.json`. The room's folder is no room from then on. */
      let recordDeleted = false;
      try {
        await deleteOldFilesOf(id);
        // The room is neither in memory nor on the disk: everybody has left it, and an earlier request has deleted it.
        if (!(await storage.delete(id, () => (recordDeleted = true))) && !room) return;
      } catch (err) {
        const reason = sentence(err instanceof Error ? err.message : String(err));
        // The storage deletes `room.json` first, and says when it has. After an error that came earlier, the server
        // asks the disk whether the file is there. If the disk cannot tell, the room goes on, and its next save shows
        // what the disk has.
        if (!recordDeleted && (await storage.exists(id).catch(() => true))) {
          log(`Room ${id} is not deleted: ${reason}`);
          notDeleted(`The server could not delete the room. ${describe(err)}`);
          if (room) {
            room.deleting = false;
            const { document } = room;
            if (rooms.get(id) === room && document) {
              // The changes that clients made meanwhile have not been saved. If everybody has left the room by now,
              // its document is in memory for this save alone.
              room.resuming = true;
              void save(room, document).then(() => {
                room.resuming = false;
                release(room, document);
              });
            }
          }
          return;
        }
        left = reason;
      }
      // The line has neither the room's name nor the person's, because the log is kept longer than the room.
      log(
        `Room ${id} is deleted, because somebody in it asked the server to delete it.` +
          (left ? ` An error followed, so files of the room may be left in its folder: ${left}` : ''),
      );
      // There is nobody to tell if the room is not in memory. Everybody had left it before the server began to delete
      // it, or the server took it out of memory because no document was loaded for it in time (`addRoom`).
      if (!room || rooms.get(id) !== room) return;
      const deleted: RoomDeletedMessage = { type: MESSAGES.roomDeleted, ...(by !== undefined ? { by } : {}) };
      room.deleted = JSON.stringify(deleted);
      if (!room.document) {
        rooms.delete(id);
        return;
      }
      for (const connection of room.document.getConnections()) sendAway(connection, room.deleted);
      // Hocuspocus unloads the document when its last connection ends. No connection is left to end if everybody left
      // the room while its files were deleted.
      release(room, room.document);
    };
    await serialized(id, run).catch((err: unknown) => {
      log(`Room ${id} is not deleted: ${sentence(err instanceof Error ? err.message : String(err))}`);
    });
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
    // A client that sends a larger message loses its connection. The room client then leaves the room and says why (key
    // design decision 185).
    websocketOptions: { maxPayload: largestSize(maxTriples) },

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
      // The server deleted the room after it had accepted the client.
      if (room.deleted !== undefined) refuse(REFUSALS.roomMissing, `No room with the id ${documentName} has been created.`);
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
      // The server deleted the room after it had accepted the client, and the room's document is not unloaded yet.
      if (room?.deleted !== undefined) return sendAway(connection, room.deleted);
      if (room) connection.sendStateless(JSON.stringify(roomMessage(room)));
    },

    /**
     * Handles a client's message. The room is saved once its creator has said that its model is in the room (key
     * design decision 136), and deleted when a client that is in it asks for that (key design decision 191).
     */
    async onStateless({ connection, documentName, document, payload }) {
      const message = readMessage(payload);
      if (message?.type === MESSAGES.deleteRoom) {
        const by = isUserName(message.by) ? message.by : undefined;
        const request = typeof message.request === 'number' && Number.isSafeInteger(message.request) ? message.request : undefined;
        const deletion = deleteFor(documentName, connection, by, request);
        deletions.add(deletion);
        await deletion;
        deletions.delete(deletion);
        return;
      }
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

    /**
     * Keeps a room in memory while the server goes on trying to save it, so that its changes are not lost (key design
     * decision 141), and while the server deletes its files, because the room goes on if they cannot be deleted (key
     * design decision 191).
     */
    async beforeUnloadDocument({ documentName, document }) {
      const room = rooms.get(documentName);
      // Hocuspocus keeps the document when this hook throws. The object has no `message`, so nothing is logged.
      if (room && isKept(room)) throw { reason: 'The server still needs the document of the room.' };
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
        if (room.failure && room.record && room.deleted === undefined) {
          log(`Everybody has left room ${room.id}, so the server has dropped the changes after revision ${room.record.revision}.`);
        }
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
      stopping = true;
      clearInterval(search);
      await searching;
      await Promise.all(deletions);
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
  if (deleteAfterDays !== undefined) {
    const searchAgain = () => {
      searching = searching.then(() => deleteOldRooms(deleteAfterDays));
    };
    searchAgain();
    search = setInterval(searchAgain, options.searchEvery ?? HOUR_MS);
    search.unref();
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
