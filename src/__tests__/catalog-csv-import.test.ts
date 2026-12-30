// @vitest-environment jsdom

/**
 * A CSV file imported into a catalog (Req 12.9 to 12.13), in the application as it is mounted, with the bundled
 * ArchiMate 4 metamodel and la-gram's own dialogs. Which changes a file asks for is tested beside
 * `src/csv/import-plan.ts`. Here the changes are reviewed, written into the model and undone.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import type { ObservableRdfStore, StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { addCustomProperty } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { createApp, type App } from '../app.js';
import type { PickedFile } from '../ui/csv-import.js';
import { domDialogs } from '../ui/dialogs.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import { modelElements } from '../ui/views/view-members.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const EX = 'https://example.org/ns#';
const { rdf, skos, xsd, arch, dcterms } = NAMESPACES;
const { namedNode, literal, quad } = DataFactory;

let app: App;
let ui: MountedUi;
/** The file that the person chooses next. */
let file: PickedFile | null = null;
/** The text of the last file saved by an export. */
let saved = '';
const toast = vi.fn();

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  ui = mountUi(app, root, {
    dialogs: { ...domDialogs, toast },
    pickFile: async () => file,
    saveFile: (content) => void (saved = content as string),
  });
  app.announceLoadedMetamodel();
}, 60_000);

beforeEach(() => {
  file = null;
  toast.mockClear();
});

afterEach(() => {
  // A test that fails can leave its dialog open. An open dialog takes the keys of the next test.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
});

afterAll(() => ui.dispose());

type Statement = [predicate: string, value: ReturnType<typeof literal> | ReturnType<typeof namedNode>];
const store = () => app.components.store as ObservableRdfStore;
const say = (iri: string, statements: Statement[]): void =>
  store().addQuads(statements.map(([p, o]) => quad(namedNode(iri), namedNode(p), o as never)) as unknown as Quad[]);

/** Makes an application component with a name and further statements, in no catalog. Returns its IRI. */
const component = (name: string, more: Statement[] = []): string => {
  const iri = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: name }).value;
  say(iri, more);
  return iri;
};
/** Opens a new catalog that lists these elements. Returns the catalog's IRI. */
const openCatalog = async (label: string, elements: string[]): Promise<string> => {
  const catalog = app.session.createView('Catalog', { label, open: false });
  for (const iri of elements) app.components.viewManager.addMember!(catalog, iri);
  await ui.runCommand({ command: 'open-view', value: catalog });
  ui.catalogView.refresh();
  await ui.catalogView.updateComplete;
  return catalog;
};

/** Returns the model, one line for each statement. */
const model = (): string[] =>
  modelQuads(store())
    .map(({ subject, predicate, object }) => `${subject.value} ${predicate.value} ${object.termType === 'Literal' ? JSON.stringify(object) : object.value}`)
    .sort();
const valuesOf = (iri: string, predicate: string): string[] =>
  store()
    .getQuads(namedNode(iri) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode, null, DataFactory.defaultGraph() as unknown as NamedNode)
    .map(({ object }) => (object.termType === 'Literal' && object.language ? `${object.value}@${object.language}` : object.value))
    .sort();

/** Waits until a check passes. The review can take more than a second to open on a busy computer. */
const eventually = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000, interval: 25 });

const dialog = () => document.querySelector<HTMLElement>('.la-dialog');
/** Starts the import of a file with these lines, and waits until its review is shown. */
const startImport = async (lines: string[], name = 'applications.csv'): Promise<{ done: Promise<void> }> => {
  file = { name, text: lines.join('\r\n') };
  const done = ui.runCommand({ command: 'import-csv' });
  await eventually(() => expect(dialog()).not.toBeNull());
  return { done };
};
/** Returns the texts of the review that is open: its title, the message above it, and its lines. */
const review = async () => {
  const control = dialog()!.querySelector('csv-review')!;
  await control.updateComplete;
  const texts = (selector: string) => [...control.shadowRoot!.querySelectorAll(selector)].map((each) => each.textContent!.trim());
  return {
    title: dialog()!.querySelector('.la-dialog-title')!.textContent,
    message: dialog()!.querySelector('p')!.textContent,
    summary: texts('.summary div'),
    rows: [...control.shadowRoot!.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent!.trim()).join(' | ')),
    notUsed: texts('li'),
    buttons: [...dialog()!.querySelectorAll('.la-dialog-footer button')].map((button) => button.textContent),
  };
};
const press = (label: string): void =>
  [...dialog()!.querySelectorAll<HTMLButtonElement>('.la-dialog-footer button')].find((button) => button.textContent === label)!.click();
/** Imports a file with these lines, and presses *Import* in the review. */
const importLines = async (lines: string[], name?: string): Promise<void> => {
  const { done } = await startImport(lines, name);
  press('Import');
  await done;
};
/** Ctrl+Z, pressed on the page. */
const undo = (): void =>
  void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, composed: true, cancelable: true }));

describe('a CSV file imported into a catalog', () => {
  it('shows what would change, changes it when Import is pressed, and takes all of it back with one undo (Req 12.9, 12.13)', async () => {
    const payments = component('Payments');
    const shop = component('Web shop', [[`${skos}definition`, literal('Where customers place their orders.', 'en')]]);
    addCustomProperty(store(), shop, 'Cost center', '4711');
    await openCatalog('Applications', [payments, shop]);
    const before = model();

    const { done } = await startImport([
      'IRI,Type,Name,Definition,Cost center',
      `${payments},Application Component,Payments,Takes card payments.,4720`,
      `${shop},Application Component,Web shop,Where customers place their orders.,4712`,
      ',Application Component,Stock,What is on the shelves.,4720',
    ]);
    expect(await review()).toEqual({
      title: 'Import CSV into “Applications”',
      message: 'applications.csv was compared with the model. Nothing changes before you press Import.',
      summary: ['3 values change in 2 elements.', '1 row is not used.'],
      rows: [
        '2 | Payments | Definition |  | Takes card payments.',
        '2 | Payments | Cost center |  | 4720',
        '3 | Web shop | Cost center | 4711 | 4712',
      ],
      notUsed: ['Row 4: the model has no Application Component called “Stock”.'],
      buttons: ['Cancel', 'Import'],
    });
    expect(model()).toEqual(before);

    press('Import');
    await done;
    expect(valuesOf(payments, `${skos}definition`)).toEqual(['Takes card payments.@en']);
    expect(ui.catalogView.contents()!.groups[0]!.rows.map((row) => [...row.custom.values()].flat().map(({ said }) => said!.value))).toEqual([['4720'], ['4712']]);
    expect(toast).toHaveBeenCalledExactlyOnceWith('applications.csv: 3 values changed in 2 elements. 1 row was not used.', 'info', { sticky: true });
    // The open catalog shows the new values at once.
    await ui.catalogView.updateComplete;
    expect(ui.catalogView.shadowRoot!.querySelector('tbody')!.textContent).toContain('Takes card payments.');

    undo();
    expect(model()).toEqual(before);
  });

  it('changes nothing when the review is cancelled, and offers no import when nothing would change', async () => {
    const shop = component('Shop');
    await openCatalog('Cancelled', [shop]);
    const before = model();
    const cancelled = await startImport(['IRI,Name', `${shop},Store`]);
    press('Cancel');
    await cancelled.done;

    const unchanged = await startImport(['IRI,Name', `${shop},Shop`]);
    expect(await review()).toEqual({
      title: 'Import CSV into “Cancelled”',
      message: 'applications.csv was compared with the model.',
      summary: ['Nothing in this file differs from the model.'],
      rows: [],
      notUsed: [],
      buttons: ['Close'],
    });
    press('Close');
    await unchanged.done;
    expect(model()).toEqual(before);
    expect(toast).not.toHaveBeenCalled();
  });

  it('adds an element of the model that the catalog does not list, and one undo takes it out again', async () => {
    const [shop, till] = [component('Shop'), component('Till')];
    const catalog = await openCatalog('One of two', [shop]);
    const before = model();
    const { done } = await startImport(['IRI,Name', `${shop},Shop`, `${till},Cash desk`]);
    expect(await review()).toMatchObject({
      summary: ['1 value changes in 1 element, and 1 element joins the catalog.'],
      rows: ['3 | Till | Name | Till | Cash desk', '3 | Till | Application Component'],
    });
    const views = vi.fn();
    app.components.eventBus.on('views-changed', views);
    press('Import');
    await done;
    app.components.eventBus.off('views-changed', views);
    expect(valuesOf(till, `${arch}inView`)).toEqual([catalog]);
    expect(views).toHaveBeenCalledWith(expect.objectContaining({ detail: { viewIri: catalog } }));
    expect(toast).toHaveBeenLastCalledWith('applications.csv: 1 value changed in 1 element, 1 element added to the catalog.', 'info', { sticky: true });
    undo();
    expect(model()).toEqual(before);
  });

  it.each([
    ['a name in English', 'Name', 'Store', undefined],
    ['a whole number', 'Users', '121', undefined],
    ['a text without a language', 'Tier', 'silver', undefined],
    ['a custom property', 'Cost center', '4712', undefined],
    ['an amount in a currency', 'Licence cost', '500', 'Licence cost [EUR]'],
    ['a text in Dutch', 'Remark', 'let op', 'Remark [nl]'],
    ['a value where the element has none', 'Definition', 'Sells.', undefined],
    ['a custom property that the element does not have', 'Owner', 'Sales', undefined],
    ['a custom property that the model defines', 'Approver', 'Finance', undefined],
  ])('writes the same as the catalog’s own cell: %s', async (_what, column, text, heading = column) => {
    const shop = component('Shop', [
      [`${EX}users`, literal('120', namedNode(`${xsd}integer`))],
      [`${EX}tier`, literal('gold')],
    ]);
    const till = component('Till', [[`${skos}definition`, literal('Takes money.', 'en')]]);
    addCustomProperty(store(), shop, 'Cost center', '4711');
    addCustomProperty(store(), shop, 'Licence cost', '450.50', undefined, undefined, 'EUR');
    addCustomProperty(store(), shop, 'Remark', 'niets', undefined, 'nl');
    addCustomProperty(store(), till, 'Owner', 'Finance');
    // A new value of a property that the model defines gets the identifier of its definition.
    say(`${EX}approver`, [
      [`${rdf}type`, namedNode(`${rdf}Property`)],
      [`${dcterms}identifier`, literal('propid-7')],
      [`${skos}prefLabel`, literal('Approver', 'en')],
    ]);
    addCustomProperty(store(), till, 'Approver', 'Sales', 'propid-7');
    await openCatalog('Both ways', [shop, till]);
    const before = model();
    // la-gram says itself when an element was changed. The two edits can be made in different seconds.
    const now = () => model().filter((line) => !line.includes(`${dcterms}modified`));

    const root = ui.catalogView.shadowRoot!;
    const index = [...root.querySelectorAll('th')].findIndex((th) => th.textContent!.trim() === column);
    const cell = root.querySelector('tbody tr')!.children[index]!;
    for (const [type, detail] of [['mousedown', 1], ['mouseup', 1], ['click', 1], ['mousedown', 2], ['mouseup', 2], ['click', 2], ['dblclick', 2]] as const) {
      cell.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, detail }));
    }
    await ui.catalogView.updateComplete;
    const input = root.querySelector<HTMLInputElement>('.cell-input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const typed = now();
    expect(typed).not.toEqual(before);
    undo();
    expect(model()).toEqual(before);

    await importLines([`IRI,${heading}`, `${shop},${text}`]);
    expect(now()).toEqual(typed);
  });

  it('compares the file with the text of a cell that is still open', async () => {
    const shop = component('Shop', [[`${EX}tier`, literal('gold')]]);
    await openCatalog('Being typed in', [shop]);
    const root = ui.catalogView.shadowRoot!;
    const cell = root.querySelector('tbody tr')!.children[1]!;
    for (const [type, detail] of [['mousedown', 1], ['mouseup', 1], ['click', 1], ['dblclick', 2]] as const) {
      cell.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, detail }));
    }
    await ui.catalogView.updateComplete;
    const input = root.querySelector<HTMLInputElement>('.cell-input')!;
    input.value = 'silver';
    input.dispatchEvent(new Event('input'));
    const { done } = await startImport(['IRI,Tier', `${shop},platinum`]);
    expect((await review()).rows).toEqual(['2 | Shop | Tier | silver | platinum']);
    press('Cancel');
    await done;
    expect(valuesOf(shop, `${EX}tier`)).toEqual(['silver']);
  });

  it('says what it is doing while it reads the file and while it imports it', async () => {
    const shop = component('Shop');
    await openCatalog('Under a loader', [shop]);
    const loaders: string[] = [];
    const watch = new MutationObserver(() => {
      const text = document.querySelector('.la-busy .la-busy-text')?.textContent;
      if (text && !loaders.includes(text)) loaders.push(text);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await importLines(['IRI,Definition', `${shop},Sells.`]);
    watch.disconnect();
    expect(loaders).toEqual(['Reading applications.csv…', 'Importing applications.csv…']);
    expect(document.querySelector('.la-busy')).toBeNull();
  });

  it('tells the others in a room of one change, whatever the number of values', async () => {
    const shops = ['North', 'South', 'West'].map((name) => component(name));
    await openCatalog('Shops', shops);
    const { done } = await startImport(['IRI,Definition', ...shops.map((iri) => `${iri},Sells.`)]);
    const changes: StoreChange[] = [];
    const stop = store().subscribe((change) => changes.push(change));
    press('Import');
    await done;
    stop();
    const definitions = changes.map(({ added }) => added.filter(({ predicate }) => predicate.value === `${skos}definition`).length).filter(Boolean);
    expect(definitions).toEqual([3]);
  });
});

describe('a model that changes while a CSV file is reviewed (Req 12.9)', () => {
  /** Changes the model as somebody else in the room does: not as a step of this person's. */
  const elsewhere = (change: () => void): void => store().withOrigin('remote', change);

  it('shows a new review and imports nothing yet, if the import would now do something else', async () => {
    const [shop, till] = [component('Shop'), component('Till')];
    await openCatalog('In a room', [shop, till]);
    const { done } = await startImport(['IRI,Definition', `${shop},Sells.`, `${till},Takes money.`]);
    expect((await review()).rows).toHaveLength(2);
    elsewhere(() => say(till, [[`${skos}definition`, literal('Counts money.', 'en')]]));
    const before = model();
    press('Import');
    await eventually(() => expect(dialog()?.querySelector('p')?.textContent).toContain('has changed'));
    expect(await review()).toMatchObject({
      message: 'The model has changed since applications.csv was compared with it, so nothing was imported yet. This is the new comparison.',
      rows: ['2 | Shop | Definition |  | Sells.', '3 | Till | Definition | Counts money. | Takes money.'],
      buttons: ['Cancel', 'Import'],
    });
    expect(model()).toEqual(before);
    press('Import');
    await done;
    expect([shop, till].map((iri) => valuesOf(iri, `${skos}definition`))).toEqual([['Sells.@en'], ['Takes money.@en']]);
  });

  it('imports at once, if the change has nothing to do with the file', async () => {
    const [shop, till] = [component('Shop'), component('Till')];
    await openCatalog('In a room too', [shop, till]);
    const { done } = await startImport(['IRI,Definition', `${shop},Sells.`]);
    elsewhere(() => say(till, [[`${skos}definition`, literal('Counts money.', 'en')]]));
    press('Import');
    await done;
    expect(valuesOf(shop, `${skos}definition`)).toEqual(['Sells.@en']);
  });

  it('closes the review and says so, if somebody deletes the catalog', async () => {
    const shop = component('Shop');
    const catalog = await openCatalog('Deleted meanwhile', [shop]);
    const { done } = await startImport(['IRI,Definition', `${shop},Sells.`]);
    elsewhere(() => app.session.deleteView(catalog));
    await done;
    expect(dialog()).toBeNull();
    expect(valuesOf(shop, `${skos}definition`)).toEqual([]);
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      'applications.csv was not imported, because the catalog “Deleted meanwhile” has been deleted.',
      'warning',
      { sticky: true },
    );
  });

  it('imports nothing if somebody deletes the catalog right after Import is pressed', async () => {
    const shop = component('Shop');
    const catalog = await openCatalog('Deleted at once', []);
    const { done } = await startImport(['IRI', shop]);
    press('Import');
    elsewhere(() => app.session.deleteView(catalog));
    await done;
    expect(valuesOf(shop, `${arch}inView`)).toEqual([]);
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('was not imported'), 'warning', { sticky: true });
  });
});

describe('Import CSV… in the catalog’s toolbar', () => {
  const button = () =>
    [...ui.catalogView.shadowRoot!.querySelectorAll<HTMLButtonElement>('.catalog-toolbar button')].find((b) => b.textContent!.trim() === 'Import CSV…')!;

  it('is offered for an empty catalog too, which names it', async () => {
    const shop = component('Shop');
    const catalog = await openCatalog('Empty', []);
    expect(ui.catalogView.shadowRoot!.querySelector('.empty-message')!.textContent!.trim()).toBe(
      'This catalog lists no elements yet. Add the elements of a type, or import a CSV file with elements of this model.',
    );
    file = { name: 'shops.csv', text: `IRI\n${shop}\n` };
    button().click();
    await eventually(() => expect(dialog()).not.toBeNull());
    expect((await review()).summary).toEqual(['1 element joins the catalog.']);
    press('Import');
    await eventually(() => expect(valuesOf(shop, `${arch}inView`)).toEqual([catalog]));
  });

  it('does nothing when no file is chosen', async () => {
    await openCatalog('No file', [component('Shop')]);
    await ui.runCommand({ command: 'import-csv' });
    expect(dialog()).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  it('says what is wrong with a file that cannot be read, until the message is closed', async () => {
    await openCatalog('Wrong files', [component('Shop')]);
    // “Café” as Excel saves it in Western Europe, unless it is told to save UTF-8.
    file = { name: 'old.csv', text: '', bytes: new Uint8Array([...'Name\r\nCaf'].map((c) => c.charCodeAt(0)).concat(0xe9)) };
    await ui.runCommand({ command: 'import-csv' });
    expect(toast).toHaveBeenLastCalledWith('“old.csv” is not saved as UTF-8. In Excel, save it as “CSV UTF-8 (Comma delimited)”.', 'error', { sticky: true });
    file = { name: 'orders.csv', text: 'Order,Amount\n1,20\n' };
    await ui.runCommand({ command: 'import-csv' });
    expect(toast).toHaveBeenLastCalledWith(
      'The first row of “orders.csv” needs the heading “IRI”, “Identifier” or “Name”, so that la-gram can tell which element each row is.',
      'error',
      { sticky: true },
    );
    expect(dialog()).toBeNull();
  });

  it('is for a catalog: with a diagram in use, the command asks for one', async () => {
    const diagram = app.components.viewManager.getViews().find((view) => view.type === 'Diagram')!.iri;
    await ui.runCommand({ command: 'open-view', value: diagram });
    file = { name: 'shops.csv', text: 'Name\nShop\n' };
    await ui.runCommand({ command: 'import-csv' });
    expect(toast).toHaveBeenLastCalledWith('Open a catalog to import a CSV file into it.', 'warning');
    expect(dialog()).toBeNull();
  });
});

// This part opens other models, so it comes last.
describe('a catalog that is exported and imported again', () => {
  const FOLDER = join(__dirname, 'fixtures', 'converters');

  it.each(readdirSync(FOLDER).filter((name) => name.endsWith('.trig')))('changes nothing in the model of %s', async (name) => {
    await app.openModel(readFileSync(join(FOLDER, name), 'utf8'), name);
    const elements = [...modelElements(modelQuads(store())).keys()];
    expect(elements.length).toBeGreaterThan(0);
    await openCatalog('Everything', elements);
    for (const separator of ['comma', 'semicolon', 'tab']) {
      const exported = ui.runCommand({ command: 'export-csv' });
      await eventually(() => expect(dialog()).not.toBeNull());
      dialog()!.querySelector('select')!.value = separator;
      press('Export');
      await exported;
      const { done } = await startImport([saved]);
      expect(await review()).toMatchObject({ summary: ['Nothing in this file differs from the model.'], rows: [], notUsed: [] });
      press('Close');
      await done;
    }
  });
});
