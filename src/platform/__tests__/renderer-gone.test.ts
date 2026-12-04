/**
 * The desktop app's watch over its window's renderer (Req 15.18, key design decision 76): what it says when the
 * renderer goes — killed by the system when memory runs out, crashed — and when the window stops responding, and what
 * each choice does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goneMessage, RendererWatch, unresponsiveMessage, UNRESPONSIVE_MS, type MessageBox } from '../renderer-gone.js';

/** A window whose message boxes are answered by `answers`, in turn; and what was done to it. */
function window(...answers: number[]) {
  const asked: Array<{ box: MessageBox; signal?: AbortSignal }> = [];
  const done: string[] = [];
  const pending: Array<() => void> = [];
  return {
    asked,
    done,
    /** Close the boxes still open, as a choice would: the next answer. */
    answer: () => pending.splice(0).forEach((resolve) => resolve()),
    window: {
      ask: (box: MessageBox, signal?: AbortSignal) =>
        new Promise<number>((resolve) => {
          asked.push({ box, signal });
          const choice = answers.shift() ?? box.cancelId;
          // A box closed by its signal answers as cancelled, as Electron's does.
          signal?.addEventListener('abort', () => resolve(box.cancelId));
          pending.push(() => resolve(choice));
        }),
      reload: () => done.push('reload'),
      stop: () => done.push('stop'),
      close: () => done.push('close'),
      log: (message: string) => done.push(message),
    },
  };
}

describe('the dialog for a renderer gone', () => {
  it('says why, by the reason, what is lost and what is kept, with Reload and Close', () => {
    const killed = goneMessage('killed', 'linux')!;
    expect(killed).toMatchObject({ type: 'error', title: 'la-gram stopped', buttons: ['Reload', 'Close'], defaultId: 0, cancelId: 1 });
    expect(killed.detail).toContain('Linux usually does that when memory runs out');
    expect(killed.detail).toContain('Changes that were not saved are lost. History checkpoints are kept');
    expect(killed.detail).toContain('Reload starts la-gram again with no model open.');
    // Only Linux is said to do it for memory.
    expect(goneMessage('killed', 'darwin')!.detail).not.toContain('memory');
    expect(goneMessage('oom', 'win32')!.detail).toMatch(/^It ran out of memory\./);
    expect(goneMessage('crashed', 'linux')!.detail).toMatch(/^It crashed\./);
    expect(goneMessage('something-new', 'linux')!.detail).toMatch(/^It stopped \(something-new\)\./);
  });

  it('is not shown for a clean exit', () => {
    expect(goneMessage('clean-exit', 'linux')).toBeUndefined();
  });
});

describe('the watch over the renderer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('logs a renderer gone, asks, and reloads or closes as told', async () => {
    const reloads = window(0);
    const gone = new RendererWatch(reloads.window, 'linux').gone({ reason: 'killed', exitCode: 9 });
    reloads.answer();
    await gone;
    expect(reloads.asked.map((a) => a.box.title)).toEqual(['la-gram stopped']);
    expect(reloads.done).toEqual(["[la-gram] The window's renderer is gone: killed, exit code 9", 'reload']);

    const closes = window(1);
    const closing = new RendererWatch(closes.window, 'linux').gone({ reason: 'crashed', exitCode: 139 });
    closes.answer();
    await closing;
    expect(closes.done.at(-1)).toBe('close');
  });

  it('says nothing of a clean exit but the log', async () => {
    const w = window();
    await new RendererWatch(w.window, 'linux').gone({ reason: 'clean-exit', exitCode: 0 });
    expect(w.asked).toEqual([]);
    expect(w.done).toEqual(["[la-gram] The window's renderer is gone: clean-exit, exit code 0"]);
  });

  it(`asks Wait or Reload once the window has not responded for ${UNRESPONSIVE_MS / 1000} s, and not if it responds first`, () => {
    const w = window();
    const watch = new RendererWatch(w.window, 'linux');
    watch.unresponsive();
    vi.advanceTimersByTime(UNRESPONSIVE_MS - 1);
    watch.responsive();
    vi.advanceTimersByTime(UNRESPONSIVE_MS);
    expect(w.asked).toEqual([]);

    watch.unresponsive();
    // Electron says so again while it is: one box.
    watch.unresponsive();
    vi.advanceTimersByTime(UNRESPONSIVE_MS);
    expect(w.asked.map((a) => a.box)).toEqual([unresponsiveMessage()]);
    expect(w.asked[0]!.box.buttons).toEqual(['Wait', 'Reload']);
  });

  it('closes the box when the window responds, and does nothing more', async () => {
    const w = window(1);
    const watch = new RendererWatch(w.window, 'linux');
    watch.unresponsive();
    vi.advanceTimersByTime(UNRESPONSIVE_MS);
    expect(w.asked[0]!.signal!.aborted).toBe(false);
    watch.responsive();
    expect(w.asked[0]!.signal!.aborted).toBe(true);
    await vi.runAllTimersAsync();
    expect(w.done).toEqual([]);
  });

  it('on Reload stops the renderer and reloads, then says nothing of the stop', async () => {
    const w = window(1);
    const watch = new RendererWatch(w.window, 'linux');
    watch.unresponsive();
    vi.advanceTimersByTime(UNRESPONSIVE_MS);
    w.answer();
    await vi.runAllTimersAsync();
    expect(w.done).toEqual(['stop', 'reload']);
    // The stop takes the renderer down: logged, not asked about.
    await watch.gone({ reason: 'killed', exitCode: 9 });
    expect(w.asked).toHaveLength(1);
    expect(w.done.at(-1)).toBe("[la-gram] The window's renderer is gone: killed, exit code 9");
    // A renderer that goes later is asked about again.
    const later = watch.gone({ reason: 'oom', exitCode: 0 });
    w.answer();
    await later;
    expect(w.asked.map((a) => a.box.title)).toEqual(['la-gram is not responding', 'la-gram stopped']);
  });

  it('on Wait asks again if the window still has not responded', async () => {
    const w = window(0, 0);
    const watch = new RendererWatch(w.window, 'linux');
    watch.unresponsive();
    vi.advanceTimersByTime(UNRESPONSIVE_MS);
    w.answer();
    await vi.advanceTimersByTimeAsync(UNRESPONSIVE_MS);
    expect(w.asked).toHaveLength(2);
    w.answer();
    watch.responsive();
    await vi.advanceTimersByTimeAsync(UNRESPONSIVE_MS * 2);
    expect(w.asked).toHaveLength(2);
    expect(w.done).toEqual([]);
  });
});
