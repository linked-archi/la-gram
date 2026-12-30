// @vitest-environment jsdom

/** The review of a CSV file before it is imported (Req 12.9, 12.12): what it lists, and the texts that count it. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImportPlan, ListedElement, NotUsed, PlannedEdit } from '../../../csv/import-plan.js';
import { changesAnything, importedMessage, planSummary, type CsvReview } from '../csv-review.js';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const edit = (row: number, element: string, now: string, after: string): PlannedEdit => ({
  row,
  element,
  property: 'Cost center',
  now,
  after,
  detail: { elementIri: `https://example.org/m/${element}`, predicate: 'https://example.org/ns#costCenter', value: after },
});
const joins = (row: number, name: string): ListedElement => ({ row, iri: `https://example.org/m/${name}`, name, type: 'Application Component' });
const unused = (what: NotUsed['what'], text: string): NotUsed => ({ what, text });
const NOTHING: ImportPlan = { listed: [], edits: [], notUsed: [] };

/** Shows the review of a plan. */
const shown = async (plan: Partial<ImportPlan>): Promise<CsvReview> => {
  const review = document.createElement('csv-review');
  review.plan = { ...NOTHING, ...plan };
  document.body.append(review);
  await review.updateComplete;
  return review;
};
const all = (review: CsvReview, selector: string) => [...review.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const texts = (review: CsvReview, selector: string) => all(review, selector).map((each) => each.textContent!.trim());

describe('the counts of a review', () => {
  it('say what changes, and how much of the file is not used', () => {
    const edits = [edit(2, 'shop', '1', '2'), edit(2, 'shop', '3', '4'), edit(3, 'till', '', '5')];
    const notUsed = [unused('column', 'A'), unused('row', 'B'), unused('row', 'C'), unused('cell', 'D')];
    expect(planSummary({ edits, listed: [joins(4, 'stock'), joins(5, 'desk')], notUsed })).toEqual([
      '3 values change in 2 elements, and 2 elements join the catalog.',
      '1 column, 2 rows and 1 cell are not used.',
    ]);
    expect(planSummary({ edits: [edit(2, 'shop', '1', '2')], listed: [], notUsed: [unused('cell', 'D')] })).toEqual([
      '1 value changes in 1 element.',
      '1 cell is not used.',
    ]);
    expect(planSummary({ ...NOTHING, listed: [joins(4, 'stock')] })).toEqual(['1 element joins the catalog.']);
    const many = Array.from({ length: 1200 }, (_, i) => edit(i + 2, `e${i}`, '', 'x'));
    expect(planSummary({ ...NOTHING, edits: many })).toEqual(['1,200 values change in 1,200 elements.']);
  });

  it('say that nothing differs only if the whole file was compared', () => {
    expect(planSummary(NOTHING)).toEqual(['Nothing in this file differs from the model.']);
    expect(planSummary({ ...NOTHING, notUsed: [unused('row', 'B')] })).toEqual(['An import of this file would change nothing.', '1 row is not used.']);
    expect([NOTHING, { ...NOTHING, notUsed: [unused('row', 'B')] }, { ...NOTHING, listed: [joins(2, 'shop')] }].map(changesAnything)).toEqual([false, false, true]);
  });

  it('say what an import has done', () => {
    const edits = [edit(2, 'shop', '1', '2'), edit(3, 'till', '', '5')];
    expect(importedMessage('a.csv', { ...NOTHING, edits })).toBe('a.csv: 2 values changed in 2 elements.');
    expect(importedMessage('a.csv', { ...NOTHING, edits: edits.slice(0, 1) })).toBe('a.csv: 1 value changed in 1 element.');
    expect(importedMessage('a.csv', { edits, listed: [joins(4, 'stock')], notUsed: [unused('row', 'B'), unused('cell', 'D')] })).toBe(
      'a.csv: 2 values changed in 2 elements, 1 element added to the catalog. 1 row and 1 cell were not used.',
    );
    expect(importedMessage('a.csv', { ...NOTHING, listed: [joins(4, 'stock')], notUsed: [unused('row', 'B')] })).toBe(
      'a.csv: 1 element added to the catalog. 1 row was not used.',
    );
  });
});

describe('the review of a CSV file', () => {
  it('lists the changed values, the elements that join the catalog, and what is not used, each with its row', async () => {
    const review = await shown({
      edits: [edit(2, 'shop', '4711', '4712')],
      listed: [joins(4, 'stock')],
      notUsed: [unused('row', 'Row 5: it has no name.')],
    });
    expect(texts(review, 'summary')).toEqual(['Changed values (1)', 'Elements that join the catalog (1)', 'Not used (1)']);
    expect(texts(review, 'th')).toEqual(['Row', 'Element', 'Property', 'Now', 'After', 'Row', 'Element', 'Type']);
    // The numbers of the rows are in a narrow column.
    expect(texts(review, 'th.row')).toEqual(['Row', 'Row']);
    expect(texts(review, 'td')).toEqual(['2', 'shop', 'Cost center', '4711', '4712', '4', 'stock', 'Application Component']);
    expect(texts(review, 'li')).toEqual(['Row 5: it has no name.']);
    // What changes and what is not used are open. A long list of elements in between is closed.
    expect(all(review, 'details').map((part) => part.hasAttribute('open'))).toEqual([true, false, true]);
    expect(all(await shown({ listed: [joins(4, 'stock')] }), 'details').map((part) => part.hasAttribute('open'))).toEqual([true]);
  });

  it('shows a space at the end of a value, which cannot be seen otherwise', async () => {
    const review = await shown({ edits: [edit(2, 'shop', 'gold ', 'gold'), edit(3, 'till', 'gold ', 'silver')] });
    expect(texts(review, 'tbody tr').map((row) => row.replace(/\s+/g, ' '))).toEqual([
      expect.stringContaining('“gold ”“gold”'),
      expect.stringContaining('gold silver'),
    ]);
  });

  it('shows the first lines of a long list and how many follow, and copies all of them', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const lines = Array.from({ length: 1500 }, (_, i) => `Row ${i + 2}: it has no name.`);
    const reviewOf = (texts: string[]) => shown({ notUsed: texts.map((text) => unused('row', text)) });
    const review = await reviewOf(lines);
    expect(texts(review, 'li')).toEqual(lines.slice(0, 200));
    expect(texts(review, '.more')).toEqual(['… and 1,300 more.']);
    expect(texts(await reviewOf(lines.slice(0, 201)), '.more')).toEqual(['… and 1 more.']);
    expect(texts(await reviewOf(lines.slice(0, 200)), '.more')).toEqual([]);

    all(review, '.copy button')[0]!.click();
    await vi.waitFor(() => expect(texts(review, '[role=status]')).toEqual(['Copied.']));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(lines.join('\n'));
  });

  it('shows the whole list to copy by hand, if the browser does not let la-gram copy it', async () => {
    vi.stubGlobal('navigator', {});
    const review = await shown({ notUsed: [unused('row', 'Row 5: it has no name.'), unused('row', 'Row 6: it has no name.')] });
    all(review, '.copy button')[0]!.click();
    await vi.waitFor(() => expect(texts(review, '[role=status]')).toEqual(['The browser does not allow it. Copy the text below by hand.']));
    const field = review.shadowRoot!.querySelector('textarea')!;
    expect(field.value).toBe('Row 5: it has no name.\nRow 6: it has no name.');
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  });

  it('is a control of the dialog without a value of its own', async () => {
    expect((await shown({})).value).toBe('');
  });
});
