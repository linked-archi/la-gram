// @vitest-environment jsdom

/**
 * A catalog saved as a CSV file (Req 12.8), from the catalog's toolbar and from the File menu, in the application as it
 * is mounted, with the bundled ArchiMate 4 metamodel. It also compares a catalog's headings with the names in the
 * Properties tab (Req 12.5).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { Quad } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { addCustomProperty } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs, FormField, FormOptions, FormValues } from '../ui/dialogs.js';
import type { ToolbarCommand } from '../ui/panels/app-toolbar.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const EX = 'https://example.org/ns#';
const { namedNode, literal, quad } = DataFactory;

let app: App;
let ui: MountedUi;
/** The files saved: each with its name, its media type and its text. */
const saved: Array<{ name: string; type: string; text: string }> = [];
/** What the person answers the dialog *Export CSV* with. It gets the dialog's fields and options. */
let answer: (fields: FormField[], options?: FormOptions) => FormValues | null;
const form = vi.fn(async (_title: string, fields: FormField[], options?: FormOptions) => answer(fields, options));
const toast = vi.fn();
const dialogs: Dialogs = {
  prompt: vi.fn(async () => null),
  form,
  confirm: vi.fn(async () => true),
  choose: vi.fn(async () => null),
  info: vi.fn(async () => undefined),
  toast,
};

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  ui = mountUi(app, root, {
    dialogs,
    pickFile: async () => null,
    saveFile: (content, name, type) => void saved.push({ name, type, text: content as string }),
  });
  app.announceLoadedMetamodel();
}, 60_000);

beforeEach(() => {
  saved.length = 0;
  form.mockClear();
  toast.mockClear();
  localStorage.removeItem('la-gram:csv-separator');
  answer = (fields) => ({ separator: fields[0]!.value as string });
});

afterAll(() => ui.dispose());

type Statement = [predicate: string, value: ReturnType<typeof literal> | ReturnType<typeof namedNode>];

/** Opens a new catalog that lists new application components, each with a name and further statements. */
const openCatalog = async (label: string, components: Array<{ name: string; more?: Statement[] }>) => {
  const { elementManager, viewManager, store } = app.components;
  const catalog = app.session.createView('Catalog', { label, open: false });
  const iris = components.map(({ name, more = [] }) => {
    const iri = elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: name }).value;
    store.addQuads(more.map(([p, o]) => quad(namedNode(iri), namedNode(p), o as never)) as unknown as Quad[]);
    viewManager.addMember!(catalog, iri);
    return iri;
  });
  await ui.runCommand({ command: 'open-view', value: catalog });
  ui.catalogView.refresh();
  await ui.catalogView.updateComplete;
  return { catalog, iris, view: ui.catalogView };
};
const shadow = () => ui.catalogView.shadowRoot!;
const exportButton = () => [...shadow().querySelectorAll<HTMLButtonElement>('.catalog-toolbar button')].find((b) => b.textContent!.trim() === 'Export CSV…');
/** Presses *Export CSV…* in the catalog's toolbar, and waits until the dialog is answered and the file is saved. */
const pressExport = async (): Promise<void> => {
  const files = saved.length;
  exportButton()!.click();
  await vi.waitFor(() => expect(saved.length + toast.mock.calls.length).toBeGreaterThan(files));
};
const headings = () => [...shadow().querySelectorAll('th')].map((th) => th.textContent!.trim()).filter(Boolean);

describe('a catalog saved as a CSV file (Req 12.8)', () => {
  it('has a row for each element, under the headings that the catalog shows, and is named after the catalog', async () => {
    const { iris } = await openCatalog('Applications', [
      { name: 'Web shop', more: [[NAMESPACES.skos + 'definition', literal('Takes orders, and returns.', 'en')], [`${EX}count`, literal('7', namedNode(NAMESPACES.xsd + 'integer'))]] },
      { name: 'Payments', more: [[NAMESPACES.skos + 'prefLabel', literal('Betalingen', 'nl')], [`${EX}formula`, literal('=SUM(A1)')]] },
    ]);
    addCustomProperty(app.components.store, iris[0]!, 'Licence cost', '450.50', undefined, undefined, 'EUR');
    ui.catalogView.refresh();
    await ui.catalogView.updateComplete;
    answer = () => ({ separator: 'comma' });
    await pressExport();

    expect(saved).toHaveLength(1);
    expect([saved[0]!.name, saved[0]!.type]).toEqual(['Applications.csv', 'text/csv']);
    const [first, ...rows] = saved[0]!.text.split('\r\n');
    expect(first).toBe('\ufeffIRI,Type,Name,Name [nl],Definition,Count,Formula,Licence cost [EUR]');
    expect(rows).toEqual([
      `${iris[1]},Application Component,Payments,Betalingen,,,'=SUM(A1),`,
      `${iris[0]},Application Component,Web shop,,"Takes orders, and returns.",7,,450.50`,
      '',
    ]);
    expect(headings()).toEqual(['Name', 'Definition', 'Count', 'Formula', 'Licence cost']);
  });

  it('asks for the separator, says what the file will have, and proposes the last answer the next time', async () => {
    await openCatalog('Two of them', [{ name: 'Shop' }, { name: 'Till' }]);
    answer = () => ({ separator: 'semicolon' });
    await pressExport();
    expect(saved[0]!.text.split('\r\n')[0]).toBe('\ufeffIRI;Type;Name');
    const [title, fields, options] = form.mock.calls[0]!;
    expect(title).toBe('Export CSV');
    expect(fields.map(({ label, value }) => [label, value])).toEqual([['Separator', 'comma']]);
    expect(options).toMatchObject({ message: 'Two-of-them.csv will have 2 elements, each in a row of its own.', confirmLabel: 'Export' });

    answer = (again) => ({ separator: again[0]!.value as string });
    await pressExport();
    expect(form.mock.calls[1]![1][0]!.value).toBe('semicolon');
    expect(saved[1]!.text).toBe(saved[0]!.text);
  });

  it('saves nothing and remembers nothing when the dialog is cancelled', async () => {
    await openCatalog('Cancelled', [{ name: 'Shop' }]);
    answer = () => null;
    await ui.runCommand({ command: 'export-csv' });
    expect(form).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([]);
    expect(localStorage.getItem('la-gram:csv-separator')).toBeNull();
  });

  it('has the text of a cell that is still open', async () => {
    const { view } = await openCatalog('Being typed in', [{ name: 'Shop', more: [[`${EX}tier`, literal('gold')]] }]);
    const cell = shadow().querySelectorAll<HTMLElement>('tbody td')[headings().indexOf('Tier')]!;
    const send = (type: string, detail: number) => cell.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, detail }));
    for (const detail of [1, 2]) for (const type of ['mousedown', 'mouseup', 'click']) send(type, detail);
    send('dblclick', 2);
    await view.updateComplete;
    const input = shadow().querySelector<HTMLInputElement>('.cell-input')!;
    input.value = 'platinum';
    input.dispatchEvent(new Event('input'));
    await ui.runCommand({ command: 'export-csv' });
    expect(saved[0]!.text).toContain('platinum');
    expect(saved[0]!.text).not.toContain('gold');
  });

  it('has what the catalog listed when the export was asked for, though somebody deletes the catalog meanwhile', async () => {
    const { catalog } = await openCatalog('Deleted meanwhile', [{ name: 'Shop' }]);
    answer = () => {
      app.session.deleteView(catalog);
      return { separator: 'comma' };
    };
    await ui.runCommand({ command: 'export-csv' });
    expect(saved.map(({ name }) => name)).toEqual(['Deleted-meanwhile.csv']);
    expect(saved[0]!.text).toContain(',Application Component,Shop\r\n');
  });

  it.each([
    ['Приложения и услуги', 'Приложения-и-услуги.csv'],
    ['Café / crème: v1.2', 'Café-crème-v1.2.csv'],
    ['…', 'catalog.csv'],
  ])('is named after the catalog “%s”: %s', async (label, name) => {
    await openCatalog(label, [{ name: 'Shop' }]);
    await ui.runCommand({ command: 'export-csv' });
    expect(saved.map((file) => file.name)).toEqual([name]);
  });

  it('says that an empty catalog has nothing to save, and that a diagram is no catalog', async () => {
    await openCatalog('Empty', []);
    await ui.runCommand({ command: 'export-csv' });
    expect(toast).toHaveBeenLastCalledWith('This catalog lists no elements yet, so there is nothing to save.', 'warning');

    const diagram = app.components.viewManager.getViews().find((v) => v.type === 'Diagram')!.iri;
    await ui.runCommand({ command: 'open-view', value: diagram });
    await ui.runCommand({ command: 'export-csv' });
    expect(toast).toHaveBeenLastCalledWith('Open a catalog to save it as CSV.', 'warning');
    expect(form).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
  });

  it('is saved from File › Export view › Save as CSV… too', async () => {
    await openCatalog('From the menu', [{ name: 'Shop' }]);
    ui.appToolbar.dispatchEvent(new CustomEvent('toolbar-command', { detail: { command: 'export-csv' satisfies ToolbarCommand } }));
    await vi.waitFor(() => expect(saved.map(({ name }) => name)).toEqual(['From-the-menu.csv']));
  });
});

describe('the headings of a catalog, and the names of listed values (Req 12.5)', () => {
  it('are the names in the Properties tab', async () => {
    const { iris, view } = await openCatalog('Same names', [
      {
        name: 'Shop',
        more: [
          [NAMESPACES.skos + 'definition', literal('Sells.', 'en')],
          [NAMESPACES.skos + 'altLabel', literal('Store', 'en')],
          [NAMESPACES.dcterms + 'identifier', literal('APP-17')],
          [NAMESPACES.arch + 'approvalState', namedNode(NAMESPACES.arch + 'Proposed')],
          [`${EX}costCenter`, literal('4711')],
        ],
      },
    ]);
    addCustomProperty(app.components.store, iris[0]!, 'Support contract', 'yes');
    view.refresh();
    await view.updateComplete;
    view.dispatchEvent(new CustomEvent('catalog-select', { detail: { iri: iris[0] }, bubbles: true, composed: true }));
    // The panel has the name and the definition in *Element information*, and the other properties in *Properties*.
    const panel = ui.propertyPanel;
    const inProperties = new Set<string>();
    for (const tab of ['info', 'properties'] as const) {
      panel.selectTab(tab);
      await panel.updateComplete;
      for (const name of panel.shadowRoot!.querySelectorAll('.field-name')) inProperties.add(name.textContent!.trim());
    }
    expect(headings()).toEqual(['Name', 'Definition', 'Approval state', 'Cost center', 'Identifier', 'Other name', 'Support contract']);
    expect(headings().filter((heading) => !inProperties.has(heading))).toEqual([]);
  });

  it('have the property’s IRI as their tooltip, and a listed value its own', async () => {
    const APPROVAL_STATE = NAMESPACES.arch + 'approvalState';
    await openCatalog('Approved', [{ name: 'Shop', more: [[APPROVAL_STATE, namedNode(NAMESPACES.arch + 'Proposed')]] }]);
    const heading = [...shadow().querySelectorAll('th')].find((th) => th.textContent!.trim() === 'Approval state')!;
    expect(heading.title).toBe(APPROVAL_STATE);
    const value = shadow().querySelectorAll('tbody td')[headings().indexOf('Approval state')]!.querySelector('div')!;
    expect([value.textContent!.trim(), value.title]).toEqual(['Proposed', NAMESPACES.arch + 'Proposed']);
    await ui.runCommand({ command: 'export-csv' });
    expect(saved[0]!.text).toContain('Proposed');
    expect(saved[0]!.text).not.toContain(NAMESPACES.arch);
  });
});
