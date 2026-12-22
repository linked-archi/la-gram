/**
 * Tests the rules for room ids, room names and generation ids that the client and the server share (key design
 * decisions 135 and 140).
 */
import { expect, it } from 'vitest';
import { GENERATION_ID, isRoomId, isRoomName, toBase32 } from '../protocol.js';

it.each(['shop-review-0001', '0123456789abcdef', 'x'.repeat(64), '9c3f6f2e-61a4-4f3e-9b1e-2f6a8e1d4c7b'])(
  'takes %j as a room id',
  (id) => {
    expect(isRoomId(id)).toBe(true);
  },
);

it.each(['shop-review', 'x'.repeat(65), '-shop-review-0001', 'Shop-Review-0001', 'shop_review_0001', 'shop.review.0001', 42, undefined])(
  'refuses %j as a room id',
  (id) => {
    expect(isRoomId(id)).toBe(false);
  },
);

it('takes a room name of up to 200 characters, counting an emoji as one character', () => {
  expect(isRoomName('')).toBe(true);
  expect(isRoomName('n'.repeat(200))).toBe(true);
  expect(isRoomName('n'.repeat(201))).toBe(false);
  expect(isRoomName('🙂'.repeat(200))).toBe(true);
  expect(isRoomName(200)).toBe(false);
});

it.each([
  ['', ''],
  ['f', 'my'],
  ['fo', 'mzxq'],
  ['foo', 'mzxw6'],
  ['foob', 'mzxw6yq'],
  ['fooba', 'mzxw6ytb'],
  ['foobar', 'mzxw6ytboi'],
])('writes %j in base32 as RFC 4648 does, in lowercase and without padding', (text, base32) => {
  expect(toBase32(new TextEncoder().encode(text))).toBe(base32);
});

it('writes 10 bytes as a generation id and 16 bytes as a room id', () => {
  const ones = (count: number) => new Uint8Array(count).fill(255);
  expect(toBase32(ones(10))).toBe('7'.repeat(16));
  expect(toBase32(ones(10))).toMatch(GENERATION_ID);
  expect(toBase32(ones(16))).toHaveLength(26);
  expect(isRoomId(toBase32(new Uint8Array(16)))).toBe(true);
});
