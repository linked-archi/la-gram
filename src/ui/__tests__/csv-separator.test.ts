// @vitest-environment jsdom

/** The separator that *Export CSV…* proposes and remembers (Req 12.8). */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CSV_SEPARATORS, csvSeparator, csvSeparatorField, rememberCsvSeparator } from '../csv-separator.js';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const browserIn = (language: string) => vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);

describe('csvSeparator', () => {
  it.each([
    ['en-US', 'comma'],
    ['en-GB', 'comma'],
    ['de-CH', 'comma'],
    ['ja', 'comma'],
    ['de', 'semicolon'],
    ['fr-FR', 'semicolon'],
    ['nl-NL', 'semicolon'],
    ['bg-BG', 'semicolon'],
    ['pt-BR', 'semicolon'],
  ])('proposes, in a browser in %s, the %s', (language, separator) => {
    browserIn(language);
    expect(csvSeparator()).toBe(separator);
  });

  it('proposes a comma where the browser reports a language that is none', () => {
    browserIn('en-US@posix');
    expect(csvSeparator()).toBe('comma');
  });

  it.each(['comma', 'semicolon', 'tab'] as const)('returns the %s once it was chosen, whatever the language', (separator) => {
    browserIn(separator === 'comma' ? 'de' : 'en-US');
    rememberCsvSeparator(separator);
    expect(csvSeparator()).toBe(separator);
    expect(csvSeparatorField().value).toBe(separator);
  });

  it('takes no notice of a stored text that names no separator', () => {
    browserIn('de');
    for (const text of ['', ';', 'toString']) {
      localStorage.setItem('la-gram:csv-separator', text);
      expect(csvSeparator()).toBe('semicolon');
    }
  });

  it('works where the browser lets the page store nothing', () => {
    browserIn('en-US');
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    });
    expect(() => rememberCsvSeparator('tab')).not.toThrow();
    expect(csvSeparator()).toBe('comma');
  });
});

it('offers each separator in the dialog', () => {
  expect(csvSeparatorField().options!.map(({ value }) => value)).toEqual(Object.keys(CSV_SEPARATORS));
});
