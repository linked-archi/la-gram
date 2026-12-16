/**
 * Where the History tab reads and compares Git versions (Task 21): in a worker in the browser and the
 * desktop app, as validation and ELK's layout run, so that the UI never waits for a large model's versions
 * to be parsed and compared; on the calling thread where there is no worker (Node, the tests).
 *
 * The worker keeps the last versions it parsed, by key: walking down a file's commits, each version is
 * parsed once, though each is compared twice — as one commit's later version and the next one's earlier.
 *
 * A comparison is answered whole, to be shown, or in short — which concepts changed (`commit-changes.ts`) —
 * for a concept's history, which reads many commits and shows few: the whole of each is never copied back.
 *
 * One request runs at a time. One that is no longer wanted — the user chose another commit meanwhile — is
 * not run (`AbortSignal`); one running is let finish, and its answer dropped by whoever asked.
 */
import { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { snapshotOfText } from '@linked.archi/kernel/model-manager/model-merge.js';
import { diffByElement, type DiffOptions, type ModelDiff } from '@linked.archi/kernel/model-manager/model-diff.js';
import { changesOf, type CommitChanges } from './commit-changes.js';

/** A version: the file's text and its name, which says its format. */
export interface VersionInput {
  /** Names the version for the worker to keep it parsed: the same key is the same text. */
  key?: string;
  /** The file's text; `null` where the file was not there. */
  text: string | null;
  /** The file's name. */
  path: string;
}

/** What the History tab asks of versions, wherever it runs. */
export interface HistoryCompare {
  readonly where: 'worker' | 'inline';
  /** The model as a version has it: sorted N-Triples lines. */
  snapshot(version: VersionInput, signal?: AbortSignal): Promise<string[]>;
  /** Two versions compared by element. */
  diff(from: VersionInput, to: VersionInput, options: DiffOptions, signal?: AbortSignal): Promise<ModelDiff>;
  /** Two versions compared by element, in short: the concepts that changed between them. */
  changed(from: VersionInput, to: VersionInput, signal?: AbortSignal): Promise<CommitChanges>;
  dispose(): void;
}

/** What the worker is asked. */
export type HistoryRequest =
  | { type: 'snapshot'; id: number; version: VersionInput }
  | { type: 'diff'; id: number; from: VersionInput; to: VersionInput; options: DiffOptions }
  | { type: 'changed'; id: number; from: VersionInput; to: VersionInput };

/** What the worker answers. */
export type HistoryAnswer =
  | { type: 'snapshot'; id: number; snapshot: string[] }
  | { type: 'diff'; id: number; diff: ModelDiff }
  | { type: 'changed'; id: number; changes: CommitChanges }
  | { type: 'error'; id: number; message: string };

/** Versions kept parsed: a commit's two, and the next one's earlier. */
const PARSED_KEPT = 4;

/** Parsing and comparing, with the last versions parsed kept: the worker's, and the calling thread's. */
export class HistoryEngine {
  private readonly parsed = new Map<string, string[]>();

  snapshot(version: VersionInput): string[] {
    const key = version.key;
    const kept = key === undefined ? undefined : this.parsed.get(key);
    if (kept) {
      this.parsed.delete(key!);
      this.parsed.set(key!, kept);
      return kept;
    }
    const snapshot = version.text === null ? [] : snapshotOfText(version.text, version.path);
    if (key !== undefined) {
      this.parsed.set(key, snapshot);
      while (this.parsed.size > PARSED_KEPT) this.parsed.delete(this.parsed.keys().next().value as string);
    }
    return snapshot;
  }

  diff(from: VersionInput, to: VersionInput, options: DiffOptions): ModelDiff {
    return diffByElement(this.snapshot(from), this.snapshot(to), withRules(options));
  }

  /** Which concepts changed: neither the single-valued rules nor a language decide that, so none are asked for. */
  changed(from: VersionInput, to: VersionInput): CommitChanges {
    return changesOf(diffByElement(this.snapshot(from), this.snapshot(to)));
  }

  answer(request: HistoryRequest): HistoryAnswer {
    try {
      if (request.type === 'snapshot') return { type: 'snapshot', id: request.id, snapshot: this.snapshot(request.version) };
      if (request.type === 'changed') return { type: 'changed', id: request.id, changes: this.changed(request.from, request.to) };
      return { type: 'diff', id: request.id, diff: this.diff(request.from, request.to, request.options) };
    } catch (err: unknown) {
      return { type: 'error', id: request.id, message: err instanceof Error ? err.message : String(err) };
    }
  }
}

/**
 * The options as the worker gets them: a message copies the single-valued rules' data and drops their
 * class, which is given back here. The calling thread's are given as they are.
 */
export function withRules(options: DiffOptions): DiffOptions {
  const rules = options.singleValued as object | undefined;
  if (!rules || rules instanceof SingleValued) return options;
  return { ...options, singleValued: Object.setPrototypeOf(rules, SingleValued.prototype) as SingleValued };
}

/** Parsing and comparing on the calling thread. */
export class InlineHistoryCompare implements HistoryCompare {
  readonly where = 'inline' as const;
  private readonly engine = new HistoryEngine();

  async snapshot(version: VersionInput, signal?: AbortSignal): Promise<string[]> {
    signal?.throwIfAborted();
    return this.engine.snapshot(version);
  }

  async diff(from: VersionInput, to: VersionInput, options: DiffOptions, signal?: AbortSignal): Promise<ModelDiff> {
    signal?.throwIfAborted();
    return this.engine.diff(from, to, options);
  }

  async changed(from: VersionInput, to: VersionInput, signal?: AbortSignal): Promise<CommitChanges> {
    signal?.throwIfAborted();
    return this.engine.changed(from, to);
  }

  dispose(): void {}
}

/** What the service needs of a worker: posting, and hearing back. */
export interface HistoryWorkerLike {
  postMessage(message: HistoryRequest): void;
  onmessage: ((event: { data: HistoryAnswer }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  terminate(): void;
}

type Waiting = {
  request: HistoryRequest;
  signal?: AbortSignal;
  resolve(answer: HistoryAnswer): void;
  reject(err: unknown): void;
};

/** Parsing and comparing in a worker, one request at a time; where the worker fails, on the calling thread. */
export class WorkerHistoryCompare implements HistoryCompare {
  readonly where = 'worker' as const;
  private nextId = 0;
  private running?: Waiting;
  private readonly queue: Waiting[] = [];
  /** Where the worker failed: the rest runs here. */
  private fallback?: InlineHistoryCompare;

  constructor(private readonly worker: HistoryWorkerLike) {
    worker.onmessage = (event) => this.answered(event.data);
    worker.onerror = (event) => {
      console.warn('[la-gram] The history worker failed; comparing on the UI thread', event.message ?? event);
      this.fallback = new InlineHistoryCompare();
      const lost = [...(this.running ? [this.running] : []), ...this.queue.splice(0)];
      this.running = undefined;
      for (const waiting of lost) this.runInline(waiting);
    };
  }

  async snapshot(version: VersionInput, signal?: AbortSignal): Promise<string[]> {
    const answer = await this.ask({ type: 'snapshot', id: ++this.nextId, version }, signal);
    if (answer.type !== 'snapshot') throw new Error(answer.type === 'error' ? answer.message : 'The history worker answered something else.');
    return answer.snapshot;
  }

  async diff(from: VersionInput, to: VersionInput, options: DiffOptions, signal?: AbortSignal): Promise<ModelDiff> {
    const answer = await this.ask({ type: 'diff', id: ++this.nextId, from, to, options }, signal);
    if (answer.type !== 'diff') throw new Error(answer.type === 'error' ? answer.message : 'The history worker answered something else.');
    return answer.diff;
  }

  async changed(from: VersionInput, to: VersionInput, signal?: AbortSignal): Promise<CommitChanges> {
    const answer = await this.ask({ type: 'changed', id: ++this.nextId, from, to }, signal);
    if (answer.type !== 'changed') throw new Error(answer.type === 'error' ? answer.message : 'The history worker answered something else.');
    return answer.changes;
  }

  dispose(): void {
    this.worker.terminate();
    for (const waiting of [...(this.running ? [this.running] : []), ...this.queue.splice(0)]) waiting.reject(aborted());
    this.running = undefined;
  }

  private ask(request: HistoryRequest, signal?: AbortSignal): Promise<HistoryAnswer> {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const waiting: Waiting = { request, ...(signal ? { signal } : {}), resolve, reject };
      if (this.fallback) {
        this.runInline(waiting);
        return;
      }
      this.queue.push(waiting);
      this.next();
    });
  }

  private next(): void {
    if (this.running) return;
    for (let waiting = this.queue.shift(); waiting; waiting = this.queue.shift()) {
      // Not wanted any more: not run.
      if (waiting.signal?.aborted) {
        waiting.reject(aborted());
        continue;
      }
      this.running = waiting;
      this.worker.postMessage(waiting.request);
      return;
    }
  }

  private answered(answer: HistoryAnswer): void {
    const running = this.running;
    if (!running || running.request.id !== answer.id) return;
    this.running = undefined;
    running.resolve(answer);
    this.next();
  }

  private runInline(waiting: Waiting): void {
    const fallback = this.fallback!;
    const { request } = waiting;
    const asked =
      request.type === 'snapshot'
        ? fallback.snapshot(request.version, waiting.signal).then((snapshot): HistoryAnswer => ({ type: 'snapshot', id: request.id, snapshot }))
        : request.type === 'changed'
          ? fallback.changed(request.from, request.to, waiting.signal).then((changes): HistoryAnswer => ({ type: 'changed', id: request.id, changes }))
          : fallback.diff(request.from, request.to, request.options, waiting.signal).then((diff): HistoryAnswer => ({ type: 'diff', id: request.id, diff }));
    asked.then(waiting.resolve, waiting.reject);
  }
}

function aborted(): Error {
  const err = new Error('No longer wanted.');
  err.name = 'AbortError';
  return err;
}

/**
 * The service for this environment: a worker where there are workers (and `inline` is not asked for), the
 * calling thread otherwise.
 */
export function createHistoryCompare(options: { inline?: boolean; createWorker?: () => HistoryWorkerLike } = {}): HistoryCompare {
  if (!options.inline && (options.createWorker || (typeof Worker !== 'undefined' && typeof window !== 'undefined'))) {
    try {
      const worker = options.createWorker?.() ?? new Worker(new URL('./history.worker.ts', import.meta.url), { type: 'module' });
      return new WorkerHistoryCompare(worker as unknown as HistoryWorkerLike);
    } catch (err: unknown) {
      console.warn('[la-gram] No history worker; comparing on the UI thread', err);
    }
  }
  return new InlineHistoryCompare();
}
