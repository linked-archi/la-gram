import { decodeQuads, encodeQuads } from '@linked.archi/kernel/rdf-engine/term-codec.js';
import { quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import type { SessionOpen, SessionReply, SessionRequest } from '../packages/la-gram-session/protocol.js';
import { createApp } from './app.js';
import { mountUi } from './ui/mount-ui.js';

const root = document.getElementById('app')!;

async function startSession(input: SessionOpen, port: MessagePort): Promise<void> {
  const send = (reply: SessionReply) => port.postMessage(reply);
  send({ type: 'connected' });
  try {
    const assets = new Map(input.assets);
    const app = await createApp({
      assetMode: 'offline',
      assetSource: { kind: 'chain', fetch: async iri => assets.get(iri) ?? null },
      metamodels: input.metamodels,
      newModel: false,
      recordEdits: true,
      validationDelayMs: 300,
    });
    const loaded = new Set(app.loadedMetamodels().map(metamodel => metamodel.metamodelIri));
    const expected = new Set(input.loadedMetamodels);
    if (loaded.size !== expected.size || [...expected].some(iri => !loaded.has(iri))) {
      throw new Error('The session could not load the draft’s pinned metamodels.');
    }
    const quads = decodeQuads(input.quads);
    app.openEditingSnapshot(quads, input.modelIri, input.viewIri);
    const original = new Set(quads.map(quadKey));
    const opened = modelQuads(app.components.store);
    if (opened.length !== original.size || opened.some(quad => !original.has(quadKey(quad)))) {
      throw new Error('The editor could not open the exact RDF snapshot.');
    }
    root.replaceChildren();
    mountUi(app, root, { editingSession: true, language: input.language });
    app.announceLoadedMetamodel();
    port.onmessage = (event: MessageEvent<SessionRequest>) => {
      if (event.data?.type !== 'collect') return;
      if (document.querySelector('.la-dialog')) {
        send({ type: 'error', message: 'Finish the open la-gram dialog before applying the session.' });
        return;
      }
      if (document.querySelector('.la-busy')) {
        send({ type: 'error', message: 'Wait for la-gram to finish the current operation before applying the session.' });
        return;
      }
      const modelIri = app.session.modelIri;
      if (!modelIri) {
        send({ type: 'error', message: 'The editing session has no model.' });
        return;
      }
      try {
        send({ type: 'snapshot', modelIri, quads: encodeQuads(modelQuads(app.components.store)) });
      } catch (error) {
        send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    };
    send({ type: 'ready' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    root.textContent = message;
    send({ type: 'error', message });
  }
}

function onOpen(event: MessageEvent<SessionOpen>): void {
  if (window.parent === window || event.source !== window.parent || event.origin !== location.origin
    || event.data?.type !== 'la-gram:open-editing-session' || !event.ports[0]) return;
  window.removeEventListener('message', onOpen);
  void startSession(event.data, event.ports[0]);
}

window.addEventListener('message', onOpen);
