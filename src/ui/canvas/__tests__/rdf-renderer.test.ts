// @vitest-environment jsdom

/**
 * The RDF renderer, exercised through a real diagram-js instance.
 *
 * jsdom implements no SVG layout, so these assert on the DOM structure and the
 * attribute values the renderer emits — never on computed geometry.
 */

import { describe, it, expect, afterEach } from 'vitest';
import type {
  Decoration,
  IconPlacement,
  LineStyle,
  ShapeType,
  VisualStyle,
} from '@linked.archi/kernel/metamodel-manager/notation.js';
import type { ElementTypeInfo } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { effectiveRenderingMode } from '@linked.archi/kernel/metamodel-manager/notation.js';
import {
  DECORATIONS,
  ICON_PLACEMENTS,
  NOTATION_DEFAULTS,
  SHAPE_TYPES,
} from '../notation-shapes.js';
import { RENDER_CLASSES, connectionLabelLayout, connectionMultiplicityLayouts, drawnConnectionLabel, labelOffsetOf, midpointOf, type RdfBusinessObject } from '../rdf-renderer.js';
import { createRenderHarness, paletteWith, type RenderHarness } from './render-harness.js';
import { archimateShape } from './notation-shape-fixtures.js';

// ArchiMate's own shapes as its bundled notation declares them; their fallback as the core shape.
const box3d = { shapeType: 'Rectangle' as const, customShape: archimateShape('Box3D') };
const folder = { shapeType: 'Rectangle' as const, customShape: archimateShape('Folder') };
const banded = { shapeType: 'Rectangle' as const, customShape: archimateShape('BandedRectangle') };

const TYPE_IRI = 'https://example.org/mm#TestType';
const BUNDLED_GLYPH = 'archimate4/icons/glyphs/actor.svg';

let harness: RenderHarness | undefined;

afterEach(() => {
  harness?.destroy();
  harness = undefined;
});

/** An element type carrying the given style, with the guide's mode applied. */
function elementType(style: VisualStyle | undefined, label = 'Test Element'): ElementTypeInfo {
  return {
    iri: TYPE_IRI,
    label,
    isAbstract: false,
    style,
    renderingMode: style ? effectiveRenderingMode(style) : undefined,
  };
}

/** Boot a harness for one styled element type and draw a shape with it. */
function drawWithStyle(
  style: VisualStyle | undefined,
  options: { label?: string; width?: number; height?: number } = {},
): SVGElement {
  harness = createRenderHarness(paletteWith([elementType(style, options.label)]));
  return harness.drawShape(
    { iri: 'https://example.org/model/e1', typeIri: TYPE_IRI, kind: 'element' },
    { width: options.width ?? 120, height: options.height ?? 55 },
  );
}

const badgeStyle: VisualStyle = {
  shapeType: 'Rectangle',
  fillColor: '#FFFFB5',
  lineColor: '#000000',
  renderingMode: 'ShapeWithBadge',
  iconSymbol: BUNDLED_GLYPH,
  iconPlacement: 'TopRight',
  defaultWidth: 120,
  defaultHeight: 55,
};

// ── The diagram is really there ────────────────────────────────────────

describe('renderer inside a real diagram-js instance', () => {
  it('creates a diagram-js canvas in the host container', () => {
    harness = createRenderHarness(paletteWith([elementType(badgeStyle)]));
    expect(harness.container.querySelector('.djs-container')).not.toBeNull();
    expect(harness.container.querySelector('svg')).not.toBeNull();
  });

  it('a registered shape reaches the DOM inside diagram-js element wrappers', () => {
    harness = createRenderHarness(paletteWith([elementType(badgeStyle)]));
    const shape = harness.drawShape({
      iri: 'https://example.org/model/e1',
      typeIri: TYPE_IRI,
      kind: 'element',
    });

    // diagram-js owns .djs-element > .djs-visual; the renderer draws inside it.
    expect(shape.closest('.djs-visual')).not.toBeNull();
    expect(shape.closest('.djs-element')).not.toBeNull();
    expect(shape.getAttribute('data-element-iri')).toBe('https://example.org/model/e1');
  });
});

// ── Rendering modes ────────────────────────────────────────────────────

describe('ShapeWithBadge', () => {
  it('draws the shape body, a badge and a label', () => {
    const shape = drawWithStyle(badgeStyle);

    expect(shape.getAttribute('data-rendering-mode')).toBe('ShapeWithBadge');
    expect(shape.querySelector(`.${RENDER_CLASSES.body}`)).not.toBeNull();
    expect(shape.querySelector(`.${RENDER_CLASSES.badge}`)).not.toBeNull();
    expect(shape.querySelector(`.${RENDER_CLASSES.label}`)).not.toBeNull();
  });

  it('draws the badge 14 px wide and high, a quarter of the default height of an element', () => {
    const shape = drawWithStyle(badgeStyle);
    const badge = shape.querySelector(`.${RENDER_CLASSES.badge}`)!;
    expect(badge.getAttribute('width')).toBe('14');
    expect(badge.getAttribute('height')).toBe('14');
    expect(Math.round(NOTATION_DEFAULTS.height / 4)).toBe(14);
  });

  it('points the badge at the bundled glyph', () => {
    const shape = drawWithStyle(badgeStyle);
    const badge = shape.querySelector(`.${RENDER_CLASSES.badge}`)!;
    expect(badge.getAttribute('href')).toContain(`assets/${BUNDLED_GLYPH}`);
  });

  it('applies fillColor and lineColor from the style, not hardcoded values', () => {
    const shape = drawWithStyle({ ...badgeStyle, fillColor: '#C9E7B7', lineColor: '#336699' });
    const body = shape.querySelector(`.${RENDER_CLASSES.body}`)!;

    expect(body.getAttribute('fill')).toBe('#C9E7B7');
    expect(body.getAttribute('stroke')).toBe('#336699');
    // The pre-notation renderer's hardcoded values must be gone.
    expect(body.getAttribute('fill')).not.toBe('#ffffff');
    expect(body.getAttribute('stroke')).not.toBe('#333333');
  });

  it('colours the label with the line colour', () => {
    const shape = drawWithStyle({ ...badgeStyle, lineColor: '#336699' });
    expect(shape.querySelector(`.${RENDER_CLASSES.label}`)!.getAttribute('fill')).toBe('#336699');
  });
});

describe('IconCentric', () => {
  const iconCentricStyle: VisualStyle = {
    renderingMode: 'IconCentric',
    iconSymbol: BUNDLED_GLYPH,
    lineColor: '#000000',
  };

  it('draws the icon over the whole shape with no shape body (Req 2.14)', () => {
    const shape = drawWithStyle(iconCentricStyle, { width: 80, height: 80 });

    expect(shape.getAttribute('data-rendering-mode')).toBe('IconCentric');
    expect(shape.querySelector(`.${RENDER_CLASSES.body}`)).toBeNull();
    expect(shape.querySelector(`.${RENDER_CLASSES.badge}`)).toBeNull();

    const icon = shape.querySelector(`.${RENDER_CLASSES.icon}`)!;
    expect(icon).not.toBeNull();
    expect(['x', 'y', 'width', 'height'].map((name) => Number(icon.getAttribute(name)))).toEqual([0, 0, 80, 80]);
  });

  it('puts the label under the shape, outside it — below the icon', () => {
    const shape = drawWithStyle(iconCentricStyle, { width: 80, height: 80 });
    const icon = shape.querySelector(`.${RENDER_CLASSES.icon}`)!;
    const label = shape.querySelector(`.${RENDER_CLASSES.label}`)!;

    const iconBottom = Number(icon.getAttribute('y')) + Number(icon.getAttribute('height'));
    expect(iconBottom).toBe(80);
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(iconBottom);
  });

  it('keeps a minimal transparent container for selection and hover', () => {
    const shape = drawWithStyle(iconCentricStyle, { width: 80, height: 80 });
    const container = shape.querySelector(`.${RENDER_CLASSES.hitContainer}`)!;

    expect(container).not.toBeNull();
    expect(container.getAttribute('fill')).toBe('none');
    expect(container.getAttribute('pointer-events')).toBe('all');
    expect(Number(container.getAttribute('width'))).toBe(80);
    expect(Number(container.getAttribute('height'))).toBe(80);
  });
});

describe('ShapeOnly', () => {
  it('draws no icon element at all, even when one is declared', () => {
    const shape = drawWithStyle({
      shapeType: 'Ellipse',
      fillColor: '#FFFFB5',
      lineColor: '#000000',
      renderingMode: 'ShapeOnly',
      iconSymbol: BUNDLED_GLYPH,
      iconPlacement: 'Center',
    });

    expect(shape.getAttribute('data-rendering-mode')).toBe('ShapeOnly');
    expect(shape.querySelectorAll('image')).toHaveLength(0);
    expect(shape.querySelector(`.${RENDER_CLASSES.badge}`)).toBeNull();
    expect(shape.querySelector(`.${RENDER_CLASSES.icon}`)).toBeNull();
  });

  it('still draws the shape body and a centred label', () => {
    const shape = drawWithStyle({
      shapeType: 'Ellipse',
      fillColor: '#FFFFB5',
      lineColor: '#000000',
      renderingMode: 'ShapeOnly',
    });

    expect(shape.querySelector(`.${RENDER_CLASSES.body}`)!.tagName).toBe('ellipse');
    const label = shape.querySelector(`.${RENDER_CLASSES.label}`)!;
    expect(label.getAttribute('text-anchor')).toBe('middle');
    expect(label.textContent).toContain('Test');
  });
});

describe('a shape too small for its label (a junction)', () => {
  const junction: VisualStyle = {
    shapeType: 'Circle',
    fillColor: '#000000',
    lineColor: '#000000',
    renderingMode: 'ShapeWithBadge',
    iconSymbol: BUNDLED_GLYPH,
    defaultWidth: 15,
    defaultHeight: 15,
  };

  it('draws its own name under it, on lines as wide as an element', () => {
    harness = createRenderHarness(paletteWith([elementType(junction, 'And Junction')]));
    const shape = harness.drawShape(
      { iri: 'https://example.org/model/j1', typeIri: TYPE_IRI, kind: 'element', label: 'Approval split', named: true },
      { width: 15, height: 15 },
    );
    const label = shape.querySelector(`.${RENDER_CLASSES.label}`)!;
    expect(label.textContent).toBe('Approval split');
    expect(label.querySelectorAll('tspan')).toHaveLength(1);
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(15);
    expect(Number(label.getAttribute('x'))).toBe(7.5);
  });

  it('draws no badge, even when its style declares one', () => {
    harness = createRenderHarness(paletteWith([elementType(junction, 'And Junction')]));
    const shape = harness.drawShape(
      { iri: 'https://example.org/model/j1', typeIri: TYPE_IRI, kind: 'element', label: 'Split', named: true },
      { width: 15, height: 15 },
    );
    expect(shape.querySelector(`.${RENDER_CLASSES.badge}`)).toBeNull();
    expect(shape.querySelector(`.${RENDER_CLASSES.body}`)!.tagName).toBe('circle');
  });

  it('draws nothing under it without a name of its own — not its type', () => {
    const shape = drawWithStyle(junction, { label: 'And Junction', width: 15, height: 15 });
    expect(shape.querySelector(`.${RENDER_CLASSES.label}`)).toBeNull();
  });
});

describe('degradation when the icon cannot be drawn', () => {
  it('falls back to ShapeOnly for a ShapeWithBadge style with no iconSymbol', () => {
    const shape = drawWithStyle({
      shapeType: 'Rectangle',
      fillColor: '#FFFFB5',
      lineColor: '#000000',
      renderingMode: 'ShapeWithBadge',
    });

    expect(shape.getAttribute('data-rendering-mode')).toBe('ShapeOnly');
    expect(shape.querySelectorAll('image')).toHaveLength(0);
  });

  it('falls back to ShapeOnly for an unresolvable icon URI, without throwing', () => {
    let shape: SVGElement | undefined;
    expect(() => {
      shape = drawWithStyle({
        shapeType: 'Rectangle',
        fillColor: '#FFFFB5',
        lineColor: '#000000',
        renderingMode: 'ShapeWithBadge',
        iconSymbol: 'urn:missing:glyph',
      });
    }).not.toThrow();

    expect(shape!.getAttribute('data-rendering-mode')).toBe('ShapeOnly');
    expect(shape!.querySelectorAll('image')).toHaveLength(0);
    // The shape itself is still drawn, so the element remains usable.
    expect(shape!.querySelector(`.${RENDER_CLASSES.body}`)).not.toBeNull();
  });

  it('falls back to ShapeOnly for an IconCentric style with no icon', () => {
    const shape = drawWithStyle({ renderingMode: 'IconCentric', lineColor: '#000000' });
    expect(shape.getAttribute('data-rendering-mode')).toBe('ShapeOnly');
    expect(shape.querySelector(`.${RENDER_CLASSES.icon}`)).toBeNull();
  });

  it('draws an unstyled element type with the notation defaults', () => {
    const shape = drawWithStyle(undefined);
    const body = shape.querySelector(`.${RENDER_CLASSES.body}`)!;

    expect(shape.getAttribute('data-rendering-mode')).toBe('ShapeOnly');
    expect(body.tagName).toBe('rect');
    expect(body.getAttribute('fill')).toBe(NOTATION_DEFAULTS.fillColor);
    expect(body.getAttribute('stroke')).toBe(NOTATION_DEFAULTS.lineColor);
  });
});

// ── Shapes and placements through the renderer ─────────────────────────

describe('shape types through the renderer', () => {
  const expectedTag: Record<ShapeType, string> = {
    Rectangle: 'rect',
    RoundedRectangle: 'rect',
    Octagon: 'polygon',
    Ellipse: 'ellipse',
    Circle: 'circle',
    Hexagon: 'polygon',
    Diamond: 'polygon',
    Parallelogram: 'polygon',
  };

  it.each(SHAPE_TYPES)('%s draws the expected SVG element', (shapeType: ShapeType) => {
    const shape = drawWithStyle({
      shapeType,
      fillColor: '#FFFFB5',
      lineColor: '#000000',
      renderingMode: 'ShapeOnly',
    });
    const body = shape.querySelector(`.${RENDER_CLASSES.body}`)!;
    expect(body.tagName).toBe(expectedTag[shapeType]);
  });

  it('distinguishes RoundedRectangle from Rectangle by its corner radius', () => {
    const plain = drawWithStyle({ shapeType: 'Rectangle', renderingMode: 'ShapeOnly' });
    const plainRx = plain.querySelector(`.${RENDER_CLASSES.body}`)!.getAttribute('rx');
    harness?.destroy();
    harness = undefined;

    const rounded = drawWithStyle({ shapeType: 'RoundedRectangle', renderingMode: 'ShapeOnly' });
    const roundedRx = rounded.querySelector(`.${RENDER_CLASSES.body}`)!.getAttribute('rx');

    expect(plainRx).toBeNull();
    expect(Number(roundedRx)).toBeGreaterThan(0);
  });

  it('draws a shape\'s inner lines over its body, stroked and unfilled', () => {
    const shape = drawWithStyle({ ...badgeStyle, ...box3d, lineColor: '#333333' }, { width: 130, height: 60 });
    const [body, details] = [...shape.children];
    expect(body!.getAttribute('class')).toBe(RENDER_CLASSES.body);
    expect(details!.getAttribute('class')).toBe(RENDER_CLASSES.details);
    expect(details!.getAttribute('d')).toBe('M0,12L118,12L118,60M118,12L130,0');
    expect([details!.getAttribute('fill'), details!.getAttribute('stroke')]).toEqual(['none', '#333333']);
    harness?.destroy();
    harness = undefined;

    // A shape with no inner lines draws none.
    const plain = drawWithStyle({ ...badgeStyle, shapeType: 'Rectangle' });
    expect(plain.querySelector(`.${RENDER_CLASSES.details}`)).toBeNull();
  });

  it('dashes the outline and the inner lines for a dashed borderStyle', () => {
    const shape = drawWithStyle({ ...badgeStyle, ...folder, borderStyle: 'DashedLine' });
    const dashes = [RENDER_CLASSES.body, RENDER_CLASSES.details].map((name) =>
      shape.querySelector(`.${name}`)!.getAttribute('stroke-dasharray'),
    );
    expect(dashes).toEqual(['8 4', '8 4']);
    harness?.destroy();
    harness = undefined;

    const solid = drawWithStyle({ ...badgeStyle, ...folder });
    expect(solid.querySelector(`.${RENDER_CLASSES.body}`)!.getAttribute('stroke-dasharray')).toBeNull();
  });

  it('puts the badge and label on a 3D box\'s front face', () => {
    const shape = drawWithStyle({ ...badgeStyle, ...box3d }, { width: 130, height: 60, label: 'Server' });
    const badge = shape.querySelector(`.${RENDER_CLASSES.badge}`)!;
    // Front face: x 0–118, y 12–60; the badge in its top-right corner.
    expect([badge.getAttribute('x'), badge.getAttribute('y')]).toEqual(['100', '16']);
    const label = shape.querySelector(`.${RENDER_CLASSES.label}`)!;
    expect(label.getAttribute('x')).toBe('59');
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(12 + 24);
  });

  it('puts a Folder\'s label in its tab, on one line, and its badge in the body', () => {
    const shape = drawWithStyle(
      { ...badgeStyle, ...folder },
      { width: 130, height: 60, label: 'A grouping with a name too long for one line' },
    );
    const label = shape.querySelector(`.${RENDER_CLASSES.label}`)!;
    expect(label.querySelectorAll('tspan')).toHaveLength(1);
    // Centred in the 104 × 21 tab.
    expect(label.getAttribute('x')).toBe('52');
    expect(Number(label.getAttribute('y'))).toBeLessThan(21);
    const badge = shape.querySelector(`.${RENDER_CLASSES.badge}`)!;
    expect(Number(badge.getAttribute('y'))).toBeGreaterThanOrEqual(21);
  });

  it('colours the label with fontColor, else the line colour', () => {
    const labelFill = (style: VisualStyle) => {
      harness?.destroy();
      const shape = drawWithStyle(style, { label: 'Story' });
      return shape.querySelector(`.${RENDER_CLASSES.label}`)!.getAttribute('fill');
    };
    // EDGY's facets: white border, black name.
    expect(labelFill({ shapeType: 'Rectangle', fillColor: '#75F0A5', lineColor: '#FFFFFF', fontColor: '#000000', renderingMode: 'ShapeOnly' })).toBe('#000000');
    // Its tag: a black pill with the name in white, inside.
    expect(labelFill({ shapeType: 'RoundedRectangle', fillColor: '#000000', lineColor: '#000000', fontColor: '#FFFFFF', renderingMode: 'ShapeOnly' })).toBe('#FFFFFF');
    // No fontColor: the line colour, as before.
    expect(labelFill({ shapeType: 'Rectangle', lineColor: '#1565C0', renderingMode: 'ShapeOnly' })).toBe('#1565C0');
    // Under an IconCentric icon the label is on the canvas: black unless fontColor says otherwise.
    expect(labelFill({ ...badgeStyle, lineColor: '#FFFFFF', renderingMode: 'IconCentric' })).toBe(NOTATION_DEFAULTS.lineColor);
    expect(labelFill({ ...badgeStyle, fontColor: '#333333', renderingMode: 'IconCentric' })).toBe('#333333');
  });

  it('keeps the label below a band', () => {
    const shape = drawWithStyle({ ...badgeStyle, ...banded, renderingMode: 'ShapeOnly' }, { width: 130, height: 60, label: 'Order' });
    const label = shape.querySelector(`.${RENDER_CLASSES.label}`)!;
    // Centred in the 49.6 below the band rather than in the whole 60.
    const centred = Number(label.getAttribute('y'));
    harness?.destroy();
    harness = undefined;
    const plain = drawWithStyle({ ...badgeStyle, shapeType: 'Rectangle', renderingMode: 'ShapeOnly' }, { width: 130, height: 60, label: 'Order' });
    const plainY = Number(plain.querySelector(`.${RENDER_CLASSES.label}`)!.getAttribute('y'));
    expect(centred - plainY).toBeCloseTo(10.4 / 2, 1);
  });
});

describe('a name in a parallelogram', () => {
  const NAME = 'Dinosaur that roars now';
  const linesOf = (shape: SVGElement) => [...shape.querySelectorAll(`.${RENDER_CLASSES.label} tspan`)].map((line) => line.textContent);
  const size = { width: 150, height: 60 };

  it('is wrapped between the slanted sides, for an element', () => {
    expect(linesOf(drawWithStyle({ shapeType: 'Rectangle' }, { label: NAME, ...size }))).toEqual([NAME]);
    harness?.destroy();
    expect(linesOf(drawWithStyle({ shapeType: 'Parallelogram' }, { label: NAME, ...size }))).toEqual(['Dinosaur that', 'roars now']);
  });

  it('is wrapped between the slanted sides, for a shape drawn from the toolbar', () => {
    harness = createRenderHarness(paletteWith([]));
    const shape = harness.drawShape(
      { iri: 'https://example.org/model/s1', typeIri: '', kind: 'figure', label: NAME, figure: { kind: 'shape', shapeType: 'Parallelogram' } },
      size,
    );
    expect(linesOf(shape)).toEqual(['Dinosaur that', 'roars now']);
  });
});

describe('a name in a hexagon or an ellipse', () => {
  const linesOf = (shape: SVGElement) => [...shape.querySelectorAll(`.${RENDER_CLASSES.label} tspan`)].map((line) => line.textContent);
  const size = { width: 150, height: 60 };
  const cases = [
    {
      shapeType: 'Hexagon',
      label: 'Dinosaur that roars now',
      inRectangle: ['Dinosaur that roars now'],
      inShape: ['Dinosaur that', 'roars now'],
    },
    {
      shapeType: 'Ellipse',
      label: 'Wooden train with three wagons and a whistle for Ben',
      inRectangle: ['Wooden train with three', 'wagons and a whistle', 'for Ben'],
      inShape: ['Wooden train with', 'three wagons and', 'a whistle for Ben'],
    },
  ] as const;

  it.each(cases)('is wrapped inside the outline, for an element: $shapeType', ({ shapeType, label, inRectangle, inShape }) => {
    expect(linesOf(drawWithStyle({ shapeType: 'Rectangle' }, { label, ...size }))).toEqual(inRectangle);
    harness?.destroy();
    expect(linesOf(drawWithStyle({ shapeType }, { label, ...size }))).toEqual(inShape);
  });

  it.each(cases)('is wrapped inside the outline, for a shape drawn from the toolbar: $shapeType', ({ shapeType, label, inShape }) => {
    harness = createRenderHarness(paletteWith([]));
    const shape = harness.drawShape({ iri: 'https://example.org/model/s1', typeIri: '', kind: 'figure', label, figure: { kind: 'shape', shapeType } }, size);
    expect(linesOf(shape)).toEqual(inShape);
  });
});

describe('an octagon', () => {
  const style: VisualStyle = { ...badgeStyle, shapeType: 'Octagon' };
  const badgeOf = (shape: SVGElement) => {
    const badge = shape.querySelector(`.${RENDER_CLASSES.badge}`)!;
    return [Number(badge.getAttribute('x')), Number(badge.getAttribute('y'))];
  };
  const labelX = (shape: SVGElement) => Number(shape.querySelector(`.${RENDER_CLASSES.label}`)!.getAttribute('x'));

  it('draws its badge moved in from the cut corner, and a long name clear of it', () => {
    const shape = drawWithStyle(style, { label: 'Sustainability' });
    expect(badgeOf(shape)).toEqual([97, 9]);
    expect(labelX(shape)).toBe(50.65);
    harness?.destroy();
    expect(labelX(drawWithStyle(style, { label: 'Trust' }))).toBe(60);
  });

  it('keeps its badge at the top, beside its name, once something is drawn inside it', () => {
    harness = createRenderHarness(paletteWith([elementType(style, 'Sustainability')]));
    harness.drawShape({ iri: 'https://example.org/model/e1', typeIri: TYPE_IRI, kind: 'element' }, { width: 320, height: 160 });
    const container = Object.create(harness.lastShape(), { children: { value: [{}] } }) as ReturnType<RenderHarness['lastShape']>;
    const drawn = harness.renderer().drawShape(document.createElementNS('http://www.w3.org/2000/svg', 'g'), container);
    expect(badgeOf(drawn)).toEqual([267, 4]);
    expect(labelX(drawn)).toBe(160);
  });

  it('of the toolbar has a name that is clear of the slopes as in a rectangle, and a longer one wrapped between them', () => {
    const labelOf = (shapeType: string, label: string) => {
      harness?.destroy();
      harness = createRenderHarness(paletteWith([]));
      const shape = harness.drawShape(
        { iri: 'https://example.org/model/s1', typeIri: '', kind: 'figure', label, figure: { kind: 'shape', shapeType } },
        { width: 120, height: 55 },
      );
      return shape.querySelector(`.${RENDER_CLASSES.label}`)!;
    };
    const linesOf = (label: Element) => [...label.querySelectorAll('tspan')].map((line) => line.textContent);
    expect(labelOf('Octagon', 'Sustainability and trust').outerHTML).toBe(labelOf('Rectangle', 'Sustainability and trust').outerHTML);
    const name = 'Responsibility for the goods until delivery';
    expect(linesOf(labelOf('Rectangle', name))).toEqual(['Responsibility for', 'the goods until', 'delivery']);
    expect(linesOf(labelOf('Octagon', name))).toEqual(['Responsibility', 'for the goods', 'until delivery']);
  });
});

describe('icon placements through the renderer', () => {
  function badgePosition(placement: IconPlacement): string {
    harness?.destroy();
    const shape = drawWithStyle({ ...badgeStyle, iconPlacement: placement });
    const badge = shape.querySelector(`.${RENDER_CLASSES.badge}`)!;
    expect(badge.getAttribute('data-icon-placement')).toBe(placement);
    return `${badge.getAttribute('x')},${badge.getAttribute('y')}`;
  }

  it('positions all five placements differently', () => {
    const positions = ICON_PLACEMENTS.map(badgePosition);
    expect(new Set(positions).size).toBe(ICON_PLACEMENTS.length);
  });

  it('defaults an undeclared placement to TopRight', () => {
    const shape = drawWithStyle({ ...badgeStyle, iconPlacement: undefined });
    expect(
      shape.querySelector(`.${RENDER_CLASSES.badge}`)!.getAttribute('data-icon-placement'),
    ).toBe('TopRight');
  });
});

// ── Connections ────────────────────────────────────────────────────────

describe('connection rendering', () => {
  const RELATION_IRI = 'https://example.org/mm#TestRelation';

  function drawRelationship(
    lineStyle: LineStyle | undefined,
    sourceDecor: Decoration,
    targetDecor: Decoration,
    lineColor = '#000000',
  ): SVGElement {
    harness?.destroy();
    harness = createRenderHarness(
      paletteWith(
        [],
        [
          {
            iri: RELATION_IRI,
            label: 'Test Relation',
            domainTypes: [],
            rangeTypes: [],
            relationshipStyle: { lineStyle, sourceDecor, targetDecor, lineColor },
          },
        ],
      ),
    );
    return harness.drawConnection({
      iri: 'https://example.org/model/r1',
      typeIri: RELATION_IRI,
      kind: 'relationship',
    });
  }

  it('draws a polyline through the waypoints', () => {
    const line = drawRelationship('SolidLine', 'NoDecoration', 'NoDecoration');
    expect(line.tagName).toBe('polyline');
    expect(line.getAttribute('points')).toBe('0,0 200,0');
    expect(line.getAttribute('fill')).toBe('none');
  });

  it('renders the three line styles distinguishably', () => {
    const dashArrays = (['SolidLine', 'DashedLine', 'DottedLine'] as LineStyle[]).map(
      (lineStyle) =>
        drawRelationship(lineStyle, 'NoDecoration', 'NoDecoration').getAttribute(
          'stroke-dasharray',
        ) ?? 'solid',
    );
    expect(new Set(dashArrays).size).toBe(3);
    expect(dashArrays[0]).toBe('solid');
  });

  it('applies the relationship line colour', () => {
    const line = drawRelationship('SolidLine', 'NoDecoration', 'NoDecoration', '#336699');
    expect(line.getAttribute('stroke')).toBe('#336699');
  });

  it('adds no marker reference for NoDecoration', () => {
    const line = drawRelationship('SolidLine', 'NoDecoration', 'NoDecoration');
    expect(line.getAttribute('marker-start')).toBeNull();
    expect(line.getAttribute('marker-end')).toBeNull();
  });

  it.each(DECORATIONS.filter((d) => d !== 'NoDecoration'))(
    '%s renders as a marker referenced from the line',
    (decoration: Decoration) => {
      const line = drawRelationship('SolidLine', 'NoDecoration', decoration);
      const markerEnd = line.getAttribute('marker-end');
      expect(markerEnd).toMatch(/^url\(#la-marker-/);
      expect(line.getAttribute('data-target-decor')).toBe(decoration);

      const id = markerEnd!.slice('url(#'.length, -1);
      const defs = harness!.markerDefs();
      expect(defs).not.toBeNull();
      expect(defs!.querySelector(`[id="${id}"]`)).not.toBeNull();
    },
  );

  it('gives all eight decorations distinguishable markup', () => {
    const signatures = DECORATIONS.map((decoration) => {
      const line = drawRelationship('SolidLine', 'NoDecoration', decoration);
      const markerEnd = line.getAttribute('marker-end');
      if (!markerEnd) return 'none';
      const id = markerEnd.slice('url(#'.length, -1);
      const marker = harness!.markerDefs()!.querySelector(`[id="${id}"]`)!;
      const glyph = marker.firstElementChild!;
      return `${glyph.tagName}|${glyph.getAttribute('d') ?? ''}|${glyph.getAttribute('fill')}`;
    });
    expect(new Set(signatures).size).toBe(DECORATIONS.length);
  });

  it('renders a source decoration as marker-start', () => {
    const line = drawRelationship('SolidLine', 'FilledDiamond', 'NoDecoration');
    expect(line.getAttribute('marker-start')).toMatch(/^url\(#la-marker-FilledDiamond-source-/);
    expect(line.getAttribute('marker-end')).toBeNull();
  });

  it('renders both ends when the notation decorates both', () => {
    const line = drawRelationship('SolidLine', 'CircleDot', 'ClosedArrowhead');
    expect(line.getAttribute('marker-start')).toContain('CircleDot');
    expect(line.getAttribute('marker-end')).toContain('ClosedArrowhead');
  });

  it('takes each end from a marker of the canvas that the line is on, where another canvas in the page draws the same ends', () => {
    const palette = paletteWith(
      [],
      [
        {
          iri: RELATION_IRI,
          label: 'Test Relation',
          domainTypes: [],
          rangeTypes: [],
          relationshipStyle: { lineStyle: 'SolidLine', sourceDecor: 'CircleDot', targetDecor: 'ClosedArrowhead' },
        },
      ],
    );
    harness = createRenderHarness(palette);
    const second = createRenderHarness(palette);
    for (const canvas of [harness, second]) {
      const line = canvas.drawConnection({ iri: 'https://example.org/model/r1', typeIri: RELATION_IRI, kind: 'relationship' });
      for (const end of ['marker-start', 'marker-end']) {
        // `url(#id)` is the first element with that id in the page, and so is this.
        const marker = document.getElementById(line.getAttribute(end)!.slice('url(#'.length, -1));
        expect(marker?.localName).toBe('marker');
        expect(canvas.container.contains(marker)).toBe(true);
      }
    }
    second.destroy();
  });

  it('draws a derived relationship faded, its line style kept, with a badge saying what it is', () => {
    harness = createRenderHarness(paletteWith([]));
    const stated = harness.drawConnection({ iri: 'https://example.org/model/r1', typeIri: RELATION_IRI, kind: 'relationship' });
    expect(stated.getAttribute('stroke-opacity')).toBeNull();
    expect(stated.parentElement?.querySelector('.la-derivation-badge')).toBeNull();

    const valid = harness.drawConnection({
      iri: 'https://example.org/model/d1',
      typeIri: RELATION_IRI,
      kind: 'relationship',
      derivation: 'valid',
      derivationRule: 'DR3',
    });
    expect(valid.getAttribute('class')).toContain('la-connection-derived');
    expect(valid.getAttribute('class')).toContain('la-connection-valid');
    expect(valid.getAttribute('stroke-opacity')).toBe('0.6');
    const badge = [...(valid.parentElement?.querySelectorAll('.la-derivation-badge') ?? [])].find(
      (b) => b.getAttribute('data-derivation') === 'valid',
    );
    expect(badge?.querySelector('text')?.textContent).toBe('D');
    expect(badge?.querySelector('title')?.textContent).toBe('Derived (valid) — DR3');

    const potential = harness.drawConnection({
      iri: 'https://example.org/model/d2',
      typeIri: RELATION_IRI,
      kind: 'relationship',
      derivation: 'potential',
    });
    expect(potential.getAttribute('stroke-opacity')).toBe('0.4');
    const potentialBadge = [...(potential.parentElement?.querySelectorAll('.la-derivation-badge') ?? [])].find(
      (b) => b.getAttribute('data-derivation') === 'potential',
    );
    expect(potentialBadge?.querySelector('text')?.textContent).toBe('P');
  });

  describe('a relationship’s name', () => {
    const named = (label: string, extra: Partial<RdfBusinessObject> = {}): RdfBusinessObject => ({
      iri: 'https://example.org/model/r1',
      typeIri: RELATION_IRI,
      kind: 'relationship',
      label,
      named: true,
      ...extra,
    });
    const labelOf = (line: SVGElement) => line.parentElement?.querySelector(`.${RENDER_CLASSES.connectionLabel}`) ?? null;
    const linesOf = (line: SVGElement) => [...(labelOf(line)?.querySelectorAll('tspan') ?? [])].map((t) => t.textContent);

    it('is not drawn unless names are shown', () => {
      harness = createRenderHarness(paletteWith([]));
      expect(labelOf(harness.drawConnection(named('Serves orders')))).toBeNull();
    });

    it('is drawn at the middle of the route, on a white box, in the line colour, and takes the pointer', () => {
      harness = createRenderHarness(paletteWith([]), { relationshipNames: true });
      const line = harness.drawConnection(named('Serves orders'), [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
        { x: 300, y: 100 },
      ]);
      const label = labelOf(line)!;
      expect(linesOf(line)).toEqual(['Serves orders']);
      const text = label.querySelector('text')!;
      // Half of 400 along the route: 100 into its last segment.
      expect(text.getAttribute('x')).toBe('100');
      expect(text.getAttribute('text-anchor')).toBe('middle');
      expect(text.getAttribute('fill')).toBe(NOTATION_DEFAULTS.lineColor);
      expect(text.getAttribute('stroke')).toBe('#ffffff');
      expect(text.getAttribute('paint-order')).toBe('stroke');
      const hit = label.querySelector('rect')!;
      expect(hit.getAttribute('pointer-events')).toBe('all');
      // The line stops at the name: between its words too.
      expect(hit.getAttribute('fill')).toBe('#ffffff');
      const box = connectionLabelLayout([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 300, y: 100 }], 'Serves orders')!.box;
      // Centred on the middle, both ways.
      expect(box.x + box.width / 2).toBeCloseTo(100);
      expect(box.y + box.height / 2).toBeCloseTo(100);
      expect(Number(hit.getAttribute('y'))).toBe(box.y);
    });

    it('draws nothing for a relationship without a name of its own', () => {
      harness = createRenderHarness(paletteWith([]), { relationshipNames: true });
      expect(labelOf(harness.drawConnection({ iri: 'https://example.org/model/r1', typeIri: RELATION_IRI, kind: 'relationship' }))).toBeNull();
      expect(labelOf(harness.drawConnection(named('Serving', { named: false })))).toBeNull();
    });

    it('wraps a long name as a shape’s is, dropping what does not fit in three lines', () => {
      harness = createRenderHarness(paletteWith([]), { relationshipNames: true });
      const lines = linesOf(harness.drawConnection(named('Delivers the monthly invoices to every customer of the retail branch network')));
      expect(lines.length).toBe(NOTATION_DEFAULTS.maxLabelLines);
      expect(lines.join(' ')).toMatch(/^Delivers the monthly invoices/);
    });

    it('goes under the derivation badge on a derived line, faded as the line is', () => {
      harness = createRenderHarness(paletteWith([]), { relationshipNames: true });
      const line = harness.drawConnection(named('Serves orders', { derivation: 'valid' }));
      const label = labelOf(line)!;
      expect(label.getAttribute('opacity')).toBe('0.6');
      // The badge is a circle of radius 7 on the middle (100, 0): the name starts below it.
      expect(Number(label.querySelector('rect')!.getAttribute('y'))).toBeGreaterThan(7);
    });

    it('moved, is drawn at its offset from the middle of the route — and keeps it as the route changes', () => {
      const route = [{ x: 0, y: 0 }, { x: 200, y: 0 }];
      const moved = connectionLabelLayout(route, 'Serves orders', { offset: { x: 30, y: -40 } })!;
      expect(moved.x).toBe(130);
      expect(moved.box.y + moved.box.height / 2).toBeCloseTo(-40);
      // What the view keeps (the box) gives the offset back.
      expect(labelOffsetOf(route, moved.box)).toEqual({ x: 30, y: -40 });
      // The route longer: the same offset from its new middle.
      const longer = connectionLabelLayout([{ x: 0, y: 0 }, { x: 400, y: 0 }], 'Serves orders', { offset: { x: 30, y: -40 } })!;
      expect(longer.x).toBe(230);
      // A derived line's name, moved, is where it was put — not under the badge.
      const derived = connectionLabelLayout(route, 'Serves orders', { badge: true, offset: { x: 0, y: -40 } })!;
      expect(derived.box.y + derived.box.height / 2).toBeCloseTo(-40);

      harness = createRenderHarness(paletteWith([]), { relationshipNames: true });
      const line = harness.drawConnection(named('Serves orders', { labelOffset: { x: 30, y: -40 } }));
      expect(labelOf(line)!.querySelector('text')!.getAttribute('x')).toBe('130');
    });

    it('is laid out by connectionLabelLayout, which drawnConnectionLabel applies only when shown and named', () => {
      const route = [{ x: 0, y: 0 }, { x: 200, y: 0 }];
      expect(connectionLabelLayout([{ x: 5, y: 5 }], 'x')).toBeUndefined();
      const empty = connectionLabelLayout(route, '')!;
      expect(empty.lines).toEqual([]);
      // At least a line high, for a name to be typed into.
      expect(empty.box.height).toBeGreaterThan(0);
      const connection = { waypoints: route, businessObject: named('Serves orders') };
      expect(drawnConnectionLabel(connection, { relationshipNames: false })).toBeUndefined();
      expect(drawnConnectionLabel(connection, { relationshipNames: true })?.lines).toEqual(['Serves orders']);
      expect(drawnConnectionLabel({ ...connection, businessObject: named('', { named: true }) }, { relationshipNames: true })).toBeUndefined();
    });
  });

  it('finds the middle of a line by its length', () => {
    expect(midpointOf([{ x: 0, y: 0 }, { x: 200, y: 0 }])).toEqual({ x: 100, y: 0 });
    expect(midpointOf([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 300, y: 100 }])).toEqual({ x: 100, y: 100 });
    expect(midpointOf([{ x: 5, y: 5 }])).toBeUndefined();
  });

  it('draws an unstyled relationship type as a plain solid line', () => {
    harness = createRenderHarness(paletteWith([]));
    const line = harness.drawConnection({
      iri: 'https://example.org/model/r1',
      typeIri: 'https://example.org/mm#Unknown',
      kind: 'relationship',
    });
    expect(line.getAttribute('stroke-dasharray')).toBeNull();
    expect(line.getAttribute('data-line-style')).toBe('SolidLine');
    expect(line.getAttribute('marker-end')).toBeNull();
  });
});

describe('a relationship’s multiplicity', () => {
  const withMultiplicity = (multiplicity: RdfBusinessObject['multiplicity'], extra: Partial<RdfBusinessObject> = {}): RdfBusinessObject => ({
    iri: 'https://example.org/model/r1',
    typeIri: 'https://example.org/mm#TestRelation',
    kind: 'relationship',
    ...(multiplicity ? { multiplicity } : {}),
    ...extra,
  });
  const textsOf = (line: SVGElement) =>
    [...(line.parentElement?.querySelectorAll(`.${RENDER_CLASSES.connectionMultiplicity}`) ?? [])].map((t) => [
      t.getAttribute('data-end'),
      t.textContent,
    ]);

  it('is drawn by each end that has one, whether names are shown or not', () => {
    harness = createRenderHarness(paletteWith([]));
    const line = harness.drawConnection(withMultiplicity({ source: '*', target: '1' }));
    expect(textsOf(line)).toEqual([
      ['source', '*'],
      ['target', '1'],
    ]);
    const text = line.parentElement!.querySelector(`.${RENDER_CLASSES.connectionMultiplicity}`)!;
    expect(text.getAttribute('fill')).toBe(NOTATION_DEFAULTS.lineColor);
    expect(text.getAttribute('stroke')).toBe('#ffffff');
  });

  it('is not drawn where the relationship has none, and only at the end that has one', () => {
    harness = createRenderHarness(paletteWith([]));
    expect(textsOf(harness.drawConnection(withMultiplicity(undefined)))).toEqual([]);
    expect(textsOf(harness.drawConnection(withMultiplicity({ target: '0..1' })))).toEqual([['target', '0..1']]);
  });

  it('is faded with a derived relationship', () => {
    harness = createRenderHarness(paletteWith([]));
    const line = harness.drawConnection(withMultiplicity({ source: '1' }, { derivation: 'potential' }));
    expect(line.parentElement!.querySelector(`.${RENDER_CLASSES.connectionMultiplicity}`)!.getAttribute('opacity')).toBe('0.4');
  });

  it('sits by its end, clear of its marker, above a level line whichever way it runs', () => {
    const rightward = connectionMultiplicityLayouts({
      waypoints: [{ x: 0, y: 100 }, { x: 300, y: 100 }],
      businessObject: withMultiplicity({ source: '1', target: '*' }),
    });
    const [source, target] = rightward;
    expect(source!.end).toBe('source');
    expect(source!.box.x).toBeGreaterThan(0);
    expect(source!.box.x + source!.box.width).toBeLessThan(150);
    expect(target!.box.x + target!.box.width).toBeLessThan(300);
    expect(target!.box.x).toBeGreaterThan(150);
    // Above the line: the box ends over it.
    for (const layout of rightward) expect(layout.box.y + layout.box.height).toBeLessThan(100);
    const leftward = connectionMultiplicityLayouts({
      waypoints: [{ x: 300, y: 100 }, { x: 0, y: 100 }],
      businessObject: withMultiplicity({ source: '1' }),
    });
    expect(leftward[0]!.box.y + leftward[0]!.box.height).toBeLessThan(100);
    expect(leftward[0]!.box.x).toBeGreaterThan(150);
  });

  it('sits to the right of an upright line, either way', () => {
    for (const waypoints of [
      [{ x: 100, y: 0 }, { x: 100, y: 300 }],
      [{ x: 100, y: 300 }, { x: 100, y: 0 }],
    ]) {
      const [layout] = connectionMultiplicityLayouts({ waypoints, businessObject: withMultiplicity({ source: '1..*' }) });
      expect(layout!.box.x).toBeGreaterThan(100);
    }
  });

  it('keeps to its half of a short line', () => {
    const [layout] = connectionMultiplicityLayouts({
      waypoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      businessObject: withMultiplicity({ source: '0..*' }),
    });
    expect(layout!.box.x + layout!.box.width / 2).toBeCloseTo(5, 5);
  });
});
