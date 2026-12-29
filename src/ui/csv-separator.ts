/**
 * The separator of the CSV files that *Export CSV…* writes (Req 12.8). A spreadsheet program expects the separator of the
 * computer's regional settings, which a web page cannot read. So the export asks for it, and the browser remembers the
 * answer.
 */

import type { CsvSeparator } from '../csv/csv-text.js';
import type { FormField } from './dialogs.js';

/** localStorage key of the setting. */
const CSV_SEPARATOR_KEY = 'la-gram:csv-separator';

/** The separators, by the names that the dialog and the browser's storage know them by. */
export const CSV_SEPARATORS = { comma: ',', semicolon: ';', tab: '\t' } as const satisfies Record<string, CsvSeparator>;

export type CsvSeparatorName = keyof typeof CSV_SEPARATORS;

/**
 * Returns the separator that was chosen last. If there is none, returns the one that is likely where the browser's
 * language is spoken: a semicolon if numbers have a decimal comma there, else a comma.
 */
export function csvSeparator(): CsvSeparatorName {
  try {
    const remembered = globalThis.localStorage?.getItem(CSV_SEPARATOR_KEY);
    if (remembered && Object.hasOwn(CSV_SEPARATORS, remembered)) return remembered as CsvSeparatorName;
  } catch {
    // The browser lets the page store nothing.
  }
  return hasDecimalComma(globalThis.navigator?.language) ? 'semicolon' : 'comma';
}

/** Remembers the separator in this browser. */
export function rememberCsvSeparator(separator: CsvSeparatorName): void {
  try {
    globalThis.localStorage?.setItem(CSV_SEPARATOR_KEY, separator);
  } catch {
    // The browser lets the page store nothing. The next export proposes the likely one again.
  }
}

/** Returns the field *Separator* of the export's dialog. Its value is a {@link CsvSeparatorName}. */
export function csvSeparatorField(): FormField {
  return {
    name: 'separator',
    label: 'Separator',
    type: 'select',
    value: csvSeparator(),
    options: [
      { value: 'comma', label: 'Comma (,)' },
      { value: 'semicolon', label: 'Semicolon (;)' },
      { value: 'tab', label: 'Tab' },
    ] satisfies Array<{ value: CsvSeparatorName; label: string }>,
    hint:
      'Excel takes the separator from your computer’s regional settings. In most of Europe it is a semicolon, ' +
      'elsewhere a comma. If the file opens in a single column, export it again with the other one.',
  };
}

function hasDecimalComma(language: string | undefined): boolean {
  try {
    return new Intl.NumberFormat(language).format(1.5).includes(',');
  } catch {
    // Chrome can report a language that is not a valid language tag, such as `en-US@posix`.
    return false;
  }
}
