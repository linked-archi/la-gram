/**
 * The file before a commit, from the file after it and the commit's patch (Task 21's Git history): every
 * patch below is what `git diff` wrote for the two versions, as GitHub's commit API and GitLab's commit
 * diff give it. A patch that does not fit the text gives nothing, never a guess.
 */
import { describe, it, expect } from 'vitest';
import { parsePatch, textBefore } from '../patch.js';

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}\n`).join('');
const FIFTEEN = lines(15);
const TEN = lines(10);

/** Two versions and `git diff -U3` of them (`-U0` where said), from its first hunk. */
const CASES: Array<{ name: string; before: string; after: string; patch: string }> = [
  {
    name: 'two hunks',
    before: FIFTEEN,
    after: FIFTEEN.replace('line 2\n', 'line two\n').replace('line 14\n', 'line fourteen\n'),
    patch: '@@ -1,5 +1,5 @@\n line 1\n-line 2\n+line two\n line 3\n line 4\n line 5\n@@ -11,5 +11,5 @@ line 10\n line 11\n line 12\n line 13\n-line 14\n+line fourteen\n line 15\n',
  },
  {
    name: 'changes close together, in one hunk',
    before: FIFTEEN,
    after: FIFTEEN.replace('line 5\n', 'line five\n').replace('line 9\n', 'line nine\n'),
    patch: '@@ -2,11 +2,11 @@ line 1\n line 2\n line 3\n line 4\n-line 5\n+line five\n line 6\n line 7\n line 8\n-line 9\n+line nine\n line 10\n line 11\n line 12\n',
  },
  {
    name: 'a line added at the start, the last removed',
    before: FIFTEEN,
    after: `line 0\n${FIFTEEN.replace('line 15\n', '')}`,
    patch: '@@ -1,3 +1,4 @@\n+line 0\n line 1\n line 2\n line 3\n@@ -12,4 +13,3 @@ line 11\n line 12\n line 13\n line 14\n-line 15\n',
  },
  {
    name: 'the end loses its newline',
    before: FIFTEEN,
    after: FIFTEEN.slice(0, -1),
    patch: '@@ -12,4 +12,4 @@ line 11\n line 12\n line 13\n line 14\n-line 15\n+line 15\n\\ No newline at end of file\n',
  },
  {
    name: 'the end gains its newline',
    before: FIFTEEN.slice(0, -1),
    after: FIFTEEN,
    patch: '@@ -12,4 +12,4 @@ line 11\n line 12\n line 13\n line 14\n-line 15\n\\ No newline at end of file\n+line 15\n',
  },
  {
    name: 'the last line changed, neither side ending with a newline',
    before: FIFTEEN.slice(0, -1),
    after: FIFTEEN.slice(0, -1).replace('line 15', 'line fifteen'),
    patch: '@@ -12,4 +12,4 @@ line 11\n line 12\n line 13\n line 14\n-line 15\n\\ No newline at end of file\n+line fifteen\n\\ No newline at end of file\n',
  },
  { name: 'an empty file filled', before: '', after: 'a\nb\n', patch: '@@ -0,0 +1,2 @@\n+a\n+b\n' },
  { name: 'a file emptied', before: 'a\nb\n', after: '', patch: '@@ -1,2 +0,0 @@\n-a\n-b\n' },
  {
    name: 'lines that look like a patch’s own',
    before: 'x\n@@ -1 +1 @@\n\\ no\n-a\n+b\n  indented\ny\n',
    after: 'x\n@@ -1 +1 @@\n\\ no\n-a\n+c\n  indented\ny\nz\n',
    patch: '@@ -2,6 +2,7 @@ x\n @@ -1 +1 @@\n \\ no\n -a\n-+b\n++c\n   indented\n y\n+z\n',
  },
  {
    name: 'CRLF lines, and other scripts',
    before: 'α\r\nβ\r\nγ\r\n',
    after: 'α\r\nβeta 中\r\nγ\r\n',
    patch: '@@ -1,3 +1,3 @@\n α\r\n-β\r\n+βeta 中\r\n γ\r\n',
  },
  {
    name: 'no context (-U0): lines inserted, one removed',
    before: TEN,
    after: TEN.replace('line 3\n', 'line 3\nnew a\nnew b\n').replace('line 8\n', ''),
    patch: '@@ -3,0 +4,2 @@ line 3\n+new a\n+new b\n@@ -8 +9,0 @@ line 7\n-line 8\n',
  },
  { name: 'empty lines kept', before: 'a\n\nb\n\nc\n', after: 'a\n\nB\n\nc\n', patch: '@@ -1,5 +1,5 @@\n a\n \n-b\n+B\n \n c\n' },
];

describe('the file before a commit, from its patch', () => {
  it.each(CASES)('$name', ({ before, after, patch }) => {
    expect(textBefore(after, patch)).toBe(before);
  });

  it('as GitHub gives a patch, without its last newline; as GitLab’s unified form, after the files’ names', () => {
    for (const { before, after, patch } of CASES) {
      expect(textBefore(after, patch.slice(0, -1))).toBe(before);
      expect(textBefore(after, `--- a/models/shop.ttl\n+++ b/models/shop.ttl\n${patch}`)).toBe(before);
    }
  });

  it('with the lines it adds and removes as the host counts them', () => {
    const { before, after, patch } = CASES[0]!;
    expect(textBefore(after, patch, { added: 2, removed: 2 })).toBe(before);
  });
});

describe('a patch that does not fit the text gives nothing', () => {
  const [twoHunks] = CASES;
  const { after, patch } = twoHunks!;

  it('a patch of another version: a line it names is not the text’s', () => {
    expect(textBefore(after.replace('line 4\n', 'line four\n'), patch)).toBeUndefined();
    expect(textBefore(after.replace('line two\n', 'line 2\n'), patch)).toBeUndefined();
  });

  it('a hunk at another place on either side, or out of order', () => {
    expect(textBefore(after, patch.replace('@@ -11,5 +11,5 @@', '@@ -11,5 +10,5 @@'))).toBeUndefined();
    expect(textBefore(after, patch.replace('@@ -11,5 +11,5 @@', '@@ -12,5 +11,5 @@'))).toBeUndefined();
    const [first, second] = patch.split(/(?=^@@)/m);
    expect(textBefore(after, `${second}${first}`)).toBeUndefined();
  });

  it('cut short, or with a line it cannot have', () => {
    expect(textBefore(after, patch.split('\n').slice(0, -3).join('\n'))).toBeUndefined();
    expect(textBefore(after, patch.replace(' line 3\n', '?line 3\n'))).toBeUndefined();
    // The patch's own last newline is not a line of the hunk: an empty kept line is a space.
    expect(parsePatch('@@ -1,2 +1,2 @@\n a\n')).toBeUndefined();
    expect(textBefore('a\n\nB\n\nc\n', '@@ -1,5 +1,5 @@\n a\n\n-b\n+B\n\n c\n')).toBeUndefined();
  });

  it('cut after a whole hunk: it fits the text, not the lines the host says it adds and removes', () => {
    const [first] = patch.split(/(?=^@@)/m);
    expect(textBefore(after, first!)).toBe(FIFTEEN.replace('line 14\n', 'line fourteen\n'));
    expect(textBefore(after, first!, { added: 2, removed: 2 })).toBeUndefined();
    expect(textBefore(after, patch, { added: 2, removed: 1 })).toBeUndefined();
  });

  it('nothing to take back: no hunk, or not a patch', () => {
    expect(textBefore(after, '')).toBeUndefined();
    expect(textBefore(after, '--- a/f\n+++ b/f\n')).toBeUndefined();
    expect(textBefore(after, 'Binary files differ')).toBeUndefined();
  });

  it('a file’s missing last newline that the text does not have, or not at its end', () => {
    const loses = CASES.find((c) => c.name === 'the end loses its newline')!;
    expect(textBefore(loses.after, loses.patch)).toBe(loses.before);
    // The patch says the text ends without a newline; this one has it.
    expect(textBefore(`${loses.after}\n`, loses.patch)).toBeUndefined();
    // The text lost its newline, and the patch does not say so.
    expect(textBefore(loses.after, loses.patch.replace('\\ No newline at end of file\n', ''))).toBeUndefined();
    // Said of a line that has others after it.
    expect(textBefore(after, patch.replace(' line 5\n', ' line 5\n\\ No newline at end of file\n'))).toBeUndefined();
  });
});
