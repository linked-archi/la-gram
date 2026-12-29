/**
 * What is drawn above what (`rdf-ordering.ts`): lines above shapes; shapes in their drawing order (core-vis 0.10),
 * where they are added, moved and re-sorted; a new placement in front of what it overlaps (DO-4); annotations — what is
 * in an overlay (core-vis 0.13) — above the diagram's shapes and lines (AL-2), and one overlay above another (Req 3.51).
 */

import { describe, it, expect } from 'vitest';
import { inFront, lineIndex, overlayOfEnds, placeKey, shapeIndex, sortShapes } from '../rdf-ordering.js';

const shape = (nodeIri: string, zOrder?: number) => ({ id: nodeIri, businessObject: { iri: nodeIri, nodeIri, kind: 'element', ...(zOrder ? { zOrder } : {}) } });
const line = (id: string) => ({ id, waypoints: [] });
const OVERLAY = 'https://example.org/model/overlay/board';
/** A figure in the overlay: an annotation. */
const note = (nodeIri: string, zOrder?: number) => ({
  id: nodeIri,
  businessObject: { iri: nodeIri, kind: 'figure', overlay: OVERLAY, ...(zOrder ? { zOrder } : {}) },
});
/** A line from an annotation, in its overlay. */
const noteLine = (id: string) => ({ id, waypoints: [], businessObject: { iri: id, kind: 'connector', overlay: OVERLAY } });

describe('shapeIndex', () => {
  it('a shape goes among the shapes by drawing order — zOrder, then IRI — before the first line', () => {
    const parent = { children: [shape('a'), shape('c'), shape('z', 2), line('l1')] };
    expect(shapeIndex(parent, shape('b'))).toBe(1);
    expect(shapeIndex(parent, shape('y', 1))).toBe(2);
    // Above every shape: still under the lines.
    expect(shapeIndex(parent, shape('top', 5))).toBe(3);
    // No line: last.
    expect(shapeIndex({ children: [shape('a')] }, shape('b'))).toBeUndefined();
  });

  it('a shape already there is not counted; a line goes after the shapes, a label stays as it was', () => {
    const b = shape('b');
    expect(shapeIndex({ children: [shape('a'), b, shape('c'), line('l1')] }, b)).toBe(1);
    expect(shapeIndex({ children: [shape('a'), line('l1')] })).toBe(1);
  });
});

describe('sortShapes', () => {
  it('puts the shapes back in order in the places shapes held, the lines where they were; says which moved', () => {
    const [a, b, c] = [shape('a', 3), shape('b'), shape('c', 1)];
    const l = line('l1');
    const parent = { children: [a, b, c, l] };
    // Each of the three is in another place now.
    expect(sortShapes(parent).map((s) => s.id)).toEqual(['b', 'c', 'a']);
    expect(parent.children.map((s) => s.id)).toEqual(['b', 'c', 'a', 'l1']);
    expect(sortShapes(parent)).toEqual([]);
  });
});

describe('inFront (DO-4)', () => {
  const node = (nodeIri: string, x: number, zOrder?: number, parentNodeIri?: string) => ({
    nodeIri,
    ...(zOrder ? { zOrder } : {}),
    ...(parentNodeIri ? { parentNodeIri } : {}),
    bounds: { x, y: 0, width: 100, height: 50 },
  });

  it('a new placement under one it overlaps goes to the front of its place; over nothing, nothing is written', () => {
    const nodes = [node('a', 0, 4), node('b', 50, 2), node('new', 60), node('far', 500)];
    expect([...inFront(nodes, new Set(['new']))]).toEqual([['new', 5]]);
    expect(inFront(nodes, new Set(['far'])).size).toBe(0);
  });

  it('only among the placements in its place: a container’s contents are another place', () => {
    const nodes = [node('top', 0, 9), node('inside', 10, undefined, 'box'), node('box-sibling', 20, 1, 'box')];
    expect([...inFront(nodes, new Set(['inside']))]).toEqual([['inside', 2]]);
  });
});

describe('annotations above the diagram (AL-2)', () => {
  it('a shape of the diagram goes among the diagram’s shapes; an annotation after every line of the diagram', () => {
    const parent = { children: [shape('a'), shape('c'), line('l1'), note('n1'), note('n3'), noteLine('c1')] };
    expect(shapeIndex(parent, shape('b'))).toBe(1);
    expect(shapeIndex(parent, shape('top', 5))).toBe(2);
    expect(shapeIndex(parent, note('n2'))).toBe(4);
    // Above every annotation: still under the annotations' lines.
    expect(shapeIndex(parent, note('top', 5))).toBe(5);
    expect(shapeIndex({ children: [shape('a'), line('l1')] }, note('n1'))).toBeUndefined();
  });

  it('a line of the diagram goes under the annotations; an annotation’s line last', () => {
    const root = { children: [shape('a'), line('l1'), note('n1'), noteLine('c1')] };
    expect(lineIndex(root, line('l2'))).toBe(2);
    expect(lineIndex(root, noteLine('c2'))).toBeUndefined();
    expect(lineIndex({ children: [shape('a'), line('l1')] }, line('l2'))).toBeUndefined();
  });

  it('puts each child back in its run — the diagram’s shapes, its lines, the annotations, their lines — and says which moved', () => {
    const [a, b, n1, n2] = [shape('a', 2), shape('b'), note('n1', 3), note('n2')];
    const [l1, c1] = [line('l1'), noteLine('c1')];
    // As a collaborator's change can leave them: a figure taken into the overlay, drawn where it was.
    const parent = { children: [n1, c1, a, l1, n2, b] };
    sortShapes(parent);
    expect(parent.children.map((c) => c.id)).toEqual(['b', 'a', 'l1', 'n2', 'n1', 'c1']);
    expect(sortShapes(parent)).toEqual([]);
  });

  it('a line drawn from a figure is in the overlay one of its ends is in; a relationship’s line never', () => {
    const connector = { businessObject: { kind: 'connector' } };
    expect(overlayOfEnds(connector, note('n1'), shape('a'))).toBe(OVERLAY);
    expect(overlayOfEnds(connector, shape('a'), noteLine('c1'))).toBe(OVERLAY);
    expect(overlayOfEnds(connector, shape('a'), shape('b'))).toBeUndefined();
    expect(overlayOfEnds({ businessObject: { kind: 'relationship' } }, note('n1'), shape('a'))).toBeUndefined();
  });

  it('a new annotation goes in front among the annotations only, a new placement among the diagram’s only', () => {
    const at = (x: number) => ({ x, y: 0, width: 100, height: 50 });
    const nodes = [
      { nodeIri: 'a', zOrder: 4, bounds: at(0) },
      { nodeIri: 'n1', overlay: OVERLAY, zOrder: 2, bounds: at(30) },
      { nodeIri: 'new-note', overlay: OVERLAY, bounds: at(20) },
      { nodeIri: 'new-placement', bounds: at(40) },
    ];
    expect(placeKey(nodes[1])).not.toBe(placeKey(nodes[0]));
    // Under n1, which it overlaps: to the front of the annotations, not over `a`'s 4.
    expect([...inFront(nodes, new Set(['new-note']))]).toEqual([['new-note', 3]]);
    expect([...inFront(nodes, new Set(['new-placement']))]).toEqual([['new-placement', 5]]);
  });
});

describe('several overlays (Req 3.51)', () => {
  const [UPPER, LOWER, GONE] = ['upper', 'lower', 'gone'];
  const heights = new Map([[UPPER, 2], [LOWER, 1]]);
  const figure = (nodeIri: string, overlay: string, zOrder?: number) => ({
    id: nodeIri,
    businessObject: { iri: nodeIri, nodeIri, kind: 'figure', overlay, ...(zOrder ? { zOrder } : {}) },
  });
  const lineOf = (id: string, overlay: string) => ({ id, waypoints: [], businessObject: { iri: id, kind: 'connector', overlay } });

  it('sorts each overlay with its lines above all of a lower one, whatever the drawing orders are', () => {
    const parent = {
      children: [
        lineOf('upper line', UPPER),
        figure('upper note', UPPER),
        lineOf('lower line', LOWER),
        figure('lower note', LOWER, 9),
        figure('note without an overlay in the model', GONE, 99),
        line('l1'),
        shape('a'),
      ],
    };
    sortShapes(parent, heights);
    // An annotation whose overlay is not in the model is above the diagram and below every overlay.
    expect(parent.children.map((child) => child.id)).toEqual([
      'a', 'l1', 'note without an overlay in the model', 'lower note', 'lower line', 'upper note', 'upper line',
    ]);
    expect(sortShapes(parent, heights)).toEqual([]);
  });

  it('adds a shape and a line at the end of the part of their own overlay', () => {
    const parent = { children: [shape('a'), line('l1'), figure('m', LOWER), lineOf('n', LOWER), figure('o', UPPER), lineOf('p', UPPER)] };
    expect(shapeIndex(parent, figure('z', LOWER, 5), heights)).toBe(3);
    expect(shapeIndex(parent, figure('b', LOWER), heights)).toBe(2);
    expect(shapeIndex(parent, figure('z', UPPER, 5), heights)).toBe(5);
    expect(lineIndex(parent, lineOf('z', LOWER), heights)).toBe(4);
    expect(lineIndex(parent, lineOf('z', UPPER), heights)).toBeUndefined();
    expect(lineIndex(parent, line('l2'), heights)).toBe(2);
  });
});
