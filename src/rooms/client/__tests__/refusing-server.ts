/**
 * A server that refuses every client, for the tests of what a client and a window do after a refusal. It refuses with
 * whatever a test gives it, so a test can have a reason that la-gram's own server does not have, such as one of a later
 * version.
 */
import { Server } from '@hocuspocus/server';
import type { RoomToken } from '../../protocol.js';

/** A server that {@link startRefusingServer} started. */
export interface RefusingServer {
  /** The address that a client gives as the server's. */
  url: string;
  /** What each client said about itself when it asked to be let in, oldest first. */
  tokens: RoomToken[];
  stop(): Promise<void>;
}

/** Starts a server on `port`, or on a free port, that sends every client `refusal` as the reason for refusing it. */
export async function startRefusingServer(refusal: Record<string, unknown>, port = 0): Promise<RefusingServer> {
  const tokens: RoomToken[] = [];
  const server = new Server({
    port,
    address: '127.0.0.1',
    quiet: true,
    stopOnSignals: false,
    async onAuthenticate({ token }) {
      tokens.push(JSON.parse(token) as RoomToken);
      throw Object.assign(new Error('refused'), { reason: JSON.stringify(refusal) });
    },
  });
  await server.listen();
  return { url: `ws://127.0.0.1:${server.address.port}`, tokens, stop: () => server.destroy() };
}
