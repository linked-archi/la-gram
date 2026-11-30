/**
 * Where a line read from an exchange file meets its nodes (`.agents/tasks/archimate-exchange/`, AX-2–AX-5). The
 * first cases are lines of a real diagram, its coordinates only, whose ends were measured where they are drawn.
 */

import { describe, it, expect } from 'vitest';
import { endOnBounds, lineEnds, overlapReference, overlapsBoth, routeWithEnds } from '../line-ends.js';

const group = { x: 816, y: 324, w: 340, h: 197 };
const left = { x: 384, y: 420, w: 120, h: 55 };

describe('a line with bends', () => {
  it('leaves straight across where its bend is beside the node, straight up or down where it is above or below', () => {
    expect(lineEnds(group, left, [{ x: 468, y: 494 }])).toEqual({ start: { x: 816, y: 494 }, end: { x: 468, y: 475 } });
  });

  it('meets a node at its nearest corner where its bend is diagonally off it', () => {
    expect(lineEnds(group, { x: 384, y: 520, w: 120, h: 55 }, [{ x: 960, y: 578 }])).toEqual({
      start: { x: 960, y: 521 },
      end: { x: 504, y: 575 },
    });
  });

  it('takes each end from the bend next to it', () => {
    const route = routeWithEnds({ x: 876, y: 186, w: 120, h: 55 }, { x: 384, y: 192, w: 120, h: 55 }, [
      { x: 912, y: 276 },
      { x: 480, y: 276 },
    ]);
    expect(route).toEqual([
      { x: 912, y: 241 },
      { x: 912, y: 276 },
      { x: 480, y: 276 },
      { x: 480, y: 247 },
    ]);
  });

  it('has no end where it ends on a line: that end is docked on the line when drawn', () => {
    expect(lineEnds(undefined, left, [{ x: 468, y: 494 }])).toEqual({ end: { x: 468, y: 475 } });
    expect(routeWithEnds(group, undefined, [{ x: 468, y: 494 }])).toEqual([
      { x: 816, y: 494 },
      { x: 468, y: 494 },
    ]);
  });
});

describe('a line with no bends', () => {
  it('runs straight across through the middle of what two nodes side by side share', () => {
    expect(lineEnds({ x: 876, y: 84, w: 120, h: 55 }, { x: 384, y: 72, w: 120, h: 55 }, [])).toEqual({
      start: { x: 876, y: 105 },
      end: { x: 504, y: 105 },
    });
  });

  it('runs straight up or down through the middle of what two nodes one above the other share', () => {
    expect(lineEnds(group, { x: 876, y: 186, w: 120, h: 55 }, [])).toEqual({ start: { x: 936, y: 324 }, end: { x: 936, y: 241 } });
  });

  it('runs corner to corner between nodes that share nothing on either axis', () => {
    expect(lineEnds({ x: 0, y: 0, w: 100, h: 50 }, { x: 200, y: 100, w: 100, h: 50 }, [])).toEqual({
      start: { x: 100, y: 50 },
      end: { x: 200, y: 100 },
    });
  });

  it('has no ends between nodes that overlap, or where one holds the other', () => {
    expect(lineEnds({ x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: 50, w: 100, h: 100 }, [])).toEqual({});
    expect(lineEnds({ x: 0, y: 0, w: 300, h: 300 }, { x: 50, y: 50, w: 100, h: 100 }, [])).toEqual({});
    expect(routeWithEnds({ x: 0, y: 0, w: 300, h: 300 }, { x: 50, y: 50, w: 100, h: 100 }, [])).toBeUndefined();
  });

  it('has no ends where one of them is on a line', () => {
    expect(lineEnds(group, undefined, [])).toEqual({});
  });
});

describe('the reference point of a line with no bends', () => {
  it('is the middle of the overlap on an axis the nodes share, of the gap on one they do not', () => {
    expect(overlapReference({ x: 0, y: 0, w: 100, h: 50 }, { x: 300, y: 20, w: 100, h: 50 })).toEqual({ x: 200, y: 35 });
  });

  it('is rounded toward zero, as whole units are halved', () => {
    expect(overlapReference({ x: 0, y: 0, w: 101, h: 50 }, { x: 300, y: 20, w: 100, h: 51 })).toEqual({ x: 200, y: 35 });
    expect(overlapReference({ x: 0, y: -101, w: 50, h: 50 }, { x: 100, y: -100, w: 50, h: 50 }).y).toBe(-75);
  });

  it('nodes overlapping on both axes are told apart from nodes touching at an edge', () => {
    expect(overlapsBoth({ x: 0, y: 0, w: 100, h: 100 }, { x: 99, y: 99, w: 10, h: 10 })).toBe(true);
    expect(overlapsBoth({ x: 0, y: 0, w: 100, h: 100 }, { x: 100, y: 0, w: 10, h: 10 })).toBe(false);
  });
});

describe('an end on a node', () => {
  const box = { x: 0, y: 0, w: 100, h: 50 };

  it('is on the facing side: left, right, top or bottom', () => {
    expect(endOnBounds(box, { x: -40, y: 20 })).toEqual({ x: 0, y: 20 });
    expect(endOnBounds(box, { x: 140, y: 20 })).toEqual({ x: 100, y: 20 });
    expect(endOnBounds(box, { x: 30, y: -40 })).toEqual({ x: 30, y: 0 });
    expect(endOnBounds(box, { x: 30, y: 90 })).toEqual({ x: 30, y: 50 });
  });

  it('is at the corner nearest a point diagonally off the node', () => {
    expect(endOnBounds(box, { x: -10, y: -10 })).toEqual({ x: 0, y: 0 });
    expect(endOnBounds(box, { x: 110, y: -10 })).toEqual({ x: 100, y: 0 });
    expect(endOnBounds(box, { x: -10, y: 60 })).toEqual({ x: 0, y: 50 });
    expect(endOnBounds(box, { x: 110, y: 60 })).toEqual({ x: 100, y: 50 });
  });

  it('takes a range as holding its left and top edges, not its right and bottom ones', () => {
    expect(endOnBounds(box, { x: 0, y: -40 })).toEqual({ x: 0, y: 0 });
    expect(endOnBounds(box, { x: 100, y: -40 })).toEqual({ x: 100, y: 0 });
    expect(endOnBounds(box, { x: -40, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(endOnBounds(box, { x: -40, y: 50 })).toEqual({ x: 0, y: 50 });
  });

  it('for a point inside the node, is on the sides nearer to it, at the middle where it is at the centre', () => {
    expect(endOnBounds(box, { x: 20, y: 40 })).toEqual({ x: 0, y: 50 });
    expect(endOnBounds(box, { x: 50, y: 10 })).toEqual({ x: 50, y: 0 });
    expect(endOnBounds(box, { x: 80, y: 25 })).toEqual({ x: 100, y: 25 });
  });
});
