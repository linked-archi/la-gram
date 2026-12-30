/** What the headings of a CSV file mean for a catalog (Req 12.9). */

import { describe, expect, it } from 'vitest';
import { DataFactory } from 'n3';
import type { Term } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import type { CatalogColumn, CatalogRow } from '../../ui/views/catalog-rows.js';
import { columnLetter, readHeadings, valuesIn, type HeadingSource, type ImportColumn } from '../import-columns.js';

const { skos, dcterms, rdf, arch } = NAMESPACES;
const X = 'https://example.org/ns#';
const NO_SUCH_PROPERTY = 'neither the loaded metamodels nor the model have a property of this name for these elements';

const property = (predicate: string, label: string): CatalogColumn => ({ predicate, label });
const custom = (customName: string, label = customName): CatalogColumn => ({ predicate: `custom ${customName}`, label, customName });

/** Finds properties in short lists: `table` are the catalog's columns, and `properties` and `customs` the others. */
function source({ table = [], properties = [], customs = [] }: { table?: Array<[CatalogColumn, string?]>; properties?: CatalogColumn[]; customs?: CatalogColumn[] }): HeadingSource {
  const prefixes: Record<string, string> = { skos, dcterms, rdf, arch, x: X };
  const all = [...table.map(([column]) => column), ...properties];
  return {
    table: table.map(([column, mark = '']) => ({ column, mark })),
    columnOf: (predicate) => all.find((column) => column.predicate === predicate) ?? property(predicate, `the property ${predicate}`),
    others: () => ({ properties, custom: customs }),
    iriOf: (text) => {
      const [, prefix, local] = /^(\w+):(\w+)$/.exec(text) ?? [];
      return prefix in prefixes ? prefixes[prefix] + local : /^https?:\/\/\S+$/.test(text) ? text : undefined;
    },
    prefixedNameOf: (iri) => Object.entries(prefixes).reduce((name, [prefix, base]) => (iri.startsWith(base) ? `${prefix}:${iri.slice(base.length)}` : name), iri),
    isShown: (predicate) => predicate !== `${arch}inView`,
  };
}

/** Returns what each heading means: `iri`, `type`, the property with its mark, or the reason why it is not used. */
function meanings(headings: string[], from: Parameters<typeof source>[0] = {}): string[] {
  const { iri, type, values, notUsed } = readHeadings(headings, source(from));
  const found = new Map<number | undefined, string>([
    [iri, 'iri'],
    [type, 'type'],
    ...values.map(({ index, column, mark }) => [index, mark ? `${column.predicate} [${mark}]` : column.predicate] as const),
    ...notUsed.map(({ index, reason }) => [index, `not used: ${reason}`] as const),
  ]);
  return headings.map((_, index) => found.get(index)!);
}

describe('readHeadings', () => {
  it('knows IRI, Type, Name, Definition and Identifier in every catalog, whatever their capital letters', () => {
    const headings = ['iri', ' TYPE ', 'Name', 'definition', 'Identifier'];
    expect(meanings(headings)).toEqual(['iri', 'type', `${skos}prefLabel`, `${skos}definition`, `${dcterms}identifier`]);
  });

  it('reads the headings of an export: the catalog’s columns, with their languages and currencies', () => {
    const name = property(`${skos}prefLabel`, 'Name');
    const cost = custom('Licence cost');
    const table: Array<[CatalogColumn, string?]> = [[name], [name, 'nl'], [property(`${X}type`, 'x:type')], [cost, 'EUR'], [custom('Name', 'Name (custom property)')]];
    expect(meanings(['Name', 'Name [nl]', 'x:type', 'Licence cost [EUR]', 'Name (custom property)'], { table })).toEqual([
      `${skos}prefLabel`,
      `${skos}prefLabel [nl]`,
      `${X}type`,
      'custom Licence cost [EUR]',
      'custom Name',
    ]);
  });

  it('knows a property that the catalog does not show yet, by its name, its prefixed name or its IRI', () => {
    const properties = [property(`${X}owner`, 'Owned by')];
    for (const heading of ['Owned by', 'owned BY', 'x:owner', `${X}owner`]) expect(meanings([heading], { properties })).toEqual([`${X}owner`]);
  });

  it('takes a property of the catalog before another one, and any property before a custom one', () => {
    const same = { properties: [property(`${X}other`, 'Owner')], customs: [custom('Owner')] };
    expect(meanings(['Owner'], { table: [[property(`${X}owner`, 'Owner')]], ...same })).toEqual([`${X}owner`]);
    expect(meanings(['Owner'], same)).toEqual([`${X}other`]);
    expect(meanings(['Owner'], { customs: same.customs })).toEqual(['custom Owner']);
  });

  it('knows a custom property by its name with the addition of an export, also beside a property of the same name', () => {
    const table: Array<[CatalogColumn]> = [[property(`${X}site`, 'Site')], [custom('Shelf')]];
    const from = { table, properties: [property(`${X}owner`, 'Owner')], customs: [custom('Owner'), custom('Odd (custom property)')] };
    const headings = ['Owner (custom property)', 'Odd (custom property) (custom property)', 'shelf (custom property)', 'Site (custom property)'];
    expect(meanings(headings, from)).toEqual(['custom Owner', 'custom Odd (custom property)', 'custom Shelf', `not used: ${NO_SUCH_PROPERTY}`]);
  });

  it('does not count the spaces at the ends of a heading', () => {
    const from = { properties: [property(`${X}owner`, 'Owned by')] };
    expect(meanings([' Name [nl] ', ' x:owner ', ' name'], from)).toEqual([`${skos}prefLabel [nl]`, `${X}owner`, `${skos}prefLabel`]);
  });

  it('takes the name that is written in exactly the same way first', () => {
    const table: Array<[CatalogColumn]> = [[custom('Owner')], [custom('owner')]];
    expect(meanings(['owner', 'Owner'], { table })).toEqual(['custom owner', 'custom Owner']);
    // A spreadsheet program can drop the space at the end of a name.
    expect(meanings(['Owner'], { table: [[custom('Owner ')], [custom('owner')]] })).toEqual(['custom Owner ']);
    expect(meanings(['OWNER'], { table })).toEqual([
      'not used: 2 properties have this name. Use one of these as the heading: Owner (custom property), owner (custom property)',
    ]);
  });

  it('does not guess between two properties of one name, and says what to write instead', () => {
    const properties = [property(`${X}note`, 'Note'), property(`${skos}note`, 'Note'), property(`${X}note`, 'Note')];
    const reason = 'not used: 2 properties have this name. Use one of these as the heading: x:note, skos:note';
    expect(meanings(['Note', 'Note [nl]', 'skos:note'], { properties })).toEqual([reason, reason, `${skos}note`]);
  });

  it('reads a language after a name that has no column of it yet, and a currency after a custom property', () => {
    const from = { properties: [property(`${X}note`, 'Note')], customs: [custom('Licence cost')] };
    expect(meanings(['Name [de-CH]', 'Name [EN]', 'x:note [fr]', 'Licence cost [CHF]', 'Licence cost [nl]'], from)).toEqual([
      `${skos}prefLabel [de-CH]`,
      `${skos}prefLabel`,
      `${X}note [fr]`,
      'custom Licence cost [CHF]',
      'custom Licence cost [nl]',
    ]);
    // Only the values of a custom property can be amounts in a currency. The store refuses a text in the language `nl-1`.
    const unknown = ['Name [CHF]', 'Name [the second one]', 'Name [short]', 'Name [nl-1]'];
    expect(meanings(unknown, from)).toEqual(unknown.map(() => `not used: ${NO_SUCH_PROPERTY}`));
  });

  it('says why a column is not used', () => {
    expect(meanings(['Name', '', 'Colour', 'arch:inView', 'name', 'Name [en]', 'rdf:type', 'Type', 'Name [de-CH]', 'Name [de-ch]'])).toEqual([
      `${skos}prefLabel`,
      'not used: it has no heading',
      `not used: ${NO_SUCH_PROPERTY}`,
      'not used: a catalog does not show this property',
      'not used: it has the same values as column A, “Name”',
      'not used: it has the same values as column A, “Name”',
      'type',
      'not used: it has the same values as column G, “rdf:type”',
      `${skos}prefLabel [de-CH]`,
      'not used: it has the same values as column I, “Name [de-CH]”',
    ]);
  });

  it('reads Identity as the IRI only in a file without an IRI', () => {
    expect(readHeadings(['Identity', 'Name'], source({}))).toMatchObject({ iri: 0, hasIdentities: true });
    const both = readHeadings(['Identity', 'IRI'], source({}));
    expect(both).toMatchObject({ iri: 1, hasIdentities: false });
    expect(both.notUsed).toEqual([{ index: 0, reason: NO_SUCH_PROPERTY }]);
    // The model can have a property of that name.
    expect(meanings(['Identity', 'IRI'], { customs: [custom('Identity')] })).toEqual(['custom Identity', 'iri']);
  });
});

describe('valuesIn', () => {
  const NOTE = `${X}note`;
  const column = (mark: string, index = 0): ImportColumn => ({ index, mark, column: property(NOTE, 'Note') });
  /** Returns the texts that a column stands for in an element with these values, each with its language or without one. */
  const textsIn = (mark: string, values: Array<[text: string, language?: string]>, others: string[] = []): string[] => {
    const terms = values.map(([text, language]) => DataFactory.literal(text, language)) as unknown as Term[];
    const row: CatalogRow = { iri: `${X}shop`, properties: new Map([[NOTE, terms]]), custom: new Map() };
    const here = column(mark);
    return valuesIn(here, row, [here, ...others.map((other, i) => column(other, i + 1))]).properties.get(NOTE)!.map(({ value }) => value);
  };

  it('returns the values in the column’s language, whatever its capital letters', () => {
    expect(textsIn('nl', [['Winkel', 'nl'], ['Shop', 'en'], ['Laden', 'de']])).toEqual(['Winkel']);
    expect(textsIn('de-ch', [['Laden', 'de-CH']])).toEqual(['Laden']);
    expect(textsIn('nl', [['Shop', 'en']])).toEqual([]);
  });

  it('returns English and text without a language in the plain column', () => {
    expect(textsIn('', [['Winkel', 'nl'], ['Shop', 'en'], ['Shop 1']])).toEqual(['Shop', 'Shop 1']);
  });

  it('returns the only value of another language in the plain column, unless the file has a column for it', () => {
    expect(textsIn('', [['Winkel', 'nl']])).toEqual(['Winkel']);
    expect(textsIn('', [['Winkel', 'nl']], ['nl'])).toEqual([]);
    expect(textsIn('', [['Winkel', 'nl']], ['de'])).toEqual(['Winkel']);
    expect(textsIn('', [['Winkel', 'nl'], ['Laden', 'de']])).toEqual([]);
  });
});

describe('columnLetter', () => {
  it('returns the letters that a spreadsheet program shows', () => {
    expect([0, 25, 26, 51, 52, 255, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'IV', 'ZZ', 'AAA']);
  });
});
