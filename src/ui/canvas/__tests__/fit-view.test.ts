/** Which part of a diagram a canvas shows when it opens with all of the diagram in sight (Req 24.17). */
import { describe, it, expect } from 'vitest';
import { areaToShow, FIT_MARGIN, type Area } from '../fit-view.js';

const PANE = { width: 1000, height: 600 };

/** The scale at which `area` is shown in {@link PANE}, and the space around `content` in pixels of the screen. */
function shown(content: Area, area: Area, size = PANE) {
  const scale = size.width / area.width;
  expect(size.height / area.height).toBeCloseTo(scale, 10);
  const px = (length: number) => Math.round(length * scale * 1000) / 1000;
  return {
    scale,
    left: px(content.x - area.x),
    top: px(content.y - area.y),
    right: px(area.x + area.width - content.x - content.width),
    bottom: px(area.y + area.height - content.y - content.height),
  };
}

describe('the part of a diagram to show when all of it is to be in sight', () => {
  it('starts at the origin at 100 % when the diagram has room there', () => {
    expect(areaToShow({ x: 40, y: 60, width: 960, height: 540 }, PANE)).toEqual({ x: 0, y: 0, ...PANE });
  });

  it('starts at the origin at 100 % for an empty diagram', () => {
    expect(areaToShow({ x: 0, y: 0, width: 0, height: 0 }, PANE)).toEqual({ x: 0, y: 0, ...PANE });
  });

  it('makes a diagram that is too wide smaller, with the margin at its sides and the same space above and below', () => {
    const content = { x: 0, y: 0, width: 3000, height: 300 };
    const { scale, left, right, top, bottom } = shown(content, areaToShow(content, PANE)!);
    expect(scale).toBeCloseTo((PANE.width - 2 * FIT_MARGIN) / 3000, 10);
    expect([left, right]).toEqual([FIT_MARGIN, FIT_MARGIN]);
    expect(top).toBe(bottom);
    expect(top).toBeGreaterThan(FIT_MARGIN);
  });

  it('makes a diagram that is too high smaller, with the margin above and below and the same space at its sides', () => {
    const content = { x: 100, y: 0, width: 200, height: 2400 };
    const { scale, left, right, top, bottom } = shown(content, areaToShow(content, PANE)!);
    expect(scale).toBeCloseTo((PANE.height - 2 * FIT_MARGIN) / 2400, 10);
    expect([top, bottom]).toEqual([FIT_MARGIN, FIT_MARGIN]);
    expect(left).toBe(right);
    expect(left).toBeGreaterThan(FIT_MARGIN);
  });

  it.each([
    ['at a negative position', { x: -200, y: -100, width: 400, height: 200 }],
    ['far to the right and down', { x: 5000, y: 4000, width: 400, height: 200 }],
    ['of one box whose outline is cut at the origin', { x: -5, y: -5, width: 130, height: 65 }],
  ])('puts a small diagram %s in the middle at 100 %, and does not enlarge it', (_where, content) => {
    const { scale, left, right, top, bottom } = shown(content, areaToShow(content, PANE)!);
    expect(scale).toBe(1);
    expect([left, top]).toEqual([right, bottom]);
  });

  it('is nothing for a canvas without a size, such as one whose tab is hidden', () => {
    const content = { x: 0, y: 0, width: 3000, height: 300 };
    expect(areaToShow(content, { width: 0, height: 0 })).toBeUndefined();
    expect(areaToShow(content, { width: 1000, height: 0 })).toBeUndefined();
    expect(areaToShow(content, { width: NaN, height: NaN })).toBeUndefined();
  });

  it('still has a place and a size for a canvas narrower than its two margins', () => {
    const area = areaToShow({ x: 0, y: 0, width: 3000, height: 300 }, { width: 30, height: 600 })!;
    expect(Object.values(area).every(Number.isFinite)).toBe(true);
    expect(area.width).toBeGreaterThan(3000);
  });
});
