/**
 * The lock on a data folder, `.lock`, which keeps a second server, or a command, off the rooms while a server uses
 * them (key design decision 139). The file holds its holder's process id and host name, and the holder refreshes it
 * every `LOCK_REFRESH_MS`.
 *
 * A lock whose holder stopped without removing it is taken over when either is true:
 * - it has not been refreshed for `LOCK_STALE_MS`;
 * - its holder is on this host and is not a running process, or has this process's id. A server restarted in a
 *   container often gets the id that the server before it had.
 */
import os from 'node:os';
import path from 'node:path';
import { nodeFiles, type RoomFiles } from './files.js';

/** Name of the lock file in the data folder. */
export const LOCK_FILE = '.lock';
/** How often the holder of a lock refreshes it, in milliseconds. */
export const LOCK_REFRESH_MS = 10_000;
/** Time after which a lock that has not been refreshed can be taken over, in milliseconds. */
export const LOCK_STALE_MS = 30_000;

/** The holder of a lock, as `.lock` records it. */
export interface LockHolder {
  pid: number;
  host: string;
}

/** What `DataFolderLock.take` works with. Each has the real one as its default. */
export interface DataFolderLockOptions {
  files?: RoomFiles;
  /** This process's id. */
  pid?: number;
  /** This host's name. */
  host?: string;
  /** Returns the current time in milliseconds since 1970, on the clock that gives the files their times. */
  now?: () => number;
  /** Returns whether a process of this host with the given id is running. */
  isRunning?: (pid: number) => boolean;
}

/** Thrown when another holder has the lock of a data folder. */
export class DataFolderLockedError extends Error {
  constructor(
    /** The other holder, if the lock file could be read. */
    readonly holder: LockHolder | undefined,
    dataDir: string,
  ) {
    super(
      holder
        ? `The data folder ${dataDir} is in use by process ${holder.pid} on ${holder.host}.`
        : `The data folder ${dataDir} is in use: its ${LOCK_FILE} cannot be read.`,
    );
    this.name = 'DataFolderLockedError';
  }
}

/** Returns whether a process of this host is running. Sends it signal 0, which only checks that the process exists. */
function processRuns(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // The process exists, but belongs to another user.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Returns the holder that a lock file records. Returns `undefined` if the file records no valid holder. Throws an
 * error with the code `ENOENT` if there is no lock file.
 */
async function readHolder(files: RoomFiles, file: string): Promise<LockHolder | undefined> {
  const text = new TextDecoder().decode(await files.read(file));
  try {
    const { pid, host } = JSON.parse(text) as Partial<LockHolder>;
    // A process id of 0 or less names a group of processes, not one process.
    if (Number.isInteger(pid) && (pid as number) > 0 && typeof host === 'string') return { pid: pid as number, host };
  } catch {
    // The file is not JSON, so the lock counts as held by someone unknown.
  }
  return undefined;
}

function sameHolder(a: LockHolder | undefined, b: LockHolder): boolean {
  return a !== undefined && a.pid === b.pid && a.host === b.host;
}

/** The lock of a data folder, held by this process. */
export class DataFolderLock {
  private constructor(
    private readonly dataDir: string,
    private readonly holder: LockHolder,
    private readonly files: RoomFiles,
  ) {}

  /**
   * Takes the lock of a data folder, and creates the folder if it is missing. Takes over a lock that its holder
   * left, as this module's comment describes.
   *
   * Throws `DataFolderLockedError` while another holder has the lock.
   */
  static async take(dataDir: string, options: DataFolderLockOptions = {}): Promise<DataFolderLock> {
    const files = options.files ?? nodeFiles;
    const holder: LockHolder = { pid: options.pid ?? process.pid, host: options.host ?? os.hostname() };
    const now = options.now ?? Date.now;
    const isRunning = options.isRunning ?? processRuns;
    const file = path.join(dataDir, LOCK_FILE);
    const content = `${JSON.stringify(holder)}\n`;
    await files.makeDir(dataDir);
    // Try twice, because the holder can remove the lock between finding it and reading it.
    for (let attempt = 1; ; attempt++) {
      try {
        await files.create(file, content);
        return new DataFolderLock(dataDir, holder, files);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      }
      let current: LockHolder | undefined;
      let modified: number;
      try {
        current = await readHolder(files, file);
        ({ modified } = await files.stat(file));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT' && attempt < 2) continue;
        throw err;
      }
      const left =
        now() - modified >= LOCK_STALE_MS ||
        (current !== undefined &&
          current.host === holder.host &&
          (current.pid === holder.pid || !isRunning(current.pid)));
      if (!left) throw new DataFolderLockedError(current, dataDir);
      // The file is replaced whole and then read back. When two servers take a left lock over at once, the one that
      // renames first finds the other's lock when it reads it back, unless it reads before the other renames. Then
      // the next `refresh` finds it.
      const temporary = `${file}.${holder.pid}.tmp`;
      await files.write(temporary, content);
      await files.rename(temporary, file);
      const after = await readHolder(files, file).catch(() => undefined);
      if (!sameHolder(after, holder)) throw new DataFolderLockedError(after, dataDir);
      return new DataFolderLock(dataDir, holder, files);
    }
  }

  /**
   * Refreshes the lock, so that it is not taken for one that its holder left. Throws `DataFolderLockedError` if
   * another holder has taken the lock over. This process must then stop using the data folder.
   */
  async refresh(): Promise<void> {
    const file = path.join(this.dataDir, LOCK_FILE);
    const current = await readHolder(this.files, file).catch(() => undefined);
    if (!sameHolder(current, this.holder)) throw new DataFolderLockedError(current, this.dataDir);
    await this.files.touch(file);
  }

  /** Removes the lock, unless another holder has taken it over. */
  async release(): Promise<void> {
    const file = path.join(this.dataDir, LOCK_FILE);
    const current = await readHolder(this.files, file).catch(() => undefined);
    if (sameHolder(current, this.holder)) await this.files.remove(file);
  }
}
