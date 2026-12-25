/**
 * The other lines of a relationship that was reconnected on the canvas.
 *
 * A relationship has one source and one target, and a line in every view that draws it, sometimes several in one view.
 * Moving an end of one line reconnects the relationship, so all of its lines have to follow. The canvas lays out the line
 * that was moved, and the kernel's `refreshLinksOf` attaches every line to the relationship's new ends. That leaves two
 * things wrong, which {@link followReconnection} corrects:
 *
 * - **The placement.** `refreshLinksOf` attaches both ends of every line to the first placement of their concept. When an
 *   element is placed more than once in a view, an end that nobody moved can go to another placement, and the moved end
 *   to another placement than the one it was dropped on. A line joins the placements it was drawn between (Req 3.14).
 * - **The route.** The stored route of every other line still ends at the element that the relationship was taken off, so
 *   the line would run to that element first and from there to its new end. Only the ends move and the bends stay, except
 *   that a right-angled line stays right-angled (Req 4.6).
 *
 * The other views are usually not drawn, so there are no shapes to lay a line out against. The rules of the canvas's own
 * layouter are applied to the bounds of the view's nodes instead. Where a shape's outline is not its bounds, the canvas
 * carries the end on to the outline when it draws the line (AX-7).
 */

import type { NamedNode } from '@rdfjs/types';
import type { Bounds, LinkInfo, Point, ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import type { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { T, doubleLiteral, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import {
  CroppingLayouter,
  closestPointOnPolyline,
  pointAlong,
  positionAlong,
  type ConnectionDocking,
  type DockingPoint,
} from './connection-docking.js';
import { midpointOf } from './rdf-renderer.js';
import { FastCroppingConnectionDocking } from './straight-docking.js';

/** The lines of each view that draws a relationship, by the view's IRI. Each line comes after the lines it ends on. */
export type LinesByView = ReadonlyMap<string, readonly LinkInfo[]>;

/** A relationship that was reconnected, and the line whose end was moved to do it. */
export interface Reconnection {
  relationshipIri: string;
  /** The relationship's source and target now. */
  sourceIri: string;
  targetIri: string;
  /** The line whose end was moved, and the nodes it is drawn between now. An end can also be another line. */
  moved: { linkIri: string; sourceNodeIri: string; targetNodeIri: string };
}

/** What a line ends at: the bounds of a node, or the route of another line. */
type LineEnd = Bounds | { waypoints: readonly Point[] };

/** Docks a line at the bounds of its ends, with the rules that the canvas uses to dock a line at an outline. */
const docking = new FastCroppingConnectionDocking(undefined, {
  getShapePath: ({ x, y, width, height }: Bounds) => `M${x},${y}h${width}v${height}h${-width}z`,
  getConnectionPath: ({ waypoints }: { waypoints: readonly Point[] }) => `M${waypoints.map((p) => `${p.x},${p.y}`).join('L')}`,
}) as unknown as ConnectionDocking;
const layouter = new CroppingLayouter(docking);

/**
 * Returns the lines of a view, each after the lines it ends on. The kernel's own order (`endsFirst`) finds the line under
 * an end by its relationship, so where a relationship has several lines in the view, a line can come before the one it
 * ends on.
 *
 * TODO: remove this function once the kernel's `endsFirst` finds the line under an end by its link.
 */
export function afterTheirEnds(links: readonly LinkInfo[]): LinkInfo[] {
  const waiting = new Map(links.map((link) => [link.linkIri, link]));
  const ordered: LinkInfo[] = [];
  const take = (link: LinkInfo | undefined): void => {
    if (!link || !waiting.delete(link.linkIri)) return;
    take(waiting.get(link.sourceNodeIri));
    take(waiting.get(link.targetNodeIri));
    ordered.push(link);
  };
  for (const link of links) take(link);
  return ordered;
}

/**
 * Returns the lines of every view that draws a relationship. Read them once the canvas has laid out the line that was
 * moved, and before the relationship is reconnected in the store.
 */
export function linesByView(views: ViewManager, relationshipIri: string): LinesByView {
  return new Map(views.viewsContaining(relationshipIri).map((viewIri) => [viewIri, afterTheirEnds(views.getLinks(viewIri))]));
}

/**
 * Attaches the lines of a reconnected relationship to the right placements, and moves the ends of their stored routes.
 * The lines that end on them follow. Call it after `refreshLinksOf`, which takes the relationship's lines out of the
 * views that do not place one of its new ends.
 *
 * @param before The lines of the relationship's views before it was reconnected ({@link linesByView}).
 */
export function followReconnection(
  views: ViewManager,
  store: ObservableRdfStore,
  before: LinesByView,
  { relationshipIri, sourceIri, targetIri, moved }: Reconnection,
): void {
  for (const [viewIri, links] of before) {
    // The canvas has already stored the new route of the line that was moved, and of the lines that end on it. While
    // annotations are hidden, it does not draw their lines. The stored route of such a line that ends on the moved line
    // still leads to the old place then, and gets a bend there.
    const asMoved = { ...moved, sourceElementIri: sourceIri, targetElementIri: targetIri };
    const lines = new Map(links.map((link) => [link.linkIri, link.linkIri === moved.linkIri ? { ...link, ...asMoved } : link]));
    const oldRoutes = new Map<string, DockingPoint[] | undefined>();
    const newRoutes = new Map<string, DockingPoint[]>();

    /** Returns the route a line has before it follows the reconnection. Returns `undefined` if it cannot be drawn. */
    const oldRouteOf = (line: LinkInfo): DockingPoint[] | undefined => {
      if (!oldRoutes.has(line.linkIri)) {
        // Lines that end on each other in a circle have no route. This entry ends the search for one.
        oldRoutes.set(line.linkIri, undefined);
        const [source, target] = [endAt(line.sourceNodeIri, 'before'), endAt(line.targetNodeIri, 'before')];
        if (source && target) oldRoutes.set(line.linkIri, drawnRoute(line.waypoints, source, target));
      }
      return oldRoutes.get(line.linkIri);
    };
    /**
     * Returns what a line ends at in this view: the bounds of a node, or the route of another line. That is the route the
     * other line has `before` it follows the reconnection, or the one it has `after` that.
     */
    const endAt = (iri: string, when: 'before' | 'after'): LineEnd | undefined => {
      const bounds = views.getNode(viewIri, iri)?.bounds;
      if (bounds) return bounds;
      const line = lines.get(iri);
      const waypoints = (when === 'after' && newRoutes.get(iri)) || (line && oldRouteOf(line));
      return waypoints && { waypoints };
    };
    /**
     * Returns the point that an end of a line moves to, or `undefined` for an end that stays where it is.
     *
     * @param from What the end was attached to.
     * @param to What the end is attached to now.
     * @param point Where the end was.
     */
    const aimOf = (from: string, to: string, point: Point): Point | undefined => {
      if (from !== to) return middleOf(endAt(to, 'after'));
      // An end on a line that follows stays as far along it as it was, as on the canvas (`AttachedConnectionBehavior`).
      const [was, is] = [oldRoutes.get(to), newRoutes.get(to)];
      return was && is && pointAlong(is, positionAlong(was, point));
    };

    // Each line comes after the lines it ends on, so they have followed by then.
    for (const link of lines.values()) {
      const { linkIri } = link;
      let [source, target] = [link.sourceNodeIri, link.targetNodeIri];
      if (link.relationshipIri === relationshipIri) {
        const attached = { source: endOf(store, linkIri, T.visSource), target: endOf(store, linkIri, T.visTarget) };
        // The kernel took the line out of a view that does not place one of the new ends.
        if (!attached.source || !attached.target) continue;
        if (link.sourceElementIri !== sourceIri) source = attached.source;
        if (link.targetElementIri !== targetIri) target = attached.target;
        attach(store, linkIri, T.visSource, attached.source, source);
        attach(store, linkIri, T.visTarget, attached.target, target);
      }
      if (source === link.sourceNodeIri && target === link.targetNodeIri && !newRoutes.has(source) && !newRoutes.has(target)) continue;
      const route = oldRouteOf(link);
      const ends = { source: endAt(source, 'after'), target: endAt(target, 'after') };
      if (!route || !ends.source || !ends.target) continue;
      const start = aimOf(link.sourceNodeIri, source, route[0]);
      const end = aimOf(link.targetNodeIri, target, route[route.length - 1]);
      const after =
        route.length > 2
          ? layouter.layoutConnection({ waypoints: route, ...ends }, { connectionStart: start, connectionEnd: end })
          : // A line without bends is laid out as a new one is: from the middle of an element to the middle of the other.
            // An end on another line stays at its point of that line.
            layouter.layoutConnection({ waypoints: [], ...ends }, { connectionStart: start ?? route[0], connectionEnd: end ?? route[1] });
      newRoutes.set(linkIri, after);
      // A line with no stored route has none after: the canvas lays it out when it draws it.
      if (link.waypoints.length > 0) views.updateLinkWaypoints(viewIri, linkIri, inWholePixels(after));
      // A name that was moved off the middle of its line follows the line.
      const [was, is] = [midpointOf(route), midpointOf(after)];
      if (link.label && was && is) moveName(store, linkIri, { x: link.label.x + is.x - was.x, y: link.label.y + is.y - was.y });
    }
  }
}

/** Returns the IRI of the node or line that a line ends at. Returns `undefined` if the store no longer has the line. */
function endOf(store: ObservableRdfStore, linkIri: string, end: NamedNode): string | undefined {
  return store.getQuads(nn(linkIri), end)[0]?.object.value;
}

/** Attaches an end of a line to another node or line. Writes nothing if the end is already attached there. */
function attach(store: ObservableRdfStore, linkIri: string, end: NamedNode, from: string, to: string): void {
  if (from === to) return;
  const link = nn(linkIri);
  store.removeQuads(store.getQuads(link, end));
  store.addQuads([triple(link, end, nn(to))]);
}

/**
 * Moves the name of a line. Writes only the position. The kernel's `setLinkLabel` would write the whole label again, and
 * drop a text or a style that another program gave the label.
 */
function moveName(store: ObservableRdfStore, linkIri: string, { x, y }: Point): void {
  const label = store.getQuads(nn(linkIri), T.visLabel)[0]?.object as NamedNode | undefined;
  if (!label) return;
  store.removeQuads([...store.getQuads(label, T.boundsX), ...store.getQuads(label, T.boundsY)]);
  store.addQuads([triple(label, T.boundsX, doubleLiteral(Math.round(x))), triple(label, T.boundsY, doubleLiteral(Math.round(y)))]);
}

/** Returns a route in whole pixels, as the canvas stores one. Leaves out a point that repeats the one before it. */
function inWholePixels(route: readonly Point[]): Point[] {
  const points = route.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
  const kept = points.filter(({ x, y }, i) => i === 0 || x !== points[i - 1].x || y !== points[i - 1].y);
  // Between two elements that touch, both ends are at one point. The canvas would read a single point as a bend.
  return kept.length > 1 ? kept : points.slice(0, 2);
}

/** Returns the middle of a node's bounds, or the point halfway along a line. */
function middleOf(end: LineEnd | undefined): Point | undefined {
  if (!end) return undefined;
  return 'waypoints' in end ? pointAlong(end.waypoints, 0.5) : { x: end.x + end.width / 2, y: end.y + end.height / 2 };
}

/** How far from the edge of its node, in pixels, the end of a stored route can be. The canvas allows the same. */
const NEAR = 3;

/** Returns how far a point is outside the bounds of a node, in pixels. The number is negative for a point inside. */
function outsideBy(point: Point, { x, y, width, height }: Bounds): number {
  return Math.max(x - point.x, point.x - x - width, y - point.y, point.y - y - height);
}

/** Whether a point is on the edge of a node, or on a line. */
function isOn(point: Point, end: LineEnd): boolean {
  if (!('waypoints' in end)) return Math.abs(outsideBy(point, end)) <= NEAR;
  const on = closestPointOnPolyline(end.waypoints, point);
  return Math.hypot(on.x - point.x, on.y - point.y) <= NEAR;
}

/** Whether a point is inside the bounds of a node. A point on the edge is not, and a line has no inside. */
function isInside(point: Point, end: LineEnd): boolean {
  return !('waypoints' in end) && outsideBy(point, end) < 0;
}

/**
 * Returns a stored route as the canvas draws it between elements whose outline is their bounds. A route from the edge of
 * the source to the edge of the target is drawn as it is. An end stored inside its element is moved to the edge. A route
 * can also be stored without its ends, as a converted file's can: the line then runs from the middle of its source,
 * through the bends, to the middle of its target. A line with no stored route is laid out as a new one is.
 *
 * Exported for the test that compares it with what the canvas draws (`DiagramCanvas.drawnRoute`).
 */
export function drawnRoute(stored: readonly Point[], source: LineEnd, target: LineEnd): DockingPoint[] {
  if (stored.length === 0) return layouter.layoutConnection({ waypoints: [], source, target }, {});
  const [first, last] = [stored[0], stored[stored.length - 1]];
  const [fromEdge, toEdge] = stored.length > 1 ? [isOn(first, source), isOn(last, target)] : [false, false];
  if (fromEdge && toEdge) return [...stored];
  // A single point is a bend, unless it is inside one of the elements. The canvas reads a route the same way.
  const starts = fromEdge || isInside(first, source);
  const stops = toEdge || (isInside(last, target) && !(stored.length === 1 && starts));
  const waypoints = [...(starts ? [] : [middleOf(source)!]), ...stored, ...(stops ? [] : [middleOf(target)!])];
  return docking.getCroppedWaypoints({ waypoints }, source, target);
}
