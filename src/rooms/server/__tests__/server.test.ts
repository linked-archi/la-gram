/**
 * The room server: its handshake, creating and joining, the acknowledgement of saves, a failed save, and HTTP (key
 * design decisions 135 to 141 and 147).
 *
 * The clients here are bare Hocuspocus providers, which send the protocol's token and messages by hand, so that each
 * test shows what goes over the wire. `../../client/__tests__/room-connection.test.ts` tests the room client against
 * the same server.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { MessageType, type onMessageParameters } from '@hocuspocus/provider';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { GENERATION_ID, INTENTS, MESSAGES, PROTOCOL, REFUSALS, TRIPLES_MAP, covers, type StateVector } from '../../protocol.js';
import { joinRoom, type RoomConnection } from '../../client/room-connection.js';
import { DataFolderLockedError, LOCK_FILE } from '../data-lock.js';
import { nodeFiles, type RoomFiles } from '../files.js';
import { endPrograms, runProgram, startServer } from './program.js';
import {
  A,
  B,
  change,
  connect,
  create,
  created,
  disks,
  endAll,
  eventually,
  fillableFiles,
  folders,
  join,
  messageOf,
  newId,
  refusalOf,
  serve,
  servers,
  vectorOf,
  type BareClient,
} from './server-fixture.js';

const MODEL = 'urn:la-gram:model/test';
const TYPE = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';
const connections: RoomConnection[] = [];
/** The program that uses a port which a test starts the room server on. */
let otherProgram: Server | undefined;

afterEach(async () => {
  while (connections.length) connections.pop()?.leave();
  endPrograms();
  otherProgram?.close();
  otherProgram = undefined;
  await endAll();
});

describe('the room server refuses a client before it loads the room', () => {
  it('refuses a client that sends no token, as one of protocol 1 does, and names the protocols it speaks', async () => {
    const { url } = await serve();
    const refusal = await refusalOf(connect(url, newId(), null));
    expect(refusal).toMatchObject({ code: REFUSALS.protocol, protocols: [PROTOCOL] });
  });

  it.each([
    ['another protocol', { protocol: PROTOCOL + 1, intent: INTENTS.join }],
    ['an intent that it does not know', { protocol: PROTOCOL, intent: 'replace' }],
    ['a generation that is not a generation id', { protocol: PROTOCOL, intent: INTENTS.join, generation: 'Not-A-Generation' }],
  ])('refuses a token with %s as "protocol"', async (_, token) => {
    const { url } = await serve();
    expect(await refusalOf(connect(url, newId(), token))).toMatchObject({ code: REFUSALS.protocol, protocols: [PROTOCOL] });
  });

  it('refuses a room that is not a room id as "invalid-room", and creates no folder', async () => {
    const { url, dataDir } = await serve();
    expect(await refusalOf(create(url, 'Review One'))).toMatchObject({ code: REFUSALS.invalidRoom });
    expect(await refusalOf(join(url, 'review_one-is-not-an-id'))).toMatchObject({ code: REFUSALS.invalidRoom });
    await expect(stat(path.join(dataDir, 'Review One'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuses a room name longer than 200 characters as "invalid-room"', async () => {
    const { url } = await serve();
    expect(await refusalOf(create(url, newId(), 'x'.repeat(201)))).toMatchObject({ code: REFUSALS.invalidRoom });
  });

  it('refuses a join of a room that has not been created as "room-missing"', async () => {
    const { url } = await serve();
    expect(await refusalOf(join(url, newId()))).toMatchObject({ code: REFUSALS.roomMissing });
  });

  it('refuses a create of a room that exists as "room-exists"', async () => {
    const { url } = await serve();
    const room = newId();
    await created(url, room);
    expect(await refusalOf(create(url, room))).toMatchObject({ code: REFUSALS.roomExists });
  });

  it('refuses a join of another generation as "generation", and names the room’s generation', async () => {
    const { url } = await serve();
    const room = newId();
    const { generation } = await created(url, room);
    const refusal = await refusalOf(join(url, room, 'aaaaaaaaaaaaaaaa'));
    expect(refusal).toMatchObject({ code: REFUSALS.generation, generation });
  });

  it('refuses a join of a room whose files cannot be read as "room-unavailable", and says why without a path', async () => {
    const { url, dataDir } = await serve();
    const room = newId();
    await mkdir(path.join(dataDir, room));
    await writeFile(path.join(dataDir, room, 'room.json'), 'not JSON');
    const refusal = await refusalOf(join(url, room));
    expect(refusal).toMatchObject({ code: REFUSALS.roomUnavailable });
    expect(refusal.message).not.toContain(dataDir);
  });
});

describe('the room server creates and joins rooms', () => {
  it('accepts one of two creates of one id at once, and refuses the other as "room-exists"', async () => {
    const { url } = await serve();
    const room = newId();
    const [first, second] = [create(url, room), create(url, room)];
    await eventually(() => expect(first.refusals.length + second.refusals.length).toBe(1));
    const accepted = first.refusals.length ? second : first;
    const refused = first.refusals.length ? first : second;
    await accepted.synced;
    expect(refused.refusals[0]).toMatchObject({ code: REFUSALS.roomExists });
  });

  it('tells an accepted client the room’s id and name, and that nothing is saved while the room is being created', async () => {
    const { url } = await serve();
    const room = newId();
    const client = create(url, room, 'Review One');
    expect(await messageOf(client, MESSAGES.room)).toEqual({
      type: MESSAGES.room,
      id: room,
      name: 'Review One',
      revision: 0,
      stateVector: {},
      // The server deletes a room for a client that is in it (key design decision 191).
      deletable: true,
    });
  });

  it('refuses a join of a room that is being created, and accepts it once the first revision is saved', async () => {
    const { url } = await serve();
    const room = newId();
    const creator = create(url, room);
    await creator.synced;
    expect(await refusalOf(join(url, room))).toMatchObject({ code: REFUSALS.roomMissing });

    change(creator.doc, [A]);
    creator.provider.sendStateless(JSON.stringify({ type: MESSAGES.created, stateVector: vectorOf(creator.doc) }));
    const saved = await messageOf(creator, MESSAGES.saved);
    const joiner = join(url, room, saved.generation as string);
    await joiner.synced;
    expect([...joiner.doc.getMap(TRIPLES_MAP).keys()]).toEqual([A]);
    expect(await messageOf(joiner, MESSAGES.room)).toMatchObject({ id: room, name: 'Review One', generation: saved.generation, revision: 1 });
  });

  it('writes nothing for a room whose creator leaves before saying "created", and lets the id be created again', async () => {
    const { url, dataDir, http } = await serve();
    const room = newId();
    const creator = create(url, room);
    await creator.synced;
    change(creator.doc, [A]);
    // Wait longer than the server waits for edits to settle before it saves.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    creator.provider.destroy();

    // The creator left before this request was sent, so the server has handled that by the time it answers.
    expect((await (await fetch(`${http}/rooms`)).json()).rooms).toEqual([]);
    await expect(stat(path.join(dataDir, room))).rejects.toMatchObject({ code: 'ENOENT' });
    const again = await created(url, room, [B]);
    expect(again.saved).toMatchObject({ revision: 1 });
  });

  it('ignores "created" from a client that joins a room that has been created', async () => {
    const { url } = await serve();
    const room = newId();
    const { client, generation } = await created(url, room);
    const other = join(url, room, generation);
    await other.synced;
    other.provider.sendStateless(JSON.stringify({ type: MESSAGES.created, stateVector: vectorOf(other.doc) }));
    change(client.doc, [B]);
    expect(await messageOf(client, MESSAGES.saved, 2)).toMatchObject({ revision: 2 });
  });
});

describe('the room server acknowledges saves', () => {
  it('saves revision 1 once the creator’s model is in the room, and says so with "saved"', async () => {
    const { url, dataDir } = await serve();
    const room = newId();
    const { client, saved } = await created(url, room, [A, B]);
    expect(saved.generation).toMatch(GENERATION_ID);
    expect(saved).toMatchObject({ type: MESSAGES.saved, revision: 1 });
    expect(covers(saved.stateVector as StateVector, vectorOf(client.doc))).toBe(true);
    expect((await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).trim().split('\n')).toEqual([`${A} .`, `${B} .`]);
  });

  it('saves each later change, a deletion alone too, with a state vector that covers it', async () => {
    const { url } = await serve();
    const room = newId();
    const { client } = await created(url, room, [A, B]);

    change(client.doc, [], [B]);
    const saved = await messageOf(client, MESSAGES.saved, 2);
    expect(saved).toMatchObject({ revision: 2 });
    expect(covers(saved.stateVector as StateVector, vectorOf(client.doc))).toBe(true);
  });

  it('tells every client of a room, not only the one that changed it', async () => {
    const { url } = await serve();
    const room = newId();
    const { client, generation } = await created(url, room);
    const other = join(url, room, generation);
    await other.synced;
    change(client.doc, [B]);
    expect(await messageOf(other, MESSAGES.saved)).toMatchObject({ revision: 2, generation });
  });
});

describe('the room server passes changes on', () => {
  /** The number that the Yjs sync protocol gives a message which carries one update. */
  const UPDATE = 2;

  /**
   * Records each update that the server sends a client from now on, as the Yjs client ids whose changes the update
   * holds.
   */
  function updatesTo(client: BareClient): number[][] {
    const updates: number[][] = [];
    client.provider.on('message', ({ message }: onMessageParameters) => {
      // A message starts with the name of its document, then its type, then for a sync message the kind of sync.
      message.readVarString();
      if (message.readVarUint() !== MessageType.Sync || message.readVarUint() !== UPDATE) return;
      updates.push([...Y.parseUpdateMeta(message.readVarUint8Array()).to.keys()]);
    });
    return updates;
  }

  it('sends each change by itself to every client, the one that made it too, when two changes arrive together', async () => {
    const { url } = await serve();
    const room = newId();
    const { client: ana, generation } = await created(url, room);
    const ben = join(url, room, generation);
    await ben.synced;
    const toAna = updatesTo(ana);
    const toBen = updatesTo(ben);

    // Both clients change the room before either has sent anything, so the server reads the two changes in one turn of
    // its event loop. A client that settles changes made at the same moment relies on getting them apart, and on
    // getting its own change back (key design decision 159).
    change(ana.doc, [B]);
    change(ben.doc, ['<urn:c> <urn:p> "C"']);

    await eventually(() => expect([toAna.length, toBen.length]).toEqual([2, 2]));
    const each = [[ana.doc.clientID], [ben.doc.clientID]].sort();
    expect([...toAna].sort()).toEqual(each);
    expect([...toBen].sort()).toEqual(each);
    // Every client hears the two changes in the same order, the order in which the server took them.
    expect(toBen).toEqual(toAna);
  });
});

describe('the room server when a save fails', () => {
  it('reports it to every client, keeps the room in memory, tries again, and says "saved" once it can', async () => {
    const { files, disk } = fillableFiles();
    disks.push(disk);
    const { url, http, logs } = await serve({ files });
    const room = newId();
    const { client, generation } = await created(url, room);

    disk.full = true;
    change(client.doc, [B]);
    const failed = await messageOf(client, MESSAGES.saveFailed);
    expect(failed).toMatchObject({ type: MESSAGES.saveFailed, code: 'ENOSPC' });
    expect(Number.isNaN(Date.parse(failed.since as string))).toBe(false);
    // The file system's message has no full stop of its own, so the server adds one before the next sentence.
    expect(logs.find((line) => line.includes(`Room ${room} could not be saved`))).toMatch(
      /^Room \S+ could not be saved: ENOSPC: no space left on device, write '[^']+'\. It is tried again in 1 s, and stays in memory until it is saved\.$/,
    );
    expect(await (await fetch(`${http}/rooms/${room}`)).json()).toMatchObject({ revision: 1, saveFailed: { code: 'ENOSPC' } });

    // The only client leaves. The change is in no file, so only a room kept in memory can give it to the next client.
    client.provider.destroy();
    const next = join(url, room, generation);
    await next.synced;
    expect([...next.doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, B]);
    expect(await messageOf(next, MESSAGES.room)).toMatchObject({ revision: 1, saveFailed: { code: 'ENOSPC', since: failed.since } });

    disk.full = false;
    expect(await messageOf(next, MESSAGES.saved)).toMatchObject({ revision: 2 });
    expect(await (await fetch(`${http}/rooms/${room}`)).json()).toMatchObject({ revision: 2, saveFailed: null });
    expect(logs.some((line) => line.includes(`Room ${room} is saved again`))).toBe(true);
  });

  it('stops only once a room whose save failed is saved', async () => {
    const { files, disk } = fillableFiles();
    disks.push(disk);
    const { server, url, dataDir } = await serve({ files });
    // This test stops the server itself.
    servers.splice(servers.indexOf(server), 1);
    const room = newId();
    const { client } = await created(url, room);

    disk.full = true;
    change(client.doc, [B]);
    await messageOf(client, MESSAGES.saveFailed);
    let stopped = false;
    const stopping = server.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(stopped).toBe(false);

    disk.full = false;
    await stopping;
    expect((await readFile(path.join(dataDir, room, 'model.nt'), 'utf8')).trim().split('\n')).toEqual([`${A} .`, `${B} .`]);
  });
});

describe('the room server over HTTP', () => {
  it('lists the rooms, and gives one room’s record with whether its last save failed', async () => {
    const { url, http } = await serve();
    const room = newId();
    const { generation } = await created(url, room);

    const listed = await (await fetch(`${http}/rooms`)).json();
    expect(listed.rooms).toEqual([
      { id: room, name: 'Review One', generation, revision: 1, saved: expect.any(String), stateBytes: expect.any(Number) },
    ]);
    const one = await fetch(`${http}/rooms/${room}`);
    expect(one.headers.get('access-control-allow-origin')).toBe('*');
    expect(await one.json()).toMatchObject({ id: room, name: 'Review One', generation, revision: 1, saveFailed: null });
    expect((await fetch(`${http}/rooms/${newId()}`)).status).toBe(404);
    expect((await fetch(`${http}/rooms/Review%20One`)).status).toBe(404);
    expect((await fetch(`${http}/rooms/${newId()}.nt`)).status).toBe(404);
  });

  it('serves the last saved revision as N-Triples, TriG and Turtle, tagged with the SHA-256 of model.nt', async () => {
    const { url, http, dataDir } = await serve();
    const room = newId();
    await created(url, room, [A, B]);
    const nt = await readFile(path.join(dataDir, room, 'model.nt'));
    const etag = `"${createHash('sha256').update(nt).digest('hex')}"`;

    const asNt = await fetch(`${http}/rooms/${room}.nt`);
    expect(asNt.headers.get('etag')).toBe(etag);
    expect(asNt.headers.get('content-type')).toContain('application/n-triples');
    expect(Buffer.from(await asNt.arrayBuffer()).equals(nt)).toBe(true);
    const asTrig = await fetch(`${http}/rooms/${room}.trig`);
    expect(asTrig.headers.get('etag')).toBe(etag);
    expect(await asTrig.text()).toBe(await readFile(path.join(dataDir, room, 'model.trig'), 'utf8'));
    const asTurtle = await fetch(`${http}/rooms/${room}.ttl`);
    expect(asTurtle.headers.get('etag')).toBe(etag);
    expect(asTurtle.headers.get('content-type')).toContain('text/turtle');
    expect(await asTurtle.text()).toContain('<urn:a>');

    for (const format of ['nt', 'trig', 'ttl']) {
      const unchanged = await fetch(`${http}/rooms/${room}.${format}`, { headers: { 'If-None-Match': etag } });
      expect(unchanged.status).toBe(304);
    }
  });

  it('refers to its log when it cannot write a room’s model as TriG or Turtle, and still serves the N-Triples', async () => {
    const { url, http, logs } = await serve();
    const room = newId();
    // The log quotes the damaged line. A terminal would take the escape character in it for the start of a command.
    await created(url, room, [A, '<urn:b> \u001b[2J <urn:p>']);
    for (const format of ['trig', 'ttl']) {
      const answer = await fetch(`${http}/rooms/${room}.${format}`);
      expect(answer.status).toBe(500);
      expect(await answer.json()).toEqual({ error: 'The server failed, and its log says why.' });
      expect(logs.at(-1)).toContain(`The answer to GET /rooms/${room}.${format} failed: `);
    }
    expect(logs.filter((message) => /\p{Cc}/u.test(message))).toEqual([]);
    expect((await fetch(`${http}/rooms/${room}.nt`)).status).toBe(200);
  });

  it('answers 400 to a request whose target is no URL, such as `//`, and goes on running', async () => {
    const { http } = await serve();
    expect((await fetch(`${http}//`, { signal: AbortSignal.timeout(5_000) })).status).toBe(400);
    expect((await fetch(`${http}/rooms`)).status).toBe(200);
  });

  it('serves the saved revision, not the room’s live document', async () => {
    const { files, disk } = fillableFiles();
    disks.push(disk);
    const { url, http } = await serve({ files });
    const room = newId();
    const { client } = await created(url, room, [A]);
    disk.full = true;
    change(client.doc, [B]);
    await messageOf(client, MESSAGES.saveFailed);
    expect((await (await fetch(`${http}/rooms/${room}.nt`)).text()).trim()).toBe(`${A} .`);
  });
});

describe('the room server’s data folder', () => {
  it('loads a room again after a restart, in the same generation', async () => {
    const first = await serve();
    const room = newId();
    const { client, generation } = await created(first.url, room, [A, B]);
    client.provider.destroy();
    await servers.splice(servers.indexOf(first.server), 1)[0]!.stop();

    const second = await serve({ dataDir: first.dataDir });
    const again = join(second.url, room, generation);
    await again.synced;
    expect([...again.doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, B]);
    expect(await messageOf(again, MESSAGES.room)).toMatchObject({ generation, revision: 1 });
    expect(second.logs.some((line) => line.includes(`Room ${room} ("Review One") loaded: revision 1 of generation ${generation}, 2 triples.`))).toBe(true);
  });

  it('moves a room of an earlier version into a folder when it starts, under a new id that a client joins it by', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    // The stem is a valid room id, and is still not taken as the room's id, because a name can be guessed.
    const stem = 'shop-review-2026-q4';
    await writeFile(path.join(dataDir, `${stem}.nt`), `${A} .\n${B} .\n`);
    await writeFile(path.join(dataDir, `${stem}.trig`), '# The room as TriG\n');
    const { url, http, logs } = await serve({ dataDir });

    const [listed] = (await (await fetch(`${http}/rooms`)).json()).rooms;
    expect(listed).toMatchObject({ name: stem, revision: 1 });
    expect(listed.id).not.toBe(stem);
    expect(logs).toContain(`  ${stem}: ?room=${listed.id}`);
    const client = join(url, listed.id, listed.generation);
    await client.synced;
    expect([...client.doc.getMap(TRIPLES_MAP).keys()].sort()).toEqual([A, B]);
    expect(await refusalOf(join(url, stem))).toMatchObject({ code: REFUSALS.roomMissing });
    expect(await readFile(path.join(dataDir, 'legacy', `${stem}.nt`), 'utf8')).toBe(`${A} .\n${B} .\n`);
  });

  it('does not start when a room of an earlier version cannot be moved, says why, and finishes the move at the next start', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    await writeFile(path.join(dataDir, 'shop.nt'), `${A} .\n`);
    await writeFile(path.join(dataDir, 'shop.trig'), '# The room as TriG\n');
    const legacy = path.join(dataDir, 'legacy');
    // The files cannot be moved into legacy/, as when it belongs to another user.
    const refusing: RoomFiles = {
      ...nodeFiles,
      async rename(from, to) {
        if (path.dirname(to) === legacy && !to.endsWith('.json')) {
          throw Object.assign(new Error(`EACCES: permission denied, rename '${from}' -> '${to}'`), { code: 'EACCES' });
        }
        return nodeFiles.rename(from, to);
      },
    };
    await expect(serve({ dataDir, files: refusing })).rejects.toThrow(
      'The rooms of an earlier version of the server could not be moved into folders, so the server does not start. ' +
        `EACCES: permission denied, rename '${path.join(dataDir, 'shop.trig')}' -> '${path.join(legacy, 'shop.trig')}'.`,
    );
    await expect(stat(path.join(dataDir, '.lock'))).rejects.toMatchObject({ code: 'ENOENT' });
    const { id } = JSON.parse(await readFile(path.join(legacy, 'migrating.json'), 'utf8')) as { id: string };
    expect(await readFile(path.join(dataDir, 'shop.nt'), 'utf8')).toBe(`${A} .\n`);

    const { http } = await serve({ dataDir });
    expect((await (await fetch(`${http}/rooms`)).json()).rooms).toEqual([expect.objectContaining({ id, name: 'shop', revision: 1 })]);
    const listed = JSON.parse(await readFile(path.join(legacy, 'migrated.json'), 'utf8'));
    expect(listed.rooms).toEqual([expect.objectContaining({ stem: 'shop', id, files: ['shop.nt', 'shop.trig'] })]);
    await expect(stat(path.join(legacy, 'migrating.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(path.join(dataDir, 'shop.nt'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('the room server’s address', () => {
  it('is one that only this computer reaches, unless another address is given', async () => {
    const { server } = await serve();
    expect(server.address).toBe('127.0.0.1');
  });
});

describe('the room server on a port that another program uses', () => {
  /** Has another program listen at 127.0.0.1, on a port that the system chooses, and returns the port. */
  async function usedPort(): Promise<number> {
    const program = createServer();
    otherProgram = program;
    await new Promise<void>((resolve) => program.listen({ port: 0, host: '127.0.0.1' }, resolve));
    return (program.address() as AddressInfo).port;
  }

  const reason = (port: number) =>
    `Port ${port} is already in use, so the server does not start. Stop the program that uses it, or set PORT to another port.`;

  it('does not start, says why, and leaves its data folder to another server', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    const port = await usedPort();
    await expect(serve({ dataDir, port })).rejects.toThrow(reason(port));
    await expect(stat(path.join(dataDir, LOCK_FILE))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('ends the program, which says why without a stack trace', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    const port = await usedPort();
    const { code, output } = await runProgram({ PORT: String(port), DATA_DIR: dataDir });
    expect(code).toBe(1);
    expect(output).toContain(`[rooms-server] ${reason(port)}`);
    expect(output).not.toMatch(/^\s+at /m);
  }, 90_000);
});

describe('the room server on a port that does not exist', () => {
  it('does not start, gives the system’s reason, and leaves its data folder to another server', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    // The greatest port is 65535.
    await expect(serve({ dataDir, port: 70_000 })).rejects.toMatchObject({ code: 'ERR_SOCKET_BAD_PORT' });
    await expect(stat(path.join(dataDir, LOCK_FILE))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('the room server in a process of its own', () => {
  it('keeps a second server off its data folder, and the program says why without a stack trace', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    const first = await startServer({ PORT: '0', DATA_DIR: dataDir });

    await expect(serve({ dataDir })).rejects.toBeInstanceOf(DataFolderLockedError);
    const { code, output } = await runProgram({ PORT: '0', DATA_DIR: dataDir });
    expect(code).toBe(1);
    expect(output).toContain(`[rooms-server] The data folder ${dataDir} is in use by process ${first.process.pid}`);
    expect(output).not.toMatch(/^\s+at /m);
    expect((await fetch(`http://127.0.0.1:${first.port}/rooms`)).status).toBe(200);
  }, 90_000);

  it('gets back a client’s changes after it is killed during a burst of edits and started again', async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
    folders.push(dataDir);
    const { process: killed, port } = await startServer({ PORT: '0', DATA_DIR: dataDir });

    const store = new ObservableRdfStore(new OxigraphRdfStore());
    const elements = new OxigraphElementManager(store);
    const keys = () => modelQuads(store).map(quadKey).sort();
    elements.createElement(TYPE, MODEL, { label: 'Before the burst' });
    let saves = 0;
    let status = '';
    const room = newId();
    const connection = joinRoom(store, {
      serverUrl: `ws://127.0.0.1:${port}`,
      room,
      intent: INTENTS.create,
      name: 'Burst',
      userName: 'Ana',
      onSaved: () => saves++,
      onStatus: (next) => (status = next),
    });
    connections.push(connection);
    await eventually(() => expect(saves).toBe(1));

    for (let i = 0; i < 60; i++) {
      elements.createElement(TYPE, MODEL, { label: `Edit ${i}` });
      if (i === 30) killed.kill('SIGKILL');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(connection.unsaved()).toBe(true);

    // The client connects again to the address it had, so the server starts again on the same port.
    await startServer({ PORT: String(port), DATA_DIR: dataDir });
    // The client waits longer after each failed try, up to 30 s, so it can take that long to find the server again.
    await vi.waitFor(() => expect(status).toBe('connected'), { timeout: 40_000, interval: 25 });
    await eventually(() => expect(connection.unsaved()).toBe(false));
    const saved = await (await fetch(`http://127.0.0.1:${port}/rooms/${room}.nt`)).text();
    expect(saved.trim().split('\n').map((line) => line.replace(/ \.$/, '')).sort()).toEqual(keys());
  }, 120_000);
});
