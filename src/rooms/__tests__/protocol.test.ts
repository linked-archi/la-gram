/**
 * Tests the rules for room ids, room names and generation ids that the client and the server share (key design
 * decisions 135 and 140), the rule for the name of the person who deletes a room (key design decision 191), the values
 * of the document's units (key design decision 142), and how both sides read the lines of a room's model.
 */
import { Parser } from 'n3';
import { expect, it } from 'vitest';
import {
  GENERATION_ID,
  covers,
  groupLines,
  groupValue,
  isRoomId,
  isRoomName,
  isStateVector,
  isUserName,
  readLines,
  readMessage,
  toBase32,
} from '../protocol.js';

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

it('takes a person’s name that is not blank and has up to 200 characters, counting an emoji as one character', () => {
  expect(isUserName('Ana')).toBe(true);
  expect(isUserName('n'.repeat(200))).toBe(true);
  expect(isUserName('🙂'.repeat(200))).toBe(true);
  expect(isUserName('n'.repeat(201))).toBe(false);
  expect(isUserName('')).toBe(false);
  expect(isUserName('  ')).toBe(false);
  expect(isUserName(200)).toBe(false);
  expect(isUserName(undefined)).toBe(false);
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

it('says that a state vector covers another when it reaches each of the other’s clocks', () => {
  expect(covers({ '1': 4, '2': 7 }, { '1': 4 })).toBe(true);
  expect(covers({ '1': 4, '2': 7 }, { '1': 4, '2': 7 })).toBe(true);
  expect(covers({ '1': 4 }, { '1': 5 })).toBe(false);
  expect(covers({ '1': 4 }, { '2': 1 })).toBe(false);
  expect(covers({}, {})).toBe(true);
  expect(covers({ '1': 4 }, { '2': 0 })).toBe(true);
});

it('takes as a state vector only an object of decimal client ids and whole clocks', () => {
  expect(isStateVector({})).toBe(true);
  expect(isStateVector({ '1': 0, '4294967295': 12 })).toBe(true);
  expect(isStateVector({ a: 1 })).toBe(false);
  expect(isStateVector({ '1': 1.5 })).toBe(false);
  expect(isStateVector({ '1': -1 })).toBe(false);
  expect(isStateVector([1, 2])).toBe(false);
  expect(isStateVector(null)).toBe(false);
});

it('reads a message as a JSON object with a string type, and nothing else', () => {
  expect(readMessage('{"type":"saved","revision":2}')).toEqual({ type: 'saved', revision: 2 });
  expect(readMessage('{"revision":2}')).toBeUndefined();
  expect(readMessage('{"type":2}')).toBeUndefined();
  expect(readMessage('["saved"]')).toBeUndefined();
  expect(readMessage('"saved"')).toBeUndefined();
  expect(readMessage('not JSON')).toBeUndefined();
});

it('writes the lines of a unit as one value, sorted, and reads the same lines back from it (key design decision 142)', () => {
  // The line about urn:b has a literal with an escaped line feed, which N-Triples writes as a backslash and an n.
  const lines = ['<urn:b> <urn:p> "two\\nlines"@en', '<urn:a> <urn:p> <urn:o>'];
  expect(groupValue(lines)).toBe('<urn:a> <urn:p> <urn:o>\n<urn:b> <urn:p> "two\\nlines"@en');
  expect(groupLines(groupValue(lines))).toEqual([...lines].sort());
  for (const value of ['', undefined, true, 42]) expect(groupLines(value)).toEqual([]);
});

/** Returns the subject and the object of each triple in a text of N-Triples. Throws if the text is not N-Triples. */
const subjectsAndObjects = (text: string) =>
  new Parser({ format: 'N-Triples' }).parse(text).map((triple) => `${triple.subject.value} ${triple.object.value}`);

it('reads the triples of each line, and none of a damaged line', () => {
  const lines = [
    '<urn:a> <urn:p> "1"',
    '<urn:cut> <urn:p> "2',
    '<urn:b> <urn:p> "3" . # a comment after the line',
    '<urn:c> <urn:p> "4" . <urn:d> <urn:p> "5"',
    // Read together, these two lines would be one triple.
    '<urn:cut> <urn:p> # was "6"',
    '<urn:e>',
    '<urn:f> <urn:p> "7"',
  ];
  expect(readLines(lines, subjectsAndObjects)).toEqual([['urn:a 1'], [], ['urn:b 3'], ['urn:c 4', 'urn:d 5'], [], [], ['urn:f 7']]);
  // Every line can be read here, and the first holds two triples.
  expect(readLines(['<urn:a> <urn:p> "1" . <urn:b> <urn:p> "2"', '<urn:c> <urn:p> "3"'], subjectsAndObjects)).toEqual([
    ['urn:a 1', 'urn:b 2'],
    ['urn:c 3'],
  ]);
  expect(readLines([], subjectsAndObjects)).toEqual([]);
});

it.each([
  ['whose final dot is in a comment', '<urn:a> <urn:p> "1" # was "2"'],
  ['with a dot too many', '<urn:a> <urn:p> "1" .'],
])('reads a line %s, whatever the other lines hold', (_, line) => {
  const others = ['<urn:b> <urn:p> "3"', '<urn:b> <urn:p> "3" . # a comment', '<urn:b> <urn:p> "3" . <urn:c> <urn:p> "4"', '<urn:b> <urn:p> "cut'];
  for (const other of others) expect(readLines([line, other], subjectsAndObjects)[0], other).toEqual(['urn:a 1']);
});

it('reads lines of one triple each in one parse, because a parse of each line takes longer', () => {
  const texts: string[] = [];
  const parse = (text: string) => {
    texts.push(text);
    return subjectsAndObjects(text);
  };
  expect(readLines(['<urn:a> <urn:p> "1"', '<urn:b> <urn:p> "2"'], parse)).toEqual([['urn:a 1'], ['urn:b 2']]);
  expect(texts).toHaveLength(1);
});
