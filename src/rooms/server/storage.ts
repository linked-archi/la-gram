/**
 * The rooms' storage on the server's disk (key design decisions 139 and 140). Each room has a folder in the data
 * folder, named by its id, that holds:
 *
 *   room.json   the room's id, name and time created; its generation, revision and time saved; the state vector of
 *               the document as saved; the SHA-256 of model.nt and of state.yjs
 *   model.nt    the model as sorted N-Triples lines: the model of record (Req 9.9)
 *   model.trig  the same model as la-gram writes it, for people and Git
 *   state.yjs   the room's Yjs document, in Yjs's first encoding, which Hocuspocus uses
 *
 * A save replaces each file whole. It writes a temporary file, flushes it to the disk and renames it into place. It
 * writes state.yjs first, then model.nt, model.trig and room.json. A revision exists once its room.json does, so a
 * save that a crash stops leaves either the last revision or files that `open` finishes as the next one. A folder
 * without room.json is a creation that did not finish, and its id is free.
 *
 * The file operations are a parameter, so that a test can stop a save before any of its steps, or fail a step as a
 * full disk does, and then open the room again (key design decision 147). Only one process at a time may use a data
 * folder, and `data-lock.ts` keeps the others off it.
 */
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import * as Y from 'yjs';
import { Parser } from 'n3';
import { groupByUnit } from '@linked.archi/kernel/rdf-engine/model-units.js';
import { quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import {
  GENERATION_ID,
  GROUPS_MAP,
  MAX_ROOM_NAME,
  REFUSALS,
  TRIPLES_MAP,
  covers,
  groupLines,
  groupValue,
  isRoomId,
  isRoomName,
  isStateVector,
  readLines,
  toBase32,
  type StateVector,
} from '../protocol.js';
import { nodeFiles, type RoomFiles } from './files.js';
import { tooLarge } from './limits.js';

/** Name of the file in a room's folder that says what the room is, and which revision its files are. */
export const ROOM_JSON = 'room.json';
/** Name of the file in a room's folder that holds the room's model as N-Triples: the model of record (Req 9.9). */
export const MODEL_NT = 'model.nt';
const MODEL_TRIG = 'model.trig';
const STATE = 'state.yjs';
/** Ending of the temporary file that each file of a room is written to before it is renamed into place. */
const TEMPORARY = '.tmp';
/** Version of the layout of `room.json`. A server refuses a room whose layout it does not know. */
const RECORD_FORMAT = 1;
/** Number of random bytes in a generation's id: 80 bits, which base32 writes in 16 characters. */
const GENERATION_BYTES = 10;
const SHA256 = /^[0-9a-f]{64}$/;
/** A file that the server itself writes into a room's folder: one of the four, a state kept, or a temporary file. */
const OWN_FILE = /^(?:room\.json|model\.nt|model\.trig|state(?:\.[a-z2-7]{16})?\.yjs)(?:\.tmp)?$/;
/** Largest number of a room's damaged lines logged one by one. If there are more, another message gives their total. */
const LOGGED_LINES = 5;
/** Largest number of characters of a damaged line that are logged. */
const LOGGED_CHARACTERS = 200;
/** Largest number of characters of an error's message that are logged. */
const LOGGED_MESSAGE = 500;

/** A room's `room.json`: what the room is, and which revision its files are. */
export interface RoomRecord {
  /** Version of this layout. */
  format: typeof RECORD_FORMAT;
  id: string;
  /** The name shown beside the id. */
  name: string;
  /** When the room was created, as an ISO 8601 time. */
  created: string;
  /** The room's generation: one unbroken Yjs history of it (key design decision 140). */
  generation: string;
  /** Number of the saves of this generation that changed something, counted from 1. */
  revision: number;
  /** When this revision was saved, as an ISO 8601 time. */
  saved: string;
  /** The state vector of the document as saved. It maps each Yjs client id to the clock that the client reached. */
  stateVector: StateVector;
  /** SHA-256 of `model.nt` and of `state.yjs` as saved, in hexadecimal. */
  sha256: { 'model.nt': string; 'state.yjs': string };
}

/** A room as `open` gives it. */
export interface OpenedRoom {
  /** The room's record once it is open. */
  record: RoomRecord;
  /** The room's Yjs document as an update, in Yjs's first encoding, to load into the document that clients join. */
  state: Uint8Array;
  /** Number of triples in the room's model. */
  triples: number;
  /**
   * How the room was opened:
   * - `loaded`: its files were one revision;
   * - `finished`: a save had stopped before writing `room.json`, and it was finished as the next revision;
   * - `new-generation`: the Yjs state could not go on, so a new generation was started from `model.nt`.
   */
  how: 'loaded' | 'finished' | 'new-generation';
  /** Why a new generation was started, as it was logged. Set only when `how` is `new-generation`. */
  reason?: string;
}

/** A room's record, with the size of its Yjs state. */
export interface ListedRoom extends RoomRecord {
  /** Size of `state.yjs`, in bytes. */
  stateBytes: number;
}

/** A room that `delete` has deleted. */
export interface DeletedRoom {
  /** The room's name. Left out if the room's folder had no `room.json` that can be read. */
  name?: string;
}

/** The files of a room's last revision, as `readRevision` gives them. */
export interface SavedRevision {
  record: RoomRecord;
  /** The content of `model.nt`. */
  nt: Uint8Array;
  /**
   * The content of `model.trig`. Left out when the file is missing, or when it may belong to another revision than
   * `model.nt`, which is the case when `model.nt` is not the one that `room.json` records.
   */
  trig?: Uint8Array;
}

/** What a `RoomStorage` works with. */
export interface RoomStorageOptions {
  /** The folder that holds the rooms' folders. */
  dataDir: string;
  /**
   * Returns a room's model in TriG, as la-gram writes it, from its N-Triples lines. The server uses
   * `RoomWriter.write`.
   */
  trigOf: (lines: string[]) => Promise<string>;
  /**
   * Largest number of triples that the model of a room can have. `create` and `save` refuse a larger model, and one
   * that has more bytes than `largestSize` gives for this number. If left out, they take a model of any size.
   */
  maxTriples?: number;
  /** The file operations. Node's by default. */
  files?: RoomFiles;
  /**
   * Reports what the person who runs the server should know, such as a new generation or a TriG that was not
   * written.
   */
  log?: (message: string) => void;
  /** Returns the current time. */
  now?: () => Date;
  /** Returns random bytes, for the ids of new generations. */
  randomBytes?: (count: number) => Uint8Array;
}

/**
 * What a `RoomStorageError` is about. Four of the codes are the protocol's refusal codes for the same cases, so the
 * server can pass them on to a client as they are.
 */
export type RoomStorageErrorCode =
  /** The id breaks the rule of `ROOM_ID`. */
  | 'invalid-id'
  /** The name is longer than `MAX_ROOM_NAME`. */
  | 'invalid-name'
  /** A room with this id has been created. */
  | typeof REFUSALS.roomExists
  /** No room with this id has been created. */
  | typeof REFUSALS.roomMissing
  /** The document to save is not of the room's generation. */
  | typeof REFUSALS.generation
  /** The model to save is larger than `maxTriples` allows. */
  | typeof REFUSALS.tooLarge
  /** `room.json` cannot be read, or breaks its layout. */
  | 'invalid-record'
  /** `model.nt` is missing, so no new generation can be started from it. */
  | 'model-missing';

/** An error of the room storage itself, as opposed to one of the file system. */
export class RoomStorageError extends Error {
  constructor(
    readonly code: RoomStorageErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'RoomStorageError';
  }
}

/** A document's state, triples and state vector, taken at one moment so that they are one revision. */
interface Snapshot {
  state: Uint8Array;
  lines: string[];
  vector: StateVector;
}

/** A triple as the kernel's `quadKey` takes it. */
type Triple = Parameters<typeof quadKey>[0];

/** A room's `state.yjs`, loaded, or why it could not be. */
type LoadedState = ({ ok: true } & Snapshot) | { ok: false; exists: boolean; problem: string };

/**
 * Returns a room document's N-Triples lines, sorted, so that `model.nt` diffs cleanly. The lines are those of both
 * maps, `triples` and the units in `groups`, and a line that is in both counts once.
 */
export function linesOf(doc: Y.Doc): string[] {
  const lines = new Set<string>(doc.getMap(TRIPLES_MAP).keys());
  doc.getMap(GROUPS_MAP).forEach((value) => {
    for (const line of groupLines(value)) lines.add(line);
  });
  return [...lines].sort();
}

/** Returns a document's state vector as `room.json` keeps it. */
export function vectorOf(doc: Y.Doc): StateVector {
  const vector: StateVector = {};
  for (const [client, clock] of Y.decodeStateVector(Y.encodeStateVector(doc))) vector[client] = clock;
  return vector;
}

function snapshotOf(doc: Y.Doc): Snapshot {
  return { state: Y.encodeStateAsUpdate(doc), lines: linesOf(doc), vector: vectorOf(doc) };
}

/**
 * Returns a new document that holds the given lines. A new generation starts from such a document, and so does a room
 * moved out of the files of an earlier version. Each unit of the model is one entry of `groups`, and every other line
 * is a key of `triples`, as la-gram puts the model of a room that it creates (key design decision 142).
 *
 * Each triple is first written again as the kernel's `quadKey` writes it, which is how la-gram's clients key a
 * triple. So a line edited by hand loses its extra spaces and its comment, and a line that holds two triples becomes
 * two lines. An escape is written as `quadKey` writes the character it stands for, so `\u0062` becomes `b` while `\"`
 * stays, and a language tag is written in lower case. A typed literal keeps its datatype and the lexical form it is
 * written in, although a client's store can hold the literal in another form, such as `"1.5"` for
 * `"1.50"^^xsd:decimal`, or with another datatype, such as `"10"^^xsd:integer` for `"010"^^xsd:int`. A damaged line,
 * which has no triples, is kept as it is, as a key of `triples`.
 */
export function docOfLines(lines: string[]): Y.Doc {
  const doc = new Y.Doc();
  const triples = doc.getMap(TRIPLES_MAP);
  const groups = doc.getMap(GROUPS_MAP);
  // The kernel finds units in lines written as `quadKey` writes them. A damaged line belongs to no unit.
  const { canonical, damaged } = canonicalLines(lines);
  // The kernel reads a line with its final ` .`, which the document's lines leave out.
  const { units, others } = groupByUnit(canonical.map((line) => `${line} .`));
  const strip = (line: string) => line.slice(0, -2);
  doc.transact(() => {
    for (const line of damaged) triples.set(line, true);
    for (const line of others) triples.set(strip(line), true);
    for (const [key, unitLines] of units) groups.set(key, groupValue(unitLines.map(strip)));
  });
  return doc;
}

/**
 * Returns the triples of the lines, each written as the kernel's `quadKey` writes a triple, and apart from them, the
 * damaged lines. A line of a `model.nt` edited by hand can have other spacing, have a comment after it, hold two
 * triples or be cut short.
 */
function canonicalLines(lines: string[]): { canonical: string[]; damaged: string[] } {
  const canonical: string[] = [];
  const damaged: string[] = [];
  triplesOf(lines).forEach((triples, i) => {
    // Each triple of a line that holds two is a line of its own, as a client keys them.
    for (const triple of triples) canonical.push(quadKey(triple));
    if (triples.length === 0) damaged.push(lines[i]!);
  });
  return { canonical, damaged };
}

/** Returns the triples of each line, in the order of the lines, and none for a line that the clients cannot read. */
function triplesOf(lines: string[]): Triple[][] {
  // Nothing is added to this store. It only checks each triple as a client's store does, because a client's store
  // refuses some triples that n3 reads. An example is a triple with the IRI `https://example.org/discount-10%`, because
  // two hexadecimal digits have to follow a `%`.
  const store = new OxigraphRdfStore();
  try {
    return readLines(lines, (text) => {
      // Blank-node labels are kept as they are written, as the clients keep them.
      const triples = new Parser({ format: 'N-Triples', blankNodePrefix: '' }).parse(text) as unknown as Triple[];
      store.check(triples);
      return triples;
    });
  } finally {
    store.dispose();
  }
}

function sha256(content: Uint8Array | string): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Returns N-Triples lines as `model.nt` holds them, one triple per line, each line ending in ` .`. */
function ntOf(lines: string[]): string {
  return lines.map((line) => `${line} .\n`).join('');
}

/**
 * Returns the lines of a `model.nt`, or of the `.nt` file of an earlier version, which was written the same way. The
 * lines are sorted, each without a `.` at its end. Blank lines, comment lines and repeated lines are left out. A line
 * edited by hand keeps the extra spaces inside it and a comment after it, which `docOfLines` removes when it writes
 * the line's triples again.
 */
export function linesOfNt(text: string): string[] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.replace(/\s*\.\s*$/, ''));
  return [...new Set(lines)].sort();
}

function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

function codeOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | undefined)?.code;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Returns a text with each control character, and each space other than the ordinary one, as a JSON escape. Such a
 * character can be what damages a line, and a terminal would not show it.
 */
function escaped(text: string): string {
  const escapeOf = (unit: string) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`;
  return text.replace(/(?! )[\p{C}\p{Z}]/gu, (character) => character.split('').map(escapeOf).join(''));
}

/**
 * Returns an error's message for the log, with hidden characters as `escaped` writes them. Leaves out the middle of a
 * long message: n3 repeats the damaged line in its message, which can hold a whole picture, and gives the line's number
 * at the end.
 */
export function loggedMessageOf(err: unknown): string {
  const message = messageOf(err);
  const half = LOGGED_MESSAGE / 2;
  return escaped(message.length > LOGGED_MESSAGE ? `${message.slice(0, half)}…${message.slice(-half)}` : message);
}

/** Returns a record's fields other than the SHA-256 of its files, which each save computes again. */
function fieldsOf({ sha256: _hashes, ...fields }: RoomRecord): Omit<RoomRecord, 'sha256'> {
  return fields;
}

/** Reads a `room.json`. Throws `invalid-record` if it is not JSON, breaks the layout, or names another room. */
function parseRecord(text: string, id: string): RoomRecord {
  const invalid = (why: string) => new RoomStorageError('invalid-record', `The room.json of room ${id} ${why}.`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalid('is not JSON');
  }
  if (typeof value !== 'object' || value === null) throw invalid('is not a JSON object');
  const record = value as Record<string, unknown>;
  const hashes = record.sha256 as Record<string, unknown> | undefined;
  if (record.format !== RECORD_FORMAT) throw invalid(`has the layout ${JSON.stringify(record.format)}, not ${RECORD_FORMAT}`);
  if (record.id !== id) throw invalid(`names the room ${JSON.stringify(record.id)}`);
  if (!isRoomName(record.name)) throw invalid('has no valid name');
  if (typeof record.created !== 'string' || typeof record.saved !== 'string') throw invalid('has no time created or saved');
  if (typeof record.generation !== 'string' || !GENERATION_ID.test(record.generation)) throw invalid('has no valid generation');
  if (!Number.isInteger(record.revision) || (record.revision as number) < 1) throw invalid('has no valid revision');
  if (!isStateVector(record.stateVector)) throw invalid('has no valid state vector');
  if (typeof hashes !== 'object' || hashes === null || !SHA256.test(String(hashes[MODEL_NT])) || !SHA256.test(String(hashes[STATE]))) {
    throw invalid('has no valid SHA-256 of its files');
  }
  return value as RoomRecord;
}

/** The rooms of one data folder. */
export class RoomStorage {
  private readonly dataDir: string;
  private readonly files: RoomFiles;
  private readonly log: (message: string) => void;
  private readonly now: () => Date;
  private readonly randomBytes: (count: number) => Uint8Array;
  /** The last task of each room, so that the opening and the saves of one room run one after another. */
  private readonly tasks = new Map<string, Promise<void>>();

  constructor(private readonly options: RoomStorageOptions) {
    this.dataDir = options.dataDir;
    this.files = options.files ?? nodeFiles;
    this.log = options.log ?? ((message) => console.log(message));
    this.now = options.now ?? (() => new Date());
    this.randomBytes = options.randomBytes ?? ((count) => randomBytes(count));
  }

  /** Returns whether a room with this id has been created: whether its folder has a `room.json`. */
  async exists(id: string): Promise<boolean> {
    return (await this.recordText(this.folderOf(id))) !== undefined;
  }

  /**
   * Returns the names in the data folder that are room ids, sorted. A folder without a `room.json` is among them,
   * although its room has not been created, because it takes space as a room does.
   */
  async ids(): Promise<string[]> {
    return ((await this.namesIn(this.dataDir)) ?? []).filter(isRoomId).sort();
  }

  /**
   * Returns the record of each room, sorted by id, with the size of its state. A folder without a `room.json`, and a
   * name that is not a room id, are left out. A room whose `room.json` cannot be read is left out and logged.
   */
  async list(): Promise<ListedRoom[]> {
    const rooms: ListedRoom[] = [];
    for (const id of await this.ids()) {
      let record: RoomRecord | undefined;
      try {
        record = await this.readRecord(id);
      } catch (err) {
        this.log(`Room ${id} is left out of the list: ${messageOf(err)}`);
        continue;
      }
      if (!record) continue;
      rooms.push({ ...record, stateBytes: await this.stateBytes(this.folderOf(id)) });
    }
    return rooms;
  }

  /**
   * Returns a room's record with the size of its state. Returns `undefined` if the room has not been created.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, before it touches the disk;
   * - `invalid-record`, if `room.json` cannot be read.
   */
  async room(id: string): Promise<ListedRoom | undefined> {
    const folder = this.folderOf(id);
    const record = await this.readRecord(id);
    return record && { ...record, stateBytes: await this.stateBytes(folder) };
  }

  /**
   * Returns the files of a room's last revision, so that they can be served as they are. Returns `undefined` if the
   * room has not been created. It waits until a save of the room that is under way has finished, so that the files
   * belong to one revision.
   *
   * After a crash during a save, `model.nt` can be newer than `room.json`. It is returned all the same, because it is
   * the model of record, and the next opening of the room finishes that save.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, before it touches the disk;
   * - `invalid-record`, if `room.json` cannot be read;
   * - `model-missing`, if the room has no `model.nt`.
   */
  async readRevision(id: string): Promise<SavedRevision | undefined> {
    const folder = this.folderOf(id);
    return this.queued(id, async () => {
      const record = await this.readRecord(id);
      if (!record) return undefined;
      let nt: Uint8Array;
      try {
        nt = await this.files.read(path.join(folder, MODEL_NT));
      } catch (err) {
        if (codeOf(err) !== 'ENOENT') throw err;
        throw new RoomStorageError('model-missing', `Room ${id} has no model.nt.`);
      }
      // model.trig can be of another revision than model.nt only when model.nt is not the one that room.json records.
      if (sha256(nt) !== record.sha256[MODEL_NT]) return { record, nt };
      let trig: Uint8Array;
      try {
        trig = await this.files.read(path.join(folder, MODEL_TRIG));
      } catch (err) {
        if (codeOf(err) === 'ENOENT') return { record, nt };
        throw err;
      }
      return { record, nt, trig };
    });
  }

  /**
   * Creates a room, and saves the document as revision 1 of a new generation. The folder counts as a room once its
   * `room.json`, the last of its files, is written.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, `invalid-name` or `too-large`, before it touches the disk;
   * - `room-exists`, if a room with this id has been created.
   */
  async create(id: string, name: string, doc: Y.Doc): Promise<RoomRecord> {
    const folder = this.folderOf(id);
    if (!isRoomName(name)) {
      throw new RoomStorageError('invalid-name', `A room's name has at most ${MAX_ROOM_NAME} characters.`);
    }
    const snapshot = snapshotOf(doc);
    this.checkSize(snapshot.lines);
    return this.queued(id, async () => {
      if ((await this.recordText(folder)) !== undefined) {
        throw new RoomStorageError(REFUSALS.roomExists, `Room ${id} has been created already.`);
      }
      await this.files.makeDir(folder);
      // The new folder's name is in the data folder's list of files, which has to reach the disk too.
      await this.files.syncDir(this.dataDir);
      await this.removeTemporaryFiles(folder);
      const time = this.now().toISOString();
      const fields = { format: RECORD_FORMAT, id, name, created: time, generation: this.newGeneration() } as const;
      return this.writeRevision(folder, { ...fields, revision: 1, saved: time, stateVector: snapshot.vector }, snapshot);
    });
  }

  /**
   * Saves the document as the room's next revision, and returns the room's record. If nothing changed since the
   * last revision, it writes nothing and returns that revision's record.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, before it touches the disk;
   * - `room-missing`, if the room has not been created;
   * - `generation`, if the room's generation is not the one given, because the document then has another Yjs history;
   * - `too-large`, if the document has changed and its model is larger than `maxTriples` allows. The last revision
   *   stays.
   *
   * An error of the file system, such as `ENOSPC`, leaves the last revision in place, or files that `open` finishes
   * as the next revision.
   */
  async save(id: string, generation: string, doc: Y.Doc): Promise<RoomRecord> {
    const folder = this.folderOf(id);
    const snapshot = snapshotOf(doc);
    return this.queued(id, async () => {
      const record = await this.readRecord(id);
      if (!record) throw new RoomStorageError(REFUSALS.roomMissing, `Room ${id} has not been created.`);
      if (record.generation !== generation) {
        throw new RoomStorageError(REFUSALS.generation, `Room ${id} is in generation ${record.generation}, not ${generation}.`);
      }
      // A document encodes to the same bytes until it changes, also after it was loaded from them.
      if (sha256(snapshot.state) === record.sha256[STATE]) return record;
      this.checkSize(snapshot.lines);
      return this.writeRevision(folder, this.nextRevision(record, snapshot.vector), snapshot);
    });
  }

  /**
   * Returns whether nobody has changed a room since a time, which is the time in milliseconds since 1970. A room's last
   * change is its last saved revision.
   *
   * A folder without a `room.json` is what a creation or a deletion that did not finish has left. It counts as well,
   * if it holds nothing but files of the server's own. Any other folder may be somebody's, such as a copy of the rooms,
   * and the answer for it is `false`.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, before it touches the disk;
   * - `invalid-record`, if `room.json` cannot be read.
   */
  async unchangedSince(id: string, time: number): Promise<boolean> {
    const folder = this.folderOf(id);
    return this.queued(id, async () => {
      const names = await this.namesIn(folder);
      if (!names) return false;
      if (names.includes(ROOM_JSON)) {
        const record = await this.readRecord(id);
        return record !== undefined && Date.parse(record.saved) < time;
      }
      return names.every((name) => OWN_FILE.test(name)) && (await this.files.stat(folder)).modified < time;
    });
  }

  /**
   * Deletes a room: its folder, with everything in it. Returns what the room was, or `undefined` if there is no such
   * room. The id can then be used again.
   *
   * It deletes `room.json` first, so a crash leaves either the whole room or a folder that is no room any more. Such a
   * folder is deleted as well, unless it holds a file that is not the server's own.
   *
   * Throws `invalid-id` for an id that breaks the rule, before it touches the disk.
   *
   * @param recordDeleted Called once `room.json` is deleted. If an error follows, the caller knows that the folder is
   *   no room any more, and need not ask a disk that may not answer.
   */
  async delete(id: string, recordDeleted?: () => void): Promise<DeletedRoom | undefined> {
    const folder = this.folderOf(id);
    return this.queued(id, async () => {
      const names = await this.namesIn(folder);
      if (!names) return undefined;
      const isRoom = names.includes(ROOM_JSON);
      if (!isRoom && !names.every((name) => OWN_FILE.test(name))) return undefined;
      const record = isRoom ? await this.readRecord(id).catch(() => undefined) : undefined;
      await this.files.remove(path.join(folder, ROOM_JSON));
      recordDeleted?.();
      // A power cut must not bring room.json back beside files that are gone.
      await this.files.syncDir(folder);
      await this.files.removeDir(folder);
      await this.files.syncDir(this.dataDir);
      return record ? { name: record.name } : {};
    });
  }

  /**
   * Opens a room. Reads its files, and returns its record and its Yjs state. Returns `undefined` if the room has not
   * been created. It takes the first of these that holds (key design decision 140):
   *
   * 1. `state.yjs` can be read, reaches every clock of the state vector in `room.json`, and holds the triples of
   *    `model.nt`. The state is loaded. If either file is not the one that `room.json` records, a save stopped
   *    before writing `room.json`, and it is finished as the next revision.
   * 2. `model.nt` is the one that `room.json` records, and `state.yjs` can be read and reaches that state vector.
   *    This happens when a save stopped after writing the state and before writing `model.nt`. The state is loaded,
   *    and the save is finished as the next revision.
   * 3. Otherwise a new generation is started from `model.nt`, at revision 1, and the reason is logged. Either
   *    `model.nt` was changed outside the server, or `state.yjs` is missing, cannot be read, is incomplete or is older
   *    than `room.json`. The state of the generation that ends is kept as `state.<generation>.yjs`.
   *
   * A file is the one that `room.json` records when its SHA-256 is the one there. Rule 2 tells a newer state from an
   * older one by its state vector. A deletion advances no clock, so this relies on each change of a client setting
   * its mark as well, as protocol 2's clients do (key design decision 141).
   *
   * Logs the room's damaged lines, which the clients leave out of the model.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, before it touches the disk;
   * - `invalid-record`, if `room.json` cannot be read;
   * - `model-missing`, if neither rule 1 nor rule 2 holds and there is no `model.nt` to start a generation from.
   *
   * Writing the finished save or the new generation can fail as `save` can.
   */
  async open(id: string): Promise<OpenedRoom | undefined> {
    const folder = this.folderOf(id);
    return this.queued(id, async () => {
      const record = await this.readRecord(id);
      if (!record) return undefined;
      await this.removeTemporaryFiles(folder);
      const model = await this.readModel(folder);
      const loaded = await this.readState(folder);
      const reaches = loaded.ok && covers(loaded.vector, record.stateVector);
      if (loaded.ok && reaches && model) {
        const sameTriples = sameLines(loaded.lines, model.lines);
        const modelRecorded = model.sha === record.sha256[MODEL_NT];
        if (sameTriples && modelRecorded && sha256(loaded.state) === record.sha256[STATE]) {
          return { record, state: loaded.state, triples: this.checkLines(id, loaded.lines), how: 'loaded' };
        }
        if (sameTriples || modelRecorded) {
          const next = await this.writeRevision(folder, this.nextRevision(record, loaded.vector), loaded);
          return { record: next, state: loaded.state, triples: this.checkLines(id, loaded.lines), how: 'finished' };
        }
      }
      if (!model) {
        throw new RoomStorageError('model-missing', `Room ${id} cannot be opened, because its model.nt is missing.`);
      }
      const reason = !loaded.ok
        ? loaded.problem
        : !reaches
          ? 'state.yjs is older than room.json'
          : 'model.nt was changed outside the server';
      return this.beginGeneration(folder, record, model.lines, loaded.ok || loaded.exists, MODEL_NT, reason);
    });
  }

  /**
   * Starts a new generation of a room from the triples given, at revision 1, as the commands `compact` and `restore`
   * do (key design decision 140). The new generation refuses every client of the generation that ends, so this is
   * for a room that nobody has open. Keeps the state of the generation that ends as `state.<generation>.yjs`, and
   * logs where the triples come from and why.
   *
   * Throws a `RoomStorageError`:
   * - `invalid-id`, before it touches the disk;
   * - `room-missing`, if the room has not been created;
   * - `invalid-record`, if `room.json` cannot be read.
   *
   * @param lines The triples, as N-Triples lines without their final `.`.
   * @param source Where the triples come from, as the log names it, such as `model.nt`.
   * @param reason Why the generation starts, as the log gives it after "because".
   */
  async startGeneration(id: string, lines: string[], source: string, reason: string): Promise<OpenedRoom> {
    const folder = this.folderOf(id);
    return this.queued(id, async () => {
      const record = await this.readRecord(id);
      if (!record) throw new RoomStorageError(REFUSALS.roomMissing, `Room ${id} has not been created.`);
      await this.removeTemporaryFiles(folder);
      const hasState = await this.fileExists(path.join(folder, STATE));
      return this.beginGeneration(folder, record, [...new Set(lines)].sort(), hasState, source, reason);
    });
  }

  /**
   * Starts a new generation of a room from its triples, at revision 1. Keeps the state of the generation that ends
   * as `state.<generation>.yjs`, unless a state of that name is kept already. One is kept already when a crash
   * stopped an earlier start, and `state.yjs` is then that start's unfinished state, which is not worth keeping.
   */
  private async beginGeneration(
    folder: string,
    record: RoomRecord,
    lines: string[],
    hasState: boolean,
    source: string,
    reason: string,
  ): Promise<OpenedRoom> {
    const doc = docOfLines(lines);
    const snapshot = snapshotOf(doc);
    doc.destroy();
    const generation = this.newGeneration();
    const kept = path.join(folder, `state.${record.generation}.yjs`);
    const keep = hasState && !(await this.fileExists(kept));
    this.log(
      `Room ${record.id}: generation ${generation} starts from ${source}, because ${reason}.` +
        (keep ? ` The state of generation ${record.generation} is kept as ${path.basename(kept)}.` : ''),
    );
    if (keep) await this.files.rename(path.join(folder, STATE), kept);
    const fields = { ...fieldsOf(record), generation, revision: 1, saved: this.now().toISOString(), stateVector: snapshot.vector };
    const next = await this.writeRevision(folder, fields, snapshot);
    // Counts the triples of the new document. Their number can differ from the number of lines given, because two
    // spellings of one triple make one triple, and a line can hold two triples or be damaged.
    const triples = this.checkLines(record.id, snapshot.lines);
    return { record: next, state: snapshot.state, triples, how: 'new-generation', reason };
  }

  /**
   * Checks the lines of a room's `model.nt`, given in the order of the file. Logs the first `LOGGED_LINES` damaged
   * lines, each with its number in the file, so that the person who runs the server can correct them. If there are
   * more, it also logs how many there are in all. The last message says when the file can be corrected. The clients
   * leave out a damaged line without saying so. Returns the number of triples in the other lines.
   */
  private checkLines(id: string, lines: string[]): number {
    const triples = triplesOf(lines);
    const damaged = triples.flatMap((found, i) => (found.length === 0 ? [i] : []));
    for (const i of damaged.slice(0, LOGGED_LINES)) {
      const line = lines[i]!;
      const text = escaped(JSON.stringify(line.slice(0, LOGGED_CHARACTERS))) + (line.length > LOGGED_CHARACTERS ? '…' : '');
      this.log(`Room ${id}: line ${i + 1} of model.nt is damaged, so the people in the room do not get it: ${text}`);
    }
    if (damaged.length > LOGGED_LINES) this.log(`Room ${id}: model.nt has ${damaged.length} damaged lines in all.`);
    if (damaged.length > 0) {
      this.log(`Room ${id}: correct model.nt only while the server is stopped, because a running server replaces the file each time it saves the room.`);
    }
    return triples.flat().length;
  }

  /**
   * Writes a revision's files, each through a temporary file that is flushed and renamed into place: `state.yjs`,
   * `model.nt`, `model.trig`, and `room.json` last. Then flushes the folder. Returns the record written.
   */
  private async writeRevision(folder: string, fields: Omit<RoomRecord, 'sha256'>, snapshot: Snapshot): Promise<RoomRecord> {
    const nt = ntOf(snapshot.lines);
    const trig = await Promise.resolve()
      .then(() => this.options.trigOf(snapshot.lines))
      .catch((err: unknown) => {
        this.log(`Room ${fields.id}: model.trig is not written, because la-gram could not write the model as TriG: ${loggedMessageOf(err)}`);
        return undefined;
      });
    const record: RoomRecord = { ...fields, sha256: { [MODEL_NT]: sha256(nt), [STATE]: sha256(snapshot.state) } };
    await this.replace(folder, STATE, snapshot.state);
    await this.replace(folder, MODEL_NT, nt);
    // model.nt is the model of record, so the save goes on without the TriG. The last revision's TriG is removed,
    // because it no longer shows the model.
    if (trig === undefined) await this.files.remove(path.join(folder, MODEL_TRIG));
    else await this.replace(folder, MODEL_TRIG, trig);
    await this.replace(folder, ROOM_JSON, `${JSON.stringify(record, null, 2)}\n`);
    await this.files.syncDir(folder);
    return record;
  }

  /** Throws `too-large` if a model has more triples or more bytes than `maxTriples` allows. */
  private checkSize(lines: string[]): void {
    const { maxTriples } = this.options;
    const problem = maxTriples === undefined ? undefined : tooLarge(lines, maxTriples);
    if (problem) throw new RoomStorageError(REFUSALS.tooLarge, problem);
  }

  /** Replaces a file whole: writes and flushes a temporary file, and renames it into place. */
  private async replace(folder: string, name: string, content: Uint8Array | string): Promise<void> {
    const file = path.join(folder, name);
    await this.files.write(file + TEMPORARY, content);
    await this.files.rename(file + TEMPORARY, file);
  }

  private nextRevision(record: RoomRecord, vector: StateVector): Omit<RoomRecord, 'sha256'> {
    return { ...fieldsOf(record), revision: record.revision + 1, saved: this.now().toISOString(), stateVector: vector };
  }

  /** Returns the text of the `room.json` in a room's folder, or `undefined` if there is none. */
  private async recordText(folder: string): Promise<string | undefined> {
    try {
      return new TextDecoder().decode(await this.files.read(path.join(folder, ROOM_JSON)));
    } catch (err) {
      if (codeOf(err) === 'ENOENT' || codeOf(err) === 'ENOTDIR') return undefined;
      throw err;
    }
  }

  /** Returns a room's record, or `undefined` if the room has not been created. */
  private async readRecord(id: string): Promise<RoomRecord | undefined> {
    const text = await this.recordText(this.folderOf(id));
    return text === undefined ? undefined : parseRecord(text, id);
  }

  /** Returns a room's `model.nt`: its SHA-256 and its triples. Returns `undefined` if there is none. */
  private async readModel(folder: string): Promise<{ sha: string; lines: string[] } | undefined> {
    let bytes: Uint8Array;
    try {
      bytes = await this.files.read(path.join(folder, MODEL_NT));
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return undefined;
      throw err;
    }
    return { sha: sha256(bytes), lines: linesOfNt(new TextDecoder().decode(bytes)) };
  }

  /** Reads a room's `state.yjs` and loads it into a document of its own, to see what it holds. */
  private async readState(folder: string): Promise<LoadedState> {
    let state: Uint8Array;
    try {
      state = await this.files.read(path.join(folder, STATE));
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return { ok: false, exists: false, problem: 'state.yjs is missing' };
      throw err;
    }
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, state);
      // A state that refers to changes it does not hold is missing part of itself.
      if (doc.store.pendingStructs || doc.store.pendingDs) return { ok: false, exists: true, problem: 'state.yjs is incomplete' };
      return { ok: true, state, lines: linesOf(doc), vector: vectorOf(doc) };
    } catch (err) {
      return { ok: false, exists: true, problem: `state.yjs cannot be read (${messageOf(err)})` };
    } finally {
      doc.destroy();
    }
  }

  /** Returns the size of a room's `state.yjs` in bytes, or 0 if there is none. */
  private async stateBytes(folder: string): Promise<number> {
    return this.files.stat(path.join(folder, STATE)).then(
      ({ size }) => size,
      () => 0,
    );
  }

  private async fileExists(file: string): Promise<boolean> {
    try {
      await this.files.stat(file);
      return true;
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return false;
      throw err;
    }
  }

  /** Returns the names in a folder, or `undefined` if there is no such folder. */
  private async namesIn(folder: string): Promise<string[] | undefined> {
    try {
      return await this.files.list(folder);
    } catch (err) {
      if (codeOf(err) === 'ENOENT' || codeOf(err) === 'ENOTDIR') return undefined;
      throw err;
    }
  }

  /** Removes the temporary files that a save stopped by a crash left in a room's folder. */
  private async removeTemporaryFiles(folder: string): Promise<void> {
    for (const name of (await this.namesIn(folder)) ?? []) {
      if (name.endsWith(TEMPORARY)) await this.files.remove(path.join(folder, name));
    }
  }

  private newGeneration(): string {
    return toBase32(this.randomBytes(GENERATION_BYTES));
  }

  /** Returns a room's folder. Throws `invalid-id` for an id that breaks the rule, so no other path is ever touched. */
  private folderOf(id: string): string {
    if (!isRoomId(id)) throw new RoomStorageError('invalid-id', `${JSON.stringify(id)} is not a room id.`);
    return path.join(this.dataDir, id);
  }

  /** Runs a task once the room's earlier tasks have finished, so that two saves of one room never interleave. */
  private queued<T>(id: string, task: () => Promise<T>): Promise<T> {
    const run = (this.tasks.get(id) ?? Promise.resolve()).then(task);
    const done = run.then(
      () => undefined,
      () => undefined,
    );
    this.tasks.set(id, done);
    void done.then(() => {
      if (this.tasks.get(id) === done) this.tasks.delete(id);
    });
    return run;
  }
}
