/**
 * Where a line read from an ArchiMate exchange file meets its two nodes (`.agents/tasks/archimate-exchange/`,
 * AX-1–AX-5).
 *
 * An exchange file gives a connection's bends, never its ends: the tool that wrote it places them when it draws.
 * Archi, which writes most of the files read here, places them by default so that a line leaves its node
 * straight across or straight up or down wherever its neighbouring point allows; neither its own file nor the
 * exchange file records that it does. Here the ends are placed the same way once, on import, and stored as the
 * route's first and last points — which every reader of the route then draws as they are (AX-DD-1).
 *
 * The ends lie on the nodes' bounds, as the file's coordinates do (AX-DD-2); the canvas carries one that falls on
 * a cut or rounded corner on to the outline it draws (AX-7). The converters' `LineEnds.kt` is the same rule, so
 * a file imported and the same file converted hold the same routes.
 */

/** A node's bounds, in the view's coordinates. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

/** A line's two ends; an end with no node to stand on (an end on a line) is absent. */
export interface LineEnds {
  start?: Point;
  end?: Point;
}

/** The middle of two whole numbers, rounded toward zero, as the exchange format's whole units are halved. */
const middle = (a: number, b: number) => Math.trunc((a + b) / 2);

/**
 * The reference point of a straight line's ends (AX-2): on each axis, the middle of what the two boxes share —
 * of the gap between them where they share nothing.
 */
export function overlapReference(a: Box, b: Box): Point {
  return {
    x: middle(Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w)),
    y: middle(Math.max(a.y, b.y), Math.min(a.y + a.h, b.y + b.h)),
  };
}

/** Whether two boxes overlap on both axes: one holds the other, or they overlap (AX-4). */
export function overlapsBoth(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Where a line whose next point is `reference` meets `box` (AX-3): on the facing side, level with the point when
 * it lies beside the box, in line with it when it lies above or below, at the nearest corner when it lies
 * diagonally off it. A range holds its left or top edge, not its right or bottom one. A point inside the box puts
 * the end on the sides nearer to it, or at the middle on an axis where it is at the centre.
 */
export function endOnBounds(box: Box, reference: Point): Point {
  const right = box.x + box.w;
  const bottom = box.y + box.h;
  const column = reference.x < box.x ? -1 : reference.x < right ? 0 : 1;
  const row = reference.y < box.y ? -1 : reference.y < bottom ? 0 : 1;
  const side = (place: number, low: number, high: number) => (place < 0 ? low : high);
  if (column === 0 && row !== 0) return { x: reference.x, y: side(row, box.y, bottom) };
  if (row === 0 && column !== 0) return { x: side(column, box.x, right), y: reference.y };
  if (column !== 0 && row !== 0) return { x: side(column, box.x, right), y: side(row, box.y, bottom) };
  const centreX = box.x + box.w / 2;
  const centreY = box.y + box.h / 2;
  return {
    x: reference.x < centreX ? box.x : reference.x > centreX ? right : centreX,
    y: reference.y < centreY ? box.y : reference.y > centreY ? bottom : centreY,
  };
}

/**
 * The ends of a connection from `source` to `target` through `bends` (AX-2–AX-4). A box is absent where that end
 * is on a line, which keeps no end here: the canvas docks it on to the line. A connection with no bends gets its
 * ends only between two boxes that do not overlap on both axes.
 */
export function lineEnds(source: Box | undefined, target: Box | undefined, bends: readonly Point[]): LineEnds {
  const first = bends[0];
  const last = bends[bends.length - 1];
  if (first && last) {
    return {
      ...(source ? { start: endOnBounds(source, first) } : {}),
      ...(target ? { end: endOnBounds(target, last) } : {}),
    };
  }
  if (!source || !target || overlapsBoth(source, target)) return {};
  const reference = overlapReference(source, target);
  return { start: endOnBounds(source, reference), end: endOnBounds(target, reference) };
}

/** How far off its node's bounds, or off the line it ends on, a route's first or last point is still that end, in units. */
export const END_TOLERANCE = 3;

/** Whether a route's first or last point is its end on a node: on or inside the node's bounds, within {@link END_TOLERANCE}. */
export function endsOnBox(p: Point, box: Box): boolean {
  return p.x >= box.x - END_TOLERANCE && p.x <= box.x + box.w + END_TOLERANCE && p.y >= box.y - END_TOLERANCE && p.y <= box.y + box.h + END_TOLERANCE;
}

/** Whether a route's first or last point is its end on another line: on that line's route, within {@link END_TOLERANCE}. */
export function endsOnRoute(p: Point, route: readonly Point[]): boolean {
  for (let i = 1; i < route.length; i += 1) {
    if (distanceToSegment(p, route[i - 1]!, route[i]!) <= END_TOLERANCE) return true;
  }
  return false;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * A connection's route to store: its ends, where it has them, around its bends; `undefined` for none. An end the file
 * gives — the ArchiMate 4 draft's `sourceAttachment` and `targetAttachment` (AX4-10) — is that end, as given; another
 * is worked out as {@link lineEnds} works it out.
 */
export function routeWithEnds(
  source: Box | undefined,
  target: Box | undefined,
  bends: readonly Point[],
  given: LineEnds = {},
): Point[] | undefined {
  const worked = lineEnds(source, target, bends);
  const start = given.start ?? worked.start;
  const end = given.end ?? worked.end;
  const route = [...(start ? [start] : []), ...bends.map(({ x, y }) => ({ x, y })), ...(end ? [end] : [])];
  return route.length > 0 ? route : undefined;
}
