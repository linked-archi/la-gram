/**
 * Tests moving the rooms of earlier versions of the server into folders (key design decision 143), and deleting the
 * files that are left of them (key design decision 189). The files are kept in memory, so that a test can stop the
 * program before any of its steps, as a crash would.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { LEGACY_DIR, MIGRATED_LIST, deleteOldFiles, isAmbiguous, migrateRooms, type MigratedRoom } from '../migration.js';
import { RoomStorage, linesOf } from '../storage.js';
import { MemoryFiles, Stopped } from './memory-files.js';

const DATA = '/data';
const top = (name: string) => path.join(DATA, name);
const legacy = (name: string) => path.join(DATA, LEGACY_DIR, name);

const triple = (name: string) => `<https://example.org/${name}> <http://www.w3.org/2000/01/rdf-schema#label> "${name}"@en`;
const A = triple('a');
const B = triple('b');
const C = triple('c');

/** Returns N-Triples as an earlier version wrote them: one triple per line, each ending in ` .`. */
const ntOf = (lines: string[]) => lines.map((line) => `${line} .\n`).join('');

/** A stem that an earlier version cut at 120 characters, because the room's name was longer. */
const LONG = `${'a'.repeat(119)}b`;

/** The files of an earlier version's rooms in `earlierDataFolder`, and the files there that belong to no room. */
const ROOM_FILES = {
  Review_One: ['Review_One.nt', 'Review_One.trig', 'Review_One.ttl'],
  [LONG]: [`${LONG}.nt`],
  shop: ['shop.nt', 'shop.nt.4242.tmp', 'shop.trig'],
};
const OTHER_FILES = ['notes.txt', 'orphan.trig'];

/** Returns files in memory that hold a data folder of an earlier version, with three rooms in it. */
function earlierDataFolder(): MemoryFiles {
  const files = new MemoryFiles();
  files.folders.add(DATA);
  // "Review One" and "Review_One" were both saved as Review_One.nt, each save replacing the one before.
  files.put(top('Review_One.nt'), ntOf([A, B]));
  files.put(top('Review_One.ttl'), '# The room as Turtle, as la-gram 0.4 wrote it\n');
  files.put(top('Review_One.trig'), '# The room as TriG, as la-gram 0.5 and later wrote it\n');
  files.put(top('shop.nt'), ntOf([C]));
  files.put(top('shop.trig'), '# The room as TriG\n');
  // A crash stopped an earlier version while it wrote shop.nt again.
  files.put(top('shop.nt.4242.tmp'), '<https://example.org/c> <http');
  files.put(top(`${LONG}.nt`), ntOf([A]));
  files.put(top('notes.txt'), 'A file that is not a room\n');
  files.put(top('orphan.trig'), '# A TriG without its .nt, which is not a room\n');
  return files;
}

function storageOn(files: MemoryFiles): RoomStorage {
  return new RoomStorage({ dataDir: DATA, files, trigOf: async (lines) => `# ${lines.length} triples\n`, log: () => undefined });
}

/** Returns a function that gives the ids `migrated-room-<run>-0001`, `-0002`, and so on, in turn. */
function idsOf(run: number): () => string {
  let count = 0;
  return () => `migrated-room-${run}-${String(++count).padStart(4, '0')}`;
}

/** Runs a migration on the files, with the ids of `idsOf(run)`, at 09:00 UTC on 2026-12-23. */
function migrate(files: MemoryFiles, { run = 1, log = [] as string[] } = {}) {
  return migrateRooms({
    dataDir: DATA,
    storage: storageOn(files),
    files,
    log: (message) => log.push(message),
    now: () => new Date(Date.UTC(2026, 11, 23, 9)),
    newId: idsOf(run),
  });
}

/** Returns the triples of a room's saved state. */
function linesOfRoom(files: MemoryFiles, id: string): string[] {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, files.content.get(path.join(DATA, id, 'state.yjs'))!);
  return linesOf(doc);
}

/** Returns the list in `legacy/migrated.json`. */
function migratedList(files: MemoryFiles): MigratedRoom[] {
  const list = JSON.parse(files.text(legacy(MIGRATED_LIST))) as { format: number; rooms: MigratedRoom[] };
  expect(list.format).toBe(1);
  return list.rooms;
}

describe('moving the rooms of an earlier version into folders (key design decision 143)', () => {
  it('makes each .nt file a room with a new id, named after its stem, and moves the room’s files into legacy/', async () => {
    const files = earlierDataFolder();
    const log: string[] = [];
    const { moved, left } = await migrate(files, { log });

    expect(left).toEqual([]);
    expect(moved.map(({ stem, id, triples, files: moves }) => ({ stem, id, triples, files: moves }))).toEqual([
      { stem: 'Review_One', id: 'migrated-room-1-0001', triples: 2, files: ROOM_FILES.Review_One },
      { stem: LONG, id: 'migrated-room-1-0002', triples: 1, files: ROOM_FILES[LONG] },
      { stem: 'shop', id: 'migrated-room-1-0003', triples: 1, files: ROOM_FILES.shop },
    ]);
    const rooms = await storageOn(files).list();
    expect(rooms.map(({ id, name, revision }) => ({ id, name, revision }))).toEqual([
      { id: 'migrated-room-1-0001', name: 'Review_One', revision: 1 },
      { id: 'migrated-room-1-0002', name: LONG, revision: 1 },
      { id: 'migrated-room-1-0003', name: 'shop', revision: 1 },
    ]);
    expect(linesOfRoom(files, 'migrated-room-1-0001')).toEqual([A, B]);
    expect(linesOfRoom(files, 'migrated-room-1-0003')).toEqual([C]);

    expect(await files.list(DATA)).toEqual([LEGACY_DIR, 'migrated-room-1-0001', 'migrated-room-1-0002', 'migrated-room-1-0003', ...OTHER_FILES]);
    expect(await files.list(path.join(DATA, LEGACY_DIR))).toEqual([...Object.values(ROOM_FILES).flat(), MIGRATED_LIST].sort());
    expect(files.text(legacy('Review_One.ttl'))).toBe('# The room as Turtle, as la-gram 0.4 wrote it\n');
    expect(migratedList(files)).toEqual(moved);
    expect(moved.every((room) => room.migrated === '2026-12-23T09:00:00.000Z')).toBe(true);
  });

  it('marks a stem as ambiguous when it has "_" or is 120 characters long, as names that differ were saved under one', async () => {
    const { moved } = await migrate(earlierDataFolder());
    expect(moved.map(({ stem, ambiguous }) => [stem, ambiguous])).toEqual([
      ['Review_One', true],
      [LONG, true],
      ['shop', false],
    ]);
    expect(isAmbiguous('a'.repeat(119))).toBe(false);
    expect(isAmbiguous('review-one.v2')).toBe(false);
  });

  it('logs each room’s new address, and marks the ambiguous ones', async () => {
    const log: string[] = [];
    await migrate(earlierDataFolder(), { log });
    expect(log).toEqual([
      `Moved 3 rooms that an earlier version of the server kept in ${DATA} into folders, each with a new id. Their ` +
        `old files are in legacy/, and legacy/migrated.json lists them. An address with a room's old name opens no ` +
        `room, so give each room's new address to the people who used it:`,
      '  Review_One: ?room=migrated-room-1-0001  (several room names may have been saved as Review_One)',
      `  ${LONG}: ?room=migrated-room-1-0002  (several room names may have been saved as ${LONG})`,
      '  shop: ?room=migrated-room-1-0003',
      'The earlier version saved names that differ only in characters a file name cannot hold, or after their 120th ' +
        'character, into one file. So a room marked so may hold the work of several rooms. Check it with the people ' +
        'who used it.',
    ]);
  });

  it('keeps apart two stems of which one starts with the other and a dot', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA);
    files.put(top('v1.nt'), ntOf([A]));
    files.put(top('v1.trig'), '# v1\n');
    files.put(top('v1.2.nt'), ntOf([B]));
    files.put(top('v1.2.trig'), '# v1.2\n');
    const { moved } = await migrate(files);
    expect(moved.map(({ stem, files: moves }) => [stem, moves])).toEqual([
      ['v1', ['v1.nt', 'v1.trig']],
      ['v1.2', ['v1.2.nt', 'v1.2.trig']],
    ]);
    expect(linesOfRoom(files, moved[0]!.id)).toEqual([A]);
    expect(linesOfRoom(files, moved[1]!.id)).toEqual([B]);
  });

  it('counts the room’s triples, not the lines of the .nt file, when one triple is written twice in two ways', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA);
    files.put(top('shop.nt'), `${A} .\n${A.replaceAll(' ', '  ')} .\n${B} .\n`);
    const { moved } = await migrate(files);
    expect(linesOfRoom(files, moved[0]!.id)).toEqual([A, B]);
    expect(moved[0]!.triples).toBe(2);
    expect(migratedList(files)[0]!.triples).toBe(2);
  });

  it('does not count a damaged line as a triple', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA);
    files.put(top('shop.nt'), `${ntOf([A, B])}<https://example.org/c> "cut sh\n`);
    await migrate(files);
    expect(migratedList(files)[0]!.triples).toBe(2);
  });

  it('moves nothing and makes no legacy/ in a data folder without rooms of an earlier version', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA);
    files.put(top('notes.txt'), 'A file that is not a room\n');
    const log: string[] = [];
    expect(await migrate(files, { log })).toEqual({ moved: [], left: [] });
    expect(await files.list(DATA)).toEqual(['notes.txt']);
    expect(files.steps).toEqual([]);
    expect(log).toEqual([]);
  });

  it('moves nothing the second time', async () => {
    const files = earlierDataFolder();
    await migrate(files);
    const steps = files.steps.length;
    expect(await migrate(files, { run: 2 })).toEqual({ moved: [], left: [] });
    expect(files.steps.length).toBe(steps);
  });

  it('leaves a stem where it is when legacy/ has a file of its name from an earlier migration, and says why', async () => {
    const files = earlierDataFolder();
    await migrate(files);
    // A server of an earlier version used the data folder again, and saved a room named shop.
    files.put(top('shop.nt'), ntOf([A]));
    const log: string[] = [];
    expect(await migrate(files, { run: 2, log })).toEqual({ moved: [], left: ['shop'] });
    expect(files.text(top('shop.nt'))).toBe(ntOf([A]));
    expect(files.text(legacy('shop.nt'))).toBe(ntOf([C]));
    expect((await storageOn(files).list()).length).toBe(3);
    expect(log).toEqual([
      `shop.nt stays in ${DATA}, because legacy/ has a file of the same name from an earlier migration. Move one of ` +
        'the two away, then start the server again or run migrate.',
    ]);
  });

  it('makes one room of each stem after a crash at any step, with the id that migrated.json gives', async () => {
    const all = earlierDataFolder();
    await migrate(all);
    const steps = all.steps.length;
    expect(all.steps.filter((step) => step === 'rename migrating.json.tmp')).toHaveLength(3);

    for (let stop = 0; stop <= steps; stop++) {
      const label = `stopped before step ${stop} of ${steps}`;
      const files = earlierDataFolder();
      files.stopBefore(stop);
      const first = migrate(files);
      if (stop < steps) await expect(first, label).rejects.toBeInstanceOf(Stopped);
      else await first;

      files.restart();
      await migrate(files, { run: 2 });
      const listed = migratedList(files);
      const rooms = await storageOn(files).list();
      expect(listed.map((room) => room.stem), label).toEqual(['Review_One', LONG, 'shop']);
      expect(rooms.map((room) => room.id), label).toEqual(listed.map((room) => room.id));
      expect(rooms.map((room) => room.name), label).toEqual(['Review_One', LONG, 'shop']);
      expect(linesOfRoom(files, listed[0]!.id), label).toEqual([A, B]);
      expect(listed.map((room) => room.files), label).toEqual(Object.values(ROOM_FILES));
      expect(await files.list(DATA), label).toEqual([LEGACY_DIR, ...listed.map((room) => room.id), ...OTHER_FILES].sort());
      expect(files.content.has(legacy('migrating.json')), label).toBe(false);
    }
  });

  it('refuses to go on when legacy/migrated.json is not a list of moved rooms, and moves nothing more', async () => {
    const files = earlierDataFolder();
    files.folders.add(path.join(DATA, LEGACY_DIR));
    files.put(legacy(MIGRATED_LIST), '{ "rooms": "edited by hand" }\n');
    await expect(migrate(files)).rejects.toThrow(
      `legacy/migrated.json in ${DATA} is not a list of moved rooms. Correct it or move it away, then try again.`,
    );
    files.put(legacy(MIGRATED_LIST), `${JSON.stringify({ format: 1, rooms: [] })}\n`);
    const { moved } = await migrate(files, { run: 2 });
    // The room whose move stopped is finished with the id it was given first.
    expect(moved.map((room) => room.id)).toEqual(['migrated-room-1-0001', 'migrated-room-2-0001', 'migrated-room-2-0002']);
  });
});

describe('deleting the files that an earlier version kept of a room (key design decision 189)', () => {
  /** Returns the files in memory after a migration of the three rooms of `earlierDataFolder`. */
  async function migratedDataFolder(): Promise<MemoryFiles> {
    const files = earlierDataFolder();
    await migrate(files);
    return files;
  }

  /** Checks that nothing is left of the first room's old files, and everything of the other two rooms'. */
  async function expectFirstDeleted(files: MemoryFiles, label = ''): Promise<void> {
    expect(migratedList(files).map((room) => room.stem), label).toEqual([LONG, 'shop']);
    expect(await files.list(path.join(DATA, LEGACY_DIR)), label).toEqual([...ROOM_FILES[LONG]!, MIGRATED_LIST, ...ROOM_FILES.shop]);
  }

  it('deletes them, takes the room out of the list, and leaves the room itself and the other rooms as they are', async () => {
    const files = await migratedDataFolder();
    const { id } = migratedList(files)[0]!;
    expect(await deleteOldFiles(DATA, files, id)).toBe(true);
    await expectFirstDeleted(files);
    expect((await storageOn(files).list()).map((room) => room.name)).toEqual(['Review_One', LONG, 'shop']);
    expect(await deleteOldFiles(DATA, files, id)).toBe(false);
  });

  it('can be done again after a crash at any step', async () => {
    const all = await migratedDataFolder();
    const before = all.steps.length;
    const { id } = migratedList(all)[0]!;
    await deleteOldFiles(DATA, all, id);
    const steps = all.steps.slice(before);
    expect(steps).toEqual([
      ...['Review_One.nt', 'Review_One.trig', 'Review_One.ttl'].map((name) => `remove ${name}`),
      'write migrated.json.tmp',
      'rename migrated.json.tmp',
      'syncDir legacy',
    ]);
    for (let stop = 0; stop < steps.length; stop++) {
      const label = `stopped before step ${stop} of ${steps.length}`;
      const files = await migratedDataFolder();
      files.stopBefore(before + stop);
      await expect(deleteOldFiles(DATA, files, id), label).rejects.toBeInstanceOf(Stopped);
      files.restart();
      // Only the list says which files are the room's, so the room stays in it until they are gone.
      expect(await deleteOldFiles(DATA, files, id), label).toBe(stop <= steps.indexOf('rename migrated.json.tmp'));
      await expectFirstDeleted(files, label);
    }
  });

  it('does nothing for a room that has none, whether or not there is a legacy/', async () => {
    const files = await migratedDataFolder();
    const before = files.steps.length;
    expect(await deleteOldFiles(DATA, files, 'shop-review-0001')).toBe(false);
    expect(files.steps.length).toBe(before);
    const empty = new MemoryFiles();
    empty.folders.add(DATA);
    expect(await deleteOldFiles(DATA, empty, 'shop-review-0001')).toBe(false);
    expect(empty.steps).toEqual([]);
  });

  it('deletes only files of the room, whatever else a list edited by hand names', async () => {
    const files = await migratedDataFolder();
    const rooms = migratedList(files);
    const shop = rooms.find((room) => room.stem === 'shop')!;
    const edited = { ...shop, files: ['shop.nt', '../notes.txt', '../Review_One.nt', 'Review_One.nt', MIGRATED_LIST] };
    files.put(legacy(MIGRATED_LIST), JSON.stringify({ format: 1, rooms: [...rooms.filter((room) => room !== shop), edited] }));
    expect(await deleteOldFiles(DATA, files, shop.id)).toBe(true);
    expect(files.content.has(legacy('shop.nt'))).toBe(false);
    for (const kept of [top('notes.txt'), legacy('Review_One.nt'), legacy(MIGRATED_LIST), legacy('shop.trig')]) {
      expect(files.content.has(kept), kept).toBe(true);
    }
  });
});
