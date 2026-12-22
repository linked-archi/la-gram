/**
 * la-gram's collaboration server: a Hocuspocus (Yjs) WebSocket server whose documents are RDF models.
 *
 * Each room is one model. Its Y.Doc holds the map that `../protocol.ts` names, keyed by N-Triples lines (see
 * `../client/rdf-yjs-binding.ts`), which makes the files simple for people and tools:
 *
 *   <room>.nt    the working state, one triple per line, sorted (authoritative)
 *   <room>.trig  the same model as la-gram's File › Save writes it, TriG in the model's graphs, for people and Git
 *                (`room-snapshot.ts`)
 *
 * It also answers plain HTTP with the live model:
 *
 *   GET /rooms/<room>.trig  the room's model as TriG
 *   GET /rooms/<room>.ttl   as Turtle
 *   GET /rooms/<room>.nt    as N-Triples
 *   GET /rooms              the rooms on disk and open, as JSON
 *
 * `server/collab-server.mjs` starts it. The server and the kernel code it writes rooms with are TypeScript, which Node
 * runs from the source through module hooks (key design decision 69), so the server needs la-gram's development
 * dependencies: a checkout after `npm ci`.
 */
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Server, type Document } from '@hocuspocus/server';
import { TRIPLES_MAP } from '../protocol.js';
import { RoomWriter } from './room-snapshot.js';

/** Where a room server listens and keeps its rooms. */
export interface RoomServerOptions {
  /** TCP port of the WebSocket and HTTP server. */
  port: number;
  /** Folder that holds the rooms' files. The server creates it when it starts. */
  dataDir: string;
}

/** Starts a room server, and returns it once it listens. */
export async function startRoomServer({ port, dataDir }: RoomServerOptions): Promise<Server> {
  /** Writes each room's model as la-gram writes it. */
  const rooms = new RoomWriter();

  /** Returns the path of a room's files without their extension: the room's name, made safe as a file name. */
  const fileBase = (room: string): string => {
    const safe = room.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '_');
    return path.join(dataDir, safe.slice(0, 120) || 'room');
  };

  /** Returns the N-Triples lines of a room's document, sorted so that the file diffs cleanly. */
  const linesOf = (document: Document): string[] => [...document.getMap(TRIPLES_MAP).keys()].sort();

  /**
   * Returns the N-Triples lines of a room's `.nt` file, each without its final `.`. Returns none if the room has no
   * file.
   */
  const readLines = async (room: string): Promise<string[]> => {
    try {
      const text = await readFile(`${fileBase(room)}.nt`, 'utf8');
      return text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
        .map((l) => l.replace(/\s*\.\s*$/, ''));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  };

  const server = new Server({
    port,
    quiet: true,
    // Save shortly after edits settle, and at least every 10 s during a burst.
    debounce: 1500,
    maxDebounce: 10000,

    async onListen() {
      await mkdir(dataDir, { recursive: true });
      // The browser tests wait for `ws://` in this line before they connect.
      console.log(`[la-gram collab] ws://localhost:${port}  ·  rooms in ${dataDir}`);
    },

    /** Fills a room from its file the first time anyone opens it. */
    async onLoadDocument({ document, documentName }) {
      const lines = await readLines(documentName);
      if (lines.length === 0) return document;
      const map = document.getMap(TRIPLES_MAP);
      document.transact(() => {
        for (const line of lines) map.set(line, true);
      });
      console.log(`[la-gram collab] loaded "${documentName}" (${lines.length} triples)`);
      return document;
    },

    /** Saves the room's working state. */
    async onStoreDocument({ document, documentName }) {
      await mkdir(dataDir, { recursive: true });
      const lines = linesOf(document);
      const base = fileBase(documentName);
      await writeAtomic(`${base}.nt`, lines.map((l) => `${l} .`).join('\n') + (lines.length ? '\n' : ''));
      // The N-Triples are the room: when the TriG cannot be written, they stay saved.
      try {
        await writeAtomic(`${base}.trig`, await rooms.write(lines));
      } catch (err) {
        console.error(`[la-gram collab] the TriG of "${documentName}" was not written:`, err);
      }
    },

    /** Answers plain HTTP with the live model, for tools that do not speak Yjs. */
    async onRequest({ request, response, instance }) {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const cors = { 'Access-Control-Allow-Origin': '*' };
      if (url.pathname === '/rooms') {
        await mkdir(dataDir, { recursive: true });
        const onDisk = (await readdir(dataDir)).filter((f) => f.endsWith('.nt')).map((f) => f.slice(0, -3));
        const live = [...instance.documents.keys()];
        response.writeHead(200, { 'Content-Type': 'application/json', ...cors });
        response.end(JSON.stringify({ rooms: [...new Set([...onDisk, ...live])].sort() }));
        // Hocuspocus answers a request itself unless the hook throws.
        throw null;
      }
      const match = /^\/rooms\/(.+)\.(trig|ttl|nt)$/.exec(url.pathname);
      if (!match) return;
      const room = decodeURIComponent(match[1]!);
      const doc = instance.documents.get(room);
      const lines = doc ? linesOf(doc) : (await readLines(room)).sort();
      if (match[2] === 'nt') {
        response.writeHead(200, { 'Content-Type': 'application/n-triples; charset=utf-8', ...cors });
        response.end(lines.map((l) => `${l} .`).join('\n'));
      } else {
        const trig = match[2] === 'trig';
        const text = await rooms.write(lines, trig ? 'trig' : 'turtle');
        response.writeHead(200, { 'Content-Type': `${trig ? 'application/trig' : 'text/turtle'}; charset=utf-8`, ...cors });
        response.end(text);
      }
      throw null;
    },
  });

  await server.listen();
  return server;
}

/** Writes a file through a temporary file and a rename, so that a crash during the write cannot truncate it. */
async function writeAtomic(file: string, content: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, file);
}
