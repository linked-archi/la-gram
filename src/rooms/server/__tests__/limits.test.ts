/**
 * Tests what a room server takes at most, and the sentences that say so (key design decisions 187 to 189 and 191).
 * People in a room read these sentences, and the documentation quotes them.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_TRIPLES, describeLimits, inDays, largestSize, tooLarge, tooManyRooms, tooManyTriples } from '../limits.js';

/** Returns this many lines that are all different, each of 40 characters. */
const lines = (count: number) => Array.from({ length: count }, (_, i) => `<urn:e${String(i).padStart(7, '0')}> <urn:label> "0123456"`);

describe('the size of a model (key design decision 187)', () => {
  it('is 100,000 triples at most when whoever runs the server sets no limit', () => {
    expect(DEFAULT_MAX_TRIPLES).toBe(100_000);
  });

  it('is 500 bytes at most for each triple that the server takes, but never less than 1 MB', () => {
    expect(largestSize(100_000)).toBe(50_000_000);
    expect(largestSize(20_000)).toBe(10_000_000);
    expect(largestSize(2_001)).toBe(1_000_500);
    expect(largestSize(2_000)).toBe(1_000_000);
    expect(largestSize(1)).toBe(1_000_000);
  });

  it('is never more than the WebSocket library can count, which keeps the size as a 32-bit number', () => {
    expect(largestSize(4_294_967)).toBe(2_147_483_500);
    expect(largestSize(4_294_968)).toBe(2 ** 31 - 1);
    expect(largestSize(999_999_999)).toBe(2 ** 31 - 1);
    // The library reads its limit so. A negative number would take a message of any size.
    expect(largestSize(999_999_999) | 0).toBe(2 ** 31 - 1);
  });

  it('refuses one triple more than the limit, and says both numbers', () => {
    expect(tooManyTriples(20_000, 20_000)).toBeUndefined();
    expect(tooManyTriples(20_001, 20_000)).toBe('The model has 20,001 triples, and this server takes 20,000 at most.');
    expect(tooManyTriples(1_234_567, 100_000)).toBe('The model has 1,234,567 triples, and this server takes 100,000 at most.');
  });

  it('counts the lines of the model', () => {
    expect(tooLarge(lines(3), 3)).toBeUndefined();
    expect(tooLarge(lines(4), 3)).toBe('The model has 4 triples, and this server takes 3 at most.');
    expect(tooLarge([], 1)).toBeUndefined();
  });

  it('counts the bytes of the model as model.nt has them, and names pictures as the cause', () => {
    // In model.nt, each line has a space, a dot and a line feed after it.
    const picture = (bytes: number) => `<urn:a> <urn:image> "${'x'.repeat(bytes - '<urn:a> <urn:image> ""'.length - ' .\n'.length)}"`;
    expect(tooLarge([picture(1_000_000)], 20)).toBeUndefined();
    expect(tooLarge([picture(1_000_001)], 20)).toBe(
      'The model has 1.1 MB, and this server takes 1 MB at most. Pictures make a model large.',
    );
    expect(tooLarge([picture(12_345_678)], 20_000)).toBe(
      'The model has 12.4 MB, and this server takes 10 MB at most. Pictures make a model large.',
    );
  });

  it('counts bytes and not characters, because a letter such as "é" has two bytes', () => {
    const line = `<urn:a> <urn:label> "${'é'.repeat(600_000)}"`;
    expect(line.length).toBeLessThan(1_000_000);
    expect(tooLarge([line], 20)).toBe('The model has 1.3 MB, and this server takes 1 MB at most. Pictures make a model large.');
  });
});

describe('the number of rooms (key design decision 188)', () => {
  it('says that old rooms go by themselves when the server deletes them', () => {
    expect(tooManyRooms(1_000, 14)).toBe(
      'This server takes 1,000 rooms at most, and it has that many now. ' +
        'It deletes a room that nobody has changed for 14 days, so try again later.',
    );
  });

  it('says who can help when the server deletes no rooms', () => {
    expect(tooManyRooms(1, undefined)).toBe(
      'This server takes 1 room at most, and it has that many now. Whoever runs the server can delete a room, or allow more rooms.',
    );
  });
});

describe('the limits that are set', () => {
  it('are each said in a sentence of their own', () => {
    expect(describeLimits({ maxTriples: 20_000, maxRooms: 1_000, deleteAfterDays: 14 })).toEqual([
      'The model of a room can have 20,000 triples at most.',
      'There can be 1,000 rooms at most.',
      'A room that nobody has changed for 14 days is deleted.',
    ]);
    expect(describeLimits({ maxTriples: 1, maxRooms: 1, deleteAfterDays: 1 })).toEqual([
      'The model of a room can have 1 triple at most.',
      'There can be 1 room at most.',
      'A room that nobody has changed for 1 day is deleted.',
    ]);
  });

  it('are none when none is set', () => {
    expect(describeLimits({})).toEqual([]);
    expect(describeLimits({ maxTriples: undefined, maxRooms: undefined, deleteAfterDays: undefined, deletableBy: undefined })).toEqual([]);
  });

  it('include who can delete a room while they are in it, if whoever runs the server has said so', () => {
    expect(describeLimits({ deletableBy: 'nobody' })).toEqual(['Nobody who is in a room can delete it.']);
    expect(describeLimits({ maxRooms: 50, deletableBy: 'everybody' })).toEqual([
      'There can be 50 rooms at most.',
      'Everybody who is in a room can delete it.',
    ]);
  });

  it('have a number of days in words', () => {
    expect([1, 2, 1_000].map(inDays)).toEqual(['1 day', '2 days', '1,000 days']);
  });
});
