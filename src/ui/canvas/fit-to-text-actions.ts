/**
 * The three ways to fit a placement to its text (Req 22.13), as the right-click menu and the canvas toolbar's
 * *Fit to text* menu name them: what each changes, and what is said of it.
 */

import type { SizeDimension } from '../../layout/arrange-geometry.js';

export type FitToTextAction = 'fit-text' | 'fit-text-width' | 'fit-text-height';

export const FIT_TO_TEXT_ACTIONS: ReadonlyArray<{ action: FitToTextAction; label: string; dimension: SizeDimension; title: string }> = [
  {
    action: 'fit-text',
    label: 'Fit to text',
    dimension: 'both',
    title: 'Fit to text — wider and taller, in its default proportions, until all of its text shows',
  },
  { action: 'fit-text-width', label: 'Fit width to text', dimension: 'width', title: 'Fit width to text — its height kept' },
  { action: 'fit-text-height', label: 'Fit height to text', dimension: 'height', title: 'Fit height to text — its width kept' },
];

/** The entry that fits `dimension`. */
export function fitToTextAction(dimension: SizeDimension): (typeof FIT_TO_TEXT_ACTIONS)[number] {
  return FIT_TO_TEXT_ACTIONS.find((entry) => entry.dimension === dimension) ?? FIT_TO_TEXT_ACTIONS[0]!;
}
