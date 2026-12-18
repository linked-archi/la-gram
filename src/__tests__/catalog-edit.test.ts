// @vitest-environment jsdom

/**
 * A catalog's cells edited in place (Req 12.6), end to end: the real `createApp()` mounted by the real `mountUi()`, a
 * catalog opened in a tab, its cells double-clicked, typed in and left as a modeller does, and the model as the store
 * then holds it.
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

/** An element of the model, with these further statements, in a new catalog opened in the tab in use. */
const catalogOf = async (elements: Array<{ label: string; more: Array<[string, ReturnType<typeof literal> | NamedNode]> }>) => {
  const { elementManager, viewManager, store } = app.components;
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
const opened = async (view: CatalogView, cell: HTMLElement): Promise<HTMLInputElement | null> => {
  cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await view.updateComplete;
  return view.shadowRoot!.querySelector<HTMLInputElement>('.cell-input');
};
const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input'));
};
const press = (input: HTMLInputElement, key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
/** The input left: a click elsewhere, or — in Chrome — the input taken away while it has the focus. */
const leave = (input: HTMLInputElement) => input.dispatchEvent(new FocusEvent('blur'));
const pressPane = (element: Element) => element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));

describe('a catalog’s cell edited in place (Req 12.6)', () => {
  it('left with nothing changed, or by Escape, leaves the model as it was', async () => {
    const { view } = await catalogOf([{ label: 'Web shop', more: [[`${EX}tier`, literal('gold')]] }]);
    const before = written();
    leave((await opened(view, cellOf(view, 'Web shop', 'tier')))!);
    await view.updateComplete;
    leave((await opened(view, cellOf(view, 'Web shop', 'prefLabel')))!);
    await view.updateComplete;
    const input = (await opened(view, cellOf(view, 'Web shop', 'tier')))!;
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
    expect(await opened(view, cellOf(view, 'Shop', 'prefLabel'))).toBeNull();
    expect(await opened(view, cellOf(view, 'Shop', 'tag'))).toBeNull();
    expect(written()).toEqual(before);
    expect(valuesOf(iris[0]!, SKOS_PREF_LABEL)).toEqual(['Shop@en', 'Winkel@nl']);
    expect(valuesOf(iris[0]!, `${EX}tag`)).toEqual(['alpha^^xsd:string', 'beta^^xsd:string']);
  });

  it('keeps an integer one, refusing text it does not admit, and a name in its language', async () => {
    const { view, iris } = await catalogOf([
      { label: 'Payments', more: [[`${EX}count`, literal('7', namedNode(NAMESPACES.xsd + 'integer'))]] },
    ]);
    const [payments] = iris as [string];
    let input = (await opened(view, cellOf(view, 'Payments', 'count')))!;
    type(input, 'twelve');
    press(input, 'Enter');
    leave(input);
    await view.updateComplete;
    expect(valuesOf(payments, `${EX}count`)).toEqual(['7^^xsd:integer']);

    input = (await opened(view, cellOf(view, 'Payments', 'count')))!;
    type(input, '12');
    press(input, 'Enter');
    await view.updateComplete;
    expect(valuesOf(payments, `${EX}count`)).toEqual(['12^^xsd:integer']);

    // Its only name in Dutch: edited, Dutch still.
    app.components.store.removeQuads(app.components.store.getQuads(namedNode(payments) as unknown as NamedNode, namedNode(SKOS_PREF_LABEL) as unknown as NamedNode));
    app.components.store.addQuads([quad(namedNode(payments), namedNode(SKOS_PREF_LABEL), literal('Betaling', 'nl')) as unknown as Quad]);
    view.refresh();
    await view.updateComplete;
    input = (await opened(view, cellOf(view, 'Betaling', 'prefLabel')))!;
    type(input, 'Betalingen');
    press(input, 'Enter');
    await view.updateComplete;
    expect(valuesOf(payments, SKOS_PREF_LABEL)).toEqual(['Betalingen@nl']);
  });

  it('does not edit a link in place', async () => {
    const { view, iris } = await catalogOf([{ label: 'Ledger', more: [[`${EX}status`, namedNode('https://example.org/ref#active')]] }]);
    const before = written();
    expect(await opened(view, cellOf(view, 'Ledger', 'status'))).toBeNull();
    expect(written()).toEqual(before);
    expect(valuesOf(iris[0]!, `${EX}status`)).toEqual(['https://example.org/ref#active']);
  });

  it('is the model’s change, told to the other panes, and no diagram’s step to undo, though one is put in use before it is left', async () => {
    const { elementManager, viewManager, store } = app.components;
    // The model's diagram in the tab in use, a catalog beside it.
    const diagram = viewManager.getViews().find((v) => v.type === 'Diagram')!.iri;
    await ui.runCommand({ command: 'open-view', value: diagram });
    const catalog = app.session.createView('Catalog', { label: 'Archive list', open: false });
    const iri = elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Archive' }).value;
    store.addQuads([quad(namedNode(iri), namedNode(`${EX}tier`), literal('gold')) as unknown as Quad]);
    viewManager.addMember!(catalog, iri);
    await ui.openBeside(catalog);
    const iris = [iri];
    const catalogPane = ui.panes().find((p) => p.viewIri === catalog)!;
    const diagramPane = ui.panes().find((p) => p.viewIri === diagram)!;
    const view = catalogPane.element.querySelector('catalog-view')!;
    view.refresh();
    await view.updateComplete;
    const changes = vi.fn();
    app.components.eventBus.on('model-changed', changes);
    try {
      pressPane(view);
      expect(ui.panes().find((p) => p.inUse)!.id).toBe(catalogPane.id);
      const input = (await opened(view, cellOf(view, 'Archive', 'tier')))!;
      type(input, 'platinum');
      // A press on the diagram beside puts it in use before the input is left.
      pressPane(diagramPane.element);
      expect(ui.panes().find((p) => p.inUse)!.id).toBe(diagramPane.id);
      leave(input);
      await view.updateComplete;
      expect(valuesOf(iris[0]!, `${EX}tier`)).toEqual(['platinum^^xsd:string']);
      expect(changes).toHaveBeenCalledWith(expect.objectContaining({ detail: { origin: 'properties', iri: iris[0] } }));
      const commands = (diagramPane.canvas.getDiagram() as unknown as { get(name: string): { canUndo(): boolean } }).get('commandStack');
      expect(commands.canUndo()).toBe(false);
    } finally {
      app.components.eventBus.off('model-changed', changes);
    }
  });
});
