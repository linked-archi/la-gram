/**
 * What the desktop app does when its window's renderer goes or stops responding (Req 15.18, key design decision 76):
 * what its dialogs say, and when each is shown. A renderer goes when the system stops it, which Linux does to the
 * largest program when memory runs out; until this, the window was left blank, with nothing said.
 *
 * Without Electron in it, so it is tested under Node: `electron-main.ts` hands in the window's means.
 */

/** A message box, as `dialog.showMessageBox` takes it. */
export interface MessageBox {
  type: 'error' | 'warning';
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
}

/** How long a window stays unresponsive, after Electron says it is, before la-gram offers to reload it. */
export const UNRESPONSIVE_MS = 20_000;

/** The buttons of the dialog for a renderer gone. */
export const GONE_BUTTONS = ['Reload', 'Close'] as const;
/** The buttons of the dialog for a window not responding. */
export const UNRESPONSIVE_BUTTONS = ['Wait', 'Reload'] as const;

/** Why it went, by Electron's `RenderProcessGoneDetails.reason`; `killed` is said by platform. */
const WHY: Record<string, string> = {
  'abnormal-exit': 'It ended with an error.',
  crashed: 'It crashed.',
  oom: 'It ran out of memory.',
  'launch-failed': 'It could not start.',
  'integrity-failure': 'Its code failed an integrity check.',
  'memory-eviction': 'The system took its memory back.',
};

/** The dialog for a renderer gone, with *Reload* and *Close* — none for a clean exit. */
export function goneMessage(reason: string, platform: string): MessageBox | undefined {
  if (reason === 'clean-exit') return undefined;
  const why =
    reason === 'killed'
      ? platform === 'linux'
        ? 'The system stopped it. Linux usually does that when memory runs out, to the program using the most.'
        : 'The system stopped it.'
      : (WHY[reason] ?? `It stopped (${reason}).`);
  return {
    type: 'error',
    title: 'la-gram stopped',
    message: 'The la-gram window stopped working.',
    detail:
      `${why}\n\nChanges that were not saved are lost. History checkpoints are kept: open the model again to find ` +
      'them in the History tab.\n\nReload starts la-gram again with no model open.',
    buttons: [...GONE_BUTTONS],
    defaultId: 0,
    cancelId: 1,
  };
}

/** The dialog for a window not responding, with *Wait* and *Reload*. */
export function unresponsiveMessage(): MessageBox {
  return {
    type: 'warning',
    title: 'la-gram is not responding',
    message: 'The la-gram window is not responding.',
    detail:
      'It may still be working on a large model: Wait gives it time. Reload stops it and starts la-gram again with ' +
      'no model open. Changes that were not saved are then lost; History checkpoints are kept.',
    buttons: [...UNRESPONSIVE_BUTTONS],
    defaultId: 0,
    cancelId: 0,
  };
}

/** What the watch needs of the window. */
export interface WatchedWindow {
  /** Show a message box, closed as cancelled when `signal` aborts: the index of the button chosen. */
  ask(box: MessageBox, signal?: AbortSignal): Promise<number>;
  /** Load the page again, in a new renderer when the last one went. */
  reload(): void;
  /** Stop a hung renderer (`forcefullyCrashRenderer()`), so that a reload runs in a new one. */
  stop(): void;
  /** Close the window, its page gone: nothing is left to ask about unsaved changes. */
  close(): void;
  /** The main process's log. */
  log(message: string): void;
}

/**
 * The watch over one window's renderer (key design decision 76).
 * - **Gone**, but for a clean exit or a stop la-gram made: the reason and exit code logged, then *Reload* or *Close*
 *   asked. *Reload* opens no model: a model that took the renderer down cannot do it again by itself.
 * - **Unresponsive** still `delayMs` after Electron said so: *Wait* or *Reload* asked. The box closes when the window
 *   responds. *Wait* asks again after as long; *Reload* stops the renderer and reloads, saying nothing of the stop.
 */
export class RendererWatch {
  /** la-gram stopped the renderer itself: its going is not news. */
  private stopping = false;
  private hang?: { timer: ReturnType<typeof setTimeout>; abort: AbortController };

  constructor(
    private readonly window: WatchedWindow,
    private readonly platform: string,
    private readonly delayMs = UNRESPONSIVE_MS,
  ) {}

  async gone(details: { reason: string; exitCode: number }): Promise<void> {
    this.responsive();
    this.window.log(`[la-gram] The window's renderer is gone: ${details.reason}, exit code ${details.exitCode}`);
    if (this.stopping) {
      this.stopping = false;
      return;
    }
    const box = goneMessage(details.reason, this.platform);
    if (!box) return;
    if ((await this.window.ask(box)) === 0) this.window.reload();
    else this.window.close();
  }

  unresponsive(): void {
    if (this.hang) return;
    const abort = new AbortController();
    this.hang = { timer: setTimeout(() => void this.offer(abort), this.delayMs), abort };
  }

  responsive(): void {
    if (!this.hang) return;
    clearTimeout(this.hang.timer);
    this.hang.abort.abort();
    this.hang = undefined;
  }

  private async offer(abort: AbortController): Promise<void> {
    const choice = await this.window.ask(unresponsiveMessage(), abort.signal);
    // It responded, or went, while the box was up.
    if (abort.signal.aborted || this.hang?.abort !== abort) return;
    if (choice === 1) {
      this.hang = undefined;
      this.stopping = true;
      this.window.stop();
      this.window.reload();
    } else {
      this.hang.timer = setTimeout(() => void this.offer(abort), this.delayMs);
    }
  }
}
