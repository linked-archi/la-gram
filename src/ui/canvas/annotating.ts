/**
 * Where what is drawn goes (decision 13 of the annotation layer; AL-1, AL-15): the diagram, or one of the model's
 * overlays (core-vis 0.13), chosen on the canvas toolbar. A model with no overlay offers one by name, *Annotations*,
 * made with the first annotation in the same undoable step — never before, so that a model nobody annotates holds
 * none.
 */

import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { Appearance } from '@linked.archi/kernel/model-manager/appearance.js';
import { isOverlay, newOverlayChange, overlaysOf } from '@linked.archi/kernel/model-manager/overlays.js';

/**
 * What *Highlight* gives an element's box or a figure (AL-5): a pale red fill and a red outline — the published
 * overlay example's *To retire* look, a colour no layer of a notation la-gram ships draws with.
 */
export const HIGHLIGHT_BOX: Readonly<Appearance> = { fillColor: '#fce8e6', lineColor: '#d93025' };

/** The colour *Highlight* gives a line (AL-5), with a heavier width ({@link highlightLineWidth}). */
export const HIGHLIGHT_LINE_COLOUR = '#d93025';

/** The width *Highlight* gives a line drawn `drawn` wide: 3, or one more than it is drawn with where that is 3 or more. */
export function highlightLineWidth(drawn: number | undefined): number {
  const width = drawn ?? 1;
  return width < 3 ? 3 : Math.round(width) + 1;
}

/**
 * The highlighter (AL-6): a rectangle with a translucent yellow fill (40 %) and no outline — its line the same yellow,
 * wholly transparent, a line of core-vis being at least one wide — so that what is under it shows through, marked.
 */
export const HIGHLIGHTER_LOOK: Readonly<Appearance> = { fillColor: '#ffeb3b66', lineColor: '#ffeb3b00' };

/** The overlay a model with none is offered: made with the first annotation drawn into it. */
export const NEW_OVERLAY = 'urn:la-gram:new-overlay';

/** The name of the overlay la-gram makes. */
export const ANNOTATIONS_NAME = 'Annotations';

/** One of the places drawing can go, as the chooser lists it. */
export interface DrawingTarget {
  /** An overlay's IRI, or {@link NEW_OVERLAY}. */
  value: string;
  label: string;
}

/**
 * The overlays drawing can go into, besides the diagram: the model's, by name — or, where it has none, the one the
 * first annotation makes.
 */
export function drawingTargetsOf(store: RdfStore): DrawingTarget[] {
  const overlays = overlaysOf(store);
  if (overlays.length === 0) return [{ value: NEW_OVERLAY, label: ANNOTATIONS_NAME }];
  return overlays.map((overlay) => ({ value: overlay.iri, label: overlay.name }));
}

/**
 * The overlay to put what is drawn now in, for `target` — the chooser's: that overlay while the model has it; else
 * the model's first, by name; else one made now, added to `store`, so that the caller, writing inside a recorded
 * change, makes it in the same step as what it draws. `undefined` for the diagram.
 */
export function overlayToDrawIn(store: RdfStore, modelIri: string | undefined, target: string | undefined): string | undefined {
  if (!target) return undefined;
  if (target !== NEW_OVERLAY && isOverlay(store, target)) return target;
  const [first] = overlaysOf(store);
  if (first) return first.iri;
  const made = newOverlayChange(store, modelIri, ANNOTATIONS_NAME, { fallback: ANNOTATIONS_NAME });
  store.addQuads(made.add);
  return made.iri;
}

/**
 * The overlay a figure or a line would go into now, without making one: as {@link overlayToDrawIn}, but
 * `NEW_OVERLAY` where the model has none yet. `undefined` for the diagram.
 */
export function overlayToName(store: RdfStore, target: string | undefined): string | undefined {
  if (!target) return undefined;
  if (target !== NEW_OVERLAY && isOverlay(store, target)) return target;
  return overlaysOf(store)[0]?.iri ?? NEW_OVERLAY;
}
