import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fileNameOf } from '../file-name.js';

describe('fileNameOf', () => {
  it.each([
    ['Acme online shop', 'Acme-online-shop'],
    ['Онлайн магазин', 'Онлайн-магазин'],
    ['Ηλεκτρονικό κατάστημα', 'Ηλεκτρονικό-κατάστημα'],
    ['注文管理', '注文管理'],
    ['متجر إلكتروني', 'متجر-إلكتروني'],
    // The vowel signs of Hindi and an accent written as a character of its own are marks, not letters.
    ['ऑनलाइन दुकान', 'ऑनलाइन-दुकान'],
    ['Cafe\u0301 menu', 'Cafe\u0301-menu'],
    ['Phase ٢ of 3', 'Phase-٢-of-3'],
  ])('keeps the letters and digits of every script: “%s” is %s', (name, file) => {
    expect(fileNameOf(name, 'model')).toBe(file);
  });

  it.each([
    ['v1.2_final-draft', 'v1.2_final-draft'],
    ['Orders – 2026', 'Orders-2026'],
    ['a/b\\c:d*e?f"g<h>i|j', 'a-b-c-d-e-f-g-h-i-j'],
    ['two\nlines\tand a tab', 'two-lines-and-a-tab'],
    // The heart is followed by an invisible mark, which asks for its coloured form.
    ['I ❤\ufe0f shops', 'I-shops'],
  ])('replaces a run of other characters with one hyphen: “%s” is %s', (name, file) => {
    expect(fileNameOf(name, 'model')).toBe(file);
  });

  it.each([
    ['(draft) Orders!', 'draft-Orders'],
    ['.hidden', 'hidden'],
    ['Version 2.', 'Version-2'],
    ['../../orders', 'orders'],
  ])('leaves out hyphens and dots at the start and the end: “%s” is %s', (name, file) => {
    expect(fileNameOf(name, 'model')).toBe(file);
  });

  it.each([[undefined], [''], [' '], ['…'], ['..'], ['❤\ufe0f']])('returns the fallback when nothing is left of %j', (name) => {
    expect(fileNameOf(name, 'view')).toBe('view');
  });

  it('gives a name without characters that a file system refuses, whatever the text', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (name) => {
        const file = fileNameOf(name, 'model');
        expect(file).not.toBe('');
        expect(file).not.toMatch(/[\s/\\:*?"<>|\p{C}\p{Z}\p{S}]|^[-.]|[-.]$/u);
        // Applied to its own result, the rule changes nothing.
        expect(fileNameOf(file, 'model')).toBe(file);
      }),
      { numRuns: 2000 },
    );
  });
});
