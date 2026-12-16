/**
 * What each commit changed in the bound file, in short, kept (Req 18.33): the concepts it changed, each
 * with how — added, changed or removed — and the record of its edit. A concept's history is the commits
 * whose record names it (`concept-history.ts`), and what a commit changed never changes: worked out once
 * from the commit's two versions (`git-history.ts`), then read from here, with no request to the host.
 *
 * Short on purpose: which concepts, not what changed in each. The comparison a commit is shown with is
 * worked out from its versions when it is chosen; a record is some hundred bytes a concept, whatever the
 * model's size. Only what has an IRI is recorded: a history is asked for by IRI, which a blank node has
 * not.
 *
 * Kept as the versions are (`version-texts.ts`), in a database of its own so that a model's large versions
 * never push the records out: in memory for the session, and beyond it only where what read the versions
 * is — without a token, or with one remembered on this machine. Forgetting a host's token forgets them.
 */
import type { ChangeStatus, ConceptKind, EditRecord, ModelDiff } from '@linked.archi/kernel/model-manager/model-diff.js';
import { KeptVersionTexts, type VersionAt, type VersionTexts } from './version-texts.js';

/** A concept a commit changed. */
export interface ConceptChanged {
  /** The concept's IRI. */
  subject: string;
  kind: ConceptKind;
  status: ChangeStatus;
  /** Who made the change, when and with what, where the commit's version records an edit of it. */
  edit?: EditRecord;
}

/** What a commit changed in the file, against its first parent: its concepts, in the order the comparison lists them. */
export interface CommitChanges {
  concepts: ConceptChanged[];
}

/**
 * The form a record is kept in. What `diffByElement` puts under a concept decides a record: when that
 * changes, this number does, and what was kept before is worked out again. 2 since kernel 0.1.12, whose
 * snapshot of a file names its blank nodes by the file (the kernel's KD-46): a record made before names
 * every concept that refers to a blank node, whatever the commit did to it.
 */
export const CHANGES_FORMAT = 2;

/** Characters of records kept in memory: thousands of commits' records. */
export const CHANGES_MEMORY_CHARACTERS = 16 * 1024 * 1024;

/** Bytes of records kept in IndexedDB, compressed. */
export const CHANGES_KEPT_BYTES = 32 * 1024 * 1024;

/**
 * A comparison by element, in short: its concepts that have an IRI. Whatever rules and language it was made
 * with: neither decides which concepts changed.
 */
export function changesOf(diff: ModelDiff): CommitChanges {
  return {
    concepts: diff.changes
      .filter((change) => !change.subject.startsWith('_:'))
      .map((change) => ({
        subject: change.subject,
        kind: change.kind,
        status: change.status,
        ...(change.edit ? { edit: change.edit } : {}),
      })),
  };
}

/** Commits' records, kept. */
export interface KeptChanges {
  /** The record kept; `undefined` where none is, or one in another form. In memory only, unless `stored`. */
  get(version: VersionAt, stored: boolean): Promise<CommitChanges | undefined>;
  /** Keep a commit's record, for the session — and beyond it when `outlast`. */
  put(version: VersionAt, changes: CommitChanges, outlast: boolean): Promise<void>;
  /** Forget every record of what was read from a host. */
  forget(host: string): Promise<void>;
}

/** The records as JSON, kept where versions' texts are kept: by host, repository, file and commit. */
export class CommitChangesKept implements KeptChanges {
  constructor(private readonly texts: VersionTexts) {}

  async get(version: VersionAt, stored: boolean): Promise<CommitChanges | undefined> {
    const text = await this.texts.get(version, stored);
    if (typeof text !== 'string') return undefined;
    try {
      const record = JSON.parse(text) as { format?: unknown; concepts?: unknown };
      return record.format === CHANGES_FORMAT && Array.isArray(record.concepts) ? { concepts: record.concepts as ConceptChanged[] } : undefined;
    } catch {
      return undefined;
    }
  }

  put(version: VersionAt, changes: CommitChanges, outlast: boolean): Promise<void> {
    return this.texts.put(version, JSON.stringify({ format: CHANGES_FORMAT, concepts: changes.concepts }), outlast);
  }

  forget(host: string): Promise<void> {
    return this.texts.forget(host);
  }
}

/** IndexedDB where the environment has it; memory only where it has not (the tests, Node) or `persistent` is false. */
export function createCommitChanges(name: string, persistent = true): KeptChanges {
  let factory: IDBFactory | undefined;
  try {
    factory = persistent ? (globalThis as { indexedDB?: IDBFactory }).indexedDB : undefined;
  } catch {
    factory = undefined;
  }
  return new CommitChangesKept(new KeptVersionTexts(factory, name, { memory: CHANGES_MEMORY_CHARACTERS, kept: CHANGES_KEPT_BYTES }));
}
