/**
 * Whether the canvas draws what is in a model's overlays — annotations: notes, shapes and lines drawn over a diagram
 * to present it, and the highlights laid over its elements and lines (core-vis 0.13): the canvas toolbar's
 * *Annotations* switch (AL-3). On by default, so that nobody edits a diagram without seeing the notes that point into
 * it, and remembered per browser, as *Notation only* is (`notation-only.ts`). Whether an overlay is shown is each
 * person's choice and never in the model.
 */

/** localStorage key of the setting. */
const ANNOTATIONS_KEY = 'la-gram:canvas-annotations';

/** Whether annotations are drawn; on when nothing is remembered or storage is unavailable. */
export function annotationsShown(): boolean {
  try {
    return globalThis.localStorage?.getItem(ANNOTATIONS_KEY) !== 'false';
  } catch {
    return true;
  }
}

/** Remember the setting. */
export function rememberAnnotationsShown(shown: boolean): void {
  try {
    globalThis.localStorage?.setItem(ANNOTATIONS_KEY, String(shown));
  } catch {
    /* not remembered: fine */
  }
}
