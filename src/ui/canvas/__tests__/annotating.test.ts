/**
 * What `annotating.ts` says of an overlay in words, and when two names are the same to a person (Req 3.52).
 */
import { describe, expect, it } from 'vitest';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { overlayHolds, overlaysInOrder, sameOverlayName } from '../annotating.js';

const MODEL = 'https://example.org/la/model';

describe('overlayHolds', () => {
  it('counts the annotations, the highlights and the diagrams that they are in', () => {
    const store = new OxigraphRdfStore();
    const views = new OxigraphViewManager(store);
    const { iri, add } = newOverlayChange(store, MODEL, 'Board');
    store.addQuads(add);
    const holds = () => overlayHolds(store, overlaysInOrder(store)[0]!);
    const [overview, details] = ['Overview', 'Details'].map((label) => views.createView('Diagram', undefined, { label, modelIri: MODEL }).value);
    const note = (view: string, overlay?: string) =>
      views.addFigure(view, { kind: 'note', text: 'Ask Finance', bounds: { x: 0, y: 0, width: 140, height: 40 }, ...(overlay ? { overlay } : {}) });
    const plain = note(overview!);
    expect(holds()).toBe('nothing yet');
    // A highlight is in the diagram of what it is laid over.
    views.setOverlayAppearance(overview!, plain, iri, { fillColor: '#fce8e6' });
    expect(holds()).toBe('1 highlight in 1 diagram');
    note(overview!, iri);
    expect(holds()).toBe('1 annotation and 1 highlight in 1 diagram');
    note(details!, iri);
    expect(holds()).toBe('2 annotations and 1 highlight in 2 diagrams');
    store.dispose();
  });
});

describe('sameOverlayName', () => {
  it('ignores capitals and the spaces around a name, and nothing else', () => {
    expect([sameOverlayName(' Team workshop', 'team Workshop '), sameOverlayName('Sprint 1', 'Sprint 10')]).toEqual([true, false]);
  });
});
