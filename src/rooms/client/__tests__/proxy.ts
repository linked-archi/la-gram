/**
 * A proxy between room clients and a collaboration server, for the tests of a connection that is cut, refused or slow,
 * and of a server that takes no large message.
 * It passes on the bytes of each TCP connection, so the clients and the server speak as they do without it.
 */
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

/** A proxy that {@link startProxy} started. */
export interface TestProxy {
  /** The address that a client gives as the server's. */
  url: string;
  /** Returns what the server has sent through the proxy, as text with one character for each byte. */
  heard(): string;
  /**
   * Ends the clients' connections and leaves the server's side of them open, as when a computer loses its network, so
   * that the server does not notice.
   */
  cut(): void;
  /**
   * Ends the server's side of the connections that {@link cut} left open, so that the server notices that they have
   * ended.
   */
  notice(): void;
  /**
   * Does what {@link cut} does, and refuses every new connection until {@link unblock} is called, so that a client stays
   * without a connection for as long as a test needs.
   */
  block(): void;
  unblock(): void;
  /**
   * Keeps what the clients send from now on until {@link release} is called. The proxy still passes on what the server
   * sends, so a test can make a client's change reach the server after another client's.
   */
  hold(): void;
  /**
   * Does what {@link hold} does for the connections that are open now, and passes on what a client sends over a
   * connection that it opens later. With {@link cut}, a test can make what a client sent over a connection that it
   * has lost reach the server after the client has connected again.
   */
  holdOpen(): void;
  /**
   * Returns whether the proxy holds back a message of a client that has `text` in it. A message takes a moment to reach
   * the proxy, so a test waits for this before it cuts the connection over which the client sent the message.
   */
  holds(text: string): boolean;
  release(): void;
  /**
   * Closes the connection of a client that sends more than `bytes` at once from now on, with the code by which a server
   * says that a message is too large for it (1009). The server does not get the message. `undefined` ends the limit.
   */
  limit(bytes: number | undefined): void;
  /** Returns how many connections the clients have opened so far. */
  connections(): number;
  /** Ends every connection and stops the proxy. */
  close(): void;
}

/**
 * Returns what the WebSocket frames in `data` carry, as text with one character for each byte. A client sends each
 * frame masked: every byte of what the frame carries is combined with one of four bytes that the frame gives (RFC 6455,
 * section 5.3). Returns what it could read if `data` ends in the middle of a frame.
 */
function carriedBy(data: Buffer): string {
  let text = '';
  for (let at = 0; at + 2 <= data.length; ) {
    const second = data[at + 1]!;
    let length = second & 0x7f;
    at += 2;
    if (length === 126) {
      if (at + 2 > data.length) break;
      length = data.readUInt16BE(at);
      at += 2;
    } else if (length === 127) {
      if (at + 8 > data.length) break;
      length = Number(data.readBigUInt64BE(at));
      at += 8;
    }
    const mask = (second & 0x80) !== 0 ? data.subarray(at, at + 4) : undefined;
    if (mask) at += 4;
    const carried = Buffer.from(data.subarray(at, at + length));
    if (mask?.length === 4) carried.forEach((byte, index) => (carried[index] = byte ^ mask[index % 4]!));
    text += carried.toString('latin1');
    at += length;
  }
  return text;
}

/** Starts a proxy in front of the server on `port` of this computer. */
export async function startProxy(port: number): Promise<TestProxy> {
  const sockets = new Set<Socket>();
  /** The clients' connections, each with the server's side of it. */
  const clients = new Map<Socket, Socket>();
  /** The server's sides of the connections that `cut` has ended for the clients. */
  const unnoticed = new Set<Socket>();
  let heard = '';
  let connections = 0;
  let blocked = false;
  let most: number | undefined;
  /** What the clients have sent since `hold`, oldest first. `undefined` while the proxy holds nothing back. */
  let held: Array<{ data: Buffer; send: () => void }> | undefined;
  /** The clients' connections whose data the proxy holds back. `undefined` if it holds back the data of every one. */
  let only: Set<Socket> | undefined;
  const cut = (): void => {
    for (const [client, server] of clients) {
      client.destroy();
      unnoticed.add(server);
    }
    clients.clear();
  };
  const proxy = createServer((client) => {
    connections++;
    if (blocked) {
      client.destroy();
      return;
    }
    const server = connect(port, '127.0.0.1');
    for (const socket of [client, server]) {
      sockets.add(socket);
      socket.on('error', () => undefined);
      socket.on('close', () => sockets.delete(socket));
    }
    clients.set(client, server);
    client.on('data', (data) => {
      if (most !== undefined && data.length > most) {
        // A WebSocket frame that closes the connection: its kind, its length, and the code 1009 in two bytes.
        client.end(Buffer.from([0x88, 2, 1009 >> 8, 1009 & 0xff]));
        clients.delete(client);
        server.destroy();
        return;
      }
      if (held && (!only || only.has(client))) held.push({ data, send: () => server.write(data) });
      else server.write(data);
    });
    server.on('data', (data) => {
      heard += data.toString('latin1');
      if (!client.destroyed) client.write(data);
    });
    server.on('close', () => client.destroy());
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  return {
    url: `ws://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
    heard: () => heard,
    cut,
    notice: () => {
      for (const server of unnoticed) server.destroy();
      unnoticed.clear();
    },
    block: () => {
      blocked = true;
      cut();
    },
    unblock: () => {
      blocked = false;
    },
    hold: () => {
      held ??= [];
    },
    holdOpen: () => {
      held ??= [];
      only = new Set(clients.keys());
    },
    holds: (text) => (held ?? []).some(({ data }) => carriedBy(data).includes(text)),
    release: () => {
      const waiting = held ?? [];
      held = undefined;
      only = undefined;
      for (const { send } of waiting) send();
    },
    limit: (bytes) => {
      most = bytes;
    },
    connections: () => connections,
    close: () => {
      for (const socket of sockets) socket.destroy();
      proxy.close();
    },
  };
}
