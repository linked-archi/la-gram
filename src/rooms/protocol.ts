/**
 * What the room client and the collaboration server must agree on, in one module that both import (key design
 * decision 138). A value declared on each side could differ between them: with two names for the shared map, for
 * example, the server would save every room as empty.
 *
 * `__tests__/room-boundary.test.ts` checks that no module of the client or the server declares these values again.
 */

/**
 * Version of the rooms' protocol that this module describes. It goes up with any change that a client or a server of
 * another version would misread, such as a change to the document's maps, to the token or to what a message means. A
 * new message that an older peer ignores does not change it. The protocol before the token was introduced counts as 1
 * (key design decision 138).
 */
export const PROTOCOL = 2;

/**
 * Name of the `Y.Map` that holds a room's model, except the triples of its units: one entry per triple, keyed by its
 * N-Triples line without the final ` .`. The model is read from this map and `GROUPS_MAP` together.
 */
export const TRIPLES_MAP = 'triples';

/**
 * Name of the `Y.Map` that holds a room's units, which are groups of triples that only make sense together, such as a
 * node's four bounds or a line's two ends. The units, and the triples that each holds, are those that the kernel's
 * `ModelUnits.unitsOf` finds (`rdf-engine/model-units.ts`), so a change to the kernel's units is a change of this
 * protocol. Each unit has one entry, keyed by the kernel's key for the unit: its kind and its subject, such as
 * `bounds <node>`. The entry's value is the unit's lines, as `groupValue` writes them.
 *
 * A triple belongs to one unit, with one exception. A triple that several relationships reify belongs to the
 * connection of each of them, and is in the entry of each. Two flows from Billing to Portal, for example, both hold
 * `billing flowsTo portal`. So deleting or changing one of the flows cannot take the triple from the other (key
 * design decision 161).
 *
 * A client writes a unit whole, and puts a triple that belongs to a unit in this map only. Two changes of one unit
 * made at once are settled as one, so the unit is the version of one of the two people who changed it. A client that
 * writes a relationship's connection also writes the ends of each line that shows the relationship in its model, and
 * the other way round, even when they did not change. So when two clients change a relationship and its lines at
 * once, the connection and the ends of those lines come from the same client. A line that one client draws while
 * another changes the relationship is written by the first client alone, and can stay drawn to an element that the
 * relationship no longer connects (key design decision 142).
 *
 * The room's model is every key of `TRIPLES_MAP` together with every line of every entry of this map, each line
 * counted once. A triple that several relationships reify is in several entries. After changes made at once, any
 * other line can be in both maps or in two entries as well. A line stays in the model while either map holds it.
 */
export const GROUPS_MAP = 'groups';

/**
 * Returns the value of a `GROUPS_MAP` entry for a unit's lines: the lines sorted and separated by line feeds, each
 * written as a key of `TRIPLES_MAP`. An N-Triples line has no line feed of its own, because a literal writes it as
 * `\n`.
 */
export function groupValue(lines: readonly string[]): string {
  return [...lines].sort().join('\n');
}

/** Returns the lines of a `GROUPS_MAP` entry's value. Returns an empty list for a value that is not a string. */
export function groupLines(value: unknown): string[] {
  return typeof value === 'string' && value !== '' ? value.split('\n') : [];
}

/**
 * Returns the triples of each line, in the order of the lines. The lines are those of a room's document or of its
 * `model.nt`, each without its final ` .`. A line that la-gram wrote holds one triple. A line edited by hand can hold
 * two triples, or be damaged, such as a line cut short. A damaged line has no triples here.
 *
 * The client and the server both read lines with this function, so the lines that the server logs as damaged are the
 * lines that the clients leave out.
 *
 * @param parse Returns the triples of a text of N-Triples. Throws if the text is not N-Triples, or if a client's store
 *   would refuse one of its triples. Each side passes its own, because this module imports nothing.
 */
export function readLines<T>(lines: readonly string[], parse: (text: string) => T[]): T[][] {
  try {
    // One parse of all the lines is much faster than a parse of each line. Each line's final dot goes on a line of its
    // own, so that a comment at the end of a line cannot hide the dot and run the line on into the next one. A line
    // must then hold at least one triple and end with one, or the parse fails. So the parse gives as many triples as
    // there are lines only when each line holds exactly one.
    const triples = parse(lines.map((line) => `${line}\n.`).join('\n'));
    if (triples.length === lines.length) return triples.map((triple) => [triple]);
  } catch {
    // A line is damaged, or it ends with a dot of its own, as a line with a comment after it does. Each line is read on
    // its own below, so a line cut short is never read together with the line after it.
  }
  return lines.map((line) => {
    // The first form is that of the parse above, so that what a line holds does not depend on the other lines. The
    // second, the line as it is, is for a line that has a final dot of its own, such as one with a comment after it.
    for (const text of [`${line}\n.`, line]) {
      try {
        return parse(text);
      } catch {
        // The line is damaged, unless the other form can be read.
      }
    }
    return [];
  });
}

/**
 * Name of the `Y.Map` in which each client marks its changes. Every change that a client sends also sets the client's
 * own entry in this map, keyed by its Yjs client id. A deletion alone does not advance the client's clock in the
 * document's state vector, but setting the mark does. A state vector therefore shows every change, deletions included
 * (key design decision 141).
 */
export const MARKS_MAP = 'marks';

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
 * Maximum length of the name of the person who deletes a room, in characters. The server sends the name to everybody
 * in the room, and leaves out a name that is longer (key design decision 191).
 */
export const MAX_USER_NAME = 200;

/**
 * Returns whether a value is a person's name that the server passes on: a string that is not blank and has at most
 * `MAX_USER_NAME` characters.
 */
export function isUserName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && [...value].length <= MAX_USER_NAME;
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

/**
 * Returns a new room id: 128 random bits written as 26 characters of lowercase base32. Nobody can guess it, which is
 * what keeps a room private while the server does not check who connects (key design decision 135). The client makes
 * the id of each room it creates. The server makes the ids of the rooms that it moves out of the files of an earlier
 * version (key design decision 143).
 */
export function newRoomId(): string {
  return toBase32(crypto.getRandomValues(new Uint8Array(16)));
}

/**
 * A state vector as `room.json` and the messages hold it. It maps each Yjs client id, written in decimal, to the
 * clock that the client reached.
 */
export type StateVector = Record<string, number>;

/**
 * Returns whether a state vector reaches every clock of another state vector. If it does, its document holds every
 * change that the other document held.
 */
export function covers(vector: StateVector, other: StateVector): boolean {
  return Object.entries(other).every(([client, clock]) => (vector[client] ?? 0) >= clock);
}

/** What a client asks for when it connects to a room (key design decision 136). */
export const INTENTS = {
  /** Create a room whose id is not in use, and put the client's model in it. */
  create: 'create',
  /** Join a room that has been created. The client takes the room's model. */
  join: 'join',
} as const;

/** One of `INTENTS`. */
export type RoomIntent = (typeof INTENTS)[keyof typeof INTENTS];

/**
 * The token that a client sends at every connection, written as JSON. The server reads it before it loads the room
 * and before it applies anything that the client sent (key design decision 137).
 */
export interface RoomToken {
  /** The protocol that the client speaks, `PROTOCOL`. */
  protocol: number;
  intent: RoomIntent;
  /** The name of the room to create. Sent with the intent `create` only. */
  name?: string;
  /**
   * Number of triples in the model of the room to create. Sent with the intent `create` only, before the model itself,
   * so that a server can refuse a model that is too large for it (key design decision 185).
   */
  triples?: number;
  /** The generation that the client's document belongs to. Left out when the client has not been in the room yet. */
  generation?: string;
}

/**
 * Codes of the reasons for which a client is refused (key design decision 137). A server refuses a client with one of
 * them, except for `serverBlocked`, which comes from the browser, and `unknown`, which the client puts in the place of
 * a code that it does not know.
 */
export const REFUSALS = {
  /** The server does not speak the client's protocol. The refusal lists the protocols that the server speaks. */
  protocol: 'protocol',
  /** The room's id breaks the rule of `ROOM_ID`, or its name is longer than `MAX_ROOM_NAME`. */
  invalidRoom: 'invalid-room',
  /** No room with this id has been created. */
  roomMissing: 'room-missing',
  /** A room with this id has been created, or is being created. */
  roomExists: 'room-exists',
  /** The client's document belongs to another generation than the room's. The refusal names the room's generation. */
  generation: 'generation',
  /** The server cannot read the room's files. Whoever runs the server has to look at them. */
  roomUnavailable: 'room-unavailable',
  /**
   * The model, or a change to it, is larger than the server takes. A server can see that in the token's `triples`.
   * Otherwise it closes the connection when a message is too large, and the client makes this refusal itself (key
   * design decision 185).
   */
  tooLarge: 'too-large',
  /** The server has as many rooms as it takes, so it creates no other one (key design decision 188). */
  tooManyRooms: 'too-many-rooms',
  /** The browser does not let the page connect to the server, which never hears of the client. */
  serverBlocked: 'server-blocked',
  /** The server has a reason that this client does not know. The refusal's message says what it is. */
  unknown: 'unknown',
} as const;

/** One of `REFUSALS`. */
export type RefusalCode = (typeof REFUSALS)[keyof typeof REFUSALS];

/** A refusal, which the server sends as JSON as the reason for refusing the client's token. */
export interface Refusal {
  code: RefusalCode;
  /**
   * What happened, in English. It is for whoever reads a log, and for the person whose client does not know the code,
   * so it is written in whole sentences.
   */
  message: string;
  /** With `protocol`: the protocols that the server speaks. */
  protocols?: number[];
  /** With `generation`: the room's generation. */
  generation?: string;
}

/**
 * Types of the messages that the server and a client exchange besides Yjs's. Each is a JSON object, with its type in
 * `type`, sent as one of Hocuspocus's stateless messages (key design decisions 136, 137, 141 and 191).
 */
export const MESSAGES = {
  /** Sent by the server to a client that it has accepted: the room as it stands. */
  room: 'room',
  /** Sent by the server to every client of a room after a save that wrote a revision. */
  saved: 'saved',
  /** Sent by the server to every client of a room after a save that failed. The server tries the save again. */
  saveFailed: 'save-failed',
  /** Sent by a client that creates a room once it has put its model into the room's document. */
  created: 'created',
  /**
   * Sent by a client that is in a room, to have the server delete the room. A server that deletes rooms for its clients
   * says so in the `room` message. Any other server ignores this message.
   */
  deleteRoom: 'delete-room',
  /** Sent by the server to every client of a room that it has deleted for one of them. It then ends their connections. */
  roomDeleted: 'room-deleted',
  /** Sent by the server to the client that asked it to delete a room, if the room is not deleted. */
  deleteFailed: 'delete-failed',
} as const;

/** A failed save: when the first of the failures in a row happened, and the code of the last error. */
export interface SaveFailure {
  /** When the first failure happened, as an ISO 8601 time. */
  since: string;
  /** The error's code, such as `ENOSPC`, or `error` for an error without a code. */
  code: string;
  /**
   * Why the room is not saved and what the people in it can do about that, in whole English sentences (Req 7.6). Left
   * out when only the person who runs the server can do something.
   */
  message?: string;
}

/** The `room` message. */
export interface RoomMessage {
  type: typeof MESSAGES.room;
  id: string;
  name: string;
  /** The room's generation. Left out while the room is being created. */
  generation?: string;
  /** Number of the last saved revision. It is 0 while the room is being created. */
  revision: number;
  /** The state vector of the document as last saved. */
  stateVector: StateVector;
  /** Set when the last save failed. */
  saveFailed?: SaveFailure;
  /**
   * True if the server deletes the room when a client that is in it asks for that (`MESSAGES.deleteRoom`). Left out by
   * a server that is set not to, and by a server that does not know the message.
   */
  deletable?: boolean;
}

/** The `saved` message. */
export interface SavedMessage {
  type: typeof MESSAGES.saved;
  generation: string;
  revision: number;
  /** The state vector of the document as saved. */
  stateVector: StateVector;
}

/** The `save-failed` message. */
export interface SaveFailedMessage extends SaveFailure {
  type: typeof MESSAGES.saveFailed;
}

/** The `created` message. */
export interface CreatedMessage {
  type: typeof MESSAGES.created;
  /** The state vector of the creating client's document once its model was in it. */
  stateVector: StateVector;
}

/** The `delete-room` message. */
export interface DeleteRoomMessage {
  type: typeof MESSAGES.deleteRoom;
  /**
   * The name that the person who deletes the room shows in the room. The server passes it on to everybody in the room,
   * unless it is no name by the rule of `isUserName`.
   */
  by?: string;
  /**
   * A whole number that the client chooses for this request, different from the number of each request that it sent
   * for the room before. The server repeats the number in the `delete-failed` message with which it answers the
   * request, so that a client which has asked more than once knows which of its requests the server could not do.
   */
  request?: number;
}

/** The `room-deleted` message. */
export interface RoomDeletedMessage {
  type: typeof MESSAGES.roomDeleted;
  /** The name that the person who deleted the room showed in the room. Left out if the server was given none. */
  by?: string;
}

/** The `delete-failed` message. */
export interface DeleteFailedMessage {
  type: typeof MESSAGES.deleteFailed;
  /** Why the room is not deleted, in whole English sentences, for the person who asked. */
  message: string;
  /**
   * The `request` of the `delete-room` message that this message answers. Left out if that message had none, or had a
   * value that is no whole number.
   */
  request?: number;
}

/** Returns whether a value is a state vector: an object of decimal client ids and clocks that are whole numbers. */
export function isStateVector(value: unknown): value is StateVector {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).every(([client, clock]) => /^\d+$/.test(client) && Number.isInteger(clock) && clock >= 0)
  );
}

/** Returns the JSON object in a message, or `undefined` if the message is not a JSON object with a string `type`. */
export function readMessage(payload: string): ({ type: string } & Record<string, unknown>) | undefined {
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const message = value as Record<string, unknown>;
  return typeof message.type === 'string' ? (message as { type: string } & Record<string, unknown>) : undefined;
}
