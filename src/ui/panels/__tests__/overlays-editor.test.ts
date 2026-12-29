// @vitest-environment jsdom
/**
 * The list of the model's overlays in *Model settings* (`overlays-editor.ts`, Req 3.52): each with its name to change,
 * what it holds and a button that deletes it. What is edited is the list's value, for the host to write.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../overlays-editor.js';
import { overlayNamedTwice, overlaysEditOf } from '../overlays-editor.js';

const BOARD = 'https://example.org/m/overlay/1';
const WORKSHOP = 'https://example.org/m/overlay/2';
const ROWS = [
  { iri: BOARD, name: 'Board', holds: 'nothing yet' },
  { iri: WORKSHOP, name: 'Workshop', holds: '2 annotations in 1 diagram' },
];

afterEach(() => document.querySelectorAll('overlays-editor').forEach((e) => e.remove()));

async function mount() {
  const list = document.createElement('overlays-editor');
  list.overlays = ROWS;
  document.body.append(list);
  await list.updateComplete;
  const row = (iri: string) => list.shadowRoot!.querySelector(`[data-overlay="${iri}"]`)!;
  const input = (iri: string) => row(iri).querySelector('input')!;
  const button = (iri: string) => row(iri).querySelector('button')!;
  const type = async (iri: string, name: string) => {
    input(iri).value = name;
    input(iri).dispatchEvent(new Event('input'));
    await list.updateComplete;
  };
  const press = async (iri: string) => {
    button(iri).click();
    await list.updateComplete;
  };
  const holds = (iri: string) => row(iri).querySelector('.holds')!.textContent;
  return { list, input, button, type, press, holds, edit: () => overlaysEditOf(list.value) };
}

describe('the list of the model’s overlays', () => {
  it('shows each overlay with its name and what it holds, and changes nothing until something is edited', async () => {
    const { list, input, button, holds, edit } = await mount();
    expect([BOARD, WORKSHOP].map((iri) => [input(iri).value, holds(iri), button(iri).title])).toEqual([
      ['Board', 'nothing yet', 'Delete Board'],
      ['Workshop', '2 annotations in 1 diagram', 'Delete Workshop'],
    ]);
    expect(edit()).toEqual({ renamed: {}, deleted: [] });
    // The dialog asks for the focus before the list is drawn again.
    list.focus();
    await list.updateComplete;
    expect(list.shadowRoot!.activeElement).toBe(input(BOARD));
  });

  it('gives only the names that were changed, without the spaces around them', async () => {
    const { type, edit } = await mount();
    await type(WORKSHOP, '  Workshop in March ');
    expect(edit()).toEqual({ renamed: { [WORKSHOP]: 'Workshop in March' }, deleted: [] });
    await type(BOARD, '');
    expect(edit()!.renamed[BOARD]).toBe('');
    // The first name typed again is no change.
    await type(BOARD, 'Board');
    await type(WORKSHOP, 'Workshop');
    expect(edit()).toEqual({ renamed: {}, deleted: [] });
  });

  it('marks an overlay to be deleted, and keeps it after all with the name that was typed', async () => {
    const { input, button, type, press, holds, edit } = await mount();
    await type(WORKSHOP, 'Workshop in March');
    await press(WORKSHOP);
    expect([holds(WORKSHOP), input(WORKSHOP).disabled, button(WORKSHOP).title]).toEqual([
      'Deleted with Apply: 2 annotations in 1 diagram',
      true,
      'Keep Workshop',
    ]);
    expect(edit()).toEqual({ renamed: {}, deleted: [WORKSHOP] });
    await press(WORKSHOP);
    expect([input(WORKSHOP).disabled, edit()]).toEqual([false, { renamed: { [WORKSHOP]: 'Workshop in March' }, deleted: [] }]);
  });
});

describe('overlayNamedTwice', () => {
  it('finds a new name that another overlay has or is given, whatever its capitals', () => {
    expect(overlayNamedTwice(ROWS, { renamed: { [WORKSHOP]: 'board' }, deleted: [] })).toEqual({ iri: WORKSHOP, name: 'board' });
    expect(overlayNamedTwice(ROWS, { renamed: { [BOARD]: 'March', [WORKSHOP]: 'March' }, deleted: [] })?.name).toBe('March');
  });

  it('allows a name that another overlay gives up, and leaves two overlays alone that already had one name', () => {
    expect(overlayNamedTwice(ROWS, { renamed: { [BOARD]: 'Workshop', [WORKSHOP]: 'Board' }, deleted: [] })).toBeUndefined();
    expect(overlayNamedTwice(ROWS, { renamed: { [WORKSHOP]: 'Board' }, deleted: [BOARD] })).toBeUndefined();
    const same = [...ROWS, { iri: 'https://example.org/m/overlay/3', name: 'Board' }];
    expect(overlayNamedTwice(same, { renamed: { [WORKSHOP]: 'March' }, deleted: [] })).toBeUndefined();
  });
});

describe('overlaysEditOf', () => {
  it('reads nothing where a dialog has no list', () => {
    expect([overlaysEditOf(undefined), overlaysEditOf('')]).toEqual([undefined, undefined]);
  });
});
