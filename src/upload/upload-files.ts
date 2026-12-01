/**
 * The files of an upload — several files, or a folder chosen or dropped — read as la-gram keeps them
 * (`.agents/tasks/local-asset-upload/`, LU-DD-1, LU-DD-8; Req 1.15).
 *
 * The kernel indexes them (`UploadedAssetSource.addFiles`): an RDF file by its text, an image by its path. la-gram
 * keeps an image's content as a `data:` URL, to draw it as an icon and to keep it across reloads.
 */
import { UPLOAD_IMAGE_EXTENSIONS, UPLOAD_RDF_EXTENSIONS, uploadFileKind } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';

/** A file of an upload as la-gram keeps it: RDF as text, an image as a `data:` URL, anything else by its path. */
export interface UploadFile {
  /** Its path in the upload, `/`-separated: `acme/onto.ttl` from a folder, a bare name otherwise. */
  path: string;
  text?: string;
  dataUrl?: string;
}

/** A file picked or dropped, before it is read. */
export interface UploadEntry {
  path: string;
  file: Blob;
}

/** What the file chooser offers for *Choose files…*: what an upload reads or keeps. */
export const UPLOAD_ACCEPT = [...UPLOAD_RDF_EXTENSIONS, ...UPLOAD_IMAGE_EXTENSIONS].join(',');

/** A folder holding more files than this is not a metamodel's: it is refused rather than read. */
export const MAX_UPLOAD_FILES = 10_000;

/** Read what an upload reads (LU-2): RDF files as text, images as `data:` URLs; any other file is not read. */
export async function readUploadFiles(entries: readonly UploadEntry[]): Promise<UploadFile[]> {
  return Promise.all(
    entries.map(async ({ path, file }): Promise<UploadFile> => {
      switch (uploadFileKind(path)) {
        case 'rdf':
          return { path, text: await file.text() };
        case 'image':
          return { path, dataUrl: await dataUrlOf(file, path) };
        default:
          return { path };
      }
    }),
  );
}

/** A file's content as a `data:` URL, typed by its extension when the browser gives no type. */
async function dataUrlOf(file: Blob, path: string): Promise<string> {
  const type = file.type || imageType(path);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(binary)}`;
}

function imageType(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'jpg') return 'image/jpeg';
  return `image/${ext}`;
}

/**
 * Let the user choose files, or a folder (`webkitdirectory`: each file with its path under the folder, the folder's
 * name first). `null` when cancelled.
 */
export function pickUploadEntries(folder: boolean): Promise<UploadEntry[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) input.setAttribute('webkitdirectory', '');
    else input.accept = UPLOAD_ACCEPT;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      input.remove();
      resolve(files.length > 0 ? files.map((file) => ({ path: file.webkitRelativePath || file.name, file })) : null);
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    document.body.append(input);
    input.click();
  });
}

/** Whether a drag carries files: what the window's drop and the upload dialog take; the palette's drag does not. */
export function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * The files of a drop, folders read with their subfolders, hidden ones left out (LU-2, LU-DD-8). The entries are
 * taken from the drop at once — the browser empties `dataTransfer` once the handler returns — then read.
 */
export function entriesFromDrop(transfer: DataTransfer): Promise<UploadEntry[]> {
  const roots = Array.from(transfer.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null));
  if (roots.length === 0 || roots.some((root) => root === null)) {
    // No entries to walk (an older engine): the files dropped, without their folders.
    return Promise.resolve(Array.from(transfer.files ?? []).map((file) => ({ path: file.name, file })));
  }
  return walkEntries(roots as FileSystemEntry[]);
}

/** Every file under these entries, by its path from the drop: `acme/onto.ttl`. */
export async function walkEntries(roots: readonly FileSystemEntry[]): Promise<UploadEntry[]> {
  const found: UploadEntry[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.name.startsWith('.')) return;
    if (found.length >= MAX_UPLOAD_FILES) {
      throw new Error(`The folder holds more than ${MAX_UPLOAD_FILES.toLocaleString('en')} files: drop the metamodel's own folder.`);
    }
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      found.push({ path: entry.fullPath.replace(/^\/+/, ''), file });
      return;
    }
    if (!entry.isDirectory) return;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // `readEntries` answers a part at a time, and nothing once it has answered everything.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (part.length === 0) break;
      for (const child of part) await walk(child);
    }
  };
  for (const root of roots) await walk(root);
  return found;
}
