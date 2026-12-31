/**
 * What `annotating.ts` says of an overlay in words, and when two names are the same to a person (Req 3.52). Also which
 * lines of a copy a paste leaves out or keeps in their overlay, because they were not drawn when they were copied
 * (Req 3.50).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { copyFromView, readFragment, writeFragment } from '@linked.archi/kernel/model-manager/clipboard.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { asPartOfDiagram, overlayHolds, overlaysInOrder, sameOverlayName, withLinesNotDrawn, withoutStrayLines } from '../annotating.js';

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

describe('the lines of a copy that were not drawn (Req 3.50)', () => {
  const store = new OxigraphRdfStore();
  const views = new OxigraphViewManager(store);
  const view = views.createView('Diagram', undefined, { label: 'Overview', modelIri: MODEL }).value;
  const [board, workshop] = ['Board', 'Workshop'].map((name) => {
    const { iri, add } = newOverlayChange(store, MODEL, name);
    store.addQuads(add);
    return iri;
  });
  const [left, right] = [0, 300].map((x) => views.addFigure(view, { kind: 'note', text: 'Ask Finance', bounds: { x, y: 0, width: 140, height: 40 } }));
  /** Adds a line between the two notes, in `overlay` or in the diagram, and returns its IRI. */
  const line = (overlay?: string) => views.addConnector(view, { sourceNodeIri: left!, targetNodeIri: right! }, undefined, undefined, overlay)!;
  const [ofDiagram, ofBoard, ofWorkshop] = [line(), line(board), line(workshop)];
  const copy = (...notes: string[]) => copyFromView(store, views, { modelIri: MODEL, viewIri: view, metamodelIris: [] }, notes);
  /** Returns the lines of the view that are in one of `overlays`. */
  const linesOf = (...overlays: string[]) => views.getLinks(view).filter((link) => link.overlay && overlays.includes(link.overlay));

  afterAll(() => store.dispose());

  it('returns the copy itself if the canvas drew every line of it', () => {
    const both = copy(left!, right!);
    expect([...both.links].sort()).toEqual([ofDiagram, ofBoard, ofWorkshop].sort());
    expect(withLinesNotDrawn(both, [])).toBe(both);
    expect(withoutStrayLines(both, () => false)).toBe(both);
    // The lines of both overlays are hidden, but a copy of one note has no line.
    const one = copy(left!);
    expect(withLinesNotDrawn(one, linesOf(board!, workshop!))).toBe(one);
  });

  it('leaves out a hidden line only if the model does not have its overlay, also in a copy from the system clipboard', () => {
    const hidden = readFragment(writeFragment(withLinesNotDrawn(copy(left!, right!), linesOf(board!, workshop!))))!;
    expect(withoutStrayLines(hidden, () => true)).toBe(hidden);
    expect([...withoutStrayLines(hidden, (overlay) => overlay === board).links].sort()).toEqual([ofDiagram, ofBoard].sort());
    expect(withoutStrayLines(hidden, () => false).links).toEqual([ofDiagram]);
  });

  it('makes the line of a shown overlay part of the diagram, and keeps the line of a hidden one in its overlay', () => {
    const inOverlays = (fragment: ReturnType<typeof copy>) =>
      fragment.quads.filter((quad) => quad.predicate.value === IRI.inOverlay).map((quad) => [quad.subject.value, quad.object.value]);
    const both = copy(left!, right!);
    expect(inOverlays(asPartOfDiagram(both, []))).toEqual([]);
    expect(inOverlays(asPartOfDiagram(withLinesNotDrawn(both, linesOf(board!)), []))).toEqual([[ofBoard, board]]);
  });
});
