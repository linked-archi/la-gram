/** Laying out several diagrams as a model opens: the time they share, and what is said afterwards (Req 21.9). */
import { describe, it, expect, vi } from 'vitest';
import { gridNote, layOutInTurn, OPENING_LAYOUT_MS } from '../arrange-view.js';
import type { GridReason, LayoutResult } from '../../layout/layout-types.js';

const result = (reason?: GridReason): LayoutResult => ({ bounds: new Map(), routes: new Map(), engine: reason ? 'grid' : 'elk', ...(reason ? { reason } : {}) });

describe('laying out several diagrams in turn', () => {
  it('lays out each one, tells whose turn it is, and counts them', async () => {
    const progress = vi.fn();
    const layOut = vi.fn(async () => result());
    expect(await layOutInTurn(['a', 'b', 'c'], layOut, progress)).toBe('3 diagrams laid out');
    expect(layOut.mock.calls.map(([iri]: unknown[]) => iri)).toEqual(['a', 'b', 'c']);
    expect(progress.mock.calls).toEqual([[1], [2], [3]]);
    expect(await layOutInTurn(['a'], layOut, progress)).toBe('1 diagram laid out');
  });

  it('gives each diagram the time that the ones before it have left, and none once it is used up', async () => {
    let time = 5_000;
    const given: number[] = [];
    const layOut = async (_iri: string, timeoutMs: number) => {
      given.push(timeoutMs);
      time += 6_000;
      return result(timeoutMs > 0 ? undefined : 'timed-out');
    };
    const said = await layOutInTurn(['a', 'b', 'c', 'd'], layOut, () => {}, () => time);
    expect(given).toEqual([OPENING_LAYOUT_MS, 4_000, 0, 0]);
    expect(said).toBe('4 diagrams laid out (the layered layout took too long: 2 placed in a grid)');
  });

  it('names each reason for the grid with its number of diagrams', async () => {
    const reasons: Array<GridReason | undefined> = ['too-many', undefined, 'failed', 'too-many'];
    const said = await layOutInTurn(['0', '1', '2', '3'], async (iri) => result(reasons[Number(iri)]), () => {});
    expect(said).toBe('4 diagrams laid out (too many elements for the layered layout: 2 placed in a grid; the layered layout failed: 1 placed in a grid)');
  });

  it('says nothing when no diagram was laid out', async () => {
    expect(await layOutInTurn([], async () => result(), () => {})).toBe('');
    expect(await layOutInTurn(['gone'], async () => undefined, () => {})).toBe('');
  });

  it('says why one diagram is in the grid without a number, and nothing when it is not', () => {
    expect(gridNote('too-many')).toBe('too many elements for the layered layout: placed in a grid');
    expect(gridNote(undefined)).toBe('');
  });
});
