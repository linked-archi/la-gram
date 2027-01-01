/**
 * Tests how a window of la-gram takes the model of a room that it joins: as it is, whatever the model lacks (key design
 * decision 150), also when `model.nt` has a damaged line (140), and with the metamodels that the model declares (151).
 * Then what the room's menu does (153), how a window has the server delete its room (191), the name that the others
 * see (155), the state of the room that the window shows (156), what la-gram asks before a window leaves a room or
 * after the server has refused it (157), and what a
 * person is told whose change was lost to a change that somebody else made at the same moment (159). Then what a window
 * says when its address cannot lead to a room (146, 166), and when the server refuses it for a reason of its own. Last,
 * the server that the site names for its rooms (Req 19.9).
 * The app, the connection and the collaboration server are the real ones. The toolbar, the canvas, the dialogs, the
 * clipboard and the address bar are stand-ins, so the tests need no DOM.
 *
 * What a person sees of a room is tested in `tests/browser/rooms.spec.ts` and `tests/browser/workbench.spec.ts`.
 */
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataFactory } from 'n3';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { IRI, T, nn, triple, tripleTerm } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { createApp, type App } from '../../app.js';
import type { RoomsConfig } from '../../config.js';
import { startProxy, type TestProxy } from '../../rooms/client/__tests__/proxy.js';
import { startRefusingServer, type RefusingServer } from '../../rooms/client/__tests__/refusing-server.js';
import { INTENTS, PROTOCOL, joinRoom, type RoomConnection } from '../../rooms/client/index.js';
import { nodeFiles, type RoomFiles } from '../../rooms/server/files.js';
import { startRoomServer, type RoomServer } from '../../rooms/server/server.js';
import { RoomStorage, docOfLines } from '../../rooms/server/storage.js';
import type { LostDrag } from '../../ui/canvas/diagram-canvas.js';
import { detailLines, domDialogs, type DetailsOptions } from '../../ui/dialogs.js';
import type { MountedUi } from '../../ui/mount-ui.js';
import type { CollabIndicator } from '../../ui/panels/app-toolbar.js';
import { startCollaboration, type Collaboration } from '../start.js';

const ROOM = 'shop-review-00001';
const MODEL = 'https://example.org/shop/model';
const SERVING = 'https://example.org/shop/relationship/1';
const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const ARCHIMATE3 = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
const ARCHIMATE4 = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
const BASIC = 'https://meta.linked.archi/basic/metamodel#Basic';
const MISSING = 'https://example.org/metamodel#Shop';

const SAVED = 'Everything is saved on the server.';
const SAVING = 'Saving your changes.';
const OFFLINE = 'No connection to the server. Your changes are kept in this window and sent once the server answers.';

let dataDir: string | undefined;
let server: RoomServer | undefined;
const windows: Collaboration[] = [];
const disks: Array<{ full: boolean }> = [];
const proxies: TestProxy[] = [];
const refusing: RefusingServer[] = [];

afterEach(async () => {
  for (const window of windows.splice(0)) window.leave();
  // A server waits for the answer to the end of a connection, which nobody gives behind a proxy that was cut.
  for (const proxy of proxies.splice(0)) proxy.close();
  // A server stops only once its rooms are saved, which a disk that a test left full would prevent.
  for (const disk of disks.splice(0)) disk.full = false;
  await server?.stop();
  server = undefined;
  for (const other of refusing.splice(0)) await other.stop();
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
  dataDir = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Waits until `check` passes, for up to 20 seconds. */
const eventually = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: 20_000, interval: 25 });

const linesOf = (store: ObservableRdfStore) => modelQuads(store).map((q) => quadKey(q)).sort();

/**
 * Returns the lines of a model that has two elements, one of which serves the other, and that declares `metamodels`. If
 * `diagram` is true, the model has a diagram with a box for the first element, and `view` is the diagram's IRI.
 */
function shop({ diagram, metamodels = [] }: { diagram: boolean; metamodels?: string[] }): { lines: string[]; view?: string } {
  const store = new ObservableRdfStore(new OxigraphRdfStore());
  store.addQuads([triple(nn(MODEL), T.rdfType, T.Model), ...metamodels.map((iri) => triple(nn(MODEL), T.modelConformsToMetamodel, nn(iri)))]);
  const elementManager = new OxigraphElementManager(store);
  const elements = ['Orders', 'Billing'].map((label) => elementManager.createElement(`${AM4}ApplicationComponent`, MODEL, { label }).value);
  const [relationship, source, target] = [SERVING, ...elements].map(nn);
  store.addQuads([
    triple(source!, nn(`${AM4}serves`), target!),
    triple(source!, nn(`${AM4}qualifiedServing`), relationship!),
    triple(relationship!, T.rdfType, nn(`${AM4}Serving`)),
    triple(relationship!, T.source, source!),
    triple(relationship!, T.target, target!),
    triple(relationship!, T.reifies, tripleTerm(source!, nn(`${AM4}serves`), target!)),
    triple(relationship!, T.inModel, nn(MODEL)),
  ]);
  if (!diagram) return { lines: linesOf(store) };
  const views = new OxigraphViewManager(store);
  const view = views.createView('Diagram', undefined, { modelIri: MODEL, label: 'Overview' }).value;
  views.addElementToView(view, elements[0]!, { x: 40, y: 60, width: 120, height: 55 });
  return { lines: linesOf(store), view };
}

/**
 * Starts a server with one room, whose `model.nt` has `lines`, or with no room if `lines` is left out. The server
 * reads and writes its files with `files`, which are Node's by default.
 */
async function serve(lines?: string[], files?: RoomFiles): Promise<void> {
  dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-window-'));
  if (lines) await new RoomStorage({ dataDir, trigOf: async () => '', log: () => undefined }).create(ROOM, 'Shop', docOfLines(lines));
  server = await startRoomServer({
    port: 0,
    address: '127.0.0.1',
    dataDir,
    stopOnSignals: false,
    log: () => undefined,
    ...(files ? { files } : {}),
  });
}

/** Stops the test's server. Returns a function that starts it again on the same port, with the files that it left. */
async function stopServer(): Promise<() => Promise<void>> {
  const { port } = server!;
  await server!.stop();
  server = undefined;
  return async () => {
    server = await startRoomServer({ port, address: '127.0.0.1', dataDir: dataDir!, stopOnSignals: false, log: () => undefined });
  };
}

/** Returns Node's file operations, which fail each write with ENOSPC while `disk.full` is set, as on a full disk. */
function fillableFiles(): { files: RoomFiles; disk: { full: boolean } } {
  const disk = { full: false };
  disks.push(disk);
  const files: RoomFiles = {
    ...nodeFiles,
    async write(file, content) {
      if (disk.full) throw Object.assign(new Error(`ENOSPC: no space left on device, write '${file}'`), { code: 'ENOSPC' });
      return nodeFiles.write(file, content);
    },
  };
  return { files, disk };
}

/** The address of the test's server. */
const serverUrl = () => `ws://127.0.0.1:${server!.port}`;

/** What *Share this model* asks when the window's address names a server on this host, and the site names another. */
const shareOn = (host = new URL(serverUrl()).host) =>
  `Share this model\nThe model goes to the server at ${host}, which the address of this page names.\nRoom name`;

/** A window of la-gram, with an app of its own. */
interface JoiningWindow {
  app: App;
  collaboration: Collaboration;
  /** What the window was told to show: the view of each model that was loaded, and each view that was opened. */
  shown: string[];
  /** The messages and dialogs that the window showed. */
  said: string[];
  /** The messages that the window showed, each with its level and whether it stays until the person closes it. */
  reports: Array<{ message: string; level: string; sticky: boolean }>;
  /**
   * The drag that the canvas ends the next time it is asked to end a drag that holds what the model no longer has.
   * `undefined` for a canvas without such a drag.
   */
  drag: LostDrag | undefined;
  /** What the window did about each change from the room, in order: `drag ended` and `followed`. */
  steps: string[];
  /**
   * Each question that the window asked: the dialog's title, then its text, each on a line of its own. A dialog that
   * offers answers ends with a line of their labels.
   */
  asked: string[];
  /**
   * The answers to the questions that the window asks next, in order: `true` for yes, a string for a name or for the
   * value of the answer chosen. A question with no answer here is answered with no, or closed.
   */
  answers: Array<string | boolean | null>;
  /** The commands that the window ran, as *Save a copy…* runs the *Save* command. */
  commands: string[];
  /** Whether the window is covered. */
  covered(): boolean;
  /** The address in the address bar. */
  address(): string;
  /** What the toolbar's button shows. */
  indicator(): CollabIndicator;
  /** Everything that the toolbar's button was told to show, in order. */
  indicators: CollabIndicator[];
  /** Chooses a command of the toolbar's button, as `mount-ui` passes it on. */
  choose(command: 'share' | 'room-details' | 'copy-room-address' | 'leave-room' | 'delete-room'): void;
  /** The names under which this window sees the others in the room. */
  others(): string[];
}

/** What a test changes about the window that {@link open} opens. */
interface WindowOptions {
  /** The room in the address. `null` for an address without one. The test's room by default. */
  room?: string | null;
  /** The name in the address, as `?user=` gives it. */
  userName?: string;
  /** The address that the window is opened with. `http://localhost/` by default. */
  address?: string;
  /**
   * The server in the address, for a window behind a proxy. `null` for an address that names no server. The test's
   * server by default.
   */
  through?: string | null;
  /** The server that the site names for its rooms, and what it tells people about that server. */
  deployment?: RoomsConfig;
}

/**
 * Opens a window with the room's address. Does not wait until the window has joined the room.
 *
 * Every window of a test shares the global `window`, which is the last window's. So a test that reads an address
 * opens that window last.
 */
async function open(options: WindowOptions = {}): Promise<JoiningWindow> {
  const app = await createApp({ assetMode: 'offline', validate: false });
  const shown: string[] = [];
  for (const type of ['model-loaded', 'view-opened'] as const) {
    app.components.eventBus.on(type, ({ detail }) => shown.push(`${type}: ${detail?.viewIri}`));
  }
  const said: string[] = [];
  vi.spyOn(domDialogs, 'details').mockImplementation(async (title, blocks) => void said.push([title, ...detailLines(blocks)].join('\n')));
  const asked: string[] = [];
  const answers: Array<string | boolean | null> = [];
  const chosen = (): string | null => {
    const answer = answers.shift();
    return typeof answer === 'string' ? answer : null;
  };
  vi.spyOn(domDialogs, 'confirm').mockImplementation(async (title, message) => {
    asked.push(`${title}\n${message}`);
    return answers.shift() === true;
  });
  vi.spyOn(domDialogs, 'prompt').mockImplementation(async (title, label, _initial, { sentences = [] } = {}) => {
    asked.push([title, ...sentences, label].join('\n'));
    return chosen();
  });
  vi.spyOn(domDialogs, 'ask').mockImplementation(async (title, sentences, offered) => {
    asked.push([title, ...sentences, offered.map((answer) => answer.label).join(' | ')].join('\n'));
    return chosen();
  });
  const commands: string[] = [];
  let address = options.address ?? 'http://localhost/';
  const history = { replaceState: (_state: unknown, _title: string, url: URL) => void (address = String(url)) };
  const location = {
    get href() {
      return address;
    },
    get protocol() {
      return new URL(address).protocol;
    },
    origin: 'http://localhost',
    pathname: '/',
  };
  vi.stubGlobal('window', { location, history });
  let covers = 0;
  const indicators: CollabIndicator[] = [];
  const appToolbar = {
    get collab(): CollabIndicator {
      return indicators.at(-1)!;
    },
    set collab(next: CollabIndicator) {
      indicators.push(next);
    },
  };
  const reports: JoiningWindow['reports'] = [];
  const steps: string[] = [];
  app.components.eventBus.on('model-changed', ({ detail }) => {
    if (detail?.origin === 'remote') steps.push('followed');
  });
  const canvas: { drag: LostDrag | undefined } = { drag: undefined };
  const ui = {
    appToolbar,
    runCommand: async ({ command }: { command: string }) => void commands.push(command),
    setCanvasMarkers: () => undefined,
    setLocks: () => undefined,
    endDragOfGone: () => {
      const ended = canvas.drag;
      canvas.drag = undefined;
      if (ended) steps.push('drag ended');
      return ended;
    },
    report: (message: string, level = 'info', options: { sticky?: boolean } = {}) => {
      said.push(message);
      reports.push({ message, level, sticky: options.sticky === true });
    },
    cover: () => {
      covers++;
      return { say: () => undefined, removeCancel: () => undefined, close: () => void covers-- };
    },
  } as unknown as MountedUi;
  const room = options.room === undefined ? ROOM : options.room;
  const collaboration = startCollaboration(app, ui, {
    ...(room !== null ? { room } : {}),
    ...(options.through !== null ? { serverUrl: options.through ?? serverUrl() } : {}),
    ...(options.deployment ? { deployment: options.deployment } : {}),
    ...(options.userName ? { userName: options.userName } : {}),
  });
  windows.push(collaboration);
  return {
    app,
    collaboration,
    shown,
    said,
    reports,
    get drag() {
      return canvas.drag;
    },
    set drag(next: LostDrag | undefined) {
      canvas.drag = next;
    },
    steps,
    asked,
    answers,
    commands,
    covered: () => covers > 0,
    address: () => address,
    indicator: () => appToolbar.collab,
    indicators,
    choose: (command) => app.components.eventBus.emit('collab-status', { request: command }),
    others: () =>
      collaboration
        .presence()
        .filter((peer) => !peer.self)
        .map((peer) => peer.user.name),
  };
}

/** Opens a window with the room's address, and waits until it has joined the room. */
async function join(options: WindowOptions = {}): Promise<JoiningWindow> {
  const window = await open(options);
  expect(window.covered()).toBe(true);
  await eventually(() => expect(window.collaboration.isConnected()).toBe(true));
  await eventually(() => expect(window.covered()).toBe(false));
  return window;
}

/** Creates an element in the window's model, and returns its IRI. */
const edit = (window: JoiningWindow, label = 'Stock'): string =>
  window.app.components.elementManager.createElement(`${AM4}ApplicationComponent`, window.app.session.modelIri!, { label }).value;

/** Returns the lines of the `model.nt` of `room`, sorted. The room is the test's own if `room` is left out. */
async function savedLines(room = ROOM): Promise<string[]> {
  const text = await readFile(path.join(dataDir!, room, 'model.nt'), 'utf8');
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => line.replace(/ \.$/, ''))
    .sort();
}

/**
 * Creates an element in the window of `app`, waits until the server has saved it, and returns the room's other lines.
 * The room gets a window's changes in the order in which they were made, so these lines include every change that the
 * window made when it joined.
 */
async function savedAfterAnEdit(app: App): Promise<string[]> {
  const element = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Stock' }).value;
  const saved = await eventually(async () => {
    const lines = await savedLines();
    expect(lines.some((line) => line.includes(element))).toBe(true);
    return lines;
  });
  return saved.filter((line) => !line.includes(element));
}

const loaded = (app: App) => app.loadedMetamodels().map((m) => m.metamodelIri);

/** Cuts the line short that gives a thing the type `type`. */
const withoutType = (type: string) => (line: string) => (line.endsWith(`<${IRI.rdfType}> <${type}>`) ? line.slice(0, -5) : line);
/** Breaks an IRI wherever a line has it: two hexadecimal digits have to follow a `%`. */
const withBroken = (iri: string) => (line: string) => line.replaceAll(`<${iri}>`, `<${iri}%zz>`);

describe('a window that joins a room', () => {
  it.each([
    ['the line that gives a box of the diagram its type', withoutType(IRI.ArchNode)],
    ['every line about a relationship', withBroken(SERVING)],
  ])('shows the rest of a model that has a damaged line, and changes nothing in the room: %s', async (_, damage) => {
    const { lines, view } = shop({ diagram: true });
    const inRoom = lines.map(damage).sort();
    const intact = inRoom.filter((line) => lines.includes(line));
    expect(intact.length).toBeLessThan(lines.length);
    await serve(inRoom);

    const { app, shown, address } = await join();
    expect(linesOf(app.components.store as ObservableRdfStore)).toEqual(intact);
    expect(shown).toEqual([`model-loaded: ${view}`, `view-opened: ${view}`]);
    expect(address()).toBe(`http://localhost/?room=${ROOM}`);
    expect(await savedAfterAnEdit(app)).toEqual(inRoom);
  });

  it.each([
    ['has no diagram', shop({ diagram: false }).lines],
    ['has one whose type is on a damaged line', shop({ diagram: true }).lines.map(withoutType(IRI.View)).sort()],
  ])('makes no diagram for a model that %s, and places no element: nothing changes in the room', async (_, inRoom) => {
    await serve(inRoom);
    const { app, shown } = await join();
    expect(shown).toEqual(['model-loaded: undefined']);
    expect(app.components.viewManager.getViews()).toEqual([]);
    expect(await savedAfterAnEdit(app)).toEqual(inRoom);
  });

  it.each([
    ['', (lines: string[]) => lines.filter((line) => !line.endsWith(`<${IRI.rdfType}> <${IRI.Model}>`)), false],
    [' because the line is damaged', (lines: string[]) => lines.map(withoutType(IRI.Model)), true],
  ])('leaves a room that does not say what its model is%s, and keeps what the room holds as a copy', async (_, change, damaged) => {
    const { lines, view } = shop({ diagram: true });
    const inRoom = change(lines).sort();
    await serve(inRoom);
    const window = await open();
    await eventually(() => expect(window.said).toHaveLength(1));
    expect(window.said[0]).toMatch(/^Left the room\nThe room "Shop" does not say what its model is/);
    expect(window.said[0]!.includes("Some of the room's lines are damaged.")).toBe(damaged);
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.covered()).toBe(false);
    expect(window.address()).toBe('http://localhost/');

    // The copy is a model of the window's own, with the room's name. What is done to it stays in the window.
    const { session, components } = window.app;
    expect(session.modelLabel()).toBe('Shop');
    expect(session.activeViewIri).toBe(view);
    components.elementManager.createElement(`${AM4}ApplicationComponent`, session.modelIri!, { label: 'Stock' });
    await server!.stop();
    server = undefined;
    expect(await savedLines()).toEqual(inRoom);
  });

  it('uses the metamodels that the room’s model declares, names one that it cannot load, and changes nothing in the room', async () => {
    const { lines } = shop({ diagram: true, metamodels: [ARCHIMATE3, MISSING] });
    await serve(lines);
    const { app, said } = await join();
    expect(loaded(app)).toEqual([ARCHIMATE3]);
    expect(said).toEqual([expect.stringContaining(`Could not load: ${MISSING}.`)]);
    expect(await savedAfterAnEdit(app)).toEqual(lines);
  });

  it('follows the metamodels that somebody else adds and removes, and says so', async () => {
    await serve(shop({ diagram: true, metamodels: [ARCHIMATE4, MISSING] }).lines);
    const ana = await join();
    const ben = await join();
    const before = ben.said.length;

    await ana.app.loadMetamodel(BASIC);
    await eventually(() => expect(loaded(ben.app)).toEqual([ARCHIMATE4, BASIC]));
    await eventually(() => expect(ben.said).toHaveLength(before + 1));
    expect(ben.said.at(-1)).toMatch(/^Somebody in the room changed the model's metamodels\. It now uses ArchiMate 4\.0 .* and .*Basic.*\.$/);

    ana.app.unloadMetamodel(ARCHIMATE4);
    await eventually(() => expect(loaded(ben.app)).toEqual([BASIC]));
    // The one that nobody can load is still declared, and was named only once in each window.
    expect(ben.app.session.metamodelIris().sort()).toEqual([MISSING, BASIC].sort());
    expect(ben.said.filter((message) => message.startsWith('Could not load'))).toHaveLength(1);
    expect(ana.said.filter((message) => message.startsWith('Somebody in the room'))).toEqual([]);
  });

  it('tells the others which view it has open, and that it has none once somebody has deleted the last one', async () => {
    const { lines, view } = shop({ diagram: true });
    await serve(lines);
    const ana = await join();
    const ben = await join();
    const viewOfBen = () => ana.collaboration.presence().find((peer) => !peer.self)?.viewIri;
    await eventually(() => expect(viewOfBen()).toBe(view));

    ana.app.components.viewManager.deleteView(view!);
    await eventually(() => expect(ben.app.components.viewManager.getViews()).toEqual([]));
    // A canvas whose view is gone says that nothing is selected on it any more.
    ben.app.components.eventBus.emit('selection-changed', { iris: [] });
    await eventually(() => expect(viewOfBen()).toBeUndefined());
  });

  it('leaves the room, and says why, if it cannot show the room’s model', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const window = await open();
    window.app.components.eventBus.on('model-loaded', () => {
      throw new Error('The canvas failed.');
    });
    await eventually(() => expect(window.said).toEqual(["Could not open the room's model: The canvas failed."]));
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.covered()).toBe(false);
  });
});

describe('the room’s menu (key design decision 153)', () => {
  it('leaves the room: the window keeps the model as a copy, and the room is no longer in its address', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const ana = await join();
    const ben = await join({ address: `http://localhost/?room=${ROOM}&ws=${encodeURIComponent(serverUrl())}&rdf=1` });
    await eventually(() => expect(ana.others()).toHaveLength(1));
    const model = ben.app.session.modelIri;

    ben.choose('leave-room');
    // The room has everything that Ben changed, so la-gram does not ask.
    expect(ben.asked).toEqual([]);
    expect(ben.collaboration.room()).toBeUndefined();
    expect(ben.collaboration.isConnected()).toBe(false);
    expect(ben.indicator()).toEqual({ status: 'off', peers: [] });
    expect(ben.said.at(-1)).toBe(
      'You left the room "Shop". This window keeps the model as a copy of your own, and what you change in it stays here.',
    );
    // The rest of the address stays: `ws` names the window's server, on which "Share" creates the next room.
    const parameters = [...new URL(ben.address()).searchParams];
    expect(parameters).toEqual([
      ['ws', serverUrl()],
      ['rdf', '1'],
    ]);
    await eventually(() => expect(ana.others()).toEqual([]));

    // The copy is the room's model, under the same IRI, and what is done to it stays in the window.
    expect(ben.app.session.modelIri).toBe(model);
    expect(linesOf(ben.app.components.store as ObservableRdfStore)).toEqual(lines);
    ben.app.components.elementManager.createElement(`${AM4}ApplicationComponent`, model!, { label: 'Kept by Ben' });
    expect(await savedAfterAnEdit(ana.app)).toEqual(lines);
    expect(linesOf(ana.app.components.store as ObservableRdfStore).some((line) => line.includes('Kept by Ben'))).toBe(false);

    // A second choice finds no room to leave, and says nothing.
    const said = ben.said.length;
    ben.choose('leave-room');
    expect(ben.said).toHaveLength(said);
  });

  it('copies the room’s address, and shows the address where the page cannot write to the clipboard', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await join();
    const address = `http://localhost/?room=${ROOM}&ws=${serverUrl()}`;
    expect(window.indicator().address).toBe(address);
    const copied: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => void copied.push(text) } });

    window.choose('copy-room-address');
    await eventually(() => expect(window.said.at(-1)).toBe("The room's address is copied. Whoever opens it joins the room."));
    expect(copied).toEqual([address]);

    // A page that is not served over HTTPS has no clipboard.
    vi.stubGlobal('navigator', {});
    window.choose('copy-room-address');
    await eventually(() => expect(window.said.at(-1)).toBe(`Could not copy the room's address. It is: ${address}`));

    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('The browser refused.')) } });
    window.said.length = 0;
    window.choose('copy-room-address');
    await eventually(() => expect(window.said).toEqual([`Could not copy the room's address. It is: ${address}`]));
  });

  it('has no address to copy until the server has saved a room that the window creates', async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-window-'));
    server = await startRoomServer({ port: 0, address: '127.0.0.1', dataDir, stopOnSignals: false, log: () => undefined });
    const window = await open({ room: null });
    expect(window.indicator()).toEqual({ status: 'off', peers: [] });

    window.collaboration.create('Shop review');
    expect(window.indicator().address).toBeUndefined();
    window.choose('copy-room-address');
    expect(window.said.at(-1)).toBe('The room is being created. Its address can be copied once the server has saved the room.');
    window.choose('room-details');
    await eventually(() => expect(window.said.at(-1)).toMatch(/^Room details\n/));
    expect(window.said.at(-1)!.endsWith('The room is being created. Its address is shown here once the server has saved it.')).toBe(true);

    const room = window.collaboration.room();
    await eventually(() => expect(window.indicator().address).toBe(`http://localhost/?room=${room}&ws=${serverUrl()}`));
    expect(window.address()).toBe(`http://localhost/?room=${room}`);
  });

  it('shows the room’s details, with the address and a button that copies it', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await join({ userName: 'Ana' });
    const address = `http://localhost/?room=${ROOM}&ws=${serverUrl()}`;
    const details = vi.mocked(domDialogs.details!);

    // "Share" has nothing to share inside a room, so it shows the room too.
    for (const command of ['room-details', 'share'] as const) {
      window.said.length = 0;
      window.choose(command);
      await eventually(() => expect(window.said).toHaveLength(1));
      expect(window.said[0]!.split('\n')).toEqual([
        'Room details',
        'Room    Shop',
        `Server  ${serverUrl()}`,
        `Status  ${SAVED}`,
        'The others see you as Ana.',
        'Whoever opens this address joins the room:',
        address,
      ]);
      expect(details.mock.calls.at(-1)![2]).toEqual({ copy: { label: 'Copy address', text: address } } satisfies DetailsOptions);
    }
  });
});

describe('“Delete the room…” in the room’s menu (key design decision 191)', () => {
  /** What la-gram asks before it has the server delete the test's room. */
  const sure = () =>
    'Delete the room\n' +
    `Delete the room "Shop"? The server at ${new URL(serverUrl()).host} deletes the room for everybody, and its address stops working. ` +
    'This cannot be undone. Every window that is in the room keeps the model.';
  const DELETED = 'The room "Shop" is deleted. This window keeps the model as a copy of your own.';
  /** What a window asks whose room was deleted by the person with this name, or by somebody who showed no name. */
  const leftAfter = (by = 'Somebody') =>
    [
      'Left the room',
      `${by} deleted the room.`,
      'The model is still in this window, which is no longer in the room.',
      'You can save the model as a file, or share it as a new room.',
      'Save a copy… | Create a new room',
    ].join('\n');
  /** An address of the test's room that has more than the room in it. */
  const longAddress = () => `http://localhost/?room=${ROOM}&ws=${encodeURIComponent(serverUrl())}&rdf=1`;
  /** Returns whether the server still has the folder of the test's room. */
  const hasFolder = () =>
    stat(path.join(dataDir!, ROOM)).then(
      () => true,
      () => false,
    );
  const modelOf = (window: JoiningWindow) => linesOf(window.app.components.store as ObservableRdfStore);

  it('is offered on a server that deletes a room for the people in it, asks first, and deletes the room only on a yes', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const window = await join({ address: longAddress() });
    expect(window.indicator()).toMatchObject({ status: 'connected', deletable: true });

    // No answer is a no: the window stays in the room, and the room goes on.
    window.choose('delete-room');
    expect(window.asked).toEqual([sure()]);
    expect(await savedAfterAnEdit(window.app)).toEqual(lines);
    expect(window.collaboration.room()).toBe(ROOM);
    expect(window.said).toEqual([]);
    const model = modelOf(window);

    window.answers.push(true);
    window.choose('delete-room');
    await eventually(() => expect(window.said).toEqual([DELETED]));
    expect(window.asked).toEqual([sure(), sure()]);
    expect(await hasFolder()).toBe(false);
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.collaboration.isConnected()).toBe(false);
    expect(window.indicator()).toEqual({ status: 'off', peers: [] });
    // The room's address leads nowhere now, so a reload must not try it. The rest of the address stays.
    expect([...new URL(window.address()).searchParams]).toEqual([
      ['ws', serverUrl()],
      ['rdf', '1'],
    ]);
    expect(modelOf(window)).toEqual(model);

    // A second choice finds no room to delete, and says nothing.
    window.choose('delete-room');
    expect(window.asked).toHaveLength(2);
    expect(window.said).toEqual([DELETED]);
  });

  it('tells everybody else in the room who deleted it, and each window keeps the model', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const ana = await join({ userName: 'Ana' });
    const ben = await join({ userName: 'Ben' });
    await eventually(() => expect(ana.others()).toEqual(['Ben']));
    // The last window of a test records the dialogs of every window, and answers them.
    const { asked, answers } = ben;

    answers.push(true);
    ana.choose('delete-room');
    await eventually(() => expect(ana.said).toEqual([DELETED]));
    // Ben cannot join a deleted room again, so the dialog offers the two other ways on.
    await eventually(() => expect(asked).toEqual([sure(), leftAfter('Ana')]));
    for (const window of [ana, ben]) {
      expect(window.collaboration.room()).toBeUndefined();
      expect(window.indicator()).toEqual({ status: 'off', peers: [] });
      expect(modelOf(window)).toEqual(lines);
    }
    expect(ben.said).toEqual([]);
    expect(await hasFolder()).toBe(false);

    // Whoever opens the room's address afterwards reads that the server has no such room.
    const late = await open();
    await eventually(() => expect(late.said).toHaveLength(1));
    expect(late.said[0]!.split('\n').slice(0, 2)).toEqual([
      'Cannot join the room',
      `The server at ${serverUrl()} has no room with the id ${ROOM}. The room may have been deleted.`,
    ]);
  });

  it('takes the room out of the address of a window whose room somebody else deleted, also when no name came with it', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const window = await join({ address: longAddress() });
    // Another program in the room, which shows no name there.
    const other = await new Promise<RoomConnection>((resolve) => {
      const connection = joinRoom(new ObservableRdfStore(new OxigraphRdfStore()), {
        serverUrl: serverUrl(),
        room: ROOM,
        intent: INTENTS.join,
        userName: ' ',
        onSynced: () => resolve(connection),
      });
    });

    await other.deleteRoom();
    await eventually(() => expect(window.asked).toEqual([leftAfter()]));
    expect(window.collaboration.room()).toBeUndefined();
    expect([...new URL(window.address()).searchParams]).toEqual([
      ['ws', serverUrl()],
      ['rdf', '1'],
    ]);
    expect(modelOf(window)).toEqual(lines);
    expect(window.said).toEqual([]);
  });

  it('does not ask while the room is being created, without a connection, or once the server no longer deletes for the people in a room', async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-window-'));
    const options = { address: '127.0.0.1', dataDir, stopOnSignals: false, log: () => undefined };
    server = await startRoomServer({ ...options, port: 0 });
    const { port } = server;
    const window = await open({ room: null });

    window.collaboration.create('Shop review');
    window.choose('delete-room');
    expect(window.said.at(-1)).toBe('The room is being created. It can be deleted once the server has saved the room.');
    await eventually(() => expect(window.indicator()).toMatchObject({ status: 'connected', deletable: true }));
    await eventually(() => expect(window.indicator().address).toBeDefined());

    await server.stop();
    await eventually(() => expect(window.indicator().status).toBe('disconnected'));
    // The menu keeps the entry, greyed out, while the window has no connection.
    expect(window.indicator().deletable).toBe(true);
    window.choose('delete-room');
    expect(window.said.at(-1)).toBe('This window has no connection to the room at the moment, so it cannot delete the room.');

    server = await startRoomServer({ ...options, port, deletableBy: 'nobody' });
    await eventually(() => expect(window.indicator().status).toBe('connected'));
    expect(window.indicator().deletable).toBeUndefined();
    window.choose('delete-room');
    expect(window.said.at(-1)).toBe('The server does not delete a room for the people in it.');

    expect(window.asked).toEqual([]);
    expect(window.said).toHaveLength(3);
    expect(window.collaboration.room()).toBeDefined();
  });

  it('says why in the server’s own words when the server could not delete the room, and stays in the room', async () => {
    const { lines } = shop({ diagram: true });
    const files: RoomFiles = {
      ...nodeFiles,
      async remove(file) {
        if (path.basename(file) !== 'room.json') return nodeFiles.remove(file);
        throw Object.assign(new Error(`EACCES: permission denied, unlink '${file}'`), { code: 'EACCES' });
      },
    };
    await serve(lines, files);
    const window = await join();

    window.answers.push(true);
    window.choose('delete-room');
    await eventually(() => expect(window.said).toHaveLength(1));
    expect(window.said[0]!.split('\n')).toEqual([
      'Cannot delete the room',
      `The server at ${serverUrl()} gives this reason:`,
      "The server could not delete the room. The server's file system answered EACCES.",
    ]);
    expect(window.collaboration.room()).toBe(ROOM);
    expect(window.indicator()).toMatchObject({ status: 'connected', deletable: true });
    expect(await savedAfterAnEdit(window.app)).toEqual(lines);
  });

  it('asks the server for nothing when the person says yes after somebody else has deleted the room', async () => {
    await serve(shop({ diagram: true }).lines);
    const ana = await join({ userName: 'Ana' });
    const ben = await join({ userName: 'Ben' });
    await eventually(() => expect(ana.others()).toEqual(['Ben']));
    // The last window of a test records the dialogs of every window, and answers them.
    const { asked, answers } = ben;
    // Ana's question stays open until the test answers it.
    let answer: (sure: boolean) => void = () => undefined;
    vi.mocked(domDialogs.confirm).mockImplementationOnce((title, message) => {
      asked.push(`${title}\n${message}`);
      return new Promise<boolean>((resolve) => (answer = resolve));
    });
    ana.choose('delete-room');

    answers.push(true);
    ben.choose('delete-room');
    await eventually(() => expect(ben.said).toEqual([DELETED]));
    await eventually(() => expect(asked).toEqual([sure(), sure(), leftAfter('Ben')]));

    answer(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Neither a second message that the room is deleted, nor a dialog that it could not be.
    expect(ana.said).toEqual([]);
    expect(ben.said).toEqual([DELETED]);
    expect(asked).toHaveLength(3);
  });
});

describe('the state of the room that the window shows (key design decision 156)', () => {
  it('says that the window is joining, then that everything is saved, and that it is saving after a change', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await open();
    expect(window.indicator()).toMatchObject({ status: 'connecting', note: 'joining…', detail: `Joining the room on ${serverUrl()}.` });
    await eventually(() => expect(window.collaboration.isConnected()).toBe(true));
    await eventually(() => expect(window.covered()).toBe(false));
    expect(window.indicator()).toMatchObject({ status: 'connected', room: 'Shop', detail: SAVED });
    expect(window.indicator().note).toBeUndefined();

    const joined = window.indicators.length;
    edit(window);
    expect(window.indicator()).toMatchObject({ status: 'connected', detail: SAVING });
    await eventually(() => expect(window.indicator().detail).toBe(SAVED));
    // There is nothing that the person has to know about a change that the server saves a moment later.
    expect(window.indicators.slice(joined).map((shown) => shown.note)).toEqual(window.indicators.slice(joined).map(() => undefined));

    window.choose('room-details');
    await eventually(() => expect(window.said.at(-1)).toContain(`\nStatus  ${SAVED}\n`));
  });

  it('says that the window is creating the room, until the server has accepted it', async () => {
    await serve();
    const window = await open({ room: null });
    window.collaboration.create('Shop review');
    expect(window.indicator()).toMatchObject({
      status: 'connecting',
      room: 'Shop review',
      note: 'creating…',
      detail: `Creating the room on ${serverUrl()}.`,
    });
    await eventually(() => expect(window.indicator()).toMatchObject({ status: 'connected', detail: SAVED }));
    expect(window.indicator().note).toBeUndefined();
    expect(window.indicators.map((shown) => shown.note)).not.toContain('joining…');
  });

  it('says that the server cannot save, since when and why, and no longer once the server has saved', async () => {
    const { files, disk } = fillableFiles();
    await serve(shop({ diagram: true }).lines, files);
    const window = await join();

    disk.full = true;
    edit(window);
    await eventually(() => expect(window.indicator().note).toBe('not saved'));
    expect(window.indicator()).toMatchObject({ status: 'connected', saveFailed: { code: 'ENOSPC' } });
    expect(window.indicator().detail).toMatch(/^The server has not saved the room since .+ \(ENOSPC\), and keeps trying\.$/);
    // The server has the change and cannot save it, so the room may lose it.
    expect(window.collaboration.changesAtRisk()).toBe(true);
    window.choose('leave-room');
    await eventually(() =>
      expect(window.asked).toEqual([
        'Leave the room\nThe server cannot save the room at the moment, so the room may lose your last changes. ' +
          'This window keeps them, in its copy of the model.',
      ]),
    );
    expect(window.collaboration.room()).toBe(ROOM);

    disk.full = false;
    await eventually(() => expect(window.indicator()).toMatchObject({ status: 'connected', detail: SAVED }));
    expect(window.indicator().note).toBeUndefined();
    expect(window.indicator().saveFailed).toBeUndefined();
    expect(window.collaboration.changesAtRisk()).toBe(false);
  });

  it('says that the window has no connection, and whether changes of its own wait for one, and never that it joins again', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await join();
    const joined = window.indicators.length;

    const startAgain = await stopServer();
    await eventually(() => expect(window.indicator()).toMatchObject({ status: 'disconnected', note: 'offline', detail: OFFLINE }));
    expect(window.indicator().noteMore).toBeUndefined();
    expect(window.collaboration.changesAtRisk()).toBe(false);

    const element = edit(window);
    expect(window.indicator()).toMatchObject({ status: 'disconnected', note: 'offline', noteMore: 'changes not sent', detail: OFFLINE });
    expect(window.collaboration.changesAtRisk()).toBe(true);

    await startAgain();
    await eventually(() => expect(window.indicator()).toMatchObject({ status: 'connected', detail: SAVED }));
    expect(window.indicator().note).toBeUndefined();
    expect(window.collaboration.changesAtRisk()).toBe(false);
    expect((await savedLines()).some((line) => line.includes(element))).toBe(true);
    // A window that has been in the room can be edited while it connects again, so it is not shown as joining.
    expect(window.indicators.slice(joined).map((shown) => shown.status)).not.toContain('connecting');
  });
});

describe('what la-gram asks before a window closes or leaves a room (key design decision 157)', () => {
  it('leaves closing to the window’s own unsaved changes outside a room, while it joins one, and until a room that it creates is saved', async () => {
    await serve(shop({ diagram: true }).lines);
    const creator = await open({ room: null });
    expect(creator.collaboration.changesAtRisk()).toBeUndefined();
    creator.collaboration.create('Shop review');
    expect(creator.collaboration.changesAtRisk()).toBeUndefined();
    // The room has an address once the server has saved it. From then on the window's model is the room's.
    await eventually(() => expect(creator.indicator().address).toBeDefined());
    await eventually(() => expect(creator.collaboration.changesAtRisk()).toBe(false));

    const joiner = await open();
    expect(joiner.collaboration.changesAtRisk()).toBeUndefined();
    await eventually(() => expect(joiner.covered()).toBe(false));
    expect(joiner.collaboration.changesAtRisk()).toBe(false);
  });

  it('asks in a room for as long as the server has not received a change of the window', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await join();
    expect(window.collaboration.changesAtRisk()).toBe(false);
    edit(window);
    expect(window.collaboration.changesAtRisk()).toBe(true);
    await eventually(() => expect(window.collaboration.changesAtRisk()).toBe(false));
  });

  it('asks before the window leaves a room that has not got its last changes, and leaves only on a yes', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const window = await join();
    await stopServer();
    await eventually(() => expect(window.indicator().status).toBe('disconnected'));
    const element = edit(window);
    const question =
      'Leave the room\nYour last changes have not reached the room. If you leave now, the room does not get them. ' +
      'This window keeps them, in its copy of the model.';

    window.choose('leave-room');
    await eventually(() => expect(window.asked).toEqual([question]));
    expect(vi.mocked(domDialogs.confirm).mock.calls[0]![2]).toEqual({ confirmLabel: 'Leave the room', danger: true });
    expect(window.collaboration.room()).toBe(ROOM);
    expect(window.indicator().status).toBe('disconnected');

    window.answers.push(true);
    window.choose('leave-room');
    await eventually(() => expect(window.collaboration.room()).toBeUndefined());
    expect(window.asked).toEqual([question, question]);
    expect(window.said.at(-1)).toBe(
      'You left the room "Shop". This window keeps the model as a copy of your own, and what you change in it stays here.',
    );
    expect(linesOf(window.app.components.store as ObservableRdfStore).some((line) => line.includes(element))).toBe(true);
  });

  it('asks nothing before the window leaves a room that has all its changes, also without a connection', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await join();
    await stopServer();
    await eventually(() => expect(window.indicator().status).toBe('disconnected'));

    window.choose('leave-room');
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.asked).toEqual([]);
  });
});

describe('a window that the server refuses with changes that the room never got (key design decision 157)', () => {
  const LEFT = [
    'Left the room',
    'The room was replaced on the server, and your latest changes could not go into it.',
    'They are still in this window, which is no longer in the room.',
    'You can save the model with them as a file, share it as a new room, or join the room again without them.',
    'Save a copy… | Create a new room | Join the room again',
  ].join('\n');
  const JOIN_AGAIN =
    "Join the room again\nJoining replaces the model in this window with the room's. " +
    'Your latest changes, which the room does not have, are lost unless you have saved a copy.';

  /**
   * Puts a window in the room and changes its model while the server is stopped. The server then starts the room again
   * from `model.nt`, as a new generation, so it refuses the window's changes. The window answers the dialogs that follow
   * with `answers`. Returns the window, the element that it added, and the room's lines.
   */
  async function refused(answers: Array<string | boolean | null>) {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const window = await join();
    const startAgain = await stopServer();
    await eventually(() => expect(window.indicator().status).toBe('disconnected'));
    const element = edit(window, 'Made while the server was stopped');
    window.answers.push(...answers);
    await rm(path.join(dataDir!, ROOM, 'state.yjs'));
    await startAgain();
    await eventually(() => expect(window.asked[0]).toBe(LEFT));
    return { window, element, lines };
  }

  const has = (window: JoiningWindow, element: string) =>
    linesOf(window.app.components.store as ObservableRdfStore).some((line) => line.includes(element));

  it('offers the three ways on, and comes back after a copy is saved, after a join that is not confirmed, and after no name for a new room', async () => {
    const { window, element, lines } = await refused(['save', 'join', false, 'create', null, null]);
    await eventually(() => expect(window.asked).toEqual([LEFT, LEFT, JOIN_AGAIN, LEFT, shareOn(), LEFT]));
    expect(window.commands).toEqual(['save']);
    expect(vi.mocked(domDialogs.ask).mock.calls[0]![2]).toEqual([
      { value: 'save', label: 'Save a copy…', primary: true },
      { value: 'create', label: 'Create a new room' },
      { value: 'join', label: 'Join the room again' },
    ]);
    expect(vi.mocked(domDialogs.confirm).mock.calls[0]![2]).toEqual({ confirmLabel: 'Join the room again', danger: true });

    // The dialog was closed last. The window is in no room, and keeps the model with the change.
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.indicator()).toEqual({ status: 'off', peers: [] });
    expect(has(window, element)).toBe(true);
    // The address still names the room, as after every refusal, so loading the page again joins the room.
    expect(window.address()).toBe(`http://localhost/?room=${ROOM}`);
    expect(await savedLines()).toEqual(lines);
  });

  it('joins the room again once that is confirmed, and takes the room’s model without the changes', async () => {
    const { window, element, lines } = await refused(['join', true]);
    await eventually(() => expect(window.collaboration.isConnected()).toBe(true));
    await eventually(() => expect(window.covered()).toBe(false));
    expect(window.asked).toEqual([LEFT, JOIN_AGAIN]);
    expect(window.collaboration.room()).toBe(ROOM);
    expect(has(window, element)).toBe(false);
    expect(linesOf(window.app.components.store as ObservableRdfStore)).toEqual(lines);
    expect(window.address()).toBe(`http://localhost/?room=${ROOM}`);
  });

  it('creates a new room with the window’s model, which has the changes', async () => {
    const { window, element, lines } = await refused(['create', 'Shop, second try']);
    await eventually(() => expect(window.indicator().address).toBeDefined());
    expect(window.asked).toEqual([LEFT, shareOn()]);
    const room = window.collaboration.room();
    expect(room).not.toBe(ROOM);
    expect(window.indicator()).toMatchObject({ status: 'connected', room: 'Shop, second try' });
    expect((await savedLines(room)).some((line) => line.includes(element))).toBe(true);
    // The room that refused the window is as it was.
    expect(await savedLines()).toEqual(lines);
  });
});

describe('the name that the others in a room see (key design decision 155)', () => {
  it('is the name that the person’s edits are recorded under, and changes for the others as soon as it changes', async () => {
    await serve(shop({ diagram: true }).lines);
    const ana = await join({ userName: 'Ana' });
    const ben = await join();
    const nameOnEdits = () => ben.app.currentEditor()?.name;

    // Nothing is known about Ben, so he is a guest, under one name for as long as his window is open.
    await eventually(() => expect(ana.others()).toHaveLength(1));
    const [guest] = ana.others();
    expect(guest).toMatch(/^Guest \d{3}$/);
    expect(nameOnEdits()).toBe(guest);
    ben.choose('room-details');
    await eventually(() => expect(ben.said.at(-1)).toContain(`The others see you as ${guest}. To give your name, choose File › Settings… › You.`));

    ben.app.gitAccount = { url: 'https://gitlab.com/ben', username: 'ben', name: 'Ben Okri' };
    await eventually(() => expect(ana.others()).toEqual(['Ben Okri']));
    expect(nameOnEdits()).toBe('Ben Okri');

    ben.app.editor = { name: ' Ben ' };
    await eventually(() => expect(ana.others()).toEqual(['Ben']));
    expect(nameOnEdits()).toBe('Ben');
    ben.choose('room-details');
    await eventually(() => expect(ben.said.at(-1)).toContain('\nThe others see you as Ben.\n'));

    ben.app.editor = undefined;
    await eventually(() => expect(ana.others()).toEqual(['Ben Okri']));
    ben.app.gitAccount = undefined;
    await eventually(() => expect(ana.others()).toEqual([guest]));
    expect(nameOnEdits()).toBe(guest);
    expect(ben.others()).toEqual(['Ana']);
  });

  it('is the name in the address where it gives one, whatever the person’s edits are recorded under', async () => {
    await serve(shop({ diagram: true }).lines);
    const ana = await join();
    const cara = await join({ userName: 'Cara' });
    await eventually(() => expect(ana.others()).toEqual(['Cara']));

    cara.app.editor = { name: 'Carolina' };
    cara.app.gitAccount = { url: 'https://gitlab.com/cara', username: 'cara', name: 'C. Diaz' };
    // Ana's own name reaches Cara meanwhile, which shows that the room had the time to pass a new name on.
    ana.app.editor = { name: 'Ana' };
    await eventually(() => expect(cara.others()).toEqual(['Ana']));
    expect(ana.others()).toEqual(['Cara']);
    expect(cara.app.currentEditor()?.name).toBe('Carolina');
  });

  it('is set only while the window is in a room', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await open({ room: null });
    window.app.editor = { name: 'Dana' };
    expect(window.app.collaborationUser).toBeUndefined();
    expect(window.collaboration.presence()).toEqual([]);
  });
});

describe('a window whose person changes what somebody else changes at the same moment (key design decision 159)', () => {
  /**
   * Opens Ana's window and Ben's window on a room with the shop's model. Ben's window reaches the server through a
   * proxy, so that a test can hold back what it sends, or leave it without a connection. `billing` is an element that
   * both windows show.
   */
  async function anaAndBen() {
    await serve(shop({ diagram: false }).lines);
    const proxy = await startProxy(server!.port);
    proxies.push(proxy);
    const ana = await join({ userName: 'Ana' });
    const ben = await join({ userName: 'Ben', through: proxy.url });
    await eventually(() => expect([ana.others(), ben.others()]).toEqual([['Ben'], ['Ana']]));
    const billing = storeOf(ben).getQuads(null, T.prefLabel, DataFactory.literal('Billing', 'en') as never)[0]!.subject.value;
    return { ana, ben, proxy, billing };
  }

  const storeOf = (window: JoiningWindow) => window.app.components.store as ObservableRdfStore;
  /** Each change is one change of the store, as one command of the canvas is. */
  const remove = (window: JoiningWindow, iri: string) => storeOf(window).batch(() => window.app.components.elementManager.deleteElement(iri));
  const rename = (window: JoiningWindow, iri: string, name: string) =>
    storeOf(window).batch(() => window.app.components.elementManager.updateProperty(iri, IRI.prefLabel, DataFactory.literal(name, 'en') as never));
  /** Waits until both windows show the same model. */
  const alike = (a: JoiningWindow, b: JoiningWindow) => eventually(() => expect(linesOf(storeOf(b))).toEqual(linesOf(storeOf(a))));

  it('tells the person whose change was lost, in a warning that stays until it is closed', async () => {
    const { ana, ben, proxy, billing } = await anaAndBen();

    // The server takes Ana's deletion while the proxy holds back Ben's new name.
    proxy.hold();
    remove(ana, billing);
    rename(ben, billing, 'Invoicing');
    const told = { message: 'Ana deleted "Invoicing" while you renamed it.', level: 'warning', sticky: true };
    await eventually(() => expect(ben.reports).toEqual([told]));
    proxy.release();
    await alike(ana, ben);

    expect(linesOf(storeOf(ana)).filter((line) => line.includes(billing))).toEqual([]);
    // Ana sees an ordinary change, and Ben is told once.
    expect(ana.reports).toEqual([]);
    expect(ben.reports).toEqual([told]);
  });

  it('lists what the person lost while the window had no connection, once the connection is back', async () => {
    const { ana, ben, proxy, billing } = await anaAndBen();

    proxy.block();
    await eventually(() => expect(ben.collaboration.isConnected()).toBe(false));
    rename(ben, billing, 'Invoicing');
    remove(ana, billing);
    await eventually(async () => expect((await savedLines()).filter((line) => line.includes(billing))).toEqual([]));
    proxy.unblock();
    await eventually(() => expect(ben.collaboration.isConnected()).toBe(true));
    await alike(ana, ben);

    expect(ben.reports).toEqual([
      {
        message: 'While you were offline, Ana changed something that you changed too, and your change to it was lost: "Invoicing" (deleted).',
        level: 'warning',
        sticky: true,
      },
    ]);
    expect(ana.reports).toEqual([]);
  });

  it('ends a drag that holds what somebody else deleted before it shows the change, and says who deleted it', async () => {
    const { ana, ben, billing } = await anaAndBen();
    await eventually(() => expect(ben.collaboration.isConnected()).toBe(true));
    ben.steps.length = 0;

    // The canvas reports the drag that it ended. Its names are read here, because the model has none for Billing now.
    ben.drag = { held: [billing], over: [] };
    remove(ana, billing);
    await alike(ana, ben);

    expect(ben.steps).toEqual(['drag ended', 'followed']);
    expect(ben.reports).toEqual([{ message: 'Ana deleted "Billing" while you were dragging it.', level: 'warning', sticky: true }]);
  });

  it('says that the thing was removed from the diagram when the drag held a box of an element that the model still has', async () => {
    const { ana, ben, billing } = await anaAndBen();

    // Ana changes something else. The canvas says that the drag's box is gone, and the model still has its element.
    ben.drag = { held: [billing], over: [] };
    edit(ana, 'Stock');
    await alike(ana, ben);

    expect(ben.reports.map((report) => report.message)).toEqual(['Ana removed "Billing" from the diagram while you were dragging it.']);
  });

  it('shows no message about a drag when the canvas ended none', async () => {
    const { ana, ben, billing } = await anaAndBen();
    ben.steps.length = 0;

    remove(ana, billing);
    await alike(ana, ben);

    expect(ben.steps).toEqual(['followed']);
    expect(ben.reports).toEqual([]);
  });
});

describe('a window whose address cannot lead to a room (key design decisions 146 and 166)', () => {
  const NO_SERVER = [
    '"localhost:1234" is not the address of a collaboration server. The address has to start with ws:// or wss://, as in wss://collab.example.org.',
    'Check "ws" in the address of this page.',
  ];

  it.each<[string, WindowOptions, string[]]>([
    [
      'a room that is not a room id',
      { room: 'acme-review', through: 'ws://localhost:1234' },
      [
        '"acme-review" is not a room\'s id. A room\'s id has 16 to 64 lowercase letters, digits and hyphens.',
        'Check the address that you were given.',
      ],
    ],
    ['a server without ws://', { through: 'localhost:1234' }, NO_SERVER],
  ])('says what is wrong with %s, and joins nothing', async (_what, address, sentences) => {
    const window = await open(address);
    expect(window.said).toEqual([['Cannot join the room', ...sentences].join('\n')]);
    expect(window.covered()).toBe(false);
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.indicator().status).toBe('off');
  });

  it('says what is wrong with the server when the person chooses “Share”, before it asks for a name', async () => {
    const window = await open({ room: null, through: 'localhost:1234' });
    expect(window.said).toEqual([]);
    window.choose('share');
    await eventually(() => expect(window.said).toEqual([['Cannot share the model', ...NO_SERVER].join('\n')]));
    expect(window.asked).toEqual([]);
    expect(window.collaboration.room()).toBeUndefined();
  });
});

describe('a window whose browser does not let it connect to the server (key design decision 168)', () => {
  const REASON = "Failed to construct 'WebSocket': The port 6000 is not allowed.";
  const NEEDS_TLS = [
    'The browser does not let this page connect to the collaboration server at ws://collab.example.org.',
    'This page was opened over https://, so it needs a server whose address starts with wss://.',
    'Name such a server with "ws" in the address of this page, as in ws=wss://collab.example.org.',
  ];

  /** Has the browser refuse every connection. */
  const refuseAll = () =>
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor() {
          throw new DOMException(REASON, 'SecurityError');
        }
      },
    );

  it.each<[string, WindowOptions, string[]]>([
    ['what kind of server a page on https:// needs', { address: 'https://localhost/', through: 'ws://collab.example.org' }, NEEDS_TLS],
    [
      'the reason of the browser on a page on http://',
      { address: 'http://localhost/', through: 'ws://collab.example.org:6000' },
      [`The browser does not let this page connect to ws://collab.example.org:6000. ${REASON}`],
    ],
    [
      'the reason of the browser about a server with TLS',
      { address: 'https://localhost/', through: 'wss://collab.example.org:6000' },
      [`The browser does not let this page connect to wss://collab.example.org:6000. ${REASON}`],
    ],
  ])('says %s, and is outside the room', async (_what, options, sentences) => {
    refuseAll();
    const window = await open(options);
    await eventually(() => expect(window.said).toEqual([['Cannot join the room', ...sentences].join('\n')]));
    expect(window.covered()).toBe(false);
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.indicator().status).toBe('off');
  });

  it('says so when the person shares the model, and keeps the model as it is', async () => {
    refuseAll();
    const window = await open({ room: null, address: 'https://localhost/', through: 'ws://collab.example.org' });
    const model = linesOf(window.app.components.store as ObservableRdfStore);
    window.answers.push('Web shop');
    window.choose('share');
    await eventually(() => expect(window.said).toEqual([['Cannot share the model', ...NEEDS_TLS].join('\n')]));
    expect(window.collaboration.room()).toBeUndefined();
    expect(window.indicator().status).toBe('off');
    expect(window.address()).toBe('https://localhost/');
    expect(linesOf(window.app.components.store as ObservableRdfStore)).toEqual(model);
  });
});

describe('a window that the server refuses for a reason of its own', () => {
  /** A reason that la-gram does not know. */
  const CLOSED = { code: 'in-maintenance', message: 'This server is being updated until 18:00.' };
  const STILL_HERE = 'The model is still in this window, which is no longer in the room.';
  const reasonGiven = ({ message }: { message: string }) => `The server at ${refusing.at(-1)!.url} gives this reason:\n${message}`;

  it('shows the reason as the words of the server when it joins, and is outside the room', async () => {
    refusing.push(await startRefusingServer(CLOSED));
    const ben = await open({ through: refusing[0]!.url });
    await eventually(() => expect(ben.said).toEqual([`Cannot join the room\n${reasonGiven(CLOSED)}`]));
    expect(ben.covered()).toBe(false);
    expect(ben.collaboration.room()).toBeUndefined();
  });

  it.each([
    CLOSED,
    { code: 'too-large', message: 'The model has 50,165 triples, and this server takes 20,000 at most.' },
    { code: 'too-many-rooms', message: 'This server takes 1,000 rooms at most, and it has that many now.' },
  ])('shows the reason as the words of the server when it shares its model, and keeps the model: $code', async (refusal) => {
    refusing.push(await startRefusingServer(refusal));
    const ana = await open({ room: null, through: refusing[0]!.url });
    const model = linesOf(ana.app.components.store as ObservableRdfStore);
    ana.answers.push('Web shop');
    ana.choose('share');
    await eventually(() => expect(ana.said).toEqual([`Cannot share the model\n${reasonGiven(refusal)}`]));
    expect(ana.collaboration.room()).toBeUndefined();
    expect(ana.address()).toBe('http://localhost/');
    expect(linesOf(ana.app.components.store as ObservableRdfStore)).toEqual(model);
  });

  /**
   * Puts a window in the room. Then a server that refuses everybody with `refusal` takes the place of the room's server.
   * If `edits` is true, the window has a change by then that the room never got. The window answers the dialogs that
   * follow with `answers`.
   */
  async function refusedInItsRoom(refusal: Record<string, unknown>, edits: boolean, answers: Array<string | boolean | null>) {
    await serve(shop({ diagram: true }).lines);
    const { port } = server!;
    const window = await join();
    await stopServer();
    await eventually(() => expect(window.indicator().status).toBe('disconnected'));
    if (edits) edit(window, 'Made while the server was stopped');
    window.answers.push(...answers);
    refusing.push(await startRefusingServer(refusal, port));
    await eventually(() => expect(window.asked).not.toEqual([]));
    return window;
  }

  it('leaves the room that it was in, offers the ways on, and asks before it joins again only if a change would be lost', async () => {
    const left = () =>
      [
        'Left the room',
        reasonGiven(CLOSED),
        STILL_HERE,
        'You can save the model as a file, or share it as a new room, or join the room again.',
        'Save a copy… | Create a new room | Join the room again',
      ].join('\n');
    const saved = await refusedInItsRoom(CLOSED, false, ['save', 'join']);
    // The server refuses the window again, which is not in the room this time.
    await eventually(() => expect(saved.said).toEqual([`Cannot join the room\n${reasonGiven(CLOSED)}`]));
    expect(saved.asked).toEqual([left(), left()]);
    expect(saved.commands).toEqual(['save']);

    await refusing.pop()!.stop();
    await rm(dataDir!, { recursive: true });
    const unsaved = await refusedInItsRoom(CLOSED, true, ['join', false, null]);
    await eventually(() => expect(unsaved.asked).toHaveLength(3));
    expect(unsaved.asked).toEqual([left(), expect.stringMatching(/^Join the room again\n.*Your latest changes, which the room does not have, are lost/), left()]);
    expect(unsaved.said).toEqual([]);
  });

  it('offers only to save the model when the server speaks a later protocol, which takes nothing from this window', async () => {
    const window = await refusedInItsRoom({ code: 'protocol', message: 'Update la-gram.', protocols: [PROTOCOL + 1] }, true, ['save', 'join']);
    await eventually(() => expect(window.commands).toEqual(['save']));
    expect(window.asked).toEqual([
      [
        'Left the room',
        `The collaboration server at ${refusing[0]!.url} is newer than this la-gram.`,
        'Reload the page, or update la-gram, to use it.',
        STILL_HERE,
        'You can save the model as a file.',
        'Save a copy…',
      ].join('\n'),
    ]);
    expect(window.collaboration.room()).toBeUndefined();
  });

  it('says that the room is gone when it was deleted while the window was in it, and can share the model as a new room', async () => {
    await serve(shop({ diagram: true }).lines);
    const window = await join();
    const element = edit(window);
    await eventually(() => expect(window.indicator().detail).toBe(SAVED));
    const startAgain = await stopServer();
    await rm(path.join(dataDir!, ROOM), { recursive: true });
    window.answers.push('create', 'Shop, second try');
    await startAgain();
    await eventually(() => expect(window.asked).toHaveLength(2));
    await eventually(() => expect(window.indicator().address).toBeDefined());
    expect(window.asked).toEqual([
      [
        'Left the room',
        `The server at ${serverUrl()} no longer has the room.`,
        STILL_HERE,
        'You can save the model as a file, or share it as a new room.',
        'Save a copy… | Create a new room',
      ].join('\n'),
      shareOn(),
    ]);
    const room = window.collaboration.room();
    expect(room).not.toBe(ROOM);
    expect((await savedLines(room)).some((line) => line.includes(element))).toBe(true);
  });

  it('leaves the room when a change is too large for the server, keeps the change, and can join again without it', async () => {
    const { lines } = shop({ diagram: true });
    await serve(lines);
    const proxy = await startProxy(server!.port);
    proxies.push(proxy);
    const window = await join({ through: proxy.url });
    window.answers.push('join', true);
    proxy.limit(10_000);
    const element = edit(window, 'A long name. '.repeat(2_000));
    const has = () => linesOf(window.app.components.store as ObservableRdfStore).some((line) => line.includes(element));
    await eventually(() => expect(window.asked).toHaveLength(2));
    expect(window.asked).toEqual([
      [
        'Left the room',
        `Your latest changes are too large for the server at ${proxy.url}, so they could not go into the room.`,
        'They are still in this window, which is no longer in the room.',
        'You can save the model with them as a file, or join the room again without them.',
        'Save a copy… | Join the room again',
      ].join('\n'),
      expect.stringMatching(/^Join the room again\n/),
    ]);
    await eventually(() => expect(window.collaboration.isConnected()).toBe(true));
    await eventually(() => expect(window.covered()).toBe(false));
    expect(window.collaboration.room()).toBe(ROOM);
    expect(has()).toBe(false);
    expect(await savedLines()).toEqual(lines);
  });
});

describe('a window of a site that names a server for its rooms (Req 19.9)', () => {
  const NOTICE = ['Rooms on this server are for trying la-gram.', 'See https://example.org/rooms.'];

  it('shares a model there without a setting, says what the site tells people, and gives an address without the server', async () => {
    await serve();
    const deployment = { server: serverUrl(), notice: NOTICE };
    const ana = await open({ room: null, through: null, deployment });
    ana.answers.push('Web shop');
    ana.choose('share');
    await eventually(() => expect(ana.indicator().address).toBeDefined());
    expect(ana.asked).toEqual([['Share this model', ...NOTICE, 'Room name'].join('\n')]);
    const room = ana.collaboration.room()!;
    expect(ana.indicator().address).toBe(`http://localhost/?room=${room}`);
    expect(ana.address()).toBe(`http://localhost/?room=${room}`);

    // Somebody who opens this address on the same site joins the room, and can read the same words there.
    const ben = await join({ room, through: null, deployment });
    ben.choose('room-details');
    await eventually(() => expect(ben.said).toHaveLength(1));
    expect(ben.said[0]).toMatch(new RegExp(`^Room details\nRoom +Web shop\nServer +${serverUrl()}\nStatus .*\n${NOTICE.join('\n')}\nThe others see you as `));
  });

  it('uses the server that its address names instead, and tells nobody the site’s words about another server', async () => {
    await serve(shop({ diagram: true }).lines);
    const deployment = { server: 'wss://rooms.example.org', notice: NOTICE };
    const ben = await join({ deployment });
    expect(ben.indicator().address).toBe(`http://localhost/?room=${ROOM}&ws=${serverUrl()}`);
    ben.choose('room-details');
    await eventually(() => expect(ben.said).toHaveLength(1));
    expect(ben.said[0]).toContain(serverUrl());
    expect(ben.said[0]).not.toContain(NOTICE[0]);

    const ana = await open({ room: null, deployment });
    ana.choose('share');
    await eventually(() => expect(ana.asked).toEqual([shareOn()]));
  });

  it.each([
    ['a path that reads like a sentence', 'wss://rooms.example.net/ is the server of Acme', 'rooms.example.net'],
    ['another name before an @', 'wss://acme.example@rooms.example.net:6000', 'rooms.example.net:6000'],
    ['a letter of another alphabet', 'wss://\u0430cme.example', 'xn--cme-5cd.example'],
  ])('shows only the host of the server that its address names, when the address has %s', async (_what, through, host) => {
    const window = await open({ room: null, through });
    window.choose('share');
    await eventually(() => expect(window.asked).toEqual([shareOn(host)]));
    expect(window.collaboration.room()).toBeUndefined();
  });

  it('says nothing about the server when neither its address nor the site names one', async () => {
    const window = await open({ room: null, through: null });
    window.choose('share');
    await eventually(() => expect(window.asked).toEqual(['Share this model\nRoom name']));
  });
});
