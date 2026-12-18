/**
 * Which of a concept's statements are its properties: those the Properties tab lists, which the model tree's filter
 * offers (Req 10.20) and a catalog shows as its columns (Req 12.5).
 *
 * Left out: its type and its model, shown otherwise; what the tab leaves out ({@link HIDDEN_FIELDS}); its provenance,
 * recorded, not edited, and shown apart, read-only (Req 9.16); and, of its links, the way to each relationship it is
 * the source of (`am4:qualifiedServing`, core's `arch:hasQualifiedRelationship`) and a relationship stated from it
 * (`am4:serves`), which its Analysis tab lists.
 */

import type { Quad } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { IRI, T, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';

/**
 * Not listed: the views a concept is in are in the toolbar and under "Appears in views", so an `arch:inView` row per
 * view repeats them; a relationship's `rdf:reifies`, which la-gram keeps in step with its ends and type. A SKOS-XL
 * name's link and a picture's: the names and pictures for each presentation are shown as such (Names by presentation,
 * Pictures by presentation). An element's own look and the style sets a model uses are its look, shown in the
 * Appearance tab (core-vis 0.11).
 */
export const HIDDEN_FIELDS: ReadonlySet<string> = new Set([
  NAMESPACES.arch + 'inView',
  NAMESPACES.rdf + 'reifies',
  'http://www.w3.org/2008/05/skos-xl#altLabel',
  NAMESPACES.arch + 'prefVisNotation',
  NAMESPACES.arch + 'altVisNotation',
  NAMESPACES['arch-vis'] + 'conceptStyle',
  NAMESPACES['arch-vis'] + 'usesStyleSet',
]);

/** Never a property: a concept's type and its model, and what the Properties tab leaves out. */
const LEFT_OUT: ReadonlySet<string> = new Set([NAMESPACES.rdf + 'type', IRI.inModel, ...HIDDEN_FIELDS]);

/** Whether a statement by `predicate` is no property of its subject, whatever its value: one left out, or provenance. */
export function isNoProperty(predicate: string): boolean {
  return LEFT_OUT.has(predicate) || predicate.startsWith(NAMESPACES.prov);
}

/**
 * Which of `quads`, the model's statements (`modelQuads`), are a property of their subject. A link to a relationship
 * is known by the metamodels' `arch:unqualifiedForm` — of the predicate leading to it, or naming the one stating it —
 * and the way to it by the relationship's `arch:source` too, so that a converter's or a mapping's own name for it is
 * left out as well.
 */
export function propertyStatements(store: RdfStore, quads: readonly Quad[]): (q: Quad) => boolean {
  // A relationship's source: what leads to it from there is no property of the source.
  const sources = new Map<string, string>();
  for (const q of quads) if (q.predicate.value === IRI.source) sources.set(q.subject.value, q.object.value);
  const leadsToRelationship = cached((predicate) => isQualifiedPredicate(store, predicate));
  const statesRelationship = cached((predicate) => store.getQuads(null, T.unqualifiedForm, nn(predicate)).length > 0);
  return (q) => {
    const predicate = q.predicate.value;
    if (isNoProperty(predicate)) return false;
    if (q.object.termType !== 'NamedNode') return true;
    return !(leadsToRelationship(predicate) || sources.get(q.object.value) === q.subject.value || statesRelationship(predicate));
  };
}

/** `test`, answered once for each predicate. */
function cached(test: (predicate: string) => boolean): (predicate: string) => boolean {
  const known = new Map<string, boolean>();
  return (predicate) => {
    let answer = known.get(predicate);
    if (answer === undefined) known.set(predicate, (answer = test(predicate)));
    return answer;
  };
}
