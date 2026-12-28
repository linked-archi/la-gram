/**
 * Tests the lock on a data folder (key design decision 139). Most tests run on files kept in memory, with a clock
 * and a list of running processes that the test sets.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataFolderLock, DataFolderLockedError, LOCK_REFRESH_MS, LOCK_STALE_MS, type DataFolderLockOptions } from '../data-lock.js';
import { MemoryFiles } from './memory-files.js';

const DATA = '/data';
const LOCK = '/data/.lock';

/** Returns the options of the process with this id on this host. Only the processes listed as running are running. */
function as(files: MemoryFiles, pid: number, host: string, running: number[] = []): DataFolderLockOptions {
  return { files, pid, host, now: () => files.time, isRunning: (other) => running.includes(other) };
}

/** Returns what the lock file holds. */
const holderOf = (files: MemoryFiles): unknown => JSON.parse(files.text(LOCK));

describe('taking the lock', () => {
  it('creates the data folder and the lock file, which holds the process id and the host', async () => {
    const files = new MemoryFiles();
    await DataFolderLock.take(DATA, as(files, 100, 'here'));
    expect(files.text(LOCK)).toBe('{"pid":100,"host":"here"}\n');
    expect(files.steps).toEqual(['makeDir data', 'create .lock']);
  });

  it('is refused while a running process of this host holds the lock', async () => {
    const files = new MemoryFiles();
    await DataFolderLock.take(DATA, as(files, 100, 'here'));
    files.time += LOCK_STALE_MS - 1;
    await expect(DataFolderLock.take(DATA, as(files, 200, 'here', [100, 200]))).rejects.toMatchObject({
      name: 'DataFolderLockedError',
      holder: { pid: 100, host: 'here' },
      message: 'The data folder /data is in use by process 100 on here.',
    });
    expect(holderOf(files)).toEqual({ pid: 100, host: 'here' });
  });

  it('takes over the lock of a process of another host once the lock has not been refreshed for 30 seconds', async () => {
    const files = new MemoryFiles();
    await DataFolderLock.take(DATA, as(files, 100, 'there'));
    files.time += LOCK_STALE_MS - 1;
    await expect(DataFolderLock.take(DATA, as(files, 200, 'here'))).rejects.toMatchObject({ holder: { pid: 100, host: 'there' } });
    files.time += 1;
    await DataFolderLock.take(DATA, as(files, 200, 'here'));
    expect(holderOf(files)).toEqual({ pid: 200, host: 'here' });
    expect(files.steps.slice(-2)).toEqual(['write .lock.200.tmp', 'rename .lock.200.tmp']);
  });

  it('takes over at once the lock of a process of this host that is not running', async () => {
    const files = new MemoryFiles();
    await DataFolderLock.take(DATA, as(files, 100, 'here'));
    await DataFolderLock.take(DATA, as(files, 200, 'here', [200]));
    expect(holderOf(files)).toEqual({ pid: 200, host: 'here' });
  });

  it('takes over at once a lock that has this process id, as a server restarted in a container finds it', async () => {
    const files = new MemoryFiles();
    await DataFolderLock.take(DATA, as(files, 1, 'here', [1]));
    await DataFolderLock.take(DATA, as(files, 1, 'here', [1]));
    expect(holderOf(files)).toEqual({ pid: 1, host: 'here' });
    expect(files.steps.slice(-2)).toEqual(['write .lock.1.tmp', 'rename .lock.1.tmp']);
  });

  it('is refused while a lock file that cannot be read is younger than 30 seconds', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA);
    files.put(LOCK, 'not JSON');
    await expect(DataFolderLock.take(DATA, as(files, 200, 'here'))).rejects.toMatchObject({
      holder: undefined,
      message: 'The data folder /data is in use: its .lock cannot be read.',
    });
    files.time += LOCK_STALE_MS;
    await DataFolderLock.take(DATA, as(files, 200, 'here'));
    expect(holderOf(files)).toEqual({ pid: 200, host: 'here' });
  });

  it('tries again when the lock file is removed after it was found and before it was read', async () => {
    class LockRemovedOnce extends MemoryFiles {
      private found = false;
      override async create(file: string, content: string): Promise<void> {
        if (this.found) return super.create(file, content);
        this.found = true;
        throw Object.assign(new Error(`EEXIST: ${file}`), { code: 'EEXIST' });
      }
    }
    const files = new LockRemovedOnce();
    await DataFolderLock.take(DATA, as(files, 200, 'here'));
    expect(holderOf(files)).toEqual({ pid: 200, host: 'here' });
  });

  it('gives up taking a lock over when another process took it over at the same moment', async () => {
    class RacedLock extends MemoryFiles {
      override async rename(from: string, to: string): Promise<void> {
        await super.rename(from, to);
        // The other process renames its own lock file into place just after this one.
        this.put(to, '{"pid":300,"host":"there"}\n');
      }
    }
    const files = new RacedLock();
    await DataFolderLock.take(DATA, as(files, 100, 'here'));
    files.time += LOCK_STALE_MS;
    await expect(DataFolderLock.take(DATA, as(files, 200, 'elsewhere'))).rejects.toMatchObject({ holder: { pid: 300, host: 'there' } });
  });

  it('counts a process of this host as running when it exists, also when it belongs to another user', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'la-gram-rooms-lock-'));
    const lock = path.join(dir, '.lock');
    try {
      // Process 1 exists on every host. It belongs to another user unless the tests run as root.
      writeFileSync(lock, JSON.stringify({ pid: 1, host: os.hostname() }));
      await expect(DataFolderLock.take(dir)).rejects.toBeInstanceOf(DataFolderLockedError);

      const ended = spawnSync(process.execPath, ['-e', '']).pid;
      writeFileSync(lock, JSON.stringify({ pid: ended, host: os.hostname() }));
      const taken = await DataFolderLock.take(dir);
      expect(JSON.parse(readFileSync(lock, 'utf8'))).toEqual({ pid: process.pid, host: os.hostname() });
      await taken.release();
      expect(existsSync(lock)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('holding the lock', () => {
  it('refreshes the lock, and finds out when another process has taken it over', async () => {
    const files = new MemoryFiles();
    const lock = await DataFolderLock.take(DATA, as(files, 100, 'here'));
    files.time += LOCK_REFRESH_MS;
    await lock.refresh();
    expect(files.modified.get(LOCK)).toBe(files.time);

    files.time += LOCK_STALE_MS;
    await DataFolderLock.take(DATA, as(files, 200, 'there'));
    await expect(lock.refresh()).rejects.toMatchObject({
      holder: { pid: 200, host: 'there' },
      message: 'The data folder /data is in use by process 200 on there.',
    });
  });

  it('removes the lock file on release, unless another process has taken the lock over', async () => {
    const files = new MemoryFiles();
    const lock = await DataFolderLock.take(DATA, as(files, 100, 'here'));
    await lock.release();
    expect(files.content.has(LOCK)).toBe(false);

    const again = await DataFolderLock.take(DATA, as(files, 100, 'here'));
    files.time += LOCK_STALE_MS;
    await DataFolderLock.take(DATA, as(files, 200, 'there'));
    await again.release();
    expect(holderOf(files)).toEqual({ pid: 200, host: 'there' });
  });
});
