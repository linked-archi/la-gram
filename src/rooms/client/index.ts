/**
 * The room client as other programs get it: what the npm package `@linked.archi/rooms-client` exports (key design
 * decision 166).
 *
 * A program that has its model in a store of the kernel creates or joins a room with {@link joinRoom}. la-gram's
 * window takes rooms from this module alone, so what others install is what la-gram itself runs on.
 * `src/rooms/__tests__/room-boundary.test.ts` checks that.
 *
 * The binding, the names of the shared maps and the messages are left out on purpose. The client and the server write
 * a room's document with them. A program that wrote into the document by itself would go around the rules that keep a
 * relationship whole when two people change it at the same moment.
 */

export { DeleteRoomError, isServerUrl, joinRoom } from './room-connection.js';
export type {
  OwnPresence,
  PresenceState,
  RoomChanges,
  RoomConnection,
  RoomConnectionOptions,
  RoomInfo,
  RoomPeer,
  RoomRefusal,
  RoomRevision,
  RoomStatus,
} from './room-connection.js';
export type { Collision, CollisionAct, CollisionSubject, CollisionSubjectKind } from './collisions.js';
export { INTENTS, MAX_ROOM_NAME, PROTOCOL, REFUSALS, isRoomId, isRoomName, newRoomId } from '../protocol.js';
export type { Refusal, RefusalCode, RoomIntent, SaveFailure } from '../protocol.js';
