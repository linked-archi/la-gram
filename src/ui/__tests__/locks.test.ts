import { describe, it, expect } from 'vitest';
import { DataFactory } from 'n3';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { relationshipKey } from '../canvas/relationship-resolution.js';
import {
  NO_LOCKS,
  heldAmong,
  heldAmongDeleted,
  locksOf,
  refusal,
  whoHas,
  withContents,
  withContentsAndLines,
  type Drawn,
  type Locks,
} from '../locks.js';

const { namedNode, literal, quad } = DataFactory;

const EX = 'https://example.org/model/';
const billing = `${EX}billing`;
const orders = `${EX}orders`;
const stock = `${EX}stock`;
const serves = `${EX}serves-1`;
const overview = `${EX}overview`;

/** The locks of a room in which each person has these things selected. */
const selectedBy = (people: Record<string, string[]>): Locks =>
  locksOf(Object.entries(people).map(([name, selection]) => ({ user: { name }, selection })));

describe('locksOf', () => {
  it('names the people who have something selected, and the people who have a view open', () => {
    const locks = locksOf([
      { user: { name: 'Ana' }, viewIri: overview, selection: [billing, orders] },
      { user: { name: 'Ben' }, viewIri: overview, selection: [billing] },
    ]);
    expect([...locks.selected]).toEqual([
      [billing, ['Ana', 'Ben']],
      [orders, ['Ana']],
    ]);
    expect([...locks.open]).toEqual([[overview, ['Ana', 'Ben']]]);
  });

  it('names a person once who is in the room with two windows', () => {
    const locks = locksOf([
      { user: { name: 'Ana' }, viewIri: overview, selection: [billing] },
      { user: { name: 'Ana' }, viewIri: overview, selection: [billing] },
    ]);
    expect(locks.selected.get(billing)).toEqual(['Ana']);
    expect(locks.open.get(overview)).toEqual(['Ana']);
  });

  it('calls a person Somebody who has published no name, and reads a person who has published nothing else', () => {
    const locks = locksOf([{ user: { name: '  ' }, selection: [billing] }, { selection: [orders] }, { user: { name: 'Ben' } }]);
    expect(locks.selected.get(billing)).toEqual(['Somebody']);
    expect(locks.selected.get(orders)).toEqual(['Somebody']);
    expect(locks.open.size).toBe(0);
  });

  it('gives no locks for a room with nobody else in it', () => {
    expect(locksOf([])).toEqual(NO_LOCKS);
  });
});

describe('heldAmong', () => {
  const locks = selectedBy({ Ana: [billing, stock], Ben: [stock] });

  it('returns what somebody else has selected, in the order asked, each once', () => {
    expect(heldAmong(locks, [orders, stock, undefined, billing, stock])).toEqual([
      { iri: stock, by: ['Ana', 'Ben'] },
      { iri: billing, by: ['Ana'] },
    ]);
  });

  it('returns nothing where nothing asked about is selected by somebody else, or nobody holds anything', () => {
    expect(heldAmong(locks, [orders])).toEqual([]);
    expect(heldAmong(NO_LOCKS, [billing])).toEqual([]);
  });
});

describe('heldAmongDeleted', () => {
  const type = namedNode(IRI.rdfType);
  const a = (subject: string, cls: string) => quad(namedNode(subject), type, namedNode(`${EX}${cls}`));
  const says = (subject: string, predicate: string, object: string) => quad(namedNode(subject), namedNode(`${EX}${predicate}`), namedNode(object));
  /** What deleting Billing removes: Billing, its relationship from Orders, and what Orders says about Billing. */
  const deletingBilling = [
    a(billing, 'Component'),
    quad(namedNode(billing), namedNode(`${EX}name`), literal('Billing')),
    a(serves, 'Serving'),
    says(serves, 'source', orders),
    says(serves, 'target', billing),
    says(orders, 'servesDirectly', billing),
  ];

  it('returns a relationship that goes with a deleted element', () => {
    expect(heldAmongDeleted(selectedBy({ Ana: [serves] }), deletingBilling)).toEqual([{ iri: serves, by: ['Ana'] }]);
  });

  it('returns the deleted element itself', () => {
    expect(heldAmongDeleted(selectedBy({ Ana: [billing] }), deletingBilling)).toEqual([{ iri: billing, by: ['Ana'] }]);
  });

  it('leaves out a neighbour that only loses a statement about what is deleted', () => {
    expect(heldAmongDeleted(selectedBy({ Ana: [orders] }), deletingBilling)).toEqual([]);
  });

  it('returns a relationship without a resource of its own when one of its ends is deleted', () => {
    const toBilling = relationshipKey(orders, billing, `${EX}Serving`);
    const fromBilling = relationshipKey(billing, stock, `${EX}Serving`);
    const elsewhere = relationshipKey(orders, stock, `${EX}Serving`);
    const held = heldAmongDeleted(selectedBy({ Ana: [toBilling, elsewhere], Ben: [fromBilling] }), deletingBilling);
    expect(held.map((one) => one.iri).sort()).toEqual([fromBilling, toBilling].sort());
  });

  it('returns nothing where nobody holds anything', () => {
    expect(heldAmongDeleted(NO_LOCKS, deletingBilling)).toEqual([]);
  });
});

describe('what an action takes along', () => {
  const box = (iri: string, more: Partial<Drawn> = {}): Drawn => ({ businessObject: { iri }, ...more });
  const line = (iri: string, more: Partial<Drawn> = {}): Drawn => ({ businessObject: { iri }, waypoints: [], ...more });

  it('counts what is drawn inside a moved placement, at any depth, and leaves the lines out', () => {
    const inner = box(stock);
    const group = box(orders, { children: [box(billing, { children: [inner] }), line(serves)] });
    expect(withContents([group, line(`${EX}other-line`)])).toEqual([orders, billing, stock]);
  });

  it('counts the contents of a deleted placement and every line that ends on one of them', () => {
    const onLine = line(`${EX}on-the-line`);
    const toBilling = line(serves, { incoming: [onLine] });
    const group = box(orders, { children: [box(billing, { incoming: [toBilling], outgoing: [line(`${EX}from-billing`)] })] });
    expect(withContentsAndLines([group])).toEqual([orders, billing, serves, `${EX}on-the-line`, `${EX}from-billing`]);
  });

  it('counts a deleted line with the lines that end on it', () => {
    const onLine = line(`${EX}on-the-line`);
    expect(withContentsAndLines([line(serves, { incoming: [onLine] })])).toEqual([serves, `${EX}on-the-line`]);
  });

  it('visits each drawn thing once, also where two of them name each other', () => {
    const a: { businessObject: { iri: string }; children: Drawn[]; outgoing: Drawn[] } = { businessObject: { iri: billing }, children: [], outgoing: [] };
    const loop: Drawn = { businessObject: { iri: serves }, waypoints: [], incoming: [a] };
    a.outgoing.push(loop);
    a.children.push(a);
    expect(withContentsAndLines([a, a])).toEqual([billing, serves]);
    expect(withContents([a, a])).toEqual([billing]);
  });
});

describe('refusal', () => {
  const names: Record<string, string> = { [billing]: 'Billing', [orders]: 'Orders', [stock]: 'Stock' };
  const nameOf = (iri: string): string | undefined => names[iri];

  it('says who has what selected', () => {
    expect(refusal([{ iri: billing, by: ['Ana'] }], nameOf)).toBe('Ana has "Billing" selected.');
  });

  it('names the first thing and counts the others', () => {
    const held = [{ iri: billing, by: ['Ana'] }, { iri: orders, by: ['Ana'] }, { iri: stock, by: ['Ana'] }];
    expect(refusal(held.slice(0, 2), nameOf)).toBe('Ana has "Billing" and 1 other selected.');
    expect(refusal(held, nameOf)).toBe('Ana has "Billing" and 2 others selected.');
  });

  it('names everybody who holds one of them, each once', () => {
    const held = [{ iri: billing, by: ['Ana', 'Ben'] }, { iri: orders, by: ['Ben', 'Chen'] }];
    expect(refusal(held, nameOf)).toBe('Ana, Ben and Chen have "Billing" and 1 other selected.');
  });

  it('names the first thing that has a name', () => {
    const held = [{ iri: serves, by: ['Ana'] }, { iri: orders, by: ['Ana'] }];
    expect(refusal(held, nameOf)).toBe('Ana has "Orders" and 1 other selected.');
  });

  it('says that something is selected where none of them has a name', () => {
    expect(refusal([{ iri: serves, by: ['Ana'] }], nameOf)).toBe('Ana has something selected that this would change.');
    expect(refusal([{ iri: serves, by: ['Ana'] }, { iri: overview, by: ['Ben'] }], nameOf)).toBe(
      'Ana and Ben have 2 things selected that this would change.',
    );
  });
});

describe('whoHas', () => {
  it('starts a sentence about one person, two, three and more', () => {
    expect(whoHas(['Ana'])).toBe('Ana has');
    expect(whoHas(['Ana', 'Ben'])).toBe('Ana and Ben have');
    expect(whoHas(['Ana', 'Ben', 'Chen'])).toBe('Ana, Ben and Chen have');
    expect(whoHas(['Ana', 'Ben', 'Chen', 'Dee', 'Eli'])).toBe('Ana, Ben and 3 others have');
  });
});
