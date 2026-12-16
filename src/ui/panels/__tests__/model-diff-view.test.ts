// @vitest-environment jsdom
/**
 * The changes by element as the History tab shows them (`model-diff-view`): a concept is typed, and one without a name
 * named, by its type as the model's list has it — never by a class it is typed with beside its own, where the words
 * give the classes above a type (Req 2.28). And a concept the comparison is opened at has its row first, marked
 * (Req 18.33).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Parser } from 'n3';
import type { Quad } from '@rdfjs/types';
import { diffByElement } from '@linked.archi/kernel/model-manager/model-diff.js';
import type { DiffWords } from '@linked.archi/kernel/model-manager/model-diff-text.js';
import { snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import '../model-diff-view.js';
import { MAX_DIFF_CONCEPTS, type ModelDiffView } from '../model-diff-view.js';

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const ARCH = 'https://meta.linked.archi/core#';
const K = 'https://example.org/depot/kinds#';
const D = 'https://example.org/la/model/depot/';

/** A depot whose concepts are each typed with a class of the model's own beside their type; its IRI sorts first. */
const DEPOT = snapshotOf(
  new Parser().parse(readFileSync(join(__dirname, '../../../__tests__/fixtures/class-beside-type.ttl'), 'utf8')) as unknown as Quad[],
);

/** The classes above each type, as ArchiMate 4 and the model have them: the class beside is under the most. */
const ABOVE: Record<string, string[]> = {
  [AM4 + 'Equipment']: [AM4 + 'Equipment', AM4 + 'TechnologyDomainElement', ARCH + 'Element'],
  [AM4 + 'Facility']: [AM4 + 'Facility', AM4 + 'TechnologyDomainElement', ARCH + 'Element'],
  [AM4 + 'Process']: [AM4 + 'Process', AM4 + 'CommonDomainElement', ARCH + 'Element'],
  [AM4 + 'Assignment']: [AM4 + 'Assignment', ARCH + 'QualifiedRelationship'],
  [K + 'Inspected']: [K + 'Inspected', ...['Checked', 'Dated', 'Signed', 'Filed', 'Stamped', 'Listed', 'Kept'].map((c) => K + c)],
};
const WORDS: DiffWords = {
  typeName: (iri) => iri.slice(iri.lastIndexOf('#') + 1),
  propertyName: (iri) => iri.slice(iri.lastIndexOf('#') + 1),
  classesAbove: (iri) => ABOVE[iri] ?? [iri],
};

async function shown(words: DiffWords): Promise<Map<string, { name: string; type: string | undefined; ends: string | undefined }>> {
  const view = document.createElement('model-diff-view') as ModelDiffView;
  view.diff = diffByElement([], DEPOT);
  view.words = words;
  document.body.append(view);
  await view.updateComplete;
  const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() || undefined;
  return new Map(
    [...view.shadowRoot!.querySelectorAll<HTMLElement>('li.change')].map((li) => [
      li.dataset['subject']!,
      { name: text(li.querySelector('.name'))!, type: text(li.querySelector('.type')), ends: text(li.querySelector('.ends')) },
    ]),
  );
}

afterEach(() => document.body.replaceChildren());

describe('the changes by element, for a concept typed with a class beside its type (Req 2.28)', () => {
  it('types an element by its type, and names a relationship without a name by its class', async () => {
    const rows = await shown(WORDS);
    expect(rows.get(D + 'element/scanner')).toEqual({ name: 'Scanner', type: 'Equipment', ends: undefined });
    expect(rows.get(D + 'element/hall')).toEqual({ name: 'Sorting hall', type: 'Facility', ends: undefined });
    expect(rows.get(D + 'element/sorting')).toEqual({ name: 'Sort parcels', type: 'Process', ends: undefined });
    expect(rows.get(D + 'relationship/scans')).toEqual({ name: 'Assignment', type: undefined, ends: 'Scanner → Sort parcels' });
  });
});

describe('a comparison opened at a concept (Req 18.33)', () => {
  const subjects = (view: ModelDiffView) => [...view.shadowRoot!.querySelectorAll<HTMLElement>('li.change')].map((li) => li.dataset['subject']!);

  it('has that concept’s row first, marked, and the others after it as they were; without one, or one the comparison has not, as it was', async () => {
    const view = document.createElement('model-diff-view') as ModelDiffView;
    view.diff = diffByElement([], DEPOT);
    view.words = WORDS;
    document.body.append(view);
    await view.updateComplete;
    const order = subjects(view);
    const last = order.at(-1)!;
    expect(order.length).toBeGreaterThan(2);
    expect(view.shadowRoot!.querySelector('li.opened-at')).toBeNull();

    view.openedAt = last;
    await view.updateComplete;
    expect(subjects(view)).toEqual([last, ...order.slice(0, -1)]);
    expect([...view.shadowRoot!.querySelectorAll<HTMLElement>('li.opened-at')].map((li) => li.dataset['subject'])).toEqual([last]);

    view.openedAt = 'https://example.org/la/model/depot/element/none';
    await view.updateComplete;
    expect(subjects(view)).toEqual(order);
    expect(view.shadowRoot!.querySelector('li.opened-at')).toBeNull();
  });

  it('is there however many concepts the comparison has: past those shown, it is still first', async () => {
    const LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
    const many = Array.from({ length: MAX_DIFF_CONCEPTS + 20 }, (_, i) => `<https://example.org/m/e${String(i).padStart(4, '0')}> <${LABEL}> "E ${i}"@en .`);
    const view = document.createElement('model-diff-view') as ModelDiffView;
    view.diff = diffByElement([], many);
    const lastOfAll = view.diff.changes.at(-1)!.subject;
    document.body.append(view);
    await view.updateComplete;
    expect(subjects(view)).toHaveLength(MAX_DIFF_CONCEPTS);
    expect(subjects(view)).not.toContain(lastOfAll);

    view.openedAt = lastOfAll;
    await view.updateComplete;
    expect(subjects(view)).toHaveLength(MAX_DIFF_CONCEPTS);
    expect(subjects(view)[0]).toBe(lastOfAll);
    expect(view.shadowRoot!.querySelector('.more')?.textContent).toContain('and 20 more');
  });
});
