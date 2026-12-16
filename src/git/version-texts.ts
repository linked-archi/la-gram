/**
 * The bound file's text at the commits the History tab compares (Task 21), kept so that each is read from
 * its host once: what a commit has never changes.
 *
 * - **In memory**, for the session: the most recently used, up to {@link MEMORY_CHARACTERS} characters.
 * - **In IndexedDB** besides, compressed, where the reading may outlast the session: what was read without
 *   a token (a public repository's), or with a token remembered on this machine. A token kept for the
 *   session leaves nothing behind, and nothing it read either. Past {@link KEPT_BYTES} bytes, the least
 *   recently used are let go; forgetting a host's token forgets what was read from it.
 *
 * A cache: a failure to keep or read a text is a miss, said once, never an error of the history.
 */

/** A file at a commit. */
export interface VersionAt {
  host: string;
  repository: string;
  path: string;
  commit: string;
}

/** Texts of files at commits, kept. */
export interface VersionTexts {
  /**
   * The text kept: `null` where the file was not there; `undefined` where nothing is kept. In memory only,
   * unless `stored`: a reading that may not outlast the session does not so much as open the database.
   */
  get(version: VersionAt, stored: boolean): Promise<string | null | undefined>;
  /** Keep a version's text (`null`: not there), for the session — and beyond it when `outlast`. */
  put(version: VersionAt, text: string | null, outlast: boolean): Promise<void>;
  /** Forget every version read from a host. */
  forget(host: string): Promise<void>;
}

/** Characters kept in memory, the most recently used: some versions of a large model. */
export const MEMORY_CHARACTERS = 64 * 1024 * 1024;

/** Bytes kept in IndexedDB, compressed: a large model's text is about a tenth of its size there. */
export const KEPT_BYTES = 100 * 1024 * 1024;

/** Past the limit, the least recently used are let go until this part of it is left: not one at every text kept after. */
const KEPT_AFTER_LETTING_GO = 0.9;

/** A version's key: its host first, so that a host's are found by it. */
export function versionKey(version: VersionAt): string {
  return [version.host.toLowerCase(), version.repository, version.path, version.commit].join('\u0000');
}

/**
 * A text's Git blob id, as `git hash-object` gives it for the text's UTF-8 bytes: SHA-1 of `blob {bytes}\0`
 * and the bytes. A text decoded with a loss — a byte-order mark dropped, bytes that are not UTF-8 — gets
 * another id than its file's, so it is never taken for that file. `undefined` where the environment cannot
 * hash (no `crypto.subtle`: a page not served over HTTPS).
 */
export async function blobId(text: string): Promise<string | undefined> {
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!subtle) return undefined;
  try {
    const body = new TextEncoder().encode(text);
    const head = new TextEncoder().encode(`blob ${body.length}\u0000`);
    const bytes = new Uint8Array(head.length + body.length);
    bytes.set(head);
    bytes.set(body, head.length);
    const digest = new Uint8Array(await subtle.digest('SHA-1', bytes));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}

/** What IndexedDB keeps of a version: its text (compressed where it can be), or that the file was not there. */
interface TextRecord {
  key: string;
  host: string;
  data: ArrayBuffer | string;
  gzip: boolean;
  absent: boolean;
  bytes: number;
}

/** When a version kept was last used, and its size: what is let go first. */
interface EntryRecord {
  key: string;
  host: string;
  bytes: number;
  used: number;
}

const TEXTS = 'texts';
const ENTRIES = 'entries';

/** The texts in memory, and in IndexedDB where there is one. */
export class KeptVersionTexts implements VersionTexts {
  private readonly memory = new Map<string, string | null>();
  private characters = 0;
  private db?: Promise<IDBDatabase | undefined>;
  private warned = false;
  /**
   * Bytes kept in IndexedDB as far as this page knows: counted when first needed, then added to with each
   * text it keeps. What is kept is counted again only when that passes the limit — many small texts are
   * kept one after another (`commit-changes.ts`), and a count reads every entry.
   */
  private bytes?: number;

  constructor(
    private readonly factory: IDBFactory | undefined,
    private readonly name: string,
    private readonly limits: { memory: number; kept: number } = { memory: MEMORY_CHARACTERS, kept: KEPT_BYTES },
  ) {}

  async get(version: VersionAt, stored: boolean): Promise<string | null | undefined> {
    const key = versionKey(version);
    if (this.memory.has(key)) {
      const text = this.memory.get(key)!;
      this.remember(key, text);
      return text;
    }
    if (!stored) return undefined;
    const db = await this.open();
    if (!db) return undefined;
    try {
      const record = await request<TextRecord | undefined>(db.transaction(TEXTS, 'readonly').objectStore(TEXTS).get(key));
      if (!record) return undefined;
      const text = record.absent ? null : await unpack(record);
      this.remember(key, text);
      // Used now: let go last. Not waited for.
      db.transaction(ENTRIES, 'readwrite').objectStore(ENTRIES).put({ key, host: record.host, bytes: record.bytes, used: Date.now() } satisfies EntryRecord);
      return text;
    } catch (err: unknown) {
      this.warn(err);
      return undefined;
    }
  }

  async put(version: VersionAt, text: string | null, outlast: boolean): Promise<void> {
    const key = versionKey(version);
    this.remember(key, text);
    if (!outlast) return;
    const db = await this.open();
    if (!db) return;
    try {
      const packed = text === null ? { data: '', gzip: false } : await pack(text);
      const bytes = typeof packed.data === 'string' ? packed.data.length * 2 : packed.data.byteLength;
      const host = version.host.toLowerCase();
      const transaction = db.transaction([TEXTS, ENTRIES], 'readwrite');
      transaction.objectStore(TEXTS).put({ key, host, ...packed, absent: text === null, bytes } satisfies TextRecord);
      transaction.objectStore(ENTRIES).put({ key, host, bytes, used: Date.now() } satisfies EntryRecord);
      await completion(transaction);
      if (this.bytes !== undefined) this.bytes += bytes;
      if (this.bytes === undefined || this.bytes > this.limits.kept) await this.letGo(db);
    } catch (err: unknown) {
      this.warn(err);
    }
  }

  async forget(host: string): Promise<void> {
    const lower = host.toLowerCase();
    for (const key of [...this.memory.keys()]) {
      if (key.startsWith(`${lower}\u0000`)) this.drop(key);
    }
    // Not made to forget nothing: a database that was never written is left unmade.
    if (!this.db && !(await this.exists())) return;
    const db = await this.open();
    if (!db) return;
    try {
      const keys = await request<IDBValidKey[]>(db.transaction(ENTRIES, 'readonly').objectStore(ENTRIES).index('host').getAllKeys(lower));
      await this.remove(db, keys);
      // Counted again when next needed.
      this.bytes = undefined;
    } catch (err: unknown) {
      this.warn(err);
    }
  }

  /** Keep in memory, the most recently used last; past the limit, the least recently used go. One text over it is kept alone. */
  private remember(key: string, text: string | null): void {
    this.drop(key);
    this.memory.set(key, text);
    this.characters += text?.length ?? 0;
    for (const old of this.memory.keys()) {
      if (this.characters <= this.limits.memory || old === key) break;
      this.drop(old);
    }
  }

  private drop(key: string): void {
    if (!this.memory.has(key)) return;
    this.characters -= this.memory.get(key)?.length ?? 0;
    this.memory.delete(key);
  }

  /** Count what is kept — by this page and any other; past the limit, the least recently used go. */
  private async letGo(db: IDBDatabase): Promise<void> {
    const entries = await request<EntryRecord[]>(db.transaction(ENTRIES, 'readonly').objectStore(ENTRIES).getAll());
    const total = entries.reduce((sum, e) => sum + e.bytes, 0);
    const gone = new Set(total > this.limits.kept ? lettingGo(entries, this.limits.kept * KEPT_AFTER_LETTING_GO) : []);
    await this.remove(db, [...gone]);
    this.bytes = entries.reduce((sum, e) => (gone.has(e.key) ? sum : sum + e.bytes), 0);
  }

  private async remove(db: IDBDatabase, keys: IDBValidKey[]): Promise<void> {
    if (keys.length === 0) return;
    const transaction = db.transaction([TEXTS, ENTRIES], 'readwrite');
    for (const key of keys) {
      transaction.objectStore(TEXTS).delete(key);
      transaction.objectStore(ENTRIES).delete(key);
    }
    await completion(transaction);
  }

  /** Whether the database is there; where the browser cannot say, as if it were. */
  private async exists(): Promise<boolean> {
    try {
      const listed = await this.factory?.databases?.();
      return listed === undefined || listed.some((d) => d.name === this.name);
    } catch {
      return true;
    }
  }

  private open(): Promise<IDBDatabase | undefined> {
    const factory = this.factory;
    if (!factory) return Promise.resolve(undefined);
    this.db ??= new Promise<IDBDatabase | undefined>((resolve) => {
      try {
        const opening = factory.open(this.name, 1);
        opening.onupgradeneeded = () => {
          opening.result.createObjectStore(TEXTS, { keyPath: 'key' });
          opening.result.createObjectStore(ENTRIES, { keyPath: 'key' }).createIndex('host', 'host');
        };
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => {
          this.warn(opening.error);
          resolve(undefined);
        };
        // Another tab holds an older version open: memory only, this session.
        opening.onblocked = () => resolve(undefined);
      } catch (err: unknown) {
        this.warn(err);
        resolve(undefined);
      }
    });
    return this.db;
  }

  private warn(err: unknown): void {
    if (this.warned) return;
    this.warned = true;
    console.warn('[la-gram] Versions read from Git are kept in memory only this session:', err);
  }
}

/** The keys to let go for the rest to fit in `limit` bytes: the least recently used first. */
export function lettingGo(entries: readonly EntryRecord[], limit: number): string[] {
  let total = entries.reduce((sum, e) => sum + e.bytes, 0);
  const keys: string[] = [];
  for (const entry of [...entries].sort((a, b) => a.used - b.used)) {
    if (total <= limit) break;
    keys.push(entry.key);
    total -= entry.bytes;
  }
  return keys;
}

/** A text as IndexedDB keeps it: gzip where the environment compresses. */
export async function pack(text: string): Promise<{ data: ArrayBuffer | string; gzip: boolean }> {
  if (typeof CompressionStream === 'undefined') return { data: text, gzip: false };
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return { data: await new Response(stream).arrayBuffer(), gzip: true };
}

/** A text kept, as it was. */
export async function unpack(record: { data: ArrayBuffer | string; gzip: boolean }): Promise<string> {
  if (!record.gzip) return record.data as string;
  const stream = new Blob([record.data as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

function request<T>(req: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** IndexedDB where the environment has it; memory only where it has not (the tests, Node) or `persistent` is false. */
export function createVersionTexts(name: string, persistent = true): VersionTexts {
  let factory: IDBFactory | undefined;
  try {
    factory = persistent ? (globalThis as { indexedDB?: IDBFactory }).indexedDB : undefined;
  } catch {
    factory = undefined;
  }
  return new KeptVersionTexts(factory, name);
}
