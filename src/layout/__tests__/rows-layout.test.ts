/** The layout of elements that no line joins: in rows, and not in one long row (Req 21.14). */
import { describe, it, expect } from 'vitest';
import type { Bounds } from '@linked.archi/kernel/model-manager/interfaces.js';
import { rowsLayout } from '../rows-layout.js';
import { layout } from '../layout-service.js';
import type { LayoutEngine } from '../elk-engine.js';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutDirection, type LayoutNode, type LayoutOptions } from '../layout-types.js';

const options = (over: Partial<LayoutOptions> = {}): LayoutOptions => ({ ...DEFAULT_LAYOUT_OPTIONS, ...over });
const boxes = (count: number, over: (i: number) => Partial<LayoutNode> = () => ({})): LayoutNode[] =>
  Array.from({ length: count }, (_, i) => ({ id: `n${i}`, width: 120, height: 55, key: String(i).padStart(4, '0'), ...over(i) }));
const place = (nodes: LayoutNode[], over: Partial<LayoutOptions> = {}) => rowsLayout({ nodes, edges: [] }, options(over)).bounds;
const extent = (bounds: Map<string, Bounds>) => {
  const all = [...bounds.values()];
  const [left, top] = [Math.min(...all.map((b) => b.x)), Math.min(...all.map((b) => b.y))];
  return { left, top, width: Math.max(...all.map((b) => b.x + b.width)) - left, height: Math.max(...all.map((b) => b.y + b.height)) - top };
};
const overlap = (a: Bounds, b: Bounds) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const expectApart = (bounds: Bounds[]) => bounds.forEach((a, i) => bounds.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));

describe('elements that no line joins', () => {
  it.each([12, 46, 300])('places %i boxes apart, about as wide for their height as a screen, from the origin', (count) => {
    const bounds = place(boxes(count));
    const { left, top, width, height } = extent(bounds);
    expect(bounds.size).toBe(count);
    expectApart([...bounds.values()]);
    expect([left, top]).toEqual([40, 40]);
    expect(width / height).toBeGreaterThan(1.7);
    expect(width / height).toBeLessThan(2.6);
  });

  it('places two boxes side by side, and one at the origin', () => {
    const [a, b] = [...place(boxes(2)).values()];
    expect(a!.y).toBe(b!.y);
    expect([...place(boxes(1)).values()]).toEqual([{ x: 40, y: 40, width: 120, height: 55 }]);
  });

  it('follows the order of the keys along each row, whatever the order given, and gives the same result again', () => {
    const nodes = boxes(9);
    const bounds = place([...nodes].reverse());
    const read = [...bounds].sort(([, a], [, b]) => a.y - b.y || a.x - b.x).map(([id]) => id);
    expect(read).toEqual(nodes.map((n) => n.id));
    expect([...place(nodes)].sort()).toEqual([...bounds].sort());
  });

  it('keeps the size of each box, and places boxes of different sizes apart', () => {
    const nodes = boxes(20, (i) => ({ width: 60 + 35 * (i % 5), height: 30 + 25 * (i % 4) }));
    const bounds = place(nodes);
    for (const n of nodes) expect(bounds.get(n.id)).toMatchObject({ width: n.width, height: n.height });
    expectApart([...bounds.values()]);
  });

  it('leaves the room between boxes that the spacing asks for', () => {
    for (const [spacing, gap] of [['compact', 30], ['normal', 50], ['roomy', 80]] as const) {
      const [a, b] = [...place(boxes(2), { spacing }).values()];
      expect(b!.x - a!.x - a!.width).toBe(gap);
    }
  });

  it.each<[LayoutDirection, 'x' | 'y', boolean]>([
    ['DOWN', 'y', false],
    ['UP', 'y', true],
    ['RIGHT', 'x', false],
    ['LEFT', 'x', true],
  ])('keeps the bands in order with %s, the boxes of no band after them', (direction, axis, reversed) => {
    const nodes = boxes(21, (i) => ({ ...(i < 14 ? { band: i % 2 } : {}), key: `${i < 14 ? i % 2 : 9}|${String(i).padStart(3, '0')}` }));
    const bounds = place(nodes, { direction, bands: true });
    expectApart([...bounds.values()]);
    const range = (band: number | undefined) => {
      const at = nodes.filter((n) => n.band === band).map((n) => bounds.get(n.id)![axis]);
      return [Math.min(...at), Math.max(...at)] as const;
    };
    const ranges = [range(0), range(1), range(undefined)];
    if (reversed) ranges.reverse();
    expect(ranges[0]![1]).toBeLessThan(ranges[1]![0]);
    expect(ranges[1]![1]).toBeLessThan(ranges[2]![0]);
  });

  it('places nested boxes inside their parent, below its name, and makes the parent large enough', () => {
    const padding = { top: 46, right: 12, bottom: 12, left: 12 };
    const nodes = [...boxes(8), ...boxes(7, (i) => ({ id: `in${i}`, parent: 'n3' })), { id: 'deep', width: 90, height: 40, parent: 'in2', key: 'd' }].map((n) =>
      n.id === 'n3' || n.id === 'in2' ? { ...n, padding } : n,
    );
    const bounds = place(nodes);
    const within = (child: string, parent: string) => {
      const [c, p] = [bounds.get(child)!, bounds.get(parent)!];
      expect(c.x).toBeGreaterThanOrEqual(p.x + 12);
      expect(c.y).toBeGreaterThanOrEqual(p.y + 46);
      expect(c.x + c.width).toBeLessThanOrEqual(p.x + p.width - 12);
      expect(c.y + c.height).toBeLessThanOrEqual(p.y + p.height - 12);
    };
    for (let i = 0; i < 7; i++) within(`in${i}`, 'n3');
    within('deep', 'in2');
    expectApart(boxes(8).map((n) => bounds.get(n.id)!));
    expectApart(Array.from({ length: 7 }, (_, i) => bounds.get(`in${i}`)!));
  });
});

describe('the layout service', () => {
  const never: LayoutEngine = { layout: () => Promise.reject(new Error('ELK was asked')) };

  it('places elements in rows without ELK, however many there are, when no line joins two of them', async () => {
    expect(await layout({ nodes: boxes(5), edges: [] }, options({ maxNodes: 3 }), never)).toMatchObject({ engine: 'rows' });
    // The line stands for the nesting, so it is not drawn.
    const nested = [...boxes(2), { id: 'in', width: 90, height: 40, parent: 'n0' }];
    expect((await layout({ nodes: nested, edges: [{ id: 'e', source: 'n0', target: 'in' }] }, options(), never)).engine).toBe('rows');
  });

  it('uses the grid at once when there is no time left', async () => {
    const joined = { nodes: boxes(2), edges: [{ id: 'e', source: 'n0', target: 'n1' }] };
    expect(await layout(joined, options({ timeoutMs: 0 }), never)).toMatchObject({ engine: 'grid', reason: 'timed-out' });
  });
});
