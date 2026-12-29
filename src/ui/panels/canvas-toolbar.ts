import { LitElement, html, css, nothing, svg } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

import { CANVAS_TOOLS, type CanvasTool } from '../canvas/canvas-tools.js';
import { FIGURE_CHOICES, HIGHLIGHTER, type FigureChoice, type FigurePreset } from '../figure-bar.js';
import type { SizeDimension, SizeReference } from '../../layout/arrange-geometry.js';
import { GRID_DEFAULTS, type GridSettings } from '../arrange-settings.js';
import { LINE_SHAPES, type LineShape } from '../../layout/line-shapes.js';
import { DRAWING_ORDER_ACTIONS } from '../canvas/drawing-order-actions.js';
import { FIT_TO_TEXT_ACTIONS } from '../canvas/fit-to-text-actions.js';
import type { DrawingOrderChange } from '@linked.archi/kernel/model-manager';
import { ANNOTATIONS_NAME, ANOTHER_OVERLAY, NEW_OVERLAY, type DrawingTarget } from '../canvas/annotating.js';

/** One of the model's overlays, as the menu of the *Annotations* switch lists it. */
export interface OverlayTick {
  iri: string;
  name: string;
  shown: boolean;
}

/**
 * Emitted when a figure's button is pressed or clicked: the start of a gesture
 * that draws it on the canvas, as the palette's entries start an element's.
 */
export interface ToolbarFigureDetail {
  kind: FigureChoice['kind'];
  shapeType?: string;
  /** Made with this look and size: the highlighter (AL-6). */
  preset?: FigurePreset;
  sourceEvent: MouseEvent;
}

/** Emitted when picture files are chosen with the Shapes row's *Picture…* (Req 3.49): to place on the diagram. */
export interface ToolbarPicturesDetail {
  files: File[];
}

/**
 * Emitted when the user picks a tool.
 *
 * `sourceEvent` is the raw `click` that triggered it, and it is not optional
 * decoration: diagram-js's global tools are drag-driven, so
 * `GlobalConnect.start(event, autoActivate)` and
 * `LassoTool.activateSelection(event, autoActivate)` seed `Dragging` from that
 * event. Handed `null`, the tool activates with no anchor point and the first
 * gesture is measured from the origin.
 */
export interface ToolbarToolDetail {
  tool: CanvasTool;
  sourceEvent: MouseEvent;
}

/** Arrange view's icon: three boxes in two layers, joined by right-angled lines — what the arrangement draws. */
const ARRANGE_GLYPH = html`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none"
  stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">
  <rect x="5.5" y="1.5" width="5" height="3.5" rx="0.6"></rect>
  <rect x="1" y="11" width="5" height="3.5" rx="0.6"></rect>
  <rect x="10" y="11" width="5" height="3.5" rx="0.6"></rect>
  <path d="M8 5v3M3.5 11V8h9v3"></path>
</svg>`;

/** A quick action's glyph, 16 × 16: a line where things align, boxes for what moves or resizes. */
const glyph = (body: ReturnType<typeof svg>) => html`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"
  fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round">${body}</svg>`;

/** The arrange options a button does at once, with the settings its dialog last kept (Req 22). */
export type ArrangeQuickAction =
  | 'align-left'
  | 'align-center'
  | 'align-right'
  | 'align-top'
  | 'align-middle'
  | 'align-bottom'
  | 'distribute-horizontal'
  | 'distribute-vertical'
  | 'match-width'
  | 'match-height'
  | 'match-size'
  | 'default-size'
  | 'fit-text'
  | 'align-to-grid'
  | 'arrange-relationships';

/** The dialogs the arrange menu opens. */
export type ArrangeDialog = 'view' | 'relationships' | 'grid' | 'sizes';

/** Each line shape's picture (Req 22.9): the line as it runs, a dot at each end. */
const LINE_SHAPE_PATHS: Record<LineShape, string> = {
  straight: 'M2.5 13.5L13.5 2.5',
  'right-angles': 'M2.5 13.5h5v-11h6',
  'horizontal-first': 'M2.5 2.5h11v11',
  'vertical-first': 'M2.5 2.5v11h11',
};
const ENDS: Record<LineShape, [number, number, number, number]> = {
  straight: [2.5, 13.5, 13.5, 2.5],
  'right-angles': [2.5, 13.5, 13.5, 2.5],
  'horizontal-first': [2.5, 2.5, 13.5, 13.5],
  'vertical-first': [2.5, 2.5, 13.5, 13.5],
};
/** Each drawing-order change's picture (DO-3): two squares, the one moved filled — in front, or behind. */
const ORDER_GLYPHS: Record<DrawingOrderChange, ReturnType<typeof svg>> = {
  front: svg`<rect x="1.5" y="5.5" width="8" height="8"/><rect x="5.5" y="1.5" width="9" height="9" fill="currentColor"/>`,
  forward: svg`<rect x="1.5" y="5.5" width="8" height="8"/><rect x="5.5" y="1.5" width="9" height="9" fill="currentColor" fill-opacity="0.45"/>`,
  backward: svg`<rect x="5.5" y="1.5" width="9" height="9" fill="currentColor" fill-opacity="0.45"/><rect x="1.5" y="5.5" width="8" height="8" fill="#fff"/>`,
  back: svg`<rect x="5.5" y="1.5" width="9" height="9" fill="currentColor"/><rect x="1.5" y="5.5" width="8" height="8" fill="#fff"/>`,
};
const orderGlyph = (change: DrawingOrderChange) => glyph(ORDER_GLYPHS[change]);

const lineShapeGlyph = (shape: LineShape) => {
  const [x1, y1, x2, y2] = ENDS[shape];
  return glyph(svg`<path d=${LINE_SHAPE_PATHS[shape]}/><circle cx=${x1} cy=${y1} r="1.4" fill="currentColor"/><circle cx=${x2} cy=${y2} r="1.4" fill="currentColor"/>`);
};

interface QuickButton {
  action: ArrangeQuickAction;
  title: string;
  /** How many placements must be selected; 0 acts on the whole view when none are. */
  needs: 0 | 2 | 3;
  glyph: ReturnType<typeof html>;
}

/**
 * What the toolbar folds into the ▾ beside *Arrange view* as it narrows, in order (Req 15.15): at fold n, the first n
 * — each kept by the folds after it. The quick actions' groups by their index in `quickButtons`. Last, *Draw in* is
 * narrowed to its pencil, its list naming its choices when opened (AL-1): it stays in the row, since it says where
 * drawing goes.
 */
export const FOLDS = [
  { id: 'align', sections: [{ label: 'Align', group: 0 }, { label: 'Distribute', group: 1 }] },
  { id: 'sizes', sections: [{ label: 'Size', group: 2 }, { label: 'Grid and relationships', group: 3 }] },
  { id: 'lines', sections: [] },
  { id: 'draw-in', sections: [] },
] as const;

/** What each reference is called in the match buttons' tooltips, and in what la-gram says of them. */
export const REFERENCE_WORDS: Record<SizeReference, string> = { largest: 'the largest', smallest: 'the smallest', median: 'the median' };
const FIT_WORDS: Record<SizeDimension, string> = { both: 'width and height', width: 'width only', height: 'height only' };
/** *Fit to text*'s pictures (Req 22.13): a box of text lines; wider, or taller, with an arrow across it. */
const FIT_GLYPHS: Record<SizeDimension, ReturnType<typeof svg>> = {
  both: svg`<rect x="1.5" y="2.5" width="13" height="11"/><path d="M4 6h8M4 8.5h8M4 11h5"/>`,
  width: svg`<rect x="1.5" y="4.5" width="13" height="7"/><path d="M4 8h8M4 8l1.5-1.2M4 8l1.5 1.2M12 8l-1.5-1.2M12 8l-1.5 1.2"/>`,
  height: svg`<rect x="4.5" y="1.5" width="7" height="13"/><path d="M8 4v8M8 4l-1.2 1.5M8 4l1.2 1.5M8 12l-1.2-1.5M8 12l1.2-1.5"/>`,
};
const fitGlyph = (dimension: SizeDimension) => glyph(FIT_GLYPHS[dimension]);

/**
 * What the match buttons match to (Req 22.15), as *Sizes…*'s *Make them* names it: picked from the ▾ beside *Match
 * size*, it is what the three match to from then on, and resizes nothing by itself.
 */
export const MATCH_REFERENCES: ReadonlyArray<{ reference: SizeReference; label: string; title: string }> = [
  { reference: 'largest', label: 'To the largest', title: 'Match width, height and size to the largest of the selected' },
  { reference: 'smallest', label: 'To the smallest', title: 'Match width, height and size to the smallest of the selected' },
  {
    reference: 'median',
    label: 'To the median',
    title: 'Match width, height and size to the median of the selected — of an even number, the mean of the middle two',
  },
];
/** *Match to*'s pictures (Req 22.15): three boxes, small to large, the one matched to filled. */
const MATCH_BARS: ReadonlyArray<[SizeReference, string]> = [
  ['smallest', 'M1.5 10.5h3v4h-3z'],
  ['median', 'M6.25 7h3.5v7.5h-3.5z'],
  ['largest', 'M11.5 2.5h3v12h-3z'],
];
const matchGlyph = (reference: SizeReference) =>
  glyph(svg`${MATCH_BARS.map(([bar, d]) => svg`<path d=${d} fill=${bar === reference ? 'currentColor' : 'none'}/>`)}`);

/**
 * A picture drawn on 24 units, at 16 px: its 1.8 stroke the 16-unit glyphs' 1.2 ({@link glyph}), round-capped.
 */
const glyph24 = (body: ReturnType<typeof svg>) => html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"
  fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/**
 * The switches' pictures, each named in its tooltip: *Relationship names*, "Tx" — text — over a line between two
 * ends; *Annotations*, a sticky note with a turned corner over a box; *Shapes*, a square, a circle and a triangle;
 * *Notation only*, {@link notationOnlyGlyph}.
 */
const SWITCH_GLYPHS = {
  relationshipNames: glyph24(
    svg`<path d="M6 3h9M10.5 3v11.5M14 10l4 4.5M18 10l-4 4.5"/><circle cx="3.5" cy="19.5" r="1.8"/><circle cx="20.5" cy="19.5" r="1.8"/><path d="M5.3 19.5h13.4"/>`,
  ),
  annotations: glyph24(
    svg`<rect x="2.5" y="10" width="11" height="11" rx="1.5"/><path d="M10 2.5h11.5v8l-3.5 3.5H10z"/><path d="M21.5 10.5H18V14"/>`,
  ),
  shapes: glyph(svg`<rect x="1.5" y="8.5" width="6" height="6"/><circle cx="11.5" cy="11.5" r="3"/><path d="M8 1.5l3.5 5.5h-7z"/>`),
} as const;

/** *Draw in*'s picture: a pencil. */
const DRAW_IN_GLYPH = glyph(svg`<path d="M2.5 13.5l1-3.5 7.5-7.5 2.5 2.5-7.5 7.5z"/><path d="M9.5 4l2.5 2.5"/>`);

/**
 * *Notation only*'s picture: a box and a paint drop — the look set in the view — struck through while it is on, the
 * look left out; read as "custom colour removed".
 */
const notationOnlyGlyph = (on: boolean) =>
  glyph24(
    svg`<rect x="3" y="9" width="10" height="10" rx="1.5"/><path d="M17 3s3 3.4 3 5.4a3 3 0 0 1-6 0C14 6.4 17 3 17 3z"/>${on ? svg`<line class="struck" x1="3" y1="3" x2="21" y2="21"/>` : nothing}`,
  );

/** The quick actions, in groups separated on the toolbar. */
function quickButtons(reference: SizeReference, grid: GridSettings, fit: SizeDimension): QuickButton[][] {
  const to = REFERENCE_WORDS[reference];
  const axis = grid.axis === 'both' ? '' : grid.axis === 'x' ? ', across' : ', down';
  return [
    [
      { action: 'align-left', title: 'Align left', needs: 2, glyph: glyph(svg`<path d="M1.5 1v14"/><rect x="3.5" y="3" width="10" height="3.5"/><rect x="3.5" y="9.5" width="6" height="3.5"/>`) },
      { action: 'align-center', title: 'Align centre', needs: 2, glyph: glyph(svg`<path d="M8 1v14"/><rect x="3" y="3" width="10" height="3.5"/><rect x="5" y="9.5" width="6" height="3.5"/>`) },
      { action: 'align-right', title: 'Align right', needs: 2, glyph: glyph(svg`<path d="M14.5 1v14"/><rect x="2.5" y="3" width="10" height="3.5"/><rect x="6.5" y="9.5" width="6" height="3.5"/>`) },
      { action: 'align-top', title: 'Align top', needs: 2, glyph: glyph(svg`<path d="M1 1.5h14"/><rect x="3" y="3.5" width="3.5" height="10"/><rect x="9.5" y="3.5" width="3.5" height="6"/>`) },
      { action: 'align-middle', title: 'Align middle', needs: 2, glyph: glyph(svg`<path d="M1 8h14"/><rect x="3" y="3" width="3.5" height="10"/><rect x="9.5" y="5" width="3.5" height="6"/>`) },
      { action: 'align-bottom', title: 'Align bottom', needs: 2, glyph: glyph(svg`<path d="M1 14.5h14"/><rect x="3" y="2.5" width="3.5" height="10"/><rect x="9.5" y="6.5" width="3.5" height="6"/>`) },
    ],
    [
      { action: 'distribute-horizontal', title: 'Distribute horizontally — equal gaps', needs: 3, glyph: glyph(svg`<rect x="1" y="5" width="3" height="6"/><rect x="6.5" y="5" width="3" height="6"/><rect x="12" y="5" width="3" height="6"/><path d="M1 2.5h14" stroke-dasharray="1.5 1.5"/>`) },
      { action: 'distribute-vertical', title: 'Distribute vertically — equal gaps', needs: 3, glyph: glyph(svg`<rect x="5" y="1" width="6" height="3"/><rect x="5" y="6.5" width="6" height="3"/><rect x="5" y="12" width="6" height="3"/><path d="M2.5 1v14" stroke-dasharray="1.5 1.5"/>`) },
    ],
    [
      { action: 'match-width', title: `Match width — to ${to} (▾ or Sizes… sets which)`, needs: 2, glyph: glyph(svg`<rect x="2" y="2" width="12" height="4"/><rect x="2" y="10" width="12" height="4"/><path d="M4 8h8M4 8l1.5-1.2M4 8l1.5 1.2M12 8l-1.5-1.2M12 8l-1.5 1.2"/>`) },
      { action: 'match-height', title: `Match height — to ${to} (▾ or Sizes… sets which)`, needs: 2, glyph: glyph(svg`<rect x="2" y="2" width="4" height="12"/><rect x="10" y="2" width="4" height="12"/><path d="M8 4v8M8 4l-1.2 1.5M8 4l1.2 1.5M8 12l-1.2-1.5M8 12l1.2-1.5"/>`) },
      { action: 'match-size', title: `Match size — to ${to} (▾ or Sizes… sets which)`, needs: 2, glyph: glyph(svg`<rect x="1.5" y="1.5" width="6.5" height="6.5"/><rect x="8" y="8" width="6.5" height="6.5"/>`) },
      { action: 'default-size', title: 'Default size — the selected, or every element of the view', needs: 0, glyph: glyph(svg`<rect x="2" y="4" width="9" height="7"/><path d="M13.5 2.5v4h-4" /><path d="M13.5 6.5l-3 -3" />`) },
      { action: 'fit-text', title: `Fit to text — ${FIT_WORDS[fit]}; the selected, or every element of the view (▾ sets which)`, needs: 0, glyph: fitGlyph(fit) },
    ],
    [
      { action: 'align-to-grid', title: `Align to grid — ${grid.grid} px${axis}; the selected, or the whole view (Align to grid… sets it)`, needs: 0, glyph: glyph(svg`<path d="M1 1h.01M8 1h.01M15 1h.01M1 8h.01M15 8h.01M1 15h.01M8 15h.01M15 15h.01" stroke-width="2" stroke-linecap="round"/><rect x="4" y="4" width="8" height="8"/>`) },
      { action: 'arrange-relationships', title: 'Arrange relationships — route the lines again around the elements, which stay; the selected’s, or the whole view’s', needs: 0, glyph: glyph(svg`<rect x="1" y="1" width="4.5" height="3.5"/><rect x="10.5" y="11.5" width="4.5" height="3.5"/><rect x="5.5" y="6.5" width="4.5" height="3"/><path d="M3.2 4.5v8.7h7.3" stroke-dasharray="none"/>`) },
    ],
  ];
}

/**
 * Toolbar strip above the diagram, holding the canvas's global tools.
 *
 * These three used to live in diagram-js's own in-canvas palette, alongside all
 * 42 element types — which duplicated the sidebar's element list and left two
 * palettes on screen offering the same thing. The element types now belong to the
 * sidebar `palette-panel` (which has the room to group and label them) and the
 * tools belong here, so nothing appears twice and diagram-js's `palette` feature
 * is not registered at all.
 *
 * The buttons are `<button>`s rather than styled `<div>`s so they are reachable
 * and operable from the keyboard for free, and `aria-pressed` reports which tool
 * is armed.
 *
 * After the tools, the format painter and *Arrange view…* (an icon, opening its
 * dialog), with ▾ beside it for the other arrange dialogs — *Arrange relationships…*,
 * *Align to grid…*, *Sizes…* — and then the quick actions (Req 22): align, distribute,
 * match sizes, default size, fit to text, align to grid, arrange relationships, each acting at
 * once with what its dialog last chose, disabled until the selection
 * (`arrangeSelected`) is big enough. *Match size* has ▾ beside it (Req 22.15): its menu picks what the three match
 * buttons match to — the largest, the smallest, the median — and resizes nothing by itself. *Fit to text* has ▾ beside it (Req 22.13): its menu fits the width and
 * height, the width or the height at once, and what is picked there is what the button does next. Then *Line
 * shape* (Req 22.9): a button whose menu gives the
 * selected lines a shape — straight, right angles, horizontal or vertical first — disabled until a line
 * is selected (`linesSelected`). Then *Order* (DO-3), whose menu brings the selected elements and figures to the
 * front or forward, or sends them backward or to the back, disabled until one is selected. Then 🔍, which opens the
 * search of the diagram (Req 23.2). Then the switches, each a picture named in its tooltip, so the toolbar takes
 * little room: *Relationship names*, which shows relationships' names on their lines, and *Notation only*, which
 * draws the notation without the look set in the view (each off by default; the host remembers them). Pressed is on.
 * Between them, *Draw in*, a list of where a note, a shape, a group or a line from one goes once drawn (decision 13
 * of the annotation layer; AL-1): *Diagram*, or one of the model's overlays — *Annotations* where it has none, made
 * with the first annotation. Its last entry, *New…*, asks for another overlay (`new-overlay`; Req 3.52). Not kept: the host starts every model on *Diagram*. Tinted as a sticky note while an
 * overlay is chosen. Beside it, while the model has an overlay (`hasAnnotations`), *Annotations*, which shows or
 * hides what is drawn over the diagram to present it — notes, shapes, the lines from them and highlights (AL-3; on by
 * default, the host remembers it). A model nobody annotates has no such switch. While la-gram's *Annotations* module
 * is off (`annotating` is `false`), the toolbar shows neither *Draw in* nor the *Annotations* switch, and the *Shapes*
 * row has no highlighter (Req 3.50).
 *
 * Then *Shapes*, which opens a second row: figures drawn with no model element
 * behind them — a group, a sticky note, the highlighter (AL-6), the core-vis shapes. A figure is pressed
 * and dragged onto the canvas, or clicked and then placed, as a palette entry
 * is. Closed by default; the host remembers it.
 *
 * The toolbar keeps to one row while it can (Req 15.15):
 * what does not fit folds into the ▾ beside *Arrange view*, in the steps of
 * {@link FOLDS} — measured as its width changes, on a ruler as wide as it and no
 * height, as folding changes its height. Narrower than its last step, it wraps.
 */
@customElement('canvas-toolbar')
export class CanvasToolbar extends LitElement {
  static override styles = css`
    :host {
      display: block;
      position: relative;
      flex: 0 0 auto;
      border-bottom: 1px solid #dadce0;
      background: #fafafa;
    }

    /* As wide as the toolbar and no height: what is observed for its width, folding changing only its height. */
    .ruler {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 0;
      visibility: hidden;
      pointer-events: none;
    }

    /* The ▾ menu beside Arrange view, holding what the toolbar folded into it: a heading per section; it scrolls. */
    .menu.arrange-menu {
      max-height: min(70vh, 560px);
      overflow-y: auto;
    }

    .menu .menu-group {
      padding: 6px 12px 2px;
      font-size: 11px;
      font-weight: 600;
      color: #5f6368;
    }

    .menu hr {
      border: 0;
      border-top: 1px solid #eee;
      margin: 4px 0;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
    }

    button:disabled {
      opacity: 0.4;
      cursor: default;
      background: #fff;
      border-color: #dadce0;
    }

    /* The arrange menu: a narrow button beside Arrange view, and the dialogs under it. */
    .arrange {
      position: relative;
      display: inline-flex;
    }

    button.menu-toggle {
      width: 14px;
      margin-left: -3px;
      font-size: 9px;
    }

    .menu {
      position: absolute;
      top: 28px;
      left: 0;
      z-index: 10;
      display: flex;
      flex-direction: column;
      min-width: 180px;
      padding: 4px 0;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 4px;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
    }

    .menu button {
      justify-content: flex-start;
      gap: 8px;
      width: auto;
      height: 26px;
      padding: 0 12px;
      border: none;
      border-radius: 0;
      font-size: 12px;
      white-space: nowrap;
    }

    /* The menu of the Annotations switch. The switch is near the end of the row, so the menu opens to the left. */
    .menu .tick {
      width: 12px;
      flex: none;
    }

    .menu.overlays-menu {
      left: auto;
      right: 0;
      max-width: 280px;
    }

    .menu.overlays-menu button[aria-checked='true'] {
      font-weight: inherit;
    }

    .menu.overlays-menu button span:last-child {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* The way Fit to text's button uses, and what the match buttons match to, in their menus. */
    .menu button[aria-checked='true'] {
      font-weight: 600;
    }

    /* Line shape: its picture and a caret, a little wider than a tool. */
    button.line-shape {
      width: 36px;
      gap: 2px;
    }

    button.line-shape .caret {
      font-size: 9px;
    }

    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 3px;
      color: #202124;
    }

    button:hover {
      background: #e8f0fe;
      border-color: #1a73e8;
    }

    button[aria-pressed='true'] {
      background: #1a73e8;
      border-color: #1a73e8;
      color: #fff;
    }

    button:focus-visible {
      outline: 2px solid #1a73e8;
      outline-offset: 1px;
    }

    .separator {
      width: 1px;
      height: 18px;
      margin: 0 4px;
      background: #dadce0;
    }

    /* Draw in: a small list with a pencil before it; tinted as a sticky note while drawing goes to an overlay. */
    .draw-in {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      color: #5f6368;
    }

    .draw-in select {
      height: 26px;
      max-width: 120px;
      padding: 0 2px;
      font: inherit;
      font-size: 12px;
      color: #202124;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 3px;
      cursor: pointer;
    }

    .draw-in select.annotating {
      background: #fff7b3;
      border-color: #c9a800;
    }

    .draw-in select:focus-visible {
      outline: 2px solid #1a73e8;
      outline-offset: 1px;
    }

    /* Narrowest, the last fold: the pencil alone, a button's size, the choices named when the list is opened. */
    .draw-in.narrow {
      position: relative;
    }

    .draw-in.narrow svg {
      position: absolute;
      left: 5px;
      pointer-events: none;
    }

    .draw-in.narrow select {
      width: 26px;
      padding: 0;
      appearance: none;
      color: transparent;
    }

    .draw-in.narrow option {
      color: #202124;
    }

    /* A switch, not a tool: a picture, named in its tooltip; pressed is on. The Shapes row open shows as pressed too. */
    button.switch[aria-expanded='true'] {
      background: #1a73e8;
      border-color: #1a73e8;
      color: #fff;
    }

    .figures {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      padding: 0 6px 4px;
    }

    .figures button {
      width: 30px;
      cursor: grab;
    }

    .figures button.picture {
      cursor: pointer;
    }

    .figures input[type='file'] {
      display: none;
    }

    .figures svg {
      width: 20px;
      height: 16px;
      overflow: visible;
    }
  `;

  /**
   * The tool diagram-js currently has armed, or `undefined` for none.
   *
   * Reported by `ToolManager` rather than inferred from the last click: the tool
   * also deactivates on its own (its gesture completes, or `Escape` cancels it),
   * and a toolbar that tracked its own clicks would keep claiming a tool was
   * active after diagram-js had dropped it.
   */
  @property({ attribute: false })
  activeTool?: CanvasTool;

  /** Whether relationships' names are shown on their lines (the switch's state). */
  @property({ type: Boolean, attribute: false })
  relationshipNames = false;

  /** The format painter: off, picking a look, or giving the picked one (the button's state). */
  @property({ attribute: false })
  formatPainter: 'off' | 'pick' | 'paint' = 'off';

  /** Whether the canvas draws the notation alone, without the look set in the view (the switch's state). */
  @property({ type: Boolean, attribute: false })
  notationOnly = false;

  /**
   * Whether la-gram's *Annotations* module is on. The default is `true`. While it is `false`, the toolbar shows
   * neither *Draw in* nor the *Annotations* switch, and the *Shapes* row has no highlighter (Req 3.50).
   */
  @property({ type: Boolean, attribute: false })
  annotating = true;

  /** Whether annotations and highlights are drawn (the *Annotations* switch's state). */
  @property({ type: Boolean, attribute: false })
  annotations = true;

  /** Whether the model has an overlay: the *Annotations* switch is shown only then (AL-3). */
  @property({ type: Boolean, attribute: false })
  hasAnnotations = false;

  /** The model's overlays, the one drawn on top first. With two or more, the switch has a menu with a tick for each. */
  @property({ attribute: false })
  overlays: OverlayTick[] = [];

  /** Whether the menu of the *Annotations* switch is open. */
  @property({ type: Boolean, attribute: false })
  overlaysMenuOpen = false;

  /**
   * Whether the menu of the *Annotations* switch ends with *Rename or delete…*. The host clears it where there is no
   * *Model settings* dialog to open.
   */
  @property({ type: Boolean, attribute: false })
  managesOverlays = true;

  /** Where what is drawn goes (*Draw in*; AL-1): `''` for the diagram, else one of {@link drawingTargets}. */
  @property({ attribute: false })
  drawingInto = '';

  /** The overlays drawing can go into, besides the diagram: the model's — or the one its first annotation makes. */
  @property({ attribute: false })
  drawingTargets: DrawingTarget[] = [{ value: NEW_OVERLAY, label: ANNOTATIONS_NAME }];

  /** Whether the row of figures is open. */
  @property({ type: Boolean, attribute: false })
  figuresOpen = false;

  /** How many placements are selected, less those in a selected container: what the quick actions may act on. */
  @property({ type: Number, attribute: false })
  arrangeSelected = 0;

  /** What the match buttons match to: the last picked from their ▾ or in *Sizes…* (Req 22.15). */
  @property({ attribute: false })
  sizeReference: SizeReference = 'largest';

  /** Whether the *Match to* menu, the ▾ beside *Match size*, is open (Req 22.15). */
  @property({ type: Boolean, attribute: false })
  matchMenuOpen = false;

  /** What the *Fit to text* button changes — width and height, width, height: the last picked from its menu or *Sizes…* (Req 22.13). */
  @property({ attribute: false })
  fitDimension: SizeDimension = 'both';

  /** Whether the *Fit to text* menu is open (Req 22.13). */
  @property({ type: Boolean, attribute: false })
  fitMenuOpen = false;

  /** The grid the grid button aligns to: *Align to grid…*'s last choice. */
  @property({ attribute: false })
  grid: GridSettings = GRID_DEFAULTS;

  /** Whether the arrange menu is open. */
  @property({ type: Boolean, attribute: false })
  arrangeMenuOpen = false;

  /** How many selected lines a shape may be given: what *Line shape* acts on. */
  @property({ type: Number, attribute: false })
  linesSelected = 0;

  /** Whether the *Line shape* menu is open. */
  @property({ type: Boolean, attribute: false })
  lineShapeMenuOpen = false;

  /** Whether the *Order* menu is open (DO-3): enabled while an element or a figure is selected (`arrangeSelected`). */
  @property({ type: Boolean, attribute: false })
  orderMenuOpen = false;

  /** Whether the switch had its ▾ at the last update. The ▾ takes room in the row, which is then measured again. */
  private _several = false;

  /** How many of {@link FOLDS} the toolbar has taken to keep to one row (Req 15.15). */
  @state() private _fold = 0;
  private _resizeObserver: ResizeObserver | undefined;
  /** The fit under way, which every caller meanwhile awaits; it fits again when asked to meanwhile. */
  private _fitRun: Promise<void> | undefined;
  private _fitAgain = false;

  /** The folds the toolbar has taken, by id, in order. */
  get folds(): ReadonlyArray<(typeof FOLDS)[number]['id']> {
    return FOLDS.slice(0, this._fold).map((fold) => fold.id);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // The ruler is drawn by the first update.
    void this.updateComplete.then(() => this._observe());
  }

  /** Watch the ruler's width: the toolbar's, which folding does not change. */
  private _observe(): void {
    if (this._resizeObserver || typeof ResizeObserver === 'undefined' || !this.isConnected) return;
    const ruler = this.renderRoot.querySelector('.ruler');
    if (!ruler) return;
    this._resizeObserver = new ResizeObserver(() => void this.fit());
    this._resizeObserver.observe(ruler);
  }

  /**
   * Keep to one row (Req 15.15): every button first, then one fold more while the last of them is on a lower row than
   * the first. Each fold is drawn and measured in a microtask, so nothing is painted between them. Hidden, it waits.
   */
  fit(): Promise<void> {
    if (this._fitRun) {
      this._fitAgain = true;
      return this._fitRun;
    }
    // Hidden, or not drawn yet, a run ends before its first await, so its `finally` runs before the run is kept here.
    // Kept, that ended run would pass for the fit under way, and no fit would run again (Req 15.15).
    let ended = false;
    const run = (async () => {
      try {
        do {
          this._fitAgain = false;
          const bar = this.renderRoot.querySelector<HTMLElement>('.toolbar');
          if (!bar || bar.clientWidth === 0) return;
          let fold = 0;
          this._fold = fold;
          await this.updateComplete;
          while (this._wraps(bar) && fold < FOLDS.length) {
            fold += 1;
            this._fold = fold;
            await this.updateComplete;
          }
        } while (this._fitAgain);
      } finally {
        ended = true;
        this._fitRun = undefined;
      }
    })();
    if (!ended) this._fitRun = run;
    return run;
  }

  /** Whether the toolbar's last button is on a lower row than its first. */
  private _wraps(bar: HTMLElement): boolean {
    const items = [...bar.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
    if (items.length < 2) return false;
    return items[items.length - 1].getBoundingClientRect().top >= items[0].getBoundingClientRect().bottom;
  }

  private readonly closeMenu = (event: Event): void => {
    if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
    if (!(event instanceof KeyboardEvent) && event.composedPath().includes(this)) return;
    // Esc closes the menu only: not the page's Esc too, which puts back the views full screen (Req 24.16).
    if (event instanceof KeyboardEvent) event.preventDefault();
    this.arrangeMenuOpen = false;
    this.lineShapeMenuOpen = false;
    this.orderMenuOpen = false;
    this.fitMenuOpen = false;
    this.matchMenuOpen = false;
    this.overlaysMenuOpen = false;
  };

  /** One menu open at a time: `menu` opened, or closed if it was open, and the others closed. */
  private _toggleMenu(menu: 'arrange' | 'lineShape' | 'order' | 'fit' | 'match' | 'overlays'): void {
    const open = !this[`${menu}MenuOpen`];
    this.arrangeMenuOpen = false;
    this.lineShapeMenuOpen = false;
    this.orderMenuOpen = false;
    this.fitMenuOpen = false;
    this.matchMenuOpen = false;
    this.overlaysMenuOpen = false;
    this[`${menu}MenuOpen`] = open;
  }

  /** No line selected any more: its menu closes, in the same update. */
  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('linesSelected') && this.linesSelected === 0) this.lineShapeMenuOpen = false;
    if (changed.has('arrangeSelected') && this.arrangeSelected === 0) this.orderMenuOpen = false;
    // The same for the menu of the *Annotations* switch when the model no longer has several overlays.
    if (this.overlays.length < 2) this.overlaysMenuOpen = false;
  }

  override updated(changed: Map<string, unknown>): void {
    // The toolbar shows *Draw in* only while the *Annotations* module is on, and the *Annotations* switch only while
    // the module is on and the model has an overlay. When either of the two changes, measure the row again, because
    // a different set of buttons then fits in one row (Req 15.15, Req 3.50).
    const several = this.overlays.length > 1;
    if (changed.has('annotating') || changed.has('hasAnnotations') || several !== this._several) void this.fit();
    this._several = several;
    const menus = ['arrangeMenuOpen', 'lineShapeMenuOpen', 'orderMenuOpen', 'fitMenuOpen', 'matchMenuOpen', 'overlaysMenuOpen'];
    if (!menus.some((menu) => changed.has(menu))) return;
    if (this.arrangeMenuOpen || this.lineShapeMenuOpen || this.orderMenuOpen || this.fitMenuOpen || this.matchMenuOpen || this.overlaysMenuOpen) {
      document.addEventListener('pointerdown', this.closeMenu, true);
      document.addEventListener('keydown', this.closeMenu, true);
    } else {
      document.removeEventListener('pointerdown', this.closeMenu, true);
      document.removeEventListener('keydown', this.closeMenu, true);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('pointerdown', this.closeMenu, true);
    document.removeEventListener('keydown', this.closeMenu, true);
    this._resizeObserver?.disconnect();
    this._resizeObserver = undefined;
  }

  /** A dialog picked from the arrange menu: `arrange-view`, or `arrange-dialog` with `{ dialog }`. */
  private _onArrangeDialog(dialog: ArrangeDialog): void {
    this.arrangeMenuOpen = false;
    if (dialog === 'view') {
      this.dispatchEvent(new CustomEvent('arrange-view', { bubbles: true, composed: true }));
      return;
    }
    this.dispatchEvent(new CustomEvent<{ dialog: ArrangeDialog }>('arrange-dialog', { detail: { dialog }, bubbles: true, composed: true }));
  }

  /** A change picked from the *Order* menu: `drawing-order` with `{ change }` (DO-3). */
  private _onOrder(change: DrawingOrderChange): void {
    this.orderMenuOpen = false;
    this.dispatchEvent(new CustomEvent<{ change: DrawingOrderChange }>('drawing-order', { detail: { change }, bubbles: true, composed: true }));
  }

  /** The search's button: `canvas-search` (Req 23.2). */
  private _onSearch(): void {
    this.dispatchEvent(new CustomEvent('canvas-search', { bubbles: true, composed: true }));
  }

  /** A shape picked from the *Line shape* menu: `line-shape` with `{ shape }`. */
  private _onLineShape(shape: LineShape): void {
    this.lineShapeMenuOpen = false;
    this.dispatchEvent(new CustomEvent<{ shape: LineShape }>('line-shape', { detail: { shape }, bubbles: true, composed: true }));
  }

  /** A quick action: `arrange-quick` with `{ action }`. */
  private _onQuick(action: ArrangeQuickAction): void {
    this.dispatchEvent(new CustomEvent<{ action: ArrangeQuickAction }>('arrange-quick', { detail: { action }, bubbles: true, composed: true }));
  }

  /** A way picked from the *Fit to text* menu: `fit-to-text` with `{ dimension }` (Req 22.13). */
  private _onFit(dimension: SizeDimension): void {
    this.fitMenuOpen = false;
    this.dispatchEvent(new CustomEvent<{ dimension: SizeDimension }>('fit-to-text', { detail: { dimension }, bubbles: true, composed: true }));
  }

  /**
   * The *Fit to text* button, the ▾ beside it and its menu: the three ways, as the right-click menu has them, the
   * one the button uses marked.
   */
  private _fitButton(button: ReturnType<typeof html>) {
    return html`<span class="arrange">
      ${button}
      <button
        type="button"
        class="menu-toggle"
        data-action="fit-menu"
        title="Fit to text: width and height, the width, or the height"
        aria-label="Ways to fit to text"
        aria-haspopup="menu"
        aria-expanded=${this.fitMenuOpen ? 'true' : 'false'}
        @click=${() => this._toggleMenu('fit')}
      >
        ▾
      </button>
      ${this.fitMenuOpen
        ? html`<div class="menu" role="menu" aria-label="Fit to text">
            ${FIT_TO_TEXT_ACTIONS.map(
              ({ dimension, label, title }) => html`<button
                type="button"
                role="menuitemradio"
                aria-checked=${dimension === this.fitDimension ? 'true' : 'false'}
                data-fit=${dimension}
                title=${title}
                @click=${() => this._onFit(dimension)}
              >
                ${fitGlyph(dimension)}<span>${label}</span>
              </button>`,
            )}
          </div>`
        : nothing}
    </span>`;
  }

  /** What to match to, picked from the *Match to* menu: `match-reference` with `{ reference }` (Req 22.15). */
  private _onMatchReference(reference: SizeReference): void {
    this.matchMenuOpen = false;
    this.arrangeMenuOpen = false;
    this.dispatchEvent(new CustomEvent<{ reference: SizeReference }>('match-reference', { detail: { reference }, bubbles: true, composed: true }));
  }

  /** *Match to*'s three, the one the match buttons use marked (Req 22.15): in its own menu, and folded into Arrange's. */
  private _matchEntries() {
    return MATCH_REFERENCES.map(
      ({ reference, label, title }) => html`<button
        type="button"
        role="menuitemradio"
        aria-checked=${reference === this.sizeReference ? 'true' : 'false'}
        data-match=${reference}
        title=${title}
        @click=${() => this._onMatchReference(reference)}
      >
        ${matchGlyph(reference)}<span>${label}</span>
      </button>`,
    );
  }

  /** The *Match size* button, the ▾ beside it and its menu, *Match to* (Req 22.15). */
  private _matchButton(button: ReturnType<typeof html>) {
    return html`<span class="arrange">
      ${button}
      <button
        type="button"
        class="menu-toggle"
        data-action="match-menu"
        title="Match to: the largest, the smallest or the median — what Match width, Match height and Match size use"
        aria-label="Match to"
        aria-haspopup="menu"
        aria-expanded=${this.matchMenuOpen ? 'true' : 'false'}
        @click=${() => this._toggleMenu('match')}
      >
        ▾
      </button>
      ${this.matchMenuOpen ? html`<div class="menu" role="menu" aria-label="Match to">${this._matchEntries()}</div>` : nothing}
    </span>`;
  }

  /** The *Shapes* switch flipped: `figures-open` with `{ open }`. */
  private _onFiguresClick(): void {
    this.dispatchEvent(
      new CustomEvent<{ open: boolean }>('figures-open', { detail: { open: !this.figuresOpen }, bubbles: true, composed: true }),
    );
  }

  /** A figure pressed or clicked — the primary button only, as the palette's entries. */
  private _onFigure(choice: FigureChoice, event: MouseEvent): void {
    if (event.button !== 0) return;
    this.dispatchEvent(
      new CustomEvent<ToolbarFigureDetail>('figure-drag-start', {
        detail: {
          kind: choice.kind,
          ...(choice.shapeType ? { shapeType: choice.shapeType } : {}),
          ...(choice.preset ? { preset: choice.preset } : {}),
          sourceEvent: event,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** *Picture…* (Req 3.49): the file chooser, for pictures to put on the diagram. */
  private _onPictureClick(): void {
    this.renderRoot.querySelector<HTMLInputElement>('input.picture-files')?.click();
  }

  /** Picture files chosen: `pictures-chosen` with `{ files }`, the chooser cleared so the same files can be chosen again. */
  private _onPicturesChosen(input: HTMLInputElement): void {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length === 0) return;
    this.dispatchEvent(new CustomEvent<ToolbarPicturesDetail>('pictures-chosen', { detail: { files }, bubbles: true, composed: true }));
  }

  /**
   * Returns the figures offered in the *Shapes* row. The highlighter is left out while the *Annotations* module is
   * off, because the highlighter is a tool for annotating (Req 3.50).
   */
  private _figureChoices(): readonly FigureChoice[] {
    return this.annotating ? FIGURE_CHOICES : FIGURE_CHOICES.filter((choice) => choice.preset !== HIGHLIGHTER);
  }

  /**
   * Returns whether the *Picture…* button comes directly after this figure in the *Shapes* row. *Picture…* follows
   * the highlighter, or the note while the row has no highlighter.
   */
  private _pictureAfter(choice: FigureChoice): boolean {
    return this.annotating ? choice.preset === HIGHLIGHTER : choice.kind === 'note';
  }

  /**
   * Renders the *Picture…* button, which follows the highlighter in the *Shapes* row, or the note while the row has
   * no highlighter. Unlike the figures, *Picture…* is not dragged onto the canvas: clicking it opens a file chooser,
   * and the chosen pictures are placed in the visible part of the diagram (Req 3.49).
   */
  private _pictureButton() {
    return html`
      <button
        type="button"
        class="picture"
        title="Picture… — choose picture files to put on the diagram; or drop them on it, or paste one"
        aria-label="Picture…"
        data-figure="Picture"
        @click=${() => this._onPictureClick()}
      >
        <svg viewBox="0 0 20 16" aria-hidden="true">
          <rect x="1" y="1" width="18" height="14" fill="none" stroke="currentColor" />
          <path d="M2,14 L8,7 L12,11 L14,9 L18,14 Z" fill="currentColor" fill-opacity="0.45" stroke="none" />
          <circle cx="14.5" cy="4.5" r="1.8" fill="currentColor" />
        </svg>
      </button>
      <input
        type="file"
        class="picture-files"
        accept="image/*"
        multiple
        @change=${(e: Event) => this._onPicturesChosen(e.target as HTMLInputElement)}
      />
    `;
  }

  /** The "Notation only" switch flipped: `notation-only` with `{ on }`. */
  private _onNotationOnlyClick(): void {
    this.dispatchEvent(
      new CustomEvent<{ on: boolean }>('notation-only', {
        detail: { on: !this.notationOnly },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * The *Annotations* switch and, with two overlays or more, the menu that shows and hides each. The menu's last entry,
   * *Rename or delete…*, asks the host for the list of the overlays: `manage-overlays` (Req 3.52).
   */
  private _annotationsSwitch() {
    const several = this.overlays.length > 1;
    const shown = this.overlays.filter((overlay) => overlay.shown).length;
    const says = several
      ? `Annotations — ${shown === this.overlays.length ? 'all' : `${shown} of ${this.overlays.length}`} shown. Press to ${shown > 0 ? 'hide' : 'show'} them; ▾ shows and hides each`
      : 'Annotations — show the notes, shapes, lines and highlights drawn over the diagram to present it';
    const button = html`<button
      type="button"
      class="switch"
      data-switch="annotations"
      title=${says}
      aria-label="Annotations"
      aria-pressed=${this.annotations ? 'true' : 'false'}
      @click=${() => this._onAnnotationsClick()}
    >
      ${SWITCH_GLYPHS.annotations}
    </button>`;
    if (!several) return button;
    const emit = (type: string, detail?: unknown) => this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    return html`<span class="arrange">
      ${button}
      <button
        type="button"
        class="menu-toggle"
        data-action="overlays-menu"
        title="Show and hide each"
        aria-label="Annotations to show"
        aria-haspopup="menu"
        aria-expanded=${this.overlaysMenuOpen ? 'true' : 'false'}
        @click=${() => this._toggleMenu('overlays')}
      >
        ▾
      </button>
      ${this.overlaysMenuOpen
        ? html`<div class="menu overlays-menu" role="menu" aria-label="Annotations to show">
            ${this.overlays.map(
              (overlay) => html`<button
                type="button"
                role="menuitemcheckbox"
                aria-checked=${overlay.shown ? 'true' : 'false'}
                data-overlay=${overlay.iri}
                @click=${() => emit('overlay-shown', { overlay: overlay.iri, shown: !overlay.shown })}
              >
                <span class="tick" aria-hidden="true">${overlay.shown ? '✓' : ''}</span><span>${overlay.name}</span>
              </button>`,
            )}
            ${this.managesOverlays
              ? html`<hr />
                  <button
                    type="button"
                    role="menuitem"
                    data-menu="manage-overlays"
                    @click=${() => {
                      this.overlaysMenuOpen = false;
                      emit('manage-overlays');
                    }}
                  >
                    <span class="tick" aria-hidden="true"></span><span>Rename or delete…</span>
                  </button>`
              : nothing}
          </div>`
        : nothing}
    </span>`;
  }

  /** The "Annotations" switch flipped: `annotations` with `{ shown }`. */
  private _onAnnotationsClick(): void {
    this.dispatchEvent(
      new CustomEvent<{ shown: boolean }>('annotations', {
        detail: { shown: !this.annotations },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Another place chosen in *Draw in*: `draw-in` with `{ target }`, `''` for the diagram. *New…* is no place, so the
   * list goes back to the place that was chosen, and `new-overlay` asks the host to make another overlay (Req 3.52).
   */
  private _onDrawIn(select: HTMLSelectElement): void {
    const target = select.value;
    if (target === ANOTHER_OVERLAY) {
      select.value = this.drawingInto;
      this.dispatchEvent(new CustomEvent('new-overlay', { bubbles: true, composed: true }));
      return;
    }
    this.dispatchEvent(new CustomEvent<{ target: string }>('draw-in', { detail: { target }, bubbles: true, composed: true }));
  }

  /** The "Relationship names" switch flipped: `relationship-names` with `{ shown }`. */
  private _onNamesClick(): void {
    this.dispatchEvent(
      new CustomEvent<{ shown: boolean }>('relationship-names', {
        detail: { shown: !this.relationshipNames },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _onClick(tool: CanvasTool, event: MouseEvent): void {
    this.dispatchEvent(
      new CustomEvent<ToolbarToolDetail>('toolbar-tool', {
        detail: { tool, sourceEvent: event },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Whether a group of quick actions is folded into the Arrange menu (Req 15.15). */
  private _groupFolded(index: number): boolean {
    return FOLDS.slice(0, this._fold).some((fold) => fold.sections.some((section) => section.group === index));
  }

  /** A quick action, in the Arrange menu: its glyph and name, enabled as its button is. */
  private _quickEntry(quick: QuickButton) {
    return html`<button
      type="button"
      role="menuitem"
      data-quick=${quick.action}
      title=${quick.title}
      ?disabled=${quick.needs > 0 && this.arrangeSelected < quick.needs}
      @click=${() => {
        this.arrangeMenuOpen = false;
        this._onQuick(quick.action);
      }}
    >
      ${quick.glyph}<span>${quick.title.split(' — ')[0]}</span>
    </button>`;
  }

  /**
   * What the toolbar folded into the Arrange menu, after its dialogs (Req 15.15): a section per group of quick actions
   * — *Match size* followed by *Match to*'s three, *Fit to text* by its ways, as their own menus have them — then
   * *Line shape* and *Order*, enabled as their buttons.
   */
  private _folded() {
    if (this._fold === 0) return nothing;
    const groups = quickButtons(this.sizeReference, this.grid, this.fitDimension);
    const heading = (label: string) => html`<div class="menu-group" role="presentation">${label}</div>`;
    const sections = FOLDS.slice(0, this._fold).flatMap((fold) =>
      fold.sections.map(
        (section) => html`${heading(section.label)}
          ${groups[section.group].flatMap((quick) =>
            quick.action === 'fit-text'
              ? FIT_TO_TEXT_ACTIONS.map(
                  ({ dimension, label, title }) => html`<button type="button" role="menuitem" data-fit=${dimension} title=${title} @click=${() => this._onFit(dimension)}>
                    ${fitGlyph(dimension)}<span>${label}</span>
                  </button>`,
                )
              : quick.action === 'match-size'
                ? [this._quickEntry(quick), ...this._matchEntries()]
                : [this._quickEntry(quick)],
          )}`,
      ),
    );
    const lines =
      this._fold >= 3
        ? html`${heading('Line shape')}
            ${LINE_SHAPES.map(
              ({ shape, label, title }) => html`<button
                type="button"
                role="menuitem"
                data-line-shape=${shape}
                title=${title}
                ?disabled=${this.linesSelected === 0}
                @click=${() => {
                  this.arrangeMenuOpen = false;
                  this._onLineShape(shape);
                }}
              >
                ${lineShapeGlyph(shape)}<span>${label}</span>
              </button>`,
            )}
            ${heading('Order')}
            ${DRAWING_ORDER_ACTIONS.map(
              ({ change, label, title }) => html`<button
                type="button"
                role="menuitem"
                data-order=${change}
                title=${title}
                ?disabled=${this.arrangeSelected === 0}
                @click=${() => {
                  this.arrangeMenuOpen = false;
                  this._onOrder(change);
                }}
              >
                ${orderGlyph(change)}<span>${label}</span>
              </button>`,
            )}`
        : nothing;
    return html`<hr />${sections}${lines}`;
  }

  /** *Line shape* and *Order*: a button each, with its menu. */
  private _lineMenus() {
    return html`<span class="arrange">
        <button
          type="button"
          class="line-shape"
          data-action="line-shape-menu"
          title="Line shape — give the selected lines a shape: straight, right angles, horizontal or vertical first"
          aria-label="Line shape"
          aria-haspopup="menu"
          aria-expanded=${this.lineShapeMenuOpen ? 'true' : 'false'}
          ?disabled=${this.linesSelected === 0}
          @click=${() => this._toggleMenu('lineShape')}
        >
          ${lineShapeGlyph('horizontal-first')}<span class="caret" aria-hidden="true">▾</span>
        </button>
        ${this.lineShapeMenuOpen && this.linesSelected > 0
          ? html`<div class="menu" role="menu" aria-label="Line shape">
              ${LINE_SHAPES.map(
                ({ shape, label, title }) => html`<button
                  type="button"
                  role="menuitem"
                  data-line-shape=${shape}
                  title=${title}
                  @click=${() => this._onLineShape(shape)}
                >
                  ${lineShapeGlyph(shape)}<span>${label}</span>
                </button>`,
              )}
            </div>`
          : nothing}
      </span>
      <span class="arrange">
        <button
          type="button"
          class="line-shape"
          data-action="order-menu"
          title="Order — what is drawn above what: bring to front, bring forward, send backward, send to back"
          aria-label="Order"
          aria-haspopup="menu"
          aria-expanded=${this.orderMenuOpen ? 'true' : 'false'}
          ?disabled=${this.arrangeSelected === 0}
          @click=${() => this._toggleMenu('order')}
        >
          ${orderGlyph('front')}<span class="caret" aria-hidden="true">▾</span>
        </button>
        ${this.orderMenuOpen && this.arrangeSelected > 0
          ? html`<div class="menu" role="menu" aria-label="Order">
              ${DRAWING_ORDER_ACTIONS.map(
                ({ change, label, title }) => html`<button type="button" role="menuitem" data-order=${change} title=${title} @click=${() => this._onOrder(change)}>
                  ${orderGlyph(change)}<span>${label}</span>
                </button>`,
              )}
            </div>`
          : nothing}
      </span>`;
  }

  override render() {
    return html`
      <div class="ruler" aria-hidden="true"></div>
      <div class="toolbar" role="toolbar" aria-label="Diagram tools">
        ${CANVAS_TOOLS.map(
          (info) => html`
            <button
              type="button"
              title=${info.title}
              aria-label=${info.title}
              aria-pressed=${this.activeTool === info.tool ? 'true' : 'false'}
              data-tool=${info.tool}
              @click=${(event: MouseEvent) => this._onClick(info.tool, event)}
            >
              ${info.glyph}
            </button>
          `,
        )}
        <button
          type="button"
          data-action="format-painter"
          title=${this.formatPainter === 'off'
            ? 'Format painter — click what to copy the look of, then what to give it to; Esc to stop'
            : this.formatPainter === 'pick'
              ? 'Format painter: click what to copy the look of (Esc or here to stop)'
              : 'Format painter: click what to give the look to (Esc or here to stop)'}
          aria-label="Format painter"
          aria-pressed=${this.formatPainter === 'off' ? 'false' : 'true'}
          data-state=${this.formatPainter}
          @click=${() => this.dispatchEvent(new CustomEvent('format-painter', { bubbles: true, composed: true }))}
        >
          \u{1F58C}
        </button>
        <button
          type="button"
          data-action="arrange-view"
          title="Arrange view… — lay out the diagram's elements, or the selected ones, in layers with right-angled lines"
          aria-label="Arrange view…"
          @click=${() => this.dispatchEvent(new CustomEvent('arrange-view', { bubbles: true, composed: true }))}
        >
          ${ARRANGE_GLYPH}
        </button>
        <span class="arrange">
          <button
            type="button"
            class="menu-toggle"
            data-action="arrange-menu"
            title=${this._fold > 0
              ? 'More ways to arrange: relationships only, to a grid, sizes — and the buttons the toolbar has no room for'
              : 'More ways to arrange: relationships only, to a grid, sizes'}
            aria-label="Arrange"
            aria-haspopup="menu"
            aria-expanded=${this.arrangeMenuOpen ? 'true' : 'false'}
            @click=${() => this._toggleMenu('arrange')}
          >
            ▾
          </button>
          ${this.arrangeMenuOpen
            ? html`<div class="menu arrange-menu" role="menu" aria-label="Arrange">
                ${(
                  [
                    ['view', 'arrange-view', 'Arrange view…'],
                    ['relationships', 'arrange-relationships', 'Arrange relationships…'],
                    ['grid', 'align-to-grid', 'Align to grid…'],
                    ['sizes', 'sizes', 'Sizes…'],
                  ] as const
                ).map(
                  ([dialog, action, label]) => html`<button type="button" role="menuitem" data-menu=${action} @click=${() => this._onArrangeDialog(dialog)}>
                    ${label}
                  </button>`,
                )}
                ${this._folded()}
              </div>`
            : nothing}
        </span>
        ${quickButtons(this.sizeReference, this.grid, this.fitDimension).map((group, index) =>
          this._groupFolded(index)
            ? nothing
            : html`<span class="separator" aria-hidden="true"></span>
                ${group.map((quick) => {
                  const button = html`<button
                    type="button"
                    data-quick=${quick.action}
                    title=${quick.title}
                    aria-label=${quick.title.split(' — ')[0]}
                    ?disabled=${quick.needs > 0 && this.arrangeSelected < quick.needs}
                    @click=${() => this._onQuick(quick.action)}
                  >
                    ${quick.glyph}
                  </button>`;
                  // Fit to text, with ▾ for the other ways to fit (Req 22.13); Match size, with ▾ for what to match to (Req 22.15).
                  return quick.action === 'fit-text' ? this._fitButton(button) : quick.action === 'match-size' ? this._matchButton(button) : button;
                })}`,
        )}
        ${this._fold >= 3 ? nothing : this._lineMenus()}
        <button
          type="button"
          data-action="search"
          title="Search the diagram — by name, text or type (Ctrl+F, ⌘F on a Mac)"
          aria-label="Search the diagram"
          @click=${() => this._onSearch()}
        >
          ${glyph(svg`<circle cx="6.5" cy="6.5" r="4.5"/><path d="M10 10l4.5 4.5"/>`)}
        </button>
        <span class="separator" aria-hidden="true"></span>
        <button
          type="button"
          class="switch"
          data-switch="relationship-names"
          title="Relationship names — show relationships’ names on their lines"
          aria-label="Relationship names"
          aria-pressed=${this.relationshipNames ? 'true' : 'false'}
          @click=${() => this._onNamesClick()}
        >
          ${SWITCH_GLYPHS.relationshipNames}
        </button>
        ${this.annotating
          ? html`<label
              class=${this._fold >= 4 ? 'draw-in narrow' : 'draw-in'}
              title="Draw in — where the notes, shapes, groups and lines you draw go: the diagram, or the annotations drawn over it to present it"
            >
              ${DRAW_IN_GLYPH}
              <select
                data-action="draw-in"
                aria-label="Draw in"
                class=${this.drawingInto ? 'annotating' : ''}
                @change=${(event: Event) => this._onDrawIn(event.target as HTMLSelectElement)}
              >
                <option value="" .selected=${!this.drawingInto}>Diagram</option>
                ${this.drawingTargets.map(
                  (target) => html`<option value=${target.value} .selected=${target.value === this.drawingInto}>${target.label}</option>`,
                )}
                <option value=${ANOTHER_OVERLAY}>New…</option>
              </select>
            </label>`
          : nothing}
        ${this.annotating && this.hasAnnotations ? this._annotationsSwitch() : nothing}
        <button
          type="button"
          class="switch"
          data-switch="notation-only"
          title="Notation only — draw every element and relationship as its notation does, leaving out the colours, fonts and lines set on it in the view"
          aria-label="Notation only"
          aria-pressed=${this.notationOnly ? 'true' : 'false'}
          @click=${() => this._onNotationOnlyClick()}
        >
          ${notationOnlyGlyph(this.notationOnly)}
        </button>
        <button
          type="button"
          class="switch line-shape"
          data-switch="figures"
          title=${`Shapes — ${this.figuresOpen ? 'close' : 'open'} the row of groups, notes and shapes: drawing with no model element behind it`}
          aria-label="Shapes"
          aria-expanded=${this.figuresOpen ? 'true' : 'false'}
          @click=${() => this._onFiguresClick()}
        >
          ${SWITCH_GLYPHS.shapes}<span class="caret" aria-hidden="true">${this.figuresOpen ? '▾' : '▸'}</span>
        </button>
      </div>
      ${this.figuresOpen
        ? html`<div class="figures" role="toolbar" aria-label="Shapes and notes">
            ${this._figureChoices().map(
              (choice) => html`
                <button
                  type="button"
                  title=${`${choice.label} — drag onto the diagram, or click and place it`}
                  aria-label=${choice.label}
                  data-figure=${choice.preset?.name ?? (choice.shapeType ? choice.shapeType.split('#').pop()! : choice.kind)}
                  @mousedown=${(event: MouseEvent) => this._onFigure(choice, event)}
                  @click=${(event: MouseEvent) => this._onFigure(choice, event)}
                >
                  ${figureGlyph(choice)}
                </button>
                ${this._pictureAfter(choice) ? this._pictureButton() : nothing}
              `,
            )}
          </div>`
        : nothing}
    `;
  }
}

/** A small drawing of a figure, for its button. */
function figureGlyph(choice: FigureChoice) {
  const stroke = 'currentColor';
  const body = (() => {
    if (choice.kind === 'group') {
      return svg`<rect x="1" y="1" width="9" height="4" fill="none" stroke=${stroke} /><rect x="1" y="5" width="18" height="10" fill="none" stroke=${stroke} />`;
    }
    if (choice.kind === 'note') {
      return svg`<path d="M1,1 H14 L19,6 V15 H1 Z" fill="#fff7b3" stroke=${stroke} /><path d="M14,1 V6 H19" fill="none" stroke=${stroke} />`;
    }
    // Two lines of text, the second marked: a translucent yellow over it, no outline (AL-6).
    if (choice.preset === HIGHLIGHTER) {
      return svg`<path d="M2,4.5 H18 M2,11.5 H15" fill="none" stroke=${stroke} /><rect x="1" y="8" width="17" height="7" fill="#ffeb3b" fill-opacity="0.7" />`;
    }
    switch (choice.shapeType?.split('#').pop()) {
      case 'RoundedRectangle':
        return svg`<rect x="1" y="2" width="18" height="12" rx="4" fill="none" stroke=${stroke} />`;
      case 'Ellipse':
        return svg`<ellipse cx="10" cy="8" rx="9" ry="6" fill="none" stroke=${stroke} />`;
      case 'Circle':
        return svg`<circle cx="10" cy="8" r="7" fill="none" stroke=${stroke} />`;
      case 'Diamond':
        return svg`<path d="M10,1 L19,8 L10,15 L1,8 Z" fill="none" stroke=${stroke} />`;
      case 'Hexagon':
        return svg`<path d="M5,1 H15 L19,8 L15,15 H5 L1,8 Z" fill="none" stroke=${stroke} />`;
      case 'Octagon':
        return svg`<path d="M6,1 H14 L19,5 V11 L14,15 H6 L1,11 V5 Z" fill="none" stroke=${stroke} />`;
      case 'Parallelogram':
        return svg`<path d="M5,1 H19 L15,15 H1 Z" fill="none" stroke=${stroke} />`;
      default:
        return svg`<rect x="1" y="2" width="18" height="12" fill="none" stroke=${stroke} />`;
    }
  })();
  return html`<svg viewBox="0 0 20 16" aria-hidden="true">${body}</svg>`;
}

declare global {
  interface HTMLElementTagNameMap {
    'canvas-toolbar': CanvasToolbar;
  }
}
