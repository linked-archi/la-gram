/**
 * The file operations that the room storage and the data folder's lock use, as an interface. A test runs the
 * storage on files kept in memory, and stops or fails it at any one of these operations, as a crash or a full disk
 * would (key design decision 147). `nodeFiles` is the implementation on the disk.
 */
import { open, readFile, readdir, mkdir, rename, rm, stat, utimes } from 'node:fs/promises';

/** The file operations of the room storage. Each throws Node's errors, with their `code`, such as `ENOENT`. */
export interface RoomFiles {
  /** Returns a file's content. Throws an error with the code `ENOENT` if there is no such file. */
  read(file: string): Promise<Uint8Array>;
  /**
   * Creates or replaces a file, and flushes its content to the disk before it returns. A rename that follows then
   * cannot put a file in place whose content is not on the disk yet.
   */
  write(file: string, content: Uint8Array | string): Promise<void>;
  /** Creates a file and flushes it to the disk. Throws an error with the code `EEXIST` if the file exists. */
  create(file: string, content: string): Promise<void>;
  /** Renames a file. A file that already has the new name is replaced. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file. Does nothing if there is no such file. */
  remove(file: string): Promise<void>;
  /** Creates a folder, and the folders above it that are missing. */
  makeDir(dir: string): Promise<void>;
  /** Removes a folder with everything in it. Does nothing if there is no such folder. */
  removeDir(dir: string): Promise<void>;
  /** Returns the names in a folder. Throws an error with the code `ENOENT` if there is no such folder. */
  list(dir: string): Promise<string[]>;
  /**
   * Flushes a folder's list of files to the disk, so that the files created and renamed in it stay so after a
   * power cut. Does nothing on a system that cannot flush a folder, such as Windows.
   */
  syncDir(dir: string): Promise<void>;
  /**
   * Returns a file's size in bytes, and when it was last changed, in milliseconds since 1970. A folder is changed when
   * a file in it is created, renamed or removed.
   */
  stat(file: string): Promise<{ size: number; modified: number }>;
  /** Sets the time a file was last changed to now. */
  touch(file: string): Promise<void>;
}

/** Error codes of a folder that the system cannot open or flush, which `syncDir` passes over. */
const FOLDER_NOT_FLUSHED = new Set(['EISDIR', 'EPERM', 'EINVAL', 'ENOTSUP', 'EBADF']);

/** Writes content to a file opened with the given flags, flushes it to the disk and closes it. */
async function writeFlushed(file: string, content: Uint8Array | string, flags: 'w' | 'wx'): Promise<void> {
  const handle = await open(file, flags);
  try {
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** The room storage's file operations on the disk, with Node's `fs`. */
export const nodeFiles: RoomFiles = {
  async read(file) {
    return readFile(file);
  },
  write: (file, content) => writeFlushed(file, content, 'w'),
  create: (file, content) => writeFlushed(file, content, 'wx'),
  rename: (from, to) => rename(from, to),
  remove: (file) => rm(file, { force: true }),
  async makeDir(dir) {
    await mkdir(dir, { recursive: true });
  },
  removeDir: (dir) => rm(dir, { recursive: true, force: true }),
  list: (dir) => readdir(dir),
  async syncDir(dir) {
    let handle;
    try {
      handle = await open(dir, 'r');
      await handle.sync();
    } catch (err) {
      if (!FOLDER_NOT_FLUSHED.has((err as NodeJS.ErrnoException).code ?? '')) throw err;
    } finally {
      await handle?.close();
    }
  },
  async stat(file) {
    const { size, mtimeMs } = await stat(file);
    return { size, modified: mtimeMs };
  },
  async touch(file) {
    const now = new Date();
    await utimes(file, now, now);
  },
};
