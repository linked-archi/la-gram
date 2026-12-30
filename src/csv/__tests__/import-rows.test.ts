/** Which element of the model a row of a CSV file is (Req 12.10). */

import { describe, expect, it } from 'vitest';
import type { CatalogColumn } from '../../ui/views/catalog-rows.js';
import { IDENTIFIER, NAME, type ImportColumns } from '../import-columns.js';
import { findElements, type ModelElements } from '../import-rows.js';

/** The elements of a small model: each with its type, its identifier and its names by language. */
const ELEMENTS: Record<string, { type: string; id?: string; names: Record<string, string> }> = {
  'm:shop': { type: 'Component', id: 'APP-1', names: { '': 'Web shop', nl: 'Webwinkel' } },
  'm:pay': { type: 'Component', id: '007', names: { '': 'Payments' } },
  'm:pay2': { type: 'Component', id: '7.0', names: { '': 'Ledger' } },
  'm:till': { type: 'Component', names: { '': 'Till' } },
  'm:tillService': { type: 'Service', names: { '': 'Till' } },
  'm:twin1': { type: 'Service', id: 'TWIN', names: { '': 'Twin' } },
  'm:twin2': { type: 'Service', id: 'TWIN', names: { '': 'Twin' } },
  'm:site42': { type: 'Service', id: '42', names: { '': 'Site 42' } },
  'm:site0042': { type: 'Service', id: ' 0042 ', names: { '': 'Site 0042 ' } },
  'm:batch': { type: 'Service', id: '007-B', names: { '': 'Batch' } },
  'm:blank': { type: 'Service', id: '', names: { '': 'Blank' } },
};
/** Number of times that a test asked for the texts of an element. */
let asked = 0;
const model = (onlyType?: string): ModelElements => ({
  typeOf: new Map(Object.entries(ELEMENTS).map(([iri, { type }]) => [iri, type])),
  textsOf: (element, { column, mark }) => {
    asked++;
    const { id, names } = ELEMENTS[element]!;
    const text = column.predicate === IDENTIFIER ? id : names[mark];
    return text === undefined ? [] : [text];
  },
  typeLabelOf: (type) => `Application ${type}`,
  typesNamed: (name) => new Set(['Component', 'Service'].filter((type) => name.toLowerCase() === `application ${type.toLowerCase()}`)),
  ...(onlyType ? { onlyType } : {}),
});

const NAMES: CatalogColumn = { predicate: NAME, label: 'Name' };
const IDENTIFIERS: CatalogColumn = { predicate: IDENTIFIER, label: 'Identifier' };

/** Returns the answer for each row: its element, or the reason why it has none. Each heading is a column of the file. */
function answers(headings: string[], rows: string[][], { onlyType, separator = ',' }: { onlyType?: string; separator?: string } = {}): string[] {
  const place = (heading: string) => (headings.includes(heading) ? headings.indexOf(heading) : undefined);
  const columns: ImportColumns = {
    iri: place('IRI') ?? place('Identity'),
    hasIdentities: headings.includes('Identity'),
    type: place('Type'),
    values: headings.flatMap((heading, index) => {
      if (heading === 'Identifier') return [{ index, mark: '', column: IDENTIFIERS }];
      return heading.startsWith('Name') ? [{ index, mark: heading === 'Name [nl]' ? 'nl' : '', column: NAMES }] : [];
    }),
    notUsed: [],
  };
  const table = { separator, rows: rows.map((cells, i) => ({ number: i + 2, cells })) };
  const { found, notUsed } = findElements(table, columns, model(onlyType));
  const byRow = new Map([...found.map(({ row, element }) => [row.number, element] as const), ...notUsed.map(({ row, reason }) => [row, reason] as const)]);
  return rows.map((_, i) => byRow.get(i + 2) ?? 'left out');
}

describe('findElements', () => {
  it('finds the element with the row’s IRI, whatever else the row says', () => {
    expect(answers(['IRI', 'Identifier', 'Name'], [[' m:shop ', '007', 'Payments']])).toEqual(['m:shop']);
  });

  it('does not use a row whose IRI the model does not have, even if another element has its name', () => {
    expect(answers(['IRI', 'Type', 'Name'], [['m:old', 'Application Component', 'Web shop']])).toEqual(['the model has no element with the IRI m:old']);
  });

  it('finds the element with the row’s identifier if the row has no IRI', () => {
    expect(answers(['IRI', 'Identifier', 'Name'], [['', 'APP-1', 'A new name']])).toEqual(['m:shop']);
    expect(answers(['Identifier'], [['TWIN']])).toEqual(['2 elements have the identifier “TWIN”']);
  });

  it('finds an identifier whose zeros a spreadsheet program has dropped, if only one element fits', () => {
    // `7.0` is the same number, but it is not what a program makes of `007`.
    expect(answers(['Identifier'], [['7']])).toEqual(['m:pay']);
    expect(answers(['Identifier'], [['7.0']])).toEqual(['m:pay2']);
    // An identifier that is written in exactly the same way comes first.
    expect(answers(['Identifier'], [['42'], ['0042']])).toEqual(['m:site42', 'm:site0042']);
    expect(answers(['Identifier'], [['042']])).toEqual(['2 elements have the identifier “042”']);
    // A program keeps the zeros of a text that is no number.
    expect(answers(['Identifier', 'Name'], [['7-B', '']])).toEqual(['it has neither an IRI nor a name, so la-gram cannot tell which element it is']);
  });

  it('finds the element with the row’s type and name if there is neither an IRI nor a known identifier', () => {
    const rows = [
      ['Application Component', 'Till'],
      ['application SERVICE', ' Till '],
      ['Application Service', 'Site 0042'],
      ['Application Service', 'Twin'],
      ['Application Component', 'Stock'],
      ['Aplication Component', 'Web shop'],
    ];
    expect(answers(['Type', 'Name'], rows)).toEqual([
      'm:till',
      'm:tillService',
      'm:site0042',
      '2 elements of the type Application Service are called “Twin”. Fill in the IRI',
      'the model has no Application Component called “Stock”',
      '“Aplication Component” is not an element type of the loaded metamodels',
    ]);
  });

  it('does not take an element with another identifier for the row’s', () => {
    const rows = [
      ['APP-2', 'Application Component', 'Web shop'],
      ['APP-2', 'Application Component', 'Till'],
    ];
    expect(answers(['Identifier', 'Type', 'Name'], rows)).toEqual(['the Application Component “Web shop” has another identifier than this row', 'm:till']);
  });

  it('finds an element that has an identifier by its name, if the row has none', () => {
    expect(answers(['Identifier', 'Type', 'Name'], [['', 'Application Component', 'Web shop']])).toEqual(['m:shop']);
    // An identifier without a text is none.
    expect(answers(['Identifier', 'Type', 'Name'], [[' ', 'Application Component', 'Till']])).toEqual(['m:till']);
  });

  it('takes the catalog’s type for a row that says none, if the catalog has only one', () => {
    expect(answers(['Name'], [['Till']], { onlyType: 'Service' })).toEqual(['m:tillService']);
    expect(answers(['Name'], [['Till']])).toEqual(['it has no type, so la-gram cannot tell which element “Till” is']);
  });

  it('compares the names in the language of the column, the plain column first', () => {
    const headings = ['Name [nl]', 'Type', 'Name'];
    expect(answers(headings, [['Webwinkel', 'Application Component', '']])).toEqual(['m:shop']);
    expect(answers(headings, [['Webwinkel', 'Application Component', 'Payments']])).toEqual(['m:pay']);
    expect(answers(headings, [['Web shop', 'Application Component', '']])).toEqual(['the model has no Application Component called “Web shop”']);
  });

  it('reads an Identity as the IRI or as the identifier', () => {
    expect(answers(['Identity', 'Name'], [['m:till', ''], ['APP-1', ''], ['APP-9', 'Payments']])).toEqual([
      'm:till',
      'm:shop',
      'the model has no element with the IRI or the identifier “APP-9”',
    ]);
  });

  it('uses each element once, and names the row that has it', () => {
    const rows = [['m:shop', ''], ['', 'APP-1'], ['m:shop', '']];
    expect(answers(['IRI', 'Identifier'], rows)).toEqual(['m:shop', 'this is the same element as row 2', 'this is the same element as row 2']);
  });

  it('reads a row with fewer cells than headings', () => {
    expect(answers(['IRI', 'Identifier', 'Type', 'Name'], [['m:shop'], ['', '007'], ['', '', 'Application Service']])).toEqual([
      'm:shop',
      'm:pay',
      'it has neither an IRI nor a name, so la-gram cannot tell which element it is',
    ]);
  });

  it('reads the elements once for each column, however many rows the file has', () => {
    const count = (rows: number): number => {
      asked = 0;
      answers(['Identifier', 'Name'], Array.from({ length: rows }, (_, i) => [`APP-${i + 10}`, `Part ${i}`]), { onlyType: 'Component' });
      return asked;
    };
    expect(count(100)).toBe(count(1));
  });

  it('leaves out an empty row, and says what a row without a name lacks', () => {
    expect(answers(['IRI', 'Name', 'Definition'], [['', ' ', ''], ['', '', 'Somebody’s remark']])).toEqual([
      'left out',
      'it has neither an IRI nor a name, so la-gram cannot tell which element it is',
    ]);
  });

  it('says by which name a row was found, because that name is no change', () => {
    const columns: ImportColumns = { hasIdentities: false, type: 0, values: [{ index: 1, mark: '', column: NAMES }], notUsed: [] };
    const table = { separator: ',', rows: [{ number: 2, cells: ['Application Component', 'Till'] }] };
    expect(findElements(table, columns, model()).found[0]!.foundByName).toBe(1);
  });
});
