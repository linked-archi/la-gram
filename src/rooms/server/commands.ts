/**
 * The commands of the room server, which work on its data folder while no server uses it (key design decisions 140, 143
 * and 189). `bin.ts` runs one when the program is given the command's name:
 *
 *   migrate                 moves the rooms of earlier versions of the server into folders, as the server does when
 *                           it starts
 *   compact <id>            starts a new generation of a room from its model, which makes its state.yjs small again
 *   restore <id> <folder>   puts a room back from a copy of its folder, as a new generation
 *   delete <id>             deletes a room, with everything that the server keeps of it
 *
 * Each command takes the data folder's lock, so it does not run while a server uses the folder. `compact` and
 * `restore` start a new generation of the room, and the server then refuses every client of the generation before.
 * They are for a room that nobody has open: a window with changes that the server never saved leaves the room with
 * them.
 */
import path from 'node:path';
import * as Y from 'yjs';
import { isRoomId, isRoomName } from '../protocol.js';
import { DataFolderLock, DataFolderLockedError, LOCK_REFRESH_MS } from './data-lock.js';
import { nodeFiles, type RoomFiles } from './files.js';
import { deleteOldFiles, migrateRooms } from './migration.js';
import { RoomWriter } from './room-snapshot.js';
import { MODEL_NT, ROOM_JSON, RoomStorage, docOfLines, linesOf, linesOfNt } from './storage.js';

/** What `rooms-server help` prints. */
export const USAGE = [
  'Usage: rooms-server [command]',
  '',
  'With no command, it starts the server that holds the rooms in which several people edit one la-gram model.',
  '',
  'Commands that work on the folder with the rooms, while no server uses it:',
  '',
  '  migrate                 move the rooms of earlier versions of the server into folders, as the server does',
  '                          when it starts',
  '  compact <id>            start a new generation of a room from its model, which makes its state.yjs small again',
  '  restore <id> <folder>   put a room back from a copy of its folder, as a new generation',
  '  delete <id>             delete a room, with everything that the server keeps of it',
  '',
  'compact and restore are for a room that nobody has open.',
  '',
  'Other commands:',
  '',
  '  help                    print this text',
  '  --version               print the version of rooms-server',
  '',
  'Environment variables:',
  '',
  '  PORT                    TCP port to listen on. Default: 1234',
  '  HOST                    address to listen on. Default: 127.0.0.1, which only this computer reaches. 0.0.0.0 is',
  '                          every network interface. The server checks nobody, so whoever reaches it can read and',
  '                          change every room',
  '  DATA_DIR                folder with the rooms. Default: data/rooms in the current folder',
  '  MAX_TRIPLES             largest number of triples in the model of a room. Default: 100000',
  '  MAX_ROOMS               largest number of rooms. Default: no limit',
  '  DELETE_AFTER_DAYS       number of days after which a room that nobody has changed is deleted. Default: never',
  '  DELETABLE_BY            who can delete a room while they are in it: everybody or nobody. Default: everybody',
].join('\n');

/** Number of arguments of each command after its name. */
const ARGUMENTS = new Map([
  ['migrate', 0],
  ['compact', 1],
  ['restore', 2],
  ['delete', 1],
]);
/** Exit code of a command that failed. */
const FAILED = 1;
/** Exit code of a command given the wrong arguments. */
const MISUSED = 2;

/** What `runCommand` works with. */
export interface CommandOptions {
  /** The data folder. */
  dataDir: string;
  /** The file operations. Node's by default. */
  files?: RoomFiles;
  /** Writes a line of what the command did. By default to the standard output. */
  print?: (line: string) => void;
  /** Writes a line that says why the command failed. By default to the standard error. */
  printError?: (line: string) => void;
}

function codeOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | undefined)?.code;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Runs a command on a data folder, and returns the exit code for the process: 0 when the command succeeded, 1 when
 * it failed, and 2 when its name or its arguments are wrong. `help` prints the usage.
 */
export async function runCommand(args: string[], options: CommandOptions): Promise<number> {
  const { dataDir } = options;
  const files = options.files ?? nodeFiles;
  const print = options.print ?? ((line: string) => console.log(line));
  const printError = options.printError ?? ((line: string) => console.error(line));
  const [name = '', ...rest] = args;

  if (name === 'help' || name === '--help' || name === '-h') {
    print(USAGE);
    return 0;
  }
  if (ARGUMENTS.get(name) !== rest.length) {
    printError(USAGE);
    return MISUSED;
  }
  const [id = '', folder = ''] = rest;
  if (name !== 'migrate' && !isRoomId(id)) {
    printError(`"${id}" is not a room id. A room's id has 16 to 64 lowercase letters, digits and hyphens.`);
    return MISUSED;
  }

  let lock: DataFolderLock;
  try {
    lock = await DataFolderLock.take(dataDir, { files });
  } catch (err) {
    // Another error, such as a data folder that cannot be created, is said in one line too, without a stack trace.
    printError(
      err instanceof DataFolderLockedError
        ? `${err.message} ${name} runs only while no server uses the folder.`
        : `${name} stopped: ${messageOf(err)}`,
    );
    return FAILED;
  }
  // A long migration takes longer than the time after which a lock that is not refreshed counts as left.
  const refresh = setInterval(() => {
    lock.refresh().catch((err: unknown) => {
      printError(`${messageOf(err)} ${name} stops. Run it again once no other process uses the folder.`);
      process.exit(FAILED);
    });
  }, LOCK_REFRESH_MS);
  refresh.unref();
  const writer = new RoomWriter();
  const storage = new RoomStorage({ dataDir, files, log: print, trigOf: (lines) => writer.write(lines) });

  /** Moves the rooms of earlier versions into folders. Fails if a stem had to be left where it is. */
  const migrate = async (): Promise<number> => {
    const { moved, left } = await migrateRooms({ dataDir, storage, files, log: print });
    if (moved.length === 0 && left.length === 0) print(`${dataDir} has no rooms of an earlier version of the server.`);
    return left.length > 0 ? FAILED : 0;
  };

  /**
   * Starts a new generation of a room from its model. The Yjs state then holds the model's triples alone, without
   * the history of every edit, which makes it about the size of `model.nt` (key design decision 140).
   */
  const compact = async (): Promise<number> => {
    const before = await storage.room(id);
    if (!before) {
      printError(`No room with the id ${id} has been created in ${dataDir}.`);
      return FAILED;
    }
    const opened = (await storage.open(id))!;
    if (opened.how === 'new-generation') {
      print(`Room ${id} ("${opened.record.name}") is compact already, because opening it started a new generation.`);
      return 0;
    }
    const doc = new Y.Doc();
    Y.applyUpdate(doc, opened.state);
    const lines = linesOf(doc);
    doc.destroy();
    const compacted = await storage.startGeneration(id, lines, MODEL_NT, 'the room is compacted');
    print(
      `Room ${id} ("${compacted.record.name}") is compacted. Its state.yjs has ${compacted.state.length} bytes, ` +
        `${before.stateBytes} before.`,
    );
    return 0;
  };

  /**
   * Puts a room back from a copy of its folder, as a new generation, so that every window in the room takes the copy's
   * model. Creates the room again if its folder is gone, under the copy's name.
   */
  const restore = async (): Promise<number> => {
    const copy = path.resolve(folder);
    const source = path.join(copy, MODEL_NT);
    let nt: Uint8Array;
    try {
      nt = await files.read(source);
    } catch (err) {
      if (codeOf(err) !== 'ENOENT' && codeOf(err) !== 'ENOTDIR') throw err;
      printError(`${copy} has no ${MODEL_NT}, so it is not a copy of a room's folder.`);
      return FAILED;
    }
    const lines = linesOfNt(new TextDecoder().decode(nt));
    // The copy's room.json says whose copy it is. A copy without one, or with one that cannot be read, is taken as
    // the copy of the room named, because its model.nt is all that a restore needs.
    const copied = await files.read(path.join(copy, ROOM_JSON)).then(
      (bytes) => {
        try {
          return JSON.parse(new TextDecoder().decode(bytes)) as { id?: unknown; name?: unknown };
        } catch {
          return undefined;
        }
      },
      () => undefined,
    );
    if (typeof copied?.id === 'string' && copied.id !== id) {
      printError(`${copy} is a copy of room ${copied.id}, not of room ${id}.`);
      return FAILED;
    }
    if (await storage.exists(id)) {
      const restored = await storage.startGeneration(id, lines, source, 'the room is restored from a copy');
      print(`Room ${id} ("${restored.record.name}") is restored, with the ${restored.triples} triples of ${source}.`);
      return 0;
    }
    const roomName = isRoomName(copied?.name) && copied.name !== '' ? copied.name : id;
    const doc = docOfLines(lines);
    const record = await storage.create(id, roomName, doc);
    // Opening the room logs its damaged lines and counts the triples of the others.
    const { triples } = (await storage.open(id))!;
    print(
      `Room ${id} ("${roomName}") had no folder in ${dataDir}, so it is created again, with the ${triples} ` +
        `triples of ${source}, in generation ${record.generation}.`,
    );
    return 0;
  };

  /** Deletes a room, and the files that `legacy/` keeps of it if it moved out of an earlier version of the server. */
  const deleteRoom = async (): Promise<number> => {
    const hadOldFiles = await deleteOldFiles(dataDir, files, id);
    const deleted = await storage.delete(id);
    if (!deleted && !hadOldFiles) {
      printError(`No room with the id ${id} has been created in ${dataDir}.`);
      return FAILED;
    }
    print(`Room ${id}${deleted?.name === undefined ? '' : ` ("${deleted.name}")`} is deleted.`);
    return 0;
  };

  try {
    if (name === 'migrate') return await migrate();
    if (name === 'compact') return await compact();
    if (name === 'delete') return await deleteRoom();
    return await restore();
  } catch (err) {
    printError(`${name} stopped: ${messageOf(err)}`);
    return FAILED;
  } finally {
    clearInterval(refresh);
    writer.dispose();
    await lock.release();
  }
}
