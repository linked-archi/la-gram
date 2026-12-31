/**
 * Where what is drawn goes (decision 13 of the annotation layer; AL-1, AL-15): the diagram, or one of the model's
 * overlays (core-vis 0.13), chosen on the canvas toolbar. A model with no overlay offers one by name, *Annotations*,
 * made with the first annotation in the same undoable step — never before, so that a model nobody annotates holds
 * none. *New…* makes another overlay with a name of its own (Req 3.52).
 */

import type { NamedNode } from '@rdfjs/types';
import { DataFactory } from 'n3';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { sortByDrawingOrder } from '@linked.archi/kernel/model-manager';
import type { Appearance } from '@linked.archi/kernel/model-manager/appearance.js';
import type { ClipboardFragment, ClipboardSource } from '@linked.archi/kernel/model-manager/clipboard.js';
import type { LinkInfo } from '@linked.archi/kernel/model-manager/interfaces.js';
import { isOverlay, newOverlayChange, overlaysOf, type OverlayInfo } from '@linked.archi/kernel/model-manager/overlays.js';
import { IRI, T, nn, numberOf, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';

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

/** The value of *New…* in *Draw in*. It is no place to draw in: choosing it makes another overlay. */
export const ANOTHER_OVERLAY = 'urn:la-gram:another-overlay';

/** Number of other overlays up to which the right-click menu has an entry *Move to ‹name›* for each (Req 3.53). */
export const FEW_OVERLAYS = 3;

/** The name of the overlay la-gram makes. */
export const ANNOTATIONS_NAME = 'Annotations';

/**
 * The notice shown when the open model has annotations and the *Annotations* module is off. Without the notice, a
 * user could take annotations that are not drawn for annotations that do not exist (Req 3.50).
 */
export const ANNOTATIONS_OFF =
  'This model has annotations, but they are not drawn because the Annotations module is off. To see them, switch on Annotations in File › Settings… › Modules.';

/** The graph that holds the model. Metamodels are in named graphs. */
const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/**
 * Compares two names in the same way in every browser, whatever its language, because everybody has to see the same
 * overlay on top. Numbers in names are compared as numbers, so *Sprint 2* comes before *Sprint 10*.
 */
const BY_NAME = new Intl.Collator('en', { numeric: true });

/**
 * Returns the overlays of a model in the order in which la-gram lists and draws them: by name, and by IRI where two have
 * the same name. The first one is drawn on top (Req 3.51).
 */
export function overlaysInOrder(store: RdfStore): OverlayInfo[] {
  return overlaysOf(store).sort((a, b) => BY_NAME.compare(a.name, b.name) || (a.iri < b.iri ? -1 : a.iri > b.iri ? 1 : 0));
}

/** Checks whether two overlays would have the same name to a person: spaces around it and capitals make no difference. */
export function sameOverlayName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Returns what an overlay holds, in words, such as *8 annotations and 2 highlights in 3 diagrams*. Returns
 * *nothing yet* for an empty overlay.
 */
export function overlayHolds(store: RdfStore, { iri, members, highlights }: OverlayInfo): string {
  const count = (n: number, word: string) => (n === 0 ? [] : [`${n} ${word}${n === 1 ? '' : 's'}`]);
  const parts = [...count(members, 'annotation'), ...count(highlights, 'highlight')];
  if (parts.length === 0) return 'nothing yet';
  const views = new Set<string>();
  for (const { subject } of store.getQuads(null, T.inOverlay, nn(iri), MODEL_GRAPH)) {
    // A highlight is in the view of the box or the line that it is laid over.
    const laidOver = store.getQuads(subject as NamedNode, T.styleFor, null, MODEL_GRAPH).map((q) => q.object as NamedNode);
    for (const drawn of [subject as NamedNode, ...laidOver]) {
      for (const { object } of store.getQuads(drawn, T.visView, null, MODEL_GRAPH)) views.add(object.value);
    }
  }
  return `${parts.join(' and ')} in ${count(views.size, 'diagram').join('') || 'no diagram'}`;
}

/**
 * Checks whether the model has an annotation or a highlight whose overlay is not in the model. A merge in Git without
 * la-gram's merge driver can leave one, and so can another tool. It is drawn while the *Annotations* switch is on, so
 * that a person sees it and can repair it (Req 3.51).
 */
export function hasLooseAnnotations(store: RdfStore): boolean {
  const named = new Set(store.getQuads(null, T.inOverlay, null, MODEL_GRAPH).map(({ object }) => object.value));
  return [...named].some((overlay) => !isOverlay(store, overlay));
}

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
  const overlays = overlaysInOrder(store);
  if (overlays.length === 0) return [{ value: NEW_OVERLAY, label: ANNOTATIONS_NAME }];
  return overlays.map((overlay) => ({ value: overlay.iri, label: overlay.name }));
}

/**
 * The overlay to put what is drawn now in, for `target` — the chooser's: that overlay while the model has it; else
 * the model's first, by name; else one made now, added to `store`, so that the caller, writing inside a recorded
 * change, makes it in the same step as what it draws. `undefined` for the diagram.
 */
export function overlayToDrawIn(store: RdfStore, modelIri: string | undefined, target: string | undefined): string | undefined {
  const known = overlayToName(store, target);
  if (known !== NEW_OVERLAY) return known;
  const made = newOverlayChange(store, modelIri, ANNOTATIONS_NAME, { fallback: ANNOTATIONS_NAME });
  store.addQuads(made.add);
  return made.iri;
}

/**
 * The overlay a figure or a line would go into now, without making one: as {@link overlayToDrawIn}, but
 * `NEW_OVERLAY` where the model has none yet. `undefined` for the diagram.
 *
 * @param drawn Checks whether an overlay is drawn now. Where `target` is no overlay of the model, the first overlay
 *   that is drawn is taken, so that what is added joins what the person sees. If none is drawn, it is the first of all.
 */
export function overlayToName(
  store: RdfStore,
  target: string | undefined,
  drawn: (overlay: string) => boolean = () => true,
): string | undefined {
  if (!target) return undefined;
  if (target !== NEW_OVERLAY && isOverlay(store, target)) return target;
  const overlays = overlaysInOrder(store);
  return (overlays.find((overlay) => drawn(overlay.iri)) ?? overlays[0])?.iri ?? NEW_OVERLAY;
}

/** The source of a copy that the canvas makes. The canvas adds which lines of the copy it did not draw. */
interface CanvasCopySource extends ClipboardSource {
  /**
   * The lines that are in the copy although the canvas did not draw them when the copy was made: the IRI of each line's
   * overlay, by the IRI of the line. Missing if the canvas drew every line of the copy.
   */
  linesNotDrawn?: Record<string, string>;
}

/**
 * Returns a copy of `fragment` that says which of its lines were not drawn when it was copied. `notDrawn` holds the lines
 * of the view that are in an overlay that the canvas does not draw. Returns `fragment` itself if it has none of them.
 *
 * A copy holds every line between two copied items, whether the canvas draws the line or not. Nobody saw a line that
 * was not drawn, so a paste must not add it to the diagram (Req 3.50). The copy has to say which lines those are,
 * because annotations can be shown or hidden between the copy and the paste. Only lines need this. A note, a shape or
 * a group is copied only if it is selected, or inside something that is, and the canvas then draws it.
 *
 * The kernel writes the source of a copy to the system clipboard and reads all of it back, so a paste in another
 * window knows these lines too.
 */
export function withLinesNotDrawn(fragment: ClipboardFragment, notDrawn: readonly LinkInfo[]): ClipboardFragment {
  const copied = new Set(fragment.links);
  const lines = notDrawn.flatMap((line) => (line.overlay && copied.has(line.linkIri) ? [[line.linkIri, line.overlay] as const] : []));
  if (lines.length === 0) return fragment;
  const source: CanvasCopySource = { ...fragment.source, linesNotDrawn: Object.fromEntries(lines) };
  return { ...fragment, source };
}

/** Returns the overlay of each line that was not drawn when `fragment` was copied, by the IRI of the line. */
function linesNotDrawnIn(fragment: ClipboardFragment): Map<string, string> {
  return new Map(Object.entries((fragment.source as CanvasCopySource).linesNotDrawn ?? {}));
}

/**
 * Returns a copy of `fragment` without the lines that were not drawn when it was copied and whose overlay is not in the
 * model that is pasted into. A paste adds a line to the diagram if the model does not have the line's overlay, and the
 * canvas would then draw a line that nobody saw (Req 3.50).
 *
 * @param hasOverlay Checks whether the model that is pasted into has an overlay.
 */
export function withoutStrayLines(fragment: ClipboardFragment, hasOverlay: (overlay: string) => boolean): ClipboardFragment {
  const notDrawn = linesNotDrawnIn(fragment);
  const stray = (line: string) => notDrawn.has(line) && !hasOverlay(notDrawn.get(line)!);
  return fragment.links.some(stray) ? { ...fragment, links: fragment.links.filter((line) => !stray(line)) } : fragment;
}

/**
 * Returns a copy of `fragment` that a paste adds to the diagram: every node, and every line that was drawn when it was
 * copied. The canvas pastes this copy while the *Annotations* module is off (Req 3.50).
 *
 * The copy leaves out the statements that put these nodes and lines in an overlay. A line that was not drawn when it
 * was copied (see {@link withLinesNotDrawn}) keeps that statement. The paste adds the line to its overlay, so the line
 * is still an annotation and the canvas does not draw it.
 *
 * A highlight stays in its overlay. The statement that names a highlight's overlay is about the highlight's style,
 * not about the node or the line that the highlight is laid over.
 *
 * The copy also keeps each annotation in front of the nodes of the diagram that are pasted with it. The canvas draws
 * an annotation above every node of the diagram. It draws the nodes of the diagram in the order of their drawing
 * orders (`arch-vis:zOrder`), and in the order of their IRIs where two drawing orders are equal. A paste gives every
 * node a new IRI, so a pasted annotation whose drawing order was not higher than that of a node that it covered
 * could be drawn below that node. If a node of the copy is an annotation, every node of the copy therefore gets a
 * new drawing order: first the nodes of the diagram, then the annotations. Within each of these two sets, the nodes
 * are in the order of the drawing orders and the IRIs that they were copied with (`sortByDrawingOrder`). The canvas
 * drew nodes that were in the same place in that order. A copy in which no node is an annotation keeps its drawing
 * orders.
 *
 * A node that is inside another node of the copy gets a new drawing order as well. A paste into another model can
 * leave out the node of an element whose type that model does not define, and the nodes that were inside that node
 * are then pasted directly in the view.
 *
 * `inView` holds the nodes of the view that is pasted into. The first new drawing order is one more than the highest
 * drawing order among those nodes, or 1 if no node of the view has a drawing order above 0. No node of that view
 * then covers a pasted node, so the canvas has no pasted node to bring to the front.
 */
export function asPartOfDiagram(fragment: ClipboardFragment, inView: readonly { zOrder?: number }[]): ClipboardFragment {
  type Statement = ClipboardFragment['quads'][number];
  const nodes = new Set(fragment.nodes);
  const notDrawn = linesNotDrawnIn(fragment);
  const placed = new Set([...fragment.nodes, ...fragment.links.filter((line) => !notDrawn.has(line))]);
  const inOverlay = (quad: Statement) => quad.predicate.value === IRI.inOverlay && placed.has(quad.subject.value);
  const annotations = new Set(fragment.quads.filter(inOverlay).map((quad) => quad.subject.value));
  const quads = fragment.quads.filter((quad) => !inOverlay(quad));
  if (![...nodes].some((node) => annotations.has(node))) return { ...fragment, quads };

  const drawingOrder = (quad: Statement) => quad.predicate.value === IRI.zOrder && nodes.has(quad.subject.value);
  const copied = new Map<string, number | undefined>();
  for (const quad of fragment.quads) if (drawingOrder(quad) && !copied.has(quad.subject.value)) copied.set(quad.subject.value, numberOf(quad.object));
  const asDrawn = (iris: string[]) => sortByDrawingOrder(iris.map((nodeIri) => ({ nodeIri, zOrder: copied.get(nodeIri) })));
  const ordered = [...asDrawn([...nodes].filter((node) => !annotations.has(node))), ...asDrawn([...nodes].filter((node) => annotations.has(node)))];
  const above = inView.reduce((highest, node) => Math.max(highest, node.zOrder ?? 0), 0);
  const integer = nn(NAMESPACES.xsd + 'integer');
  return {
    ...fragment,
    quads: [
      ...quads.filter((quad) => !drawingOrder(quad)),
      ...ordered.map((node, i) => triple(nn(node.nodeIri), T.zOrder, DataFactory.literal(String(above + 1 + i), integer))),
    ],
  };
}
