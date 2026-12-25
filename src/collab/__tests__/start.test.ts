/**
 * Tests how a window of la-gram takes the model of a room that it joins: as it is, whatever the model lacks (key design
 * decision 150), also when `model.nt` has a damaged line (140), and with the metamodels that the model declares (151).
 * Then what the room's menu does (153), and the name that the others see (155).
 * The app, the connection and the collaboration server are the real ones. The toolbar, the canvas, the dialogs, the
 * clipboard and the address bar are stand-ins, so the tests need no DOM.
 *
 * What a person sees of a room is tested in `tests/browser/rooms.spec.ts` and `tests/browser/workbench.spec.ts`.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { IRI, T, nn, triple, tripleTerm } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { createApp, type App } from '../../app.js';
import { startRoomServer, type RoomServer } from '../../rooms/server/server.js';
import { RoomStorage, docOfLines } from '../../rooms/server/storage.js';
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

let dataDir: string | undefined;
let server: RoomServer | undefined;
const windows: Collaboration[] = [];

afterEach(async () => {
  for (const window of windows.splice(0)) window.leave();
  await server?.stop();
  server = undefined;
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

/** Starts a server with one room, whose `model.nt` has `lines`. */
async function serve(lines: string[]): Promise<void> {
  dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-window-'));
  await new RoomStorage({ dataDir, trigOf: async () => '', log: () => undefined }).create(ROOM, 'Shop', docOfLines(lines));
  server = await startRoomServer({ port: 0, address: '127.0.0.1', dataDir, stopOnSignals: false, log: () => undefined });
}

/** The address of the test's server. */
const serverUrl = () => `ws://127.0.0.1:${server!.port}`;

/** A window of la-gram, with an app of its own. */
interface JoiningWindow {
  app: App;
  collaboration: Collaboration;
  /** What the window was told to show: the view of each model that was loaded, and each view that was opened. */
  shown: string[];
  /** The messages and dialogs that the window showed. */
  said: string[];
  /** Whether the window is covered. */
  covered(): boolean;
  /** The address in the address bar. */
  address(): string;
  /** What the toolbar's button shows. */
  indicator(): CollabIndicator;
  /** Chooses a command of the toolbar's button, as `mount-ui` passes it on. */
  choose(command: 'share' | 'room-details' | 'copy-room-address' | 'leave-room'): void;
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
  let address = options.address ?? 'http://localhost/';
  const history = { replaceState: (_state: unknown, _title: string, url: URL) => void (address = String(url)) };
  const location = {
    get href() {
      return address;
    },
    origin: 'http://localhost',
    pathname: '/',
  };
  vi.stubGlobal('window', { location, history });
  let covers = 0;
  const appToolbar = {} as { collab: CollabIndicator };
  const ui = {
    appToolbar,
    setCanvasMarkers: () => undefined,
    setLockedIris: () => undefined,
    report: (message: string) => void said.push(message),
    cover: () => {
      covers++;
      return { say: () => undefined, removeCancel: () => undefined, close: () => void covers-- };
    },
  } as unknown as MountedUi;
  const room = options.room === undefined ? ROOM : options.room;
  const collaboration = startCollaboration(app, ui, {
    ...(room !== null ? { room } : {}),
    serverUrl: serverUrl(),
    ...(options.userName ? { userName: options.userName } : {}),
  });
  windows.push(collaboration);
  return {
    app,
    collaboration,
    shown,
    said,
    covered: () => covers > 0,
    address: () => address,
    indicator: () => appToolbar.collab,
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

/** Returns the lines of the room's `model.nt`, sorted. */
async function savedLines(): Promise<string[]> {
  const text = await readFile(path.join(dataDir!, ROOM, 'model.nt'), 'utf8');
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
        'Status  connected',
        'The others see you as Ana.',
        'Whoever opens this address joins the room:',
        address,
      ]);
      expect(details.mock.calls.at(-1)![2]).toEqual({ copy: { label: 'Copy address', text: address } } satisfies DetailsOptions);
    }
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
