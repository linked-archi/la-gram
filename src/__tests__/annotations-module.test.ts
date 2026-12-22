// @vitest-environment jsdom

/**
 * Tests the interface when it starts with the *Annotations* module off (Req 3.50).
 *
 * `index.ts` reads `?annotations=off` and the user's saved choice before it mounts the interface, and passes the
 * result as `MountOptions.annotations`. A model that opens together with the page is then never drawn with its
 * annotations first. The deployment's configuration is applied later, by a call of `setAnnotations`.
 *
 * The workbench test (*annotations over a diagram*) covers switching the module while la-gram runs.
 */

import { describe, it, expect, vi } from 'vitest';
import { createApp } from '../app.js';
import { mountUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import { newOverlayChange, overlaysOf } from '@linked.archi/kernel/model-manager/overlays.js';
import { ANNOTATIONS_OFF } from '../ui/canvas/annotating.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';

/** Starts la-gram's interface with the *Annotations* module off, as `index.ts` mounts it for `?annotations=off`. */
async function start() {
  const toast = vi.fn();
  const dialogs: Dialogs = {
    prompt: vi.fn(async () => null),
    form: vi.fn(async () => null),
    confirm: vi.fn(async () => true),
    choose: vi.fn(async () => null),
    info: vi.fn(async () => undefined),
    toast,
  };
  const app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = mountUi(app, root, { dialogs, pickFile: async () => null, saveFile: () => undefined, annotations: false });
  app.announceLoadedMetamodel();
  await ui.canvasToolbar.updateComplete;
  const registry = () => (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
  return {
    app,
    ui,
    toast,
    /** Returns how many times the notice that the model's annotations are not drawn has been shown. */
    said: () => toast.mock.calls.filter((call) => call[0] === ANNOTATIONS_OFF).length,
    /** Returns whether the canvas draws the element or the figure with this IRI. */
    drawn: (iri: string) => Boolean(registry().get(iri)),
    /** Removes the interface from the page. */
    stop: () => {
      ui.dispose();
      root.remove();
    },
  };
}

describe('the interface started with the Annotations module off (Req 3.50)', () => {
  it('draws no annotation and offers no action on annotations from the start; shows the notice once, and only after setAnnotations says that the module is offered; draws and offers annotations when the module is switched on', async () => {
    const { app, ui, toast, said, drawn, stop } = await start();
    try {
      const toolbar = ui.canvasToolbar;
      const drawIn = () => toolbar.shadowRoot!.querySelector('select[data-action="draw-in"]');
      expect([toolbar.annotating, ui.diagramCanvas.annotatingOn(), drawIn()]).toEqual([false, false, null]);

      // The model gets an annotation before the deployment's configuration is read. The annotation is not drawn, and
      // no notice is shown yet.
      const store = app.components.store;
      const views = app.components.viewManager;
      const view = app.session.activeViewIri!;
      const overlay = newOverlayChange(store, app.session.modelIri!, 'Board');
      store.addQuads(overlay.add);
      const note = views.addFigure!(view, { kind: 'note', text: 'Recheck', bounds: { x: 100, y: 100, width: 185, height: 80 }, overlay: overlay.iri });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      expect([drawn(note), said()]).toEqual([false, 0]);

      // If the deployment makes the module unavailable, no notice is shown. If the deployment offers the module and
      // has it off, the notice is shown once.
      ui.setAnnotations(false, false);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      expect(said()).toBe(0);
      ui.setAnnotations(false);
      ui.setAnnotations(false);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      expect([said(), drawn(note)]).toEqual([1, false]);
      expect(toast.mock.calls.find((call) => call[0] === ANNOTATIONS_OFF)).toEqual([ANNOTATIONS_OFF, 'info']);

      // When the module is switched on, the annotation is drawn and *Draw in* is offered.
      ui.setAnnotations(true);
      await toolbar.updateComplete;
      expect([toolbar.annotating, ui.diagramCanvas.annotatingOn(), Boolean(drawIn()), drawn(note), said()]).toEqual([true, true, true, true, 1]);
    } finally {
      stop();
    }
  }, 60_000);

  it('shows the notice once for each model: for a highlight alone but not for an overlay that holds nothing, not again when the session announces the same model again, and for another model only after the view of that model is drawn', async () => {
    const { app, ui, toast, said, drawn, stop } = await start();
    try {
      const store = app.components.store;
      const views = app.components.viewManager;
      const session = app.session;
      /** Tells the interface that a collaborator changed the model. */
      const changed = () => app.components.eventBus.emit('model-changed', { origin: 'remote' });
      // The element of the first model, and whether the canvas drew that element at each time the notice was shown.
      let marked = '';
      const drawnWhenSaid: boolean[] = [];
      toast.mockImplementation((message: unknown) => {
        if (message === ANNOTATIONS_OFF) drawnWhenSaid.push(drawn(marked));
      });
      ui.setAnnotations(false);

      // Three overlays that hold nothing give the model no annotation to see, so no notice is shown. la-gram lists
      // overlays by name, so *Board* is neither the first overlay nor the last.
      for (const name of ['Aside', 'Corner']) store.addQuads(newOverlayChange(store, session.modelIri!, name).add);
      const overlay = newOverlayChange(store, session.modelIri!, 'Board');
      store.addQuads(overlay.add);
      changed();
      expect(said()).toBe(0);
      // A highlight over an element, in *Board*, is then the model's only annotation, and the notice is shown.
      marked = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, session.modelIri!, { label: 'Marked' }).value;
      const node = views.addElementToView(session.activeViewIri!, marked, { x: 100, y: 100, width: 160, height: 80 });
      changed();
      expect(said()).toBe(0);
      views.setOverlayAppearance!(session.activeViewIri!, node, overlay.iri, { fillColor: '#fce8e6' });
      changed();
      expect([overlaysOf(store).map((o) => [o.name, o.members, o.highlights]), said()]).toEqual([[['Aside', 0, 0], ['Board', 0, 1], ['Corner', 0, 0]], 1]);
      const original = { iri: session.modelIri!, text: app.saveModel('trig').text };

      // The session announces the same model again when la-gram takes a room's model and after each reconnection to
      // a room, and after a move to another namespace. The notice is not shown a second time.
      session.adopt({ emit: true });
      expect(said()).toBe(1);
      app.setModelNamespace('https://example.org/moved/');
      marked = views.getNodes(session.activeViewIri!).find((n) => !n.figure)!.elementIri!;
      expect([marked.startsWith('https://example.org/moved/'), drawn(marked), said()]).toEqual([true, true, 1]);
      // The moved model is now the model that the session can announce again.
      session.adopt({ emit: true });
      expect(said()).toBe(1);

      // A new model has no annotations, so no notice is shown for it. Opening the first model again from its file
      // shows the notice for that model. The notice has to come after the canvas has drawn the model's view,
      // because la-gram removes a notice after a few seconds.
      const first = { iri: session.modelIri!, namespace: session.namespace()!.namespace, text: app.saveModel('trig').text };
      app.newModel('Other');
      expect([session.modelIri === first.iri, drawn(marked), said()]).toEqual([false, false, 1]);
      await app.openModel(first.text, 'annotated.trig');
      expect([session.modelIri, drawn(marked), said(), drawnWhenSaid]).toEqual([first.iri, true, 2, [true, true]]);
      // The opened model is now the model that the session can announce again.
      session.adopt({ emit: true });
      expect(said()).toBe(2);
      // Opening a file of the model that is shown also announces the same model again.
      await app.openModel(first.text, 'annotated.trig');
      expect(said()).toBe(2);

      // A new model in the namespace of the model before it has the IRI of that model, but is another model. When a
      // collaborator adds its first annotations, which are a note and a highlight over an element, the notice is shown.
      app.newModel('Again', { namespace: first.namespace });
      expect([session.modelIri, overlaysOf(store), said()]).toEqual([first.iri, [], 2]);
      const board = newOverlayChange(store, session.modelIri!, 'Board');
      store.addQuads(board.add);
      views.addFigure!(session.activeViewIri!, { kind: 'note', text: 'Recheck', bounds: { x: 100, y: 100, width: 185, height: 80 }, overlay: board.iri });
      const again = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, session.modelIri!, { label: 'Marked again' }).value;
      const againNode = views.addElementToView(session.activeViewIri!, again, { x: 400, y: 100, width: 160, height: 80 });
      views.setOverlayAppearance!(session.activeViewIri!, againNode, board.iri, { fillColor: '#fce8e6' });
      changed();
      expect([overlaysOf(store).map((o) => [o.members, o.highlights]), said()]).toEqual([[[1, 1]], 3]);

      // The file that was saved before the model was moved to another namespace holds a model whose IRI is not the
      // IRI of the model that is shown. The notice has already been shown for the model that is shown. Opening the
      // file shows the notice once more, because the file holds another model.
      await app.openModel(original.text, 'original.trig');
      expect([session.modelIri === original.iri, original.iri === first.iri, said()]).toEqual([true, false, 4]);

      // A new model is also a model that the session can announce again. When a collaborator adds the first annotation
      // of the new model, the notice is shown. The notice is not shown a second time when the session announces that
      // model again.
      app.newModel('Last');
      const last = newOverlayChange(store, session.modelIri!, 'Board');
      store.addQuads(last.add);
      views.addFigure!(session.activeViewIri!, { kind: 'note', text: 'Recheck', bounds: { x: 100, y: 100, width: 185, height: 80 }, overlay: last.iri });
      changed();
      expect([session.modelIri === original.iri, said()]).toEqual([false, 5]);
      session.adopt({ emit: true });
      expect(said()).toBe(5);
    } finally {
      stop();
    }
  }, 60_000);
});
