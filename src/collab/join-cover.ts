/**
 * Covers la-gram's window while it joins a room, so that nobody edits a model that the room's model is about to replace
 * (key design decision 152).
 */

import type { Loader, LoaderOptions } from '../ui/busy.js';

/** Wait for the server's answer, in milliseconds, after which the cover says that there is none yet. */
export const NO_ANSWER_AFTER_MS = 5_000;

const JOINING = 'Joining the room…';

/** The cover of a window that is joining a room. */
export interface JoinCover {
  /** Called when the server has accepted the window. */
  answered(): void;
  /** Called when the room's model has replaced the window's. The window can no longer go back, so *Cancel* goes away. */
  replaced(): void;
  /** Uncovers the window. Calling it again does nothing. */
  close(): void;
}

/**
 * Covers the window until {@link JoinCover.close} is called. After {@link NO_ANSWER_AFTER_MS} without an answer, the
 * cover says so and names the server. It waits on, because a server that restarts takes as long as it takes.
 *
 * @param cover Covers the window with a loader (`MountedUi.cover`).
 * @param cancel Called when the user cancels.
 */
export function coverWhileJoining(
  cover: (message: string, options: LoaderOptions) => Loader,
  serverUrl: string,
  cancel: () => void,
): JoinCover {
  const loader = cover(JOINING, { onCancel: cancel });
  const timer = setTimeout(() => loader.say(`The server at ${serverUrl} has not answered yet.`), NO_ANSWER_AFTER_MS);
  const answered = (): void => {
    clearTimeout(timer);
    loader.say(JOINING);
  };
  return {
    answered,
    replaced: () => {
      answered();
      loader.removeCancel();
    },
    close: () => {
      clearTimeout(timer);
      loader.close();
    },
  };
}
