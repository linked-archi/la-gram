/**
 * SVG geometry for the `arch-vis:` visual notation vocabulary.
 *
 * Everything here is pure: it turns a {@link ShapeType}, {@link IconPlacement},
 * {@link LineStyle} or {@link Decoration} into SVG elements and attributes, and
 * knows nothing about diagram-js, the RDF store or the element registry.
 * `rdf-renderer.ts` composes these into the three rendering modes.
 *
 * Two deliberate choices:
 *
 * - **Real outlines, not degraded rectangles.** The core `Octagon`, `Hexagon`,
 *   `Diamond` and `Parallelogram` are `<polygon>` elements with computed points;
 *   a notation's own shape (ArchiMate's 3D box, C4's person) is a `<path>` drawn
 *   from its path templates ({@link drawCustomShape}), so no notation needs code
 *   here. {@link shapePath} emits the same outlines as SVG path strings, which is
 *   what connection docking crops against — one geometry, two encodings, so a
 *   line always meets the shape where it is actually drawn. A notation's own
 *   shape's inner lines are {@link ShapeGeometry.details}: drawn, but not outline.
 * - **No measurement.** Label layout is computed from a character-width estimate
 *   rather than `getComputedTextLength`, so it is deterministic and behaves the
 *   same under jsdom as in a browser. The cost is that very wide glyphs can
 *   overflow slightly; the benefit is that rendering never depends on layout
 *   having happened.
 */

import type {
  CustomShape,
  Decoration,
  IconPlacement,
  LineStyle,
  RelationshipVisualStyle,
  ShapeType,
  VisualStyle,
} from '@linked.archi/kernel/metamodel-manager/notation.js';
import type { PaletteDefinition } from '@linked.archi/kernel/metamodel-manager/interfaces.js';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Fallbacks for style properties the notation data may leave out. */
/**
 * How tall a container's name band is: once something is drawn inside it, its
 * name goes to the top of its content box, on at most two lines with the badge
 * padding (`containerLayout` in the renderer). What is inside is kept below it
 * (`RdfAutoResize`).
 */
export function containerNameBand(fontSize = 11, badgePadding = 4): number {
  return 2 * Math.round(fontSize * 1.2) + 2 * badgePadding;
}

export const NOTATION_DEFAULTS = {
  /** `arch-vis:shapeType` absent → a plain rectangle, ArchiMate's base shape. */
  shapeType: 'Rectangle' as ShapeType,
  fillColor: '#FFFFFF',
  lineColor: '#000000',
  /** `arch-vis:defaultWidth` / `defaultHeight` absent. */
  width: 120,
  height: 55,
  strokeWidth: 1,
  fontSize: 11,
  fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  /**
   * Width and height of a badge, in pixels: a quarter of the default height of an element, which is its share in the
   * pictures of the ArchiMate specification (Req 2.18). It is smaller than the 16–24 px that core-vis advises.
   */
  badgeSize: 14,
  /** Gap between the badge and the shape edge. */
  badgePadding: 4,
  /** Least distance, in pixels, from a badge to the slope of a cut corner (Req 2.18). */
  badgeSlopeGap: 2,
  /** Corner radius used for `RoundedRectangle`. */
  cornerRadius: 10,
  /**
   * The fewest lines a name inside its shape is given before the rest is left out: a taller shape gives it as many
   * as it holds (`labelLayout`). Where the shape's height gives no room — a name under its shape or its icon, a
   * relationship's — the most.
   */
  maxLabelLines: 3,
} as const;

/** Attributes to put on an SVG element, already stringifiable. */
export type SvgAttrs = Record<string, string | number>;

/** Create an SVG element in the SVG namespace and apply attributes. */
export function svgEl(tag: string, attrs: SvgAttrs = {}): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as SVGElement;
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, String(value));
  }
  return el;
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

/** What to draw: a core shape, or a notation's own shape drawn from its templates. */
export type ShapeRef = ShapeType | CustomShape | undefined;

/** The SVG element kind and attributes that draw a shape. */
export interface ShapeGeometry {
  tag: 'rect' | 'ellipse' | 'circle' | 'polygon' | 'path';
  attrs: SvgAttrs;
  /**
   * Inner lines drawn over the body, as a shape-local path — a notation's own
   * shape's `arch-vis:detailPath` (a band, a tab, a 3D box's front edges).
   * Stroked, not filled, and not part of the outline connections dock against.
   */
  details?: string;
}

/** A box in shape-local coordinates. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Clamp to a sane, non-negative size. */
function size(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Format a polygon point list. */
function points(pairs: Array<[number, number]>): string {
  return pairs.map(([x, y]) => `${round(x)},${round(y)}`).join(' ');
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** A notation's own shape, as opposed to a core one. */
function isCustom(shape: ShapeRef): shape is CustomShape {
  return typeof shape === 'object' && shape !== null;
}

/** A vertex list in shape-local coordinates, or `null` for a non-polygon. */
type Vertices = Array<[number, number]>;

/** Horizontal distance between the top and the bottom end of a parallelogram's slanted sides. */
function parallelogramSkew(width: number): number {
  return width * 0.2;
}

/** Length cut off an octagon's sides at each corner. A quarter of the shorter side, so the cuts never meet. */
function octagonCut(width: number, height: number): number {
  return Math.min(width, height) * 0.25;
}

/** Width of the pointed part at the left and at the right of a hexagon. */
function hexagonPoint(width: number): number {
  return width * 0.25;
}

/**
 * Vertices of the polygonal core shapes, in shape-local coordinates.
 *
 * The single source of the polygon geometry: {@link shapeGeometry} formats these
 * into a `<polygon points>` attribute and {@link shapePath} into an SVG path, so
 * the drawn outline and the outline connections dock against cannot drift apart.
 */
function polygonVertices(type: ShapeType, w: number, h: number): Vertices | null {
  switch (type) {
    case 'Octagon': {
      const c = octagonCut(w, h);
      return [
        [c, 0],
        [w - c, 0],
        [w, c],
        [w, h - c],
        [w - c, h],
        [c, h],
        [0, h - c],
        [0, c],
      ];
    }

    case 'Hexagon': {
      // Points left and right at mid-height, flat top and bottom.
      const c = hexagonPoint(w);
      return [
        [c, 0],
        [w - c, 0],
        [w, h / 2],
        [w - c, h],
        [c, h],
        [0, h / 2],
      ];
    }

    case 'Diamond':
      return [
        [w / 2, 0],
        [w, h / 2],
        [w / 2, h],
        [0, h / 2],
      ];

    case 'Parallelogram': {
      const skew = parallelogramSkew(w);
      return [
        [skew, 0],
        [w, 0],
        [w - skew, h],
        [0, h],
      ];
    }

    default:
      return null;
  }
}

/**
 * Geometry for a shape at `width` × `height`.
 *
 * A core shape is drawn natively; an unknown or absent one falls back to
 * {@link NOTATION_DEFAULTS.shapeType}. `Circle` is a true circle — its radius is
 * half the *smaller* dimension, so it stays inside the declared bounds rather
 * than being squashed into an ellipse. A notation's own shape is drawn from its
 * templates ({@link drawCustomShape}); when they cannot be evaluated, as its
 * fallback.
 */
export function shapeGeometry(shape: ShapeRef, width: number, height: number): ShapeGeometry {
  const w = size(width, NOTATION_DEFAULTS.width);
  const h = size(height, NOTATION_DEFAULTS.height);

  if (isCustom(shape)) {
    const drawn = drawCustomShape(shape, w, h);
    if (!drawn) return shapeGeometry(shape.fallback, w, h);
    return { tag: 'path', attrs: { d: drawn.outline }, ...(drawn.details ? { details: drawn.details } : {}) };
  }

  const type = shape ?? NOTATION_DEFAULTS.shapeType;
  const vertices = polygonVertices(type, w, h);
  if (vertices) return { tag: 'polygon', attrs: { points: points(vertices) } };

  switch (type) {
    case 'RoundedRectangle': {
      const r = cornerRadius(w, h);
      return { tag: 'rect', attrs: { x: 0, y: 0, width: w, height: h, rx: round(r), ry: round(r) } };
    }

    case 'Ellipse':
      return {
        tag: 'ellipse',
        attrs: { cx: round(w / 2), cy: round(h / 2), rx: round(w / 2), ry: round(h / 2) },
      };

    case 'Circle':
      return {
        tag: 'circle',
        attrs: { cx: round(w / 2), cy: round(h / 2), r: round(Math.min(w, h) / 2) },
      };

    case 'Rectangle':
    default:
      return { tag: 'rect', attrs: { x: 0, y: 0, width: w, height: h } };
  }
}

/** Corner radius actually used for `RoundedRectangle` at this size. */
function cornerRadius(w: number, h: number): number {
  return Math.min(NOTATION_DEFAULTS.cornerRadius, w / 2, h / 2);
}

/**
 * SVG path outlining a shape, in **absolute** coordinates.
 *
 * The counterpart to {@link shapeGeometry}: same shapes, same geometry,
 * expressed as a `d` attribute rather than as element attributes, and offset by
 * the shape's position on the diagram instead of drawn shape-local. This is what
 * connection cropping needs — diagram-js hands the shape's path and the
 * connection's path to `path-intersection` and docks the line where they meet,
 * so a path that did not match the drawn outline would dock in mid-air. For a
 * notation's own shape it is its outline template, moved; its inner lines are
 * not outline.
 *
 * ## Curves
 *
 * `Ellipse`, `Circle` and the rounded corners of `RoundedRectangle` are emitted
 * as **elliptical arcs** (`A`), not beziers. `path-intersection` normalises
 * every path through `pathToCurve`, whose `case 'A'` runs `arcToCurve` — arcs are
 * converted to cubic segments *exactly*, in one place, by the library itself.
 * Approximating them here with beziers would add our own error on top of that
 * conversion for no gain, and would not match `<ellipse>`/`<circle>`, which the
 * renderer draws as true conics. A template's arcs and curves go the same way.
 *
 * An ellipse needs two arcs rather than one: a single arc whose end point equals
 * its start point is degenerate and SVG renders nothing, so the outline is split
 * at the left and right extremes into two half-sweeps.
 */
export function shapePath(shape: ShapeRef, x: number, y: number, width: number, height: number): string {
  const w = size(width, NOTATION_DEFAULTS.width);
  const h = size(height, NOTATION_DEFAULTS.height);
  const left = Number.isFinite(x) ? x : 0;
  const top = Number.isFinite(y) ? y : 0;

  if (isCustom(shape)) {
    const drawn = drawCustomShape(shape, w, h);
    return drawn ? translatePath(drawn.outline, left, top) : shapePath(shape.fallback, left, top, w, h);
  }

  const type = shape ?? NOTATION_DEFAULTS.shapeType;
  const vertices = polygonVertices(type, w, h);
  if (vertices) {
    // Every vertex list above has at least three entries, so `M` always has one.
    const absolute = vertices.map(([vx, vy]) => `${round(left + vx)},${round(top + vy)}`);
    return `M${absolute[0]}${absolute.slice(1).map((p) => `L${p}`).join('')}Z`;
  }

  switch (type) {
    case 'RoundedRectangle': {
      const r = round(cornerRadius(w, h));
      const x0 = round(left);
      const y0 = round(top);
      const x1 = round(left + w);
      const y1 = round(top + h);
      return (
        `M${round(x0 + r)},${y0}` +
        `L${round(x1 - r)},${y0}A${r},${r} 0 0 1 ${x1},${round(y0 + r)}` +
        `L${x1},${round(y1 - r)}A${r},${r} 0 0 1 ${round(x1 - r)},${y1}` +
        `L${round(x0 + r)},${y1}A${r},${r} 0 0 1 ${x0},${round(y1 - r)}` +
        `L${x0},${round(y0 + r)}A${r},${r} 0 0 1 ${round(x0 + r)},${y0}Z`
      );
    }

    case 'Ellipse':
      return arcOutline(left + w / 2, top + h / 2, w / 2, h / 2);

    case 'Circle': {
      const r = Math.min(w, h) / 2;
      return arcOutline(left + w / 2, top + h / 2, r, r);
    }

    case 'Rectangle':
    default: {
      const x0 = round(left);
      const y0 = round(top);
      const x1 = round(left + w);
      const y1 = round(top + h);
      return `M${x0},${y0}L${x1},${y0}L${x1},${y1}L${x0},${y1}Z`;
    }
  }
}

/** Closed outline of an ellipse centred at (`cx`, `cy`), as two half arcs. */
function arcOutline(cx: number, cy: number, rx: number, ry: number): string {
  const left = round(cx - rx);
  const right = round(cx + rx);
  const mid = round(cy);
  const rrx = round(rx);
  const rry = round(ry);
  return (
    `M${left},${mid}` +
    `A${rrx},${rry} 0 0 1 ${right},${mid}` +
    `A${rrx},${rry} 0 0 1 ${left},${mid}Z`
  );
}

/** Every core {@link ShapeType} — the shapes every renderer draws natively. */
export const SHAPE_TYPES: readonly ShapeType[] = [
  'Rectangle',
  'RoundedRectangle',
  'Octagon',
  'Ellipse',
  'Circle',
  'Hexagon',
  'Diamond',
  'Parallelogram',
];

/** Where a shape's badge and label go, in shape-local coordinates. */
export interface ShapeLayout {
  /** Where the badge goes — and the label, unless {@link label} differs. */
  content: Box;
  /** The area the label is laid out in. */
  label: Box;
  /** The most label lines {@link label} holds, when that is fewer than the default. */
  maxLabelLines?: number;
  /** The label shares the content box with the badge — a band of it — so keeps clear of it. */
  labelBesideBadge?: boolean;
  /** The sides that the label has to stay between. Set for a parallelogram, a hexagon and an ellipse. */
  sides?: Sides;
  /** The cut corners that the badge and the label keep clear of. Set for an octagon only. */
  cutCorners?: CutCorners;
}

/** The corners of an octagon, which are cut off at 45 degrees. */
export interface CutCorners {
  /** Length cut off each side of the shape at a corner. */
  cut: number;
  /** Height of the whole shape, which can be more than the height of the area that the label is laid out in. */
  height: number;
  /**
   * Whether the badge stays at the top edge, beside the label. Set for a shape that has something drawn inside it,
   * where a badge further down would be in the way.
   */
  badgeAtTop?: boolean;
}

/**
 * The left and the right side of a shape in which they are slanted or curved. How much room a line of a label has
 * between them depends on how far down the shape the line is.
 */
export interface Sides {
  /**
   * Returns the distances, in pixels, from the outline to the left and to the right edge of the shape's box, `y` pixels
   * below the top of the shape. Above the shape, they are the distances at its top. Below it, those at its bottom.
   */
  insetAt(y: number): { left: number; right: number };
  /**
   * Whether the shape is widest in the middle and narrows towards its top and its bottom. In such a shape, a label that
   * is inside the outline when it is laid out as in a rectangle keeps that layout. Any other label is wrapped to keep
   * the usual distance from the outline, or a smaller one if some of the text would be left out otherwise. At the top
   * or at the bottom, it has the same lines as in the middle, and is as near to that edge as they fit.
   */
  narrows?: boolean;
}

/**
 * The areas a shape's badge and label are laid out in: the whole shape for a
 * core one; for a notation's own, its `arch-vis:contentBox` (below a band, on a
 * 3D box's front face) and `arch-vis:labelBox` (a folder's tab), the label
 * taking as many lines as that box is tall enough for.
 */
export function shapeLayout(shape: ShapeRef, width: number, height: number): ShapeLayout {
  const w = size(width, NOTATION_DEFAULTS.width);
  const h = size(height, NOTATION_DEFAULTS.height);
  const whole = clampBox({ x: 0, y: 0, width: w, height: h });
  if (!isCustom(shape)) {
    const sides = labelSides(shape, w, h);
    return {
      content: whole,
      label: whole,
      ...(sides ? { sides } : {}),
      ...(shape === 'Octagon' ? { cutCorners: { cut: octagonCut(w, h), height: h } } : {}),
    };
  }

  const drawn = drawCustomShape(shape, w, h);
  const content = drawn?.content ? clampBox(drawn.content) : whole;
  if (!drawn?.label) return { content, label: content };
  const label = clampBox(drawn.label);
  const lineHeight = round(NOTATION_DEFAULTS.fontSize * 1.2);
  const fits = Math.max(1, Math.min(NOTATION_DEFAULTS.maxLabelLines, Math.floor(label.height / lineHeight)));
  return { content, label, ...(fits < NOTATION_DEFAULTS.maxLabelLines ? { maxLabelLines: fits } : {}) };
}

/**
 * Returns the sides that a label stays between in a parallelogram, a hexagon or an ellipse (Req 2.18). Returns
 * `undefined` for the other shapes. An octagon has {@link CutCorners} instead.
 *
 * A diamond and a circle are so narrow at the top and at the bottom that names of ordinary length would be cut short, so
 * a label is laid out there as in a rectangle.
 */
function labelSides(shape: ShapeRef, w: number, h: number): Sides | undefined {
  /** Turns a distance from the top of the shape into a number from 0, at the top, to 1, at the bottom. */
  const down = (y: number): number => Math.min(1, Math.max(0, y / h));
  const narrowing = (inset: (y: number) => number): Sides => ({
    insetAt: (y) => ({ left: inset(y), right: inset(y) }),
    narrows: true,
  });
  switch (shape) {
    case 'Parallelogram': {
      const skew = parallelogramSkew(w);
      return { insetAt: (y) => ({ left: skew * (1 - down(y)), right: skew * down(y) }) };
    }
    case 'Hexagon':
      return narrowing((y) => hexagonPoint(w) * Math.abs(1 - 2 * down(y)));
    case 'Ellipse':
      return narrowing((y) => (w / 2) * (1 - Math.sqrt(1 - (1 - 2 * down(y)) ** 2)));
    default:
      return undefined;
  }
}

function clampBox(box: Box): Box {
  return {
    x: round(box.x),
    y: round(box.y),
    width: round(Math.max(1, box.width)),
    height: round(Math.max(1, box.height)),
  };
}

// ── A notation's own shapes: path templates ──────────────────────────────

/** A template that cannot be evaluated: a syntax error, an unknown name, a non-finite value. */
export class ShapeTemplateError extends Error {}

/**
 * A template expression's value: numbers, the names in `names` (`w`, `h` and the
 * shape's variables), `+ - * /`, parentheses, and `min()` / `max()`. Parsed
 * here, never evaluated as code.
 */
export function evaluateExpression(source: string, names: Readonly<Record<string, number>>): number {
  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|\S/g) ?? [];
  let at = 0;
  const fail = (why: string): never => {
    throw new ShapeTemplateError(`${why} in "${source}"`);
  };
  const take = (expected: string) => {
    if (tokens[at] !== expected) fail(`expected "${expected}"`);
    at += 1;
  };
  const sum = (): number => {
    let value = product();
    while (tokens[at] === '+' || tokens[at] === '-') {
      const op = tokens[at++];
      const right = product();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  };
  const product = (): number => {
    let value = unary();
    while (tokens[at] === '*' || tokens[at] === '/') {
      const op = tokens[at++];
      const right = unary();
      value = op === '*' ? value * right : value / right;
    }
    return value;
  };
  const unary = (): number => {
    const token = tokens[at++];
    if (token === undefined) return fail('unexpected end');
    if (token === '-') return -unary();
    if (token === '+') return unary();
    if (token === '(') {
      const value = sum();
      take(')');
      return value;
    }
    if (/^[\d.]/.test(token)) return Number(token);
    if (/^[A-Za-z_]/.test(token)) {
      if (tokens[at] === '(') {
        at += 1;
        const args = [sum()];
        while (tokens[at] === ',') {
          at += 1;
          args.push(sum());
        }
        take(')');
        if (token === 'min') return Math.min(...args);
        if (token === 'max') return Math.max(...args);
        return fail(`unknown function "${token}"`);
      }
      if (Object.prototype.hasOwnProperty.call(names, token)) return names[token]!;
      return fail(`unknown name "${token}"`);
    }
    return fail(`unexpected "${token}"`);
  };
  const value = sum();
  if (at < tokens.length) fail(`unexpected "${tokens[at]}"`);
  if (!Number.isFinite(value)) fail('not a finite number');
  return value;
}

/**
 * A template with each `{expression}` replaced by its value (two decimals), in
 * the compact form the core shapes' paths use (`M0,12L12,0A9,9 0 0 1 …`).
 */
export function fillTemplate(template: string, names: Readonly<Record<string, number>>): string {
  return template
    .replace(/\{([^{}]*)\}/g, (_all, expression: string) => String(round(evaluateExpression(expression, names))))
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*([A-Za-z])\s*/g, '$1');
}

/** `w`, `h` and a shape's `arch-vis:shapeVariables`, each assignment able to use the ones before it. */
function shapeNames(shape: CustomShape, w: number, h: number): Record<string, number> {
  const names: Record<string, number> = { w, h };
  for (const assignment of (shape.variables ?? '').split(';')) {
    if (assignment.trim() === '') continue;
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(assignment);
    if (!match || match[1] === 'w' || match[1] === 'h') throw new ShapeTemplateError(`bad assignment "${assignment.trim()}"`);
    names[match[1]!] = evaluateExpression(match[2]!, names);
  }
  return names;
}

/** An `x y width height` box template. */
function fillBox(template: string, names: Readonly<Record<string, number>>): Box {
  const values = template
    .replace(/\{([^{}]*)\}/g, (_all, expression: string) => String(evaluateExpression(expression, names)))
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (values.length !== 4 || values.some((v) => !Number.isFinite(v))) throw new ShapeTemplateError(`bad box "${template}"`);
  const [x, y, width, height] = values as [number, number, number, number];
  return { x, y, width, height };
}

/** A notation's own shape at a size: its outline, inner lines and boxes. */
export interface DrawnCustomShape {
  outline: string;
  details?: string;
  content?: Box;
  label?: Box;
}

/** Template errors already reported, so a broken shape warns once rather than on every redraw. */
const reportedTemplates = new Set<string>();

/**
 * A notation's own shape evaluated at `w` × `h`, or `undefined` when its
 * templates cannot be — then it is drawn as its fallback.
 */
export function drawCustomShape(shape: CustomShape, w: number, h: number): DrawnCustomShape | undefined {
  try {
    const names = shapeNames(shape, w, h);
    return {
      outline: fillTemplate(shape.outline, names),
      ...(shape.details ? { details: fillTemplate(shape.details, names) } : {}),
      ...(shape.contentBox ? { content: fillBox(shape.contentBox, names) } : {}),
      ...(shape.labelBox ? { label: fillBox(shape.labelBox, names) } : {}),
    };
  } catch (error) {
    if (!(error instanceof ShapeTemplateError)) throw error;
    if (!reportedTemplates.has(shape.iri)) {
      reportedTemplates.add(shape.iri);
      console.warn(`[la-gram] ${shape.iri}: drawn as its fallback — ${error.message}`);
    }
    return undefined;
  }
}

/** How many numbers each path command takes, and which of them are x / y coordinates. */
const PATH_ARGS: Record<string, { count: number; xs: number[]; ys: number[] }> = {
  M: { count: 2, xs: [0], ys: [1] },
  L: { count: 2, xs: [0], ys: [1] },
  T: { count: 2, xs: [0], ys: [1] },
  H: { count: 1, xs: [0], ys: [] },
  V: { count: 1, xs: [], ys: [0] },
  C: { count: 6, xs: [0, 2, 4], ys: [1, 3, 5] },
  S: { count: 4, xs: [0, 2], ys: [1, 3] },
  Q: { count: 4, xs: [0, 2], ys: [1, 3] },
  A: { count: 7, xs: [5], ys: [6] },
  Z: { count: 0, xs: [], ys: [] },
};

/**
 * A path in absolute commands moved by (`dx`, `dy`), in the compact form
 * {@link fillTemplate} writes. Arc radii and flags are not coordinates and
 * stay as they are.
 */
export function translatePath(d: string, dx: number, dy: number): string {
  const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  let out = '';
  let at = 0;
  while (at < tokens.length) {
    const command = tokens[at++]!;
    const args = PATH_ARGS[command];
    if (!args) throw new ShapeTemplateError(`path command "${command}" is not absolute`);
    do {
      const values = tokens.slice(at, at + args.count).map(Number);
      at += args.count;
      for (const i of args.xs) values[i] = round(values[i]! + dx);
      for (const i of args.ys) values[i] = round(values[i]! + dy);
      out += command + formatArgs(command, values);
    } while (args.count > 0 && at < tokens.length && !/^[A-Za-z]$/.test(tokens[at]!));
  }
  return out;
}

/** A command's numbers as {@link fillTemplate} writes them: coordinate pairs joined by commas. */
function formatArgs(command: string, v: number[]): string {
  switch (command) {
    case 'H':
    case 'V':
      return `${v[0]}`;
    case 'A':
      return `${v[0]},${v[1]} ${v[2]} ${v[3]} ${v[4]} ${v[5]},${v[6]}`;
    case 'Z':
      return '';
    default: {
      const pairs: string[] = [];
      for (let i = 0; i < v.length; i += 2) pairs.push(`${v[i]},${v[i + 1]}`);
      return pairs.join(' ');
    }
  }
}

// ---------------------------------------------------------------------------
// Icon placement
// ---------------------------------------------------------------------------

/** Top-left corner and edge length of a badge inside a shape. */
export interface BadgeBox {
  x: number;
  y: number;
  size: number;
}

/** Every {@link IconPlacement} this module positions. */
export const ICON_PLACEMENTS: readonly IconPlacement[] = [
  'TopRight',
  'TopLeft',
  'TopCenter',
  'Center',
  'BottomCenter',
];

/**
 * Returns the distances of a corner badge from the side and from the top of its shape.
 *
 * At a cut corner, a badge at the usual distance would lie across the slope. So it is moved in along the diagonal
 * until it is clear, or along the top edge only for {@link CutCorners.badgeAtTop}. The distances are whole pixels,
 * so that a glyph is drawn alike in every element.
 */
function badgeInset(corners: CutCorners | undefined): { side: number; top: number } {
  const pad = NOTATION_DEFAULTS.badgePadding;
  // The badge's outer corner is clear of a slope of 45 degrees when its two distances add up to this.
  const clear = corners ? corners.cut + NOTATION_DEFAULTS.badgeSlopeGap * Math.SQRT2 : 0;
  if (clear <= 2 * pad) return { side: pad, top: pad };
  if (corners?.badgeAtTop) return { side: Math.ceil(clear - pad), top: pad };
  const inset = Math.ceil(clear / 2);
  return { side: inset, top: inset };
}

/**
 * Where the badge sits for a given placement.
 *
 * An absent placement is `TopRight` — the same fallback `notation.ts` applies
 * when `arch-vis:iconSymbol` is present without `arch-vis:iconPlacement`.
 * In a corner that is cut off (`corners`), the badge is moved in, clear of the slope.
 */
export function badgeBox(
  placement: IconPlacement | undefined,
  width: number,
  height: number,
  badgeSize: number = NOTATION_DEFAULTS.badgeSize,
  corners?: CutCorners,
): BadgeBox {
  const w = size(width, NOTATION_DEFAULTS.width);
  const h = size(height, NOTATION_DEFAULTS.height);
  const b = Math.min(badgeSize, w, h);
  const pad = NOTATION_DEFAULTS.badgePadding;
  const centreX = round((w - b) / 2);
  const inset = badgeInset(corners);

  switch (placement ?? 'TopRight') {
    case 'TopLeft':
      return { x: inset.side, y: inset.top, size: b };
    case 'TopCenter':
      return { x: centreX, y: pad, size: b };
    case 'Center':
      return { x: centreX, y: round((h - b) / 2), size: b };
    case 'BottomCenter':
      return { x: centreX, y: round(h - b - pad), size: b };
    case 'TopRight':
    default:
      return { x: round(w - b - inset.side), y: inset.top, size: b };
  }
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** A laid-out label: lines plus the baseline of the first one. */
export interface LabelLayout {
  lines: string[];
  /** Horizontal anchor: the shape's centre line — or, aligned, where the lines start or end. */
  x: number;
  /** How the lines hang from {@link x}: `middle` unless the label is aligned left (`start`) or right (`end`). */
  anchor?: 'start' | 'middle' | 'end';
  /** Baseline y of the first line. */
  y: number;
  lineHeight: number;
  /** Some of the text was left out — more lines than the area holds — and the last line ends in "…". */
  truncated: boolean;
}

/** A text's lines, wrapped to a width, and whether some was left out to keep to the most lines. */
export interface WrappedText {
  lines: string[];
  /** Some of the text was left out: the last line ends in "…". */
  truncated: boolean;
}

/** What ends a line after which text was left out. */
export const ELLIPSIS = '…';

/**
 * Split a label into lines that plausibly fit `availableWidth`, on at most `maxLines`.
 *
 * Uses a fixed 0.55em-per-character estimate rather than measuring, so the
 * result is deterministic. Words longer than a line are hard-broken. Given a
 * `font` of its own — a placement's own font name or style, a CSS `font` — the
 * lines are measured in it where the browser can measure (jsdom cannot, and
 * keeps the estimate): an estimate made for la-gram's font would wrap a wide
 * or bold one too late and a narrow one too early. Text past the last line is
 * left out, and the last line ends in "…" (the line made shorter where the "…"
 * would not fit), so a name cut short is seen to be.
 */
export function wrapLabel(
  label: string,
  availableWidth: number,
  fontSize: number = NOTATION_DEFAULTS.fontSize,
  maxLines: number = NOTATION_DEFAULTS.maxLabelLines,
  font?: string,
): string[] {
  return wrapLines(label, availableWidth, fontSize, maxLines, font).lines;
}

/** {@link wrapLabel}'s lines, and whether some of the text was left out. */
export function wrapLines(
  label: string,
  availableWidth: number,
  fontSize: number = NOTATION_DEFAULTS.fontSize,
  maxLines: number = NOTATION_DEFAULTS.maxLabelLines,
  font?: string,
): WrappedText {
  const all = allLines(label, availableWidth, fontSize, font);
  if (all.length <= maxLines) return { lines: all, truncated: false };
  const lines = all.slice(0, Math.max(0, maxLines));
  if (lines.length > 0) lines[lines.length - 1] = withEllipsis(lines[lines.length - 1]!, availableWidth, fontSize, font);
  return { lines, truncated: true };
}

/** Every line of a label wrapped to a width — no limit on how many. */
function allLines(label: string, width: number, fontSize: number, font: string | undefined): string[] {
  // A label of several lines — what a label expression says — each wrapped on its own.
  if (label.includes('\n')) return label.split('\n').flatMap((paragraph) => allLines(paragraph, width, fontSize, font));
  const text = label.trim();
  if (text === '') return [];
  const measure = measureIn(font);
  return measure ? wrapMeasured(text, width, measure) : wrapEstimated(text, width, fontSize);
}

/** How wide a line is in `font`, measured — none where nothing measures, or the font is la-gram's (the estimate). */
function measureIn(font: string | undefined): ((line: string) => number) | undefined {
  if (!font) return undefined;
  if (textMeasure === undefined) textMeasure = canvasTextMeasure();
  const measure = textMeasure;
  return measure ? (line) => measure(line, font) : undefined;
}

/** How many characters a line holds by the estimate (0.55em a character). */
function characterBudget(width: number, fontSize: number): number {
  return Math.max(3, Math.floor(width / (fontSize * 0.55)));
}

/** {@link wrapLabel} by the estimate: greedy, a word longer than a line hard-broken. */
function wrapEstimated(text: string, width: number, fontSize: number): string[] {
  const budget = characterBudget(width, fontSize);
  if (text.length <= budget) return [text];

  const lines: string[] = [];
  let current = '';

  for (const word of text.split(/\s+/)) {
    let remaining = word;
    // Hard-break a word that cannot fit on a line of its own.
    while (remaining.length > budget) {
      if (current !== '') {
        lines.push(current);
        current = '';
      }
      lines.push(remaining.slice(0, budget));
      remaining = remaining.slice(budget);
    }
    const candidate = current === '' ? remaining : `${current} ${remaining}`;
    if (candidate.length <= budget) {
      current = candidate;
    } else {
      lines.push(current);
      current = remaining;
    }
  }

  if (current !== '') lines.push(current);
  return lines;
}

/** {@link wrapLabel} by measured widths: greedy, a word wider than a line broken where it no longer fits. */
function wrapMeasured(text: string, width: number, measure: (line: string) => number): string[] {
  const lines: string[] = [];
  let current = '';
  const fits = (line: string) => measure(line) <= width;
  for (const word of text.split(/\s+/)) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current !== '') {
      lines.push(current);
      current = '';
    }
    // A word wider than a line, broken where it stops fitting — at least a character a line.
    let remaining = word;
    while (!fits(remaining) && remaining.length > 1) {
      let cut = 1;
      while (cut < remaining.length && fits(remaining.slice(0, cut + 1))) cut += 1;
      lines.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut);
    }
    current = remaining;
  }
  if (current !== '') lines.push(current);
  return lines;
}

/** A line with "…" after it, made shorter — by whole characters — until the two fit the width. */
function withEllipsis(line: string, width: number, fontSize: number, font: string | undefined): string {
  const measure = measureIn(font);
  const fits = measure ? (text: string) => measure(text) <= width : (text: string) => text.length <= characterBudget(width, fontSize);
  const characters = Array.from(line);
  while (characters.length > 0 && !fits(`${characters.join('')}${ELLIPSIS}`)) characters.pop();
  return `${characters.join('').trimEnd()}${ELLIPSIS}`;
}

/** How wide a line of text is drawn, measured; `undefined` where nothing can measure it. */
type TextMeasure = (text: string, font: string) => number;
let textMeasure: TextMeasure | null | undefined;

/**
 * How wide a line of text is drawn at `fontSize` in the canvas's font: measured
 * with the browser's canvas text metrics where there are any, else the wrapping
 * estimate (0.55em a character) — jsdom has no canvas, and the tests lay out
 * as before. Used where a box is fitted to text a wrapping estimate already
 * chose: a relationship's name on its line.
 */
export function textWidth(text: string, fontSize: number = NOTATION_DEFAULTS.fontSize): number {
  if (textMeasure === undefined) textMeasure = canvasTextMeasure();
  return textMeasure ? textMeasure(text, `${fontSize}px ${NOTATION_DEFAULTS.fontFamily}`) : text.length * fontSize * 0.55;
}

function canvasTextMeasure(): TextMeasure | null {
  try {
    if (typeof document === 'undefined' || /jsdom/i.test(globalThis.navigator?.userAgent ?? '')) return null;
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return null;
    return (text, font) => {
      context.font = font;
      return context.measureText(text).width;
    };
  } catch {
    return null;
  }
}

/**
 * Whether a shape this size holds one line of its label — a few characters'
 * width and a line's height. A junction's circle does not, so its name goes
 * under it.
 */
export function labelFitsInside(
  width: number,
  height: number,
  fontSize: number = NOTATION_DEFAULTS.fontSize,
): boolean {
  return width >= fontSize * 3 && height >= round(fontSize * 1.2);
}

/**
 * How many lines of a name a shape's label area `height` tall holds: as many as
 * fit inside its padding — below a `Center` badge, above a `BottomCenter` one —
 * and never fewer than {@link NOTATION_DEFAULTS.maxLabelLines}, so a shape of
 * its default height draws its name as it always has and a taller one more of it.
 */
export function labelLinesHeld(
  height: number,
  fontSize: number = NOTATION_DEFAULTS.fontSize,
  badgePlacement?: IconPlacement,
): number {
  const lineHeight = round(fontSize * 1.2);
  const pad = NOTATION_DEFAULTS.badgePadding;
  const badge = NOTATION_DEFAULTS.badgeSize;
  const room =
    badgePlacement === 'Center'
      ? (height - badge) / 2 - pad
      : badgePlacement === 'BottomCenter'
        ? height - badge - 3 * pad
        : height - 2 * pad;
  return Math.max(NOTATION_DEFAULTS.maxLabelLines, Math.floor(room / lineHeight));
}

/**
 * Top and bottom of the letters of a line, in font sizes from the top of the line. The top is that of a capital letter,
 * the bottom that of a "g". The baseline is at 0.85.
 */
const LETTERS = { top: 0.1, bottom: 1.05 } as const;

/** The left and the right limit of a line of a label. */
interface Room {
  left: number;
  right: number;
}

/**
 * Returns the room between the cut corners of a shape for a line of its label, from `top` to `bottom`. The line keeps
 * the badge's padding from the sides, from the slopes and, where it is beside the badge, from the badge.
 */
function roomInCutCorners(corners: CutCorners, badge: BadgeBox | undefined, width: number, top: number, bottom: number): Room {
  const pad = NOTATION_DEFAULTS.badgePadding;
  const slope = Math.max(0, corners.cut - top, bottom - (corners.height - corners.cut));
  const room = { left: slope + pad, right: width - slope - pad };
  if (!badge || bottom <= badge.y || top >= badge.y + badge.size) return room;
  return badge.x < width / 2
    ? { ...room, left: Math.max(room.left, badge.x + badge.size + pad) }
    : { ...room, right: Math.min(room.right, badge.x - pad) };
}

/**
 * Vertical band the label occupies, given the badge that shares the shape.
 *
 * `ShapeWithBadge` centres the label, except where the badge would sit on top
 * of it: a `Center` badge pushes the label to the lower half, a `BottomCenter`
 * badge pushes it to the upper half. `ShapeOnly` always centres. Inside the
 * shape, the label has as many lines as the height holds ({@link labelLinesHeld});
 * under it — a junction's name, or an icon's (Req 2.14) — {@link NOTATION_DEFAULTS.maxLabelLines}.
 */
export function labelLayout(
  label: string,
  width: number,
  height: number,
  options: {
    /**
     * Where the badge sits — present exactly when a badge is drawn, so it
     * doubles as the "reserve room for a badge" flag.
     */
    badgePlacement?: IconPlacement;
    fontSize?: number;
    /**
     * Under the shape, outside it — for a shape too small to hold its name, and for an element drawn as its icon,
     * which takes the whole shape (Req 2.14) — as wide as the shape, or as a default box where that is narrower.
     */
    outside?: boolean;
    /** At most this many lines; as many as the height holds when absent ({@link labelLinesHeld}). */
    maxLines?: number;
    /** Across the shape (`arch-vis:textAlignment`): centred when absent. Under it, from its left edge or to its right. */
    align?: 'left' | 'center' | 'right';
    /** Down the shape (`arch-vis:textPosition`): in the middle when absent, unless a badge says otherwise. Inside it only. */
    position?: 'top' | 'middle' | 'bottom';
    /** The label's own font (a CSS `font`), when not la-gram's: the lines are measured in it ({@link wrapLabel}). */
    font?: string;
    /** The slanted or curved sides of the shape. The lines are wrapped to stay between them. Inside the shape only. */
    sides?: Sides;
    /**
     * The cut corners of the shape. The label keeps clear of them, and of a badge that was moved in from one. It is
     * moved aside for that, and wrapped to shorter lines only if it still does not fit. Inside the shape only.
     */
    cutCorners?: CutCorners;
  } = {},
): LabelLayout {
  const w = size(width, NOTATION_DEFAULTS.width);
  const h = size(height, NOTATION_DEFAULTS.height);
  const fontSize = options.fontSize ?? NOTATION_DEFAULTS.fontSize;
  const lineHeight = round(fontSize * 1.2);
  const pad = NOTATION_DEFAULTS.badgePadding;

  // Aligned left or right, the lines run from the side clear of the badge's corner to the badge.
  const aligned = !options.outside && (options.align === 'left' || options.align === 'right');
  const badgeLeft = options.badgePlacement === 'TopLeft';
  const badgeRight = options.badgePlacement === 'TopRight';
  const band = {
    left: badgeLeft ? 2 * pad + NOTATION_DEFAULTS.badgeSize : pad,
    right: badgeRight ? w - 2 * pad - NOTATION_DEFAULTS.badgeSize : w - pad,
  };
  // With a badge in a corner, give up its width so the two do not overlap.
  const available = aligned
    ? Math.max(band.right - band.left, w * 0.5)
    : options.outside
    ? Math.max(w, NOTATION_DEFAULTS.width)
    : options.badgePlacement
      ? Math.max(w - NOTATION_DEFAULTS.badgeSize - 2 * pad, w * 0.5)
      : Math.max(w - 2 * pad, w * 0.5);
  const maxLines = options.maxLines ?? (options.outside ? NOTATION_DEFAULTS.maxLabelLines : labelLinesHeld(h, fontSize, options.badgePlacement));
  /** Returns the vertical centre of a block of lines inside the shape. */
  const centreOf = (block: number): number => {
    if (options.badgePlacement === 'Center') return h - pad - block / 2;
    if (options.badgePlacement === 'BottomCenter' || options.position === 'top') return pad + block / 2;
    return options.position === 'bottom' ? h - pad - block / 2 : h / 2;
  };

  let { lines, truncated } = wrapLines(label, available, fontSize, maxLines, options.font);
  // Beside a slanted or a curved side, a few pixels decide, so la-gram's own font is measured there as well. The estimate
  // would break words that fit.
  const measuredFont = options.font ?? `${fontSize}px ${NOTATION_DEFAULTS.fontFamily}`;
  const measure = measureIn(measuredFont) ?? ((line: string) => line.length * fontSize * 0.55);

  /** Top of the lines, if it is not where the position or the badge puts it. */
  let movedTop: number | undefined;
  if (options.sides && !options.outside) {
    const { sides } = options;
    const usual = { ...band };
    /** Returns the top of a block of `count` lines where the position or the badge puts it. */
    const topOf = (count: number): number => centreOf(count * lineHeight) - (count * lineHeight) / 2;
    /** Returns the top of a block of `count` lines in the middle, or where a badge puts it that is there or below. */
    const middleOf = (count: number): number =>
      options.badgePlacement === 'Center' || options.badgePlacement === 'BottomCenter' ? topOf(count) : (h - count * lineHeight) / 2;
    /** Returns the room between the sides for text from `top` to `bottom`. */
    const roomBetween = (top: number, bottom: number): Room => {
      // The outline bulges outwards, so it is nearest to the text at the top or at the bottom of the text.
      const [upper, lower] = [sides.insetAt(top), sides.insetAt(bottom)];
      return { left: Math.max(upper.left, lower.left), right: w - Math.max(upper.right, lower.right) };
    };
    /** Returns the room for `count` lines from `top`, at the usual distance from the outline. */
    const usualRoom = (top: number, count: number): Room => {
      const { left, right } = roomBetween(top, top + count * lineHeight);
      return { left: left + pad, right: right - pad };
    };
    /** Returns the room for the letters of `count` lines from `top`, right up to the outline. */
    const fullRoom = (top: number, count: number): Room =>
      roomBetween(top + LETTERS.top * fontSize, top + (count - 1) * lineHeight + LETTERS.bottom * fontSize);
    /** Returns the part of a room that the label can use. Text at the left or at the right keeps clear of the badge. */
    const usable = (room: Room): Room =>
      aligned ? { left: Math.max(room.left, usual.left), right: Math.min(room.right, usual.right) } : room;
    /** Returns the width of the longest line that a room holds. */
    const widthIn = (room: Room): number =>
      aligned ? room.right - room.left : 2 * Math.min(w / 2 - room.left, room.right - w / 2);
    /** Returns whether every line is inside the outline if the label is laid out as in a rectangle, from `top` on. */
    const isInside = (top: number): boolean =>
      lines.every((line, i) => {
        const room = fullRoom(top + i * lineHeight, 1);
        const width = measure(line);
        const left = !aligned ? (w - width) / 2 : options.align === 'left' ? band.left : band.right - width;
        return left >= room.left && left + width <= room.right;
      });

    if (!sides.narrows || !isInside(topOf(lines.length))) {
      if (!sides.narrows || !isInside(middleOf(lines.length))) {
        // The more lines there are, the closer the first and the last come to the outline, and the less room each has.
        // So look for the smallest number of lines that holds the label in the room which that number leaves. If no
        // number does, take the one that shows the most of the label. In a shape that narrows, the lines are chosen for
        // the middle. At the top or at the bottom there is so little room that words would be broken.
        const startOf = sides.narrows ? middleOf : topOf;
        const shown = (text: WrappedText): number => text.lines.join('').replace(/\s/g, '').length;
        let best: { text: WrappedText; room: Room } | undefined;
        for (const roomFor of sides.narrows ? [usualRoom, fullRoom] : [usualRoom]) {
          for (let count = 1; count <= maxLines && best?.text.truncated !== false; count++) {
            const room = usable(roomFor(startOf(count), count));
            const text = wrapLines(label, Math.min(available, widthIn(room)), fontSize, count, measuredFont);
            if (!text.truncated || !best || shown(text) >= shown(best.text)) best = { text, room };
          }
        }
        if (best) {
          ({ lines, truncated } = best.text);
          if (aligned) Object.assign(band, best.room);
        }
      }
      if (sides.narrows) {
        // Go from the place at the top or at the bottom towards the middle, until the lines have the usual distance from
        // the outline. If they have it nowhere, the label is in the middle.
        const widest = Math.max(...lines.map(measure));
        const [start, middle] = [topOf(lines.length), middleOf(lines.length)];
        const distance = Math.abs(middle - start);
        movedTop = middle;
        for (let moved = 0; moved < distance; moved++) {
          const top = start + moved * Math.sign(middle - start);
          const room = usable(usualRoom(top, lines.length));
          if (widest <= widthIn(room)) {
            movedTop = top;
            if (aligned) Object.assign(band, room);
            break;
          }
        }
      }
    }
  }

  /** Horizontal centre of the lines of a centred label. */
  let centre = w / 2;
  if (options.cutCorners && !options.outside && lines.length > 0) {
    const corners = options.cutCorners;
    const badge = badgeLeft || badgeRight ? badgeBox(options.badgePlacement, w, h, undefined, corners) : undefined;
    const usual = { ...band };
    /** Returns the room of each line, for a label of `count` lines. */
    const roomsFor = (count: number): Room[] => {
      const top = Math.max(0, centreOf(count * lineHeight) - (count * lineHeight) / 2);
      return Array.from({ length: count }, (_, i) => {
        const room = roomInCutCorners(corners, badge, w, top + i * lineHeight, top + (i + 1) * lineHeight);
        return aligned ? { left: Math.max(room.left, usual.left), right: Math.min(room.right, usual.right) } : room;
      });
    };
    /** Places the lines inside their rooms. Returns `false` if they are too long for that. */
    const place = (): boolean => {
      const rooms = roomsFor(lines.length);
      const widths = lines.map(measure);
      if (aligned) {
        band.left = Math.max(...rooms.map((room) => room.left));
        band.right = Math.min(...rooms.map((room) => room.right));
        return Math.max(...widths) <= band.right - band.left;
      }
      const least = Math.max(...rooms.map((room, i) => room.left + widths[i]! / 2));
      const most = Math.min(...rooms.map((room, i) => room.right - widths[i]! / 2));
      centre = least <= most ? Math.min(Math.max(w / 2, least), most) : (least + most) / 2;
      return least <= most;
    };
    if (!place()) {
      // As for slanted sides: the smallest number of lines that holds the label in the room which that number leaves.
      for (let count = 1; count <= maxLines; count++) {
        const rooms = roomsFor(count);
        const room = Math.min(...rooms.map(({ right }) => right)) - Math.max(...rooms.map(({ left }) => left));
        ({ lines, truncated } = wrapLines(label, Math.min(available, Math.max(room, w * 0.5)), fontSize, maxLines, measuredFont));
        if (lines.length <= count) break;
      }
      place();
    }
  }
  const block = lines.length * lineHeight;

  if (options.outside) {
    // First baseline just under the shape's bottom edge; aligned, the lines start at its left edge or end at its right.
    const y = round(h + NOTATION_DEFAULTS.badgePadding + fontSize * 0.85);
    if (options.align === 'left') return { lines, x: 0, y, lineHeight, anchor: 'start', truncated };
    if (options.align === 'right') return { lines, x: round(w), y, lineHeight, anchor: 'end', truncated };
    return { lines, x: round(w / 2), y, lineHeight, truncated };
  }

  // Baseline of the first line: shift the block up by half its height, then
  // down by the ascent of one line.
  const y = round((movedTop ?? centreOf(block) - block / 2) + fontSize * 0.85);
  // Aligned, the lines start — or end — at the edge of the band they were wrapped to.
  if (aligned && options.align === 'left') return { lines, x: round(band.left), y, lineHeight, anchor: 'start', truncated };
  if (aligned && options.align === 'right') return { lines, x: round(band.right), y, lineHeight, anchor: 'end', truncated };
  return { lines, x: round(centre), y, lineHeight, truncated };
}

// ---------------------------------------------------------------------------
// Icon hrefs
// ---------------------------------------------------------------------------

/** Values that can be used directly as an `<image href>`. */
const DIRECT_HREF_PREFIXES = ['https://', 'http://', 'data:', '/', './', '../'];

/** The uploaded image an icon IRI stands for, as a `data:` URL (Req 1.17); set by `mountUi`. */
let uploadedIcon: ((iri: string) => string | null) | null = null;

/**
 * Draw icons from uploaded images first (Req 1.17, LU-DD-5): an icon IRI of an
 * uploaded notation resolves nowhere, and its image came with the upload. Every icon is drawn through
 * {@link iconHref} — canvas, palette, menus, tree — so this one hook reaches them all, and an export inlines the
 * `data:` URL as it stands.
 */
export function setUploadedIcons(resolve: ((iri: string) => string | null) | null): void {
  uploadedIcon = resolve;
}

/**
 * Turn an `arch-vis:iconSymbol` value into an `<image href>`, or `null` when it
 * cannot be drawn.
 *
 * `PaletteGenerator` hands renderers the *resolved* icon URL: an
 * asset-root-relative path such as `archimate4/icons/glyphs/actor.svg` when the
 * bundle ships the file, and otherwise the published `https://meta.linked.archi/`
 * URI unchanged. Both are usable; anything else (an empty string, a `urn:` or
 * other non-fetchable scheme) is not, and returning `null` is what makes the
 * renderer degrade to `ShapeOnly` instead of emitting a broken badge.
 *
 * @param resolveAssetUrl Maps an asset-root-relative path to a URL. Injected so
 *   this stays pure and testable.
 */
export function iconHref(
  iconSymbol: string | undefined,
  resolveAssetUrl: (assetPath: string) => string,
): string | null {
  const value = iconSymbol?.trim();
  if (!value) return null;

  const uploaded = uploadedIcon?.(value);
  if (uploaded) return uploaded;

  if (DIRECT_HREF_PREFIXES.some((prefix) => value.startsWith(prefix))) return value;

  // Any other explicit scheme cannot be loaded as an image.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return null;

  return resolveAssetUrl(value);
}

// ---------------------------------------------------------------------------
// Relationship lines
// ---------------------------------------------------------------------------

/**
 * `stroke-dasharray` for a line style, or `null` for a solid line.
 *
 * An absent `lineStyle` is solid — the ArchiMate default.
 */
export function strokeDashArray(lineStyle: LineStyle | undefined): string | null {
  switch (lineStyle) {
    case 'DashedLine':
      return '8 4';
    case 'DottedLine':
      return '2 3';
    case 'SolidLine':
    default:
      return null;
  }
}

/** Which end of a connection a decoration sits on. */
export type DecorationEnd = 'source' | 'target';

/** Every {@link Decoration} this module draws — the full vocabulary. */
export const DECORATIONS: readonly Decoration[] = [
  'NoDecoration',
  'OpenArrowhead',
  'ClosedArrowhead',
  'HollowArrowhead',
  'HollowDiamond',
  'FilledDiamond',
  'HalfArrowhead',
  'CircleDot',
];

/** A `<marker>` and the id it is referenced by. */
export interface MarkerDefinition {
  id: string;
  element: SVGElement;
}

/** Geometry of one decoration inside its marker viewport. */
interface DecorationShape {
  tag: string;
  attrs: SvgAttrs;
  width: number;
  height: number;
  refX: number;
  refY: number;
  /** Whether the glyph is filled with the line colour or left hollow. */
  fill: 'line' | 'hollow' | 'none';
}

/**
 * Marker geometry per decoration.
 *
 * Hollow versus filled is semantic in ArchiMate — realization and
 * specialization use a *hollow* arrowhead, triggering a *filled* one; and
 * composition's diamond is filled where aggregation's is hollow. Hollow glyphs
 * therefore get an opaque white fill (not `none`) so the line underneath does
 * not show through them.
 */
function decorationShape(decoration: Decoration): DecorationShape | null {
  switch (decoration) {
    case 'OpenArrowhead':
      // Two barbs only, no closing edge: the line shows through.
      return {
        tag: 'path',
        attrs: { d: 'M 1 1 L 10 6 L 1 11' },
        width: 12,
        height: 12,
        refX: 10,
        refY: 6,
        fill: 'none',
      };

    case 'ClosedArrowhead':
      return {
        tag: 'path',
        attrs: { d: 'M 1 1 L 11 6 L 1 11 z' },
        width: 12,
        height: 12,
        refX: 11,
        refY: 6,
        fill: 'line',
      };

    case 'HollowArrowhead':
      return {
        tag: 'path',
        attrs: { d: 'M 1 1 L 13 7 L 1 13 z' },
        width: 14,
        height: 14,
        refX: 13,
        refY: 7,
        fill: 'hollow',
      };

    case 'HollowDiamond':
      return {
        tag: 'path',
        attrs: { d: 'M 1 7 L 8 1 L 15 7 L 8 13 z' },
        width: 16,
        height: 14,
        refX: 15,
        refY: 7,
        fill: 'hollow',
      };

    case 'FilledDiamond':
      return {
        tag: 'path',
        attrs: { d: 'M 1 7 L 8 1 L 15 7 L 8 13 z' },
        width: 16,
        height: 14,
        refX: 15,
        refY: 7,
        fill: 'line',
      };

    case 'HalfArrowhead':
      // One barb, on the upper side only.
      return {
        tag: 'path',
        attrs: { d: 'M 1 1 L 11 6 L 3 6' },
        width: 12,
        height: 12,
        refX: 11,
        refY: 6,
        fill: 'none',
      };

    case 'CircleDot':
      // A filled dot whose edge meets the end of the line — ArchiMate's
      // assignment, at the source end; as the published symbol draws it.
      return {
        tag: 'circle',
        attrs: { cx: 8.5, cy: 6, r: 3.5 },
        width: 12,
        height: 12,
        refX: 12,
        refY: 6,
        fill: 'line',
      };

    case 'NoDecoration':
    default:
      return null;
  }
}

// ── Decorations from their published symbols ────────────────────────────

/**
 * A decoration's published marker symbol (`arch-vis:decorSymbol`): its viewBox,
 * the size it is drawn at, and its drawing.
 */
export interface DecorationSymbol {
  viewBox: { x: number; y: number; width: number; height: number };
  /** Drawn size in user units: the file's `width`/`height`, else the viewBox's. */
  width: number;
  height: number;
  /** The drawing: plain shape elements only — see {@link parseDecorationSymbol}. */
  content: Element[];
}

/** Shape elements a symbol may draw with; anything else is dropped. */
const SYMBOL_ELEMENTS = new Set(['g', 'path', 'polygon', 'polyline', 'circle', 'ellipse', 'rect', 'line']);

/** Geometry and paint attributes a symbol may use; anything else is dropped. */
const SYMBOL_ATTRIBUTES = new Set([
  'd', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'transform',
  'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap',
  'stroke-dasharray', 'stroke-opacity', 'opacity',
]);

/**
 * Read a published decoration symbol (SVG text) into a {@link DecorationSymbol},
 * or `null` when it is not a usable SVG.
 *
 * The symbol is drawn inside the canvas, so it is rebuilt rather than inserted:
 * only plain shape elements and their geometry and paint attributes survive —
 * no scripts, event handlers, styles, links or references to other content.
 */
export function parseDecorationSymbol(svgText: string): DecorationSymbol | null {
  if (typeof DOMParser === 'undefined') return null;
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = parsed.documentElement;
  if (!root || root.localName !== 'svg' || parsed.getElementsByTagName('parsererror').length > 0) return null;

  const numbers = (value: string | null) => (value ?? '').trim().split(/[\s,]+/).map(Number);
  const size = (value: string | null) => {
    const n = Number.parseFloat(value ?? '');
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const [vx, vy, vw, vh] = numbers(root.getAttribute('viewBox'));
  const width = size(root.getAttribute('width'));
  const height = size(root.getAttribute('height'));
  const viewBox =
    [vx, vy, vw, vh].every((n) => Number.isFinite(n)) && vw! > 0 && vh! > 0
      ? { x: vx!, y: vy!, width: vw!, height: vh! }
      : width && height
        ? { x: 0, y: 0, width, height }
        : undefined;
  if (!viewBox) return null;

  const rebuild = (source: Element): Element | null => {
    if (!SYMBOL_ELEMENTS.has(source.localName)) return null;
    const copy = document.createElementNS(SVG_NS, source.localName);
    for (const attribute of Array.from(source.attributes)) {
      if (!SYMBOL_ATTRIBUTES.has(attribute.name)) continue;
      if (/url\(|javascript:/i.test(attribute.value)) continue;
      copy.setAttribute(attribute.name, attribute.value);
    }
    for (const child of Array.from(source.children)) {
      const kept = rebuild(child);
      if (kept) copy.appendChild(kept);
    }
    return copy;
  };
  const content = Array.from(root.children).map(rebuild).filter((e): e is Element => e !== null);
  if (content.length === 0) return null;
  return { viewBox, width: width ?? viewBox.width, height: height ?? viewBox.height, content };
}

/**
 * The `<marker>` drawing a decoration from its published symbol, placed as the
 * vocabulary describes `arch-vis:decorSymbol`: the symbol points in +x, the
 * connector meets it at the middle of its viewBox's right edge, and it is
 * mirrored at a source end; `currentColor` takes the line's colour.
 */
export function symbolMarkerDefinition(
  symbol: DecorationSymbol,
  decoration: Decoration,
  end: DecorationEnd,
  lineColor: string,
  idSuffix = '',
): MarkerDefinition {
  const id = markerId(decoration, end, lineColor, idSuffix);
  const { viewBox } = symbol;
  const marker = svgEl('marker', {
    id,
    viewBox: `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`,
    markerWidth: symbol.width,
    markerHeight: symbol.height,
    refX: viewBox.x + viewBox.width,
    refY: viewBox.y + viewBox.height / 2,
    markerUnits: 'userSpaceOnUse',
    orient: end === 'source' ? 'auto-start-reverse' : 'auto',
  });
  marker.setAttribute('class', `la-marker la-marker-${decoration}`);
  marker.setAttribute('color', lineColor);
  markMarker(marker, decoration, end, lineColor, 'published');
  for (const element of symbol.content) marker.appendChild(element.cloneNode(true));
  return { id, element: marker };
}

/** What a marker draws, so it can be found and replaced once a symbol arrives. */
function markMarker(marker: SVGElement, decoration: Decoration, end: DecorationEnd, lineColor: string, source: 'built-in' | 'published'): void {
  marker.setAttribute('data-decoration', decoration);
  marker.setAttribute('data-end', end);
  marker.setAttribute('data-color', lineColor);
  marker.setAttribute('data-source', source);
}

/** Reduce a colour to something safe to embed in an element id. */
function colorSlug(color: string): string {
  return color.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'default';
}

/**
 * Stable id for the marker drawing `decoration` at `end` in `lineColor`.
 * A canvas passes a `suffix` of its own, so that no other canvas in the page has the same id.
 */
export function markerId(decoration: Decoration, end: DecorationEnd, lineColor: string, suffix = ''): string {
  return `la-marker-${decoration}-${end}-${colorSlug(lineColor)}${suffix}`;
}

/** How much smaller a decoration is drawn on a relationship icon than on the canvas. */
const ICON_MARKER_SCALE = 0.75;

/** Text for an XML attribute value. */
function xmlAttr(value: string | number): string {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * A relationship type's icon drawn from its notation — for a type whose
 * notation publishes none (ArchiMate's relationships have none, Basic's have):
 * a short line, source at the lower left, in its line style and colour, with
 * its end decorations, as the canvas draws it. A type without a notation gets a
 * plain line. A `data:` URI of a standalone SVG, for an `<img>`.
 */
export function relationshipIconDataUri(style: RelationshipVisualStyle | undefined): string {
  const color = style?.lineColor ?? NOTATION_DEFAULTS.lineColor;
  const markers: string[] = [];
  const ends: string[] = [];
  for (const [end, decoration] of [['source', style?.sourceDecor], ['target', style?.targetDecor]] as const) {
    const shape = decoration ? decorationShape(decoration) : null;
    if (!shape) continue;
    const fill = shape.fill === 'line' ? color : shape.fill === 'hollow' ? '#FFFFFF' : 'none';
    const attrs = Object.entries(shape.attrs).map(([name, value]) => ` ${name}="${xmlAttr(value)}"`).join('');
    markers.push(
      `<marker id="${end}" viewBox="0 0 ${shape.width} ${shape.height}"` +
        ` markerWidth="${shape.width * ICON_MARKER_SCALE}" markerHeight="${shape.height * ICON_MARKER_SCALE}"` +
        ` refX="${shape.refX}" refY="${shape.refY}" markerUnits="userSpaceOnUse"` +
        ` orient="${end === 'source' ? 'auto-start-reverse' : 'auto'}">` +
        `<${shape.tag}${attrs} stroke="${xmlAttr(color)}" stroke-width="2" fill="${xmlAttr(fill)}"/></marker>`,
    );
    ends.push(` marker-${end === 'source' ? 'start' : 'end'}="url(#${end})"`);
  }
  // The canvas's dashes, shortened to the icon's length.
  const dash = strokeDashArray(style?.lineStyle)
    ?.split(' ')
    .map((n) => Number(n) * 0.6)
    .join(' ');
  const svg =
    `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24" width="24" height="24">` +
    (markers.length > 0 ? `<defs>${markers.join('')}</defs>` : '') +
    `<line x1="3" y1="21" x2="21" y2="3" stroke="${xmlAttr(color)}" stroke-width="2"` +
    (dash ? ` stroke-dasharray="${dash}"` : '') +
    `${ends.join('')}/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * An element type's icon drawn from its notation — for a type whose notation
 * publishes no image, or one that does not load: its figure, in its fill and
 * line colours, as the canvas draws a shape of that type (a notation's own shape
 * from its templates, inner lines included). A type without a notation gets the
 * canvas's default figure. A `data:` URI of a standalone SVG, for an `<img>`.
 */
export function elementIconDataUri(style: VisualStyle | undefined): string {
  const width = 22;
  const height = 15;
  const fill = style?.fillColor ?? NOTATION_DEFAULTS.fillColor;
  const line = style?.lineColor ?? NOTATION_DEFAULTS.lineColor;
  const geometry = shapeGeometry(style?.customShape ?? style?.shapeType, width, height);
  const attrs = Object.entries(geometry.attrs).map(([name, value]) => ` ${name}="${xmlAttr(value)}"`).join('');
  const svg =
    `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24" width="24" height="24">` +
    `<g transform="translate(1 ${(24 - height) / 2})" stroke="${xmlAttr(line)}" stroke-width="1.2">` +
    `<${geometry.tag}${attrs} fill="${xmlAttr(fill)}"/>` +
    (geometry.details ? `<path d="${xmlAttr(geometry.details)}" fill="none"/>` : '') +
    `</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * The palette with an icon for every element type: the one its notation
 * publishes, else — none, or one `broken` says does not load — its figure
 * ({@link elementIconDataUri}). The canvas draws a shape from its style, never
 * from this icon, so only the palette and the menus see the drawn one.
 */
export function withElementIcons(palette: PaletteDefinition, broken: (iconUrl: string) => boolean = () => false): PaletteDefinition {
  const usable = (iconUrl: string | undefined): iconUrl is string => Boolean(iconUrl) && !broken(iconUrl!);
  if (palette.elementGroups.every((g) => g.elements.every((e) => usable(e.iconUrl)))) return palette;
  return {
    ...palette,
    elementGroups: palette.elementGroups.map((g) => ({
      ...g,
      elements: g.elements.map((e) => (usable(e.iconUrl) ? e : { ...e, iconUrl: elementIconDataUri(e.style) })),
    })),
  };
}

/**
 * The palette with an icon for every relationship type: the one its notation
 * publishes, else — none, or one `broken` says does not load — one drawn from it.
 */
export function withRelationshipIcons(palette: PaletteDefinition, broken: (iconUrl: string) => boolean = () => false): PaletteDefinition {
  const usable = (iconUrl: string | undefined): iconUrl is string => Boolean(iconUrl) && !broken(iconUrl!);
  if (palette.relationshipTypes.every((r) => usable(r.iconUrl))) return palette;
  return {
    ...palette,
    relationshipTypes: palette.relationshipTypes.map((r) =>
      usable(r.iconUrl) ? r : { ...r, iconUrl: relationshipIconDataUri(r.relationshipStyle) },
    ),
  };
}

/**
 * Build the `<marker>` for a decoration, or `null` for `NoDecoration`.
 *
 * Source markers use `orient="auto-start-reverse"` so the same geometry points
 * the right way at both ends; that is an SVG 2 feature, supported by every
 * browser engine this app targets (Chromium via Electron, plus current
 * Firefox/Safari).
 */
export function markerDefinition(
  decoration: Decoration,
  end: DecorationEnd,
  lineColor: string,
  idSuffix = '',
): MarkerDefinition | null {
  const shape = decorationShape(decoration);
  if (!shape) return null;

  const id = markerId(decoration, end, lineColor, idSuffix);
  const marker = svgEl('marker', {
    id,
    markerWidth: shape.width,
    markerHeight: shape.height,
    refX: shape.refX,
    refY: shape.refY,
    markerUnits: 'userSpaceOnUse',
    orient: end === 'source' ? 'auto-start-reverse' : 'auto',
  });
  marker.setAttribute('class', `la-marker la-marker-${decoration}`);
  markMarker(marker, decoration, end, lineColor, 'built-in');

  const glyph = svgEl(shape.tag, shape.attrs);
  glyph.setAttribute('stroke', lineColor);
  glyph.setAttribute('stroke-width', String(NOTATION_DEFAULTS.strokeWidth));
  glyph.setAttribute('fill', shape.fill === 'line' ? lineColor : shape.fill === 'hollow' ? '#FFFFFF' : 'none');
  marker.appendChild(glyph);

  return { id, element: marker };
}
