// @vitest-environment jsdom
/**
 * The model tree's root is the model's name (Req 10.1) after the model's IRI moves — to another namespace in Model
 * settings (Req 9.7b), back by undo, or as a collaborator's or a restore's change brings it: it read *Model* once the
 * model was moved, the contents read change by change losing the model as its old IRI went.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { Quad } from '@rdfjs/types';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import type { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const { namedNode, quad } = DataFactory;

describe('the model tree’s root after the model’s IRI moves', () => {
  let app: App;
  let ui: MountedUi;

  beforeAll(async () => {
    app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
    const dialogs: Dialogs = {
      prompt: vi.fn(async () => null),
      form: vi.fn(async () => null),
      confirm: vi.fn(async () => true),
      choose: vi.fn(async () => null),
      info: vi.fn(async () => undefined),
      toast: vi.fn(),
    };
    const root = document.createElement('div');
    document.body.append(root);
    ui = mountUi(app, root, { dialogs });
    app.announceLoadedMetamodel();
  }, 60_000);

  afterAll(() => ui.dispose());

  /** The model as the tree's root names it. */
  const rootModel = () => ui.modelExplorer.contentsProvider?.()?.model;

  it('is the model’s name, its new IRI, after a move to another namespace, and after a change that moves it as a collaborator’s would', async () => {
    const { modelIri } = app.newModel('Shop', { namespace: 'https://example.org/shop/' });
    app.components.elementManager.createElement(AM4 + 'BusinessActor', modelIri, { label: 'Clerk' });
    expect(rootModel()).toEqual({ iri: modelIri, label: 'Shop' });

    const namespace = 'https://example.org/moved/';
    expect(app.setModelNamespace(namespace, { rename: true })).toBeGreaterThan(0);
    const moved = app.session.modelIri!;
    expect(moved.startsWith(namespace)).toBe(true);
    expect(rootModel()).toEqual({ iri: moved, label: 'Shop' });

    // The model's statements moved in one change, the new IRI's written before the old one's go.
    const store = app.components.store as unknown as ObservableRdfStore;
    const again = 'https://example.org/again/model';
    const its = store.getQuads(namedNode(moved) as never, null, null, null);
    store.batch(() => {
      store.addQuads(its.map((q) => quad(namedNode(again), q.predicate as never, q.object as never, q.graph as never) as unknown as Quad));
      store.removeQuads(its);
    });
    expect(rootModel()).toEqual({ iri: again, label: 'Shop' });
  });
});
