/**
 * What the Metamodels menu offers (Req 19.8, key design decision 68): la-gram's own choice, by the bundled catalogue's
 * entries; a user's choices over it, kept where they differ from the default.
 */
import { describe, it, expect } from 'vitest';
import { loadCatalogue } from '@linked.archi/kernel/metamodel-manager/catalogue.js';
import { BundledAssetSource } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import { DEFAULT_OFFERED_METAMODELS, choicesAfter, isOffered, offeredByDefault } from '../offered-metamodels.js';

describe('la-gram’s own choice', () => {
  it('is fourteen of the bundled catalogue’s entries, by name and section', async () => {
    const entries = (await loadCatalogue(new BundledAssetSource()))!;
    const byIri = new Map(entries.map((e) => [e.iri, e]));
    // Each one the catalogue has: a renamed or mistyped IRI would leave it out of the menu.
    for (const iri of DEFAULT_OFFERED_METAMODELS) expect(byIri.has(iri), iri).toBe(true);
    expect(DEFAULT_OFFERED_METAMODELS.map((iri) => [byIri.get(iri)!.kind, byIri.get(iri)!.label])).toEqual([
      ['language', 'ArchiMate 4.0'],
      ['language', 'ArchiMate 3.2'],
      ['language', 'C4 Model'],
      ['language', 'EDGY 23'],
      ['language', 'UML 2.5.1'],
      ['framework', 'ADMIT'],
      ['framework', 'ATAM'],
      ['framework', 'DoDAF 2.02'],
      ['framework', 'EA on a Page'],
      ['framework', 'TOGAF'],
      ['framework', 'UAF 1.2'],
      ['extension', 'Architecture Decisions'],
      ['extension', 'Architecture Processes'],
      ['extension', 'Reference Architecture'],
    ]);
    // The rest are in the catalogue, not offered until asked for.
    expect(entries.filter((e) => !offeredByDefault(e.iri, DEFAULT_OFFERED_METAMODELS)).map((e) => e.label)).toContain('Basic');
  });
});

describe('a user’s choices over the default', () => {
  const A = 'https://example.org/a/metamodel#A';
  const B = 'https://example.org/b/metamodel#B';
  const C = 'https://example.org/c/metamodel#C';

  it('a choice wins over the default, either way; no choice, the default — every entry, or those listed', () => {
    expect(isOffered(A, [A], { shown: [], hidden: [] })).toBe(true);
    expect(isOffered(B, [A], { shown: [], hidden: [] })).toBe(false);
    expect(isOffered(B, [A], { shown: [B], hidden: [] })).toBe(true);
    expect(isOffered(A, [A], { shown: [], hidden: [A] })).toBe(false);
    expect(isOffered(C, 'all', { shown: [], hidden: [] })).toBe(true);
  });

  it('kept where it differs from the default, and those of entries not listed this time kept as they were', () => {
    const before = { shown: ['https://example.org/offline/metamodel#O'], hidden: [A] };
    // A ticked again (the default: no choice to keep); B ticked (not in the default: shown); C left unticked (the default).
    const after = choicesAfter([A, B, C], (iri) => iri === A || iri === B, [A], before);
    expect(after).toEqual({ shown: ['https://example.org/offline/metamodel#O', B], hidden: [] });
    // Every entry offered by default: one unticked is hidden.
    expect(choicesAfter([A, B], (iri) => iri === A, 'all', { shown: [], hidden: [] })).toEqual({ shown: [], hidden: [B] });
  });
});
