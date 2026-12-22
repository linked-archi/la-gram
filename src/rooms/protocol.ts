/**
 * What the room client and the collaboration server must agree on, in one module that both import (key design
 * decision 138). A value declared on each side could differ between them: with two names for the shared map, for
 * example, the server would save every room as empty.
 *
 * `__tests__/room-boundary.test.ts` checks that no module of the client or the server declares these values again.
 */

/** Name of the `Y.Map` that holds a room's model: one entry per triple, keyed by its N-Triples line. */
export const TRIPLES_MAP = 'triples';

/**
 * The rule for a room's id: 16 to 64 characters of lowercase letters, digits and hyphens, starting with a letter or
 * a digit. The id names the room's document, its address over HTTP and its folder on the server. It has no capital
 * letters, so two ids cannot be one folder on a file system that ignores case (key design decision 135).
 */
export const ROOM_ID = /^[a-z0-9][a-z0-9-]{15,63}$/;

/** Returns whether a value is a room id by the rule of `ROOM_ID`. */
export function isRoomId(value: unknown): value is string {
  return typeof value === 'string' && ROOM_ID.test(value);
}

/**
 * Maximum length of a room's name, in characters. The name is free text, shown beside the id (key design decision
 * 135).
 */
export const MAX_ROOM_NAME = 200;

/** Returns whether a value is a room name, which is a string of at most `MAX_ROOM_NAME` characters. */
export function isRoomName(value: unknown): value is string {
  return typeof value === 'string' && [...value].length <= MAX_ROOM_NAME;
}

/**
 * The rule for a generation's id: 16 characters of lowercase base32, which hold 80 random bits. A generation is one
 * unbroken Yjs history of a room (key design decision 140).
 */
export const GENERATION_ID = /^[a-z2-7]{16}$/;

/** The 32 characters of base32 (RFC 4648), in lowercase. */
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/**
 * Returns bytes written as lowercase base32, without padding. Random room ids and generation ids are written this
 * way. Ten bytes give 16 characters, and 16 bytes give 26 (key design decisions 135 and 140).
 */
export function toBase32(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(buffer >>> bits) & 31];
    }
    // Keep only the bits not written yet, so that the buffer stays small.
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32[(buffer << (5 - bits)) & 31];
  return out;
}
