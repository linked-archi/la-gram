/** The text of the CSV files that *Export CSV…* writes (Req 12.8). */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { csvText, type CsvSeparator } from '../csv-text.js';

/** Returns the lines of a file with these rows, without its byte order mark. */
const linesOf = (rows: string[][], separator: CsvSeparator = ','): string[] => csvText(rows, separator).slice(1).split('\r\n').slice(0, -1);
/** Returns one text as its cell has it. */
const written = (text: string, separator: CsvSeparator = ','): string => linesOf([[text]], separator).join('\r\n');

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
    const cell = fc.oneof(
      fc.string(),
      fc.fullUnicodeString(),
      fc.stringOf(fc.constantFrom('a', ' ', '"', "'", ',', ';', '\t', '\r', '\n', '=', '+', '-', '@', '＝', '1', '.')),
    );
    const table = fc.integer({ min: 1, max: 4 }).chain((width) => fc.array(fc.array(cell, { minLength: width, maxLength: width }), { minLength: 1, maxLength: 5 }));
    fc.assert(
      fc.property(table, fc.constantFrom<CsvSeparator>(',', ';', '\t'), (rows, separator) => {
        expect(read(csvText(rows, separator), separator)).toEqual(rows);
      }),
      { numRuns: 1000 },
    );
  });
});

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
