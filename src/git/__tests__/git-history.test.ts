/**
 * The History tab's Git history (Task 21), against a repository in memory: the
 * bound file's commits a page at a time, the file as a commit had it, the
 * branch against the default, a token asked for only on demand, and *Open this
 * version* — asking first, the binding left as it was. Each version read once:
 * the one before a commit from the commit's patch where it fits, else whole;
 * kept beyond the session only where what read it is. And a concept's history
 * (Req 18.33): what each commit changed, in short, worked out once and kept.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { gitHistorySource, historyKey } from '../git-history.js';
import type { GitOpenContext } from '../git-open.js';
import { GitBindings, type GitBinding } from '../bindings.js';
import { WebTokenStore } from '../credentials.js';
import { GitError } from '../errors.js';
import type { Dialogs } from '../../ui/dialogs.js';
import type { GitHostProvider } from '../providers/provider.js';
import { createVersionTexts, type VersionAt, type VersionTexts } from '../version-texts.js';
import { createCommitChanges, type CommitChanges, type KeptChanges } from '../commit-changes.js';
import { InlineHistoryCompare, type HistoryCompare, type VersionInput } from '../history-compare.js';
import { diffByElement } from '@linked.archi/kernel/model-manager/model-diff.js';
import { MemoryStorage } from './memory-storage.js';
import { Repository } from './memory-repository.js';

const PATH = 'models/shop.nt';
const LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
const line = (id: string, name: string) => `<https://example.org/m/${id}> <${LABEL}> "${name}"@en .`;
const V1 = [line('e1', 'One')];
const V2 = [line('e1', 'One'), line('e2', 'Two')].sort();
const V3 = [line('e1', 'Uno'), line('e2', 'Two')].sort();

let repo: Repository;
let reports: string[];
let confirms: boolean[];
let asked: string[];
let replaced: string[][];
let cleared: number;
let tokens: WebTokenStore;
/** Without a token, the repository answers as a private one does: not found. */
let privateRepository: boolean;
let ctx: GitOpenContext;

beforeEach(() => {
  repo = new Repository('github', PATH, `${V1.join('\n')}\n`);
  repo.push('main', V2, 'Add Two');
  repo.push('main', V3, 'Rename One');
  reports = [];
  confirms = [];
  asked = [];
  replaced = [];
  cleared = 0;
  privateRepository = false;
  const storage = new MemoryStorage();
  tokens = new WebTokenStore(storage);
  const refused = new Proxy(repo, {
    get: (target, key) => {
      const value = Reflect.get(target, key) as unknown;
      return typeof value === 'function'
        ? async () => {
            throw new GitError('not-found', 'The repository acme/arch was not found — or the token cannot see it.', 404);
          }
        : value;
    },
  });
  const dialogs: Dialogs = {
    prompt: vi.fn(async () => null),
    form: vi.fn(async (title: string) => {
      asked.push(`form:${title}`);
      return { token: 'TOKEN', remember: false };
    }),
    confirm: vi.fn(async (title: string) => {
      asked.push(`confirm:${title}`);
      return confirms.length ? confirms.shift()! : true;
    }),
    choose: vi.fn(async () => null),
    info: vi.fn(async () => undefined),
    toast: vi.fn(),
  };
  ctx = {
    dialogs,
    report: (message) => reports.push(message),
    tokens,
    bindings: new GitBindings(storage),
    provider: (_link, token): GitHostProvider => (privateRepository && !token ? refused : repo),
    confirmReplace: async () => true,
    open: async () => undefined,
  };
});

function binding(branch = 'main'): GitBinding {
  const head = repo.branches.get(branch)!;
  return {
    host: 'github.com',
    provider: 'github',
    apiBase: 'https://api.github.com',
    repository: 'acme/arch',
    webUrl: 'https://github.com/acme/arch',
    branch,
    path: PATH,
    version: 'v',
    commit: head,
  };
}

const source = (b = binding(), texts?: VersionTexts, changes?: KeptChanges, compare?: HistoryCompare) =>
  gitHistorySource(ctx, b, {
    replace: (snapshot) => replaced.push(snapshot),
    clearConflicts: () => cleared++,
    room: () => undefined,
    ...(texts ? { texts } : {}),
    ...(changes ? { changes } : {}),
    ...(compare ? { compare } : {}),
  });

/** Commits' records kept as `createCommitChanges` keeps them where there is no IndexedDB, with what was asked to outlast the session. */
class RecordedChanges implements KeptChanges {
  private readonly inner = createCommitChanges('', false);
  readonly kept: Array<{ commit: string; changes: CommitChanges; outlast: boolean }> = [];
  readonly read: Array<{ commit: string; stored: boolean }> = [];
  get(version: VersionAt, stored: boolean) {
    this.read.push({ commit: version.commit, stored });
    return this.inner.get(version, stored);
  }
  async put(version: VersionAt, changes: CommitChanges, outlast: boolean) {
    this.kept.push({ commit: version.commit, changes, outlast });
    await this.inner.put(version, changes, outlast);
  }
  forget(host: string) {
    return this.inner.forget(host);
  }
}

/** Comparing on the calling thread, with the versions each comparison was given. */
class RecordedCompare extends InlineHistoryCompare {
  readonly compared: Array<{ from: VersionInput; to: VersionInput }> = [];
  override changed(from: VersionInput, to: VersionInput, signal?: AbortSignal) {
    this.compared.push({ from, to });
    return super.changed(from, to, signal);
  }
}

/** Versions kept as `createVersionTexts` keeps them where there is no IndexedDB, with what was asked to outlast the session. */
class RecordedTexts implements VersionTexts {
  private readonly inner = createVersionTexts('', false);
  readonly kept: Array<{ commit: string; text: string | null; outlast: boolean }> = [];
  get(version: VersionAt, stored: boolean) {
    return this.inner.get(version, stored);
  }
  async put(version: VersionAt, text: string | null, outlast: boolean) {
    this.kept.push({ commit: version.commit, text, outlast });
    await this.inner.put(version, text, outlast);
  }
  forget(host: string) {
    return this.inner.forget(host);
  }
}

/** The model's snapshot of a version's lines, as the tests write them. */
const lines = (version: string[]) => [...version].sort();

describe('the History tab’s Git history', () => {
  it('the bound file’s commits on its branch, newest first, a page at a time', async () => {
    const history = source();
    const first = await history.commits(1, false);
    expect(first.commits.map((c) => c.message)).toEqual(['Rename One', 'Add Two']);
    expect(first.more).toBe(true);
    const second = await history.commits(2, false);
    expect([second.commits.map((c) => c.commit), second.more]).toEqual([['root'], false]);
    expect(history.where).toBe(`acme/arch · main · ${PATH}`);
  });

  it('the file as a commit had it, read once, in one request; nothing where the file was not', async () => {
    const history = source();
    const read = vi.spyOn(repo, 'readText');
    const whole = vi.spyOn(repo, 'readFile');
    const [, older] = (await history.commits(1, false)).commits;
    expect(await history.snapshotAt(older!.commit)).toEqual(V2);
    expect(await history.snapshotAt(older!.commit)).toEqual(V2);
    expect(read).toHaveBeenCalledTimes(1);
    expect(whole).not.toHaveBeenCalled();
    repo.commit('empty', [], new Map(), 'bare');
    expect(await history.snapshotAt('bare')).toEqual([]);
  });

  it('a commit’s changes: the version before it worked out from its patch, not read; walking down, each version read once', async () => {
    const history = source();
    const read = vi.spyOn(repo, 'readText');
    const patch = vi.spyOn(repo, 'commitPatch');
    const [newest, older] = (await history.commits(1, false)).commits;
    const diff = await history.changes(newest!, {});
    expect(diff).toEqual(diffByElement(V2, V3));
    expect(diff.counts).toEqual({ added: 0, removed: 0, changed: 1 });
    expect(read.mock.calls.map(([ref]) => ref)).toEqual([newest!.commit]);
    expect(patch).toHaveBeenCalledTimes(1);
    // The one before: its later version is the one just worked out.
    expect(await history.changes(older!, {})).toEqual(diffByElement(V1, V2));
    expect(read).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledTimes(2);
  });

  it('walking down past commits that left the file alone: the next commit’s file is the version worked out, matched by its blob id', async () => {
    const walk = async (kind: 'github' | 'gitlab', skip = false) => {
      repo = new Repository(kind, PATH, `${V1.join('\n')}\n`);
      repo.push('main', V2, 'Add Two');
      const renamed = repo.push('main', V3, 'Rename One');
      repo.commit('main', [renamed], new Map(repo.commits.get(renamed)!.files).set('README.md', 'About the model'), undefined, 'Docs');
      repo.push('main', [...V3, line('e3', 'Three')].sort(), 'Add Three');
      const history = source();
      const read = vi.spyOn(repo, 'readText');
      const [newest, next, last] = [...(await history.commits(1, false)).commits, ...(await history.commits(2, false)).commits];
      expect(newest!.parents).not.toEqual([next!.commit]);
      await history.changes(newest!, {});
      const down = skip ? last! : next!;
      expect(await history.changes(down, {})).toEqual(skip ? diffByElement(V1, V2) : diffByElement(V2, V3));
      return read.mock.calls.map(([ref]) => ref);
    };
    // GitHub gives the blob id with the patch: the file at the next commit down is not read.
    expect(await walk('github')).toEqual([repo.branches.get('main')]);
    // GitLab's diff has none: read whole.
    expect(await walk('gitlab')).toHaveLength(2);
    // Further down, no version kept is that commit's file: read whole.
    expect(await walk('github', true)).toHaveLength(2);
  });

  it('the version before a commit read whole where the host gives no patch, one that does not fit, or for a merge', async () => {
    const history = source();
    const read = vi.spyOn(repo, 'readText');
    const [newest] = (await history.commits(1, false)).commits;
    const patch = vi.spyOn(repo, 'commitPatch').mockResolvedValueOnce({ status: 'modified', counts: { added: 1, removed: 1 } });
    expect(await history.changes(newest!, {})).toEqual(diffByElement(V2, V3));
    expect(read).toHaveBeenCalledTimes(2);

    const fresh = source();
    // A patch of another version: the line it adds is not the commit's.
    patch.mockResolvedValueOnce({ status: 'modified', patch: `@@ -1 +1 @@\n-${line('e1', 'One')}\n+${line('e1', 'Eins')}\n` });
    expect(await fresh.changes(newest!, {})).toEqual(diffByElement(V2, V3));
    expect(read).toHaveBeenCalledTimes(4);

    const [main, side] = [repo.branches.get('main')!, repo.push('main', V1, 'Back to One')];
    const merge = repo.commit('main', [side, main], new Map([[PATH, `${V2.join('\n')}\n`]]), 'merge', 'Merge');
    patch.mockClear();
    const merged = (await source().commits(1, false)).commits.find((c) => c.commit === merge)!;
    expect(await source().changes(merged, {})).toEqual(diffByElement(V1, V2));
    expect(patch).not.toHaveBeenCalled();
  });

  it('a file the commit added, or the first commit: nothing before it, nothing read for it', async () => {
    const gone = repo.commit('main', [repo.branches.get('main')!], new Map(), undefined, 'Remove the file');
    const back = repo.commit('main', [gone], new Map([[PATH, `${V1.join('\n')}\n`]]), undefined, 'Add it again');
    const history = source();
    const read = vi.spyOn(repo, 'readText');
    const commits = (await history.commits(1, false)).commits;
    expect(commits[0]?.commit).toBe(back);
    expect(await history.changes(commits[0]!, {})).toEqual(diffByElement([], V1));
    expect(read.mock.calls.map(([ref]) => ref)).toEqual([back]);
    const root = { ...commits[0]!, commit: 'root', parents: [] };
    expect(await history.changes(root, {})).toEqual(diffByElement([], V1));
  });

  it('each version read once across the sources of one file, as after a save each commit bound is another', async () => {
    const texts = new RecordedTexts();
    const read = vi.spyOn(repo, 'readText');
    const [newest] = (await source(binding(), texts).commits(1, false)).commits;
    await source(binding(), texts).changes(newest!, {});
    const later = source({ ...binding(), commit: 'saved-later' }, texts);
    expect(await later.changes(newest!, {})).toEqual(diffByElement(V2, V3));
    expect(read).toHaveBeenCalledTimes(1);
    expect(lines(await later.snapshotAt(newest!.parents[0]!))).toEqual(V2);
  });

  it('kept beyond the session where read without a token, or with one remembered here; with one for the session, not', async () => {
    const outlasting = async () => {
      const texts = new RecordedTexts();
      const history = source(binding(), texts);
      const [newest] = (await history.commits(1, true)).commits;
      await history.changes(newest!, {});
      await vi.waitFor(() => expect(texts.kept).toHaveLength(2));
      return [...new Set(texts.kept.map((k) => k.outlast))];
    };
    expect(await outlasting()).toEqual([true]);
    privateRepository = true;
    expect(await outlasting()).toEqual([false]);
    expect(asked).toEqual(['form:Access token for github.com']);
    await tokens.set('github.com', 'TOKEN', true);
    expect(await outlasting()).toEqual([true]);
  });

  it('a branch against the default: where it left it, and its head', async () => {
    const fork = repo.branches.get('main')!;
    repo.commit('la-gram/shop', [fork], new Map(repo.commits.get(fork)!.files));
    const head = repo.push('la-gram/shop', [line('e1', 'Uno'), line('e2', 'Dos')].sort());
    repo.push('main', [line('e1', 'Uno')]);
    const history = source(binding('la-gram/shop'));
    expect(await history.defaultBranch(false)).toBe('main');
    expect(await history.branchRange('main')).toEqual({ base: fork, head });
  });

  it('a private repository with no token kept: when the tab opens, says a token may be needed — asking only on Read again', async () => {
    privateRepository = true;
    const history = source();
    await expect(history.commits(1, false)).rejects.toThrow(/A token may be needed to read it\./);
    expect(asked).toEqual([]);
    const page = await history.commits(1, true);
    expect(asked).toEqual(['form:Access token for github.com']);
    expect(page.commits).toHaveLength(2);
  });

  it('Open this version: asks, then the model is the file at that commit, its conflicts gone; the binding is not touched', async () => {
    const b = binding();
    const history = source(b);
    const [, older] = (await history.commits(1, false)).commits;
    await history.openVersion(older!);
    expect(asked).toEqual(['confirm:Open this version']);
    expect(replaced).toEqual([V2]);
    expect(cleared).toBe(1);
    expect(reports).toEqual([`The model is ${PATH} as at ${older!.commit.slice(0, 8)}. Save to Git commits it to main.`]);
    expect(historyKey(b)).toBe(history.key);
  });

  it('Open this version: says of undo what la-gram says as the tab in use is now, before the version is read', async () => {
    const said = 'It cannot be undone: the view of the tab in use is gone.';
    const history = gitHistorySource(ctx, binding(), { replace: () => undefined, undoSaid: () => said });
    const [, older] = (await history.commits(1, false)).commits;
    await history.openVersion(older!);
    expect(String(vi.mocked(ctx.dialogs.confirm).mock.calls.at(-1)?.[1])).toMatch(/on top of the version last opened or saved\. It cannot be undone: the view of the tab in use is gone\.$/);
  });

  it('Open this version of a commit from before the model was moved to another namespace: asks again, then opens it, the model moving back', async () => {
    const typed = (ns: string) => `<${ns}model> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://meta.linked.archi/core#Model> .`;
    const before = [typed('https://example.org/m/'), ...V3].sort();
    const old = repo.push('main', before, 'Name the model');
    repo.push('main', [typed('https://acme.com/ea/shop/'), ...V3.map((l) => l.replace('https://example.org/m/', 'https://acme.com/ea/shop/'))].sort(), 'Move it');
    const history = gitHistorySource(ctx, binding(), { replace: (snapshot) => replaced.push(snapshot), model: () => 'https://acme.com/ea/shop/model' });
    const commit = (await history.commits(1, false)).commits.find((c) => c.commit === old)!;

    // Declined the second time: nothing changes.
    confirms.push(true, false);
    await history.openVersion(commit);
    expect(asked).toEqual(['confirm:Open this version', 'confirm:Open this version']);
    expect(vi.mocked(ctx.dialogs.confirm).mock.calls[1]?.[1]).toBe(
      `Commit ${old.slice(0, 8)} has the model as https://example.org/m/model, in another namespace. Opened, the open model moves there with it, ` +
        `and stays bound to ${PATH} on main; undo does not take the move back.`,
    );
    expect(replaced).toEqual([]);

    await history.openVersion(commit);
    expect(replaced).toEqual([before]);
    expect(reports.at(-1)).toBe(`The model is ${PATH} as at ${old.slice(0, 8)}, as https://example.org/m/model. Save to Git commits it to main.`);
  });

  it('Open this version, declined: nothing changes; at a commit without the file: says so', async () => {
    const history = source();
    const [newest] = (await history.commits(1, false)).commits;
    confirms.push(false);
    await history.openVersion(newest!);
    expect(replaced).toEqual([]);
    await history.openVersion({ ...newest!, commit: 'nowhere' });
    expect(replaced).toEqual([]);
    expect(reports.at(-1)).toMatch(/could not be read|was not there/);
  });

  it('another commit bound — after a save — is another history', () => {
    expect(historyKey(binding())).not.toBe(historyKey({ ...binding(), commit: 'later' }));
  });
});

describe('a link to the file as a commit had it (Req 18.34)', () => {
  it('the host’s own link to the file at the commit — behind la-gram’s address, where it has one that opens it', async () => {
    const [newest] = (await source().commits(1, false)).commits;
    const file = `https://github.com/acme/arch/blob/${newest!.commit}/models/shop.nt`;
    expect(source().versionLink(newest!)).toBe(file);
    const web = gitHistorySource(ctx, binding(), { replace: () => undefined, appLink: (link) => `https://app.example.org/la-gram/?git=${encodeURIComponent(link)}` });
    expect(web.versionLink(newest!)).toBe(`https://app.example.org/la-gram/?git=${encodeURIComponent(file)}`);
  });

  it('Copy link to this version: on the clipboard, and said; with no clipboard to write to, the link itself is shown', async () => {
    const copied: string[] = [];
    const [newest] = (await source().commits(1, false)).commits;
    const short = newest!.commit.slice(0, 8);
    const copying = gitHistorySource(ctx, binding(), { replace: () => undefined, copy: async (text) => void copied.push(text) });
    await copying.copyVersionLink(newest!);
    expect(copied).toEqual([`https://github.com/acme/arch/blob/${newest!.commit}/models/shop.nt`]);
    expect(vi.mocked(ctx.dialogs.toast).mock.calls.at(-1)?.[0]).toBe(`Link copied: it opens models/shop.nt as commit ${short} had it.`);
    expect(reports).toEqual([]);

    const refused = gitHistorySource(ctx, binding(), {
      replace: () => undefined,
      copy: async () => {
        throw new Error('Write permission denied.');
      },
    });
    await refused.copyVersionLink(newest!);
    expect(reports).toEqual([`The link that opens models/shop.nt as commit ${short} had it: ${copied[0]}`]);
  });
});

describe('a concept’s history, from Git (Req 18.33)', () => {
  const E1 = 'https://example.org/m/e1';
  const E2 = 'https://example.org/m/e2';
  const short = (id: string, status: string) => ({ subject: `https://example.org/m/${id}`, kind: 'other', status });

  it('what a commit changed, in short: worked out from its versions as a comparison is, then kept — nothing read for it again', async () => {
    const changes = new RecordedChanges();
    const history = source(binding(), undefined, changes);
    const read = vi.spyOn(repo, 'readText');
    const patch = vi.spyOn(repo, 'commitPatch');
    const [newest, older] = (await history.commits(1, false)).commits;
    expect(await history.changed(newest!)).toEqual({ concepts: [short('e1', 'changed')] });
    expect([read.mock.calls.length, patch.mock.calls.length]).toEqual([1, 1]);
    // Asked twice at once: worked out once.
    const [once, twice] = await Promise.all([history.changed(older!), history.changed(older!)]);
    expect(once).toEqual({ concepts: [short('e2', 'added')] });
    expect(twice).toBe(once);
    expect([read.mock.calls.length, patch.mock.calls.length]).toEqual([1, 2]);
    await vi.waitFor(() => expect(changes.kept.map((k) => k.commit)).toEqual([newest!.commit, older!.commit]));
    // Kept: again, and for another commit bound — after a save — nothing is asked of the host.
    expect(await history.changed(newest!)).toEqual({ concepts: [short('e1', 'changed')] });
    expect(await source({ ...binding(), commit: 'saved-later' }, undefined, changes).changed(older!)).toEqual({ concepts: [short('e2', 'added')] });
    expect([read.mock.calls.length, patch.mock.calls.length]).toEqual([1, 2]);
    // The first commit: nothing before it.
    const root = { ...older!, commit: 'root', parents: [] };
    expect(await history.changed(root)).toEqual({ concepts: [short('e1', 'added')] });
  });

  it('the commits that changed a concept, read down the file’s commits to the one that made it; the next concept’s read from what was kept', async () => {
    const [texts, changes] = [new RecordedTexts(), new RecordedChanges()];
    const history = source(binding(), texts, changes);
    const read = vi.spyOn(repo, 'readText');
    const patch = vi.spyOn(repo, 'commitPatch');
    const walk = history.conceptHistory(E1);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => [e.commit.message, e.status])).toEqual([
      ['Rename One', 'changed'],
      ['Commit root', 'added'],
    ]);
    expect(walk.scanned).toBe(3);
    // One version read whole, the rest worked out from two patches; the first commit has none.
    expect(read.mock.calls.map(([ref]) => ref)).toEqual([repo.branches.get('main')]);
    expect(patch).toHaveBeenCalledTimes(2);
    // The versions a history goes through are kept for the session only — a public repository's too; the records beyond it.
    await vi.waitFor(() => expect(changes.kept).toHaveLength(3));
    expect([...new Set(texts.kept.map((k) => k.outlast))]).toEqual([false]);
    expect([...new Set(changes.kept.map((k) => k.outlast))]).toEqual([true]);

    const other = history.conceptHistory(E2);
    expect(await other.more(10)).toBe('made');
    expect(other.entries.map((e) => [e.commit.message, e.status])).toEqual([['Add Two', 'added']]);
    expect(other.scanned).toBe(2);
    expect([read.mock.calls.length, patch.mock.calls.length]).toEqual([1, 2]);
    expect(changes.kept).toHaveLength(3);
  });

  it('a history reads down the commits the tab has listed, asking the host for no page twice; Read again lists afresh', async () => {
    const history = source();
    const list = vi.spyOn(repo, 'fileCommits');
    await history.commits(1, false);
    await history.conceptHistory(E1).more(10);
    await history.conceptHistory(E2).more(10);
    await history.commits(2, true);
    // The first page for the tab, the second for the first history: the rest read what was listed.
    expect(list.mock.calls.map(([, , page]) => page)).toEqual([1, 2]);
    await history.commits(1, true);
    await history.conceptHistory(E1).more(10);
    expect(list.mock.calls.map(([, , page]) => page)).toEqual([1, 2, 1, 2]);
    // A page that could not be read is asked for again.
    list.mockRejectedValueOnce(new GitError('server', 'github.com failed (502).', 502));
    await expect(history.commits(1, false)).rejects.toThrow('github.com failed (502).');
    expect((await history.commits(1, false)).commits).toHaveLength(2);
  });

  it('after a commit is saved, a history reads what the new commit changed and no more', async () => {
    const changes = new RecordedChanges();
    await source(binding(), undefined, changes).conceptHistory(E1).more(10);
    repo.push('main', [line('e1', 'Ein'), line('e2', 'Two')].sort(), 'Rename One again');
    const read = vi.spyOn(repo, 'readText');
    const patch = vi.spyOn(repo, 'commitPatch');
    const walk = source(binding(), undefined, changes).conceptHistory(E1);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => e.commit.message)).toEqual(['Rename One again', 'Rename One', 'Commit root']);
    expect([read.mock.calls.length, patch.mock.calls.length]).toEqual([1, 1]);
  });

  it('records outlast the session as the versions do: read without a token, or with one remembered here; with one for the session, not', async () => {
    const outlasting = async () => {
      const changes = new RecordedChanges();
      const walk = source(binding(), undefined, changes).conceptHistory(E1);
      await walk.more(10);
      await vi.waitFor(() => expect(changes.kept).toHaveLength(3));
      // Read where they are kept, too: a reading for the session alone does not so much as look beyond it.
      return [[...new Set(changes.kept.map((k) => k.outlast))], [...new Set(changes.read.map((r) => r.stored))]];
    };
    expect(await outlasting()).toEqual([[true], [true]]);
    privateRepository = true;
    expect(await outlasting()).toEqual([[false], [false]]);
    expect(asked).toEqual(['form:Access token for github.com']);
    await tokens.set('github.com', 'TOKEN', true);
    expect(await outlasting()).toEqual([[true], [true]]);
  });

  it('past commits that left the file alone: the next commit’s file is the version worked out, and the worker is given it under the name it knows', async () => {
    const reads = async (kind: 'github' | 'gitlab') => {
      repo = new Repository(kind, PATH, `${V1.join('\n')}\n`);
      repo.push('main', V2, 'Add Two');
      const renamed = repo.push('main', V3, 'Rename One');
      repo.commit('main', [renamed], new Map(repo.commits.get(renamed)!.files).set('README.md', 'About the model'), undefined, 'Docs');
      repo.push('main', [...V3, line('e3', 'Three')].sort(), 'Add Three');
      const compare = new RecordedCompare();
      const history = source(binding(), undefined, undefined, compare);
      const read = vi.spyOn(repo, 'readText');
      const walk = history.conceptHistory(E1);
      expect(await walk.more(10)).toBe('made');
      expect(walk.entries.map((e) => e.commit.message)).toEqual(['Rename One', 'Commit root']);
      return { read: read.mock.calls.length, compared: compare.compared };
    };
    const github = await reads('github');
    expect(github.read).toBe(1);
    // “Rename One” follows a commit that left the file alone: its version is the one before “Add Three”, by name too.
    expect(github.compared).toHaveLength(4);
    expect(github.compared[1]!.to.key).toBe(github.compared[0]!.from.key);
    expect(github.compared[1]!.to.text).toBe(github.compared[0]!.from.text);
    // Where each commit follows the one before, the names are the commits' own, and the same again.
    expect(github.compared[2]!.to.key).toBe(github.compared[1]!.from.key);
    // GitLab's diff names no blob: that commit's file is read whole.
    expect((await reads('gitlab')).read).toBe(2);
  });

  it('a host that fails fails the reading; asked again, it goes on from that commit', async () => {
    const walk = source().conceptHistory(E1);
    const read = vi.spyOn(repo, 'readText').mockRejectedValueOnce(new GitError('server', 'github.com failed (502).', 502));
    await expect(walk.more(10)).rejects.toThrow('github.com failed (502).');
    expect([walk.entries, walk.scanned, walk.stopped]).toEqual([[], 0, undefined]);
    expect(await walk.more(10)).toBe('made');
    expect(walk.entries.map((e) => e.commit.message)).toEqual(['Rename One', 'Commit root']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('the host’s limit for requests without a token, reached on the way: a token is asked for, and the reading goes on with it', async () => {
    const walk = source().conceptHistory(E1);
    const limit = () => new GitError('rate-limit', 'github.com allows no more requests for now.', 403);
    // No patch is to be had: asking for one never asks for a token, and the version it would spare is read whole.
    vi.spyOn(repo, 'commitPatch').mockRejectedValue(limit());
    const read = vi.spyOn(repo, 'readText').mockResolvedValueOnce(`${V3.join('\n')}\n`).mockRejectedValueOnce(limit());
    expect(await walk.more(10)).toBe('made');
    expect(asked).toEqual(['form:Access token for github.com']);
    expect(walk.entries.map((e) => e.commit.message)).toEqual(['Rename One', 'Commit root']);
    // Each of the three versions whole, one of them asked for twice: refused, then with the token.
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('a private repository with no token kept: the commits are listed without asking where the reading is not to ask', async () => {
    privateRepository = true;
    await expect(source().conceptHistory(E1, false).more(10)).rejects.toThrow(/A token may be needed to read it\./);
    expect(asked).toEqual([]);
    const walk = source().conceptHistory(E1);
    expect(await walk.more(10)).toBe('made');
    expect(asked).toEqual(['form:Access token for github.com']);
  });
});
