/** What spreadsheet programs change by themselves when they save a CSV file, and how changed cells are read (Req 12.11). */

import { describe, expect, it } from 'vitest';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { dateOrderOf, kindOf, readCell, saysTheSame, type CellForm, type DateOrder, type ValueKind } from '../spreadsheet-forms.js';

const COMMAS: CellForm = { separator: ',' };
const SEMICOLONS: CellForm = { separator: ';' };
const TABS: CellForm = { separator: '\t' };

describe('saysTheSame', () => {
  it.each<[what: string, value: string, cell: string, form?: CellForm]>([
    ['nothing changed', 'Web shop', 'Web shop'],
    ['nothing changed in a text with a space at its end', 'Web shop ', 'Web shop '],
    ['spaces typed at the ends', 'Web shop', ' Web shop '],
    ['true in capital letters', 'true', 'TRUE'],
    ['true in capital letters, in a text that has one already', 'True', 'TRUE'],
    ['zeros at the beginning', '007', '7'],
    ['zeros at the end', '450.50', '450.5'],
    ['decimals that are zero', '4711', '4711.0'],
    ['a plus sign', '+5', '5'],
    ['a number without its exponent', '1e3', '1000'],
    ['a decimal comma, in a file with semicolons', '450.50', '450,5', SEMICOLONS],
    ['a decimal comma, in a file with tabs', '450.50', '450,5', TABS],
    ['three decimals after a comma, in a file with tabs', '1.234', '1,234', TABS],
    ['a comma between the thousands, in a file with tabs', '1234', '1,234', TABS],
    ['a long number as Excel shows it', '1234567890123', '1.23457E+12'],
    ['a long number as Excel shows it, with a decimal comma', '1234567890123', '1,23457E+12', SEMICOLONS],
    ['a small number as Excel shows it', '0.0000123456789', '1.23457E-05'],
    ['the 15 digits that Excel keeps', '1234567890123456', '1234567890123450'],
    ['15 digits, rounded', '1234567890123456', '1234567890123460'],
    ['zeros at the beginning of a long number', '0001234567890123456', '1234567890123456'],
    ['the plus sign of a long number', '+1234567890123.4567', '1234567890123.4567'],
    ['a number so long that its 15 digits have an exponent', '123456789012345000000', '1.23456789012345E+20'],
    ['the 11 characters that Excel shows of a number', '52.090737412345', '52.09073741'],
    ['those 11 characters, the last ones zeros', '52.09070000012', '52.0907'],
    ['a number without its decimals, because Excel has no room for them', '12345678901.5', '12345678902'],
    ['the 10 decimals that LibreOffice shows', '4.12345678987654', '4.1234567899'],
    ['a date, the day first', '2026-12-29', '29/12/2026'],
    ['a date, the month first', '2026-12-29', '12/29/2026'],
    ['a date with a short year', '2026-12-29', '29.12.26'],
    ['a date with a short year of the last century', '1955-12-29', '29.12.55'],
    ['a date with spaces', '2026-12-29', '2026. 12. 29.'],
    ['a date with г. after the year', '2026-12-29', '29.12.2026 г.'],
    ['a date with invisible marks', '2026-12-29', '29\u200f/12\u200f/2026'],
    ['a date that is the same in every order', '2026-03-03', '03/03/2026'],
    ['a date in the order of its column', '2026-03-04', '3/4/2026', { ...COMMAS, dateOrder: 'mdy' }],
    ['a date with a short year first, in a column of such dates', '2026-12-29', '26/12/29', { ...COMMAS, dateOrder: 'ymd' }],
    ['a date nobody has touched, in a column with the day first', '2026-12-29', '2026-12-29', { ...COMMAS, dateOrder: 'dmy' }],
    ['the line breaks of the model, which a file has as LF', 'one\r\ntwo\rthree\r\nfour', 'one\ntwo\nthree\nfour'],
  ])('says that a cell has not changed: %s (%s → %s)', (_what, value, cell, form = COMMAS) => {
    expect(saysTheSame(cell, value, form)).toBe(true);
  });

  it.each<[what: string, value: string, cell: string, form?: CellForm]>([
    ['another text', 'Web shop', 'Webshop'],
    ['other capital letters in a text', 'Web shop', 'web shop'],
    ['a space at the end taken off', 'Web shop ', 'Web shop'],
    ['another word', 'Yes', 'YES'],
    ['true and false', 'true', 'FALSE'],
    ['another number', '4711', '4712'],
    ['a rounded number that every program shows in full', '450.55', '450.6'],
    ['a decimal comma, in a file with commas', '450.50', '450,5'],
    ['another number with a decimal comma', '450.50', '500,25', SEMICOLONS],
    ['a thousand times as much, in a file with semicolons', '1234', '1,234', SEMICOLONS],
    ['another long number as Excel shows it', '1234567890123', '1.23458E+12'],
    ['the last digit of a long number', '1234567890123456', '1234567890123457'],
    ['the last digit of a number that is too long to compute with', '12345678901234567890', '12345678901234567891'],
    ['the sign of a long number', '1234567890123456', '-1234567890123456'],
    ['a zero with an exponent', '5', '0E+00'],
    ['a text in place of a number', '4711', 'none'],
    ['another date', '2026-12-29', '30/12/2026'],
    ['a date with another short year', '2026-12-29', '29.12.16'],
    ['a date a hundred years earlier', '2026-12-29', '29/12/1926'],
    ['a text in place of a date', '2026-12-29', 'soon'],
    ['a day that does not exist, in place of a date', '2026-12-29', '32/12/2026'],
    ['a date that can be another one', '2026-03-04', '3/4/2026'],
    ['the day and the month exchanged', '2026-03-04', '3/4/2026', { ...COMMAS, dateOrder: 'dmy' }],
    ['a name that Excel takes for a date', 'MAR1', '1-Mar'],
  ])('says that a cell has changed: %s (%s → %s)', (_what, value, cell, form = COMMAS) => {
    expect(saysTheSame(cell, value, form)).toBe(false);
  });
});

describe('dateOrderOf', () => {
  it.each<[what: string, order: DateOrder | undefined, cells: Array<[date: string, cell: string]>]>([
    ['the day first', 'dmy', [['2026-12-29', ' 29/12/2026 '], ['2026-03-04', '03/04/2026']]],
    ['the month first', 'mdy', [['2026-12-29', '12/29/2026'], ['2026-03-04', '3/4/2026']]],
    ['the year first', 'ymd', [['2026-12-29', '26. 12. 29.']]],
    ['the order of an unchanged date', 'dmy', [['2026-03-04', '4.3.2026'], ['2026-05-06', '7.8.2027']]],
    ['the order of new dates, if only one order can read them all', 'dmy', [['', '29.12.2026'], ['', '5.1.2027']]],
    ['the day first for a new date with a short year, although it could begin with the year', 'dmy', [['', '29.12.26']]],
    ['the year first for a new date with a full year', 'ymd', [['', '2026/12/29']]],
    ['the order of the unchanged dates, though a changed one can only be read in another', 'mdy', [['2026-03-04', '3/4/2026'], ['2026-05-06', '5/6/2026'], ['2026-07-08', '29/12/2026']]],
    ['no order, if each date is the same in two', undefined, [['2026-03-03', '03/03/2026'], ['2026-05-06', '01/02/2027']]],
    ['no order, if one unchanged date and one new date say different ones', undefined, [['2026-03-04', '3/4/2026'], ['2026-07-08', '29/12/2026']]],
    ['no order, if no spreadsheet program has saved the file', undefined, [['2026-12-29', '2026-12-29']]],
    ['no order, if there are no dates', undefined, [['Shop', 'Shop'], ['', '4711']]],
  ])('finds %s', (_what, order, cells) => {
    expect(dateOrderOf(cells)).toBe(order);
  });
});

describe('kindOf', () => {
  const XSD = NAMESPACES.xsd;
  it.each<[datatype: string | undefined, values: string[], kind: ValueKind]>([
    [`${XSD}decimal`, [], 'number'],
    [`${XSD}nonNegativeInteger`, ['x'], 'number'],
    [`${XSD}date`, [], 'date'],
    [`${XSD}boolean`, [], 'boolean'],
    [`${XSD}dateTime`, ['2026-12-29'], 'text'],
    [`${XSD}string`, ['4711', '-0.5'], 'number'],
    [undefined, ['2026-12-29', '2027-01-05'], 'date'],
    [undefined, ['true', 'false'], 'boolean'],
    [undefined, ['4711', 'none'], 'text'],
    [undefined, [], 'text'],
  ])('reads %s with the values %j as %s', (datatype, values, kind) => {
    expect(kindOf(datatype, values)).toBe(kind);
  });
});

describe('readCell', () => {
  it.each<[cell: string, kind: ValueKind, value: string, form?: CellForm]>([
    ['TRUE', 'boolean', 'true'],
    ['yes', 'boolean', 'yes'],
    [' 451.5 ', 'number', '451.5'],
    ['450,75', 'number', '450.75', SEMICOLONS],
    ['1,234', 'number', '1.234', SEMICOLONS],
    ['450,75', 'number', '450.75', TABS],
    ['450,75', 'number', '450,75'],
    ['about 400', 'number', 'about 400', SEMICOLONS],
    ['2027-01-05', 'date', '2027-01-05', { ...COMMAS, dateOrder: 'mdy' }],
    ['05/01/2027', 'date', '2027-01-05', { ...COMMAS, dateOrder: 'dmy' }],
    ['05/01/2027', 'date', '2027-05-01', { ...COMMAS, dateOrder: 'mdy' }],
    ['31.12.35', 'date', '2035-12-31'],
    ['31.12.68', 'date', '2068-12-31'],
    ['31.12.69', 'date', '1969-12-31'],
    ['31.12.85', 'date', '1985-12-31'],
    ['1/2/3', 'date', '1/2/3'],
    ['31/02/2027', 'date', '31/02/2027'],
    ['12/29/2026', 'date', '12/29/2026', { ...COMMAS, dateOrder: 'dmy' }],
    ['Q3 2027', 'date', 'Q3 2027'],
    ['450,75', 'text', '450,75', SEMICOLONS],
    ['29/12/2026', 'text', '29/12/2026'],
    ['TRUE', 'text', 'TRUE'],
    [' two  words ', 'text', 'two  words'],
  ])('reads %j as a %s: %j', (cell, kind, value, form = COMMAS) => {
    expect(readCell(cell, kind, form)).toEqual({ value });
  });

  it('returns each meaning of a cell that can mean several values', () => {
    expect(readCell('05/01/2027', 'date', COMMAS)).toEqual({ meanings: ['2027-01-05', '2027-05-01'] });
    expect(readCell('1,234', 'number', TABS)).toEqual({ meanings: ['1.234', '1234'] });
  });
});
