/**
 * What the property panel's Appearance tab edits: the things selected on the
 * canvas — an element's placement, a figure, a relationship's line, a line from
 * a note — each by its node's or link's IRI, as one. The tab shows the first
 * one's own look over what it is drawn with where it sets nothing, offers the
 * fields every one of them has, and a change applies to them all.
 */

import {
  APPEARANCE_KEYS,
  STYLE_KEYS,
  lookOf,
  type Appearance,
  type AppearanceKey,
  type FigureMode,
  type ImagePosition,
} from '@linked.archi/kernel/model-manager/appearance.js';
import type { FigureKind } from '@linked.archi/kernel/model-manager/interfaces.js';
import { FIGURE_DEFAULT_COLOURS } from './figure-bar.js';
import { NOTATION_DEFAULTS } from './canvas/notation-shapes.js';

/** What a thing drawn is, for its look: an element's placement, a figure of a kind, a line. */
export type AppearanceKind = 'element' | 'relationship' | 'connector' | FigureKind;

/** A line from a note's own: its style and its ends — a relationship's are its notation's, which say what it is. */
const LINE_KEYS: readonly AppearanceKey[] = ['lineStyle', 'sourceDecor', 'targetDecor', 'labelAnchor'];
/** A node's picture: the Image tab's. */
export const IMAGE_KEYS: readonly AppearanceKey[] = ['image', 'imagePosition', 'iconSymbol'];
/** What the Appearance tab sets for a shape: all but the figure and the picture, which have tabs of their own, and a line's own. */
const LOOK_KEYS = APPEARANCE_KEYS.filter(
  (key) => key !== 'renderingMode' && key !== 'shapeType' && !LINE_KEYS.includes(key) && !IMAGE_KEYS.includes(key),
);
const FIGURE_KEYS = LOOK_KEYS.filter((key) => key !== 'iconColor');

/**
 * The fields each kind has. Only an element has a glyph to colour. A
 * relationship's line keeps its notation's line style, which says what kind of
 * relationship it is; a group's name sits in its tab; a line from a note has
 * no text.
 */
export const APPEARANCE_FIELDS: Record<AppearanceKind, readonly AppearanceKey[]> = {
  element: LOOK_KEYS,
  shape: FIGURE_KEYS,
  note: FIGURE_KEYS,
  reference: FIGURE_KEYS,
  group: FIGURE_KEYS.filter((key) => key !== 'textAlignment' && key !== 'textPosition'),
  relationship: ['lineColor', 'lineWidth', 'labelAnchor', 'fontName', 'fontSize', 'fontStyle', 'fontColor'],
  connector: ['lineColor', 'lineWidth', 'lineStyle', 'sourceDecor', 'targetDecor', 'labelAnchor', 'fontName', 'fontSize', 'fontStyle', 'fontColor'],
};

/**
 * The Label tab: what the first one's label says (core-vis 0.7's label
 * expressions) in the presentation context chosen, and in every context; what
 * its notation or the context says where it says nothing of its own; what it
 * shows now, and what the expression in force cannot read.
 */
export interface LabelChoices {
  /** The presentation context chosen, and its name; none when none is. */
  context?: string;
  contextLabel?: string;
  /** Its own expression for that context, and for every context. */
  forContext?: string;
  forEvery?: string;
  /** Its type's notation's, or the context's: what it says without one of its own. */
  inherited?: string;
  /** What its label shows now. */
  shown: string;
  errors: string[];
}

/**
 * Drawing — a figure, a line from a note — not the model's (Req 3.21): its look for every presentation is the
 * Appearance tab's fields, and its look for each one the tab's foot (*Its look by presentation*), as an element has
 * its own look — not the scope bar's choice, which is for an element's placement and a relationship's line.
 */
export function isDrawing(kind: AppearanceKind): boolean {
  return kind !== 'element' && kind !== 'relationship';
}

/**
 * Drawing's looks by presentation ({@link isDrawing}), the first one's: its own look for each presentation it has one
 * for, and what it is drawn with for a presentation where its look there sets nothing (core-vis 0.11's order) — for one
 * not in `under`, `every`: its look for every presentation over its defaults.
 */
export interface LooksByPresentation {
  looks: Record<string, Appearance>;
  under: Record<string, Appearance>;
  every: Appearance;
}

/** What may have a picture drawn in it: an element's placement and the figures — not a line. */
export const IMAGE_KINDS: readonly AppearanceKind[] = ['element', 'shape', 'note', 'group', 'reference'];

/** What one of a placement's styles says of its picture: the picture, where it is drawn, and how. */
export interface ImageScope {
  image?: string;
  position: ImagePosition;
  /** Drawn as the figure — its own icon (`arch-vis:iconSymbol`, `IconCentric`) — not inside it. */
  asFigure?: boolean;
  /** Drawn as its badge, in place of its type's glyph — its own icon (`arch-vis:iconSymbol`) in box-with-badge. */
  asBadge?: boolean;
  /** Drawn as its icon with no icon of its own: its element's picture is the figure (core-vis 0.7). */
  elementAsFigure?: boolean;
  /** Drawn as a box, its element's picture its badge (core-vis 0.8: `arch-vis:useElementPicture`), no icon of its own. */
  elementAsBadge?: boolean;
}

/**
 * The Image tab: the first one's picture and where it is drawn — in its style
 * for every presentation (the fields of {@link ImageScope} here), and, with a
 * presentation chosen and elements selected, in its style for that one
 * (`forContext`) — its element's picture for that presentation, and the
 * pictures the model already uses.
 */
export interface ImageChoices extends ImageScope {
  /** Whether it may be: elements only — a figure has no icon to stand in for. */
  canBeFigure: boolean;
  /** The presentation context chosen, its name, and the first one's style for it: elements only. */
  context?: string;
  contextLabel?: string;
  forContext?: ImageScope;
  /** Its element's picture for the presentation chosen, else for every one (core 0.5.0). */
  elementPicture?: string;
  /** Every picture any style of the model draws, and the elements' own, to pick from. */
  used: string[];
}

/** One thing selected: its node's or link's IRI, and what it is. */
export interface AppearanceTarget {
  iri: string;
  kind: AppearanceKind;
}

/** One figure the Figure tab offers. */
export interface FigureOption {
  label: string;
  /** How it is drawn: its rendering mode. */
  mode: FigureMode;
  /** The notation's own figure: drawn without one of the placement's own. */
  notation?: boolean;
  /** One of the notation's other figures (`arch-vis:alternativeStyle`), by its shape's IRI. */
  shapeIri?: string;
  /**
   * What choosing it writes on each one selected: its shape and mode — none of
   * either for the notation's own — and, drawn as its own picture now, no
   * picture as its icon.
   */
  changes: { renderingMode: FigureMode | null; shapeType: string | null; iconSymbol?: null; useElementPicture?: null };
  /** Its preview: the glyph alone, or an outline 72 × 40 — its inner lines, its glyph as a badge or none. */
  preview: { icon: true } | { outline: string; details?: string; badge: boolean; dashed: boolean };
}

/**
 * The figures the selected elements may be drawn as — the Figure tab: their
 * notation's own, its other figures (when every one selected is
 * of one type), the glyph itself with the name under it, the shape alone.
 * Offered when every one selected is an element whose notation has a glyph.
 */
export interface FigureChoices {
  options: FigureOption[];
  /** The one the first selected is drawn as: an index into {@link options}; -1 drawn as its own picture (the Image tab). */
  selected: number;
  /** For the previews: the glyph, and the first one's fill and line colours. */
  iconHref: string;
  fillColor: string;
  lineColor: string;
  /**
   * The glyph's insides in that fill, drawn under it where it is the figure (Req 2.14): an image's address, or the
   * promise of one while the glyph is read; none where the glyph leaves nothing unfilled.
   */
  iconInsides?: string | Promise<string | undefined>;
}

/** A named style the Style row offers (core-vis 0.11): a style set's, or an element's own look. */
export interface StyleOption {
  iri: string;
  name: string;
  /** What it is for (`skos:definition`). */
  definition?: string;
  /** Its look for every presentation. */
  look: Appearance;
  /** Its looks for each presentation it looks otherwise in, by the presentation's IRI. */
  contextLooks?: Record<string, Appearance>;
}

/**
 * The Appearance tab's Style row (core-vis 0.11): what the first one's style, in the scope edited, is based on; what
 * the selected may be based on — the model's style sets, and the element's own look where they all draw one — and
 * the look a named style is made of or updated from. The canvas says what is drawn; the host adds what the model has.
 */
export interface StyleChoices {
  /** The style the first one's style is based on, by IRI; none when it is based on none. */
  basedOn?: string;
  /** Whether the others' styles are based on another, or on none. */
  mixed?: boolean;
  /** The concept every one selected draws, where they draw one: an element, a relationship, a view. */
  concept?: string;
  /** The look shown in the scope edited, of the tab's fields: its own values over the style they are based on. */
  look: Appearance;
  /** The model's style sets, by name, each with its styles by name. */
  sets?: Array<{ iri: string; name: string; styles: StyleOption[] }>;
  /** The concept drawn — its name, and its own look for every presentation where it has one: its saved look. */
  own?: { name: string; saved?: StyleOption };
  /** The name of the style based on, where it is the model's; and how many diagram elements are based on it. */
  basedOnName?: string;
  uses?: number;
}

export interface AppearanceSelection {
  targets: AppearanceTarget[];
  /** The Style row's: what the selection is based on, and may be (core-vis 0.11). */
  style?: StyleChoices;
  /** The Figure tab's choices, for elements with a glyph. */
  figure?: FigureChoices;
  /** The Image tab's, for elements and figures. */
  image?: ImageChoices;
  /** The Label tab's, for elements. */
  label?: LabelChoices;
  /** The presentation context chosen, when there is one: what a change for one context is for — and its name. */
  context?: string;
  contextLabel?: string;
  /**
   * Whose look `own` and `defaults` are (core-vis 0.7: a style per context): the
   * one for the presentation chosen — its own values, and what it is drawn with
   * otherwise — or the one for every presentation. Every presentation with none
   * chosen.
   */
  scope?: 'context' | 'every' | 'overlay';
  /**
   * The annotations, the third scope (AL-5), offered where every one selected is the diagram's: the overlay whose
   * highlight the scope `overlay` edits — the one chosen in {@link overlays}, else the one that *Remove highlight*
   * names, else the one that *Highlight* names, which may be the one a first annotation makes
   * (`urn:la-gram:new-overlay`) — its name, and whether it highlights the first one, drawn: the state of the scope
   * bar's *Highlight in ‹name›*.
   */
  overlay?: { iri: string; name: string; highlighted?: boolean };
  /** The model's overlays, the one drawn on top first, for the list of *Highlight in*. Left out if there is only one. */
  overlays?: Array<{ iri: string; name: string }>;
  /** Every one selected is drawing ({@link isDrawing}): the first one's looks by presentation, for the tab's foot. */
  byPresentation?: LooksByPresentation;
  /**
   * The fields edit the look for every presentation, one is chosen, and the first one has a look of its own for it
   * that sets one of them: what that sets is drawn there in place of theirs — the tab says so, and opens it.
   */
  contextLook?: true;
  /** What the first one sets on its own style — in the scope `overlay`, its highlight. */
  own: Appearance;
  /** What the first one is drawn with where it sets nothing: its notation's, or la-gram's. */
  defaults: Appearance;
  /** The fields every one selected has, in the tab's order. */
  fields: AppearanceKey[];
  /** Those whose value — its own, else its default — differs among the selected: the tab says so. */
  mixed?: AppearanceKey[];
  /** Every one is an element drawn as its icon (Req 2.14): the Figure tab says where its name goes. */
  icons?: boolean;
  /**
   * And each one's name is under its icon where its own look says no text position: *Under the icon* is offered — no
   * position said, as core-vis's `IconCentric` has it — beside the positions over the icon.
   */
  underIcon?: boolean;
}

/** The fields every kind given has. */
export function fieldsFor(kinds: readonly AppearanceKind[]): AppearanceKey[] {
  return APPEARANCE_KEYS.filter((key) => kinds.every((kind) => APPEARANCE_FIELDS[kind].includes(key)));
}

/** What la-gram draws any text and line with, where neither the notation nor the thing says. */
const BASE: Appearance = {
  lineWidth: NOTATION_DEFAULTS.strokeWidth,
  borderStyle: 'SolidLine',
  fontSize: NOTATION_DEFAULTS.fontSize,
};

/** How a figure is drawn where it sets nothing: its kind's colours; a note's text from its top left. */
export function figureDefaults(kind: FigureKind): Appearance {
  return {
    ...BASE,
    ...FIGURE_DEFAULT_COLOURS[kind],
    ...(kind === 'note' ? { textAlignment: 'left', textPosition: 'top' } : { textAlignment: 'center', textPosition: 'middle' }),
  };
}

/**
 * How an element is drawn where its placement sets nothing: its notation's
 * look — its colours and outline, and what core-vis 0.7 lets a notation say of
 * its font, line width, text placement, gradient and glyph — its text in the
 * notation's text colour, else its line colour, as core-vis has it; where the
 * notation says nothing, la-gram's: centred, the glyph as published (shown
 * black).
 *
 * Drawn as its icon (`asIcon`, Req 2.14), its name is under the icon, centred:
 * the notation's text placement is taken only where the notation draws the
 * type as its icon — a box's is not said of an icon (`RdfRenderer.iconTextOf`).
 */
export function elementDefaults(notation: object | undefined, asIcon = false): Appearance {
  const said = lookOf(notation);
  const lineColor = said.lineColor ?? NOTATION_DEFAULTS.lineColor;
  const look: Appearance = {
    ...BASE,
    iconColor: '#000000',
    textAlignment: 'center',
    textPosition: 'middle',
    ...said,
    fillColor: said.fillColor ?? NOTATION_DEFAULTS.fillColor,
    lineColor,
    fontColor: said.fontColor ?? lineColor,
    borderStyle: said.borderStyle ?? 'SolidLine',
  };
  if (!asIcon) return look;
  const { textPosition: _position, ...under } = look;
  const forIcon = said.renderingMode === 'IconCentric' ? said : {};
  return { ...under, textAlignment: forIcon.textAlignment ?? 'center', ...(forIcon.textPosition ? { textPosition: forIcon.textPosition } : {}) };
}

/**
 * How a line is drawn where it sets nothing: its notation's colour, width and
 * font — a line from a note's own grey — its name in its notation's text
 * colour, else its line colour.
 */
export function lineDefaults(notation: object | undefined): Appearance {
  const said = lookOf(notation);
  const colour = said.lineColor ?? NOTATION_DEFAULTS.lineColor;
  return { ...BASE, labelAnchor: 'middle', ...said, lineColor: colour, fontColor: said.fontColor ?? colour };
}

/** The look a figure's info carries — and the style it is based on (core-vis 0.11). */
export function appearanceOfFigure(figure: Appearance): Appearance {
  const own: Record<string, unknown> = {};
  for (const key of STYLE_KEYS) if (figure[key] !== undefined) own[key] = figure[key];
  return own as Appearance;
}
