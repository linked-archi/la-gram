/**
 * Pictures put straight onto a diagram (Req 3.49, decision 132): picture files dropped on the canvas, pasted onto
 * it, or chosen with the Shapes row's *Picture…*. Each is a rectangle with no fill and no outline that its picture
 * fills (`arch-vis:image`, `imagePosition` Fill): the figure any shape given a picture is, so it needs no term of
 * its own. It is as large as the picture, no more than {@link PICTURE_SIDE} on its longer side. The model keeps the
 * picture in itself, as a `data:` URI, so a file over {@link KEPT_PICTURE_LIMIT} is first made smaller in the
 * browser until it fits.
 */

import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { imageUri, type Appearance } from '@linked.archi/kernel/model-manager/appearance.js';

/** Room the renderer leaves between a node's outline and a picture drawn in it. */
export const IMAGE_INSET = 3;

/** The largest picture file kept in the model as a `data:` URI; "Choose file…" links a larger one by its address. */
export const KEPT_PICTURE_LIMIT = 200 * 1024;

/** The longest side a picture is placed at: large enough to read, small enough not to cover the diagram. */
export const PICTURE_SIDE = 320;

/** The size a picture whose own size is not known is placed at. */
export const PICTURE_DEFAULT_SIZE: Readonly<Size> = { width: 160, height: 120 };

/** Room between pictures placed together, side by side. */
export const PICTURE_GAP = 20;

/** The shape a picture is: a rectangle, the figure the selection outlines. */
export const PICTURE_SHAPE = `${NAMESPACES['arch-vis']}Rectangle`;

/** A picture's look: no fill and no outline, the picture filling its box. */
export const PICTURE_LOOK: Readonly<Appearance> = { fillColor: '#ffffff00', lineColor: '#ffffff00', imagePosition: 'Fill' };

/** The longest side the browser starts making a picture smaller at: sharp still when the diagram is zoomed in. */
const SHRINK_START = 1600;

/** The longest side a picture is never made smaller than: below it, it is refused. */
const SHRINK_SMALLEST = 64;

/** How much smaller each try makes it. */
const SHRINK_STEP = 0.75;

/** A JPEG's quality when a picture is made smaller. */
const JPEG_QUALITY = 0.85;

export interface Size {
  width: number;
  height: number;
}

/** A picture to place: its file's name, the `data:` URI kept in the model, and its own size where it is known. */
export interface Picture {
  name: string;
  uri: string;
  size?: Size;
}

/** What reading a file gave: a picture, made smaller to keep (`shrunk`), or why it was refused. */
export interface PictureRead {
  picture?: Picture;
  shrunk?: boolean;
  refused?: string;
}

/** A picture the browser has decoded: its own size, and what draws it. */
export interface DecodedPicture {
  size: Size;
  source: CanvasImageSource;
  /** Its media type (`image/jpeg`). */
  type: string;
}

/** How a picture is decoded and made smaller: the browser's, or a test's. */
export interface PictureDecoder {
  /**
   * The picture at `uri` decoded; `null` where the browser cannot show it; `undefined` where nothing decodes
   * pictures (jsdom), and its size is not known.
   */
  decode(uri: string): Promise<DecodedPicture | null | undefined>;
  /** It made smaller until its file is no more than `limit` bytes, as a `data:` URI; `undefined` where it cannot be. */
  shrink(picture: DecodedPicture, limit: number): Promise<{ uri: string; size: Size } | undefined>;
}

/** Whether a file is a picture: what the canvas places, and every other file dropped is uploaded (Req 1.15). */
export function isPictureFile(file: { type: string }): boolean {
  return file.type.startsWith('image/');
}

/**
 * Whether a drag carries files that are all pictures — what a diagram takes as it is dragged over it. Read from the
 * items' types, which a drag tells before the drop; a folder's item has none, and is uploaded.
 */
export function carriesPicturesOnly(transfer: DataTransfer | null | undefined): boolean {
  const files = Array.from(transfer?.items ?? []).filter((item) => item.kind === 'file');
  return files.length > 0 && files.every(isPictureFile);
}

/** The pictures among a drop's or a paste's files. */
export function pictureFilesOf(transfer: DataTransfer | null | undefined): File[] {
  return Array.from(transfer?.files ?? []).filter(isPictureFile);
}

/**
 * The box a picture is placed in: its own size, made smaller to no more than `side` on its longer side, its
 * proportions kept — with the room the renderer leaves round a picture, so the picture is drawn at exactly that
 * size. {@link PICTURE_DEFAULT_SIZE} where its size is not known.
 */
export function pictureBox(size: Size | undefined, side = PICTURE_SIDE): Size {
  if (!size || !(size.width > 0) || !(size.height > 0)) return { ...PICTURE_DEFAULT_SIZE };
  const room = 2 * IMAGE_INSET;
  const scale = Math.min(1, (side - room) / Math.max(size.width, size.height));
  return { width: Math.max(1, Math.round(size.width * scale)) + room, height: Math.max(1, Math.round(size.height * scale)) + room };
}

/** Boxes of these sizes side by side, `gap` apart, the row centred on `centre`. */
export function pictureRow(sizes: readonly Size[], centre: { x: number; y: number }, gap = PICTURE_GAP): Array<Size & { x: number; y: number }> {
  const total = sizes.reduce((sum, size) => sum + size.width, 0) + gap * Math.max(0, sizes.length - 1);
  let x = centre.x - total / 2;
  return sizes.map((size) => {
    const box = { x: Math.round(x), y: Math.round(centre.y - size.height / 2), width: size.width, height: size.height };
    x += size.width + gap;
    return box;
  });
}

/**
 * A file read as a picture to keep in the model: a `data:` URI and its size; over {@link KEPT_PICTURE_LIMIT}, made
 * smaller first. Refused, with why, where it is not a picture, the browser cannot show it, or it cannot be made
 * small enough.
 */
export async function readPicture(file: File, decoder: PictureDecoder = BROWSER_DECODER): Promise<PictureRead> {
  if (!isPictureFile(file)) return { refused: `${file.name} is not a picture` };
  let uri: string | undefined;
  try {
    uri = imageUri(await dataUrlOf(file));
  } catch {
    uri = undefined;
  }
  if (!uri) return { refused: `${file.name} could not be read` };
  const decoded = await decoder.decode(uri);
  if (decoded === null) return { refused: `${file.name} could not be read as a picture` };
  if (file.size <= KEPT_PICTURE_LIMIT) return { picture: { name: file.name, uri, ...(decoded ? { size: decoded.size } : {}) } };
  const smaller = decoded ? await decoder.shrink(decoded, KEPT_PICTURE_LIMIT) : undefined;
  if (!smaller) return { refused: `${file.name} is over ${KEPT_PICTURE_LIMIT / 1024} KB and could not be made small enough to keep in the model` };
  return { picture: { name: file.name, uri: smaller.uri, size: smaller.size }, shrunk: true };
}

/** What to tell of pictures read: those made smaller, and those refused, with why; nothing where all went as they were. */
export function picturesNotice(reads: readonly PictureRead[]): { message: string; level: 'info' | 'warning' } | undefined {
  const shrunk = reads.flatMap((read) => (read.shrunk && read.picture ? [read.picture.name] : []));
  const refused = reads.flatMap((read) => (read.refused ? [read.refused] : []));
  const limit = `${KEPT_PICTURE_LIMIT / 1024} KB`;
  const said: string[] = [];
  if (shrunk.length === 1) said.push(`${shrunk[0]} was over ${limit}, so it was made smaller to keep it in the model.`);
  else if (shrunk.length > 1) said.push(`${shrunk.length} pictures were over ${limit}, so they were made smaller to keep them in the model.`);
  if (refused.length > 0) said.push(`${refused.length === 1 ? 'Not put on the diagram' : `${refused.length} files not put on the diagram`}: ${refused.join('; ')}.`);
  return said.length > 0 ? { message: said.join(' '), level: refused.length > 0 ? 'warning' : 'info' } : undefined;
}

/** A file or a blob as a `data:` URI. */
function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('not read')));
    reader.onerror = () => reject(reader.error ?? new Error('not read'));
    reader.readAsDataURL(blob);
  });
}

/** A drawing as a file of `type`; `null` where the browser makes none. */
function blobOf(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * The browser's: a picture decoded by an `<img>`, which turns a photograph as its camera says it was held. Where
 * nothing decodes pictures — jsdom, which never loads an image and has no `createImageBitmap` — its size is not known.
 */
const BROWSER_DECODER: PictureDecoder = {
  decode(uri) {
    if (typeof Image === 'undefined' || typeof globalThis.createImageBitmap !== 'function') return Promise.resolve(undefined);
    const type = /^data:([^;,]+)/i.exec(uri)?.[1]?.toLowerCase() ?? '';
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        const size = { width: image.naturalWidth, height: image.naturalHeight };
        // An SVG with no size of its own shows, at a size the box chooses.
        resolve(size.width > 0 && size.height > 0 ? { size, source: image, type } : undefined);
      };
      image.onerror = () => resolve(null);
      image.src = uri;
    });
  },
  shrink: shrinkInBrowser,
};

/**
 * A picture made smaller in the browser until its file fits `limit`: drawn at no more than {@link SHRINK_START} on
 * its longer side, then smaller a step at a time. Each size is tried as a PNG, which keeps what is transparent,
 * then as a JPEG on white, which keeps a photograph small; a JPEG as a JPEG only. Refused below
 * {@link SHRINK_SMALLEST}.
 */
async function shrinkInBrowser(picture: DecodedPicture, limit: number): Promise<{ uri: string; size: Size } | undefined> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const photograph = picture.type === 'image/jpeg';
  let scale = Math.min(1, SHRINK_START / Math.max(picture.size.width, picture.size.height));
  for (;;) {
    const size = { width: Math.round(picture.size.width * scale), height: Math.round(picture.size.height * scale) };
    if (Math.max(size.width, size.height) < SHRINK_SMALLEST || Math.min(size.width, size.height) < 1) return undefined;
    canvas.width = size.width;
    canvas.height = size.height;
    context.clearRect(0, 0, size.width, size.height);
    context.drawImage(picture.source, 0, 0, size.width, size.height);
    if (!photograph) {
      const png = await blobOf(canvas, 'image/png');
      if (png && png.size <= limit) return { uri: await dataUrlOf(png), size };
    }
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.globalCompositeOperation = 'source-over';
    const jpeg = await blobOf(canvas, 'image/jpeg', JPEG_QUALITY);
    if (jpeg && jpeg.size <= limit) return { uri: await dataUrlOf(jpeg), size };
    scale *= SHRINK_STEP;
  }
}
