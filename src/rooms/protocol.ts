/**
 * What the room client and the collaboration server must agree on, in one module that both import (key design
 * decision 138). A value declared on each side could differ between them: with two names for the shared map, for
 * example, the server would save every room as empty.
 *
 * `__tests__/room-boundary.test.ts` checks that no module of the client or the server declares these values again.
 */

/** Name of the `Y.Map` that holds a room's model: one entry per triple, keyed by its N-Triples line. */
export const TRIPLES_MAP = 'triples';
