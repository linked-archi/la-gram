/**
 * Tests the rooms' storage (key design decisions 139, 140, 187 and 189) on files kept in memory. A test can stop a save
 * before any of its steps, as a crash would, or fail any one step, as a full disk does (key design decision 147).
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { BOUNDS_PREDICATES } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { GENERATION_ID, GROUPS_MAP, TRIPLES_MAP, groupValue } from '../../protocol.js';
import { RoomStorage, docOfLines, linesOf, type RoomRecord } from '../storage.js';
import { MemoryFiles, Stopped } from './memory-files.js';

const DATA = '/data';
const ID = 'shop-review-0001';
const at = (name: string, id = ID) => path.join(DATA, id, name);

const triple = (name: string) => `<https://example.org/${name}> <http://www.w3.org/2000/01/rdf-schema#label> "${name}"@en`;
const A = triple('a');
const B = triple('b');
const C = triple('c');

/** Returns a document whose map holds the lines, set in one transaction by the client with this id. */
function docWith(lines: string[], clientID = 1): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  change(doc, { add: lines });
  return doc;
}

/** Deletes and adds lines in a document's map, in one transaction. */
function change(doc: Y.Doc, { add = [], remove = [] }: { add?: string[]; remove?: string[] }): void {
  const map = doc.getMap(TRIPLES_MAP);
  doc.transact(() => {
    for (const line of remove) map.delete(line);
    for (const line of add) map.set(line, true);
  });
}

/** Returns the triples of a Yjs state. */
function linesIn(state: Uint8Array): string[] {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return linesOf(doc);
}

/** Returns a storage on the files, whose clock moves on by one second each time it is read. */
function storageOn(files: MemoryFiles, log: string[] = [], maxTriples?: number): RoomStorage {
  let second = 0;
  return new RoomStorage({
    dataDir: DATA,
    files,
    maxTriples,
    trigOf: async (lines) => `# The model's ${lines.length} triples, in TriG\n`,
    log: (message) => log.push(message),
    now: () => new Date(Date.UTC(2026, 11, 22, 12, 0, second++)),
  });
}

const sha = (content: Uint8Array) => createHash('sha256').update(content).digest('hex');

/**
 * Checks that a room's files are one revision, and returns its record. They are one revision when `room.json` has
 * the SHA-256 of `model.nt` and of `state.yjs`, the two files hold the same triples, and no temporary file is left.
 */
function expectOneRevision(files: MemoryFiles, label = ''): RoomRecord {
  const record = JSON.parse(files.text(at('room.json'))) as RoomRecord;
  const state = files.content.get(at('state.yjs'))!;
  expect(sha(files.content.get(at('model.nt'))!), label).toBe(record.sha256['model.nt']);
  expect(sha(state), label).toBe(record.sha256['state.yjs']);
  expect(files.text(at('model.nt')), label).toBe(linesIn(state).map((line) => `${line} .\n`).join(''));
  expect([...files.content.keys()].filter((file) => file.endsWith('.tmp')), label).toEqual([]);
  return record;
}

/** Returns the steps that a run takes on new files in memory. */
async function stepsOf(run: (files: MemoryFiles) => Promise<unknown>): Promise<string[]> {
  const files = new MemoryFiles();
  await run(files);
  return files.steps;
}

describe('a room on disk (key design decision 139)', () => {
  it('creates a room as a folder of four files, each written through a temporary file, room.json last', async () => {
    const files = new MemoryFiles();
    const record = await storageOn(files).create(ID, 'Shop review', docWith([B, A]));

    expect(record).toEqual({
      format: 1,
      id: ID,
      name: 'Shop review',
      created: '2026-12-22T12:00:00.000Z',
      generation: expect.stringMatching(GENERATION_ID),
      revision: 1,
      saved: '2026-12-22T12:00:00.000Z',
      stateVector: { 1: 2 },
      sha256: { 'model.nt': expect.any(String), 'state.yjs': expect.any(String) },
    });
    expect(files.text(at('model.nt'))).toBe(`${A} .\n${B} .\n`);
    expect(files.text(at('model.trig'))).toBe("# The model's 2 triples, in TriG\n");
    expect(files.text(at('room.json'))).toBe(`${JSON.stringify(record, null, 2)}\n`);
    expect(expectOneRevision(files)).toEqual(record);
    expect(files.steps).toEqual([
      `makeDir ${ID}`,
      'syncDir data',
      'write state.yjs.tmp',
      'rename state.yjs.tmp',
      'write model.nt.tmp',
      'rename model.nt.tmp',
      'write model.trig.tmp',
      'rename model.trig.tmp',
      'write room.json.tmp',
      'rename room.json.tmp',
      `syncDir ${ID}`,
    ]);
  });

  it('opens a room as it was saved, and returns undefined for a room that was not created', async () => {
    const files = new MemoryFiles();
    const record = await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
    const opened = await storageOn(files).open(ID);
    expect(opened?.how).toBe('loaded');
    expect(opened?.record).toEqual(record);
    expect(linesIn(opened!.state)).toEqual([A, B]);
    expect(await storageOn(files).open('shop-review-0002')).toBeUndefined();
  });

  it('creates and opens a room that holds no triples', async () => {
    const files = new MemoryFiles();
    await storageOn(files).create(ID, 'Empty', new Y.Doc());
    expect(files.text(at('model.nt'))).toBe('');
    const opened = (await storageOn(files).open(ID))!;
    expect(opened.how).toBe('loaded');
    expect(linesIn(opened.state)).toEqual([]);
  });

  it('saves a change as the next revision, and writes nothing when nothing changed', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const doc = docWith([A, B]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { remove: [B], add: [C] });
    const saved = await storage.save(ID, created.generation, doc);
    expect(saved).toMatchObject({ revision: 2, generation: created.generation, created: created.created, stateVector: { 1: 3 } });
    expect(saved.saved).not.toBe(created.saved);
    expect(expectOneRevision(files)).toEqual(saved);
    expect(files.text(at('model.nt'))).toBe(`${A} .\n${C} .\n`);

    const steps = files.steps.length;
    expect(await storage.save(ID, created.generation, doc)).toEqual(saved);
    expect(files.steps.length).toBe(steps);
  });

  it('writes nothing when a document loaded from the saved state is saved unchanged', async () => {
    const files = new MemoryFiles();
    const created = await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
    const storage = storageOn(files);
    const opened = await storage.open(ID);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, opened!.state);
    const steps = files.steps.length;
    expect(await storage.save(ID, created.generation, doc)).toEqual(created);
    expect(files.steps.length).toBe(steps);
  });

  it('saves a deletion alone as the next revision, although it advances no clock', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const doc = docWith([A, B]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { remove: [B] });
    const saved = await storage.save(ID, created.generation, doc);
    expect(saved.revision).toBe(2);
    expect(saved.stateVector).toEqual(created.stateVector);
    expect(files.text(at('model.nt'))).toBe(`${A} .\n`);
  });

  it.each(['../escape-the-data', 'Shop-Review-0001', 'shop-review', '-shop-review-0001', 'shop review 0001', 'x'.repeat(65)])(
    'refuses the id %j before it touches the disk',
    async (id) => {
      const files = new MemoryFiles();
      const storage = storageOn(files);
      const doc = docWith([A]);
      for (const attempt of [
        () => storage.create(id, 'Shop review', doc),
        () => storage.save(id, 'abcdefghijklmnop', doc),
        () => storage.open(id),
        () => storage.exists(id),
        () => storage.unchangedSince(id, Infinity),
        () => storage.delete(id),
      ]) {
        await expect(attempt()).rejects.toMatchObject({ name: 'RoomStorageError', code: 'invalid-id' });
      }
      expect(files.steps).toEqual([]);
    },
  );

  it('refuses a name longer than 200 characters, and counts an emoji as one character', async () => {
    const files = new MemoryFiles();
    await expect(storageOn(files).create(ID, 'n'.repeat(201), docWith([A]))).rejects.toMatchObject({ code: 'invalid-name' });
    expect(files.steps).toEqual([]);
    const name = '🙂'.repeat(200);
    expect((await storageOn(files).create(ID, name, docWith([A]))).name).toBe(name);
  });

  it('refuses to create a room twice, to save a room that was not created, and to save into another generation', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    await expect(storage.create(ID, 'Again', docWith([B]))).rejects.toMatchObject({ code: 'room-exists' });
    await expect(storage.save('shop-review-0002', created.generation, doc)).rejects.toMatchObject({ code: 'room-missing' });
    change(doc, { add: [B] });
    await expect(storage.save(ID, 'abcdefghijklmnop', doc)).rejects.toMatchObject({ code: 'generation' });
    expect(expectOneRevision(files)).toEqual(created);
  });

  it('treats a folder without room.json as a creation that did not finish, and lets the id be used', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA).add(path.join(DATA, ID));
    files.put(at('state.yjs'), 'left by a creation that stopped');
    files.put(at('model.nt.tmp'), 'left by a creation that stopped');
    const storage = storageOn(files);
    expect(await storage.exists(ID)).toBe(false);
    expect(await storage.open(ID)).toBeUndefined();
    expect(await storage.list()).toEqual([]);
    expect((await storage.create(ID, 'Shop review', docWith([A]))).revision).toBe(1);
    expectOneRevision(files);
  });

  it('refuses to open a room whose room.json cannot be read, and creates no room in its place', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    await storage.create(ID, 'Shop review', docWith([A]));
    for (const broken of ['{ not JSON', JSON.stringify({ format: 2, id: ID }), JSON.stringify({ format: 1, id: 'shop-review-0002' })]) {
      files.put(at('room.json'), broken);
      await expect(storage.open(ID), broken).rejects.toMatchObject({ code: 'invalid-record' });
      expect(await storage.exists(ID), broken).toBe(true);
      await expect(storage.create(ID, 'Shop review', docWith([B])), broken).rejects.toMatchObject({ code: 'room-exists' });
    }
  });

  it('saves without model.trig when la-gram cannot write the TriG, and removes the TriG of the last revision', async () => {
    const files = new MemoryFiles();
    const log: string[] = [];
    let failing = false;
    const storage = new RoomStorage({
      dataDir: DATA,
      files,
      log: (message) => log.push(message),
      trigOf: async (lines) => {
        if (failing) throw new Error('no metamodel');
        return `${lines.length} triples`;
      },
    });
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    failing = true;
    change(doc, { add: [B] });
    expect((await storage.save(ID, created.generation, doc)).revision).toBe(2);
    expect(files.content.has(at('model.trig'))).toBe(false);
    expect(log).toEqual([`Room ${ID}: model.trig is not written, because la-gram could not write the model as TriG: no metamodel`]);
    expectOneRevision(files);
  });

  it('logs why it wrote no TriG with control characters as escapes, and without the middle of a long message', async () => {
    const files = new MemoryFiles();
    const log: string[] = [];
    // n3 repeats the rest of a damaged line in its message, and gives the line's number at the end.
    const trigOf = async (): Promise<string> => {
      throw new Error(`Unexpected "\u001b[2J${'x'.repeat(1000)}" on line 7.`);
    };
    await new RoomStorage({ dataDir: DATA, files, log: (message) => log.push(message), trigOf }).create(ID, 'Shop review', docWith([A]));
    expect(log).toEqual([
      `Room ${ID}: model.trig is not written, because la-gram could not write the model as TriG: ` +
        `Unexpected "\\u001b[2J${'x'.repeat(234)}…${'x'.repeat(238)}" on line 7.`,
    ]);
  });

  it('lists the rooms that were created, sorted by id, with the size of their state', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    await storage.create('shop-review-0002', 'Second', docWith([A]));
    await storage.create(ID, 'First', docWith([A, B]));
    files.folders.add(path.join(DATA, 'shop-review-0003')).add(path.join(DATA, 'legacy'));
    files.put(path.join(DATA, '.lock'), '{}');
    const rooms = await storage.list();
    expect(rooms.map(({ id, name, revision }) => ({ id, name, revision }))).toEqual([
      { id: ID, name: 'First', revision: 1 },
      { id: 'shop-review-0002', name: 'Second', revision: 1 },
    ]);
    expect(rooms[0]!.stateBytes).toBe(files.content.get(at('state.yjs'))!.length);
    expect(await storageOn(new MemoryFiles()).list()).toEqual([]);
  });

  it('gives one room’s record with the size of its state, and undefined for a room that was not created', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const record = await storage.create(ID, 'Shop review', docWith([A]));
    expect(await storage.room(ID)).toEqual({ ...record, stateBytes: files.content.get(at('state.yjs'))!.length });
    expect(await storage.room('shop-review-0002')).toBeUndefined();
    await expect(storage.room('Shop Review')).rejects.toMatchObject({ code: 'invalid-id' });
  });

  it('reads the files of the last revision, and leaves out a TriG that belongs to another revision', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const record = await storage.create(ID, 'Shop review', docWith([A]));
    const revision = await storage.readRevision(ID);
    expect(revision?.record).toEqual(record);
    expect(revision?.nt).toEqual(files.content.get(at('model.nt')));
    expect(revision?.trig).toEqual(files.content.get(at('model.trig')));

    // A model.nt that room.json does not record, as a save that stopped after writing it leaves, is the model of
    // record. The TriG beside it is the revision's before, so it is left out.
    files.put(at('model.nt'), `${A} .\n${B} .\n`);
    const newer = await storage.readRevision(ID);
    expect(new TextDecoder().decode(newer!.nt)).toBe(`${A} .\n${B} .\n`);
    expect(newer?.trig).toBeUndefined();

    expect(await storage.readRevision('shop-review-0002')).toBeUndefined();
    files.content.delete(at('model.nt'));
    await expect(storage.readRevision(ID)).rejects.toMatchObject({ code: 'model-missing' });
  });

  it('leaves out of the list, and logs, a room whose room.json cannot be read', async () => {
    const files = new MemoryFiles();
    const log: string[] = [];
    const storage = storageOn(files, log);
    await storage.create(ID, 'First', docWith([A]));
    await storage.create('shop-review-0002', 'Second', docWith([A]));
    files.put(at('room.json'), '{ not JSON');
    expect((await storage.list()).map(({ id }) => id)).toEqual(['shop-review-0002']);
    expect(log).toEqual([`Room ${ID} is left out of the list: The room.json of room ${ID} is not JSON.`]);
  });

  it('runs two saves of one room one after the other, each with the document as it was when called', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { add: [B] });
    const first = storage.save(ID, created.generation, doc);
    change(doc, { add: [C] });
    const second = storage.save(ID, created.generation, doc);
    expect((await Promise.all([first, second])).map((record) => record.revision)).toEqual([2, 3]);
    expect(linesIn(files.content.get(at('state.yjs'))!)).toEqual([A, B, C]);
    expectOneRevision(files);
  });

  it.each([
    [5, 9],
    [9, 5],
  ])(
    'keeps a rename made while the server was down, when client %i made it and the server restarts as client %i',
    async (writer, server) => {
      // A document rebuilt from model.nt would give the triples new Yjs ids, so the client's deletion of the old name
      // would not reach them, and which name stayed would depend on which client id is larger. The saved state keeps
      // the ids that the deletion refers to.
      const ZULU = triple('zulu');
      const ALPHA = triple('alpha');
      const files = new MemoryFiles();
      const client = docWith([ZULU], writer);
      await storageOn(files).create(ID, 'Shop review', client);

      change(client, { remove: [ZULU], add: [ALPHA] });
      const opened = (await storageOn(files).open(ID))!;
      const room = new Y.Doc();
      room.clientID = server;
      Y.applyUpdate(room, opened.state);
      Y.applyUpdate(room, Y.encodeStateAsUpdate(client, Y.encodeStateVector(room)));
      Y.applyUpdate(client, Y.encodeStateAsUpdate(room, Y.encodeStateVector(client)));

      expect(linesOf(room)).toEqual([ALPHA]);
      expect(linesOf(client)).toEqual([ALPHA]);
    },
  );
});

describe('a crash or a full disk during a save (key design decisions 140 and 147)', () => {
  const edits = {
    'a change that deletes and adds': (doc: Y.Doc) => change(doc, { remove: [B], add: [C] }),
    'a deletion alone': (doc: Y.Doc) => change(doc, { remove: [B] }),
  };

  /** Returns the steps of saving a room of A and B after the edit. */
  const saveSteps = (edit: (doc: Y.Doc) => void) =>
    stepsOf(async (files) => {
      const doc = docWith([A, B]);
      const { generation } = await storageOn(files).create(ID, 'Shop review', doc);
      edit(doc);
      files.steps.length = 0;
      await storageOn(files).save(ID, generation, doc);
    });

  it.each(Object.entries(edits))('opens the last revision or finishes the save after a crash at any step of saving %s', async (_edit, edit) => {
    const steps = await saveSteps(edit);
    const stateInPlace = steps.indexOf('rename state.yjs.tmp') + 1;
    const recordInPlace = steps.indexOf('rename room.json.tmp') + 1;
    expect(0 < stateInPlace && stateInPlace < recordInPlace).toBe(true);
    const edited = docWith([A, B]);
    edit(edited);

    for (let stop = 0; stop <= steps.length; stop++) {
      const label = `stopped before step ${stop} of ${steps.length}`;
      const files = new MemoryFiles();
      const doc = docWith([A, B]);
      const created = await storageOn(files).create(ID, 'Shop review', doc);
      edit(doc);
      files.stopBefore(files.steps.length + stop);
      const saving = storageOn(files).save(ID, created.generation, doc);
      if (stop < steps.length) await expect(saving, label).rejects.toBeInstanceOf(Stopped);
      else await saving;

      files.restart();
      const opened = (await storageOn(files).open(ID))!;
      const expected =
        stop < stateInPlace
          ? { how: 'loaded', revision: 1, lines: [A, B] }
          : stop < recordInPlace
            ? { how: 'finished', revision: 2, lines: linesOf(edited) }
            : { how: 'loaded', revision: 2, lines: linesOf(edited) };
      expect(opened.how, label).toBe(expected.how);
      expect(opened.record.revision, label).toBe(expected.revision);
      expect(opened.record.generation, label).toBe(created.generation);
      expect(linesIn(opened.state), label).toEqual(expected.lines);
      expect(expectOneRevision(files, label)).toEqual(opened.record);
    }
  });

  it('leaves one revision on disk when a full disk fails any step of a save, whether the server tries again or restarts', async () => {
    const edit = edits['a change that deletes and adds'];
    const steps = await saveSteps(edit);
    const stateInPlace = steps.indexOf('rename state.yjs.tmp') + 1;

    for (let failing = 0; failing < steps.length; failing++) {
      for (const then of ['saves again', 'restarts'] as const) {
        const label = `step ${failing} (${steps[failing]}) failed, and the server ${then}`;
        const files = new MemoryFiles();
        const storage = storageOn(files);
        const doc = docWith([A, B]);
        const created = await storage.create(ID, 'Shop review', doc);
        edit(doc);
        files.failStep(files.steps.length + failing, 'ENOSPC');
        await expect(storage.save(ID, created.generation, doc), label).rejects.toMatchObject({ code: 'ENOSPC' });

        if (then === 'saves again') {
          expect((await storage.save(ID, created.generation, doc)).revision, label).toBe(2);
          expect(linesIn(files.content.get(at('state.yjs'))!), label).toEqual([A, C]);
        } else {
          const opened = (await storageOn(files).open(ID))!;
          expect(linesIn(opened.state), label).toEqual(failing < stateInPlace ? [A, B] : [A, C]);
        }
        expectOneRevision(files, label);
      }
    }
  });

  it('leaves no room when a crash stops its creation before room.json is in place, and creates the room again', async () => {
    const steps = await stepsOf((files) => storageOn(files).create(ID, 'Shop review', docWith([A, B])));
    const recordInPlace = steps.indexOf('rename room.json.tmp') + 1;

    for (let stop = 0; stop <= steps.length; stop++) {
      const label = `stopped before step ${stop} of ${steps.length}`;
      const files = new MemoryFiles();
      files.stopBefore(stop);
      const creating = storageOn(files).create(ID, 'Shop review', docWith([A, B]));
      if (stop < steps.length) await expect(creating, label).rejects.toBeInstanceOf(Stopped);
      else await creating;

      files.restart();
      const storage = storageOn(files);
      if (stop < recordInPlace) {
        expect(await storage.exists(ID), label).toBe(false);
        expect(await storage.open(ID), label).toBeUndefined();
        expect(await storage.list(), label).toEqual([]);
        expect((await storage.create(ID, 'Shop review', docWith([A, C]))).revision, label).toBe(1);
      } else {
        expect(await storage.exists(ID), label).toBe(true);
        expect((await storage.open(ID))?.how, label).toBe('loaded');
      }
      expectOneRevision(files, label);
    }
  });
});

describe('the largest model that a room can have (key design decision 187)', () => {
  it('is taken by a new room, and one triple more is refused before the disk is touched', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files, [], 2);
    await expect(storage.create(ID, 'Shop review', docWith([A, B, C]))).rejects.toMatchObject({
      name: 'RoomStorageError',
      code: 'too-large',
      message: 'The model has 3 triples, and this server takes 2 at most.',
    });
    expect(files.steps).toEqual([]);
    expect((await storage.create(ID, 'Shop review', docWith([A, B]))).revision).toBe(1);
    expect(expectOneRevision(files).revision).toBe(1);
  });

  it('is taken by a save, which refuses a larger model, keeps the last revision, and saves the next model that fits', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files, [], 2);
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { add: [B] });
    const second = await storage.save(ID, created.generation, doc);
    expect(second.revision).toBe(2);

    change(doc, { add: [C] });
    const steps = files.steps.length;
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(storage.save(ID, created.generation, doc)).rejects.toMatchObject({
        code: 'too-large',
        message: 'The model has 3 triples, and this server takes 2 at most.',
      });
    }
    expect(files.steps.length).toBe(steps);
    expect(expectOneRevision(files)).toEqual(second);

    change(doc, { remove: [A] });
    expect((await storage.save(ID, created.generation, doc)).revision).toBe(3);
    expect(files.text(at('model.nt'))).toBe(`${B} .\n${C} .\n`);
    expectOneRevision(files);
  });

  it('is counted in bytes as well, because one picture in a model is one triple', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files, [], 2);
    const picture = `<https://example.org/a> <https://example.org/image> "data:image/png;base64,${'A'.repeat(1_000_000)}"`;
    const refusal = {
      code: 'too-large',
      message: 'The model has 1.1 MB, and this server takes 1 MB at most. Pictures make a model large.',
    };
    await expect(storage.create(ID, 'Shop review', docWith([picture]))).rejects.toMatchObject(refusal);
    expect(files.steps).toEqual([]);
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { add: [picture] });
    await expect(storage.save(ID, created.generation, doc)).rejects.toMatchObject(refusal);
    expect(expectOneRevision(files)).toEqual(created);
  });

  it('keeps no room from being opened, and refuses nothing until the room changes', async () => {
    const files = new MemoryFiles();
    const created = await storageOn(files).create(ID, 'Shop review', docWith([A, B, C]));
    const storage = storageOn(files, [], 1);
    const opened = (await storage.open(ID))!;
    expect(opened).toMatchObject({ how: 'loaded', triples: 3 });

    const doc = new Y.Doc();
    Y.applyUpdate(doc, opened.state);
    expect(await storage.save(ID, created.generation, doc)).toEqual(created);
    // One triple less is a change, and the model is still too large.
    change(doc, { remove: [A] });
    await expect(storage.save(ID, created.generation, doc)).rejects.toMatchObject({ code: 'too-large' });
    change(doc, { remove: [B] });
    expect((await storage.save(ID, created.generation, doc)).revision).toBe(2);
  });

  it('is none for a storage without a limit', async () => {
    const files = new MemoryFiles();
    const doc = docWith(Array.from({ length: 1_000 }, (_, i) => triple(`e${i}`)));
    const created = await storageOn(files).create(ID, 'Shop review', doc);
    change(doc, { add: [A] });
    expect((await storageOn(files).save(ID, created.generation, doc)).revision).toBe(2);
  });
});

describe('deleting a room (key design decision 189)', () => {
  /** Returns the paths of the files and folders that are left of a room. */
  const leftOf = (files: MemoryFiles, id = ID) => {
    const folder = path.join(DATA, id);
    return [...files.content.keys(), ...files.folders].filter((entry) => entry === folder || entry.startsWith(`${folder}/`));
  };

  it('deletes its folder with everything in it, and lets the id be used again', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const created = await storage.create(ID, 'Shop review', docWith([A, B]));
    await storage.create('shop-review-0002', 'Second', docWith([A]));
    await storage.startGeneration(ID, [A], 'model.nt', 'the room is compacted');
    expect(files.content.has(at(`state.${created.generation}.yjs`))).toBe(true);
    // Whoever runs the server may keep files of their own beside a room's.
    files.folders.add(at('minutes'));
    files.put(at('minutes/2026-12-22.txt'), 'Agreed on the names.');

    expect(await storage.delete(ID)).toEqual({ name: 'Shop review' });
    expect(leftOf(files)).toEqual([]);
    expect(await storage.exists(ID)).toBe(false);
    expect((await storage.list()).map(({ id }) => id)).toEqual(['shop-review-0002']);
    expect(await storage.delete(ID)).toBeUndefined();

    const again = await storage.create(ID, 'Shop review', docWith([C]));
    expect(again.revision).toBe(1);
    expect(again.generation).not.toBe(created.generation);
  });

  it('deletes a room whose room.json cannot be read, and gives no name for it', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    await storage.create(ID, 'Shop review', docWith([A]));
    files.put(at('room.json'), '{ not JSON');
    expect(await storage.delete(ID)).toEqual({});
    expect(leftOf(files)).toEqual([]);
  });

  it('deletes what a creation that stopped has left, but no folder that holds a file of somebody else', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    files.folders.add(DATA).add(path.join(DATA, ID)).add(path.join(DATA, 'copies-of-december'));
    files.put(at('state.yjs'), 'left by a creation that stopped');
    files.put(at('model.nt.tmp'), 'left by a creation that stopped');
    files.put(path.join(DATA, 'copies-of-december', 'state.yjs'), 'a copy');
    files.put(path.join(DATA, 'copies-of-december', 'read-me.txt'), 'Copies of the rooms.');

    expect(await storage.delete('copies-of-december')).toBeUndefined();
    expect(leftOf(files, 'copies-of-december')).toHaveLength(3);
    expect(await storage.delete(ID)).toEqual({});
    expect(leftOf(files)).toEqual([]);
    expect(await storage.delete('shop-review-0002')).toBeUndefined();
  });

  it('leaves the whole room, or a folder that is no room and can be deleted, after a crash at any step', async () => {
    const steps = await stepsOf(async (files) => {
      await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
      files.steps.length = 0;
      await storageOn(files).delete(ID);
    });
    expect(steps).toEqual([
      'remove room.json',
      `syncDir ${ID}`,
      'remove model.nt',
      'remove model.trig',
      'remove state.yjs',
      `removeDir ${ID}`,
      'syncDir data',
    ]);

    for (let stop = 0; stop <= steps.length; stop++) {
      const label = `stopped before step ${stop} of ${steps.length}`;
      const files = new MemoryFiles();
      const created = await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
      files.stopBefore(files.steps.length + stop);
      const deleting = storageOn(files).delete(ID);
      if (stop < steps.length) await expect(deleting, label).rejects.toBeInstanceOf(Stopped);
      else await deleting;

      files.restart();
      const storage = storageOn(files);
      if (stop === 0) {
        const opened = (await storage.open(ID))!;
        expect(opened, label).toMatchObject({ how: 'loaded', record: created });
        expect(linesIn(opened.state), label).toEqual([A, B]);
        continue;
      }
      expect(await storage.exists(ID), label).toBe(false);
      expect(await storage.open(ID), label).toBeUndefined();
      expect(await storage.list(), label).toEqual([]);
      const folderLeft = files.folders.has(path.join(DATA, ID));
      expect(folderLeft, label).toBe(stop <= steps.indexOf(`removeDir ${ID}`));
      expect(await storage.delete(ID), label).toEqual(folderLeft ? {} : undefined);
      expect(leftOf(files), label).toEqual([]);
    }
  });

  it('waits for a save of the room that is under way', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { add: [B] });
    const saving = storage.save(ID, created.generation, doc);
    const deleting = storage.delete(ID);
    expect((await saving).revision).toBe(2);
    expect(await deleting).toEqual({ name: 'Shop review' });
    expect(leftOf(files)).toEqual([]);
    // A save that comes later finds no room, and does not bring its files back.
    await expect(storage.save(ID, created.generation, doc)).rejects.toMatchObject({ code: 'room-missing' });
    expect(leftOf(files)).toEqual([]);
  });
});

describe('rooms that nobody has changed for some time (key design decision 189)', () => {
  it('are told by the time of their last saved revision, which opening a room does not change', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const doc = docWith([A]);
    const created = await storage.create(ID, 'Shop review', doc);
    change(doc, { add: [B] });
    const saved = Date.parse((await storage.save(ID, created.generation, doc)).saved);
    expect(saved).toBeGreaterThan(Date.parse(created.saved));

    expect(await storage.unchangedSince(ID, saved)).toBe(false);
    expect(await storage.unchangedSince(ID, saved + 1)).toBe(true);
    // The files' own times do not count, because putting a copy back gives them new ones.
    files.time += 86_400_000;
    files.put(at('model.trig'), files.text(at('model.trig')));
    await storage.open(ID);
    expect(await storage.unchangedSince(ID, saved + 1)).toBe(true);
    expect(await storage.unchangedSince('shop-review-0002', Infinity)).toBe(false);
  });

  it('include a folder that a creation or a deletion has left, by the time that something in it changed', async () => {
    const files = new MemoryFiles();
    files.folders.add(DATA).add(path.join(DATA, ID));
    files.put(at('state.yjs.tmp'), 'left by a creation that stopped');
    const left = files.time;
    files.time += 86_400_000;
    const storage = storageOn(files);
    expect(await storage.unchangedSince(ID, left)).toBe(false);
    expect(await storage.unchangedSince(ID, left + 1)).toBe(true);
    for (const own of ['state.yjs', 'state.abcdefghijklmnop.yjs', 'model.nt', 'model.trig', 'model.trig.tmp', 'room.json.tmp']) {
      files.put(at(own), 'left');
      expect(await storage.unchangedSince(ID, Infinity), own).toBe(true);
    }
  });

  it.each(['read-me.txt', 'model.ttl', 'state.yjs.bak', 'state.Review.yjs', 'room.json.old', '.DS_Store'])(
    'never include a folder without room.json that holds %s, because it may be somebody’s',
    async (name) => {
      const files = new MemoryFiles();
      files.folders.add(DATA).add(path.join(DATA, ID));
      files.put(at('model.nt'), `${A} .\n`);
      files.put(at(name), 'somebody’s');
      expect(await storageOn(files).unchangedSince(ID, Infinity)).toBe(false);
      expect(await storageOn(files).delete(ID)).toBeUndefined();
      expect(files.content.size).toBe(2);
    },
  );

  it('cannot be told when room.json cannot be read', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    await storage.create(ID, 'Shop review', docWith([A]));
    files.put(at('room.json'), '{ not JSON');
    await expect(storage.unchangedSince(ID, Infinity)).rejects.toMatchObject({ code: 'invalid-record' });
  });

  it('are searched among the names in the data folder that are room ids', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    expect(await storage.ids()).toEqual([]);
    await storage.create('shop-review-0002', 'Second', docWith([A]));
    await storage.create(ID, 'First', docWith([A]));
    files.folders.add(path.join(DATA, 'shop-review-0003')).add(path.join(DATA, 'legacy')).add(path.join(DATA, 'Shop-Review-0004'));
    files.put(path.join(DATA, '.lock'), '{}');
    expect(await storage.ids()).toEqual([ID, 'shop-review-0002', 'shop-review-0003']);
  });
});

describe('generations (key design decision 140)', () => {
  /** Creates a room of A and B. Returns the files, the record and the state that were saved. */
  async function roomOfTwo() {
    const files = new MemoryFiles();
    const created = await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
    return { files, created, state: files.content.get(at('state.yjs'))! };
  }

  it('starts a new generation from a model.nt edited by hand, and keeps the state of the generation that ends', async () => {
    const { files, created, state } = await roomOfTwo();
    files.put(at('model.nt'), `# Edited by hand\n${C} .\n${A} .\n\n${B}.\n${A} .\n`);
    const log: string[] = [];
    const opened = (await storageOn(files, log).open(ID))!;

    expect(opened.how).toBe('new-generation');
    expect(opened.reason).toBe('model.nt was changed outside the server');
    expect(opened.record).toMatchObject({ revision: 1, name: 'Shop review', created: created.created });
    expect(opened.record.generation).toMatch(GENERATION_ID);
    expect(opened.record.generation).not.toBe(created.generation);
    expect(linesIn(opened.state)).toEqual([A, B, C]);
    expect(files.content.get(at(`state.${created.generation}.yjs`))).toEqual(state);
    expect(log).toEqual([
      `Room ${ID}: generation ${opened.record.generation} starts from model.nt, because model.nt was changed outside ` +
        `the server. The state of generation ${created.generation} is kept as state.${created.generation}.yjs.`,
    ]);
    expect(expectOneRevision(files)).toEqual(opened.record);
    expect(files.text(at('model.nt'))).toBe(`${A} .\n${B} .\n${C} .\n`);
    expect((await storageOn(files).open(ID))?.how).toBe('loaded');
  });

  it('finishes a model.nt edited by hand that keeps its triples as the next revision, in the same generation', async () => {
    const { files, created } = await roomOfTwo();
    files.put(at('model.nt'), `# Reordered by hand\n${B} .\n${A} .\n`);
    const opened = (await storageOn(files).open(ID))!;
    expect(opened.how).toBe('finished');
    expect(opened.record).toMatchObject({ generation: created.generation, revision: 2 });
    expect(files.text(at('model.nt'))).toBe(`${A} .\n${B} .\n`);
    expectOneRevision(files);
  });

  /** Returns a Yjs update that deletes a triple it does not hold, as a state that lost part of itself would. */
  function partOfAState(): Uint8Array {
    const first = docWith([A], 1);
    const second = docWith([], 2);
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    change(second, { remove: [A], add: [B] });
    return Y.encodeStateAsUpdate(second, Y.encodeStateVector(first));
  }

  it.each([
    ['is missing', (files: MemoryFiles) => void files.content.delete(at('state.yjs')), /^state\.yjs is missing$/, false],
    ['cannot be read', (files: MemoryFiles) => files.put(at('state.yjs'), 'not a Yjs state'), /^state\.yjs cannot be read \(.+\)$/, true],
    ['is incomplete', (files: MemoryFiles) => files.put(at('state.yjs'), partOfAState()), /^state\.yjs is incomplete$/, true],
  ])('starts a new generation from model.nt when state.yjs %s', async (_case, spoil, reason, kept) => {
    const { files, created } = await roomOfTwo();
    spoil(files);
    const opened = (await storageOn(files).open(ID))!;
    expect(opened.how).toBe('new-generation');
    expect(opened.reason).toMatch(reason);
    expect(linesIn(opened.state)).toEqual([A, B]);
    expect(files.content.has(at(`state.${created.generation}.yjs`))).toBe(kept);
    expectOneRevision(files);
  });

  it('starts a new generation from a model.nt with a comment after a line and a line cut short', async () => {
    const { files } = await roomOfTwo();
    const reifies =
      '<https://example.org/serving> <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> ' +
      '<<( <https://example.org/a> <https://example.org/serves> <https://example.org/b> )>>';
    const cut = '<https://example.org/serving> <https://example.org/note> <<( <https://example.org/a> <https://example.org/b';
    files.put(at('model.nt'), `${A} .\n${B} .\n${reifies} . # drawn from <draft\n${cut}\n`);
    const opened = (await storageOn(files).open(ID))!;
    expect(opened.how).toBe('new-generation');
    expect(linesIn(opened.state)).toEqual([A, B, cut, reifies].sort());
    expectOneRevision(files);
  });

  it('counts the room’s triples, not the lines of model.nt, when one triple is written twice in two ways', async () => {
    const { files } = await roomOfTwo();
    files.put(at('model.nt'), `${A} .\n${A.replaceAll(' ', '  ')} .\n${B} .\n${C} .\n`);
    const opened = (await storageOn(files).open(ID))!;
    expect(opened.how).toBe('new-generation');
    expect(linesIn(opened.state)).toEqual([A, B, C]);
    expect(opened.triples).toBe(3);
  });

  it('starts a new generation from model.nt when state.yjs is older than room.json', async () => {
    const { files, created, state } = await roomOfTwo();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    change(doc, { add: [C] });
    await storageOn(files).save(ID, created.generation, doc);
    files.put(at('state.yjs'), state);

    const opened = (await storageOn(files).open(ID))!;
    expect(opened.how).toBe('new-generation');
    expect(opened.reason).toBe('state.yjs is older than room.json');
    expect(linesIn(opened.state)).toEqual([A, B, C]);
    expect(files.content.get(at(`state.${created.generation}.yjs`))).toEqual(state);
  });

  it('refuses to open a room whose model.nt is missing', async () => {
    const { files } = await roomOfTwo();
    files.content.delete(at('model.nt'));
    await expect(storageOn(files).open(ID)).rejects.toMatchObject({
      code: 'model-missing',
      message: `Room ${ID} cannot be opened, because its model.nt is missing.`,
    });
  });

  it('keeps the state of the generation that ends exactly once, after a crash at any step of starting the new one', async () => {
    const edited = `${A} .\n${B} .\n${C} .\n`;
    const steps = await stepsOf(async (files) => {
      await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
      files.put(at('model.nt'), edited);
      files.steps.length = 0;
      await storageOn(files).open(ID);
    });
    const recordInPlace = steps.indexOf('rename room.json.tmp') + 1;
    expect(steps[0]).toBe('rename state.yjs');

    for (let stop = 0; stop <= steps.length; stop++) {
      const label = `stopped before step ${stop} of ${steps.length}`;
      const { files, created, state } = await roomOfTwo();
      files.put(at('model.nt'), edited);
      files.stopBefore(files.steps.length + stop);
      const opening = storageOn(files).open(ID);
      if (stop < steps.length) await expect(opening, label).rejects.toBeInstanceOf(Stopped);
      else await opening;

      files.restart();
      const opened = (await storageOn(files).open(ID))!;
      expect(opened.how, label).toBe(stop < recordInPlace ? 'new-generation' : 'loaded');
      expect(opened.record.generation, label).not.toBe(created.generation);
      expect(linesIn(opened.state), label).toEqual([A, B, C]);
      const kept = [...files.content.keys()].filter((file) => /\/state\.[a-z2-7]{16}\.yjs$/.test(file));
      expect(kept, label).toEqual([at(`state.${created.generation}.yjs`)]);
      expect(files.content.get(kept[0]!), label).toEqual(state);
      expect(expectOneRevision(files, label)).toEqual(opened.record);
    }
  });
});

describe('damaged lines in a room’s model', () => {
  const CUT = '<https://example.org/d> <http://www.w3.org/2000/01/rdf-schema#label> "cut sh';
  // n3 reads this triple, and a client's store refuses it, because two hexadecimal digits have to follow a `%`.
  const REFUSED = '<https://example.org/discount-10%> <http://www.w3.org/2000/01/rdf-schema#label> "Discount"@en';
  const logged = (number: number, line: string) =>
    `Room ${ID}: line ${number} of model.nt is damaged, so the people in the room do not get it: ${line}`;
  const WHEN_TO_CORRECT = `Room ${ID}: correct model.nt only while the server is stopped, because a running server replaces the file each time it saves the room.`;

  it('are logged with their numbers however the room is opened, are not counted as triples, and stay in the room', async () => {
    const files = new MemoryFiles();
    await storageOn(files).create(ID, 'Shop review', docWith([A, B]));
    const damaged = [logged(3, JSON.stringify(CUT)), logged(4, JSON.stringify(REFUSED)), WHEN_TO_CORRECT];
    const open = async () => {
      const log: string[] = [];
      const { how, triples, state } = (await storageOn(files, log).open(ID))!;
      expect(linesIn(state)).toEqual([A, B, CUT, REFUSED]);
      expect(files.text(at('model.nt'))).toBe([A, B, CUT, REFUSED].map((line) => `${line} .\n`).join(''));
      return { how, triples, log };
    };

    files.put(at('model.nt'), `${CUT}\n${B} .\n${REFUSED} .\n${A} .\n`);
    expect(await open()).toEqual({ how: 'new-generation', triples: 2, log: [expect.stringContaining('starts from model.nt'), ...damaged] });
    expect(await open()).toEqual({ how: 'loaded', triples: 2, log: damaged });
    // The same lines in another order.
    files.put(at('model.nt'), `${REFUSED} .\n${B} .\n${CUT} .\n${A} .\n`);
    expect(await open()).toEqual({ how: 'finished', triples: 2, log: damaged });
  });

  it('are logged one by one up to five, with control characters as escapes and at most 200 characters each, and then counted', async () => {
    const files = new MemoryFiles();
    const long = `<https://example.org/0> "${'x'.repeat(300)}`;
    // A terminal takes the escape character, or U+009B, and what follows it as a command, and shows neither. It shows
    // a no-break space as an ordinary one.
    const command = '<https://example.org/1> \u001b[2J\u009b2J\u00a0"é"';
    const others = Array.from({ length: 5 }, (_, i) => `<https://example.org/${i + 2}>`);
    await storageOn(files).create(ID, 'Shop review', docWith([A, long, command, ...others]));
    const log: string[] = [];
    await storageOn(files, log).open(ID);

    expect(log).toEqual([
      logged(1, `${JSON.stringify(long.slice(0, 200))}…`),
      logged(2, '"<https://example.org/1> \\u001b[2J\\u009b2J\\u00a0\\"é\\""'),
      ...others.slice(0, 3).map((line, i) => logged(i + 3, JSON.stringify(line))),
      `Room ${ID}: model.nt has 7 damaged lines in all.`,
      WHEN_TO_CORRECT,
    ]);
  });

  it('are not counted in the log when there are five, because it names all of them', async () => {
    const files = new MemoryFiles();
    const lines = Array.from({ length: 5 }, (_, i) => `<https://example.org/${i}>`);
    await storageOn(files).create(ID, 'Shop review', docWith([A, ...lines]));
    const log: string[] = [];
    await storageOn(files, log).open(ID);
    expect(log).toEqual([...lines.map((line, i) => logged(i + 1, JSON.stringify(line))), WHEN_TO_CORRECT]);
  });

  it('are kept out of the units, so that a client that writes a unit again does not remove them', () => {
    const type = '<https://example.org/a> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type>';
    const doc = docOfLines([`${type} <https://example.org/Thing>`, `${type} <https://example.org/discount-10%>`]);
    expect([...doc.getMap(TRIPLES_MAP).keys()]).toEqual([`${type} <https://example.org/discount-10%>`]);
    expect([...doc.getMap<string>(GROUPS_MAP).values()]).toEqual([`${type} <https://example.org/Thing>`]);
  });
});

describe('the units of the model in a room’s document (key design decision 142)', () => {
  const node = '<https://example.org/node-a>';
  const integer = (value: number) => `"${value}"^^<http://www.w3.org/2001/XMLSchema#integer>`;
  const BOUNDS = BOUNDS_PREDICATES.map((predicate, i) => `${node} <${predicate}> ${integer(10 * (i + 1))}`);
  const TYPED = `<https://example.org/a> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://example.org/Thing>`;

  it('reads the lines of both maps, and a line that is in both once', () => {
    const doc = docWith([A, B]);
    doc.getMap<string>(GROUPS_MAP).set(`bounds ${node}`, groupValue(BOUNDS));
    doc.getMap<string>(GROUPS_MAP).set(`types <https://example.org/a>`, groupValue([TYPED, A]));
    expect(linesOf(doc)).toEqual([...new Set([A, B, ...BOUNDS, TYPED])].sort());
  });

  it('starts a document with each unit in one entry of groups and every other line in triples', () => {
    const doc = docOfLines([B, ...BOUNDS, A, TYPED, A]);
    expect([...doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, B]);
    expect([...doc.getMap<string>(GROUPS_MAP).entries()].sort()).toEqual([
      [`bounds ${node}`, groupValue(BOUNDS)],
      [`types <https://example.org/a>`, TYPED],
    ]);
    expect(linesOf(doc)).toEqual([A, B, ...BOUNDS, TYPED].sort());
  });

  it('starts a document with a plain triple that two relationships reify in the entry of each, and reads it back once (key design decision 161)', () => {
    // Two flows from Billing to Portal, Invoices and Payments. Both reify the one plain triple `billing flowsTo portal`.
    const shop = 'https://example.org/shop/';
    const flowsTo = `<${shop}billing> <https://meta.linked.archi/archimate4/onto#flowsTo> <${shop}portal>`;
    const reifies = (flow: string) => `<${shop}${flow}> <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( ${flowsTo} )>>`;
    const doc = docOfLines([flowsTo, reifies('invoices'), reifies('payments'), A]);
    expect([...doc.getMap(TRIPLES_MAP).keys()]).toEqual([A]);
    expect([...doc.getMap<string>(GROUPS_MAP).entries()].sort()).toEqual([
      [`connection <${shop}invoices>`, groupValue([flowsTo, reifies('invoices')])],
      [`connection <${shop}payments>`, groupValue([flowsTo, reifies('payments')])],
    ]);
    expect(linesOf(doc)).toEqual([A, flowsTo, reifies('invoices'), reifies('payments')].sort());
  });

  it('starts a document from lines edited by hand, each written as la-gram writes it, and keeps a line that is not N-Triples as it is', () => {
    const serving = '<https://example.org/serving>';
    const reifies = `${serving} <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( <https://example.org/a> <https://example.org/serves> <https://example.org/b> )>>`;
    // A comment after a line that holds a `<`, other spacing, and a line cut short.
    const commented = `${reifies} . # drawn from <draft`;
    const spaced = TYPED.replaceAll(' ', '   ');
    const cut = `${serving} <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( <https://example.org/a> <https://example.org/b`;
    const doc = docOfLines([commented, spaced, cut, A]);
    expect([...doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, cut].sort());
    expect([...doc.getMap<string>(GROUPS_MAP).entries()].sort()).toEqual([
      [`connection ${serving}`, reifies],
      [`types <https://example.org/a>`, TYPED],
    ]);
  });

  it('writes lines edited by hand as la-gram writes them when n3 reads all the lines in one parse', () => {
    const serving = '<https://example.org/serving>';
    const reifies = `${serving} <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( <https://example.org/a> <https://example.org/serves> <https://example.org/b> )>>`;
    // Other spacing and an escape. No line has a comment or is cut short, so n3 reads all the lines in one parse.
    const spacedReifies = reifies.replace(' <http', '   <http');
    const spaced = TYPED.replaceAll(' ', '   ');
    const escaped = B.replace('"b"', '"\\u0062"');
    const doc = docOfLines([spacedReifies, spaced, escaped, A]);
    expect([...doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, B]);
    expect([...doc.getMap<string>(GROUPS_MAP).entries()].sort()).toEqual([
      [`connection ${serving}`, reifies],
      [`types <https://example.org/a>`, TYPED],
    ]);
  });

  it('never joins a line cut short before a comment to the line after it, whatever the other lines hold', () => {
    // A comment hides the final dot of the first line, which would run it on into the second and make one triple of
    // the two. The line of two triples would then make the number of triples equal the number of lines again.
    const cutBeforeComment = '<https://example.org/x> <https://example.org/p> # was <https://example.org/old>';
    const object = '<https://example.org/y>';
    const doc = docOfLines([cutBeforeComment, object, `${A} . ${C}`]);
    expect([...doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, C, cutBeforeComment, object].sort());
    expect(doc.getMap<string>(GROUPS_MAP).size).toBe(0);
  });

  it('takes a line that holds two triples as the two, as a client keys them', () => {
    const doc = docOfLines([`${A} . ${TYPED}`, C]);
    expect([...doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, C]);
    expect([...doc.getMap<string>(GROUPS_MAP).entries()]).toEqual([[`types <https://example.org/a>`, TYPED]]);
  });

  it('saves the lines of both maps in model.nt, and starts a new generation with the units in groups', async () => {
    const files = new MemoryFiles();
    const storage = storageOn(files);
    const created = await storage.create(ID, 'Shop review', docOfLines([A, ...BOUNDS]));
    expect(files.text(at('model.nt'))).toBe([A, ...BOUNDS].sort().map((line) => `${line} .\n`).join(''));
    expectOneRevision(files);

    const started = await storage.startGeneration(ID, [A, B, ...BOUNDS], 'model.nt', 'the room is compacted');
    expect(started.record.generation).not.toBe(created.generation);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, started.state);
    expect(doc.getMap<string>(GROUPS_MAP).get(`bounds ${node}`)).toBe(groupValue(BOUNDS));
    expect(linesOf(doc)).toEqual([A, B, ...BOUNDS].sort());
    expectOneRevision(files);
  });
});
