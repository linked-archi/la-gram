/**
 * A concept's history in Git (Req 18.33): the commits of the bound file that changed it, newest first.
 *
 * Read down the file's commits one at a time, asking of each what it changed (`commit-changes.ts`): a
 * record kept is answered at once, one not yet kept is worked out from the commit's two versions and kept —
 * for whichever concept is asked about next, and whoever asks.
 *
 * Read as far as asked, never the whole history unasked: until so many commits are found, or so many
 * looked at, or the commit that made the concept, or the file's first commit. Most concepts change in few
 * commits, so a reading told only how many to find would look at every commit of a long history. A reading
 * goes on from where the last one stopped; one that failed — the host's limit reached, the network gone —
 * goes on from the commit it failed at, with what it had found.
 *
 * A history is that of an IRI. A commit that moved the model to another namespace (Req 18.27) made every
 * concept of it under a new IRI: the history stops there as at any commit that made the concept, and the
 * entry says which IRI the concept had before ({@link movedFrom}) — its history further down is that IRI's.
 */
import type { ChangeStatus, ConceptKind, EditRecord } from '@linked.archi/kernel/model-manager/model-diff.js';
import { derivedNamespace } from '@linked.archi/kernel/model-manager/model-namespace.js';
import type { HistoryGitCommit } from '../ui/panels/history-panel.js';
import type { CommitChanges, ConceptChanged } from './commit-changes.js';

/** A commit that changed the concept. */
export interface ConceptHistoryEntry {
  commit: HistoryGitCommit;
  kind: ConceptKind;
  /** What the commit did to it: made it, changed it, or removed it. */
  status: ChangeStatus;
  /** Who made the change, when and with what, as the commit's version records the edit. */
  edit?: EditRecord;
  /** The IRI the concept had before this commit, where the commit made it by moving the model to another namespace. */
  movedFrom?: string;
}

/**
 * The IRI a concept had before the commit that made it, where that commit moved the model to another
 * namespace (Req 18.27, 18.33): the model is gone under one IRI and there under another, and so is the
 * concept, under the same name within the namespace — a move keeps every name, and the moved model is
 * `{namespace}model`. Read from the commit's record alone, so it is known for a record kept before.
 *
 * `undefined` for a concept the commit added, and wherever the record does not say which one it was before:
 * a model replaced by another, an IRI outside the model's namespace, two that went under that name.
 */
export function movedFrom(changes: CommitChanges, concept: ConceptChanged): string | undefined {
  if (concept.status !== 'added') return undefined;
  const models = changes.concepts.filter((c) => c.kind === 'model');
  const made = models.filter((c) => c.status === 'added');
  const gone = models.filter((c) => c.status === 'removed');
  if (made.length !== 1 || gone.length !== 1) return undefined;
  if (concept.subject === made[0]!.subject) return gone[0]!.subject;
  const namespace = derivedNamespace(made[0]!.subject);
  if (!concept.subject.startsWith(namespace) || concept.subject.length === namespace.length) return undefined;
  const name = concept.subject.slice(namespace.length);
  // What went under that name, in a namespace: `{other}{name}`.
  const before = changes.concepts.filter(
    (c) =>
      c.status === 'removed' &&
      c.kind === concept.kind &&
      c.subject !== concept.subject &&
      c.subject.endsWith(name) &&
      /[/#:]$/.test(c.subject.slice(0, -name.length)),
  );
  return before.length === 1 ? before[0]!.subject : undefined;
}

/** What a history is read from: the file's commits, and what each changed. */
export interface ConceptHistoryFrom {
  /** A page of the file's commits (from 1), newest first. */
  commits(page: number): Promise<{ commits: HistoryGitCommit[]; more: boolean }>;
  /** What a commit changed, in short. */
  changed(commit: HistoryGitCommit): Promise<CommitChanges>;
  /** The commits asked about next: what the host can be asked ahead of them, is. */
  ahead?(commits: readonly HistoryGitCommit[]): void;
}

/**
 * Why a reading stopped: as many commits `found` as asked for; as many `looked` at as it was to look at;
 * the commit that `made` the concept; the `end` of the file's history. After `made` a reading can go on: a
 * concept removed and brought back — a version opened again and saved — was made more than once.
 */
export type ConceptHistoryStop = 'found' | 'looked' | 'made' | 'end';

/** How far a reading goes. */
export interface ConceptHistoryReading {
  /** Commits to look at, at most; as many as it takes when absent. */
  within?: number;
  signal?: AbortSignal;
  /** Called after each commit looked at. */
  progress?: () => void;
}

/** Commits asked about ahead of the one being read. */
export const COMMITS_AHEAD = 4;

/** One concept's history, read on as asked. */
export class ConceptHistory {
  /** The commits found, newest first. */
  readonly entries: ConceptHistoryEntry[] = [];
  /** How many of the file's commits were looked at. */
  scanned = 0;
  /** Why the last reading stopped; `undefined` before the first, while one runs, and after one that failed. */
  stopped?: ConceptHistoryStop;

  private page = 1;
  /** The page being read, and whether one follows. */
  private listed?: { commits: HistoryGitCommit[]; more: boolean };
  private index = 0;
  /** Commits looked at: a branch that moves on between two pages lists some again. */
  private readonly seen = new Set<string>();
  private reading: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly from: ConceptHistoryFrom,
    /** The concept's IRI. */
    readonly concept: string,
  ) {}

  /**
   * Read on until `count` more commits are found, or `within` more are looked at, or the history gives a
   * reason to stop. One reading at a time: another asked for meanwhile follows it.
   */
  more(count: number, options: ConceptHistoryReading = {}): Promise<ConceptHistoryStop> {
    const next = this.reading.then(() => this.read(Math.max(1, count), options));
    // What follows a reading that failed starts all the same.
    this.reading = next.catch(() => undefined);
    return next;
  }

  private async read(count: number, options: ConceptHistoryReading): Promise<ConceptHistoryStop> {
    if (this.stopped === 'end') return 'end';
    this.stopped = undefined;
    let found = 0;
    let looked = 0;
    for (;;) {
      options.signal?.throwIfAborted();
      this.listed ??= await this.from.commits(this.page);
      const { commits, more } = this.listed;
      if (this.index >= commits.length) {
        if (!more) return (this.stopped = 'end');
        this.page++;
        this.index = 0;
        this.listed = undefined;
        continue;
      }
      const commit = commits[this.index]!;
      if (this.seen.has(commit.commit)) {
        this.index++;
        continue;
      }
      // Not ahead of a reading that stops before them.
      const left = options.within === undefined ? COMMITS_AHEAD : Math.min(COMMITS_AHEAD, options.within - looked - 1);
      if (left > 0) this.from.ahead?.(commits.slice(this.index + 1, this.index + 1 + left));
      const changes = await this.from.changed(commit);
      this.seen.add(commit.commit);
      this.index++;
      this.scanned++;
      looked++;
      const change = changes.concepts.find((c) => c.subject === this.concept);
      if (change) {
        const former = movedFrom(changes, change);
        this.entries.push({
          commit,
          kind: change.kind,
          status: change.status,
          ...(change.edit ? { edit: change.edit } : {}),
          ...(former ? { movedFrom: former } : {}),
        });
        found++;
      }
      options.progress?.();
      if (change?.status === 'added') return (this.stopped = 'made');
      if (found >= count) return (this.stopped = 'found');
      if (options.within !== undefined && looked >= options.within) return (this.stopped = 'looked');
    }
  }
}
