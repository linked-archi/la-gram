/**
 * Creates and joins rooms from Node with the room client alone (key design decision 134). Each client has a kernel
 * store and no window: no canvas, no toolbar and no DOM. The collaboration server is la-gram's, run in the test's own
 * process with a temporary data folder.
 *
 * The behaviour that la-gram's window adds is tested in `tests/browser/workbench.spec.ts`, under
 * "collaboration: two pages, one room", and in `tests/browser/rooms.spec.ts`.
 */
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataFactory } from 'n3';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { Server } from '@hocuspocus/server';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey, type StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { INTENTS, MESSAGES, PROTOCOL, REFUSALS, ROOM_ID, newRoomId, type RoomIntent, type SaveFailure } from '../../protocol.js';
import { nodeFiles, type RoomFiles } from '../../server/files.js';
import { startRoomServer, type RoomServer } from '../../server/server.js';
import {
  isServerUrl,
  joinRoom,
  type RoomChanges,
  type RoomConnection,
  type RoomConnectionOptions,
  type RoomInfo,
  type RoomRefusal,
  type RoomRevision,
  type RoomStatus,
} from '../room-connection.js';
import { startProxy, type TestProxy } from './proxy.js';
import { startRefusingServer, type RefusingServer } from './refusing-server.js';
import { sayCollision } from './relay.js';

const MODEL = 'urn:la-gram:model/test';
const TYPE = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';

const servers: RoomServer[] = [];
const folders: string[] = [];
const joined: RoomConnection[] = [];
const releases: Array<() => void> = [];
const proxies: TestProxy[] = [];
const refusing: RefusingServer[] = [];
let bare: Server | undefined;

/** Waits until `check` passes, for up to 20 seconds. A change that crosses the socket arrives a little later. */
const eventually = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: 20_000, interval: 25 });

afterEach(async () => {
  while (joined.length) joined.pop()?.leave();
  // A server waits for the answer to the end of a connection, which nobody gives behind a proxy that was cut.
  for (const proxy of proxies.splice(0)) proxy.close();
  // A server stops only once its rooms are saved, so a save that a failed test still holds back has to go on first.
  for (const release of releases.splice(0)) release();
  for (const server of servers.splice(0)) await server.stop();
  for (const server of refusing.splice(0)) await server.stop();
  await bare?.destroy();
  bare = undefined;
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

/**
 * Returns file operations for a server whose saves wait until `release` is called. `saving` resolves when the server
 * is about to write the first file of its first save. A test can then check a client while the server is still saving
 * the client's room, however fast the disk is.
 */
function heldSaves(): { files: RoomFiles; saving: Promise<void>; release: () => void } {
  let begin: () => void = () => undefined;
  let release: () => void = () => undefined;
  const saving = new Promise<void>((resolve) => (begin = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  releases.push(release);
  const files: RoomFiles = {
    ...nodeFiles,
    async write(file, content) {
      begin();
      await released;
      return nodeFiles.write(file, content);
    },
  };
  return { files, saving, release };
}

/**
 * Returns file operations for a server whose saves can be held more than once. After `hold()`, every write of the
 * server waits until `release()` is called. A test can then check a client whose changes the server has received and
 * not saved yet, however fast the disk is.
 */
function gatedSaves(): { files: RoomFiles; hold: () => void; release: () => void } {
  let gate: Promise<void> | undefined;
  let open: () => void = () => undefined;
  const release = (): void => {
    gate = undefined;
    open();
  };
  releases.push(release);
  const files: RoomFiles = {
    ...nodeFiles,
    async write(file, content) {
      await gate;
      return nodeFiles.write(file, content);
    },
  };
  return {
    files,
    hold: () => {
      gate ??= new Promise<void>((resolve) => (open = resolve));
    },
    release,
  };
}

/** Starts la-gram's room server on a free port, or on `port`, and returns its addresses and data folder. */
async function serve(more: { dataDir?: string; port?: number; files?: RoomFiles } = {}) {
  const dataDir = more.dataDir ?? (await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-')));
  if (!more.dataDir) folders.push(dataDir);
  const server = await startRoomServer({
    port: more.port ?? 0,
    address: '127.0.0.1',
    dataDir,
    stopOnSignals: false,
    log: () => undefined,
    ...(more.files ? { files: more.files } : {}),
  });
  servers.push(server);
  return { server, dataDir, url: `ws://127.0.0.1:${server.port}`, http: `http://127.0.0.1:${server.port}` };
}

/** Stops a server that `serve` started. */
async function stop(server: RoomServer): Promise<void> {
  servers.splice(servers.indexOf(server), 1);
  await server.stop();
}

/** Starts a proxy in front of the server on `port`, which the test's end stops (`proxy.ts`). */
async function proxyTo(port: number): Promise<TestProxy> {
  const proxy = await startProxy(port);
  proxies.push(proxy);
  return proxy;
}

/** Starts a server that refuses every client with `refusal`, which the test's end stops (`refusing-server.ts`). */
async function refuseWith(refusal: Record<string, unknown>): Promise<RefusingServer> {
  const server = await startRefusingServer(refusal);
  refusing.push(server);
  return server;
}

/** Returns the triples of a room's last saved revision, sorted, as the server serves them. */
async function savedTriples(http: string, room: string): Promise<string[]> {
  const response = await fetch(`${http}/rooms/${room}.nt`);
  if (!response.ok) return [];
  return (await response.text())
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => line.replace(/ \.$/, ''))
    .sort();
}

/** Creates a client without a window: a store, an element manager and a record of what the room reported to it. */
function client() {
  const store = new ObservableRdfStore(new OxigraphRdfStore());
  const statuses: RoomStatus[] = [];
  const remote: StoreChange[] = [];
  const rooms: RoomInfo[] = [];
  const saves: RoomRevision[] = [];
  const failures: SaveFailure[] = [];
  const refusals: RoomRefusal[] = [];
  const synced: boolean[] = [];
  const changes: RoomChanges[] = [];
  const collisions: Array<{ collisions: string[]; by: string[] }> = [];
  let presenceChanges = 0;
  return {
    store,
    elements: new OxigraphElementManager(store),
    keys: () => modelQuads(store).map(quadKey).sort(),
    statuses,
    remote,
    rooms,
    saves,
    failures,
    refusals,
    synced,
    /** Each value of the connection's `changes` that the client was told, in order. */
    changes,
    /** Each report of collisions that the client was given, as texts, with the names of the people it was told. */
    collisions,
    /** Resolves with `adopted` once the store follows the room. */
    whenSynced: () => eventually(() => synced[0] ?? Promise.reject(new Error('not synced yet'))),
    presenceChanges: () => presenceChanges,
    open(serverUrl: string, room: string, intent: RoomIntent, userName: string, more: Partial<RoomConnectionOptions> = {}): RoomConnection {
      const connection = joinRoom(store, {
        serverUrl,
        room,
        intent,
        ...(intent === INTENTS.create ? { name: 'Shop' } : {}),
        userName,
        onStatus: (status) => statuses.push(status),
        onRoom: (room) => rooms.push(room),
        onSynced: ({ adopted }) => synced.push(adopted),
        onSaved: (saved) => saves.push(saved),
        onSaveFailed: (failure) => failures.push(failure),
        onChanges: (next) => changes.push(next),
        onRefused: (refusal) => refusals.push(refusal),
        onRemoteChange: (change) => remote.push(change),
        onCollisions: (found, by) => collisions.push({ collisions: found.map(sayCollision), by: [...by] }),
        onPresence: () => presenceChanges++,
        ...more,
      });
      joined.push(connection);
      return connection;
    },
  };
}

/** Creates a room with Ana's model on a new server, which `more` can configure, and waits for its first revision. */
async function sharedByAna(more: { files?: RoomFiles } = {}) {
  const served = await serve(more);
  const ana = client();
  ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
  const room = newRoomId();
  const anaRoom = ana.open(served.url, room, INTENTS.create, 'Ana');
  await eventually(() => expect(ana.saves).toHaveLength(1));
  return { ...served, ana, anaRoom, room };
}

describe('newRoomId', () => {
  it('makes 26 characters of lowercase base32, a valid room id, different each time', () => {
    const ids = new Set(Array.from({ length: 100 }, () => newRoomId()));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id).toMatch(/^[a-z2-7]{26}$/);
    for (const id of ids) expect(id).toMatch(ROOM_ID);
  });
});

describe('a room used without la-gram’s window', () => {
  it('creates a room with the first client’s model, and gives the room’s model to a client that joins', async () => {
    const { url, http, ana, anaRoom, room } = await sharedByAna();
    const model = ana.keys();
    expect(model.length).toBeGreaterThan(0);
    expect(await ana.whenSynced()).toBe(false);
    expect(ana.statuses).toContain('connected');
    expect(ana.rooms[0]).toEqual({ id: room, name: 'Shop', revision: 0 });
    expect(ana.saves[0]).toMatchObject({ revision: 1 });
    expect(anaRoom.name).toBe('Shop');
    expect(await savedTriples(http, room)).toEqual(model);

    const ben = client();
    ben.elements.createElement(TYPE, MODEL, { label: 'Replaced by the model of the room' });
    const benRoom = ben.open(url, room, INTENTS.join, 'Ben');
    // The first status comes while joinRoom still runs, so a program cannot use the connection for it.
    expect(ben.statuses).toEqual(['connecting']);
    expect(benRoom.name).toBeUndefined();
    expect(await ben.whenSynced()).toBe(true);
    expect(ben.keys()).toEqual(model);
    expect(ben.rooms[0]).toMatchObject({ id: room, name: 'Shop', generation: ana.saves[0]!.generation, revision: 1 });
    expect(benRoom.name).toBe('Shop');
    // Ben joining does not change the room, so Ana's model is unchanged and she receives no remote change.
    expect(ana.keys()).toEqual(model);
    expect(ana.remote).toEqual([]);
  });

  it('connects a client to a room whose model.nt has a damaged line, and gives it the rest of the model', async () => {
    const { server, dataDir, ana, anaRoom, room } = await sharedByAna();
    anaRoom.leave();
    await stop(server);
    await appendFile(path.join(dataDir, room, 'model.nt'), '<https://example.org/a> <https://example.org/note> "cut sh\n');
    const { url } = await serve({ dataDir });

    const ben = client();
    const synced: Array<{ adopted: boolean; damaged: boolean }> = [];
    ben.open(url, room, INTENTS.join, 'Ben', { onSynced: (told) => synced.push(told) });
    await eventually(() => expect(synced).toEqual([{ adopted: true, damaged: true }]));
    expect(ben.statuses.at(-1)).toBe('connected');
    expect(ben.keys()).toEqual(ana.keys());
  });

  it('says at the next connection that the client’s model was replaced, when the start failed after the store took the room’s model', async () => {
    const served = await sharedByAna();
    const ben = client();
    // The store already holds the room's model when it calls this listener.
    const unsubscribe = ben.store.subscribe(() => {
      unsubscribe();
      throw new Error('a listener of the store failed');
    });
    const failed = new Promise<Error>((resolve) => process.once('uncaughtException', resolve));
    ben.open(served.url, served.room, INTENTS.join, 'Ben');
    expect((await failed).message).toBe('a listener of the store failed');
    expect(ben.synced).toEqual([]);

    await stop(served.server);
    const again = await serve({ dataDir: served.dataDir, port: served.server.port });
    expect(await ben.whenSynced()).toBe(true);
    expect(ben.keys()).toEqual(served.ana.keys());

    // The client says it once. At the connection after that one, nothing is replaced.
    await stop(again.server);
    await serve({ dataDir: served.dataDir, port: served.server.port });
    await eventually(() => expect(ben.synced).toHaveLength(2));
    expect(ben.synced[1]).toBe(false);
  });

  it('applies each client’s changes to the other client’s store and reports them', async () => {
    const { url, ana, room } = await sharedByAna();
    const billing = ana.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    const ben = client();
    ben.open(url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    const told = ben.remote.length;

    ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' });
    await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    expect(ben.remote.length).toBeGreaterThan(told);
    expect(ben.remote.at(-1)?.origin).toBe('remote');

    ben.elements.deleteElement(billing);
    await eventually(() => expect(ana.keys()).toEqual(ben.keys()));
    expect(ana.keys().some((key) => key.includes(billing))).toBe(false);
    expect(ana.remote.length).toBeGreaterThan(0);
  });

  it('sends what a client changes in one run as one change, so that the other client never has a part of a gesture', async () => {
    const { url, ana, room } = await sharedByAna();
    const billing = ana.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    const ben = client();
    ben.open(url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    const told = ben.remote.length;
    let changes = 0;
    const unsubscribe = ana.store.subscribe(() => changes++);

    // A gesture as the canvas makes one: the old name removed, the new name added, and a second element.
    const { quad, namedNode, literal } = DataFactory;
    const named = (name: string) => quad(namedNode(billing), namedNode(IRI.prefLabel), literal(name, 'en')) as never;
    ana.store.removeQuads([named('Billing')]);
    ana.store.addQuads([named('Invoicing')]);
    ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' });
    unsubscribe();
    expect(changes).toBeGreaterThan(2);

    await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    expect(ben.remote).toHaveLength(told + 1);
    const names = (quads: StoreChange['added']) => quads.filter((q) => q.predicate.value === IRI.prefLabel).map((q) => q.object.value);
    expect(names(ben.remote.at(-1)!.removed)).toEqual(['Billing']);
    expect(names(ben.remote.at(-1)!.added).sort()).toEqual(['Invoicing', 'Shipping']);
  });

  it('lists the clients in the room with their name, open view and selection', async () => {
    const { url } = await serve();
    const ana = client();
    const room = newRoomId();
    const anaRoom = ana.open(url, room, INTENTS.create, 'Ana', { presence: { viewIri: 'urn:view/overview', selection: [] } });
    await eventually(() => expect(ana.saves).toHaveLength(1));
    const ben = client();
    const benRoom = ben.open(url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();

    benRoom.publish({ viewIri: undefined, selection: ['urn:element/billing'] });
    await eventually(() => expect(anaRoom.presence().find((peer) => !peer.self)?.selection).toEqual(['urn:element/billing']));
    expect(ana.presenceChanges()).toBeGreaterThan(0);
    const [self] = anaRoom.presence().filter((peer) => peer.self);
    const [other] = anaRoom.presence().filter((peer) => !peer.self);
    expect(self).toMatchObject({ user: { name: 'Ana' }, viewIri: 'urn:view/overview', selection: [] });
    expect(other).toMatchObject({ user: { name: 'Ben' }, selection: ['urn:element/billing'] });
    expect(other?.user.color).toMatch(/^#[0-9a-f]{6}$/);
    await eventually(() => expect(benRoom.presence().find((peer) => !peer.self)?.viewIri).toBe('urn:view/overview'));

    benRoom.leave();
    await eventually(() => expect(anaRoom.presence().map((peer) => peer.user.name)).toEqual(['Ana']));
  });

  it('lists a client that has published only its name with no selection, and leaves out one without a name', async () => {
    const { url, anaRoom, room } = await sharedByAna();
    const others = () => anaRoom.presence().filter((peer) => !peer.self);
    // la-gram joins like this. It publishes its view and its selection once it has the room's model.
    client().open(url, room, INTENTS.join, 'Ben');
    await eventually(() => expect(others()).toEqual([expect.objectContaining({ user: expect.objectContaining({ name: 'Ben' }), selection: [] })]));
    expect(others()[0]).not.toHaveProperty('viewIri');

    // A program that speaks the protocol by itself can publish anything.
    const token = JSON.stringify({ protocol: PROTOCOL, intent: INTENTS.join });
    const other = new HocuspocusProvider({ url, name: room, document: new Y.Doc(), token });
    try {
      const seen = () => anaRoom.presence().map((peer) => peer.user.name).sort();
      other.awareness?.setLocalStateField('user', { name: 'Script' });
      other.awareness?.setLocalStateField('selection', 'urn:element/billing');
      await eventually(() => expect(seen()).toEqual(['Ana', 'Ben', 'Script']));
      const script = others().find((peer) => peer.user.name === 'Script')!;
      expect(script.selection).toEqual([]);
      expect(script.user.color).toMatch(/^#[0-9a-f]{6}$/);

      other.awareness?.setLocalStateField('user', null);
      await eventually(() => expect(seen()).toEqual(['Ana', 'Ben']));
    } finally {
      other.destroy();
    }
  });

  it('tells the others a client’s new name at once, and keeps the client’s colour', async () => {
    const { url, ana, anaRoom, room } = await sharedByAna();
    const ben = client();
    const benRoom = ben.open(url, room, INTENTS.join, 'Guest 417');
    await ben.whenSynced();
    const benForAna = () => anaRoom.presence().find((peer) => !peer.self)?.user;
    await eventually(() => expect(benForAna()?.name).toBe('Guest 417'));
    const colour = benForAna()!.color;
    const changes = ana.presenceChanges();

    benRoom.setUserName('Ben');
    await eventually(() => expect(benForAna()).toEqual({ name: 'Ben', color: colour }));
    expect(benRoom.presence().find((peer) => peer.self)?.user).toEqual({ name: 'Ben', color: colour });
    expect(ana.presenceChanges()).toBeGreaterThan(changes);

    // After leaving, the client has nobody to tell.
    benRoom.leave();
    benRoom.setUserName('Benjamin');
    await eventually(() => expect(anaRoom.presence().map((peer) => peer.user.name)).toEqual(['Ana']));
    expect(benRoom.presence()).toEqual([]);
  });

  it('stops exchanging changes after leaving, and keeps the model in the store', async () => {
    const { url, http, ana, room } = await sharedByAna();
    const ben = client();
    const benRoom = ben.open(url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    expect(ben.keys()).toEqual(ana.keys());

    // The second call to leave() does nothing.
    benRoom.leave();
    benRoom.leave();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept by Ben' });
    const kept = ben.keys();
    ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' });
    await eventually(async () => expect(await savedTriples(http, room)).toEqual(ana.keys()));
    expect((await savedTriples(http, room)).some((key) => key.includes('Kept by Ben'))).toBe(false);
    expect(ben.keys()).toEqual(kept);
    expect(benRoom.presence()).toEqual([]);
  });
});

describe('two clients that change the same thing at the same moment', () => {
  /**
   * Starts a room in which Ana and Ben both have the element Billing and have seen each other. Each of them is behind
   * a proxy of their own, so that a test can hold back what one of them sends.
   */
  async function anaAndBen() {
    const { server } = await serve();
    const proxies = { Ana: await proxyTo(server.port), Ben: await proxyTo(server.port) };
    const ana = client();
    const ben = client();
    const billing = ana.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    const room = newRoomId();
    const anaRoom = ana.open(proxies.Ana.url, room, INTENTS.create, 'Ana');
    await eventually(() => expect(ana.saves).toHaveLength(1));
    const benRoom = ben.open(proxies.Ben.url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    for (const connection of [anaRoom, benRoom]) {
      await eventually(() => expect(connection.presence().map((peer) => peer.user.name).sort()).toEqual(['Ana', 'Ben']));
    }
    /** Waits until both clients have the same model and the server holds every change of both. */
    const settled = async (): Promise<void> => {
      await eventually(() => expect([anaRoom.changes, benRoom.changes]).not.toContain('waiting'));
      await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    };
    return { proxies, ana, ben, anaRoom, benRoom, billing, settled };
  }

  /** Each person's change is one change of the store, as one command of la-gram's canvas is. */
  const deleteIt = (c: ReturnType<typeof client>, iri: string) => c.store.batch(() => c.elements.deleteElement(iri));
  const rename = (c: ReturnType<typeof client>, iri: string, name: string) =>
    c.store.batch(() => c.elements.updateProperty(iri, IRI.prefLabel, DataFactory.literal(name, 'en') as never));

  it.each([
    ['Ben', 'own deleted concept "Invoicing", renamed', 'Ana'],
    ['Ana', 'other deleted concept "Invoicing", changed', 'Ben'],
  ] as const)(
    'are settled by the client whose change reaches the server second, here %s’s, which is told what was lost and by whom',
    async (second, collision, first) => {
      const { proxies, ana, ben, billing, settled } = await anaAndBen();
      const [settler, other] = second === 'Ben' ? [ben, ana] : [ana, ben];

      // Ana deletes the element that Ben renames. The server takes one change while the other is held back.
      proxies[second].hold();
      deleteIt(ana, billing);
      rename(ben, billing, 'Invoicing');
      await eventually(() => expect(settler.collisions).toEqual([{ collisions: [collision], by: [first] }]));
      proxies[second].release();
      await settled();

      // The deletion stands on both clients, and nothing is left of the new name.
      expect(ana.keys().filter((key) => key.includes(billing))).toEqual([]);
      expect(settler.collisions).toHaveLength(1);
      expect(other.collisions).toEqual([]);
    },
  );

  it('report nothing for changes that they make one after the other, because the server has acknowledged each', async () => {
    const { ana, ben, billing, settled } = await anaAndBen();

    rename(ben, billing, 'Invoicing');
    await settled();
    deleteIt(ana, billing);
    await settled();
    const shipping = ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' }).value;
    await settled();
    deleteIt(ben, shipping);
    await settled();

    expect(ana.keys().filter((key) => key.includes(billing) || key.includes(shipping))).toEqual([]);
    expect([ana.collisions, ben.collisions]).toEqual([[], []]);
  });

  it('are settled by one of the clients when both changes reach the server in the same instant', async () => {
    const { ana, ben, billing, settled } = await anaAndBen();

    // Both clients write before either has sent anything, so the server reads both changes in one turn of its event
    // loop. It still passes each on by itself, so one of the clients receives the other's change before its own comes back.
    deleteIt(ana, billing);
    rename(ben, billing, 'Invoicing');
    await eventually(() => expect([...ana.collisions, ...ben.collisions]).toHaveLength(1));
    await settled();

    expect(ana.keys().filter((key) => key.includes(billing))).toEqual([]);
    expect([...ana.collisions, ...ben.collisions]).toHaveLength(1);
  });

  it('are settled when a client that was without a connection has one again, and that client is told once, by name', async () => {
    const { proxies, ana, ben, anaRoom, billing, settled } = await anaAndBen();
    const shipping = ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' }).value;
    await settled();

    proxies.Ben.block();
    await eventually(() => expect(ben.statuses.at(-1)).not.toBe('connected'));
    rename(ben, billing, 'Invoicing');
    rename(ben, shipping, 'Delivery');
    ben.elements.createElement(TYPE, MODEL, { label: 'Returns' });
    deleteIt(ana, billing);
    deleteIt(ana, shipping);
    await eventually(() => expect(anaRoom.changes).not.toBe('waiting'));
    // Ana is no longer listed for Ben, who still knows her name when the connection is back.
    proxies.Ben.unblock();
    await eventually(() => expect(ben.statuses.at(-1)).toBe('connected'));
    await settled();

    expect(ben.collisions).toHaveLength(1);
    expect(ben.collisions[0]!.by).toEqual(['Ana']);
    expect([...ben.collisions[0]!.collisions].sort()).toEqual([
      'own deleted concept "Delivery", renamed',
      'own deleted concept "Invoicing", renamed',
    ]);
    expect(ana.collisions).toEqual([]);
    expect(ana.keys().filter((key) => key.includes(billing) || key.includes(shipping))).toEqual([]);
    // What Ben made without a connection and nobody else touched is in the room.
    expect(ana.keys().some((key) => key.includes('"Returns"@en'))).toBe(true);
  });
});

describe('who the clients in a room see when one of them loses its connection or leaves', () => {
  const BILLING = 'urn:element/billing';

  /**
   * Waits until `check` passes, for up to 5 seconds. A client renews its presence 15 seconds after its last change at
   * the earliest, and the others forget a client that they have heard nothing of for 30 seconds. A wait well below both
   * passes only if a client is seen, or is no longer seen, because of what it did.
   */
  const soon = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: 5_000, interval: 25 });

  /**
   * Starts a room with Ana, and with Ben, who has an element selected and is behind a proxy. Waits until they see each
   * other.
   */
  async function anaAndBen() {
    const { server, ana, anaRoom, room } = await sharedByAna();
    const proxy = await proxyTo(server.port);
    const ben = client();
    const benRoom = ben.open(proxy.url, room, INTENTS.join, 'Ben', { presence: { viewIri: undefined, selection: [BILLING] } });
    await ben.whenSynced();
    /** The others that Ana or Ben sees, each with the element that this person has selected. */
    const seenBy = (connection: RoomConnection) =>
      connection.presence().filter((peer) => !peer.self).map((peer) => [peer.user.name, ...peer.selection].join(' has '));
    await eventually(() => expect(seenBy(anaRoom)).toEqual([`Ben has ${BILLING}`]));
    await eventually(() => expect(seenBy(benRoom)).toEqual(['Ana']));
    /** Ends Ben's connection, which the server notices if `noticed` is true, and waits until Ben has another one. */
    const loseConnection = async (noticed: boolean): Promise<void> => {
      const before = ben.statuses.length;
      proxy.cut();
      if (noticed) proxy.notice();
      await eventually(() => expect(ben.statuses.slice(before)).toContain('disconnected'));
      if (noticed) await soon(() => expect(seenBy(anaRoom)).toEqual([]));
      await eventually(() => expect(ben.statuses.at(-1)).toBe('connected'));
    };
    return { proxy, ana, anaRoom, benRoom, seenBy, loseConnection };
  }

  const LOSSES = [
    ['noticed', true],
    ['did not notice', false],
  ] as const;

  it.each(LOSSES)('see each other again as soon as the connection is back, if the server %s that it was lost', async (_, noticed) => {
    const { anaRoom, benRoom, seenBy, loseConnection } = await anaAndBen();
    await loseConnection(noticed);
    await soon(() => expect(seenBy(anaRoom)).toEqual([`Ben has ${BILLING}`]));
    await soon(() => expect(seenBy(benRoom)).toEqual(['Ana']));
  });

  it('go on seeing a client that has a new connection when the server notices that the one before was lost', async () => {
    const { proxy, ana, anaRoom, seenBy, loseConnection } = await anaAndBen();
    await loseConnection(false);
    await eventually(() => expect(seenBy(anaRoom)).toEqual([`Ben has ${BILLING}`]));
    proxy.notice();
    // Once the server has answered a later message, it has handled the end of the connection too.
    ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' });
    await eventually(() => expect(anaRoom.changes).not.toBe('waiting'));
    expect(seenBy(anaRoom)).toEqual([`Ben has ${BILLING}`]);
  });

  it.each(LOSSES)('no longer see a client as soon as it leaves, if it lost its connection before and the server %s', async (_, noticed) => {
    const { anaRoom, benRoom, seenBy, loseConnection } = await anaAndBen();
    await loseConnection(noticed);
    await eventually(() => expect(seenBy(anaRoom)).toEqual([`Ben has ${BILLING}`]));
    benRoom.leave();
    await soon(() => expect(seenBy(anaRoom)).toEqual([]));
  });

  it('no longer see a client whose last selections reach the server together with its leaving', async () => {
    const { proxy, anaRoom, benRoom, seenBy } = await anaAndBen();
    proxy.hold();
    for (const element of ['urn:element/ledger', 'urn:element/archive', BILLING]) benRoom.publish({ viewIri: undefined, selection: [element] });
    benRoom.leave();
    // Ben's client writes its messages to the socket after this run.
    await new Promise((resolve) => setTimeout(resolve, 50));
    proxy.release();
    await soon(() => expect(seenBy(anaRoom)).toEqual([]));
  });
});

describe('a client’s unsaved changes', () => {
  it('are unsaved until the server reports them saved, a deletion alone included', async () => {
    const { files, saving, release } = heldSaves();
    const served = await serve({ files });
    const ana = client();
    const billing = ana.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    const anaRoom = ana.open(served.url, newRoomId(), INTENTS.create, 'Ana');
    // A room being created holds the creator's model unsaved until its first revision, also while the server saves it.
    await saving;
    expect(anaRoom.unsaved()).toBe(true);
    release();
    await eventually(() => expect(ana.saves).toHaveLength(1));
    expect(anaRoom.unsaved()).toBe(false);

    ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' });
    expect(anaRoom.unsaved()).toBe(true);
    await eventually(() => expect(anaRoom.unsaved()).toBe(false));
    expect(ana.saves).toHaveLength(2);

    ana.elements.deleteElement(billing);
    expect(anaRoom.unsaved()).toBe(true);
    await eventually(() => expect(anaRoom.unsaved()).toBe(false));
    expect(ana.saves).toHaveLength(3);
  });

  it('are none for a client that joins and changes nothing', async () => {
    const { url, room } = await sharedByAna();
    const ben = client();
    const benRoom = ben.open(url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    expect(benRoom.unsaved()).toBe(false);
  });
});

describe('how far a client’s own changes have got', () => {
  it('is waiting, then sent once the server has acknowledged them, then saved, for the room’s creator and for a later change', async () => {
    const gate = gatedSaves();
    const { url, http } = await serve({ files: gate.files });
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    const room = newRoomId();
    gate.hold();
    const anaRoom = ana.open(url, room, INTENTS.create, 'Ana');
    // The room has nothing of the model yet.
    expect(anaRoom.changes).toBe('waiting');
    await eventually(() => expect(anaRoom.changes).toBe('sent'));
    expect(ana.changes).toEqual(['sent']);
    expect(ana.saves).toEqual([]);
    gate.release();
    await eventually(() => expect(anaRoom.changes).toBe('saved'));
    expect(ana.saves).toHaveLength(1);

    gate.hold();
    ana.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    expect(anaRoom.changes).toBe('waiting');
    await eventually(() => expect(anaRoom.changes).toBe('sent'));
    expect(ana.saves).toHaveLength(1);
    gate.release();
    await eventually(() => expect(anaRoom.changes).toBe('saved'));
    expect(ana.changes).toEqual(['sent', 'saved', 'waiting', 'sent', 'saved']);
    expect(await savedTriples(http, room)).toEqual(ana.keys());
  });

  it('is not saved for a room that the client creates with an empty model until the server has saved the room', async () => {
    const gate = gatedSaves();
    const { url } = await serve({ files: gate.files });
    const ana = client();
    gate.hold();
    const anaRoom = ana.open(url, newRoomId(), INTENTS.create, 'Ana');
    await ana.whenSynced();
    // The client has no triple to send. Its mark in the room's document is a change of its own, so the room counts as
    // unsaved until the server has saved it.
    await eventually(() => expect(anaRoom.changes).toBe('sent'));
    expect(anaRoom.unsaved()).toBe(true);
    expect(ana.changes).toEqual(['sent']);
    gate.release();
    await eventually(() => expect(anaRoom.changes).toBe('saved'));
    expect(ana.changes).toEqual(['sent', 'saved']);
  });

  it('is saved for a client that joins and changes nothing, whatever the others change', async () => {
    const { url, http, ana, room } = await sharedByAna();
    const ben = client();
    const benRoom = ben.open(url, room, INTENTS.join, 'Ben');
    expect(benRoom.changes).toBe('saved');
    await ben.whenSynced();
    ana.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    await eventually(() => expect(ben.keys()).toEqual(ana.keys()));
    await eventually(async () => expect(await savedTriples(http, room)).toEqual(ana.keys()));
    expect(benRoom.changes).toBe('saved');
    expect(ben.changes).toEqual([]);
  });

  it('stays sent when the connection ends after the server has acknowledged the changes', async () => {
    const gate = gatedSaves();
    const { server, ana, room } = await sharedByAna({ files: gate.files });
    const proxy = await proxyTo(server.port);
    const ben = client();
    const benRoom = ben.open(proxy.url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();

    gate.hold();
    ben.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    expect(benRoom.changes).toBe('waiting');
    await eventually(() => expect(benRoom.changes).toBe('sent'));
    await eventually(() => expect(ana.keys()).toEqual(ben.keys()));
    expect(ben.changes).toEqual(['waiting', 'sent']);

    // The server has the change and will save it, so nothing of Ben's waits for a connection.
    proxy.block();
    await eventually(() => expect(ben.statuses.at(-1)).not.toBe('connected'));
    expect(benRoom.changes).toBe('sent');
    expect(ben.changes).toEqual(['waiting', 'sent']);

    proxy.unblock();
    gate.release();
    await eventually(() => expect(ben.statuses.at(-1)).toBe('connected'));
    await eventually(() => expect(benRoom.changes).toBe('saved'));
    expect(ben.changes.at(-1)).toBe('saved');
  });

  it('stays waiting for a change made without a connection until the server has saved the change', async () => {
    const gate = gatedSaves();
    const { server, http, ana, room } = await sharedByAna({ files: gate.files });
    const proxy = await proxyTo(server.port);
    const ben = client();
    const benRoom = ben.open(proxy.url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();

    proxy.block();
    await eventually(() => expect(ben.statuses.at(-1)).not.toBe('connected'));
    ben.elements.createElement(TYPE, MODEL, { label: 'Made without a connection' });
    expect(benRoom.changes).toBe('waiting');

    // Ana has the change once the server has received it. The server has not saved it, so Ben's client, which cannot
    // tell when the server acknowledges a change that was sent late, goes on counting it as waiting.
    gate.hold();
    proxy.unblock();
    await eventually(() => expect(ben.statuses.at(-1)).toBe('connected'));
    await eventually(() => expect(ana.keys()).toEqual(ben.keys()));
    expect(benRoom.unsaved()).toBe(true);
    expect(benRoom.changes).toBe('waiting');

    gate.release();
    await eventually(() => expect(benRoom.changes).toBe('saved'));
    expect(ben.changes).toEqual(['waiting', 'saved']);
    expect(await savedTriples(http, room)).toEqual(ben.keys());
  });

  it('is no longer reported after the client has left, and keeps its last value', async () => {
    const { url, room } = await sharedByAna();
    const ben = client();
    const benRoom = ben.open(url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    ben.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    await eventually(() => expect(benRoom.changes).toBe('saved'));
    const told = [...ben.changes];
    expect(told.at(-1)).toBe('saved');

    benRoom.leave();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept by Ben' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(benRoom.changes).toBe('saved');
    expect(ben.changes).toEqual(told);
  });
});

describe('a client that the server refuses', () => {
  it('leaves a room that does not exist, says why once, and keeps its model', async () => {
    const { url } = await serve();
    const ben = client();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept' });
    const kept = ben.keys();
    const room = newRoomId();
    ben.open(url, room, INTENTS.join, 'Ben');
    await eventually(() => expect(ben.refusals).toHaveLength(1));
    expect(ben.refusals[0]).toMatchObject({ code: REFUSALS.roomMissing });
    expect(ben.statuses).not.toContain('connected');
    expect(ben.synced).toEqual([]);
    expect(ben.keys()).toEqual(kept);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(ben.refusals).toHaveLength(1);
  });

  it('cannot create a room whose id is in use', async () => {
    const { url, room } = await sharedByAna();
    const ben = client();
    ben.open(url, room, INTENTS.create, 'Ben');
    await eventually(() => expect(ben.refusals).toEqual([expect.objectContaining({ code: REFUSALS.roomExists })]));
  });

  it('is not started for a room that is not a room id', () => {
    expect(() => client().open('ws://127.0.0.1:1', 'Review One', INTENTS.join, 'Ben')).toThrow('"Review One" is not a room id.');
  });

  it.each(['localhost:1234', 'collab.example.org', 'https://collab.example.org', 'ws://', ''])(
    'is not started for "%s", which cannot be the address of a server',
    (address) => {
      expect(isServerUrl(address)).toBe(false);
      expect(() => client().open(address, newRoomId(), INTENTS.join, 'Ben')).toThrow(
        `"${address}" is not the address of a room server. The address has to start with ws:// or wss://, as in ws://localhost:1234.`,
      );
    },
  );

  it.each(['ws://localhost:1234', 'ws://[::1]:1234', 'wss://collab.example.org', 'wss://example.org/rooms'])(
    'takes %s as the address of a server',
    (address) => expect(isServerUrl(address)).toBe(true),
  );

  it('leaves a server that does not send the room message, as one of protocol 1 does, and changes nothing', async () => {
    bare = new Server({ port: 0, address: '127.0.0.1', quiet: true, stopOnSignals: false });
    await bare.listen();
    const ben = client();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept' });
    const kept = ben.keys();
    ben.open(`ws://127.0.0.1:${bare.address.port}`, newRoomId(), INTENTS.join, 'Ben', { roomMessageTimeout: 300 });
    await eventually(() => expect(ben.refusals).toEqual([expect.objectContaining({ code: REFUSALS.protocol })]));
    expect(ben.refusals[0]!.protocols).toBeUndefined();
    expect(ben.synced).toEqual([]);
    expect(ben.keys()).toEqual(kept);
  });

  it.each([
    ['that it does not know', 'in-maintenance', REFUSALS.unknown, 'This server is being updated until 18:00.'],
    ['of a server that has no place for one more room', 'too-many-rooms', REFUSALS.tooManyRooms, 'This server takes 1,000 rooms at most.'],
  ])('passes on the words of the server that refuses it for a reason %s', async (_, sent, code, message) => {
    const { url } = await refuseWith({ code: sent, message });
    const ana = client();
    ana.open(url, newRoomId(), INTENTS.create, 'Ana');
    // The whole model is unsaved, because the room was never created.
    await eventually(() => expect(ana.refusals).toEqual([{ code, message, unsaved: true }]));
  });

  it('tells the server the number of triples of the model to share before it sends the model, and nothing of that kind to join', async () => {
    const { url, tokens } = await refuseWith({ code: REFUSALS.tooLarge, message: 'This server takes 2 triples at most.' });
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    ana.open(url, newRoomId(), INTENTS.create, 'Ana');
    await eventually(() => expect(ana.refusals).toHaveLength(1));
    expect(ana.refusals[0]).toMatchObject({ code: REFUSALS.tooLarge, message: 'This server takes 2 triples at most.' });
    expect(tokens).toEqual([{ protocol: PROTOCOL, intent: INTENTS.create, name: 'Shop', triples: ana.keys().length }]);

    const ben = client();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept' });
    ben.open(url, newRoomId(), INTENTS.join, 'Ben');
    await eventually(() => expect(ben.refusals).toHaveLength(1));
    expect(tokens[1]).toEqual({ protocol: PROTOCOL, intent: INTENTS.join });
  });

  it('says whether it holds changes that the server has not saved, also when the room is gone', async () => {
    const { server, dataDir, ana, room } = await sharedByAna();
    const ben = client();
    ben.open(`ws://127.0.0.1:${server.port}`, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    await stop(server);
    ana.elements.createElement(TYPE, MODEL, { label: 'Made while the server was stopped' });
    await rm(path.join(dataDir, room), { recursive: true });
    await serve({ dataDir, port: server.port });
    await eventually(() => expect([ana.refusals, ben.refusals].map((all) => all.length)).toEqual([1, 1]));
    expect(ana.refusals[0]).toMatchObject({ code: REFUSALS.roomMissing, unsaved: true });
    expect(ben.refusals[0]).toMatchObject({ code: REFUSALS.roomMissing });
    expect(ben.refusals[0]!.unsaved).toBeUndefined();
  });
});

describe('a client of a server that closes the connection because of a message that is too large', () => {
  /** Longer than the provider waits before it connects again. */
  const RETRY_MS = 2_000;
  const LIMIT = 10_000;
  const LONG = 'A long text.'.repeat(2_000);

  it('leaves the room that it was creating, and does not send the model again', async () => {
    const { server, http } = await serve();
    const proxy = await proxyTo(server.port);
    proxy.limit(LIMIT);
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: LONG });
    const model = ana.keys();
    const room = newRoomId();
    ana.open(proxy.url, room, INTENTS.create, 'Ana');
    const refusal = { code: REFUSALS.tooLarge, message: 'The model is larger than the server takes.', unsaved: true };
    await eventually(() => expect(ana.refusals).toEqual([refusal]));
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    expect(proxy.connections()).toBe(1);
    expect(ana.refusals).toEqual([refusal]);
    expect(ana.keys()).toEqual(model);
    expect((await fetch(`${http}/rooms/${room}.nt`)).status).toBe(404);
  });

  it('leaves its room after a change, does not send the change again, and keeps it in the store', async () => {
    const { server, http, ana, room } = await sharedByAna();
    const before = await savedTriples(http, room);
    const proxy = await proxyTo(server.port);
    const ben = client();
    ben.open(proxy.url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    proxy.limit(LIMIT);
    ben.elements.createElement(TYPE, MODEL, { label: LONG });
    const kept = ben.keys();
    const refusal = { code: REFUSALS.tooLarge, message: 'The change is larger than the server takes.', unsaved: true };
    await eventually(() => expect(ben.refusals).toEqual([refusal]));
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    expect(proxy.connections()).toBe(1);
    expect(ben.refusals).toEqual([refusal]);
    expect(ben.keys()).toEqual(kept);
    expect(ben.keys().some((key) => key.includes(LONG))).toBe(true);
    // The room and the others in it go on as before.
    expect(ana.keys()).toEqual(before);
    expect(ana.refusals).toEqual([]);
  });
});

describe('a client of a server that cannot save the room', () => {
  it('passes on since when and why, with the server’s words if it has any', async () => {
    const since = '2026-12-31T12:00:00.000Z';
    const inWords = { since, code: REFUSALS.tooLarge, message: 'The room has 20,480 triples, and this server takes 20,000 at most.' };
    bare = new Server({
      port: 0,
      address: '127.0.0.1',
      quiet: true,
      stopOnSignals: false,
      async connected({ connection, documentName }) {
        const send = (message: object) => connection.sendStateless(JSON.stringify(message));
        send({ type: MESSAGES.room, id: documentName, name: 'Shop', revision: 1, stateVector: {}, saveFailed: inWords });
        send({ type: MESSAGES.saveFailed, ...inWords });
        send({ type: MESSAGES.saveFailed, since, code: 'ENOSPC' });
      },
    });
    await bare.listen();
    const ben = client();
    ben.open(`ws://127.0.0.1:${bare.address.port}`, newRoomId(), INTENTS.join, 'Ben');
    await eventually(() => expect(ben.failures).toEqual([inWords, { since, code: 'ENOSPC' }]));
    expect(ben.rooms.map((room) => room.saveFailed)).toEqual([inWords]);
  });
});

describe('a client whose browser does not let the page connect to the server (key design decision 168)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** What Chrome says on an `https:` page about a server on another computer whose address starts with `ws://`. */
  const INSECURE = "Failed to construct 'WebSocket': An insecure WebSocket connection may not be initiated from a page loaded over HTTPS.";
  const NOT_IN_POLICY =
    "The site's Content-Security-Policy does not allow it. Whoever runs the site can add the server to connect-src.";

  /** Gives the client a browser's page, on which no socket ever opens. */
  function page() {
    const target = new EventTarget();
    const listeners = new Set<EventListener>();
    vi.stubGlobal('addEventListener', (type: string, listener: EventListener) => {
      listeners.add(listener);
      target.addEventListener(type, listener);
    });
    vi.stubGlobal('removeEventListener', (type: string, listener: EventListener) => {
      listeners.delete(listener);
      target.removeEventListener(type, listener);
    });
    vi.stubGlobal(
      'WebSocket',
      class extends EventTarget {
        close(): void {}
      },
    );
    return {
      /** The functions that listen to the page. */
      listeners,
      /** Tells the page that its policy has stopped a connection to `blockedURI`. `more` changes the event's fields. */
      stop: (blockedURI: string, more: Record<string, string> = {}) =>
        target.dispatchEvent(
          Object.assign(new Event('securitypolicyviolation'), { disposition: 'enforce', effectiveDirective: 'connect-src', blockedURI, ...more }),
        ),
    };
  }

  it('leaves the room when the browser throws an error, says why once, and does not try again', async () => {
    const tries: string[] = [];
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor(address: string) {
          tries.push(address);
          throw new DOMException(INSECURE, 'SecurityError');
        }
      },
    );
    const ben = client();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept' });
    const kept = ben.keys();
    ben.open('ws://collab.example.org', newRoomId(), INTENTS.join, 'Ben');
    // The first tries are over by now. The client reports the refusal once the program has the connection.
    const first = tries.length;
    expect(first).toBeGreaterThan(0);
    expect(ben.refusals).toEqual([]);
    const refusal = { code: 'server-blocked', message: `The browser does not let this page connect to ws://collab.example.org. ${INSECURE}` };
    await eventually(() => expect(ben.refusals).toEqual([refusal]));
    // The provider would try again after a second.
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(tries).toHaveLength(first);
    expect(ben.refusals).toHaveLength(1);
    expect(ben.keys()).toEqual(kept);
  });

  it.each(['ws://localhost:1234/', 'http://localhost:1234/', 'ws'])(
    'leaves the room when the policy of the page stops the connection, which the browser reports as one to "%s"',
    async (blockedURI) => {
      const { stop } = page();
      const ben = client();
      ben.open('ws://localhost:1234', newRoomId(), INTENTS.join, 'Ben');
      stop(blockedURI);
      const refusal = { code: 'server-blocked', message: `The browser does not let this page connect to ws://localhost:1234. ${NOT_IN_POLICY}` };
      await eventually(() => expect(ben.refusals).toEqual([refusal]));
    },
  );

  it('goes on trying when the policy stops something else, or only reports what it would stop', async () => {
    const { stop } = page();
    const ben = client();
    ben.open('wss://collab.example.org/rooms', newRoomId(), INTENTS.join, 'Ben');
    stop('https://meta.linked.archi/core');
    stop('wss://collab.example.org/other');
    stop('wss://collab.example.org/rooms', { effectiveDirective: 'img-src' });
    stop('wss://collab.example.org/rooms', { disposition: 'report' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ben.refusals).toEqual([]);
    // The same event for the server itself, from a policy that is in force.
    stop('wss://collab.example.org/rooms');
    await eventually(() => expect(ben.refusals).toHaveLength(1));
  });

  it('listens to the page only until it leaves, and not at all when it cannot join', () => {
    const { listeners } = page();
    const ben = client();
    expect(() => ben.open('ws://localhost:1234', 'web shop', INTENTS.join, 'Ben')).toThrow('"web shop" is not a room id.');
    expect(listeners.size).toBe(0);
    const connection = ben.open('ws://localhost:1234', newRoomId(), INTENTS.join, 'Ben');
    expect(listeners.size).toBe(1);
    connection.leave();
    expect(listeners.size).toBe(0);
  });

  it('stays in a room that it has been in, and comes back, whatever the browser refuses meanwhile', async () => {
    const Real = WebSocket;
    let refused = 0;
    let refuses = false;
    vi.stubGlobal(
      'WebSocket',
      class extends Real {
        constructor(address: string) {
          if (refuses) {
            refused++;
            throw new DOMException(INSECURE, 'SecurityError');
          }
          super(address);
        }
      },
    );
    const { server } = await serve();
    const proxy = await proxyTo(server.port);
    const ben = client();
    ben.open(proxy.url, newRoomId(), INTENTS.create, 'Ben');
    await eventually(() => expect(ben.saves).toHaveLength(1));

    refuses = true;
    proxy.cut();
    await eventually(() => expect(refused).toBeGreaterThan(0));
    ben.elements.createElement(TYPE, MODEL, { label: 'Made without a connection' });
    refuses = false;
    await eventually(() => expect(ben.saves.length).toBeGreaterThan(1));
    expect(ben.refusals).toEqual([]);
  });
});

describe('a client that loses its connection while it creates a room', () => {
  it('joins the room that it created when the server saved the room meanwhile', async () => {
    const held = heldSaves();
    const { server, dataDir, url } = await serve({ files: held.files });
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    const room = newRoomId();
    const anaRoom = ana.open(url, room, INTENTS.create, 'Ana');
    await held.saving;

    // The server stops: it ends the connections, then finishes the save, which it cannot report to Ana any more.
    const stopping = stop(server);
    await eventually(() => expect(ana.statuses.at(-1)).not.toBe('connected'));
    held.release();
    await stopping;
    expect(ana.saves).toEqual([]);

    const { http } = await serve({ dataDir, port: server.port });
    await eventually(() => expect(ana.rooms.at(-1)).toMatchObject({ id: room, revision: 1 }));
    expect(ana.refusals).toEqual([]);
    expect(ana.statuses.at(-1)).toBe('connected');
    ana.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    await eventually(() => expect(ana.saves.at(-1)?.revision).toBeGreaterThan(1));
    expect(anaRoom.unsaved()).toBe(false);
    expect(await savedTriples(http, room)).toEqual(ana.keys());
  });

  it('goes on when the server has neither saved the room nor noticed that the connection ended', async () => {
    const held = heldSaves();
    const { server, http } = await serve({ files: held.files });
    const proxy = await proxyTo(server.port);
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    const room = newRoomId();
    ana.open(proxy.url, room, INTENTS.create, 'Ana');
    await held.saving;

    proxy.cut();
    // To the server the room is in use, so it cannot be created, and not saved, so it cannot be joined.
    await eventually(() => expect(proxy.heard()).toContain(REFUSALS.roomExists));
    await eventually(() => expect(proxy.heard()).toContain(REFUSALS.roomMissing));
    ana.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    held.release();
    await eventually(() => expect(ana.rooms.at(-1)?.revision).toBeGreaterThan(0));
    await eventually(async () => expect(await savedTriples(http, room)).toEqual(ana.keys()));
    expect(ana.refusals).toEqual([]);
    expect(ana.statuses.at(-1)).toBe('connected');
  });
});

describe('a client that loses its connection before the server has saved the room that it creates', () => {
  it('counts its model as waiting again until the server has saved the room', async () => {
    const held = heldSaves();
    const { server, http } = await serve({ files: held.files });
    const proxy = await proxyTo(server.port);
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    const room = newRoomId();
    const anaRoom = ana.open(proxy.url, room, INTENTS.create, 'Ana');
    await held.saving;
    await eventually(() => expect(anaRoom.changes).toBe('sent'));

    // A server that notices the end of the connection forgets the room, so the client cannot count on the model
    // that it sent.
    proxy.cut();
    await eventually(() => expect(ana.statuses.at(-1)).not.toBe('connected'));
    expect(anaRoom.changes).toBe('waiting');

    held.release();
    await eventually(() => expect(anaRoom.changes).toBe('saved'));
    expect(ana.changes).toEqual(['sent', 'waiting', 'saved']);
    expect(ana.refusals).toEqual([]);
    expect(await savedTriples(http, room)).toEqual(ana.keys());
  });
});

describe('a client of a room that was given a new generation while the client was away', () => {
  /** Stops the server, removes the room's Yjs state so that it starts a new generation, and starts it again. */
  async function newGeneration(served: Awaited<ReturnType<typeof serve>>, room: string) {
    await stop(served.server);
    await rm(path.join(served.dataDir, room, 'state.yjs'));
    return serve({ dataDir: served.dataDir, port: served.server.port });
  }

  it('joins again with a new document when the server saved all its changes, and takes the room’s model', async () => {
    const served = await sharedByAna();
    const { ana, anaRoom, room } = served;
    const first = ana.saves[0]!.generation;
    await newGeneration(served, room);

    await eventually(() => expect(ana.rooms.at(-1)?.generation).toBeDefined());
    await eventually(() => expect(ana.rooms.at(-1)?.generation).not.toBe(first));
    await eventually(() => expect(ana.statuses.at(-1)).toBe('connected'));
    expect(ana.refusals).toEqual([]);
    expect(anaRoom.unsaved()).toBe(false);
    // The new generation was started from model.nt, which held Ana's model, so her store did not change.
    expect(ana.synced.at(-1)).toBe(false);

    ana.elements.createElement(TYPE, MODEL, { label: 'After the new generation' });
    await eventually(async () => expect(await savedTriples(served.http, room)).toEqual(ana.keys()));
  });

  it('is seen under the name that it changed to, after it joins again with a new document', async () => {
    const served = await sharedByAna();
    const { ana, anaRoom, room } = served;
    const first = ana.saves[0]!.generation;
    anaRoom.setUserName('Ana Lima');
    const again = await newGeneration(served, room);

    await eventually(() => expect(ana.rooms.at(-1)?.generation).toBeDefined());
    await eventually(() => expect(ana.rooms.at(-1)?.generation).not.toBe(first));
    await eventually(() => expect(ana.statuses.at(-1)).toBe('connected'));
    const ben = client();
    const benRoom = ben.open(again.url, room, INTENTS.join, 'Ben');
    await ben.whenSynced();
    await eventually(() => expect(benRoom.presence().find((peer) => !peer.self)?.user.name).toBe('Ana Lima'));
  });

  it('leaves the room and keeps its changes in the store when the server did not save them', async () => {
    const served = await sharedByAna();
    const { ana, anaRoom, room } = served;
    await stop(served.server);
    // The change is made while the server is stopped, so it is never saved.
    ana.elements.createElement(TYPE, MODEL, { label: 'Made while the server was stopped' });
    const kept = ana.keys();
    await rm(path.join(served.dataDir, room, 'state.yjs'));
    const again = await serve({ dataDir: served.dataDir, port: served.server.port });

    await eventually(() => expect(ana.refusals).toEqual([expect.objectContaining({ code: REFUSALS.generation, unsaved: true })]));
    expect(anaRoom.unsaved()).toBe(true);
    expect(ana.keys()).toEqual(kept);
    expect((await savedTriples(again.http, room)).some((key) => key.includes('Made while the server was stopped'))).toBe(false);
  });
});
