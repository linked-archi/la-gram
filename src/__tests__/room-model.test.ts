/**
 * Tests how the app takes the model of a collaboration room. The app takes it as it is, because whatever the app wrote
 * would reach everybody in the room (key design decision 150), and uses the metamodels that the model declares (151).
 * The tests put the room's model in the store as the room's connection does. A window that joins a real room is tested
 * in `src/collab/__tests__/start.test.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { quadsOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { T, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { createApp, type App } from '../app.js';

const MODEL = 'https://example.org/shop/model';
const AM3 = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
const AM4 = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
const BASIC = 'https://meta.linked.archi/basic/metamodel#Basic';
const MISSING = 'https://example.org/metamodel#Shop';
const COMPONENT = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';

let app: App;
/** What the app announced: the detail of each `model-loaded` and `view-opened` event. */
let announced: Array<Record<string, unknown>>;

beforeEach(async () => {
  app = await createApp({ assetMode: 'offline', validate: false });
  announced = [];
  for (const type of ['model-loaded', 'view-opened'] as const) app.components.eventBus.on(type, ({ detail }) => announced.push({ type, ...detail }));
});

const linesOf = (store: ObservableRdfStore) => modelQuads(store).map((q) => quadKey(q)).sort();
const modelLines = () => linesOf(app.components.store as ObservableRdfStore);
const loaded = () => app.loadedMetamodels().map((m) => m.metamodelIri);
const declares = (iri: string) => triple(nn(MODEL), T.modelConformsToMetamodel, nn(iri));

/**
 * Returns the statements of a model with an element that no view shows, and with a view for each entry of `views`, in
 * which the key is the view's label. `iris` has the views' IRIs by label.
 */
function shop({ views = {}, metamodels = [] }: { views?: Record<string, 'Diagram' | 'Catalog'>; metamodels?: string[] } = {}) {
  const store = new ObservableRdfStore(new OxigraphRdfStore());
  store.addQuads([triple(nn(MODEL), T.rdfType, T.Model), ...metamodels.map(declares)]);
  new OxigraphElementManager(store).createElement(COMPONENT, MODEL, { label: 'Orders' });
  const viewManager = new OxigraphViewManager(store);
  const iris = Object.fromEntries(
    Object.entries(views).map(([label, kind]) => [label, viewManager.createView(kind, undefined, { modelIri: MODEL, label }).value]),
  );
  return { quads: modelQuads(store), iris };
}

/** Replaces the model in the store, as the room's connection does when a window joins. */
function receive(quads: readonly Quad[]): void {
  const store = app.components.store as ObservableRdfStore;
  store.batch(() => {
    store.removeQuads(modelQuads(store));
    store.addQuads([...quads]);
  });
}

describe('the model of a room, taken by a window that joins', () => {
  it('is shown as it is, though it lacks what a file would be completed with when it is opened', async () => {
    receive(shop({ views: { Overview: 'Diagram' } }).quads);
    const inRoom = modelLines();
    expect(await app.openRoomModel()).toEqual({ missingMetamodels: [] });
    expect(modelLines()).toEqual(inRoom);
    expect(app.session.modelIri).toBe(MODEL);
  });

  it.each([
    ['the first diagram by name', { Roadmap: 'Diagram', Applications: 'Catalog', Landscape: 'Diagram' }, 'Landscape'],
    ['the first view when it has no diagram', { Vendors: 'Catalog', Applications: 'Catalog' }, 'Applications'],
    ['no view when it has none', {}, undefined],
  ] as const)('opens %s', async (_, views, expected) => {
    const { quads, iris } = shop({ views });
    receive(quads);
    await app.openRoomModel();
    const viewIri = expected && iris[expected];
    expect(announced).toEqual([
      { type: 'model-loaded', modelIri: MODEL, viewIri, remote: true },
      ...(viewIri ? [{ type: 'view-opened', viewIri }] : []),
    ]);
    expect(app.components.viewManager.getViews()).toHaveLength(Object.keys(views).length);
  });

  it('opens the view that the window has open, if the room’s model has it', async () => {
    const { quads, iris } = shop({ views: { Landscape: 'Diagram', Roadmap: 'Diagram' } });
    receive(quads);
    await app.openRoomModel();
    app.session.openView(iris.Roadmap!);
    announced.length = 0;
    // The window left the room and joins it again, for example.
    receive(quads);
    await app.openRoomModel();
    expect(announced.map((event) => event.viewIri)).toEqual([iris.Roadmap, iris.Roadmap]);
  });

  it('is announced as another model, also when its view ends in the same name as the one that is open', async () => {
    const before = app.session.namespace()!.namespace;
    const moved = modelLines().map((line) => line.replaceAll(before, 'https://example.org/shop/'));
    expect(moved.join('\n')).not.toContain(before);
    receive(quadsOf(moved.map((line) => `${line} .`)));
    await app.openRoomModel();
    expect(announced[0]).toMatchObject({ type: 'model-loaded', modelIri: app.session.modelIri });
    expect(app.session.modelIri).toContain('https://example.org/shop/');
    // With the IRI of the model before, the file in Git that the window's model is bound to would follow to this one.
    expect(announced[0]).not.toHaveProperty('previousModelIri');
  });

  it('is not opened if it has no model resource, and the window keeps its session', async () => {
    const { modelIri, activeViewIri } = app.session;
    const { quads } = shop();
    receive(quads.filter((quad) => !quad.object.equals(T.Model)));
    const inRoom = modelLines();
    expect(await app.openRoomModel()).toBeUndefined();
    expect(app.session.modelIri).toBe(modelIri);
    expect(app.session.activeViewIri).toBe(activeViewIri);
    expect(announced).toEqual([]);
    expect(modelLines()).toEqual(inRoom);
    // Opened as the window's own, it is completed as a file is.
    await app.openStoredModel('Shop');
    expect(app.session.modelLabel()).toBe('Shop');
    expect(app.components.viewManager.getViews()).toHaveLength(1);
  });

  it('brings its metamodels: those that it declares are loaded, the others unloaded, and one that is not found is named', async () => {
    receive(shop({ views: { Overview: 'Diagram' }, metamodels: [AM3, MISSING] }).quads);
    const inRoom = modelLines();
    expect(await app.openRoomModel()).toEqual({ missingMetamodels: [MISSING] });
    expect(loaded()).toEqual([AM3]);
    expect(modelLines()).toEqual(inRoom);
  });
});

describe('the metamodels of a room’s model, followed while the window is in the room', () => {
  beforeEach(async () => {
    receive(shop({ views: { Overview: 'Diagram' }, metamodels: [AM4] }).quads);
    await app.openRoomModel();
  });

  it('are loaded and unloaded as somebody else changes which the model declares, and nothing is written', async () => {
    const { store } = app.components;
    store.addQuads([declares(BASIC)]);
    let inRoom = modelLines();
    expect(await app.followMetamodels()).toEqual({ changed: true, missing: [] });
    expect(loaded()).toEqual([AM4, BASIC]);
    expect(modelLines()).toEqual(inRoom);

    store.removeQuads([declares(AM4)]);
    inRoom = modelLines();
    expect(await app.followMetamodels()).toEqual({ changed: true, missing: [] });
    expect(loaded()).toEqual([BASIC]);
    expect(modelLines()).toEqual(inRoom);
    expect(await app.followMetamodels()).toEqual({ changed: false, missing: [] });
  });

  it('are those declared at the end, when the declaration changes while one of them is loading', async () => {
    const { store } = app.components;
    store.addQuads([declares(AM3)]);
    const first = app.followMetamodels();
    store.removeQuads([declares(AM3)]);
    store.addQuads([declares(BASIC)]);
    const second = app.followMetamodels();
    await Promise.all([first, second]);
    expect(loaded().sort()).toEqual([AM4, BASIC].sort());
  });

  it('stay loaded while the model declares none', async () => {
    app.components.store.removeQuads([declares(AM4)]);
    expect(await app.followMetamodels()).toEqual({ changed: false, missing: [] });
    expect(loaded()).toEqual([AM4]);
  });
});
