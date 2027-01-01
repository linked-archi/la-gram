/**
 * Room servers on free ports, and clients for them, for the tests of the server.
 *
 * The clients are bare Hocuspocus providers, which send the protocol's token and messages by hand, so that each test
 * shows what goes over the wire. A test file calls `endAll` after each test.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { INTENTS, MARKS_MAP, MESSAGES, PROTOCOL, TRIPLES_MAP, type Refusal, type StateVector } from '../../protocol.js';
import { nodeFiles, type RoomFiles } from '../files.js';
import { startRoomServer, type RoomServer, type RoomServerOptions } from '../server.js';
import { RoomStorage } from '../storage.js';

/** Returns a triple of its own for each name. */
export const triple = (name: string) => `<urn:${name.toLowerCase()}> <urn:p> "${name}"`;
export const A = triple('A');
export const B = triple('B');

/** Waits until `check` passes, for up to 15 seconds. A message that crosses the socket arrives a little later. */
export const eventually = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: 15_000, interval: 25 });

let count = 0;
/** Returns a new room id for a test. */
export const newId = () => `test-room-${String(++count).padStart(6, '0')}`;

/** A Hocuspocus client that speaks the protocol by hand. */
export interface BareClient {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  /** The protocol's messages that the client received, in order. */
  messages: Array<{ type: string } & Record<string, unknown>>;
  /** The refusals that the client received, in order. */
  refusals: Refusal[];
  /** Resolves when the client has synced, which happens only once the server has accepted it. */
  synced: Promise<void>;
}

/** Node's file operations, which fail each write with ENOSPC while `full` is set, as on a full disk. */
export function fillableFiles(): { files: RoomFiles; disk: { full: boolean } } {
  const disk = { full: false };
  const check = (file: string) => {
    if (disk.full) throw Object.assign(new Error(`ENOSPC: no space left on device, write '${file}'`), { code: 'ENOSPC' });
  };
  const files: RoomFiles = {
    ...nodeFiles,
    async write(file, content) {
      check(file);
      return nodeFiles.write(file, content);
    },
  };
  return { files, disk };
}

/** An operation that `waitingFiles` can make wait. */
type Waiting = 'read' | 'write' | 'removeDir';

/**
 * Returns Node's file operations, of which one waits: `operation` on a path that contains `part`. `reached` resolves
 * when the server is at such an operation, and `release` lets it go on. A test can then do something in the middle of a
 * step of the server, however fast the disk is.
 */
export function waitingFiles(operation: Waiting, part: string): { files: RoomFiles; reached: Promise<void>; release: () => void } {
  let reach: () => void = () => undefined;
  let release: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => (reach = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  releases.push(release);
  const wait = async (at: Waiting, file: string) => {
    if (at !== operation || !file.includes(part)) return;
    reach();
    await released;
  };
  const files: RoomFiles = {
    ...nodeFiles,
    async read(file) {
      await wait('read', file);
      return nodeFiles.read(file);
    },
    async write(file, content) {
      await wait('write', file);
      return nodeFiles.write(file, content);
    },
    async removeDir(dir) {
      await wait('removeDir', dir);
      return nodeFiles.removeDir(dir);
    },
  };
  return { files, reached, release };
}

/**
 * Returns Node's file operations for a server that cannot delete the room `id`: deleting the room's `room.json` fails
 * with EACCES while `disk.locked` is set, as in a folder that the server may not change. Before it fails, the server
 * waits there until `release` is called, and `reached` resolves when the server is there for the first time. A test can
 * then do something while the server is deleting the room.
 */
export function lockedFiles(id: string): { files: RoomFiles; disk: { locked: boolean }; reached: Promise<void>; release: () => void } {
  const disk = { locked: true };
  let reach: () => void = () => undefined;
  let release: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => (reach = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  releases.push(release);
  const files: RoomFiles = {
    ...nodeFiles,
    async remove(file) {
      if (!disk.locked || !file.endsWith(path.join(id, 'room.json'))) return nodeFiles.remove(file);
      reach();
      await released;
      throw Object.assign(new Error(`EACCES: permission denied, unlink '${file}'`), { code: 'EACCES' });
    },
  };
  return { files, disk, reached, release };
}

const clients: BareClient[] = [];
const releases: Array<() => void> = [];

/**
 * Has `endAll` call `release` before it stops the servers. A test that makes a server wait registers here what lets
 * the server go on, so that the server can stop when the test has failed half way.
 */
export const releaseAtEnd = (release: () => void): void => {
  releases.push(release);
};
export const servers: RoomServer[] = [];
export const folders: string[] = [];
export const disks: Array<{ full: boolean }> = [];

/** Ends the clients, stops the servers and removes their folders. */
export async function endAll(): Promise<void> {
  while (clients.length) clients.pop()?.provider.destroy();
  // A server keeps a room whose save fails until it is saved, and stops only then. It also ends a deletion first.
  for (const disk of disks.splice(0)) disk.full = false;
  for (const release of releases.splice(0)) release();
  for (const server of servers.splice(0)) await server.stop();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
}

/** Starts a server on a free port with a new data folder, unless `more` gives others. */
export async function serve(more: Partial<RoomServerOptions> = {}) {
  const dataDir = more.dataDir ?? (await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-')));
  if (!more.dataDir) folders.push(dataDir);
  const logs: string[] = [];
  const server = await startRoomServer({
    port: 0,
    stopOnSignals: false,
    log: (message) => logs.push(message),
    ...more,
    dataDir,
  });
  servers.push(server);
  return { server, dataDir, logs, url: `ws://127.0.0.1:${server.port}`, http: `http://127.0.0.1:${server.port}` };
}

/** Connects a bare client to a room with a token, which is sent as JSON unless it is `null`. */
export function connect(url: string, room: string, token: object | null): BareClient {
  const doc = new Y.Doc();
  let synced: () => void = () => undefined;
  const client: BareClient = {
    doc,
    messages: [],
    refusals: [],
    synced: new Promise<void>((resolve) => (synced = resolve)),
    provider: undefined as unknown as HocuspocusProvider,
  };
  client.provider = new HocuspocusProvider({
    url,
    name: room,
    document: doc,
    token: token === null ? null : JSON.stringify(token),
    onSynced: () => synced(),
    onStateless: ({ payload }) => client.messages.push(JSON.parse(payload)),
    onAuthenticationFailed: ({ reason }) => client.refusals.push(JSON.parse(reason)),
  });
  clients.push(client);
  return client;
}

/** Connects a client that creates a room. `triples` is what its token says about the size of its model. */
export const create = (url: string, room: string, name = 'Review One', triples?: unknown) =>
  connect(url, room, { protocol: PROTOCOL, intent: INTENTS.create, name, triples });
export const join = (url: string, room: string, generation?: string) =>
  connect(url, room, { protocol: PROTOCOL, intent: INTENTS.join, ...(generation ? { generation } : {}) });

/** Waits for the client's first refusal. */
export const refusalOf = (client: BareClient) => eventually(() => client.refusals[0] ?? Promise.reject(new Error('not refused yet')));

/** Waits for a message of a type, the `n`th of that type, counted from 1. */
export const messageOf = (client: BareClient, type: string, n = 1) =>
  eventually(() => client.messages.filter((m) => m.type === type)[n - 1] ?? Promise.reject(new Error(`no ${type} message yet`)));

/** Returns the triples of a client's document, sorted. */
export const triplesOf = (client: BareClient) => [...client.doc.getMap(TRIPLES_MAP).keys()].sort();

export const vectorOf = (doc: Y.Doc): StateVector =>
  Object.fromEntries([...Y.decodeStateVector(Y.encodeStateVector(doc))].map(([client, clock]) => [String(client), clock]));

/** Changes the document as the binding does: the triples, and the client's mark in the same transaction. */
export function change(doc: Y.Doc, add: string[], remove: string[] = []): void {
  doc.transact(() => {
    for (const key of remove) doc.getMap(TRIPLES_MAP).delete(key);
    for (const key of add) doc.getMap(TRIPLES_MAP).set(key, true);
    doc.getMap(MARKS_MAP).set(String(doc.clientID), true);
  });
}

/** Creates a room of A in a data folder that no server uses, last saved at this time. */
export async function saveRoom(dataDir: string, id: string, time: number, name = 'Review One'): Promise<void> {
  const doc = new Y.Doc();
  change(doc, [A]);
  const trigOf = async () => '# TriG\n';
  await new RoomStorage({ dataDir, trigOf, log: () => undefined, now: () => new Date(time) }).create(id, name, doc);
}

/** Puts the triples into a client's room, and says that the room's model is there, as the binding's `create` does. */
export function putModel(client: BareClient, triples: string[]): void {
  change(client.doc, triples);
  client.provider.sendStateless(JSON.stringify({ type: MESSAGES.created, stateVector: vectorOf(client.doc) }));
}

/** Creates a room with the triples given, and waits for its first revision. */
export async function created(url: string, room: string, triples: string[] = [A]) {
  const client = create(url, room);
  await client.synced;
  await messageOf(client, MESSAGES.room);
  putModel(client, triples);
  const saved = await messageOf(client, MESSAGES.saved);
  return { client, saved, generation: saved.generation as string };
}
