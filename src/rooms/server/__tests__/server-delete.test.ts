/**
 * A room that somebody who is in it has the server delete (key design decision 191).
 *
 * The clients are bare Hocuspocus providers, as in `server.test.ts`. A bare client knows none of the protocol's
 * messages, so these tests also show what happens to a client that is older than the message `room-deleted`: its
 * connection ends, it connects again by itself, and the server refuses it because there is no such room.
 */
import { mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MESSAGES, REFUSALS } from '../../protocol.js';
import { LOCK_FILE } from '../data-lock.js';
import { nodeFiles, type RoomFiles } from '../files.js';
import {
  A,
  B,
  change,
  create,
  created,
  endAll,
  eventually,
  folders,
  join,
  lockedFiles,
  messageOf,
  newId,
  putModel,
  refusalOf,
  releaseAtEnd,
  serve,
  servers,
  triple,
  triplesOf,
  waitingFiles,
  type BareClient,
} from './server-fixture.js';

const C = triple('C');
/** What the server logs when it has deleted a room for somebody who was in it. */
const deleted = (id: string) => `Room ${id} is deleted, because somebody in it asked the server to delete it.`;
/** The refusal of a client that asks for a room that is deleted. */
const missing = (id: string) => ({ code: REFUSALS.roomMissing, message: `No room with the id ${id} has been created.` });

afterEach(endAll);

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const DAY_MS = 24 * 3_600_000;
/** The list of the rooms that an earlier version of the server kept, in the data folder. */
const OLD_LIST = path.join('legacy', 'migrated.json');

/**
 * Files whose list of the rooms of an earlier version reaches the server 200 ms after the server has read it, from the
 * moment that `disk.slow` is set. Two deletions that ran at once would then both work with the list as it was before
 * either of them wrote it.
 */
function filesWithSlowOldList(): { files: RoomFiles; disk: { slow: boolean } } {
  const disk = { slow: false };
  const files: RoomFiles = {
    ...nodeFiles,
    async read(file) {
      const data = await nodeFiles.read(file);
      if (disk.slow && file.endsWith(OLD_LIST)) await wait(200);
      return data;
    },
  };
  return { files, disk };
}

/**
 * Asks the server to delete the client's room, as la-gram does for the person with this name. `request` is the number
 * that the client gives its request.
 */
function askToDelete(client: BareClient, by?: unknown, request?: unknown): void {
  const message = { type: MESSAGES.deleteRoom, ...(by !== undefined ? { by } : {}), ...(request !== undefined ? { request } : {}) };
  client.provider.sendStateless(JSON.stringify(message));
}

/** Returns the messages of a client that are about a deletion. */
const aboutDeletion = (client: BareClient) =>
  client.messages.filter(({ type }) => type === MESSAGES.roomDeleted || type === MESSAGES.deleteFailed);

/** Returns whether a room has a folder on the server. */
const hasFolder = (dataDir: string, room: string) =>
  stat(path.join(dataDir, room)).then(
    () => true,
    () => false,
  );

/**
 * Creates a room, and returns clients that have joined it, one for each name. The client that created the room leaves
 * it. A bare client sends the same token at every connection, so that client would create the room again once it is
 * deleted. la-gram's client joins a room from the moment that the room is saved.
 */
async function roomWith<Name extends string>(url: string, names: Name[], room = newId(), triples: string[] = [A]) {
  const { client: creator, generation } = await created(url, room, triples);
  const clients = {} as Record<Name, BareClient>;
  for (const name of names) {
    const client = join(url, room, generation);
    await client.synced;
    await messageOf(client, MESSAGES.room);
    clients[name] = client;
  }
  creator.provider.destroy();
  return { room, generation, ...clients };
}

/** Creates a room that Ana and Ben have joined. */
const roomOfTwo = (url: string, triples?: string[]) => roomWith(url, ['ana', 'ben'], newId(), triples);

describe('a room that somebody in it has the server delete (key design decision 191)', () => {
  it('is deleted for everybody: each client is told who asked, loses its connection, and finds no room when it connects again', async () => {
    const { url, http, dataDir, logs } = await serve();
    const { room, ana, ben } = await roomOfTwo(url);
    expect(await hasFolder(dataDir, room)).toBe(true);

    askToDelete(ana, 'Ana');
    const told = { type: MESSAGES.roomDeleted, by: 'Ana' };
    expect(await messageOf(ben, MESSAGES.roomDeleted)).toEqual(told);
    expect(await messageOf(ana, MESSAGES.roomDeleted)).toEqual(told);
    expect(await hasFolder(dataDir, room)).toBe(false);
    expect((await fetch(`${http}/rooms/${room}`)).status).toBe(404);
    // The line has the room's id alone: neither its name nor the name of the person who asked.
    expect(logs.at(-1)).toBe(deleted(room));

    // Each client connects again by itself, with the token of a client that was in the room.
    expect(await refusalOf(ben)).toEqual(missing(room));
    expect(await refusalOf(ana)).toEqual(missing(room));
    expect(await refusalOf(join(url, room))).toEqual(missing(room));
    expect(await readdir(dataDir)).toEqual([LOCK_FILE]);
  });

  it.each([
    ['no name', undefined],
    ['a name of more than 200 characters', 'n'.repeat(201)],
    ['a name that is no text', 42],
  ])('is deleted for a client that gives %s, and nobody is told a name then', async (_, by) => {
    const { url, dataDir } = await serve();
    const { room, ana, ben } = await roomOfTwo(url);
    askToDelete(ana, by);
    expect(await messageOf(ben, MESSAGES.roomDeleted)).toEqual({ type: MESSAGES.roomDeleted });
    expect(await hasFolder(dataDir, room)).toBe(false);
  });

  it('passes on a name of 200 characters', async () => {
    const { url } = await serve();
    const { ana, ben } = await roomOfTwo(url);
    const name = '🙂'.repeat(200);
    askToDelete(ana, name);
    expect(await messageOf(ben, MESSAGES.roomDeleted)).toEqual({ type: MESSAGES.roomDeleted, by: name });
  });

  it('is announced to each client that the server accepts, in the message that says what the room is', async () => {
    const { url } = await serve();
    const { ana, ben } = await roomOfTwo(url);
    for (const client of [ana, ben]) expect(await messageOf(client, MESSAGES.room)).toMatchObject({ deletable: true });
  });

  it('can be switched off by whoever runs the server: the room stays, and the client that asked is told why', async () => {
    const { url, dataDir, logs } = await serve({ deletableBy: 'nobody' });
    const { room, ana, ben } = await roomOfTwo(url);
    for (const client of [ana, ben]) expect(await messageOf(client, MESSAGES.room)).not.toHaveProperty('deletable');

    askToDelete(ana, 'Ana');
    expect(await messageOf(ana, MESSAGES.deleteFailed)).toEqual({
      type: MESSAGES.deleteFailed,
      message: 'This server does not delete a room for the people in it.',
    });
    expect(aboutDeletion(ben)).toEqual([]);
    expect(await hasFolder(dataDir, room)).toBe(true);
    expect(logs.filter((line) => line.includes('deleted'))).toEqual([]);
    // The room goes on.
    change(ben.doc, [B]);
    expect(await messageOf(ana, MESSAGES.saved)).toMatchObject({ revision: 2 });
  });

  it.each([
    ['the number of the request', 7, { request: 7 }],
    ['no number for a request that has none', undefined, {}],
    ['no number for a request whose number is not whole', 1.5, {}],
    ['no number for a request whose number is a text', '7', {}],
  ])('repeats %s to the client that asked, when it is not deleted', async (_, request, repeated) => {
    const { url } = await serve({ deletableBy: 'nobody' });
    const { ana } = await roomWith(url, ['ana']);
    askToDelete(ana, 'Ana', request);
    expect(await messageOf(ana, MESSAGES.deleteFailed)).toEqual({
      type: MESSAGES.deleteFailed,
      message: 'This server does not delete a room for the people in it.',
      ...repeated,
    });
  });

  it('is not deleted while it is being created, because it has no saved revision yet', async () => {
    const { url } = await serve();
    const room = newId();
    const creator = create(url, room);
    await creator.synced;
    expect(await messageOf(creator, MESSAGES.room)).toMatchObject({ revision: 0, deletable: true });
    askToDelete(creator, 'Ana');
    expect(await messageOf(creator, MESSAGES.deleteFailed)).toEqual({
      type: MESSAGES.deleteFailed,
      message: `Room ${room} has no saved revision yet, so there is nothing to delete.`,
    });
    putModel(creator, [A]);
    expect(await messageOf(creator, MESSAGES.saved)).toMatchObject({ revision: 1 });
  });

  it('takes no client in the middle of its deletion, and that client learns that there is no such room', async () => {
    const room = newId();
    const { files, reached, release } = waitingFiles('removeDir', room);
    const { url } = await serve({ files });
    const { ana } = await roomWith(url, ['ana'], room);
    askToDelete(ana, 'Ana');
    await reached;
    const cleo = join(url, room);
    await wait(300);
    expect(cleo.refusals).toEqual([]);
    // Nobody is told before the room's files are gone.
    expect(aboutDeletion(ana)).toEqual([]);
    release();
    expect(await refusalOf(cleo)).toEqual(missing(room));
    expect(cleo.messages).toEqual([]);
    expect(await messageOf(ana, MESSAGES.roomDeleted)).toEqual({ type: MESSAGES.roomDeleted, by: 'Ana' });
  });

  it('waits for a save that has begun, and no later save brings the room back', async () => {
    const room = newId();
    /** While set, the server waits where it writes a file of the room. */
    let held: { reached: () => void; released: Promise<void> } | undefined;
    const files: RoomFiles = {
      ...nodeFiles,
      async write(file, content) {
        if (held && file.includes(room)) {
          held.reached();
          await held.released;
        }
        return nodeFiles.write(file, content);
      },
    };
    const { url, http, dataDir } = await serve({ files });
    const { ana, ben } = await roomWith(url, ['ana', 'ben'], room);

    let release: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      held = { reached: resolve, released: new Promise<void>((free) => (release = free)) };
    });
    releaseAtEnd(release);
    change(ana.doc, [B]);
    await reached;
    askToDelete(ana, 'Ana');
    await wait(300);
    expect(aboutDeletion(ben)).toEqual([]);
    expect(await hasFolder(dataDir, room)).toBe(true);
    // A change that arrives while the server deletes the room is not saved.
    change(ben.doc, [C]);
    held = undefined;
    release();
    await messageOf(ben, MESSAGES.roomDeleted);
    expect(await hasFolder(dataDir, room)).toBe(false);
    // The server saves a room 1.5 seconds after its last change.
    await wait(2_000);
    expect(await hasFolder(dataDir, room)).toBe(false);
    expect((await (await fetch(`${http}/rooms`)).json()).rooms).toEqual([]);
  });

  it('is deleted once when two clients ask at the same moment', async () => {
    const { url, logs } = await serve();
    const { room, ana, ben } = await roomOfTwo(url);
    askToDelete(ana, 'Ana');
    askToDelete(ben, 'Ben');
    // The request that reaches the server first deletes the room, and the other one gets no answer of its own.
    const told = await messageOf(ana, MESSAGES.roomDeleted);
    expect(['Ana', 'Ben']).toContain(told.by);
    for (const client of [ana, ben]) {
      await refusalOf(client);
      expect(aboutDeletion(client)).toEqual([told]);
    }
    expect(logs.filter((line) => line.includes('deleted'))).toEqual([deleted(room)]);
  });

  it('stays when the server cannot delete its files: the client that asked is told why, and the room goes on', async () => {
    const room = newId();
    const disk = { refuses: true };
    const files: RoomFiles = {
      ...nodeFiles,
      async remove(file) {
        if (!disk.refuses || !file.includes(room)) return nodeFiles.remove(file);
        throw Object.assign(new Error(`EACCES: permission denied, unlink '${file}'`), { code: 'EACCES' });
      },
    };
    const { url, dataDir, logs } = await serve({ files });
    const { ana, ben } = await roomWith(url, ['ana', 'ben'], room);

    askToDelete(ana, 'Ana', 3);
    expect(await messageOf(ana, MESSAGES.deleteFailed)).toEqual({
      type: MESSAGES.deleteFailed,
      message: "The server could not delete the room. The server's file system answered EACCES.",
      request: 3,
    });
    expect(logs.at(-1)).toBe(`Room ${room} is not deleted: EACCES: permission denied, unlink '${path.join(dataDir, room, 'room.json')}'.`);
    expect(aboutDeletion(ben)).toEqual([]);
    // Both are still in the room, and the server saves what they change.
    change(ben.doc, [B]);
    expect(await messageOf(ana, MESSAGES.saved)).toMatchObject({ revision: 2 });
    expect(triplesOf(ana)).toEqual([A, B]);
    expect(await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).toBe(`${A} .\n${B} .\n`);

    // Once the files can be deleted, the next request deletes the room.
    disk.refuses = false;
    askToDelete(ben, 'Ben');
    expect(await messageOf(ana, MESSAGES.roomDeleted)).toEqual({ type: MESSAGES.roomDeleted, by: 'Ben' });
    expect(await hasFolder(dataDir, room)).toBe(false);
  });

  it('is deleted once its room.json is gone, whatever error follows: everybody is told, and the log says that files may be left', async () => {
    const room = newId();
    const files: RoomFiles = {
      ...nodeFiles,
      async removeDir(dir) {
        if (!dir.endsWith(room)) return nodeFiles.removeDir(dir);
        throw Object.assign(new Error(`EIO: i/o error, rmdir '${dir}'`), { code: 'EIO' });
      },
    };
    const { url, http, dataDir, logs } = await serve({ files });
    const { ana, ben } = await roomWith(url, ['ana', 'ben'], room);

    askToDelete(ana, 'Ana');
    const told = { type: MESSAGES.roomDeleted, by: 'Ana' };
    expect(await messageOf(ben, MESSAGES.roomDeleted)).toEqual(told);
    expect(await messageOf(ana, MESSAGES.roomDeleted)).toEqual(told);
    expect(aboutDeletion(ana)).toEqual([told]);
    expect(logs.at(-1)).toBe(
      `${deleted(room)} An error followed, so files of the room may be left in its folder: ` +
        `EIO: i/o error, rmdir '${path.join(dataDir, room)}'.`,
    );
    // The folder is no room without its room.json, so nobody can join it, although the model's files are still there.
    expect((await readdir(path.join(dataDir, room))).sort()).toEqual(['model.nt', 'model.trig', 'state.yjs']);
    expect((await fetch(`${http}/rooms/${room}`)).status).toBe(404);
    expect(await refusalOf(ben)).toEqual(missing(room));
  });

  it('is deleted once its room.json is gone, also when the disk cannot say afterwards whether the file is there', async () => {
    const room = newId();
    /** Set once the server has failed to delete the room's folder. The room's `room.json` cannot be read from then on. */
    const disk = { failing: false };
    releaseAtEnd(() => (disk.failing = false));
    const files: RoomFiles = {
      ...nodeFiles,
      async removeDir(dir) {
        if (!dir.endsWith(room)) return nodeFiles.removeDir(dir);
        disk.failing = true;
        throw Object.assign(new Error(`EIO: i/o error, rmdir '${dir}'`), { code: 'EIO' });
      },
      async read(file) {
        if (!disk.failing || !file.endsWith(path.join(room, 'room.json'))) return nodeFiles.read(file);
        throw Object.assign(new Error(`EIO: i/o error, read '${file}'`), { code: 'EIO' });
      },
    };
    const { server, url, dataDir, logs } = await serve({ files });
    const { ana, ben } = await roomWith(url, ['ana', 'ben'], room);

    askToDelete(ana, 'Ana', 1);
    const told = { type: MESSAGES.roomDeleted, by: 'Ana' };
    expect(await messageOf(ben, MESSAGES.roomDeleted)).toEqual(told);
    // The client that asked is not told that the room is not deleted.
    expect(await messageOf(ana, MESSAGES.roomDeleted)).toEqual(told);
    expect(aboutDeletion(ana)).toEqual([told]);
    expect(logs.at(-1)).toBe(
      `${deleted(room)} An error followed, so files of the room may be left in its folder: ` +
        `EIO: i/o error, rmdir '${path.join(dataDir, room)}'.`,
    );
    expect((await readdir(path.join(dataDir, room))).sort()).toEqual(['model.nt', 'model.trig', 'state.yjs']);
    // The server holds no room that it could never save. It stops only once it holds no room.
    for (const client of [ana, ben]) client.provider.destroy();
    servers.splice(servers.indexOf(server), 1);
    await server.stop();
  });

  it('keeps a change that it had not saved when everybody leaves it while the server tries to delete it and cannot', async () => {
    const room = newId();
    const { files, reached, release } = lockedFiles(room);
    const { server, url, dataDir, logs } = await serve({ files });
    const { ana, ben } = await roomWith(url, ['ana', 'ben'], room);
    askToDelete(ana, 'Ana');
    await reached;
    // The server saves nothing of a room that it is deleting, so only the room's document has this change.
    change(ben.doc, [B]);
    await eventually(() => expect(triplesOf(ana)).toEqual([A, B]));
    for (const client of [ana, ben]) client.provider.destroy();
    await wait(300);
    release();
    await eventually(() => expect(logs.some((line) => line.startsWith(`Room ${room} is not deleted: EACCES`))).toBe(true));
    await eventually(async () => expect(await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).toBe(`${A} .\n${B} .\n`));
    // The server kept the room in memory for that save alone. It stops only once it holds no room.
    servers.splice(servers.indexOf(server), 1);
    await server.stop();
    const again = await serve({ dataDir });
    const cleo = join(again.url, room);
    await cleo.synced;
    expect(triplesOf(cleo)).toEqual([A, B]);
  });

  it('is saved before the server stops, when the server stops while it tries to delete the room and cannot', async () => {
    const room = newId();
    const { files, reached, release } = lockedFiles(room);
    const { server, url, dataDir, logs } = await serve({ files });
    servers.splice(servers.indexOf(server), 1);
    const { ana, ben } = await roomWith(url, ['ana', 'ben'], room);
    askToDelete(ana, 'Ana');
    await reached;
    change(ben.doc, [B]);
    await eventually(() => expect(triplesOf(ana)).toEqual([A, B]));
    let stopped = false;
    const stopping = server.stop().then(() => (stopped = true));
    await wait(300);
    expect(stopped).toBe(false);
    release();
    await stopping;
    expect(logs.some((line) => line.startsWith(`Room ${room} is not deleted: EACCES`))).toBe(true);
    expect(await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).toBe(`${A} .\n${B} .\n`);
    expect(await readdir(dataDir)).toEqual([room]);
  });

  it('leaves the memory once it is saved again, when its saves had failed, the server could not delete it, and everybody left', async () => {
    const room = newId();
    /** `full`: no file of the room can be written. `locked`: its `room.json` cannot be deleted. `holds`: a write waits. */
    const disk = { full: false, locked: false, holds: false };
    let reach: () => void = () => undefined;
    let release: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => (reach = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    releaseAtEnd(release);
    const files: RoomFiles = {
      ...nodeFiles,
      async write(file, content) {
        if (file.includes(room)) {
          if (disk.full) throw Object.assign(new Error(`ENOSPC: no space left on device, write '${file}'`), { code: 'ENOSPC' });
          if (disk.holds) {
            reach();
            await released;
          }
        }
        return nodeFiles.write(file, content);
      },
      async remove(file) {
        if (!disk.locked || !file.endsWith(path.join(room, 'room.json'))) return nodeFiles.remove(file);
        // The server is deleting the room by now, so it does not try an earlier save again. From here on the disk has
        // space, and the save that follows the failed deletion waits at its first write.
        disk.full = false;
        disk.holds = true;
        throw Object.assign(new Error(`EACCES: permission denied, unlink '${file}'`), { code: 'EACCES' });
      },
    };
    const { server, url, dataDir, logs } = await serve({ files });
    const { ana } = await roomWith(url, ['ana'], room);
    disk.full = true;
    change(ana.doc, [B]);
    await messageOf(ana, MESSAGES.saveFailed);

    disk.locked = true;
    askToDelete(ana, 'Ana');
    await messageOf(ana, MESSAGES.deleteFailed);
    await reached;
    ana.provider.destroy();
    await wait(300);
    disk.holds = false;
    release();
    await eventually(() => expect(logs).toContain(`Room ${room} is saved again, as revision 2.`));
    expect(await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).toBe(`${A} .\n${B} .\n`);
    // The server stops only once it holds no room.
    servers.splice(servers.indexOf(server), 1);
    await server.stop();
  });

  it('is deleted all the same when everybody leaves it while the server deletes its files, and leaves its id free', async () => {
    const room = newId();
    const { files, reached, release } = waitingFiles('removeDir', room);
    const { url, dataDir, logs } = await serve({ files });
    const { ana } = await roomWith(url, ['ana'], room);
    askToDelete(ana, 'Ana');
    await reached;
    ana.provider.destroy();
    await wait(300);
    release();
    await eventually(() => expect(logs.at(-1)).toBe(deleted(room)));
    expect(await hasFolder(dataDir, room)).toBe(false);
    // The server has let go of the room, so a room can be created with its id.
    const again = await eventually(async () => {
      const client = create(url, room, 'Review Two');
      await eventually(() => expect(client.refusals.length + client.messages.length).toBeGreaterThan(0));
      expect(client.refusals).toEqual([]);
      return client;
    });
    expect(await messageOf(again, MESSAGES.room)).toMatchObject({ name: 'Review Two', revision: 0 });
  });

  it('is deleted with the files that an earlier version of the server kept of it', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-delete-'));
    folders.push(dataDir);
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n`);
    await writeFile(path.join(dataDir, 'shop.trig'), '# The room as TriG\n');
    await writeFile(path.join(dataDir, 'stock.nt'), `${B} .\n`);
    const { url, http } = await serve({ dataDir });
    const { rooms } = (await (await fetch(`${http}/rooms`)).json()) as { rooms: Array<{ id: string; name: string }> };
    const [shop, stock] = ['shop', 'stock'].map((name) => rooms.find((room) => room.name === name)!.id);
    const client = join(url, shop!);
    await client.synced;
    askToDelete(client);
    await messageOf(client, MESSAGES.roomDeleted);
    const legacy = path.join(dataDir, 'legacy');
    expect((await readdir(legacy)).sort()).toEqual(['migrated.json', 'stock.nt']);
    expect(JSON.parse(await readFile(path.join(legacy, 'migrated.json'), 'utf8')).rooms).toMatchObject([{ stem: 'stock', id: stock }]);
  });

  it('leaves the list of the rooms of an earlier version right when two of them are deleted at the same moment', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-delete-'));
    folders.push(dataDir);
    for (const [stem, line] of [['shop', A], ['stock', B], ['depot', C]]) await writeFile(path.join(dataDir, `${stem}.nt`), `${line} .\n`);
    const { files, disk } = filesWithSlowOldList();
    const { url, http, logs } = await serve({ dataDir, files });
    const { rooms } = (await (await fetch(`${http}/rooms`)).json()) as { rooms: Array<{ id: string; name: string }> };
    const [shop, stock, depot] = ['shop', 'stock', 'depot'].map((name) => rooms.find((room) => room.name === name)!.id);
    const inShop = join(url, shop!);
    const inStock = join(url, stock!);
    await Promise.all([inShop.synced, inStock.synced]);
    disk.slow = true;
    askToDelete(inShop);
    askToDelete(inStock);
    await Promise.all([messageOf(inShop, MESSAGES.roomDeleted), messageOf(inStock, MESSAGES.roomDeleted)]);
    expect(logs.filter((line) => line.includes('is deleted')).sort()).toEqual([deleted(shop!), deleted(stock!)].sort());
    expect((await readdir(path.join(dataDir, 'legacy'))).sort()).toEqual(['depot.nt', 'migrated.json']);
    expect(JSON.parse(await readFile(path.join(dataDir, OLD_LIST), 'utf8')).rooms).toMatchObject([{ stem: 'depot', id: depot }]);
    expect((await readdir(dataDir)).sort()).toEqual([LOCK_FILE, depot, 'legacy'].sort());
  });

  it('leaves the list of the rooms of an earlier version right when a person deletes one while the server deletes others by their age', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-delete-'));
    folders.push(dataDir);
    for (const stem of ['shop', 'stock', 'depot']) await writeFile(path.join(dataDir, `${stem}.nt`), `${triple(stem)} .\n`);
    const { files, disk } = filesWithSlowOldList();
    let time = Date.now();
    const { url, http, logs } = await serve({ dataDir, files, deleteAfterDays: 14, searchEvery: 50, now: () => new Date(time) });
    const { rooms } = (await (await fetch(`${http}/rooms`)).json()) as { rooms: Array<{ id: string }> };
    expect(rooms).toHaveLength(3);
    // The search takes the rooms in the order of their ids, and waits at a room that somebody is deleting. So the person
    // is in the room with the last id, and the search begins with a room that nobody is in.
    const last = rooms.map((room) => room.id).sort().at(-1)!;
    const client = join(url, last);
    await client.synced;
    disk.slow = true;
    // From here on every room is older than 14 days. The next search begins within 50 ms, which is while the server
    // deletes the person's room, and it deletes the two rooms that nobody is in.
    time += 15 * DAY_MS;
    askToDelete(client);
    await messageOf(client, MESSAGES.roomDeleted);
    await eventually(() => expect(logs.filter((line) => line.includes('is deleted'))).toHaveLength(3));
    expect(logs.filter((line) => line.includes('is not deleted'))).toEqual([]);
    expect(await readdir(path.join(dataDir, 'legacy'))).toEqual(['migrated.json']);
    expect(JSON.parse(await readFile(path.join(dataDir, OLD_LIST), 'utf8')).rooms).toEqual([]);
  });

  it('leaves its id free: a room that is created with the id afterwards has nothing of the deleted room', async () => {
    const { url, http } = await serve();
    const { room, ana, ben } = await roomOfTwo(url, [A, B]);
    askToDelete(ana, 'Ana');
    // The room's document is unloaded once both clients are out of it.
    await refusalOf(ana);
    await refusalOf(ben);
    for (const client of [ana, ben]) client.provider.destroy();
    const { generation } = await eventually(async () => {
      const again = create(url, room, 'Review Two');
      await eventually(() => expect(again.refusals.length + again.messages.length).toBeGreaterThan(0));
      expect(again.refusals).toEqual([]);
      putModel(again, [C]);
      const saved = await messageOf(again, MESSAGES.saved);
      return { generation: saved.generation as string };
    });
    expect(await (await fetch(`${http}/rooms/${room}.nt`)).text()).toBe(`${C} .\n`);
    expect(await (await fetch(`${http}/rooms/${room}`)).json()).toMatchObject({ name: 'Review Two', generation, revision: 1 });
  });

  it('is deleted to the end before the server stops', async () => {
    const room = newId();
    const { files, reached, release } = waitingFiles('removeDir', room);
    const { server, url, dataDir, logs } = await serve({ files });
    servers.splice(servers.indexOf(server), 1);
    const { ana } = await roomWith(url, ['ana'], room);
    askToDelete(ana, 'Ana');
    await reached;
    let stopped = false;
    const stopping = server.stop().then(() => (stopped = true));
    await wait(300);
    expect(stopped).toBe(false);
    // No other server can use the folder yet.
    expect(await readdir(dataDir)).toContain(LOCK_FILE);
    release();
    await stopping;
    expect(logs.at(-1)).toBe(deleted(room));
    expect(await readdir(dataDir)).toEqual([]);
  });
});
