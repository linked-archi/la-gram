/**
 * What the room server takes at most: the largest model of a room, the largest number of rooms, and the number of days
 * for which it keeps a room that nobody changes (key design decisions 187 to 189).
 *
 * The clients are bare Hocuspocus providers, as in `server.test.ts`. `limits.test.ts` tests the sentences by
 * themselves, and `storage.test.ts` what happens on the disk.
 */
import { mkdir, mkdtemp, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { INTENTS, MESSAGES, REFUSALS } from '../../protocol.js';
import { joinRoom, type RoomConnection, type RoomRefusal } from '../../client/room-connection.js';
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
  messageOf,
  newId,
  putModel,
  refusalOf,
  saveRoom,
  serve,
  servers,
  triple,
  triplesOf,
  waitingFiles,
  type BareClient,
} from './server-fixture.js';

const C = triple('C');
const D = triple('D');
const E = triple('E');
/** What the server adds to the reason for which it does not save a room. */
const UNTIL_SMALLER = 'The server saves the room once the model is small enough.';

const connections: RoomConnection[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (connections.length) connections.pop()?.leave();
  await endAll();
});

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Returns a new, empty data folder, which the test's end removes. */
async function newFolder(): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), 'la-gram-limits-'));
  folders.push(folder);
  return folder;
}

/** Returns what `GET /rooms/<id>` says of a room. */
const recordOf = async (http: string, room: string) => (await fetch(`${http}/rooms/${room}`)).json();

/** Takes the server out of those that the end of the test stops, for a test that stops it itself. */
function stopsItself(server: (typeof servers)[number]): void {
  servers.splice(servers.indexOf(server), 1);
}

describe('the largest model that the server takes (key design decision 187)', () => {
  it('is checked before a room is created, by the number of triples that the client’s token gives', async () => {
    const { url, dataDir } = await serve({ maxTriples: 3 });
    const room = newId();
    expect(await refusalOf(create(url, room, 'Review One', 4))).toEqual({
      code: REFUSALS.tooLarge,
      message: 'The model has 4 triples, and this server takes 3 at most.',
    });
    await expect(stat(path.join(dataDir, room))).rejects.toMatchObject({ code: 'ENOENT' });
    await create(url, room, 'Review One', 3).synced;
  });

  it('is 100,000 triples when whoever runs the server sets none', async () => {
    const { url } = await serve();
    expect(await refusalOf(create(url, newId(), 'Review One', 100_001))).toEqual({
      code: REFUSALS.tooLarge,
      message: 'The model has 100,001 triples, and this server takes 100,000 at most.',
    });
    await create(url, newId(), 'Review One', 100_000).synced;
  });

  it('is not what refuses a client whose room exists already, because that client then joins the room', async () => {
    const { url } = await serve({ maxTriples: 3, maxRooms: 1 });
    const room = newId();
    await created(url, room);
    // The client that created the room asks again if it lost its connection before it heard that the room is saved.
    expect(await refusalOf(create(url, room, 'Review One', 4))).toMatchObject({ code: REFUSALS.roomExists });
  });

  it.each(['many', -4, 4.5, 1e300, null, [4]])('is not checked with %j, which is no number of triples', async (triples) => {
    const { url } = await serve({ maxTriples: 3 });
    await create(url, newId(), 'Review One', triples).synced;
  });

  it('keeps a room that has grown larger from being saved, until it is smaller, and everybody in it is told why', async () => {
    const { url, http, logs } = await serve({ maxTriples: 3 });
    const room = newId();
    const { client: ana, generation } = await created(url, room, [A, B]);
    const ben = join(url, room, generation);
    await ben.synced;

    change(ana.doc, [C, D]);
    const message = `The model has 4 triples, and this server takes 3 at most. ${UNTIL_SMALLER}`;
    const failed = await messageOf(ben, MESSAGES.saveFailed);
    expect(failed).toEqual({ type: MESSAGES.saveFailed, since: expect.any(String), code: REFUSALS.tooLarge, message });
    expect(await messageOf(ana, MESSAGES.saveFailed)).toEqual(failed);
    const failure = { since: failed.since, code: REFUSALS.tooLarge, message };
    expect(await recordOf(http, room)).toMatchObject({ revision: 1, saveFailed: failure });
    expect(await (await fetch(`${http}/rooms/${room}.nt`)).text()).toBe(`${A} .\n${B} .\n`);

    // Whoever joins now gets the model as it is, and is told that it is not saved.
    const cleo = join(url, room, generation);
    await cleo.synced;
    expect(triplesOf(cleo)).toEqual([A, B, C, D]);
    expect(await messageOf(cleo, MESSAGES.room)).toMatchObject({ revision: 1, saveFailed: failure });

    change(ben.doc, [E]);
    expect(await messageOf(ana, MESSAGES.saveFailed, 2)).toEqual({
      ...failed,
      message: `The model has 5 triples, and this server takes 3 at most. ${UNTIL_SMALLER}`,
    });

    change(ana.doc, [], [C, D]);
    expect(await messageOf(cleo, MESSAGES.saved)).toMatchObject({ revision: 2, generation });
    expect(await recordOf(http, room)).toMatchObject({ revision: 2, saveFailed: null });
    expect(await (await fetch(`${http}/rooms/${room}.nt`)).text()).toBe(`${A} .\n${B} .\n${E} .\n`);
    // The log says it once, not after each change.
    expect(logs.filter((line) => line.includes('not saved'))).toEqual([`Room ${room} is not saved. ${message}`]);
    expect(logs.at(-1)).toBe(`Room ${room} is saved again, as revision 2.`);
  });

  it.each([
    ['after', true],
    ['before', false],
  ])('makes a room go back to its last revision when everybody leaves it %s the server has tried to save it', async (_, waits) => {
    const { url, logs } = await serve({ maxTriples: 2 });
    const room = newId();
    const { client, generation } = await created(url, room, [A, B]);
    const other = join(url, room, generation);
    await other.synced;
    change(client.doc, [C]);
    if (waits) await messageOf(other, MESSAGES.saveFailed);
    // The change is on the server when another client has it.
    else await eventually(() => expect(triplesOf(other)).toEqual([A, B, C]));
    for (const each of [client, other]) each.provider.destroy();
    await eventually(() =>
      expect(logs.at(-1)).toBe(`Everybody has left room ${room}, so the server has dropped the changes after revision 1.`),
    );

    const next = join(url, room, generation);
    await next.synced;
    expect(triplesOf(next)).toEqual([A, B]);
    const told = await messageOf(next, MESSAGES.room);
    expect(told).toMatchObject({ revision: 1 });
    expect(told).not.toHaveProperty('saveFailed');
    change(next.doc, [], [A]);
    expect(await messageOf(next, MESSAGES.saved)).toMatchObject({ revision: 2 });
  });

  it('does not keep the server from stopping while a room is larger', async () => {
    const { server, url, dataDir } = await serve({ maxTriples: 2 });
    stopsItself(server);
    const room = newId();
    const { client } = await created(url, room, [A, B]);
    change(client.doc, [C]);
    await messageOf(client, MESSAGES.saveFailed);
    expect(await Promise.race([server.stop().then(() => 'stopped'), wait(5_000).then(() => 'still running')])).toBe('stopped');
    expect(await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).toBe(`${A} .\n${B} .\n`);
    await expect(stat(path.join(dataDir, LOCK_FILE))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('can be raised for a room that is larger: the server starts again, and a client that is still there brings its changes', async () => {
    const { server, url, dataDir } = await serve({ maxTriples: 2 });
    stopsItself(server);
    const room = newId();
    const { generation } = await created(url, room, [A, B]);
    const client = join(url, room, generation);
    await client.synced;
    change(client.doc, [C]);
    await messageOf(client, MESSAGES.saveFailed);
    await server.stop();

    const { http } = await serve({ dataDir, port: server.port, maxTriples: 3 });
    // The client connects again by itself.
    expect(await messageOf(client, MESSAGES.saved)).toMatchObject({ revision: 2, generation });
    expect(await (await fetch(`${http}/rooms/${room}.nt`)).text()).toBe(`${A} .\n${B} .\n${C} .\n`);
  });

  it('is checked at the first save too, for a client whose token does not give the size of its model', async () => {
    const { url, http, dataDir } = await serve({ maxTriples: 2 });
    const room = newId();
    const creator = create(url, room);
    await creator.synced;
    putModel(creator, [A, B, C]);
    expect(await messageOf(creator, MESSAGES.saveFailed)).toMatchObject({
      code: REFUSALS.tooLarge,
      message: `The model has 3 triples, and this server takes 2 at most. ${UNTIL_SMALLER}`,
    });
    expect(await refusalOf(join(url, room))).toMatchObject({ code: REFUSALS.roomMissing });
    await expect(stat(path.join(dataDir, room))).rejects.toMatchObject({ code: 'ENOENT' });
    change(creator.doc, [], [C]);
    expect(await messageOf(creator, MESSAGES.saved)).toMatchObject({ revision: 1 });
    expect(await recordOf(http, room)).toMatchObject({ revision: 1, saveFailed: null });
  });

  it('keeps no room of an earlier version of the server from moving, and that room is saved once it is smaller', async () => {
    const dataDir = await newFolder();
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n${B} .\n${C} .\n`);
    const { url, http } = await serve({ dataDir, maxTriples: 1 });
    const [{ id }] = (await (await fetch(`${http}/rooms`)).json()).rooms;
    const client = join(url, id);
    await client.synced;
    expect(triplesOf(client)).toEqual([A, B, C]);
    change(client.doc, [], [A]);
    expect(await messageOf(client, MESSAGES.saveFailed)).toMatchObject({ code: REFUSALS.tooLarge });
    change(client.doc, [], [B]);
    expect(await messageOf(client, MESSAGES.saved)).toMatchObject({ revision: 2 });
  });

  it('is counted in bytes as well, so that a room with few triples and many pictures can be too large', async () => {
    const { url } = await serve({ maxTriples: 100 });
    const picture = (name: string) => `<urn:${name}> <urn:image> "data:image/png;base64,${'A'.repeat(600_000)}"`;
    const { client } = await created(url, newId(), [A, picture('one')]);
    change(client.doc, [picture('two')]);
    expect(await messageOf(client, MESSAGES.saveFailed)).toMatchObject({
      code: REFUSALS.tooLarge,
      message: `The model has 1.3 MB, and this server takes 1 MB at most. Pictures make a model large. ${UNTIL_SMALLER}`,
    });
  });

  it('is the largest message too: a client that sends more loses its connection, and leaves the room', async () => {
    // Hocuspocus writes the reason to the console itself, with a stack trace.
    const written = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { url } = await serve({ maxTriples: 100 });
    const store = new ObservableRdfStore(new OxigraphRdfStore());
    new OxigraphElementManager(store).createElement('urn:type', 'urn:model', { label: 'x'.repeat(1_100_000) });
    const refusals: RoomRefusal[] = [];
    connections.push(
      joinRoom(store, {
        serverUrl: url,
        room: newId(),
        intent: INTENTS.create,
        name: 'Review One',
        userName: 'Ana',
        onRefused: (refusal) => refusals.push(refusal),
      }),
    );
    const refusal = { code: REFUSALS.tooLarge, message: 'The model is larger than the server takes.', unsaved: true };
    await eventually(() => expect(refusals).toEqual([refusal]));
    expect(written.mock.calls.flat().map(String).join(' ')).toContain('Max payload size exceeded');
    // The server goes on for the others.
    await created(url, newId());
  });
});

describe('the largest number of rooms (key design decision 188)', () => {
  /** Returns whether the server lets a client create one more room. */
  async function takesOneMore(url: string): Promise<boolean> {
    const client = create(url, newId());
    let accepted = false;
    void client.synced.then(() => (accepted = true));
    await eventually(() => expect(accepted || client.refusals.length > 0).toBe(true));
    return accepted;
  }

  it('refuses one room more, and lets the people in the other rooms go on', async () => {
    const { url } = await serve({ maxRooms: 2 });
    const room = newId();
    const { client: ana, generation } = await created(url, room);
    const second = await created(url, newId());
    // A room that nobody is in counts as well.
    second.client.provider.destroy();
    expect(await refusalOf(create(url, newId()))).toEqual({
      code: REFUSALS.tooManyRooms,
      message:
        'This server takes 2 rooms at most, and it has that many now. Whoever runs the server can delete a room, or allow more rooms.',
    });
    const ben = join(url, room, generation);
    await ben.synced;
    change(ben.doc, [B]);
    expect(await messageOf(ana, MESSAGES.saved, 2)).toMatchObject({ revision: 2 });
  });

  it('says that a place becomes free by itself on a server that deletes old rooms', async () => {
    const { url } = await serve({ maxRooms: 1, deleteAfterDays: 14 });
    await created(url, newId());
    expect((await refusalOf(create(url, newId()))).message).toBe(
      'This server takes 1 room at most, and it has that many now. ' +
        'It deletes a room that nobody has changed for 14 days, so try again later.',
    );
  });

  it('counts a room that is being created, so that two clients cannot both create the last one', async () => {
    const { url } = await serve({ maxRooms: 1 });
    const both = [create(url, newId()), create(url, newId())];
    await eventually(() => expect(both.flatMap((client) => client.refusals)).toMatchObject([{ code: REFUSALS.tooManyRooms }]));
    const accepted = both.find((client) => client.refusals.length === 0)!;
    await accepted.synced;
    // The room was never saved, so its place is free once its client has left.
    accepted.provider.destroy();
    await eventually(async () => expect(await takesOneMore(url)).toBe(true));
  });

  it('counts a folder that a creation or a deletion has left, because it takes space as a room does', async () => {
    const dataDir = await newFolder();
    await mkdir(path.join(dataDir, 'left-by-a-crash-0001'));
    await mkdir(path.join(dataDir, 'copies'));
    const { url } = await serve({ dataDir, maxRooms: 2 });
    await created(url, newId());
    expect(await refusalOf(create(url, newId()))).toMatchObject({ code: REFUSALS.tooManyRooms });
  });

  it('does not refuse the client that created the last room and lost its connection before the room was saved', async () => {
    const room = newId();
    const { files, reached, release } = waitingFiles('write', room);
    const { url } = await serve({ files, maxRooms: 1 });
    const creator = create(url, room);
    await creator.synced;
    putModel(creator, [A]);
    await reached;
    creator.provider.destroy();

    // The server refuses the client until it has noticed that the first connection has ended.
    let again: BareClient | undefined;
    await eventually(async () => {
      const client = create(url, room);
      await eventually(() => expect(client.refusals.length + client.messages.length).toBeGreaterThan(0));
      expect(client.refusals).toEqual([]);
      again = client;
    });
    release();
    expect(await messageOf(again!, MESSAGES.saved)).toMatchObject({ revision: 1 });
    expect(triplesOf(again!)).toEqual([A]);
  });

  it('gives the place back when a client’s connection ends while the server checks its token', async () => {
    const room = newId();
    const { files, reached, release } = waitingFiles('read', room);
    const { url } = await serve({ files, maxRooms: 1 });
    const gone = create(url, room);
    await reached;
    gone.provider.destroy();
    // The server has to notice the end of the connection first. It then accepts the token of nobody.
    await wait(300);
    release();
    await eventually(async () => expect(await takesOneMore(url)).toBe(true));
  });
});

describe('a room that nobody has changed for some days (key design decision 189)', () => {
  const december = (day: number) => Date.UTC(2026, 11, day);
  const deleted = (id: string, name = ' ("Review One")') => `Room ${id}${name} is deleted, because nobody has changed it for 14 days.`;
  /** Leaves out the lines about rooms that were loaded. */
  const deletions = (logs: string[]) => logs.filter((line) => line.includes('deleted'));

  it('is deleted when the server starts, and the server looks for such rooms every hour', async () => {
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const dataDir = await newFolder();
    const [old, young, left] = [newId(), newId(), newId()];
    await saveRoom(dataDir, old, december(1));
    await saveRoom(dataDir, young, december(3));
    // What a creation that stopped leaves, and a folder of whoever runs the server.
    for (const [folder, file] of [[left, 'state.yjs'], ['copies-of-november', 'read-me.txt']] as const) {
      await mkdir(path.join(dataDir, folder));
      await writeFile(path.join(dataDir, folder, file), 'left');
      await utimes(path.join(dataDir, folder), new Date(december(1)), new Date(december(1)));
    }
    const { http, logs } = await serve({ dataDir, deleteAfterDays: 14, now: () => new Date(december(16)) });
    await eventually(() => expect(deletions(logs)).toEqual([deleted(old), deleted(left, '')]));
    expect((await (await fetch(`${http}/rooms`)).json()).rooms).toMatchObject([{ id: young }]);
    expect((await readdir(dataDir)).sort()).toEqual([LOCK_FILE, 'copies-of-november', young]);
    expect(intervals.mock.calls.map(([, milliseconds]) => milliseconds)).toContain(3_600_000);
  });

  it('is kept by a server that is not told to delete rooms', async () => {
    const dataDir = await newFolder();
    const room = newId();
    await saveRoom(dataDir, room, december(1));
    const { http } = await serve({ dataDir, searchEvery: 20, now: () => new Date(Date.UTC(2036, 11, 1)) });
    await wait(200);
    expect(await recordOf(http, room)).toMatchObject({ id: room, revision: 1 });
  });

  it('is kept while somebody is in it, and for as many days after its last change', async () => {
    const dataDir = await newFolder();
    const [room, second, third] = [newId(), newId(), newId()];
    await saveRoom(dataDir, room, december(1));
    await saveRoom(dataDir, second, december(1));
    await saveRoom(dataDir, third, december(5));
    let time = december(2);
    const { url, logs } = await serve({ dataDir, deleteAfterDays: 14, searchEvery: 50, now: () => new Date(time) });
    const client = join(url, room);
    await client.synced;
    // The server looks at the rooms in the order of their ids. It has passed over the first when it deletes another.
    time = december(16);
    await eventually(() => expect(deletions(logs)).toEqual([deleted(second)]));

    change(client.doc, [B]);
    expect(await messageOf(client, MESSAGES.saved)).toMatchObject({ revision: 2 });
    client.provider.destroy();
    time = december(20);
    await eventually(() => expect(deletions(logs)).toEqual([deleted(second), deleted(third)]));
    time = december(31);
    await eventually(() => expect(deletions(logs)).toEqual([deleted(second), deleted(third), deleted(room)]));
    expect(await refusalOf(join(url, room))).toMatchObject({ code: REFUSALS.roomMissing });
    expect(await readdir(dataDir)).toEqual([LOCK_FILE]);
  });

  it('is deleted although a client has asked for it, if the server refused that client', async () => {
    const dataDir = await newFolder();
    const room = newId();
    await saveRoom(dataDir, room, december(1));
    let time = december(2);
    const { url, logs } = await serve({ dataDir, deleteAfterDays: 14, searchEvery: 50, now: () => new Date(time) });
    expect(await refusalOf(join(url, room, 'aaaaaaaaaaaaaaaa'))).toMatchObject({ code: REFUSALS.generation });
    time = december(16);
    await eventually(() => expect(deletions(logs)).toEqual([deleted(room)]));
  });

  it('takes no client in the middle of its deletion, and that client learns that there is no such room', async () => {
    const dataDir = await newFolder();
    const room = newId();
    await saveRoom(dataDir, room, december(1));
    // The server waits where it reads when the room was last changed.
    const { files, reached, release } = waitingFiles('read', room);
    const { url, logs } = await serve({ dataDir, files, deleteAfterDays: 14, now: () => new Date(december(16)) });
    await reached;
    const client = join(url, room);
    await wait(300);
    expect(client.refusals).toEqual([]);
    release();
    expect(await refusalOf(client)).toMatchObject({ code: REFUSALS.roomMissing });
    expect(client.messages).toEqual([]);
    expect(deletions(logs)).toEqual([deleted(room)]);
  });

  it('is deleted with the files that an earlier version of the server kept of it', async () => {
    const dataDir = await newFolder();
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n`);
    await writeFile(path.join(dataDir, 'shop.trig'), '# The room as TriG\n');
    await writeFile(path.join(dataDir, 'stock.nt'), `${B} .\n`);
    let time = december(1);
    const { url, http, logs } = await serve({ dataDir, deleteAfterDays: 14, searchEvery: 50, now: () => new Date(time) });
    const { rooms } = (await (await fetch(`${http}/rooms`)).json()) as { rooms: Array<{ id: string; name: string }> };
    const [shop, stock] = ['shop', 'stock'].map((name) => rooms.find((room) => room.name === name)!.id);
    // Somebody is in the other room, so that room stays.
    await join(url, stock!).synced;
    time = december(16);
    await eventually(() => expect(deletions(logs)).toEqual([deleted(shop!, ' ("shop")')]));
    const legacy = path.join(dataDir, 'legacy');
    expect((await readdir(legacy)).sort()).toEqual(['migrated.json', 'stock.nt']);
    expect(JSON.parse(await readFile(path.join(legacy, 'migrated.json'), 'utf8')).rooms).toMatchObject([{ stem: 'stock', id: stock }]);
  });

  it('is left when it cannot be deleted, which the log says with the reason, and the next room is deleted all the same', async () => {
    const dataDir = await newFolder();
    const [damaged, refused, old] = [newId(), newId(), newId()];
    for (const id of [damaged, refused, old]) await saveRoom(dataDir, id, december(1));
    await writeFile(path.join(dataDir, damaged, 'room.json'), '{ not JSON');
    const files: RoomFiles = {
      ...nodeFiles,
      async remove(file) {
        if (!file.includes(refused)) return nodeFiles.remove(file);
        throw Object.assign(new Error(`EACCES: permission denied, unlink '${file}'`), { code: 'EACCES' });
      },
    };
    const { http, logs } = await serve({ dataDir, files, deleteAfterDays: 14, now: () => new Date(december(16)) });
    await eventually(() =>
      expect(deletions(logs)).toEqual([
        `Room ${damaged} is not deleted: The room.json of room ${damaged} is not JSON.`,
        `Room ${refused} is not deleted: EACCES: permission denied, unlink '${path.join(dataDir, refused, 'room.json')}'.`,
        deleted(old),
      ]),
    );
    expect(await recordOf(http, refused)).toMatchObject({ id: refused, revision: 1 });
  });

  it('is deleted to the end before the server stops, which then begins with no other room', async () => {
    const dataDir = await newFolder();
    const [first, second] = [newId(), newId()];
    for (const id of [first, second]) await saveRoom(dataDir, id, december(1));
    const { files, reached, release } = waitingFiles('removeDir', first);
    const { server, logs } = await serve({ dataDir, files, deleteAfterDays: 14, now: () => new Date(december(16)) });
    stopsItself(server);
    await reached;
    let stopped = false;
    const stopping = server.stop().then(() => (stopped = true));
    await wait(300);
    expect(stopped).toBe(false);
    // No other server can use the folder yet.
    expect(await readdir(dataDir)).toContain(LOCK_FILE);
    release();
    await stopping;
    expect(deletions(logs)).toEqual([deleted(first)]);
    expect(await readdir(dataDir)).toEqual([second]);
  });
});
