/**
 * The forms in which spreadsheet programs save values (Req 12.11). A program that opens a CSV file and saves it again
 * writes some cells differently although nobody has changed them: `TRUE` for `true`, `7` for `007`, `29/12/2026` for
 * `2026-12-29`. An import must not take these for changes. A number or a date that somebody has typed in the spreadsheet
 * is saved in the same forms, and is read here too.
 */

import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { NUMBER } from './csv-text.js';

/** The order of the day, the month and the year in a date. */
export type DateOrder = 'dmy' | 'mdy' | 'ymd';

/** The kinds of values that spreadsheet programs have forms of their own for. Any other value is a text. */
export type ValueKind = 'number' | 'date' | 'boolean' | 'text';

/** How the cells of a column are written. */
export interface CellForm {
  /** The character between two cells of the file. */
  separator: string;
  /** The order that the column's dates are written in, if it is known. */
  dateOrder?: DateOrder;
}

const XSD = NAMESPACES.xsd;

const NUMERIC: ReadonlySet<string> = new Set(
  [
    'decimal', 'double', 'float', 'integer', 'long', 'int', 'short', 'byte',
    'nonNegativeInteger', 'positiveInteger', 'nonPositiveInteger', 'negativeInteger',
    'unsignedLong', 'unsignedInt', 'unsignedShort', 'unsignedByte',
  ].map((name) => XSD + name),
);

const BOOLEAN = /^(true|false)$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Matches a number with a decimal comma, such as `450,5`. */
const DECIMAL_COMMA = /^[+-]?\d*,\d+([eE][+-]?\d+)?$/;

/** Matches a number that can also have the comma between its thousands, such as `1,234`. */
const THOUSANDS = /^[+-]?\d{1,3},\d{3}$/;

/** Returns what kind of value a property has, by its datatype. If that is text or not known, the values themselves say it. */
export function kindOf(datatype: string | undefined, values: readonly string[]): ValueKind {
  if (datatype !== undefined && datatype !== `${XSD}string`) {
    if (NUMERIC.has(datatype)) return 'number';
    if (datatype === `${XSD}date`) return 'date';
    return datatype === `${XSD}boolean` ? 'boolean' : 'text';
  }
  if (values.length === 0) return 'text';
  if (values.every((value) => NUMBER.test(value))) return 'number';
  if (values.every((value) => ISO_DATE.test(value))) return 'date';
  return values.every((value) => BOOLEAN.test(value)) ? 'boolean' : 'text';
}

/**
 * Reads the cell of a value of this kind. Returns the value as a model writes it: `450.75` for `450,75`, `true` for
 * `TRUE`, `2027-01-05` for `5.1.2027`. Returns `meanings` if the cell can mean several values, such as 5 January and
 * 1 May. A cell that is written in no known form is returned as it is, without the spaces at its ends.
 */
export function readCell(cell: string, kind: ValueKind, form: CellForm): { value: string } | { meanings: string[] } {
  const typed = cell.trim();
  if (kind === 'boolean' && BOOLEAN.test(typed)) return { value: typed.toLowerCase() };
  const meanings = kind === 'number' ? numbersOf(typed, form) : kind === 'date' ? daysOf(typed, form.dateOrder) : [];
  if (meanings.length > 1) return { meanings };
  return { value: meanings[0] ?? typed };
}

/**
 * Checks whether a cell still says the value `text`. It does if the two differ only in what a spreadsheet program changes
 * by itself:
 *
 * - the capital letters of `true` and `false`;
 * - zeros at the beginning and the end of a number, and the comma for its decimal point;
 * - the digits that a program does not keep of a long number, or does not show;
 * - the form of a date.
 *
 * Spaces at the ends of the cell do not count either, because {@link readCell} takes them off. A text that has such spaces
 * in the model can still be cleaned: a cell without them says something else.
 */
export function saysTheSame(cell: string, text: string, form: CellForm): boolean {
  const value = text.replace(/\r\n?/g, '\n');
  const typed = cell.trim();
  if (cell === value || typed === value) return true;
  if (BOOLEAN.test(value)) return typed.toLowerCase() === value.toLowerCase();
  if (ISO_DATE.test(value)) {
    const days = daysOf(typed, form.dateOrder);
    return days.length > 0 && days.every((day) => isSameDay(day, value, typed));
  }
  return NUMBER.test(value) && numbersOf(typed, form).some((number) => isSameNumber(number, value));
}

/**
 * Returns the order that the dates in some cells are written in. `cells` has the text in the model and the cell for each.
 * The order that fits best can read the most cells as dates, and most of these are then the date in the model. Returns
 * `undefined` if two orders fit equally well, for example because every day is also a month.
 */
export function dateOrderOf(cells: Iterable<readonly [text: string, cell: string]>): DateOrder | undefined {
  const fits = new Map(DATE_ORDERS.map((order) => [order, 0]));
  for (const [text, cell] of cells) {
    for (const order of DATE_ORDERS) {
      const [day] = daysOf(cell, order);
      if (day === undefined) continue;
      const isUnchanged = ISO_DATE.test(text) && isSameDay(day, text, cell);
      // Almost every date with a year of two digits can be read with the year first, so this alone says nothing.
      const isWeak = order === 'ymd' && !hasFullYear(cell);
      fits.set(order, fits.get(order)! + (isUnchanged ? 2 : isWeak ? 0 : 1));
    }
  }
  const [best, second] = [...fits].sort(([, a], [, b]) => b - a);
  return best[1] > second[1] ? best[0] : undefined;
}

/** Returns the numbers that a cell can mean, with a decimal point, or none if it is no number. */
function numbersOf(cell: string, { separator }: CellForm): string[] {
  if (NUMBER.test(cell)) return [cell];
  // A file is separated by semicolons where the comma is the decimal point. One that is separated by tabs can come from
  // anywhere, so there `1,234` can also be one thousand two hundred thirty-four.
  if (separator === ',' || !DECIMAL_COMMA.test(cell)) return [];
  const isUnclear = separator !== ';' && THOUSANDS.test(cell);
  return [cell.replace(',', '.'), ...(isUnclear ? [cell.replace(',', '')] : [])];
}

/** Number of digits that Excel keeps of a number. It writes zeros for the others. */
const KEPT_DIGITS = 15;

/** Checks whether a number in a saved file is the number `value`, perhaps with fewer digits. */
function isSameNumber(saved: string, value: string): boolean {
  const [is, was] = [Number(saved), Number(value)];
  const [digits, before] = [digitsOf(saved), digitsOf(value)];
  if (digits.length > KEPT_DIGITS) {
    // Two such numbers can differ and be the same number here, so their digits are compared.
    const kept = [before, before.slice(0, KEPT_DIGITS).padEnd(before.length, '0'), digitsOf(String(rounded(was, KEPT_DIGITS)))];
    return Math.sign(is) === Math.sign(was) && kept.includes(digits);
  }
  return shownAs(was, saved).includes(is);
}

/** Returns a number and what is left of it when a spreadsheet program does not show all of its digits. */
function shownAs(value: number, saved: string): number[] {
  const inOneCell = 10 - Math.trunc(Math.abs(value)).toString().length;
  return [
    value,
    rounded(value, KEPT_DIGITS),
    // Excel shows a number with at most 11 characters, LibreOffice with at most 10 decimals.
    Number(value.toFixed(Math.max(0, inOneCell))),
    Number(value.toFixed(10)),
    // `1.23457E+12` has as many digits as it shows.
    ...(/e/i.test(saved) ? [rounded(value, digitsOf(saved).length)] : []),
  ];
}

function rounded(value: number, digits: number): number {
  return Number(value.toPrecision(Math.max(digits, 1)));
}

/** Returns the digits of a number without the zeros at its beginning, its decimal point and its exponent. */
function digitsOf(number: string): string {
  return number.replace(/e.*$/i, '').replace(/\D/g, '').replace(/^0+/, '');
}

const DATE_ORDERS: readonly DateOrder[] = ['dmy', 'mdy', 'ymd'];

/**
 * Matches the short dates of the world's regional settings: `29/12/2026`, `12/29/26`, `29. 12. 2026.`, `2026/12/29`. In
 * Bulgaria and North Macedonia `г.`, for *year*, follows the date.
 */
const SHORT_DATE = /^(\d{1,4})[./ -]{1,2}(\d{1,2})[./ -]{1,2}(\d{1,4})(\.| ?г\.)?$/;

/**
 * Returns the days that a cell can mean, each as `YYYY-MM-DD`, or none if it is no date. With an `order`, a cell means at
 * most one day. `2026-12-29` means the same day in every order.
 */
function daysOf(cell: string, order?: DateOrder): string[] {
  // Dates in Arabic can have invisible marks for the direction of writing.
  const text = cell.replace(/[\u200e\u200f]/g, '').trim();
  const [, a, b, c] = SHORT_DATE.exec(text) ?? [];
  if (a === undefined) return [];
  const readings: Record<DateOrder, () => string | undefined> = {
    dmy: () => dayOf(c, b, a),
    mdy: () => dayOf(c, a, b),
    ymd: () => dayOf(a, b, c),
  };
  if (ISO_DATE.test(text)) return listed(readings.ymd());
  if (order) return listed(readings[order]());
  // Few countries write a year of two digits first, so `29.12.26` is read so only if the column's other dates say it.
  const orders = a.length === 4 ? DATE_ORDERS : DATE_ORDERS.filter((each) => each !== 'ymd');
  return [...new Set(orders.flatMap((each) => listed(readings[each]())))];
}

/** Returns a day in a list, or an empty list for `undefined`. */
function listed(day: string | undefined): string[] {
  return day === undefined ? [] : [day];
}

/** Returns a day as `YYYY-MM-DD`, or `undefined` if there is no such day. */
function dayOf(year: string, month: string, day: string): string | undefined {
  if (year.length !== 4 && year.length !== 2) return undefined;
  // Two digits mean a year from 1969 to 2068, as in most programs.
  const y = Number(year) + (year.length === 4 ? 0 : Number(year) < 69 ? 2000 : 1900);
  const date = new Date(Date.UTC(y, Number(month) - 1, Number(day)));
  const exists = date.getUTCFullYear() === y && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day);
  return exists ? date.toISOString().slice(0, 10) : undefined;
}

/** Checks whether a day that was read from a cell is the day `date`. A year of two digits does not say the century. */
function isSameDay(day: string, date: string, cell: string): boolean {
  const from = hasFullYear(cell) ? 0 : 2;
  return day.slice(from) === date.slice(from);
}

function hasFullYear(cell: string): boolean {
  return /\d{4}/.test(cell);
}
