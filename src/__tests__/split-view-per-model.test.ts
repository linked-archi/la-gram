// @vitest-environment jsdom

/**
 * A model's panes, kept per model (Req 24.9), end to end: the editing session's put back, and the tabs of the model
 * left kept as another opens — one that conforms to a metamodel not loaded, one a collaborator in the room opens. Each
 * test, or its `describe`, mounts an app of its own.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { DiagramCanvas } from '../ui/canvas/diagram-canvas.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { LaViews, SESSION_VIEWS_KEY } from '../ui/dock/views.js';
import { MemoryStorage } from '../git/__tests__/memory-storage.js';
import { IRI, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import * as Y from 'yjs';
import { RdfYjsBinding } from '../rooms/client/rdf-yjs-binding.js';
import { INTENTS } from '../rooms/protocol.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { ModelIO } from '@linked.archi/kernel/import-export/model-io.js';
import { mountedApp, settled } from './split-view-support.js';

installJsdomSvgSupport();

describe('the editing session’s view (Req 24.9, VT-DD-9 d)', () => {
  it('is in use once the kept panes are back, not the pane that was in use when they were kept', async () => {
    // A model of two diagrams, as a host hands it over.
    const source = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
    const first = source.session.activeViewIri!;
    const second = source.session.createView('Diagram', { label: 'Second', open: false });
    const modelIri = source.session.modelIri!;
    const quads = modelQuads(source.components.store);
    // Kept in the editing session's own record: both, the second in use. Node's own `localStorage` stub shadows jsdom's
    // here; a store in memory stands in.
    vi.stubGlobal('localStorage', new MemoryStorage());
    const kept = new LaViews();
    kept.recordKey = SESSION_VIEWS_KEY;
    document.body.append(kept);
    await kept.updateComplete;
    kept.model = modelIri;
    kept.addPane('kept-1', document.createElement('div'), { title: 'First', view: first });
    kept.addPane('kept-2', document.createElement('div'), { title: 'Second', view: second, from: 'kept-1', side: 'tab' });
    kept.flush();
    expect(kept.kept(modelIri)?.inUse).toBe('kept-2');
    kept.dispose();
    kept.remove();

    // The editor opens the model on the first.
    const editing = await createApp({ assetMode: 'offline', validationDelayMs: 0, newModel: false, recordEdits: true });
    editing.openEditingSnapshot(quads, modelIri, first);
    const root = document.createElement('div');
    document.body.append(root);
    const dialogs: Dialogs = {
      prompt: vi.fn(async () => null),
      form: vi.fn(async () => null),
      confirm: vi.fn(async () => true),
      choose: vi.fn(async () => null),
      info: vi.fn(async () => undefined),
      toast: vi.fn(),
    };
    const mounted = mountUi(editing, root, { editingSession: true, dialogs, pickFile: async () => null, saveFile: () => undefined });
    try {
      await vi.waitFor(() => expect(mounted.panes()).toHaveLength(2));
      await settled();
      expect(mounted.panes().map((p) => p.viewIri)).toEqual([first, second]);
      expect(editing.session.activeViewIri).toBe(first);
      expect(mounted.panes().find((p) => p.inUse)!.viewIri).toBe(first);
    } finally {
      mounted.dispose();
      root.remove();
      vi.unstubAllGlobals();
    }
  });
});

describe('a model opened that conforms to a metamodel not loaded (Req 24.9)', () => {
  /** A model file of `model`, conforming to ArchiMate 3.2 or 4.0, with one element and the `views` given. */
  const modelFile = (model: string, archimate: 3 | 4, views = '') => {
    const [metamodel, onto] =
      archimate === 3
        ? ['https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2', 'https://meta.linked.archi/archimate3/onto#']
        : ['https://meta.linked.archi/archimate4/metamodel#ArchiMate4', 'https://meta.linked.archi/archimate4/onto#'];
    return `
@base <${model}/> .
@prefix arch: <https://meta.linked.archi/core#> .
@prefix am: <${onto}> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<graph/model> {
  <${model}> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <${metamodel}> .
}
<graph/semantic> {
  <element/teller> a am:BusinessActor, arch:Element, arch:ModelConcept ; arch:inModel <${model}> ; skos:prefLabel "Teller"@en .
  ${views}
}
`;
  };
  /** A view of `model`'s, of a kind, in its file. */
  const viewIn = (model: string, view: string, kind: 'Diagram' | 'Catalog') =>
    `<${view}> a arch:View, arch:${kind}, arch:ModelConcept ; arch:inModel <${model}> ; skos:prefLabel "${kind}"@en .`;

  let own: App;
  let mounted: MountedUi;
  let dispose: () => void;
  let left: string;
  let leftNamespace: string;
  /** The model each view is opened in, as it opens. */
  const openedIn: Array<string | undefined> = [];
  const onOpened = () => openedIn.push(own.session.modelIri);

  beforeAll(async () => {
    // The tabs kept per model, in a store of the test's own: Node's `localStorage` shadows jsdom's.
    vi.stubGlobal('localStorage', new MemoryStorage());
    ({ app: own, ui: mounted, dispose } = await mountedApp());
    own.components.eventBus.on('view-opened', onOpened);
    left = own.session.modelIri!;
    leftNamespace = own.session.namespace()!.namespace;
  }, 60_000);

  afterAll(() => {
    own.components.eventBus.off('view-opened', onOpened);
    dispose();
    vi.unstubAllGlobals();
  });

  const inModel = (view: string) =>
    own.components.store.getQuads(nn(view) as never, nn(IRI.inModel) as never, null, null).map((q) => q.object.value);
  /** `model`'s file opened: a view opened only once the model is the session's, the view it opens on its own. */
  const opens = async (model: string, text: string): Promise<string> => {
    openedIn.length = 0;
    const opened = await own.openModel(text, 'shop.trig');
    await settled();
    await settled();
    expect(opened.modelIri).toBe(model);
    expect(openedIn.length).toBeGreaterThan(0);
    expect(openedIn.every((m) => m === model)).toBe(true);
    expect(opened.viewIri.startsWith(`${model}/view/`)).toBe(true);
    expect(inModel(opened.viewIri)).toEqual([model]);
    expect(own.saveModel('trig').text).not.toContain(leftNamespace);
    return opened.viewIri;
  };

  it('makes a view for an ArchiMate 3.2 model with none, opened while 4.0 is loaded, in that model, and keeps the tabs of the model left', async () => {
    const first = own.session.activeViewIri!;
    const second = own.session.createView('Diagram', { label: 'Second', open: false });
    await mounted.split('side-by-side', second);
    mounted.views.flush();
    expect(mounted.views.kept(left)?.panes.map((p) => p.view)).toEqual([first, second]);
    await opens('https://example.org/la/model/shop', modelFile('https://example.org/la/model/shop', 3));
    mounted.views.flush();
    expect(mounted.views.kept(left)?.panes.map((p) => p.view)).toEqual([first, second]);
  });

  it('makes a view for an ArchiMate 4.0 model whose one view is a catalog, opened while 3.2 is loaded, in that model', async () => {
    const model = 'https://example.org/la/model/shop2';
    const catalog = `${model}/view/list`;
    expect(await opens(model, modelFile(model, 4, viewIn(model, catalog, 'Catalog')))).not.toBe(catalog);
  });

  it('opens the diagram of an ArchiMate 3.2 model, opened while 4.0 is loaded, once the model is the session’s', async () => {
    const model = 'https://example.org/la/model/shop3';
    const diagram = `${model}/view/main`;
    expect(await opens(model, modelFile(model, 3, viewIn(model, diagram, 'Diagram')))).toBe(diagram);
  });

  it('opens and draws no view while a file of the same model opens, one conforming to a metamodel not loaded', async () => {
    // The model open, on ArchiMate 3.2 (the test before opened it); its file of the same IRI, on 4.0, not loaded, with a
    // diagram the tab in use does not show.
    expect(own.loadedMetamodels().map((m) => m.metamodelIri)).not.toContain('https://meta.linked.archi/archimate4/metamodel#ArchiMate4');
    const model = own.session.modelIri!;
    const other = `${model}/view/other`;
    expect(own.session.activeViewIri).not.toBe(other);
    // From the call until the session adopts the model — told by `adopt` itself, not by the flag the guard reads.
    let reading = false;
    const opening: string[] = [];
    const onOpening = () => {
      if (reading) opening.push('view-opened');
    };
    own.components.eventBus.on('view-opened', onOpening);
    const showView = DiagramCanvas.prototype.showView;
    const drawn = vi.spyOn(DiagramCanvas.prototype, 'showView').mockImplementation(function (this: DiagramCanvas, ...args: Parameters<DiagramCanvas['showView']>) {
      if (reading) opening.push('drawn');
      return showView.apply(this, args);
    });
    const adopt = own.session.adopt;
    const adopting = vi.spyOn(own.session, 'adopt').mockImplementation((...args: Parameters<App['session']['adopt']>) => {
      reading = false;
      return adopt.apply(own.session, args);
    });
    try {
      reading = true;
      const opened = await own.openModel(modelFile(model, 4, viewIn(model, other, 'Diagram')), 'shop.trig');
      await settled();
      expect(adopting).toHaveBeenCalledTimes(1);
      expect(opened.viewIri).toBe(other);
      expect(opening).toEqual([]);
      expect(own.session.activeViewIri).toBe(other);
    } finally {
      adopting.mockRestore();
      drawn.mockRestore();
      own.components.eventBus.off('view-opened', onOpening);
    }
  });
});

describe('a collaborator in the room opening another model (Req 24.9)', () => {
  beforeAll(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterAll(() => vi.unstubAllGlobals());

  it('keeps the tabs of the model left as they were, though the model reaches the room as two updates: removed, then the new one', async () => {
    const { app: own, ui: mounted, dispose } = await mountedApp();
    // This peer and a collaborator, each bound to the room's document, each update relayed in a task of its own, as a
    // server relays it.
    const peerDoc = new Y.Doc();
    const otherDoc = new Y.Doc();
    const relayed: string[] = [];
    otherDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'relay') return;
      relayed.push('update');
      setTimeout(() => Y.applyUpdate(peerDoc, update, 'relay'), 0);
    });
    peerDoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'relay') Y.applyUpdate(otherDoc, update, 'relay');
    });
    // As `collab/start.ts` binds this peer.
    own.collaborationRoom = 'shop';
    const peer = new RdfYjsBinding(own.components.store as unknown as ObservableRdfStore, peerDoc, {
      singleValued: () => own.singleValued(),
      onRemoteChange: () => {
        own.session.resync();
        own.components.eventBus.emit('model-changed', { origin: 'remote' });
      },
    });
    peer.start(INTENTS.create);
    const otherStore = new ObservableRdfStore(new OxigraphRdfStore());
    const other = new RdfYjsBinding(otherStore, otherDoc, {});
    other.start(INTENTS.join);
    try {
      const left = own.session.modelIri!;
      const first = own.session.activeViewIri!;
      const second = own.session.createView('Diagram', { label: 'Second', open: false });
      await mounted.split('side-by-side', second);
      await settled();
      await settled();
      mounted.views.flush();
      relayed.length = 0;
      const model = 'https://example.org/la/model/shop';
      new ModelIO(otherStore).load(
        `
@prefix arch: <https://meta.linked.archi/core#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<${model}> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
<${model}/view/main> a arch:View, arch:Diagram, arch:ModelConcept ; arch:inModel <${model}> ; skos:prefLabel "Main"@en .
`,
        'shop.ttl',
      );
      expect(relayed).toHaveLength(2);
      for (let i = 0; i < 6; i++) await settled();
      mounted.views.flush();
      expect(own.session.modelIri).toBe(model);
      expect(mounted.views.kept(left)?.panes.map((p) => p.view)).toEqual([first, second]);
    } finally {
      peer.stop();
      other.stop();
      own.collaborationRoom = undefined;
      dispose();
    }
  }, 60_000);
});
