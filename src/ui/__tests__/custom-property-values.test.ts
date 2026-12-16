import { describe, expect, it } from 'vitest';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import {
  addCustomProperty,
  addCustomPropertyValues,
  customPropertiesOf,
  customPropertyValueIri,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import { collectCustomPropertyValue } from '../custom-property-values.js';

const BIKE = 'https://example.org/m/element/bike';

/** A store with one custom property of `BIKE`, of these values: its pair's IRI. */
async function withPair(name: string, first: Parameters<typeof addCustomPropertyValues>[2][number], ...others: Parameters<typeof addCustomPropertyValues>[2]) {
  const store = await OxigraphRdfStore.create();
  const pair = addCustomProperty(store, BIKE, name, first.value, undefined, first.language, first.currency);
  addCustomPropertyValues(store, pair, others);
  return { store, pair };
}

const valuesOf = (store: OxigraphRdfStore) => customPropertiesOf(store, BIKE).map((p) => p.values);
const remove = (store: OxigraphRdfStore, quads: Quad[]) => store.removeQuads(quads);

describe('one value of a custom property that has several (the kernel’s KD-42)', () => {
  it('goes alone: the property keeps its other values', async () => {
    const { store, pair } = await withPair('Tags', { value: 'electric' }, { value: 'city' }, { value: 'cargo' });
    remove(store, collectCustomPropertyValue(store, BIKE, pair, { value: 'city' }));
    expect(valuesOf(store)).toEqual([[{ value: 'cargo' }, { value: 'electric' }]]);
  });

  it('is told from the same text in another language, and in none', async () => {
    const { store, pair } = await withPair('Segment', { value: 'Tourist', language: 'en' }, { value: 'Tourist', language: 'nl' }, { value: 'Tourist' });
    remove(store, collectCustomPropertyValue(store, BIKE, pair, { value: 'Tourist', language: 'NL' }));
    expect(valuesOf(store)).toEqual([[{ value: 'Tourist' }, { value: 'Tourist', language: 'en' }]]);
    remove(store, collectCustomPropertyValue(store, BIKE, pair, { value: 'Tourist' }));
    expect(valuesOf(store)).toEqual([[{ value: 'Tourist', language: 'en' }]]);
  });

  it('takes the part that holds it, where it is an amount in a currency, and leaves the same amount in another', async () => {
    const { store, pair } = await withPair('Day rate', { value: '12.50', currency: 'EUR' }, { value: '12.50', currency: 'USD' }, { value: '12.50' });
    const part = customPropertyValueIri(pair, '12.50', 'EUR');
    const stale = collectCustomPropertyValue(store, BIKE, pair, { value: '12.50', currency: 'EUR' });
    expect(stale.map((q) => q.subject.value).sort()).toEqual([pair, part, part, part].sort());
    remove(store, stale);
    expect(valuesOf(store)).toEqual([[{ value: '12.50' }, { value: '12.50', currency: 'USD' }]]);
    expect(store.getQuads(null, null, null).some((q) => q.subject.value === part || q.object.value === part)).toBe(false);
  });

  it('takes nothing where the property does not have it', async () => {
    const { store, pair } = await withPair('Tags', { value: 'electric' }, { value: 'city' });
    expect(collectCustomPropertyValue(store, BIKE, pair, { value: 'cargo' })).toEqual([]);
    expect(collectCustomPropertyValue(store, BIKE, pair, { value: 'city', language: 'en' })).toEqual([]);
    expect(collectCustomPropertyValue(store, BIKE, pair, { value: 'city', currency: 'EUR' })).toEqual([]);
  });

  it('goes with its property where it is the only one, and what is taken put back restores it', async () => {
    const { store, pair } = await withPair('Day rate', { value: '12.50', currency: 'EUR' });
    const before = store.getQuads(null, null, null).length;
    const stale = collectCustomPropertyValue(store, BIKE, pair, { value: '12.50', currency: 'EUR' });
    remove(store, stale);
    expect(store.getQuads(null, null, null)).toHaveLength(0);
    // Undo is the inverse of what was taken.
    store.addQuads(stale);
    expect(store.getQuads(null, null, null)).toHaveLength(before);
    expect(valuesOf(store)).toEqual([[{ value: '12.50', currency: 'EUR' }]]);
  });
});
