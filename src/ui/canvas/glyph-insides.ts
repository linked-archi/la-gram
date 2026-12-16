/**
 * A glyph's insides, for an element drawn as its icon (`IconCentric`): the parts of the notation's glyph that it
 * leaves unfilled, filled in the colour the element's box would take, and drawn under the glyph (Req 2.14).
 *
 * The published pictures draw a figure's insides so: an actor's head, an application component's body and its two
 * tabs are shapes with no fill and no line of their own, under the dark outlines; a hand-drawn glyph's are outlines
 * with no fill (a value's ellipse, a data object's box). An unfilled part is an inside where it encloses something:
 * a closed outline does, and an open one that is a box open at one side — a role's body, which its end face closes,
 * a grouping's tab. A line, an arrow's curve or its chevron enclose nothing, and a part with a fill of its own (an
 * outline, an arrowhead) is drawn by the glyph itself.
 *
 * The glyph stays an `<image>`, drawn as it is published, and so does this: the insides are the glyph's own document
 * with every other part taken away, as a `data:` URI. Nothing of the file enters the page's document — no id, no
 * style, no script — its masks and clips work in it as in the glyph, and a placement's icon colour still recolours
 * the glyph's lines alone.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** What a glyph defines for its parts to use — a mask, a clip: kept as it is. */
const DEFINITIONS = new Set(['defs', 'mask', 'clipPath', 'pattern', 'marker', 'symbol', 'linearGradient', 'radialGradient', 'filter']);
/** What holds parts. */
const GROUPS = new Set(['g', 'a', 'switch']);
/** The parts that enclose something whatever their geometry: a path or a polyline does by its outlines ({@link encloses}). */
const CLOSED = new Set(['rect', 'circle', 'ellipse', 'polygon']);
/** Marks a part kept as an inside, until it is filled. */
const INSIDE = 'data-la-inside';

/** Where a gradient runs, as `objectBoundingBox` fractions: from the colour at its start to white at its end. */
export interface GradientVector {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Point {
  x: number;
  y: number;
}

/** One outline of a path or a polyline — a path has one for each move: its ends, its segments, how far it reaches. */
interface Outline {
  start: Point;
  end: Point;
  segments: number;
  /** Closed by the path itself (`Z`). */
  closed: boolean;
  min: Point;
  max: Point;
}

/** How many values each path command takes. */
const PATH_VALUES: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

const outlineFrom = (start: Point): Outline => ({ start, end: start, segments: 0, closed: false, min: { ...start }, max: { ...start } });

function extend(outline: Outline, to: Point): void {
  outline.segments += 1;
  outline.end = to;
  outline.min = { x: Math.min(outline.min.x, to.x), y: Math.min(outline.min.y, to.y) };
  outline.max = { x: Math.max(outline.max.x, to.x), y: Math.max(outline.max.y, to.y) };
}

/**
 * The outlines a path's data draws, by where each segment ends — its curves' shapes are not needed; `undefined` for
 * data that does not read as a path's.
 */
function pathOutlines(data: string): Outline[] | undefined {
  const command = /[\s,]*([MmLlHhVvCcSsQqTtAaZz])/y;
  const value = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/y;
  // An arc's two flags are one digit each, and may be written with nothing between them and what follows.
  const flag = /[\s,]*([01])/y;
  let at = 0;
  const read = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(data);
    if (!found) return undefined;
    at = pattern.lastIndex;
    return found[1];
  };

  const outlines: Outline[] = [];
  let current: Point = { x: 0, y: 0 };
  let outline: Outline | undefined;
  let letter = '';
  for (;;) {
    const next = read(command);
    if (next !== undefined) letter = next;
    else if (/^[\s,]*$/.test(data.slice(at))) break;
    else if (letter === '' || letter === 'z' || letter === 'Z') return undefined;
    // Values with no command of their own repeat the last one: after a move, as lines.
    else if (letter === 'M') letter = 'L';
    else if (letter === 'm') letter = 'l';

    const name = letter.toLowerCase();
    const relative = letter === name;
    const values: number[] = [];
    for (let i = 0; i < PATH_VALUES[name]!; i += 1) {
      const text = read(name === 'a' && (i === 3 || i === 4) ? flag : value);
      if (text === undefined) return undefined;
      values.push(Number(text));
    }
    if (name === 'z') {
      if (!outline) return undefined;
      outline.closed = true;
      current = outline.start;
      // What is drawn next, with no move, starts another outline from here.
      outline = undefined;
      continue;
    }
    const to: Point =
      name === 'h'
        ? { x: (relative ? current.x : 0) + values[0]!, y: current.y }
        : name === 'v'
          ? { x: current.x, y: (relative ? current.y : 0) + values[0]! }
          : { x: (relative ? current.x : 0) + values.at(-2)!, y: (relative ? current.y : 0) + values.at(-1)! };
    if (name === 'm' || !outline) {
      outline = outlineFrom(name === 'm' ? to : current);
      outlines.push(outline);
    }
    if (name !== 'm') extend(outline, to);
    current = to;
  }
  return outlines;
}

/** The outline a polyline's points draw; `undefined` for points that do not read. */
function polylineOutline(points: string): Outline | undefined {
  const values = points.trim().split(/[\s,]+/).map(Number);
  if (values.length < 4 || values.length % 2 !== 0 || values.some((n) => !Number.isFinite(n))) return undefined;
  const outline = outlineFrom({ x: values[0]!, y: values[1]! });
  for (let i = 2; i < values.length; i += 2) extend(outline, { x: values[i]!, y: values[i + 1]! });
  return outline;
}

/**
 * Whether an outline encloses something: closed — by the path, or by ending where it started — or a box open at one
 * side: three segments or more, its two ends level, one straight above or beside the other. An arrow's curve, its
 * chevron or a loop that ends in an arrowhead are none of these.
 */
function encloses(outline: Outline): boolean {
  if (outline.closed) return true;
  const near = Math.max(outline.max.x - outline.min.x, outline.max.y - outline.min.y) / 200;
  const across = Math.abs(outline.end.x - outline.start.x);
  const down = Math.abs(outline.end.y - outline.start.y);
  if (outline.segments >= 2 && across <= near && down <= near) return true;
  return outline.segments >= 3 && (across <= near || down <= near);
}

/** Whether a part the glyph leaves unfilled encloses something, and is an inside. */
function isInside(part: Element): boolean {
  const name = part.localName;
  if (CLOSED.has(name)) return true;
  if (name === 'path') {
    const outlines = pathOutlines(part.getAttribute('d') ?? '');
    return !!outlines && outlines.length > 0 && outlines.every(encloses);
  }
  if (name === 'polyline') {
    const outline = polylineOutline(part.getAttribute('points') ?? '');
    return !!outline && encloses(outline);
  }
  return false;
}

/** A part's own fill: its style's, else its attribute's; `undefined` where it sets none. */
function fillOf(part: Element): string | undefined {
  const style = part.getAttribute('style');
  const styled = style ? /(?:^|;)\s*fill\s*:\s*([^;]+)/i.exec(style)?.[1] : undefined;
  return (styled ?? part.getAttribute('fill') ?? undefined)?.trim();
}

/** A text as base64, by its UTF-8 bytes — in slices: one call for every byte would overflow the stack on a long text. */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A glyph's insides, read once: each fill asked for made once. */
export class GlyphInsides {
  private readonly made = new Map<string, string>();

  constructor(private readonly template: Document) {}

  /** The insides filled in `fill`, shaded to white along `gradient` where given: a `data:` URI for an `<image>`. */
  filled(fill: string, gradient?: GradientVector): string {
    const key = gradient ? `${fill} ${gradient.x1} ${gradient.y1} ${gradient.x2} ${gradient.y2}` : fill;
    const known = this.made.get(key);
    if (known) return known;

    const doc = this.template.cloneNode(true) as Document;
    const root = doc.documentElement;
    let paint = fill;
    if (gradient) {
      // The shade the canvas gives a box (`applyGradient`), each inside across its own bounds.
      const id = 'la-insides-gradient';
      const shade = doc.createElementNS(SVG_NS, 'linearGradient');
      shade.setAttribute('id', id);
      for (const [name, value] of Object.entries(gradient)) shade.setAttribute(name, String(value));
      for (const [offset, colour] of [['0', fill], ['1', '#ffffff']] as const) {
        const stop = doc.createElementNS(SVG_NS, 'stop');
        stop.setAttribute('offset', offset);
        stop.setAttribute('stop-color', colour);
        shade.appendChild(stop);
      }
      const defs = doc.createElementNS(SVG_NS, 'defs');
      defs.appendChild(shade);
      root.insertBefore(defs, root.firstChild);
      paint = `url(#${id})`;
    }
    for (const inside of Array.from(doc.querySelectorAll(`[${INSIDE}]`))) {
      inside.removeAttribute(INSIDE);
      inside.setAttribute('fill', paint);
      inside.setAttribute('stroke', 'none');
      // And in its style, after what that says, so that neither it nor a rule of the glyph's own stylesheet paints
      // over them.
      const style = inside.getAttribute('style')?.trim().replace(/;?$/, ';') ?? '';
      inside.setAttribute('style', `${style}fill:${paint};stroke:none`);
    }
    // In base64, as the pictures of a view saved as SVG are: what reads that file may read no other `data:` URI.
    const uri = `data:image/svg+xml;base64,${toBase64(new XMLSerializer().serializeToString(doc))}`;
    this.made.set(key, uri);
    return uri;
  }
}

/**
 * The insides of a glyph's SVG ({@link GlyphInsides}): every part that the glyph leaves unfilled (`fill="none"`, its
 * own or a group's) and that encloses something ({@link isInside}), its definitions with it; `null` for a glyph with
 * none — all lines, or solid (a silhouette) — and for what is not SVG.
 */
export function parseGlyphInsides(svgText: string): GlyphInsides | null {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return null;
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = parsed.documentElement;
  if (!root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS || parsed.getElementsByTagName('parsererror').length > 0) return null;

  let insides = 0;
  const keepInsides = (holder: Element, inherited: string | undefined): void => {
    for (const part of Array.from(holder.children)) {
      const name = part.localName;
      if (part.namespaceURI === SVG_NS && DEFINITIONS.has(name)) continue;
      const fill = fillOf(part) ?? inherited;
      if (part.namespaceURI === SVG_NS && GROUPS.has(name)) {
        keepInsides(part, fill);
      } else if (part.namespaceURI === SVG_NS && (fill === 'none' || fill === 'transparent') && isInside(part)) {
        part.setAttribute(INSIDE, '');
        insides += 1;
      } else {
        // An outline, a line, a text, a picture, a script, a stylesheet: the glyph draws them, or nothing does.
        part.remove();
      }
    }
  };
  keepInsides(root, fillOf(root));
  return insides > 0 ? new GlyphInsides(parsed) : null;
}

/** Glyphs' insides by address: read, none or not readable (`null`), or being read. */
const insidesByAddress = new Map<string, GlyphInsides | null | Promise<GlyphInsides | null>>();

/**
 * A glyph's insides by its address: known, or — the first time it is asked for — read, which the answer is then a
 * promise of. A glyph that cannot be read has none: it is drawn as it is.
 */
export function glyphInsidesAt(href: string): GlyphInsides | null | Promise<GlyphInsides | null> {
  const known = insidesByAddress.get(href);
  if (known !== undefined) return known;
  const reading = readGlyphInsides(href).then((insides) => {
    insidesByAddress.set(href, insides);
    return insides;
  });
  insidesByAddress.set(href, reading);
  return reading;
}

/** Forget every glyph's insides, so that each is read again when next asked for: for tests, which serve glyphs as they go. */
export function forgetGlyphInsides(): void {
  insidesByAddress.clear();
}

async function readGlyphInsides(href: string): Promise<GlyphInsides | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const response = await fetch(href);
    if (!response.ok) return null;
    return parseGlyphInsides(await response.text());
  } catch {
    return null; // unreachable or unreadable: the glyph is drawn as it is
  }
}
