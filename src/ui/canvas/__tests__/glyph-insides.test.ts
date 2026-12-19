// @vitest-environment jsdom

/**
 * An element drawn as its icon (`IconCentric`) is its notation's glyph filled in, as its box would be (Req 2.14):
 * the parts the glyph leaves unfilled, drawn under it in the element's fill colour.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VisualStyle } from '@linked.archi/kernel/metamodel-manager/notation.js';
import type { ElementTypeInfo } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { effectiveRenderingMode } from '@linked.archi/kernel/metamodel-manager/notation.js';
import type { Appearance } from '@linked.archi/kernel/model-manager/appearance.js';
import { inlineImages } from '../../../import-export/svg-png-exporter.js';
import { parseGlyphInsides } from '../glyph-insides.js';
import { RENDER_CLASSES, type RdfBusinessObject } from '../rdf-renderer.js';
import { createRenderHarness, paletteWith, type RenderHarness } from './render-harness.js';

// Tests run from the project root; under jsdom `import.meta.url` is not a file URL.
const glyph = (name: string) =>
  readFileSync(join(process.cwd(), 'node_modules/@linked.archi/kernel/assets/archimate4/icons/glyphs', `${name}.svg`), 'utf8');

const DATA_SVG = 'data:image/svg+xml;base64,';

/** The SVG a `data:` URI of insides carries — in base64, as every picture of a view saved as SVG is. */
function svgOf(uri: string): string {
  expect(uri.startsWith(DATA_SVG)).toBe(true);
  return Buffer.from(uri.slice(DATA_SVG.length), 'base64').toString('utf8');
}

/** What a `data:` URI of insides draws: each part's name and style, in order. */
function partsOf(uri: string): Array<{ name: string; style: string | null }> {
  const doc = new DOMParser().parseFromString(svgOf(uri), 'image/svg+xml');
  const parts: Array<{ name: string; style: string | null }> = [];
  const walk = (holder: Element) => {
    for (const part of Array.from(holder.children)) {
      if (part.localName === 'defs') continue;
      if (part.localName === 'g') walk(part);
      else parts.push({ name: part.localName, style: part.getAttribute('style') });
    }
  };
  walk(doc.documentElement);
  return parts;
}

const FILLED = (colour: string) => `fill:${colour};stroke:none`;

describe("a glyph's insides", () => {
  it('are the parts a published picture leaves unfilled, with no line of their own: an actor’s head, in the colour asked for', () => {
    const insides = parseGlyphInsides(glyph('actor'))!;
    // The head's inside alone: its ring and the four lines of the body are the glyph's to draw.
    const uri = insides.filled('#FFFFB5');
    expect(partsOf(uri)).toEqual([{ name: 'path', style: FILLED('#FFFFB5') }]);
    // As attributes too, for where a style is not applied.
    const head = new DOMParser().parseFromString(svgOf(uri), 'image/svg+xml').querySelector('path')!;
    expect([head.getAttribute('fill'), head.getAttribute('stroke')]).toEqual(['#FFFFB5', 'none']);
  });

  it('an application component’s body and its two tabs, its masks kept', () => {
    const uri = parseGlyphInsides(glyph('application-component'))!.filled('#B5FFFF');
    expect(partsOf(uri)).toEqual([
      { name: 'rect', style: FILLED('#B5FFFF') },
      { name: 'rect', style: FILLED('#B5FFFF') },
      { name: 'rect', style: FILLED('#B5FFFF') },
    ]);
    expect(svgOf(uri)).toContain('<mask id="behind-1"');
  });

  it('a hand-drawn glyph’s outlines with no fill, their lines left to the glyph', () => {
    // A value's ellipse; a data object's box, without the line under its band.
    expect(partsOf(parseGlyphInsides(glyph('value'))!.filled('#FFFFB5'))).toEqual([{ name: 'ellipse', style: FILLED('#FFFFB5') }]);
    expect(partsOf(parseGlyphInsides(glyph('data-object'))!.filled('#B5FFFF'))).toEqual([{ name: 'rect', style: FILLED('#B5FFFF') }]);
  });

  it('an open outline where it is a box open at one side, and not an arrow’s curve, its chevron or its loop', () => {
    const names = (name: string) => {
      const insides = parseGlyphInsides(glyph(name));
      return insides ? partsOf(insides.filled('#C9E7B7')).map((part) => part.name) : null;
    };
    // A role's body, open at the end its ellipse closes, and the ellipse over it; a grouping's tab, open onto its box.
    expect(names('role')).toEqual(['path', 'ellipse']);
    expect(names('grouping')).toEqual(['polyline', 'rect']);
    // A path's arrowheads are chevrons: its two dashes alone. A distribution network's too: its body alone.
    expect(names('path')).toEqual(['rect', 'rect']);
    expect(names('distribution-network')).toEqual(['polygon']);
    // A course of action's target, not the curve of its arrow; a work package's loop encloses nothing.
    expect(names('course-of-action')).toEqual(['path']);
    expect(names('work-package')).toBeNull();
    // A product's box, not the two lines of its corner; an activity's circle, not its tick.
    expect(names('product')).toEqual(['rect']);
    expect(names('activity')).toEqual(['circle']);
  });

  it('read a path as it may be written: a command repeated, an arc’s flags run together, an outline closed by ending where it started', () => {
    const encloses = (d: string) => parseGlyphInsides(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><path d="${d}" fill="none"/></svg>`) !== null;
    // A cloud of arcs, their flags and what follows written as one (`010-6`); closed.
    expect(encloses('M4 11a3 3 0 010-6 4 4 0 018 0 3 3 0 010 6z')).toBe(true);
    // The points after a move are lines; back where it started, with no `z`.
    expect(encloses('M20 20 120 20 120 120 20 120 20 20')).toBe(true);
    // A box open at one side: its ends level.
    expect(encloses('M20,20H120V120H20')).toBe(true);
    expect(encloses('M136.646,131.061c0,0-106.369,0-113.334,0 c-9.286,0-16.814-22.882-16.814-51.108s7.528-51.108,16.814-51.108c6.441,0,113.334,0,113.334,0')).toBe(true);
    // A loop to an arrowhead, one curve, a chevron: nothing enclosed.
    expect(encloses('M120,70A45,45 0 1 0 75,115H122')).toBe(false);
    expect(encloses('M5.246,160 c4.256-37.515,34.143-69.855,54.076-69.855')).toBe(false);
    expect(encloses('M20 20L80 80L20 140')).toBe(false);
    // Every outline of a path: a box and a stroke beside it are not an inside.
    expect(encloses('M20 20H120V120H20Z M130 30L150 50')).toBe(false);
    expect(encloses('M20 20H120V120H20Z m10 10h20v20h-20z')).toBe(true);
    // What does not read as a path.
    expect(encloses('M20 20 L x')).toBe(false);
    expect(encloses('20 20 40 40')).toBe(false);
    expect(encloses('')).toBe(false);
  });

  it('are none for a glyph of lines, a solid one, or what is not SVG', () => {
    expect(parseGlyphInsides(glyph('plateau'))).toBeNull();
    expect(parseGlyphInsides(glyph('person-silhouette'))).toBeNull();
    expect(parseGlyphInsides('not svg')).toBeNull();
    expect(parseGlyphInsides('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>')).toBeNull();
  });

  it('read a fill its group or its style says; a script, a stylesheet, a text, a picture taken away', () => {
    const insides = parseGlyphInsides(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
        '<script>alert(1)</script><style>circle { fill: red }</style>' +
        '<g fill="none"><circle cx="8" cy="8" r="6"/><rect x="1" y="1" width="2" height="2" fill="#333333"/></g>' +
        '<polygon points="0,0 4,0 4,4" style="stroke: black; fill: none"/>' +
        '<text x="1" y="9">x</text><image href="https://example.org/x.png" width="4" height="4"/></svg>',
    )!;
    const uri = insides.filled('#FFE0E0');
    expect(partsOf(uri)).toEqual([
      { name: 'circle', style: FILLED('#FFE0E0') },
      { name: 'polygon', style: `stroke: black; fill: none;${FILLED('#FFE0E0')}` },
    ]);
    expect(svgOf(uri)).not.toMatch(/script|<style|<text|<image/);
  });

  it('are shaded along a gradient as a box is, from the colour to white; each fill made once', () => {
    const insides = parseGlyphInsides(glyph('actor'))!;
    const uri = insides.filled('#FFFFB5', { x1: 0, y1: 0, x2: 0, y2: 1 });
    expect(partsOf(uri)).toEqual([{ name: 'path', style: FILLED('url(#la-insides-gradient)') }]);
    const doc = new DOMParser().parseFromString(svgOf(uri), 'image/svg+xml');
    const shade = doc.querySelector('linearGradient#la-insides-gradient')!;
    expect(['x1', 'y1', 'x2', 'y2'].map((a) => shade.getAttribute(a))).toEqual(['0', '0', '0', '1']);
    expect([...shade.children].map((stop) => stop.getAttribute('stop-color'))).toEqual(['#FFFFB5', '#ffffff']);
    expect(insides.filled('#FFFFB5', { x1: 0, y1: 0, x2: 0, y2: 1 })).toBe(uri);
    expect(insides.filled('#FFFFB5')).not.toBe(uri);
  });
});

describe('an element drawn as its icon', () => {
  const TYPE_IRI = 'https://example.org/mm#Actor';
  const ACTOR: VisualStyle = {
    shapeType: 'Rectangle',
    fillColor: '#FFFFB5',
    lineColor: '#000000',
    renderingMode: 'ShapeWithBadge',
    iconSymbol: 'archimate4/icons/glyphs/actor.svg',
    iconPlacement: 'TopRight',
  };
  let harness: RenderHarness | undefined;
  let fetched: string[] = [];

  afterEach(() => {
    harness?.destroy();
    harness = undefined;
    vi.unstubAllGlobals();
  });

  /** Glyphs read from the kernel's assets, by the address's file name; `unreadable` answers 404. */
  function serveGlyphs(unreadable: string[] = []): void {
    fetched = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        fetched.push(url);
        const name = /([\w-]+)\.svg$/.exec(url)?.[1];
        if (!name || unreadable.includes(name)) return { ok: false, text: async () => '' };
        return { ok: true, text: async () => glyph(name) };
      }),
    );
  }

  /** Draw one actor with `appearance`, the notation's `style`; its drawn group is found again once it is redrawn. */
  function draw(appearance: Appearance | undefined, extra: Partial<RdfBusinessObject> = {}, style: VisualStyle = ACTOR): () => SVGElement {
    const type: ElementTypeInfo = { iri: TYPE_IRI, label: 'Actor', isAbstract: false, style, renderingMode: effectiveRenderingMode(style) };
    harness = createRenderHarness(paletteWith([type]));
    harness.drawShape(
      { iri: 'https://example.org/model/a1', typeIri: TYPE_IRI, kind: 'element', label: 'Customer', named: true, ...(appearance ? { appearance } : {}), ...extra },
      { width: 120, height: 80 },
    );
    const container = harness.container;
    return () => container.querySelector<SVGElement>('.la-shape')!;
  }

  const insidesOf = (shape: SVGElement) => shape.querySelector(`.${RENDER_CLASSES.iconInsides}`);

  it('is its glyph over its insides in its notation’s fill, drawn again once the glyph has been read', async () => {
    serveGlyphs();
    const shape = draw({ renderingMode: 'IconCentric' });
    // Until the glyph is read, as it was: the glyph alone.
    expect(insidesOf(shape())).toBeNull();
    expect(shape().querySelector(`.${RENDER_CLASSES.icon}`)).not.toBeNull();

    await vi.waitFor(() => expect(insidesOf(shape())).not.toBeNull());
    const drawn = [...shape().children].map((part) => part.getAttribute('class'));
    // Under the glyph, where the glyph is and stretched as it is.
    expect(drawn.indexOf(RENDER_CLASSES.iconInsides)).toBe(drawn.indexOf(RENDER_CLASSES.icon) - 1);
    const insides = insidesOf(shape())!;
    const icon = shape().querySelector(`.${RENDER_CLASSES.icon}`)!;
    for (const name of ['x', 'y', 'width', 'height', 'preserveAspectRatio']) expect(insides.getAttribute(name)).toBe(icon.getAttribute(name));
    expect(partsOf(insides.getAttribute('href')!)).toEqual([{ name: 'path', style: FILLED('#FFFFB5') }]);
    expect(fetched.filter((url) => url.endsWith('actor.svg'))).toHaveLength(1);
  });

  it('in its placement’s own fill and gradient; its icon colour on the glyph’s lines alone', async () => {
    serveGlyphs();
    const shape = draw({ renderingMode: 'IconCentric', fillColor: '#C0FFEE', gradient: 'top', iconColor: '#7a0019' });
    await vi.waitFor(() => expect(insidesOf(shape())).not.toBeNull());
    const uri = insidesOf(shape())!.getAttribute('href')!;
    expect(partsOf(uri)).toEqual([{ name: 'path', style: FILLED('url(#la-insides-gradient)') }]);
    expect(svgOf(uri)).toContain('stop-color="#C0FFEE"');
    expect(insidesOf(shape())!.getAttribute('filter')).toBeNull();
    expect(shape().querySelector(`.${RENDER_CLASSES.icon}`)!.getAttribute('filter')).toMatch(/^url\(#la-icon-colour-/);
  });

  it('is so in a view saved as SVG: its insides kept as they are, in base64 as its glyph is written there', async () => {
    serveGlyphs();
    const shape = draw({ renderingMode: 'IconCentric' });
    await vi.waitFor(() => expect(insidesOf(shape())).not.toBeNull());
    const insides = insidesOf(shape())!.getAttribute('href')!;

    const drawn = `<svg xmlns="http://www.w3.org/2000/svg">${new XMLSerializer().serializeToString(shape())}</svg>`;
    const read: string[] = [];
    const saved = await inlineImages(drawn, {
      read: async (url) => {
        read.push(url);
        return `${DATA_SVG}${Buffer.from(glyph('actor')).toString('base64')}`;
      },
    });
    const images = Array.from(new DOMParser().parseFromString(saved.svg, 'image/svg+xml').getElementsByTagName('image'));
    expect(images.map((image) => image.getAttribute('class'))).toEqual([RENDER_CLASSES.iconInsides, RENDER_CLASSES.icon]);
    // The glyph alone is read for the file; the insides are in it already.
    expect(read).toHaveLength(1);
    expect(read[0]).toMatch(/actor\.svg$/);
    expect(images[0]!.getAttribute('href')).toBe(insides);
    expect(images.map((image) => image.getAttribute('href')!.startsWith(DATA_SVG))).toEqual([true, true]);
    expect(saved.missing).toEqual([]);
  });

  it('drawn so by its notation too', async () => {
    serveGlyphs();
    const shape = draw(undefined, {}, { ...ACTOR, renderingMode: 'IconCentric' });
    await vi.waitFor(() => expect(insidesOf(shape())).not.toBeNull());
    expect(shape().getAttribute('data-rendering-mode')).toBe('IconCentric');
  });

  it('as it is with a picture of its own or its element’s; a box’s badge as it is', async () => {
    serveGlyphs();
    // Read first, so that nothing below waits for it.
    const read = draw({ renderingMode: 'IconCentric' });
    await vi.waitFor(() => expect(insidesOf(read())).not.toBeNull());
    harness!.destroy();

    const own = draw({ renderingMode: 'IconCentric', iconSymbol: 'https://example.org/own.svg' });
    expect(own().querySelector(`.${RENDER_CLASSES.icon}`)!.getAttribute('href')).toBe('https://example.org/own.svg');
    expect(insidesOf(own())).toBeNull();
    harness!.destroy();
    const pictured = draw({ renderingMode: 'IconCentric' }, { elementPicture: 'https://example.org/pictures/customer.png' });
    expect(pictured().querySelector(`.${RENDER_CLASSES.icon}`)!.getAttribute('data-element-picture')).toBe('true');
    expect(insidesOf(pictured())).toBeNull();
    harness!.destroy();
    const boxed = draw(undefined);
    expect(boxed().querySelector(`.${RENDER_CLASSES.badge}`)).not.toBeNull();
    expect(insidesOf(boxed())).toBeNull();
    expect(fetched.some((url) => url.includes('example.org'))).toBe(false);
  });

  it('is its glyph as it is when the glyph cannot be read', async () => {
    serveGlyphs(['role']);
    const shape = draw({ renderingMode: 'IconCentric' }, {}, { ...ACTOR, iconSymbol: 'archimate4/icons/glyphs/role.svg' });
    await vi.waitFor(() => expect(fetched.some((url) => url.endsWith('role.svg'))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(insidesOf(shape())).toBeNull();
    expect(shape().querySelector(`.${RENDER_CLASSES.icon}`)!.getAttribute('href')).toMatch(/role\.svg$/);
  });
});
