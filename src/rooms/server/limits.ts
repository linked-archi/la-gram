/**
 * What a room server takes at most: how large a room's model can be, how many rooms there can be, and for how many days
 * it keeps a room that nobody changes (key design decisions 187 to 189). The sentences that say so to the people in a
 * room are here too, and so is the setting that says who can delete a room while they are in it (key design decision
 * 191).
 *
 * A server always has a limit for the size of a model, because a model that does not fit into the server's memory ends
 * the server for everybody. The other limits are for a server that many people can reach.
 */
import { Buffer } from 'node:buffer';

/**
 * The values that `RoomLimits.deletableBy` takes. `everybody` means every client that is in the room. The server cannot
 * tell one person from another, so it cannot let only some of them delete a room (key design decision 191).
 */
export const DELETABLE_BY = ['everybody', 'nobody'] as const;

/** One of `DELETABLE_BY`. */
export type DeletableBy = (typeof DELETABLE_BY)[number];

/** The limits that whoever runs a room server can set. */
export interface RoomLimits {
  /** Largest number of triples that the model of a room can have. By default `DEFAULT_MAX_TRIPLES`. */
  maxTriples?: number;
  /** Largest number of rooms on the server. If left out, there is no limit. */
  maxRooms?: number;
  /** Number of days after which a room that nobody has changed is deleted. If left out, no room is deleted. */
  deleteAfterDays?: number;
  /**
   * Who can have the server delete a room while they are in it. If left out, `everybody`. With `nobody`, a room is
   * deleted only by the command `delete` and by its age.
   */
  deletableBy?: DeletableBy;
}

/** Largest number of triples in the model of a room if whoever runs the server sets none: about 3,000 elements. */
export const DEFAULT_MAX_TRIPLES = 100_000;

/**
 * Number of bytes that a model can have for each triple that the server takes. A picture in a model is one triple, and
 * can have 270,000 bytes. A model without pictures has 150 to 230 bytes for each triple.
 */
const BYTES_PER_TRIPLE = 500;
/** Number of bytes that a model can have at least. A model with a few pictures then fits a server with a low limit. */
const LEAST_BYTES = 1_000_000;
/** Largest limit that the WebSocket library can take, because it keeps the limit as a 32-bit number. */
const MOST_BYTES = 2 ** 31 - 1;

/**
 * Returns the largest number of bytes that a model can have on a server with this limit of triples. It is the largest
 * size of a message too, because a client that creates a room sends the whole model in one message.
 */
export function largestSize(maxTriples: number): number {
  return Math.min(Math.max(maxTriples * BYTES_PER_TRIPLE, LEAST_BYTES), MOST_BYTES);
}

/** Returns a number with a comma between the thousands, such as `20,000`. */
function written(count: number): string {
  return count.toLocaleString('en-US');
}

/** Returns the ending of a noun after a number: none after 1, as in `1 day`, and otherwise `s`, as in `14 days`. */
function ending(count: number): string {
  return count === 1 ? '' : 's';
}

/** Returns a number of days in words, such as `1 day` or `14 days`. */
export function inDays(days: number): string {
  return `${written(days)} day${ending(days)}`;
}

/** Returns a number of bytes in megabytes, rounded up to the next tenth, such as `12.4 MB`. */
function inMegabytes(bytes: number): string {
  return `${written(Math.ceil(bytes / 100_000) / 10)} MB`;
}

/** Returns the sentence that refuses a model with this number of triples, or `undefined` if the server takes it. */
export function tooManyTriples(triples: number, maxTriples: number): string | undefined {
  if (triples <= maxTriples) return undefined;
  return `The model has ${written(triples)} triple${ending(triples)}, and this server takes ${written(maxTriples)} at most.`;
}

/**
 * Returns the sentences that refuse a model, given as the lines of its `model.nt` without their final ` .`, or
 * `undefined` if the server takes it.
 */
export function tooLarge(lines: readonly string[], maxTriples: number): string | undefined {
  const tooMany = tooManyTriples(lines.length, maxTriples);
  if (tooMany) return tooMany;
  // In model.nt, each line ends with a space, a dot and a line feed.
  const bytes = lines.reduce((sum, line) => sum + Buffer.byteLength(line) + 3, 0);
  const most = largestSize(maxTriples);
  if (bytes <= most) return undefined;
  return `The model has ${inMegabytes(bytes)}, and this server takes ${inMegabytes(most)} at most. Pictures make a model large.`;
}

/** Returns the sentences that refuse one more room than the server takes. */
export function tooManyRooms(maxRooms: number, deleteAfterDays: number | undefined): string {
  return (
    `This server takes ${written(maxRooms)} room${ending(maxRooms)} at most, and it has that many now. ` +
    (deleteAfterDays === undefined
      ? 'Whoever runs the server can delete a room, or allow more rooms.'
      : `It deletes a room that nobody has changed for ${inDays(deleteAfterDays)}, so try again later.`)
  );
}

/** Returns the sentences that say which limits whoever runs the server has set. Returns none if none are set. */
export function describeLimits({ maxTriples, maxRooms, deleteAfterDays, deletableBy }: RoomLimits): string[] {
  return [
    ...(maxTriples !== undefined ? [`The model of a room can have ${written(maxTriples)} triple${ending(maxTriples)} at most.`] : []),
    ...(maxRooms !== undefined ? [`There can be ${written(maxRooms)} room${ending(maxRooms)} at most.`] : []),
    ...(deleteAfterDays !== undefined ? [`A room that nobody has changed for ${inDays(deleteAfterDays)} is deleted.`] : []),
    ...(deletableBy !== undefined ? [`${deletableBy === 'everybody' ? 'Everybody' : 'Nobody'} who is in a room can delete it.`] : []),
  ];
}
