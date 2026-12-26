/**
 * The lock that a selection puts on something in a room (Req 7.9, key design decision 158).
 *
 * While one person in a room has something selected, nobody else in the room can move, resize, delete, re-route or
 * retype it. Every action that does one of these asks this module first, and asks again after a dialog that it
 * showed, because a dialog takes time. The question is always the same: which of the things that the action changes
 * does somebody else have selected? If the answer is not empty, the action changes nothing, and tells its person
 * the sentence that {@link refusal} makes.
 *
 * An action counts what it takes along: what is drawn inside a moved or deleted placement, the lines that end on a
 * deleted placement, the relationships of a deleted element. The functions here that follow such things are
 * {@link withContents}, {@link withContentsAndLines} and {@link heldAmongDeleted}.
 *
 * The lock does not hold a name or another property, which settle by themselves (Req 7.8). It does not hold a line
 * that follows its placement, because one selected line would otherwise hold the two placements that it joins. It
 * does not hold Undo and Redo, or an action that already asks for everybody in the room, such as *Open…*.
 */

import type { Quad } from '@rdfjs/types';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { isRelationshipKey } from './canvas/relationship-resolution.js';

/** The names of the people who hold something, by the IRI of what they hold. */
export type Holders = ReadonlyMap<string, readonly string[]>;

/** What the other people in a room hold. */
export interface Locks {
  /** What each of them has selected: an element, a relationship, a figure, a view. */
  readonly selected: Holders;
  /** The view that each of them has open. */
  readonly open: Holders;
}

/** The locks outside a room, and in a room where nobody else has anything selected or open. */
export const NO_LOCKS: Locks = { selected: new Map(), open: new Map() };

/** What a person in a room publishes about themselves, as far as the lock reads it. */
export interface LockingPeer {
  user?: { name?: string };
  /** The view that the person has open. */
  viewIri?: string;
  /** What the person has selected. */
  selection?: readonly string[];
}

/** The name that a refusal gives a person who has published none. */
const SOMEBODY = 'Somebody';

/**
 * Returns the locks that the other people in a room give.
 *
 * @param others What each of the others publishes. The person of this window must not be among them: nobody is
 *   locked out by their own selection.
 */
export function locksOf(others: Iterable<LockingPeer>): Locks {
  const selected = new Map<string, string[]>();
  const open = new Map<string, string[]>();
  const add = (holders: Map<string, string[]>, iri: string, name: string): void => {
    const names = holders.get(iri);
    if (!names) holders.set(iri, [name]);
    // Two windows of one person, or two people of one name, are named once.
    else if (!names.includes(name)) names.push(name);
  };
  for (const peer of others) {
    const name = peer.user?.name?.trim() || SOMEBODY;
    for (const iri of peer.selection ?? []) if (iri) add(selected, iri, name);
    if (peer.viewIri) add(open, peer.viewIri, name);
  }
  return { selected, open };
}

/** Something that an action would change and that somebody else has selected. */
export interface Held {
  iri: string;
  /** The names of the people who have it selected. */
  by: readonly string[];
}

/** Returns those of `iris` that somebody else has selected, in the order given, each of them once. */
export function heldAmong(locks: Locks, iris: Iterable<string | undefined>): Held[] {
  if (locks.selected.size === 0) return [];
  const held: Held[] = [];
  const seen = new Set<string>();
  for (const iri of iris) {
    if (!iri || seen.has(iri)) continue;
    seen.add(iri);
    const by = locks.selected.get(iri);
    if (by) held.push({ iri, by });
  }
  return held;
}

/**
 * Returns the things that somebody else has selected and that a deletion from the model would delete.
 *
 * The deletion is given as the quads that it removes, which the kernel collects (`collectElementQuads`,
 * `collectRelationshipQuads`), so that the lock and the deletion agree on what goes along: the relationships of a
 * deleted element, the relationships that end on those, the placements and lines in every view. A resource counts
 * as deleted when the statement of its type is removed. Its neighbours lose a statement about it and are not
 * deleted, so somebody who has a neighbour selected does not stop the deletion.
 */
export function heldAmongDeleted(locks: Locks, quads: Iterable<Quad>): Held[] {
  if (locks.selected.size === 0) return [];
  const deleted = new Set<string>();
  for (const quad of quads) {
    if (quad.predicate.value === IRI.rdfType && quad.subject.termType === 'NamedNode') deleted.add(quad.subject.value);
  }
  // A relationship that is a statement alone, with no resource of its own, is selected under a key made of its
  // ends and its type (`relationshipKey`). It goes when one of its ends goes.
  const keys = [...locks.selected.keys()].filter(
    (iri) => isRelationshipKey(iri) && [...deleted].some((end) => iri.startsWith(`${end}--`) || iri.endsWith(`-->${end}`)),
  );
  return heldAmong(locks, [...deleted, ...keys]);
}

/** What the lock reads of something that a diagram draws. A line has `waypoints`. */
export interface Drawn {
  /** `iri` is what a selection of it publishes: the element, the relationship, or the figure's own node. */
  businessObject?: { iri?: string };
  waypoints?: unknown;
  /** What is drawn inside it. */
  children?: readonly Drawn[];
  /** The lines that end on it. */
  incoming?: readonly Drawn[];
  /** The lines that start from it. */
  outgoing?: readonly Drawn[];
}

/**
 * Returns the IRIs of these placements and of every placement drawn inside them: what a move takes along.
 * Lines are left out, because a line follows its placements.
 */
export function withContents(drawn: Iterable<Drawn>): string[] {
  const iris: string[] = [];
  const seen = new Set<Drawn>();
  const visit = (one: Drawn): void => {
    if (one.waypoints || seen.has(one)) return;
    seen.add(one);
    if (one.businessObject?.iri) iris.push(one.businessObject.iri);
    for (const child of one.children ?? []) visit(child);
  };
  for (const one of drawn) visit(one);
  return iris;
}

/**
 * Returns the IRIs of these placements and lines, of everything drawn inside them, and of every line that ends on
 * one of them: what a deletion from a view takes along.
 */
export function withContentsAndLines(drawn: Iterable<Drawn>): string[] {
  const iris: string[] = [];
  const seen = new Set<Drawn>();
  const visit = (one: Drawn): void => {
    if (seen.has(one)) return;
    seen.add(one);
    if (one.businessObject?.iri) iris.push(one.businessObject.iri);
    for (const next of [...(one.children ?? []), ...(one.incoming ?? []), ...(one.outgoing ?? [])]) visit(next);
  };
  for (const one of drawn) visit(one);
  return iris;
}

/**
 * Returns the start of a sentence about what people hold: `Ana has`, `Ana and Ben have`, `Ana, Ben and Chen have`,
 * and from four people on `Ana, Ben and 2 others have`.
 */
export function whoHas(names: readonly string[]): string {
  const [first = SOMEBODY, second, third] = names;
  if (names.length <= 1) return `${first} has`;
  if (names.length === 2) return `${first} and ${second} have`;
  if (names.length === 3) return `${first}, ${second} and ${third} have`;
  return `${first}, ${second} and ${names.length - 2} others have`;
}

/**
 * Returns the sentence that refuses an action: `Ana has "Billing" selected.`
 *
 * The sentence names the first of the held things that has a name, and counts the rest: `Ana has "Billing" and 2
 * others selected.` It names everybody who holds one of them. If none of them has a name, the sentence is `Ana has
 * something selected that this would change.`
 *
 * @param held What the action would change and somebody else has selected. It must not be empty.
 * @param nameOf The name that la-gram shows for something, or `undefined` for something without a name of its own,
 *   such as a figure.
 */
export function refusal(held: readonly Held[], nameOf: (iri: string) => string | undefined): string {
  const who = whoHas([...new Set(held.flatMap((one) => one.by))]);
  let name: string | undefined;
  for (const one of held) {
    name = nameOf(one.iri);
    if (name) break;
  }
  const others = held.length - 1;
  if (!name) return `${who} ${held.length > 1 ? `${held.length} things` : 'something'} selected that this would change.`;
  return `${who} "${name}"${others > 0 ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : ''} selected.`;
}
