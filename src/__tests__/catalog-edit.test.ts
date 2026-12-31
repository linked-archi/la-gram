// @vitest-environment jsdom

/**
 * A catalog's cells edited in place (Req 12.6), end to end: the real `createApp()` mounted by the real `mountUi()`, a
 * catalog opened in a tab, its cells double-clicked, typed in and left as a modeller does, and the model as the store
 * then holds it; each change made in the catalog a step to undo in its tab, and a custom property a column of its
 * name (Req 12.5). The last part has somebody else change the model while a cell is open (Req 12.7).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import type { CatalogView } from '../ui/views/catalog-view.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { addCustomProperty, customPropertiesOf } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const EX = 'https://example.org/ns#';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const { namedNode, literal, quad } = DataFactory;

let app: App;
let ui: MountedUi;
const dialogs: Dialogs = {
  prompt: vi.fn(async () => null),
  form: vi.fn(async () => null),
  confirm: vi.fn(async () => true),
  choose: vi.fn(async () => null),
  info: vi.fn(async () => undefined),
  toast: vi.fn(),
};

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  const root = document.createElement('div');
  document.body.append(root);
  ui = mountUi(app, root, { dialogs, pickFile: async () => null, saveFile: () => undefined });
  app.announceLoadedMetamodel();
}, 60_000);

afterAll(() => ui.dispose());

/** An element of the model, with these further statements, in a new catalog opened in the tab in use: the one tab. */
const catalogOf = async (elements: Array<{ label: string; more: Array<[string, ReturnType<typeof literal> | NamedNode]> }>) => {
  const { elementManager, viewManager, store } = app.components;
  ui.closeOtherPanes();
  const catalog = app.session.createView('Catalog', { label: 'Inventory', open: false });
  const iris = elements.map(({ label, more }) => {
    const iri = elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label }).value;
    store.addQuads(more.map(([p, o]) => quad(namedNode(iri), namedNode(p), o as never) as unknown as Quad));
    viewManager.addMember!(catalog, iri);
    return iri;
  });
  await ui.runCommand({ command: 'open-view', value: catalog });
  const view = ui.catalogView;
  view.refresh();
  await view.updateComplete;
  return { catalog, view, iris };
};

/** The model, each statement as written: what an edit that should write nothing leaves as it was. */
const written = () => modelQuads(app.components.store).map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.termType === 'Literal' ? JSON.stringify(q.object) : q.object.value}`).sort();
/** An element's values of a property: each literal's text with its language or datatype, a link's IRI. */
const valuesOf = (iri: string, predicate: string) =>
  app.components.store
    .getQuads(namedNode(iri) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode, null, DataFactory.defaultGraph() as unknown as NamedNode)
    .map((q) => {
      const o = q.object as { termType: string; value: string; language?: string; datatype?: { value: string } };
      return o.termType !== 'Literal' ? o.value : o.language ? `${o.value}@${o.language}` : `${o.value}^^${o.datatype!.value.replace(NAMESPACES.xsd, 'xsd:')}`;
    })
    .sort();

/** The cell of the row named `name`, in the column headed `column`. */
const cellOf = (view: CatalogView, name: string, column: string): HTMLElement => {
  const root = view.shadowRoot!;
  const index = [...root.querySelectorAll('th')].map((th) => th.textContent!.trim()).indexOf(column);
  const row = [...root.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('td')!.textContent!.includes(name))!;
  return row.querySelectorAll('td')[index] as HTMLElement;
};
/** Sends what a browser sends for a double-click: two presses with their clicks, and then `dblclick`. */
const doubleClick = (cell: HTMLElement): void => {
  const send = (type: string, detail: number) => cell.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, detail }));
  for (const detail of [1, 2]) for (const type of ['mousedown', 'mouseup', 'click']) send(type, detail);
  send('dblclick', 2);
};
const opened = async (view: CatalogView, cell: HTMLElement): Promise<HTMLInputElement | null> => {
  doubleClick(cell);
  await view.updateComplete;
  return view.shadowRoot!.querySelector<HTMLInputElement>('.cell-input');
};
const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input'));
};
const press = (input: HTMLInputElement, key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
/** The input left: a click elsewhere, or — in Chrome — the input taken away while it has the focus. */
const leave = (input: HTMLInputElement) => input.blur();
const pressPane = (element: Element) => element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
/** A cell double-clicked, typed in, and Enter pressed. */
const edit = async (view: CatalogView, name: string, column: string, text: string) => {
  const input = (await opened(view, cellOf(view, name, column)))!;
  type(input, text);
  press(input, 'Enter');
  await view.updateComplete;
};
/** A tab's steps to undo: its canvas's command stack, which keeps a catalog's while the tab shows it (Req 12.6). */
const stepsIn = (pane: { canvas: { getDiagram(): unknown } }) =>
  (pane.canvas.getDiagram() as { get(name: string): { canUndo(): boolean; canRedo(): boolean } }).get('commandStack');
const inUse = () => ui.panes().find((p) => p.inUse)!;
/** After the task that changed the model: the other panes are brought up to date then (SV-DD-2). */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
/** Ctrl+Z, pressed on what has the focus, or on the page. */
const ctrlZ = (target: EventTarget = document) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, composed: true, cancelable: true }));

describe('a catalog’s cell edited in place (Req 12.6)', () => {
  it('left with nothing changed, or by Escape, leaves the model as it was', async () => {
    const { view } = await catalogOf([{ label: 'Web shop', more: [[`${EX}tier`, literal('gold')]] }]);
    const before = written();
    leave((await opened(view, cellOf(view, 'Web shop', 'Tier')))!);
    await view.updateComplete;
    leave((await opened(view, cellOf(view, 'Web shop', 'Name')))!);
    await view.updateComplete;
    const input = (await opened(view, cellOf(view, 'Web shop', 'Tier')))!;
    type(input, 'silver');
    press(input, 'Escape');
    // As Chrome does: the input, taken away with the focus, is blurred.
    leave(input);
    await view.updateComplete;
    expect(written()).toEqual(before);
  });

  it('keeps a name in two languages, and every value of a property, though clicked into and away from', async () => {
    const { view, iris } = await catalogOf([
      { label: 'Shop', more: [[SKOS_PREF_LABEL, literal('Winkel', 'nl')], [`${EX}tag`, literal('alpha')], [`${EX}tag`, literal('beta')]] },
    ]);
    const before = written();
    expect(await opened(view, cellOf(view, 'Shop', 'Name'))).toBeNull();
    expect(await opened(view, cellOf(view, 'Shop', 'Tag'))).toBeNull();
    expect(written()).toEqual(before);
    expect(valuesOf(iris[0]!, SKOS_PREF_LABEL)).toEqual(['Shop@en', 'Winkel@nl']);
    expect(valuesOf(iris[0]!, `${EX}tag`)).toEqual(['alpha^^xsd:string', 'beta^^xsd:string']);
  });

  it('keeps an integer one, refusing text it does not admit, and a name in its language', async () => {
    const { view, iris } = await catalogOf([
      { label: 'Payments', more: [[`${EX}count`, literal('7', namedNode(NAMESPACES.xsd + 'integer'))]] },
    ]);
    const [payments] = iris as [string];
    let input = (await opened(view, cellOf(view, 'Payments', 'Count')))!;
    type(input, 'twelve');
    press(input, 'Enter');
    leave(input);
    await view.updateComplete;
    expect(valuesOf(payments, `${EX}count`)).toEqual(['7^^xsd:integer']);

    input = (await opened(view, cellOf(view, 'Payments', 'Count')))!;
    type(input, '12');
    press(input, 'Enter');
    await view.updateComplete;
    expect(valuesOf(payments, `${EX}count`)).toEqual(['12^^xsd:integer']);

    // Its only name in Dutch: edited, Dutch still.
    app.components.store.removeQuads(app.components.store.getQuads(namedNode(payments) as unknown as NamedNode, namedNode(SKOS_PREF_LABEL) as unknown as NamedNode));
    app.components.store.addQuads([quad(namedNode(payments), namedNode(SKOS_PREF_LABEL), literal('Betaling', 'nl')) as unknown as Quad]);
    view.refresh();
    await view.updateComplete;
    input = (await opened(view, cellOf(view, 'Betaling', 'Name')))!;
    type(input, 'Betalingen');
    press(input, 'Enter');
    await view.updateComplete;
    expect(valuesOf(payments, SKOS_PREF_LABEL)).toEqual(['Betalingen@nl']);
  });

  it('does not edit a link in place', async () => {
    const { view, iris } = await catalogOf([{ label: 'Ledger', more: [[`${EX}status`, namedNode('https://example.org/ref#active')]] }]);
    const before = written();
    expect(await opened(view, cellOf(view, 'Ledger', 'Status'))).toBeNull();
    expect(written()).toEqual(before);
    expect(valuesOf(iris[0]!, `${EX}status`)).toEqual(['https://example.org/ref#active']);
  });

  it('is a step of the catalog’s tab though the diagram beside is put in use before it is left, the diagram drawn anew', async () => {
    const { elementManager, viewManager } = app.components;
    ui.closeOtherPanes();
    // The model's diagram in the tab in use, showing an element; a catalog of it beside.
    const diagram = viewManager.getViews().find((v) => v.type === 'Diagram')!.iri;
    const iri = elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Archive' }).value;
    viewManager.addElementToView(diagram, iri, { x: 100, y: 100, width: 120, height: 55 });
    await ui.runCommand({ command: 'open-view', value: diagram });
    ui.diagramCanvas.syncFromStore();
    const catalog = app.session.createView('Catalog', { label: 'Archive list', open: false });
    viewManager.addMember!(catalog, iri);
    await ui.openBeside(catalog);
    const catalogPane = ui.panes().find((p) => p.viewIri === catalog)!;
    const diagramPane = ui.panes().find((p) => p.viewIri === diagram)!;
    const view = catalogPane.element.querySelector('catalog-view')!;
    view.refresh();
    await view.updateComplete;
    const registry = (diagramPane.canvas.getDiagram() as unknown as { get(name: string): { get(id: string): { businessObject: { label?: string } } | undefined } }).get('elementRegistry');
    const drawnName = () => registry.get(iri)?.businessObject.label;
    expect(drawnName()).toBe('Archive');

    pressPane(view);
    expect(inUse().id).toBe(catalogPane.id);
    const input = (await opened(view, cellOf(view, 'Archive', 'Name')))!;
    type(input, 'Archives');
    // A press on the diagram beside puts it in use before the input is left.
    pressPane(diagramPane.element);
    expect(inUse().id).toBe(diagramPane.id);
    leave(input);
    await view.updateComplete;
    expect(valuesOf(iri, SKOS_PREF_LABEL)).toEqual(['Archives@en']);
    // The diagram in use, which did not make the change, draws it; the step is the catalog's, not the diagram's.
    expect(drawnName()).toBe('Archives');
    expect(stepsIn(diagramPane).canUndo()).toBe(false);
    expect(stepsIn(catalogPane).canUndo()).toBe(true);

    // Undone in the catalog's tab: the old name, on the diagram beside as well.
    pressPane(view);
    await ui.runCommand({ command: 'undo' });
    await settled();
    expect(valuesOf(iri, SKOS_PREF_LABEL)).toEqual(['Archive@en']);
    expect(drawnName()).toBe('Archive');
  });
});

describe('a catalog’s changes, steps to undo in its tab (Req 12.6)', () => {
  it('takes a cell’s edit back on undo and makes it again on redo, the catalog showing each, as Ctrl+Z does', async () => {
    const { view, iris } = await catalogOf([{ label: 'Ledger book', more: [[`${EX}tier`, literal('gold')]] }]);
    const tier = () => valuesOf(iris[0]!, `${EX}tier`);
    await edit(view, 'Ledger book', 'Tier', 'silver');
    expect(tier()).toEqual(['silver^^xsd:string']);
    expect(stepsIn(inUse()).canUndo()).toBe(true);
    await ui.runCommand({ command: 'undo' });
    await view.updateComplete;
    expect(tier()).toEqual(['gold^^xsd:string']);
    expect(cellOf(view, 'Ledger book', 'Tier').textContent!.trim()).toBe('gold');
    await ui.runCommand({ command: 'redo' });
    await view.updateComplete;
    expect(tier()).toEqual(['silver^^xsd:string']);
    expect(cellOf(view, 'Ledger book', 'Tier').textContent!.trim()).toBe('silver');

    // Ctrl+Z typed in a cell is the cell's own; on the page, the catalog's tab's.
    const input = (await opened(view, cellOf(view, 'Ledger book', 'Tier')))!;
    ctrlZ(input);
    expect(tier()).toEqual(['silver^^xsd:string']);
    press(input, 'Escape');
    leave(input);
    await view.updateComplete;
    ctrlZ();
    expect(tier()).toEqual(['gold^^xsd:string']);
  });

  it('takes back, in turn, an element taken out of the catalog and the elements of a type added to it', async () => {
    const { elementManager, viewManager, store } = app.components;
    ui.closeOtherPanes();
    const catalog = app.session.createView('Catalog', { label: 'Staff', open: false });
    const clerk = elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Clerk' }).value;
    const porter = elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Porter' }).value;
    viewManager.addMember!(catalog, clerk);
    await ui.runCommand({ command: 'open-view', value: catalog });
    const view = ui.catalogView;
    view.refresh();
    await view.updateComplete;
    const members = () =>
      store
        .getQuads(null, namedNode(NAMESPACES.arch + 'inView') as unknown as NamedNode, namedNode(catalog) as unknown as NamedNode)
        .map((q) => q.subject.value)
        .sort();
    const rows = () => [...view.shadowRoot!.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')!.textContent!.trim());

    // Add › the business actors: the porter, one step.
    const select = view.shadowRoot!.querySelector<HTMLSelectElement>('.view-add select')!;
    select.value = `${AM4}BusinessActor`;
    select.dispatchEvent(new Event('change'));
    await view.updateComplete;
    expect(members()).toEqual([clerk, porter].sort());
    // ✕ on the clerk's row: another.
    const clerkRow = [...view.shadowRoot!.querySelectorAll('tbody tr')].find((tr) => tr.textContent!.includes('Clerk'))!;
    clerkRow.querySelector<HTMLButtonElement>('td.row-actions button')!.click();
    await view.updateComplete;
    expect(members()).toEqual([porter]);

    await ui.runCommand({ command: 'undo' });
    await view.updateComplete;
    expect(members()).toEqual([clerk, porter].sort());
    expect(rows()).toEqual(['Clerk', 'Porter']);
    await ui.runCommand({ command: 'undo' });
    await view.updateComplete;
    expect(members()).toEqual([clerk]);
    expect(rows()).toEqual(['Clerk']);
  });

  it('heads a custom property’s column by its name, edits its value in its pair, gives a pair with none one, adds a pair to an empty cell, and undoes each (Req 12.5)', async () => {
    const { view, iris } = await catalogOf([
      { label: 'Billing', more: [] },
      { label: 'Treasury', more: [] },
    ]);
    const [billing, treasury] = iris as [string, string];
    const { store } = app.components;
    const costCenter = addCustomProperty(store, billing, 'Cost center', '4711');
    addCustomProperty(store, billing, 'Budget', '450.50', undefined, undefined, 'EUR');
    addCustomProperty(store, billing, 'Omschrijving', 'Facturatie', undefined, 'nl');
    const note = addCustomProperty(store, treasury, 'Note', undefined);
    view.refresh();
    await view.updateComplete;
    const headers = [...view.shadowRoot!.querySelectorAll('th')].map((th) => th.textContent!.trim());
    expect(headers).toEqual(expect.arrayContaining(['Budget', 'Cost center', 'Omschrijving']));
    expect(headers).not.toContain('additionalProperty');
    /** An element's custom properties of a name: each pair, and what it says. */
    const said = (iri: string, name: string) =>
      customPropertiesOf(store, iri)
        .filter((p) => p.name === name)
        .map((p) => ({ iri: p.iri, values: p.values }));

    // Replaced in its pair, which keeps its IRI; an amount keeps its currency.
    await edit(view, 'Billing', 'Cost center', '4712');
    expect(said(billing, 'Cost center')).toEqual([{ iri: costCenter, values: [{ value: '4712' }] }]);
    await edit(view, 'Billing', 'Budget', '500');
    expect(said(billing, 'Budget').map((p) => p.values)).toEqual([[{ value: '500', currency: 'EUR' }]]);
    // An empty cell: a pair of its name added, written as its column's values are.
    await edit(view, 'Treasury', 'Cost center', '4800');
    expect(said(treasury, 'Cost center').map((p) => p.values)).toEqual([[{ value: '4800' }]]);
    await edit(view, 'Treasury', 'Omschrijving', 'Schatkist');
    expect(said(treasury, 'Omschrijving').map((p) => p.values)).toEqual([[{ value: 'Schatkist', language: 'nl' }]]);
    expect(cellOf(view, 'Treasury', 'Omschrijving').textContent!.replace(/\s+/g, ' ').trim()).toBe('Schatkist nl');
    // A pair with no value: given one, as text, as the Properties tab gives it.
    await edit(view, 'Treasury', 'Note', 'Vault');
    expect(said(treasury, 'Note')).toEqual([{ iri: note, values: [{ value: 'Vault' }] }]);

    for (let step = 0; step < 5; step++) await ui.runCommand({ command: 'undo' });
    expect(said(treasury, 'Note')).toEqual([{ iri: note, values: [] }]);
    expect(said(treasury, 'Omschrijving')).toEqual([]);
    expect(said(treasury, 'Cost center')).toEqual([]);
    expect(said(billing, 'Budget').map((p) => p.values)).toEqual([[{ value: '450.50', currency: 'EUR' }]]);
    expect(said(billing, 'Cost center')).toEqual([{ iri: costCenter, values: [{ value: '4711' }] }]);
  });

  it('keeps its steps while another tab is in use, and begins them again when another view opens in its tab', async () => {
    const { view, iris, catalog } = await catalogOf([{ label: 'Vault', more: [[`${EX}tier`, literal('gold')]] }]);
    const tier = () => valuesOf(iris[0]!, `${EX}tier`);
    await edit(view, 'Vault', 'Tier', 'silver');
    const catalogPane = inUse();
    // A diagram in a tab of its own, put in use: undo there is the diagram's, and leaves the catalog's edit.
    const diagram = app.components.viewManager.getViews().find((v) => v.type === 'Diagram')!.iri;
    await ui.openInNewTab(diagram);
    expect(inUse().viewIri).toBe(diagram);
    await ui.runCommand({ command: 'undo' });
    expect(tier()).toEqual(['silver^^xsd:string']);
    // The catalog's tab put in use again: its step is undone.
    ui.usePane(ui.panes().findIndex((p) => p.id === catalogPane.id));
    expect(inUse().id).toBe(catalogPane.id);
    await ui.runCommand({ command: 'undo' });
    expect(tier()).toEqual(['gold^^xsd:string']);
    await ui.runCommand({ command: 'redo' });
    expect(stepsIn(inUse()).canUndo()).toBe(true);

    // Another view opened in its tab: its steps begin again, and again when the catalog opens there once more.
    const other = app.session.createView('Catalog', { label: 'Other list', open: false });
    await ui.runCommand({ command: 'open-view', value: other });
    expect(stepsIn(inUse()).canUndo()).toBe(false);
    await ui.runCommand({ command: 'open-view', value: catalog });
    expect(stepsIn(inUse()).canUndo()).toBe(false);
    await ui.runCommand({ command: 'undo' });
    expect(tier()).toEqual(['silver^^xsd:string']);

    // An edit in the Properties tab, made with the catalog in use, is a step of its tab too.
    ui.propertyPanel.dispatchEvent(
      new CustomEvent('property-edit', { detail: { elementIri: iris[0], predicate: `${EX}tier`, value: 'bronze', datatype: NAMESPACES.xsd + 'string', previous: 'silver' } }),
    );
    expect(tier()).toEqual(['bronze^^xsd:string']);
    await ui.runCommand({ command: 'undo' });
    expect(tier()).toEqual(['silver^^xsd:string']);

    // A matrix opened in its tab keeps none.
    const matrix = app.session.createView('Matrix', { label: 'Grid', open: false });
    await ui.runCommand({ command: 'open-view', value: matrix });
    expect(ui.activeCanvasView()).toBe('matrix');
    expect(ui.diagramCanvas.recordChange(() => undefined)).toBe(false);
  });

  it('records a view deleted from the model tree with it in use, as a diagram does: undo brings the view back', async () => {
    const { catalog } = await catalogOf([{ label: 'Kiosk', more: [] }]);
    const { viewManager } = app.components;
    const doomed = app.session.createView('Diagram', { label: 'Doomed', open: false });
    ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'delete-view', iri: doomed, kind: 'view' } }));
    await vi.waitFor(() => expect(viewManager.getView(doomed)).toBeUndefined());
    expect(inUse().viewIri).toBe(catalog);
    await ui.runCommand({ command: 'undo' });
    expect(viewManager.getView(doomed)).toBeDefined();
  });

  it('records a change of the whole model made with it in use as one more step, and keeps its steps before it (Req 9.14)', async () => {
    const { view, iris } = await catalogOf([{ label: 'Depot', more: [[`${EX}tier`, literal('gold')]] }]);
    const said = () => [...valuesOf(iris[0]!, `${EX}tier`), ...valuesOf(iris[0]!, `${EX}note`)];
    await edit(view, 'Depot', 'Tier', 'silver');
    const note = quad(namedNode(iris[0]!), namedNode(`${EX}note`), literal('merged')) as unknown as Quad;
    // As a merge makes one.
    expect(ui.recordWholeChange({ removed: [], added: [] }, () => app.components.store.addQuads([note]))).toBe(true);
    expect(said()).toEqual(['silver^^xsd:string', 'merged^^xsd:string']);
    await ui.runCommand({ command: 'undo' });
    expect(said()).toEqual(['silver^^xsd:string']);
    await ui.runCommand({ command: 'undo' });
    expect(said()).toEqual(['gold^^xsd:string']);
    await ui.runCommand({ command: 'redo' });
    await ui.runCommand({ command: 'redo' });
    expect(said()).toEqual(['silver^^xsd:string', 'merged^^xsd:string']);
    // The table shows the column that the change brought.
    await view.updateComplete;
    expect(cellOf(view, 'Depot', 'Note').textContent!.trim()).toBe('merged');
  });
});

describe('a catalog’s cell that is open while somebody else changes the model (Req 12.7)', () => {
  const integer = (value: string) => literal(value, namedNode(NAMESPACES.xsd + 'integer'));
  /** Has somebody else change the model. The application hears only that it has changed. */
  const change = async (apply: () => void) => {
    apply();
    app.components.eventBus.emit('model-changed', { origin: 'remote' });
    await settled();
  };
  /** Gives a property these values, in place of the ones that it has. */
  const setValues = (iri: string, predicate: string, ...values: Array<ReturnType<typeof literal>>) => {
    const { store } = app.components;
    store.removeQuads(store.getQuads(namedNode(iri) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode));
    store.addQuads(values.map((value) => quad(namedNode(iri), namedNode(predicate), value) as unknown as Quad));
  };
  /** Double-clicks a cell and types a text in it. The cell stays open. */
  const typeIn = async (view: CatalogView, name: string, column: string, text: string): Promise<HTMLInputElement> => {
    const input = (await opened(view, cellOf(view, name, column)))!;
    type(input, text);
    return input;
  };
  const openCell = (view: CatalogView) => view.shadowRoot!.querySelector<HTMLInputElement>('.cell-input');
  const enter = async (view: CatalogView, input: HTMLInputElement) => {
    press(input, 'Enter');
    await view.updateComplete;
  };

  it('saves the text to its own element, also when the rows have another order by then', async () => {
    const { view, iris } = await catalogOf([
      { label: 'Billing', more: [[`${EX}count`, integer('1')]] },
      { label: 'Checkout', more: [[`${EX}count`, integer('2')]] },
      { label: 'Delivery', more: [[`${EX}count`, integer('3')]] },
    ]);
    const [billing, checkout, delivery] = iris as [string, string, string];
    const input = await typeIn(view, 'Checkout', 'Count', '12');
    await change(() => setValues(delivery, SKOS_PREF_LABEL, literal('Accounts', 'en')));
    await change(() => setValues(billing, `${EX}count`, integer('10')));
    expect(openCell(view)).toBe(input);
    type(input, '1234');
    await enter(view, input);
    expect([billing, checkout, delivery].map((iri) => valuesOf(iri, `${EX}count`))).toEqual([['10^^xsd:integer'], ['1234^^xsd:integer'], ['3^^xsd:integer']]);
    expect([...view.shadowRoot!.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')!.textContent!.trim())).toEqual(['Accounts', 'Billing', 'Checkout']);
  });

  it('leaves the cell open when the application shows the same catalog again', async () => {
    const { view, catalog } = await catalogOf([{ label: 'Depository', more: [[`${EX}count`, integer('7')]] }]);
    const input = await typeIn(view, 'Depository', 'Count', '12');
    // The application announces the open view again when it takes over the model of a room.
    app.components.eventBus.emit('view-opened', { viewIri: catalog });
    await settled();
    await view.updateComplete;
    expect(openCell(view)).toBe(input);
    expect(input.value).toBe('12');
    press(input, 'Escape');
    await view.updateComplete;
  });

  it('replaces the value that somebody else has given, if the property takes one, and otherwise keeps both', async () => {
    const { view, iris } = await catalogOf([{ label: 'Till', more: [[`${EX}count`, integer('7')]] }]);
    const [till] = iris as [string];
    let input = await typeIn(view, 'Till', 'Name', 'Cash desk');
    await change(() => setValues(till, SKOS_PREF_LABEL, literal('Checkout', 'en')));
    await enter(view, input);
    expect(valuesOf(till, SKOS_PREF_LABEL)).toEqual(['Cash desk@en']);

    input = await typeIn(view, 'Cash desk', 'Count', '12');
    await change(() => setValues(till, `${EX}count`, integer('8')));
    await enter(view, input);
    expect(valuesOf(till, `${EX}count`)).toEqual(['12^^xsd:integer', '8^^xsd:integer']);
    expect([...cellOf(view, 'Cash desk', 'Count').querySelectorAll('div')].map((value) => value.textContent!.trim()).sort()).toEqual(['12', '8']);
  });

  it('adds a custom property again that somebody else has deleted', async () => {
    const { store } = app.components;
    const { view, iris } = await catalogOf([{ label: 'Payroll', more: [] }]);
    const [payroll] = iris as [string];
    const pair = addCustomProperty(store, payroll, 'Cost center', '4711');
    await change(() => undefined);
    await view.updateComplete;
    const input = await typeIn(view, 'Payroll', 'Cost center', '4712');
    await change(() => {
      store.removeQuads(store.getQuads(namedNode(pair) as unknown as NamedNode));
      store.removeQuads(store.getQuads(null, null, namedNode(pair) as unknown as NamedNode));
    });
    expect(customPropertiesOf(store, payroll)).toEqual([]);
    await enter(view, input);
    expect(customPropertiesOf(store, payroll).map((p) => [p.name, p.values])).toEqual([['Cost center', [{ value: '4712' }]]]);
  });

  it('leaves nothing of an element that somebody else has deleted, and says that the text was not written', async () => {
    const { view, iris } = await catalogOf([
      { label: 'Kiosk', more: [[`${EX}count`, integer('7')]] },
      { label: 'Museum', more: [[`${EX}count`, integer('8')]] },
    ]);
    const [kiosk] = iris as [string];
    await typeIn(view, 'Kiosk', 'Count', '12');
    await change(() => app.components.elementManager.deleteElement(kiosk));
    await view.updateComplete;
    expect(openCell(view)).toBeNull();
    expect(app.components.store.getQuads(namedNode(kiosk) as unknown as NamedNode)).toEqual([]);
    expect(view.shadowRoot!.querySelector('.catalog-notice')!.textContent!.trim()).toBe('“12” was not written, because “Kiosk” has been deleted.');
  });

  it.each<[string, boolean]>([
    ['its tab closes', true],
    ['another view opens in the only tab', false],
  ])('saves the text when somebody else deletes the catalog: %s', async (_what, withAnotherTab) => {
    const { view, iris, catalog } = await catalogOf([{ label: 'Harbour', more: [[`${EX}count`, integer('7')]] }]);
    const catalogPane = inUse();
    if (withAnotherTab) {
      await ui.openInNewTab(app.components.viewManager.getViews().find((v) => v.type === 'Diagram')!.iri);
      ui.usePane(ui.panes().findIndex((p) => p.id === catalogPane.id));
    }
    await typeIn(view, 'Harbour', 'Count', '12');
    await change(() => app.components.viewManager.deleteView(catalog));
    expect(ui.panes().some((p) => p.viewIri === catalog)).toBe(false);
    expect(ui.panes().some((p) => p.id === catalogPane.id)).toBe(!withAnotherTab);
    expect(valuesOf(iris[0]!, `${EX}count`)).toEqual(['12^^xsd:integer']);
  });
});
