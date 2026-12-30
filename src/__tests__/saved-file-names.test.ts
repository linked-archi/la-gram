// @vitest-environment jsdom

/**
 * The names of the files that la-gram saves, in the application as it is mounted, with the bundled ArchiMate 4
 * metamodel. A file is named after what it holds, and the letters of every script stay in its name. The file name of a
 * catalog is tested in `catalog-csv.test.ts`.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { ARCHIMATE3_METAMODEL } from '../import-export/index.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import type { ToolbarCommand } from '../ui/panels/app-toolbar.js';
import { resolveLimits } from '../ui/panels/graph-force.js';
import type { RdfDownloadDetail } from '../ui/panels/rdf-panel.js';
import { layOutDock } from '../ui/__tests__/dock-layout.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';

let app: App;
let ui: MountedUi;
/** The names of the files saved. */
const saved: string[] = [];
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
  ui = mountUi(app, root, { dialogs, pickFile: async () => null, saveFile: (_content, name) => void saved.push(name) });
  layOutDock(ui.shell);
  app.announceLoadedMetamodel();
}, 60_000);

beforeEach(() => {
  saved.length = 0;
});

afterAll(() => ui.dispose());

/** Creates a business actor with this name in the model, and returns its IRI. */
const actor = (label: string): string =>
  app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label }).value;

/** Runs a command of the File menu, and returns the names of the files that it saves. */
const savedBy = async (command: ToolbarCommand, value?: string): Promise<string[]> => {
  await ui.runCommand({ command, ...(value ? { value } : {}) });
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  return saved.splice(0);
};

describe('the names of saved files', () => {
  it.each([
    ['Acme online shop', 'Acme-online-shop'],
    ['Онлайн магазин', 'Онлайн-магазин'],
    ['Ηλεκτρονικό κατάστημα (2026)', 'Ηλεκτρονικό-κατάστημα-2026'],
    ['オンラインショップ', 'オンラインショップ'],
    ['Café / crème: v1.2.', 'Café-crème-v1.2'],
    ['…', 'model'],
  ])('a model named “%s” is saved as %s, whatever the format', async (label, name) => {
    app.session.renameModel(label);
    expect(await savedBy('save')).toEqual([`${name}.trig`]);
    expect(await savedBy('save-as', 'turtle')).toEqual([`${name}.ttl`]);
    expect(await savedBy('save-no-geometry')).toEqual([`${name}.no-geometry.ttl`]);
  });

  it('an ArchiMate exchange file is named after the model', async () => {
    const other = await createApp();
    other.session.newModel({ label: 'Онлайн магазин', metamodelIris: [ARCHIMATE3_METAMODEL] });
    expect(other.exportArchiMate().fileName).toBe('Онлайн-магазин.xml');
  });

  it.each([
    ['How the shop serves its customers', 'How-the-shop-serves-its-customers.svg'],
    ['Как магазинът обслужва клиентите си', 'Как-магазинът-обслужва-клиентите-си.svg'],
    ['Πώς; (σχέδιο)', 'Πώς-σχέδιο.svg'],
    ['?', 'view.svg'],
  ])('the picture of a diagram named “%s” is saved as %s', async (label, name) => {
    const view = app.session.createView('Diagram', { label, open: false });
    app.components.viewManager.addElementToView(view, actor('Клиент'), { x: 40, y: 40, width: 120, height: 55 });
    await ui.runCommand({ command: 'open-view', value: view });
    expect(await savedBy('export-svg')).toEqual([name]);
  });

  it('the RDF of an element or a view is named after it, and that of several elements is named “selection”', () => {
    const download = (selectedIris: string[], scope: RdfDownloadDetail['scope'] = 'selection'): string[] => {
      const detail: RdfDownloadDetail = { format: 'turtle', profile: 'full', provenance: true, scope, selectedIris };
      ui.rdfPanel.dispatchEvent(new CustomEvent('rdf-download', { detail }));
      return saved.splice(0);
    };
    const [cashier, unnamed] = [actor('Касиер на смяна'), actor('!')];
    expect(download([cashier])).toEqual(['Касиер-на-смяна.ttl']);
    expect(download([unnamed])).toEqual(['rdf.ttl']);
    expect(download([cashier, unnamed])).toEqual(['selection.ttl']);
    app.session.openView(app.session.createView('Diagram', { label: 'Каса и склад', open: false }));
    expect(download([], 'view')).toEqual(['Каса-и-склад.ttl']);
  });

  it('the statements and the query of the graph are named after the element in its middle', async () => {
    // jsdom draws nothing, so the drawing is replaced by one that does nothing.
    ui.graphPanel.viewFactory = () => ({
      show: () => undefined,
      relayout: () => undefined,
      fit: () => undefined,
      resize: () => undefined,
      highlight: () => undefined,
      positions: () => new Map(),
      pause: () => undefined,
      setForceParams: () => undefined,
      layoutStats: () => ({ layout: 'force', drawnBy: 'force', limits: resolveLimits() }),
      drawing: () => ({ layout: 'force', positions: new Map(), zoom: 1, pan: { x: 0, y: 0 }, following: true, settled: true }),
      destroy: () => undefined,
    });
    ui.selectConcept(actor('Доставчик №1'));
    ui.showBottomTab('graph');
    const button = (file: string) => ui.graphPanel.shadowRoot!.querySelector<HTMLButtonElement>(`[data-export="${file}"]`)!;
    await vi.waitFor(() => expect(button('turtle').disabled).toBe(false));
    button('turtle').click();
    button('sparql').click();
    expect(saved).toEqual(['Доставчик-1-graph.ttl', 'Доставчик-1-graph-select.rq']);
  });
});
