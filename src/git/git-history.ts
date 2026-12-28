/**
 * The History tab's Git history (Task 21): for a model bound to a file in Git,
 * that file's commits on its branch, the file as a commit had it — to compare,
 * by element, with the commit before it or the model now — the branch against
 * the default branch, and *Open this version*.
 *
 * Read with the token Save and Open use: a public repository without one. When
 * the tab opens, nothing is asked — a host that wants a token says so in the
 * tab, and *Read again* asks for it.
 *
 * *Open this version* makes the model the file at that commit, as one undoable
 * step, and leaves the binding as it was: the next Save to Git names the version
 * it last saw, so it commits the old version as a change on top — or, if the
 * branch moved on, offers the conflict's choices. A version that has the model
 * under another IRI — from before it was moved to another namespace, or after —
 * is opened once its user agrees: the open model moves to that IRI with it,
 * still bound to the file (DD-41), and undo does not take the move back.
 *
 * Each version is read once, in one request (`readText`), and kept — in memory
 * for the session and, where the reading may outlast it, on this machine
 * (`version-texts.ts`). A commit's earlier version is worked out from its later
 * one and the host's patch for the file, where the host gives one that fits
 * (`patch.ts`): one small request instead of a whole file. Walking down the
 * history, the next commit's file is that earlier version — kept under another
 * commit where commits that left the file alone came between, and recognised
 * by the blob id the host gives with the patch (GitHub). Versions are parsed
 * and compared off the UI thread (`history-compare.ts`).
 *
 * A concept's history (Req 18.33) is read from the same commits: what each one
 * changed, in short, worked out as a comparison is — its patch, the version
 * before it, the worker — and kept (`commit-changes.ts`), so that a commit is
 * worked out once. The versions such a reading goes through are kept for the
 * session only: it is the record that is kept beyond it.
 *
 * *Copy link to this version* (Req 18.34) gives the host's own link to the file
 * at a commit, which *Open from Git…* opens as that version — in the web app
 * behind la-gram's address, so that following the link opens it.
 */
import type { HistoryGitCommit, HistoryGitSource } from '../ui/panels/history-panel.js';
import { snapshotModel } from '@linked.archi/kernel/model-manager/model-merge.js';
import type { DiffOptions, ModelDiff } from '@linked.archi/kernel/model-manager/model-diff.js';
import type { GitBinding } from './bindings.js';
import { createCommitChanges, type CommitChanges, type KeptChanges } from './commit-changes.js';
import { ConceptHistory } from './concept-history.js';
import { GitError } from './errors.js';
import { Access, type GitOpenContext } from './git-open.js';
import { bindingLink } from './git-save.js';
import { fileLink } from './link.js';
import { InlineHistoryCompare, type HistoryCompare, type VersionInput } from './history-compare.js';
import { textBefore } from './patch.js';
import type { CommitPage, FilePatch, GitHostProvider } from './providers/provider.js';
import { blobId, createVersionTexts, versionKey, type VersionAt, type VersionTexts } from './version-texts.js';

/** Commits' patches kept while they are compared: the version after a commit and the one before it ask for the same. */
const PATCHES_KEPT = 8;
/** Versions before the commits compared, matched against the next commit down. */
const BEFORE_KEPT = 4;
/** Versions known to be another commit's, by blob id: enough for the worker to know the ones it keeps parsed. */
const SAME_KEPT = 16;
/** Commits remembered as looked at ahead of their turn. */
const LOOKED_AHEAD_KEPT = 1024;

/** What opening a version needs of la-gram. */
export interface GitHistoryOptions {
  /** Make the model this snapshot, as one undoable step; one under another IRI moves the open model there. */
  replace(snapshot: string[]): void;
  /** Take away a merge's conflicts: they are about the model being replaced. */
  clearConflicts?(): void;
  /**
   * What the dialog says of undo, as the tab in use is now: the version is read only once it is asked; else that undo
   * in the diagram in use after it takes it back.
   */
  undoSaid?(): string;
  /** The name of the room the model is shared in, if it is. */
  room?(): string | undefined;
  /** The open model's IRI: a version that has the model under another is opened only once its user agrees. */
  model?(): string | undefined;
  /** The versions read, kept across sources — one per file and commit bound; else this source's own, in memory. */
  texts?: VersionTexts;
  /** Where versions are parsed and compared; else on the calling thread. */
  compare?: HistoryCompare;
  /** What commits changed, kept across sources as the versions are; else this source's own, in memory. */
  changes?: KeptChanges;
  /**
   * la-gram's own address for a link to a file at a commit, where it has one that opens the link — the web
   * app's (Req 18.34); else the host's link itself is what is copied, to give to *Open from Git…*.
   */
  appLink?(file: string): string;
  /** Put a text on the clipboard; else the environment's own. */
  copy?(text: string): Promise<void>;
}

/** Put a text on the clipboard, where the environment has one it lets a page write to. */
async function copyText(text: string): Promise<void> {
  const clipboard = (globalThis as { navigator?: { clipboard?: { writeText(text: string): Promise<void> } } }).navigator?.clipboard;
  if (!clipboard) throw new Error('No clipboard to write to.');
  await clipboard.writeText(text);
}

/** The bound file's history as the Git module gives it: the History tab's, and a concept's. */
export interface GitHistorySource extends HistoryGitSource {
  /** What a commit changed in the file, in short: kept, else worked out from its versions and kept. */
  changed(commit: HistoryGitCommit): Promise<CommitChanges>;
  /** A link that opens the file as a commit had it (Req 18.34). */
  versionLink(commit: HistoryGitCommit): string;
  copyVersionLink(commit: HistoryGitCommit): Promise<void>;
  /** A concept's history, to read on as asked: the commits that changed it, newest first (`ask`: a token may be asked for). */
  conceptHistory(concept: string, ask?: boolean): ConceptHistory;
}

/** What a source lists, as a key: another file, branch or commit is another list. */
export function historyKey(binding: GitBinding): string {
  return [binding.host, binding.repository, binding.branch, binding.path, binding.commit].join('\u0000');
}

/** The bound file's history, for the History tab. */
export function gitHistorySource(ctx: GitOpenContext, binding: GitBinding, options: GitHistoryOptions): GitHistorySource {
  const link = bindingLink(ctx, binding);
  let access: Promise<Access> | undefined;
  const run = async <T>(read: (provider: GitHostProvider) => Promise<T>, ask = true): Promise<T> => {
    access ??= Access.create(ctx, link);
    const result = await (await access).run(read, ask);
    if (result === null) throw new GitError('auth', 'No token was given.');
    return result;
  };

  /**
   * The pages of the file's commits read, kept for a concept's history: it reads down the commits the tab
   * lists, and asks the host for no page the tab has. The tab's first page is read afresh — when it opens,
   * and on *Read again* — and the pages after it with it.
   */
  const listed = new Map<number, Promise<CommitPage>>();
  const commitsPage = (page: number, ask: boolean, afresh = false): Promise<CommitPage> => {
    if (afresh) listed.clear();
    let reading = listed.get(page);
    if (!reading) {
      const read = run((provider) => provider.fileCommits(binding.branch, binding.path, page), ask);
      reading = read;
      listed.set(page, read);
      // Not read: asked again next time.
      read.catch(() => {
        if (listed.get(page) === read) listed.delete(page);
      });
    }
    return reading;
  };

  const texts = options.texts ?? createVersionTexts('', false);
  const records = options.changes ?? createCommitChanges('', false);
  const compare = options.compare ?? new InlineHistoryCompare();
  const at = (commit: string): VersionAt => ({ host: binding.host, repository: binding.repository, path: binding.path, commit });

  /**
   * Whether what was read may outlast the session: read without a token — a public repository — or with
   * one remembered on this machine. A token kept for the session leaves nothing behind, nor what it read.
   */
  const outlasts = async (): Promise<boolean> => {
    const used = await access;
    return used !== undefined && (!used.withToken || (await ctx.tokens.remembers(binding.host)));
  };
  /** Keep a version: `lasting`, as long as the reading may; else for the session — a concept's history reads many, to keep what they changed. */
  const keep = async (commit: string, text: string | null, lasting = true): Promise<void> => {
    try {
      await texts.put(at(commit), text, lasting && (await outlasts()));
    } catch {
      // Kept or not, the version was read.
    }
  };

  /** Reads under way, by commit: asked for twice at once, read once. */
  const reading = new Map<string, Promise<string | null>>();
  const once = (commit: string, read: () => Promise<string | null>): Promise<string | null> => {
    const under = reading.get(commit);
    if (under) return under;
    const started = read().finally(() => reading.delete(commit));
    reading.set(commit, started);
    return started;
  };

  /** The file at a commit, read whole: in one request where the host can. */
  const readWhole = async (commit: string, lasting = true): Promise<string | null> => {
    const text =
      (await run(async (provider) =>
        provider.readText ? provider.readText(commit, binding.path) : (await provider.readFile(commit, binding.path))?.text,
      )) ?? null;
    void keep(commit, text, lasting);
    return text;
  };

  /** The file at a commit: kept, else read. `null` where it was not there. */
  const textAt = (commit: string): Promise<string | null> =>
    once(commit, async () => {
      const kept = await texts.get(at(commit), await outlasts());
      return kept !== undefined ? kept : readWhole(commit);
    });

  /** Commits' patches of the file asked for, the latest last: the text after a commit and the one before it ask for the same. */
  const patches = new Map<string, Promise<FilePatch | undefined>>();
  const patchOf = (commit: string): Promise<FilePatch | undefined> => {
    let asked = patches.get(commit);
    if (!asked) {
      // Never asks for a token: without a patch, the file is read whole, which may.
      asked = run(async (provider) => provider.commitPatch?.(commit, binding.path), false).catch(() => {
        // Not to be had now; asked again next time.
        patches.delete(commit);
        return undefined;
      });
      patches.set(commit, asked);
      for (const old of patches.keys()) {
        if (patches.size <= PATCHES_KEPT) break;
        patches.delete(old);
      }
    }
    return asked;
  };

  /**
   * The versions before the commits compared, the latest last, with their blob ids once worked out: the file
   * before a commit is the file at the next commit down that changed it, under another commit where commits
   * that left the file alone came between.
   */
  const before: Array<{ commit: string; id?: Promise<string | undefined> }> = [];
  const remember = (commit: string): void => {
    const i = before.findIndex((b) => b.commit === commit);
    const entry = i >= 0 ? before.splice(i, 1)[0]! : { commit };
    before.push(entry);
    if (before.length > BEFORE_KEPT) before.shift();
  };

  /**
   * The file at a commit as a version kept under another — one before a commit compared — matched by the
   * file's blob id after the commit, which the host gives with its patch (GitHub). `undefined` where none
   * matches, and where there is nothing to match: then the file is read at once, not after the patch.
   */
  const matchByBlob = async (commit: HistoryGitCommit): Promise<{ text: string; commit: string } | undefined> => {
    if (before.length === 0 || commit.parents.length !== 1) return undefined;
    const blob = (await patchOf(commit.commit))?.blob;
    if (blob === undefined) return undefined;
    const stored = await outlasts();
    for (const candidate of [...before].reverse()) {
      const text = await texts.get(at(candidate.commit), stored);
      if (typeof text !== 'string') continue;
      candidate.id ??= blobId(text);
      if ((await candidate.id) === blob) return { text, commit: candidate.commit };
    }
    return undefined;
  };

  /**
   * Commits whose file is, by its blob id, the file at another commit: the worker is given such a version
   * under that commit's name, and so knows the one it has parsed already.
   */
  const same = new Map<string, string>();

  /** The file at a commit compared with the one before it: kept; else a version kept under another, matched; else read. */
  const textAfter = (commit: HistoryGitCommit, lasting = true): Promise<string | null> =>
    once(commit.commit, async () => {
      const kept = await texts.get(at(commit.commit), await outlasts());
      if (kept !== undefined) return kept;
      const matched = await matchByBlob(commit);
      if (matched === undefined) return readWhole(commit.commit, lasting);
      same.set(commit.commit, same.get(matched.commit) ?? matched.commit);
      for (const old of same.keys()) {
        if (same.size <= SAME_KEPT) break;
        same.delete(old);
      }
      void keep(commit.commit, matched.text, lasting);
      return matched.text;
    });

  /**
   * The file before a commit — at its first parent: kept; else worked out from the commit's patch and the
   * file after it, where the host gives a patch that fits; else read whole. `null` where it was not there.
   */
  const textBeforeCommit = (commit: HistoryGitCommit, lasting = true): Promise<string | null> => {
    const parent = commit.parents[0];
    if (parent === undefined) return Promise.resolve(null);
    return once(parent, async () => {
      let text = await texts.get(at(parent), await outlasts());
      if (text === undefined) {
        // A merge's patch is against whichever parent the host chooses: read whole.
        const worked = commit.parents.length === 1 ? await fromPatch(commit, lasting) : undefined;
        if (worked === undefined) {
          text = await readWhole(parent, lasting);
        } else {
          text = worked;
          void keep(parent, worked, lasting);
        }
      }
      if (text !== null) remember(parent);
      return text;
    });
  };

  /** The file before a commit, from its patch; `undefined` where the host gives none that fits. */
  const fromPatch = async (commit: HistoryGitCommit, lasting: boolean): Promise<string | null | undefined> => {
    const change = await patchOf(commit.commit);
    // Added by the commit: not there before it.
    if (change?.status === 'added') return null;
    if (change?.patch === undefined || (change.status !== 'modified' && change.status !== 'removed')) return undefined;
    const after = change.status === 'removed' ? '' : await textAfter(commit, lasting);
    return after === null ? undefined : textBefore(after, change.patch, change.counts);
  };

  /** A version for the worker, named so that it is parsed once: by its commit, or the commit whose file it is known to be. */
  const version = (commit: string | undefined, text: string | null): VersionInput => ({
    ...(commit !== undefined ? { key: versionKey(at(same.get(commit) ?? commit)) } : {}),
    text,
    path: binding.path,
  });

  const snapshotAt = async (commit: string): Promise<string[]> => compare.snapshot(version(commit, await textAt(commit)));

  const changes = async (commit: HistoryGitCommit, diffOptions: DiffOptions, signal?: AbortSignal): Promise<ModelDiff> => {
    const [earlier, later] = await Promise.all([textBeforeCommit(commit), textAfter(commit)]);
    return compare.diff(version(commit.parents[0], earlier), version(commit.commit, later), diffOptions, signal);
  };

  /** Commits' records being worked out, by commit: asked for twice at once, worked out once. */
  const working = new Map<string, Promise<CommitChanges>>();

  /**
   * What a commit changed, in short: kept; else worked out from its two versions, and kept as long as the
   * reading may be. Not stopped once begun: what it works out is kept for whoever asks next.
   */
  const changed = (commit: HistoryGitCommit): Promise<CommitChanges> => {
    const under = working.get(commit.commit);
    if (under) return under;
    const started = (async () => {
      const kept = await records.get(at(commit.commit), await outlasts());
      if (kept) return kept;
      const [earlier, later] = await Promise.all([textBeforeCommit(commit, false), textAfter(commit, false)]);
      const changes = await compare.changed(version(commit.parents[0], earlier), version(commit.commit, later));
      void outlasts()
        .then((outlast) => records.put(at(commit.commit), changes, outlast))
        .catch(() => {
          // Kept or not, the record was worked out.
        });
      return changes;
    })().finally(() => working.delete(commit.commit));
    working.set(commit.commit, started);
    return started;
  };

  /** Commits looked at ahead of their turn: each is named several times, as the commits before it are read, and looked at once. */
  const lookedAhead = new Set<string>();

  /** Commits a concept's history asks about next: the patch of each not yet recorded is asked for now, not in its turn. */
  const ahead = (commits: readonly HistoryGitCommit[]): void => {
    for (const commit of commits) {
      if (commit.parents.length !== 1 || lookedAhead.has(commit.commit)) continue;
      if (lookedAhead.size >= LOOKED_AHEAD_KEPT) lookedAhead.clear();
      lookedAhead.add(commit.commit);
      void (async () => {
        if ((await records.get(at(commit.commit), await outlasts())) === undefined) void patchOf(commit.commit);
      })().catch(() => undefined);
    }
  };

  const conceptHistory = (concept: string, ask = true): ConceptHistory =>
    new ConceptHistory(
      {
        commits: (page) => commitsPage(page, ask),
        changed,
        ahead,
      },
      concept,
    );

  const between = async (from: string, to: string, diffOptions: DiffOptions, signal?: AbortSignal): Promise<ModelDiff> => {
    const [before, after] = await Promise.all([textAt(from), textAt(to)]);
    return compare.diff(version(from, before), version(to, after), diffOptions, signal);
  };

  const openVersion = async (commit: HistoryGitCommit): Promise<void> => {
    const short = commit.commit.slice(0, 8);
    const when = commit.date ? ` of ${new Date(commit.date).toLocaleString()}` : '';
    const room = options.room?.();
    const go = await ctx.dialogs.confirm(
      'Open this version',
      `The model becomes ${binding.path} as commit ${short}${when} had it. It stays bound to ${binding.branch}: ` +
        'Save to Git commits it there, on top of the version last opened or saved. ' +
        (options.undoSaid?.() ?? 'Undo, in the diagram in use after it, takes it back while that diagram stays open.'),
      { confirmLabel: 'Open this version', ...(room ? { details: [`It changes for everyone in room "${room}".`] } : {}) },
    );
    if (!go) return;
    try {
      const snapshot = await snapshotAt(commit.commit);
      if (snapshot.length === 0) {
        ctx.report(`${binding.path} was not there at ${short}: nothing to open.`, 'warning');
        return;
      }
      // The model under another IRI: moved to another namespace before or after that commit (DD-41).
      // Opened, the open model moves there, which its user is asked first: undo does not take it back.
      const open = options.model?.();
      const there = snapshotModel(snapshot)?.model;
      const moves = open !== undefined && there !== undefined && there !== open;
      if (moves) {
        const move = await ctx.dialogs.confirm(
          'Open this version',
          `Commit ${short} has the model as ${there}, in another namespace. Opened, the open model moves there with it, ` +
            `and stays bound to ${binding.path} on ${binding.branch}; undo does not take the move back.`,
          { confirmLabel: 'Open and move', ...(room ? { details: [`It changes for everyone in room "${room}".`] } : {}) },
        );
        if (!move) return;
      }
      options.clearConflicts?.();
      options.replace(snapshot);
      ctx.report(
        `The model is ${binding.path} as at ${short}${moves ? `, as ${there}` : ''}. Save to Git commits it to ${binding.branch}.`,
      );
    } catch (err: unknown) {
      ctx.report(`That version could not be read: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

  /**
   * A link to the file as a commit had it (Req 18.34): the host's own to the file at the commit — its
   * permanent link — which *Open from Git…* and `?git=` open as that version, bound to no branch.
   */
  const versionLink = (commit: HistoryGitCommit): string => {
    const file = fileLink(binding, commit.commit, binding.path);
    return options.appLink?.(file) ?? file;
  };

  const copyVersionLink = async (commit: HistoryGitCommit): Promise<void> => {
    const link = versionLink(commit);
    const what = `${binding.path} as commit ${commit.commit.slice(0, 8)} had it`;
    try {
      await (options.copy ?? copyText)(link);
      ctx.dialogs.toast(`Link copied: it opens ${what}.`);
    } catch {
      // No clipboard, or none this page may write to: the link itself, to copy by hand.
      ctx.report(`The link that opens ${what}: ${link}`);
    }
  };

  return {
    key: historyKey(binding),
    where: `${binding.repository} · ${binding.branch} · ${binding.path}`,
    branch: binding.branch,
    commits: (page, ask) => commitsPage(page, ask, page === 1),
    defaultBranch: (ask) => run((provider) => provider.defaultBranch(), ask),
    branchRange: (target) =>
      run(async (provider) => {
        const [targetHead, head] = await Promise.all([provider.branchHead(target), provider.branchHead(binding.branch)]);
        return { base: await provider.mergeBase(targetHead, head), head };
      }),
    snapshotAt,
    changes,
    between,
    openVersion,
    changed,
    conceptHistory,
    versionLink,
    copyVersionLink,
  };
}
