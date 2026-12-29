/**
 * The layout of a diagram in which no line joins two elements (Req 21.14): the elements in rows. ELK's layered layout
 * would put them all in one layer, which is one row however many there are.
 */

import type { Bounds, Point } from '@linked.archi/kernel/model-manager/interfaces.js';
import { SPACING } from './elk-graph.js';
import type { LayoutInput, LayoutNode, LayoutOptions, LayoutResult } from './layout-types.js';

/** Width over height that the rows aim at: that of most screens. */
const ASPECT = 16 / 9;

interface Size {
  width: number;
  height: number;
}

interface Placed extends Size {
  /** Top-left corner of each box, in the order given. */
  corners: Point[];
}

/** Returns the start of each track (a column or a row) and the length of all of them, with `gap` between two. */
function tracks(lengths: readonly number[], gap: number): { starts: number[]; length: number } {
  const starts: number[] = [];
  let at = 0;
  for (const length of lengths) {
    starts.push(at);
    at += length + gap;
  }
  return { starts, length: at - gap };
}

/**
 * Places the boxes of each block in rows of `columns`, one block under the other. A column is as wide as its widest
 * box, and a row as high as its highest.
 */
function inRows(blocks: readonly (readonly Size[])[], columns: number, gap: number, blockGap: number): Placed {
  const widths: number[] = [];
  for (const block of blocks) block.forEach((box, i) => (widths[i % columns] = Math.max(widths[i % columns] ?? 0, box.width)));
  const across = tracks(widths, gap);
  const corners: Point[] = [];
  let top = 0;
  for (const block of blocks) {
    const heights: number[] = [];
    block.forEach((box, i) => {
      const row = Math.floor(i / columns);
      heights[row] = Math.max(heights[row] ?? 0, box.height);
    });
    const down = tracks(heights, gap);
    block.forEach((_box, i) => corners.push({ x: across.starts[i % columns]!, y: top + down.starts[Math.floor(i / columns)]! }));
    top += down.length + blockGap;
  }
  return { corners, width: across.length, height: top - blockGap };
}

/** Places the blocks in the fewest columns that make the whole at least as wide, for its height, as `aspect` says. */
function inProportion(blocks: readonly (readonly Size[])[], aspect: number, gap: number, blockGap: number): Placed {
  const most = Math.max(...blocks.map((block) => block.length));
  for (let columns = 1; ; columns++) {
    const placed = inRows(blocks, columns, gap, blockGap);
    if (columns >= most || placed.width >= aspect * placed.height) return placed;
  }
}

const turned = (size: Size): Size => ({ width: size.height, height: size.width });

/**
 * Places the nodes in rows, about 16 wide to 9 high, in the order of their keys.
 *
 * - With bands, each band starts a new row, and the bands follow the direction as in the layered layout: from the top
 *   with Down, from the bottom with Up. With Right and Left the nodes are placed in columns, and each band starts a new
 *   column.
 * - Nested nodes are placed in the same way inside their parent, below its padding. The parent grows to hold them.
 */
export function rowsLayout(
  input: LayoutInput,
  options: Pick<LayoutOptions, 'origin' | 'direction' | 'spacing' | 'bands'>,
): Pick<LayoutResult, 'bounds' | 'routes'> {
  const { node: gap, layer: bandGap } = SPACING[options.spacing];
  const sideways = options.direction === 'RIGHT' || options.direction === 'LEFT';
  const backwards = options.direction === 'UP' || options.direction === 'LEFT';
  const ids = new Set(input.nodes.map((n) => n.id));
  const children = new Map<string | undefined, LayoutNode[]>();
  const key = (n: LayoutNode) => n.key ?? n.id;
  for (const node of [...input.nodes].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))) {
    const parent = node.parent && ids.has(node.parent) && node.parent !== node.id ? node.parent : undefined;
    const siblings = children.get(parent);
    if (siblings) siblings.push(node);
    else children.set(parent, [node]);
  }

  // Where each node is within what holds it, and its size. The innermost nodes are placed first.
  const within = new Map<string, Bounds>();
  const place = (nodes: LayoutNode[], bands: boolean): Size => {
    const sizes = new Map(nodes.map((node) => [node.id, sizeWithContent(node)]));
    let blocks = [nodes];
    if (bands) {
      const byBand = new Map<number | undefined, LayoutNode[]>();
      for (const node of nodes) {
        const block = byBand.get(node.band);
        if (block) block.push(node);
        else byBand.set(node.band, [node]);
      }
      // The nodes of no band come last.
      blocks = [...byBand].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity) || 0).map(([, block]) => block);
      if (backwards) blocks.reverse();
    }
    const boxes = blocks.map((block) => block.map((node) => (sideways ? turned(sizes.get(node.id)!) : sizes.get(node.id)!)));
    const placed = inProportion(boxes, sideways ? 1 / ASPECT : ASPECT, gap, bandGap);
    blocks.flat().forEach((node, i) => {
      const { x, y } = placed.corners[i]!;
      within.set(node.id, { ...(sideways ? { x: y, y: x } : { x, y }), ...sizes.get(node.id)! });
    });
    return sideways ? turned(placed) : placed;
  };
  const sizeWithContent = (node: LayoutNode): Size => {
    const inside = children.get(node.id);
    if (!inside) return { width: node.width, height: node.height };
    const padding = node.padding ?? { top: 12, right: 12, bottom: 12, left: 12 };
    const content = place(inside, false);
    return {
      width: Math.max(node.width, padding.left + content.width + padding.right),
      height: Math.max(node.height, padding.top + content.height + padding.bottom),
    };
  };
  const top = children.get(undefined) ?? [];
  if (top.length > 0) place(top, options.bands);

  const bounds = new Map<string, Bounds>();
  const write = (nodes: LayoutNode[], from: Point): void => {
    for (const node of nodes) {
      const { x, y, width, height } = within.get(node.id)!;
      const at = { x: from.x + x, y: from.y + y };
      bounds.set(node.id, { x: Math.round(at.x), y: Math.round(at.y), width: Math.round(width), height: Math.round(height) });
      const padding = node.padding ?? { top: 12, left: 12 };
      write(children.get(node.id) ?? [], { x: at.x + padding.left, y: at.y + padding.top });
    }
  };
  write(top, options.origin);
  return { bounds, routes: new Map() };
}
