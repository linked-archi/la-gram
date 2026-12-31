/**
 * Tests the file operations on the disk that the room storage and the data folder's lock use, in a new temporary
 * folder for each test.
 */
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { nodeFiles } from '../files.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'la-gram-rooms-files-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it('writes a file, replaces it, and reads it back', async () => {
  const file = path.join(dir, 'model.nt');
  await nodeFiles.write(file, 'first');
  await nodeFiles.write(file, new TextEncoder().encode('second'));
  expect(new TextDecoder().decode(await nodeFiles.read(file))).toBe('second');
});

it('throws ENOENT when the file to read is missing', async () => {
  await expect(nodeFiles.read(path.join(dir, 'missing'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('creates a file only if it does not exist', async () => {
  const file = path.join(dir, '.lock');
  await nodeFiles.create(file, 'first');
  await expect(nodeFiles.create(file, 'second')).rejects.toMatchObject({ code: 'EEXIST' });
  expect(readFileSync(file, 'utf8')).toBe('first');
});

it('renames a file over the file that has the new name', async () => {
  await nodeFiles.write(path.join(dir, 'state.yjs'), 'old');
  await nodeFiles.write(path.join(dir, 'state.yjs.tmp'), 'new');
  await nodeFiles.rename(path.join(dir, 'state.yjs.tmp'), path.join(dir, 'state.yjs'));
  expect(await nodeFiles.list(dir)).toEqual(['state.yjs']);
  expect(readFileSync(path.join(dir, 'state.yjs'), 'utf8')).toBe('new');
});

it('removes a file, and does nothing when the file is missing', async () => {
  await nodeFiles.write(path.join(dir, 'model.trig'), 'trig');
  await nodeFiles.remove(path.join(dir, 'model.trig'));
  await nodeFiles.remove(path.join(dir, 'model.trig'));
  expect(await nodeFiles.list(dir)).toEqual([]);
});

it('creates a folder and the folders above it, lists its files, and flushes it', async () => {
  const room = path.join(dir, 'data', 'shop-review-0001');
  await nodeFiles.makeDir(room);
  await nodeFiles.makeDir(room);
  await nodeFiles.write(path.join(room, 'room.json'), '{}');
  await nodeFiles.syncDir(room);
  expect(await nodeFiles.list(path.join(dir, 'data'))).toEqual(['shop-review-0001']);
  expect(await nodeFiles.list(room)).toEqual(['room.json']);
});

it('removes a folder with everything in it, and does nothing when the folder is missing', async () => {
  const room = path.join(dir, 'shop-review-0001');
  await nodeFiles.makeDir(path.join(room, 'minutes'));
  await nodeFiles.write(path.join(room, 'room.json'), '{}');
  await nodeFiles.write(path.join(room, 'minutes', 'december.txt'), 'Agreed on the names.');
  await nodeFiles.removeDir(room);
  await nodeFiles.removeDir(room);
  expect(await nodeFiles.list(dir)).toEqual([]);
});

it('throws ENOENT when the folder to list or flush is missing', async () => {
  await expect(nodeFiles.list(path.join(dir, 'missing'))).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(nodeFiles.syncDir(path.join(dir, 'missing'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('returns the size of a file and the time it was last changed, and sets that time to now', async () => {
  const file = path.join(dir, '.lock');
  writeFileSync(file, '12345');
  const past = new Date(Date.UTC(2020, 0, 1));
  utimesSync(file, past, past);
  expect(await nodeFiles.stat(file)).toEqual({ size: 5, modified: past.getTime() });

  const before = Date.now();
  await nodeFiles.touch(file);
  // Some file systems keep the time to the second only.
  expect((await nodeFiles.stat(file)).modified).toBeGreaterThanOrEqual(before - 1000);
});

it('returns when a folder was last changed, which is when a file in it was created or removed', async () => {
  const room = path.join(dir, 'shop-review-0001');
  await nodeFiles.makeDir(room);
  const past = new Date(Date.UTC(2020, 0, 1));
  for (const step of [() => nodeFiles.write(path.join(room, 'state.yjs'), 'state'), () => nodeFiles.remove(path.join(room, 'state.yjs'))]) {
    utimesSync(room, past, past);
    expect((await nodeFiles.stat(room)).modified).toBe(past.getTime());
    await step();
    expect((await nodeFiles.stat(room)).modified).toBeGreaterThan(past.getTime());
  }
});
