/**
 * A loader while something large opens (Req 11.13): a spinner and what is opening, over the workspace.
 *
 * Opening a model, or drawing a large view, holds the page's main thread for up to seconds, and the browser paints
 * nothing meanwhile. So the loader is put on the page and painted first ({@link nextPaint}), and the work starts
 * after. Its spinner turns by a CSS animation of `transform`, which the browser runs off the main thread, so it keeps
 * turning while the work holds it. It fades in after a quarter of a second, also off the main thread, so a quick open
 * never flashes it.
 *
 * The loader covers the page, so nothing under it can be clicked. It also keeps la-gram's keyboard shortcuts and
 * pastes from acting on what it covers. A loader can offer *Cancel*, for work that waits for something outside
 * la-gram, such as a server.
 */

/** Wait until what is on the page now has been painted: the next frame, then past it. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });
}

/** Options for {@link BusyIndicator.show}. */
export interface LoaderOptions {
  /**
   * Called when the user clicks *Cancel* or presses Escape. The loader stays until {@link Loader.close} is called. If
   * left out, the loader has no *Cancel* button.
   */
  onCancel?: () => void;
}

/** An open loader. */
export interface Loader {
  /** Changes what the loader says. */
  say(message: string): void;
  /** Takes the *Cancel* button away, because the work can no longer be stopped. */
  removeCancel(): void;
  /** Closes the loader. The page stays covered while another loader is open. Calling it again does nothing. */
  close(): void;
}

/** The events that would act on what a loader covers. */
const HELD_EVENTS = ['keydown', 'cut', 'paste'] as const;

/** Returns the element that has the focus, also inside a web component, or `undefined` if the page itself has it. */
function focusedIn(doc: Document): HTMLElement | undefined {
  let active: Element | null = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active instanceof HTMLElement && active !== doc.body ? active : undefined;
}

export class BusyIndicator {
  /** The open loaders, in the order in which they were opened. The page shows the last one. */
  private readonly loaders: Array<{ message: string; onCancel?: () => void }> = [];
  private overlay: HTMLElement | undefined;
  /** The element that had the focus before *Cancel* took it. */
  private focusedBefore: HTMLElement | undefined;

  constructor(private readonly doc: Document = document) {}

  /** Whether it is shown. */
  get shown(): boolean {
    return this.overlay !== undefined;
  }

  /**
   * Run `work` under the loader, saying `message`: shown and painted first, gone once the work is done or failed.
   * Loaders asked for while one is shown share it, which says the latest message.
   */
  async while<T>(message: string, work: () => T | Promise<T>): Promise<T> {
    const loader = this.show(message);
    try {
      await nextPaint();
      return await work();
    } finally {
      loader.close();
    }
  }

  /**
   * Covers the page with a loader that says `message`, until the returned loader is closed. Loaders that are open at
   * the same time share one cover, which shows the one that was opened last.
   */
  show(message: string, options: LoaderOptions = {}): Loader {
    const own = { message, ...options };
    this.loaders.push(own);
    this.render();
    return {
      say: (next) => {
        own.message = next;
        this.render();
      },
      removeCancel: () => {
        delete own.onCancel;
        this.render();
      },
      close: () => {
        const at = this.loaders.indexOf(own);
        if (at < 0) return;
        this.loaders.splice(at, 1);
        this.render();
      },
    };
  }

  private render(): void {
    const loader = this.loaders.at(-1);
    if (!loader) {
      this.uncover();
      return;
    }
    const overlay = (this.overlay ??= this.cover());
    overlay.querySelector('.la-busy-text')!.textContent = loader.message;
    const button = overlay.querySelector<HTMLElement>('.la-button');
    if (!loader.onCancel) button?.remove();
    else if (!button) this.offerCancel(overlay);
  }

  private cover(): HTMLElement {
    const overlay = this.doc.createElement('div');
    overlay.className = 'la-busy';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    const card = this.doc.createElement('div');
    card.className = 'la-busy-card';
    const spinner = this.doc.createElement('span');
    spinner.className = 'la-busy-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const text = this.doc.createElement('span');
    text.className = 'la-busy-text';
    card.append(spinner, text);
    overlay.append(card);
    this.doc.body.append(overlay);
    // Listening on the window, before the event goes down to the page, comes before every shortcut of la-gram's.
    for (const type of HELD_EVENTS) this.doc.defaultView?.addEventListener(type, this.hold, true);
    return overlay;
  }

  private uncover(): void {
    for (const type of HELD_EVENTS) this.doc.defaultView?.removeEventListener(type, this.hold, true);
    this.overlay?.remove();
    this.overlay = undefined;
    const focused = this.focusedBefore;
    this.focusedBefore = undefined;
    // Give the focus back, unless something else has taken it meanwhile, such as a dialog.
    if (focused?.isConnected && !focusedIn(this.doc)) focused.focus({ preventScroll: true });
  }

  /** Adds *Cancel* and gives it the focus, so that what is typed does not go into a field that the loader covers. */
  private offerCancel(overlay: HTMLElement): void {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = 'la-button';
    button.textContent = 'Cancel';
    button.addEventListener('click', () => this.loaders.at(-1)?.onCancel?.());
    overlay.querySelector('.la-busy-card')!.append(button);
    this.focusedBefore ??= focusedIn(this.doc);
    button.focus();
  }

  /** Keeps an event from la-gram while the page is covered. A dialog that is open over the loader still gets it. */
  private readonly hold = (event: Event): void => {
    if (this.doc.querySelector('.la-dialog')) return;
    event.stopPropagation();
    if (event.type !== 'keydown') return;
    const { key } = event as KeyboardEvent;
    if (key === 'Escape') this.loaders.at(-1)?.onCancel?.();
    // The focus must not move to something that the loader covers.
    if (key === 'Tab') event.preventDefault();
  };
}
