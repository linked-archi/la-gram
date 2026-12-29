// @vitest-environment jsdom

/**
 * Text that is typed in a catalog's cell is kept until the cell is closed, and is saved to that cell (Req 12.7). The
 * table can move in the meantime: somebody else in the room changes the model, or a click on another row closes the cell
 * and the rows are sorted again.
 *
 * jsdom keeps the cursor in an element that is moved, and gives the table no layout. The browser tests cover both.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import type { ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import '../catalog-view.js';
import type { CatalogEditDetail, CatalogSelectDetail, CatalogView } from '../catalog-view.js';

const M = 'https://example.org/m/';
const COUNT = 'https://example.org/ns#count';
const NAME = NAMESPACES.skos + 'prefLabel';

const PREFIXES = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
  @prefix x: <https://example.org/ns#> .
  @prefix m: <${M}> .
`;
/** A catalog of three components, which it lists as Payments, Shop and Zebra, and an actor that it does not list. */
const MODEL = `
  m:model a arch:Model .
  m:catalog a arch:Catalog, arch:View ; arch:inModel m:model .
  m:payments a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Payments"@en ; x:count 3 .
  m:shop a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Shop"@en ; x:count 7 .
  m:zebra a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Zebra"@en ; x:count 5 .
  m:clerk a x:Actor ; arch:inModel m:model ; skos:prefLabel "Clerk"@en .
`;
const quads = (turtle: string) => new Parser().parse(PREFIXES + turtle) as unknown as Quad[];
const iri = (value: string) => DataFactory.namedNode(value) as unknown as NamedNode;

let store: OxigraphRdfStore;
let view: CatalogView;
let edits: CatalogEditDetail[];
let selected: string[];
let takenOut: string[];

/** Has somebody else change the model, and tells the catalog, as the application does. */
const change = async (deleted: string, added = ''): Promise<void> => {
  store.removeQuads(quads(deleted));
  store.addQuads(quads(added));
  view.refresh();
  await view.updateComplete;
};

beforeEach(async () => {
  store = await OxigraphRdfStore.create();
  store.addQuads(quads(MODEL));
  [edits, selected, takenOut] = [[], [], []];
  view = document.createElement('catalog-view');
  view.rdfStore = store;
  view.viewIri = `${M}catalog`;
  const removeMember = (_view: string, element: string) => takenOut.push(element);
  view.viewManager = { addMember: vi.fn(), removeMember } as unknown as ViewManager;
  view.addEventListener('catalog-select', (e) => selected.push((e as CustomEvent<CatalogSelectDetail>).detail.iri));
  // As the application does, it writes the text and tells the catalog of the change.
  view.addEventListener('catalog-edit', (e) => {
    const edit = (e as CustomEvent<CatalogEditDetail>).detail;
    edits.push(edit);
    const [subject, predicate] = [iri(edit.elementIri), iri(edit.predicate)];
    const written = DataFactory.literal(edit.value, edit.language ?? DataFactory.namedNode(edit.datatype!));
    store.removeQuads(store.getQuads(subject, predicate).filter((q) => q.object.value === edit.previous));
    store.addQuads([DataFactory.quad(subject as never, predicate as never, written) as unknown as Quad]);
    view.refresh();
  });
  document.body.appendChild(view);
  await view.updateComplete;
});

afterEach(() => {
  document.body.innerHTML = '';
});

const all = <T extends Element>(selector: string): T[] => [...view.shadowRoot!.querySelectorAll<T>(selector)];
/** The names in the first column, from the top. For a name that is being edited, this is the text in its cell. */
const names = (): string[] =>
  all('tbody tr td:first-child').map((cell) => cell.querySelector('input')?.value ?? cell.textContent!.trim());
const rowOf = (name: string): HTMLTableRowElement =>
  all<HTMLTableRowElement>('tbody tr').find((row) => row.textContent!.includes(name))!;
/** The cell of a row in the column with the heading `column`. */
const cellOf = (name: string, column: string): HTMLElement => {
  const row = rowOf(name);
  const headings = [...row.closest('table')!.querySelectorAll('th')].map((th) => th.textContent!.trim());
  return row.querySelectorAll('td')[headings.indexOf(column)]!;
};
const removeButtonOf = (name: string): HTMLButtonElement => rowOf(name).querySelector('button')!;
const openCell = (): HTMLInputElement | null => view.shadowRoot!.querySelector('.cell-input');
const notice = (): string => view.shadowRoot!.querySelector('.catalog-notice')?.textContent?.trim() ?? '';

const PLACE = { clientX: 40, clientY: 60 };
const send = (on: Element, type: string, detail: number, more: MouseEventInit = {}) =>
  on.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, detail, ...PLACE, ...more }));
/** Presses the mouse on an element. As in a browser, this takes the cursor out of the cell that is open. */
const press = (on: Element, detail = 1, more: MouseEventInit = {}): void => {
  send(on, 'mousedown', detail, more);
  if (on !== openCell()) (view.shadowRoot!.activeElement as HTMLElement | null)?.blur();
};
/** Runs the callbacks of all settled promises, as a browser does after each event. No timer runs in the meantime. */
const queued = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
/** Releases the mouse button over an element. The browser sends `click` after that. */
const release = async (on: Element, detail = 1, more: MouseEventInit = {}): Promise<void> => {
  send(on, 'mouseup', detail, more);
  await queued();
  send(on, 'click', detail, more);
  if (detail < 2) await view.updateComplete;
  else await queued();
};
/** The second half of a double-click: the mouse is pressed and released again, and the browser sends `dblclick`. */
const pressAgain = async (on: Element, more: MouseEventInit = {}): Promise<void> => {
  press(on, 2, more);
  await release(on, 2, more);
  send(on, 'dblclick', 2, more);
  await view.updateComplete;
};
const doubleClick = async (on: Element): Promise<void> => {
  press(on);
  await release(on);
  await pressAgain(on);
};
/** Opens a cell, and types a text in place of the one that is there. */
const typeIn = async (name: string, column: string, text: string): Promise<HTMLInputElement> => {
  await doubleClick(cellOf(name, column));
  const input = openCell()!;
  type(input, text);
  selected = [];
  return input;
};
const type = (input: HTMLInputElement, text: string): void => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
};
const key = async (input: HTMLInputElement, pressed: string): Promise<void> => {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: pressed, bubbles: true, composed: true }));
  await view.updateComplete;
};
/** What the catalog has asked to be written: the element, the property and the text. */
const written = () => edits.map((e) => [e.elementIri.replace(M, ''), e.predicate, e.value]);
/** Waits long enough for the catalog to be drawn again, if nothing holds it back. */
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe('a cell that is open while somebody else changes the model (Req 12.7)', () => {
  it.each<[string, string, string]>([
    ['a row above it moves below', 'm:payments skos:prefLabel "Payments"@en .', 'm:payments skos:prefLabel "Zoo"@en .'],
    ['a row below it moves above', 'm:zebra skos:prefLabel "Zebra"@en .', 'm:zebra skos:prefLabel "Alpha"@en .'],
    ['a column is added before it', '', 'm:zebra x:area "North" .'],
    ['a table is added above it', '', 'm:clerk arch:inView m:catalog .'],
    ['a row above it is gone', 'm:payments arch:inView m:catalog .', ''],
    ['its own value is changed', 'm:shop x:count 7 .', 'm:shop x:count 8 .'],
    ['its own value is deleted', 'm:shop x:count 7 .', ''],
    ['its column is gone', 'm:payments x:count 3 . m:shop x:count 7 . m:zebra x:count 5 .', ''],
    ['its element is taken out of the catalog', 'm:shop arch:inView m:catalog .', ''],
    ['its element gets another type', 'm:shop a x:Component .', 'm:shop a x:Actor .'],
  ])('keeps the cursor and the text when %s', async (_what, deleted, added) => {
    const input = await typeIn('Shop', 'count', '12');
    await change(deleted, added);
    expect(openCell()).toBe(input);
    expect(view.shadowRoot!.activeElement).toBe(input);
    expect(input.value).toBe('12');
    type(input, '1234');
    await key(input, 'Enter');
    expect(openCell()).toBeNull();
    expect(written()).toEqual([['shop', COUNT, '1234']]);
  });

  it('keeps the cursor also before anything is typed', async () => {
    await doubleClick(cellOf('Shop', 'count'));
    const input = openCell()!;
    await change('m:zebra skos:prefLabel "Zebra"@en .', 'm:zebra skos:prefLabel "Alpha"@en .');
    expect(openCell()).toBe(input);
    expect(view.shadowRoot!.activeElement).toBe(input);
  });

  it.each<[string, (input: HTMLInputElement) => Promise<void>]>([
    ['Enter', (input) => key(input, 'Enter')],
    ['Escape', (input) => key(input, 'Escape')],
    ['a click elsewhere', async (input) => input.blur()],
  ])('shows the change once the cell is closed with %s', async (_how, close) => {
    const input = await typeIn('Shop', 'count', '12');
    await change('m:zebra skos:prefLabel "Zebra"@en .', 'm:zebra skos:prefLabel "Alpha"@en .');
    expect(names()).toEqual(['Payments', 'Shop', 'Zebra']);
    await close(input);
    await view.updateComplete;
    expect(names()).toEqual(['Alpha', 'Payments', 'Shop']);
  });

  it('shows the change also when the cell is closed with its text unchanged', async () => {
    await doubleClick(cellOf('Shop', 'count'));
    await change('m:zebra skos:prefLabel "Zebra"@en .', 'm:zebra skos:prefLabel "Alpha"@en .');
    await key(openCell()!, 'Enter');
    expect(names()).toEqual(['Alpha', 'Payments', 'Shop']);
    expect(edits).toEqual([]);
  });

  const SHOP = 'm:shop a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Shop"@en ; x:count 7 .';

  it('closes when its element is deleted, says that the text was not written, and does not open again', async () => {
    await typeIn('Shop', 'count', '12');
    // A value of the element is left, and so is its type in another graph. Neither makes it an element of the model.
    store.addQuads(quads('GRAPH <https://example.org/checks> { m:shop a x:Component . }'));
    await change(SHOP, 'm:shop x:count 9 .');
    expect(openCell()).toBeNull();
    expect(names()).toEqual(['Payments', 'Zebra']);
    expect(notice()).toBe('“12” was not written, because “Shop” has been deleted.');
    await change('', SHOP);
    expect(names()).toEqual(['Payments', 'Shop', 'Zebra']);
    expect(openCell()).toBeNull();
    expect(edits).toEqual([]);
  });

  it('closes without a message when its element is deleted before anything is typed', async () => {
    await doubleClick(cellOf('Shop', 'count'));
    await change(SHOP);
    expect(openCell()).toBeNull();
    expect(notice()).toBe('');
  });

  it('writes nothing about a deleted element, also when the catalog has not been told of the deletion yet', async () => {
    const input = await typeIn('Shop', 'count', '12');
    store.removeQuads(quads(SHOP));
    await key(input, 'Enter');
    expect(edits).toEqual([]);
    expect(notice()).toBe('“12” was not written, because “Shop” has been deleted.');
    expect(names()).toEqual(['Payments', 'Zebra']);
  });

  it('stays open when only the browser’s window loses the cursor, and is saved when it is left', async () => {
    const input = await typeIn('Shop', 'count', '12');
    // Another window comes to the front. The browser sends `blur`, and the input is still the page's active element.
    input.dispatchEvent(new FocusEvent('blur'));
    await view.updateComplete;
    expect(openCell()).toBe(input);
    expect(edits).toEqual([]);
    type(input, '1234');
    input.blur();
    await view.updateComplete;
    expect(openCell()).toBeNull();
    expect(written()).toEqual([['shop', COUNT, '1234']]);
  });

  it('is saved and closed when the application asks for it, before the catalog goes', async () => {
    view.saveEdit();
    expect(edits).toEqual([]);
    await typeIn('Shop', 'count', '12');
    view.saveEdit();
    await view.updateComplete;
    expect(openCell()).toBeNull();
    expect(written()).toEqual([['shop', COUNT, '12']]);
    // A text that is refused is not written, and the cell is closed all the same.
    await typeIn('Shop', 'count', 'twelve');
    view.saveEdit();
    await view.updateComplete;
    expect(openCell()).toBeNull();
    expect(written()).toEqual([['shop', COUNT, '12']]);
  });
});

describe('a click that closes a cell (Req 12.7)', () => {
  it('selects the row that the mouse was pressed on, and the table moves only after the click', async () => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    const shop = cellOf('Shop', 'count');
    press(shop);
    await later();
    // The name is saved already. The rows wait for the click, which comes a moment after the button is up.
    expect(written()).toEqual([['payments', NAME, 'Zulu']]);
    let atTheClick: string[] = [];
    view.addEventListener('click', () => (atTheClick = names()), { capture: true, once: true });
    await release(shop);
    expect(atTheClick).toEqual(['Zulu', 'Shop', 'Zebra']);
    expect(names()).toEqual(['Shop', 'Zebra', 'Zulu']);
    expect(selected).toEqual([`${M}shop`]);
  });

  it('takes out the element whose ✕ the mouse was pressed on', async () => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    const button = removeButtonOf('Shop');
    press(button);
    await later();
    await release(button);
    expect(takenOut).toEqual([`${M}shop`]);
  });

  it('opens the cell under the first press of a double-click, when another one is there at the second', async () => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    const shop = cellOf('Shop', 'prefLabel');
    press(shop);
    await release(shop);
    // The rows have been sorted again, and the mouse is over Zebra now. The hand has moved a little as well.
    await pressAgain(cellOf('Zebra', 'prefLabel'), { clientX: PLACE.clientX + 3, clientY: PLACE.clientY - 2 });
    expect(openCell()!.value).toBe('Shop');
    expect(view.shadowRoot!.activeElement).toBe(openCell());
    expect(selected).toEqual([`${M}shop`]);
    type(openCell()!, 'Store');
    await key(openCell()!, 'Enter');
    expect(written()).toEqual([
      ['payments', NAME, 'Zulu'],
      ['shop', NAME, 'Store'],
    ]);
  });

  it('opens that cell also when the mouse is over no cell at the second press', async () => {
    const shop = cellOf('Shop', 'count');
    press(shop);
    await release(shop);
    await pressAgain(view);
    expect(openCell()!.closest('tr')).toBe(rowOf('Shop'));
  });

  it('gives the cell the cursor as soon as the double-click is over, so that the first typed letter goes into it', async () => {
    const shop = cellOf('Shop', 'count');
    press(shop);
    await release(shop);
    press(shop, 2);
    await release(shop, 2);
    send(shop, 'dblclick', 2);
    await queued();
    expect(openCell()).not.toBeNull();
    expect(view.shadowRoot!.activeElement).toBe(openCell());
  });

  it('opens nothing when the first press was on no cell', async () => {
    const heading = all('.type-header')[0]!;
    press(heading);
    await release(heading);
    await pressAgain(cellOf('Shop', 'count'));
    expect(openCell()).toBeNull();
  });

  it('opens nothing when the element of the first press is gone', async () => {
    const shop = cellOf('Shop', 'count');
    press(shop);
    await release(shop);
    await change('m:shop arch:inView m:catalog .');
    await pressAgain(cellOf('Zebra', 'count'));
    expect(openCell()).toBeNull();
  });

  it.each([
    ['beside', { clientX: PLACE.clientX + 300 }],
    ['below', { clientY: PLACE.clientY + 300 }],
  ])('opens the cell under the mouse when the first press was outside the catalog, and the last click in it was %s', async (_where, place) => {
    const payments = cellOf('Payments', 'count');
    press(payments);
    await release(payments);
    // The catalog appears under the mouse between the two presses, for example because a dialog has closed.
    await pressAgain(cellOf('Shop', 'count'), place);
    expect(openCell()!.closest('tr')).toBe(rowOf('Shop'));
  });

  it('keeps the text when the double-click is in the open cell, where it selects a word', async () => {
    const input = await typeIn('Shop', 'count', '12');
    await doubleClick(input);
    expect(openCell()).toBe(input);
    expect(input.value).toBe('12');
    expect(edits).toEqual([]);
  });

  it('keeps saying why a text was refused while the cell that was double-clicked next is open', async () => {
    const input = await typeIn('Payments', 'count', 'twelve');
    await key(input, 'Enter');
    await doubleClick(cellOf('Zebra', 'count'));
    expect(openCell()!.closest('tr')).toBe(rowOf('Zebra'));
    expect(notice()).toBe('“twelve” is not a valid integer: nothing was written.');
    type(openCell()!, '99');
    await key(openCell()!, 'Enter');
    expect(notice()).toBe('');
    // Said by a cell that is not edited in place, it goes when the next one opens.
    await change('', 'm:payments x:count 4 .');
    await doubleClick(cellOf('Payments', 'count'));
    expect(notice()).toBe('Several values: change them in Properties.');
    await doubleClick(cellOf('Zebra', 'count'));
    expect(notice()).toBe('');
  });

  it('forgets a refused text once the mouse is pressed again', async () => {
    const input = await typeIn('Payments', 'count', 'twelve');
    input.blur();
    await view.updateComplete;
    expect(notice()).toBe('“twelve” is not a valid integer: nothing was written.');
    await doubleClick(cellOf('Zebra', 'count'));
    expect(notice()).toBe('');
  });

  it('shows the table again when the press becomes a drag, which ends without a click', async () => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    press(cellOf('Shop', 'count'));
    await later();
    expect(names()).toEqual(['Zulu', 'Shop', 'Zebra']);
    window.dispatchEvent(new Event('pointercancel'));
    await view.updateComplete;
    expect(names()).toEqual(['Shop', 'Zebra', 'Zulu']);
  });

  it.each<[string, MouseEventInit]>([
    ['the right button', { button: 2 }],
    ['Ctrl, which is a right click on a Mac', { ctrlKey: true }],
  ])('does not wait for the release after a press with %s', async (_what, more) => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    press(cellOf('Shop', 'count'), 1, more);
    await later();
    expect(names()).toEqual(['Shop', 'Zebra', 'Zulu']);
  });

  it('does not wait for the release after a press outside the tables, such as on the list of types to add', async () => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    press(view.shadowRoot!.querySelector('select')!);
    await later();
    expect(names()).toEqual(['Shop', 'Zebra', 'Zulu']);
  });

  it('does nothing with the row of an element that somebody else has deleted while the cell was open', async () => {
    const input = await typeIn('Payments', 'count', '12');
    await change('m:zebra a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Zebra"@en ; x:count 5 .');
    expect(openCell()).toBe(input);
    // The table still shows the row, because it waits for the cell to be closed.
    const [zebra, button] = [cellOf('Zebra', 'count'), removeButtonOf('Zebra')];
    press(zebra);
    send(zebra, 'click', 1);
    send(button, 'click', 1);
    await release(zebra);
    expect(selected).toEqual([]);
    expect(takenOut).toEqual([]);
    expect(names()).toEqual(['Payments', 'Shop']);
    expect(written()).toEqual([['payments', COUNT, '12']]);
  });
});

describe('the cursor on the ✕ of a row (Req 12.7)', () => {
  it('stays with its element when the Tab key leaves the cell of its name, and the new name sorts the row elsewhere', async () => {
    await typeIn('Payments', 'prefLabel', 'Zulu');
    // The name is in an input now, so the row is found by its count.
    removeButtonOf('3').focus();
    await view.updateComplete;
    expect(names()).toEqual(['Shop', 'Zebra', 'Zulu']);
    expect(view.shadowRoot!.activeElement).toBe(removeButtonOf('Zulu'));
  });

  it('stays with its element when somebody else adds elements of another type, whose table is above', async () => {
    const button = removeButtonOf('Shop');
    button.focus();
    await change('', 'm:clerk arch:inView m:catalog .');
    expect(names()).toEqual(['Clerk', 'Payments', 'Shop', 'Zebra']);
    expect(view.shadowRoot!.activeElement).toBe(button);
    expect(removeButtonOf('Shop')).toBe(button);
  });
});

describe('a table of every element of a type, without a catalog', () => {
  beforeEach(async () => {
    view.viewIri = '';
    view.typeFilter = 'https://example.org/ns#Component';
    await view.updateComplete;
  });

  it('opens a cell that is double-clicked, selects its element once, and saves the text', async () => {
    await typeIn('Shop', 'count', '12');
    await key(openCell()!, 'Enter');
    expect(written()).toEqual([['shop', COUNT, '12']]);
    await doubleClick(cellOf('Zebra', 'count'));
    expect(selected).toEqual([`${M}zebra`]);
    expect(openCell()!.closest('tr')).toBe(rowOf('Zebra'));
  });
});
