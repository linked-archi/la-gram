/** The text of the CSV files that *Export CSV…* writes (Req 12.8) and *Import CSV…* reads (Req 12.9). */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { csvText, readCsv, readCsvFile, type CsvSeparator } from '../csv-text.js';

/** Returns the lines of a file with these rows, without its byte order mark. */
const linesOf = (rows: string[][], separator: CsvSeparator = ','): string[] => csvText(rows, separator).slice(1).split('\r\n').slice(0, -1);
/** Returns one text as its cell has it, in a row below the headings. */
const written = (text: string, separator: CsvSeparator = ','): string => linesOf([['Name'], [text]], separator).slice(1).join('\r\n');

describe('csvText', () => {
  it('starts with a byte order mark, and ends each row with CRLF', () => {
    expect(csvText([['IRI', 'Name'], ['urn:1', 'Café']], ',')).toBe('\ufeffIRI,Name\r\nurn:1,Café\r\n');
  });

  it('puts a cell in quotation marks only where its text needs them', () => {
    expect(written('Web shop')).toBe('Web shop');
    expect(written('')).toBe('');
    expect(written('orders, returns')).toBe('"orders, returns"');
    expect(written('the "web shop"')).toBe('"the ""web shop"""');
    expect(written('two\nlines')).toBe('"two\nlines"');
    expect(written(' padded')).toBe('" padded"');
    expect(written('padded ')).toBe('"padded "');
  });

  it.each<[CsvSeparator, string]>([
    [',', '"1,5";2\t3'],
    [';', '1,5;"2\t3"'],
    ['\t', '1,5;2\t3'],
  ])('puts the separator %j in quotation marks, and no other', (separator) => {
    for (const other of [',', ';', '\t'] as const) {
      expect(written(`a${other}b`, separator)).toBe(other === separator ? `"a${other}b"` : `a${other}b`);
    }
    expect(linesOf([['a', 'b']], separator)).toEqual([`a${separator}b`]);
  });

  it('puts a heading with any of the three separators in quotation marks, so that the file’s own separator is the most frequent one', () => {
    const headings = ['Name', 'Cost, tax; fees', 'Size, in GB'];
    expect(linesOf([headings], ';')).toEqual(['Name;"Cost, tax; fees";"Size, in GB"']);
    expect(readCsv(csvText([headings], ';'))).toEqual({ separator: ';', rows: [{ number: 1, cells: headings }] });
  });

  it.each(['=SUM(A1)', '+49 40 1234', '-cmd', '- a list', '@finance', '  =1+1'])('puts an apostrophe in front of %j, so that no spreadsheet program runs it', (text) => {
    expect(written(text)).toBe(`'${text}`);
  });

  it.each(['＝SUM(A1)', '＋1+1', '－cmd', '＠finance', '　＝1+1'])('puts an apostrophe in front of %j too, whose sign is a full-width one', (text) => {
    expect(written(text)).toBe(`'${text}`);
    expect(written(`'${text}`)).toBe(`''${text}`);
  });

  it('puts an apostrophe in front of a tab or a line break, behind which a formula could be', () => {
    expect(written('\t=1+1')).toBe(`'\t=1+1`);
    expect(written('\n=1+1')).toBe(`"'\n=1+1"`);
  });

  it.each(['-5', '+5', '-0.75', '-1.5e-3', '-.5', '450.50', '007'])('writes the number %s as it is', (text) => {
    expect(written(text)).toBe(text);
  });

  it('puts a second apostrophe where the text itself has one in front of a formula, and none elsewhere', () => {
    expect(written(`'=SUM(A1)`)).toBe(`''=SUM(A1)`);
    expect(written(`'tis the season`)).toBe(`'tis the season`);
  });

  it('protects a heading as it does a cell', () => {
    expect(linesOf([['=1+1', 'Name']])).toEqual([`'=1+1,Name`]);
  });

  it('writes any table so that it can be read again as it was', () => {
    fc.assert(
      fc.property(tables(1), separators, (rows, separator) => {
        expect(read(csvText(rows, separator), separator)).toEqual(rows);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('readCsv', () => {
  /** Returns the cells of each row of a file. */
  const cellsOf = (file: string): string[][] => readCsv(file).rows.map(({ cells }) => cells);

  it('gives each row the number that a spreadsheet program shows, the empty rows and the longer ones included', () => {
    expect(readCsv('\ufeffIRI,Name\r\nurn:1,"two\r\nlines"\r\n\r\nurn:2,Café,more\r\n')).toEqual({
      separator: ',',
      rows: [
        { number: 1, cells: ['IRI', 'Name'] },
        { number: 2, cells: ['urn:1', 'two\nlines'] },
        { number: 3, cells: [''] },
        { number: 4, cells: ['urn:2', 'Café', 'more'] },
      ],
    });
  });

  it.each([['CRLF', '\r\n'], ['LF', '\n'], ['CR', '\r']])('reads rows that end with %s, and a last row without an end', (_name, end) => {
    expect(cellsOf(`a,b${end}1,"x${end}y"${end}3,`)).toEqual([['a', 'b'], ['1', 'x\ny'], ['3', '']]);
  });

  it('takes the separators, line breaks and doubled quotation marks inside quotation marks as text', () => {
    expect(cellsOf('a,b\n"x, ""y"" z",""\n')).toEqual([['a', 'b'], ['x, "y" z', '']]);
  });

  it('takes a quotation mark inside a text that does not begin with one as text', () => {
    expect(cellsOf('Name,Size\nPipe,5" wide, and 3" high\n')[1]).toEqual(['Pipe', '5" wide', ' and 3" high']);
  });

  it('reads a last row that has only an empty cell in quotation marks', () => {
    expect(cellsOf('Name\n""')).toEqual([['Name'], ['']]);
  });

  it('takes off the apostrophe in front of a formula, and no other', () => {
    expect(cellsOf(`a,b,c,d\n'=SUM(A1),''=x,'tis,'-5\n`)[1]).toEqual(['=SUM(A1)', `'=x`, `'tis`, `'-5`]);
  });

  it.each([
    ['a comma', 'IRI,Type,Name', ','],
    ['a semicolon', 'IRI;Type;Size, in GB', ';'],
    ['a tab', 'IRI\tType\tSize, in GB', '\t'],
    ['the one outside quotation marks', '"a;b;c;d";"say ""x;y""",e,f', ','],
    ['the first one, of two that are equally frequent', 'IRI;Cost, a year', ';'],
    ['the one after a quotation mark inside a text', 'Size 5";Name', ';'],
    ['the one of the first row that is not empty', '\r\n\r\nIRI;Name', ';'],
    ['a comma, if there is none', 'Name', ','],
  ])('finds the separator in the first row: %s', (_which, firstRow, separator) => {
    expect(readCsv(`${firstRow}\n1,2;3;4;5;6;7\t8\n`).separator).toBe(separator);
  });

  it.each([['sep', ';', '\r\n'], ['SEP', '|', '\n']])('takes the separator from a first line such as %s=%s, which is no row', (word, separator, end) => {
    expect(readCsv(`\ufeff${word}=${separator}${end}Name${separator}Size, in GB${end}`)).toEqual({ separator, rows: [{ number: 1, cells: ['Name', 'Size, in GB'] }] });
  });

  it('tells in which row a quotation mark is opened that is never closed', () => {
    expect(readCsv('Name\nShop\n"Till\nLedger\n')).toMatchObject({ unclosed: 3 });
  });

  it('reads any table that csvText writes', () => {
    fc.assert(
      fc.property(tables(2), separators, (rows, separator) => {
        const read = readCsv(csvText(rows, separator));
        expect(read.separator).toBe(separator);
        // Line breaks inside a cell are read as LF.
        expect(read.rows.map(({ cells }) => cells)).toEqual(rows.map((row) => row.map((text) => text.replace(/\r\n?/g, '\n'))));
      }),
      { numRuns: 1000 },
    );
  });
});

describe('readCsvFile', () => {
  const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
  /** Returns a text as UTF-16. The mark at its beginning, if it has one, says which byte of a character comes first. */
  const utf16 = (text: string, littleEndian: boolean): Uint8Array => {
    const bytes = new DataView(new ArrayBuffer(text.length * 2));
    for (let i = 0; i < text.length; i++) bytes.setUint16(i * 2, text.charCodeAt(i), littleEndian);
    return new Uint8Array(bytes.buffer);
  };
  const NAMES = 'Name\tOwner\r\nCafé\t日本\r\n';

  it.each([
    ['UTF-8', utf8(NAMES)],
    ['UTF-8 with a mark', utf8(`\ufeff${NAMES}`)],
    ['UTF-16 with a mark, as Excel saves “Unicode Text”', utf16(`\ufeff${NAMES}`, true)],
    ['UTF-16 with a mark, the high byte first', utf16(`\ufeff${NAMES}`, false)],
  ])('reads %s', (_encoding, bytes) => {
    expect(readCsvFile('names.txt', bytes)).toEqual({ name: 'names.txt', separator: '\t', rows: [{ number: 1, cells: ['Name', 'Owner'] }, { number: 2, cells: ['Café', '日本'] }] });
  });

  it.each([
    ['Windows-1252', new Uint8Array([...utf8('Name\r\nCaf'), 0xe9, 0x0d, 0x0a])],
    // `ÿ` and `þ` are the two bytes of the mark of UTF-16.
    ['Windows-1252 that begins with ÿ', new Uint8Array([0xff, ...utf8('Name\r\n')])],
    ['Windows-1252 that begins with þ', new Uint8Array([0xfe, ...utf8('Name\r\n')])],
    ['Windows-1252 whose second letter is ÿ', new Uint8Array([0x41, 0xff, ...utf8('\r\n')])],
    ['Windows-1252 whose second letter is þ', new Uint8Array([0x41, 0xfe, ...utf8('\r\n')])],
    ['UTF-16 without a mark', utf16('Name\r\nCafe\r\n', true)],
    ['an Excel workbook', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00])],
  ])('refuses %s, and says how to save the file', (_encoding, bytes) => {
    expect(() => readCsvFile('names.csv', bytes)).toThrow('“names.csv” is not saved as UTF-8. In Excel, save it as “CSV UTF-8 (Comma delimited)”.');
  });

  it('refuses a file with an open quotation mark, and an empty one', () => {
    expect(() => readCsvFile('names.csv', utf8('Name\n"Shop\n'))).toThrow('“names.csv” cannot be read: a quotation mark in row 2 is not closed.');
    expect(() => readCsvFile('names.csv', utf8(' ,\r\n,\r\n'))).toThrow('“names.csv” is empty.');
    expect(() => readCsvFile('names.csv', new Uint8Array())).toThrow('“names.csv” is empty.');
  });

  it('refuses a file over the limits, and does not count what is empty', () => {
    const rows = (count: number, row = 'x,y\n'): string => row.repeat(count);
    expect(readCsvFile('a.csv', utf8(`Name,Owner\n${rows(10_000)}${rows(500, ',\n')}`)).rows).toHaveLength(10_501);
    expect(() => readCsvFile('a.csv', utf8(`Name,Owner\n${rows(10_001)}`))).toThrow('“a.csv” has 10,001 rows below the headings. An import reads at most 10,000.');
    expect(readCsvFile('a.csv', utf8(`${'h,'.repeat(256)},,\n`)).rows).toHaveLength(1);
    expect(() => readCsvFile('a.csv', utf8(`${'h,'.repeat(257)}\n`))).toThrow('“a.csv” has 257 columns. An import reads at most 256.');
    const large = new Uint8Array(8 * 1024 * 1024 + 1).fill(0x61);
    expect(() => readCsvFile('a.csv', large)).toThrow('“a.csv” is larger than 8 MiB, the most that an import reads.');
    expect(readCsvFile('a.csv', large.subarray(1)).rows).toHaveLength(1);
  });
});

/** Random tables with at least `minWidth` columns, whose texts have what a CSV file has a rule for. */
function tables(minWidth: number): fc.Arbitrary<string[][]> {
  const cell = fc.oneof(
    fc.string(),
    fc.fullUnicodeString(),
    fc.stringOf(fc.constantFrom('a', ' ', '"', "'", ',', ';', '\t', '\r', '\n', '=', '+', '-', '@', '＝', '1', '.')),
  );
  return fc.integer({ min: minWidth, max: 4 }).chain((width) => fc.array(fc.array(cell, { minLength: width, maxLength: width }), { minLength: 1, maxLength: 5 }));
}
const separators = fc.constantFrom<CsvSeparator>(',', ';', '\t');

/** Reads a file's rows as RFC 4180 describes them, and takes off the apostrophes in front of formulas. */
function read(text: string, separator: CsvSeparator): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 1;
  while (at < text.length) {
    let cell = '';
    if (text[at] === '"') {
      for (at++; text[at] !== '"' || text[at + 1] === '"'; at++) {
        cell += text[at];
        if (text[at] === '"') at++;
      }
      at++;
    } else {
      while (text[at] !== separator && !text.startsWith('\r\n', at)) cell += text[at++];
    }
    row.push(/^'+(?=[\t\r\n]|\s*[=+@＝＋－＠-])/.test(cell) ? cell.slice(1) : cell);
    if (text[at] === separator) {
      at++;
      continue;
    }
    at += 2;
    rows.push(row);
    row = [];
  }
  return rows;
}
