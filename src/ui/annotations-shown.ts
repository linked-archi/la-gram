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

/** localStorage key of the overlays that a person has hidden, by IRI, the one hidden last at the end. */
const HIDDEN_KEY = 'la-gram:canvas-annotations-hidden';

/** Number of hidden overlays that are remembered. The one hidden longest ago is forgotten first. */
const HIDDEN_KEPT = 200;

/** What one person sees of the overlays of a model: the *Annotations* switch, and the overlays hidden one by one. */
export interface AnnotationsSeen {
  on: boolean;
  hidden: ReadonlySet<string>;
}

/** Returns what the browser remembers. Every overlay is shown when it remembers nothing. */
export function annotationsSeen(): AnnotationsSeen {
  let hidden: string[] = [];
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(HIDDEN_KEY) ?? '[]');
    if (Array.isArray(kept)) hidden = kept.filter((iri): iri is string => typeof iri === 'string');
  } catch {
    /* unreadable or unavailable: nothing is hidden */
  }
  return { on: annotationsShown(), hidden: new Set(hidden) };
}

/** Remembers what a person sees. */
export function rememberAnnotationsSeen(seen: AnnotationsSeen): void {
  rememberAnnotationsShown(seen.on);
  try {
    globalThis.localStorage?.setItem(HIDDEN_KEY, JSON.stringify([...seen.hidden].slice(-HIDDEN_KEPT)));
  } catch {
    /* not remembered: fine */
  }
}

/** Returns those of `overlays` that are drawn, in the order given. */
export function overlaysSeen(seen: AnnotationsSeen, overlays: readonly string[]): string[] {
  return seen.on ? overlays.filter((overlay) => !seen.hidden.has(overlay)) : [];
}

/**
 * The *Annotations* switch turned on or off. Turned off, no overlay is drawn. Turned on, those are drawn that were drawn
 * before. If that would be none, because each one was hidden by itself, all of them are drawn.
 */
export function annotationsSwitched(seen: AnnotationsSeen, overlays: readonly string[], shown: boolean): AnnotationsSeen {
  if (!shown) return { ...seen, on: false };
  const on = { on: true, hidden: seen.hidden };
  if (overlays.length === 0 || overlaysSeen(on, overlays).length > 0) return on;
  const hidden = new Set(seen.hidden);
  for (const overlay of overlays) hidden.delete(overlay);
  return { on: true, hidden };
}

/**
 * One overlay ticked or cleared in the switch's menu. A tick given while nothing is drawn shows that overlay alone. The
 * last tick cleared switches the annotations off, and the switch brings that overlay back.
 */
export function overlayTicked(seen: AnnotationsSeen, overlays: readonly string[], overlay: string, shown: boolean): AnnotationsSeen {
  const drawn = overlaysSeen(seen, overlays);
  if (drawn.includes(overlay) === shown) return seen;
  const hidden = new Set(seen.hidden);
  if (shown) {
    if (drawn.length === 0) for (const other of overlays) hidden.add(other);
    hidden.delete(overlay);
    return { on: true, hidden };
  }
  if (drawn.length === 1) return { ...seen, on: false };
  hidden.delete(overlay);
  hidden.add(overlay);
  return { on: seen.on, hidden };
}
