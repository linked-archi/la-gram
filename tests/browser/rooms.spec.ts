/**
 * Faults of rooms, each written as a test of the behaviour that a repair must give.
 *
 * A test of a fault that the build still has is marked `it.fails`. Vitest counts such a test as an expected failure
 * while its assertion fails, and fails the run once the assertion holds. Remove `.fails` from a test in the change
 * that repairs the fault. A test without it is of a fault that is repaired, and keeps it repaired.
 *
 * Each case does its steps in `beforeAll` and only compares in its tests. A step that goes wrong, for example a
 * server that does not start or a shape that is not found, therefore fails the run and cannot be mistaken for the
 * known fault. Where a case has an ordinary test beside the marked one, the ordinary test proves that the steps
 * reached the state the fault starts from.
 *
 * The pages talk to the real room server, which each case starts on a free port with a folder of its own. The first
 * page of a room creates it through *Share*, and the others join it by its id.
 *
 * The last cases, from "the room's menu" on, are of commands and of what a page shows of its room, and not of faults.
 * They prove that the toolbar, the dialogs, the clipboard and the address bar of a real page do what the commands
 * say, that a page asks before it closes or leaves a room that may lose its changes, and that a page tells its person
 * when a change of theirs was lost to a change that somebody else made at the same moment, and only then. So do the
 * cases of a site that names a server for its rooms, and of a server that takes small models and one room only.
 *
 * Run with `npm run test:browser:build` (builds `dist/web` first).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Locator, Page } from 'playwright';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startStaticServer, type StaticServer } from './static-server.js';
import { openSession, waitForAppReady, WEB_DIST, PROJECT_ROOT, type BrowserSession } from './harness.js';
import { startProxy, type TestProxy } from '../../src/rooms/client/__tests__/proxy.js';
import { INTENTS, MARKS_MAP, PROTOCOL, TRIPLES_MAP, newRoomId } from '../../src/rooms/protocol.js';
import { RoomStorage, docOfLines } from '../../src/rooms/server/storage.js';

const BUSINESS_ACTOR = 'https://meta.linked.archi/archimate4/onto#BusinessActor';
const ARCHIMATE_3 = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
const BASIC = 'https://meta.linked.archi/basic/metamodel#Basic';
const PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const MODEL = 'https://meta.linked.archi/core#Model';
const PALETTE_ACTOR = `palette-panel .palette-item[data-iri="${BUSINESS_ACTOR}"]`;
const SHAPE = '.djs-container .djs-shape';
const SHARE = 'app-toolbar button[data-command="share"]';
/** The room's name in the toolbar, which opens the room's menu. */
const ROOM = 'app-toolbar button[data-menu="room"]';
/** The room's menu, once it is open. */
const ROOM_MENU = 'app-toolbar .dropdown.room';
/** *More* (⋯), which the toolbar shows while it has no room for everything, and its menu once it is open. */
const MORE = 'app-toolbar button[data-menu="more"]';
const MORE_MENU = 'app-toolbar .dropdown.more';
const UNDO = 'app-toolbar button[data-command="undo"]';

/** Selector of the shape that draws the element `iri` on the canvas. */
const shapeOf = (iri: string) => `${SHAPE}[data-element-id="${iri}"]`;
/** Selector of the line that draws the relationship `iri` on the canvas. */
const lineOf = (iri: string) => `.djs-container .djs-connection[data-element-id="${iri}"]`;

let web: StaticServer;
let sessions: BrowserSession[] = [];

/** Polls until `check` returns true, and throws after `timeoutMs` milliseconds. */
async function until(check: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Waits up to `timeoutMs` milliseconds for `locator` to be visible, and returns whether it became visible. */
async function appears(locator: Locator, timeoutMs = 3_000): Promise<boolean> {
  try {
    await locator.first().waitFor({ state: 'visible', timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

/** A running room server. */
interface RoomServer {
  readonly port: number;
  /** Folder in which the server keeps each room's files. */
  readonly dataDir: string;
  /** Stops the server and waits until its process has ended, so that its port is free again. */
  stop(): Promise<void>;
}

/** Returns a TCP port that no program is listening on. */
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/**
 * The room server's environment variables for what it takes at most, such as `{ MAX_ROOMS: '1' }`, and for who can
 * delete a room while they are in it.
 */
type Limits = Partial<Record<'MAX_TRIPLES' | 'MAX_ROOMS' | 'DELETABLE_BY', string>>;

/** Starts the room server on `port` with its rooms in `dataDir`, and waits until it accepts connections. */
async function startRoomServer(dataDir: string, port: number, limits: Limits = {}): Promise<RoomServer> {
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server/collab-server.mjs')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, ...limits },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  let errors = '';
  child.stderr!.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the room server did not start: ${errors}`)), 30_000);
    child.stdout!.on('data', (chunk: Buffer) => {
      if (!chunk.toString().includes('ws://')) return;
      clearTimeout(timer);
      resolve();
    });
    // `close` comes after the server's last words on stderr, which say why it ended. `exit` can come before them.
    child.once('close', (code) => {
      clearTimeout(timer);
      reject(new Error(`the room server exited with code ${code}: ${errors}`));
    });
  });
  return {
    port,
    dataDir,
    stop: async () => {
      child.kill();
      await exited;
    },
  };
}

/**
 * Starts a room server with its rooms in `dataDir`, on a port that `portOf` returns, which is a free one unless a test
 * gives another.
 *
 * Another program can take the port between the moment `freePort` finds it free and the moment the server listens
 * on it. The server then ends and says that the port is in use, and this function tries once more, on another port.
 * A server that is started again for pages that are open cannot do that, because their addresses name its port.
 */
async function startOnFreePort(
  dataDir: string,
  portOf: () => Promise<number> = freePort,
  limits: Limits = {},
): Promise<RoomServer> {
  try {
    return await startRoomServer(dataDir, await portOf(), limits);
  } catch (error) {
    if (!String(error).includes('already in use')) throw error;
    return startRoomServer(dataDir, await portOf(), limits);
  }
}

/** Starts a room server on a free port with a new, empty folder for its rooms. */
async function newRoomServer(limits: Limits = {}): Promise<RoomServer> {
  return startOnFreePort(await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-')), freePort, limits);
}

/**
 * Starts a room server that already has a room, and returns the server and the room's id. `lines` is the room's model in
 * N-Triples, without the full stops. A page completes every model that it makes, so the room is written to the server's
 * folder before the server starts, as another kind of client could have made it.
 */
async function serverWithRoom(name: string, lines: string[]): Promise<{ server: RoomServer; room: string }> {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-'));
  const room = newRoomId();
  await new RoomStorage({ dataDir, trigOf: async () => '', log: () => undefined }).create(room, name, docOfLines(lines));
  return { server: await startOnFreePort(dataDir), room };
}

/** The actor of {@link SHOP}. */
const CLERK = 'https://example.org/shop/element/clerk';
/** A model with one actor and no view, in N-Triples without the full stops. */
const SHOP = [
  `<https://example.org/shop/model> <${RDF_TYPE}> <${MODEL}>`,
  `<${CLERK}> <${RDF_TYPE}> <${BUSINESS_ACTOR}>`,
  `<${CLERK}> <${PREF_LABEL}> "Clerk"@en`,
  `<${CLERK}> <https://meta.linked.archi/core#inModel> <https://example.org/shop/model>`,
];

/** Stops a room server and deletes the folder with its rooms. */
async function discard(server: RoomServer | undefined): Promise<void> {
  if (!server) return;
  await server.stop();
  await rm(server.dataDir, { recursive: true, force: true });
}

/**
 * Opens la-gram in a browser of its own. `query` is the address's parameters without the leading `?`. Every page
 * loads its metamodels from the build alone (`assets=offline`), so the tests need no network.
 */
async function openPage(query: string): Promise<{ session: BrowserSession; page: Page }> {
  const session = await openSession();
  sessions.push(session);
  await session.page.goto(`${web.baseUrl}/index.html?assets=offline&${query}`, { waitUntil: 'load' });
  await waitForAppReady(session.page);
  return { session, page: session.page };
}

/** Closes every browser that the tests have opened so far. */
async function closePages(): Promise<void> {
  const open = sessions;
  sessions = [];
  for (const session of open) await session.close();
}

/** Returns the id of the room in the page's address, or `undefined` if the address names no room. */
async function roomOf(page: Page): Promise<string | undefined> {
  return page.evaluate(() => new URL(window.location.href).searchParams.get('room') ?? undefined);
}

/**
 * Opens a page under the name `user`, and creates a room named `name` with the page's model through *Share*. The id
 * of the room appears in the page's address once the server has saved the room. Waits for that, and until the page
 * and the room have exchanged their models. `more` is further address parameters, each with its leading `&`.
 */
async function create(server: RoomServer, name: string, user: string, more = ''): Promise<{ page: Page; room: string }> {
  const { page } = await openPage(`ws=ws://127.0.0.1:${server.port}&user=${user}${more}`);
  await page.locator(SHARE).click();
  await answerPrompt(page, name);
  let room: string | undefined;
  await until(async () => (room = await roomOf(page)) !== undefined, `the room ${name} to be created`, 30_000);
  await until(() => exchanged(page, server, room!), `${user} to be in the room ${name}`, 30_000);
  return { page, room: room! };
}

/**
 * Opens a page in the room with the id `room` under the name `user`, and waits until the page and the room have
 * exchanged their models. `more` is further address parameters, each with its leading `&`.
 */
async function join(server: RoomServer, room: string, user: string, more = ''): Promise<Page> {
  const { page } = await openPage(`room=${room}&ws=ws://127.0.0.1:${server.port}&user=${user}${more}`);
  await until(() => exchanged(page, server, room), `${user} to be in the room ${room}`, 30_000);
  return page;
}

/** Tells whether the page is connected to its room. */
async function connected(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as any).__LA_GRAM_COLLAB__.isConnected() as boolean);
}

/**
 * Tells whether the page and its room have exchanged their models. A page starts with a new model of its own,
 * which no room holds. After the exchange the room's saved revision holds the model that the page shows: either the
 * page has taken the room's model, or the page created the room with its own. A page reports that it is connected
 * before the room is saved, so a test that reads a model waits for the exchange.
 */
async function exchanged(page: Page, server: RoomServer, room: string): Promise<boolean> {
  if (!(await connected(page))) return false;
  return holds(await roomTriples(server, room).catch(() => ''), (await model(page)).iri, MODEL);
}

/** Tells whether `triples`, as N-Triples, say that `iri` is of the class `type`. */
function holds(triples: string, iri: string, type: string): boolean {
  return triples.includes(`<${iri}> <${RDF_TYPE}> <${type}>`);
}

/** Reads facts about the page's model through the app's own API. */
async function model(page: Page) {
  return page.evaluate(([rdfType, actorType]) => {
    const app = (window as any).__LA_GRAM_APP__;
    const store = app.components.store;
    const named = (value: string) => ({ termType: 'NamedNode', value });
    const actors = store
      .getQuads(null, named(rdfType!), named(actorType!))
      .filter((q: any) => q.graph.termType === 'DefaultGraph')
      .map((q: any) => q.subject.value);
    const views = app.components.viewManager.getViews();
    return {
      iri: app.session.modelIri as string,
      actors: actors as string[],
      /** Elements placed in any view, once for each placement. */
      placed: views.flatMap((v: any) => app.components.viewManager.getNodes(v.iri).map((n: any) => n.elementIri)) as string[],
      declared: app.session.metamodelIris() as string[],
      loaded: app.loadedMetamodels().map((m: any) => m.metamodelIri) as string[],
    };
  }, [RDF_TYPE, BUSINESS_ACTOR]);
}

/** Returns the values that the page's model holds of a property of `iri`, sorted. */
async function valuesOf(page: Page, iri: string, property: string): Promise<string[]> {
  return page.evaluate(
    ([subject, predicate]) => {
      const store = (window as any).__LA_GRAM_APP__.components.store;
      const named = (value: string) => ({ termType: 'NamedNode', value });
      return store
        .getQuads(named(subject!), named(predicate!))
        .filter((q: any) => q.graph.termType === 'DefaultGraph')
        .map((q: any) => q.object.value as string)
        .sort();
    },
    [iri, property],
  );
}

/** Returns the names (`skos:prefLabel`) that the page's model holds for `iri`, sorted. */
async function names(page: Page, iri: string): Promise<string[]> {
  return valuesOf(page, iri, PREF_LABEL);
}

/** Gives a property of an element the value `value` through the page's model, without the canvas, the panel or a catalog. */
async function setValue(page: Page, elementIri: string, property: string, value: string): Promise<void> {
  await page.evaluate((detail) => (window as any).__LA_GRAM_APP__.components.eventBus.emit('property-edited', detail), { elementIri, property, value });
}

/**
 * Returns where the page's model places the element `iri`, as x,y of its node in the first view that shows it. Returns
 * an empty text if no view shows the element.
 */
async function position(page: Page, iri: string): Promise<string> {
  return page.evaluate((element) => {
    const views = (window as any).__LA_GRAM_APP__.components.viewManager;
    for (const view of views.getViews()) {
      const node = views.getNode(view.iri, element);
      if (node) return `${node.bounds.x},${node.bounds.y}`;
    }
    return '';
  }, iri);
}

/** Returns the room's last saved revision as the server serves it: sorted N-Triples, one triple on a line. */
async function roomTriples(server: RoomServer, room: string): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${server.port}/rooms/${room}.nt`);
  if (!response.ok) throw new Error(`the server answered ${response.status} for the room ${room}`);
  return response.text();
}

/** Returns the names that the server holds for `iri` in `room`, sorted. The names in these tests need no escaping. */
async function namesOnServer(server: RoomServer, room: string, iri: string): Promise<string[]> {
  const start = `<${iri}> <${PREF_LABEL}> "`;
  return (await roomTriples(server, room))
    .split('\n')
    .filter((line) => line.startsWith(start))
    .map((line) => line.slice(start.length, line.indexOf('"', start.length)))
    .sort();
}

/** Drags the Business Actor entry from the palette onto the canvas. */
async function dragActor(page: Page, dx: number, dy: number): Promise<void> {
  const entry = await page.locator(PALETTE_ACTOR).boundingBox();
  const host = await page.locator('.la-diagram-host').boundingBox();
  await page.mouse.move(entry!.x + entry!.width / 2, entry!.y + entry!.height / 2);
  await page.mouse.down();
  await page.mouse.move(host!.x + dx - 40, host!.y + dy, { steps: 8 });
  await page.mouse.move(host!.x + dx, host!.y + dy, { steps: 8 });
  await page.mouse.up();
  // diagram-js ignores a click that follows the end of a drag by less than 400 ms, so wait before the next one.
  await page.waitForTimeout(450);
}

/** Drags the Business Actor entry from the palette onto the canvas, and returns the new element's IRI. */
async function dropActor(page: Page, dx: number, dy: number): Promise<string> {
  const before = (await model(page)).actors;
  await dragActor(page, dx, dy);
  let made: string | undefined;
  await until(async () => {
    made = (await model(page)).actors.find((actor) => !before.includes(actor));
    return made !== undefined;
  }, 'the new actor');
  return made!;
}

/**
 * Clicks an empty corner of the canvas. This clears the selection, which is what locks an element for the others.
 * A page with a view in a second tab has a canvas for each tab, and this clicks the one in sight.
 */
async function selectNothing(page: Page): Promise<void> {
  const host = await page.locator('.la-diagram-host:visible').boundingBox();
  await page.mouse.click(host!.x + 20, host!.y + host!.height - 20);
}

/** Renames an element by typing over its name on the canvas, then clears the selection. */
async function rename(page: Page, iri: string, name: string): Promise<void> {
  const editor = page.locator('.djs-direct-editing-content');
  await page.locator(shapeOf(iri)).dblclick();
  await editor.waitFor({ state: 'visible' });
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await editor.waitFor({ state: 'hidden' });
  await until(async () => (await names(page, iri)).includes(name), `the name ${name}`);
  await selectNothing(page);
}

let deliveries = 0;

/**
 * Waits until `to` has received everything that `from` has changed so far. `from` gives the element `marker` a
 * new name through the model, without the canvas. A room delivers one editor's changes in the order in which
 * they were made, so when the name has arrived, the earlier changes have arrived too.
 */
async function delivered(from: Page, to: Page, marker: string): Promise<void> {
  const name = `delivered ${++deliveries}`;
  await from.evaluate(
    ([elementIri, property, value]) => {
      (window as any).__LA_GRAM_APP__.components.eventBus.emit('property-edited', { elementIri, property, value });
    },
    [marker, PREF_LABEL, name],
  );
  await until(async () => (await names(to, marker)).includes(name), 'one editor’s changes to reach the other');
}

/**
 * Gives the element `iri` the name `name` in `room`, as an editor that is not a page and whose Yjs client id is
 * `clientId`. This editor joins the room as any client of the protocol does, and changes the room's document
 * itself. In that document a triple that belongs to no unit of the model, such as a name, is one key of the map
 * `triples`: the triple as a line of N-Triples, without the full stop. Returns when the server has the change.
 */
async function renameFromOutside(server: RoomServer, room: string, clientId: number, iri: string, name: string): Promise<void> {
  const document = new Y.Doc();
  document.clientID = clientId;
  const provider = new HocuspocusProvider({
    url: `ws://127.0.0.1:${server.port}`,
    name: room,
    document,
    token: JSON.stringify({ protocol: PROTOCOL, intent: INTENTS.join }),
  });
  try {
    await until(async () => provider.isSynced, 'the outside editor to receive the room');
    const triples = document.getMap<true>(TRIPLES_MAP);
    const nameOf = `<${iri}> <${PREF_LABEL}> `;
    document.transact(() => {
      for (const key of [...triples.keys()]) if (key.startsWith(nameOf)) triples.delete(key);
      triples.set(`${nameOf}"${name}"@en`, true);
      // Every client marks its changes, so that the server's acknowledgements cover them.
      document.getMap<true>(MARKS_MAP).set(String(document.clientID), true);
    });
    await until(async () => !provider.hasUnsyncedChanges, 'the server to receive the outside editor’s change');
  } finally {
    provider.destroy();
    document.destroy();
  }
}

/** Types `text` into the open prompt, confirms it and waits until the prompt has closed. */
async function answerPrompt(page: Page, text: string): Promise<void> {
  const input = page.locator('.la-dialog input.la-input');
  await input.waitFor({ state: 'visible' });
  await input.fill(text);
  await page.locator('.la-dialog .la-button.primary').click();
  await input.waitFor({ state: 'detached' });
}

/** Opens the room's menu in the page, and chooses the entry that issues `command`. */
async function chooseInRoomMenu(
  page: Page,
  command: 'room-details' | 'copy-room-address' | 'leave-room' | 'delete-room',
): Promise<void> {
  await page.locator(ROOM).click();
  await page.locator(`${ROOM_MENU} button[data-command="${command}"]`).click();
}

/** Returns the names of the others in the page's room, as the toolbar gives them in the tooltips of their initials. */
async function others(page: Page): Promise<string[]> {
  return page.locator('app-toolbar button.collab .peer').evaluateAll((peers) => peers.map((peer) => (peer as HTMLElement).title));
}

/**
 * Returns what the toolbar's button of the page's room shows: its text, the colour of its dot by the name of the dot's
 * class, whether the note beside the room's name is drawn as a warning, and the button's tooltip.
 */
async function roomButton(page: Page): Promise<{ text: string; dot: string; warns: boolean; title: string }> {
  const button = page.locator(ROOM);
  return {
    text: (await button.innerText()).replace(/\s+/g, ' ').trim(),
    dot: await button.locator('.dot').evaluate((dot) => [...dot.classList].filter((name) => name !== 'dot').join(' ')),
    warns: (await button.locator('.collab-note.collab-warning').count()) > 0,
    title: (await button.getAttribute('title')) ?? '',
  };
}

/**
 * Tells whether the browser would ask before it closes or reloads the page. The page stays open: this sends the page
 * the event that the browser sends first, and reads la-gram's answer to it.
 */
async function asksBeforeClosing(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

/** Returns the title, the text and the buttons of the dialog that the page shows. */
async function readDialog(dialog: Locator): Promise<{ title: string; text: string[]; buttons: string[] }> {
  return {
    title: await dialog.locator('.la-dialog-title').innerText(),
    text: await dialog.locator('.la-dialog-body p').allInnerTexts(),
    buttons: (await dialog.locator('.la-dialog-footer .la-button').allInnerTexts()).map((label) => label.trim()),
  };
}

/** Waits for the page's dialog, closes it with its one button, and returns what it said. */
async function readAndClose(page: Page): Promise<Awaited<ReturnType<typeof readDialog>>> {
  const shown = page.locator('.la-dialog');
  await shown.waitFor({ state: 'visible' });
  const dialog = await readDialog(shown);
  await shown.locator('.la-dialog-footer .la-button').click();
  await shown.waitFor({ state: 'detached' });
  return dialog;
}

/**
 * Waits for a message of the page that contains `part`, whatever the case of its letters, or that matches it, and
 * returns the whole message.
 */
async function message(page: Page, part: string | RegExp): Promise<string> {
  const toast = page.locator('.la-toast-text', { hasText: part }).last();
  await toast.waitFor({ state: 'visible' });
  return (await toast.innerText()).trim();
}

/** Returns the address that opens `room` in la-gram as `page` is served, which is what the room's menu offers to pass on. */
function addressOf(page: Page, server: RoomServer, room: string): string {
  const { origin, pathname } = new URL(page.url());
  return `${origin}${pathname}?room=${room}&ws=ws://127.0.0.1:${server.port}`;
}

/**
 * Starts recording the messages that the page shows, for {@link told}. A message leaves the page after four seconds,
 * so a case that makes several attempts reads the record to learn which attempt a message answered.
 */
async function recordMessages(page: Page): Promise<void> {
  await page.evaluate(() => {
    const shown: string[] = [];
    (window as any).__messagesShown = shown;
    new MutationObserver((changes) => {
      for (const change of changes) {
        for (const added of change.addedNodes) {
          if (added instanceof HTMLElement && added.classList.contains('la-toast')) shown.push((added.textContent ?? '').trim());
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

/** Returns the messages that the page has shown since the last call, oldest first. {@link recordMessages} must run first. */
async function told(page: Page): Promise<string[]> {
  return page.evaluate(() => ((window as any).__messagesShown as string[]).splice(0));
}

/** What another person in a room publishes about themselves, as a page has received it. */
interface Published {
  name: string;
  /** The view that the person has open. */
  viewIri?: string;
  /** What the person has selected. */
  selection: string[];
}

/** Returns what the page has received from each of the others in its room. */
async function publishedTo(page: Page): Promise<Published[]> {
  return page.evaluate(() =>
    ((window as any).__LA_GRAM_COLLAB__.presence() as any[])
      .filter((one) => !one.self)
      .map((one) => ({ name: one.user?.name ?? '', viewIri: one.viewIri, selection: one.selection ?? [] })),
  );
}

/**
 * Waits until the page has received that the one other person in its room has exactly `selection` selected and, if
 * `viewIri` is given, has that view open. A page locks what it has received as selected, so from then on the lock
 * holds in the page.
 */
async function received(page: Page, selection: string[], viewIri?: string): Promise<void> {
  await until(async () => {
    const [other] = await publishedTo(page);
    if (!other || JSON.stringify(other.selection) !== JSON.stringify(selection)) return false;
    return viewIri === undefined || other.viewIri === viewIri;
  }, `the page to receive the selection ${JSON.stringify(selection)}`);
}

/** Has the person of `holder` select nothing on the canvas, and waits until `other` has received that. */
async function letGo(holder: Page, other: Page): Promise<void> {
  await selectNothing(holder);
  await received(other, []);
}

/** A point on a page's screen. */
interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Has the person of `holder` click the canvas at `at`, which selects the element or the relationship `iri`, and
 * waits until `other` has received the selection. From then on that person holds `iri` for `other`. The person
 * selects nothing first, because a click on the one selected element would deselect it.
 */
async function hold(holder: Page, other: Page, iri: string, at: ScreenPoint): Promise<void> {
  await letGo(holder, other);
  await holder.mouse.click(at.x, at.y);
  await received(other, [iri]);
}

/** Returns the point at the middle of the element `iri` on the page's canvas, moved by `dx` and `dy` pixels. */
async function middleOf(page: Page, iri: string, dx = 0, dy = 0): Promise<ScreenPoint> {
  const box = (await page.locator(shapeOf(iri)).boundingBox())!;
  return { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy };
}

/** Returns the point half-way along the line of the relationship `iri` on the page's canvas. */
async function middleOfLine(page: Page, iri: string): Promise<ScreenPoint> {
  return page.locator(`${lineOf(iri)} .djs-outline`).evaluate((outline) => {
    const path = outline as SVGGeometryElement;
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!);
    return { x: point.x, y: point.y };
  });
}

/** Presses the pointer at `from`, drags it by `dx` and `dy` pixels, and lets it go. */
async function dragBy(page: Page, from: ScreenPoint, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 8 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
  await page.mouse.up();
  // diagram-js ignores a click that follows the end of a drag by less than 400 ms, so wait before the next one.
  await page.waitForTimeout(450);
}

/**
 * Selects the element or line under `selector` with a click at `at`, and waits until the canvas shows it selected.
 * Does not click one that is selected already, because that click would deselect it.
 */
async function selectAt(page: Page, selector: string, at: ScreenPoint): Promise<void> {
  const selected = async () => (await page.locator(`${selector}.selected`).count()) === 1;
  if (!(await selected())) await page.mouse.click(at.x, at.y);
  await until(selected, 'the click to select');
}

/**
 * The model that the cases about the lock draw in a page's open view, by IRI: a group with an element inside it, two
 * elements with a relationship between them, two elements with no relationship, and a second view.
 */
interface Office {
  /** The view that the page has open. */
  view: string;
  /** The second view, "Deployment", which shows nothing. */
  second: string;
  /** The group "Back office", and "Ledger", which is drawn inside it. */
  office: string;
  ledger: string;
  /** "Orders" and "Billing", and the relationship from the first to the second, which has no name. */
  orders: string;
  billing: string;
  serves: string;
  /** "Stock" and "Spare". Stock is not on the grid, so that "Align to grid" would move it. */
  stock: string;
  spare: string;
}

/** Adds the model of the cases about the lock to the page's model, and draws it in the page's open view. */
async function drawOffice(page: Page): Promise<Office> {
  return page.evaluate((onto) => {
    const app = (window as any).__LA_GRAM_APP__;
    const { elementManager, relationshipManager, viewManager, eventBus } = app.components;
    const { modelIri, activeViewIri: view } = app.session;
    const add = (label: string, x: number, y: number, width = 120, height = 55) => {
      const iri = elementManager.createElement(`${onto}ApplicationComponent`, modelIri, { label }).value as string;
      viewManager.addElementToView(view, iri, { x, y, width, height });
      return iri;
    };
    const office = add('Back office', 60, 60, 300, 200);
    const ledger = add('Ledger', 100, 130);
    viewManager.setNodeParent(view, ledger, office);
    const [orders, billing] = [add('Orders', 420, 60), add('Billing', 660, 200)];
    const serves = relationshipManager.createQualifiedRelationship({ typeIri: `${onto}Serving`, sourceIri: orders, targetIri: billing, modelIri }).iri as string;
    viewManager.addRelationshipToView(view, serves);
    const [stock, spare] = [add('Stock', 423, 347), add('Spare', 660, 340)];
    const second = viewManager.createView('Diagram', undefined, { label: 'Deployment', modelIri }).value as string;
    eventBus.emit('model-changed', { origin: 'test' });
    return { view, second, office, ledger, orders, billing, serves, stock, spare };
  }, BUSINESS_ACTOR.replace('BusinessActor', ''));
}

/**
 * Returns what the page's model says of the office, by name: for each element its type and where the first view
 * places it, for the relationship its type and the route of its line as the page draws it, and whether the second
 * view is there. Two answers are equal when nothing of the office has changed between them.
 */
async function officeIn(page: Page, office: Office): Promise<Record<string, string>> {
  return page.evaluate(
    ({ o, rdfType }) => {
      const { store, viewManager } = (window as any).__LA_GRAM_APP__.components;
      const named = (value: string) => ({ termType: 'NamedNode', value });
      const typeOf = (iri: string): string =>
        store
          .getQuads(named(iri), named(rdfType), null)
          .filter((q: any) => q.graph.termType === 'DefaultGraph')
          .map((q: any) => (q.object.value as string).split('#').pop())
          .sort()
          .join(' ');
      const names: Record<string, string> = { [o.office]: 'Back office', [o.ledger]: 'Ledger', [o.orders]: 'Orders', [o.billing]: 'Billing', [o.stock]: 'Stock', [o.spare]: 'Spare' };
      const nodes = viewManager.getNodes(o.view) as any[];
      const says: Record<string, string> = {};
      for (const [iri, name] of Object.entries(names)) {
        const node = nodes.find((one) => one.elementIri === iri);
        const { x, y, width, height } = node?.bounds ?? {};
        const placed = node ? `at ${Math.round(x)},${Math.round(y)}, ${Math.round(width)} by ${Math.round(height)}` : 'in no view';
        const inside = node?.parentElementIri ? ` in ${names[node.parentElementIri]}` : '';
        says[name] = typeOf(iri) ? `${typeOf(iri)} ${placed}${inside}` : 'not in the model';
      }
      const line = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry').get(o.serves);
      const route = line ? line.waypoints.map((point: ScreenPoint) => `${Math.round(point.x)},${Math.round(point.y)}`).join(' ') : 'not drawn';
      says['Orders → Billing'] = typeOf(o.serves) ? `${typeOf(o.serves)} ${route}` : 'not in the model';
      says['Deployment'] = viewManager.getView(o.second) ? 'a view' : 'no view';
      return says;
    },
    { o: office, rdfType: RDF_TYPE },
  );
}

/** What a page did with one attempt to change something. */
interface Attempt {
  /** The messages that the page showed. */
  told: string[];
  /** Whether the page shows a dialog once the attempt is over. */
  asking: boolean;
  /** What the page's model says of the office afterwards ({@link officeIn}). */
  model: Record<string, string>;
}

/**
 * Makes one attempt in the page with `steps`, and returns what the page did with it. Waits up to three seconds for
 * a message, so that an attempt that the page refuses has time to say so.
 */
async function attempt(page: Page, office: Office, steps: () => Promise<unknown>): Promise<Attempt> {
  await told(page);
  await steps();
  const shown = () => page.evaluate(() => ((window as any).__messagesShown as string[]).length);
  await until(async () => (await shown()) > 0, 'a message', 3_000).catch(() => undefined);
  // A second message about the same attempt would follow the first at once.
  await page.waitForTimeout(200);
  return { told: await told(page), asking: (await page.locator('.la-dialog').count()) > 0, model: await officeIn(page, office) };
}

beforeAll(async () => {
  web = await startStaticServer(WEB_DIST);
}, 60_000);

afterAll(async () => {
  await closePages();
  if (web) await web.close();
}, 60_000);

// Before rooms kept their Yjs state, whether the old name came back after a restart depended on two Yjs client ids:
// the id of the editor that wrote the old name, and the id that the restarted server gave its copy of the room. The
// case therefore runs twice, with the old name written by the smallest client id and by the greatest, so that both
// orders are tested (key design decision 147).
describe.each([1, 4294967295])('a rename made while the page had no connection, after the server restarts, over a name that client %i wrote', (outsideId) => {
  let server: RoomServer | undefined;
  /** The actor's names after the restart: in the page that renamed it, on the server, and in a page that joins later. */
  const after = { page: [] as string[], server: [] as string[], laterPage: [] as string[] };
  /** The actor's names in the page while it had no connection. */
  let whileDisconnected: string[] = [];

  beforeAll(async () => {
    server = await newRoomServer();
    const { page, room } = await create(server, 'Offline rename', 'Ana');
    const actor = await dropActor(page, 300, 200);
    await renameFromOutside(server, room, outsideId, actor, 'Zulu');
    await until(async () => (await names(page, actor)).join() === 'Zulu', 'the page to show the name Zulu');
    // The server writes a room to its folder a moment after the last change. Wait for that, because the restarted
    // server reads the room from its files.
    const saved = path.join(server.dataDir, room, 'model.nt');
    await until(async () => (await readFile(saved, 'utf8').catch(() => '')).includes('"Zulu"'), 'the server to save the room');

    await server.stop();
    await until(async () => !(await connected(page)), 'the page to notice that the server is gone');
    await rename(page, actor, 'Alpha');
    whileDisconnected = await names(page, actor);

    // The page connects again by itself once the server is back, on the same port and with the same folder.
    server = await startRoomServer(server.dataDir, server.port);
    await until(() => connected(page), 'the page to connect again', 60_000);
    // The page and the server exchange what each has, and may then settle on one name. Wait until they agree.
    await until(
      async () => JSON.stringify(await names(page, actor)) === JSON.stringify(await namesOnServer(server!, room, actor)),
      'the page and the server to agree on the name',
      30_000,
    );
    after.page = await names(page, actor);
    after.server = await namesOnServer(server, room, actor);
    after.laterPage = await names(await join(server, room, 'Ben'), actor);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('is in the page’s model before the server is back', () => {
    expect(whileDisconnected).toEqual(['Alpha']);
  });

  it('is kept by the page, by the server and by a page that joins later', () => {
    expect(after).toEqual({ page: ['Alpha'], server: ['Alpha'], laterPage: ['Alpha'] });
  });
});

// A node's position and size are one entry of the room's document, so two moves of one node made at once end as one
// of them. Settled one value at a time, a move to the right and a move down would put the node at the right and down,
// where neither page put it (key design decision 142).
describe('two moves of one element, made in two pages while the server was stopped', () => {
  let server: RoomServer | undefined;
  /** Where each page put the actor, and where each page has it once the server is back. */
  const result = { moves: [] as string[], ana: '', ben: '' };

  /** Drags the shape of the element `iri` by `dx` and `dy` pixels, waits until the model has the move, then clears the selection. */
  async function drag(page: Page, iri: string, dx: number, dy: number): Promise<void> {
    const before = await position(page, iri);
    const box = (await page.locator(shapeOf(iri)).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 8 });
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    // diagram-js ignores a click that follows the end of a drag by less than 400 ms, so wait before the next one.
    await page.waitForTimeout(450);
    await until(async () => (await position(page, iri)) !== before, 'the move to reach the model');
    await selectNothing(page);
  }

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Two moves', 'Ana');
    const ben = await join(server, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    const actor = await dropActor(ana, 300, 200);
    await selectNothing(ana);
    await delivered(ana, ben, marker);
    const saved = path.join(server.dataDir, room, 'model.nt');
    await until(async () => (await readFile(saved, 'utf8').catch(() => '')).includes(`#archElement> <${actor}>`), 'the server to save the actor’s node');

    await server.stop();
    await until(async () => !(await connected(ana)) && !(await connected(ben)), 'both pages to notice that the server is gone');
    await drag(ana, actor, 200, 0);
    await drag(ben, actor, 0, 150);
    result.moves = [await position(ana, actor), await position(ben, actor)];

    server = await startRoomServer(server.dataDir, server.port);
    await until(async () => (await connected(ana)) && (await connected(ben)), 'both pages to connect again', 60_000);
    await until(async () => (await position(ana, actor)) === (await position(ben, actor)), 'the pages to agree on the actor’s place', 30_000);
    result.ana = await position(ana, actor);
    result.ben = await position(ben, actor);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('are two different moves', () => {
    expect(result.moves).toHaveLength(2);
    expect(result.moves[0]).not.toBe(result.moves[1]);
  });

  it('end with the actor where one of the two pages put it, in both pages', () => {
    expect(result.moves).toContain(result.ana);
    expect(result.ben).toBe(result.ana);
  });
});

// When one person moves the end of a relationship's line to another element, the line moves in everyone's diagram. After
// a lost connection the other page gets the new element and the line's new points in one change. It must draw the line to
// the new element then, and not run it by way of that element to the old one (key design decision 148).
describe('a relationship that one page reconnects to another element', () => {
  let server: RoomServer | undefined;
  /** The line as each page shows it, and as the page of somebody who joins at the end shows it. */
  const drawn = {
    atFirst: { ana: '', ben: '' },
    afterServerStopped: { ana: '', ben: '' },
    whileConnected: { ana: '', ben: '', cleo: '' },
  };

  /** Adds Web Shop, Orders and Billing to the page's model and its open view, with a line from Web Shop to Orders. */
  async function drawModel(page: Page) {
    return page.evaluate((onto) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { elementManager, relationshipManager, viewManager, eventBus } = app.components;
      const { modelIri, activeViewIri } = app.session;
      const add = (label: string, x: number, y: number) => {
        const iri = elementManager.createElement(`${onto}ApplicationComponent`, modelIri, { label }).value as string;
        viewManager.addElementToView(activeViewIri, iri, { x, y, width: 120, height: 55 });
        return iri;
      };
      const [shop, orders, billing] = [add('Web Shop', 140, 120), add('Orders', 440, 120), add('Billing', 440, 320)];
      const relationship = relationshipManager.createQualifiedRelationship({ typeIri: `${onto}Serving`, sourceIri: shop, targetIri: orders, modelIri }).iri as string;
      viewManager.addRelationshipToView(activeViewIri, relationship, [{ x: 260, y: 147 }, { x: 440, y: 147 }]);
      eventBus.emit('model-changed', { origin: 'test' });
      return { orders, billing, relationship };
    }, BUSINESS_ACTOR.replace('BusinessActor', ''));
  }

  /** Returns the element that the relationship ends at in the page's model. */
  async function targetOf(page: Page, relationship: string): Promise<string | undefined> {
    return page.evaluate((iri) => (window as any).__LA_GRAM_APP__.components.relationshipManager.getRelationship(iri)?.targetIri, relationship);
  }

  /** Returns the names of the elements that the page's canvas draws the line between, and the line's points. */
  async function lineOn(page: Page, relationship: string): Promise<string> {
    return page.evaluate((iri) => {
      const line = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('elementRegistry').get(iri);
      if (!line) return 'no line';
      const points = line.waypoints.map((point: { x: number; y: number }) => `${Math.round(point.x)},${Math.round(point.y)}`);
      return `${line.source.businessObject.label} to ${line.target.businessObject.label}: ${points.join(' ')}`;
    }, relationship);
  }

  /** Waits until all pages show the same line, but at most 10 seconds. The tests report the lines if they still differ. */
  async function settle(relationship: string, ...pages: Page[]): Promise<void> {
    const alike = async () => new Set(await Promise.all(pages.map((page) => lineOn(page, relationship)))).size === 1;
    await until(alike, 'the pages to show the same line', 10_000).catch(() => undefined);
  }

  /** Drags the end of the line to the middle of the element `iri`, waits until the model has the change, then clears the selection. */
  async function reconnect(page: Page, relationship: string, iri: string): Promise<void> {
    const line = page.locator(lineOf(relationship));
    // The point at the line's end, and a point on the line 40 pixels before it, where a click selects the line.
    const at = await line.locator('.djs-outline').evaluate((outline) => {
      const path = outline as SVGGeometryElement;
      const onScreen = (beforeEnd: number) => {
        const point = path.getPointAtLength(path.getTotalLength() - beforeEnd).matrixTransform(path.getScreenCTM()!);
        return { x: point.x, y: point.y };
      };
      return { end: onScreen(0), near: onScreen(40) };
    });
    await page.mouse.click(at.near.x, at.near.y);
    await until(async () => ((await line.getAttribute('class')) ?? '').includes('selected'), 'the line to be selected');
    const box = (await page.locator(shapeOf(iri)).boundingBox())!;
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.end.x, at.end.y);
    await page.mouse.down();
    await page.mouse.move((at.end.x + to.x) / 2, (at.end.y + to.y) / 2, { steps: 8 });
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    // diagram-js ignores a click that follows the end of a drag by less than 400 ms, so wait before the next one.
    await page.waitForTimeout(450);
    await until(async () => (await targetOf(page, relationship)) === iri, 'the reconnection to reach the model');
    await selectNothing(page);
  }

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Reconnected', 'Ana');
    const { orders, billing, relationship } = await drawModel(ana);
    const ben = await join(server, room, 'Ben');
    await until(async () => (await lineOn(ben, relationship)) !== 'no line', 'the line in Ben’s page');
    await until(async () => (await roomTriples(server!, room)).includes(`<${relationship}>`), 'the server to save the relationship');
    drawn.atFirst = { ana: await lineOn(ana, relationship), ben: await lineOn(ben, relationship) };

    await server.stop();
    await until(async () => !(await connected(ana)) && !(await connected(ben)), 'both pages to notice that the server is gone');
    await reconnect(ana, relationship, billing);
    server = await startRoomServer(server.dataDir, server.port);
    await until(async () => (await connected(ana)) && (await connected(ben)), 'both pages to connect again', 60_000);
    await until(async () => (await targetOf(ben, relationship)) === billing, 'Ana’s reconnection to reach Ben', 30_000);
    await settle(relationship, ana, ben);
    drawn.afterServerStopped = { ana: await lineOn(ana, relationship), ben: await lineOn(ben, relationship) };

    // Ana's selection locks the line for Ben. Wait until Ben sees that she has let go.
    await until(async () => (await ben.locator('.djs-element.la-locked').count()) === 0, 'Ben to see nothing locked');
    await reconnect(ben, relationship, orders);
    await until(async () => (await targetOf(ana, relationship)) === orders, 'Ben’s reconnection to reach Ana');
    const cleo = await join(server, room, 'Cleo');
    await settle(relationship, ana, ben, cleo);
    drawn.whileConnected = { ana: await lineOn(ana, relationship), ben: await lineOn(ben, relationship), cleo: await lineOn(cleo, relationship) };
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from the same line in both pages', () => {
    expect(drawn.atFirst).toEqual({ ana: 'Web Shop to Orders: 260,147 440,147', ben: 'Web Shop to Orders: 260,147 440,147' });
  });

  it('is drawn to the new element in the other page, when it was reconnected while the server was stopped', () => {
    expect(drawn.afterServerStopped.ana).toMatch(/^Web Shop to Billing: \d+,\d+ \d+,320$/);
    expect(drawn.afterServerStopped.ben).toBe(drawn.afterServerStopped.ana);
  });

  it('is drawn to the new element in the other page, when it was reconnected while both were connected, and in a page that joins later', () => {
    expect(drawn.whileConnected.ben).toMatch(/^Web Shop to Orders: /);
    expect(drawn.whileConnected.ana).toBe(drawn.whileConnected.ben);
    expect(drawn.whileConnected.cleo).toBe(drawn.whileConnected.ben);
  });
});

// la-gram repairs what a model lacks when it opens the model. It takes a box without a type for one of an old format:
// it removes the box's position and size, and adds another box. In this room the type is only damaged, so the room must
// not get such a repair.
describe('a room whose model.nt has a damaged line, the one that says that a box of the diagram is a box', () => {
  let server: RoomServer | undefined;
  /** What the file says of the box, without the full stops: before somebody joins, and after that person has edited the diagram. */
  let before: string[] = [];
  let after: string[] = [];
  let actors: string[] = [];
  /** The elements that a page shows in the diagram after the line is corrected. */
  let placed: string[] = [];

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Damaged line', 'Ana');
    const saved = path.join(server.dataDir, room, 'model.nt');
    const nodeOf = async (actor: string) =>
      (await readFile(saved, 'utf8').catch(() => '')).split('\n').find((line) => line.includes(`#archElement> <${actor}>`))?.split(' ')[0];
    const first = await dropActor(ana, 300, 200);
    await until(async () => (await nodeOf(first)) !== undefined, 'the server to save the first actor’s box');
    const box = (await nodeOf(first))!;
    const linesOfBox = async () =>
      (await readFile(saved, 'utf8')).split('\n').filter((line) => line.startsWith(`${box} `)).map((line) => line.replace(/ \.$/, '')).sort();
    await closePages();
    await server.stop();

    const text = await readFile(saved, 'utf8');
    const type = text.split('\n').find((line) => line.startsWith(`${box} <${RDF_TYPE}> `))!;
    const cutShort = type.slice(0, -10);
    await writeFile(saved, text.replace(type, cutShort));
    before = await linesOfBox();

    server = await startRoomServer(server.dataDir, server.port);
    const second = await dropActor(await join(server, room, 'Ben'), 600, 400);
    await until(async () => (await nodeOf(second)) !== undefined, 'the server to save the second actor’s box');
    await closePages();
    await server.stop();
    after = await linesOfBox();

    await writeFile(saved, (await readFile(saved, 'utf8')).replace(`${cutShort} .`, type));
    server = await startRoomServer(server.dataDir, server.port);
    actors = [first, second].sort();
    placed = (await model(await join(server, room, 'Cleo'))).placed.sort();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('keeps what the file says of the box when somebody joins and edits the diagram', () => {
    expect(before.length).toBeGreaterThan(1);
    expect(after).toEqual(before);
  });

  it('shows the element of the box in the diagram again once the line is corrected', () => {
    expect(placed).toEqual(actors);
  });
});

describe('Share', () => {
  let server: RoomServer | undefined;
  /** The draft of the editor who uses Share: its model and actors before, and after naming a room that has a model. */
  let before: { iri: string; actors: string[] };
  let after: { iri: string; actors: string[] };
  /** The address that "Room details…" offers for passing on to others. */
  let invitation = '';
  /** The ids of Ana's room and of the room that Ben's Share made. */
  const rooms = { ana: '', ben: '' };

  beforeAll(async () => {
    server = await newRoomServer();
    // Ana's room holds her model, which has no actor.
    const { page: ana, room } = await create(server, 'Taken', 'Ana');
    rooms.ana = room;

    // Ben works on a draft outside any room, then uses Share and types the name of Ana's room.
    const { page: ben } = await openPage(`ws=ws://127.0.0.1:${server.port}&user=Ben`);
    await dropActor(ben, 300, 200);
    const draft = await model(ben);
    before = { iri: draft.iri, actors: draft.actors };
    await ben.locator(SHARE).click();
    await answerPrompt(ben, 'Taken');
    // Share creates a room, so Ben's room has an id of its own.
    await until(async () => (rooms.ben = (await roomOf(ben)) ?? '') !== '', 'Ben’s room', 30_000);
    await until(() => exchanged(ben, server!, rooms.ben), 'Ben to be in his room', 30_000);
    const now = await model(ben);
    after = { iri: now.iri, actors: now.actors };

    // Ana opens the room's details, which show the address to pass on.
    await chooseInRoomMenu(ana, 'room-details');
    const dialog = ana.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    invitation = (await dialog.innerText()).split('\n').find((line) => line.trim().startsWith('http'))?.trim() ?? '';
    await dialog.locator('.la-button.primary').click();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('shows the room’s address for passing on', () => {
    expect(invitation).toContain(`room=${rooms.ana}`);
  });

  it('creates a room of its own under a name that another room has', () => {
    expect(rooms.ben).not.toBe(rooms.ana);
  });

  it('keeps the draft of an editor who shares it under the name of a room that has a model', () => {
    expect(after).toEqual(before);
  });

  it('offers an address without the name of the editor who passes it on', () => {
    expect(invitation).not.toContain('user=');
  });

  it('offers an address that names the server as it was typed', () => {
    expect(invitation).toContain(`&ws=ws://127.0.0.1:${server!.port}`);
  });
});

describe('Undo of a rename, after another editor has renamed the same element', () => {
  let server: RoomServer | undefined;
  /** The element's names before Ana's Undo and after it: in each page and on the server. */
  const before = { ana: [] as string[], ben: [] as string[] };
  const after = { ana: [] as string[], ben: [] as string[], server: [] as string[] };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Undo', 'Ana');
    const ben = await join(server, room, 'Ben');
    // The marker is a second element. Its renames only show when one page's changes have reached the other.
    const marker = await dropActor(ana, 600, 400);
    const actor = await dropActor(ana, 300, 200);
    await rename(ana, actor, 'Delta');
    await delivered(ana, ben, marker);
    // Ana's selection locks an element for Ben. Wait until Ben sees that she has let go.
    await until(async () => (await ben.locator('.djs-element.la-locked').count()) === 0, 'Ben to see nothing locked');
    await rename(ben, actor, 'Alpha');
    await delivered(ben, ana, marker);
    before.ana = await names(ana, actor);
    before.ben = await names(ben, actor);

    // Ana's last change on the canvas is her rename to Delta, so this is what her Undo takes back.
    await ana.locator(UNDO).click();
    await delivered(ana, ben, marker);
    await delivered(ben, ana, marker);
    await until(
      async () => {
        const all = [await names(ana, actor), await names(ben, actor), await namesOnServer(server!, room, actor)];
        return all.every((one) => JSON.stringify(one) === JSON.stringify(all[0]));
      },
      'the pages and the server to agree on the name',
      30_000,
    );
    after.ana = await names(ana, actor);
    after.ben = await names(ben, actor);
    after.server = await namesOnServer(server, room, actor);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from the other editor’s name in both pages', () => {
    expect(before).toEqual({ ana: ['Alpha'], ben: ['Alpha'] });
  });

  it('keeps the other editor’s name', () => {
    expect(after).toEqual({ ana: ['Alpha'], ben: ['Alpha'], server: ['Alpha'] });
  });
});

describe('typing in the property panel while another editor changes the model', () => {
  const DEFINITION = 'http://www.w3.org/2004/02/skos/core#definition';
  const NOTE = 'http://www.w3.org/2004/02/skos/core#note';
  const OTHER_NAME = 'http://www.w3.org/2004/02/skos/core#altLabel';
  const CUSTOM = 'https://schema.org/additionalProperty';
  let server: RoomServer | undefined;
  /** What both pages hold after each edit of Ana's, Ana's page first. */
  const saved = {} as Record<'definition' | 'note' | 'otherName' | 'name' | 'moved' | 'renamed', string[][]>;
  /** The fill in which Ana's page draws the element after she has typed a colour. */
  let fill = '';

  /** Returns an element's custom properties in a page's model, each as its name and its value, sorted. */
  const customOf = async (page: Page, iri: string): Promise<string[]> => {
    const pairs = await valuesOf(page, iri, CUSTOM);
    const says = (pair: string) => Promise.all(['name', 'value'].map((what) => valuesOf(page, pair, `https://schema.org/${what}`)));
    return (await Promise.all(pairs.map(async (pair) => (await says(pair)).flat().join(': ')))).sort();
  };
  /** Has the page's app do what its property panel asks for with an event. */
  const ask = (page: Page, event: string, detail: Record<string, string>): Promise<void> =>
    page.evaluate(([name, asked]) => void document.querySelector('property-panel')!.dispatchEvent(new CustomEvent(name, { detail: asked })), [event, detail] as const);

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Typing', 'Ana');
    const ben = await join(server, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    const actor = await dropActor(ana, 300, 200);
    await rename(ana, actor, 'Clerk');
    await setValue(ana, actor, NOTE, 'Asked for');
    await ask(ana, 'property-add', { elementIri: actor, predicate: CUSTOM, customName: 'Area', value: 'North' });
    await ask(ana, 'property-add', { elementIri: actor, predicate: CUSTOM, customName: 'Owner', value: 'Sales' });
    await delivered(ana, ben, marker);
    const both = async (property: string) => {
      await delivered(ana, ben, marker);
      return [await valuesOf(ana, actor, property), await valuesOf(ben, actor, property)];
    };
    const bothCustom = async () => {
      await delivered(ana, ben, marker);
      return [await customOf(ana, actor), await customOf(ben, actor)];
    };
    /** Has Ben change the model. Ana's panel reads the element again 250 ms after the last change that reaches her. */
    const benChanges = async (change: () => Promise<void> = async () => undefined) => {
      await change();
      await delivered(ben, ana, marker);
      await ana.waitForTimeout(600);
    };
    const panel = ana.locator('property-panel');
    const openTab = (tab: string) => panel.locator(`.vtab[data-tab="${tab}"]`).click();
    await ana.locator(shapeOf(actor)).click();

    // Ben changes another element in the middle of Ana's sentence.
    await openTab('info');
    await panel.locator('textarea.property-value').click();
    await ana.keyboard.type('Serves customers ');
    await benChanges();
    await ana.keyboard.type('at the counter.');
    await ana.keyboard.press('Tab');
    saved.definition = await both(DEFINITION);

    // Ben renames the same element while Ana types its name.
    const name = panel.locator('input.property-value').first();
    await name.click({ clickCount: 3 });
    await ana.keyboard.type('Shop ');
    await benChanges(() => setValue(ben, actor, PREF_LABEL, 'Cashier'));
    await ana.keyboard.type('clerk');
    await ana.keyboard.press('Enter');
    saved.name = await both(PREF_LABEL);

    // The cursor is in the note, and Ana has not typed yet. Ben adds a property that the list has above the note.
    await openTab('properties');
    await panel.locator(`li[data-predicate="${NOTE}"] input.property-value`).click();
    await ana.keyboard.press('End');
    await benChanges(() => setValue(ben, actor, OTHER_NAME, 'Teller'));
    await ana.keyboard.type(' by Ana');
    await ana.keyboard.press('Tab');
    saved.note = await both(NOTE);
    saved.otherName = await both(OTHER_NAME);

    // The cursor is in a custom property's value. Ben renames the one below it, which the list then has above it.
    const area = panel.locator('li.property-row', { hasText: 'Area' });
    await area.locator('input.property-value').click();
    await ana.keyboard.press('End');
    await benChanges(() => ask(ben, 'property-rename', { elementIri: actor, name: 'Owner', to: 'Agent' }));
    await ana.keyboard.type(' side');
    await ana.keyboard.press('Tab');
    saved.moved = await bothCustom();

    // Ana types a new name for that property. Ben renames the one above it, which the list then has below it.
    await area.locator('button.field-name').click();
    await area.locator('input.rename-custom').click({ clickCount: 3 });
    await ana.keyboard.type('Reg');
    await benChanges(() => ask(ben, 'property-rename', { elementIri: actor, name: 'Agent', to: 'Zone' }));
    await ana.keyboard.type('ion');
    await ana.keyboard.press('Enter');
    saved.renamed = await bothCustom();

    await openTab('appearance');
    await panel.locator('.appearance-field[data-field="fillColor"] input.colour-code').click({ clickCount: 3 });
    await ana.keyboard.type('#1a73');
    await benChanges();
    await ana.keyboard.type('e8');
    await ana.keyboard.press('Enter');
    await ana.waitForTimeout(600);
    fill = (await ana.locator(`${shapeOf(actor)} .la-shape-body`).getAttribute('fill')) ?? '';
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('saves the whole text when the other editor changes another element in the meantime', () => {
    expect(saved.definition).toEqual([['Serves customers at the counter.'], ['Serves customers at the counter.']]);
  });

  it('saves one name, the typed one, when the other editor renames the element in the meantime', () => {
    expect(saved.name).toEqual([['Shop clerk'], ['Shop clerk']]);
  });

  it('writes to the property with the cursor when the other editor adds one above it', () => {
    expect(saved.note).toEqual([['Asked for by Ana'], ['Asked for by Ana']]);
    expect(saved.otherName).toEqual([['Teller'], ['Teller']]);
  });

  it('keeps the cursor in a value when the other editor changes the order of the properties', () => {
    expect(saved.moved).toEqual([
      ['Agent: Sales', 'Area: North side'],
      ['Agent: Sales', 'Area: North side'],
    ]);
  });

  it('gives a custom property the whole name when the other editor changes the order of the properties', () => {
    expect(saved.renamed).toEqual([
      ['Region: North side', 'Zone: Sales'],
      ['Region: North side', 'Zone: Sales'],
    ]);
  });

  it('sets the colour whose code was typed when the other editor changes the model in the meantime', () => {
    expect(fill).toBe('#1a73e8');
  });
});

describe('typing in a catalog’s cell while another editor changes the model', () => {
  const COUNT = 'https://example.org/ns#count';
  let server: RoomServer | undefined;
  /** The values that both pages hold after each edit of Ana's, Ana's page first. */
  const saved = {} as Record<'moved' | 'renamed' | 'deleted' | 'catalogDeleted', string[][]>;
  /** The names in the first column of Ana's catalog: while the cell is open, and once it is closed. */
  const shown = {} as Record<'open' | 'closed', string[]>;
  /** What Ana's catalog says after Ben has deleted the element whose cell she was typing in. */
  let notice = '';
  /** Whether Ana's page still has the catalog in a tab after Ben has deleted it. */
  let isStillOpen = true;


  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Catalog', 'Ana');
    const ben = await join(server, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    // A catalog of three elements, which Ana opens in the place of the diagram.
    const { catalogIri, payments, shop, zebra } = await ana.evaluate(async (type) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { elementManager, eventBus, viewManager } = app.components;
      const catalogIri = app.session.createView('Catalog', { label: 'People', open: false }) as string;
      const [payments, shop, zebra] = ['Payments', 'Shop', 'Zebra'].map((label) => {
        const iri = elementManager.createElement(type, app.session.modelIri, { label }).value as string;
        viewManager.addMember(catalogIri, iri);
        return iri;
      }) as [string, string, string];
      eventBus.emit('model-changed', { origin: 'test' });
      await (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: catalogIri });
      return { catalogIri, payments, shop, zebra };
    }, BUSINESS_ACTOR);
    for (const [iri, count] of [[payments, '3'], [shop, '7'], [zebra, '5']] as const) await setValue(ana, iri, COUNT, count);
    await delivered(ana, ben, marker);

    const catalog = ana.locator('catalog-view:visible');
    const cell = async (name: string, column: string) =>
      catalog.locator('tbody tr', { hasText: name }).locator('td').nth((await catalog.locator('th').allInnerTexts()).indexOf(column));
    const names = () => catalog.locator('tbody tr td:first-child').allInnerTexts();
    /** Has Ana double-click a cell and type over its text. */
    const type = async (name: string, column: string, text: string) => {
      await (await cell(name, column)).dblclick();
      await catalog.locator('.cell-input').waitFor({ state: 'visible' });
      await ana.keyboard.press('ControlOrMeta+a');
      await ana.keyboard.type(text);
    };
    /** Has Ben change the model, and waits until Ana's page has the change and has had the time to draw it. */
    const benChanges = async (change: () => Promise<void>) => {
      await change();
      await delivered(ben, ana, marker);
      await ana.waitForTimeout(400);
    };
    const both = async (iri: string, property: string) => {
      await delivered(ana, ben, marker);
      return [await valuesOf(ana, iri, property), await valuesOf(ben, iri, property)];
    };

    // Ben puts another row above Ana's, and a column before hers.
    await type('Shop', 'Count', '12');
    await benChanges(async () => {
      await setValue(ben, zebra, PREF_LABEL, 'Alpha');
      await setValue(ben, payments, 'https://example.org/ns#area', 'North');
    });
    shown.open = await names();
    await ana.keyboard.type('34');
    await ana.keyboard.press('Enter');
    saved.moved = await both(shop, COUNT);
    shown.closed = await names();

    // Ben renames the element while Ana types its name.
    await type('Shop', 'Name', 'Web ');
    await benChanges(() => setValue(ben, shop, PREF_LABEL, 'Store'));
    await ana.keyboard.type('shop');
    await ana.keyboard.press('Enter');
    saved.renamed = await both(shop, PREF_LABEL);

    // Ben deletes the element whose count Ana types.
    await type('Payments', 'Count', '99');
    await benChanges(() => ben.evaluate((iri) => void (window as any).__LA_GRAM_APP__.components.elementManager.deleteElement(iri), payments));
    notice = (await catalog.locator('.catalog-notice').allInnerTexts()).join();
    await ana.keyboard.type('9');
    await ana.keyboard.press('Enter');
    saved.deleted = await both(payments, COUNT);

    // Ben deletes the catalog in which Ana types.
    await type('Web shop', 'Count', '56');
    await benChanges(() => ben.evaluate((iri) => void (window as any).__LA_GRAM_APP__.session.deleteView(iri), catalogIri));
    isStillOpen = await catalog.isVisible();
    saved.catalogDeleted = await both(shop, COUNT);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('saves the whole text to its own element when the other editor moves the row and the column', () => {
    expect(saved.moved).toEqual([['1234'], ['1234']]);
  });

  it('shows the other editor’s changes once the cell is closed', () => {
    expect(shown.open).toEqual(['Payments', 'Shop', 'Zebra']);
    expect(shown.closed).toEqual(['Alpha', 'Payments', 'Shop']);
  });

  it('saves one name, the typed one, when the other editor renames the element in the meantime', () => {
    expect(saved.renamed).toEqual([['Web shop'], ['Web shop']]);
  });

  it('writes nothing about an element that the other editor has deleted, and says so', () => {
    expect(saved.deleted).toEqual([[], []]);
    expect(notice).toBe('“99” was not written, because “Payments” has been deleted.');
  });

  it('saves the text when the other editor deletes the catalog', () => {
    expect(isStillOpen).toBe(false);
    expect(saved.catalogDeleted).toEqual([['56'], ['56']]);
  });
});

describe('importing a CSV file into a catalog while another editor changes the model', () => {
  const COUNT = 'https://example.org/ns#count';
  let server: RoomServer | undefined;
  /** The rows of Ana's review: before Ben changes a count, and after she has pressed *Import*. */
  const reviewed = {} as Record<'before' | 'after', string[]>;
  /** What the second review says above its rows. */
  let why = '';
  /** The counts that both pages hold after each press of *Import*, Ana's page first. */
  const counts = {} as Record<'first' | 'second', string[][]>;
  /** Whether Ana's page still shows a review after Ben has deleted the catalog, and what it says. */
  const deleted = { isOpen: true, said: '', counts: [] as string[][] };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Import', 'Ana');
    const ben = await join(server, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    const { catalogIri, shop, till } = await ana.evaluate(async (type) => {
      const app = (window as any).__LA_GRAM_APP__;
      const { elementManager, eventBus, viewManager } = app.components;
      const catalogIri = app.session.createView('Catalog', { label: 'Shops', open: false }) as string;
      const [shop, till] = ['Shop', 'Till'].map((label) => {
        const iri = elementManager.createElement(type, app.session.modelIri, { label }).value as string;
        viewManager.addMember(catalogIri, iri);
        return iri;
      }) as [string, string];
      eventBus.emit('model-changed', { origin: 'test' });
      await (window as any).__LA_GRAM_UI__.runCommand({ command: 'open-view', value: catalogIri });
      return { catalogIri, shop, till };
    }, BUSINESS_ACTOR);
    await setValue(ana, shop, COUNT, '3');
    await setValue(ana, till, COUNT, '7');
    await delivered(ana, ben, marker);

    const dialog = ana.locator('.la-dialog');
    const importButton = dialog.locator('.la-button.primary', { hasText: 'Import' });
    const rows = async () => (await dialog.locator('csv-review tbody tr').allInnerTexts()).map((row) => row.split('\t').join(' | '));
    /** Has Ana choose a file with these counts of the shop and the till. */
    const importCounts = async (ofShop: string, ofTill: string) => {
      const button = ana.locator('catalog-view:visible .catalog-toolbar button', { hasText: 'Import CSV…' });
      const [chooser] = await Promise.all([ana.waitForEvent('filechooser'), button.click()]);
      const text = `IRI,Count\n${shop},${ofShop}\n${till},${ofTill}\n`;
      await chooser.setFiles({ name: 'counts.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
      await dialog.waitFor({ state: 'visible' });
    };
    const both = async () => {
      await delivered(ana, ben, marker);
      return Promise.all([ana, ben].map(async (page) => [...(await valuesOf(page, shop, COUNT)), ...(await valuesOf(page, till, COUNT))]));
    };

    // Ben changes a count that the file changes too.
    await importCounts('4', '8');
    reviewed.before = await rows();
    await setValue(ben, till, COUNT, '9');
    await delivered(ben, ana, marker);
    await importButton.click();
    await dialog.locator('p', { hasText: 'has changed' }).waitFor({ state: 'visible' });
    why = await dialog.locator('p').innerText();
    reviewed.after = await rows();
    counts.first = await both();
    await importButton.click();
    await message(ana, 'counts.csv: 2 values changed in 2 elements.');
    counts.second = await both();

    // Ben deletes the catalog.
    await importCounts('5', '10');
    await ben.evaluate((iri) => void (window as any).__LA_GRAM_APP__.session.deleteView(iri), catalogIri);
    await delivered(ben, ana, marker);
    deleted.said = await message(ana, 'was not imported');
    deleted.isOpen = await dialog.isVisible();
    deleted.counts = await both();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('imports nothing that was not reviewed: a press of Import shows the new comparison', () => {
    expect(reviewed.before).toEqual(['2 | Shop | Count | 3 | 4', '3 | Till | Count | 7 | 8']);
    expect(why).toBe('The model has changed since counts.csv was compared with it, so nothing was imported yet. This is the new comparison.');
    expect(reviewed.after).toEqual(['2 | Shop | Count | 3 | 4', '3 | Till | Count | 9 | 8']);
    expect(counts.first).toEqual([['3', '9'], ['3', '9']]);
  });

  it('gives both editors the values once the new comparison is imported', () => {
    expect(counts.second).toEqual([['4', '8'], ['4', '8']]);
  });

  it('closes the review and says so when the other editor deletes the catalog', () => {
    expect(deleted).toEqual({
      isOpen: false,
      said: 'counts.csv was not imported, because the catalog “Shops” has been deleted.',
      counts: [['4', '8'], ['4', '8']],
    });
  });
});

describe('joining a room whose model has an element that no view shows', () => {
  let server: RoomServer | undefined;
  /** The room's model on the server before Ben joins and after. */
  let before = '';
  let after = '';
  /** How many placements each page's model has after Ben joined. */
  const placements = { ana: -1, ben: -1 };
  let actorInRoom = false;

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Unplaced', 'Ana');
    const actor = await dropActor(ana, 300, 200);
    // Delete takes the element out of the view and keeps it in the model.
    await selectNothing(ana);
    await ana.locator(shapeOf(actor)).click();
    await ana.keyboard.press('Delete');
    await until(async () => (await model(ana)).placed.length === 0, 'the view to be empty');
    // The server has Ana's model when it holds the element and no placement, which is a node of a view.
    await until(async () => {
      const triples = await roomTriples(server!, room);
      return triples.includes(`<${actor}>`) && !triples.includes('core-vis#ArchNode');
    }, 'the server to hold the model without the placement');
    before = await roomTriples(server, room);
    actorInRoom = holds(before, actor, BUSINESS_ACTOR);

    const ben = await join(server, room, 'Ben');
    // A join that changes the model does so as it connects. The server saves a change about 1.5 seconds after the
    // last edit, and serves only what it saved, so give the change ten seconds to show.
    after = before;
    await until(async () => (after = await roomTriples(server!, room)) !== before, 'a change', 10_000).catch(() => undefined);
    placements.ana = (await model(ana)).placed.length;
    placements.ben = (await model(ben)).placed.length;
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from a room that holds the element', () => {
    expect(actorInRoom).toBe(true);
  });

  it('leaves the room’s model as it was, triple for triple', () => {
    expect(after).toBe(before);
  });

  it('places the element in no view, in either page', () => {
    expect(placements).toEqual({ ana: 0, ben: 0 });
  });
});

describe('Delete from model on an element that another editor has selected', () => {
  let server: RoomServer | undefined;
  /** Whether Ben's page showed Ana's element as locked before he tried to delete it. */
  let locked = false;
  /** What Ben's page told him about his attempt, and whether it asked him to confirm the deletion. */
  const answer = { told: ['not tried'], asked: true };
  /** Whether the element is still in the model after Ben's attempt: in each page and on the server. */
  const kept = { ana: false, ben: false, server: false };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Locked', 'Ana');
    const ben = await join(server, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    const actor = await dropActor(ana, 300, 200);
    await delivered(ana, ben, marker);
    // The actor stays selected in Ana's page once she has made it, so Ben sees it locked. She selects nothing else from
    // here on, so the lock holds during all of Ben's attempt.
    await until(async () => (await ben.locator(`${shapeOf(actor)}.la-locked`).count()) === 1, 'Ben to see the element locked');
    locked = true;

    // Ben uses the element's own "Delete from model" and confirms, as far as la-gram lets him.
    await recordMessages(ben);
    await ben.locator(shapeOf(actor)).click();
    const entry = ben.locator('.djs-context-pad .context-pad-delete-model');
    if (await appears(entry)) {
      await entry.click();
      const confirm = ben.locator('.la-dialog .la-button.primary');
      answer.asked = await appears(confirm);
      if (answer.asked) await confirm.click();
    }
    answer.told = await told(ben);
    await delivered(ben, ana, marker);
    // The server serves only what it has saved. Once that has the marker's last name, it has Ben's attempt too.
    await until(
      async () => JSON.stringify(await namesOnServer(server!, room, marker)) === JSON.stringify(await names(ben, marker)),
      'the server to save what Ben changed',
    );
    kept.ana = (await model(ana)).actors.includes(actor);
    kept.ben = (await model(ben)).actors.includes(actor);
    kept.server = holds(await roomTriples(server, room), actor, BUSINESS_ACTOR);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from an element that the other page shows as locked', () => {
    expect(locked).toBe(true);
  });

  it('leaves the element in the model', () => {
    expect(kept).toEqual({ ana: true, ben: true, server: true });
  });

  it('says who has the element selected, and does not ask whether to delete it', () => {
    expect(answer).toEqual({ told: ['Ana has "Business Actor" selected.'], asked: false });
  });
});

describe('an element that another editor has selected', () => {
  let server: RoomServer | undefined;
  /** What Ben's model said of the office before his attempts. */
  let before: Record<string, string> = {};
  /** What each of Ben's attempts to change the element gave, by the attempt's name. */
  const attempts: Record<string, Attempt> = {};
  /** How many handles for resizing Ben's page shows on the element that Ana has selected, and on one that nobody has. */
  const handles = { held: -1, free: -1 };
  /** What Ben's page did when he moved an element that nobody else has selected, and then deleted it from the view. */
  const free = { told: ['not tried'], moved: '', deleted: '' };
  /** What each page's model says of the office at the end. */
  const atTheEnd = { ana: {} as Record<string, string>, ben: {} as Record<string, string> };

  const REFUSED = [
    'a drag with the pointer',
    'the Delete key',
    'a cut with the keyboard',
    '“Delete from view” on its pad',
    '“Delete from model…” on its pad',
    '“Cut” in its right-click menu',
    '“Delete from view” in its right-click menu',
    '“Change type…” in its right-click menu',
    '“Delete from model…” in the model tree',
    '“Align to grid” in the toolbar',
    '“Arrange view…” in the toolbar',
  ] as const;

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Held', 'Ana');
    const office = await drawOffice(ana);
    const ben = await join(server, room, 'Ben');
    await ben.locator(shapeOf(office.spare)).waitFor({ state: 'visible' });
    await recordMessages(ben);
    await hold(ana, ben, office.stock, await middleOf(ana, office.stock));
    before = await officeIn(ben, office);

    const stock = ben.locator(shapeOf(office.stock));
    const pad = ben.locator('.djs-context-pad');
    const menu = ben.locator('.djs-popup.la-context-menu');
    const openMenu = async () => {
      await stock.click({ button: 'right' });
      await menu.waitFor({ state: 'visible' });
    };
    const tryTo = (name: (typeof REFUSED)[number], steps: () => Promise<unknown>) => attempt(ben, office, steps).then((given) => (attempts[name] = given));

    await tryTo('a drag with the pointer', async () => dragBy(ben, await middleOf(ben, office.stock), 150, 40));
    // The rest starts from the element selected in Ben's page too. Selecting is not held: only changing is.
    await selectAt(ben, shapeOf(office.stock), await middleOf(ben, office.stock));
    handles.held = await ben.locator('.djs-resizer').count();
    await tryTo('the Delete key', () => ben.keyboard.press('Delete'));
    await tryTo('a cut with the keyboard', () => ben.keyboard.press('ControlOrMeta+x'));
    await tryTo('“Delete from view” on its pad', () => pad.locator('.context-pad-delete').click());
    await tryTo('“Delete from model…” on its pad', () => pad.locator('.context-pad-delete-model').click());
    await tryTo('“Cut” in its right-click menu', async () => {
      await openMenu();
      await menu.locator('.la-context-cut').click();
    });
    await tryTo('“Delete from view” in its right-click menu', async () => {
      await openMenu();
      await menu.locator('.la-context-delete').click();
    });
    await tryTo('“Change type…” in its right-click menu', async () => {
      await openMenu();
      await menu.locator('.la-context-change-type').click();
      const types = ben.locator('.djs-popup.la-element-replace');
      await types.waitFor({ state: 'visible' });
      await ben.keyboard.type('Application Interface');
      await types.locator('.entry', { hasText: 'Application Interface' }).first().click();
    });
    await tryTo('“Delete from model…” in the model tree', async () => {
      await ben.locator(`model-explorer .row[data-iri="${office.stock}"]`).click({ button: 'right' });
      await ben.locator('model-explorer .menu button[data-action="delete-from-model"]').click();
    });
    await tryTo('“Align to grid” in the toolbar', () => ben.locator('canvas-toolbar button[data-quick="align-to-grid"]').click());
    await tryTo('“Arrange view…” in the toolbar', () => ben.locator('canvas-toolbar button[data-action="arrange-view"]').click());

    // The same pointer and the same key change an element that nobody else has selected.
    await told(ben);
    await dragBy(ben, await middleOf(ben, office.spare), -60, 40);
    await until(async () => (await officeIn(ben, office))['Spare'] !== before['Spare'], 'Ben’s drag to move the other element');
    free.moved = (await officeIn(ben, office))['Spare']!;
    await selectAt(ben, shapeOf(office.spare), await middleOf(ben, office.spare));
    handles.free = await ben.locator('.djs-resizer').count();
    await ben.keyboard.press('Delete');
    await until(async () => (await officeIn(ben, office))['Spare']!.endsWith('in no view'), 'the Delete key to take the other element out of the view');
    free.deleted = (await officeIn(ben, office))['Spare']!;
    free.told = await told(ben);

    await until(
      async () => JSON.stringify(await officeIn(ana, office)) === JSON.stringify(await officeIn(ben, office)),
      'both pages to say the same of the office',
      30_000,
    ).catch(() => undefined);
    atTheEnd.ana = await officeIn(ana, office);
    atTheEnd.ben = await officeIn(ben, office);
  }, 240_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from the element where it was drawn, off the grid', () => {
    expect(before['Stock']).toBe('ApplicationComponent at 423,347, 120 by 55');
  });

  it.each(REFUSED)('is not changed by %s, which says who has it selected', (name) => {
    expect(attempts[name]).toEqual({ told: ['Ana has "Stock" selected.'], asking: false, model: before });
  });

  it('has no handles for resizing it, which an element that nobody else has selected has', () => {
    expect(handles.held).toBe(0);
    expect(handles.free).toBeGreaterThan(0);
  });

  it('does not stop the same drag and the same key on an element that nobody else has selected', () => {
    expect(free.told).toEqual([]);
    expect(free.moved).toMatch(/^ApplicationComponent at \d+,\d+, 120 by 55$/);
    expect(free.moved).not.toBe(before['Spare']);
    expect(free.deleted).toBe('ApplicationComponent in no view');
  });

  it('is as it was in both pages at the end', () => {
    expect(atTheEnd.ben['Stock']).toBe(before['Stock']);
    expect(atTheEnd.ana).toEqual(atTheEnd.ben);
  });
});

describe('what an action would take along, while another editor has part of it selected', () => {
  let server: RoomServer | undefined;
  /** What Ben's model said of the office before his attempts. */
  let before: Record<string, string> = {};
  /** What each of Ben's attempts gave, by the attempt's name. */
  const attempts: Record<string, Attempt> = {};
  /** What Ben's page did with what the lock does not hold: a move of an element whose line is selected, and its Undo. */
  const notHeld = {
    moved: { told: ['not tried'], billing: '', route: '' },
    undone: { told: ['not tried'], model: {} as Record<string, string> },
  };

  const WITH_THE_GROUP = [
    'a drag of the group',
    'the Delete key on the group',
    '“Delete from view” on the group’s pad',
    '“Delete from model…” on the group’s pad',
    '“Delete from model…” on the group in the model tree',
  ] as const;
  const WITH_THE_RELATIONSHIP = [
    'the Delete key on an element that the relationship ends on',
    '“Delete from model…” in the model tree on the element that the relationship starts from',
    'a drag of the relationship’s line',
  ] as const;

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Taken along', 'Ana');
    const office = await drawOffice(ana);
    const ben = await join(server, room, 'Ben');
    await ben.locator(shapeOf(office.spare)).waitFor({ state: 'visible' });
    await recordMessages(ben);
    before = await officeIn(ben, office);

    const pad = ben.locator('.djs-context-pad');
    const fromTree = async (iri: string) => {
      await ben.locator(`model-explorer .row[data-iri="${iri}"]`).click({ button: 'right' });
      await ben.locator('model-explorer .menu button[data-action="delete-from-model"]').click();
    };
    const tryTo = (name: (typeof WITH_THE_GROUP)[number] | (typeof WITH_THE_RELATIONSHIP)[number], steps: () => Promise<unknown>) =>
      attempt(ben, office, steps).then((given) => (attempts[name] = given));

    // Ana selects the element that is drawn inside the group. Ben works on the group, at a point of it beside that
    // element.
    await hold(ana, ben, office.ledger, await middleOf(ana, office.ledger));
    const onGroup = () => middleOf(ben, office.office, 90, 50);
    await tryTo('a drag of the group', async () => dragBy(ben, await onGroup(), 80, 60));
    await selectAt(ben, shapeOf(office.office), await onGroup());
    await tryTo('the Delete key on the group', () => ben.keyboard.press('Delete'));
    await tryTo('“Delete from view” on the group’s pad', () => pad.locator('.context-pad-delete').click());
    await tryTo('“Delete from model…” on the group’s pad', () => pad.locator('.context-pad-delete-model').click());
    await tryTo('“Delete from model…” on the group in the model tree', () => fromTree(office.office));

    // Ana selects the relationship. Ben works on the two elements that it joins, and on its line.
    await hold(ana, ben, office.serves, await middleOfLine(ana, office.serves));
    await selectAt(ben, shapeOf(office.billing), await middleOf(ben, office.billing));
    await tryTo('the Delete key on an element that the relationship ends on', () => ben.keyboard.press('Delete'));
    await tryTo('“Delete from model…” in the model tree on the element that the relationship starts from', () => fromTree(office.orders));
    await tryTo('a drag of the relationship’s line', async () => dragBy(ben, await middleOfLine(ben, office.serves), 0, 70));

    // The lock does not hold a line that follows its element: Ben moves the element that the relationship ends on.
    await told(ben);
    await dragBy(ben, await middleOf(ben, office.billing), -40, 60);
    await until(async () => (await officeIn(ben, office))['Billing'] !== before['Billing'], 'Ben’s drag to move the element');
    const moved = await officeIn(ben, office);
    notHeld.moved = { told: await told(ben), billing: moved['Billing']!, route: moved['Orders → Billing']! };

    // Nor does it hold Undo: Ana selects the element that Ben moved, and Ben takes his move back.
    await hold(ana, ben, office.billing, await middleOf(ana, office.billing));
    await ben.locator(UNDO).click();
    await until(async () => (await officeIn(ben, office))['Billing'] === before['Billing'], 'Undo to move the element back');
    notHeld.undone = { told: await told(ben), model: await officeIn(ben, office) };
  }, 240_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from the element drawn inside the group, and the relationship drawn as a line', () => {
    expect(before['Ledger']).toBe('ApplicationComponent at 100,130, 120 by 55 in Back office');
    expect(before['Orders → Billing']).toMatch(/^Serving \d+,\d+ \d+,\d+$/);
  });

  it.each(WITH_THE_GROUP)('refuses %s while an element inside the group is selected, and says who has that element selected', (name) => {
    expect(attempts[name]).toEqual({ told: ['Ana has "Ledger" selected.'], asking: false, model: before });
  });

  it.each(WITH_THE_RELATIONSHIP)('refuses %s while the relationship is selected, and names the relationship by its two ends', (name) => {
    expect(attempts[name]).toEqual({ told: ['Ana has "Orders → Billing" selected.'], asking: false, model: before });
  });

  it('moves an element whose relationship is selected, and the line follows it', () => {
    expect(notHeld.moved.told).toEqual([]);
    expect(notHeld.moved.billing).not.toBe(before['Billing']);
    expect(notHeld.moved.route).not.toBe(before['Orders → Billing']);
  });

  it('undoes that move after the other editor has selected the element', () => {
    expect(notHeld.undone).toEqual({ told: [], model: before });
  });
});

describe('an element that another editor selects after la-gram has begun to ask about it', () => {
  let server: RoomServer | undefined;
  /** What Ben's model said of the office before his attempts. */
  let before: Record<string, string> = {};
  /** What each of Ben's attempts gave, by the attempt's name. */
  const attempts: Record<string, Attempt> = {};
  /** How many handles for resizing Ben's page still showed on the element once Ana had selected it too. */
  let handlesLeft = -1;

  const REFUSED = [
    '“Delete from model…” on its pad, once the question is answered',
    '“Delete from model…” in the model tree, once the question is answered',
    '“Arrange view…”, once its dialog is answered',
    'a drag of a handle for resizing that was shown before',
    'a drag with the pointer that began before',
  ] as const;

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Asked', 'Ana');
    const office = await drawOffice(ana);
    const ben = await join(server, room, 'Ben');
    await ben.locator(shapeOf(office.spare)).waitFor({ state: 'visible' });
    await recordMessages(ben);
    await letGo(ana, ben);
    before = await officeIn(ben, office);

    const dialog = ben.locator('.la-dialog');
    const confirm = dialog.locator('.la-button.primary');
    /** Ana selects the element while Ben's page shows its dialog. Then Ben answers the dialog with its first choice. */
    const anaSelectsThenBenConfirms = async () => {
      await confirm.waitFor({ state: 'visible' });
      await hold(ana, ben, office.stock, await middleOf(ana, office.stock));
      await confirm.click();
      await dialog.waitFor({ state: 'detached' });
    };
    const tryTo = (name: (typeof REFUSED)[number], steps: () => Promise<unknown>) => attempt(ben, office, steps).then((given) => (attempts[name] = given));

    await selectAt(ben, shapeOf(office.stock), await middleOf(ben, office.stock));
    await tryTo('“Delete from model…” on its pad, once the question is answered', async () => {
      await ben.locator('.djs-context-pad .context-pad-delete-model').click();
      await anaSelectsThenBenConfirms();
    });

    await letGo(ana, ben);
    await tryTo('“Delete from model…” in the model tree, once the question is answered', async () => {
      await ben.locator(`model-explorer .row[data-iri="${office.stock}"]`).click({ button: 'right' });
      await ben.locator('model-explorer .menu button[data-action="delete-from-model"]').click();
      await anaSelectsThenBenConfirms();
    });

    await letGo(ana, ben);
    await selectNothing(ben);
    await tryTo('“Arrange view…”, once its dialog is answered', async () => {
      await ben.locator('canvas-toolbar button[data-action="arrange-view"]').click();
      await anaSelectsThenBenConfirms();
    });

    // Ben selects the element first, so his page shows its handles. Then Ana selects it too.
    await letGo(ana, ben);
    await selectAt(ben, shapeOf(office.stock), await middleOf(ben, office.stock));
    await hold(ana, ben, office.stock, await middleOf(ana, office.stock));
    handlesLeft = await ben.locator('.djs-resizer').count();
    await tryTo('a drag of a handle for resizing that was shown before', async () => {
      const handle = (await ben.locator('.djs-resizer.djs-resizer-se .djs-resizer-hit').boundingBox())!;
      await dragBy(ben, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, 40, 30);
    });

    // Ben starts to drag the element while nobody else has it selected. Ana selects it before he lets it go.
    await letGo(ana, ben);
    await tryTo('a drag with the pointer that began before', async () => {
      const from = await middleOf(ben, office.stock);
      await ben.mouse.move(from.x, from.y);
      await ben.mouse.down();
      await ben.mouse.move(from.x + 60, from.y + 30, { steps: 8 });
      await hold(ana, ben, office.stock, await middleOf(ana, office.stock));
      await ben.mouse.move(from.x + 120, from.y + 60, { steps: 8 });
      await ben.mouse.up();
      // diagram-js ignores a click that follows the end of a drag by less than 400 ms, so wait before the next one.
      await ben.waitForTimeout(450);
    });
  }, 240_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('starts from handles that stay on an element when somebody else selects it too', () => {
    expect(handlesLeft).toBeGreaterThan(0);
  });

  it.each(REFUSED)('is not changed by %s, which says who has it selected', (name) => {
    expect(attempts[name]).toEqual({ told: ['Ana has "Stock" selected.'], asking: false, model: before });
  });
});

describe('Delete view on a view that another editor has selected or open', () => {
  let server: RoomServer | undefined;
  /** What Ben's model said of the office before his attempts. */
  let before: Record<string, string> = {};
  /** What Ben's attempt gave while Ana had the view selected in her model tree. */
  let whileSelected: Attempt | undefined;
  /** The question that Ben's page asked while Ana had the view open with nothing selected, and what his "Cancel" left. */
  const whileOpen = { question: { title: '', text: [] as string[], buttons: [] as string[] }, told: ['not asked'], view: '' };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Open view', 'Ana');
    const office = await drawOffice(ana);
    const ben = await join(server, room, 'Ben');
    await ben.locator(shapeOf(office.spare)).waitFor({ state: 'visible' });
    await recordMessages(ben);
    before = await officeIn(ben, office);

    const viewRow = (page: Page) => page.locator(`model-explorer .row[data-kind="view"][data-iri="${office.second}"]`);
    const deleteView = async () => {
      await viewRow(ben).click({ button: 'right' });
      await ben.locator('model-explorer .menu button[data-action="delete-view"]').click();
    };

    // Ana selects the second view in her model tree, and does not open it.
    await viewRow(ana).click();
    await received(ben, [office.second], office.view);
    whileSelected = await attempt(ben, office, deleteView);

    // Ana opens the second view and selects nothing in it.
    await viewRow(ana).dblclick();
    await until(() => ana.evaluate((view) => (window as any).__LA_GRAM_APP__.session.activeViewIri === view, office.second), 'Ana’s page to open the second view');
    await selectNothing(ana);
    await received(ben, [], office.second);
    await told(ben);
    await deleteView();
    const dialog = ben.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    whileOpen.question = await readDialog(dialog);
    await dialog.locator('.la-dialog-footer .la-button', { hasText: 'Cancel' }).click();
    await dialog.waitFor({ state: 'detached' });
    whileOpen.told = await told(ben);
    whileOpen.view = (await officeIn(ben, office))['Deployment']!;
  }, 240_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('is refused while the other editor has the view selected, and says who has it selected', () => {
    expect(whileSelected).toEqual({ told: ['Ana has "Deployment" selected.'], asking: false, model: before });
  });

  it('asks while the other editor has the view open, and names that editor in the question', () => {
    expect(whileOpen.question).toEqual({
      title: 'Delete view',
      text: ['Delete the view "Deployment"? Ana has it open. The elements and relationships it shows stay in the model.'],
      buttons: ['Cancel', 'Delete view'],
    });
  });

  it('keeps the view when the editor answers “Cancel”, without a message', () => {
    expect(whileOpen.told).toEqual([]);
    expect(whileOpen.view).toBe('a view');
  });
});

describe('joining a room whose model uses another metamodel than the page loaded', () => {
  let server: RoomServer | undefined;
  /** The metamodels that Ana's page has loaded, and what Ben's model declares and his page has loaded after he joined. */
  const seen = { anaLoaded: [] as string[], benDeclared: [] as string[], benLoaded: [] as string[] };
  /** The same of Ben's page after Ana added a metamodel, and whether his page said so. */
  const followed = { declared: [] as string[], loaded: [] as string[], told: false };

  beforeAll(async () => {
    server = await newRoomServer();
    // Ana starts the room with ArchiMate 3.2 in place of the default, ArchiMate 4.
    const { page: ana, room } = await create(server, 'ArchiMate 3', 'Ana', `&metamodel=${encodeURIComponent(ARCHIMATE_3)}`);
    const page = await join(server, room, 'Ben');
    // Loading a metamodel takes a moment. Give Ben's page ten seconds before reading what it has loaded.
    await until(async () => (await model(page)).loaded.includes(ARCHIMATE_3), 'the metamodel', 10_000).catch(() => undefined);
    const now = await model(page);
    seen.anaLoaded = (await model(ana)).loaded;
    seen.benDeclared = now.declared;
    seen.benLoaded = now.loaded;

    await ana.evaluate((iri) => (window as any).__LA_GRAM_APP__.loadMetamodel(iri), BASIC);
    await until(async () => (await model(page)).loaded.includes(BASIC), 'the second metamodel', 10_000).catch(() => undefined);
    followed.told = await appears(page.locator('.la-toast', { hasText: 'Somebody in the room changed the model\'s metamodels.' }));
    const later = await model(page);
    followed.declared = later.declared.sort();
    followed.loaded = later.loaded.sort();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('gives the page the room’s model, which declares the metamodel that the room was started with', () => {
    expect(seen.anaLoaded).toEqual([ARCHIMATE_3]);
    expect(seen.benDeclared).toEqual([ARCHIMATE_3]);
  });

  it('loads the metamodel that the room’s model declares, in place of its own', () => {
    expect(seen.benLoaded).toEqual([ARCHIMATE_3]);
  });

  it('loads a metamodel that somebody else adds to the room’s model, and says so', () => {
    expect(followed).toEqual({ declared: [ARCHIMATE_3, BASIC], loaded: [ARCHIMATE_3, BASIC], told: true });
  });
});

describe('joining a room whose model has no view', () => {
  let server: RoomServer | undefined;
  /** What each page shows in place of a view: the notice, or the name of the view that is open. */
  const seen = { atFirst: {}, afterDrag: {}, afterView: {} } as Record<'atFirst' | 'afterDrag' | 'afterView', { ana?: string; ben?: string }>;
  /** The actors of the room's model after one was dragged from the palette while there was no view. */
  let actors: string[] = [];
  /** Whether an actor that Ana made in her new diagram is drawn in Ben's page. */
  let drawnForBen = false;

  /** Returns the text of the notice if the page shows it, otherwise the name of the view that is open. */
  async function inPlaceOfView(page: Page): Promise<string> {
    const notice = page.locator('.la-no-view > p');
    if (await notice.isVisible()) return notice.innerText();
    return page.evaluate(() => {
      const open = (window as any).__LA_GRAM_UI__.panes()[0].viewIri as string | undefined;
      return open ? ((window as any).__LA_GRAM_APP__.components.viewManager.getView(open)?.label ?? 'a view that is gone') : 'nothing';
    });
  }

  beforeAll(async () => {
    const started = await serverWithRoom('No view', SHOP);
    server = started.server;
    const ana = await join(server, started.room, 'Ana');
    const ben = await join(server, started.room, 'Ben');
    const both = async () => ({ ana: await inPlaceOfView(ana), ben: await inPlaceOfView(ben) });
    seen.atFirst = await both();

    await dragActor(ana, 300, 200);
    actors = (await model(ana)).actors;
    seen.afterDrag = await both();

    await ana.locator('.la-no-view button').click();
    const confirm = ana.locator('.la-dialog .la-button.primary');
    await ana.locator('.la-dialog input.la-input').fill('Landscape');
    await confirm.click();
    // The next dialog offers the viewpoints, with none chosen.
    await ana.locator('.la-dialog .la-choice-list').waitFor({ state: 'visible' });
    await confirm.click();
    await until(async () => (await inPlaceOfView(ben)) === 'Landscape', 'Ben’s page to open Ana’s diagram');
    seen.afterView = await both();
    const made = await dropActor(ana, 300, 200);
    drawnForBen = await appears(ben.locator(shapeOf(made)), 15_000);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('shows a notice in place of a view, and makes none', () => {
    const notice = 'This model has no view. Create a diagram to start drawing.';
    expect(seen.atFirst).toEqual({ ana: notice, ben: notice });
  });

  it('makes nothing of an actor that is dragged from the palette, which would belong to no view', () => {
    expect(actors).toEqual([CLERK]);
    expect(seen.afterDrag).toEqual(seen.atFirst);
  });

  it('opens the first diagram that anybody makes, in every page', () => {
    expect(seen.afterView).toEqual({ ana: 'Landscape', ben: 'Landscape' });
    expect(drawnForBen).toBe(true);
  });
});

describe('joining a room that does not say what its model is', () => {
  const lines = SHOP.filter((line) => !line.includes(`<${MODEL}>`)).sort();
  let server: RoomServer | undefined;
  /** What the page's dialog says, and whether the page is covered or connected after the dialog. */
  let said = '';
  const after = { covered: true, connected: true };
  /** The actors of the page's model after one more was made in it, and the lines of the room's file then. */
  let copied: string[] = [];
  let made = '';
  let saved: string[] = [];

  beforeAll(async () => {
    const started = await serverWithRoom('Parts', lines);
    server = started.server;
    const { page } = await openPage(`room=${started.room}&ws=ws://127.0.0.1:${server.port}&user=Ben`);
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    said = await dialog.innerText();
    await dialog.locator('.la-button.primary').click();
    after.covered = await page.locator('.la-busy').isVisible();
    after.connected = await connected(page);
    made = await dropActor(page, 300, 200);
    copied = (await model(page)).actors.sort();
    await closePages();
    await server.stop();
    const file = await readFile(path.join(server.dataDir, started.room, 'model.nt'), 'utf8');
    saved = file.split('\n').filter(Boolean).map((line) => line.replace(/ \.$/, '')).sort();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('leaves the room and says why', () => {
    expect(said).toContain('Left the room');
    expect(said).toContain('The room "Parts" does not say what its model is');
    expect(after).toEqual({ covered: false, connected: false });
  });

  it('keeps what the room holds as a copy, whose changes do not reach the room', () => {
    expect(copied).toEqual([CLERK, made].sort());
    expect(saved).toEqual(lines);
  });
});

describe('joining a room on a server that does not answer', () => {
  let silent: Server | undefined;
  const sockets = new Set<Socket>();
  let port = 0;
  /** What the page says while it is covered, once it has waited for a while. */
  let said = '';
  /** The IRI of the page's model before and after the person cancels, and the actors made in it afterwards. */
  const iri = { before: '', after: '' };
  let actors: string[] = [];
  let made = '';

  beforeAll(async () => {
    // It accepts connections and never says anything.
    silent = createServer((socket) => sockets.add(socket.on('error', () => undefined)));
    await new Promise<void>((resolve) => silent!.listen(0, '127.0.0.1', resolve));
    port = (silent.address() as AddressInfo).port;
    const { page } = await openPage(`room=${newRoomId()}&ws=ws://127.0.0.1:${port}&user=Ben`);
    iri.before = (await model(page)).iri;
    const cover = page.locator('.la-busy-text');
    await until(async () => (await cover.innerText()) !== 'Joining the room…', 'the page to say that the server has not answered');
    said = await cover.innerText();
    await page.locator('.la-busy .la-button', { hasText: 'Cancel' }).click();
    await page.locator('.la-busy').waitFor({ state: 'detached' });
    made = await dropActor(page, 300, 200);
    const now = await model(page);
    iri.after = now.iri;
    actors = now.actors;
  }, 180_000);

  afterAll(async () => {
    await closePages();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent?.close(resolve));
  }, 60_000);

  it('covers the page, and says after a while which server has not answered', () => {
    expect(said).toBe(`The server at ws://127.0.0.1:${port} has not answered yet.`);
  });

  it('gives the page back with its own model when the person cancels', () => {
    expect(iri.after).toBe(iri.before);
    expect(actors).toEqual([made]);
  });
});

describe('opening a page whose "ws" is not the address of a server', () => {
  let dialog: Awaited<ReturnType<typeof readDialog>>;
  /** Whether the toolbar shows the button *Share*, which is there only outside a room, once the dialog is closed. */
  let outside = false;
  /** Number of covers over the window then. */
  let covers = -1;

  beforeAll(async () => {
    const { page } = await openPage(`room=${newRoomId()}&ws=localhost:1234&user=Ben`);
    const shown = page.locator('.la-dialog');
    await shown.waitFor({ state: 'visible' });
    dialog = await readDialog(shown);
    await shown.locator('.la-dialog-footer .la-button').click();
    await shown.waitFor({ state: 'detached' });
    outside = (await page.locator(SHARE).isVisible()) && (await page.locator(ROOM).count()) === 0;
    covers = await page.locator('.la-busy').count();
  }, 60_000);

  afterAll(closePages, 60_000);

  it('says so in a dialog, instead of waiting for an answer', () => {
    expect(dialog).toEqual({
      title: 'Cannot join the room',
      text: [
        '"localhost:1234" is not the address of a collaboration server. The address has to start with ws:// or wss://, as in wss://collab.example.org.',
        'Check "ws" in the address of this page.',
      ],
      buttons: ['Close'],
    });
  });

  it('leaves the page outside a room, with nothing over it', () => {
    expect(outside).toBe(true);
    expect(covers).toBe(0);
  });
});

describe('a page on https:// whose browser does not let it connect to the server', () => {
  /** The site that the pages are opened on. The test answers every request to it with the files of the build. */
  const SITE = 'https://app.example.org';
  const COLLAB = 'ws://collab.example.org';
  /** What the page says when it is to use the server at `address`. */
  const sentences = (address: string) => [
    `The browser does not let this page connect to the collaboration server at ${address}.`,
    'This page was opened over https://, so it needs a server whose address starts with wss://.',
    'Name such a server with "ws" in the address of this page, as in ws=wss://collab.example.org.',
  ];
  type Dialog = Awaited<ReturnType<typeof readDialog>>;
  /** What the page said that was to join a room on another computer, on a site without a security policy. */
  let joining: Dialog;
  /** What the page said at each *Share*, on a site with the security policy that HOSTING.md gives. */
  const sharing: Dialog[] = [];
  /** The toolbar's buttons for rooms after the last dialog, by page: whether *Share* is there, and the room's button. */
  const buttons: Array<{ share: boolean; room: number }> = [];

  /** Opens la-gram on the site, whose pages have the Content-Security-Policy `policy`, if it is given. */
  async function openOnSite(query: string, policy?: string): Promise<Page> {
    const session = await openSession();
    sessions.push(session);
    await session.context.route(`${SITE}/**`, async (route) => {
      const response = await route.fetch({ url: `${web.baseUrl}${new URL(route.request().url()).pathname}` });
      await route.fulfill({ response, headers: { ...response.headers(), ...(policy ? { 'content-security-policy': policy } : {}) } });
    });
    await session.page.goto(`${SITE}/index.html?assets=offline&${query}`, { waitUntil: 'load' });
    await waitForAppReady(session.page);
    return session.page;
  }

  const readButtons = async (page: Page) => ({ share: await page.locator(SHARE).isVisible(), room: await page.locator(ROOM).count() });

  beforeAll(async () => {
    const policy = /^default-src .+$/m.exec(await readFile(path.join(PROJECT_ROOT, 'HOSTING.md'), 'utf8'))![0];
    await Promise.all([
      (async () => {
        const page = await openOnSite(`room=${newRoomId()}&ws=${COLLAB}&user=Ben`);
        joining = await readAndClose(page);
        buttons.push(await readButtons(page));
      })(),
      (async () => {
        const page = await openOnSite('user=Ana', policy);
        // Twice, because a person may try again, and the browser refuses the second time too.
        for (const name of ['Web shop', 'Web shop, again']) {
          await page.locator(SHARE).click();
          await answerPrompt(page, name);
          sharing.push(await readAndClose(page));
        }
        buttons.push(await readButtons(page));
      })(),
    ]);
  }, 60_000);

  afterAll(closePages, 60_000);

  it('says so in a dialog when the page is to join a room', () => {
    expect(joining).toEqual({ title: 'Cannot join the room', text: sentences(COLLAB), buttons: ['Close'] });
  });

  it('says so in a dialog at each “Share”', () => {
    const dialog = { title: 'Cannot share the model', text: sentences('ws://localhost:1234'), buttons: ['Close'] };
    expect(sharing).toEqual([dialog, dialog]);
  });

  it('leaves both pages outside a room', () => {
    expect(buttons).toEqual([
      { share: true, room: 0 },
      { share: true, room: 0 },
    ]);
  });
});

describe('a site that names a server for its rooms in la-gram.config.json', () => {
  const PAGE_ABOUT_ROOMS = 'https://example.org/rooms';
  const NOTICE = `Rooms here are for trying la-gram. ${PAGE_ABOUT_ROOMS} says who keeps them.`;
  let server: RoomServer | undefined;
  /** What *Share this model* says to Ana above the field, and what Enter does on the link in it. */
  const sharing = { text: [] as string[], opened: '', stillAsks: false };
  /** The id of Ana's room, her address once the room is there, and the address that she passes on. */
  const room = { id: '', address: '', invitation: '' };
  /** What "Room details…" shows in Ben's page. */
  const details = { rows: [] as string[], text: [] as string[] };
  /** The element that Ben makes in the room, and the elements that Ana's page has then. */
  const actors = { made: '', seen: [] as string[] };
  /** What *Share this model* says to somebody whose address names another server than the site's. */
  let elsewhere: string[] = [];

  /** Opens la-gram on the site, with the site's settings file and no setting made in the browser. */
  async function openOnSite(query: string): Promise<Page> {
    const session = await openSession();
    sessions.push(session);
    const rooms = { server: `ws://127.0.0.1:${server!.port}`, notice: [NOTICE] };
    await session.context.route('**/la-gram.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ rooms }) }));
    await session.context.route(`${PAGE_ABOUT_ROOMS}**`, (route) => route.fulfill({ contentType: 'text/plain', body: 'About the rooms' }));
    await session.page.goto(`${web.baseUrl}/index.html?assets=offline&${query}`, { waitUntil: 'load' });
    await waitForAppReady(session.page);
    return session.page;
  }

  /** Opens "Room details…" in the page, and returns the open dialog. */
  async function openDetails(page: Page): Promise<Locator> {
    await chooseInRoomMenu(page, 'room-details');
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    return dialog;
  }

  beforeAll(async () => {
    server = await newRoomServer();
    const ana = await openOnSite('user=Ana');
    await ana.locator(SHARE).click();
    const field = ana.locator('.la-dialog input.la-input');
    await field.waitFor({ state: 'visible' });
    sharing.text = await ana.locator('.la-dialog-body p').allInnerTexts();
    // Ana goes from the field back to the link, and reads the page before she decides.
    const opened = ana.context().waitForEvent('page');
    await ana.keyboard.press('Shift+Tab');
    await ana.keyboard.press('Enter');
    const about = await opened;
    await about.waitForLoadState();
    sharing.opened = about.url();
    await about.close();
    sharing.stillAsks = (await field.isVisible()) && (await roomOf(ana)) === undefined;

    await answerPrompt(ana, 'Web shop');
    await until(async () => (room.id = (await roomOf(ana)) ?? '') !== '', 'Ana’s room', 30_000);
    room.address = ana.url();
    const shown = await openDetails(ana);
    room.invitation = (await shown.innerText()).split('\n').find((line) => line.trim().startsWith(web.baseUrl))?.trim() ?? '';
    await shown.locator('.la-button.primary').click();

    const ben = await openOnSite(`${new URL(room.invitation).searchParams}&user=Ben`);
    await until(() => exchanged(ben, server!, room.id), 'Ben to be in Ana’s room', 30_000);
    const seenByBen = await openDetails(ben);
    details.rows = await seenByBen.locator('.la-details-rows td').allInnerTexts();
    details.text = await seenByBen.locator('.la-details-text').allInnerTexts();
    await seenByBen.locator('.la-button.primary').click();
    actors.made = await dropActor(ben, 300, 200);
    await until(async () => (actors.seen = (await model(ana)).actors).length > 0, 'Ben’s element to reach Ana’s page');

    const other = await openOnSite(`ws=ws://localhost:${server.port}`);
    await other.locator(SHARE).click();
    await other.locator('.la-dialog input.la-input').waitFor({ state: 'visible' });
    elsewhere = await other.locator('.la-dialog-body p').allInnerTexts();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('tells the person about the server before the model is shared, and Enter on the link there opens the page', () => {
    expect(sharing).toEqual({ text: [NOTICE], opened: PAGE_ABOUT_ROOMS, stillAsks: true });
  });

  it('creates the room on that server, and leaves the server out of the addresses', () => {
    expect(new URL(room.address).search).toBe(`?assets=offline&user=Ana&room=${room.id}`);
    expect(room.invitation).toBe(`${web.baseUrl}/index.html?room=${room.id}`);
  });

  it('lets a person who opens that address on the site into the room', () => {
    expect(actors.seen).toEqual([actors.made]);
  });

  it('tells everybody in the room about the server in “Room details…”', () => {
    expect(details.rows.slice(0, 4)).toEqual(['Room', 'Web shop', 'Server', `ws://127.0.0.1:${server!.port}`]);
    expect(details.text.slice(0, 2)).toEqual([NOTICE, 'The others see you as Ben.']);
  });

  it('names the server of the page’s address before the model is shared, when that is another one', () => {
    expect(elsewhere).toEqual([`The model goes to the server at localhost:${server!.port}, which the address of this page names.`]);
  });
});

describe('a server that takes one room, and no model larger than the one of a new page', () => {
  type Dialog = Awaited<ReturnType<typeof readDialog>>;
  let server: RoomServer | undefined;
  /** Number of triples in the model of a page that has just been opened. The server takes no more. */
  let most = 0;
  /** What *Share* says to Ana, whose model has one actor, and the number of triples in that model. */
  const refused = { dialog: undefined as Dialog | undefined, triples: 0 };
  /** The room's button in both pages once Ana has made an actor in the room, and the number of triples then. */
  const grown = { buttons: [] as Array<Awaited<ReturnType<typeof roomButton>>>, triples: 0 };
  /** What the tooltip of the room's button says to Ben once Ana has undone that. */
  let undone = '';
  /** What *Share* says to Cleo while Ana's room is on the server. */
  let oneMore: Dialog | undefined;

  /** Returns the number of triples in the page's model. */
  const triplesIn = (page: Page) => page.evaluate(() => (window as any).__LA_GRAM_APP__.components.store.modelSize() as number);

  /** Chooses *Share* in the page, and gives the room a name. */
  async function share(page: Page, name: string): Promise<void> {
    await page.locator(SHARE).click();
    await answerPrompt(page, name);
  }

  /** Makes an actor in the page, and returns the number of triples in the model then. */
  async function grow(page: Page): Promise<number> {
    await dropActor(page, 300, 200);
    return triplesIn(page);
  }

  beforeAll(async () => {
    most = await triplesIn((await openPage('user=Nobody')).page);
    server = await newRoomServer({ MAX_TRIPLES: String(most), MAX_ROOMS: '1' });
    const query = `ws=ws://127.0.0.1:${server.port}`;
    const { page: ana } = await openPage(`${query}&user=Ana`);
    refused.triples = await grow(ana);
    await share(ana, 'Web shop');
    refused.dialog = await readAndClose(ana);

    // Without the actor, the server takes the model.
    await ana.locator(UNDO).click();
    await until(async () => (await triplesIn(ana)) === most, 'Ana’s actor to be gone');
    await share(ana, 'Web shop');
    let room: string | undefined;
    await until(async () => (room = await roomOf(ana)) !== undefined, 'Ana’s room', 30_000);
    const ben = await join(server, room!, 'Ben');

    grown.triples = await grow(ana);
    const both = () => Promise.all([ana, ben].map(roomButton));
    await until(async () => (await both()).every(({ text }) => text.includes('not saved')), 'both pages to say that the room is not saved');
    grown.buttons = await both();

    const { page: cleo } = await openPage(`${query}&user=Cleo`);
    await share(cleo, 'Stock');
    oneMore = await readAndClose(cleo);

    await ana.locator(UNDO).click();
    await until(async () => !(await roomButton(ben)).text.includes('not saved'), 'Ben’s page to say that the room is saved again');
    undone = (await roomButton(ben)).title;
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('refuses to share a larger model, and the page shows the reason in the server’s words', () => {
    expect(refused.triples).toBeGreaterThan(most);
    expect(refused.dialog).toEqual({
      title: 'Cannot share the model',
      text: [
        `The server at ws://127.0.0.1:${server!.port} gives this reason:`,
        `The model has ${refused.triples} triples, and this server takes ${most} at most.`,
      ],
      buttons: ['Close'],
    });
  });

  it('does not save the room once its model has grown larger, and says why to everybody in the room', () => {
    const reason =
      `The model has ${grown.triples} triples, and this server takes ${most} at most. ` +
      'The server saves the room once the model is small enough.';
    expect(grown.buttons.map(({ dot, warns, title }) => ({ dot, warns, title: title.replace(/since .+?,/, 'since …,') }))).toEqual(
      ['Ana', 'Ben'].map(() => ({
        dot: 'save-failed',
        warns: true,
        title: `Room "Web shop" — 1 other(s). The server has not saved the room since …, and gives this reason: ${reason}`,
      })),
    );
  });

  it('saves the room again once the change is undone', () => {
    expect(undone).toBe('Room "Web shop" — 1 other(s). Everything is saved on the server.');
  });

  it('refuses a second room', () => {
    expect(oneMore).toEqual({
      title: 'Cannot share the model',
      text: [
        `The server at ws://127.0.0.1:${server!.port} gives this reason:`,
        'This server takes 1 room at most, and it has that many now. Whoever runs the server can delete a room, or allow more rooms.',
      ],
      buttons: ['Close'],
    });
  });
});

describe('two rooms whose names differ only in a character that a file name cannot hold', () => {
  let server: RoomServer | undefined;
  /** The actor made in the room "Review One", and the actors that a page finds in the room "Review_One". */
  let actor = '';
  let found: string[] = [];
  /** The names of the rooms that the server lists, and whether the second room's saved model holds the actor. */
  let listed: string[] = [];
  let actorInSecond = true;

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Review One', 'Ana');
    actor = await dropActor(ana, 300, 200);
    // A room's files are in a folder named after the room's id, so the name cannot make two rooms share them.
    const saved = path.join(server.dataDir, room, 'model.nt');
    await until(async () => (await readFile(saved, 'utf8').catch(() => '')).includes(`<${actor}>`), 'the server to save the room');
    await closePages();

    const second = await create(server, 'Review_One', 'Ben');
    found = (await model(second.page)).actors;
    actorInSecond = holds(await roomTriples(server, second.room), actor, BUSINESS_ACTOR);
    const response = await fetch(`http://127.0.0.1:${server.port}/rooms`);
    listed = ((await response.json()).rooms as Array<{ name: string }>).map((r) => r.name).sort();
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('are two rooms, each with a model of its own', () => {
    expect(actor).not.toBe('');
    expect(found).toEqual([]);
    expect(actorInSecond).toBe(false);
    expect(listed).toEqual(['Review One', 'Review_One']);
  });
});

describe('the toolbar’s ⋯ menu, open in a narrow window while another person joins the room', () => {
  let server: RoomServer | undefined;
  /** Ana's ⋯ menu: whether it is open after Ben has joined, whether Esc closes it then, and whether ⋯ then has the focus. */
  const menu = { openAfterJoin: false, closedByEsc: false, focusOnButton: false };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Review', 'Ana');
    // At this width the toolbar has no room for everything, and offers the rest in ⋯.
    await ana.setViewportSize({ width: 768, height: 900 });
    const more = ana.locator(MORE);
    await more.click();
    const open = ana.locator(MORE_MENU);
    await open.waitFor({ state: 'visible' });

    // Ben's initial takes room in Ana's toolbar, so the toolbar works out again what fits in it.
    await join(server, room, 'Ben');
    await until(async () => (await others(ana)).join() === 'Ben', 'Ana’s toolbar to show Ben');
    menu.openAfterJoin = await open.isVisible();

    await ana.keyboard.press('Escape');
    menu.closedByEsc = await open.waitFor({ state: 'detached', timeout: 3_000 }).then(
      () => true,
      () => false,
    );
    menu.focusOnButton = await more.evaluate((button) => button.matches(':focus'));
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('stays open', () => {
    expect(menu.openAfterJoin).toBe(true);
  });

  it('closes with Esc, which puts the keyboard focus back on ⋯', () => {
    expect(menu.closedByEsc).toBe(true);
    expect(menu.focusOnButton).toBe(true);
  });
});

describe('the room’s menu', () => {
  let server: RoomServer | undefined;
  /** The address that opens Ana's room. */
  let address = '';
  /** Ana's page: the toolbar's button, the entries of its menu, and whether the menu is drawn inside the window. */
  const menu = { button: '', entries: [] as string[], inWindow: false };
  /** What "Room details…" shows in Ana's page. */
  const details = { title: '', rows: [] as string[], text: [] as string[] };
  /** The clipboard after each way of copying the address, and what la-gram said. */
  const copied = { fromMenu: '', said: '', fromDetails: '', saidInDetails: '' };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Review', 'Ana');
    await join(server, room, 'Ben');
    address = addressOf(ana, server, room);
    await until(async () => (await others(ana)).join() === 'Ben', 'Ana’s toolbar to show Ben');
    await ana.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(ana.url()).origin });

    const button = ana.locator(ROOM);
    menu.button = (await button.innerText()).replace(/\s+/g, ' ').trim();
    await button.click();
    const open = ana.locator(ROOM_MENU);
    await open.waitFor({ state: 'visible' });
    menu.entries = (await open.locator('button').allInnerTexts()).map((entry) => entry.trim());
    const box = (await open.boundingBox())!;
    menu.inWindow = box.x >= 0 && box.x + box.width <= ana.viewportSize()!.width;

    // "Copy address", from the menu that is open.
    await open.locator('button[data-command="copy-room-address"]').click();
    copied.said = await message(ana, 'is copied');
    copied.fromMenu = await ana.evaluate(() => navigator.clipboard.readText());

    // "Room details…", and the button in it that copies the address.
    await ana.evaluate(() => navigator.clipboard.writeText(''));
    await chooseInRoomMenu(ana, 'room-details');
    const dialog = ana.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    details.title = await dialog.locator('.la-dialog-title').innerText();
    details.rows = await dialog.locator('.la-details-rows td').allInnerTexts();
    details.text = await dialog.locator('.la-details-text').allInnerTexts();
    await dialog.locator('.la-button', { hasText: 'Copy address' }).click();
    // The message of the menu's command, which is still shown, has the word too.
    copied.saidInDetails = await message(ana, /^Copied$/);
    copied.fromDetails = await ana.evaluate(() => navigator.clipboard.readText());
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('opens under the room’s name, inside the window, with its four entries', () => {
    expect(menu).toEqual({
      button: 'Review B ▾',
      entries: ['Room details…', 'Copy address', 'Leave the room', 'Delete the room…'],
      inWindow: true,
    });
  });

  it('copies the room’s address with “Copy address”, and says so', () => {
    expect(copied.fromMenu).toBe(address);
    expect(copied.said).toBe("The room's address is copied. Whoever opens it joins the room.");
  });

  it('shows the room, the person’s name in it and the room’s address in “Room details…”', () => {
    expect(details.title).toBe('Room details');
    expect(details.rows).toEqual(['Room', 'Review', 'Server', `ws://127.0.0.1:${server!.port}`, 'Status', 'Everything is saved on the server.']);
    expect(details.text).toEqual(['The others see you as Ana.', 'Whoever opens this address joins the room:', address]);
  });

  it('copies the room’s address with the button of “Room details…”', () => {
    expect(copied.fromDetails).toBe(address);
    expect(copied.saidInDetails).toBe('Copied');
  });
});

describe('Leave the room', () => {
  let server: RoomServer | undefined;
  /** The ids of the room that Ben leaves, and of the room that he then makes of his copy. */
  const rooms = { first: '', second: '' };
  /**
   * Ben's page after the command: what it said, the parameters of its address, its button, whether it is connected,
   * and the kind of question that the browser asked when the page was reloaded with a change of Ben's in it.
   */
  const left = { said: '', parameters: [] as string[][], button: '', connected: true, askedOnReload: '' };
  /** Ben's model and its actors, before he leaves and afterwards. */
  let before: { iri: string; actors: string[] };
  let after: { iri: string; actors: string[] };
  /** The actor that each makes after Ben has left, and where the two actors are then. */
  const made = { ana: '', ben: '' };
  const held = { room: '', ana: [] as string[], ben: [] as string[], bensRoom: '' };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Review', 'Ana');
    rooms.first = room;
    const first = await dropActor(ana, 300, 200);
    const ben = await join(server, room, 'Ben');
    await until(async () => (await model(ben)).actors.includes(first), 'Ben to have the room’s actor');
    await until(async () => (await others(ana)).join() === 'Ben', 'Ana’s toolbar to show Ben');
    const was = await model(ben);
    before = { iri: was.iri, actors: was.actors };

    await chooseInRoomMenu(ben, 'leave-room');
    left.said = await message(ben, 'You left the room');
    left.parameters = await ben.evaluate(() => [...new URL(window.location.href).searchParams]);
    left.button = (await ben.locator('app-toolbar button.collab').innerText()).trim();
    left.connected = await connected(ben);
    await until(async () => (await others(ana)).length === 0, 'Ana’s toolbar to show nobody');
    const now = await model(ben);
    after = { iri: now.iri, actors: now.actors };

    // Each makes an actor. Ben made his first, so it would be in the room before Ana's if his page still sent changes.
    made.ben = await dropActor(ben, 500, 300);
    made.ana = await dropActor(ana, 500, 300);
    await until(async () => holds(await roomTriples(server!, room), made.ana, BUSINESS_ACTOR), 'the room to hold Ana’s new actor', 30_000);
    held.room = await roomTriples(server, room);
    held.ana = (await model(ana)).actors;
    held.ben = (await model(ben)).actors;

    // Ben reloads the page. The room no longer holds what he changes, so the browser asks first, and Ben stays.
    const asked = new Promise<string>((resolve) => {
      ben.once('dialog', (dialog) => {
        resolve(dialog.type());
        void dialog.dismiss();
      });
    });
    // The reload never happens, so its promise is not awaited.
    void ben.reload().catch(() => undefined);
    left.askedOnReload = await Promise.race([asked, new Promise<string>((resolve) => setTimeout(() => resolve('nothing'), 10_000))]);

    // Ben shares his copy. The address still names the server, so the new room is on it.
    await ben.locator(SHARE).click();
    await answerPrompt(ben, 'Copy of the review');
    await until(async () => (rooms.second = (await roomOf(ben)) ?? '') !== '', 'the room of Ben’s copy', 30_000);
    await until(() => exchanged(ben, server!, rooms.second), 'Ben to be in the room of his copy', 30_000);
    held.bensRoom = await roomTriples(server, rooms.second);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('says that the window keeps the model as a copy', () => {
    expect(left.said).toBe('You left the room "Review". This window keeps the model as a copy of your own, and what you change in it stays here.');
  });

  it('takes the room out of the address, and leaves the server in it', () => {
    expect(left.parameters).toEqual([
      ['assets', 'offline'],
      ['ws', `ws://127.0.0.1:${server!.port}`],
      ['user', 'Ben'],
    ]);
  });

  it('shows Share again, in a window that is connected to no room', () => {
    expect(left.button).toBe('Share');
    expect(left.connected).toBe(false);
  });

  it('keeps the room’s model in the window as it was', () => {
    expect(before.actors).toHaveLength(1);
    expect(after).toEqual(before);
  });

  it('keeps what the window changes afterwards out of the room, and what the room changes out of the window', () => {
    expect(holds(held.room, made.ben, BUSINESS_ACTOR)).toBe(false);
    expect(held.ana).not.toContain(made.ben);
    expect(held.ben).toContain(made.ben);
    expect(held.ben).not.toContain(made.ana);
  });

  it('asks before the page is reloaded, once the copy has a change of its own', () => {
    expect(left.askedOnReload).toBe('beforeunload');
  });

  it('lets the window share its copy as a room of its own, on the same server', () => {
    expect(rooms.second).not.toBe(rooms.first);
    expect(holds(held.bensRoom, made.ben, BUSINESS_ACTOR)).toBe(true);
    expect(holds(held.bensRoom, made.ana, BUSINESS_ACTOR)).toBe(false);
  });
});

describe('Delete the room…', () => {
  let server: RoomServer | undefined;
  /** A server that is set not to delete a room for the people in it. */
  let keeping: RoomServer | undefined;
  let room = '';
  /** The question that Ana's page asked, and whether the room and both pages in it were as before after "Cancel". */
  const question = { title: '', text: [] as string[], buttons: [] as string[], stillInRoom: false };
  /** Ana's page after the deletion: what it said, the parameters of its address, its button, and whether it is connected. */
  const deleted = { said: '', parameters: [] as string[][], button: '', connected: true };
  /** Ben's page after the deletion: the dialog that it showed, the parameters of its address, and its button. */
  const bens = { title: '', text: [] as string[], buttons: [] as string[], parameters: [] as string[][], button: '' };
  /** The actors of each page before the deletion and afterwards. */
  const actors = { before: { ana: [] as string[], ben: [] as string[] }, after: { ana: [] as string[], ben: [] as string[] } };
  /** The status of the server's answer about the room before the deletion and afterwards, and whether the room's folder is left. */
  const onServer = { before: 0, after: 0, folder: true };
  /** The dialog of a page that opened the room's address afterwards. */
  let late: Awaited<ReturnType<typeof readDialog>>;
  /** The entries of the room's menu on the server that is set not to delete a room for the people in it. */
  let entriesWhereKept: string[] = [];

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room: id } = await create(server, 'Review', 'Ana');
    room = id;
    const first = await dropActor(ana, 300, 200);
    const ben = await join(server, room, 'Ben');
    await until(async () => (await model(ben)).actors.includes(first), 'Ben to have the room’s actor');
    await until(async () => (await others(ana)).join() === 'Ben', 'Ana’s toolbar to show Ben');
    await until(async () => holds(await roomTriples(server!, room), first, BUSINESS_ACTOR), 'the room to hold the actor', 30_000);
    actors.before = { ana: (await model(ana)).actors, ben: (await model(ben)).actors };
    const answered = async () => (await fetch(`http://127.0.0.1:${server!.port}/rooms/${room}`)).status;
    onServer.before = await answered();

    // Ana chooses "Delete the room…". la-gram asks first, and Ana cancels.
    await chooseInRoomMenu(ana, 'delete-room');
    const sure = ana.locator('.la-dialog');
    await sure.waitFor({ state: 'visible' });
    Object.assign(question, await readDialog(sure));
    await sure.locator('.la-button', { hasText: 'Cancel' }).click();
    await sure.waitFor({ state: 'detached' });
    question.stillInRoom = (await roomOf(ana)) === room && (await connected(ana)) && (await connected(ben)) && (await answered()) === 200;

    // Ana chooses it again, and confirms.
    await chooseInRoomMenu(ana, 'delete-room');
    await sure.waitFor({ state: 'visible' });
    await sure.locator('.la-dialog-footer .la-button', { hasText: 'Delete the room' }).click();
    deleted.said = await message(ana, 'is deleted');
    deleted.parameters = await ana.evaluate(() => [...new URL(window.location.href).searchParams]);
    deleted.button = (await ana.locator('app-toolbar button.collab').innerText()).trim();
    deleted.connected = await connected(ana);
    actors.after.ana = (await model(ana)).actors;
    onServer.after = await answered();
    onServer.folder = await stat(path.join(server.dataDir, room)).then(
      () => true,
      () => false,
    );

    // Ben's page says who deleted the room, and what Ben can do with the model that the page keeps.
    const left = ben.locator('.la-dialog.la-dialog-ask');
    await left.waitFor({ state: 'visible', timeout: 30_000 });
    Object.assign(bens, await readDialog(left));
    bens.parameters = await ben.evaluate(() => [...new URL(window.location.href).searchParams]);
    bens.button = (await ben.locator('app-toolbar button.collab').innerText()).trim();
    actors.after.ben = (await model(ben)).actors;

    // Cem opens the room's address afterwards.
    const { page: cem } = await openPage(`room=${room}&ws=ws://127.0.0.1:${server.port}&user=Cem`);
    late = await readAndClose(cem);

    // Dora shares a model on the server that deletes no room for the people in it.
    keeping = await newRoomServer({ DELETABLE_BY: 'nobody' });
    const { page: dora } = await create(keeping, 'Kept', 'Dora');
    await dora.locator(ROOM).click();
    const open = dora.locator(ROOM_MENU);
    await open.waitFor({ state: 'visible' });
    entriesWhereKept = (await open.locator('button').allInnerTexts()).map((entry) => entry.trim());
  }, 240_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
    await discard(keeping);
  }, 60_000);

  it('asks first, names the server that deletes the room, and changes nothing on “Cancel”', () => {
    expect(question).toEqual({
      title: 'Delete the room',
      text: [
        `Delete the room "Review"? The server at 127.0.0.1:${server!.port} deletes the room for everybody, and its address stops working. ` +
          'This cannot be undone. Every window that is in the room keeps the model.',
      ],
      buttons: ['Cancel', 'Delete the room'],
      stillInRoom: true,
    });
  });

  it('deletes the room on the server once that is confirmed', () => {
    expect(onServer).toEqual({ before: 200, after: 404, folder: false });
  });

  it('says so in the window that asked, which shows Share again and has no room in its address', () => {
    expect(deleted).toEqual({
      said: 'The room "Review" is deleted. This window keeps the model as a copy of your own.',
      parameters: [
        ['assets', 'offline'],
        ['ws', `ws://127.0.0.1:${server!.port}`],
        ['user', 'Ana'],
      ],
      button: 'Share',
      connected: false,
    });
  });

  it('tells the other window who deleted the room, and offers to save the model or to share it as a new room', () => {
    expect(bens).toEqual({
      title: 'Left the room',
      text: [
        'Ana deleted the room.',
        'The model is still in this window, which is no longer in the room.',
        'You can save the model as a file, or share it as a new room.',
      ],
      buttons: ['Close', 'Save a copy…', 'Create a new room'],
      parameters: [
        ['assets', 'offline'],
        ['ws', `ws://127.0.0.1:${server!.port}`],
        ['user', 'Ben'],
      ],
      button: 'Share',
    });
  });

  it('leaves the model in both windows as it was', () => {
    expect(actors.before.ana).toHaveLength(1);
    expect(actors.before.ben).toEqual(actors.before.ana);
    expect(actors.after).toEqual(actors.before);
  });

  it('tells whoever opens the room’s address afterwards that the server has no such room', () => {
    expect(late.title).toBe('Cannot join the room');
    expect(late.text[0]).toBe(`The server at ws://127.0.0.1:${server!.port} has no room with the id ${room}. The room may have been deleted.`);
  });

  it('is not in the menu of a room on a server that is set not to delete a room for the people in it', () => {
    expect(entriesWhereKept).toEqual(['Room details…', 'Copy address', 'Leave the room']);
  });
});

describe('the state of a room, as the toolbar shows it and as the page answers when it is closed', () => {
  const SAVED = 'Everything is saved on the server.';
  const OFFLINE = 'No connection to the server. Your changes are kept in this window and sent once the server answers.';
  let server: RoomServer | undefined;
  /** The room's button, and whether the browser would ask before the page closes. */
  type Seen = Awaited<ReturnType<typeof roomButton>> & { asks: boolean };
  /**
   * What Ana's page showed: with everything saved; once the server was stopped; with a change made meanwhile; and
   * after the server was back.
   */
  const seen = {} as Record<'saved' | 'offline' | 'waiting' | 'again', Seen>;
  /** The row "Status" of "Room details…" while everything was saved. */
  let status = '';
  /** The kind of question that the browser asked when the page was reloaded with a change that the server had not got. */
  let askedOnReload = '';
  /** The question of "Leave the room" with that change, and whether the page was still in the room after "Cancel". */
  const leaving = { title: '', text: [] as string[], buttons: [] as string[], stillInRoom: false };

  beforeAll(async () => {
    const look = async (page: Page): Promise<Seen> => ({ ...(await roomButton(page)), asks: await asksBeforeClosing(page) });
    server = await newRoomServer();
    const { page, room } = await create(server, 'Review', 'Ana');
    // Wide enough for the longest note beside the room's name, whatever the fonts of the computer. The page lays its
    // panels out again a few frames after its window has changed, and the canvas is the last of them. A drag from
    // the palette that starts before then starts where the palette was.
    const canvas = page.locator('.la-diagram-host');
    const narrow = (await canvas.boundingBox())!.width;
    await page.setViewportSize({ width: 2200, height: 1000 });
    await until(async () => (await canvas.boundingBox())!.width > narrow, 'the page to lay itself out for the wider window');
    // The page's model has a change since it was opened, so the browser would ask outside a room.
    const first = await dropActor(page, 300, 200);
    await until(async () => holds(await roomTriples(server!, room), first, BUSINESS_ACTOR), 'the room to hold the first actor', 30_000);
    await until(async () => (await roomButton(page)).title.endsWith(SAVED), 'the page to know that the actor is saved');
    seen.saved = await look(page);
    await chooseInRoomMenu(page, 'room-details');
    const details = page.locator('.la-dialog');
    await details.waitFor({ state: 'visible' });
    status = (await details.locator('.la-details-rows td').allInnerTexts()).at(-1) ?? '';
    await details.locator('.la-button.primary').click();
    await details.waitFor({ state: 'detached' });

    await server.stop();
    await until(async () => (await roomButton(page)).dot === 'disconnected', 'the page to notice that the server is gone');
    seen.offline = await look(page);

    const second = await dropActor(page, 500, 300);
    await until(async () => (await roomButton(page)).text.includes('changes not sent'), 'the page to say that a change is not sent');
    seen.waiting = await look(page);

    // Ana reloads the page. The browser asks first, and Ana stays.
    const asked = new Promise<string>((resolve) => {
      page.once('dialog', (dialog) => {
        resolve(dialog.type());
        void dialog.dismiss();
      });
    });
    // The reload never happens, so its promise is not awaited.
    void page.reload().catch(() => undefined);
    askedOnReload = await Promise.race([asked, new Promise<string>((resolve) => setTimeout(() => resolve('nothing'), 10_000))]);

    // Ana chooses "Leave the room". la-gram asks first, and Ana stays.
    await chooseInRoomMenu(page, 'leave-room');
    const question = page.locator('.la-dialog');
    await question.waitFor({ state: 'visible' });
    Object.assign(leaving, await readDialog(question));
    await question.locator('.la-button', { hasText: 'Cancel' }).click();
    await question.waitFor({ state: 'detached' });
    leaving.stillInRoom = (await roomOf(page)) === room && (await page.locator(ROOM).count()) === 1;

    // The page connects again by itself once the server is back, and sends what it kept.
    server = await startRoomServer(server.dataDir, server.port);
    await until(() => connected(page), 'the page to connect again', 60_000);
    await until(async () => holds(await roomTriples(server!, room), second, BUSINESS_ACTOR), 'the room to hold the actor made without a connection', 30_000);
    await until(async () => (await roomButton(page)).title.endsWith(SAVED), 'the page to know that everything is saved');
    seen.again = await look(page);
  }, 240_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('shows the room’s name alone while everything is saved, says so in the tooltip and in “Room details…”, and asks nothing', () => {
    expect(seen.saved).toEqual({ text: 'Review ▾', dot: 'connected', warns: false, title: `Room "Review" — 0 other(s). ${SAVED}`, asks: false });
    expect(status).toBe(SAVED);
  });

  it('says “offline” in red once the server is gone, and still asks nothing, because the server has every change', () => {
    expect(seen.offline).toEqual({ text: 'Review offline ▾', dot: 'disconnected', warns: true, title: `Room "Review". ${OFFLINE}`, asks: false });
  });

  it('says that changes are not sent once the page has one that the server has not got, and asks before the page closes', () => {
    expect(seen.waiting).toEqual({
      text: 'Review offline, changes not sent ▾',
      dot: 'disconnected',
      warns: true,
      title: `Room "Review". ${OFFLINE}`,
      asks: true,
    });
    expect(askedOnReload).toBe('beforeunload');
  });

  it('asks before the page leaves the room with that change, and stays in the room on “Cancel”', () => {
    expect(leaving).toEqual({
      title: 'Leave the room',
      text: ['Your last changes have not reached the room. If you leave now, the room does not get them. This window keeps them, in its copy of the model.'],
      buttons: ['Cancel', 'Leave the room'],
      stillInRoom: true,
    });
  });

  it('sends the change once the server is back, and shows the room’s name alone again', () => {
    expect(seen.again).toEqual(seen.saved);
  });
});

describe('the note beside the room’s name, in windows from 2000 to 800 pixels wide', () => {
  /** The notes that the toolbar is given: of one part, and of two. */
  const NOTES = { 'not saved': ['not saved'], offline: ['offline', 'changes not sent'] } as const;
  /** At one width: the steps that the toolbar took without a note, then with each note what it took and showed. */
  interface Row {
    width: number;
    steps: number;
    cutOff: boolean;
    notes: Record<string, { steps: number; shown: string; named: boolean; cutOff: boolean }>;
  }
  const rows: Row[] = [];

  beforeAll(async () => {
    const { page } = await openPage('');
    for (let width = 2000; width >= 800; width -= 25) {
      await page.setViewportSize({ width, height: 900 });
      rows.push(
        await page.evaluate(
          async ([width, notes]) => {
            const bar = document.querySelector('app-toolbar') as any;
            const show = async (parts?: readonly string[]) => {
              bar.collab = {
                status: parts ? 'disconnected' : 'connected',
                room: 'Shop review',
                peers: [{ name: 'Ben', color: '#1a73e8' }],
                ...(parts ? { note: parts[0] } : {}),
                ...(parts?.[1] ? { noteMore: parts[1] } : {}),
              };
              await bar.updateComplete;
              await bar.fit();
              const button = bar.shadowRoot.querySelector('button.collab') as HTMLElement;
              return {
                steps: bar.steps.length as number,
                shown: button.querySelector('.collab-note')?.textContent ?? '',
                named: getComputedStyle(button.querySelector('.collab-name')!).display !== 'none',
                cutOff: bar.scrollWidth > bar.clientWidth + 1,
              };
            };
            const plain = await show();
            const withNotes: Record<string, Awaited<ReturnType<typeof show>>> = {};
            for (const [name, parts] of Object.entries(notes)) withNotes[name] = await show(parts);
            return { width, steps: plain.steps, cutOff: plain.cutOff, notes: withNotes };
          },
          [width, NOTES] as const,
        ),
      );
    }
  }, 180_000);

  afterAll(closePages, 60_000);

  it('never makes the toolbar give up more than it gives up without a note, and cuts nothing off', () => {
    const differs = rows.filter((row) => row.cutOff || Object.values(row.notes).some((note) => note.steps !== row.steps || note.cutOff));
    expect(differs).toEqual([]);
  });

  it('is shown whole where there is room, without its second part where there is less, and not at all before the room’s name goes', () => {
    const shown = (name: keyof typeof NOTES) => new Set(rows.filter((row) => row.notes[name]!.named).map((row) => row.notes[name]!.shown));
    expect([...shown('offline')].sort()).toEqual(['', 'offline', 'offline, changes not sent']);
    expect([...shown('not saved')].sort()).toEqual(['', 'not saved']);
    // The widest window has room for everything.
    expect(rows[0]!.notes.offline!.shown).toBe('offline, changes not sent');
  });
});

describe('two pages whose changes the server refuses, because the room was started again from its file while they had no connection', () => {
  let server: RoomServer | undefined;
  const rooms = { first: '', second: '' };
  /** The actors: the one that the room had, and the one that each page made while the server was stopped. */
  const actors = { first: '', ana: '', ben: '' };
  /** The dialog as Ana's page showed it first, and the button that had the keyboard focus. */
  const left = { title: '', text: [] as string[], buttons: [] as string[], focused: '' };
  /** The file of "Save a copy…": its name, and whether it holds the actor that Ana made. */
  const copy = { fileName: '', holdsAnasActor: false, dialogCameBack: false };
  /**
   * What Enter did on "Join the room again" after two presses of Tab: the button that had the focus, the question
   * that followed, and whether the first dialog came back after "Cancel".
   */
  const byKeyboard = { focused: '', title: '', text: [] as string[], buttons: [] as string[], dialogCameBack: false };
  /** Ana's page after she joined again: its actors, the room in its address and its button. */
  const joined = { before: [] as string[], actors: [] as string[], room: '', button: '' };
  /** The two rooms on the server at the end. */
  const held = { first: '', second: '' };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Review', 'Ana');
    rooms.first = room;
    actors.first = await dropActor(ana, 300, 200);
    const ben = await join(server, room, 'Ben');
    await until(async () => (await model(ben)).actors.includes(actors.first), 'Ben to have the room’s actor');
    await until(async () => holds(await roomTriples(server!, room), actors.first, BUSINESS_ACTOR), 'the room to hold the first actor', 30_000);

    await server.stop();
    for (const page of [ana, ben]) await until(async () => !(await connected(page)), 'the page to notice that the server is gone');
    actors.ana = await dropActor(ana, 500, 300);
    actors.ben = await dropActor(ben, 600, 250);
    joined.before = (await model(ana)).actors;
    // Without its Yjs state, the server starts the room again from `model.nt`, as a new generation.
    await rm(path.join(server.dataDir, room, 'state.yjs'));
    server = await startRoomServer(server.dataDir, server.port);

    // Ana: the dialog, a copy, the keyboard, and then the room again.
    const dialog = ana.locator('.la-dialog.la-dialog-ask');
    const sure = ana.locator('.la-dialog:not(.la-dialog-ask)');
    await dialog.waitFor({ state: 'visible', timeout: 90_000 });
    Object.assign(left, await readDialog(dialog));
    left.focused = await ana.evaluate(() => document.activeElement?.textContent ?? '');

    const [download] = await Promise.all([ana.waitForEvent('download'), dialog.locator('.la-button', { hasText: 'Save a copy…' }).click()]);
    copy.fileName = download.suggestedFilename();
    // The file writes an element's IRI with a prefix, so look for the part of the IRI that follows the prefix.
    copy.holdsAnasActor = (await readFile((await download.path())!, 'utf8')).includes(`:${actors.ana.slice(actors.ana.lastIndexOf('/') + 1)} `);
    copy.dialogCameBack = await appears(dialog, 10_000);

    await ana.keyboard.press('Tab');
    await ana.keyboard.press('Tab');
    byKeyboard.focused = await ana.evaluate(() => document.activeElement?.textContent ?? '');
    await ana.keyboard.press('Enter');
    await sure.waitFor({ state: 'visible' });
    Object.assign(byKeyboard, await readDialog(sure));
    await sure.locator('.la-button', { hasText: 'Cancel' }).click();
    byKeyboard.dialogCameBack = await appears(dialog, 10_000);

    await dialog.locator('.la-button', { hasText: 'Join the room again' }).click();
    await sure.waitFor({ state: 'visible' });
    await sure.locator('.la-button.primary').click();
    await until(() => exchanged(ana, server!, room), 'Ana to be in the room again', 60_000);
    joined.actors = (await model(ana)).actors;
    joined.room = (await roomOf(ana)) ?? '';
    joined.button = (await roomButton(ana)).text;

    // Ben: a new room with his model.
    const bens = ben.locator('.la-dialog.la-dialog-ask');
    await bens.waitFor({ state: 'visible', timeout: 90_000 });
    await bens.locator('.la-button', { hasText: 'Create a new room' }).click();
    await answerPrompt(ben, 'Second review');
    await until(
      async () => {
        const now = await roomOf(ben);
        if (now && now !== room) rooms.second = now;
        return rooms.second !== '';
      },
      'the room of Ben’s model',
      30_000,
    );
    await until(() => exchanged(ben, server!, rooms.second), 'Ben to be in the room of his model', 30_000);
    held.first = await roomTriples(server, rooms.first);
    held.second = await roomTriples(server, rooms.second);
  }, 300_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('are told that they are out of the room with their changes, and offered three ways on', () => {
    expect(left).toEqual({
      title: 'Left the room',
      text: [
        'The room was replaced on the server, and your latest changes could not go into it.',
        'They are still in this window, which is no longer in the room.',
        'You can save the model with them as a file, share it as a new room, or join the room again without them.',
      ],
      buttons: ['Close', 'Save a copy…', 'Create a new room', 'Join the room again'],
      focused: 'Save a copy…',
    });
  });

  it('save the model with the changes as a file, and are offered the ways on again', () => {
    expect(copy.fileName).toMatch(/\.trig$/);
    expect(copy).toMatchObject({ holdsAnasActor: true, dialogCameBack: true });
  });

  it('choose the answer that has the keyboard focus with Enter, and are asked once more before they join the room again', () => {
    expect(byKeyboard).toEqual({
      focused: 'Join the room again',
      title: 'Join the room again',
      text: [
        "Joining replaces the model in this window with the room's. Your latest changes, which the room does not have, are lost unless you have saved a copy.",
      ],
      buttons: ['Cancel', 'Join the room again'],
      dialogCameBack: true,
    });
  });

  it('join the room again without the changes', () => {
    expect(joined.before.sort()).toEqual([actors.first, actors.ana].sort());
    expect(joined).toMatchObject({ actors: [actors.first], room: rooms.first, button: 'Review ▾' });
  });

  it('create a new room with their model, and leave the first room as it was', () => {
    expect(rooms.second).not.toBe(rooms.first);
    expect([actors.first, actors.ben, actors.ana].map((actor) => holds(held.second, actor, BUSINESS_ACTOR))).toEqual([true, true, false]);
    expect([actors.first, actors.ben, actors.ana].map((actor) => holds(held.first, actor, BUSINESS_ACTOR))).toEqual([true, false, false]);
  });
});

describe('the name that the others in a room see', () => {
  let server: RoomServer | undefined;
  /** How Ana's toolbar names the second person: at first, and once the person has given a name in the settings. */
  const seen = { atFirst: [] as string[], named: [] as string[], initial: '' };
  /** What "Room details…" tells the second person about that name, at both times. */
  const told = { atFirst: '', named: '' };

  /** Returns the sentence of "Room details…" that tells the person under which name the others see them. */
  async function nameInDetails(page: Page): Promise<string> {
    await chooseInRoomMenu(page, 'room-details');
    const dialog = page.locator('.la-dialog');
    await dialog.waitFor({ state: 'visible' });
    const [sentence] = await dialog.locator('.la-details-text').allInnerTexts();
    await dialog.locator('.la-button.primary').click();
    await dialog.waitFor({ state: 'detached' });
    return sentence ?? '';
  }

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Names', 'Ana');
    // The second person opens the room's address as it is passed on, which gives no name.
    const { page: cara } = await openPage(`room=${room}&ws=ws://127.0.0.1:${server.port}`);
    await until(() => exchanged(cara, server!, room), 'the second page to be in the room', 30_000);
    await until(async () => (await others(ana)).length === 1, 'Ana’s toolbar to show the second person');
    seen.atFirst = await others(ana);
    told.atFirst = await nameInDetails(cara);

    // File › Settings… › You › Name.
    await cara.locator('app-toolbar button[data-menu="file"]').click();
    await cara.locator('app-toolbar button[data-command="settings"]').click();
    const settings = cara.locator('.la-dialog');
    await settings.waitFor({ state: 'visible' });
    await settings.locator('.la-form-tab', { hasText: 'You' }).click();
    await settings.locator('input[name="you.name"]').fill('Cara Diaz');
    await settings.locator('.la-button.primary').click();
    await settings.waitFor({ state: 'detached' });

    await until(async () => (await others(ana)).join() === 'Cara Diaz', 'Ana’s toolbar to show the new name');
    seen.named = await others(ana);
    seen.initial = (await ana.locator('app-toolbar button.collab .peer').innerText()).trim();
    told.named = await nameInDetails(cara);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('is “Guest” and three digits for a person about whom la-gram knows nothing, who is told where to give a name', () => {
    expect(seen.atFirst).toEqual([expect.stringMatching(/^Guest \d{3}$/)]);
    expect(told.atFirst).toBe(`The others see you as ${seen.atFirst[0]}. To give your name, choose File › Settings… › You.`);
  });

  it('is the name from File › Settings… › You, as soon as the person gives it', () => {
    expect(seen.named).toEqual(['Cara Diaz']);
    expect(seen.initial).toBe('C');
    expect(told.named).toBe('The others see you as Cara Diaz.');
  });
});

// Two people can change one thing at the same moment: one of them has no connection for a while, or their changes
// cross on the way. The room then holds what neither of them made, such as the new name of an element that is deleted.
// One of the two pages puts that right, and tells its person what was lost and who made the other change (key design
// decision 159).
describe('an element that one person renames without a connection while another person deletes it', () => {
  let server: RoomServer | undefined;
  let proxy: TestProxy | undefined;
  const result = {
    /** What is left of the element: its names in each page, and whether the server's saved model mentions it. */
    left: { ana: ['not read'], ben: ['not read'], server: true },
    /** What Ben's page told him once it had a connection again, and whether that message stays until he closes it. */
    ben: { told: '', stays: false },
    /** What Ana's page told her. */
    ana: ['not read'],
  };

  beforeAll(async () => {
    server = await newRoomServer();
    // Ben's page reaches the server through a proxy, so that his connection alone can be cut.
    proxy = await startProxy(server.port);
    const throughProxy: RoomServer = { port: Number(new URL(proxy.url).port), dataDir: server.dataDir, stop: async () => undefined };
    const { page: ana, room } = await create(server, 'Same moment', 'Ana');
    const ben = await join(throughProxy, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    const actor = await dropActor(ana, 300, 200);
    await selectNothing(ana);
    await delivered(ana, ben, marker);
    await until(async () => (await others(ben)).join() === 'Ana', 'Ben’s toolbar to show Ana');
    await recordMessages(ana);

    proxy.block();
    await until(async () => !(await connected(ben)), 'Ben’s page to notice that it has no connection');
    await rename(ben, actor, 'Clerk');
    // Ana deletes the element from the model with the command on its pad, and confirms.
    await selectAt(ana, shapeOf(actor), await middleOf(ana, actor));
    await ana.locator('.djs-context-pad .context-pad-delete-model').click();
    await ana.locator('.la-dialog .la-button.primary').click();
    await ana.locator('.la-dialog').waitFor({ state: 'detached' });
    await until(async () => !(await roomTriples(server!, room)).includes(`<${actor}>`), 'the server to save the deletion');

    proxy.unblock();
    await until(() => connected(ben), 'Ben’s page to connect again', 60_000);
    result.ben.told = await message(ben, 'While you were offline');
    await delivered(ben, ana, marker);
    await delivered(ana, ben, marker);
    // Once the server has saved the marker's last name, it has saved everything that the pages wrote before it.
    await until(
      async () => JSON.stringify(await namesOnServer(server!, room, marker)) === JSON.stringify(await names(ana, marker)),
      'the server to save what the pages wrote',
    );
    result.left = {
      ana: await names(ana, actor),
      ben: await names(ben, actor),
      server: (await roomTriples(server, room)).includes(`<${actor}>`),
    };
    // An ordinary message leaves the page after four seconds.
    await ben.waitForTimeout(5_000);
    result.ben.stays = await ben.locator('.la-toast.warning.sticky', { hasText: 'While you were offline' }).isVisible();
    result.ana = await told(ana);
  }, 240_000);

  afterAll(async () => {
    await closePages();
    proxy?.close();
    await discard(server);
  }, 60_000);

  it('is deleted in both pages and on the server, with nothing left of its new name', () => {
    expect(result.left).toEqual({ ana: [], ben: [], server: false });
  });

  it('is named to the person who renamed it, with who deleted it, in a message that stays until it is closed', () => {
    expect(result.ben).toEqual({
      told: 'While you were offline, Ana changed something that you changed too, and your change to it was lost: "Clerk" (deleted).',
      stays: true,
    });
  });

  it('is an ordinary change to the person who deleted it, who is told nothing', () => {
    expect(result.ana).toEqual([]);
  });
});

// la-gram writes the date of an edit on the diagram that the edit changed. Two people who each move a box of one diagram
// therefore write two dates on it, and the room keeps the later one. Nobody loses a change with the earlier date, so
// neither page may say that one was lost.
describe('two boxes of one diagram that two people move, one of them without a connection', () => {
  let server: RoomServer | undefined;
  let proxy: TestProxy | undefined;
  const result = {
    /** Where Ben's box and Ana's box are before the moves, and where each of the two has put their own. */
    before: ['not read', 'not read'],
    put: ['not read', 'not read'],
    /** Where each page has the two boxes once both pages have both moves. */
    after: { ana: ['not read'], ben: ['not read'] },
    /** The messages that each page has shown since the connection was cut. */
    told: { ana: ['not read'], ben: ['not read'] },
  };

  beforeAll(async () => {
    server = await newRoomServer();
    // Ben's page reaches the server through a proxy, so that only Ben's connection is cut.
    proxy = await startProxy(server.port);
    const throughProxy: RoomServer = { port: Number(new URL(proxy.url).port), dataDir: server.dataDir, stop: async () => undefined };
    const { page: ana, room } = await create(server, 'Two moves', 'Ana');
    const ben = await join(throughProxy, room, 'Ben');
    const marker = await dropActor(ana, 600, 400);
    const boxes = [await dropActor(ana, 200, 150), await dropActor(ana, 450, 150)] as const;
    const placesIn = (page: Page) => Promise.all(boxes.map((box) => position(page, box)));
    await selectNothing(ana);
    await delivered(ana, ben, marker);
    result.before = await placesIn(ben);
    await recordMessages(ana);
    await recordMessages(ben);

    proxy.block();
    await until(async () => !(await connected(ben)), 'Ben’s page to notice that it has no connection');
    // Ben moves a box first, so Ben's edit has the earlier date.
    await dragBy(ben, await middleOf(ben, boxes[0]), 0, 90);
    await selectNothing(ben);
    await dragBy(ana, await middleOf(ana, boxes[1]), 0, 120);
    await selectNothing(ana);
    result.put = [await position(ben, boxes[0]), await position(ana, boxes[1])];
    // The server takes Ana's changes in the order in which they were made. Once it has saved this name, it has Ana's
    // move, so Ben's page is the one that settles the two edits.
    await setValue(ana, marker, PREF_LABEL, 'Moved');
    await until(async () => (await namesOnServer(server!, room, marker)).includes('Moved'), 'the server to save Ana’s move');

    proxy.unblock();
    await until(() => connected(ben), 'Ben’s page to connect again', 60_000);
    await delivered(ben, ana, marker);
    await delivered(ana, ben, marker);
    result.after = { ana: await placesIn(ana), ben: await placesIn(ben) };
    result.told = { ana: await told(ana), ben: await told(ben) };
  }, 240_000);

  afterAll(async () => {
    await closePages();
    proxy?.close();
    await discard(server);
  }, 60_000);

  it('are both where their person has put them, in both pages', () => {
    expect(result.put[0]).not.toBe(result.before[0]);
    expect(result.put[1]).not.toBe(result.before[1]);
    expect(result.after).toEqual({ ana: result.put, ben: result.put });
  });

  it('are no reason to tell anybody that a change was lost', () => {
    expect(result.told).toEqual({ ana: [], ben: [] });
  });
});

// A drag holds what it began with. A box that is dragged without a click first is selected, and so locked for the
// others, only once it is let go. Until then somebody else can delete its element. Before this was handled, letting go
// of such a drag failed with an error, and the canvas stayed in the drag until Esc.
describe('a box that one person is dragging when another person deletes its element', () => {
  let server: RoomServer | undefined;
  const result = {
    /** What Ben's page told him while he held the box. */
    told: '',
    /** The errors of Ben's page after he let go. */
    errors: ['not read'],
    /** Whether the deleted element's box is still on Ben's canvas. */
    drawn: true,
    /** Where Ben's model has another box before and after he dragged it next. */
    next: { before: '', after: '' },
  };

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Dragged', 'Ana');
    const ben = await join(server, room, 'Ben');
    const benSession = sessions.at(-1)!;
    const marker = await dropActor(ana, 600, 400);
    const actor = await dropActor(ana, 300, 200);
    await selectNothing(ana);
    await delivered(ana, ben, marker);
    await until(async () => (await others(ben)).join() === 'Ana', 'Ben’s toolbar to show Ana');

    // Ben presses on the box and drags it, and holds it there.
    const from = await middleOf(ben, actor);
    await ben.mouse.move(from.x, from.y);
    await ben.mouse.down();
    await ben.mouse.move(from.x + 60, from.y + 40, { steps: 8 });
    await ben.mouse.move(from.x + 120, from.y + 80, { steps: 8 });
    // Ana deletes the element from the model with the command on its pad, and confirms.
    await selectAt(ana, shapeOf(actor), await middleOf(ana, actor));
    await ana.locator('.djs-context-pad .context-pad-delete-model').click();
    await ana.locator('.la-dialog .la-button.primary').click();
    await ana.locator('.la-dialog').waitFor({ state: 'detached' });
    result.told = await message(ben, 'while you were dragging');
    await ben.mouse.up();
    // diagram-js ignores a click that follows the end of a drag by less than 400 ms, so wait before the next one.
    await ben.waitForTimeout(450);
    result.errors = [...benSession.diagnostics.pageErrors, ...benSession.diagnostics.unexpectedConsoleErrors.map((error) => error.text)];
    result.drawn = (await ben.locator(shapeOf(actor)).count()) > 0;

    result.next.before = await position(ben, marker);
    await dragBy(ben, await middleOf(ben, marker), 0, -100);
    await until(async () => (await position(ben, marker)) !== result.next.before, 'the next drag to reach the model');
    result.next.after = await position(ben, marker);
  }, 180_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('is taken out of the drag, and the person who dragged it is told who deleted the element', () => {
    expect(result.told).toBe('Ana deleted "Business Actor" while you were dragging it.');
    expect(result.drawn).toBe(false);
  });

  it('leaves no error when the pointer is let go, and the canvas takes the next drag', () => {
    expect(result.errors).toEqual([]);
    expect(result.next.after).not.toBe(result.next.before);
  });
});

// A diagram that nobody has moved is kept whole in its pane (Req 24.17). What somebody else changes must not move it
// under the eyes of the person who is reading it.
describe('a diagram that a person reads while another person moves a box out of its sight', () => {
  let server: RoomServer | undefined;
  /** What Ben's canvas shows (x, y, scale) as the page opens and after Ana's move, and where the box is by then. */
  const result = { opened: [] as number[], after: [] as number[], place: '', fits: false };

  const shown = (page: Page) =>
    page.evaluate(() => {
      const { x, y, scale } = (window as any).__LA_GRAM_UI__.diagramCanvas.getDiagram().get('canvas').viewbox();
      return [x, y, scale] as number[];
    });

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana, room } = await create(server, 'Read along', 'Ana');
    const near = await dropActor(ana, 300, 200);
    const marker = await dropActor(ana, 500, 200);
    await selectNothing(ana);
    /** Puts the box of the element `iri` at `x`, `y` in Ana's model, which the room sends on. */
    const put = (iri: string, x: number, y: number) =>
      ana.evaluate(([element, left, top]) => {
        const app = (window as any).__LA_GRAM_APP__;
        app.components.viewManager.updateNodeBounds(app.session.activeViewIri, element, { x: left, y: top, width: 120, height: 55 });
        app.components.eventBus.emit('model-changed', { origin: 'test' });
      }, [iri, x, y] as const);
    await put(marker, 2400, 1500);

    const ben = await join(server, room, 'Ben');
    await delivered(ana, ben, marker);
    result.opened = await shown(ben);
    result.fits = await ben.evaluate(() => (window as any).__LA_GRAM_UI__.diagramCanvas.fitsWhole());

    await put(near, -900, 100);
    await delivered(ana, ben, marker);
    await until(async () => (await position(ben, near)) === '-900,100', 'the move to reach Ben');
    result.place = await position(ben, near);
    result.after = await shown(ben);
  }, 120_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('opens whole, smaller than 100 %', () => {
    expect(result.fits).toBe(true);
    expect(result.opened[2]).toBeLessThan(1);
  });

  it('stays where it is', () => {
    expect(result.place).toBe('-900,100');
    expect(result.after).toEqual(result.opened);
  });
});

// A diagram without positions is laid out as its model opens (Req 21.9). A room that is created from the model has the
// positions, so everybody in it sees the same diagram, and joining writes nothing.
describe('a room created from a model whose diagram has no positions', () => {
  let server: RoomServer | undefined;
  const NS = 'https://example.org/unplaced/';
  const placed: Record<'ana' | 'ben', string[]> = { ana: [], ben: [] };
  let before = '';
  let after = '';

  beforeAll(async () => {
    server = await newRoomServer();
    const { page: ana } = await openPage(`ws=ws://127.0.0.1:${server.port}&user=Ana`);
    const parts = ['one', 'two', 'three'];
    const text = [
      '@prefix arch: <https://meta.linked.archi/core#> . @prefix v: <https://meta.linked.archi/core-vis#> .',
      '@prefix skos: <http://www.w3.org/2004/02/skos/core#> . @prefix am: <https://meta.linked.archi/archimate4/onto#> .',
      `<${NS}model> a arch:Model ; skos:prefLabel "Unplaced"@en .`,
      `<${NS}view> a arch:View, arch:Diagram ; arch:inModel <${NS}model> ; skos:prefLabel "Pile"@en .`,
      ...parts.map(
        (id) =>
          `<${NS}${id}> a arch:Element, arch:ModelConcept, am:BusinessActor ; arch:inModel <${NS}model> ; arch:inView <${NS}view> ; skos:prefLabel "${id}"@en .` +
          ` <${NS}node-${id}> a v:ArchNode ; v:view <${NS}view> ; v:archElement <${NS}${id}> .`,
      ),
    ].join('\n');
    await ana.evaluate((t) => (window as any).__LA_GRAM_UI__.openModelText(t, 'unplaced.ttl'), text);
    await ana.locator(SHARE).click();
    await answerPrompt(ana, 'Unplaced');
    let room: string | undefined;
    await until(async () => (room = await roomOf(ana)) !== undefined, 'the room to be created', 30_000);
    await until(() => exchanged(ana, server!, room!), 'Ana to be in the room', 30_000);
    before = await roomTriples(server, room!);

    const ben = await join(server, room!, 'Ben');
    for (const [name, page] of [['ana', ana], ['ben', ben]] as const) {
      placed[name] = await Promise.all(parts.map((id) => position(page, NS + id)));
    }
    after = await roomTriples(server, room!);
  }, 120_000);

  afterAll(async () => {
    await closePages();
    await discard(server);
  }, 60_000);

  it('has a place of its own for each shape, the same for both', () => {
    expect(new Set(placed.ana).size).toBe(3);
    expect(placed.ben).toEqual(placed.ana);
  });

  it('is not changed by a person who joins', () => {
    expect(after).toBe(before);
  });
});

// This case is not about a fault of rooms. It tests how these tests start the room server, which every case above
// relies on.
describe('the room server that these tests start', () => {
  it('starts on another port when another program has taken the port that was free', async () => {
    // The other program listens at 127.0.0.1, which is the address that these tests give the room server, so the two
    // cannot share the port. If the other program listened on every address, macOS would let both start.
    const other = createServer();
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', () => resolve()));
    const taken = (other.address() as AddressInfo).port;
    const ports = [taken];
    let server: RoomServer | undefined;
    try {
      server = await startOnFreePort(await mkdtemp(path.join(tmpdir(), 'la-gram-rooms-')), async () => ports.shift() ?? freePort());
      // The first start was on the taken port, and the server runs on another one.
      expect(ports).toEqual([]);
      expect(server.port).not.toBe(taken);
    } finally {
      await discard(server);
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  }, 60_000);
});
