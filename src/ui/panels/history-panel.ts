/**
 * History Panel — the model's versions (Req 9.10, 9.14, Task 21): its
 * checkpoints, and — for a model bound to a file in Git — that file's commits.
 *
 * Save a checkpoint of the working state with a message; list the checkpoints
 * and the Git commits together, newest first; see what one changed — against
 * the version before it, or against the model now — by element (`model-diff.ts`)
 * or as triples added and removed; restore a checkpoint, or open the file as a
 * Git commit had it. For a model bound to a branch other than the default, the
 * first entry is the branch against the default: what a merge request would
 * bring.
 *
 * Filtered to a concept (Req 18.33), the list is the checkpoints and the Git
 * commits that changed it, each saying what it did to it — added, changed or
 * removed — and who made the change and when, as the version records the edit.
 * The checkpoints are compared here, by element as a comparison is; the commits
 * are read from the Git module, so many at a time and no further unasked
 * (`git/concept-history.ts`). A version chosen shows its comparison as ever,
 * opened at the concept.
 *
 * The panel holds no history itself: it is given the checkpoints, the working
 * state and — from the Git module — a {@link HistoryGitSource}, and asks for a
 * new checkpoint or a restore with an event (`mount-ui.ts` does the work). Git
 * is read when the tab opens (`reloadGit`) and on demand, never polled.
 *
 * The user sees *checkpoints*: kept on this machine, they are not Git commits —
 * "commit" means Save to Git (Req 18). The code keeps its older names
 * (`Commit`, `history-commit`, the `commit` classes, the `la-gram-history`
 * store), which nobody sees.
 */

import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { Parser } from 'n3';
import type { Term } from '@rdfjs/types';
import { diffSnapshots, type Commit, type SnapshotDiff } from '@linked.archi/kernel/model-manager/version-history.js';
import {
  diffByElement,
  type ChangeStatus,
  type ConceptChange,
  type DiffOptions,
  type EditRecord,
  type ModelDiff,
} from '@linked.archi/kernel/model-manager/model-diff.js';
import { editText, type DiffWords } from '@linked.archi/kernel/model-manager/model-diff-text.js';
import { curieOf } from './sparql-editor.js';
import './model-diff-view.js';

/** Detail of `history-commit`. */
export interface HistoryCommitDetail {
  message: string;
}

/** Detail of `history-restore`. */
export interface HistoryRestoreDetail {
  id: string;
}

/** What a version is compared with: the one before it (for the branch, where it started), or the model now. */
export type HistoryComparison = 'parent' | 'working';

/** A Git commit of the bound file. */
export interface HistoryGitCommit {
  commit: string;
  parents: string[];
  author: string;
  /** ISO 8601. */
  date: string;
  message: string;
  /** Its page on the host. */
  webUrl: string;
}

/** The concept the list is filtered to (Req 18.33). */
export interface HistoryConcept {
  iri: string;
  /** Its name, for the line above the list. */
  name: string;
}

/** What a version did to a concept: made it, changed it or removed it — and the record of that edit, where the version has one. */
export interface HistoryConceptChange {
  status: ChangeStatus;
  edit?: EditRecord;
  /** The IRI the concept had before a commit that made it by moving the model to another namespace (Req 18.27). */
  movedFrom?: string;
}

/**
 * Why a reading of a concept's commits stopped: as many `found` as asked for; as many `looked` at as it was to
 * look at; the commit that `made` the concept; the `end` of the file's history.
 */
export type HistoryConceptStop = 'found' | 'looked' | 'made' | 'end';

/** A concept's commits in Git, read on as asked: the Git module's `ConceptHistory`. */
export interface HistoryConceptCommits {
  /** The commits found that changed it, newest first. */
  readonly entries: ReadonlyArray<HistoryConceptChange & { commit: HistoryGitCommit }>;
  /** How many of the file's commits were looked at. */
  readonly scanned: number;
  /** Read on: until `count` more are found, or `within` more looked at, or the history gives a reason to stop. */
  more(count: number, options?: { within?: number; signal?: AbortSignal; progress?: () => void }): Promise<HistoryConceptStop>;
}

/** The bound file's Git history, as the Git module reads it. */
export interface HistoryGitSource {
  /** Changes when what is listed would: another file or branch, a new commit saved. */
  readonly key: string;
  /** `acme/arch · main · models/shop.ttl` */
  readonly where: string;
  /** The branch the model is bound to. */
  readonly branch: string;
  /** A page of the file's commits (from 1), newest first; `ask`: a token may be asked for. */
  commits(page: number, ask: boolean): Promise<{ commits: HistoryGitCommit[]; more: boolean }>;
  /** The repository's default branch. */
  defaultBranch(ask: boolean): Promise<string>;
  /** Where the branch left `target` (their merge base), and its head. */
  branchRange(target: string): Promise<{ base: string; head: string }>;
  /** The model as the file was at a commit; nothing where it was not there. */
  snapshotAt(commit: string): Promise<string[]>;
  /** What a commit changed, by element: the file before it — at its first parent — against the file it left. */
  changes(commit: HistoryGitCommit, options: DiffOptions, signal?: AbortSignal): Promise<ModelDiff>;
  /** Two commits' files compared by element: the branch, from where it left the default to its head. */
  between(from: string, to: string, options: DiffOptions, signal?: AbortSignal): Promise<ModelDiff>;
  /** Make the model the file at a commit — asking first, undoably. */
  openVersion(commit: HistoryGitCommit): Promise<void>;
  /** A concept's commits, to read on as asked (Req 18.33; `ask`: a token may be asked for). */
  conceptHistory?(concept: string, ask?: boolean): HistoryConceptCommits;
  /** Copy a link that opens the file as a commit had it (Req 18.34), and say so. */
  copyVersionLink?(commit: HistoryGitCommit): void | Promise<void>;
}

/** Triples shown at most per list; the count says how many there are. */
export const MAX_HISTORY_LINES = 500;

/** Git commits' comparisons kept, the most recently shown: choosing one again shows it at once. */
const COMPARISONS_KEPT = 8;

/** Commits a concept's history looks at in one go (Req 18.33): *Look further* looks at as many again. */
export const CONCEPT_COMMITS = 200;

/** How often the count of commits looked at is drawn again while a concept's history is read, in milliseconds. */
const CONCEPT_PROGRESS_MS = 150;

/** How long checkpoints are compared for a concept's history before the page gets its turn, in milliseconds. */
const CHECKPOINTS_TURN_MS = 30;

const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';

/** One N-Triples line with prefixed names: `m:clerk skos:prefLabel "Clerk"@en`. */
export function formatTriple(line: string, prefixes: Record<string, string>): string {
  let parsed;
  try {
    [parsed] = new Parser({ format: 'N-Triples' }).parse(line);
  } catch {
    return line;
  }
  if (!parsed) return line;
  const term = (t: Term): string => {
    if (t.termType === 'NamedNode') return curieOf(t.value, prefixes);
    if (t.termType === 'BlankNode') return `_:${t.value}`;
    if (t.termType === 'Literal') {
      const text = JSON.stringify(t.value);
      if (t.language) return `${text}@${t.language}`;
      return t.datatype && t.datatype.value !== XSD_STRING ? `${text}^^${curieOf(t.datatype.value, prefixes)}` : text;
    }
    if (t.termType === 'Quad') {
      // An RDF 1.2 triple term: what a relationship rdf:reifies.
      return `<<( ${term(t.subject as Term)} ${term(t.predicate as Term)} ${term(t.object as Term)} )>>`;
    }
    return t.value;
  };
  return `${term(parsed.subject as Term)} ${term(parsed.predicate as Term)} ${term(parsed.object as Term)}`;
}

/** What is selected: a checkpoint, a Git commit, or the branch against the default. */
type Selection = { kind: 'checkpoint'; id: string } | { kind: 'git'; commit: string } | { kind: 'branch' };

/** The Git commits read, and how reading went. */
interface GitState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  message?: string;
  commits: HistoryGitCommit[];
  more: boolean;
  pages: number;
  /** The default branch, when it is not the bound one: the branch entry compares with it. */
  target?: string;
}

/** A selection's comparison, worked out. */
interface Detail {
  key: string;
  status: 'loading' | 'ready' | 'error';
  diff?: ModelDiff;
  message?: string;
}

/** One entry of the list; filtered to a concept, with what the version did to it. */
type Entry =
  | { kind: 'checkpoint'; time: number; commit: Commit; change?: HistoryConceptChange }
  | { kind: 'git'; time: number; commit: HistoryGitCommit; change?: HistoryConceptChange };

/** A concept's commits as read so far, and how the reading stands. */
interface ConceptGit {
  /** The reading of the file's commits, the file and the concept: another of any is another reading. */
  key: string;
  history: HistoryConceptCommits;
  status: 'reading' | 'looked' | 'made' | 'end' | 'error';
  message?: string;
}

/** A checkpoint among a model's: what it changed against the one before it never changes. */
const checkpointKey = (commit: Commit): string => [commit.modelIri, commit.parent ?? '', commit.id].join('\u0000');

@customElement('history-panel')
export class HistoryPanel extends LitElement {
  static override styles = css`
    /* The tab gives the panel its height (app-shell): the message, the status
       and the Git status stay at the top; the checkpoints and the one selected
       each scroll in what is left. */
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
      font-family: sans-serif;
      font-size: 13px;
    }
    .commit-row,
    .status,
    .git-status,
    .concept {
      flex: none;
    }
    /* The concept the list is filtered to, above the list. */
    .concept {
      display: flex;
      gap: 8px;
      align-items: center;
      padding: 6px 12px;
      border-top: 1px solid #ddd;
      border-bottom: 1px solid #ddd;
      background: #f8f9fa;
    }
    .concept-name {
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .concept button {
      margin-left: auto;
      flex: none;
    }
    .commit-row {
      display: flex;
      gap: 8px;
      align-items: center;
      padding: 8px 12px;
      border-bottom: 1px solid #ddd;
    }
    .commit-row input {
      flex: 1;
      min-width: 0;
      font: inherit;
      padding: 4px 6px;
    }
    .status,
    .git-status {
      padding: 6px 12px;
      color: #5f6368;
    }
    .git-status {
      display: flex;
      gap: 8px;
      align-items: center;
      padding-top: 0;
    }
    .git-status.error {
      color: #c62828;
    }
    .git-status button {
      margin-left: auto;
    }
    .body {
      display: flex;
      flex: 1 1 auto;
      min-height: 0;
    }
    ul.commits {
      list-style: none;
      margin: 0;
      padding: 0;
      width: 300px;
      flex: none;
      border-right: 1px solid #ddd;
      overflow-y: auto;
    }
    ul.commits li {
      padding: 6px 12px;
      cursor: pointer;
      border-bottom: 1px solid #f1f3f4;
    }
    ul.commits li:hover {
      background: #f1f3f4;
    }
    ul.commits li[aria-selected='true'] {
      background: #e8f0fe;
    }
    ul.commits li.older {
      cursor: default;
      background: none;
    }
    /* How far a concept's history was read. */
    ul.commits li.concept-status {
      color: #5f6368;
    }
    ul.commits li.concept-status.error {
      color: #c62828;
    }
    ul.commits li.concept-status button {
      margin-left: 6px;
    }
    /* The IRI a concept had before the model was moved: to read and to copy, however long. */
    .former-iri {
      font-family: ui-monospace, Menlo, monospace;
      font-size: 11px;
      overflow-wrap: anywhere;
      user-select: text;
      cursor: text;
    }
    .what {
      font-weight: 600;
    }
    .message {
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta {
      font-size: 11px;
      color: #5f6368;
    }
    .badge {
      display: inline-block;
      padding: 0 4px;
      border-radius: 3px;
      font-size: 10px;
      font-weight: 600;
      color: #fff;
      background: #5f6368;
      vertical-align: 1px;
    }
    .badge.git {
      background: #f05133;
    }
    .badge.branch {
      background: #1a73e8;
    }
    .added {
      color: #2e7d32;
    }
    .removed {
      color: #c62828;
    }
    .detail {
      flex: 1;
      min-width: 0;
      padding: 8px 12px;
      overflow: auto;
    }
    .detail-header {
      display: flex;
      gap: 12px;
      align-items: center;
      flex-wrap: wrap;
      margin-bottom: 6px;
    }
    .detail-header label {
      display: inline-flex;
      gap: 4px;
      align-items: center;
    }
    .detail-header .actions {
      margin-left: auto;
      display: inline-flex;
      gap: 8px;
      align-items: center;
    }
    .views {
      display: flex;
      gap: 12px;
      margin-bottom: 6px;
      color: #5f6368;
    }
    .views label {
      display: inline-flex;
      gap: 4px;
      align-items: center;
    }
    pre {
      margin: 0 0 8px;
      font-family: ui-monospace, Menlo, monospace;
      font-size: 12px;
      white-space: pre-wrap;
      word-break: break-all;
    }
  `;

  /** The model's checkpoints, newest first. */
  @property({ attribute: false })
  commits: readonly Commit[] = [];

  /** The working state as a snapshot; absent while not computed (the tab hidden). */
  @property({ attribute: false })
  working?: readonly string[];

  /** Prefixes for showing triples. */
  @property({ attribute: false })
  prefixes: Record<string, string> = {};

  /** A model is open, so there is something to commit. */
  @property({ type: Boolean })
  canCommit = false;

  /** The bound file's Git history; absent for a model not bound, or with Git storage off. */
  @property({ attribute: false })
  git?: HistoryGitSource;

  /** Which properties take one value, and the language names are preferred in. */
  @property({ attribute: false })
  diffOptions?: () => DiffOptions;

  /** Names of types and properties, for the diff by element. */
  @property({ attribute: false })
  words?: DiffWords;

  /**
   * The concept the list is filtered to (Req 18.33); absent, the whole history. The host's to set: *Show all*
   * asks it to take the filter off (`history-show-all`).
   */
  @property({ attribute: false })
  concept?: HistoryConcept;

  @state() private _selected?: Selection;
  @state() private _comparison: HistoryComparison = 'parent';
  @state() private _view: 'elements' | 'triples' = 'elements';
  @state() private _message = '';
  @state() private _git?: GitState;
  @state() private _detail?: Detail;
  private _gitRead = 0;
  private _detailRun = 0;
  /** The version read for a comparison with the model now. */
  private _detailFrom?: readonly string[];
  /** The last checkpoint comparison, kept while neither side changes. */
  private _memo?: { from: readonly string[]; to: readonly string[]; diff: ModelDiff };
  /** Git commits' comparisons with the commit before, by detail key: a commit's changes never change. */
  private readonly _comparisons = new Map<string, ModelDiff>();
  /** The comparison under way, to stop when another is chosen. */
  private _detailAbort?: AbortController;
  /** Each checkpoint's triples added and removed, worked out once: a checkpoint does not change. */
  private readonly _counts = new Map<string, { added: number; removed: number }>();
  /** What changed since the last checkpoint, kept while neither side changes. */
  private _pending?: { from: readonly string[]; to: readonly string[]; diff: SnapshotDiff };
  /** The filtered concept's commits, as read so far. */
  @state() private _conceptGit?: ConceptGit;
  /** The reading of them under way, to stop when the filter goes or another concept is asked for. */
  private _conceptAbort?: AbortController;
  /** What each checkpoint did to the filtered concept, `null` for nothing: worked out once a concept. */
  private readonly _checkpointChanges = new Map<string, HistoryConceptChange | null>();
  /** Checkpoints left to compare in a later turn. */
  private _checkpointsLater?: ReturnType<typeof setTimeout>;

  /** Read the Git history again: when the tab opens, and on Read again (`ask`: a token may be asked for). */
  reloadGit(ask = false): void {
    const source = this.git;
    if (!source) {
      this._git = undefined;
      return;
    }
    const run = ++this._gitRead;
    this._git = { key: source.key, status: 'loading', commits: [], more: false, pages: 0 };
    void (async () => {
      try {
        const [page, target] = await Promise.all([source.commits(1, ask), source.defaultBranch(ask).catch(() => undefined)]);
        if (run !== this._gitRead) return;
        this._git = {
          key: source.key,
          status: 'ready',
          commits: page.commits,
          more: page.more,
          pages: 1,
          ...(target && target !== source.branch ? { target } : {}),
        };
        if (this._selected?.kind !== 'checkpoint') this._detail = undefined;
      } catch (err: unknown) {
        if (run !== this._gitRead) return;
        this._git = { key: source.key, status: 'error', message: err instanceof Error ? err.message : String(err), commits: [], more: false, pages: 0 };
      }
    })();
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    // Another file, branch or commit bound while the tab is open: read it.
    if (changed.has('git') && this.git?.key !== this._git?.key) {
      if (this._selected && this._selected.kind !== 'checkpoint') this._selected = undefined;
      this.reloadGit();
    }
    this._followConcept(changed);
    // A Git commit or the branch selected: read the versions it compares.
    const selection = this._selected;
    if (selection && selection.kind !== 'checkpoint' && this._git?.status === 'ready') {
      const key = this._detailKey(selection);
      if (this._detail?.key !== key) this._startDetail(key, selection);
    }
  }

  private _detailKey(selection: Selection): string {
    return `${this._git?.key}|${JSON.stringify(selection)}|${this._comparison}`;
  }

  /**
   * The list filtered to a concept (Req 18.33): its checkpoints found, and its commits read once the file's
   * are listed — again whenever those are read again, so that a commit saved or pulled since is looked at.
   */
  private _followConcept(changed: Map<string, unknown>): void {
    const concept = this.concept;
    if (changed.has('concept') && (changed.get('concept') as HistoryConcept | undefined)?.iri !== concept?.iri) {
      // Another list: what was selected may not be in it.
      this._selected = undefined;
      this._checkpointChanges.clear();
    }
    if (concept) this._readCheckpoints(concept.iri);
    const source = this.git;
    if (!concept || !source?.conceptHistory || this._git?.status !== 'ready') {
      this._stopConcept();
      return;
    }
    const key = [this._gitRead, this._git.key, concept.iri].join('|');
    if (this._conceptGit?.key === key) return;
    this._stopConcept();
    // Asked for by its user — the menu's *Show history* — so a token may be asked for.
    this._conceptGit = { key, history: source.conceptHistory(concept.iri, true), status: 'reading' };
    this._readConcept();
  }

  private _stopConcept(): void {
    this._conceptAbort?.abort();
    this._conceptAbort = undefined;
    this._conceptGit = undefined;
  }

  /** Read the concept's commits on: at first, on *Look further*, and again after a reading that failed. */
  private _readConcept(): void {
    const reading = this._conceptGit;
    if (!reading) return;
    this._conceptAbort?.abort();
    const abort = (this._conceptAbort = new AbortController());
    const current = (): boolean => this._conceptAbort === abort && this._conceptGit?.key === reading.key;
    this._conceptGit = { key: reading.key, history: reading.history, status: 'reading' };
    // A history whose records are kept is looked through in no time: not drawn again at every commit of it.
    let drawn = Date.now();
    const progress = (): void => {
      if (!current() || Date.now() - drawn < CONCEPT_PROGRESS_MS) return;
      drawn = Date.now();
      this.requestUpdate();
    };
    void reading.history.more(CONCEPT_COMMITS, { within: CONCEPT_COMMITS, signal: abort.signal, progress }).then(
      (stop) => {
        if (current()) this._conceptGit = { key: reading.key, history: reading.history, status: stop === 'found' ? 'looked' : stop };
      },
      (err: unknown) => {
        if (!current() || abort.signal.aborted) return;
        this._conceptGit = { key: reading.key, history: reading.history, status: 'error', message: err instanceof Error ? err.message : String(err) };
      },
    );
  }

  /**
   * What each checkpoint did to the concept, the newest first: its comparison by element with the checkpoint
   * before it, as the commits' records are made — so a view's history has its shapes' changes. Compared here
   * for a turn at a time: with many checkpoints of a large model, the rest wait for the page.
   */
  private _readCheckpoints(iri: string): void {
    const started = Date.now();
    let compared = 0;
    for (const commit of this.commits) {
      const key = checkpointKey(commit);
      if (this._checkpointChanges.has(key)) continue;
      if (compared > 0 && Date.now() - started > CHECKPOINTS_TURN_MS) {
        this._checkpointsLater ??= setTimeout(() => {
          this._checkpointsLater = undefined;
          this.requestUpdate();
        }, 0);
        return;
      }
      const parent = this.commits.find((c) => c.id === commit.parent);
      const change = diffByElement(parent?.triples ?? [], commit.triples, this.diffOptions?.() ?? {}).changes.find((c) => c.subject === iri);
      this._checkpointChanges.set(key, change ? { status: change.status, ...(change.edit ? { edit: change.edit } : {}) } : null);
      compared++;
    }
  }

  /** A Git commit by its id: one the tab lists, or one the concept's history found further down. */
  private _gitCommit(id: string): HistoryGitCommit | undefined {
    return this._git?.commits.find((c) => c.commit === id) ?? this._conceptGit?.history.entries.find((e) => e.commit.commit === id)?.commit;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._detailAbort?.abort();
    this._stopConcept();
    if (this._checkpointsLater !== undefined) clearTimeout(this._checkpointsLater);
    this._checkpointsLater = undefined;
  }

  override render() {
    const latest = this.commits[0];
    const pending = latest && this.working ? this._pendingOf(latest.triples, this.working) : undefined;
    const unchanged = pending !== undefined && pending.added.length + pending.removed.length === 0;
    const concept = this.concept;
    const entries = this._entries();
    // The branch against the default is no version of the concept's.
    const branchEntry = !concept && this._git?.target ? this._git : undefined;
    return html`
      <div class="commit-row">
        <input
          class="commit-message"
          placeholder="What changed"
          .value=${this._message}
          ?disabled=${!this.canCommit}
          @input=${(e: Event) => (this._message = (e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => e.key === 'Enter' && this._commit()}
        />
        <button
          class="commit"
          title="Kept on this machine only — not a Git commit (File › Save to Git commits to a repository)"
          ?disabled=${!this.canCommit || unchanged}
          @click=${() => this._commit()}
        >
          Save checkpoint
        </button>
      </div>
      <div class="status">${this._status(pending)}</div>
      ${this._gitStatus()}
      ${concept
        ? html`<div class="concept">
            <span class="concept-name" title=${concept.iri}>History of ${concept.name}</span>
            <button class="show-all" @click=${() => this._emit('history-show-all', {})}>Show all</button>
          </div>`
        : nothing}
      ${entries.length === 0 && !branchEntry && !concept
        ? nothing
        : html`<div class="body">
            <ul class="commits" role="listbox">
              ${branchEntry ? this._renderBranch(branchEntry.target!) : nothing}
              ${entries.map((entry) =>
                entry.kind === 'checkpoint' ? this._renderCommit(entry.commit, entry.change) : this._renderGit(entry.commit, entry.change),
              )}
              ${concept
                ? this._conceptStatus(entries.length)
                : this._git?.status === 'ready' && this._git.more
                  ? html`<li class="older"><button class="older-commits" @click=${() => this._older()}>Older commits…</button></li>`
                  : nothing}
            </ul>
            ${this._renderDetail()}
          </div>`}
    `;
  }

  /** Checkpoints and Git commits together, newest first: all of them, or those that changed the concept filtered to. */
  private _entries(): Entry[] {
    const entries: Entry[] = this.concept
      ? [
          ...this.commits.flatMap((commit) => {
            const change = this._checkpointChanges.get(checkpointKey(commit));
            return change ? [{ kind: 'checkpoint' as const, time: Date.parse(commit.timestamp), commit, change }] : [];
          }),
          ...(this._conceptGit?.history.entries ?? []).map(({ commit, status, edit }) => ({
            kind: 'git' as const,
            time: Date.parse(commit.date),
            commit,
            change: { status, ...(edit ? { edit } : {}) },
          })),
        ]
      : [
          ...this.commits.map((commit) => ({ kind: 'checkpoint' as const, time: Date.parse(commit.timestamp), commit })),
          ...(this._git?.commits ?? []).map((commit) => ({ kind: 'git' as const, time: Date.parse(commit.date), commit })),
        ];
    return entries.sort((a, b) => (b.time || 0) - (a.time || 0));
  }

  /**
   * Under a concept's versions: how far its commits were read, and why the reading stopped — or, for a model
   * with no file in Git, that the checkpoints are all there is to look at.
   */
  private _conceptStatus(found: number) {
    const reading = this._conceptGit;
    // Every checkpoint compared: until then, none found is not none there.
    const compared = this.commits.every((commit) => this._checkpointChanges.has(checkpointKey(commit)));
    const none = (text: string) => (found === 0 && compared ? html`<li class="older concept-status none">${text}</li>` : nothing);
    if (!this.git) {
      return html`${none('No checkpoint changed it.')}
        <li class="older concept-status not-in-git">
          The model is not bound to a file in Git: the checkpoints kept on this machine are its history here.
        </li>`;
    }
    // Not listed yet, or not to be read: the line above the list says which.
    if (!reading) return nothing;
    const n = reading.history.scanned;
    const looked = n === 0 ? 'No commits of the file' : `${n} commit${n === 1 ? '' : 's'} looked at`;
    const further = (label: string) => html`<button class="look-further" @click=${() => this._readConcept()}>${label}</button>`;
    switch (reading.status) {
      case 'reading':
        return html`<li class="older concept-status reading">Reading… ${n} commit${n === 1 ? '' : 's'} looked at</li>`;
      case 'looked':
        return html`<li class="older concept-status">${looked} ${further('Look further')}</li>`;
      case 'made': {
        // Made by a move of the model to another namespace (Req 18.27): the concept was there before, under
        // another IRI, and a history is an IRI's — said, with that IRI, where the list would seem to end.
        const former = reading.history.entries.at(-1)?.movedFrom;
        return html`<li class="older concept-status ${former ? 'moved' : ''}">
          ${looked}.
          ${former
            ? html`This is where the model was moved to this namespace: the history before it is under
                <span class="former-iri">${former}</span>.`
            : 'This is where it was made.'}
          ${further('Look further')}
        </li>`;
      }
      case 'end':
        return html`${none('No commit and no checkpoint changed it.')}
          <li class="older concept-status">${n === 0 ? `${looked}.` : `${looked}. The file’s first commit.`}</li>`;
      default:
        return html`<li class="older concept-status error">Its commits could not be read further: ${reading.message} ${further('Try again')}</li>`;
    }
  }

  /** What a version did to the concept, and who made the change and when: the edit's record, else the version's own author and time. */
  private _what(change: HistoryConceptChange, time: string, author: string | undefined) {
    const edit = editText({ edit: change.edit } as ConceptChange, (iso) => new Date(iso).toLocaleString());
    const tone = change.status === 'changed' ? '' : change.status;
    return html`<span class="what ${tone}" data-what=${change.status}>${change.status}</span> ${edit ??
      html`· ${time ? new Date(time).toLocaleString() : ''}${author ? html` · ${author}` : nothing}`}`;
  }

  private _status(pending: SnapshotDiff | undefined) {
    if (!this.canCommit) return 'Open a model to keep checkpoints of it.';
    if (this.commits.length === 0) return 'No checkpoints yet: save one to start the model’s history on this machine.';
    if (!pending) return '';
    const changes = pending.added.length + pending.removed.length;
    return changes === 0
      ? 'No changes since the last checkpoint.'
      : html`Since the last checkpoint: <span class="added">+${pending.added.length}</span>
          <span class="removed">−${pending.removed.length}</span> triples.`;
  }

  private _gitStatus() {
    const source = this.git;
    if (!source) return nothing;
    const git = this._git;
    const read = html`<button class="git-reload" ?disabled=${git?.status === 'loading'} @click=${() => this.reloadGit(true)}>Read again</button>`;
    if (!git || git.status === 'loading') return html`<div class="git-status">Git: ${source.where} — reading its commits…</div>`;
    if (git.status === 'error') {
      return html`<div class="git-status error">The Git history of ${source.where} could not be read: ${git.message} ${read}</div>`;
    }
    const n = git.commits.length;
    return html`<div class="git-status">
      Git: ${source.where} — ${n === 0 ? 'no commits of the file' : `${n}${git.more ? '+' : ''} commit${n === 1 ? '' : 's'}`} ${read}
    </div>`;
  }

  /** What changed since the last checkpoint: worked out again only when either side is another. */
  private _pendingOf(from: readonly string[], to: readonly string[]): SnapshotDiff {
    if (this._pending?.from !== from || this._pending.to !== to) this._pending = { from, to, diff: diffSnapshots(from, to) };
    return this._pending.diff;
  }

  /** A checkpoint's triples added and removed, against the one before it. */
  private _countsOf(commit: Commit): { added: number; removed: number } {
    const key = checkpointKey(commit);
    let counts = this._counts.get(key);
    if (!counts) {
      const parent = this.commits.find((c) => c.id === commit.parent);
      const diff = diffSnapshots(parent?.triples ?? [], commit.triples);
      counts = { added: diff.added.length, removed: diff.removed.length };
      this._counts.set(key, counts);
    }
    return counts;
  }

  /** A checkpoint's row; `change`, in a concept's history: what it did to the concept, in place of its triples' counts. */
  private _renderCommit(commit: Commit, change?: HistoryConceptChange) {
    const selected = this._selected?.kind === 'checkpoint' && this._selected.id === commit.id;
    const meta = () => {
      const diff = this._countsOf(commit);
      return html`${new Date(commit.timestamp).toLocaleString()}${commit.author ? html` · ${commit.author}` : nothing} ·
        <span class="added">+${diff.added}</span> <span class="removed">−${diff.removed}</span>`;
    };
    return html`<li role="option" data-commit=${commit.id} aria-selected=${String(selected)} @click=${() => this._select({ kind: 'checkpoint', id: commit.id })}>
      <div class="message">${commit.message || '(no message)'}</div>
      <div class="meta">${change ? this._what(change, commit.timestamp, commit.author) : meta()}</div>
    </li>`;
  }

  /** A Git commit's row; `change`, in a concept's history: what it did to the concept. */
  private _renderGit(commit: HistoryGitCommit, change?: HistoryConceptChange) {
    const selected = this._selected?.kind === 'git' && this._selected.commit === commit.commit;
    return html`<li role="option" class="git" data-git=${commit.commit} aria-selected=${String(selected)} @click=${() => this._select({ kind: 'git', commit: commit.commit })}>
      <div class="message"><span class="badge git">Git</span> ${firstLine(commit.message) || '(no message)'}</div>
      <div class="meta">
        ${change
          ? this._what(change, commit.date, commit.author)
          : html`${commit.date ? new Date(commit.date).toLocaleString() : ''}${commit.author ? html` · ${commit.author}` : nothing}`} ·
        <a href=${commit.webUrl} target="_blank" rel="noopener" @click=${(e: Event) => e.stopPropagation()}>${commit.commit.slice(0, 8)}</a>
      </div>
    </li>`;
  }

  private _renderBranch(target: string) {
    const selected = this._selected?.kind === 'branch';
    return html`<li role="option" class="branch" data-branch=${this.git!.branch} aria-selected=${String(selected)} @click=${() => this._select({ kind: 'branch' })}>
      <div class="message"><span class="badge branch">Branch</span> ${this.git!.branch} against ${target}</div>
      <div class="meta">What merging it into ${target} would bring</div>
    </li>`;
  }

  private _renderDetail() {
    const selection = this._selected;
    if (!selection) return nothing;
    const comparisons = (parent: string, working: string) => html`
      <label><input type="radio" name="comparison" value="parent" .checked=${this._comparison === 'parent'}
        @change=${() => this._compare('parent')} />${parent}</label>
      <label><input type="radio" name="comparison" value="working" .checked=${this._comparison === 'working'}
        @change=${() => this._compare('working')} />${working}</label>`;
    let header;
    if (selection.kind === 'checkpoint') {
      const commit = this.commits.find((c) => c.id === selection.id);
      if (!commit) return nothing;
      header = html`${comparisons('Changes in this checkpoint', 'Since then, to now')}
        <span class="actions">
          <button class="restore" @click=${() => this._emit<HistoryRestoreDetail>('history-restore', { id: commit.id })}>Restore this checkpoint</button>
        </span>`;
    } else if (selection.kind === 'git') {
      const commit = this._gitCommit(selection.commit);
      if (!commit) return nothing;
      header = html`${comparisons('Changes in this commit', 'Since then, to now')}
        <span class="actions">
          ${this.git?.copyVersionLink
            ? html`<button class="copy-version-link" @click=${() => void this.git?.copyVersionLink?.(commit)}>Copy link to this version</button>`
            : nothing}
          <button class="open-version" @click=${() => void this.git?.openVersion(commit)}>Open this version</button>
        </span>`;
    } else {
      const target = this._git?.target;
      if (!target || !this.git) return nothing;
      header = comparisons(`Committed on ${this.git.branch}`, 'With the model now');
    }
    return html`<div class="detail">
      <div class="detail-header">${header}</div>
      <div class="views">
        <label><input type="radio" name="view" value="elements" .checked=${this._view === 'elements'}
          @change=${() => (this._view = 'elements')} />By element</label>
        <label><input type="radio" name="view" value="triples" .checked=${this._view === 'triples'}
          @change=${() => (this._view = 'triples')} />As triples</label>
      </div>
      ${this._renderComparison()}
    </div>`;
  }

  private _renderComparison() {
    const detail = this._currentDetail();
    if (!detail || detail.status === 'loading') return html`<div class="status">Reading the versions…</div>`;
    if (detail.status === 'error' || !detail.diff) return html`<div class="status removed">${detail.message ?? 'The versions could not be read.'}</div>`;
    const diff = detail.diff;
    if (this._view === 'elements') {
      // In a concept's history, opened at the concept.
      return html`<model-diff-view .diff=${diff} .words=${this.words} .openedAt=${this.concept?.iri}></model-diff-view>`;
    }
    const lines = (list: string[], sign: string) => {
      const shown = list.slice(0, MAX_HISTORY_LINES).map((line) => `${sign} ${formatTriple(line, this.prefixes)}`);
      const more = list.length - shown.length;
      return shown.join('\n') + (more > 0 ? `\n… and ${more} more` : '');
    };
    return diff.lines.added.length + diff.lines.removed.length === 0
      ? html`<div class="status">No differences.</div>`
      : html`${diff.lines.added.length ? html`<pre class="added">${lines(diff.lines.added, '+')}</pre>` : nothing}
          ${diff.lines.removed.length ? html`<pre class="removed">${lines(diff.lines.removed, '−')}</pre>` : nothing}`;
  }

  /**
   * The selection's comparison: a checkpoint's at once, from the snapshots it
   * holds; a Git commit's or the branch's once their files are read.
   */
  private _currentDetail(): Detail | undefined {
    const selection = this._selected;
    if (!selection) return undefined;
    const working = this._comparison === 'working';
    if (selection.kind === 'checkpoint') {
      const commit = this.commits.find((c) => c.id === selection.id);
      if (!commit) return undefined;
      const parent = this.commits.find((c) => c.id === commit.parent);
      const from = working ? commit.triples : parent?.triples ?? [];
      const to = working ? this.working ?? commit.triples : commit.triples;
      return { key: '', status: 'ready', diff: this._diff(from, to) };
    }
    const key = this._detailKey(selection);
    if (this._detail?.key !== key) return { key, status: 'loading' };
    // Against the model now: compared again as it changes, from the version read.
    if (working && this._detail.status === 'ready' && this._detailFrom && this.working) {
      return { ...this._detail, diff: this._diff(this._detailFrom, this.working) };
    }
    return this._detail;
  }

  private _startDetail(key: string, selection: Selection): void {
    const source = this.git;
    if (!source) return;
    const run = ++this._detailRun;
    this._detailAbort?.abort();
    const working = this._comparison === 'working';
    const kept = this._comparisons.get(key);
    if (kept) {
      // Shown again: the most recently shown is kept longest.
      this._comparisons.delete(key);
      this._comparisons.set(key, kept);
      this._detailFrom = undefined;
      this._detail = { key, status: 'ready', diff: kept };
      return;
    }
    const abort = (this._detailAbort = new AbortController());
    const options = () => this.diffOptions?.() ?? {};
    const compared = async (): Promise<{ diff: ModelDiff; from?: readonly string[] }> => {
      if (selection.kind === 'git') {
        const commit = this._gitCommit(selection.commit);
        if (!commit) throw new Error('The commit is no longer listed.');
        if (!working) return { diff: await source.changes(commit, options(), abort.signal) };
        const from = await source.snapshotAt(commit.commit);
        return { from, diff: this._diff(from, this.working ?? []) };
      }
      const target = this._git?.target;
      if (!target) throw new Error('The default branch is not known.');
      const { base, head } = await source.branchRange(target);
      if (!working) return { diff: await source.between(base, head, options(), abort.signal) };
      const from = await source.snapshotAt(base);
      return { from, diff: this._diff(from, this.working ?? []) };
    };
    this._detail = { key, status: 'loading' };
    void compared().then(
      ({ diff, from }) => {
        if (run !== this._detailRun) return;
        this._detailFrom = from;
        this._detail = { key, status: 'ready', diff };
        // A commit's changes are its for good; the branch's move with it, and the model now with every edit.
        if (selection.kind === 'git' && !working) {
          this._comparisons.set(key, diff);
          while (this._comparisons.size > COMPARISONS_KEPT) this._comparisons.delete(this._comparisons.keys().next().value as string);
        }
      },
      (err: unknown) => {
        if (run !== this._detailRun) return;
        this._detail = { key, status: 'error', message: `The versions could not be read: ${err instanceof Error ? err.message : String(err)}` };
      },
    );
  }

  private _diff(from: readonly string[], to: readonly string[]): ModelDiff {
    if (this._memo && this._memo.from === from && this._memo.to === to) return this._memo.diff;
    const diff = diffByElement(from, to, this.diffOptions?.() ?? {});
    this._memo = { from, to, diff };
    return diff;
  }

  private _select(selection: Selection): void {
    this._selected = selection;
  }

  private _compare(comparison: HistoryComparison): void {
    this._comparison = comparison;
  }

  private _older(): void {
    const source = this.git;
    const git = this._git;
    if (!source || !git || git.status !== 'ready') return;
    const run = this._gitRead;
    void source.commits(git.pages + 1, true).then(
      (page) => {
        if (run !== this._gitRead || this._git !== git) return;
        this._git = { ...git, commits: [...git.commits, ...page.commits], more: page.more, pages: git.pages + 1 };
      },
      (err: unknown) => {
        if (run !== this._gitRead) return;
        this._git = { ...git, status: 'error', message: err instanceof Error ? err.message : String(err) };
      },
    );
  }

  private _commit(): void {
    if (!this.canCommit) return;
    this._emit<HistoryCommitDetail>('history-commit', { message: this._message.trim() });
    this._message = '';
  }

  private _emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }
}

function firstLine(text: string): string {
  return text.split('\n')[0]?.trim() ?? '';
}

declare global {
  interface HTMLElementTagNameMap {
    'history-panel': HistoryPanel;
  }
}
