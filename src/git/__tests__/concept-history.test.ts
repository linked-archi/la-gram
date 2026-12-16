/**
 * A concept's history (Req 18.33), read from commits and what each changed: the commits that changed the
 * concept, newest first; read as far as asked — so many commits found, so many looked at, the commit that
 * made it, the end of the file's history — and on from there; a reading that fails goes on from the commit
 * it failed at.
 */
import { describe, it, expect } from 'vitest';
import { diffByElement } from '@linked.archi/kernel/model-manager/model-diff.js';
import type { HistoryGitCommit } from '../../ui/panels/history-panel.js';
import { changesOf, type CommitChanges, type ConceptChanged } from '../commit-changes.js';
import { COMMITS_AHEAD, ConceptHistory, movedFrom, type ConceptHistoryFrom } from '../concept-history.js';

const EX = 'https://example.org/m/';
const CLERK = `${EX}clerk`;
const commit = (id: string, parent?: string): HistoryGitCommit => ({
  commit: id,
  parents: parent ? [parent] : [],
  author: 'Ada',
  date: '2026-11-05T09:00:00Z',
  message: `Commit ${id}`,
  webUrl: `https://host/commit/${id}`,
});
const touch = (id: string, status: ConceptChanged['status'], rest: Partial<ConceptChanged> = {}): ConceptChanged => ({
  subject: `${EX}${id}`,
  kind: 'element',
  status,
  ...rest,
});

/** A file's history, newest first: each commit with what it changed; listed `perPage` a page. */
function history(changes: Array<[string, ConceptChanged[]]>, perPage = 3) {
  const commits = changes.map(([id], i) => commit(id, changes[i + 1]?.[0]));
  const asked: string[] = [];
  const ahead: string[][] = [];
  const pages: number[] = [];
  let failing: string | undefined;
  const from: ConceptHistoryFrom = {
    commits: async (page) => {
      pages.push(page);
      return { commits: commits.slice((page - 1) * perPage, page * perPage), more: commits.length > page * perPage };
    },
    changed: async (c): Promise<CommitChanges> => {
      asked.push(c.commit);
      if (failing === c.commit) throw new Error('The limit of requests to github.com is reached.');
      return { concepts: changes.find(([id]) => id === c.commit)![1] };
    },
    ahead: (next) => ahead.push(next.map((c) => c.commit)),
  };
  return { from, asked, ahead, pages, fail: (id: string | undefined) => (failing = id) };
}

/** Seven commits: the clerk made in c2, renamed in c4 and c6; other concepts in between. */
const SEVEN: Array<[string, ConceptChanged[]]> = [
  ['c7', [touch('till', 'changed')]],
  ['c6', [touch('clerk', 'changed', { edit: { by: 'Ada', at: '2026-12-01T09:00:00Z' } }), touch('till', 'added')]],
  ['c5', []],
  ['c4', [touch('shop', 'changed'), touch('clerk', 'changed')]],
  ['c3', [touch('shop', 'added')]],
  ['c2', [touch('clerk', 'added', { kind: 'element' })]],
  ['c1', [touch('model', 'added', { kind: 'model' })]],
];

describe('a concept’s history', () => {
  it('the commits that changed it, newest first, each with how and the record of its edit; read to the commit that made it', async () => {
    const { from, asked } = history(SEVEN);
    const walk = new ConceptHistory(from, CLERK);
    expect([walk.entries, walk.scanned, walk.stopped]).toEqual([[], 0, undefined]);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => [e.commit.commit, e.status, e.kind])).toEqual([
      ['c6', 'changed', 'element'],
      ['c4', 'changed', 'element'],
      ['c2', 'added', 'element'],
    ]);
    expect(walk.entries[0]!.edit).toEqual({ by: 'Ada', at: '2026-12-01T09:00:00Z' });
    expect(walk.entries[1]).not.toHaveProperty('edit');
    expect(walk.entries[0]!.commit.message).toBe('Commit c6');
    // The commit before the one that made it is not asked about.
    expect(asked).toEqual(['c7', 'c6', 'c5', 'c4', 'c3', 'c2']);
    expect([walk.scanned, walk.stopped]).toEqual([6, 'made']);
  });

  it('read as far as asked, and on from there: so many found, then more', async () => {
    const { from, asked, pages } = history(SEVEN);
    const walk = new ConceptHistory(from, CLERK);
    expect(await walk.more(1)).toBe('found');
    expect([walk.entries.map((e) => e.commit.commit), asked, pages]).toEqual([['c6'], ['c7', 'c6'], [1]]);
    expect(await walk.more(1)).toBe('found');
    expect([walk.entries.map((e) => e.commit.commit), asked, pages]).toEqual([['c6', 'c4'], ['c7', 'c6', 'c5', 'c4'], [1, 2]]);
    expect(await walk.more(5)).toBe('made');
    expect([walk.scanned, pages]).toEqual([6, [1, 2]]);
  });

  it('no further than so many commits looked at, whatever is found; nothing is asked ahead of where it stops', async () => {
    const { from, asked, ahead } = history(SEVEN, 7);
    const walk = new ConceptHistory(from, CLERK);
    expect(await walk.more(10, { within: 3 })).toBe('looked');
    expect([walk.entries.map((e) => e.commit.commit), walk.scanned, asked]).toEqual([['c6'], 3, ['c7', 'c6', 'c5']]);
    expect(ahead).toEqual([['c6', 'c5'], ['c5']]);
    // Found as many as asked for with the last commit it may look at: found, not looked.
    expect(await walk.more(1, { within: 1 })).toBe('found');
    expect(walk.entries.map((e) => e.commit.commit)).toEqual(['c6', 'c4']);
    expect(await walk.more(10, { within: 50 })).toBe('made');
    expect(walk.scanned).toBe(6);
  });

  it('past the commit that made it, when asked to go on: a concept removed and brought back was made twice', async () => {
    const { from } = history([
      ['c5', [touch('clerk', 'changed')]],
      ['c4', [touch('clerk', 'added')]],
      ['c3', [touch('clerk', 'removed')]],
      ['c2', [touch('clerk', 'added')]],
      ['c1', []],
    ]);
    const walk = new ConceptHistory(from, CLERK);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => e.commit.commit)).toEqual(['c5', 'c4']);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => [e.commit.commit, e.status])).toEqual([
      ['c5', 'changed'],
      ['c4', 'added'],
      ['c3', 'removed'],
      ['c2', 'added'],
    ]);
    expect(await walk.more(10)).toBe('end');
    expect(await walk.more(10)).toBe('end');
    expect(walk.scanned).toBe(5);
  });

  it('a concept no commit changed: the whole history looked at, nothing found', async () => {
    const { from, asked } = history(SEVEN);
    const walk = new ConceptHistory(from, `${EX}nobody`);
    expect(await walk.more(10)).toBe('end');
    expect([walk.entries, walk.scanned, asked.length]).toEqual([[], 7, 7]);
    // A file with no commits.
    const none = new ConceptHistory(history([]).from, CLERK);
    expect(await none.more(10)).toBe('end');
    expect(none.scanned).toBe(0);
  });

  it('the next commits are named ahead of each one asked about, within the page', async () => {
    const { from, ahead } = history(SEVEN, 6);
    await new ConceptHistory(from, CLERK).more(1);
    expect(COMMITS_AHEAD).toBe(4);
    expect(ahead).toEqual([
      ['c6', 'c5', 'c4', 'c3'],
      ['c5', 'c4', 'c3', 'c2'],
    ]);
  });

  it('a reading that fails keeps what it found, and goes on from the commit it failed at', async () => {
    const { from, asked, fail } = history(SEVEN);
    const walk = new ConceptHistory(from, CLERK);
    fail('c4');
    await expect(walk.more(10)).rejects.toThrow('The limit of requests');
    expect([walk.entries.map((e) => e.commit.commit), walk.scanned, walk.stopped]).toEqual([['c6'], 3, undefined]);
    fail(undefined);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => e.commit.commit)).toEqual(['c6', 'c4', 'c2']);
    expect(asked).toEqual(['c7', 'c6', 'c5', 'c4', 'c4', 'c3', 'c2']);
  });

  it('a reading no longer wanted stops before the next commit, and can go on later', async () => {
    const { from, asked } = history(SEVEN);
    const walk = new ConceptHistory(from, CLERK);
    const controller = new AbortController();
    const progress: number[] = [];
    await expect(
      walk.more(10, {
        signal: controller.signal,
        progress: () => {
          progress.push(walk.scanned);
          if (walk.scanned === 2) controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect([progress, asked, walk.entries.map((e) => e.commit.commit)]).toEqual([[1, 2], ['c7', 'c6'], ['c6']]);
    expect(await walk.more(10)).toBe('made');
    expect(walk.scanned).toBe(6);
  });

  it('one reading at a time: another asked for meanwhile follows it, also after one that failed', async () => {
    const { from, asked, fail } = history(SEVEN);
    const walk = new ConceptHistory(from, CLERK);
    const [first, second] = [walk.more(1), walk.more(1)];
    expect(await first).toBe('found');
    expect(await second).toBe('found');
    expect(asked).toEqual(['c7', 'c6', 'c5', 'c4']);
    fail('c3');
    const [failed, after] = [walk.more(1), walk.more(1)];
    await expect(failed).rejects.toThrow();
    await expect(after).rejects.toThrow();
    fail(undefined);
    expect(await walk.more(1)).toBe('made');
  });

  it('a commit listed again — the branch moved on between two pages — is looked at once', async () => {
    const commits = ['c4', 'c3', 'c2', 'c1'].map((id, i, all) => commit(id, all[i + 1]));
    const asked: string[] = [];
    const walk = new ConceptHistory(
      {
        // The second page read after a commit was pushed: it starts one earlier, with a commit of the first.
        commits: async (page) => (page === 1 ? { commits: commits.slice(0, 2), more: true } : { commits: commits.slice(1), more: false }),
        changed: async (c) => {
          asked.push(c.commit);
          return { concepts: [touch('clerk', 'changed')] };
        },
      },
      CLERK,
    );
    expect(await walk.more(10)).toBe('end');
    expect(asked).toEqual(['c4', 'c3', 'c2', 'c1']);
    expect(walk.entries).toHaveLength(4);
  });
});

describe('a concept made by a move of the model to another namespace (Req 18.27, 18.33)', () => {
  const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
  const LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
  const ARCH = 'https://meta.linked.archi/core#';
  const OLD = 'https://example.org/draft/';
  const NEW = 'https://acme.example/shop/';
  /** A model of two elements and a view in a namespace, as a version's lines: a move keeps every name within it. */
  const modelIn = (ns: string, clerk = 'Clerk'): string[] =>
    [
      `<${ns}model> <${TYPE}> <${ARCH}Model> .`,
      `<${ns}model> <${LABEL}> "Shop"@en .`,
      `<${ns}element/clerk> <${TYPE}> <${ARCH}Element> .`,
      `<${ns}element/clerk> <${ARCH}inModel> <${ns}model> .`,
      `<${ns}element/clerk> <${LABEL}> "${clerk}"@en .`,
      `<${ns}element/till> <${TYPE}> <${ARCH}Element> .`,
      `<${ns}element/till> <${ARCH}inModel> <${ns}model> .`,
      `<${ns}element/till> <${LABEL}> "Till"@en .`,
      `<${ns}view/main> <${TYPE}> <${ARCH}View> .`,
      `<${ns}view/main> <${ARCH}inModel> <${ns}model> .`,
      `<${ns}view/main> <${LABEL}> "Main"@en .`,
    ].sort();
  /** What the commit of the move changed, as a commit's record is made: from the comparison of its two versions. */
  const MOVE = changesOf(diffByElement(modelIn(OLD), modelIn(NEW, 'Sales clerk')));
  const of = (changes: CommitChanges, subject: string): ConceptChanged => changes.concepts.find((c) => c.subject === subject)!;

  it('the record of the move says which IRI each concept had before: the same name, in the namespace that went', () => {
    // Every concept gone under one IRI and there under another, the model among them.
    expect(MOVE.concepts.map((c) => [c.kind, c.status, c.subject]).sort()).toEqual(
      [
        ['model', 'added', `${NEW}model`],
        ['model', 'removed', `${OLD}model`],
        ['element', 'added', `${NEW}element/clerk`],
        ['element', 'removed', `${OLD}element/clerk`],
        ['element', 'added', `${NEW}element/till`],
        ['element', 'removed', `${OLD}element/till`],
        ['view', 'added', `${NEW}view/main`],
        ['view', 'removed', `${OLD}view/main`],
      ].sort(),
    );
    expect(movedFrom(MOVE, of(MOVE, `${NEW}element/clerk`))).toBe(`${OLD}element/clerk`);
    expect(movedFrom(MOVE, of(MOVE, `${NEW}view/main`))).toBe(`${OLD}view/main`);
    expect(movedFrom(MOVE, of(MOVE, `${NEW}model`))).toBe(`${OLD}model`);
    // What went is not what was made.
    expect(movedFrom(MOVE, of(MOVE, `${OLD}element/clerk`))).toBeUndefined();
  });

  it('none for a concept a commit added, nor where the record does not say which it was before', () => {
    const added = (subject: string, kind: ConceptChanged['kind'] = 'element'): ConceptChanged => ({ subject, kind, status: 'added' });
    const removed = (subject: string, kind: ConceptChanged['kind'] = 'element'): ConceptChanged => ({ subject, kind, status: 'removed' });
    const clerk = added(`${NEW}element/clerk`);
    // Added, in a commit that moved nothing.
    expect(movedFrom({ concepts: [clerk, removed(`${OLD}element/clerk`)] }, clerk)).toBeUndefined();
    const moved = [added(`${NEW}model`, 'model'), removed(`${OLD}model`, 'model')];
    // Added in the commit of the move itself: nothing went under its name.
    expect(movedFrom({ concepts: [...moved, clerk] }, clerk)).toBeUndefined();
    // What went under that name was of another kind, or two went under it.
    expect(movedFrom({ concepts: [...moved, clerk, removed(`${OLD}element/clerk`, 'view')] }, clerk)).toBeUndefined();
    expect(movedFrom({ concepts: [...moved, clerk, removed(`${OLD}element/clerk`), removed(`https://example.org/other/element/clerk`)] }, clerk)).toBeUndefined();
    // A name that only ends alike is no name in a namespace.
    expect(movedFrom({ concepts: [...moved, clerk, removed(`${OLD}an-element/clerk`)] }, clerk)).toBeUndefined();
    // An IRI outside the model's namespace does not move with it.
    const elsewhere = added('https://vocabulary.example/term');
    expect(movedFrom({ concepts: [...moved, elsewhere, removed('https://vocabulary.example/old/term')] }, elsewhere)).toBeUndefined();
    // Two models there, or two gone: not a move of one model.
    expect(movedFrom({ concepts: [...moved, added(`${NEW}other/model`, 'model'), clerk, removed(`${OLD}element/clerk`)] }, clerk)).toBeUndefined();
  });

  it('the history stops at the move as at the commit that made the concept, its entry naming the IRI it had before; that IRI’s history goes on below', async () => {
    const renamed = changesOf(diffByElement(modelIn(NEW, 'Sales clerk'), modelIn(NEW, 'Head clerk')));
    const made = changesOf(diffByElement([], modelIn(OLD)));
    const { from } = history([
      ['c3', renamed.concepts],
      ['c2', MOVE.concepts],
      ['c1', made.concepts],
    ]);
    const walk = new ConceptHistory(from, `${NEW}element/clerk`);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => [e.commit.commit, e.status, e.movedFrom])).toEqual([
      ['c3', 'changed', undefined],
      ['c2', 'added', `${OLD}element/clerk`],
    ]);
    // Asked by the IRI it had before: gone at the move, and made where the file was.
    const before = new ConceptHistory(from, `${OLD}element/clerk`);
    expect(await before.more(10)).toBe('made');
    expect(before.entries.map((e) => [e.commit.commit, e.status, e.movedFrom])).toEqual([
      ['c2', 'removed', undefined],
      ['c1', 'added', undefined],
    ]);
  });
});
