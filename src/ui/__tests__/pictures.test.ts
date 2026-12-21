// @vitest-environment jsdom

/**
 * Pictures put on a diagram (`pictures.ts`, Req 3.49): the box one is placed in, a row of them, which drags are
 * pictures, a file read as a picture — made smaller where it is over what the model keeps — and what is told.
 */

import { describe, it, expect, vi } from 'vitest';
import {
  IMAGE_INSET,
  KEPT_PICTURE_LIMIT,
  PICTURE_DEFAULT_SIZE,
  PICTURE_SIDE,
  carriesPicturesOnly,
  pictureBox,
  pictureFilesOf,
  pictureRow,
  picturesNotice,
  readPicture,
  type DecodedPicture,
  type PictureDecoder,
} from '../pictures.js';

const room = 2 * IMAGE_INSET;
const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });

/** A decoder that knows the picture's size, and makes it smaller as told. */
function decoder(size: { width: number; height: number } | null | undefined, shrunk?: { uri: string; size: { width: number; height: number } }) {
  return {
    decode: vi.fn(async (uri: string) => (size ? { size, source: {} as CanvasImageSource, type: /^data:([^;,]+)/.exec(uri)![1]! } : size)),
    shrink: vi.fn(async (_picture: DecodedPicture, _limit: number) => shrunk),
  } satisfies PictureDecoder;
}

describe('the box a picture is placed in', () => {
  it('is its own size with the room round a picture; no more than 320 on its longer side, its proportions kept', () => {
    expect(pictureBox({ width: 100, height: 50 })).toEqual({ width: 100 + room, height: 50 + room });
    expect(pictureBox({ width: 1600, height: 800 })).toEqual({ width: PICTURE_SIDE, height: 157 + room });
    expect(pictureBox({ width: 600, height: 3000 })).toEqual({ width: 63 + room, height: PICTURE_SIDE });
    // The picture inside, drawn stretched to fill it, at its own proportions.
    const box = pictureBox({ width: 1600, height: 800 });
    expect((box.width - room) / (box.height - room)).toBe(2);
  });

  it('is the default size where its size is not known', () => {
    expect(pictureBox(undefined)).toEqual(PICTURE_DEFAULT_SIZE);
    expect(pictureBox({ width: 0, height: 0 })).toEqual(PICTURE_DEFAULT_SIZE);
  });

  it('lays several side by side, 20 apart, the row centred on the point', () => {
    expect(pictureRow([{ width: 100, height: 40 }, { width: 60, height: 80 }], { x: 0, y: 0 })).toEqual([
      { x: -90, y: -20, width: 100, height: 40 },
      { x: 30, y: -40, width: 60, height: 80 },
    ]);
  });
});

describe('which drags are pictures', () => {
  const drag = (items: Array<{ kind: string; type: string }>, files: File[] = []) => ({ items, files }) as unknown as DataTransfer;

  it('a drag whose files are all pictures, whatever text it carries beside', () => {
    expect(carriesPicturesOnly(drag([{ kind: 'file', type: 'image/png' }, { kind: 'file', type: 'image/svg+xml' }]))).toBe(true);
    expect(carriesPicturesOnly(drag([{ kind: 'file', type: 'image/png' }, { kind: 'string', type: 'text/uri-list' }]))).toBe(true);
  });

  it('not one with another file, a folder, or no file', () => {
    expect(carriesPicturesOnly(drag([{ kind: 'file', type: 'image/png' }, { kind: 'file', type: 'text/turtle' }]))).toBe(false);
    expect(carriesPicturesOnly(drag([{ kind: 'file', type: '' }]))).toBe(false);
    expect(carriesPicturesOnly(drag([{ kind: 'string', type: 'text/plain' }]))).toBe(false);
    expect(carriesPicturesOnly(null)).toBe(false);
  });

  it('the pictures among its files', () => {
    const png = file('a.png', 'image/png');
    expect(pictureFilesOf(drag([], [png, file('b.txt', 'text/plain')]))).toEqual([png]);
  });
});

describe('a file read as a picture', () => {
  it('is kept as it is, with its size, up to the limit', async () => {
    const decoding = decoder({ width: 40, height: 30 });
    const read = await readPicture(file('a.png', 'image/png', KEPT_PICTURE_LIMIT), decoding);
    expect(read.shrunk).toBeUndefined();
    expect(read.picture).toMatchObject({ name: 'a.png', size: { width: 40, height: 30 } });
    expect(read.picture!.uri).toMatch(/^data:image\/png;base64,/);
    expect(decoding.shrink).not.toHaveBeenCalled();
  });

  it('over the limit, is made smaller to fit it, and says so', async () => {
    const smaller = { uri: 'data:image/jpeg;base64,AAAA', size: { width: 1200, height: 800 } };
    const decoding = decoder({ width: 4000, height: 3000 }, smaller);
    const read = await readPicture(file('photo.jpg', 'image/jpeg', KEPT_PICTURE_LIMIT + 1), decoding);
    expect(read).toEqual({ picture: { name: 'photo.jpg', ...smaller }, shrunk: true });
    expect(decoding.shrink).toHaveBeenCalledWith(expect.objectContaining({ size: { width: 4000, height: 3000 }, type: 'image/jpeg' }), KEPT_PICTURE_LIMIT);
  });

  it('is refused where it cannot be made small enough, the browser cannot show it, or it is not a picture', async () => {
    expect(await readPicture(file('huge.png', 'image/png', KEPT_PICTURE_LIMIT + 1), decoder({ width: 9000, height: 9000 }))).toEqual({
      refused: 'huge.png is over 200 KB and could not be made small enough to keep in the model',
    });
    expect(await readPicture(file('photo.heic', 'image/heic'), decoder(null))).toEqual({ refused: 'photo.heic could not be read as a picture' });
    const decoding = decoder({ width: 1, height: 1 });
    expect(await readPicture(file('notes.txt', 'text/plain'), decoding)).toEqual({ refused: 'notes.txt is not a picture' });
    expect(decoding.decode).not.toHaveBeenCalled();
  });

  it('is kept with no size where nothing decodes pictures', async () => {
    const read = await readPicture(file('a.png', 'image/png'), decoder(undefined));
    expect(read.picture?.size).toBeUndefined();
    expect(read.picture?.uri).toMatch(/^data:image\/png;/);
  });
});

describe('what is told', () => {
  const kept = { picture: { name: 'a.png', uri: 'data:image/png;base64,AAAA' } };
  const shrunk = (name: string) => ({ picture: { name, uri: 'data:image/jpeg;base64,AAAA' }, shrunk: true });

  it('nothing where every picture was kept as it was', () => {
    expect(picturesNotice([kept, kept])).toBeUndefined();
  });

  it('the pictures made smaller', () => {
    expect(picturesNotice([kept, shrunk('photo.jpg')])).toEqual({
      message: 'photo.jpg was over 200 KB, so it was made smaller to keep it in the model.',
      level: 'info',
    });
    expect(picturesNotice([shrunk('a.jpg'), shrunk('b.jpg')])?.message).toBe('2 pictures were over 200 KB, so they were made smaller to keep them in the model.');
  });

  it('the files refused, with why, as a warning', () => {
    expect(picturesNotice([shrunk('photo.jpg'), { refused: 'notes.txt is not a picture' }])).toEqual({
      message: 'photo.jpg was over 200 KB, so it was made smaller to keep it in the model. Not put on the diagram: notes.txt is not a picture.',
      level: 'warning',
    });
  });
});
