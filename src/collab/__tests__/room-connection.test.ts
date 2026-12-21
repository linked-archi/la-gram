/**
 * Joins a room from Node with the room client alone (key design decision 117). Each client has a kernel store and
 * no window: no canvas, no toolbar and no DOM. The collaboration server is a Hocuspocus server that runs in the
 * test's own process and keeps its rooms in memory.
 *
 * The behaviour that la-gram's window adds is tested in `tests/browser/workbench.spec.ts`, under
 * "collaboration: two pages, one room".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Server } from '@hocuspocus/server';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey, type StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { TRIPLES_MAP } from '../rdf-yjs-binding.js';
import { joinRoom, type RoomConnection, type RoomConnectionOptions, type RoomStatus } from '../room-connection.js';

const MODEL = 'urn:la-gram:model/test';
const TYPE = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';

let server: Server | undefined;
const joined: RoomConnection[] = [];

/** Waits until `check` passes, for up to 10 seconds. A change that crosses the socket arrives a little later. */
const eventually = <T>(check: () => T): Promise<T> => vi.waitFor(check, { timeout: 10_000, interval: 20 });

afterEach(async () => {
  while (joined.length) joined.pop()?.leave();
  await server?.destroy();
  server = undefined;
});

/** Starts a collaboration server on a free port and returns its WebSocket address. */
async function serve(): Promise<string> {
  server = new Server({ port: 0, address: '127.0.0.1', quiet: true, stopOnSignals: false });
  await server.listen();
  return `ws://127.0.0.1:${server.address.port}`;
}

/** Returns the triples that the server holds for a room, sorted. Returns an empty list if the room is not loaded. */
function onServer(room: string): string[] {
  const document = server?.hocuspocus.documents.get(room);
  return document ? [...document.getMap(TRIPLES_MAP).keys()].sort() : [];
}

/** Creates a client without a window: a store, an element manager and a record of what the room reported to it. */
function client() {
  const store = new ObservableRdfStore(new OxigraphRdfStore());
  const statuses: RoomStatus[] = [];
  const remote: StoreChange[] = [];
  let synced: (adopted: boolean) => void = () => undefined;
  let presenceChanges = 0;
  const whenSynced = new Promise<boolean>((resolve) => (synced = resolve));
  return {
    store,
    elements: new OxigraphElementManager(store),
    keys: () => modelQuads(store).map(quadKey).sort(),
    statuses,
    remote,
    whenSynced,
    presenceChanges: () => presenceChanges,
    join(serverUrl: string, room: string, userName: string, more: Partial<RoomConnectionOptions> = {}): RoomConnection {
      const connection = joinRoom(store, {
        serverUrl,
        room,
        userName,
        onStatus: (status) => statuses.push(status),
        onSynced: ({ adopted }) => synced(adopted),
        onRemoteChange: (change) => remote.push(change),
        onPresence: () => presenceChanges++,
        ...more,
      });
      joined.push(connection);
      return connection;
    },
  };
}

describe('a room joined without la-gram’s window', () => {
  it('sends the first client’s model to an empty room, and gives the room’s model to the next client', async () => {
    const url = await serve();
    const ana = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Order Service' });
    const model = ana.keys();
    expect(model.length).toBeGreaterThan(0);

    ana.join(url, 'shop', 'Ana');
    expect(await ana.whenSynced).toBe(false);
    expect(ana.statuses).toContain('connected');
    await eventually(() => expect(onServer('shop')).toEqual(model));

    const ben = client();
    ben.elements.createElement(TYPE, MODEL, { label: 'Replaced by the model of the room' });
    ben.join(url, 'shop', 'Ben');
    expect(await ben.whenSynced).toBe(true);
    expect(ben.keys()).toEqual(model);
    // Ben joining does not change the room, so Ana's model is unchanged and she receives no remote change.
    expect(ana.keys()).toEqual(model);
    expect(ana.remote).toEqual([]);
  });

  it('applies each client’s changes to the other client’s store and reports them', async () => {
    const url = await serve();
    const ana = client();
    const ben = client();
    const billing = ana.elements.createElement(TYPE, MODEL, { label: 'Billing' }).value;
    ana.join(url, 'shop', 'Ana');
    await ana.whenSynced;
    await eventually(() => expect(onServer('shop')).toEqual(ana.keys()));
    ben.join(url, 'shop', 'Ben');
    await ben.whenSynced;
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

  it('lists the clients in the room with their name, open view and selection', async () => {
    const url = await serve();
    const ana = client();
    const ben = client();
    const anaRoom = ana.join(url, 'shop', 'Ana', { presence: { viewIri: 'urn:view/overview', selection: [] } });
    await ana.whenSynced;
    const benRoom = ben.join(url, 'shop', 'Ben');
    await ben.whenSynced;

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

  it('stops exchanging changes after leaving, and keeps the model in the store', async () => {
    const url = await serve();
    const ana = client();
    const ben = client();
    ana.elements.createElement(TYPE, MODEL, { label: 'Billing' });
    ana.join(url, 'shop', 'Ana');
    await ana.whenSynced;
    await eventually(() => expect(onServer('shop')).toEqual(ana.keys()));
    const benRoom = ben.join(url, 'shop', 'Ben');
    await ben.whenSynced;
    expect(ben.keys()).toEqual(ana.keys());

    // The second call to leave() does nothing.
    benRoom.leave();
    benRoom.leave();
    ben.elements.createElement(TYPE, MODEL, { label: 'Kept by Ben' });
    const kept = ben.keys();
    ana.elements.createElement(TYPE, MODEL, { label: 'Shipping' });
    await eventually(() => expect(onServer('shop')).toEqual(ana.keys()));
    expect(onServer('shop').some((key) => key.includes('Kept by Ben'))).toBe(false);
    expect(ben.keys()).toEqual(kept);
    expect(benRoom.presence()).toEqual([]);
  });
});
