/**
 * Files kept in memory, for testing the room storage and the data folder's lock (key design decision 147).
 *
 * Each operation that changes the files is a step. A test can stop the program before any step, as a crash would.
 * That step and every later operation then throw `Stopped`, and the files stay as the earlier steps left them. A
 * test can also fail one step with an error code, such as `ENOSPC` for a full disk, and let the later steps work.
 */
import path from 'node:path';
import type { RoomFiles } from '../files.js';

/** Thrown by every operation once the files have stopped, as nothing runs after a crash. */
export class Stopped extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Stopped';
  }
}

function errorWithCode(code: string, file: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${file}`), { code });
}

export class MemoryFiles implements RoomFiles {
  /** Each file's content, by path. */
  readonly content = new Map<string, Uint8Array>();
  /** When each file and each folder was last changed, by path, in milliseconds since 1970. */
  readonly modified = new Map<string, number>();
  readonly folders = new Set<string>();
  /** The steps taken, each as its operation and its file's name, such as `rename state.yjs.tmp`. */
  readonly steps: string[] = [];
  /** The time that a change gives a file, in milliseconds since 1970. A test moves it on. */
  time = Date.UTC(2026, 11, 22, 12);
  private stopAt = Infinity;
  private stopped = false;
  private failure?: { step: number; code: string };

  /** Makes the step with this index, and everything after it, throw `Stopped`, as if the program crashed there. */
  stopBefore(step: number): void {
    this.stopAt = step;
  }

  /** Makes the step with this index fail with an error of this code. The steps after it work. */
  failStep(step: number, code: string): void {
    this.failure = { step, code };
  }

  /** Lets every operation work again, as for a new program that finds the files the last one left. */
  restart(): void {
    this.stopAt = Infinity;
    this.stopped = false;
    this.failure = undefined;
  }

  /** Returns a file's content as text. Throws if there is no such file. */
  text(file: string): string {
    const bytes = this.content.get(file);
    if (!bytes) throw new Error(`No file ${file}`);
    return new TextDecoder().decode(bytes);
  }

  /** Sets a file's content without taking a step, as a person or another program changes it. */
  put(file: string, content: Uint8Array | string): void {
    if (!this.content.has(file)) this.modified.set(path.dirname(file), this.time);
    this.content.set(file, typeof content === 'string' ? new TextEncoder().encode(content) : content.slice());
    this.modified.set(file, this.time);
  }

  async read(file: string): Promise<Uint8Array> {
    this.running();
    const bytes = this.content.get(file);
    if (!bytes) throw errorWithCode('ENOENT', file);
    return bytes.slice();
  }

  async write(file: string, content: Uint8Array | string): Promise<void> {
    this.inFolder(file);
    this.step('write', file);
    this.put(file, content);
  }

  async create(file: string, content: string): Promise<void> {
    this.inFolder(file);
    if (this.content.has(file)) throw errorWithCode('EEXIST', file);
    this.step('create', file);
    this.put(file, content);
  }

  async rename(from: string, to: string): Promise<void> {
    this.running();
    const bytes = this.content.get(from);
    if (!bytes) throw errorWithCode('ENOENT', from);
    this.inFolder(to);
    this.step('rename', from);
    this.content.delete(from);
    this.modified.delete(from);
    this.content.set(to, bytes);
    this.modified.set(to, this.time);
    for (const folder of [path.dirname(from), path.dirname(to)]) this.modified.set(folder, this.time);
  }

  async remove(file: string): Promise<void> {
    this.running();
    if (!this.content.has(file)) return;
    this.step('remove', file);
    this.content.delete(file);
    this.modified.delete(file);
    this.modified.set(path.dirname(file), this.time);
  }

  async makeDir(dir: string): Promise<void> {
    this.running();
    if (this.folders.has(dir)) return;
    this.step('makeDir', dir);
    for (let folder = dir; !this.folders.has(folder); folder = path.dirname(folder)) {
      this.folders.add(folder);
      this.modified.set(folder, this.time);
    }
  }

  /** Takes a step for each file in the folder and in the folders inside it, and one for each of the folders. */
  async removeDir(dir: string): Promise<void> {
    this.running();
    if (!this.folders.has(dir)) return;
    for (const name of await this.list(dir)) {
      const entry = path.join(dir, name);
      await (this.folders.has(entry) ? this.removeDir(entry) : this.remove(entry));
    }
    this.step('removeDir', dir);
    this.folders.delete(dir);
    this.modified.delete(dir);
  }

  async list(dir: string): Promise<string[]> {
    this.running();
    if (!this.folders.has(dir)) throw errorWithCode('ENOENT', dir);
    const names = [...this.content.keys(), ...this.folders]
      .filter((entry) => entry !== dir && path.dirname(entry) === dir)
      .map((entry) => path.basename(entry));
    return names.sort();
  }

  async syncDir(dir: string): Promise<void> {
    this.running();
    if (!this.folders.has(dir)) throw errorWithCode('ENOENT', dir);
    this.step('syncDir', dir);
  }

  async stat(file: string): Promise<{ size: number; modified: number }> {
    this.running();
    const bytes = this.content.get(file);
    if (!bytes && !this.folders.has(file)) throw errorWithCode('ENOENT', file);
    return { size: bytes?.length ?? 0, modified: this.modified.get(file) ?? this.time };
  }

  async touch(file: string): Promise<void> {
    this.running();
    if (!this.content.has(file)) throw errorWithCode('ENOENT', file);
    this.step('touch', file);
    this.modified.set(file, this.time);
  }

  /** Throws `Stopped` once the files have stopped. */
  private running(): void {
    if (this.stopped) throw new Stopped('stopped');
  }

  /** Throws `ENOENT`, as a real file system does, for a file whose folder does not exist. */
  private inFolder(file: string): void {
    this.running();
    if (!this.folders.has(path.dirname(file))) throw errorWithCode('ENOENT', file);
  }

  /** Counts a step, and stops or fails it as the test asked. */
  private step(operation: string, file: string): void {
    const index = this.steps.length;
    if (index >= this.stopAt) {
      this.stopped = true;
      throw new Stopped(`stopped before step ${index}, ${operation} ${path.basename(file)}`);
    }
    this.steps.push(`${operation} ${path.basename(file)}`);
    if (this.failure?.step === index) throw errorWithCode(this.failure.code, file);
  }
}
