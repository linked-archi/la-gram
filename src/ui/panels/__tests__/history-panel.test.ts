// @vitest-environment jsdom
/**
 * The History tab with a Git history (Task 21): Git commits and checkpoints
 * listed together, newest first, told apart; the branch against the default
 * first; a commit's changes by element, against the one before it or the model
 * now; Open this version; a failure said in the tab, with Read again; older
 * commits on demand.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import '../history-panel.js';
import { CONCEPT_COMMITS, type HistoryGitCommit, type HistoryGitSource, type HistoryPanel } from '../history-panel.js';
import { ConceptHistory } from '../../../git/concept-history.js';
import { changesOf, type CommitChanges } from '../../../git/commit-changes.js';
import type { Commit } from '@linked.archi/kernel/model-manager/version-history.js';
import { diffByElement, type DiffOptions } from '@linked.archi/kernel/model-manager/model-diff.js';

const LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const COMPONENT = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';
const M = 'https://example.org/m/';
const element = (id: string, name: string) => [`<${M}${id}> <${LABEL}> "${name}"@en .`, `<${M}${id}> <${TYPE}> <${COMPONENT}> .`];
const V1 = [...element('e1', 'One')].sort();
const V2 = [...element('e1', 'One'), ...element('e2', 'Two')].sort();
const V3 = [...element('e1', 'Uno'), ...element('e2', 'Two')].sort();

const at = (seconds: number) => new Date(Date.UTC(2026, 10, 5, 9, 0, seconds)).toISOString();
const gitCommit = (commit: string, parent: string | undefined, seconds: number, message: string): HistoryGitCommit => ({
  commit,
  parents: parent ? [parent] : [],
  author: 'Ada',
  date: at(seconds),
  message,
  webUrl: `https://host/commit/${commit}`,
});
const G1 = gitCommit('g1aaaaaaaaaa', undefined, 0, 'First');
const G2 = gitCommit('g2bbbbbbbbbb', 'g1aaaaaaaaaa', 60, 'Add Two\n\nAnd more words.');
const G3 = gitCommit('g3cccccccccc', 'g2bbbbbbbbbb', 120, 'Rename One');
const SNAPSHOTS: Record<string, string[]> = { g1aaaaaaaaaa: V1, g2bbbbbbbbbb: V2, g3cccccccccc: V3, base0: V1 };

const CHECKPOINT: Commit = { id: 'cp1', modelIri: `${M}model`, timestamp: at(30), message: 'Checkpoint between', triples: V1 };

function fakeSource(options: { branch?: string; pages?: HistoryGitCommit[][]; fail?: boolean } = {}) {
  const pages = options.pages ?? [[G2, G1]];
  const source: HistoryGitSource & { asks: boolean[]; opened: HistoryGitCommit[]; signals: Array<AbortSignal | undefined> } = {
    key: 'k1',
    where: `acme/arch · ${options.branch ?? 'main'} · models/shop.nt`,
    branch: options.branch ?? 'main',
    asks: [],
    opened: [],
    signals: [],
    commits: vi.fn(async (page: number, ask: boolean) => {
      source.asks.push(ask);
      if (options.fail && !ask) throw new Error('The repository acme/arch was not found. A token may be needed to read it.');
      return { commits: pages[page - 1] ?? [], more: page < pages.length };
    }),
    defaultBranch: vi.fn(async () => 'main'),
    branchRange: vi.fn(async () => ({ base: 'base0', head: 'g3cccccccccc' })),
    snapshotAt: vi.fn(async (commit: string) => SNAPSHOTS[commit] ?? []),
    changes: vi.fn(async (commit: HistoryGitCommit, diffOptions: DiffOptions, signal?: AbortSignal) => {
      source.signals.push(signal);
      return diffByElement(SNAPSHOTS[commit.parents[0] ?? ''] ?? [], SNAPSHOTS[commit.commit] ?? [], diffOptions);
    }),
    between: vi.fn(async (from: string, to: string, diffOptions: DiffOptions) => diffByElement(SNAPSHOTS[from] ?? [], SNAPSHOTS[to] ?? [], diffOptions)),
    openVersion: vi.fn(async (commit: HistoryGitCommit) => {
      source.opened.push(commit);
    }),
  };
  return source;
}

async function panel(source: HistoryGitSource, working: string[] = V3): Promise<HistoryPanel> {
  const element = document.createElement('history-panel');
  element.canCommit = true;
  element.commits = [CHECKPOINT];
  element.working = working;
  element.words = { typeName: (iri) => (iri === COMPONENT ? 'Application Component' : iri), propertyName: (iri) => (iri === LABEL ? 'Name' : iri) };
  document.body.append(element);
  element.git = source;
  await vi.waitFor(() => expect(root(element).querySelector('.git-status')?.textContent).not.toMatch(/reading/));
  return element;
}

const root = (element: HistoryPanel) => element.shadowRoot!;
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const entries = (element: HistoryPanel) => [...root(element).querySelectorAll('ul.commits li[role="option"]')].map((li) => text(li.querySelector('.message')));

/** The rows of the diff shown, as `sign name: details`. */
async function shownDiff(element: HistoryPanel): Promise<string[]> {
  let view: HTMLElement & { updateComplete: Promise<unknown>; shadowRoot: ShadowRoot | null } | null = null;
  await vi.waitFor(() => {
    view = root(element).querySelector('model-diff-view');
    expect(view?.shadowRoot?.querySelector('li.change')).toBeTruthy();
  });
  await view!.updateComplete;
  return [...view!.shadowRoot!.querySelectorAll('li.change')].map(
    (li) => `${text(li.querySelector('.sign'))} ${text(li.querySelector('.name'))}: ${[...li.querySelectorAll('ul.details li')].map(text).join('; ')}`,
  );
}

afterEach(() => document.body.replaceChildren());

describe('the History tab with the bound file’s Git history', () => {
  it('Git commits and checkpoints together, newest first; a Git commit with its badge, author and short id linked', async () => {
    const element = await panel(fakeSource());
    expect(entries(element)).toEqual(['Git Add Two', 'Checkpoint between', 'Git First']);
    const git = root(element).querySelector('li[data-git="g2bbbbbbbbbb"]')!;
    expect(text(git.querySelector('.meta'))).toContain('Ada');
    expect(git.querySelector('a')?.getAttribute('href')).toBe('https://host/commit/g2bbbbbbbbbb');
    expect(text(git.querySelector('a'))).toBe('g2bbbbbb');
    expect(text(root(element).querySelector('.git-status'))).toBe('Git: acme/arch · main · models/shop.nt — 2 commits Read again');
  });

  it('a Git commit’s changes by element: against the commit before it, or the model now', async () => {
    const source = fakeSource();
    const element = await panel(source);
    (root(element).querySelector('li[data-git="g2bbbbbbbbbb"]') as HTMLElement).click();
    expect(await shownDiff(element)).toEqual(['+ Two: Name (en): “Two”']);
    expect(source.changes).toHaveBeenCalledWith(G2, {}, expect.any(AbortSignal));
    (root(element).querySelector('input[name="comparison"][value="working"]') as HTMLInputElement).click();
    await vi.waitFor(async () => expect(await shownDiff(element)).toEqual(['~ Uno: Name (en): “One” → “Uno”']));
    expect(source.snapshotAt).toHaveBeenCalledWith('g2bbbbbbbbbb');
  });

  it('a comparison no longer wanted is stopped and its answer dropped; a commit chosen again is shown without comparing it again', async () => {
    const source = fakeSource();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const compared = source.changes;
    // The first comparison is held back until another commit has been chosen and shown.
    source.changes = vi.fn(async (commit: HistoryGitCommit, diffOptions: DiffOptions, signal?: AbortSignal) => {
      const diff = await compared(commit, diffOptions, signal);
      if (source.signals.length === 1) await gate;
      return diff;
    });
    const element = await panel(source);
    const choose = (commit: string) => (root(element).querySelector(`li[data-git="${commit}"]`) as HTMLElement).click();
    choose('g2bbbbbbbbbb');
    await vi.waitFor(() => expect(source.signals).toHaveLength(1));
    choose('g1aaaaaaaaaa');
    await vi.waitFor(async () => expect(await shownDiff(element)).toEqual(['+ One: Name (en): “One”']));
    expect(source.signals.map((signal) => signal?.aborted)).toEqual([true, false]);
    release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await shownDiff(element)).toEqual(['+ One: Name (en): “One”']);
    // Its answer dropped, the first is compared again; the second, chosen again, is not.
    choose('g2bbbbbbbbbb');
    await vi.waitFor(async () => expect(await shownDiff(element)).toEqual(['+ Two: Name (en): “Two”']));
    choose('g1aaaaaaaaaa');
    await vi.waitFor(async () => expect(await shownDiff(element)).toEqual(['+ One: Name (en): “One”']));
    expect(source.changes).toHaveBeenCalledTimes(3);
  });

  it('Open this version asks the Git module for that commit', async () => {
    const source = fakeSource();
    const element = await panel(source);
    (root(element).querySelector('li[data-git="g1aaaaaaaaaa"]') as HTMLElement).click();
    await element.updateComplete;
    (root(element).querySelector('button.open-version') as HTMLButtonElement).click();
    expect(source.opened.map((c) => c.commit)).toEqual(['g1aaaaaaaaaa']);
  });

  it('bound to another branch than the default: first, the branch against it — what a merge request would bring', async () => {
    const source = fakeSource({ branch: 'la-gram/shop' });
    const element = await panel(source);
    expect(entries(element)[0]).toBe('Branch la-gram/shop against main');
    (root(element).querySelector('li[data-branch]') as HTMLElement).click();
    expect(await shownDiff(element)).toEqual(['+ Two: Name (en): “Two”', '~ Uno: Name (en): “One” → “Uno”']);
    expect(source.branchRange).toHaveBeenCalledWith('main');
  });

  it('a failure is said in the tab, the checkpoints still shown; Read again may ask for a token', async () => {
    const source = fakeSource({ fail: true });
    const element = await panel(source);
    expect(text(root(element).querySelector('.git-status.error'))).toMatch(/could not be read: .*A token may be needed to read it\. Read again$/);
    expect(entries(element)).toEqual(['Checkpoint between']);
    (root(element).querySelector('button.git-reload') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(entries(element)).toEqual(['Git Add Two', 'Checkpoint between', 'Git First']));
    expect(source.asks).toEqual([false, true]);
  });

  it('older commits on demand', async () => {
    const element = await panel(fakeSource({ pages: [[G3, G2], [G1]] }));
    expect(text(root(element).querySelector('.git-status'))).toMatch(/2\+ commits/);
    (root(element).querySelector('button.older-commits') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(entries(element)).toEqual(['Git Rename One', 'Git Add Two', 'Checkpoint between', 'Git First']));
    expect(root(element).querySelector('button.older-commits')).toBeNull();
  });

  it('a checkpoint’s changes by element too — and as triples', async () => {
    const element = await panel(fakeSource());
    (root(element).querySelector('li[data-commit="cp1"]') as HTMLElement).click();
    expect(await shownDiff(element)).toEqual(['+ One: Name (en): “One”']);
    (root(element).querySelector('input[name="view"][value="triples"]') as HTMLInputElement).click();
    await element.updateComplete;
    expect(text(root(element).querySelector('pre.added'))).toContain('"One"@en');
  });

  it('not bound: no Git line, the checkpoints as before', async () => {
    const element = document.createElement('history-panel');
    element.canCommit = true;
    element.commits = [CHECKPOINT];
    document.body.append(element);
    await element.updateComplete;
    expect(root(element).querySelector('.git-status')).toBeNull();
    expect(entries(element)).toEqual(['Checkpoint between']);
  });
});

describe('the History tab filtered to a concept (Req 18.33)', () => {
  const E1 = `${M}e1`;
  const E2 = `${M}e2`;
  /** What a commit changed, in short, as the Git module records it. */
  const recorded = async (commit: HistoryGitCommit): Promise<CommitChanges> =>
    changesOf(diffByElement(SNAPSHOTS[commit.parents[0] ?? ''] ?? [], SNAPSHOTS[commit.commit] ?? [], {}));

  /** A source whose concept histories are read as the Git module reads them: down its pages, asking what each commit changed. */
  function conceptSource(options: { pages?: HistoryGitCommit[][]; changed?: (commit: HistoryGitCommit) => Promise<CommitChanges> } = {}) {
    const base = fakeSource({ pages: options.pages ?? [[G3, G2, G1]] });
    const source = Object.assign(base, {
      asked: [] as Array<{ concept: string; ask: boolean | undefined }>,
      copied: [] as string[],
      conceptHistory: (concept: string, ask?: boolean) => {
        source.asked.push({ concept, ask });
        return new ConceptHistory({ commits: (page) => base.commits(page, false), changed: options.changed ?? recorded }, concept);
      },
      copyVersionLink: (commit: HistoryGitCommit) => {
        source.copied.push(commit.commit);
      },
    });
    return source;
  }

  /** The list's rows, as `message — what it did to the concept`. */
  const rows = (element: HistoryPanel) =>
    [...root(element).querySelectorAll('ul.commits li[role="option"]')].map((li) => `${text(li.querySelector('.message'))} — ${text(li.querySelector('.what'))}`);
  const statusOf = (element: HistoryPanel) => [...root(element).querySelectorAll('li.concept-status')].map(text);
  const further = (element: HistoryPanel) => (root(element).querySelector('button.look-further') as HTMLButtonElement).click();

  it('the versions that changed it, newest first, each saying what it did to it; read down to the commit that made it', async () => {
    const source = conceptSource();
    const element = await panel(source);
    element.concept = { iri: E1, name: 'One' };
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['3 commits looked at. This is where it was made. Look further']));
    expect(text(root(element).querySelector('.concept'))).toBe('History of One Show all');
    // The checkpoint, with no checkpoint before it, has everything as new.
    expect(rows(element)).toEqual(['Git Rename One — changed', 'Checkpoint between — added', 'Git First — added']);
    // Asked for by its user, so a token may be asked for.
    expect(source.asked).toEqual([{ concept: E1, ask: true }]);
    // Neither the branch against the default nor older commits: they are no versions of the concept's.
    expect(root(element).querySelector('button.older-commits')).toBeNull();

    // Another concept is another list: the commit that added it, and no further.
    element.concept = { iri: E2, name: 'Two' };
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['2 commits looked at. This is where it was made. Look further']));
    expect(rows(element)).toEqual(['Git Add Two — added']);
    expect(text(root(element).querySelector('.concept-name'))).toBe('History of Two');
  });

  it('who made the change and when from the record of the edit, where the version has one; else the version’s own author and time', async () => {
    const changed = async (commit: HistoryGitCommit): Promise<CommitChanges> => ({
      concepts:
        commit === G3
          ? [{ subject: E1, kind: 'element', status: 'changed', edit: { by: 'Grace Hopper', at: at(100), tool: 'la-gram 0.7.0' } }]
          : commit === G1
            ? [{ subject: E1, kind: 'element', status: 'added' }]
            : [],
    });
    const element = await panel(conceptSource({ changed }));
    element.commits = [];
    element.concept = { iri: E1, name: 'One' };
    await vi.waitFor(() => expect(rows(element)).toHaveLength(2));
    const meta = (commit: string) => text(root(element).querySelector(`li[data-git="${commit}"] .meta`));
    expect(meta('g3cccccccccc')).toBe(`changed by Grace Hopper, ${new Date(at(100)).toLocaleString()} · g3cccccc`);
    expect(meta('g1aaaaaaaaaa')).toBe(`added · ${new Date(at(0)).toLocaleString()} · Ada · g1aaaaaa`);
  });

  it('so many commits looked at in one go, and Look further for as many again — to the file’s first commit', async () => {
    // 450 commits of the file, a page of 100 at a time; the concept changed in three of them, far apart.
    const all = Array.from({ length: 450 }, (_, i) => gitCommit(`c${String(450 - i).padStart(4, '0')}`, i < 449 ? `c${String(449 - i).padStart(4, '0')}` : undefined, 450 - i, `Commit ${450 - i}`));
    const pages = [0, 1, 2, 3, 4].map((page) => all.slice(page * 100, page * 100 + 100));
    const touched = new Set([all[10]!.commit, all[250]!.commit, all[420]!.commit]);
    let hold: Promise<void> | undefined;
    const changed = async (commit: HistoryGitCommit): Promise<CommitChanges> => {
      if (commit === all[150]) await hold;
      return { concepts: touched.has(commit.commit) ? [{ subject: E1, kind: 'element', status: 'changed' }] : [] };
    };
    let release!: () => void;
    hold = new Promise<void>((resolve) => (release = resolve));
    const element = await panel(conceptSource({ pages, changed }));
    element.commits = [];
    element.concept = { iri: E1, name: 'One' };
    // While it reads: how far it is, and what it has found.
    await vi.waitFor(() => expect(statusOf(element)[0]).toMatch(/^Reading… \d+ commits looked at$/));
    release();
    expect(CONCEPT_COMMITS).toBe(200);
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['200 commits looked at Look further']));
    expect(rows(element)).toEqual(['Git Commit 440 — changed']);

    further(element);
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['400 commits looked at Look further']));
    expect(rows(element)).toEqual(['Git Commit 440 — changed', 'Git Commit 200 — changed']);

    further(element);
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['450 commits looked at. The file’s first commit.']));
    expect(rows(element)).toEqual(['Git Commit 440 — changed', 'Git Commit 200 — changed', 'Git Commit 30 — changed']);
    expect(root(element).querySelector('button.look-further')).toBeNull();

    // A commit found further down than the tab lists is compared as any other.
    const source = element.git as ReturnType<typeof conceptSource>;
    (root(element).querySelector(`li[data-git="${all[420]!.commit}"]`) as HTMLElement).click();
    await vi.waitFor(() => expect(source.changes).toHaveBeenCalledWith(all[420], {}, expect.any(AbortSignal)));
  });

  it('nothing found to the file’s first commit says so; a reading that fails says why, and Try again goes on from there', async () => {
    let fail = true;
    const changed = async (commit: HistoryGitCommit): Promise<CommitChanges> => {
      if (commit === G2 && fail) {
        fail = false;
        throw new Error('GitHub’s limit for requests without a token is reached.');
      }
      return recorded(commit);
    };
    const element = await panel(conceptSource({ changed }));
    element.commits = [];
    element.concept = { iri: `${M}e9`, name: 'Nine' };
    await vi.waitFor(() =>
      expect(statusOf(element)).toEqual(['Its commits could not be read further: GitHub’s limit for requests without a token is reached. Try again']),
    );
    expect(root(element).querySelector('li.concept-status.error')).toBeTruthy();
    further(element);
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['No commit and no checkpoint changed it.', '3 commits looked at. The file’s first commit.']));
    expect(rows(element)).toEqual([]);
  });

  it('made by a move of the model to another namespace: the line says so, with the IRI the history before it is under', async () => {
    const DRAFT = 'https://example.org/draft/';
    // G2 moved the model: the model and the element gone under one IRI and there under another, as its record has them.
    const changed = async (commit: HistoryGitCommit): Promise<CommitChanges> => ({
      concepts:
        commit === G3
          ? [{ subject: E1, kind: 'element', status: 'changed' }]
          : commit === G2
            ? [
                { subject: `${M}model`, kind: 'model', status: 'added' },
                { subject: `${DRAFT}model`, kind: 'model', status: 'removed' },
                { subject: E1, kind: 'element', status: 'added' },
                { subject: `${DRAFT}e1`, kind: 'element', status: 'removed' },
              ]
            : [{ subject: `${DRAFT}e1`, kind: 'element', status: 'added' }],
    });
    const element = await panel(conceptSource({ changed }));
    element.commits = [];
    element.concept = { iri: E1, name: 'One' };
    await vi.waitFor(() =>
      expect(statusOf(element)).toEqual([
        `2 commits looked at. This is where the model was moved to this namespace: the history before it is under ${DRAFT}e1. Look further`,
      ]),
    );
    // The IRI by itself, to select and copy.
    expect(text(root(element).querySelector('li.concept-status.moved .former-iri'))).toBe(`${DRAFT}e1`);
    expect(rows(element)).toEqual(['Git Rename One — changed', 'Git Add Two — added']);
  });

  it('Show all asks the host to take the filter off; without it the list is whole again', async () => {
    const element = await panel(conceptSource());
    element.concept = { iri: E2, name: 'Two' };
    await vi.waitFor(() => expect(rows(element)).toEqual(['Git Add Two — added']));
    const asked = vi.fn();
    element.addEventListener('history-show-all', asked);
    (root(element).querySelector('button.show-all') as HTMLButtonElement).click();
    expect(asked).toHaveBeenCalledTimes(1);
    // The filter is the host's: it stays until the host takes it off.
    expect(root(element).querySelector('.concept')).toBeTruthy();
    element.concept = undefined;
    await element.updateComplete;
    expect(root(element).querySelector('.concept')).toBeNull();
    expect(entries(element)).toEqual(['Git Rename One', 'Git Add Two', 'Checkpoint between', 'Git First']);
    expect(statusOf(element)).toEqual([]);
  });

  it('a version chosen shows its comparison opened at the concept: its row first, marked', async () => {
    // One commit that added Two and renamed One.
    const both = gitCommit('g4dddddddddd', 'g1aaaaaaaaaa', 180, 'Add Two, rename One');
    SNAPSHOTS[both.commit] = V3;
    const element = await panel(conceptSource({ pages: [[both, G1]] }));
    const firstRow = async (): Promise<string> => {
      let view: (HTMLElement & { updateComplete: Promise<unknown> }) | null = null;
      await vi.waitFor(() => {
        view = root(element).querySelector('model-diff-view');
        expect(view?.shadowRoot?.querySelector('li.change')).toBeTruthy();
      });
      await view!.updateComplete;
      const first = view!.shadowRoot!.querySelector('li.change')!;
      return `${first.getAttribute('data-subject')}${first.classList.contains('opened-at') ? ' (opened at)' : ''}`;
    };
    for (const iri of [E1, E2]) {
      element.concept = { iri, name: iri };
      // Read anew for each concept: the commit is in the list once that is done.
      await element.updateComplete;
      await vi.waitFor(() => expect(statusOf(element).join()).toMatch(/commits? looked at\./));
      (root(element).querySelector(`li[data-git="${both.commit}"]`) as HTMLElement).click();
      await vi.waitFor(async () => expect(await firstRow()).toBe(`${iri} (opened at)`));
    }
    delete SNAPSHOTS[both.commit];
  });

  it('Copy link to this version asks the Git module for that commit’s link; a source with none to give offers none', async () => {
    const source = conceptSource();
    const element = await panel(source);
    (root(element).querySelector('li[data-git="g2bbbbbbbbbb"]') as HTMLElement).click();
    await element.updateComplete;
    const copy = root(element).querySelector('button.copy-version-link') as HTMLButtonElement;
    expect(text(copy)).toBe('Copy link to this version');
    copy.click();
    expect(source.copied).toEqual(['g2bbbbbbbbbb']);

    const plain = await panel(fakeSource());
    (root(plain).querySelector('li[data-git="g2bbbbbbbbbb"]') as HTMLElement).click();
    await plain.updateComplete;
    expect(root(plain).querySelector('button.open-version')).toBeTruthy();
    expect(root(plain).querySelector('button.copy-version-link')).toBeNull();
  });

  it('its commits are read again when the file’s are: on Read again, and when another commit is bound', async () => {
    const source = conceptSource();
    const element = await panel(source);
    element.concept = { iri: E1, name: 'One' };
    await vi.waitFor(() => expect(rows(element)).toHaveLength(3));
    (root(element).querySelector('button.git-reload') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(source.asked).toHaveLength(2));
    await vi.waitFor(() => expect(rows(element)).toHaveLength(3));
    // After a save, the source is another: its commits listed, and the concept's read from them.
    const saved = conceptSource({ pages: [[G3, G2, G1]] });
    Object.assign(saved, { key: 'k2' });
    element.git = saved;
    await vi.waitFor(() => expect(saved.asked).toEqual([{ concept: E1, ask: true }]));
    await vi.waitFor(() => expect(statusOf(element)).toEqual(['3 commits looked at. This is where it was made. Look further']));
  });

  it('not bound to a file in Git: the checkpoints that changed it, compared by element, and a line saying why there are no commits', async () => {
    const element = document.createElement('history-panel');
    element.canCommit = true;
    element.words = { typeName: (iri) => iri, propertyName: (iri) => (iri === LABEL ? 'Name' : iri) };
    const checkpoint = (id: string, parent: string | undefined, seconds: number, triples: string[]): Commit => ({
      id,
      modelIri: `${M}model`,
      timestamp: at(seconds),
      message: `Checkpoint ${id}`,
      author: 'Ada',
      triples,
      ...(parent ? { parent } : {}),
    });
    element.commits = [checkpoint('c3', 'c2', 90, V3), checkpoint('c2', 'c1', 60, V2), checkpoint('c1', undefined, 30, V1)];
    document.body.append(element);
    element.concept = { iri: E1, name: 'One' };
    await element.updateComplete;
    expect(rows(element)).toEqual(['Checkpoint c3 — changed', 'Checkpoint c1 — added']);
    // What it did to the concept, in place of the checkpoint's count of triples.
    expect(text(root(element).querySelector('li[data-commit="c3"] .meta'))).toBe(`changed · ${new Date(at(90)).toLocaleString()} · Ada`);
    expect(statusOf(element)).toEqual(['The model is not bound to a file in Git: the checkpoints kept on this machine are its history here.']);
    expect(root(element).querySelector('.git-status')).toBeNull();

    element.concept = { iri: E2, name: 'Two' };
    await element.updateComplete;
    expect(rows(element)).toEqual(['Checkpoint c2 — added']);

    element.concept = { iri: `${M}e9`, name: 'Nine' };
    await element.updateComplete;
    expect(rows(element)).toEqual([]);
    expect(statusOf(element)).toEqual([
      'No checkpoint changed it.',
      'The model is not bound to a file in Git: the checkpoints kept on this machine are its history here.',
    ]);

    // A checkpoint chosen is compared as ever, opened at the concept.
    element.concept = { iri: E1, name: 'One' };
    await element.updateComplete;
    (root(element).querySelector('li[data-commit="c3"]') as HTMLElement).click();
    expect(await shownDiff(element)).toEqual(['~ Uno: Name (en): “One” → “Uno”']);
  });
});
