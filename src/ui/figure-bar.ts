/**
 * The canvas toolbar's row of figures — groups, notes and core-vis shapes,
 * drawing with no model element behind it — and whether it is open: closed by
 * default, remembered per browser, as the "Relationship names" switch is
 * (`relationship-names.ts`).
 */

import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import type { FigureColours, FigureKind } from '@linked.archi/kernel/model-manager/interfaces.js';
import type { Appearance } from '@linked.archi/kernel/model-manager/appearance.js';
import { HIGHLIGHTER_LOOK } from './canvas/annotating.js';

/** A figure made with a look of its own — and a size — from the start: the highlighter (AL-6). */
export interface FigurePreset {
  /** Its name, for its button. */
  name: string;
  look: Readonly<Appearance>;
  size?: { width: number; height: number };
}

/** A figure the toolbar offers. */
export interface FigureChoice {
  kind: FigureKind;
  /** A shape's core-vis shape type (`arch-vis:Ellipse`). */
  shapeType?: string;
  label: string;
  /** Made with this look and size: a preset of the shape (AL-6). */
  preset?: FigurePreset;
}

/**
 * The highlighter (AL-6): a rectangle with a translucent fill and no outline, wide and low as a line of text, so that
 * part of a diagram, or a line of a note, is marked without changing what is under it. It needs no term of its own.
 */
export const HIGHLIGHTER: FigurePreset = { name: 'Highlighter', look: HIGHLIGHTER_LOOK, size: { width: 160, height: 28 } };

const VIS = NAMESPACES['arch-vis'];

/** The toolbar's figures, in order: a group, a note, the highlighter, then the shapes every renderer draws natively. */
export const FIGURE_CHOICES: readonly FigureChoice[] = [
  { kind: 'group', label: 'Group' },
  { kind: 'note', label: 'Note' },
  { kind: 'shape', shapeType: VIS + 'Rectangle', label: 'Highlighter', preset: HIGHLIGHTER },
  { kind: 'shape', shapeType: VIS + 'Rectangle', label: 'Rectangle' },
  { kind: 'shape', shapeType: VIS + 'RoundedRectangle', label: 'Rounded rectangle' },
  { kind: 'shape', shapeType: VIS + 'Ellipse', label: 'Ellipse' },
  { kind: 'shape', shapeType: VIS + 'Circle', label: 'Circle' },
  { kind: 'shape', shapeType: VIS + 'Diamond', label: 'Diamond' },
  { kind: 'shape', shapeType: VIS + 'Hexagon', label: 'Hexagon' },
  { kind: 'shape', shapeType: VIS + 'Octagon', label: 'Octagon' },
  { kind: 'shape', shapeType: VIS + 'Parallelogram', label: 'Parallelogram' },
];

/**
 * How a figure is drawn when it says nothing of its colours: neutral, so the
 * model's elements stand out — a group grey, a shape white, a note yellow, a
 * reference to another view blue-grey.
 */
export const FIGURE_DEFAULT_COLOURS: Record<FigureKind, Required<FigureColours>> = {
  group: { fillColor: '#f1f3f4', lineColor: '#8a9399', fontColor: '#202124' },
  shape: { fillColor: '#ffffff', lineColor: '#5f6368', fontColor: '#202124' },
  note: { fillColor: '#fff7b3', lineColor: '#d4b106', fontColor: '#202124' },
  reference: { fillColor: '#dcebeb', lineColor: '#5c5c5c', fontColor: '#202124' },
};

/** A figure's colours: its own, else its kind's default. */
export function figureColours(figure: FigureColours & { kind: FigureKind }): Required<FigureColours> {
  const defaults = FIGURE_DEFAULT_COLOURS[figure.kind];
  return {
    fillColor: figure.fillColor ?? defaults.fillColor,
    lineColor: figure.lineColor ?? defaults.lineColor,
    fontColor: figure.fontColor ?? defaults.fontColor,
  };
}

/** A CSS colour as `#rrggbb`, what a colour picker shows (`model-manager/appearance.ts`). */
export { hexColour } from '@linked.archi/kernel/model-manager/appearance.js';

/** localStorage key of the setting. */
const FIGURE_BAR_KEY = 'la-gram:canvas-figures';

/** Whether the row of figures is open; closed when nothing is remembered or storage is unavailable. */
export function figureBarOpen(): boolean {
  try {
    return globalThis.localStorage?.getItem(FIGURE_BAR_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Remember the setting. */
export function rememberFigureBarOpen(open: boolean): void {
  try {
    globalThis.localStorage?.setItem(FIGURE_BAR_KEY, String(open));
  } catch {
    /* not remembered: fine */
  }
}
