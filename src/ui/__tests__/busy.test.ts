// @vitest-environment jsdom
/**
 * The loader while something large opens (Req 11.13): on the page before the work starts, saying what is opening;
 * gone after it, done or failed; one for loaders asked for together.
 *
 * The second group tests a loader that waits for something outside la-gram: its *Cancel* button, and the keys and
 * pastes that it keeps from the page under it (key design decision 152).
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { BusyIndicator } from '../busy.js';

afterEach(() => {
  document.body.innerHTML = '';
});

const overlay = () => document.querySelector<HTMLElement>('.la-busy');

describe('BusyIndicator', () => {
  it('is on the page, saying what opens, before the work starts — a frame later — and gone after it', async () => {
    const busy = new BusyIndicator();
    const seen: Array<string | null | undefined> = [];
    const result = await busy.while('Opening shop.trig…', () => {
      seen.push(overlay()?.querySelector('.la-busy-text')?.textContent);
      return 42;
    });
    expect(result).toBe(42);
    expect(seen).toEqual(['Opening shop.trig…']);
    expect(overlay()).toBeNull();
    expect(busy.shown).toBe(false);
  });

  it('read out as a status, its spinner hidden from assistive technology', async () => {
    const busy = new BusyIndicator();
    await busy.while('Opening…', () => {
      expect(overlay()!.getAttribute('role')).toBe('status');
      expect(overlay()!.querySelector('.la-busy-spinner')!.getAttribute('aria-hidden')).toBe('true');
    });
  });

  it('gone when the work fails too', async () => {
    const busy = new BusyIndicator();
    await expect(
      busy.while('Opening…', () => {
        throw new Error('not RDF');
      }),
    ).rejects.toThrow('not RDF');
    expect(overlay()).toBeNull();
  });

  it('one loader for several at once, saying the latest, gone when the last is done', async () => {
    const busy = new BusyIndicator();
    await busy.while('Opening shop.trig…', async () => {
      await busy.while('Opening Landscape (3,000 shapes)…', () => {
        expect(document.querySelectorAll('.la-busy')).toHaveLength(1);
        expect(overlay()!.textContent).toBe('Opening Landscape (3,000 shapes)…');
      });
      expect(overlay()).not.toBeNull();
    });
    expect(overlay()).toBeNull();
  });
});

describe('a loader that is open until it is closed', () => {
  const cancel = () => overlay()?.querySelector<HTMLButtonElement>('.la-button') ?? null;
  /** Presses a key where the focus is, and returns the event. */
  const press = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };
  /** Adds a text field to the page, inside `parent`, and gives it the focus. */
  const focusedField = (parent: ParentNode = document.body): HTMLInputElement => {
    const field = document.createElement('input');
    parent.append(field);
    field.focus();
    return field;
  };

  it('covers the page and says what it is told, until it is closed', () => {
    const loader = new BusyIndicator().show('Joining the room…');
    expect(overlay()!.textContent).toBe('Joining the room…');
    loader.say('The server has not answered yet.');
    expect(overlay()!.textContent).toBe('The server has not answered yet.');
    loader.close();
    expect(overlay()).toBeNull();
    loader.close();
    expect(overlay()).toBeNull();
  });

  it('calls the caller at a click on Cancel and at Escape, and stays until the caller closes it', () => {
    const onCancel = vi.fn();
    const loader = new BusyIndicator().show('Joining the room…', { onCancel });
    cancel()!.click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    press('Escape');
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(overlay()).not.toBeNull();
    loader.close();
    press('Escape');
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('has no Cancel unless the caller offers it, nor once the caller takes it away', () => {
    const busy = new BusyIndicator();
    const plain = busy.show('Opening shop.trig…');
    expect(cancel()).toBeNull();
    plain.close();
    const onCancel = vi.fn();
    const loader = busy.show('Joining the room…', { onCancel });
    loader.removeCancel();
    expect(cancel()).toBeNull();
    press('Escape');
    expect(onCancel).not.toHaveBeenCalled();
    loader.close();
  });

  it('keeps keys, cuts and pastes from the page while it is open', () => {
    focusedField();
    const heard: string[] = [];
    const listening = new AbortController();
    for (const type of ['keydown', 'cut', 'paste']) document.addEventListener(type, () => heard.push(type), { signal: listening.signal });
    const act = () => {
      press('Delete');
      for (const type of ['cut', 'paste']) document.activeElement!.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    };
    const loader = new BusyIndicator().show('Joining the room…');
    act();
    expect(heard).toEqual([]);
    // The focus would move to something under the loader.
    expect(press('Tab').defaultPrevented).toBe(true);
    loader.close();
    act();
    expect(heard).toEqual(['keydown', 'cut', 'paste']);
    expect(press('Tab').defaultPrevented).toBe(false);
    listening.abort();
  });

  it('gives Cancel the focus, and gives it back to the field that had it, in a web component too', () => {
    const busy = new BusyIndicator();
    const host = document.createElement('div');
    document.body.append(host);
    const inside = focusedField(host.attachShadow({ mode: 'open' }));
    const loader = busy.show('Joining the room…', { onCancel: () => undefined });
    expect(document.activeElement).toBe(cancel());
    loader.removeCancel();
    loader.close();
    expect(host.shadowRoot!.activeElement).toBe(inside);
  });

  it('leaves the focus and the keys to a dialog that opens over it', () => {
    focusedField();
    const loader = new BusyIndicator().show('Joining the room…', { onCancel: () => undefined });
    const dialog = document.createElement('div');
    dialog.className = 'la-dialog';
    document.body.append(dialog);
    const answer = focusedField(dialog);
    const heard = vi.fn();
    answer.addEventListener('keydown', heard);
    press('Enter');
    expect(heard).toHaveBeenCalledTimes(1);
    loader.close();
    expect(document.activeElement).toBe(answer);
  });

  it('shows the loader that opened last, and the one before it again once that is closed', () => {
    const busy = new BusyIndicator();
    const joining = busy.show('Joining the room…', { onCancel: () => undefined });
    const opening = busy.show('Opening Landscape (3,000 shapes)…');
    expect(document.querySelectorAll('.la-busy')).toHaveLength(1);
    expect(overlay()!.textContent).toBe('Opening Landscape (3,000 shapes)…');
    expect(cancel()).toBeNull();
    // What a loader behind the last one says is shown when its turn comes.
    joining.say('The server has not answered yet.');
    expect(overlay()!.textContent).toBe('Opening Landscape (3,000 shapes)…');
    opening.close();
    expect(overlay()!.querySelector('.la-busy-text')!.textContent).toBe('The server has not answered yet.');
    expect(cancel()).not.toBeNull();
    joining.close();
    expect(overlay()).toBeNull();
  });
});
