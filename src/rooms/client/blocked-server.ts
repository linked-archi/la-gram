/**
 * Finds out when the browser does not let a page connect to the server of a room (key design decision 168).
 *
 * A page cannot ask beforehand. It has to try, and the browser refuses in one of two ways:
 *
 * - `new WebSocket` throws an error. Chrome does this on an `https:` page for a server on another computer whose
 *   address starts with `ws://`.
 * - The browser sends the page the event `securitypolicyviolation`, and the socket never opens. This happens when the
 *   page's Content-Security-Policy does not allow the server.
 *
 * Hocuspocus's provider reports neither, and tries again and again. Without this module a client would wait for ever.
 */
import { REFUSALS, type Refusal } from '../protocol.js';

/** A watch over the connections that one client tries to make. */
export interface ConnectionWatch {
  /** The WebSocket class for the provider: the platform's own, which tells the watch when its constructor throws. */
  readonly WebSocket: typeof WebSocket;
  /** Ends the watch. */
  stop(): void;
}

/** Returns whether `blocked`, the address in a browser's event, is the address of the server at `serverUrl`. */
function isServer(blocked: string, serverUrl: string): boolean {
  const server = new URL(serverUrl);
  const pathOf = (url: URL): string => url.pathname.replace(/\/+$/, '');
  try {
    // The scheme is not compared. The standard has the browser report `ws://` as `http://`, and Chrome reports `ws://`.
    const url = new URL(blocked);
    return url.host === server.host && pathOf(url) === pathOf(server);
  } catch {
    // A browser may also report the scheme alone.
    return `${blocked}:` === server.protocol;
  }
}

/**
 * Calls `onBlocked` each time the browser does not let the page connect to the server at `serverUrl`. The message of
 * the refusal has the browser's reason. In Node.js, where there is no page, only an error of the `WebSocket`
 * constructor calls it.
 */
export function watchConnections(serverUrl: string, onBlocked: (refusal: Refusal) => void): ConnectionWatch {
  const blocked = (reason: string): void => {
    onBlocked({ code: REFUSALS.serverBlocked, message: `The browser does not let this page connect to ${serverUrl}. ${reason}` });
  };
  class WatchedWebSocket extends WebSocket {
    constructor(...args: ConstructorParameters<typeof WebSocket>) {
      try {
        super(...args);
      } catch (err) {
        blocked(err instanceof Error ? err.message : String(err));
        throw err;
      }
    }
  }
  const onViolation = (event: SecurityPolicyViolationEvent): void => {
    // A policy that is only tried out reports what it would stop, and stops nothing.
    if (event.disposition !== 'enforce' || event.effectiveDirective !== 'connect-src') return;
    if (!isServer(event.blockedURI, serverUrl)) return;
    blocked("The site's Content-Security-Policy does not allow it. Whoever runs the site can add the server to connect-src.");
  };
  globalThis.addEventListener?.('securitypolicyviolation', onViolation);
  return {
    WebSocket: WatchedWebSocket,
    stop: () => globalThis.removeEventListener?.('securitypolicyviolation', onViolation),
  };
}
