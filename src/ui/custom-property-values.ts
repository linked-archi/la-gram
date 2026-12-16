/**
 * One value of a custom property that has several (the kernel's KD-42): the Properties tab lists each as a row, and
 * a row's × takes that value away, not the property with its other values.
 */

import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import {
  AMOUNT_CURRENCY,
  PAIR_VALUE,
  collectCustomProperty,
  isCustomPropertyValuePart,
  type CustomPropertyValue,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import { nn } from '@linked.archi/kernel/model-manager/vocabulary.js';

const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/** Which value of a pair: its text, its language and its currency, as `customPropertiesOf` reads them. */
export type PairValue = Pick<CustomPropertyValue, 'value' | 'language' | 'currency'>;

/**
 * The quads that take the value `of` away from the custom property `pairIri` of `owner`: its statement, and the part
 * that holds it where it is an amount in a currency (the kernel's KD-43). The only value a pair has goes with its
 * pair (`collectCustomProperty`), as a row with no other does; a value the pair does not have takes nothing away.
 */
export function collectCustomPropertyValue(store: RdfStore, owner: string, pairIri: string, of: PairValue): Quad[] {
  const said = store.getQuads(nn(pairIri), nn(PAIR_VALUE), null, MODEL_GRAPH);
  if (said.length <= 1) return collectCustomProperty(store, owner, pairIri);
  const language = of.language?.toLowerCase() || undefined;
  const currency = of.currency || undefined;
  const says = (subject: NamedNode, predicate: string, text: string) =>
    store.getQuads(subject, nn(predicate), null, MODEL_GRAPH).some((q) => q.object.value === text);
  const stale = said.find((q) => {
    if (isCustomPropertyValuePart(pairIri, q.object)) {
      const part = q.object as NamedNode;
      return currency !== undefined && says(part, PAIR_VALUE, of.value) && says(part, AMOUNT_CURRENCY, currency);
    }
    return currency === undefined && q.object.value === of.value && ((q.object as { language?: string }).language || undefined) === language;
  });
  if (!stale) return [];
  const part = isCustomPropertyValuePart(pairIri, stale.object) ? store.getQuads(stale.object as NamedNode, null, null, MODEL_GRAPH) : [];
  return [stale, ...part];
}
