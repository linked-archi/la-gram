/**
 * Moves the rooms of earlier versions of the server into folders (key design decision 143). The server does it when it
 * starts, and the command `migrate` does it by hand.
 *
 * Earlier versions kept each room as files in the data folder, named after the room: `<stem>.nt`, the model of
 * record, with `<stem>.ttl` up to la-gram 0.4 and `<stem>.trig` from 0.5 on. The stem is the room's name with `_` for
 * each run of characters that a file name cannot hold, cut at 120 characters.
 *
 * Each `<stem>.nt` becomes a room with a new id, named after the stem, at revision 1 of a new generation. The stem's
 * files then move to `legacy/`, and `legacy/migrated.json` lists each stem with the id of its room. No old name is
 * resolved: an address that names a room by its name finds no room, and the list gives the new addresses.
 *
 * A stem cannot say which names were saved under it. `Review One` and `Review_One` were both saved as `Review_One`,
 * and a name longer than 120 characters lost its end. The list therefore marks a stem that has `_` or is 120
 * characters long as `ambiguous`, so that whoever runs the server can check with the people who used it.
 *
 * A crash can stop the move of a room at any step. Before the migration creates a room, it writes the stem and the
 * room's id to `legacy/migrating.json`. The next migration finishes that room first, with the same id, so each stem
 * becomes one room.
 *
 * `deleteOldFiles` deletes the files that `legacy/` keeps of a room, when the room itself is deleted.
 */
import path from 'node:path';
import { newRoomId } from '../protocol.js';
import { nodeFiles, type RoomFiles } from './files.js';
import { docOfLines, linesOfNt, type RoomStorage } from './storage.js';

/** Folder in the data folder that holds the files of earlier versions, once their rooms have moved into folders. */
export const LEGACY_DIR = 'legacy';
/** Name of the list of the rooms that have moved, in `legacy/`. */
export const MIGRATED_LIST = 'migrated.json';
/** Name of the file in `legacy/` that holds the room being moved, until its files are in `legacy/`. */
const MIGRATING = 'migrating.json';
/** Version of the layout of `migrated.json`. */
const LIST_FORMAT = 1;
/** Length in characters at which an earlier version cut a stem, so that a longer name lost its end. */
const STEM_LENGTH = 120;
/** Ending of the temporary file that each file of a room is written to before it is renamed into place. */
const TEMPORARY = '.tmp';

/** A room that has moved out of the files of an earlier version, as `migrated.json` lists it. */
export interface MigratedRoom {
  /** Name of the room's files in the earlier version, without their ending. It is the room's name now. */
  stem: string;
  /** Id of the room that the files became. */
  id: string;
  /** When the room moved, as an ISO 8601 time. */
  migrated: string;
  /** Number of triples in the room's model. */
  triples: number;
  /** Names of the room's files in `legacy/`. */
  files: string[];
  /** Whether several room names may have been saved under the stem, because it has `_` or is 120 characters long. */
  ambiguous: boolean;
}

/** What a migration did. */
export interface Migration {
  /** The rooms that moved, in the order of their stems. */
  moved: MigratedRoom[];
  /** The stems left where they are, because `legacy/` has a file of the same name from an earlier migration. */
  left: string[];
}

/** What `migrateRooms` works with. */
export interface MigrationOptions {
  /** The data folder. */
  dataDir: string;
  /** The rooms of the data folder, which the moved rooms are created in. */
  storage: RoomStorage;
  /** The file operations. Node's by default. */
  files?: RoomFiles;
  /** Reports the rooms that moved, and the stems left where they are. */
  log?: (message: string) => void;
  /** Returns the current time. */
  now?: () => Date;
  /** Returns a new room id. */
  newId?: () => string;
}

/** The room that `migrating.json` holds: one whose move a crash may have stopped. */
interface Moving {
  stem: string;
  id: string;
}

function codeOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | undefined)?.code;
}

/** Returns a text with each character that has a meaning in a regular expression escaped. */
function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns whether a file of the data folder belongs to the room of a stem in an earlier version: `<stem>.nt`,
 * `<stem>.ttl` or `<stem>.trig`, or a temporary file that a crash left while one of those was written, such as
 * `<stem>.nt.4242.tmp`.
 */
function isFileOf(stem: string, name: string): boolean {
  return new RegExp(`^${escaped(stem)}\\.(?:nt|ttl|trig)(?:\\.\\d+${escaped(TEMPORARY)})?$`).test(name);
}

/** Returns whether several room names may have been saved under a stem, because it has `_` or is 120 characters long. */
export function isAmbiguous(stem: string): boolean {
  return stem.includes('_') || stem.length === STEM_LENGTH;
}

/**
 * Returns the stems of the rooms of earlier versions in a data folder, sorted: the names of its `.nt` files without
 * their ending. A hidden file, whose name starts with `.`, is none of them.
 */
async function stemsIn(files: RoomFiles, dataDir: string): Promise<string[]> {
  let names: string[];
  try {
    names = await files.list(dataDir);
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return [];
    throw err;
  }
  return names
    .filter((name) => name.endsWith('.nt') && !name.startsWith('.'))
    .map((name) => name.slice(0, -'.nt'.length))
    .sort();
}

/** Returns a file of `legacy/` as JSON, or `undefined` if there is no such file. */
async function readJson(files: RoomFiles, dataDir: string, name: string): Promise<unknown> {
  let text: string;
  try {
    text = new TextDecoder().decode(await files.read(path.join(dataDir, LEGACY_DIR, name)));
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return undefined;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${LEGACY_DIR}/${name} in ${dataDir} is not JSON. Correct it or move it away, then try again.`);
  }
}

/** Writes a file of `legacy/` whole: a temporary file, flushed, then renamed into place. */
async function replace(files: RoomFiles, dataDir: string, name: string, content: string): Promise<void> {
  const file = path.join(dataDir, LEGACY_DIR, name);
  await files.write(file + TEMPORARY, content);
  await files.rename(file + TEMPORARY, file);
}

/** Returns the rooms that `migrated.json` lists, or none if there is no such file. */
async function readList(files: RoomFiles, dataDir: string): Promise<MigratedRoom[]> {
  const value = (await readJson(files, dataDir, MIGRATED_LIST)) as { format?: unknown; rooms?: unknown } | undefined;
  if (value !== undefined && (value.format !== LIST_FORMAT || !Array.isArray(value.rooms))) {
    throw new Error(
      `${LEGACY_DIR}/${MIGRATED_LIST} in ${dataDir} is not a list of moved rooms. Correct it or move it away, then try again.`,
    );
  }
  return (value?.rooms ?? []) as MigratedRoom[];
}

/** Writes `migrated.json` with these rooms. */
async function writeList(files: RoomFiles, dataDir: string, rooms: MigratedRoom[]): Promise<void> {
  await replace(files, dataDir, MIGRATED_LIST, `${JSON.stringify({ format: LIST_FORMAT, rooms }, null, 2)}\n`);
}

/**
 * Deletes the files that `legacy/` keeps of a room that moved out of an earlier version, and takes the room out of
 * `migrated.json`. Returns whether there was such a room. The caller deletes the room itself after that, so that a
 * deletion which a crash stops can be done again.
 */
export async function deleteOldFiles(dataDir: string, files: RoomFiles, id: string): Promise<boolean> {
  const rooms = await readList(files, dataDir);
  const moved = rooms.find((room) => room.id === id);
  if (!moved) return false;
  for (const name of moved.files.filter((name) => isFileOf(moved.stem, name))) {
    await files.remove(path.join(dataDir, LEGACY_DIR, name));
  }
  await writeList(files, dataDir, rooms.filter((room) => room !== moved));
  await files.syncDir(path.join(dataDir, LEGACY_DIR));
  return true;
}

/**
 * Moves the rooms of earlier versions in a data folder into folders, and returns what it did. A room whose move a
 * crash stopped is finished first. The caller holds the data folder's lock.
 *
 * Throws what the file system throws, such as `ENOSPC`. The next migration then goes on from where this one stopped.
 */
export async function migrateRooms(options: MigrationOptions): Promise<Migration> {
  const { dataDir, storage } = options;
  const files = options.files ?? nodeFiles;
  const log = options.log ?? ((message: string) => console.log(message));
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? newRoomId;
  const legacy = path.join(dataDir, LEGACY_DIR);
  const decoder = new TextDecoder();

  /** Adds a room to `migrated.json`, unless the list has it already because a crash stopped the move after that. */
  const list = async (room: MigratedRoom) => {
    const rooms = await readList(files, dataDir);
    if (rooms.some((listed) => listed.id === room.id)) return;
    await writeList(files, dataDir, [...rooms, room]);
  };

  /**
   * Moves the room of a stem into the folder of `id`, or finishes a move that a crash stopped. Each step can be taken
   * again: a room that exists is not created again, a file in `legacy/` is not moved again, and a room in the list is
   * not listed again.
   */
  const move = async ({ stem, id }: Moving): Promise<MigratedRoom> => {
    const nt = `${stem}.nt`;
    const atTop = (await files.list(dataDir)).filter((name) => isFileOf(stem, name));
    // The model moves last, because the .nt file is what marks a room of an earlier version. Until the move is done,
    // the data folder then still shows the room, to a person who looks and to the next migration.
    const model = path.join(atTop.includes(nt) ? dataDir : legacy, nt);
    const lines = linesOfNt(decoder.decode(await files.read(model)));
    const doc = docOfLines(lines);
    if (!(await storage.exists(id))) await storage.create(id, stem, doc);
    for (const name of [...atTop.filter((other) => other !== nt), ...atTop.filter((other) => other === nt)]) {
      await files.rename(path.join(dataDir, name), path.join(legacy, name));
    }
    // The renames are in the lists of files of both folders, which have to reach the disk too.
    await files.syncDir(dataDir);
    await files.syncDir(legacy);
    const moved: MigratedRoom = {
      stem,
      id,
      migrated: now().toISOString(),
      // Opening the room logs its damaged lines and counts the triples of the others.
      triples: (await storage.open(id))!.triples,
      files: (await files.list(legacy)).filter((name) => isFileOf(stem, name)),
      ambiguous: isAmbiguous(stem),
    };
    await list(moved);
    await files.remove(path.join(legacy, MIGRATING));
    await files.syncDir(legacy);
    return moved;
  };

  const migration: Migration = { moved: [], left: [] };
  const unfinished = (await readJson(files, dataDir, MIGRATING)) as Partial<Moving> | undefined;
  if (unfinished !== undefined) {
    if (typeof unfinished.stem !== 'string' || typeof unfinished.id !== 'string') {
      throw new Error(`${LEGACY_DIR}/${MIGRATING} in ${dataDir} names no room. Correct it or move it away, then try again.`);
    }
    migration.moved.push(await move({ stem: unfinished.stem, id: unfinished.id }));
  }

  const stems = await stemsIn(files, dataDir);
  const atTop = stems.length > 0 ? await files.list(dataDir) : [];
  for (const stem of stems) {
    const own = atTop.filter((name) => isFileOf(stem, name));
    const inLegacy = await files.list(legacy).catch((err: unknown) => {
      if (codeOf(err) === 'ENOENT') return [] as string[];
      throw err;
    });
    // A file of the same name in legacy/ is from an earlier migration. Moving this one would replace it.
    if (own.some((name) => inLegacy.includes(name))) {
      migration.left.push(stem);
      continue;
    }
    await files.makeDir(legacy);
    const moving: Moving = { stem, id: newId() };
    await replace(files, dataDir, MIGRATING, `${JSON.stringify(moving)}\n`);
    migration.moved.push(await move(moving));
  }

  for (const line of describeMigration(migration, dataDir)) log(line);
  return migration;
}

/**
 * Returns what the person who runs the server should know of a migration, as lines to log: the new address of each
 * room that moved, and the stems that were left where they are. Returns no lines if nothing moved and nothing was
 * left.
 */
export function describeMigration({ moved, left }: Migration, dataDir: string): string[] {
  const lines: string[] = [];
  if (moved.length > 0) {
    lines.push(
      moved.length === 1
        ? `Moved a room that an earlier version of the server kept in ${dataDir} into a folder, with a new id. Its old ` +
            `files are in ${LEGACY_DIR}/, and ${LEGACY_DIR}/${MIGRATED_LIST} lists it. An address with the room's old ` +
            "name opens no room, so give the room's new address to the people who used it:"
        : `Moved ${moved.length} rooms that an earlier version of the server kept in ${dataDir} into folders, each with ` +
            `a new id. Their old files are in ${LEGACY_DIR}/, and ${LEGACY_DIR}/${MIGRATED_LIST} lists them. An address ` +
            "with a room's old name opens no room, so give each room's new address to the people who used it:",
    );
    for (const room of moved) {
      lines.push(`  ${room.stem}: ?room=${room.id}` + (room.ambiguous ? `  (several room names may have been saved as ${room.stem})` : ''));
    }
    if (moved.some((room) => room.ambiguous)) {
      lines.push(
        'The earlier version saved names that differ only in characters a file name cannot hold, or after their 120th ' +
          'character, into one file. So a room marked so may hold the work of several rooms. Check it with the people ' +
          'who used it.',
      );
    }
  }
  for (const stem of left) {
    lines.push(
      `${stem}.nt stays in ${dataDir}, because ${LEGACY_DIR}/ has a file of the same name from an earlier migration. ` +
        'Move one of the two away, then start the server again or run migrate.',
    );
  }
  return lines;
}
