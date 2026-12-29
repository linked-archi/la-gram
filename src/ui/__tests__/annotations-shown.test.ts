// @vitest-environment jsdom
/**
 * Which of a model's overlays a person sees (`annotations-shown.ts`): the *Annotations* switch and the tick of each
 * overlay together, and what the browser remembers of them (AL-3, Req 3.51).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  annotationsSeen,
  annotationsSwitched,
  overlayTicked,
  overlaysSeen,
  rememberAnnotationsSeen,
  type AnnotationsSeen,
} from '../annotations-shown.js';

const ALL = ['board', 'review', 'workshop'];
const START: AnnotationsSeen = { on: true, hidden: new Set() };
const shown = (seen: AnnotationsSeen, overlays = ALL) => overlaysSeen(seen, overlays);

describe('the Annotations switch and the ticks of several overlays (Req 3.51)', () => {
  it('hides the overlay whose tick is cleared, and the switch brings back only those that were shown', () => {
    const cleared = overlayTicked(START, ALL, 'board', false);
    expect(shown(cleared)).toEqual(['review', 'workshop']);
    const off = annotationsSwitched(cleared, ALL, false);
    expect(shown(off)).toEqual([]);
    expect(shown(annotationsSwitched(off, ALL, true))).toEqual(['review', 'workshop']);
    expect(shown(overlayTicked(cleared, ALL, 'board', true))).toEqual(ALL);
  });

  it('shows one overlay alone when it is ticked while none is shown', () => {
    const alone = overlayTicked(annotationsSwitched(START, ALL, false), ALL, 'review', true);
    expect([alone.on, shown(alone)]).toEqual([true, ['review']]);
    expect(shown(annotationsSwitched(annotationsSwitched(alone, ALL, false), ALL, true))).toEqual(['review']);
  });

  it('switches the annotations off when the last tick is cleared, and the switch brings that overlay back', () => {
    const last = ['board', 'review'].reduce((seen, overlay) => overlayTicked(seen, ALL, overlay, false), START);
    const none = overlayTicked(last, ALL, 'workshop', false);
    expect([none.on, shown(none)]).toEqual([false, []]);
    expect(shown(annotationsSwitched(none, ALL, true))).toEqual(['workshop']);
  });

  it('shows all of a model’s overlays when the switch is pressed while each of them is hidden by its tick', () => {
    // The overlay that was shown has been deleted, so only hidden ones are left. Those of other models stay hidden.
    const seen: AnnotationsSeen = { on: true, hidden: new Set(['board', 'review', 'of another model']) };
    expect(shown(seen, ['board', 'review'])).toEqual([]);
    const pressed = annotationsSwitched(seen, ['board', 'review'], true);
    expect(shown(pressed, ['board', 'review'])).toEqual(['board', 'review']);
    expect([...pressed.hidden]).toEqual(['of another model']);
  });

  it('shows an overlay that is new to this browser, and changes nothing for a tick that is given already', () => {
    const cleared = overlayTicked(START, ALL, 'board', false);
    expect(shown(cleared, [...ALL, 'security'])).toEqual(['review', 'workshop', 'security']);
    expect(overlayTicked(cleared, ALL, 'review', true)).toBe(cleared);
    expect(overlayTicked(cleared, ALL, 'board', false)).toBe(cleared);
  });
});

describe('what the browser remembers of the overlays shown (Req 3.51)', () => {
  const KEY = 'la-gram:canvas-annotations-hidden';
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows every overlay when it remembers nothing, or something that it cannot read', () => {
    expect(annotationsSeen()).toEqual({ on: true, hidden: new Set() });
    for (const kept of ['not JSON', '{"board":true}', 'null']) {
      localStorage.setItem(KEY, kept);
      expect(annotationsSeen()).toEqual({ on: true, hidden: new Set() });
    }
    localStorage.setItem(KEY, '["board", 7]');
    expect([...annotationsSeen().hidden]).toEqual(['board']);
  });

  it('gives back the switch and the hidden overlays', () => {
    rememberAnnotationsSeen({ on: false, hidden: new Set(['board', 'review']) });
    expect(annotationsSeen()).toEqual({ on: false, hidden: new Set(['board', 'review']) });
  });

  it('keeps the 200 overlays that were hidden last', () => {
    const many = Array.from({ length: 205 }, (_, i) => `overlay ${i}`);
    const seen = overlayTicked({ on: true, hidden: new Set(many) }, ['overlay 0', 'other', 'third'], 'other', false);
    rememberAnnotationsSeen(seen);
    const kept = [...annotationsSeen().hidden];
    expect([kept.length, kept[0], kept.at(-1)]).toEqual([200, 'overlay 6', 'other']);
  });

  it('works without a storage that can be used', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => rememberAnnotationsSeen(START)).not.toThrow();
    expect(annotationsSeen()).toEqual({ on: true, hidden: new Set() });
  });
});
