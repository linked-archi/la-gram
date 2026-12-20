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
 * The glyph stays an `<image>`, and so does this: the insides are the glyph's own document with every other part
 * taken away, as a `data:` URI. Nothing of the file enters the page's document — no id, no style, no script — its
 * masks and clips work in it as in the glyph, and a placement's icon colour still recolours the glyph's lines alone.
 *
 * The glyph itself is drawn as an icon from a copy of its document too ({@link GlyphFigure}): without the room it
 * leaves around what it draws in its view box, measured once as the browser draws it ({@link paintedBox}), and with
 * its lines keeping their width however the icon is stretched. Both are read at once, by the glyph's address
 * ({@link glyphAt}).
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

/** Whether `width` by `height` is a size an image can say it is: both numbers, both more than none. */
const isSize = (width: number, height: number): boolean =>
  width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height);

/** How many of a glyph's insides are kept made ({@link GlyphInsides.filled}): one for each fill and size drawn. */
const INSIDES_KEPT = 128;

/** A glyph's insides, read once: each fill asked for made once. */
export class GlyphInsides {
  private readonly made = new Map<string, string>();

  constructor(private readonly template: Document) {}

  /**
   * The insides filled in `fill`, shaded to white along `gradient` where given: a `data:` URI for an `<image>`. With
   * `crop`, of that part of the view box alone, stretched over the image as an icon is — the part it is drawn from
   * ({@link GlyphFigure.box}) — so that they lie under it. With `size`, the image's in its units, the document says it
   * is that large, as the figure's does ({@link GlyphFigure.uriAt}); a size that is not one is not said. WebKit
   * (Safari) draws a mask at the size a picture says it is and stretches it over the image: the glyph's 16 by 16 blurred
   * the edge of an inside a mask cuts (a collaboration's circle, behind the other) into a pale band (DD-126).
   */
  filled(fill: string, gradient?: GradientVector, crop?: GlyphBox, size?: { width: number; height: number }): string {
    const key =
      `${gradient ? `${fill} ${gradient.x1} ${gradient.y1} ${gradient.x2} ${gradient.y2}` : fill}` +
      `${crop ? ` ${boxText(crop)}` : ''}${size ? ` at ${size.width} ${size.height}` : ''}`;
    const known = this.made.get(key);
    if (known) return known;

    const doc = this.template.cloneNode(true) as Document;
    const root = doc.documentElement;
    if (crop) {
      root.setAttribute('viewBox', boxText(crop));
      root.setAttribute('preserveAspectRatio', 'none');
    }
    if (size && isSize(size.width, size.height)) {
      root.setAttribute('width', String(size.width));
      root.setAttribute('height', String(size.height));
    } else if (size) {
      root.removeAttribute('width');
      root.removeAttribute('height');
    }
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
    // The fills and sizes drawn last are kept: a box resized again and again leaves no trail.
    if (this.made.size >= INSIDES_KEPT) this.made.delete(this.made.keys().next().value!);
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

/** A part of a glyph's view box, in its units. */
export interface GlyphBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const boxText = (box: GlyphBox): string => `${box.x} ${box.y} ${box.width} ${box.height}`;

/** A glyph's view box: its own, else its width and height from the origin; `undefined` with neither. */
function viewBoxOf(root: Element): GlyphBox | undefined {
  const values = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (values.length === 4 && values.every(Number.isFinite) && values[2]! > 0 && values[3]! > 0) {
    return { x: values[0]!, y: values[1]!, width: values[2]!, height: values[3]! };
  }
  const width = parseFloat(root.getAttribute('width') ?? '');
  const height = parseFloat(root.getAttribute('height') ?? '');
  return width > 0 && height > 0 ? { x: 0, y: 0, width, height } : undefined;
}

/** How many sizes of one figure are kept made ({@link GlyphFigure.uriAt}): the sizes its elements are drawn at. */
const SIZES_KEPT = 64;

/**
 * A glyph drawn as an element's icon (Req 2.14): its view box, what it paints of it where that was measured
 * ({@link paintedBox}), and its document as a `data:` URI ({@link uriAt}) drawn from that part alone — without the
 * room the glyph leaves around what it draws — its lines keeping their width however the icon is stretched. That is
 * SVG's `vector-effect: non-scaling-stroke`, for every part: a line's width is then taken in the units of the image the
 * glyph is drawn as, which the renderer sizes so that it is as wide as in the glyph drawn whole at its type's
 * default height. A glyph that draws an outline as a filled shape has it stretched with the rest.
 *
 * The document says it is as large as that image. A picture's lines keep their width in the size it says it is:
 * WebKit (Safari) draws it at that size and then over the image, where Chrome draws it at the image's size. A glyph
 * says 16 by 16 — its badge's size — so that in Safari each line, ten units of the glyph's, covered most of the icon,
 * and with no size said its lines were drawn at the size of its view box, stretched with the icon. Said to be the
 * image's size, it is drawn alike in both (DD-126).
 */
export class GlyphFigure {
  /** Its document, ready to be drawn but for its size. */
  private readonly drawn: Document;
  /** Its `data:` URIs by the size they say, made once each. */
  private readonly sized = new Map<string, string>();

  constructor(
    template: Document,
    readonly viewBox: GlyphBox,
    readonly painted?: GlyphBox,
  ) {
    const doc = template.cloneNode(true) as Document;
    const root = doc.documentElement;
    root.setAttribute('viewBox', boxText(this.box));
    root.setAttribute('preserveAspectRatio', 'none');
    const lines = doc.createElementNS(SVG_NS, 'style');
    lines.textContent = '*{vector-effect:non-scaling-stroke!important}';
    root.insertBefore(lines, root.firstChild);
    this.drawn = doc;
  }

  /**
   * Its document as a `data:` URI for an image `width` by `height` in the image's units, saying it is that large; a
   * size that is not one — none, or not a number — is not said.
   */
  uriAt(width: number, height: number): string {
    const key = `${width} ${height}`;
    const known = this.sized.get(key);
    if (known) return known;
    const root = this.drawn.documentElement;
    if (isSize(width, height)) {
      root.setAttribute('width', String(width));
      root.setAttribute('height', String(height));
    } else {
      root.removeAttribute('width');
      root.removeAttribute('height');
    }
    const uri = `data:image/svg+xml;base64,${toBase64(new XMLSerializer().serializeToString(this.drawn))}`;
    // The sizes drawn last are kept: a box resized again and again leaves no trail.
    if (this.sized.size >= SIZES_KEPT) this.sized.delete(this.sized.keys().next().value!);
    this.sized.set(key, uri);
    return uri;
  }

  /** What it is drawn from: what it paints, else its whole view box. */
  get box(): GlyphBox {
    return this.painted ?? this.viewBox;
  }

  /** Its proportions as drawn, width over height: the box an element drawn as its icon is given (Req 2.14). */
  get aspect(): number {
    return this.box.width / this.box.height;
  }
}

/**
 * A glyph's document drawn as an icon ({@link GlyphFigure}), from `painted` where given, else from its whole view box;
 * `null` for what is not SVG, or has no view box and no size.
 */
export function parseGlyphFigure(svgText: string, painted?: GlyphBox): GlyphFigure | null {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') return null;
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = parsed.documentElement;
  if (!root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS || parsed.getElementsByTagName('parsererror').length > 0) return null;
  const viewBox = viewBoxOf(root);
  return viewBox ? new GlyphFigure(parsed, viewBox, painted) : null;
}

/** How many pixels a glyph is drawn across its view box's longer side, to be measured. */
const MEASURE_SIZE = 320;
/** The opacity, of 255, from which a pixel is painted: the faint edge smoothing leaves is not. */
const PAINTED = 32;

const tidy = (n: number): number => Math.round(n * 100) / 100;

/**
 * What a glyph paints of its view box, in its units: drawn into a canvas {@link MEASURE_SIZE} pixels across its
 * longer side and read back, so that its lines' caps and joins, its transforms and what its view box cuts off count
 * as the browser draws them. `undefined` where nothing can be drawn so (no `OffscreenCanvas`: Node, a test), where it
 * paints nothing, and where reading it back is refused.
 */
async function paintedBox(svgText: string, viewBox: GlyphBox): Promise<GlyphBox | undefined> {
  if (typeof OffscreenCanvas === 'undefined' || typeof Image === 'undefined' || typeof DOMParser === 'undefined') return undefined;
  const scale = MEASURE_SIZE / Math.max(viewBox.width, viewBox.height);
  const width = Math.max(1, Math.round(viewBox.width * scale));
  const height = Math.max(1, Math.round(viewBox.height * scale));
  try {
    // Drawn at that size of its own, not scaled up from the size it says (a badge's 16 pixels).
    const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const root = parsed.documentElement;
    root.setAttribute('viewBox', boxText(viewBox));
    root.setAttribute('width', String(width));
    root.setAttribute('height', String(height));
    const picture = new Image(width, height);
    picture.src = `data:image/svg+xml;base64,${toBase64(new XMLSerializer().serializeToString(parsed))}`;
    await picture.decode();
    const context = new OffscreenCanvas(width, height).getContext('2d');
    if (!context) return undefined;
    context.drawImage(picture, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3]! < PAINTED) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (right < 0) return undefined;
    const across = viewBox.width / width;
    const down = viewBox.height / height;
    return {
      x: tidy(viewBox.x + left * across),
      y: tidy(viewBox.y + top * down),
      width: tidy((right + 1 - left) * across),
      height: tidy((bottom + 1 - top) * down),
    };
  } catch {
    return undefined; // not drawn, or not to be read back: drawn from its whole view box
  }
}

/** A glyph read: its insides — `null`: it has none — and how it is drawn as an icon. */
export interface ReadGlyph {
  insides: GlyphInsides | null;
  figure: GlyphFigure;
}

/** Glyphs by address: read, not readable (`null`), or being read. */
const glyphsByAddress = new Map<string, ReadGlyph | null | Promise<ReadGlyph | null>>();

/**
 * A glyph by its address: known, or — the first time it is asked for — read, which the answer is then a promise of. A
 * glyph that cannot be read, or is no SVG, is `null`: it is drawn as it is.
 */
export function glyphAt(href: string): ReadGlyph | null | Promise<ReadGlyph | null> {
  const known = glyphsByAddress.get(href);
  if (known !== undefined) return known;
  const reading = readGlyph(href).then((glyph) => {
    glyphsByAddress.set(href, glyph);
    return glyph;
  });
  glyphsByAddress.set(href, reading);
  return reading;
}

/** A glyph's insides by its address, as {@link glyphAt} reads it: none where it has none or cannot be read. */
export function glyphInsidesAt(href: string): GlyphInsides | null | Promise<GlyphInsides | null> {
  const known = glyphAt(href);
  return known instanceof Promise ? known.then((glyph) => glyph?.insides ?? null) : (known?.insides ?? null);
}

/** Forget every glyph read, so that each is read again when next asked for: for tests, which serve glyphs as they go. */
export function forgetGlyphInsides(): void {
  glyphsByAddress.clear();
}

async function readGlyph(href: string): Promise<ReadGlyph | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const response = await fetch(href);
    if (!response.ok) return null;
    const text = await response.text();
    const whole = parseGlyphFigure(text);
    if (!whole) return null;
    const painted = await paintedBox(text, whole.viewBox);
    return { insides: parseGlyphInsides(text), figure: (painted && parseGlyphFigure(text, painted)) || whole };
  } catch {
    return null; // unreachable or unreadable: the glyph is drawn as it is
  }
}
