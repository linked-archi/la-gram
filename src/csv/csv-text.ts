/**
 * Writes a table as the text of a CSV file that spreadsheet programs open (Req 12.8), and reads such a file again
 * (Req 12.9). The format is RFC 4180: rows end with CRLF, and a cell is in quotation marks where its text would otherwise
 * be read as something else.
 */

/** The character between two cells of a row. */
export type CsvSeparator = ',' | ';' | '\t';

/** The most that an import reads. An export has no limit. */
export const CSV_LIMITS = { rows: 10_000, columns: 256, mebibytes: 8 } as const;

/** A row of a CSV file. */
export interface CsvRow {
  /** The row's number, as a spreadsheet program shows it. The first row of the file has the number 1. */
  number: number;
  /** The text of each cell, without the `'` that {@link csvText} puts in front of a formula. */
  cells: string[];
}

/** What the text of a CSV file has. */
export interface CsvTable {
  /** The character between two cells. It is another one than a {@link CsvSeparator} only if the file names it itself. */
  separator: string;
  rows: CsvRow[];
}

/** A CSV file that was read. It has at least one row that is not empty. */
export interface CsvFile extends CsvTable {
  /** The file's name, such as `applications.csv`. */
  name: string;
}

/**
 * Matches a text that a spreadsheet program runs as a formula, or whose first character it drops before it looks for
 * one. The signs `＝＋－＠` are full-width ones, which a Japanese keyboard writes. Some programs run a formula that
 * starts with one of them, too.
 */
const FORMULA = /^[\t\r\n]|^\s*[=+@＝＋－＠-]/;

/** Matches a formula that already has `'` in front in the model. */
const QUOTED_FORMULA = /^'+(?=[\t\r\n]|\s*[=+@＝＋－＠-])/;

/** Matches a number as a model writes it. A number with a sign, such as `-5`, is no formula. */
export const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/**
 * Returns the text of a CSV file with these rows. It starts with a byte order mark, because Excel reads accented
 * letters wrongly without one.
 *
 * A text that a spreadsheet program would run as a formula gets `'` in front. The model may come from somebody else,
 * and its texts must not run on the computer of the person who opens the file. A text that already starts with `'=`
 * gets a second `'`, so that the first `'` of a cell can always be taken off again.
 *
 * In the first row, a cell with any of the three separators is in quotation marks, because {@link readCsv} counts them
 * there to find the separator of the file.
 */
export function csvText(rows: readonly (readonly string[])[], separator: CsvSeparator): string {
  const cellOf = (text: string, isInFirstRow: boolean): string => {
    const cell = isFormula(text) ? `'${text}` : text;
    const isSplit = isInFirstRow ? /[,;\t]/.test(cell) : cell.includes(separator);
    return isSplit || /["\r\n]|^\s|\s$/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  };
  return `\ufeff${rows.map((row, i) => `${row.map((text) => cellOf(text, i === 0)).join(separator)}\r\n`).join('')}`;
}

function isFormula(text: string): boolean {
  return !NUMBER.test(text) && (FORMULA.test(text) || QUOTED_FORMULA.test(text));
}

/**
 * Reads the CSV file `name`. Throws an error if the file cannot be read, or if it is larger than {@link CSV_LIMITS}. The
 * error's message is written for the person who chose the file.
 */
export function readCsvFile(name: string, bytes: Uint8Array): CsvFile {
  const { rows: maxRows, columns: maxColumns, mebibytes } = CSV_LIMITS;
  if (bytes.length > mebibytes * 1024 * 1024) {
    throw new Error(`“${name}” is larger than ${mebibytes} MiB, the most that an import reads.`);
  }
  const text = decode(bytes);
  if (text === undefined) {
    throw new Error(`“${name}” is not saved as UTF-8. In Excel, save it as “CSV UTF-8 (Comma delimited)”.`);
  }
  const { separator, rows, unclosed } = readCsv(text);
  if (unclosed !== undefined) throw new Error(`“${name}” cannot be read: a quotation mark in row ${unclosed} is not closed.`);

  // Spreadsheet programs write empty rows and columns after the last one, up to the last cell that was ever filled.
  const filled = rows.filter(({ cells }) => cells.some(isFilled));
  if (filled.length === 0) throw new Error(`“${name}” is empty.`);
  const elements = filled.length - 1;
  if (elements > maxRows) {
    throw new Error(`“${name}” has ${elements.toLocaleString('en')} rows below the headings. An import reads at most ${maxRows.toLocaleString('en')}.`);
  }
  const columns = Math.max(...filled.map(({ cells }) => cells.reduce((last, cell, i) => (isFilled(cell) ? i + 1 : last), 0)));
  if (columns > maxColumns) throw new Error(`“${name}” has ${columns.toLocaleString('en')} columns. An import reads at most ${maxColumns}.`);
  return { name, separator, rows };
}

/** Returns whether a cell has anything but spaces. An import takes a cell without a text as one that says nothing. */
export function isFilled(cell: string): boolean {
  return cell.trim() !== '';
}

/**
 * Returns the text of a file that is saved as UTF-8, with or without a byte order mark, or as UTF-16 with one, as Excel
 * saves “Unicode Text”. Returns `undefined` for any other file. An older encoding is not guessed, because a wrong guess
 * would change the accented letters of names without anybody noticing.
 */
function decode(bytes: Uint8Array): string | undefined {
  const [first, second] = bytes;
  const encoding = first === 0xff && second === 0xfe ? 'utf-16le' : first === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    // UTF-16 without a mark can be valid UTF-8. Every other byte is then 0, which no text has.
    return text.includes('\0') ? undefined : text;
  } catch {
    return undefined;
  }
}

/**
 * Reads the text of a CSV file. The separator is the one that a first line such as `sep=;` names, which some programs
 * write for Excel. Without such a line it is the one that the first row has most often ({@link separatorOf}).
 *
 * Rows can end with CRLF, LF or CR. A line break inside a cell is read as LF. `unclosed` has the number of the row in
 * which a quotation mark is opened that the file never closes.
 */
export function readCsv(file: string): CsvTable & { unclosed?: number } {
  const text = file.replace(/^\ufeff/, '');
  const named = /^sep=(.)(\r\n|\r|\n)/i.exec(text);
  const separator = named ? named[1] : separatorOf(text);

  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let isQuoted = false;
  /** Whether the cell has begun. A quotation mark after its beginning is part of its text. */
  let hasBegun = false;
  const endCell = (): void => {
    cells.push(withoutProtection(cell));
    cell = '';
    hasBegun = false;
  };
  const endRow = (): void => {
    endCell();
    rows.push({ number: rows.length + 1, cells });
    cells = [];
  };

  for (let i = named ? named[0].length : 0; i < text.length; i++) {
    let c = text[i];
    const isLineBreak = c === '\r' || c === '\n';
    if (isLineBreak) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      c = '\n';
    }
    if (isQuoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else isQuoted = false;
    } else if (c === '"' && !hasBegun) {
      isQuoted = true;
      hasBegun = true;
    } else if (c === separator) {
      endCell();
    } else if (isLineBreak) {
      endRow();
    } else {
      cell += c;
      hasBegun = true;
    }
  }
  if (isQuoted) return { separator, rows, unclosed: rows.length + 1 };
  if (hasBegun || cells.length > 0) endRow();
  return { separator, rows };
}

/**
 * Returns the separator that the first row with a text has most often outside quotation marks. If two are equally often
 * there, it is the one that comes first in the row.
 */
function separatorOf(text: string): CsvSeparator {
  const counts = new Map<CsvSeparator, number>();
  let isQuoted = false;
  /** Whether a quotation mark here opens a cell, or continues one after a doubled quotation mark. */
  let canOpen = true;
  for (const c of text.replace(/^[\r\n]+/, '')) {
    if (isQuoted) {
      isQuoted = c !== '"';
    } else if (c === '"' && canOpen) {
      isQuoted = true;
    } else if (c === '\n' || c === '\r') {
      break;
    } else {
      const isSeparator = c === ',' || c === ';' || c === '\t';
      if (isSeparator) counts.set(c, (counts.get(c) ?? 0) + 1);
      canOpen = isSeparator;
    }
  }
  return [...counts].reduce((most, next) => (next[1] > most[1] ? next : most), [',', 0] as [CsvSeparator, number])[0];
}

/** Returns a cell's text without the `'` that {@link csvText} puts in front of a formula. */
function withoutProtection(cell: string): string {
  return cell.startsWith("'") && isFormula(cell.slice(1)) ? cell.slice(1) : cell;
}
