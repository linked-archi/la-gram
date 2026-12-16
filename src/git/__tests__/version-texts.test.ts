/**
 * Versions read from Git, kept (Task 21's history, read once): in memory the most recently used, up to a
 * limit; forgotten by host; compressed for IndexedDB, the least recently used let go first. IndexedDB itself
 * is not in Node: the texts are kept in memory only here, as where a browser has none.
 */
import { describe, it, expect } from 'vitest';
import { KeptVersionTexts, blobId, createVersionTexts, lettingGo, pack, unpack, versionKey, type VersionAt } from '../version-texts.js';

const at = (commit: string, host = 'github.com'): VersionAt => ({ host, repository: 'acme/arch', path: 'models/shop.ttl', commit });

describe('versions read from Git, kept', () => {
  it('a text, and that the file was not there; nothing where none is kept', async () => {
    const texts = createVersionTexts('versions-test');
    await texts.put(at('c1'), 'm:a m:p 1 .\n', false);
    await texts.put(at('c0'), null, true);
    expect(await texts.get(at('c1'), true)).toBe('m:a m:p 1 .\n');
    expect(await texts.get(at('c0'), true)).toBeNull();
    expect(await texts.get(at('c2'), true)).toBeUndefined();
    expect(await texts.get(at('c1', 'gitlab.com'), true)).toBeUndefined();
  });

  it('in memory, the most recently used up to the limit; one text over it is kept alone', async () => {
    const texts = new KeptVersionTexts(undefined, 'versions-test', { memory: 10, kept: 0 });
    await texts.put(at('a'), 'aaaa', false);
    await texts.put(at('b'), 'bbbb', false);
    expect(await texts.get(at('a'), true)).toBe('aaaa');
    await texts.put(at('c'), 'cccc', false);
    expect([await texts.get(at('a'), true), await texts.get(at('b'), true), await texts.get(at('c'), true)]).toEqual(['aaaa', undefined, 'cccc']);
    await texts.put(at('d'), 'd'.repeat(20), false);
    expect([await texts.get(at('a'), true), await texts.get(at('c'), true), await texts.get(at('d'), true)]).toEqual([undefined, undefined, 'd'.repeat(20)]);
  });

  it('forgetting a host forgets its versions, whatever case it is written in, and no other’s', async () => {
    const texts = createVersionTexts('versions-test');
    await texts.put(at('c1', 'GitHub.com'), 'one', true);
    await texts.put(at('c1', 'gitlab.example.org'), 'other', true);
    await texts.forget('github.com');
    expect(await texts.get(at('c1', 'github.com'), true)).toBeUndefined();
    expect(await texts.get(at('c1', 'gitlab.example.org'), true)).toBe('other');
  });

  it('a version’s key: the host in lower case first, then the repository, the file and the commit', () => {
    expect(versionKey(at('c1', 'GitHub.com')).split('\u0000')).toEqual(['github.com', 'acme/arch', 'models/shop.ttl', 'c1']);
  });

  it('a text’s blob id, as git hash-object gives it for its UTF-8 bytes', async () => {
    // `printf … | git hash-object --stdin`
    expect(await blobId('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    expect(await blobId('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
    expect(await blobId('m:a m:label "Café 中 ✓" .\r\nlast')).toBe('bc417a6b961b596d5abadf859c0996f35e87e468');
  });
});

describe('what IndexedDB keeps', () => {
  it('a text compressed, and as it was once read back', async () => {
    const text = `@prefix m: <https://example.org/m/> .\n${'m:a m:label "Café 中 ✓" .\n'.repeat(500)}`;
    const packed = await pack(text);
    expect(packed.gzip).toBe(true);
    expect((packed.data as ArrayBuffer).byteLength).toBeLessThan(text.length / 10);
    expect(await unpack(packed)).toBe(text);
  });

  it('past the limit, the least recently used go first, until the rest fits', () => {
    const entries = [
      { key: 'old', host: 'h', bytes: 40, used: 1 },
      { key: 'new', host: 'h', bytes: 40, used: 3 },
      { key: 'mid', host: 'h', bytes: 40, used: 2 },
    ];
    expect(lettingGo(entries, 100)).toEqual(['old']);
    expect(lettingGo(entries, 50)).toEqual(['old', 'mid']);
    expect(lettingGo(entries, 120)).toEqual([]);
  });
});
