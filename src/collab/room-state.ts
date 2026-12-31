/**
 * Says where a room and the person's changes to it stand, in the words that la-gram's window shows: beside the room's
 * name in the toolbar, in the tooltip of the room's button, and in "Room details…" (key design decision 156). It also
 * says whether the room may lose changes of the window, which is when la-gram asks before the window closes or leaves
 * the room (157).
 *
 * This module only puts what the window knows into words. `start.ts` gathers what the window knows, and shows the words.
 */

import type { RoomChanges, SaveFailure } from '../rooms/client/index.js';

/** What the window knows about the room that it is in. */
export interface RoomFacts {
  /**
   * `connecting` until the window is in the room for the first time. From then on `connected`, or `disconnected` while
   * the window has no connection to the server, which includes the time in which it tries to connect again.
   */
  status: 'connecting' | 'connected' | 'disconnected';
  /** Whether the window creates the room. If not, it joins the room. */
  creates: boolean;
  /** Address of the collaboration server. */
  serverUrl: string;
  /** How far the window's own changes have got. */
  changes: RoomChanges;
  /** Set while the server cannot save the room. Without a connection, it is what the server said last. */
  saveFailed?: SaveFailure;
}

/** A room's state in words. */
export interface RoomState {
  /** Words shown beside the room's name. Left out while there is nothing that the person has to know. */
  note?: string;
  /**
   * What the note goes on to say, shown after the note and a comma. The window leaves it out where it has too little
   * room for both, because the note alone names the state.
   */
  noteMore?: string;
  /** A sentence about the same state, or two, for the tooltip of the room's button and for "Room details…". */
  detail: string;
}

/** Returns the time of an ISO 8601 timestamp as the browser writes times, or the timestamp if it is not one. */
function timeOf(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString();
}

/**
 * Returns whether the room may lose changes that were made in the window: the server has not acknowledged every one of
 * them, or it has acknowledged them and cannot save the room (key design decision 157).
 *
 * Changes that the server has acknowledged are safe while it can save the room, because it saves them shortly after
 * the last change, and before it stops.
 */
export function changesAtRisk(facts: Pick<RoomFacts, 'changes' | 'saveFailed'>): boolean {
  return facts.changes === 'waiting' || (facts.changes === 'sent' && facts.saveFailed !== undefined);
}

/** Returns the words for the state of a room (key design decision 156). */
export function roomState(facts: RoomFacts): RoomState {
  if (facts.status === 'connecting') {
    return facts.creates
      ? { note: 'creating…', detail: `Creating the room on ${facts.serverUrl}.` }
      : { note: 'joining…', detail: `Joining the room on ${facts.serverUrl}.` };
  }
  if (facts.status === 'disconnected') {
    return {
      note: 'offline',
      // Changes that the server could not save when it was last heard of are sent again with the others, in case the
      // server has lost them by the time it answers.
      ...(changesAtRisk(facts) ? { noteMore: 'changes not sent' } : {}),
      detail: 'No connection to the server. Your changes are kept in this window and sent once the server answers.',
    };
  }
  if (facts.saveFailed) {
    const { since, code, message } = facts.saveFailed;
    const start = `The server has not saved the room since ${timeOf(since)}`;
    // The server gives a reason in words when the people in the room can do something about it.
    return { note: 'not saved', detail: message ? `${start}, and gives this reason: ${message}` : `${start} (${code}), and keeps trying.` };
  }
  return { detail: facts.changes === 'saved' ? 'Everything is saved on the server.' : 'Saving your changes.' };
}
