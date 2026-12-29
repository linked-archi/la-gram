/**
 * What is drawn above what.
 *
 * **Lines above shapes.** Every relationship's line above every shape, as ArchiMate tools draw them — so no element
 * covers a line, or the name drawn on it. diagram-js draws the children of a parent in their order, and on its own
 * puts a created or moved shape last: above the lines drawn before it. A shape moved over a line, a container moved
 * after a relationship was drawn across it, an element nested in another or taken out of it, all covered the line.
 * And a line drawn from a nested element was given that element's container as its parent, so the container's later
 * children covered it. So lines belong to the root, after the shapes — nested shapes are drawn inside their
 * container, so they come before every line too.
 *
 * **Shapes in their drawing order** (core-vis 0.10, `arch-vis:zOrder`). Among the
 * shapes of one parent — the view's top level, or one container — the higher zOrder above, the same by node IRI
 * (`compareDrawingOrder`, the kernel's), wherever a shape is added or moved to: a move keeps a shape's place in the
 * order (DO-DD-3). diagram-js's `OrderingProvider` applies this to the commands that create and move; the canvas's
 * store-led drawing, which adds without commands, asks {@link shapeIndex} itself, and puts a parent's shapes back in
 * order when their zOrders change ({@link sortShapes}).
 *
 * **Annotations above the diagram** (core-vis 0.13's overlays; AL-2). A figure in an overlay, and a line from one, is
 * drawn over the diagram to present it: above every shape and every line of the diagram, wherever it is put. So a
 * parent's children are kept in runs, one after the other — the diagram's shapes, its lines, then the shapes and the
 * lines of each overlay — each in the order above. An annotation is nested only in an annotation's
 * group (core-vis-shapes 0.9.0), so a container holds one run of shapes.
 *
 * **One overlay above another** (Req 3.51). Each overlay is like a sheet of its own: all of an upper one, its lines
 * included, is drawn above all of a lower one. The canvas says how high each is ({@link OverlayHeights}).
 */

import OrderingProvider from 'diagram-js/lib/features/ordering/OrderingProvider.js';
import { compareDrawingOrder, reorder } from '@linked.archi/kernel/model-manager';
import type { Bounds } from '@linked.archi/kernel/model-manager/interfaces.js';

/** A diagram element, as far as ordering reads it. */
interface Ordered {
  id?: string;
  waypoints?: unknown;
  labelTarget?: unknown;
  children?: Ordered[];
  businessObject?: { iri?: string; nodeIri?: string; zOrder?: number; kind?: string; overlay?: string };
  source?: Ordered;
  target?: Ordered;
}

/**
 * Whether a diagram element is a line. A connection being created has no
 * waypoints yet — they are laid out when the command runs — but diagram-js
 * gives every connection its `source` reference from the start, and no shape
 * one.
 */
function isLine(element: Ordered): boolean {
  return Array.isArray(element.waypoints) || 'source' in element;
}

/**
 * How high each overlay is drawn, by its IRI: 1 for the lowest. An overlay that is not in the model has no height, and
 * is drawn below the others and above the diagram.
 */
export type OverlayHeights = ReadonlyMap<string, number>;
const NO_HEIGHTS: OverlayHeights = new Map();

/**
 * Which run of its parent's children an element is drawn in, the lowest first: the diagram's shapes (0), its lines
 * (1), then for each overlay its shapes and its lines, so that no overlay is drawn between the parts of another.
 */
function runOf(element: Ordered, heights: OverlayHeights): number {
  const overlay = element.businessObject?.overlay;
  return (isLine(element) ? 1 : 0) + (overlay ? 2 + 2 * (heights.get(overlay) ?? 0) : 0);
}

/** Where a run ends among `children`: the index of the first child of a later run, `undefined` when none is. */
function runEnd(children: readonly Ordered[], run: number, heights: OverlayHeights): number | undefined {
  const end = children.findIndex((child) => runOf(child, heights) > run);
  return end < 0 ? undefined : end;
}

/** A placement or a figure: what has a drawing order. */
export function isOrderedShape(element: Ordered): boolean {
  const kind = element.businessObject?.kind;
  return !isLine(element) && !element.labelTarget && (kind === 'element' || kind === 'figure');
}

/** Its node, for the order: the node's IRI — a figure's is its own — and its zOrder. */
function orderKey(element: Ordered): { nodeIri: string; zOrder?: number } {
  const object = element.businessObject;
  return { nodeIri: object?.nodeIri ?? object?.iri ?? element.id ?? '', ...(object?.zOrder ? { zOrder: object.zOrder } : {}) };
}

/** Negative when `a` is drawn below `b`. */
export function compareShapes(a: Ordered, b: Ordered): number {
  return compareDrawingOrder(orderKey(a), orderKey(b));
}

/**
 * Where a shape goes among a parent's children: among the shapes of its run in drawing order, before the first child
 * of a later run — the diagram's shapes before every line, an annotation's before its overlay's lines — `undefined`,
 * last, when it goes after everything. The shape itself, when it is there already, is not counted.
 */
export function shapeIndex(parent: Ordered, shape?: Ordered, heights: OverlayHeights = NO_HEIGHTS): number | undefined {
  const others = (parent.children ?? []).filter((child) => child !== shape);
  const run = shape ? runOf(shape, heights) : 0;
  const end = runEnd(others, run, heights);
  if (shape && isOrderedShape(shape)) {
    for (let i = 0; i < (end ?? others.length); i++) {
      if (runOf(others[i], heights) === run && isOrderedShape(others[i]) && compareShapes(shape, others[i]) < 0) return i;
    }
  }
  return end;
}

/**
 * Where a line goes among the root's children: after the lines of its run, before the annotations above them — a line
 * of the diagram before the first annotation, a line of the highest overlay last (`undefined`).
 */
export function lineIndex(root: Ordered, line: Ordered, heights: OverlayHeights = NO_HEIGHTS): number | undefined {
  return runEnd((root.children ?? []).filter((child) => child !== line), runOf(line, heights), heights);
}

/**
 * The overlay a line drawn from a figure is in: that of an end in one (core-vis-shapes 0.9.0: a line with an end in
 * an overlay is in that overlay, as the kernel writes it). `undefined` for a relationship's line, which is the
 * diagram's.
 */
export function overlayOfEnds(line: Ordered, source?: Ordered, target?: Ordered): string | undefined {
  if (line.businessObject?.kind !== 'connector') return undefined;
  return source?.businessObject?.overlay ?? target?.businessObject?.overlay;
}

/**
 * A parent's children put back in their runs, and each run's shapes in drawing order, in the places shapes held in
 * it — lines where they were in theirs. Returns what moved, to re-stack; nothing when all was in order.
 */
export function sortShapes(parent: Ordered, heights: OverlayHeights = NO_HEIGHTS): Ordered[] {
  const children = parent.children ?? [];
  const byRun = new Map<number, Ordered[]>();
  for (const child of children) {
    const run = runOf(child, heights);
    if (!byRun.has(run)) byRun.set(run, []);
    byRun.get(run)!.push(child);
  }
  const runs = [...byRun.keys()].sort((a, b) => a - b).map((run) => byRun.get(run)!);
  for (const run of runs) {
    const slots: number[] = [];
    const shapes: Ordered[] = [];
    run.forEach((child, i) => {
      if (isOrderedShape(child)) {
        slots.push(i);
        shapes.push(child);
      }
    });
    const sorted = [...shapes].sort(compareShapes);
    slots.forEach((slot, i) => (run[slot] = sorted[i]));
  }
  const next = runs.flat();
  const moved = next.filter((child, i) => child !== children[i]);
  if (moved.length > 0) children.splice(0, children.length, ...next);
  return moved;
}

/** A view's node as {@link inFront} reads it. */
export interface PlacedNode {
  nodeIri: string;
  parentNodeIri?: string;
  /** Its overlay: an annotation is ordered among annotations, a node of the diagram among the diagram's (AL-2). */
  overlay?: string;
  zOrder?: number;
  bounds: Bounds;
}

/** The nodes drawn in the same place, one after another in drawing order: the same parent, and the same overlay. */
export function placeKey(node: Pick<PlacedNode, 'parentNodeIri' | 'overlay'>): string {
  return `${node.parentNodeIri ?? ''} ${node.overlay ?? ''}`;
}

const overlaps = (a: Bounds, b: Bounds) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The zOrders that put placements just added — or taken into another container — in front of the placements they
 * overlap in their place (DO-4): to the front of their parent, keeping their order among themselves, where any of them
 * is drawn below one it overlaps; none where none is, so that most placements never get a zOrder (DO-DD-1).
 */
export function inFront(nodes: readonly PlacedNode[], fresh: ReadonlySet<string>): Map<string, number> {
  const groups = new Map<string, PlacedNode[]>();
  for (const node of nodes) {
    const key = placeKey(node);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(node);
  }
  const changes = new Map<string, number>();
  for (const group of groups.values()) {
    const mine = group.filter((n) => fresh.has(n.nodeIri));
    if (mine.length === 0) continue;
    const covered = mine.some((f) => group.some((o) => !fresh.has(o.nodeIri) && overlaps(o.bounds, f.bounds) && compareDrawingOrder(o, f) > 0));
    if (!covered) continue;
    for (const [iri, zOrder] of reorder(group, new Set(mine.map((n) => n.nodeIri)), 'front')) changes.set(iri, zOrder);
  }
  return changes;
}

/**
 * {@link OrderingProvider} keeping lines at the root, above the shapes, and shapes in their drawing order; annotations
 * above both.
 */
export class RdfOrdering extends OrderingProvider {
  static $inject = ['eventBus', 'canvas'];

  private readonly canvas: { getRootElement(): Ordered };

  /** How high each overlay is drawn. The canvas sets this each time it draws from the store. */
  heights: OverlayHeights = NO_HEIGHTS;

  constructor(eventBus: unknown, canvas: { getRootElement(): Ordered }) {
    super(eventBus as never);
    this.canvas = canvas;
    // A line drawn from an annotation is one: known before it is placed, which is before its ends are set on it.
    const interceptor = this as unknown as { preExecute(event: string, priority: number, fn: (e: { context: CreateLine }) => void): void };
    interceptor.preExecute('connection.create', 1500, ({ context }) => {
      const object = context.connection?.businessObject;
      const overlay = context.connection ? overlayOfEnds(context.connection, context.source, context.target) : undefined;
      if (object && overlay) object.overlay = overlay;
    });
  }

  override getOrdering(element: never, newParent: never): never {
    const ordered = element as Ordered;
    if (isLine(ordered)) {
      const root = this.canvas.getRootElement();
      return { parent: root, index: lineIndex(root, ordered, this.heights) } as never;
    }
    const parent = newParent as Ordered | undefined;
    if (!parent) return undefined as never;
    return { parent, index: shapeIndex(parent, ordered, this.heights) } as never;
  }
}

/** What the command creating a line is given. */
interface CreateLine {
  connection?: Ordered;
  source?: Ordered;
  target?: Ordered;
}

/** diagram-js module: {@link RdfOrdering}. */
export const rdfOrderingModule = {
  __init__: ['rdfOrdering'],
  rdfOrdering: ['type', RdfOrdering],
};
