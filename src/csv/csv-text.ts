/**
 * Writes a table as the text of a CSV file that spreadsheet programs open (Req 12.8). The format is RFC 4180: rows end
 * with CRLF, and a cell is in quotation marks where its text would otherwise be read as something else.
 */

/** The character between two cells of a row. */
export type CsvSeparator = ',' | ';' | '\t';

/**
 * Matches a text that a spreadsheet program runs as a formula, or whose first character it drops before it looks for
 * one. The signs `＝＋－＠` are full-width ones, which a Japanese keyboard writes. Some programs run a formula that
 * starts with one of them, too.
 */
const FORMULA = /^[\t\r\n]|^\s*[=+@＝＋－＠-]/;

/** Matches a formula that already has `'` in front in the model. */
const QUOTED_FORMULA = /^'+(?=[\t\r\n]|\s*[=+@＝＋－＠-])/;

/** Matches a number. A number with a sign, such as `-5`, is no formula. */
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/**
 * Returns the text of a CSV file with these rows. It starts with a byte order mark, because Excel reads accented
 * letters wrongly without one.
 *
 * A text that a spreadsheet program would run as a formula gets `'` in front. The model may come from somebody else,
 * and its texts must not run on the computer of the person who opens the file. A text that already starts with `'=`
 * gets a second `'`, so that the first `'` of a cell can always be taken off again.
 */
export function csvText(rows: readonly (readonly string[])[], separator: CsvSeparator): string {
  const cellOf = (text: string): string => {
    const cell = isFormula(text) ? `'${text}` : text;
    return cell.includes(separator) || /["\r\n]|^\s|\s$/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  };
  return `\ufeff${rows.map((row) => `${row.map(cellOf).join(separator)}\r\n`).join('')}`;
}

function isFormula(text: string): boolean {
  return !NUMBER.test(text) && (FORMULA.test(text) || QUOTED_FORMULA.test(text));
}
