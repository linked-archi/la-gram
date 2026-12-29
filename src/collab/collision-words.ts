/**
 * Puts into words what la-gram's window tells its person when somebody else in the room changed the same thing at the
 * same moment, and the person's own change was lost (key design decision 159).
 *
 * The room client settles two such changes and says what it found (`../rooms/client/collisions.ts`). Of the two
 * people, only the one whose window settled the changes is told, and only about a change of their own. A change of
 * the other person that was lost is not put into words: that person sees an ordinary change.
 *
 * This module also words the end of a drag that held what somebody else deleted.
 *
 * It only puts what the window knows into words. `start.ts` gathers what the window knows, and shows the words.
 */

import type { Collision, CollisionSubject } from '../rooms/client/index.js';

const LIST = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });

/** The largest number of things that one message names. It says how many more there are. */
const MOST_NAMED = 8;

/** The people who made a change, as a sentence names them. */
interface Who {
  /** Their names at the start of a sentence. */
  first: string;
  /** Their names inside a sentence. */
  inside: string;
  /** What a second sentence calls them: one person's name again, and otherwise *they*. */
  again: string;
}

/**
 * Returns how a sentence names the people who made a change.
 *
 * @param by Their names. An empty list stands for somebody whom the window never saw in the room.
 */
function whoOf(by: readonly string[]): Who {
  if (by.length === 0) return { first: 'Somebody', inside: 'somebody', again: 'they' };
  const names = LIST.format(by);
  return { first: names, inside: names, again: by.length === 1 ? names : 'they' };
}

/** Returns a list of at most {@link MOST_NAMED} of these as words, followed by how many more there are. */
function listOf(items: readonly string[]): string {
  const more = items.length - MOST_NAMED;
  return LIST.format(more > 0 ? [...items.slice(0, MOST_NAMED), `${more} more`] : items);
}

/** Returns what a message calls the thing of a collision. */
function nameOf(what: CollisionSubject): string {
  const name = what.label ? `"${what.label}"` : undefined;
  if (what.is === 'view') {
    const kind = what.viewKind === 'Catalog' ? 'catalog' : what.viewKind === 'Matrix' ? 'matrix' : 'diagram';
    return name ? `the ${kind} ${name}` : `a ${kind} without a name`;
  }
  if (what.is === 'overlay') return name ? `the annotations ${name}` : 'annotations without a name';
  if (what.is === 'relationship' || what.is === 'line') {
    if (name) return `the relationship ${name}`;
    const [from, to] = what.ends ?? ['', ''];
    return from && to ? `the relationship from "${from}" to "${to}"` : 'a relationship';
  }
  return name ?? 'something without a name';
}

/** Returns whether a message speaks of the thing in the plural: it names an overlay by what is in it, *the annotations*. */
const isPlural = (what: CollisionSubject): boolean => what.is === 'overlay';

/** Returns whether the thing of a collision is on one diagram: a box or a line, which is taken off its diagram. */
const onDiagram = (what: CollisionSubject): boolean => what.is === 'box' || what.is === 'line';

/** Returns the name of the diagram that a box or a line was on, as a message writes it. */
const diagramOf = (what: CollisionSubject): string => (what.view ? `"${what.view}"` : 'its diagram');

/** Returns what the person had done to the thing, as the end of the sentence *… while you …*. */
function didTo(collision: Collision): string {
  const isRelationship = collision.what.is === 'relationship' || collision.what.is === 'line';
  const it = isPlural(collision.what) ? 'them' : 'it';
  switch (collision.did) {
    case 'renamed':
      return `renamed ${it}`;
    case 'moved':
      return 'moved it';
    case 'resized':
      return 'resized it';
    case 'placed':
      return 'added it to a diagram';
    case 'connected':
      // The person drew a line: for a relationship its own line, and for anything else a line to it.
      return isRelationship ? 'added it to a diagram' : 'connected a relationship to it';
    default:
      return `changed ${it}`;
  }
}

/** Returns the message for one change of the person that was lost. */
function sentenceFor(collision: Collision, who: Who): string {
  const name = nameOf(collision.what);
  if (collision.kind === 'deleted') {
    const done = onDiagram(collision.what) ? `removed ${name} from ${diagramOf(collision.what)}` : `deleted ${name}`;
    const back = collision.movedBack ? ' What you moved there is back where it was.' : '';
    return `${who.first} ${done} while you ${didTo(collision)}.${back}`;
  }
  if (collision.did === 'connected') {
    return `${who.first} changed ${name} at the same moment. Your line for it was removed, because its diagram does not show what it connects now.`;
  }
  if (collision.kept === 'moved') return `${who.first} moved ${name} at the same moment. It is where ${who.again} put it.`;
  if (collision.kept === 'resized') return `${who.first} resized ${name} at the same moment. It has the size that ${who.again} gave it.`;
  if (collision.kept === 'renamed') {
    const has = isPlural(collision.what) ? `They have the name that ${who.again} gave them.` : `It has the name that ${who.again} gave it.`;
    return `${who.first} renamed ${name} at the same moment. ${has}`;
  }
  return `${who.first} changed ${name} at the same moment. It is as ${who.again} left it.`;
}

/** Returns one change of the person that was lost as an entry of a list: the thing, and what the other person did to it. */
function entryFor(collision: Collision): string {
  const name = nameOf(collision.what);
  if (collision.kind === 'deleted') {
    if (onDiagram(collision.what)) return `${name} (removed from ${diagramOf(collision.what)})`;
    return `${name} (deleted${collision.movedBack ? '; what you moved there is back where it was' : ''})`;
  }
  const kept = collision.did !== 'connected' && (collision.kept === 'moved' || collision.kept === 'resized' || collision.kept === 'renamed');
  return `${name} (${kept ? collision.kept : 'changed'})`;
}

/** Compares two things of collisions by their names, as a list orders them. A thing without a name comes last. */
function byName(a: Collision, b: Collision): number {
  if (!a.what.label || !b.what.label) return Number(!a.what.label) - Number(!b.what.label);
  return a.what.label.localeCompare(b.what.label, 'en', { sensitivity: 'base' });
}

/**
 * Returns the message for the collisions that the room client found between one change of other people and the
 * person's own changes. Returns `undefined` if the person lost nothing, so that there is nothing to tell.
 *
 * One change that was lost is told in a sentence of its own. Several are listed in one message by the names of their
 * things, and so is everything that was lost while the window had no connection.
 *
 * @param by The names of the people who made the other change. Empty if the window never saw them in the room.
 * @param offline Whether the person's changes were made while the window had no connection to the server.
 */
export function collisionWords(collisions: readonly Collision[], by: readonly string[], offline: boolean): string | undefined {
  const lost = collisions.filter((collision) => collision.lost === 'own');
  if (lost.length === 0) return undefined;
  const who = whoOf(by);
  if (lost.length === 1 && !offline) return sentenceFor(lost[0]!, who);
  const [things, changes] = lost.length === 1 ? ['something', 'change to it was'] : [`${lost.length} things`, 'changes to them were'];
  const list = listOf([...lost].sort(byName).map(entryFor));
  return offline
    ? `While you were offline, ${who.inside} changed ${things} that you changed too, and your ${changes} lost: ${list}.`
    : `${who.first} changed ${things} at the same moment as you, and your ${changes} lost: ${list}.`;
}

/** What a drag held when the canvas ended it, in the names that the window has for it. */
export interface DragLoss {
  /** Set if the model no longer has the diagram: the diagram's name, or an empty string if it had none. */
  view?: string;
  /** The names of what the drag was changing or placing. A thing without a name is an empty string. */
  held: readonly string[];
  /** The names of what the pointer was over. A thing without a name is an empty string. */
  over: readonly string[];
  /** Whether the model still has every one of these things, so that they were only taken off the diagram. */
  inModel: boolean;
}

/**
 * Returns the message for a drag that the canvas ended because somebody else deleted what it held.
 *
 * @param by The names of the people who made that change. Empty if the window never saw them in the room.
 */
export function dragWords(loss: DragLoss, by: readonly string[]): string {
  const who = whoOf(by);
  if (loss.view !== undefined) return `${who.first} deleted the diagram${loss.view ? ` "${loss.view}"` : ''} while you were dragging on it.`;
  // What the drag was changing says more than what it was over.
  const onto = loss.held.length === 0;
  const all = onto ? loss.over : loss.held;
  const names = all.filter((name) => name !== '').map((name) => `"${name}"`);
  const things = names.length > 0 ? listOf(names) : 'something';
  const it = names.length > 1 ? 'them' : 'it';
  const done = loss.inModel ? `removed ${things} from the diagram` : `deleted ${things}`;
  return `${who.first} ${done} while you were dragging ${onto ? `something onto ${it}` : it}.`;
}
