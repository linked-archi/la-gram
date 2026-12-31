/**
 * Tests the commands that work on a data folder while no server uses it: `migrate`, `compact`, `restore` and `delete`
 * (key design decisions 140, 143 and 189). They run on folders on the disk, as the program `rooms-server` runs them.
 */
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { GENERATION_ID, TRIPLES_MAP } from '../../protocol.js';
import { USAGE, runCommand } from '../commands.js';
import { LOCK_FILE } from '../data-lock.js';
import { RoomStorage, linesOf, type RoomRecord } from '../storage.js';
import { endPrograms, runProgram } from './program.js';

const ID = 'shop-review-0001';
const triple = (name: string) => `<https://example.org/${name}> <http://www.w3.org/2000/01/rdf-schema#label> "${name}"@en`;
const A = triple('a');
const B = triple('b');
const C = triple('c');

const folders: string[] = [];

afterEach(async () => {
  endPrograms();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

/** Returns a new, empty folder, which the test's end removes. */
async function newFolder(): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), 'la-gram-commands-'));
  folders.push(folder);
  return folder;
}

function storageOn(dataDir: string): RoomStorage {
  return new RoomStorage({ dataDir, trigOf: async (lines) => `# ${lines.length} triples\n`, log: () => undefined });
}

/** Runs a command on a data folder, and returns its exit code and what it printed. */
async function run(dataDir: string, ...args: string[]) {
  const out: string[] = [];
  const errors: string[] = [];
  const code = await runCommand(args, { dataDir, print: (line) => out.push(line), printError: (line) => errors.push(line) });
  return { code, out, errors };
}

/** Changes a document's map in one transaction. */
function change(doc: Y.Doc, { add = [], remove = [] }: { add?: string[]; remove?: string[] }): void {
  const map = doc.getMap(TRIPLES_MAP);
  doc.transact(() => {
    for (const line of remove) map.delete(line);
    for (const line of add) map.set(line, true);
  });
}

/**
 * Creates a room of A and B, then saves 20 drafts, each added and then taken away again. The model stays A and B,
 * while the Yjs state keeps an entry for each draft's triple, so it grows. The drafts are 20 different triples,
 * because Yjs merges the entries of one triple that is added and taken away again and again.
 */
async function roomWithHistory(dataDir: string) {
  const storage = storageOn(dataDir);
  const doc = new Y.Doc();
  change(doc, { add: [A, B] });
  let record = await storage.create(ID, 'Shop review', doc);
  for (let draft = 0; draft < 20; draft++) {
    change(doc, { add: [triple(`draft-${draft}`)] });
    record = await storage.save(ID, record.generation, doc);
    change(doc, { remove: [triple(`draft-${draft}`)] });
    record = await storage.save(ID, record.generation, doc);
  }
  return record;
}

const fileOf = (dataDir: string, name: string) => path.join(dataDir, ID, name);
const recordOf = async (dataDir: string) => JSON.parse(await readFile(fileOf(dataDir, 'room.json'), 'utf8')) as RoomRecord;

/** Returns the triples of a room's saved state. */
async function savedLines(dataDir: string): Promise<string[]> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, await readFile(fileOf(dataDir, 'state.yjs')));
  return linesOf(doc);
}

describe('compact (key design decision 140)', () => {
  it('starts a new generation of a room from its model, which makes its state small, and keeps the state before', async () => {
    const dataDir = await newFolder();
    const before = await roomWithHistory(dataDir);
    const state = await readFile(fileOf(dataDir, 'state.yjs'));

    const { code, out, errors } = await run(dataDir, 'compact', ID);
    expect({ code, errors }).toEqual({ code: 0, errors: [] });
    const after = await recordOf(dataDir);
    expect(after).toMatchObject({ name: 'Shop review', created: before.created, revision: 1 });
    expect(after.generation).toMatch(GENERATION_ID);
    expect(after.generation).not.toBe(before.generation);
    expect(await savedLines(dataDir)).toEqual([A, B]);
    const compacted = (await stat(fileOf(dataDir, 'state.yjs'))).size;
    expect(compacted).toBeLessThan(state.length / 2);
    expect(await readFile(fileOf(dataDir, `state.${before.generation}.yjs`))).toEqual(state);
    expect(out).toEqual([
      `Room ${ID}: generation ${after.generation} starts from model.nt, because the room is compacted. The state of ` +
        `generation ${before.generation} is kept as state.${before.generation}.yjs.`,
      `Room ${ID} ("Shop review") is compacted. Its state.yjs has ${compacted} bytes, ${state.length} before.`,
    ]);
    // The folder is free again.
    expect(await readdir(dataDir)).toEqual([ID]);
  });

  it('starts no second generation when opening the room started one already', async () => {
    const dataDir = await newFolder();
    const before = await roomWithHistory(dataDir);
    await rm(fileOf(dataDir, 'state.yjs'));
    const { code, out } = await run(dataDir, 'compact', ID);
    const after = await recordOf(dataDir);
    expect(code).toBe(0);
    expect(after.generation).not.toBe(before.generation);
    expect(out).toEqual([
      `Room ${ID}: generation ${after.generation} starts from model.nt, because state.yjs is missing.`,
      `Room ${ID} ("Shop review") is compact already, because opening it started a new generation.`,
    ]);
  });

  it('fails for a room that has not been created', async () => {
    const dataDir = await newFolder();
    expect(await run(dataDir, 'compact', ID)).toEqual({
      code: 1,
      out: [],
      errors: [`No room with the id ${ID} has been created in ${dataDir}.`],
    });
  });
});

describe('restore (key design decision 140)', () => {
  /** Returns a data folder with a room of A and B, and a copy of the room's folder taken at revision 1. */
  async function roomAndCopy() {
    const dataDir = await newFolder();
    const storage = storageOn(dataDir);
    const doc = new Y.Doc();
    change(doc, { add: [A, B] });
    const created = await storage.create(ID, 'Shop review', doc);
    const copy = path.join(await newFolder(), 'shop-review-copy');
    await cp(path.join(dataDir, ID), copy, { recursive: true });
    return { dataDir, storage, doc, created, copy };
  }

  it('puts a room back from a copy of its folder, as a new generation, and keeps the state before', async () => {
    const { dataDir, storage, doc, created, copy } = await roomAndCopy();
    change(doc, { remove: [B], add: [C] });
    const edited = await storage.save(ID, created.generation, doc);
    const state = await readFile(fileOf(dataDir, 'state.yjs'));

    const { code, out } = await run(dataDir, 'restore', ID, copy);
    expect(code).toBe(0);
    const after = await recordOf(dataDir);
    expect(after).toMatchObject({ name: 'Shop review', created: created.created, revision: 1 });
    expect(after.generation).not.toBe(edited.generation);
    expect(await savedLines(dataDir)).toEqual([A, B]);
    expect(await readFile(fileOf(dataDir, `state.${edited.generation}.yjs`))).toEqual(state);
    const source = path.join(copy, 'model.nt');
    expect(out).toEqual([
      `Room ${ID}: generation ${after.generation} starts from ${source}, because the room is restored from a copy. ` +
        `The state of generation ${edited.generation} is kept as state.${edited.generation}.yjs.`,
      `Room ${ID} ("Shop review") is restored, with the 2 triples of ${source}.`,
    ]);
  });

  it('creates a room again under the name of its copy when the room’s folder is gone', async () => {
    const { dataDir, copy } = await roomAndCopy();
    await rm(path.join(dataDir, ID), { recursive: true });
    const { code, out } = await run(dataDir, 'restore', ID, copy);
    const after = await recordOf(dataDir);
    expect(code).toBe(0);
    expect(after).toMatchObject({ id: ID, name: 'Shop review', revision: 1 });
    expect(await savedLines(dataDir)).toEqual([A, B]);
    expect(out).toEqual([
      `Room ${ID} ("Shop review") had no folder in ${dataDir}, so it is created again, with the 2 triples of ` +
        `${path.join(copy, 'model.nt')}, in generation ${after.generation}.`,
    ]);
  });

  it('counts the room’s triples, not the lines of the copy’s model.nt, when one triple is written twice in two ways', async () => {
    const { dataDir, copy } = await roomAndCopy();
    const source = path.join(copy, 'model.nt');
    await writeFile(source, `${A} .\n${A.replaceAll(' ', '  ')} .\n${B} .\n`);

    const restored = await run(dataDir, 'restore', ID, copy);
    expect(restored.code).toBe(0);
    expect(restored.out.at(-1)).toBe(`Room ${ID} ("Shop review") is restored, with the 2 triples of ${source}.`);

    await rm(path.join(dataDir, ID), { recursive: true });
    const created = await run(dataDir, 'restore', ID, copy);
    expect(created.code).toBe(0);
    expect(created.out.at(-1)).toMatch(new RegExp(`^Room ${ID} \\("Shop review"\\) had no folder in .+, so it is created again, with the 2 triples of `));
    expect(await savedLines(dataDir)).toEqual([A, B]);
  });

  it('logs a damaged line and does not count it as a triple, whether or not the room’s folder is there', async () => {
    const { dataDir, copy } = await roomAndCopy();
    const cut = '<https://example.org/c> "cut sh';
    await writeFile(path.join(copy, 'model.nt'), `${A} .\n${B} .\n${cut}\n`);
    const restored = await run(dataDir, 'restore', ID, copy);
    await rm(path.join(dataDir, ID), { recursive: true });
    const created = await run(dataDir, 'restore', ID, copy);
    for (const { out } of [restored, created]) {
      expect(out).toContain(`Room ${ID}: line 3 of model.nt is damaged, so the people in the room do not get it: ${JSON.stringify(cut)}`);
      expect(out.at(-1)).toContain('with the 2 triples of');
    }
  });

  it('refuses a copy of another room, and a folder without model.nt, and changes nothing', async () => {
    const { dataDir, copy } = await roomAndCopy();
    const record = await readFile(fileOf(dataDir, 'room.json'), 'utf8');
    const other = 'shop-review-0002';
    expect(await run(dataDir, 'restore', other, copy)).toEqual({
      code: 1,
      out: [],
      errors: [`${copy} is a copy of room ${ID}, not of room ${other}.`],
    });
    const empty = await newFolder();
    expect(await run(dataDir, 'restore', ID, empty)).toEqual({
      code: 1,
      out: [],
      errors: [`${empty} has no model.nt, so it is not a copy of a room's folder.`],
    });
    expect(await readFile(fileOf(dataDir, 'room.json'), 'utf8')).toBe(record);
  });
});

describe('migrate (key design decision 143)', () => {
  it('moves the rooms of an earlier version into folders and prints their new addresses, and says when there are none', async () => {
    const dataDir = await newFolder();
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n${B} .\n`);
    await writeFile(path.join(dataDir, 'shop.trig'), '# shop\n');

    const first = await run(dataDir, 'migrate');
    expect(first.code).toBe(0);
    const [room] = await storageOn(dataDir).list();
    expect(room).toMatchObject({ name: 'shop', revision: 1 });
    expect(first.out).toEqual([
      `Moved a room that an earlier version of the server kept in ${dataDir} into a folder, with a new id. Its old ` +
        "files are in legacy/, and legacy/migrated.json lists it. An address with the room's old name opens no room, " +
        "so give the room's new address to the people who used it:",
      `  shop: ?room=${room!.id}`,
    ]);
    expect((await readdir(path.join(dataDir, 'legacy'))).sort()).toEqual(['migrated.json', 'shop.nt', 'shop.trig']);

    expect(await run(dataDir, 'migrate')).toEqual({ code: 0, out: [`${dataDir} has no rooms of an earlier version of the server.`], errors: [] });
  });

  it('fails when it leaves a stem where it is', async () => {
    const dataDir = await newFolder();
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n`);
    await run(dataDir, 'migrate');
    await writeFile(path.join(dataDir, 'shop.nt'), `${B} .\n`);
    expect(await run(dataDir, 'migrate')).toEqual({
      code: 1,
      out: [
        `shop.nt stays in ${dataDir}, because legacy/ has a file of the same name from an earlier migration. Move one of ` +
          'the two away, then start the server again or run migrate.',
      ],
      errors: [],
    });
  });
});

describe('delete (key design decision 189)', () => {
  it('deletes a room with everything that the server keeps of it, and says so with the room’s name', async () => {
    const dataDir = await newFolder();
    await roomWithHistory(dataDir);
    await run(dataDir, 'compact', ID);
    expect(await run(dataDir, 'delete', ID)).toEqual({ code: 0, out: [`Room ${ID} ("Shop review") is deleted.`], errors: [] });
    expect(await readdir(dataDir)).toEqual([]);
    expect(await run(dataDir, 'delete', ID)).toEqual({
      code: 1,
      out: [],
      errors: [`No room with the id ${ID} has been created in ${dataDir}.`],
    });
  });

  it('deletes the files that an earlier version of the server kept of the room, also when the room itself is gone', async () => {
    const dataDir = await newFolder();
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n`);
    await writeFile(path.join(dataDir, 'stock.nt'), `${B} .\n`);
    await run(dataDir, 'migrate');
    const rooms = await storageOn(dataDir).list();
    const idOf = (name: string) => rooms.find((room) => room.name === name)!.id;
    const [shop, stock] = [idOf('shop'), idOf('stock')];
    const legacy = path.join(dataDir, 'legacy');

    expect(await run(dataDir, 'delete', shop)).toEqual({ code: 0, out: [`Room ${shop} ("shop") is deleted.`], errors: [] });
    expect((await readdir(legacy)).sort()).toEqual(['migrated.json', 'stock.nt']);
    // Somebody has deleted the folder of the other room by hand.
    await rm(path.join(dataDir, stock), { recursive: true });
    expect(await run(dataDir, 'delete', stock)).toEqual({ code: 0, out: [`Room ${stock} is deleted.`], errors: [] });
    expect(await readdir(legacy)).toEqual(['migrated.json']);
  });

  it('deletes a room whose room.json cannot be read, which the server cannot open', async () => {
    const dataDir = await newFolder();
    await roomWithHistory(dataDir);
    await writeFile(fileOf(dataDir, 'room.json'), '{ not JSON');
    expect(await run(dataDir, 'delete', ID)).toEqual({ code: 0, out: [`Room ${ID} is deleted.`], errors: [] });
    expect(await readdir(dataDir)).toEqual([]);
  });

  it('deletes no folder that is not a room’s, although its name is a room id', async () => {
    const dataDir = await newFolder();
    const copies = path.join(dataDir, 'copies-of-december');
    await mkdir(copies);
    await writeFile(path.join(copies, 'read-me.txt'), 'Copies of the rooms.\n');
    expect(await run(dataDir, 'delete', 'copies-of-december')).toMatchObject({ code: 1, out: [] });
    expect(await readdir(copies)).toEqual(['read-me.txt']);
  });
});

describe('the commands', () => {
  it('refuse to run while another process uses the data folder, and name that process', async () => {
    const dataDir = await newFolder();
    // The parent of the test's process is running, so its lock counts as held.
    const holder = { pid: process.ppid, host: os.hostname() };
    await writeFile(path.join(dataDir, LOCK_FILE), `${JSON.stringify(holder)}\n`);
    expect(await run(dataDir, 'compact', ID)).toEqual({
      code: 1,
      out: [],
      errors: [`The data folder ${dataDir} is in use by process ${holder.pid} on ${holder.host}. compact runs only while no server uses the folder.`],
    });
    expect(JSON.parse(await readFile(path.join(dataDir, LOCK_FILE), 'utf8'))).toEqual(holder);
  });

  it('say in one line why they stopped when the data folder cannot be made', async () => {
    const file = path.join(await newFolder(), 'rooms');
    await writeFile(file, 'A file where the data folder should be\n');
    const { code, out, errors } = await run(path.join(file, 'data'), 'compact', ID);
    expect({ code, out }).toEqual({ code: 1, out: [] });
    expect(errors).toEqual([expect.stringMatching(/^compact stopped: ENOTDIR: /)]);
  });

  it('print the usage for help, and refuse an unknown command, a wrong number of arguments or an invalid id with code 2', async () => {
    // Taking the lock creates the data folder, so a folder that is still missing afterwards shows that no command took it.
    const dataDir = path.join(await newFolder(), 'rooms');
    expect(await run(dataDir, 'help')).toEqual({ code: 0, out: [USAGE], errors: [] });
    expect(await run(dataDir, 'compress', ID)).toEqual({ code: 2, out: [], errors: [USAGE] });
    expect(await run(dataDir, 'restore', ID)).toEqual({ code: 2, out: [], errors: [USAGE] });
    expect(await run(dataDir, 'delete')).toEqual({ code: 2, out: [], errors: [USAGE] });
    for (const command of ['compact', 'delete']) {
      expect(await run(dataDir, command, 'Shop review')).toEqual({
        code: 2,
        out: [],
        errors: ['"Shop review" is not a room id. A room\'s id has 16 to 64 lowercase letters, digits and hyphens.'],
      });
    }
    await expect(stat(dataDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('run through the program, which ends with the command’s exit code', async () => {
    const dataDir = await newFolder();
    await roomWithHistory(dataDir);
    const compacted = await runProgram({ DATA_DIR: dataDir }, 'compact', ID);
    expect(compacted.code).toBe(0);
    expect(compacted.output).toContain(`Room ${ID} ("Shop review") is compacted.`);
    const unknown = await runProgram({ DATA_DIR: dataDir }, 'compress', ID);
    expect(unknown.code).toBe(2);
    expect(unknown.output).toContain(USAGE);
  }, 90_000);
});
