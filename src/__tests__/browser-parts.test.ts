/** How `scripts/browser-parts.mjs` divides the browser suite (`npm run test:browser:parts`). */
import { describe, expect, it } from 'vitest';
// @ts-expect-error — a script, plain JavaScript without types.
import { partsOf, patternOf, resultOf } from '../../scripts/browser-parts.mjs';

interface Part {
  name: string;
  file: string;
  tests: string[];
  pattern?: string;
}
const WORKBENCH = '/la-gram/tests/browser/workbench.spec.ts';
/** Names as Vitest lists them: a group for each number, with that many tests. */
const suite = (...sizes: number[]): string[] =>
  sizes.flatMap((size, group) => Array.from({ length: size }, (_, test) => `group ${group + 1} > test ${test + 1}`));

describe('the parts of the browser suite', () => {
  it('have every test once, about 20 each, and keep the tests of a group together', () => {
    const tests = suite(16, 1, 12, 7, 3, 9, 2, 5, 4, 11);
    const parts: Part[] = partsOf(WORKBENCH, tests);
    expect(parts.map(({ name }) => name)).toEqual(['workbench-1', 'workbench-2', 'workbench-3', 'workbench-4']);
    expect(parts.flatMap((part) => part.tests).sort()).toEqual([...tests].sort());
    for (const { tests: own } of parts) {
      expect(own.length).toBeGreaterThanOrEqual(15);
      expect(own.length).toBeLessThanOrEqual(20);
      const groups = new Set(own.map((test) => test.split(' > ')[0]));
      expect(own).toEqual([...groups].flatMap((group) => tests.filter((test) => test.startsWith(`${group} > `))));
    }
  });

  it('have no empty one when a file has fewer groups than parts', () => {
    expect(partsOf(WORKBENCH, suite(50, 2)).map((part: Part) => part.tests.length)).toEqual([50, 2]);
  });

  it('leave a file whole whose groups may share a page', () => {
    const file = '/la-gram/tests/browser/smoke.spec.ts';
    expect(partsOf(file, suite(30, 30))).toEqual([{ name: 'smoke', file, tests: suite(30, 30) }]);
  });

  it('are run by a pattern that fits their tests and no other', () => {
    const tests = ['search (Req 1.2) > finds “a|b”, [c] and $d?', 'search > in groups > costs > 5 EUR'];
    const pattern = new RegExp(patternOf(tests));
    // Vitest puts a space between a group and its test. The last ` > ` belongs to the name of a test.
    expect(pattern.test('search (Req 1.2) finds “a|b”, [c] and $d?')).toBe(true);
    expect(pattern.test('search in groups costs > 5 EUR')).toBe(true);
    for (const other of ['search (Req 1.2) finds “a', 'search in groups costs > 5 EUR more', 'search (Req 1x2) finds “a|b”, [c] and $d?', 'a search in groups costs > 5 EUR']) {
      expect(pattern.test(other)).toBe(false);
    }
  });

  it('say which of their tests failed and which did not run, and pass over the other tests of the file', () => {
    const result = (ancestorTitles: string[], title: string, status: string, failureMessages: string[] = []) => ({ ancestorTitles, title, status, failureMessages });
    const report = {
      testResults: [
        {
          assertionResults: [
            result(['search'], 'finds a name', 'passed'),
            result(['search', 'in groups'], 'costs > 5 EUR', 'failed', ['Error: timed out\n    at until (harness.ts:7)']),
            result(['search'], 'finds nothing', 'skipped'),
            result(['nesting'], 'runs in another part', 'skipped'),
          ],
        },
      ],
    };
    const tests = ['search > finds a name', 'search > in groups > costs > 5 EUR', 'search > finds nothing'];
    expect(resultOf(tests, report)).toEqual({
      passed: 1,
      failed: [{ name: 'search > in groups > costs > 5 EUR', status: 'failed', error: 'Error: timed out' }],
      missing: ['search > finds nothing'],
    });
    // Vitest has stopped before it wrote a report.
    expect(resultOf(tests, { testResults: [] })).toEqual({ passed: 0, failed: [], missing: tests });
  });
});
