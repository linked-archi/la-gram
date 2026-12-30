// @vitest-environment jsdom

/**
 * Geometry for the `arch-vis:` notation vocabulary.
 *
 * jsdom has no SVG layout engine, so these assert on the produced element kind
 * and attribute values — never on measured geometry.
 */

import { describe, it, expect } from 'vitest';
import type { Decoration, IconPlacement, ShapeType } from '@linked.archi/kernel/metamodel-manager/notation.js';
import {
  DECORATIONS,
  ELLIPSIS,
  ICON_PLACEMENTS,
  NOTATION_DEFAULTS,
  SHAPE_TYPES,
  badgeBox,
  elementIconDataUri,
  iconHref,
  labelFitsInside,
  labelLayout,
  labelLinesHeld,
  markerDefinition,
  markerId,
  relationshipIconDataUri,
  withElementIcons,
  withRelationshipIcons,
  shapeGeometry,
  shapeLayout,
  shapePath,
  strokeDashArray,
  svgEl,
  wrapLabel,
  wrapLines,
} from '../notation-shapes.js';
import { getIntersections } from 'diagram-js/lib/layout/LayoutUtil.js';

/** Parse a `points` attribute into coordinate pairs. */
function parsePoints(points: string): Array<[number, number]> {
  return points
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return [x, y] as [number, number];
    });
}

/**
 * Returns the distances from the drawn outline of an ellipse or a polygon to the left and to the right edge of its box,
 * `y` pixels below its top.
 */
function drawnInsets(type: ShapeType, width: number, height: number, y: number): { left: number; right: number } {
  const { attrs } = shapeGeometry(type, width, height);
  if (type === 'Ellipse') {
    const [cx, cy, rx, ry] = ['cx', 'cy', 'rx', 'ry'].map((name) => Number(attrs[name])) as [number, number, number, number];
    const half = rx * Math.sqrt(1 - ((y - cy) / ry) ** 2);
    return { left: cx - half, right: width - cx - half };
  }
  const corners = parsePoints(String(attrs['points']));
  const crossings = corners.flatMap(([x1, y1], i) => {
    const [x2, y2] = corners[(i + 1) % corners.length]!;
    return y1 !== y2 && y >= Math.min(y1, y2) && y <= Math.max(y1, y2) ? [x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)] : [];
  });
  return { left: Math.min(...crossings), right: width - Math.max(...crossings) };
}

describe('shapeGeometry', () => {
  it('covers the whole ShapeType vocabulary', () => {
    expect([...SHAPE_TYPES].sort()).toEqual(
      [
        'Circle',
        'Diamond',
        'Ellipse',
        'Hexagon',
        'Octagon',
        'Parallelogram',
        'Rectangle',
        'RoundedRectangle',
      ].sort(),
    );
  });

  it('draws Rectangle as a plain rect', () => {
    const geometry = shapeGeometry('Rectangle', 120, 55);
    expect(geometry.tag).toBe('rect');
    expect(geometry.attrs).toMatchObject({ x: 0, y: 0, width: 120, height: 55 });
    expect(geometry.attrs['rx']).toBeUndefined();
  });

  it('draws RoundedRectangle as a rect with corner radii', () => {
    const geometry = shapeGeometry('RoundedRectangle', 120, 55);
    expect(geometry.tag).toBe('rect');
    expect(geometry.attrs['rx']).toBe(NOTATION_DEFAULTS.cornerRadius);
    expect(geometry.attrs['ry']).toBe(NOTATION_DEFAULTS.cornerRadius);
  });

  it('clamps the corner radius on a shape smaller than the radius', () => {
    const geometry = shapeGeometry('RoundedRectangle', 8, 6);
    expect(geometry.attrs['rx']).toBe(3);
  });

  it('draws Ellipse as an ellipse filling the bounds', () => {
    const geometry = shapeGeometry('Ellipse', 120, 60);
    expect(geometry.tag).toBe('ellipse');
    expect(geometry.attrs).toMatchObject({ cx: 60, cy: 30, rx: 60, ry: 30 });
  });

  it('draws Circle as a circle sized by the smaller dimension', () => {
    const geometry = shapeGeometry('Circle', 120, 60);
    expect(geometry.tag).toBe('circle');
    expect(geometry.attrs).toMatchObject({ cx: 60, cy: 30, r: 30 });
  });

  it('draws Octagon as an eight-point polygon with cut corners', () => {
    const geometry = shapeGeometry('Octagon', 120, 60);
    expect(geometry.tag).toBe('polygon');
    const pts = parsePoints(String(geometry.attrs['points']));
    expect(pts).toHaveLength(8);
    // No point sits on a corner of the bounding box: every corner is cut.
    expect(pts).not.toContainEqual([0, 0]);
    expect(pts).not.toContainEqual([120, 60]);
  });

  it('draws Hexagon as a six-point polygon pointed left and right', () => {
    const geometry = shapeGeometry('Hexagon', 120, 60);
    expect(geometry.tag).toBe('polygon');
    const pts = parsePoints(String(geometry.attrs['points']));
    expect(pts).toHaveLength(6);
    expect(pts).toContainEqual([120, 30]);
    expect(pts).toContainEqual([0, 30]);
  });

  it('draws Diamond as a four-point polygon on the edge midpoints', () => {
    const geometry = shapeGeometry('Diamond', 120, 60);
    expect(geometry.tag).toBe('polygon');
    expect(parsePoints(String(geometry.attrs['points']))).toEqual([
      [60, 0],
      [120, 30],
      [60, 60],
      [0, 30],
    ]);
  });

  it('draws Parallelogram as a skewed four-point polygon', () => {
    const geometry = shapeGeometry('Parallelogram', 100, 50);
    expect(geometry.tag).toBe('polygon');
    expect(parsePoints(String(geometry.attrs['points']))).toEqual([
      [20, 0],
      [100, 0],
      [80, 50],
      [0, 50],
    ]);
  });

  it('produces a distinct geometry for every shape type', () => {
    const rendered = SHAPE_TYPES.map((type) => {
      const geometry = shapeGeometry(type, 120, 60);
      return `${geometry.tag}:${JSON.stringify(geometry.attrs)}:${geometry.details ?? ''}`;
    });
    expect(new Set(rendered).size).toBe(SHAPE_TYPES.length);
  });

  it('falls back to Rectangle for an absent shape type', () => {
    expect(shapeGeometry(undefined, 120, 55)).toEqual(shapeGeometry('Rectangle', 120, 55));
  });

  it('falls back to the default size for non-positive dimensions', () => {
    const geometry = shapeGeometry('Rectangle', 0, -5);
    expect(geometry.attrs).toMatchObject({
      width: NOTATION_DEFAULTS.width,
      height: NOTATION_DEFAULTS.height,
    });
  });
});

// ── shapePath ────────────────────────────────────────────────────────────

/**
 * `shapePath` is the outline connection docking crops against, so it is asserted
 * as an exact string per shape type: the path is data consumed by
 * `path-intersection`, not markup whose details do not matter.
 */
describe('shapePath', () => {
  // 100 × 60 at (10, 20) — a rectangle wider than it is tall, offset from the
  // origin, so a path that ignored either the position or an axis shows up.
  const X = 10;
  const Y = 20;
  const W = 100;
  const H = 60;

  const EXPECTED: Record<ShapeType, string> = {
    Rectangle: 'M10,20L110,20L110,80L10,80Z',
    RoundedRectangle:
      'M20,20L100,20A10,10 0 0 1 110,30' +
      'L110,70A10,10 0 0 1 100,80' +
      'L20,80A10,10 0 0 1 10,70' +
      'L10,30A10,10 0 0 1 20,20Z',
    // rx = w/2, ry = h/2 — two half sweeps from the left extreme.
    Ellipse: 'M10,50A50,30 0 0 1 110,50A50,30 0 0 1 10,50Z',
    // A true circle: r is half the *smaller* dimension, so it stays in bounds.
    Circle: 'M30,50A30,30 0 0 1 90,50A30,30 0 0 1 30,50Z',
    // Corner cut 15 = min(w, h) * 0.25.
    Octagon: 'M25,20L95,20L110,35L110,65L95,80L25,80L10,65L10,35Z',
    // Points left and right at mid-height, cut 25 = w * 0.25.
    Hexagon: 'M35,20L85,20L110,50L85,80L35,80L10,50Z',
    Diamond: 'M60,20L110,50L60,80L10,50Z',
    // Skew 20 = w * 0.2.
    Parallelogram: 'M30,20L110,20L90,80L10,80Z',
  };

  for (const shapeType of SHAPE_TYPES) {
    it(`outlines ${shapeType} in absolute coordinates`, () => {
      expect(shapePath(shapeType, X, Y, W, H)).toBe(EXPECTED[shapeType]);
    });
  }

  it('gives every shape type a distinct outline', () => {
    const paths = SHAPE_TYPES.map((shapeType) => shapePath(shapeType, X, Y, W, H));
    expect(new Set(paths).size).toBe(SHAPE_TYPES.length);
  });

  it('translates with the shape rather than redrawing at the origin', () => {
    for (const shapeType of SHAPE_TYPES) {
      const atOrigin = shapePath(shapeType, 0, 0, W, H);
      const moved = shapePath(shapeType, X, Y, W, H);
      expect(moved).not.toBe(atOrigin);
      // Same command sequence, coordinates shifted by exactly (X, Y).
      expect(shiftPath(atOrigin, X, Y)).toBe(moved);
    }
  });

  it('falls back to Rectangle for an absent shape type', () => {
    expect(shapePath(undefined, X, Y, W, H)).toBe(EXPECTED.Rectangle);
  });

  it('falls back to the default size for non-positive dimensions', () => {
    expect(shapePath('Rectangle', 0, 0, 0, -5)).toBe(
      shapePath('Rectangle', 0, 0, NOTATION_DEFAULTS.width, NOTATION_DEFAULTS.height),
    );
  });

  it('agrees with the polygon that shapeGeometry draws', () => {
    // The two are generated from one vertex list; this is what pins them together.
    for (const shapeType of ['Octagon', 'Hexagon', 'Diamond', 'Parallelogram'] as ShapeType[]) {
      const geometry = shapeGeometry(shapeType, W, H);
      const vertices = parsePoints(String(geometry.attrs['points']));
      const expected = `M${vertices
        .map(([px, py]) => `${px},${py}`)
        .join('L')}Z`;
      expect(shapePath(shapeType, 0, 0, W, H)).toBe(expected);
    }
  });

  it('emits paths path-intersection can intersect, for every shape type', () => {
    // The consumer that matters: `CroppingConnectionDocking` crops through
    // `getIntersections`, which is `path-intersection`. A curve flavour it could
    // not parse would silently yield no intersections and no docking.
    const throughTheMiddle = `M${X - 200},${Y + H / 2}L${X + W + 200},${Y + H / 2}`;
    for (const shapeType of SHAPE_TYPES) {
      const intersections = getIntersections(shapePath(shapeType, X, Y, W, H), throughTheMiddle);
      expect(intersections.length, shapeType).toBeGreaterThanOrEqual(2);
    }
  });
});

/** Shift every coordinate pair in a path by (dx, dy), leaving commands alone. */
function shiftPath(path: string, dx: number, dy: number): string {
  // Arc radii are not coordinates, so they must not be shifted: split on the
  // arc's "rx,ry 0 0 f " prefix and only move the endpoint pair that follows.
  // C and Q take several pairs, every one a coordinate.
  return path.replace(
    /([MLACQ])((?:-?[\d.]+,-?[\d.]+)(?: 0 0 [01] -?[\d.]+,-?[\d.]+| -?[\d.]+,-?[\d.]+)*)/g,
    (_all, command: string, args: string) => {
      if (command === 'A') {
        const [, radii, flags, endpoint] = /^(\S+) (0 0 [01]) (\S+)$/.exec(args)!;
        return `A${radii} ${flags} ${shiftPair(endpoint!, dx, dy)}`;
      }
      return `${command}${args
        .split(' ')
        .map((pair) => shiftPair(pair, dx, dy))
        .join(' ')}`;
    },
  );
}

function shiftPair(pair: string, dx: number, dy: number): string {
  const [px, py] = pair.split(',').map(Number);
  return `${px + dx},${py + dy}`;
}

describe('shapeLayout', () => {
  it('lays a plain shape out over the whole of it', () => {
    const whole = { x: 0, y: 0, width: 120, height: 55 };
    expect(shapeLayout('Rectangle', 120, 55)).toEqual({ content: whole, label: whole });
    expect(shapeLayout(undefined, 120, 55)).toEqual({ content: whole, label: whole });
  });

  it('gives the slanted sides of a parallelogram, a fifth of its width', () => {
    const { insetAt } = shapeLayout('Parallelogram', 150, 60).sides!;
    expect([insetAt(0), insetAt(30), insetAt(60)]).toEqual([
      { left: 30, right: 0 },
      { left: 15, right: 15 },
      { left: 0, right: 30 },
    ]);
  });

  it.each(['Parallelogram', 'Hexagon', 'Ellipse'] as const)('gives the sides of the outline that is drawn for a shape: %s', (type) => {
    const { insetAt } = shapeLayout(type, 150, 60).sides!;
    for (const y of [0, 1, 13, 30, 47, 60]) {
      const drawn = drawnInsets(type, 150, 60, y);
      expect(insetAt(y).left, `left, at ${y}`).toBeCloseTo(drawn.left, 6);
      expect(insetAt(y).right, `right, at ${y}`).toBeCloseTo(drawn.right, 6);
    }
    // Above the shape they are those at its top, and below it those at its bottom.
    expect([insetAt(-5), insetAt(65)]).toEqual([insetAt(0), insetAt(60)]);
  });

  it('gives no sides for the other shapes', () => {
    const withSides = SHAPE_TYPES.filter((type) => shapeLayout(type, 150, 60).sides);
    expect([...withSides].sort()).toEqual(['Ellipse', 'Hexagon', 'Parallelogram']);
  });

  it('gives the cut corners of an octagon, a quarter of its shorter side, and of no other shape', () => {
    expect(shapeLayout('Octagon', 150, 60).cutCorners).toEqual({ cut: 15, height: 60 });
    expect(SHAPE_TYPES.filter((type) => shapeLayout(type, 150, 60).cutCorners)).toEqual(['Octagon']);
  });
});

describe('badgeBox', () => {
  it('covers the whole IconPlacement vocabulary', () => {
    expect([...ICON_PLACEMENTS].sort()).toEqual(
      ['BottomCenter', 'Center', 'TopCenter', 'TopLeft', 'TopRight'].sort(),
    );
  });

  it('positions every placement differently', () => {
    const positions = ICON_PLACEMENTS.map((placement) => {
      const box = badgeBox(placement, 120, 60);
      return `${box.x},${box.y}`;
    });
    expect(new Set(positions).size).toBe(ICON_PLACEMENTS.length);
  });

  it('puts TopRight 4 px from the right edge and TopLeft 4 px from the left, 14 px wide and high', () => {
    expect(badgeBox('TopLeft', 120, 60)).toEqual({ x: 4, y: 4, size: 14 });
    expect(badgeBox('TopRight', 120, 60)).toEqual({ x: 102, y: 4, size: 14 });
  });

  it('centres TopCenter, Center and BottomCenter horizontally', () => {
    for (const placement of ['TopCenter', 'Center', 'BottomCenter'] as IconPlacement[]) {
      expect(badgeBox(placement, 120, 60).x).toBe(53);
    }
  });

  it('stacks TopCenter above Center above BottomCenter', () => {
    const top = badgeBox('TopCenter', 120, 60).y;
    const middle = badgeBox('Center', 120, 60).y;
    const bottom = badgeBox('BottomCenter', 120, 60).y;
    expect(top).toBeLessThan(middle);
    expect(middle).toBeLessThan(bottom);
  });

  it('defaults to TopRight when no placement is declared', () => {
    expect(badgeBox(undefined, 120, 60)).toEqual(badgeBox('TopRight', 120, 60));
  });

  it('shrinks the badge to fit a shape smaller than the badge', () => {
    expect(badgeBox('TopRight', 12, 10).size).toBe(10);
  });

  describe('in an octagon', () => {
    const inOctagon = (placement: IconPlacement, width: number, height: number, badgeAtTop = false) =>
      badgeBox(placement, width, height, undefined, { ...shapeLayout('Octagon', width, height).cutCorners!, badgeAtTop });

    it.each([
      ['moved in along the diagonal', false],
      ['at the top edge', true],
    ])('is at least 2 px from the slope at any size, on whole pixels, %s', (_where, badgeAtTop) => {
      for (const [width, height] of [[40, 20], [120, 55], [150, 64], [150, 120], [90, 300], [600, 400]] as const) {
        const { cut } = shapeLayout('Octagon', width, height).cutCorners!;
        const right = inOctagon('TopRight', width, height, badgeAtTop);
        const left = inOctagon('TopLeft', width, height, badgeAtTop);
        // How far a corner of the badge is from the slope, which runs at 45 degrees.
        expect((width - (right.x + right.size) + right.y - cut) / Math.SQRT2).toBeGreaterThanOrEqual(2);
        expect((left.x + left.y - cut) / Math.SQRT2).toBeGreaterThanOrEqual(2);
        expect([right.x, right.y, left.x, left.y].every(Number.isInteger)).toBe(true);
      }
    });

    it('is as far from the top as from the side, or stays at the top edge', () => {
      expect(inOctagon('TopRight', 120, 55)).toEqual({ x: 97, y: 9, size: 14 });
      expect(inOctagon('TopLeft', 120, 55)).toEqual({ x: 9, y: 9, size: 14 });
      expect(inOctagon('TopRight', 320, 160, true)).toEqual({ x: 267, y: 4, size: 14 });
    });

    it('is where it is in a rectangle when the cut is too small to reach it, and when it is not in a corner', () => {
      expect(inOctagon('TopRight', 60, 20)).toEqual(badgeBox('TopRight', 60, 20));
      for (const placement of ['TopCenter', 'Center', 'BottomCenter'] as const) {
        expect(inOctagon(placement, 150, 120)).toEqual(badgeBox(placement, 150, 120));
      }
    });
  });
});

describe('wrapLabel', () => {
  it('a label of several lines — a label expression’s — wraps each, within the most lines', () => {
    expect(wrapLabel('Payments\n«Application Component»', 120, 11)).toEqual(['Payments', '«Application', 'Component»']);
    // What is left out is said by "…" at the end of the last line.
    expect(wrapLabel('a\nb\nc\nd', 120, 11, 3)).toEqual(['a', 'b', 'c…']);
  });

  it('keeps a short label on one line', () => {
    expect(wrapLabel('Actor', 120)).toEqual(['Actor']);
  });

  it('wraps on word boundaries', () => {
    expect(wrapLabel('Application Collaboration', 90, 11)).toEqual([
      'Application',
      'Collaboration',
    ]);
  });

  it('hard-breaks a word wider than a line, keeping a prefix of the original', () => {
    const lines = wrapLabel('AAAAAAAAAAAAAAAAAAAAAAAA', 30, 11);
    expect(lines.length).toBeGreaterThan(1);
    expect('AAAAAAAAAAAAAAAAAAAAAAAA'.startsWith(lines.join('').replace(ELLIPSIS, ''))).toBe(true);
    // Every line stays inside the estimated character budget, the "…" too.
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(5);
  });

  it('stops at the line limit, the last line ending in "…" within the width', () => {
    const lines = wrapLabel('one two three four five six seven eight', 30, 11, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith(ELLIPSIS)).toBe(true);
    // 30 px holds four characters by the estimate: the "…" is one of them.
    expect(lines[1]!.length).toBeLessThanOrEqual(4);
  });

  it('says whether text was left out; a text that fits keeps every line and no "…"', () => {
    expect(wrapLines('one two three four five six seven eight', 30, 11, 2).truncated).toBe(true);
    expect(wrapLines('Payment Service', 120, 11)).toEqual({ lines: ['Payment Service'], truncated: false });
    expect(wrapLines('a\nb\nc', 120, 11, 3)).toEqual({ lines: ['a', 'b', 'c'], truncated: false });
  });

  it('returns nothing for a blank label', () => {
    expect(wrapLabel('   ', 120)).toEqual([]);
  });
});

describe('labelFitsInside', () => {
  it('a junction\'s circle does not hold a line; an element does', () => {
    expect(labelFitsInside(15, 15)).toBe(false);
    expect(labelFitsInside(120, 55)).toBe(true);
    expect(labelFitsInside(120, 8)).toBe(false);
  });
});

describe('labelLayout', () => {
  it('outside: under the shape, wrapped as wide as an element', () => {
    const layout = labelLayout('Approval of the customer order', 15, 15, { outside: true });
    expect(layout.x).toBe(7.5);
    expect(layout.y).toBeGreaterThan(15);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.lines.every((line) => line.length < 'Approval of the customer order'.length)).toBe(true);
  });

  it('centres the label when no badge is drawn', () => {
    const layout = labelLayout('Actor', 120, 60);
    expect(layout.x).toBe(60);
    // Single line, centred: baseline just below the vertical centre.
    expect(layout.y).toBeGreaterThan(25);
    expect(layout.y).toBeLessThan(40);
  });

  it('pushes the label below a Center badge', () => {
    const centred = labelLayout('Actor', 120, 60).y;
    const belowBadge = labelLayout('Actor', 120, 60, { badgePlacement: 'Center' }).y;
    expect(belowBadge).toBeGreaterThan(centred);
  });

  it('pushes the label above a BottomCenter badge', () => {
    const centred = labelLayout('Actor', 120, 60).y;
    const aboveBadge = labelLayout('Actor', 120, 60, { badgePlacement: 'BottomCenter' }).y;
    expect(aboveBadge).toBeLessThan(centred);
  });

  it('under the shape — an icon’s name (Req 2.14), a junction’s — its first line just under its bottom edge, centred or aligned', () => {
    const centred = labelLayout('Actor', 120, 60, { outside: true });
    expect(centred.y).toBeGreaterThan(60);
    expect([centred.x, centred.anchor]).toEqual([60, undefined]);
    expect(labelLayout('Actor', 120, 60, { outside: true, align: 'left' })).toMatchObject({ x: 0, y: centred.y, anchor: 'start' });
    expect(labelLayout('Actor', 120, 60, { outside: true, align: 'right' })).toMatchObject({ x: 120, y: centred.y, anchor: 'end' });
    // As wide as the shape, or a default box where that is narrower.
    expect(labelLayout('Application Collaboration Interface', 60, 60, { outside: true }).lines).toHaveLength(
      labelLayout('Application Collaboration Interface', NOTATION_DEFAULTS.width, 60, { outside: true }).lines.length,
    );
  });

  it('reserves less width when a badge shares the shape', () => {
    const withBadge = labelLayout('Application Collaboration', 120, 60, {
      badgePlacement: 'TopRight',
    });
    const withoutBadge = labelLayout('Application Collaboration', 120, 60);
    expect(withBadge.lines.length).toBeGreaterThanOrEqual(withoutBadge.lines.length);
  });

  const long = 'The customer onboarding and know-your-customer verification service of the retail bank';

  it('a shape of its default height shows three lines of a long name, the last ending in "…"', () => {
    const layout = labelLayout(long, 120, 55);
    expect(layout.lines).toHaveLength(3);
    expect(layout.truncated).toBe(true);
    expect(layout.lines[2]!.endsWith(ELLIPSIS)).toBe(true);
  });

  it('a taller shape shows as many lines as it holds — all of the name, once it holds them', () => {
    const taller = labelLayout(long, 120, 80);
    expect(taller.lines.length).toBe(labelLinesHeld(80));
    expect(taller.lines.length).toBeGreaterThan(3);
    const tall = labelLayout(long, 120, 120);
    expect(tall.truncated).toBe(false);
    expect(tall.lines.join(' ')).toBe(long);
  });

  describe('between the slanted sides of a parallelogram', () => {
    const [width, height] = [150, 60];
    const { sides } = shapeLayout('Parallelogram', width, height);
    // Without a browser, a line is as wide as the estimate says: 0.55 of the font size for each character.
    const widthOf = (line: string) => line.length * 11 * 0.55;
    /** The distance from a line to the nearest slanted side. It is negative if the line runs over the side. */
    const clearances = (layout: ReturnType<typeof labelLayout>, h = height) =>
      layout.lines.map((line, i) => {
        const top = layout.y - 11 * 0.85 + i * layout.lineHeight;
        const bottom = top + layout.lineHeight;
        const left = layout.anchor === 'start' ? layout.x : layout.anchor === 'end' ? layout.x - widthOf(line) : layout.x - widthOf(line) / 2;
        return Math.min(left - 30 * (1 - top / h), width - (30 * bottom) / h - (left + widthOf(line)));
      });

    it('wraps a name that is as wide as the box, because the shape is narrower than its box', () => {
      const name = 'Dinosaur that roars now';
      const box = labelLayout(name, width, height);
      expect(box.lines).toEqual([name]);
      expect(Math.min(...clearances(box))).toBeLessThan(0);
      const inside = labelLayout(name, width, height, { sides });
      expect(inside.lines).toEqual(['Dinosaur that', 'roars now']);
      expect(inside.truncated).toBe(false);
    });

    it.each([
      ['in the middle', {}],
      ['at the top', { position: 'top' }],
      ['at the bottom', { position: 'bottom' }],
      ['from the left', { align: 'left' }],
      ['to the right', { align: 'right' }],
      ['from the left, at the bottom', { align: 'left', position: 'bottom' }],
      ['beside a badge', { badgePlacement: 'TopRight' }],
      ['above a badge', { badgePlacement: 'BottomCenter' }],
    ] as const)('keeps every line 3 px or more from the sides, %s', (_where, options) => {
      for (const name of ['Snow globe', 'Dinosaur that roars now', 'A bicycle with a bell, a basket and seven gears for Emma']) {
        const layout = labelLayout(name, width, height, { sides, ...options });
        expect(Math.min(...clearances(layout))).toBeGreaterThanOrEqual(3);
      }
    });

    it('leaves a short name where it is in a rectangle', () => {
      expect(labelLayout('Snow globe', width, height, { sides })).toEqual(labelLayout('Snow globe', width, height));
    });
  });

  describe.each(['Hexagon', 'Ellipse'] as const)('inside the outline of a shape: %s', (type) => {
    const widthOf = (line: string) => line.length * 11 * 0.55;
    /** The least distance from the letters of any line to the outline. It is negative if a line runs over it. */
    const clearance = (layout: ReturnType<typeof labelLayout>, width: number, height: number) =>
      Math.min(
        ...layout.lines.flatMap((line, i) => {
          const baseline = layout.y + i * layout.lineHeight;
          const left = layout.anchor === 'start' ? layout.x : layout.anchor === 'end' ? layout.x - widthOf(line) : layout.x - widthOf(line) / 2;
          // From the top of a capital letter to the bottom of a "g".
          return [baseline - 11 * 0.75, baseline + 11 * 0.2].map((y) => {
            const outline = drawnInsets(type, width, height, Math.min(height, Math.max(0, y)));
            return Math.min(left - outline.left, width - outline.right - left - widthOf(line));
          });
        }),
      );
    const layoutIn = (name: string, width: number, height: number, options: Parameters<typeof labelLayout>[3] = {}) =>
      labelLayout(name, width, height, { ...options, sides: shapeLayout(type, width, height).sides });

    it('leaves a name that is inside where it is in a rectangle', () => {
      for (const options of [{}, { position: 'top' }, { badgePlacement: 'TopRight' }] as const) {
        for (const name of ['Trust', 'Low costs']) {
          expect(layoutIn(name, 120, 55, options)).toEqual(labelLayout(name, 120, 55, options));
        }
      }
      expect(layoutIn('Payment service provider', 120, 55)).toEqual(labelLayout('Payment service provider', 120, 55));
    });

    it('wraps a name that would run over the outline to shorter lines', () => {
      const name = 'The dinosaur robot that roars and sings';
      const usual = labelLayout(name, 150, 60);
      expect(usual.lines).toEqual(['The dinosaur robot that', 'roars and sings']);
      expect(clearance(usual, 150, 60)).toBeLessThan(0);
      const layout = layoutIn(name, 150, 60);
      expect(Math.max(...layout.lines.map((line) => line.length))).toBeLessThan('The dinosaur robot that'.length);
      expect(layout.lines.join(' ')).toBe(name);
      expect(clearance(layout, 150, 60)).toBeGreaterThanOrEqual(4);
    });

    it.each(['top', 'bottom'] as const)('moves a name from the %s towards the middle, only as far as its lines need', (position) => {
      const name = 'Improve customer satisfaction now';
      const usual = labelLayout(name, 150, 60, { position });
      expect(clearance(usual, 150, 60)).toBeLessThan(0);
      const layout = layoutIn(name, 150, 60, { position });
      expect(layout).toMatchObject({ lines: ['Improve customer', 'satisfaction now'], truncated: false });
      const middle = layoutIn(name, 150, 60).y;
      const towardsMiddle = Math.sign(middle - usual.y);
      expect((layout.y - usual.y) * towardsMiddle).toBeGreaterThan(0);
      expect((middle - layout.y) * towardsMiddle).toBeGreaterThan(0);
      // The lines are 4 pixels from the outline there. One pixel nearer to the edge, they would be less.
      const distanceAt = (y: number) => {
        const top = y - 11 * 0.85;
        const insets = [top, top + 2 * layout.lineHeight].map((at) => drawnInsets(type, 150, 60, at).left);
        return 75 - widthOf('Improve customer') / 2 - Math.max(...insets);
      };
      expect(distanceAt(layout.y)).toBeGreaterThanOrEqual(4);
      expect(distanceAt(layout.y - towardsMiddle)).toBeLessThan(4);
    });

    it('breaks a name at the top and at the bottom as in the middle', () => {
      for (const [width, height] of [[100, 40], [120, 55], [150, 120], [240, 200]] as const) {
        for (const name of ['Trust', 'Sustainability', 'Improve customer satisfaction', 'The customer is told the day before when the parcel will arrive']) {
          for (const align of ['left', 'center', 'right'] as const) {
            const { lines } = layoutIn(name, width, height, { align });
            for (const position of ['top', 'bottom'] as const) {
              expect(layoutIn(name, width, height, { align, position }).lines, `${name}, ${width} × ${height}, ${align}, ${position}`).toEqual(lines);
            }
          }
        }
      }
    });

    it('does not move a name from the place above or below a badge', () => {
      const name = 'The customer is told the day before';
      const above = layoutIn(name, 150, 120, { badgePlacement: 'BottomCenter' });
      expect(above.y - 11 * 0.85).toBeCloseTo(4);
      const below = layoutIn(name, 150, 120, { badgePlacement: 'Center' });
      expect(below.y - 11 * 0.85 + below.lines.length * below.lineHeight).toBeCloseTo(120 - 4);
    });

    it.each([
      ['in the middle', {}],
      ['at the top', { position: 'top' }],
      ['at the bottom', { position: 'bottom' }],
      ['from the left', { align: 'left' }],
      ['to the right', { align: 'right' }],
      ['from the left, at the top', { align: 'left', position: 'top' }],
      ['to the right, at the bottom', { align: 'right', position: 'bottom' }],
      ['beside a badge', { badgePlacement: 'TopRight' }],
      ['above a badge', { badgePlacement: 'BottomCenter' }],
    ] as const)('keeps every line inside, %s', (_where, options) => {
      for (const [width, height] of [[100, 40], [120, 55], [150, 60], [150, 120], [240, 200]] as const) {
        for (const name of ['Trust', 'Sustainability', 'Fewer second deliveries', 'The customer is told the day before when the parcel will arrive']) {
          // The place of a label is rounded to hundredths of a pixel.
          expect(clearance(layoutIn(name, width, height, options), width, height), `${name}, ${width} × ${height}`).toBeGreaterThan(-0.01);
        }
      }
    });
  });

  it.each([
    ['Hexagon', 'Payment service provider', ['Payment', 'service', 'provider']],
    ['Ellipse', 'Reduce cost and lead time', ['Reduce cost', 'and lead time']],
  ] as const)('comes closer to the outline before it cuts a name short: %s', (type, name, lines) => {
    const { sides } = shapeLayout(type, 100, 40);
    expect(labelLayout(name, 100, 40, { sides })).toMatchObject({ lines, truncated: false });
    // At the usual distance from the outline, the name does not fit.
    expect(labelLayout(name, 100, 40, { sides: { insetAt: sides!.insetAt } }).truncated).toBe(true);
  });

  it('shows as much of a name as it can where no number of lines holds it', () => {
    // Three lines are allowed, but in so low an ellipse the first and the last have next to no room.
    const layout = labelLayout('Payment service provider', 100, 40, { sides: shapeLayout('Ellipse', 100, 40).sides });
    expect(layout).toMatchObject({ lines: ['Payment', `service${ELLIPSIS}`], truncated: true });
  });

  describe('in an octagon', () => {
    const widthOf = (line: string) => line.length * 11 * 0.55;
    /** The least distance from any line to a slope, to the shape's sides, or to a badge that the line is beside. */
    const clearance = (layout: ReturnType<typeof labelLayout>, width: number, height: number, placement?: IconPlacement) => {
      const { cutCorners } = shapeLayout('Octagon', width, height);
      const badge = placement && badgeBox(placement, width, height, undefined, cutCorners);
      return Math.min(
        ...layout.lines.map((line, i) => {
          const top = layout.y - 11 * 0.85 + i * layout.lineHeight;
          const bottom = top + layout.lineHeight;
          const left = layout.anchor === 'start' ? layout.x : layout.anchor === 'end' ? layout.x - widthOf(line) : layout.x - widthOf(line) / 2;
          const right = left + widthOf(line);
          const slope = Math.max(0, cutCorners!.cut - top, bottom - (height - cutCorners!.cut));
          const beside = badge && top < badge.y + badge.size && bottom > badge.y;
          return Math.min(
            left - slope,
            width - slope - right,
            ...(beside && placement === 'TopRight' ? [badge.x - right] : []),
            ...(beside && placement === 'TopLeft' ? [left - badge.x - badge.size] : []),
          );
        }),
      );
    };
    const layoutIn = (name: string, width: number, height: number, options: Parameters<typeof labelLayout>[3]) =>
      labelLayout(name, width, height, { ...options, cutCorners: shapeLayout('Octagon', width, height).cutCorners });

    it('leaves a name that is clear of the badge and the corners where it is in a rectangle', () => {
      const options = { badgePlacement: 'TopRight' } as const;
      for (const name of ['Trust', 'Low Costs']) {
        expect(layoutIn(name, 120, 55, options)).toEqual(labelLayout(name, 120, 55, options));
      }
    });

    it('moves a name aside, on the same lines, when the badge is in its way', () => {
      const options = { badgePlacement: 'TopRight' } as const;
      const usual = labelLayout('Sustainability', 120, 55, options);
      expect(clearance(usual, 120, 55, 'TopRight')).toBeLessThan(0);
      const layout = layoutIn('Sustainability', 120, 55, options);
      expect(layout).toEqual({ ...usual, x: 50.65 });
      expect(layoutIn('Sustainability', 120, 55, { badgePlacement: 'TopLeft' }).x).toBe(69.35);
    });

    it.each([
      ['in the middle', {}],
      ['at the top', { position: 'top' }],
      ['at the bottom', { position: 'bottom' }],
      ['from the left', { align: 'left' }],
      ['to the right', { align: 'right' }],
      ['from the left, at the top', { align: 'left', position: 'top' }],
      ['beside a badge on the left', { badgePlacement: 'TopLeft' }],
      ['without a badge', { badgePlacement: undefined }],
    ] as const)('keeps every line 3 px or more from the badge, the slopes and the sides, %s', (_where, given) => {
      const options = { badgePlacement: 'TopRight' as IconPlacement | undefined, ...given };
      for (const [width, height] of [[120, 55], [150, 64], [150, 120], [240, 200]] as const) {
        for (const name of ['Trust', 'Sustainability', 'Fewer second deliveries', 'The customer is told the day before when the parcel will arrive']) {
          expect(clearance(layoutIn(name, width, height, options), width, height, options.badgePlacement), `${name}, ${width} × ${height}`).toBeGreaterThanOrEqual(3);
        }
      }
    });
  });

  it('under the shape or under its icon, the most is three lines, however tall the shape', () => {
    expect(labelLayout(long, 120, 200, { outside: true }).lines).toHaveLength(3);
    expect(labelLayout(long, 15, 200, { outside: true }).lines).toHaveLength(3);
  });
});

describe('labelLinesHeld', () => {
  it('three at the least; more as the shape is taller; fewer room beside a Center or BottomCenter badge', () => {
    expect(labelLinesHeld(55)).toBe(3);
    expect(labelLinesHeld(20)).toBe(3);
    // 13.2 px a line at 11 px, inside 4 px of padding top and bottom: 104 px hold 7.
    expect(labelLinesHeld(112)).toBe(7);
    expect(labelLinesHeld(112, 11, 'Center')).toBe(3);
    expect(labelLinesHeld(200, 11, 'Center')).toBe(6);
    expect(labelLinesHeld(112, 11, 'BottomCenter')).toBe(6);
  });
});

describe('iconHref', () => {
  const resolve = (assetPath: string): string => `/base/assets/${assetPath}`;

  it('resolves a bundled asset-root-relative path', () => {
    expect(iconHref('archimate4/icons/glyphs/actor.svg', resolve)).toBe(
      '/base/assets/archimate4/icons/glyphs/actor.svg',
    );
  });

  it('passes an https URL through unchanged', () => {
    const url = 'https://meta.linked.archi/archimate4/icons/glyphs/actor.svg';
    expect(iconHref(url, resolve)).toBe(url);
  });

  it('passes a data URI through unchanged', () => {
    expect(iconHref('data:image/svg+xml,<svg/>', resolve)).toBe('data:image/svg+xml,<svg/>');
  });

  it('rejects an absent, blank or unfetchable icon', () => {
    expect(iconHref(undefined, resolve)).toBeNull();
    expect(iconHref('', resolve)).toBeNull();
    expect(iconHref('   ', resolve)).toBeNull();
    expect(iconHref('urn:not:an:image', resolve)).toBeNull();
  });
});

describe('strokeDashArray', () => {
  it('gives no dash array for a solid or absent line style', () => {
    expect(strokeDashArray('SolidLine')).toBeNull();
    expect(strokeDashArray(undefined)).toBeNull();
  });

  it('distinguishes dashed from dotted', () => {
    const dashed = strokeDashArray('DashedLine');
    const dotted = strokeDashArray('DottedLine');
    expect(dashed).toBeTruthy();
    expect(dotted).toBeTruthy();
    expect(dashed).not.toBe(dotted);
  });
});

describe('markerDefinition', () => {
  it('covers the whole Decoration vocabulary', () => {
    expect([...DECORATIONS].sort()).toEqual(
      [
        'CircleDot',
        'ClosedArrowhead',
        'FilledDiamond',
        'HalfArrowhead',
        'HollowArrowhead',
        'HollowDiamond',
        'NoDecoration',
        'OpenArrowhead',
      ].sort(),
    );
  });

  it('draws no marker for NoDecoration', () => {
    expect(markerDefinition('NoDecoration', 'target', '#000000')).toBeNull();
  });

  it('produces a distinguishable marker for each of the seven drawn decorations', () => {
    const drawn = DECORATIONS.filter((d) => d !== 'NoDecoration');
    const signatures = drawn.map((decoration) => {
      const marker = markerDefinition(decoration, 'target', '#000000');
      expect(marker).not.toBeNull();
      const glyph = marker!.element.firstElementChild!;
      return [
        glyph.tagName,
        glyph.getAttribute('d') ?? '',
        glyph.getAttribute('fill'),
        marker!.element.getAttribute('markerWidth'),
      ].join('|');
    });
    expect(new Set(signatures).size).toBe(drawn.length);
  });

  it('fills ClosedArrowhead, FilledDiamond and CircleDot with the line colour', () => {
    for (const decoration of ['ClosedArrowhead', 'FilledDiamond', 'CircleDot'] as Decoration[]) {
      const marker = markerDefinition(decoration, 'target', '#336699')!;
      expect(marker.element.firstElementChild!.getAttribute('fill')).toBe('#336699');
    }
  });

  it('draws CircleDot as one dot whose edge meets the end of the line', () => {
    const marker = markerDefinition('CircleDot', 'source', '#000000')!.element;
    expect(marker.children).toHaveLength(1);
    const dot = marker.firstElementChild!;
    const edge = Number(dot.getAttribute('cx')) + Number(dot.getAttribute('r'));
    expect(edge).toBe(Number(marker.getAttribute('refX')));
    expect(dot.getAttribute('cy')).toBe(marker.getAttribute('refY'));
  });

  it('fills HollowArrowhead and HollowDiamond opaque white, stroked in the line colour', () => {
    for (const decoration of ['HollowArrowhead', 'HollowDiamond'] as Decoration[]) {
      const glyph = markerDefinition(decoration, 'target', '#336699')!.element.firstElementChild!;
      expect(glyph.getAttribute('fill')).toBe('#FFFFFF');
      expect(glyph.getAttribute('stroke')).toBe('#336699');
    }
  });

  it('leaves the open arrowheads unfilled so the line shows through', () => {
    for (const decoration of ['OpenArrowhead', 'HalfArrowhead'] as Decoration[]) {
      const glyph = markerDefinition(decoration, 'target', '#000000')!.element.firstElementChild!;
      expect(glyph.getAttribute('fill')).toBe('none');
    }
  });

  it('distinguishes the symmetric open arrowhead from the half arrowhead', () => {
    const open = markerDefinition('OpenArrowhead', 'target', '#000000')!;
    const half = markerDefinition('HalfArrowhead', 'target', '#000000')!;
    expect(open.element.firstElementChild!.getAttribute('d')).not.toBe(
      half.element.firstElementChild!.getAttribute('d'),
    );
  });

  it('reverses the orientation for a source-end marker', () => {
    expect(markerDefinition('FilledDiamond', 'source', '#000000')!.element.getAttribute('orient')).toBe(
      'auto-start-reverse',
    );
    expect(markerDefinition('FilledDiamond', 'target', '#000000')!.element.getAttribute('orient')).toBe(
      'auto',
    );
  });

  it('gives source, target and colour variants distinct ids', () => {
    const ids = new Set([
      markerId('FilledDiamond', 'source', '#000000'),
      markerId('FilledDiamond', 'target', '#000000'),
      markerId('FilledDiamond', 'target', '#FF0000'),
      markerId('HollowDiamond', 'target', '#000000'),
    ]);
    expect(ids.size).toBe(4);
  });

  it('ids are safe to use as element ids', () => {
    expect(markerId('OpenArrowhead', 'target', '#FFFFB5')).toMatch(/^[A-Za-z][\w-]*$/);
  });
});

describe('svgEl', () => {
  it('creates elements in the SVG namespace with the given attributes', () => {
    const rect = svgEl('rect', { x: 1, y: 2, fill: '#abc' });
    expect(rect.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(rect.tagName).toBe('rect');
    expect(rect.getAttribute('x')).toBe('1');
    expect(rect.getAttribute('fill')).toBe('#abc');
  });
});

describe('every ShapeType is exercised', () => {
  it.each(SHAPE_TYPES)('%s produces a drawable SVG element', (shapeType: ShapeType) => {
    const geometry = shapeGeometry(shapeType, 120, 60);
    const element = svgEl(geometry.tag, geometry.attrs);
    expect(element.tagName).toBe(geometry.tag);
    if (geometry.tag === 'polygon') {
      expect(element.getAttribute('points')).toMatch(/^[\d.,\s]+$/);
    }
  });
});

describe('a relationship type\u2019s icon, drawn from its notation', () => {
  const svgOf = (uri: string) => {
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    return new DOMParser().parseFromString(decodeURIComponent(uri.slice(uri.indexOf(',') + 1)), 'image/svg+xml');
  };

  it('draws its line style, colour and end decorations, as the canvas does', () => {
    const doc = svgOf(relationshipIconDataUri({ lineStyle: 'DottedLine', sourceDecor: 'CircleDot', targetDecor: 'HollowArrowhead', lineColor: '#5B9BD5' }));
    expect(doc.querySelector('parsererror')).toBeNull();
    const line = doc.querySelector('line')!;
    expect([line.getAttribute('stroke'), line.getAttribute('marker-start'), line.getAttribute('marker-end')]).toEqual(['#5B9BD5', 'url(#source)', 'url(#target)']);
    expect(line.getAttribute('stroke-dasharray')).toBeTruthy();
    expect([...doc.querySelectorAll('marker')].map((m) => [m.id, m.getAttribute('orient')])).toEqual([
      ['source', 'auto-start-reverse'],
      ['target', 'auto'],
    ]);
    // A hollow head is white inside, in the line's colour around.
    const head = doc.querySelector('marker#target > *')!;
    expect([head.getAttribute('fill'), head.getAttribute('stroke')]).toEqual(['#FFFFFF', '#5B9BD5']);
  });

  it('is a plain black line without a notation, and keeps a stated colour from breaking out of its attribute', () => {
    const plain = svgOf(relationshipIconDataUri(undefined));
    expect(plain.querySelectorAll('marker')).toHaveLength(0);
    expect(plain.querySelector('line')!.getAttribute('stroke')).toBe('#000000');
    expect(plain.querySelector('line')!.hasAttribute('stroke-dasharray')).toBe(false);
    const odd = svgOf(relationshipIconDataUri({ lineColor: '"/><script/>' }));
    expect(odd.querySelector('parsererror')).toBeNull();
    expect(odd.querySelector('script')).toBeNull();
  });

  it('is given to the palette\u2019s relationship types that publish none, and only to those', () => {
    const palette = withRelationshipIcons({
      elementGroups: [],
      relationshipTypes: [
        { iri: 'urn:serving', label: 'Serving', relationshipStyle: { targetDecor: 'OpenArrowhead' }, domainTypes: [], rangeTypes: [] },
        { iri: 'urn:connection', label: 'Connection', iconUrl: 'basic/icons/relationship.svg', domainTypes: [], rangeTypes: [] },
      ],
    } as never);
    expect(palette.relationshipTypes.map((r) => r.iconUrl?.slice(0, 19))).toEqual(['data:image/svg+xml;', 'basic/icons/relatio']);
    const published = { elementGroups: [], relationshipTypes: [palette.relationshipTypes[1]!] };
    expect(withRelationshipIcons(published as never)).toBe(published);
    // One named that does not load: drawn too.
    const repaired = withRelationshipIcons(published as never, (url) => url === 'basic/icons/relationship.svg');
    expect(repaired.relationshipTypes[0]!.iconUrl).toMatch(/^data:image\/svg\+xml/);
  });
});

describe('an element type’s icon, drawn from its notation', () => {
  const svgOf = (uri: string) => {
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    return new DOMParser().parseFromString(decodeURIComponent(uri.slice(uri.indexOf(',') + 1)), 'image/svg+xml');
  };

  it('draws its figure in its fill and line colours, as the canvas does', () => {
    const doc = svgOf(elementIconDataUri({ shapeType: 'RoundedRectangle', fillColor: '#E8F5E9', lineColor: '#2E7D32' }));
    expect(doc.querySelector('parsererror')).toBeNull();
    const body = doc.querySelector('rect')!;
    expect(body.getAttribute('fill')).toBe('#E8F5E9');
    expect(Number(body.getAttribute('rx'))).toBeGreaterThan(0);
    expect(doc.querySelector('g')!.getAttribute('stroke')).toBe('#2E7D32');
  });

  it('draws a notation’s own shape, inner lines included', () => {
    const doc = svgOf(
      elementIconDataUri({
        customShape: { iri: 'urn:tab', outline: 'M0,0 L{w},0 L{w},{h} L0,{h} Z', details: 'M0,4 L{w},4', fallback: 'Rectangle' },
        fillColor: '#FFF',
      }),
    );
    expect(doc.querySelector('parsererror')).toBeNull();
    const paths = [...doc.querySelectorAll('path')];
    expect(paths).toHaveLength(2);
    expect(paths[1]!.getAttribute('fill')).toBe('none');
  });

  it('is the default figure without a notation, and keeps a stated colour from breaking out of its attribute', () => {
    const plain = svgOf(elementIconDataUri(undefined));
    expect(plain.querySelector('rect')!.getAttribute('fill')).toBe('#FFFFFF');
    const odd = svgOf(elementIconDataUri({ fillColor: '"/><script/>' }));
    expect(odd.querySelector('parsererror')).toBeNull();
    expect(odd.querySelector('script')).toBeNull();
  });

  it('is given to the palette’s element types with no icon, or one that does not load, and only to those', () => {
    const published = {
      elementGroups: [{ category: 'A', elements: [{ iri: 'urn:a', label: 'A', iconUrl: 'https://example.org/a.svg', isAbstract: false }] }],
      relationshipTypes: [],
    };
    expect(withElementIcons(published as never)).toBe(published);
    const palette = withElementIcons({
      elementGroups: [
        {
          category: 'A',
          elements: [
            { iri: 'urn:a', label: 'A', iconUrl: 'https://example.org/a.svg', isAbstract: false },
            { iri: 'urn:b', label: 'B', isAbstract: false, style: { shapeType: 'Ellipse' } },
            { iri: 'urn:c', label: 'C', iconUrl: 'https://example.org/missing.svg', isAbstract: false },
          ],
        },
      ],
      relationshipTypes: [],
    } as never, (url) => url.endsWith('missing.svg'));
    expect(palette.elementGroups[0]!.elements.map((e) => e.iconUrl?.slice(0, 19))).toEqual([
      'https://example.org',
      'data:image/svg+xml;',
      'data:image/svg+xml;',
    ]);
  });
});
