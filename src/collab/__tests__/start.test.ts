/**
 * Tests how a window of la-gram takes over the model of a room that it joins, above all when `model.nt` has a damaged
 * line (key design decision 140). The app, the connection and the collaboration server are the real ones. The toolbar,
 * the canvas and the address bar are stand-ins, so the tests need no DOM.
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
import type { MountedUi } from '../../ui/mount-ui.js';
import { startCollaboration, type Collaboration } from '../start.js';

const ROOM = 'shop-review-00001';
const MODEL = 'https://example.org/shop/model';
const SERVING = 'https://example.org/shop/relationship/1';
const AM4 = 'https://meta.linked.archi/archimate4/onto#';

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
});

/** Waits until `check` passes, for up to 20 seconds. */
const eventually = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: 20_000, interval: 25 });

const linesOf = (store: ObservableRdfStore) => modelQuads(store).map((q) => quadKey(q)).sort();

/**
 * Returns the lines of a model with two elements, one of which serves the other, and the elements' IRIs. If `diagram` is
 * true, the model has a diagram with a box for the first element, and `view` is the diagram's IRI.
 */
function shop({ diagram }: { diagram: boolean }): { lines: string[]; elements: string[]; view?: string } {
  const store = new ObservableRdfStore(new OxigraphRdfStore());
  store.addQuads([triple(nn(MODEL), T.rdfType, T.Model)]);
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
  if (!diagram) return { lines: linesOf(store), elements };
  const views = new OxigraphViewManager(store);
  const view = views.createView('Diagram', undefined, { modelIri: MODEL, label: 'Overview' }).value;
  views.addElementToView(view, elements[0]!, { x: 40, y: 60, width: 120, height: 55 });
  return { lines: linesOf(store), elements, view };
}

/** Starts a server with one room, whose `model.nt` has `lines`. */
async function serve(lines: readonly string[]): Promise<void> {
  dataDir = await mkdtemp(path.join(tmpdir(), 'la-gram-window-'));
  await new RoomStorage({ dataDir, trigOf: async () => '', log: () => undefined }).create(ROOM, 'Shop', docOfLines(lines));
  server = await startRoomServer({ port: 0, address: '127.0.0.1', dataDir, stopOnSignals: false, log: () => undefined });
}

/**
 * Joins the room in an app of its own, as a window does that is opened with the room's address. `shown` lists what the
 * window was told to show: the diagram of each model that was loaded, and each diagram that was opened.
 */
async function join(): Promise<{ app: App; shown: string[] }> {
  const app = await createApp({ assetMode: 'offline', validate: false });
  const shown: string[] = [];
  for (const type of ['model-loaded', 'view-opened'] as const) {
    app.components.eventBus.on(type, ({ detail }) => shown.push(`${type}: ${detail?.viewIri}`));
  }
  vi.stubGlobal('window', { location: { href: 'http://localhost/' }, history: { replaceState: () => undefined } });
  const ui = { appToolbar: {}, setCanvasMarkers: () => undefined, setLockedIris: () => undefined } as unknown as MountedUi;
  const collaboration = startCollaboration(app, ui, { room: ROOM, serverUrl: `ws://127.0.0.1:${server!.port}` });
  windows.push(collaboration);
  await eventually(() => expect(collaboration.isConnected()).toBe(true));
  return { app, shown };
}

/**
 * Creates an element in the window of `app`, waits until the server has saved it, and returns the room's other lines.
 * The room gets a window's changes in the order in which they were made, so these lines include every change that the
 * window made when it joined.
 */
async function savedAfterAnEdit(app: App): Promise<string[]> {
  const element = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Stock' }).value;
  const saved = await eventually(async () => {
    const text = await readFile(path.join(dataDir!, ROOM, 'model.nt'), 'utf8');
    expect(text).toContain(element);
    return text;
  });
  return saved
    .split('\n')
    .filter((line) => line && !line.includes(element))
    .map((line) => line.replace(/ \.$/, ''))
    .sort();
}

/** Cuts the line short that gives a thing the type `type`. */
const withoutType = (type: string) => (line: string) => (line.endsWith(`<${IRI.rdfType}> <${type}>`) ? line.slice(0, -5) : line);
/** Breaks an IRI wherever a line has it: two hexadecimal digits have to follow a `%`. */
const withBroken = (iri: string) => (line: string) => line.replaceAll(`<${iri}>`, `<${iri}%zz>`);

describe('a window that joins a room whose model has damaged lines', () => {
  it.each([
    ['the line that gives a box of the diagram its type', withoutType(IRI.ArchNode)],
    ['the line that gives the model its type', withoutType(IRI.Model)],
    ['every line about a relationship', withBroken(SERVING)],
  ])('shows the rest of the model, and repairs nothing in the room: %s', async (_, damage) => {
    const { lines, view } = shop({ diagram: true });
    const inRoom = lines.map(damage).sort();
    const intact = inRoom.filter((line) => lines.includes(line));
    expect(intact.length).toBeLessThan(lines.length);
    await serve(inRoom);

    const { app, shown } = await join();
    expect(linesOf(app.components.store as ObservableRdfStore)).toEqual(intact);
    expect(shown.slice(-2)).toEqual([`model-loaded: ${view}`, `view-opened: ${view}`]);
    expect(await savedAfterAnEdit(app)).toEqual(inRoom);
  });

  it('gets a new diagram in the room if the only one has lost its type, so that everybody draws in the same diagram', async () => {
    await serve(shop({ diagram: true }).lines.map(withoutType(IRI.View)));
    const { app: ana } = await join();
    await savedAfterAnEdit(ana);
    const { app: ben } = await join();
    expect(ben.session.activeViewIri).toBe(ana.session.activeViewIri);
    expect(ben.components.viewManager.getViews()).toHaveLength(1);
  });
});

describe('a window that joins a room whose model has no damaged line', () => {
  it('repairs what the model lacks, for everybody: elements that are in no diagram are placed in a new one', async () => {
    const { lines, elements } = shop({ diagram: false });
    await serve(lines);
    const { app: ana } = await join();
    await savedAfterAnEdit(ana);
    const { app: ben } = await join();
    const placesIn = ({ components, session }: App) => elements.map((element) => components.viewManager.getNode(session.activeViewIri!, element)?.bounds);
    expect(placesIn(ana)).toEqual([expect.anything(), expect.anything()]);
    expect(placesIn(ben)).toEqual(placesIn(ana));
  });
});
