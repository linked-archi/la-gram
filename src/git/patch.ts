/**
 * A file as it was before a commit, worked out from the file after it and the commit's patch for it (Task
 * 21's Git history, read faster): the unified diff hunks GitHub's commit API (`files[].patch`) and GitLab's
 * commit diff (`diff`) give, taken back one by one.
 *
 * Nothing is guessed. Every line a hunk names on the later side — context and added — must be the text's,
 * at the place the hunk says; the hunks must follow one another and add up on both sides; and a "No newline
 * at end of file" must be at the end. A patch that does not fit the text — cut short, or of another version
 * — gives `undefined`, and the caller reads the file instead. The lines a hunk removes are the host's word
 * for what was there: what is checked is that the patch is this text's, which the commit's patch is.
 */

/** A line of a hunk: kept (`' '`), removed (`'-'`) or added (`'+'`), and whether it ends its file without a newline. */
interface HunkLine {
  mark: ' ' | '-' | '+';
  text: string;
  noNewline: boolean;
}

/** A hunk: where it starts on each side and how many lines it has there, and its lines. */
interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: HunkLine[];
}

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** A patch's hunks; `undefined` where it is not one, or is cut short. */
export function parsePatch(patch: string): Hunk[] | undefined {
  const lines = patch.split('\n');
  const hunks: Hunk[] = [];
  let i = 0;
  // GitLab's unified form starts with the files' names (`---`, `+++`): before the first hunk.
  while (i < lines.length && !lines[i]!.startsWith('@@')) i++;
  while (i < lines.length) {
    // The patch's own last newline, or none.
    if (lines[i] === '' && i === lines.length - 1) break;
    const header = HEADER.exec(lines[i]!);
    if (!header) return undefined;
    const hunk: Hunk = {
      oldStart: Number(header[1]),
      oldCount: header[2] === undefined ? 1 : Number(header[2]),
      newStart: Number(header[3]),
      newCount: header[4] === undefined ? 1 : Number(header[4]),
      lines: [],
    };
    i++;
    let olds = 0;
    let news = 0;
    while (olds < hunk.oldCount || news < hunk.newCount) {
      if (i >= lines.length) return undefined;
      const line = lines[i++]!;
      if (line.startsWith('\\')) {
        // "\ No newline at end of file": of the line before it, on its side (both, for a kept line).
        const last = hunk.lines.at(-1);
        if (!last) return undefined;
        last.noNewline = true;
        continue;
      }
      // An empty line is not one: a kept empty line is a space, as both hosts give it. Read as one, the
      // patch's own last newline would hide a hunk cut short.
      const mark = line[0];
      if (mark !== ' ' && mark !== '-' && mark !== '+') return undefined;
      if (mark !== '+') olds++;
      if (mark !== '-') news++;
      hunk.lines.push({ mark, text: line.slice(1), noNewline: false });
    }
    if (olds !== hunk.oldCount || news !== hunk.newCount) return undefined;
    // The last line's "\ No newline at end of file", after the hunk's count is reached.
    if (i < lines.length && lines[i]!.startsWith('\\')) {
      hunk.lines.at(-1)!.noNewline = true;
      i++;
    }
    hunks.push(hunk);
  }
  return hunks;
}

/** How many lines a patch's hunks add and remove, as GitHub counts a file's `additions` and `deletions`. */
export interface LineCounts {
  added: number;
  removed: number;
}

/**
 * The text before a commit, from the text after it and the commit's patch for the file; `undefined` when
 * the patch does not fit the text, has no hunk — then it says nothing of the text before — or adds and
 * removes other than `counts`, where the host says: a patch cut after a whole hunk fits the text, but not
 * the counts.
 */
export function textBefore(after: string, patch: string, counts?: LineCounts): string | undefined {
  const hunks = parsePatch(patch);
  if (!hunks || hunks.length === 0) return undefined;
  if (counts) {
    const marks = hunks.flatMap((hunk) => hunk.lines.map((line) => line.mark));
    if (marks.filter((m) => m === '+').length !== counts.added || marks.filter((m) => m === '-').length !== counts.removed) return undefined;
  }
  const ends = after.endsWith('\n');
  const text = after === '' ? [] : (ends ? after.slice(0, -1) : after).split('\n');
  const before: string[] = [];
  /** The next line of `text` not yet taken. */
  let at = 0;
  /** Where `before`'s last line came from: a hunk (and whether it ends its file without a newline), or a stretch both sides share. */
  let lastBefore: { fromHunk: boolean; noNewline: boolean } = { fromHunk: false, noNewline: false };
  /** Likewise `text`'s last line taken. */
  let lastAfter: { fromHunk: boolean; noNewline: boolean } = { fromHunk: false, noNewline: false };
  for (const hunk of hunks) {
    // Nothing follows a line that ends its file.
    if (lastBefore.noNewline || lastAfter.noNewline) return undefined;
    // A hunk with no line on a side is placed after the line it names there; else at it.
    const start = hunk.newCount === 0 ? hunk.newStart : hunk.newStart - 1;
    if (start < at || start > text.length) return undefined;
    for (; at < start; at++) {
      before.push(text[at]!);
      lastBefore = { fromHunk: false, noNewline: false };
      lastAfter = { fromHunk: false, noNewline: false };
    }
    if (before.length !== (hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1)) return undefined;
    for (const line of hunk.lines) {
      if (line.mark !== '-') {
        if (lastAfter.noNewline || text[at] !== line.text) return undefined;
        at++;
        lastAfter = { fromHunk: true, noNewline: line.noNewline };
      }
      if (line.mark !== '+') {
        if (lastBefore.noNewline) return undefined;
        before.push(line.text);
        lastBefore = { fromHunk: true, noNewline: line.noNewline };
      }
    }
  }
  const shared = text.length - at;
  // A line ending its file without a newline must be the last; and the later side's must be the text's.
  if (shared > 0 && (lastAfter.noNewline || lastBefore.noNewline)) return undefined;
  if (shared === 0 && text.length > 0) {
    // The text's last line from a hunk: as the hunk says. From before a hunk that only removes: a line that
    // was followed by others, so with its newline — without one now, the hunk would have it, changed.
    if (lastAfter.fromHunk ? lastAfter.noNewline === ends : !ends) return undefined;
  }
  for (; at < text.length; at++) before.push(text[at]!);
  if (before.length === 0) return '';
  // Its last line from a stretch both sides share ends as the text does; from a hunk, as the hunk says. A
  // line kept from before a hunk that adds the file's last lines had its newline: without one, it would be
  // in the hunk, removed and added again.
  const endsBefore = shared > 0 ? ends : lastBefore.fromHunk ? !lastBefore.noNewline : true;
  return before.join('\n') + (endsBefore ? '\n' : '');
}
