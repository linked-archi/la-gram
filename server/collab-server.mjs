#!/usr/bin/env node
/**
 * la-gram collaboration server.
 *
 * A Hocuspocus (Yjs) WebSocket server whose documents are RDF models. Each room
 * is one model; its Y.Doc holds a `Y.Map` named `triples` keyed by N-Triples
 * lines (see `src/collab/rdf-yjs-binding.ts`), which makes persistence trivial
 * and tool-friendly:
 *
 *   data/rooms/<room>.nt    the working state, one triple per line (authoritative)
 *   data/rooms/<room>.trig  the same as la-gram's File › Save writes it — TriG, in the model's graphs — for people
 *                           and Git (`src/collab/room-snapshot.ts`)
 *
 * and lets the server answer plain HTTP with the live model:
 *
 *   GET /rooms/<room>.trig  the room's model as TriG
 *   GET /rooms/<room>.ttl   as Turtle
 *   GET /rooms/<room>.nt    as N-Triples
 *   GET /rooms              the rooms on disk, as JSON
 *
 * The snapshot is written by the kernel's own code, which is TypeScript: `typescript-hooks.mjs` lets Node run it
 * (key design decision 69), so the server needs la-gram's development dependencies — a checkout after `npm ci`.
 *
 * Usage:
 *   node server/collab-server.mjs            # port 1234, ./data/rooms
 *   PORT=4000 DATA_DIR=/var/la-gram node server/collab-server.mjs
 *
 * Requires Node 22+ (Hocuspocus 4).
 */

import { Server } from '@hocuspocus/server';
import module from 'node:module';
import { mkdir, readFile, readdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Before any TypeScript is imported: the hooks that load it.
if (module.registerHooks) module.registerHooks(await import('./typescript-hooks.mjs'));
else module.register('./typescript-hooks.mjs', import.meta.url);
const { RoomWriter } = await import('../src/collab/room-snapshot.ts');
/** Writes each room's model as la-gram writes it. */
const rooms = new RoomWriter();

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? process.env.HOCUSPOCUS_PORT ?? 1234);
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(here, '..', 'data', 'rooms'));
const TRIPLES_MAP = 'triples';

/** A room name safe to use as a file name. */
function fileBase(room) {
  const safe = room.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '_');
  return path.join(DATA_DIR, safe.slice(0, 120) || 'room');
}

/** Write a file atomically: a crash mid-write must not truncate the model. */
async function writeAtomic(file, content) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, file);
}

/** N-Triples lines of a room's document, sorted so the file diffs cleanly. */
function linesOf(document) {
  return [...document.getMap(TRIPLES_MAP).keys()].sort();
}

async function readLines(room) {
  try {
    const text = await readFile(`${fileBase(room)}.nt`, 'utf8');
    return text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.replace(/\s*\.\s*$/, ''));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

const server = new Server({
  port: PORT,
  quiet: true,
  // Save shortly after edits settle, and at least every 10 s during a burst.
  debounce: 1500,
  maxDebounce: 10000,

  async onListen() {
    await mkdir(DATA_DIR, { recursive: true });
    console.log(`[la-gram collab] ws://localhost:${PORT}  ·  rooms in ${DATA_DIR}`);
  },

  /** Hydrate a room from disk the first time anyone opens it. */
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

  /** Persist the working state. */
  async onStoreDocument({ document, documentName }) {
    await mkdir(DATA_DIR, { recursive: true });
    const lines = linesOf(document);
    const base = fileBase(documentName);
    await writeAtomic(`${base}.nt`, lines.map((l) => `${l} .`).join('\n') + (lines.length ? '\n' : ''));
    // The N-Triples are the room; the snapshot failing leaves them saved.
    try {
      await writeAtomic(`${base}.trig`, await rooms.write(lines));
    } catch (err) {
      console.error(`[la-gram collab] the TriG of "${documentName}" was not written:`, err);
    }
  },

  /** Plain HTTP: the live model, for tools that do not speak Yjs. */
  async onRequest({ request, response, instance }) {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (url.pathname === '/rooms') {
      await mkdir(DATA_DIR, { recursive: true });
      const onDisk = (await readdir(DATA_DIR)).filter((f) => f.endsWith('.nt')).map((f) => f.slice(0, -3));
      const live = [...instance.documents.keys()];
      response.writeHead(200, { 'Content-Type': 'application/json', ...cors });
      response.end(JSON.stringify({ rooms: [...new Set([...onDisk, ...live])].sort() }));
      throw null; // handled: stop Hocuspocus's default response
    }
    const match = /^\/rooms\/(.+)\.(trig|ttl|nt)$/.exec(url.pathname);
    if (!match) return;
    const room = decodeURIComponent(match[1]);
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

server.listen();
