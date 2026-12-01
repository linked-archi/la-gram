/**
 * Where uploaded files are kept between sessions (`.agents/tasks/local-asset-upload/`, LU-DD-7; Req 1.18): one record
 * per upload, in IndexedDB — named by channel, as the checkpoints' database is (`scopedName`) — or in memory where the
 * browser has none or refuses it.
 */
import type { UploadFile } from './upload-files.js';

/** One upload as kept: its files, in the order they came. */
export interface StoredUpload {
  /** Orders the uploads in time: the time it was made, with a random tail. */
  id: string;
  /** When it was made, ISO 8601. */
  timestamp: string;
  files: UploadFile[];
}

/** Where uploads are kept. */
export interface UploadStore {
  /** Every upload kept, oldest first. */
  list(): Promise<StoredUpload[]>;
  put(upload: StoredUpload): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

/** A new upload's record. */
export function newStoredUpload(files: UploadFile[], now = new Date()): StoredUpload {
  const id = `${now.toISOString()}-${Math.random().toString(36).slice(2, 8)}`;
  return { id, timestamp: now.toISOString(), files };
}

const byId = (a: StoredUpload, b: StoredUpload) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Uploads held in memory only: tests, and a browser without IndexedDB. */
export class MemoryUploadStore implements UploadStore {
  private readonly uploads = new Map<string, StoredUpload>();

  async list(): Promise<StoredUpload[]> {
    return [...this.uploads.values()].sort(byId);
  }

  async put(upload: StoredUpload): Promise<void> {
    this.uploads.set(upload.id, upload);
  }

  async remove(id: string): Promise<void> {
    this.uploads.delete(id);
  }

  async clear(): Promise<void> {
    this.uploads.clear();
  }
}

const DB_STORE = 'uploads';

/** Uploads in IndexedDB, one record per upload. */
export class IndexedDbUploadStore implements UploadStore {
  private db?: Promise<IDBDatabase>;

  constructor(private readonly factory: IDBFactory, private readonly name: string) {}

  async list(): Promise<StoredUpload[]> {
    const db = await this.open();
    const request = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).getAll();
    return ((await done(request)) as StoredUpload[]).sort(byId);
  }

  put(upload: StoredUpload): Promise<void> {
    return this.write((store) => store.put(upload));
  }

  remove(id: string): Promise<void> {
    return this.write((store) => store.delete(id));
  }

  clear(): Promise<void> {
    return this.write((store) => store.clear());
  }

  private async write(change: (store: IDBObjectStore) => void): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(DB_STORE, 'readwrite');
    change(transaction.objectStore(DB_STORE));
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = this.factory.open(this.name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  }
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** IndexedDB when the environment has it, else memory. */
export function createUploadStore(name: string): UploadStore {
  let factory: IDBFactory | undefined;
  try {
    factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  } catch {
    factory = undefined;
  }
  return factory ? new IndexedDbUploadStore(factory, name) : new MemoryUploadStore();
}
