/**
 * Finds the diagrams whose shapes have no position (Req 21.9). Converters write such diagrams from sources that give no
 * positions, for example PlantUML. The view manager reads a missing position as 0, so every shape would be drawn at the
 * origin, one over the other.
 */

import { DataFactory } from 'n3';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { NodeInfo, ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { T } from '@linked.archi/kernel/model-manager/vocabulary.js';

/** Keeps the triples of the model itself, which are in the default graph. */
const inModel = <Q extends { graph: { termType: string } }>(quads: readonly Q[]): Q[] => quads.filter((q) => q.graph.termType === 'DefaultGraph');

/**
 * Returns the IRIs of the diagrams that have shapes and no position for any of them.
 *
 * A diagram in which one shape has a position is left out, because somebody has arranged it. Annotations in an overlay
 * do not count, with a position or without.
 */
export function unplacedDiagrams(store: RdfStore, views: ViewManager): string[] {
  const placed = new Set([T.boundsX, T.boundsY].flatMap((p) => inModel(store.getQuads(null, p)).map((q) => q.subject.value)));
  const unplaced = new Set(
    inModel(store.getQuads(null, T.rdfType, T.ArchNode)).map((q) => q.subject.value).filter((node) => !placed.has(node)),
  );
  if (unplaced.size === 0) return [];
  const candidates = new Set(
    inModel(store.getQuads(null, T.visView)).filter((q) => unplaced.has(q.subject.value)).map((q) => q.object.value),
  );
  return [...candidates].filter((viewIri) => {
    if (views.getView(viewIri)?.type !== 'Diagram') return false;
    const shapes = views.getNodes(viewIri).filter((node) => !node.overlay);
    return shapes.length > 0 && shapes.every((node) => !placed.has(node.nodeIri));
  });
}

/** Returns whether the model says how large a shape is. */
export function hasSize(store: RdfStore, node: NodeInfo): boolean {
  const iri = DataFactory.namedNode(node.nodeIri);
  return [T.boundsW, T.boundsH].every((p) => inModel(store.getQuads(iri, p)).length > 0);
}
