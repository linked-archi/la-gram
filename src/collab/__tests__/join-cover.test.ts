/**
 * Tests what the cover of a window that joins a room says, and until when it offers *Cancel* (key design decision 152).
 * The loader is a stand-in that records what it is told. The real one is tested in `src/ui/__tests__/busy.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoaderOptions } from '../../ui/busy.js';
import { coverWhileJoining, NO_ANSWER_AFTER_MS } from '../join-cover.js';

const JOINING = 'Joining the room…';
const NO_ANSWER = 'The server at ws://localhost:1234 has not answered yet.';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Covers a window that joins. `says` is what the loader shows, or `undefined` once it is closed. */
function joining() {
  const loader: { says?: string; cancel?: LoaderOptions['onCancel'] } = {};
  const cancelled = vi.fn();
  const cover = coverWhileJoining(
    (message, { onCancel }) => {
      loader.says = message;
      loader.cancel = onCancel;
      return {
        say: (next) => (loader.says = next),
        removeCancel: () => delete loader.cancel,
        close: () => delete loader.says,
      };
    },
    'ws://localhost:1234',
    cancelled,
  );
  return { loader, cancelled, cover };
}

describe('the cover of a window that joins a room', () => {
  it('names the server if it has not answered after 5 seconds, and waits on', () => {
    const { loader, cover } = joining();
    expect(NO_ANSWER_AFTER_MS).toBe(5_000);
    vi.advanceTimersByTime(4_999);
    expect(loader.says).toBe(JOINING);
    vi.advanceTimersByTime(1);
    expect(loader.says).toBe(NO_ANSWER);
    vi.advanceTimersByTime(60_000);
    expect(loader.says).toBe(NO_ANSWER);
    // The server answers after all.
    cover.answered();
    expect(loader.says).toBe(JOINING);
  });

  it('does not say that the server has not answered once it has', () => {
    const { loader, cover } = joining();
    cover.answered();
    vi.advanceTimersByTime(60_000);
    expect(loader.says).toBe(JOINING);
  });

  it('offers Cancel until the room’s model has replaced the window’s', () => {
    const { loader, cancelled, cover } = joining();
    loader.cancel!();
    expect(cancelled).toHaveBeenCalledTimes(1);
    cover.answered();
    expect(loader.cancel).toBeDefined();
    cover.replaced();
    expect(loader.cancel).toBeUndefined();
    expect(loader.says).toBe(JOINING);
  });

  it('is gone for good once it is closed', () => {
    const { loader, cover } = joining();
    cover.close();
    vi.advanceTimersByTime(60_000);
    expect(loader.says).toBeUndefined();
  });
});
