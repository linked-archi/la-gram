/**
 * The uploaded files of this session and those kept from earlier ones (`.agents/tasks/local-asset-upload/`; Req
 * 1.15–1.18): the kernel's index of them (`UploadedAssetSource`, which the metamodel loader asks first), their images
 * as `data:` URLs for the icons (LU-DD-5), and the browser's copy (LU-DD-7).
 */
import type { UploadedAssetSource, UploadedMetamodelInfo, UploadReport } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import type { UploadFile } from './upload-files.js';
import { MemoryUploadStore, newStoredUpload, type UploadStore } from './upload-store.js';

export class Uploads {
  /** Each image's `data:` URL by its path: the newest upload's where two have one path. */
  private readonly images = new Map<string, string>();
  /** The kept record of each upload the kernel holds, and the documents it brought. */
  private readonly storedIdByBatch = new Map<number, string>();
  private readonly documentsByBatch = new Map<number, Set<string>>();
  /** What an icon IRI was found to be, until the uploads change: it is asked at every draw. */
  private readonly icons = new Map<string, string | null>();

  constructor(
    readonly source: UploadedAssetSource,
    private readonly store: UploadStore = new MemoryUploadStore(),
  ) {}

  /** Take the uploads kept from earlier sessions, oldest first; how many there were. */
  async restore(): Promise<number> {
    const kept = await this.store.list();
    for (const upload of kept) this.storedIdByBatch.set(this.register(upload.files).batch, upload.id);
    return kept.length;
  }

  /**
   * Take an upload and keep it: the files the kernel read or kept, not those it left out. An earlier upload whose
   * documents this one all stands for is no longer kept — the same folder uploaded again after an edit.
   */
  async add(files: readonly UploadFile[]): Promise<UploadReport> {
    const report = this.register(files);
    const used = new Set([...report.images, ...report.documents.map((d) => d.path)]);
    const kept = files.filter((f) => used.has(f.path));
    if (kept.length === 0) return report;
    const record = newStoredUpload(kept);
    this.storedIdByBatch.set(report.batch, record.id);
    try {
      await this.store.put(record);
      const brought = this.documentsByBatch.get(report.batch) ?? new Set<string>();
      for (const [batch, id] of [...this.storedIdByBatch]) {
        const earlier = this.documentsByBatch.get(batch);
        if (batch === report.batch || !earlier || earlier.size === 0) continue;
        if ([...earlier].every((iri) => brought.has(iri))) {
          await this.store.remove(id);
          this.storedIdByBatch.delete(batch);
        }
      }
    } catch (err: unknown) {
      // The browser refused to keep it: it is used now, and gone after a reload.
      console.warn('[uploads] The upload could not be kept in the browser', err);
    }
    return report;
  }

  /** Forget every upload, this session's and those kept. What is loaded stays loaded. */
  async forget(): Promise<void> {
    this.source.clear();
    this.images.clear();
    this.icons.clear();
    this.storedIdByBatch.clear();
    this.documentsByBatch.clear();
    await this.store.clear();
  }

  /** The uploaded image an icon IRI stands for, as a `data:` URL; `null` when none (LU-12). */
  iconFor(iri: string): string | null {
    if (this.images.size === 0) return null;
    let href = this.icons.get(iri);
    if (href === undefined) {
      const path = this.source.resourcePathFor(iri);
      href = (path && this.images.get(path)) || null;
      this.icons.set(iri, href);
    }
    return href;
  }

  /** The metamodels the uploads declare, newest upload's first. */
  metamodels(): UploadedMetamodelInfo[] {
    return this.source.metamodels();
  }

  /** The uploaded RDF files, oldest upload first. */
  files(): Array<{ path: string; documentIri: string | null; batch: number }> {
    return this.source.files();
  }

  /** Whether anything is uploaded. */
  get isEmpty(): boolean {
    return this.source.files().length === 0 && this.images.size === 0;
  }

  private register(files: readonly UploadFile[]): UploadReport {
    const report = this.source.addFiles(files.map((f) => (f.text !== undefined ? { path: f.path, text: f.text } : { path: f.path })));
    for (const f of files) if (f.dataUrl && report.images.includes(f.path)) this.images.set(f.path, f.dataUrl);
    this.documentsByBatch.set(
      report.batch,
      new Set(report.documents.map((d) => d.documentIri).filter((iri): iri is string => iri !== null)),
    );
    this.icons.clear();
    return report;
  }
}
