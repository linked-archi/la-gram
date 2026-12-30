// @vitest-environment jsdom

/**
 * The whole workbench, end to end: the real `createApp()` (bundled metamodels,
 * Oxigraph, validation) mounted by the real `mountUi()`, driven through the
 * commands the toolbar and the model tree issue. Dialogs and file I/O are
 * scripted; nothing else is stubbed.
 */

import { describe, it, expect, beforeAll, afterAll, onTestFinished, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_OFFERED_METAMODELS } from '../offered-metamodels.js';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { createApp, type App } from '../app.js';
import { modelTitle, mountUi, VIOLATION_MARKER, type MountedUi } from '../ui/mount-ui.js';
import type { DetailBlock, DetailsOptions, Dialogs, FormField, FormOptions, FormValues } from '../ui/dialogs.js';
import type { NamedPicker } from '../ui/panels/named-picker.js';
import { labelOf, modelQuads, readModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import { deleteNamedStyleChange, deleteStyleSetChange, namedStyleOf, styleSetsOf, type StyleSetEdit } from '@linked.archi/kernel/model-manager/style-sets.js';
import { savedLookOf } from '@linked.archi/kernel/model-manager/concept-styles.js';
import { addCustomProperty, addCustomPropertyValues, customPropertiesOf } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { layOutDock } from '../ui/__tests__/dock-layout.js';
import { rememberImageSize } from '../ui/canvas/rdf-renderer.js';
import { forgetGlyphInsides } from '../ui/canvas/glyph-insides.js';
import { KEPT_PICTURE_LIMIT } from '../ui/panels/property-panel.js';
import { resolveLimits } from '../ui/panels/graph-force.js';
import { parseArchiMateExchange } from '../import-export/archimate-importer.js';
import { fileNameOf } from '../import-export/file-name.js';
import { deleteOverlayChange, newOverlayChange, overlaysOf } from '@linked.archi/kernel/model-manager/overlays.js';
import { ANNOTATIONS_OFF, NEW_OVERLAY } from '../ui/canvas/annotating.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const AM3 = 'https://meta.linked.archi/archimate3/onto#';
const archq = (id: string) => 'https://meta.linked.archi/core-questions#' + id;
const am4q = (id: string) => 'https://meta.linked.archi/archimate4/questions#' + id;
const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;

/**
 * For a test that switches presentation many times: each switch generates the palette again, over a copy of the
 * metamodels — a fifth of a second on a developer's machine, seconds on a CI runner on Node 22, most of them spent
 * collecting the copy (`vitest.config.ts`).
 */
const SWITCHING_PRESENTATIONS = process.env.CI ? 180_000 : 60_000;

/**
 * Dialogs answering from a script: prompts pop answers, confirms say yes, and
 * forms pop an answer merged over the fields' initial values (`null` cancels;
 * an empty script accepts the defaults).
 */
function scriptedDialogs() {
  const answers: Array<string | null> = [];
  const forms: Array<FormValues | null> = [];
  const confirms: string[] = [];
  const dialogs: Dialogs = {
    prompt: vi.fn(async () => (answers.length > 0 ? answers.shift()! : null)),
    form: vi.fn(async (_title: string, fields: FormField[], options?: FormOptions) => {
      const answer = forms.length > 0 ? forms.shift()! : {};
      if (answer === null) return null;
      const values: FormValues = { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...answer };
      const problem = options?.validate?.(values);
      if (problem) throw new Error(`form rejected: ${problem}`);
      return values;
    }),
    confirm: vi.fn(async (title: string) => {
      confirms.push(title);
      return true;
    }),
    choose: vi.fn(async () => (answers.length > 0 ? answers.shift()! : null)),
    info: vi.fn(async () => undefined),
    toast: vi.fn(),
  };
  return { dialogs, answers, forms, confirms };
}

let app: App;
let ui: MountedUi;
let script: ReturnType<typeof scriptedDialogs>;
let files: Array<{ name: string; text: string }>;
let saved: Array<{ content: string | Blob; fileName: string; mediaType: string }>;

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
  script = scriptedDialogs();
  files = [];
  saved = [];
  const root = document.createElement('div');
  document.body.append(root);
  ui = mountUi(app, root, {
    dialogs: script.dialogs,
    pickFile: async () => files.shift() ?? null,
    saveFile: (content, fileName, mediaType) => {
      saved.push({ content, fileName, mediaType });
    },
  });
  layOutDock(ui.shell);
  app.announceLoadedMetamodel();
}, 60_000);

afterAll(() => ui.dispose());

const contents = () => readModelContents(app.components.store, app.components.viewManager.getViews());

describe('the workbench', () => {
  it('starts with a new model conforming to ArchiMate 4.0, one open diagram, and a palette', () => {
    expect(app.session.metamodelIris()).toEqual(['https://meta.linked.archi/archimate4/metamodel#ArchiMate4']);
    expect(app.session.activeViewIri).toBeDefined();
    expect(app.components.viewManager.getViews()).toHaveLength(1);
    // Its tab, the one: no list of views in the top bar (Req 24.4, VT-DD-4).
    expect(ui.panes().map((p) => p.viewIri)).toEqual([app.session.activeViewIri]);
    expect(ui.appToolbar.shadowRoot!.querySelector('select[aria-label="Open view"]')).toBeNull();
    expect(ui.palettePanel.palette.elementGroups.length).toBeGreaterThan(0);
    expect(ui.appToolbar.loadedMetamodels.map((m) => m.label)).toEqual(['ArchiMate 4.0 Metamodel']);
    expect(ui.appToolbar.presentationContexts.length).toBeGreaterThan(0);
    // "Add property" is served by the catalog: what applies to the concept, never geometry.
    const actor = app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!).value;
    const suggested = ui.propertyPanel.catalog!.suggest(actor);
    expect(suggested.map((p) => p.iri)).toContain(NAMESPACES.skos + 'altLabel');
    expect(suggested.map((p) => p.iri)).not.toContain(NAMESPACES.skos + 'definition');
    expect(suggested.some((p) => p.iri.startsWith(NAMESPACES['arch-vis']))).toBe(false);
    app.components.elementManager.deleteElement(actor);
  });

  it('keeps the RDF panel hidden until toggled, then shows the live model as Turtle', async () => {
    expect(ui.isRdfPanelOpen()).toBe(false);
    expect([ui.appToolbar.rdfOpen, ui.rdfPanel.active]).toEqual([false, false]);
    expect(ui.rdfPanel.text).toBe(''); // nothing serialized while hidden

    await ui.runCommand({ command: 'toggle-rdf' });
    expect(ui.isRdfPanelOpen()).toBe(true);
    expect(ui.appToolbar.rdfOpen).toBe(true);
    // The open view, by default: the view itself, not the whole model.
    expect(ui.rdfPanel.scope).toBe('view');
    // The view, `{ns}view/{uuid}`, by the views' prefix (DD-41).
    const viewName = app.session.activeViewIri!.slice(`${app.session.namespace()!.namespace}view/`.length);
    expect(ui.rdfPanel.text).toMatch(new RegExp(`^mv:${viewName} a `, 'm'));
    expect(ui.rdfPanel.text).not.toMatch(/^m:model a arch:Model;/m);
    // The whole model, as Save writes it.
    ui.rdfPanel.scope = 'model';
    expect(ui.rdfPanel.text).toMatch(/^m:model a arch:Model;/m);
    expect(ui.rdfPanel.text).toContain(`@prefix m: <${app.session.namespace()!.namespace}>.`);
    expect(ui.rdfPanel.text).not.toContain('owl:Ontology');

    // A new element appears after the (debounced) refresh, and selecting it
    // marks its statements.
    const el = app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, {
      label: 'Visible in Turtle',
    }).value;
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.rdfPanel.refresh();
    expect(ui.rdfPanel.text).toContain('Visible in Turtle');
    ui.selectConcept(el);
    await ui.rdfPanel.updateComplete;
    expect(ui.rdfPanel.shadowRoot!.querySelector(`.rdf-block.selected`)?.getAttribute('data-subject')).toBe(el);

    app.components.elementManager.deleteElement(el);

    // Several selected on the canvas: the selection scope shows them all.
    const placeTwo = ['First on canvas', 'Second on canvas'].map((label, i) => {
      const iri = app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label }).value;
      app.components.viewManager.addElementToView(app.session.activeViewIri!, iri, { x: 100 + 200 * i, y: 300, width: 120, height: 55 });
      return iri;
    });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const diagram = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    diagram.get('selection').select(placeTwo.map((iri) => diagram.get('elementRegistry').get(iri)));
    ui.rdfPanel.scope = 'selection';
    await ui.rdfPanel.updateComplete;
    expect(ui.rdfPanel.text).toContain('First on canvas');
    expect(ui.rdfPanel.text).toContain('Second on canvas');
    expect(ui.rdfPanel.shadowRoot!.querySelector('.caption')!.textContent).toBe('2 selected');
    for (const iri of placeTwo) app.components.elementManager.deleteElement(iri);
    ui.rdfPanel.scope = 'view';

    // Its group's ⤢ lays it over the workspace, and the panel knows that it is (WB-DD-3). In the dock, its tab names
    // it and it has no title or ⤢ of its own, which it has lying over the canvas in a narrow window (WB-DD-15).
    expect([ui.rdfPanel.docked, ui.rdfPanel.shadowRoot!.querySelector('.title'), ui.rdfPanel.shadowRoot!.querySelector('button.maximize')]).toEqual([
      true,
      null,
      null,
    ]);
    const maximize = () =>
      ui.shell.shadowRoot!.querySelector<HTMLButtonElement>('.dv-groupview[data-panels~="rdf"] .group-action[data-action="maximize"]')!;
    maximize().click();
    expect([ui.workbench.isMaximized('rdf'), ui.rdfPanel.maximized]).toEqual([true, true]);
    // A view opened meanwhile — a concept picked in it, drawn in another view — opens behind it: the reading goes on.
    const shown = app.session.activeViewIri!;
    const behind = app.session.createView('Diagram', { label: 'Behind the RDF panel', open: false });
    await app.session.openView(behind);
    expect(ui.workbench.isMaximized('rdf')).toBe(true);
    await app.session.openView(shown);
    app.components.viewManager.deleteView(behind);
    app.components.eventBus.emit('views-changed', {});
    maximize().click();
    expect([ui.workbench.isMaximized('rdf'), ui.rdfPanel.maximized]).toEqual([false, false]);
    // Hidden while over the workspace, it is put back.
    maximize().click();
    await ui.runCommand({ command: 'toggle-rdf' });
    expect(ui.isRdfPanelOpen()).toBe(false);
    expect([ui.workbench.isMaximized('rdf'), ui.rdfPanel.maximized, ui.appToolbar.rdfOpen]).toEqual([false, false, false]);
  });

  it('shows the palette on the right by default; the toolbar toggle hides and shows it', async () => {
    expect(ui.isPaletteOpen()).toBe(true);
    expect(ui.appToolbar.paletteOpen).toBe(true);
    await ui.runCommand({ command: 'toggle-palette' });
    expect(ui.isPaletteOpen()).toBe(false);
    expect(ui.workbench.isVisible('palette')).toBe(false);
    expect(ui.appToolbar.paletteOpen).toBe(false);
    await ui.runCommand({ command: 'toggle-palette' });
    expect(ui.isPaletteOpen()).toBe(true);
  });

  it('keeps properties, validation and the SPARQL editor in the bottom tabs, violations counted on Validation', async () => {
    expect(ui.workbench.isVisible('properties')).toBe(true);
    ui.showBottomTab('validation');
    expect([ui.workbench.isVisible('validation'), ui.workbench.isVisible('properties')]).toEqual([true, false]);
    // The new model's default view declares no viewpoint: a Warning, not counted.
    app.runValidation();
    await ui.shell.updateComplete;
    expect(ui.validationPanel.results.some((r) => r.severity === 'Warning')).toBe(true);
    expect(ui.workbench.badge('validation')).toBeUndefined();
    // An element without a name is a Violation: counted on the tab — of the
    // open view (the scope by default) once it is drawn there, of the model at once.
    const unnamed = app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!).value;
    app.runValidation();
    expect(ui.validationPanel.scope).toBe('view');
    expect(ui.workbench.badge('validation')).toBeUndefined();
    await ui.validationPanel.updateComplete;
    const summary = () => ui.validationPanel.shadowRoot!.querySelector('.summary')!.textContent!.replace(/\s+/g, ' ');
    // Its missing name, and — a SPARQL-based principle, as Info — that it relates to nothing.
    expect(summary()).toContain('2 more in the model');
    ui.validationPanel.shadowRoot!.querySelector<HTMLButtonElement>('.summary .rest')!.click();
    expect(ui.validationPanel.scope).toBe('model');
    expect(ui.workbench.badge('validation')).toBe('1');
    // Read with the tab's name (WB-14).
    await ui.shell.updateComplete;
    expect(ui.shell.shadowRoot!.querySelector('.tab[data-tab="validation"]')!.getAttribute('aria-label')).toBe('Validation, 1 violation');
    ui.validationPanel.scope = 'view';
    expect(ui.workbench.badge('validation')).toBeUndefined();
    app.components.viewManager.addElementToView(app.session.activeViewIri!, unnamed, { x: 100, y: 600, width: 120, height: 55 });
    app.runValidation();
    expect(ui.workbench.badge('validation')).toBe('1');
    await ui.validationPanel.updateComplete;
    expect(summary()).toContain('✗ 1 violation(s)');
    expect(summary()).not.toContain('more in the model');
    app.components.elementManager.deleteElement(unnamed);
    app.runValidation();
    expect(ui.workbench.badge('validation')).toBeUndefined();
    ui.showBottomTab('properties');
  });

  it('shows the palette entry under the pointer in the About box — by its prefixed name — after a pause, and what was there after', async () => {
    const actor = `${AM4}BusinessActor`;
    expect(ui.palettePanel.prefixedName?.(actor)).toBe('am4:BusinessActor');
    const before = ui.typeGuidePanel.shownIri;
    const hover = (iri: string | undefined) =>
      ui.palettePanel.dispatchEvent(new CustomEvent('palette-hover', { detail: { iri }, bubbles: true, composed: true }));
    hover(actor);
    // Not at once: a sweep across the palette does not churn the box.
    expect(ui.typeGuidePanel.previewIri).toBe('');
    await vi.waitFor(() => expect(ui.typeGuidePanel.previewIri).toBe(actor), { timeout: 2000 });
    await ui.typeGuidePanel.updateComplete;
    expect(ui.typeGuidePanel.shadowRoot!.querySelector('.body .iri')!.textContent!.trim()).toBe('am4:BusinessActor');
    hover(undefined);
    await vi.waitFor(() => expect(ui.typeGuidePanel.previewIri).toBe(''), { timeout: 2000 });
    expect(ui.typeGuidePanel.shownIri).toBe(before);
  });

  it('tells about the selected type under the tree, from the loaded ontology and taxonomy — for a view, its viewpoint', async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
      removeItem: (k: string) => void stored.delete(k),
    });
    const model = app.session.modelIri!;
    const actor = app.components.elementManager.createElement(`${AM4}BusinessActor`, model, { label: 'Clerk' }).value;
    const role = app.components.elementManager.createElement(`${AM4}Role`, model, { label: 'Cashier' }).value;
    const assignment = app.components.relationshipManager.createQualifiedRelationship!({
      typeIri: `${AM4}Assignment`,
      sourceIri: actor,
      targetIri: role,
      modelIri: model,
    }).iri;
    const guide = ui.typeGuidePanel;
    const root = guide.shadowRoot!;
    // In the left panel, under the tree — not in the property panel.
    expect(guide.slot).toBe('guide');
    expect(ui.propertyPanel.shadowRoot!.querySelector('.vtab[data-tab="about"]')).toBeNull();
    const about = async (iri: string) => {
      ui.selectConcept(iri);
      await guide.updateComplete;
      return root.querySelector<HTMLElement>('.body')!;
    };

    const actorAbout = await about(actor);
    expect(root.querySelector('.header .title')!.textContent).toBe('About Business Actor');
    expect(actorAbout.querySelector('.definition')!.textContent).toBe(
      'A business actor represents a business entity that is capable of performing behavior.',
    );
    expect(actorAbout.querySelector('details[data-section="guidance"]')!.textContent).toMatch(/should preferably be a noun/);
    expect(actorAbout.querySelector('details[data-section="classification"]')!.textContent).toMatch(/Business Domain[\s\S]*Also in Business Domain:/);
    expect(actorAbout.querySelector('.sources a')!.getAttribute('href')).toMatch(/^https:\/\/pubs\.opengroup\.org\//);

    const relationshipAbout = await about(assignment);
    expect(relationshipAbout.querySelector('.type')!.textContent).toMatch(/Assignment/);
    expect(relationshipAbout.querySelector('.definition')!.textContent).toMatch(/assignment/i);

    // A view: its viewpoint, when it has one.
    const view = app.session.createView('Diagram', { label: 'Org', viewpointIri: 'https://meta.linked.archi/archimate4/viewpoints#OrganizationViewpoint', open: false });
    const viewAbout = await about(view);
    expect(root.querySelector('.header .title')!.textContent).toBe('About Organization Viewpoint');
    expect(viewAbout.querySelector('details[data-section="facts"]')!.textContent).toMatch(/Shows[\s\S]*Business Actor/);

    // A type picked in the palette — here a relationship, which arms the connect
    // tool — is shown until something is selected; a model change meanwhile keeps it.
    // (jsdom cannot run the connect tool; the browser suite does.)
    const connect = vi.spyOn(ui.diagramCanvas, 'activateTool').mockImplementation(() => undefined);
    ui.palettePanel.dispatchEvent(
      new CustomEvent('palette-drag-start', {
        detail: { iri: `${AM4}Serving`, label: 'Serving', kind: 'relationship', sourceEvent: new MouseEvent('click') },
        bubbles: true,
        composed: true,
      }),
    );
    await guide.updateComplete;
    expect(root.querySelector('.header .title')!.textContent).toBe('About Serving');
    ui.selectConcept(undefined);
    const other = app.components.elementManager.createElement(`${AM4}Product`, model, { label: 'Other' }).value;
    await guide.updateComplete;
    expect(root.querySelector('.header .title')!.textContent).toBe('About Serving');
    ui.selectConcept(actor);
    await guide.updateComplete;
    expect(root.querySelector('.header .title')!.textContent).toBe('About Business Actor');
    app.components.elementManager.deleteElement(other);
    connect.mockRestore();

    // Folding it from its header leaves the header: the workbench folds it, and remembers.
    root.querySelector<HTMLButtonElement>('.header')!.click();
    await guide.updateComplete;
    expect([ui.workbench.isFolded('guide'), guide.folded]).toEqual([true, true]);
    expect(JSON.parse(stored.get('la-gram:workbench')!).shell.guide.folded).toBe(true);
    root.querySelector<HTMLButtonElement>('.header')!.click();
    await guide.updateComplete;
    expect(guide.folded).toBe(false);

    ui.selectConcept(undefined);
    await guide.updateComplete;
    expect(root.querySelector('.header .title')!.textContent).toBe('About');
    app.session.deleteView(view);
    for (const iri of [actor, role]) app.components.elementManager.deleteElement(iri);
    vi.unstubAllGlobals();
  });

  it('splits the property panel into vertical tabs, and remembers the open one', async () => {
    // Node's own `localStorage` stub shadows jsdom's here; a store in memory stands in.
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
      removeItem: (k: string) => void stored.delete(k),
    });
    const el = app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Tabbed' }).value;
    app.components.viewManager.addElementToView(app.session.activeViewIri!, el);
    ui.selectConcept(el);
    await ui.propertyPanel.updateComplete;
    const root = ui.propertyPanel.shadowRoot!;
    const tabs = () =>
      [...root.querySelectorAll('.vtab')].map((t) => [
        t.getAttribute('data-tab'),
        t.querySelector('.vtab-name')!.textContent,
        t.getAttribute('aria-selected'),
      ]);
    expect(tabs()).toEqual([
      ['info', 'Element information', 'true'],
      ['properties', 'Properties', 'false'],
      ['analysis', 'Analysis', 'false'],
      ['views', 'Appears in views', 'false'],
      // Its own looks and pictures by presentation, picked in the tree too (no placement's look).
      ['appearance', 'Appearance', 'false'],
      ['image', 'Image', 'false'],
    ]);
    expect(root.querySelector('.pane')!.getAttribute('data-tab')).toBe('info');
    expect(root.querySelector('.pane .id-row')).not.toBeNull();

    root.querySelector<HTMLButtonElement>('.vtab[data-tab="views"]')!.click();
    await ui.propertyPanel.updateComplete;
    expect(root.querySelector('.pane')!.getAttribute('data-tab')).toBe('views');
    expect(root.querySelector('.pane .id-row')).toBeNull();
    expect(root.querySelector('.pane')!.textContent).toContain('Default View');
    // Kept for the next selection, and for a panel built later (a reload).
    expect(stored.get('la-gram:property-panel-tab')).toBe('views');
    expect(document.createElement('property-panel').activeTab).toBe('views');

    // Up / Down move between the tabs, from the last back to the first.
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="views"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.activeTab).toBe('appearance');
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.activeTab).toBe('image');
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.activeTab).toBe('info');

    ui.selectConcept(undefined);
    app.components.elementManager.deleteElement(el);
    vi.unstubAllGlobals();
  });

  it('shows the look of what is selected on the canvas in an Appearance tab, and changes it for every one selected, undoably', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const a = els.createElement(`${AM4}ApplicationComponent`, model, { label: 'Styled A' }).value;
    const b = els.createElement(`${AM4}ApplicationComponent`, model, { label: 'Styled B' }).value;
    const nodeA = views.addElementToView(view, a, { x: 100, y: 700, width: 120, height: 55 });
    const nodeB = views.addElementToView(view, b, { x: 300, y: 700, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const drawnFill = (iri: string) => document.querySelector(`[data-element-iri="${iri}"] .la-shape-body`)?.getAttribute('fill');
    const notationFill = drawnFill(a);

    // Picked in the tree: the model's concept, not a diagram's — its Appearance is its own look alone, no placement's.
    ui.selectConcept(a);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.pane')!.getAttribute('data-tab')).toBe('appearance');
    expect(root.querySelector('.pane .concept-looks')).not.toBeNull();
    expect(root.querySelector('.pane .appearance')).toBeNull();
    expect(root.querySelector('.pane .appearance-style')).toBeNull();

    // Both selected on the canvas: the tab, with every field an element's placement has — then Figure.
    ui.diagramCanvas.selectIris([a, b]);
    await panel.updateComplete;
    expect(panel.appearance?.targets).toEqual([
      { iri: nodeA, kind: 'element' },
      { iri: nodeB, kind: 'element' },
    ]);
    expect([...root.querySelectorAll('.vtab')].map((t) => t.getAttribute('data-tab')).slice(-4)).toEqual(['appearance', 'label', 'figure', 'image']);
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    // Its rows: fill colour and gradient, fill opacity, line colour and width, line opacity and style, icon colour, …
    expect([...root.querySelectorAll('.appearance-field')].map((f) => f.getAttribute('data-field'))).toEqual([
      'fillColor',
      'gradient',
      'fillOpacity',
      'lineColor',
      'lineWidth',
      'lineOpacity',
      'borderStyle',
      'iconColor',
      'textAlignment',
      'textPosition',
      'font',
      'fontColor',
    ]);
    expect(root.querySelectorAll('.appearance > *').length).toBe(16); // the Style row, 7 rows of two, and the footer
    expect(root.querySelector('.appearance-footer')!.textContent).toContain('Changes apply to the 2 selected.');
    // Where they differ, the field says so — what it shows is the first one's.
    expect(panel.appearance?.mixed).toBeUndefined();
    views.setAppearance!(view, nodeB, { lineWidth: 3 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await panel.updateComplete;
    expect(panel.appearance?.mixed).toEqual(['lineWidth']);
    expect(root.querySelector('.appearance-field[data-field="lineWidth"]')!.getAttribute('data-mixed')).toBe('true');
    expect(root.querySelector('.appearance-field[data-field="lineColor"]')!.hasAttribute('data-mixed')).toBe(false);
    views.setAppearance!(view, nodeB, { lineWidth: null });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await panel.updateComplete;

    // A fill picked: both, on their own styles, drawn so.
    const fill = root.querySelector<HTMLInputElement>('.appearance-field[data-field="fillColor"] input')!;
    fill.value = '#ffd6e0';
    fill.dispatchEvent(new Event('change'));
    expect([views.getNode(view, nodeA)?.appearance, views.getNode(view, nodeB)?.appearance]).toEqual([
      { fillColor: '#ffd6e0' },
      { fillColor: '#ffd6e0' },
    ]);
    expect([drawnFill(a), drawnFill(b)]).toEqual(['#ffd6e0', '#ffd6e0']);
    // Half opaque, keeping the colour; the text to the left.
    await panel.updateComplete;
    const opacity = root.querySelector<HTMLInputElement>('.appearance-field[data-field="fillOpacity"] input')!;
    opacity.value = '50';
    opacity.dispatchEvent(new Event('change'));
    root.querySelector<HTMLButtonElement>('.appearance-field[data-field="textAlignment"] button[data-value="left"]')!.click();
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ fillColor: '#ffd6e080', textAlignment: 'left' });
    await panel.updateComplete;
    expect(root.querySelector('.appearance-field[data-field="textAlignment"] button[data-value="left"]')!.getAttribute('aria-pressed')).toBe('true');

    // "Notation only": drawn as the notation has it, the look kept — and the tab says so, offering to draw it.
    ui.canvasToolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-switch="notation-only"]')!.click();
    expect(drawnFill(a)).toBe(notationFill);
    await panel.updateComplete;
    expect(root.querySelector('.appearance-notice')!.textContent).toContain('Notation only');
    root.querySelector<HTMLButtonElement>('.appearance-notice .show-own')!.click();
    await panel.updateComplete;
    expect(drawnFill(a)).toBe('#ffd6e080');
    expect(ui.canvasToolbar.notationOnly).toBe(false);
    expect(root.querySelector('.appearance-notice')).toBeNull();

    // Each change one step back, for both.
    await ui.runCommand({ command: 'undo' });
    await ui.runCommand({ command: 'undo' });
    await panel.updateComplete;
    expect(views.getNode(view, nodeB)?.appearance).toEqual({ fillColor: '#ffd6e0' });
    expect(panel.appearance?.own).toEqual({ fillColor: '#ffd6e0' });
    // Reset all: back to the notation's.
    root.querySelector<HTMLButtonElement>('.reset-appearance')!.click();
    expect([views.getNode(view, nodeA)?.appearance, views.getNode(view, nodeB)?.appearance]).toEqual([undefined, undefined]);
    expect(drawnFill(a)).toBe(notationFill);

    // What la-gram writes on a placement's style, its own shapes accept.
    root.querySelector<HTMLButtonElement>('.appearance-field[data-field="textAlignment"] button[data-value="right"]')!.click();
    root.querySelector<HTMLButtonElement>('.appearance-field[data-field="font"] button[data-value="bold"]')!.click();
    const gradient = root.querySelector<HTMLSelectElement>('.appearance-field[data-field="gradient"] select')!;
    gradient.value = 'top';
    gradient.dispatchEvent(new Event('change'));
    expect(views.getNode(view, nodeA)?.appearance).toMatchObject({ textAlignment: 'right', fontStyle: 'bold', gradient: 'top' });
    app.runValidation();
    expect(ui.validationPanel.results.filter((r) => JSON.stringify(r).includes(nodeA))).toEqual([]);
    root.querySelector<HTMLButtonElement>('.reset-appearance')!.click();

    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    for (const iri of [a, b]) els.deleteElement(iri);
  });

  it('takes a colour as its code, typed or pasted, beside its swatch; a code that is no colour is marked (Req 3.37)', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const element = els.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Coded' }).value;
    const node = views.addElementToView(view, element, { x: 100, y: 1100, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    ui.diagramCanvas.selectIris([element]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    const code = (field: string) => root.querySelector<HTMLInputElement>(`.appearance-field[data-field="${field}"] input.colour-code`)!;
    // Each colour has one, after its swatch, showing what it is drawn with.
    for (const field of ['fillColor', 'lineColor', 'iconColor', 'fontColor']) {
      expect(root.querySelector(`.appearance-field[data-field="${field}"] input`)!.getAttribute('type'), field).toBe('color');
      expect(code(field).value, field).toMatch(/^#[0-9a-f]{6}$/);
    }

    // Typed and committed: set, as la-gram writes it.
    code('fillColor').value = 'FFD6E0';
    code('fillColor').dispatchEvent(new Event('change'));
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#ffd6e0' });
    await panel.updateComplete;
    expect(code('fillColor').value).toBe('#ffd6e0');
    // With its opacity: the opacity too.
    code('fillColor').value = '#ffd6e080';
    code('fillColor').dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#ffd6e080' });
    expect(root.querySelector<HTMLInputElement>('.appearance-field[data-field="fillOpacity"] input')!.value).toBe('50');

    // Pasted: set at once, the opacity kept.
    const paste = new Event('paste', { cancelable: true }) as Event & { clipboardData: { getData(type: string): string } };
    paste.clipboardData = { getData: (type: string) => (type === 'text/plain' ? ' #1A73E8 ' : '') };
    code('fillColor').dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#1a73e880' });

    // No colour: marked, nothing written; a code then, unmarked.
    code('lineColor').value = '#12';
    code('lineColor').dispatchEvent(new Event('change'));
    expect(code('lineColor').getAttribute('aria-invalid')).toBe('true');
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#1a73e880' });
    code('lineColor').value = 'd93025';
    code('lineColor').dispatchEvent(new Event('change'));
    expect(code('lineColor').hasAttribute('aria-invalid')).toBe(false);
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#1a73e880', lineColor: '#d93025' });
    // One undoable step each.
    await ui.runCommand({ command: 'undo' });
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#1a73e880' });

    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    els.deleteElement(element);
  });

  it('copies one thing’s look to others with the format painter, each one undoable step; Esc puts it down', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const [from, to] = ['Painted from', 'Painted to'].map((label) => els.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label }).value);
    const fromNode = views.addElementToView(view, from!, { x: 100, y: 900, width: 120, height: 55 });
    const toNode = views.addElementToView(view, to!, { x: 300, y: 900, width: 120, height: 55 });
    views.setAppearance!(view, fromNode, { fillColor: '#ffd6e0', fontStyle: 'bold', textAlignment: 'left', renderingMode: 'IconCentric' });
    views.setAppearance!(view, toNode, { lineWidth: 3 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const djs = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const click = (iri: string) => djs.get('eventBus').fire('element.click', { element: djs.get('elementRegistry').get(iri) });
    const button = () => ui.canvasToolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-action="format-painter"]')!;

    ui.diagramCanvas.selectIris([]);
    button().click();
    expect(ui.canvasToolbar.formatPainter).toBe('pick');
    click(from!);
    expect(ui.canvasToolbar.formatPainter).toBe('paint');
    click(to!);
    // Its look, not its figure; what it leaves unset taken back — the line width.
    expect(views.getNode(view, toNode)?.appearance).toEqual({ fillColor: '#ffd6e0', fontStyle: 'bold', textAlignment: 'left' });
    // A click with the painter selects nothing.
    expect(ui.diagramCanvas.selectedIris()).toEqual([]);
    await ui.runCommand({ command: 'undo' });
    expect(views.getNode(view, toNode)?.appearance).toEqual({ lineWidth: 3 });
    djs.get('eventBus').fire('keyboard.keydown', { keyEvent: new KeyboardEvent('keydown', { key: 'Escape' }) });
    expect(ui.canvasToolbar.formatPainter).toBe('off');
    for (const iri of [from!, to!]) els.deleteElement(iri);
  });

  it('draws an element as another figure from the Figure tab: its icon, or its shape alone', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const actor = els.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Figured' }).value;
    const node = views.addElementToView(view, actor, { x: 100, y: 800, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const drawn = () => document.querySelector(`[data-element-iri="${actor}"]`);
    const drawnMode = () => drawn()?.getAttribute('data-rendering-mode');
    // The glyphs read from the kernel's files, as a browser reads them from the app's: an icon is filled in from its
    // glyph's text (Req 2.14).
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const glyph = /\/assets\/([\w-]+\/icons\/glyphs\/[\w-]+\.svg)/.exec(String(url))?.[1];
      if (!glyph) return originalFetch(url, init);
      return { ok: true, text: async () => readFileSync(join(process.cwd(), 'node_modules/@linked.archi/kernel/assets', glyph), 'utf8') };
    }) as unknown as typeof fetch;
    forgetGlyphInsides();
    // Back as they were for the tests that follow, which read no glyph.
    onTestFinished(() => {
      globalThis.fetch = originalFetch;
      forgetGlyphInsides();
    });
    /** What an image of a glyph's insides fills them with: its SVG is in base64, as a saved view's pictures are. */
    const insidesFill = (image: Element | null | undefined) => {
      const [, svg] = /^data:image\/svg\+xml;base64,(.*)$/.exec(image?.getAttribute('href') ?? '') ?? [];
      return svg === undefined ? undefined : /fill:([^;"]+);stroke:none/.exec(Buffer.from(svg, 'base64').toString('utf8'))?.[1];
    };

    ui.diagramCanvas.selectIris([actor]);
    await panel.updateComplete;
    expect(panel.appearance?.figure?.options.map((o) => [o.label, o.mode, !!o.notation])).toEqual([
      ['Shape with icon', 'ShapeWithBadge', true],
      ['Icon', 'IconCentric', false],
      ['Shape only', 'ShapeOnly', false],
    ]);
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    const choice = (mode: string) => root.querySelector<HTMLButtonElement>(`.figure-choice[data-mode="${mode}"]`)!;
    expect(choice('ShapeWithBadge').getAttribute('aria-checked')).toBe('true');
    // Its box's fill, which its icon is filled in with: in the Icon preview, under the glyph, once the glyph is read.
    const boxFill = drawn()!.querySelector('.la-shape-body')!.getAttribute('fill')!;
    expect(boxFill).toMatch(/^#[0-9a-f]{6}$/i);
    await vi.waitFor(() => expect(insidesFill(choice('IconCentric').querySelector('.figure-icon-insides'))).toBe(boxFill));
    expect([...choice('IconCentric').querySelectorAll('image')].map((image) => image.getAttribute('class'))).toEqual(['figure-icon-insides', null]);
    expect(choice('ShapeWithBadge').querySelector('.figure-icon-insides')).toBeNull();

    choice('IconCentric').click();
    expect(views.getNode(view, node)?.appearance).toEqual({ renderingMode: 'IconCentric' });
    expect(drawnMode()).toBe('IconCentric');
    // And on the canvas: the actor's head in the fill, under the glyph; in its own fill once it has one.
    expect(insidesFill(drawn()!.querySelector('.la-shape-icon-insides'))).toBe(boxFill);
    expect([...drawn()!.querySelectorAll('image')].map((image) => image.getAttribute('class'))).toEqual(['la-shape-icon-insides', 'la-shape-icon']);
    views.setAppearance!(view, node, { fillColor: '#c0ffee' });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(insidesFill(drawn()!.querySelector('.la-shape-icon-insides'))).toBe('#c0ffee');
    views.setAppearance!(view, node, { fillColor: null });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await panel.updateComplete;
    expect(choice('IconCentric').getAttribute('aria-checked')).toBe('true');
    // The notation's figure: its own taken away.
    choice('ShapeWithBadge').click();
    expect(views.getNode(view, node)?.appearance).toBeUndefined();
    expect(drawnMode()).toBe('ShapeWithBadge');
    await ui.runCommand({ command: 'undo' });
    expect(drawnMode()).toBe('IconCentric');

    // A data object: also its notation's other figure — the banded box — drawn as its shape, its glyph left off.
    const data = els.createElement(`${AM4}DataObject`, app.session.modelIri!, { label: 'Banded' }).value;
    const dataNode = views.addElementToView(view, data, { x: 300, y: 800, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.diagramCanvas.selectIris([data]);
    await panel.updateComplete;
    expect(panel.appearance?.figure?.options.map((o) => o.label)).toEqual(['Shape with icon', 'Banded Rectangle', 'Icon', 'Shape only']);
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.figure-choice[data-shape="BandedRectangle"]')!.click();
    expect(views.getNode(view, dataNode)?.appearance).toEqual({
      renderingMode: 'ShapeOnly',
      shapeType: 'https://meta.linked.archi/archimate4/notation#BandedRectangle',
    });
    const banded = document.querySelector(`[data-element-iri="${data}"]`)!;
    expect([banded.getAttribute('data-rendering-mode'), !!banded.querySelector('.la-shape-details'), !!banded.querySelector('.la-shape-badge')]).toEqual([
      'ShapeOnly',
      true,
      false,
    ]);
    await panel.updateComplete;
    expect(root.querySelector('.figure-choice[data-shape="BandedRectangle"]')!.getAttribute('aria-checked')).toBe('true');
    els.deleteElement(data);

    // A figure has no figure to choose.
    const note = views.addFigure!(view, { kind: 'note', text: 'n', bounds: { x: 400, y: 800, width: 185, height: 80 } });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.diagramCanvas.selectIris([note]);
    await panel.updateComplete;
    expect(panel.appearance?.figure).toBeUndefined();
    expect(root.querySelector('.vtab[data-tab="figure"]')).toBeNull();

    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    views.removeElementFromView(view, note);
    els.deleteElement(actor);
  });

  it('says where the name of an element drawn as its icon goes — under it, or over it at a text position — in the Figure tab and the Appearance tab (Req 2.14)', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const actor = els.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Icon named' }).value;
    const node = views.addElementToView(view, actor, { x: 100, y: 1300, width: 80, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const name = () => document.querySelector(`[data-element-iri="${actor}"] .la-shape-label`)!;
    const position = (value: string) => root.querySelector<HTMLButtonElement>(`.appearance-field[data-field="textPosition"] button[data-value="${value}"]`)!;
    const pressed = () => root.querySelector(`.appearance-field[data-field="textPosition"] button[aria-pressed="true"]`)?.getAttribute('data-value');

    ui.diagramCanvas.selectIris([actor]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    // Drawn as its box: the Figure tab says nothing of where its name goes, and the Appearance tab no *Under the icon*.
    expect(root.querySelector('.figure-text')).toBeNull();
    expect([panel.appearance?.icons, panel.appearance?.underIcon]).toEqual([undefined, undefined]);

    // As its icon: its name under it — *Under the icon*, no text position, pressed — beside the positions over it.
    root.querySelector<HTMLButtonElement>('.figure-choice[data-mode="IconCentric"]')!.click();
    await panel.updateComplete;
    expect([panel.appearance?.icons, panel.appearance?.underIcon]).toEqual([true, true]);
    expect([...root.querySelectorAll('.figure-text .appearance-field')].map((f) => f.getAttribute('data-field'))).toEqual(['textAlignment', 'textPosition']);
    expect([...root.querySelectorAll('.figure-text [data-field="textPosition"] .segmented button')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Under the icon',
      'Top',
      'Middle',
      'Bottom',
    ]);
    expect(pressed()).toBe('none');
    expect(Number(name().getAttribute('y'))).toBeGreaterThan(80);

    // Over it, at its top: its own text position, drawn inside the icon's box.
    position('top').click();
    await panel.updateComplete;
    expect(views.getNode(view, node)?.appearance).toEqual({ renderingMode: 'IconCentric', textPosition: 'top' });
    expect(Number(name().getAttribute('y'))).toBeLessThan(40);
    expect(pressed()).toBe('top');
    // The Appearance tab offers the same, *Under the icon* first.
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    expect([...root.querySelectorAll('[data-field="textPosition"] .segmented button')].map((b) => b.getAttribute('data-value'))).toEqual(['none', 'top', 'middle', 'bottom']);
    expect(pressed()).toBe('top');
    // Under it again: no text position.
    position('none').click();
    await panel.updateComplete;
    expect(views.getNode(view, node)?.appearance).toEqual({ renderingMode: 'IconCentric' });
    expect(Number(name().getAttribute('y'))).toBeGreaterThan(80);
    expect(pressed()).toBe('none');

    // Its box again: a text position is said in it, from the middle by default — no *Under the icon*.
    views.setAppearance!(view, node, { renderingMode: null });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await panel.updateComplete;
    expect([...root.querySelectorAll('[data-field="textPosition"] .segmented button')].map((b) => b.getAttribute('data-value'))).toEqual(['top', 'middle', 'bottom']);
    expect(pressed()).toBe('middle');

    ui.diagramCanvas.selectIris([]);
    els.deleteElement(actor);
  });

  it('puts a picture in an element or a figure from the Image tab, and sets where a line’s name sits', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const LOGO = 'https://example.org/pictures/logo.png';
    rememberImageSize(LOGO, { width: 24, height: 24 });
    const [a, b] = ['Pictured', 'Pictured too'].map((label) => els.createElement(`${AM4}ApplicationComponent`, model, { label }).value);
    const nodeA = views.addElementToView(view, a!, { x: 100, y: 1000, width: 120, height: 55 });
    const nodeB = views.addElementToView(view, b!, { x: 400, y: 1000, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const pictureOf = (iri: string) => document.querySelector(`[data-element-iri="${iri}"] .la-shape-image`);

    ui.diagramCanvas.selectIris([a!]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.image-preview')!.textContent).toContain('No image');
    expect(root.querySelector<HTMLSelectElement>('.image-tab select')!.disabled).toBe(true);
    // No picture in the model yet: the tab says where they will be listed.
    expect(root.querySelector('.image-used-empty')!.textContent).toContain('None yet');

    // A file kept in the model: a picture, small enough — else the tab says why, and nothing is written.
    const chooser = () => root.querySelector<HTMLInputElement>('.image-file')!;
    const choose = (file: File) => {
      Object.defineProperty(chooser(), 'files', { value: [file], configurable: true });
      chooser().dispatchEvent(new Event('change'));
    };
    choose(new File(['not a picture'], 'notes.txt', { type: 'text/plain' }));
    await panel.updateComplete;
    expect(root.querySelector('.image-error')!.textContent).toContain('notes.txt is not a picture');
    choose(new File([new Uint8Array(KEPT_PICTURE_LIMIT + 1)], 'huge.png', { type: 'image/png' }));
    await panel.updateComplete;
    expect(root.querySelector('.image-error')!.textContent).toContain('too large to keep in the model');
    expect(views.getNode(view, nodeA)?.appearance).toBeUndefined();
    choose(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'dot.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(views.getNode(view, nodeA)?.appearance?.image).toBe('data:image/png;base64,iVBORw0KGgo='));
    await panel.updateComplete;
    expect(root.querySelector('.image-error')).toBeNull();
    expect([...root.querySelectorAll('.image-choice')].map((c) => c.getAttribute('title'))).toEqual(['A picture kept in the model']);
    const address = () => root.querySelector<HTMLInputElement>('.image-address')!;
    // Not a picture's address: said where it was typed, nothing written.
    address().value = 'javascript:alert(1)';
    address().dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(root.querySelector('.image-error')!.textContent).toContain('https://');
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ image: 'data:image/png;base64,iVBORw0KGgo=' });
    address().value = LOGO;
    address().dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(root.querySelector('.image-error')).toBeNull();
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ image: LOGO });
    expect(pictureOf(a!)?.getAttribute('href')).toBe(LOGO);
    const position = root.querySelector<HTMLSelectElement>('.image-tab select')!;
    position.value = 'BottomRight';
    position.dispatchEvent(new Event('change'));
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ image: LOGO, imagePosition: 'BottomRight' });
    expect(pictureOf(a!)?.getAttribute('data-image-position')).toBe('BottomRight');
    // What la-gram writes, core-vis's shapes accept.
    app.runValidation();
    expect(ui.validationPanel.results.filter((r) => JSON.stringify(r).includes(nodeA))).toEqual([]);

    // As the figure: its own icon, drawn as the glyph would be, its name under it — no picture inside, no position.
    const drawAs = (value: string) => {
      const radio = root.querySelector<HTMLInputElement>(`.image-draw-as input[value="${value}"]`)!;
      radio.checked = true;
      radio.dispatchEvent(new Event('change'));
    };
    drawAs('figure');
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ iconSymbol: LOGO, renderingMode: 'IconCentric' });
    const drawnA = () => document.querySelector(`[data-element-iri="${a}"]`)!;
    expect(drawnA().getAttribute('data-rendering-mode')).toBe('IconCentric');
    expect(drawnA().querySelector('.la-shape-icon')?.getAttribute('href')).toBe(LOGO);
    await panel.updateComplete;
    expect(root.querySelector<HTMLSelectElement>('.image-tab select')!.disabled).toBe(true);
    app.runValidation();
    expect(ui.validationPanel.results.filter((r) => JSON.stringify(r).includes(nodeA))).toEqual([]);
    // The Figure tab says so; a figure picked there puts the notation's glyph back.
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.figure-own-picture')!.textContent).toContain('own picture');
    expect(root.querySelector('.figure-choice[aria-checked="true"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('.figure-choice[data-mode="ShapeWithBadge"]')!.click();
    expect(views.getNode(view, nodeA)?.appearance).toBeUndefined();
    await ui.runCommand({ command: 'undo' });
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ iconSymbol: LOGO, renderingMode: 'IconCentric' });
    // In the badge: its own icon in box-with-badge, its figure kept, in place of its type's glyph — no position.
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
    await panel.updateComplete;
    drawAs('badge');
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ iconSymbol: LOGO, renderingMode: 'ShapeWithBadge' });
    expect(drawnA().getAttribute('data-rendering-mode')).toBe('ShapeWithBadge');
    expect(drawnA().querySelector('.la-shape-badge')?.getAttribute('href')).toBe(LOGO);
    expect(drawnA().querySelector('.la-shape-icon')).toBeNull();
    await panel.updateComplete;
    expect(root.querySelector<HTMLInputElement>('.image-draw-as input[value="badge"]')!.checked).toBe(true);
    expect(root.querySelector<HTMLSelectElement>('.image-tab select')!.disabled).toBe(true);
    app.runValidation();
    expect(ui.validationPanel.results.filter((r) => JSON.stringify(r).includes(nodeA))).toEqual([]);
    // And back inside, at the top left.
    drawAs('inside');
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ image: LOGO });
    expect(drawnA().getAttribute('data-rendering-mode')).toBe('ShapeWithBadge');

    // Another element: the model's pictures to pick from.
    ui.diagramCanvas.selectIris([b!]);
    await panel.updateComplete;
    expect([...root.querySelectorAll('.image-choice')].map((c) => c.getAttribute('title'))).toEqual([LOGO]);
    root.querySelector<HTMLButtonElement>('.image-choice')!.click();
    expect(views.getNode(view, nodeB)?.appearance).toEqual({ image: LOGO });
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.remove-image')!.click();
    expect(views.getNode(view, nodeB)?.appearance).toBeUndefined();
    expect(pictureOf(b!)).toBeNull();
    await ui.runCommand({ command: 'undo' });
    expect(pictureOf(b!)?.getAttribute('href')).toBe(LOGO);

    // A note may have one too; a line has no Image tab — its Appearance says where its name sits.
    const note = views.addFigure!(view, { kind: 'note', text: 'n', bounds: { x: 700, y: 1000, width: 185, height: 80 } });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.diagramCanvas.selectIris([note]);
    await panel.updateComplete;
    // A note's picture is inside it: a figure has no icon for one to stand in for.
    expect(panel.appearance?.image).toEqual({ position: 'TopLeft', canBeFigure: false, used: [LOGO] });
    const serving = app.components.relationshipManager.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: a!, targetIri: b! }).iri;
    views.addRelationshipToView(view, serving);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.diagramCanvas.selectIris([serving]);
    await panel.updateComplete;
    expect(panel.appearance?.image).toBeUndefined();
    expect(root.querySelector('.vtab[data-tab="image"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    const anchor = (value: string) => root.querySelector<HTMLButtonElement>(`.appearance-field[data-field="labelAnchor"] button[data-value="${value}"]`)!;
    expect(anchor('middle').getAttribute('aria-pressed')).toBe('true');
    anchor('target').click();
    const link = views.getLinks(view).find((l) => l.relationshipIri === serving)!;
    expect(link.appearance).toEqual({ labelAnchor: 'target' });
    app.runValidation();
    expect(ui.validationPanel.results.filter((r) => JSON.stringify(r).includes(link.linkIri))).toEqual([]);

    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    views.removeElementFromView(view, note);
    for (const iri of [a!, b!]) els.deleteElement(iri);
  });

  it('says more on an element’s label from the Label tab: for the presentation chosen, or for every one', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const store = app.components.store;
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const DCT = NAMESPACES.dcterms;
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const a = els.createElement(`${AM4}ApplicationComponent`, model, { label: 'Labelled' }).value;
    const creator = (name: string) => DataFactory.quad(DataFactory.namedNode(a), DataFactory.namedNode(DCT + 'creator'), DataFactory.literal(name));
    store.addQuads([creator('Ana')] as never);
    const node = views.addElementToView(view, a, { x: 100, y: 1200, width: 160, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const drawnLines = () => [...document.querySelectorAll(`[data-element-iri="${a}"] .la-shape-label tspan`)].map((t) => t.textContent);
    const area = () => root.querySelector<HTMLTextAreaElement>('.label-expression')!;
    const type = async (text: string) => {
      area().value = text;
      area().dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };

    // No presentation chosen: what the label says in every presentation.
    expect(ui.diagramCanvas.presentationContextInUse).toBeUndefined();
    ui.diagramCanvas.selectIris([a]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="label"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.label-scope')!.textContent).toContain('No presentation is chosen');
    expect(root.querySelector('.label-every')).toBeNull();
    expect(area().placeholder).toBe('{name}');
    await type('{name}\nby {dcterms:creator}');
    expect(views.getNode(view, node)?.labelExpressions).toEqual([{ expression: '{name}\nby {dcterms:creator}' }]);
    expect(drawnLines()).toEqual(['Labelled', 'by Ana']);
    expect(root.querySelector('.label-shown')!.textContent).toBe('Labelled\nby Ana');
    // What it shows follows the model.
    store.removeQuads([creator('Ana')] as never);
    store.addQuads([creator('Bo')] as never);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(drawnLines()).toEqual(['Labelled', 'by Bo']);

    // Developers chosen: the tab says so; the one for every presentation is what it says until developers get their own.
    app.setPresentationContext(`${PC}DeveloperContext`);
    await panel.updateComplete;
    expect(ui.diagramCanvas.presentationContextInUse).toBe(`${PC}DeveloperContext`);
    expect(root.querySelector('.label-scope')!.textContent).toContain('every presentation');
    const every = () => root.querySelector<HTMLInputElement>('.label-every input')!;
    expect(every().checked).toBe(true);
    every().checked = false;
    every().dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(root.querySelector('.label-scope')!.textContent).toContain('Developer / Engineering');
    await type('{name}\n«{type}»');
    expect(views.getNode(view, node)?.labelExpressions).toEqual([
      { context: `${PC}DeveloperContext`, expression: '{name}\n«{type}»' },
      { expression: '{name}\nby {dcterms:creator}' },
    ]);
    expect(drawnLines()).toEqual(['Labelled', '«Application', 'Component»']);
    // A placeholder it cannot read: said, and drawn as written.
    await type('{name} {nope:x}');
    expect(root.querySelector('.label-errors')!.textContent).toContain('no prefix nope: is known');
    expect(drawnLines().join(' ')).toContain('{nope:x}');
    await type('{name}\n«{type}»');
    // What core-vis's shapes say of it, la-gram writes.
    app.runValidation();
    expect(ui.validationPanel.results.filter((r) => JSON.stringify(r).includes(node))).toEqual([]);

    // Architects: the one for every presentation.
    app.setPresentationContext(`${PC}ArchitectContext`);
    expect(drawnLines()).toEqual(['Labelled', 'by Bo']);
    // Back to the notation's — for architects, and for every presentation; the developers' is theirs still. Undoably.
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.label-reset')!.click();
    expect(views.getNode(view, node)?.labelExpressions).toEqual([{ context: `${PC}DeveloperContext`, expression: '{name}\n«{type}»' }]);
    expect(drawnLines()).toEqual(['Labelled']);
    await ui.runCommand({ command: 'undo' });
    await Promise.resolve();
    expect(drawnLines()).toEqual(['Labelled', 'by Bo']);

    app.setPresentationContext(undefined);
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    els.deleteElement(a);
  });

  it('names an element for each presentation (SKOS-XL): drawn, and shown by a label, where that one is chosen', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const store = app.components.store;
    const view = app.session.activeViewIri!;
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const a = els.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Payment gateway' }).value;
    const node = views.addElementToView(view, a, { x: 100, y: 1400, width: 160, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const drawnLines = () => [...document.querySelectorAll(`[data-element-iri="${a}"] .la-shape-label tspan`)].map((t) => t.textContent);

    ui.diagramCanvas.selectIris([a]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="info"]')!.click();
    await panel.updateComplete;
    // Folded at first, saying how many are set; opened, it stays open from one element to the next.
    const namesFold = () => root.querySelector<HTMLDetailsElement>('.presentation-fold[data-fold="names"]')!;
    expect(namesFold().open).toBe(false);
    expect(namesFold().querySelector('summary')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Names by presentation 0 of 5 set');
    namesFold().open = true;
    namesFold().dispatchEvent(new Event('toggle'));
    await panel.updateComplete;
    expect(namesFold().open).toBe(true);
    // Every audience the metamodel names, one field each.
    const rows = () => [...root.querySelectorAll('.context-name')];
    expect(rows().map((r) => r.querySelector('.context-label')!.textContent!.trim()).sort()).toEqual([
      'Architect',
      'Developer / Engineering',
      'Executive / C-Level',
      'Governance / Compliance',
      'Operations / Infrastructure',
    ]);
    const field = (context: string) => root.querySelector<HTMLInputElement>(`.context-name[data-context="${PC}${context}"] input`)!;
    field('DeveloperContext').value = 'pgw-svc';
    field('DeveloperContext').dispatchEvent(new Event('change'));
    // A skosxl:altLabel for developers; its plain form a skos:altLabel; the canonical name as it was.
    const SKOSXL = 'http://www.w3.org/2008/05/skos-xl#';
    const xl = store.getQuads(DataFactory.namedNode(a) as never, DataFactory.namedNode(SKOSXL + 'altLabel') as never);
    expect(xl).toHaveLength(1);
    expect(store.getQuads(xl[0]!.object as never, DataFactory.namedNode(SKOSXL + 'literalForm') as never)[0]?.object.value).toBe('pgw-svc');
    expect(labelOf(store, a)).toBe('Payment gateway');
    await panel.updateComplete;
    expect(namesFold().querySelector('.fold-count')!.textContent).toBe('1 of 5 set');
    // Its own name until developers are chosen; then theirs.
    expect(drawnLines()).toEqual(['Payment gateway']);
    app.setPresentationContext(`${PC}DeveloperContext`);
    expect(drawnLines()).toEqual(['pgw-svc']);
    // A shape drawn before its placement was in the store knows only its element — until the next sync —
    // and a name written meanwhile (no sync follows a change made in the panel) is drawn on it all the same.
    const djs = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const drawnShape = djs.get('elementRegistry').get(a);
    delete drawnShape.businessObject.nodeIri;
    delete drawnShape.businessObject.labelText;
    djs.get('eventBus').fire('element.changed', { element: drawnShape });
    expect(drawnLines()).toEqual(['Payment gateway']);
    ui.diagramCanvas.refreshLabels();
    expect(drawnLines()).toEqual(['pgw-svc']);
    expect(drawnShape.businessObject.nodeIri).toBe(node);
    await panel.updateComplete;
    expect(root.querySelector('.context-name[data-active="true"]')!.getAttribute('data-context')).toBe(`${PC}DeveloperContext`);
    // A label expression shows it as {name}, the canonical one as {skos:prefLabel}.
    views.setLabelExpression!(view, node, undefined, '{name} ({skos:prefLabel})');
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(drawnLines().join(' ')).toBe('pgw-svc (Payment gateway)');
    // Core's shapes accept what la-gram writes; a second name for developers, written by hand, they report.
    const fromCore = () =>
      ui.validationPanel.results.filter(
        (r) => r.sourceShape?.value.startsWith('https://meta.linked.archi/core-shapes#') && JSON.stringify(r).includes(a),
      );
    app.runValidation();
    expect(fromCore()).toEqual([]);
    const second = DataFactory.namedNode(`${a}-another-name`);
    const extra = [
      DataFactory.quad(DataFactory.namedNode(a), DataFactory.namedNode(SKOSXL + 'altLabel'), second),
      DataFactory.quad(second, DataFactory.namedNode(SKOSXL + 'literalForm'), DataFactory.literal('pgw', 'en')),
      DataFactory.quad(second, DataFactory.namedNode(NAMESPACES.arch + 'inPresentationContext'), DataFactory.namedNode(`${PC}DeveloperContext`)),
    ];
    store.addQuads(extra as never);
    app.runValidation();
    expect(fromCore().map((r) => r.sourceShape?.value.split('#')[1]).sort()).toEqual(['OneNamePerContextShape', 'PresentationNameAlsoPlainShape']);
    store.removeQuads(extra as never);
    // Taken away: its own name again — undoably.
    await panel.updateComplete;
    field('DeveloperContext').value = '';
    field('DeveloperContext').dispatchEvent(new Event('change'));
    expect(store.getQuads(DataFactory.namedNode(a) as never, DataFactory.namedNode(SKOSXL + 'altLabel') as never)).toHaveLength(0);
    expect(drawnLines().join(' ')).toBe('Payment gateway (Payment gateway)');
    await ui.runCommand({ command: 'undo' });
    await Promise.resolve();
    expect(drawnLines().join(' ')).toBe('pgw-svc (Payment gateway)');

    app.setPresentationContext(undefined);
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    els.deleteElement(a);
  });

  it('sets a picture for each presentation from the Image tab, and an element’s own pictures by presentation', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const EXECUTIVE = `${PC}ExecutiveContext`;
    const DEVELOPER = `${PC}DeveloperContext`;
    const FOR_EXECUTIVES = 'https://example.org/pictures/for-executives.png';
    const FOR_EVERYONE = 'https://example.org/pictures/for-everyone.png';
    const CARD = 'https://example.org/pictures/card-payments.png';
    for (const url of [FOR_EXECUTIVES, FOR_EVERYONE]) rememberImageSize(url, { width: 20, height: 20 });
    const a = els.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Gateway' }).value;
    const node = views.addElementToView(view, a, { x: 100, y: 1600, width: 160, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const drawn = () => document.querySelector(`[data-element-iri="${a}"]`)!;
    const inside = () => drawn().querySelector('.la-shape-image')?.getAttribute('href') ?? null;
    const openImageTab = async () => {
      ui.diagramCanvas.selectIris([a]);
      await panel.updateComplete;
      root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
      await panel.updateComplete;
    };
    const type = async (url: string) => {
      const address = root.querySelector<HTMLInputElement>('.image-address')!;
      address.value = url;
      address.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };

    // Executives chosen: what is set is for them alone — a style of its own for that context.
    app.setPresentationContext(EXECUTIVE);
    await openImageTab();
    expect(root.querySelector('.look-scope')!.textContent).toContain('Executive / C-Level');
    await type(FOR_EXECUTIVES);
    expect(views.getNode(view, node)?.appearance).toBeUndefined();
    expect(views.getNode(view, node)?.contextAppearances).toEqual({ [EXECUTIVE]: { image: FOR_EXECUTIVES } });
    expect(inside()).toBe(FOR_EXECUTIVES);
    // Developers see none.
    app.setPresentationContext(DEVELOPER);
    expect(inside()).toBeNull();
    await panel.updateComplete;
    expect(root.querySelector('.image-preview')!.textContent).toContain('No image');
    // The same in every presentation: written once, for everyone — executives keep theirs over it.
    const every = root.querySelector<HTMLInputElement>('.look-every input')!;
    every.checked = true;
    every.dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(root.querySelector('.look-scope')!.textContent).toContain('every presentation');
    await type(FOR_EVERYONE);
    expect(views.getNode(view, node)?.appearance).toEqual({ image: FOR_EVERYONE });
    expect(inside()).toBe(FOR_EVERYONE);
    app.setPresentationContext(EXECUTIVE);
    expect(inside()).toBe(FOR_EXECUTIVES);

    // An element's own picture for executives (Pictures by presentation, folded at the foot of the Image tab, not in
    // its information), drawn as its figure there.
    ui.diagramCanvas.selectIris([a]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="info"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.context-picture')).toBeNull();
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
    await panel.updateComplete;
    const picturesFold = root.querySelector<HTMLDetailsElement>('.presentation-fold[data-fold="pictures"]')!;
    expect([picturesFold.open, root.querySelector('.image-tab ~ .context-pictures') !== null]).toEqual([false, true]);
    expect([...root.querySelectorAll('.context-picture')].map((r) => r.getAttribute('data-context'))).toContain('every');
    const pictureField = root.querySelector<HTMLInputElement>(`.context-picture[data-context="${EXECUTIVE}"] input.property-value`)!;
    pictureField.value = CARD;
    pictureField.dispatchEvent(new Event('change'));
    const ARCH = NAMESPACES.arch;
    const alt = app.components.store.getQuads(DataFactory.namedNode(a) as never, DataFactory.namedNode(ARCH + 'altVisNotation') as never);
    expect(alt).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
    await panel.updateComplete;
    expect(panel.appearance?.image?.elementPicture).toBe(CARD);
    const pick = async (value: string) => {
      await panel.updateComplete;
      const radio = root.querySelector<HTMLInputElement>(`.image-draw-as input[value="${value}"]`)!;
      radio.checked = true;
      radio.dispatchEvent(new Event('change'));
    };
    // Its own picture for executives given up for its element's: then Draw it is about the element's picture.
    root.querySelector<HTMLButtonElement>('.use-element-picture')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.image-preview')!.getAttribute('data-element-picture')).toBe('true');
    await pick('figure');
    expect(views.getNode(view, node)?.contextAppearances?.[EXECUTIVE]).toEqual({ renderingMode: 'IconCentric' });
    const icon = drawn().querySelector('.la-shape-icon')!;
    expect([drawn().getAttribute('data-rendering-mode'), icon.getAttribute('href'), icon.getAttribute('data-element-picture')]).toEqual([
      'IconCentric',
      CARD,
      'true',
    ]);
    // As its badge instead (core-vis 0.8): its box kept, its element's picture in place of the type's glyph.
    await pick('badge');
    expect(views.getNode(view, node)?.contextAppearances?.[EXECUTIVE]).toEqual({ renderingMode: 'ShapeWithBadge', useElementPicture: true });
    const badge = () => drawn().querySelector('.la-shape-badge')!;
    expect([drawn().getAttribute('data-rendering-mode'), badge().getAttribute('href')]).toEqual(['ShapeWithBadge', CARD]);
    expect(inside()).toBe(FOR_EVERYONE);
    // Written as core-vis 0.8 says (an xsd:boolean), which its shapes (0.4.0) accept.
    const useFlag = app.components.store
      .getQuads(null as never, DataFactory.namedNode(NAMESPACES['arch-vis'] + 'useElementPicture') as never)
      .map((q: { object: { value: string; datatype?: { value: string } } }) => [q.object.value, q.object.datatype?.value]);
    expect(useFlag).toEqual([['true', NAMESPACES.xsd + 'boolean']]);
    app.runValidation();
    expect(
      ui.validationPanel.results.filter((r) => /core-vis-shapes#/.test(r.sourceShape?.value ?? '') && JSON.stringify(r).includes(node)),
    ).toEqual([]);
    // Followed, not copied: a new picture for executives is what the badge shows.
    const CARD_2 = 'https://example.org/pictures/card-payments-2.png';
    const newPicture = root.querySelector<HTMLInputElement>(`.context-picture[data-context="${EXECUTIVE}"] input.property-value`)!;
    newPicture.value = CARD_2;
    newPicture.dispatchEvent(new Event('change'));
    expect(badge().getAttribute('href')).toBe(CARD_2);
    // The Figure tab marks none of its figures while it is so; one picked there puts the type's glyph back.
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.figure-own-picture')!.textContent).toContain("its element's");
    expect(root.querySelector('.figure-choice[aria-checked="true"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('.figure-choice[data-mode="ShapeWithBadge"]')!.click();
    expect(views.getNode(view, node)?.contextAppearances?.[EXECUTIVE]).toBeUndefined();
    expect(badge().getAttribute('href')).toContain('glyphs/');
    await ui.runCommand({ command: 'undo' });
    expect(badge().getAttribute('href')).toBe(CARD_2);
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
    await panel.updateComplete;
    // And as the figure again, for what follows.
    await pick('figure');
    expect(views.getNode(view, node)?.contextAppearances?.[EXECUTIVE]).toEqual({ renderingMode: 'IconCentric' });
    // Developers: the box, the picture for everyone inside it, the type's glyph as its badge.
    app.setPresentationContext(DEVELOPER);
    expect(drawn().getAttribute('data-rendering-mode')).toBe('ShapeWithBadge');
    expect(inside()).toBe(FOR_EVERYONE);

    // What la-gram writes, core's and core-vis's shapes accept.
    const fromCore = () =>
      ui.validationPanel.results.filter(
        (r) => /meta\.linked\.archi\/core(-vis)?-shapes#/.test(r.sourceShape?.value ?? '') && JSON.stringify(r).includes(a),
      );
    app.runValidation();
    expect(fromCore()).toEqual([]);
    // A second style for executives, written by hand, they report: at most one a context.
    const store = app.components.store;
    const extra = DataFactory.namedNode(`${node}-another-style`);
    const added = [
      DataFactory.quad(DataFactory.namedNode(node), DataFactory.namedNode(NAMESPACES['arch-vis'] + 'style'), extra),
      DataFactory.quad(extra, DataFactory.namedNode(NAMESPACES.rdf + 'type'), DataFactory.namedNode(NAMESPACES['arch-vis'] + 'Style')),
      DataFactory.quad(extra, DataFactory.namedNode(ARCH + 'inPresentationContext'), DataFactory.namedNode(EXECUTIVE)),
    ];
    store.addQuads(added as never);
    app.runValidation();
    expect(
      ui.validationPanel.results.filter((r) => r.sourceShape?.value === 'https://meta.linked.archi/core-vis-shapes#DiagElementShape' && JSON.stringify(r).includes(node)),
    ).toHaveLength(1);
    store.removeQuads(added as never);

    // The Figure tab, for executives: the figure picked is drawn — their own figure taken away.
    app.setPresentationContext(EXECUTIVE);
    ui.diagramCanvas.selectIris([a]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.figure-choice[data-mode="ShapeWithBadge"]')!.click();
    // Their style said nothing else — the picture as the figure took the place of the one inside — so it goes.
    expect(views.getNode(view, node)?.contextAppearances).toBeUndefined();
    expect(drawn().getAttribute('data-rendering-mode')).toBe('ShapeWithBadge');
    expect(inside()).toBe(FOR_EVERYONE);
    await ui.runCommand({ command: 'undo' });
    expect(drawn().getAttribute('data-rendering-mode')).toBe('IconCentric');

    app.setPresentationContext(undefined);
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    els.deleteElement(a);
  }, SWITCHING_PRESENTATIONS);

  it('sets every look for one presentation or for all: the Appearance, Figure and Image tabs, notes and lines, the format painter, the tree', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const EXECUTIVE = `${PC}ExecutiveContext`;
    const DEVELOPER = `${PC}DeveloperContext`;
    const [a, b] = ['Looked', 'Painted'].map((label) => els.createElement(`${AM4}ApplicationComponent`, model, { label }).value);
    const nodeA = views.addElementToView(view, a!, { x: 100, y: 1800, width: 160, height: 80 });
    const nodeB = views.addElementToView(view, b!, { x: 400, y: 1800, width: 160, height: 80 });
    const note = views.addFigure!(view, { kind: 'note', text: 'Ask', bounds: { x: 700, y: 1800, width: 185, height: 80 } });
    const serving = app.components.relationshipManager.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: a!, targetIri: b! }).iri;
    views.addRelationshipToView(view, serving);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const fill = (iri: string) => document.querySelector(`[data-element-iri="${iri}"] .la-shape-body`)?.getAttribute('fill');
    const mode = (iri: string) => document.querySelector(`[data-element-iri="${iri}"]`)?.getAttribute('data-rendering-mode');
    const notationFill = fill(a!);
    const select = async (iri: string, tab: string) => {
      ui.diagramCanvas.selectIris([iri]);
      await panel.updateComplete;
      root.querySelector<HTMLButtonElement>(`.vtab[data-tab="${tab}"]`)!.click();
      await panel.updateComplete;
    };
    const colour = async (field: string, value: string) => {
      const input = root.querySelector<HTMLInputElement>(`.appearance-field[data-field="${field}"] input`)!;
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };
    const every = async (on: boolean) => {
      const box = root.querySelector<HTMLInputElement>('.look-every input')!;
      box.checked = on;
      box.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };

    // Executives chosen, nothing set: the Appearance tab sets their look alone.
    app.setPresentationContext(EXECUTIVE);
    await select(a!, 'appearance');
    expect(root.querySelector('.look-scope')!.textContent).toContain('Executive / C-Level');
    await colour('fillColor', '#ffd6e0');
    expect(views.getNode(view, nodeA)?.contextAppearances).toEqual({ [EXECUTIVE]: { fillColor: '#ffd6e0' } });
    expect(views.getNode(view, nodeA)?.appearance).toBeUndefined();
    expect(fill(a!)).toBe('#ffd6e0');
    app.setPresentationContext(DEVELOPER);
    expect(fill(a!)).toBe(notationFill);

    // For every presentation — shown in the Figure tab too, the scope shared — a figure: drawn so for developers;
    // executives' fill stays theirs.
    app.setPresentationContext(EXECUTIVE);
    await select(a!, 'appearance');
    await every(true);
    expect(root.querySelector('.look-scope')!.textContent).toContain('every presentation');
    // Its defaults, for every presentation: the notation's; for executives, they would be its look for every one.
    expect(panel.appearance?.own).toEqual({});
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="figure"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.look-scope')!.textContent).toContain('every presentation');
    root.querySelector<HTMLButtonElement>('.figure-choice[data-mode="ShapeOnly"]')!.click();
    expect(views.getNode(view, nodeA)?.appearance).toEqual({ renderingMode: 'ShapeOnly' });
    expect(views.getNode(view, nodeA)?.contextAppearances?.[EXECUTIVE]).toEqual({ fillColor: '#ffd6e0' });
    // For executives alone: the notation's figure, over the one for every presentation — said out.
    await panel.updateComplete;
    await every(false);
    expect(root.querySelector('.look-scope')!.textContent).toContain('Executive / C-Level');
    root.querySelector<HTMLButtonElement>('.figure-choice[data-mode="ShapeWithBadge"]')!.click();
    expect(views.getNode(view, nodeA)?.contextAppearances?.[EXECUTIVE]).toEqual({ fillColor: '#ffd6e0', renderingMode: 'ShapeWithBadge' });
    expect(mode(a!)).toBe('ShapeWithBadge');
    app.setPresentationContext(DEVELOPER);
    expect(mode(a!)).toBe('ShapeOnly');
    // Reset all, for executives: their own Appearance values taken away — their fill the one for every presentation;
    // their figure, the Figure tab's, stays.
    app.setPresentationContext(EXECUTIVE);
    await select(a!, 'appearance');
    expect(panel.appearance?.scope).toBe('context');
    expect(panel.appearance?.own).toEqual({ fillColor: '#ffd6e0', renderingMode: 'ShapeWithBadge' });
    expect(panel.appearance?.defaults.renderingMode).toBe('ShapeOnly');
    root.querySelector<HTMLButtonElement>('.reset-appearance')!.click();
    expect(views.getNode(view, nodeA)?.contextAppearances).toEqual({ [EXECUTIVE]: { renderingMode: 'ShapeWithBadge' } });
    expect(fill(a!)).toBe(notationFill);
    await ui.runCommand({ command: 'undo' });
    expect(fill(a!)).toBe('#ffd6e0');

    // A note, executives chosen: its fields are its look for every presentation, with no scope to choose; its look for
    // executives alone at the tab's foot, as an element's own look (Req 3.21).
    await select(note, 'appearance');
    expect(root.querySelector('.look-scope')!.textContent).toContain('every presentation');
    expect(root.querySelector('.look-every')).toBeNull();
    expect(root.querySelector('.context-look')).toBeNull();
    const openFold = async (fold: string) => {
      const details = root.querySelector<HTMLDetailsElement>(`details[data-fold="${fold}"]`)!;
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
      await panel.updateComplete;
    };
    const closeFold = async (fold: string) => {
      const details = root.querySelector<HTMLDetailsElement>(`details[data-fold="${fold}"]`)!;
      details.open = false;
      details.dispatchEvent(new Event('toggle'));
      await panel.updateComplete;
    };
    await openFold('drawing-looks');
    expect([...root.querySelectorAll('.drawing-look')].map((cell) => cell.getAttribute('data-context'))).toContain(EXECUTIVE);
    expect(root.querySelector(`.drawing-look[data-context="${EXECUTIVE}"]`)!.getAttribute('data-active')).toBe('true');
    root.querySelector<HTMLButtonElement>(`.drawing-look[data-context="${EXECUTIVE}"]`)!.click();
    await panel.updateComplete;
    const footColour = async (value: string) => {
      const input = root.querySelector<HTMLInputElement>('.drawing-look-editor .appearance-field[data-field="fillColor"] input')!;
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };
    await footColour('#b5c9ff');
    expect(views.getNode(view, note)?.contextAppearances).toEqual({ [EXECUTIVE]: { fillColor: '#b5c9ff' } });
    expect(views.getNode(view, note)?.figure?.fillColor).toBeUndefined();
    expect(fill(note)).toBe('#b5c9ff');
    // Set for every presentation now — what was the bug: written there, unseen for executives, and nothing said — it
    // says that executives have a look of their own, drawn in its place.
    expect(root.querySelector('.context-look')?.textContent).toContain('Executive / C-Level');
    await colour('fillColor', '#fff59d');
    expect(views.getNode(view, note)?.figure?.fillColor).toBe('#fff59d');
    expect(fill(note)).toBe('#b5c9ff');
    // Same as every presentation: theirs taken away, the look for every presentation drawn for them.
    root.querySelector<HTMLButtonElement>('.drawing-look-same')!.click();
    await panel.updateComplete;
    expect(views.getNode(view, note)?.contextAppearances?.[EXECUTIVE]).toBeUndefined();
    expect(fill(note)).toBe('#fff59d');
    expect(root.querySelector('.context-look')).toBeNull();
    // Given again; theirs and the fold closed, *Edit it* opens both.
    await footColour('#b5c9ff');
    root.querySelector<HTMLButtonElement>(`.drawing-look[data-context="${EXECUTIVE}"]`)!.click();
    await panel.updateComplete;
    expect(root.querySelector('.drawing-look-editor')).toBeNull();
    await closeFold('drawing-looks');
    expect(root.querySelector<HTMLDetailsElement>('details[data-fold="drawing-looks"]')!.open).toBe(false);
    root.querySelector<HTMLButtonElement>('.context-look .edit-context-look')!.click();
    await panel.updateComplete;
    expect(root.querySelector<HTMLDetailsElement>('details[data-fold="drawing-looks"]')!.open).toBe(true);
    expect(root.querySelector('.drawing-look-editor')!.getAttribute('data-context')).toBe(EXECUTIVE);
    await ui.runCommand({ command: 'undo' });
    expect(fill(note)).toBe('#fff59d');
    await ui.runCommand({ command: 'redo' });
    expect(fill(note)).toBe('#b5c9ff');

    // Its picture: for every presentation in the Image tab, for executives alone at its foot.
    const FOR_ALL = 'https://example.org/pictures/note-for-all.png';
    const FOR_THEM = 'https://example.org/pictures/note-for-executives.png';
    for (const url of [FOR_ALL, FOR_THEM]) rememberImageSize(url, { width: 20, height: 20 });
    const noteImage = () => document.querySelector(`[data-element-iri="${note}"] .la-shape-image`)?.getAttribute('href') ?? null;
    await select(note, 'image');
    expect(root.querySelector('.look-scope')!.textContent).toContain('every presentation');
    const address = root.querySelector<HTMLInputElement>('.image-address')!;
    address.value = FOR_ALL;
    address.dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(views.getNode(view, note)?.figure?.image).toBe(FOR_ALL);
    expect(noteImage()).toBe(FOR_ALL);
    expect(root.querySelector('.context-picture-notice')).toBeNull();
    await openFold('drawing-pictures');
    const theirs = root.querySelector<HTMLInputElement>(`.drawing-picture[data-context="${EXECUTIVE}"] input.property-value`)!;
    expect(theirs.placeholder).toBe('Its picture for every presentation');
    theirs.value = FOR_THEM;
    theirs.dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(views.getNode(view, note)?.contextAppearances?.[EXECUTIVE]).toEqual({ fillColor: '#b5c9ff', image: FOR_THEM });
    expect(noteImage()).toBe(FOR_THEM);
    expect(root.querySelector('.context-picture-notice')?.textContent).toContain('Executive / C-Level');
    app.setPresentationContext(DEVELOPER);
    expect(noteImage()).toBe(FOR_ALL);
    app.setPresentationContext(EXECUTIVE);

    // A relationship's line keeps the scope bar: for executives, as nothing is set for every presentation.
    await select(serving, 'appearance');
    expect(root.querySelector('.look-every')).not.toBeNull();
    await colour('lineColor', '#7a0019');
    const link = views.getLinks(view).find((l) => l.relationshipIri === serving)!;
    expect(link.contextAppearances).toEqual({ [EXECUTIVE]: { lineColor: '#7a0019' } });
    const stroke = () => document.querySelector(`.djs-connection[data-element-id="${serving}"] .la-connection`)?.getAttribute('stroke');
    expect(stroke()).toBe('#7a0019');
    // For every presentation, it says that executives have a look of their own; *Edit it* is their scope.
    await every(true);
    expect(root.querySelector('.context-look')?.textContent).toContain('Executive / C-Level');
    root.querySelector<HTMLButtonElement>('.context-look .edit-context-look')!.click();
    await panel.updateComplete;
    expect(panel.appearance?.scope).toBe('context');
    expect(root.querySelector('.look-scope')!.textContent).toContain('Executive / C-Level');
    expect(root.querySelector('.context-look')).toBeNull();
    app.setPresentationContext(DEVELOPER);
    expect(fill(note)).toBe('#fff59d');
    expect(stroke()).not.toBe('#7a0019');

    // The format painter, for executives: what the first looks like for them, given to the next for them.
    app.setPresentationContext(EXECUTIVE);
    ui.diagramCanvas.selectIris([]);
    const djs = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const click = (iri: string) => djs.get('eventBus').fire('element.click', { element: djs.get('elementRegistry').get(iri) });
    ui.canvasToolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-action="format-painter"]')!.click();
    click(a!);
    click(b!);
    expect(views.getNode(view, nodeB)?.contextAppearances?.[EXECUTIVE]).toMatchObject({ fillColor: '#ffd6e0' });
    expect(views.getNode(view, nodeB)?.appearance).toBeUndefined();
    djs.get('eventBus').fire('keyboard.keydown', { keyEvent: new KeyboardEvent('keydown', { key: 'Escape' }) });

    // The tree: an element's own picture as its row's icon.
    const PICTURE = 'https://example.org/pictures/looked.png';
    const ARCH = NAMESPACES.arch;
    const pictureNode = DataFactory.namedNode(`${a}-picture`);
    app.components.store.addQuads([
      DataFactory.quad(DataFactory.namedNode(a!), DataFactory.namedNode(ARCH + 'prefVisNotation'), pictureNode),
      DataFactory.quad(pictureNode, DataFactory.namedNode('http://schema.org/contentUrl'), DataFactory.literal(PICTURE, DataFactory.namedNode(NAMESPACES.xsd + 'anyURI'))),
    ] as never);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.modelExplorer.requestUpdate();
    await ui.modelExplorer.updateComplete;
    ui.modelExplorer.refresh();
    ui.modelExplorer.revealIri(a!);
    await ui.modelExplorer.updateComplete;
    const pictures = [...ui.modelExplorer.shadowRoot!.querySelectorAll<HTMLImageElement>('img.icon-picture')].map((img) => img.getAttribute('src'));
    expect(pictures).toContain(PICTURE);

    app.setPresentationContext(undefined);
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    views.removeElementFromView(view, note);
    for (const iri of [a!, b!]) els.deleteElement(iri);
  }, SWITCHING_PRESENTATIONS);

  it('keeps standard looks as named styles the selected follow, and an element’s own look to take or not (Req 3.38–3.40)', async () => {
    const els = app.components.elementManager;
    const views = app.components.viewManager;
    const store = app.components.store;
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const PC = 'https://meta.linked.archi/archimate4/presentation-contexts#';
    const EXECUTIVE = `${PC}ExecutiveContext`;
    const DEVELOPER = `${PC}DeveloperContext`;
    const [booking, crm, gateway] = ['Booking System', 'CRM', 'Gateway'].map((label) => els.createElement(`${AM4}ApplicationComponent`, model, { label }).value);
    const first = views.addElementToView(view, booking!, { x: 100, y: 2600, width: 160, height: 80 });
    const second = views.addElementToView(view, booking!, { x: 400, y: 2600, width: 160, height: 80 }, { another: true });
    const other = views.addElementToView(view, crm!, { x: 700, y: 2600, width: 160, height: 80 });
    const gate = views.addElementToView(view, gateway!, { x: 1000, y: 2600, width: 160, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const djs = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const shapeOf = (node: string) => djs.get('elementRegistry').filter((e: any) => !e.waypoints && e.businessObject?.nodeIri === node)[0];
    const fillOf = (node: string) => djs.get('canvas').getGraphics(shapeOf(node))?.querySelector('.la-shape-body')?.getAttribute('fill');
    const notationFill = fillOf(first);
    expect(notationFill).toMatch(/^#[0-9a-f]{6}$/i);
    const select = async (node: string) => {
      djs.get('selection').select(shapeOf(node));
      await panel.updateComplete;
      root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
      await panel.updateComplete;
    };
    const colour = async (field: string, value: string) => {
      const input = root.querySelector<HTMLInputElement>(`.appearance-field[data-field="${field}"] input`)!;
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };
    const pick = async (iri: string) => {
      const choice = root.querySelector<HTMLSelectElement>('.style-choice')!;
      choice.value = iri;
      choice.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };
    const button = (name: string) => root.querySelector<HTMLButtonElement>(`.style-actions .${name}`);
    const sets = () => styleSetsOf(store, model);

    // A look given to the CRM, saved as a style: kept in the model's style set, the CRM based on it, drawn as before.
    await select(other);
    expect(root.querySelector('.style-choice')!.querySelectorAll('option')).toHaveLength(1); // None, only
    await colour('fillColor', '#ffd600');
    script.forms.push({ name: 'Strategic' });
    button('style-save')!.click();
    await vi.waitFor(() => expect(sets()).toHaveLength(1));
    const [set] = sets();
    expect(set!.name).toBe('Standard styles');
    const strategic = set!.styles[0]!;
    expect([strategic.name, strategic.look]).toEqual(['Strategic', { fillColor: '#ffd600' }]);
    expect(views.getNode(view, other)?.appearance).toEqual({ basedOn: strategic.iri });
    expect(fillOf(other)).toBe('#ffd600');

    // Picked for the Booking System's first placement: drawn so; the other placement as its type.
    await select(first);
    expect([...root.querySelectorAll('.style-choice option')].map((o) => o.textContent!.trim())).toEqual(['None', 'Strategic']);
    await pick(strategic.iri);
    expect(views.getNode(view, first)?.appearance).toEqual({ basedOn: strategic.iri });
    expect([fillOf(first), fillOf(second)]).toEqual(['#ffd600', notationFill]);
    // Its defaults are the style's: what its own style would take back to.
    expect(panel.appearance?.defaults.fillColor).toBe('#ffd600');

    // The Style row offers saving, detaching and the model's styles to manage: changing, renaming and deleting a style
    // are in File › Settings… › Styles, opened at the style based on.
    expect([...root.querySelectorAll('.style-actions > *')].map((b) => b.className)).toEqual(['style-save', 'style-detach', 'style-save-own', 'style-manage']);
    const form = vi.mocked(script.dialogs.form);
    /** File › Settings… › Styles, from the Style row's *Manage styles…*, answered with `edit` made to the sets it shows. */
    const manage = async (edit: (sets: StyleSetEdit[]) => StyleSetEdit[]) => {
      const calls = form.mock.calls.length;
      form.mockImplementationOnce(async (_title, fields, options) => {
        const field = fields.find((f) => f.name === 'styles.sets')!;
        expect(field.type).toBe('custom');
        const edited = JSON.stringify(edit(JSON.parse(String(field.value)) as StyleSetEdit[]));
        const values = { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), 'styles.sets': edited };
        expect(options?.validate?.(values) ?? null).toBeNull();
        return values;
      });
      root.querySelector<HTMLAnchorElement>('.style-actions .style-manage')!.click();
      await vi.waitFor(() => expect(form.mock.calls.length).toBe(calls + 1));
      return form.mock.calls.at(-1)!;
    };

    // Updated there, for every presentation: every diagram element based on it is drawn so — one step to undo.
    await select(other);
    const [title, , options] = await manage((edited) =>
      edited.map((s) => ({ ...s, styles: s.styles.map((st) => (st.iri === strategic.iri ? { ...st, look: { fillColor: '#ff6f00' } } : st)) })),
    );
    expect([title, options?.openSection]).toEqual(['Settings', 'styles']);
    await vi.waitFor(() => expect(namedStyleOf(store, strategic.iri)?.look).toEqual({ fillColor: '#ff6f00' }));
    expect([fillOf(first), fillOf(other)]).toEqual(['#ff6f00', '#ff6f00']);
    await ui.runCommand({ command: 'undo' });
    expect(namedStyleOf(store, strategic.iri)?.look).toEqual({ fillColor: '#ffd600' });
    expect(fillOf(first)).toBe('#ffd600');
    await ui.runCommand({ command: 'redo' });
    expect(fillOf(first)).toBe('#ff6f00');

    // A look for executives, there too: drawn for them on what is based on the style, its look for every one elsewhere.
    await manage((edited) =>
      edited.map((s) => ({
        ...s,
        styles: s.styles.map((st) => (st.iri === strategic.iri ? { ...st, contextLooks: { [EXECUTIVE]: { fillColor: '#d93025' } } } : st)),
      })),
    );
    await vi.waitFor(() => expect(namedStyleOf(store, strategic.iri)?.contextLooks).toEqual({ [EXECUTIVE]: { fillColor: '#d93025' } }));
    app.setPresentationContext(EXECUTIVE);
    expect([fillOf(first), fillOf(other)]).toEqual(['#d93025', '#d93025']);
    app.setPresentationContext(DEVELOPER);
    expect(fillOf(first)).toBe('#ff6f00');
    app.setPresentationContext(undefined);

    // The Booking System's own look, saved from its first placement: that one takes it; its other one is drawn as its
    // type until it is given it.
    await select(first);
    await colour('fillColor', '#1b5e20');
    button('style-save-own')!.click();
    await vi.waitFor(() => expect(savedLookOf(store, booking!)?.look).toEqual({ fillColor: '#1b5e20' }));
    const saved = savedLookOf(store, booking!)!;
    expect(views.getNode(view, first)?.appearance).toEqual({ basedOn: saved.iri });
    expect([fillOf(first), fillOf(second)]).toEqual(['#1b5e20', notationFill]);
    // Based on it, saving it again is no longer offered: it is changed at the foot of the tab.
    await vi.waitFor(() => expect(button('style-save-own')).toBeNull());
    // Its look, not one of its properties: listed in neither the information tab nor the Properties tab.
    const CONCEPT_STYLE = `${NAMESPACES['arch-vis']}conceptStyle`;
    for (const tab of ['info', 'properties']) {
      root.querySelector<HTMLButtonElement>(`.vtab[data-tab="${tab}"]`)!.click();
      await panel.updateComplete;
      expect(root.querySelector(`[data-predicate="${CONCEPT_STYLE}"]`), tab).toBeNull();
    }
    await select(second);
    expect([...root.querySelectorAll('.style-choice option')].map((o) => o.textContent!.trim())).toEqual(['None', 'Booking System’s look', 'Strategic']);
    await pick(saved.iri);
    expect(fillOf(second)).toBe('#1b5e20');
    // Detached: the look kept as its own, followed no more.
    button('style-detach')!.click();
    await vi.waitFor(() => expect(views.getNode(view, second)?.appearance).toEqual({ fillColor: '#1b5e20' }));

    // Deleted there, the style leaves what it gave with what was based on it — its look for executives too; its set,
    // left with none, goes.
    await select(other);
    await manage((edited) => edited.map((s) => ({ ...s, styles: s.styles.filter((st) => st.iri !== strategic.iri) })));
    await vi.waitFor(() => expect(namedStyleOf(store, strategic.iri)).toBeUndefined());
    expect(views.getNode(view, other)?.appearance).toEqual({ fillColor: '#ff6f00' });
    expect(views.getNode(view, other)?.contextAppearances).toEqual({ [EXECUTIVE]: { fillColor: '#d93025' } });
    expect(fillOf(other)).toBe('#ff6f00');
    expect(sets()).toEqual([]);

    // The Gateway's own look for executives, at the foot of its Appearance tab — picked in the tree too: drawn for them
    // on its diagram elements given its look, and on no other.
    app.setPresentationContext(EXECUTIVE);
    const forExecutives = fillOf(gate);
    app.setPresentationContext(undefined);
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(gateway!);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="info"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.pane .concept-looks')).toBeNull();
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    const fold = root.querySelector<HTMLDetailsElement>('.pane .concept-looks .presentation-fold[data-fold="looks"]')!;
    expect(fold.querySelector('summary')!.textContent!.replace(/\s+/g, ' ').trim()).toMatch(/^Gateway’s look 0 of \d+ set$/);
    root.querySelector<HTMLButtonElement>(`.concept-look[data-context="${EXECUTIVE}"]`)!.click();
    await panel.updateComplete;
    const executives = root.querySelector<HTMLInputElement>(`.concept-look-editor[data-context="${EXECUTIVE}"] .appearance-field[data-field="fillColor"] input`)!;
    executives.value = '#000000';
    executives.dispatchEvent(new Event('change'));
    // Its look for every presentation made with it, saying nothing: what its diagram elements are based on.
    expect(savedLookOf(store, gateway!)).toEqual({ iri: `${gateway}/style`, look: {} });
    app.setPresentationContext(EXECUTIVE);
    expect(fillOf(gate)).toBe(forExecutives);
    app.setPresentationContext(undefined);
    await select(gate);
    await pick(`${gateway}/style`);
    expect(fillOf(gate)).toBe(notationFill);
    app.setPresentationContext(EXECUTIVE);
    expect(fillOf(gate)).toBe('#000000');
    app.setPresentationContext(DEVELOPER);
    expect(fillOf(gate)).toBe(notationFill);
    app.setPresentationContext(undefined);
    // Deleted whole, after asking: what was based on it keeps what it gave, for executives too.
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(gateway!);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.concept-look-delete')!.click();
    await vi.waitFor(() => expect(savedLookOf(store, gateway!)).toBeUndefined());
    expect(script.confirms.at(-1)).toBe('Delete Gateway’s look');
    expect(views.getNode(view, gate)?.contextAppearances).toEqual({ [EXECUTIVE]: { fillColor: '#000000' } });

    app.setPresentationContext(undefined);
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    for (const iri of [booking!, crm!, gateway!]) els.deleteElement(iri);
    expect(store.getQuads(null, DataFactory.namedNode(NAMESPACES['arch-vis'] + 'conceptStyle') as never, null)).toEqual([]);
  }, SWITCHING_PRESENTATIONS);

  it('draws the relationships around the selected element in the Graph tab, runs its query, exports it, and makes it a view', async () => {
    const els = app.components.elementManager;
    const rels = app.components.relationshipManager;
    const model = app.session.modelIri!;
    const clerk = els.createElement(`${AM4}BusinessActor`, model, { label: 'Clerk' }).value;
    const role = els.createElement(`${AM4}BusinessRole`, model, { label: 'Cashier' }).value;
    const shop = els.createElement(`${AM4}ApplicationComponent`, model, { label: 'Till' }).value;
    rels.createQualifiedRelationship!({ typeIri: `${AM4}Assignment`, sourceIri: clerk, targetIri: role, modelIri: model });
    rels.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: shop, targetIri: role, modelIri: model });

    // jsdom draws nothing: a stand-in records what would be drawn.
    const drawn: Array<{ nodes: number; edges: number }> = [];
    let placed = new Map<string, { x: number; y: number }>();
    ui.graphPanel.viewFactory = () => ({
      show: (nodes, edges) => {
        drawn.push({ nodes: nodes.length, edges: edges.length });
        placed = new Map(nodes.map((n, i) => [n.id, { x: i * 150, y: n.depth * 120 }]));
      },
      relayout: () => undefined,
      fit: () => undefined,
      resize: () => undefined,
      highlight: () => undefined,
      positions: () => placed,
      pause: () => undefined,
      setForceParams: () => undefined,
      layoutStats: () => ({ layout: 'force', drawnBy: 'force', limits: resolveLimits() }),
      drawing: () => ({ layout: 'force', positions: placed, zoom: 1, pan: { x: 0, y: 0 }, following: true, settled: true }),
      destroy: () => undefined,
    });
    ui.selectConcept(clerk);
    expect(ui.graphPanel.rootIri).toBe(clerk);
    ui.showBottomTab('graph');
    expect(ui.graphPanel.active).toBe(true);
    await ui.graphPanel.updateComplete;

    // Depth 2 by default: Clerk → Cashier ← Till.
    expect(ui.graphPanel.graph!.nodes.map((n) => n.label).sort()).toEqual(['Cashier', 'Clerk', 'Till']);
    expect(ui.graphPanel.graph!.edges).toHaveLength(2);
    expect(drawn.at(-1)).toEqual({ nodes: 3, edges: 2 });
    ui.graphPanel.setDepth(1);
    expect(ui.graphPanel.graph!.nodes.map((n) => n.label).sort()).toEqual(['Cashier', 'Clerk']);

    // The query runs in the SPARQL tab — a SELECT by default: a table, one row
    // per relationship, IRIs as prefixed names. Showing the tab queries and
    // re-renders: wait for the export buttons to be live.
    const button = (name: string) => ui.graphPanel.shadowRoot!.querySelector<HTMLButtonElement>(`[data-export="${name}"]`)!;
    await vi.waitFor(() => expect(button('open-sparql').disabled).toBe(false));
    expect(ui.graphPanel.queryForm).toBe('select');
    button('open-sparql').click();
    expect(ui.workbench.isVisible('sparql')).toBe(true);
    await ui.sparqlEditor.updateComplete;
    const editor = ui.sparqlEditor.shadowRoot!;
    expect(editor.querySelector('.result-info')!.textContent).toMatch(/^1 result\(s\)/);
    expect([...editor.querySelectorAll('th')].map((th) => th.textContent)).toEqual([
      'source', 'sourceName', 'relationship', 'relationshipType', 'relationshipName', 'target', 'targetName',
    ]);
    expect(editor.querySelector('tbody tr')!.textContent).toMatch(/me:.*Clerk.*mr:.*am4:Assignment.*me:.*Cashier/s);

    // … and its rows become a view, in a new tab after the tab in use, which keeps its view (Req 24.12).
    const tabsBefore = ui.panes();
    const inUseBefore = tabsBefore.find((p) => p.inUse)!;
    script.answers.push('Clerk and role');
    editor.querySelector<HTMLButtonElement>('.view-btn')!.click();
    await vi.waitFor(() => expect(app.components.viewManager.getViews().some((v) => v.label === 'Clerk and role')).toBe(true));
    const fromQuery = app.components.viewManager.getViews().find((v) => v.label === 'Clerk and role')!;
    expect(app.session.activeViewIri).toBe(fromQuery.iri);
    expect(ui.panes()).toHaveLength(tabsBefore.length + 1);
    expect(ui.panes().find((p) => p.inUse)!.viewIri).toBe(fromQuery.iri);
    expect(ui.panes().find((p) => p.id === inUseBefore.id)!.viewIri).toBe(inUseBefore.viewIri);
    expect(app.components.viewManager.getNodes(fromQuery.iri).map((n) => n.elementIri).sort()).toEqual([clerk, role].sort());
    expect(app.components.viewManager.getLinks(fromQuery.iri)).toHaveLength(1);

    // The CONSTRUCT runs too, and shows its triples.
    ui.graphPanel.setQueryForm('construct');
    button('open-sparql').click();
    await ui.sparqlEditor.updateComplete;
    expect(editor.querySelector('.construct-count')!.textContent).toMatch(/^\d+ triple\(s\)/);
    expect([...editor.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['subject', 'predicate', 'object']);
    ui.graphPanel.setQueryForm('select');

    // The graph itself becomes a view, laid out as drawn — from the maximized
    // panel, which then steps aside for the new view.
    ui.showBottomTab('graph');
    ui.graphPanel.setDepth(2);
    ui.workbench.maximize('graph');
    script.answers.push('Clerk — 2 hops');
    button('view').click();
    await vi.waitFor(() => expect(app.components.viewManager.getViews().some((v) => v.label === 'Clerk — 2 hops')).toBe(true));
    // The name offered: the root and the depth.
    expect(vi.mocked(script.dialogs.prompt).mock.calls.at(-1)).toEqual(['New view', 'Name — 3 elements, 2 relationships', 'Clerk — 2 hops']);
    const fromGraph = app.components.viewManager.getViews().find((v) => v.label === 'Clerk — 2 hops')!;
    expect(ui.workbench.isMaximized('graph')).toBe(false);
    expect(ui.panes().find((p) => p.inUse)!.viewIri).toBe(fromGraph.iri);
    expect(ui.panes()).toHaveLength(tabsBefore.length + 2);
    const nodes = app.components.viewManager.getNodes(fromGraph.iri);
    expect(nodes).toHaveLength(3);
    expect(app.components.viewManager.getLinks(fromGraph.iri)).toHaveLength(2);
    // Clerk is drawn first (the root), so it is leftmost and on top.
    const clerkNode = nodes.find((n) => n.elementIri === clerk)!;
    expect(clerkNode.bounds).toMatchObject({ x: 40, y: 40, width: 120, height: 55 });
    for (const view of [fromQuery, fromGraph]) app.session.deleteView(view.iri);
    // Their tabs closed, or another view opened in the one in use: one pane, for the tests after.
    ui.closeOtherPanes();
    ui.graphPanel.setDepth(1);

    // The graph's triples go to a Turtle file with the model's prefixes.
    button('turtle').click();
    const turtle = saved.at(-1)!;
    expect(turtle.fileName).toBe('Clerk-graph.ttl');
    expect(turtle.content as string).toMatch(/mr:[0-9a-f-]{36} a am4:Assignment;/);
    expect(turtle.content as string).not.toContain('Till'); // depth 1

    ui.graphPanel.setDepth(2);
    ui.showBottomTab('properties');
    expect(ui.graphPanel.active).toBe(false);
    for (const iri of [clerk, role, shop]) els.deleteElement(iri);
  });

  it('asks the model questions: from the SPARQL tab’s menu, from an element’s right-click menu, as model checks, and as a view', async () => {
    const els = app.components.elementManager;
    const rels = app.components.relationshipManager;
    const views = app.components.viewManager;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const service = els.createElement(`${AM4}Service`, model, { label: 'Claims' }).value;
    const process = els.createElement(`${AM4}Process`, model, { label: 'Handle claim' }).value;
    const crm = els.createElement(`${AM4}ApplicationComponent`, model, { label: 'CRM' }).value;
    const capability = els.createElement(`${AM4}Capability`, model, { label: 'Claims management' }).value;
    rels.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: service, targetIri: process, modelIri: model });
    views.addElementToView(view, crm, { x: 600, y: 300, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });

    // The SPARQL tab's menu: every question of both sets; one needing a selection disabled, saying what to select.
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    ui.showBottomTab('sparql');
    const editor = ui.sparqlEditor.shadowRoot!;
    editor.querySelector<HTMLButtonElement>('.questions-btn')!.click();
    await ui.sparqlEditor.updateComplete;
    const entry = (iri: string) => editor.querySelector<HTMLButtonElement>(`button.question[data-iri="${iri}"]`)!;
    expect(editor.querySelectorAll('button.question')).toHaveLength(41);
    expect(entry(am4q('impact-of-change')).disabled).toBe(true);
    expect(entry(am4q('impact-of-change')).textContent).toContain('Select an element');
    // Picking one runs it, bound to the open model, and says what a row means.
    entry(am4q('unrealised-services')).click();
    await ui.sparqlEditor.updateComplete;
    expect(ui.sparqlEditor.questionsOpen).toBe(false);
    expect(ui.sparqlEditor.getQuery()).toContain(`VALUES ?model { <${model}> }`);
    expect(editor.querySelector('.asked')!.textContent).toContain('Does not prove');
    expect(editor.querySelector('tbody')!.textContent).toContain('Claims');

    // An element's right-click menu asks about it: the questions taking it, bound to it.
    const registry = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    const menu = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(crm)) as Record<string, { action: () => void }>;
    menu['ask']!.action();
    expect(ui.workbench.isVisible('sparql')).toBe(true);
    await ui.sparqlEditor.updateComplete;
    expect(editor.querySelector('.menu-title')!.textContent).toContain('CRM');
    const about = [...editor.querySelectorAll<HTMLButtonElement>('button.question')];
    expect(about.map((b) => b.dataset.iri)).toEqual(expect.arrayContaining([archq('element-detail'), archq('views-showing'), am4q('impact-of-change')]));
    expect(about.some((b) => b.disabled)).toBe(false);
    entry(archq('views-showing')).click();
    await ui.sparqlEditor.updateComplete;
    expect(ui.sparqlEditor.getQuery()).toContain(`VALUES ?focus { <${crm}> }`);
    expect(editor.querySelector('tbody')!.textContent).toContain(views.getView(view)!.label);

    // Model checks, on request: beside the shapes' findings, scoped to the view, stale after an edit.
    ui.showBottomTab('validation');
    const panel = ui.validationPanel;
    expect(panel.checksAvailable).toBe(14);
    await panel.updateComplete;
    panel.shadowRoot!.querySelector<HTMLButtonElement>('.checks-btn')!.click();
    await vi.waitFor(() => expect(panel.checks).toBeDefined());
    expect([panel.checks!.ran, panel.checks!.failed]).toEqual([14, []]);
    const checksOn = (iri: string) => panel.checks!.results.filter((r) => r.focusNode.value === iri).map((r) => r.sourceShape.value);
    expect(checksOn(service)).toContain(am4q('unrealised-services'));
    expect(checksOn(crm)).toContain(am4q('applications-without-technology'));
    expect(checksOn(capability)).toContain(am4q('unrealised-capabilities'));
    panel.scope = 'view';
    expect(panel.shownResults.some((r) => r.focusNode.value === crm && r.sourceShape.value === am4q('applications-without-technology'))).toBe(true);
    expect(panel.shownResults.some((r) => r.focusNode.value === service)).toBe(false);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(panel.checks!.stale).toBe(true);

    // A question's answer as a view, following the one viewpoint the question fits.
    const unrealised = ui.sparqlEditor.questionSource!().find((q) => q.iri === am4q('unrealised-capabilities'))!;
    expect(unrealised.viewpoints).toHaveLength(1);
    ui.showBottomTab('sparql');
    ui.sparqlEditor.ask(unrealised);
    await ui.sparqlEditor.updateComplete;
    script.answers.push('Unrealised capabilities');
    editor.querySelector<HTMLButtonElement>('.view-btn')!.click();
    await vi.waitFor(() => expect(views.getViews().some((v) => v.label === 'Unrealised capabilities')).toBe(true));
    const fromQuestion = views.getViews().find((v) => v.label === 'Unrealised capabilities')!;
    expect(fromQuestion.viewpointIri).toBe(unrealised.viewpoints[0]);
    expect(views.getNodes(fromQuestion.iri).map((n) => n.elementIri)).toContain(capability);
    expect(vi.mocked(script.dialogs.prompt).mock.calls.at(-1)?.[2]).toBe(unrealised.label);

    // Another model: the checks were the last one's.
    app.components.eventBus.emit('model-loaded', { modelIri: model });
    expect(panel.checks).toBeUndefined();

    app.session.deleteView(fromQuestion.iri);
    app.session.openView(view);
    for (const iri of [service, process, crm, capability]) els.deleteElement(iri);
  });

  it('undoes and redoes a property edit, and the canvas follows', async () => {
    const els = app.components.elementManager;
    const store = app.components.store;
    const view = app.session.activeViewIri!;
    const PREF_LABEL = NAMESPACES.skos + 'prefLabel';
    const placed = els.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Clerk' }).value;
    app.components.viewManager.addElementToView(view, placed, { x: 100, y: 300, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const edit = (detail: Record<string, unknown>, name = 'property-edit') =>
      ui.propertyPanel.dispatchEvent(new CustomEvent(name, { detail: { elementIri: placed, ...detail } }));

    edit({ predicate: PREF_LABEL, value: 'Cashier', language: 'en', previous: 'Clerk', previousLanguage: 'en' });
    expect([labelOf(store, placed), ui.diagramCanvas.getElement(placed)?.label]).toEqual(['Cashier', 'Cashier']);
    await ui.runCommand({ command: 'undo' });
    expect([labelOf(store, placed), ui.diagramCanvas.getElement(placed)?.label]).toEqual(['Clerk', 'Clerk']);
    await ui.runCommand({ command: 'redo' });
    expect([labelOf(store, placed), ui.diagramCanvas.getElement(placed)?.label]).toEqual(['Cashier', 'Cashier']);

    // Adding and removing a value are steps too.
    const notes = () => store.getQuads(nn(placed), nn(NAMESPACES.skos + 'note')).map((q) => q.object.value);
    edit({ predicate: NAMESPACES.skos + 'note', value: 'Counter staff' }, 'property-add');
    expect(notes()).toEqual(['Counter staff']);
    edit({ predicate: NAMESPACES.skos + 'note', value: 'Counter staff' }, 'property-remove');
    expect(notes()).toEqual([]);
    await ui.runCommand({ command: 'undo' });
    expect(notes()).toEqual(['Counter staff']);
    await ui.runCommand({ command: 'undo' });
    expect(notes()).toEqual([]);
    els.deleteElement(placed);
  });

  it('edits and removes one value of a custom property that has several, the others staying, each a step to undo', async () => {
    const els = app.components.elementManager;
    const store = app.components.store;
    const placed = els.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Renter' }).value;
    app.components.viewManager.addElementToView(app.session.activeViewIri!, placed, { x: 100, y: 360, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    // As an import writes them (the kernel's KD-42, KD-43): a text in two languages; an amount in a currency beside a text.
    const segment = addCustomProperty(store, placed, 'Segment', 'Toerist', undefined, 'nl');
    addCustomPropertyValues(store, segment, [{ value: 'Tourist', language: 'en' }]);
    const rate = addCustomProperty(store, placed, 'Day rate', '12.50', undefined, undefined, 'EUR');
    addCustomPropertyValues(store, rate, [{ value: 'on request' }]);
    const values = () => customPropertiesOf(store, placed).map((p) => [p.name, p.values]);
    const before = values();
    expect(before).toEqual([
      ['Day rate', [{ value: '12.50', currency: 'EUR' }, { value: 'on request' }]],
      ['Segment', [{ value: 'Tourist', language: 'en' }, { value: 'Toerist', language: 'nl' }]],
    ]);
    const send = (name: string, detail: Record<string, unknown>) =>
      ui.propertyPanel.dispatchEvent(new CustomEvent(name, { detail: { elementIri: placed, predicate: NAMESPACES.schema + 'additionalProperty', ...detail } }));

    // The row edited changes its own value, in its language; the pair keeps its IRI and its other value.
    send('property-edit', { value: 'Toeristen', pair: segment, pairValue: { value: 'Toerist', language: 'nl' }, previous: 'Toerist' });
    expect(values()[1]).toEqual(['Segment', [{ value: 'Tourist', language: 'en' }, { value: 'Toeristen', language: 'nl' }]]);
    // The row removed takes its own value, with the part that held the amount and its currency.
    send('property-remove', { value: '12.50', pair: rate, pairValue: { value: '12.50', currency: 'EUR' } });
    expect(values()[0]).toEqual(['Day rate', [{ value: 'on request' }]]);
    expect(store.getQuads(null, nn(NAMESPACES.schema + 'currency'), null)).toHaveLength(0);
    // The last value takes the property with it.
    send('property-remove', { value: 'on request', pair: rate, pairValue: { value: 'on request' } });
    expect(values().map(([name]) => name)).toEqual(['Segment']);

    for (let step = 0; step < 3; step += 1) await ui.runCommand({ command: 'undo' });
    expect(values()).toEqual(before);
    els.deleteElement(placed);
  });

  describe('a value that somebody else has changed since its edit began (Req 3.54)', () => {
    const PREF_LABEL = NAMESPACES.skos + 'prefLabel';
    const DEFINITION = NAMESPACES.skos + 'definition';
    const CUSTOM = NAMESPACES.schema + 'additionalProperty';
    const literal = (value: string, language?: string) => DataFactory.literal(value, language);
    const actor = (label: string) => {
      const iri = app.components.elementManager.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label }).value;
      onTestFinished(() => app.components.elementManager.deleteElement(iri));
      return iri;
    };
    /** The values of a property as somebody else has left them: only these. */
    const leave = (iri: string, predicate: string, ...values: Array<ReturnType<typeof literal>>) => {
      const store = app.components.store;
      store.removeQuads(store.getQuads(nn(iri), nn(predicate)));
      store.addQuads(values.map((value) => DataFactory.quad(DataFactory.namedNode(iri), DataFactory.namedNode(predicate), value) as never));
    };
    const valuesOf = (iri: string, predicate: string) =>
      app.components.store
        .getQuads(nn(iri), nn(predicate))
        .map((q) => [q.object.value, (q.object as { language?: string }).language ?? ''].join('@'))
        .sort();
    const edit = (detail: Record<string, unknown>) => ui.propertyPanel.dispatchEvent(new CustomEvent('property-edit', { detail }));

    it('replaces the value that the property has now, if it takes one: a name in one language, or as the metamodel says', () => {
      const iri = actor('Clerk');
      leave(iri, PREF_LABEL, literal('Cashier', 'en'), literal('Kassier', 'nl'));
      edit({ elementIri: iri, predicate: PREF_LABEL, value: 'Shop clerk', language: 'en', previous: 'Clerk', previousLanguage: 'en' });
      expect(valuesOf(iri, PREF_LABEL)).toEqual(['Kassier@nl', 'Shop clerk@en']);
      // A name that somebody else gave it, where there was none.
      edit({ elementIri: iri, predicate: PREF_LABEL, value: 'Teller', language: 'en' });
      expect(valuesOf(iri, PREF_LABEL)).toEqual(['Kassier@nl', 'Teller@en']);

      // Core allows a concept one owner (`sh:maxCount 1`), whatever its language.
      const owner = NAMESPACES.arch + 'conceptOwner';
      leave(iri, owner, literal('Bo', 'nl'));
      edit({ elementIri: iri, predicate: owner, value: 'Ana Silva', previous: 'Ana' });
      expect(valuesOf(iri, owner)).toEqual(['Ana Silva@']);
    });

    it('keeps the text of both, if the property takes several values, and undoes only its own', async () => {
      const iri = actor('Clerk');
      leave(iri, DEFINITION, literal('Works at the till.', 'en'));
      edit({ elementIri: iri, predicate: DEFINITION, value: 'Serves customers.', language: 'en', previous: 'Serves.', previousLanguage: 'en' });
      expect(valuesOf(iri, DEFINITION)).toEqual(['Serves customers.@en', 'Works at the till.@en']);
      await ui.runCommand({ command: 'undo' });
      expect(valuesOf(iri, DEFINITION)).toEqual(['Works at the till.@en']);
      // Only the value that was edited is replaced, when it is still there.
      edit({ elementIri: iri, predicate: DEFINITION, value: 'Works in the shop.', language: 'en', previous: 'Works at the till.', previousLanguage: 'en' });
      expect(valuesOf(iri, DEFINITION)).toEqual(['Works in the shop.@en']);
    });

    it('adds a custom property again that has been deleted, and keeps both values of one that has been changed', () => {
      const store = app.components.store;
      const iri = actor('Clerk');
      const custom = () => customPropertiesOf(store, iri).map((p) => [p.name, p.values.map((v) => [v.value, v.currency ?? ''].join(' ').trim()).sort()]);
      const rate = addCustomProperty(store, iri, 'Day rate', '12.50', undefined, undefined, 'EUR');
      const sayRate = { elementIri: iri, predicate: CUSTOM, pair: rate, pairValue: { value: '12.50', currency: 'EUR' }, previous: '12.50', customName: 'Day rate' };
      store.removeQuads(store.getQuads(nn(iri), nn(CUSTOM)));
      store.removeQuads(store.getQuads(nn(rate)));
      edit({ ...sayRate, value: '14.00' });
      expect(custom()).toEqual([['Day rate', ['14.00 EUR']]]);
      // Nothing is written to the node of the deleted property, which the element does not refer to any more.
      expect(store.getQuads(nn(rate))).toEqual([]);

      const note = addCustomProperty(store, iri, 'Note', 'Changed by Bo');
      edit({ elementIri: iri, predicate: CUSTOM, value: 'Typed by Ana', pair: note, pairValue: { value: 'First' }, previous: 'First', customName: 'Note' });
      expect(custom()[1]).toEqual(['Note', ['Changed by Bo', 'Typed by Ana']]);
    });

    it('gives a custom property the typed name, also when somebody else has given it another one', () => {
      const store = app.components.store;
      const iri = actor('Clerk');
      const pair = addCustomProperty(store, iri, 'Boss', 'Ana');
      addCustomProperty(store, iri, 'Note', 'First');
      const names = () => customPropertiesOf(store, iri).map((p) => p.name).sort();
      const rename = (detail: Record<string, unknown>) => ui.propertyPanel.dispatchEvent(new CustomEvent('property-rename', { detail: { elementIri: iri, ...detail } }));
      rename({ name: 'Owner', to: 'Lead', pair });
      expect(names()).toEqual(['Lead', 'Note']);
      // Deleted in the meantime: there is nothing to rename.
      rename({ name: 'Owner', to: 'Chief', pair: `${iri}/property/gone` });
      expect(names()).toEqual(['Lead', 'Note']);
    });

    it('is renamed once from the tree, also when somebody else renames it while the dialog is open', async () => {
      const iri = actor('Clerk');
      vi.mocked(script.dialogs.prompt).mockImplementationOnce(async () => {
        leave(iri, PREF_LABEL, literal('Cashier', 'en'));
        return 'Shop clerk';
      });
      ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'rename', iri, kind: 'element' } }));
      await vi.waitFor(() => expect(valuesOf(iri, PREF_LABEL)).toEqual(['Shop clerk@en']));
    });
  });

  it('commits versions, compares them and restores one, undoably', async () => {
    const els = app.components.elementManager;
    const store = app.components.store;
    const history = ui.historyPanel;
    const placed = els.createElement(`${AM4}BusinessActor`, app.session.modelIri!, { label: 'Teller' }).value;
    app.components.viewManager.addElementToView(app.session.activeViewIri!, placed, { x: 100, y: 420, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.workbench.show('history');
    const commit = async (message: string) => {
      const before = history.commits.length;
      history.dispatchEvent(new CustomEvent('history-commit', { detail: { message } }));
      await vi.waitFor(() => expect(history.commits.length).toBe(before + 1));
    };

    await commit('Teller added');
    const PREF_LABEL = NAMESPACES.skos + 'prefLabel';
    ui.propertyPanel.dispatchEvent(new CustomEvent('property-edit', {
      detail: { elementIri: placed, predicate: PREF_LABEL, value: 'Cashier', language: 'en', previous: 'Teller', previousLanguage: 'en' },
    }));
    await vi.waitFor(() => expect(history.working?.some((line) => line.includes('"Cashier"@en'))).toBe(true));
    await commit('Renamed');
    expect(history.commits.map((c) => c.message)).toEqual(['Renamed', 'Teller added']);

    // The second commit's changes are the rename: by element, the name old → new…
    await history.updateComplete;
    history.shadowRoot!.querySelector<HTMLElement>(`[data-commit="${history.commits[0].id}"]`)!.click();
    await history.updateComplete;
    const byElement = history.shadowRoot!.querySelector('model-diff-view')!;
    await byElement.updateComplete;
    const row = byElement.shadowRoot!.querySelector(`li.change[data-subject="${placed}"]`)!;
    expect(row.querySelector('.name')!.textContent!.trim()).toBe('Cashier');
    expect(row.querySelector('.type')!.textContent).toBe('Business Actor');
    expect(row.querySelector('ul.details')!.textContent!.trim()).toBe('Name (en): “Teller” → “Cashier”');
    // …and as triples: one name out, one in.
    history.shadowRoot!.querySelector<HTMLInputElement>('input[name="view"][value="triples"]')!.click();
    await history.updateComplete;
    expect(history.shadowRoot!.querySelector('pre.added')!.textContent).toContain('"Cashier"@en');
    expect(history.shadowRoot!.querySelector('pre.removed')!.textContent).toContain('"Teller"@en');

    // Restoring the first puts the old name back — on the canvas too — and undo takes it back.
    history.dispatchEvent(new CustomEvent('history-restore', { detail: { id: history.commits[1].id } }));
    await vi.waitFor(() => expect(labelOf(store, placed)).toBe('Teller'));
    expect(script.confirms.at(-1)).toBe('Restore this checkpoint');
    expect(ui.diagramCanvas.getElement(placed)?.label).toBe('Teller');
    await ui.runCommand({ command: 'undo' });
    expect(labelOf(store, placed)).toBe('Cashier');
    els.deleteElement(placed);
  });

  it('puts the panels back as they are at first on Reset the panels, asked first: it cannot be undone (WB-8)', async () => {
    const shown = () => ['model', 'palette', 'rdf'].map((id) => ui.workbench.isShown(id));
    ui.workbench.hide('palette');
    ui.workbench.show('rdf');
    ui.workbench.show('validation');
    // Not confirmed: nothing changes.
    (script.dialogs.confirm as ReturnType<typeof vi.fn>).mockImplementationOnce(async (title: string) => {
      script.confirms.push(title);
      return false;
    });
    await ui.runCommand({ command: 'reset-panels' });
    expect(script.confirms.at(-1)).toBe('Reset the panels');
    expect([shown(), ui.workbench.isVisible('validation')]).toEqual([[true, false, true], true]);
    await ui.runCommand({ command: 'reset-panels' });
    expect([shown(), ui.workbench.isVisible('properties')]).toEqual([[true, true, false], true]);
    // The toolbar's switches follow.
    expect([ui.appToolbar.explorerOpen, ui.appToolbar.paletteOpen, ui.appToolbar.rdfOpen]).toEqual([true, true, false]);
  });

  it("shows its icon and name, which open la-gram's menu: About, the shortcuts, the guides, its pages", async () => {
    await ui.appToolbar.updateComplete;
    const bar = ui.appToolbar.shadowRoot!;
    const brand = bar.querySelector<HTMLButtonElement>('button.brand')!;
    expect([brand.querySelector('img')?.getAttribute('src'), brand.textContent?.replace(/\s+/g, ''), brand.getAttribute('aria-haspopup')]).toEqual([
      'favicon.svg',
      'la-gram▾',
      'menu',
    ]);
    // No Help menu of its own: it is all under the name.
    expect(bar.querySelector('[data-menu="help"]')).toBeNull();

    const details = vi.fn<NonNullable<Dialogs['details']>>(async () => undefined);
    script.dialogs.details = details;
    const open = async () => {
      brand.click();
      await ui.appToolbar.updateComplete;
      expect(brand.getAttribute('aria-expanded')).toBe('true');
    };
    try {
      // The menu: About first, the shortcuts, then the guides and la-gram's pages opening apart.
      await open();
      const entries = [...bar.querySelectorAll('.dropdown [role="menuitem"]')];
      expect(entries.map((e) => e.getAttribute('data-command') ?? e.getAttribute('data-link'))).toEqual([
        'about', 'shortcuts', 'reset-panels', 'la-gram-docs', 'docs', 'quick-start', 'modelling-guide', 'archimate4', 'audiences', 'catalogue', 'download', 'readme', 'source', 'issues',
      ]);
      const links = entries.filter((e): e is HTMLAnchorElement => e instanceof HTMLAnchorElement);
      expect(links.every((a) => a.target === '_blank' && a.rel === 'noopener noreferrer')).toBe(true);
      // la-gram's documentation: the published one, not beside the app (here on localhost); every other page, on its site.
      const [docs, ...others] = links;
      expect(docs!.dataset.link).toBe('la-gram-docs');
      expect(docs!.href).toBe('https://app.linked.archi/la-gram/docs/');
      expect(others.every((a) => a.href.startsWith('https://'))).toBe(true);

      // About, in parts, where the dialogs show parts.
      bar.querySelector<HTMLButtonElement>('.dropdown [data-command="about"]')!.click();
      await vi.waitFor(() => expect(details).toHaveBeenCalledTimes(1));
      const [title, blocks, options] = details.mock.calls[0] as unknown as [string, DetailBlock[], DetailsOptions];
      expect(title).toBe('About la-gram');
      expect(blocks[0]).toMatchObject({ kind: 'header', title: 'la-gram', subtitle: 'Semantic Modeller for Enterprise and IT Architecture' });
      expect(blocks.flatMap((b) => (b.kind === 'rows' ? b.rows : []))).toContainEqual(['Metamodels', 'ArchiMate 4.0 Metamodel']);
      expect(options.copy?.text).toMatch(/^la-gram \(development build\) · .* · metamodels: ArchiMate 4\.0 Metamodel/);
      await ui.appToolbar.updateComplete;
      expect(bar.querySelector('.dropdown')).toBeNull();

      // The shortcuts.
      await open();
      bar.querySelector<HTMLButtonElement>('.dropdown [data-command="shortcuts"]')!.click();
      await vi.waitFor(() => expect(details).toHaveBeenCalledTimes(2));
      expect(details.mock.calls[1]![0]).toBe('Keyboard shortcuts');
      await ui.appToolbar.updateComplete;
      expect(bar.querySelector('.dropdown')).toBeNull();

      // Download the desktop app: the latest release's, a link for each platform, on app.linked.archi.
      await open();
      bar.querySelector<HTMLButtonElement>('.dropdown [data-command="download"]')!.click();
      await vi.waitFor(() => expect(details).toHaveBeenCalledTimes(3));
      const [downloadTitle, downloadBlocks] = details.mock.calls[2] as unknown as [string, DetailBlock[]];
      expect(downloadTitle).toBe('Download the desktop app');
      const hrefs = downloadBlocks.flatMap((b) => (b.kind === 'links' ? b.links.map((l) => l.href) : []));
      expect(hrefs.filter((h) => h.startsWith('https://app.linked.archi/la-gram/downloads/la-gram-'))).toHaveLength(5);
    } finally {
      delete script.dialogs.details;
    }

    // Where the dialogs show no parts: the same, as text.
    const info = script.dialogs.info as ReturnType<typeof vi.fn>;
    info.mockClear();
    await ui.runCommand({ command: 'about' });
    const [title, lines] = info.mock.calls[0] as [string, string[]];
    expect(title).toBe('About la-gram');
    expect(lines.slice(0, 3)).toEqual(['la-gram', 'Semantic Modeller for Enterprise and IT Architecture', 'Development build']);
  });

  it('hides and shows the model tree from the toolbar', async () => {
    const toggle = () => ui.appToolbar.shadowRoot!.querySelector<HTMLButtonElement>('[data-command="toggle-explorer"]')!;
    await ui.appToolbar.updateComplete;
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    toggle().click();
    await ui.appToolbar.updateComplete;
    expect([ui.isExplorerOpen(), ui.workbench.isVisible('model'), toggle().getAttribute('aria-pressed')]).toEqual([false, false, 'false']);
    ui.setExplorerOpen(true);
    await ui.appToolbar.updateComplete;
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
  });

  it('marks the diagram with Linked.Archi, over it: hidden with the diagram for a catalog, never in an export (Req 15.16)', async () => {
    const mark = () => ui.canvasHost.querySelector(':scope > linked-archi-mark');
    expect(mark()).not.toBeNull();
    expect(mark()!.shadowRoot!.querySelector('a')!.getAttribute('href')).toBe('https://linked.archi');
    // Not in what the canvas exports, drawn from the diagram's SVG.
    // (Its types' IRIs, on meta.linked.archi, are in it: the mark and its text are not.)
    expect(ui.diagramCanvas.toSvg()).not.toContain('linked-archi-mark');
    expect(ui.diagramCanvas.toSvg()).not.toContain('>linked.archi<');
    const diagram = app.session.activeViewIri!;
    const catalog = app.session.createView('Catalog', { label: 'Mark check', open: false });
    await app.session.openView(catalog);
    await ui.shell.updateComplete;
    expect(ui.canvasHost.hidden).toBe(true);
    await app.session.openView(diagram);
    expect(ui.canvasHost.hidden).toBe(false);
    expect(mark()).not.toBeNull();
    app.components.viewManager.deleteView(catalog);
    app.components.eventBus.emit('views-changed', {});
  });

  it('narrower than 1100 px, closes the side panels — the toolbar following — and shows them again when wide (Req 15.13)', async () => {
    const shown = () => [ui.isExplorerOpen(), ui.isPaletteOpen(), ui.isRdfPanelOpen()];
    const pressed = () => [ui.appToolbar.explorerOpen, ui.appToolbar.paletteOpen, ui.appToolbar.rdfOpen];
    // The shell's width, as its ResizeObserver reports it.
    const narrow = (value: boolean) => (ui.shell as unknown as { _measure(width: number): void })._measure(value ? 900 : 1400);
    await ui.runCommand({ command: 'toggle-rdf' });
    expect(shown()).toEqual([true, true, true]);
    narrow(true);
    expect(shown()).toEqual([false, false, false]);
    expect(pressed()).toEqual([false, false, false]);
    // One opened meanwhile — over the canvas — stays open; widening shows the others again.
    await ui.runCommand({ command: 'toggle-explorer' });
    expect(shown()).toEqual([true, false, false]);
    narrow(false);
    expect(shown()).toEqual([true, true, true]);
    expect(pressed()).toEqual([true, true, true]);
    // Wide again, nothing to show again: a second wide leaves the panels as they are.
    await ui.runCommand({ command: 'toggle-rdf' });
    narrow(false);
    expect(shown()).toEqual([true, true, false]);
  });

  it('changes an element\u2019s and a relationship\u2019s type from the property panel — in the view or not — and offers a right-click menu', async () => {
    const els = app.components.elementManager;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
    const typesOf = (iri: string) =>
      app.components.store.getQuads({ termType: 'NamedNode', value: iri } as never, { termType: 'NamedNode', value: RDF_TYPE } as never).map((q) => q.object.value);
    const placed = els.createElement(`${AM4}BusinessActor`, model, { label: 'Business Actor' }).value;
    app.components.viewManager.addElementToView(view, placed, { x: 100, y: 100, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const unplaced = els.createElement(`${AM4}BusinessActor`, model, { label: 'Clerk' }).value;
    const root = ui.propertyPanel.shadowRoot!;
    const typePicker = async (iri: string) => {
      ui.selectConcept(iri);
      ui.propertyPanel.selectTab('info');
      await ui.propertyPanel.updateComplete;
      const picker = root.querySelector<NamedPicker>('named-picker.type-picker');
      await picker?.updateComplete;
      return picker;
    };
    const openList = async (picker: NamedPicker) => {
      picker.shadowRoot!.querySelector('input')!.dispatchEvent(new Event('focus'));
      await picker.updateComplete;
    };
    const pick = async (picker: NamedPicker, typeIri: string) => {
      await openList(picker);
      picker.shadowRoot!.querySelector<HTMLElement>(`.option[data-iri="${typeIri}"]`)!.click();
      await vi.waitFor(() => expect(typesOf(ui.propertyPanel.selectedIri as string)).toContain(typeIri));
    };

    // In the view: the field shows the type's name and lists the loaded types, grouped as in the palette; the change is undoable.
    const inView = (await typePicker(placed))!;
    expect(inView.choice?.iri).toBe(`${AM4}BusinessActor`);
    expect(inView.shadowRoot!.querySelector('input')!.value).toBe('Business Actor');
    await openList(inView);
    expect([...inView.shadowRoot!.querySelectorAll('.group')].map((g) => g.textContent!.trim())).toContain('Business Domain');
    await pick(inView, `${AM4}ApplicationComponent`);
    expect(typesOf(placed)).toEqual([`${AM4}ApplicationComponent`]);
    expect(ui.diagramCanvas.getElement(placed)?.typeIri).toBe(`${AM4}ApplicationComponent`);
    expect(labelOf(app.components.store, placed)).toBe('Application Component'); // the default name follows
    await ui.runCommand({ command: 'undo' });
    expect(typesOf(placed)).toEqual([`${AM4}BusinessActor`]);

    // Not in the view (selected in the tree): changed in the model directly; its own name stays.
    const offCanvas = (await typePicker(unplaced))!;
    await pick(offCanvas, `${AM4}Role`);
    expect(typesOf(unplaced)).toEqual([`${AM4}Role`]);
    expect(labelOf(app.components.store, unplaced)).toBe('Clerk');
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.heading?.typeLabel).toBe('Role');

    // A relationship's type is a choice too (Req 4.23), of the types its ends permit, best first. Not drawn in the
    // open view (selected in the tree): changed in the model, its IRI kept, one step to undo.
    const relationships = app.components.relationshipManager;
    const classOf = (iri: string) => relationships.getRelationship!(iri)?.classIri;
    const rel = relationships.createQualifiedRelationship!({ typeIri: `${AM4}Assignment`, sourceIri: placed, targetIri: unplaced, modelIri: model }).iri;
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const relPicker = (await typePicker(rel))!;
    expect(relPicker).not.toBeNull();
    expect(relPicker.choice?.iri).toBe(`${AM4}Assignment`);
    await openList(relPicker);
    const offered = [...relPicker.shadowRoot!.querySelectorAll('.option')].map((o) => o.getAttribute('data-iri'));
    expect(offered).toEqual(expect.arrayContaining([`${AM4}Assignment`, `${AM4}Association`]));
    expect(offered).not.toContain(`${AM4}Specialization`); // an actor is not a kind of role
    expect(offered).not.toContain(`${AM4}BusinessActor`); // relationship types only
    await pick(relPicker, `${AM4}Association`);
    expect(classOf(rel)).toBe(`${AM4}Association`);
    expect(relationships.getRelationship!(rel)).toMatchObject({ sourceIri: placed, targetIri: unplaced });
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.heading?.typeLabel).toBe('Association');
    await ui.runCommand({ command: 'undo' });
    expect(classOf(rel)).toBe(`${AM4}Assignment`);

    // Drawn in the open view: changed as the line's own Change type changes it, the line redrawn; one undo.
    const role = els.createElement(`${AM4}Role`, model, { label: 'Cashier' }).value;
    app.components.viewManager.addElementToView(view, role, { x: 400, y: 100, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const drawnRel = relationships.createQualifiedRelationship!({ typeIri: `${AM4}Assignment`, sourceIri: placed, targetIri: role, modelIri: model }).iri;
    expect(ui.diagramCanvas.drawExistingRelationship(drawnRel)).toBe(true);
    const lineType = () => [...ui.diagramCanvas.getRelationships().values()].find((r) => r.relationshipIri === drawnRel)?.typeIri;
    await pick((await typePicker(drawnRel))!, `${AM4}Association`);
    expect(classOf(drawnRel)).toBe(`${AM4}Association`);
    expect(lineType()).toBe(`${AM4}Association`);
    await ui.runCommand({ command: 'undo' });
    expect(classOf(drawnRel)).toBe(`${AM4}Assignment`);
    expect(lineType()).toBe(`${AM4}Assignment`);
    await ui.runCommand({ command: 'undo' }); // the line drawn

    // The right-click menu on the shape: edit, relate, size, order, show, copy, delete.
    const shape = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry').get(placed);
    const entries = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(shape) as Record<string, { group: string; action: () => void }>;
    expect(Object.keys(entries)).toEqual([
      // The Assignment to Cashier, its line undone: drawn later, from here (Req 10.29).
      'rename', 'change-type', 'cut', 'copy', 'duplicate', 'append', 'draw-relationships', 'fit-text', 'fit-text-width', 'fit-text-height',
      'order-front', 'order-forward', 'order-backward', 'order-back',
      'properties', 'reveal-tree', 'history', 'graph', 'ask', 'copy-iri', 'delete', 'delete-model',
    ]);
    entries['graph']!.action();
    expect([ui.workbench.isVisible('graph'), ui.graphPanel.rootIri]).toEqual([true, placed]);
    entries['properties']!.action();
    expect(ui.workbench.isVisible('properties')).toBe(true);

    // On a relationship: its name and type, where to look at it and its ends, its IRI, deleting it.
    const other = els.createElement(`${AM4}BusinessActor`, model, { label: 'Teller' }).value;
    // Below and to the right: a line between the two can bend once.
    app.components.viewManager.addElementToView(view, other, { x: 400, y: 300, width: 120, height: 55 });
    const drawn = app.components.relationshipManager.createQualifiedRelationship!({ typeIri: `${AM4}Association`, sourceIri: placed, targetIri: other, modelIri: model }).iri;
    app.components.viewManager.addRelationshipToView(view, drawn);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const registry = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    const line = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(drawn)) as Record<string, { action: () => void }>;
    expect(Object.keys(line)).toEqual([
      'rename', 'change-type', 'line-straight', 'line-right-angles', 'line-horizontal-first', 'line-vertical-first',
      'properties', 'reveal-tree', 'history', 'show-source', 'show-target', 'copy-iri', 'delete', 'delete-model',
    ]);
    // Line shape (Req 22.9): the line, selected as right-clicking selects it, given one bend; then so already.
    ui.diagramCanvas.selectIris([drawn]);
    line['line-vertical-first']!.action();
    expect(vi.mocked(script.dialogs.toast).mock.calls.at(-1)).toEqual(['Shaped 1 line.', 'info']);
    line['line-vertical-first']!.action();
    expect(vi.mocked(script.dialogs.toast).mock.calls.at(-1)).toEqual(['The line is shaped so already.', 'info']);

    // On the empty canvas: the open view's — what the model tree offers for a view — and the canvas's.
    const canvasRoot = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { getRootElement(): unknown } }).get('canvas').getRootElement();
    const onView = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(canvasRoot) as Record<string, { action: () => void }>;
    expect(Object.keys(onView)).toEqual([
      'rename-view', 'set-viewpoint', 'duplicate-view', 'arrange-view', 'arrange-relationships', 'align-to-grid', 'sizes', 'draw-relationships',
      'select-all', 'zoom-fit', 'properties', 'reveal-tree', 'history', 'copy-iri', 'copy-png', 'copy-svg', 'export-svg', 'export-png', 'delete-view',
    ]);
    onView['properties']!.action();
    expect([ui.propertyPanel.selectedIri, ui.propertyPanel.heading?.kind]).toEqual([view, 'View']);
    onView['select-all']!.action();
    const selected = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(): Array<{ id: string }> } }).get('selection').get();
    expect(selected.map((e) => e.id)).toEqual(expect.arrayContaining([placed, other, drawn]));

    // Export from the same menu: the view saved as SVG, named after it, its pictures in the file (Req 14.2).
    const originalFetch = globalThis.fetch;
    const fetched: string[] = [];
    globalThis.fetch = (async (url: string) => {
      fetched.push(String(url));
      const body = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
      return { ok: true, blob: async () => ({ type: 'image/svg+xml', arrayBuffer: async () => body.buffer }) };
    }) as unknown as typeof fetch;
    try {
      const before = saved.length;
      onView['export-svg']!.action();
      await vi.waitFor(() => expect(saved.length).toBe(before + 1));
      const exported = saved.at(-1)!;
      expect(exported.fileName).toBe(`${fileNameOf(app.components.viewManager.getView!(view)!.label, 'view')}.svg`);
      expect(exported.mediaType).toBe('image/svg+xml');
      const doc = new DOMParser().parseFromString(exported.content as string, 'image/svg+xml');
      const hrefs = Array.from(doc.getElementsByTagName('image')).map((image) => image.getAttribute('href') ?? '');
      expect(hrefs.length).toBeGreaterThan(0);
      expect(hrefs.filter((href) => !href.startsWith('data:image/svg+xml;base64,'))).toEqual([]);
      expect(fetched.length).toBeGreaterThan(0);
      // Each glyph read once, however often it is drawn.
      expect(new Set(fetched).size).toBe(fetched.length);
    } finally {
      globalThis.fetch = originalFetch;
    }
    app.components.relationshipManager.deleteRelationship!(drawn);
    els.deleteElement(other);

    ui.selectConcept(undefined);
    for (const iri of [placed, unplaced]) els.deleteElement(iri);
  });

  it('Draw relationships…: asks which the view does not draw, under their types, and draws those left ticked (Req 10.29)', async () => {
    const els = app.components.elementManager;
    const rels = app.components.relationshipManager;
    const views = app.components.viewManager;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const component = (label: string, x: number) => {
      const iri = els.createElement(`${AM4}ApplicationComponent`, model, { label }).value;
      views.addElementToView(view, iri, { x, y: 600, width: 120, height: 55 });
      return iri;
    };
    const pay = component('Card payment', 100);
    const shop = component('Web shop', 400);
    const office = component('Back office', 700);
    const relate = (type: string, sourceIri: string, targetIri: string) =>
      rels.createQualifiedRelationship!({ typeIri: `${AM4}${type}`, sourceIri, targetIri, modelIri: model }).iri;
    const serving = relate('Serving', pay, shop);
    const flow = relate('Flow', pay, shop);
    const serves = relate('Serving', shop, office);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const linked = () => views.getLinks(view).map((l) => l.relationshipIri).filter((iri) => [serving, flow, serves].includes(iri)).sort();
    const toast = () => vi.mocked(script.dialogs.toast).mock.calls.at(-1);
    const lastForm = () => vi.mocked(script.dialogs.form).mock.calls.at(-1) as [string, FormField[], FormOptions];
    const diagram = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown; getRootElement(): unknown } };

    // Card payment's: each under its type, ticked; the Flow unticked, the Serving alone drawn.
    ui.diagramCanvas.selectIris([pay]);
    const menu = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(diagram.get('elementRegistry').get(pay)) as Record<string, { action: () => void }>;
    script.forms.push({ [flow]: false });
    menu['draw-relationships']!.action();
    await vi.waitFor(() => expect(linked()).toEqual([serving]));
    const [title, fields, options] = lastForm();
    expect(title).toBe('Draw relationships');
    expect(options.message).toBe('"Card payment" has 2 relationships with what this view shows that the view does not draw. Untick those to leave out.');
    expect(options.confirmLabel).toBe('Draw');
    expect(fields.filter((f) => f.type === 'group').map((f) => [f.label, f.layout]).sort()).toEqual([['Flow (1)', 'list'], ['Serving (1)', 'list']]);
    expect(fields.filter((f) => f.type === 'checkbox').map((f) => [f.label, f.value])).toEqual([['Card payment → Web shop', true], ['Card payment → Web shop', true]]);
    // None ticked is refused.
    expect(options.validate!({ [serving]: false, [flow]: false })).toBe('Tick a relationship to draw, or Cancel.');
    expect(toast()).toEqual(['Drew 1 relationship.', 'info']);

    // The empty canvas: every one the view does not draw — the Flow, and Web shop serving Back office.
    const onView = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(diagram.get('canvas').getRootElement()) as Record<string, { action: () => void }>;
    onView['draw-relationships']!.action();
    await vi.waitFor(() => expect(linked()).toEqual([serving, flow, serves].sort()));
    expect(lastForm()[1].filter((f) => f.type === 'checkbox').map((f) => f.name).sort()).toEqual([flow, serves].sort());
    expect(lastForm()[2].message).toMatch(/^What this view shows has \d+ relationships? it does not draw\. Untick those to leave out\.$/);
    expect(toast()![0]).toMatch(/^Drew \d+ relationships?\.$/);
    // Nothing left: said, not asked.
    const asked = vi.mocked(script.dialogs.form).mock.calls.length;
    onView['draw-relationships']!.action();
    await vi.waitFor(() => expect(toast()).toEqual(['This view draws every relationship between what it shows.', 'info']));
    expect(vi.mocked(script.dialogs.form).mock.calls.length).toBe(asked);

    // One step each: undone, the view's lines, then Card payment's.
    await ui.runCommand({ command: 'undo' });
    expect(linked()).toEqual([serving]);
    await ui.runCommand({ command: 'undo' });
    expect(linked()).toEqual([]);
    for (const iri of [pay, shop, office]) els.deleteElement(iri);
  });

  it('Match to, the ▾ beside Match size: what the match buttons match to from then on, said (Req 22.15)', async () => {
    const toolbar = ui.canvasToolbar.shadowRoot!;
    toolbar.querySelector<HTMLButtonElement>('button[data-action="match-menu"]')!.click();
    await ui.canvasToolbar.updateComplete;
    toolbar.querySelector<HTMLButtonElement>('.menu button[data-match="smallest"]')!.click();
    await ui.canvasToolbar.updateComplete;
    expect(ui.canvasToolbar.sizeReference).toBe('smallest');
    expect(vi.mocked(script.dialogs.toast).mock.calls.at(-1)).toEqual(['Match width, Match height and Match size now match to the smallest.', 'info']);
    expect(toolbar.querySelector('button[data-quick="match-size"]')!.getAttribute('title')).toContain('to the smallest');
    // Back to the default, for the tests after.
    toolbar.querySelector<HTMLButtonElement>('button[data-action="match-menu"]')!.click();
    await ui.canvasToolbar.updateComplete;
    toolbar.querySelector<HTMLButtonElement>('.menu button[data-match="largest"]')!.click();
    expect(ui.canvasToolbar.sizeReference).toBe('largest');
  });

  it('shows the open view when nothing is selected on the canvas, as a click on it in the tree does', () => {
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const els = app.components.elementManager;
    const diagram = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const placed = els.createElement(`${AM4}BusinessActor`, model, { label: 'Drawn' }).value;
    app.components.viewManager.addElementToView(view, placed, { x: 100, y: 500, width: 120, height: 55 });
    const elsewhere = els.createElement(`${AM4}BusinessActor`, model, { label: 'Not drawn' }).value;
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const shown = () => [ui.propertyPanel.selectedIri, ui.propertyPanel.heading?.kind];
    const clickCanvas = () =>
      diagram.get('eventBus').fire('element.click', { element: diagram.get('canvas').getRootElement(), originalEvent: new MouseEvent('click') });

    // Selected on the canvas, then a click on the empty canvas: the view.
    diagram.get('selection').select(diagram.get('elementRegistry').get(placed));
    expect(shown()).toEqual([placed, 'Element']);
    clickCanvas();
    expect(shown()).toEqual([view, 'View']);
    expect(diagram.get('selection').get()).toEqual([]);
    // Picked in the tree, nothing selected on the canvas — no selection to clear: the view all the same.
    ui.selectConcept(elsewhere);
    expect(shown()).toEqual([elsewhere, 'Element']);
    clickCanvas();
    expect(shown()).toEqual([view, 'View']);

    // Another view opened — nothing selected in it: that one.
    const second = app.components.viewManager.createView('Diagram', undefined, { label: 'Second', modelIri: model }).value;
    app.session.openView(second);
    expect(shown()).toEqual([second, 'View']);
    ui.selectConcept(elsewhere);
    app.session.openView(view);
    expect(shown()).toEqual([view, 'View']);

    app.components.viewManager.deleteView(second);
    app.components.eventBus.emit('views-changed', {});
    ui.selectConcept(undefined);
    for (const iri of [placed, elsewhere]) els.deleteElement(iri);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
  });

  it('goes back and forward between the views followed in the tab — the open-view command, a view reference, Zoom in — as they were left (Req 11.11, 24.13)', async () => {
    const start = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const second = app.session.createView('Diagram', { label: 'Second', open: false });
    const third = app.session.createView('Diagram', { label: 'Third', open: false });
    // A concept in the second view, to find selected again on coming back.
    const actor = app.components.elementManager.createElement(`${AM4}BusinessActor`, model, { label: 'Back again' }).value;
    app.components.viewManager.addElementToView(second, actor, { x: 100, y: 100, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const at = () => app.session.activeViewIri;
    const labels = () => [ui.appToolbar.backLabel, ui.appToolbar.forwardLabel];

    // The open-view command, then a view reference followed, then Zoom in: links followed, in the tab in use (VT-DD-13
    // Rule 2).
    await ui.runCommand({ command: 'open-view', value: second });
    ui.diagramCanvas.reveal(actor);
    app.components.eventBus.emit('open-referenced-view', { nodeIri: 'urn:reference', viewIri: third });
    await vi.waitFor(() => expect(at()).toBe(third));
    app.components.eventBus.emit('open-view', { viewIri: start });
    expect(at()).toBe(start);
    expect(ui.panes()).toHaveLength(1);
    expect(labels()).toEqual(['Third', '']);

    await ui.runCommand({ command: 'view-back' });
    expect(at()).toBe(third);
    await ui.runCommand({ command: 'view-back' });
    expect(at()).toBe(second);
    // As it was left: its concept selected again.
    expect(ui.diagramCanvas.selectedIris()).toEqual([actor]);
    expect(labels()).toEqual([expect.any(String), 'Third']);
    await ui.runCommand({ command: 'view-forward' });
    expect(at()).toBe(third);
    // Alt+← too.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true }));
    expect(at()).toBe(second);
    // Another view opened from here drops what was forward.
    await ui.runCommand({ command: 'open-view', value: start });
    expect(labels()).toEqual(['Second', '']);

    ui.selectConcept(undefined);
    app.components.elementManager.deleteElement(actor);
    for (const view of [second, third]) app.session.deleteView(view);
  });

  it('makes, opens, re-points and deletes references to other views — from the tree, the canvas and the panel (Req 3.23)', async () => {
    const holder = app.session.activeViewIri!;
    const views = app.components.viewManager;
    const store = app.components.store;
    const payments = app.session.createView('Diagram', { label: 'Payments', open: false });
    const orders = app.session.createView('Catalog', { label: 'Orders', open: false });
    const third = app.session.createView('Diagram', { label: 'Third', open: false });
    const at = () => app.session.activeViewIri;
    const diagram = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const registry = diagram.get('elementRegistry');
    const referencesIn = (viewIri: string) => views.getNodes(viewIri).filter((n) => n.figure?.kind === 'reference');
    const presentedIn = (viewIri: string) => store.getQuads(nn(viewIri), nn(NAMESPACES.arch + 'inView')).map((q) => q.object.value);
    const doubleClick = (iri: string) =>
      diagram.get('eventBus').fire('element.dblclick', { element: registry.get(iri), gfx: registry.getGraphics(registry.get(iri)), originalEvent: new MouseEvent('dblclick') });
    const root = ui.propertyPanel.shadowRoot!;
    const showInfo = async () => {
      ui.propertyPanel.selectTab('info');
      await ui.propertyPanel.updateComplete;
    };

    // The tree's Reference in the open view: made at the centre, selected. Selected, it is its view's placement: the
    // panel shows the view, with the reference's Text — the view's name, greyed — and what it Opens (VR-2, VR-4, VR-8,
    // VC-1).
    ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'reference-in-view', iri: payments, kind: 'view' } }));
    await vi.waitFor(() => expect(referencesIn(holder)).toHaveLength(1));
    const reference = referencesIn(holder)[0]!.nodeIri;
    expect(views.getNode(holder, reference)?.figure).toEqual({ kind: 'reference', view: payments });
    expect(presentedIn(payments)).toEqual([holder]);
    expect(ui.diagramCanvas.selectedIris()).toEqual([reference]);
    expect(ui.propertyPanel.selectedIri).toBe(payments);
    expect(ui.propertyPanel.heading).toMatchObject({ kind: 'View', reference: { nodeIri: reference, viewIri: payments } });
    await showInfo();
    expect(root.querySelector('.opens-view')?.textContent?.trim()).toBe('Payments');
    const textField = () => root.querySelector<HTMLInputElement>('.reference-text input.property-value')!;
    expect([textField().value, textField().classList.contains('inherited')]).toEqual(['Payments', true]);
    // The model tree marks the view's row: in the open view.
    await vi.waitFor(() => expect(ui.modelExplorer.shadowRoot!.querySelector(`[data-iri="${payments}"] .placed`)).not.toBeNull());

    // Change…: the model's other views, the holder not among them; the one picked is what it opens, one undoable step.
    root.querySelector<HTMLButtonElement>('.opens .change-view')!.click();
    await ui.propertyPanel.updateComplete;
    const picker = root.querySelector<NamedPicker>('named-picker.reference-view')!;
    await picker.updateComplete;
    picker.shadowRoot!.querySelector('input')!.dispatchEvent(new Event('focus'));
    await picker.updateComplete;
    const listed = [...picker.shadowRoot!.querySelectorAll<HTMLElement>('.option')].map((option) => option.dataset.iri);
    expect(listed).toEqual(expect.arrayContaining([payments, orders, third]));
    expect(listed).not.toContain(holder);
    picker.shadowRoot!.querySelector<HTMLElement>(`.option[data-iri="${orders}"]`)!.click();
    await vi.waitFor(() => expect(views.getNode(holder, reference)?.figure?.view).toBe(orders));
    expect([presentedIn(orders), presentedIn(payments)]).toEqual([[holder], []]);
    expect(registry.get(reference).businessObject).toMatchObject({ label: 'Orders', typeIri: NAMESPACES.arch + 'Catalog' });
    // The panel shows the view it opens now — and again when undone.
    expect(ui.propertyPanel.selectedIri).toBe(orders);
    await ui.runCommand({ command: 'undo' });
    expect(views.getNode(holder, reference)?.figure?.view).toBe(payments);
    expect([presentedIn(orders), presentedIn(payments)]).toEqual([[], [holder]]);
    expect(ui.propertyPanel.selectedIri).toBe(payments);

    // Its Text emptied in the panel: written empty on the reference, not the view, nothing drawn; × shows the view's
    // name again (VR-4).
    ui.diagramCanvas.selectIris([reference]);
    await showInfo();
    textField().value = '';
    textField().dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(views.getNode(holder, reference)?.figure?.text).toBe(''));
    expect(registry.get(reference).businessObject).toMatchObject({ label: 'Payments', labelText: '' });
    expect(views.getView(payments)?.label).toBe('Payments');
    await ui.propertyPanel.updateComplete;
    expect(textField().classList.contains('inherited')).toBe(false);
    root.querySelector<HTMLButtonElement>('.reference-text button.reset')!.click();
    await vi.waitFor(() => expect(views.getNode(holder, reference)?.figure?.text).toBeUndefined());
    expect(registry.get(reference).businessObject.label).toBe('Payments');
    expect(registry.get(reference).businessObject).not.toHaveProperty('labelText');

    // A relationship with the view, drawn from an element to it: in the view's Analysis, and the element's (VC-3, VC-10).
    const shop = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Shop' }).value;
    views.addElementToView(holder, shop, { x: 600, y: 600, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const modeling = diagram.get('modeling');
    const rules = diagram.get('rules');
    // No type picked in the palette: the pair's first.
    ui.diagramCanvas.setPreferredRelationshipType(undefined);
    const attrs = rules.allowed('connection.create', { source: registry.get(reference), target: registry.get(shop) });
    expect(attrs.typeIri).toBe(NAMESPACES.arch + 'Association');
    modeling.connect(registry.get(reference), registry.get(shop), { ...attrs, typeIri: NAMESPACES.arch + 'Refines', unqualifiedPredicateIri: NAMESPACES.arch + 'refines' });
    const [refines] = app.components.relationshipManager.getRelationshipsOf!(payments);
    expect(refines).toMatchObject({ sourceIri: payments, targetIri: shop, classIri: NAMESPACES.arch + 'Refines' });
    ui.diagramCanvas.selectIris([reference]);
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.analysis?.relationships.map((r) => [r.direction, r.otherIri])).toEqual([['out', shop]]);
    expect(ui.propertyPanel.analysis?.views.map((v) => v.iri)).toEqual([holder]);
    ui.diagramCanvas.selectIris([shop]);
    await ui.propertyPanel.updateComplete;
    expect(ui.propertyPanel.analysis?.relationships.map((r) => [r.direction, r.otherIri])).toEqual([['in', payments]]);

    // Zoom in: the element the view refines opens it, whether or not a reference is drawn; Back comes back (VC-6).
    const pad = ui.diagramCanvas.contextPadProvider.getContextPadEntries(registry.get(shop));
    (pad['zoom-in']!.action as (event: unknown) => void)(new MouseEvent('click'));
    expect(at()).toBe(payments);
    await ui.runCommand({ command: 'view-back' });
    expect(at()).toBe(holder);

    // Double-click opens the view it opens, and so do its menu's Open view and the panel's Open; Back comes back (VR-7).
    doubleClick(reference);
    expect(at()).toBe(payments);
    await ui.runCommand({ command: 'view-back' });
    expect(at()).toBe(holder);
    (ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(reference)) as Record<string, { action: () => void }>)['open-view']!.action();
    expect(at()).toBe(payments);
    await ui.runCommand({ command: 'view-back' });
    ui.selectConcept(reference);
    await showInfo();
    root.querySelector<HTMLButtonElement>('.opens .open-view')!.click();
    expect(at()).toBe(payments);
    await ui.runCommand({ command: 'view-back' });
    expect(at()).toBe(holder);
    // One whose view is not in the model opens nothing, and says so.
    const lost = views.addFigure!(holder, { kind: 'reference', view: 'https://example.org/no-such-view', bounds: { x: 0, y: 700, width: 120, height: 55 } });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    doubleClick(lost);
    expect(at()).toBe(holder);
    expect(vi.mocked(script.dialogs.toast).mock.calls.at(-1)).toEqual(['The view this reference opens is not in the model.', 'warning']);
    // Validation reports it too: a reference opens one of the model's views (core-vis-shapes 0.5.0).
    expect(
      ui.validationPanel.results.some((r) => r.focusNode.value === lost && r.resultPath?.value === NAMESPACES['arch-vis'] + 'referencesView'),
    ).toBe(true);
    views.removeElementFromView(holder, lost);

    // A view's panel lists the views referencing it, each opening that view; none, nothing (VR-11).
    ui.selectConcept(payments);
    await showInfo();
    expect(ui.propertyPanel.heading?.referencedFrom?.map((view) => view.iri)).toEqual([holder]);
    expect(root.querySelectorAll('.referenced-from a')).toHaveLength(1);
    ui.selectConcept(third);
    await ui.propertyPanel.updateComplete;
    expect(root.querySelector('.referenced-from')).toBeNull();

    // Deleting a view others reference says what goes with it — the references to it, and the relationships with it,
    // as an element's go with it; undo brings it all back (VR-10, VC-7).
    const another = views.addFigure!(holder, { kind: 'reference', view: payments, bounds: { x: 200, y: 700, width: 120, height: 55 } });
    views.addFigure!(third, { kind: 'reference', view: payments, bounds: { x: 0, y: 0, width: 120, height: 55 } });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'delete-view', iri: payments, kind: 'view' } }));
    await vi.waitFor(() => expect(views.getView(payments)).toBeUndefined());
    expect(vi.mocked(script.dialogs.confirm).mock.calls.at(-1)?.[1]).toBe(
      'Delete the view "Payments"? The elements and relationships it shows stay in the model. 3 references to it, in 2 other views, and 1 relationship with it are deleted with it.',
    );
    expect(referencesIn(holder)).toEqual([]);
    expect(registry.get(reference)).toBeUndefined();
    expect(app.components.relationshipManager.getRelationshipsOf!(shop)).toEqual([]);
    expect(registry.get(refines!.iri)).toBeUndefined();
    await ui.runCommand({ command: 'undo' });
    expect(views.getView(payments)?.label).toBe('Payments');
    expect(referencesIn(holder).map((n) => n.nodeIri).sort()).toEqual([reference, another].sort());
    expect(referencesIn(third)).toHaveLength(1);
    expect(registry.get(another)).toBeDefined();
    expect(app.components.relationshipManager.getRelationshipsOf!(shop).map((r) => r.iri)).toEqual([refines!.iri]);
    expect(registry.get(refines!.iri)).toBeDefined();
    // A reference's Delete view from model… deletes its view so, after the same question; undone, back.
    const confirmed = vi.mocked(script.dialogs.confirm).mock.calls.length;
    (ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(another)) as Record<string, { label: string; action: () => void }>)['delete-model']!.action();
    await vi.waitFor(() => expect(views.getView(payments)).toBeUndefined());
    expect(vi.mocked(script.dialogs.confirm).mock.calls).toHaveLength(confirmed + 1);
    await ui.runCommand({ command: 'undo' });
    expect(views.getView(payments)?.label).toBe('Payments');
    app.components.elementManager.deleteElement(shop);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    // One reference, in one other view; none, and nothing more is said.
    views.addFigure!(third, { kind: 'reference', view: orders, bounds: { x: 0, y: 100, width: 120, height: 55 } });
    const deleteView = async (iri: string) => {
      ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'delete-view', iri, kind: 'view' } }));
      await vi.waitFor(() => expect(views.getView(iri)).toBeUndefined());
      return vi.mocked(script.dialogs.confirm).mock.calls.at(-1)?.[1];
    };
    expect(await deleteView(orders)).toBe(
      'Delete the view "Orders"? The elements and relationships it shows stay in the model. 1 reference to it, in 1 other view, is deleted with it.',
    );
    expect(await deleteView(third)).toBe('Delete the view "Third"? The elements and relationships it shows stay in the model.');

    ui.selectConcept(undefined);
    app.session.deleteView(payments);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(referencesIn(holder)).toEqual([]);
  });

  it('File › Settings… › You: the name and email recorded with your edits, kept on this machine (Req 9.16)', async () => {
    const before = app.editor;
    try {
      script.forms.push({ 'you.name': '  Ada Lovelace ', 'you.email': 'ada@example.com' });
      await ui.runCommand({ command: 'settings' });
      const fields = vi.mocked(script.dialogs.form).mock.calls.at(-1)![1];
      expect(fields.filter((f) => f.name.startsWith('you.')).map((f) => [f.label, f.value])).toEqual([
        ['Name', ''],
        ['Email', ''],
        ['Git account', 'None yet'],
        ['Record my Git account with my edits', true],
      ]);
      expect(fields.find((f) => f.name === 'you.account')?.readOnly).toBe(true);
      expect(app.editor).toEqual({ name: 'Ada Lovelace', email: 'ada@example.com' });
      // Asked again: as kept. Emptied: nobody, and the collaboration name is used in a room.
      script.forms.push({ 'you.name': '', 'you.email': '' });
      await ui.runCommand({ command: 'settings' });
      const again = vi.mocked(script.dialogs.form).mock.calls.at(-1)![1];
      expect(again.filter((f) => f.name.startsWith('you.')).map((f) => f.value).slice(0, 2)).toEqual(['Ada Lovelace', 'ada@example.com']);
      expect(app.editor).toBeUndefined();
      // Not an address: the dialog refuses it, and nothing is kept.
      script.forms.push({ 'you.email': 'ada' });
      await ui.runCommand({ command: 'settings' });
      expect(app.editor).toBeUndefined();
    } finally {
      app.editor = before;
    }
  });

  it('File › Settings… › You: the Git account the host reported — shown, its name standing in for none, recorded unless unticked (Req 9.16, 18.29)', async () => {
    const before = { editor: app.editor, account: app.gitAccount, record: app.recordGitAccount };
    try {
      app.editor = undefined;
      app.gitAccount = { url: 'https://gitlab.com/ada', username: 'ada', name: 'Ada Lovelace' };
      script.forms.push({});
      await ui.runCommand({ command: 'settings' });
      const fields = vi.mocked(script.dialogs.form).mock.calls.at(-1)![1];
      expect(fields.find((f) => f.name === 'you.account')?.value).toBe('ada · https://gitlab.com/ada');
      expect(fields.find((f) => f.name === 'you.name')?.hint).toContain('Ada Lovelace');
      expect(app.currentEditor()).toEqual({ name: 'Ada Lovelace', account: { url: 'https://gitlab.com/ada', username: 'ada' } });
      // Unticked: the account is not recorded; its name still stands in for none given.
      script.forms.push({ 'you.recordAccount': false });
      await ui.runCommand({ command: 'settings' });
      expect(app.currentEditor()).toEqual({ name: 'Ada Lovelace' });
      script.forms.push({ 'you.recordAccount': true });
      await ui.runCommand({ command: 'settings' });
      expect(app.recordGitAccount).toBe(true);
    } finally {
      app.editor = before.editor;
      app.gitAccount = before.account;
      app.recordGitAccount = before.record;
    }
  });

  it('offers in the Metamodels menu la-gram\u2019s own choice, or the deployment\u2019s, and what Settings adds or takes away (Req 19.8)', async () => {
    {
      const AM3 = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
      const TOGAF = 'https://meta.linked.archi/togaf/metamodel#TOGAF10';
      const ZACHMAN = 'https://meta.linked.archi/zachman/metamodel#ZachmanMetamodel';
      ui.appToolbar.catalogue = [
        { iri: AM3, label: 'ArchiMate 3.2', kind: 'language' },
        { iri: TOGAF, label: 'TOGAF', kind: 'framework' },
        { iri: ZACHMAN, label: 'Zachman Framework', kind: 'framework' },
      ];
      // A catalogue set directly: worked out again when Settings is applied, or another default given.
      ui.setOfferedMetamodels(DEFAULT_OFFERED_METAMODELS);
      // la-gram's own choice: ArchiMate 3.2 and TOGAF, not Zachman.
      expect([...ui.appToolbar.hiddenCatalogue]).toEqual([ZACHMAN]);
      script.forms.push({ [`metamodels.${AM3}`]: true, [`metamodels.${TOGAF}`]: false, [`metamodels.${ZACHMAN}`]: true });
      await ui.runCommand({ command: 'settings' });
      const fields = vi.mocked(script.dialogs.form).mock.calls.at(-1)![1];
      // The section, the catalogue's groups, an entry each — ticked as the default offers it.
      expect(fields.filter((f) => f.name.startsWith('metamodels.')).map((f) => [f.type, f.label, f.value])).toEqual([
        ['group', 'Modelling languages', undefined],
        ['checkbox', 'ArchiMate 3.2', true],
        ['group', 'Frameworks', undefined],
        ['checkbox', 'TOGAF', true],
        ['checkbox', 'Zachman Framework', false],
      ]);
      expect([...ui.appToolbar.hiddenCatalogue]).toEqual([TOGAF]);
      // Kept with the other personal settings (`la-gram:settings`): asked again, as chosen.
      await ui.runCommand({ command: 'settings' });
      const again = vi.mocked(script.dialogs.form).mock.calls.at(-1)![1];
      expect(again.find((f) => f.name === `metamodels.${TOGAF}`)?.value).toBe(false);
      expect(again.find((f) => f.name === `metamodels.${ZACHMAN}`)?.value).toBe(true);

      // The menu: TOGAF gone, Zachman there, a way back to the choice saying how many are hidden.
      ui.appToolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-menu="metamodels"]')!.click();
      await ui.appToolbar.updateComplete;
      const menu = ui.appToolbar.shadowRoot!.querySelector('.dropdown')!;
      const offered = [...menu.querySelectorAll('button[data-command="add-metamodel"]')].map((b) => b.getAttribute('data-value'));
      expect(offered).toEqual([AM3, ZACHMAN]);
      expect(menu.querySelector('button[data-command="settings"]')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Choose which to show… 1 hidden');
      ui.appToolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-menu="metamodels"]')!.click();

      // Back as the default has them.
      script.forms.push({ [`metamodels.${AM3}`]: true, [`metamodels.${TOGAF}`]: true, [`metamodels.${ZACHMAN}`]: false });
      await ui.runCommand({ command: 'settings' });
      expect([...ui.appToolbar.hiddenCatalogue]).toEqual([ZACHMAN]);

      // A deployment that offers every entry: Zachman too — no choice of the user's was kept that hides it.
      ui.setOfferedMetamodels('all');
      expect(ui.appToolbar.hiddenCatalogue.size).toBe(0);
      ui.setOfferedMetamodels(DEFAULT_OFFERED_METAMODELS);
    }
  });

  it('leaves out the advice Settings › Validation switches off, a shape or a document whole, and the Validation tab says so (Req 6.13)', async () => {
    const PSH = 'https://meta.linked.archi/archimate4/principle-shapes#';
    const SPOF = `${PSH}SinglePointOfFailureShape`;
    const lastForm = () => vi.mocked(script.dialogs.form).mock.calls.at(-1)!;
    const settle = async () => {
      await ui.validationPanel.updateComplete;
    };
    try {
      // A group per document of advice, a checkbox per shape with its severity, ticked; no document of rules only.
      await ui.runCommand({ command: 'settings', value: 'validation' });
      const [, fields, options] = lastForm();
      expect(options?.openSection).toBe('validation');
      const groups = fields.filter((f) => f.name.startsWith('validation.') && f.type === 'group');
      expect(groups.find((g) => g.name === `validation.document:${PSH}`)?.label).toBe('Linked.Archi ArchiMate 4.0 Architecture Principle Shapes');
      expect(groups.map((g) => g.name)).not.toContain('validation.document:https://meta.linked.archi/archimate4/shapes#');
      // A list, with a filter: each shape with what it checks, what its findings say, and its page.
      expect(fields.find((f) => f.name === 'validation')).toMatchObject({ type: 'section', filter: 'Filter by name, message or IRI' });
      expect(groups.every((g) => g.layout === 'list')).toBe(true);
      expect(fields.find((f) => f.name === `validation.${SPOF}`)).toMatchObject({
        type: 'checkbox',
        label: 'Single Point of Failure (Info)',
        value: true,
        hint: expect.stringContaining('single point of failure'),
        notes: ['“Service … is provided by only one technology element (…). Consider redundancy for critical infrastructure services.”'],
        link: SPOF,
      });
      const principles = app.shapeDocuments().find((d) => d.iri === PSH)!.shapes.map((s) => `validation.${s.iri}`);
      expect(principles).toHaveLength(21);

      // One shape unticked: left out, kept, and said in the Validation tab.
      script.forms.push({ [`validation.${SPOF}`]: false });
      await ui.runCommand({ command: 'settings', value: 'validation' });
      await settle();
      expect(app.shapesSwitchedOff()).toEqual({ documents: [], shapes: [SPOF] });
      expect(ui.validationPanel.switchedOff).toBe(1);
      await ui.runCommand({ command: 'settings', value: 'validation' });
      expect(lastForm()[1].find((f) => f.name === `validation.${SPOF}`)?.value).toBe(false);

      // The whole document unticked (its None): kept as the document, so what it gains later is left out too.
      script.forms.push(Object.fromEntries(principles.map((name) => [name, false])));
      await ui.runCommand({ command: 'settings', value: 'validation' });
      await settle();
      expect(app.shapesSwitchedOff()).toEqual({ documents: [PSH], shapes: [] });
      expect(ui.validationPanel.switchedOff).toBe(21);

      // "21 shapes switched off" opens Settings at Validation.
      const button = ui.validationPanel.shadowRoot!.querySelector<HTMLButtonElement>('button.switched-off')!;
      expect(button.textContent!.trim()).toBe('21 shapes switched off');
      const calls = vi.mocked(script.dialogs.form).mock.calls.length;
      button.click();
      await vi.waitFor(() => expect(vi.mocked(script.dialogs.form).mock.calls.length).toBe(calls + 1));
      expect(lastForm()[2]?.openSection).toBe('validation');

      // Advice…, in the tab's header, opens it too — whatever is switched off.
      const advice = ui.validationPanel.shadowRoot!.querySelector<HTMLButtonElement>('.panel-header button.switches-btn')!;
      expect(advice.textContent!.trim()).toBe('Advice…');
      const before = vi.mocked(script.dialogs.form).mock.calls.length;
      advice.click();
      await vi.waitFor(() => expect(vi.mocked(script.dialogs.form).mock.calls.length).toBe(before + 1));
      expect(lastForm()[2]?.openSection).toBe('validation');

      // A finding's Switch off…: at its shape's switch.
      const count = vi.mocked(script.dialogs.form).mock.calls.length;
      ui.validationPanel.requestSwitches(SPOF);
      await vi.waitFor(() => expect(vi.mocked(script.dialogs.form).mock.calls.length).toBe(count + 1));
      expect(lastForm()[2]).toMatchObject({ openSection: 'validation', focusField: `validation.${SPOF}` });
      expect(ui.validationPanel.switchable?.has(SPOF)).toBe(true);
    } finally {
      // Everything back on.
      script.forms.push(Object.fromEntries(app.shapeDocuments().flatMap((d) => d.shapes.map((s) => [`validation.${s.iri}`, true]))));
      await ui.runCommand({ command: 'settings', value: 'validation' });
      await settle();
    }
    expect(app.shapesSwitchedOff()).toEqual({ documents: [], shapes: [] });
    expect(ui.validationPanel.switchedOff).toBe(0);
  });

  it('makes elements and views in a folder of the model tree, or from a type’s row — an element in no view, undoably (Req 10.16)', async () => {
    const act = (detail: Record<string, unknown>) => ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail }));
    const folders = () => contents().folders ?? [];
    const folder = (label: string) => folders().find((f) => f.label === label);
    const element = (label: string) => contents().elements.find((e) => e.label === label);
    const views = app.components.viewManager;
    const placedAnywhere = (iri: string) => views.getViews().some((v) => views.getNodes(v.iri).some((n) => n.elementIri === iri));
    script.answers.push('Customers');
    act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(folder('Customers')).toBeDefined());
    script.answers.push('Overviews');
    act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'view' });
    await vi.waitFor(() => expect(folder('Overviews')).toBeDefined());

    // In a folder of elements: its type chosen from the loaded ones, its name — the type's offered — in the folder, in no view.
    const choose = script.dialogs.choose as ReturnType<typeof vi.fn>;
    choose.mockClear();
    script.answers.push(`${AM4}BusinessActor`, 'Retail customer');
    act({ action: 'new-element', iri: folder('Customers')!.iri, kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(element('Retail customer')).toBeDefined());
    const offered = choose.mock.calls[0]![1] as Array<{ value: string; group?: string }>;
    expect(offered.map((o) => o.value)).toContain(`${AM4}BusinessActor`);
    expect(offered.every((o) => o.group)).toBe(true);
    const retail = element('Retail customer')!;
    expect(retail.typeIri).toBe(`${AM4}BusinessActor`);
    expect(folder('Customers')!.members).toContain(retail.iri);
    expect(placedAnywhere(retail.iri)).toBe(false);
    expect(ui.propertyPanel.selectedIri).toBe(retail.iri);
    // One undoable step: made and filed together.
    await ui.runCommand({ command: 'undo' });
    expect(element('Retail customer')).toBeUndefined();
    expect(folder('Customers')!.members).not.toContain(retail.iri);
    await ui.runCommand({ command: 'redo' });
    expect(folder('Customers')!.members).toContain(retail.iri);

    // From a type's row: one more of its type, no type to choose, in no folder.
    choose.mockClear();
    script.answers.push('Wholesale customer');
    act({ action: 'new-element', iri: '', kind: 'folder', typeIri: `${AM4}BusinessActor` });
    await vi.waitFor(() => expect(element('Wholesale customer')).toBeDefined());
    expect(choose).not.toHaveBeenCalled();
    expect(element('Wholesale customer')!.typeIri).toBe(`${AM4}BusinessActor`);
    expect(folders().some((f) => f.members.includes(element('Wholesale customer')!.iri))).toBe(false);

    // In a folder of views: named, its viewpoint asked, filed there and opened.
    script.answers.push('Customer overview', '');
    act({ action: 'new-diagram', iri: folder('Overviews')!.iri, kind: 'folder', folderKind: 'view' });
    await vi.waitFor(() => expect(views.getViews().find((v) => v.label === 'Customer overview')).toBeDefined());
    const overview = views.getViews().find((v) => v.label === 'Customer overview')!;
    expect(folder('Overviews')!.members).toContain(overview.iri);
    expect(app.session.activeViewIri).toBe(overview.iri);
    // From the Views group: in no folder.
    script.answers.push('Loose catalog', '');
    act({ action: 'new-catalog', iri: '', kind: 'folder', folderKind: 'view' });
    await vi.waitFor(() => expect(views.getViews().find((v) => v.label === 'Loose catalog')).toBeDefined());
    expect(folders().some((f) => f.members.includes(views.getViews().find((v) => v.label === 'Loose catalog')!.iri))).toBe(false);

    // Tidy up for the tests after: the elements and the views made here, and the folders.
    for (const label of ['Retail customer', 'Wholesale customer']) app.components.elementManager.deleteElement(element(label)!.iri);
    for (const label of ['Customer overview', 'Loose catalog']) app.session.deleteView(views.getViews().find((v) => v.label === label)!.iri);
    for (const label of ['Customers', 'Overviews', 'Elements', 'Views']) {
      const f = folder(label);
      if (f) act({ action: 'delete-folder', iri: f.iri, kind: 'folder' });
    }
    await vi.waitFor(() => expect(folders().filter((f) => ['Customers', 'Overviews'].includes(f.label))).toEqual([]));
  });

  it('duplicates a view and an element into the folder each is in, the element with what it says of itself, undoably (Req 10.27)', async () => {
    const store = app.components.store;
    const act = (detail: Record<string, unknown>) => ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail }));
    const folders = () => contents().folders ?? [];
    const folder = (label: string) => folders().find((f) => f.label === label);
    const element = (label: string) => contents().elements.find((e) => e.label === label);
    const views = app.components.viewManager;
    const view = (label: string) => views.getViews().find((v) => v.label === label);
    const placedAnywhere = (iri: string) => views.getViews().some((v) => views.getNodes(v.iri).some((n) => n.elementIri === iri));
    const start = app.session.activeViewIri!;
    script.answers.push('Landscapes');
    act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'view' });
    await vi.waitFor(() => expect(folder('Landscapes')).toBeDefined());
    script.answers.push('Systems');
    act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(folder('Systems')).toBeDefined());

    // A view in a folder: its copy in the same folder, opened and shown in the tree.
    script.answers.push('Landscape', '');
    act({ action: 'new-diagram', iri: folder('Landscapes')!.iri, kind: 'folder', folderKind: 'view' });
    await vi.waitFor(() => expect(view('Landscape')).toBeDefined());
    const landscapeTab = ui.panes().find((p) => p.inUse)!;
    expect(landscapeTab.viewIri).toBe(view('Landscape')!.iri);
    const tabs = ui.panes().length;
    act({ action: 'duplicate-view', iri: view('Landscape')!.iri, kind: 'view' });
    await vi.waitFor(() => expect(view('Landscape (copy)')).toBeDefined());
    const copiedView = view('Landscape (copy)')!.iri;
    expect(folder('Landscapes')!.members).toContain(copiedView);
    await vi.waitFor(() => expect(app.session.activeViewIri).toBe(copiedView));
    expect(ui.modelExplorer.selectedIri).toBe(copiedView);
    // In a new tab after the tab in use, which keeps its view (Req 24.12).
    expect(ui.panes()).toHaveLength(tabs + 1);
    const copyTab = ui.panes().find((p) => p.inUse)!;
    expect(copyTab.viewIri).toBe(copiedView);
    expect(ui.views.paneIds().indexOf(copyTab.id)).toBe(ui.views.paneIds().indexOf(landscapeTab.id) + 1);
    expect(ui.views.sameGroup(copyTab.id, landscapeTab.id)).toBe(true);
    expect(ui.panes().find((p) => p.id === landscapeTab.id)!.viewIri).toBe(view('Landscape')!.iri);
    // A view in no folder: its copy in none.
    act({ action: 'duplicate-view', iri: start, kind: 'view' });
    await vi.waitFor(() => expect(views.getViews().filter((v) => v.label === `${views.getView(start)!.label} (copy)`)).toHaveLength(1));
    const looseCopy = views.getViews().find((v) => v.label === `${views.getView(start)!.label} (copy)`)!.iri;
    expect(folders().some((f) => f.members.includes(looseCopy))).toBe(false);

    // An element in a folder, with a definition and a custom property.
    script.answers.push(`${AM4}ApplicationComponent`, 'Billing');
    act({ action: 'new-element', iri: folder('Systems')!.iri, kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(element('Billing')).toBeDefined());
    const billing = element('Billing')!.iri;
    ui.propertyPanel.dispatchEvent(
      new CustomEvent('property-add', { detail: { elementIri: billing, predicate: NAMESPACES.skos + 'definition', value: 'Bills customers.', language: 'en' } }),
    );
    ui.propertyPanel.dispatchEvent(new CustomEvent('property-add', { detail: { elementIri: billing, customName: 'Owner', value: 'Finance' } }));
    await vi.waitFor(() => expect(store.getQuads(nn(billing), nn('https://schema.org/additionalProperty'))).toHaveLength(1));

    act({ action: 'duplicate', iri: billing, kind: 'element' });
    await vi.waitFor(() => expect(element('Billing (copy)')).toBeDefined());
    const copy = element('Billing (copy)')!;
    expect(copy.typeIri).toBe(`${AM4}ApplicationComponent`);
    expect(store.getQuads(nn(copy.iri), nn(NAMESPACES.skos + 'definition')).map((q) => q.object.value)).toEqual(['Bills customers.']);
    const pair = store.getQuads(nn(copy.iri), nn('https://schema.org/additionalProperty'))[0]!.object.value;
    expect(pair.startsWith(`${copy.iri}/`)).toBe(true);
    expect(store.getQuads(nn(pair), nn('https://schema.org/value')).map((q) => q.object.value)).toEqual(['Finance']);
    expect(folder('Systems')!.members).toContain(copy.iri);
    expect(placedAnywhere(copy.iri)).toBe(false);
    expect(ui.propertyPanel.selectedIri).toBe(copy.iri);
    expect(ui.modelExplorer.selectedIri).toBe(copy.iri);
    // One undoable step: made, said and filed together.
    await ui.runCommand({ command: 'undo' });
    expect(element('Billing (copy)')).toBeUndefined();
    expect(store.getQuads(nn(pair), null, null)).toHaveLength(0);
    expect(folder('Systems')!.members).not.toContain(copy.iri);
    await ui.runCommand({ command: 'redo' });
    expect(element('Billing (copy)')).toBeDefined();
    expect(folder('Systems')!.members).toContain(copy.iri);

    // Tidy up for the tests after.
    await ui.runCommand({ command: 'open-view', value: start });
    for (const label of ['Billing', 'Billing (copy)']) app.components.elementManager.deleteElement(element(label)!.iri);
    for (const iri of [view('Landscape')!.iri, copiedView, looseCopy]) app.session.deleteView(iri);
    for (const label of ['Landscapes', 'Systems', 'Elements', 'Views']) {
      const f = folder(label);
      if (f) act({ action: 'delete-folder', iri: f.iri, kind: 'folder' });
    }
    await vi.waitFor(() => expect(folders().filter((f) => ['Landscapes', 'Systems'].includes(f.label))).toEqual([]));
  });

  it('creates, names and opens a new view in a new tab after the tab in use, which keeps its view (Req 24.12)', async () => {
    const before = ui.panes();
    const was = before.find((p) => p.inUse)!;
    script.answers.push('Application landscape');
    await ui.runCommand({ command: 'new-view', value: 'Diagram' });
    const view = app.components.viewManager.getViews().find((v) => v.label === 'Application landscape');
    expect(view).toBeDefined();
    expect(app.session.activeViewIri).toBe(view!.iri);
    expect(ui.panes()).toHaveLength(before.length + 1);
    const made = ui.panes().find((p) => p.inUse)!;
    expect(made.viewIri).toBe(view!.iri);
    expect(ui.views.paneIds().indexOf(made.id)).toBe(ui.views.paneIds().indexOf(was.id) + 1);
    expect(ui.panes().find((p) => p.id === was.id)!.viewIri).toBe(was.viewIri);
    // The tab it was made from closed, for the tests after: one pane, on the new view.
    ui.closeOtherPanes();
    expect(ui.panes().map((p) => p.viewIri)).toEqual([view!.iri]);
  });

  it('File: sections with icons, the formats under Save as, a module under its submenu, the view under Export view', async () => {
    const bar = ui.appToolbar.shadowRoot!;
    const GIT = { id: 'git', label: 'Git', icon: 'git' as const };
    const removeGit = ui.addFileMenu(
      'git',
      () => [
        { id: 'open', section: 'open', label: 'Open from Git…', submenu: GIT },
        { id: 'save', section: 'save', label: 'Save to Git', submenu: GIT },
        { id: 'pull', section: 'save', label: 'Pull from Git', submenu: GIT },
      ],
      async () => {},
    );
    const update = () => ui.appToolbar.updateComplete;
    const name = (b: Element) => b.getAttribute('data-command') ?? `${b.getAttribute('data-submenu')} ▸`;
    const submenu = (id: string) => [...bar.querySelectorAll(`.sub-wrap[data-sub="${id}"] .submenu button`)];
    try {
      bar.querySelector<HTMLButtonElement>('button[data-menu="file"]')!.click();
      await update();
      const top = [...bar.querySelectorAll('.dropdown.file > button.item, .dropdown.file > .sub-wrap > button.item')];
      expect(top.map(name)).toEqual([
        'new-model', 'open-model', 'import-archimate', 'export-archimate', 'save', 'save-as ▸', 'module-git ▸', 'export ▸', 'model-settings',
        ...(ui.appToolbar.settingsMenu ? ['settings'] : []),
      ]);
      // An ArchiMate 4.0 model, the ArchiMate 4 exchange (draft) module off: *Export ArchiMate exchange…* greyed out,
      // saying how to switch it on (AX-12, AX4-2).
      const exchange = bar.querySelector<HTMLButtonElement>('.dropdown.file [data-command="export-archimate"]')!;
      expect([exchange.disabled, exchange.title, exchange.querySelector('.hint')!.textContent]).toEqual([
        true,
        'The ArchiMate 4 exchange format is a draft, read and written as a test feature: switch on “ArchiMate 4 exchange (draft)” in File › Settings… › Modules.',
        '.xml',
      ]);
      // Each with its icon; Open and Save with their keys; Save says what it saves as.
      expect(top.every((b) => b.querySelector('.icon svg'))).toBe(true);
      const save = bar.querySelector('.dropdown.file [data-command="save"]')!;
      expect([save.querySelector('.hint')!.textContent, save.querySelector('kbd')!.textContent]).toEqual(['TriG', 'Ctrl+S']);
      expect(bar.querySelector('.dropdown.file [data-command="open-model"] kbd')!.textContent).toBe('Ctrl+O');
      expect(bar.querySelector('.submenu')).toBeNull();

      // Save as ▸, by a click: each format, then the model without its geometry.
      bar.querySelector<HTMLButtonElement>('[data-submenu="save-as"]')!.click();
      await update();
      expect(submenu('save-as').map((b) => b.getAttribute('data-value') ?? b.getAttribute('data-command'))).toEqual([
        'turtle', 'trig', 'json-ld', 'n-quads', 'n-triples', 'rdf-xml', 'save-no-geometry',
      ]);

      // Git ▸, by the pointer — after a moment, since another is open: its open entries, a line, its save entries.
      bar.querySelector('[data-submenu="module-git"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
      await vi.waitFor(() => expect(submenu('module-git').map((b) => b.getAttribute('data-value'))).toEqual(['git:open', 'git:save', 'git:pull']));
      expect(bar.querySelectorAll('.sub-wrap[data-sub="module-git"] .submenu hr')).toHaveLength(1);
      expect(submenu('save-as')).toEqual([]);

      // Export view ▸, by the keyboard: → opens it at its first entry, Esc closes it back to its entry.
      const exportEntry = bar.querySelector<HTMLButtonElement>('[data-submenu="export"]')!;
      exportEntry.focus();
      exportEntry.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
      await vi.waitFor(() => expect(bar.activeElement?.getAttribute('data-command')).toBe('export-svg'));
      expect(submenu('export').map(name)).toEqual(['export-svg', 'export-png', 'export-csv', 'copy-png', 'copy-svg']);
      bar.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
      await update();
      expect(submenu('export')).toEqual([]);
      expect(bar.activeElement).toBe(exportEntry);

      // An entry runs and closes the menu.
      bar.querySelector<HTMLButtonElement>('[data-submenu="save-as"]')!.click();
      await update();
      const count = saved.length;
      bar.querySelector<HTMLButtonElement>('.submenu [data-command="save-as"][data-value="turtle"]')!.click();
      await vi.waitFor(() => expect(saved).toHaveLength(count + 1));
      expect(saved.at(-1)!.fileName).toMatch(/\.ttl$/);
      await update();
      expect(bar.querySelector('.dropdown')).toBeNull();
    } finally {
      removeGit();
    }
  });

  it('Ctrl+S saves as TriG and Ctrl+O opens, in place of the browser, not under a dialog', async () => {
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
      globalThis.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const count = saved.length;
    expect(press('s')).toBe(true);
    await vi.waitFor(() => expect(saved).toHaveLength(count + 1));
    expect([saved.at(-1)!.mediaType, saved.at(-1)!.fileName.endsWith('.trig')]).toEqual(['application/trig', true]);

    // Ctrl+O asks for a file; none is picked here.
    const pick = vi.spyOn(files, 'shift').mockReturnValue(undefined);
    try {
      expect(press('o')).toBe(true);
      await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(1));

      // Under a dialog, the keys are the dialog's.
      const dialog = document.createElement('div');
      dialog.className = 'la-dialog';
      document.body.append(dialog);
      expect([press('s'), press('o')]).toEqual([false, false]);
      dialog.remove();
      expect(saved).toHaveLength(count + 1);
      expect(pick).toHaveBeenCalledTimes(1);
    } finally {
      pick.mockRestore();
    }
  });

  it('Ctrl+F: the canvas’s search, the RDF panel’s in it, the tree’s filter in the tree; what is in other views opens the tree (Req 23)', async () => {
    const els = app.components.elementManager;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const placed = els.createElement(`${AM4}BusinessActor`, model, { label: 'Zephyr desk' }).value;
    app.components.viewManager.addElementToView(view, placed, { x: 900, y: 900, width: 120, height: 55 });
    const unplaced = els.createElement(`${AM4}BusinessActor`, model, { label: 'Zephyr office' }).value;
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const press = (target: EventTarget) => {
      const event = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, composed: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const bar = ui.canvasHost.querySelector('find-bar')!;
    expect(bar.hidden).toBe(true);
    try {
      // Anywhere else, with a diagram open: the canvas's, over the diagram.
      expect(press(document.body)).toBe(true);
      expect(bar.hidden).toBe(false);
      await bar.updateComplete;
      const input = bar.shadowRoot!.querySelector('input')!;
      input.value = 'zephyr';
      input.dispatchEvent(new Event('input'));
      expect([bar.count, bar.current]).toEqual([1, 0]);
      expect(ui.diagramCanvas.selectedIris()).toEqual([placed]);
      expect(bar.elsewhere).toBe('1 more in other views');

      // What is in other views: the model tree, shown, filtered by the same text.
      ui.setExplorerOpen(false);
      await bar.updateComplete;
      bar.shadowRoot!.querySelector<HTMLElement>('[data-action="elsewhere"]')!.click();
      await vi.waitFor(() => expect(ui.modelExplorer.filterQuery).toBe('zephyr'));
      expect(ui.workbench.isShown('model')).toBe(true);

      // In the tree, its filter; in the RDF panel, its search.
      expect(press(ui.modelExplorer)).toBe(true);
      expect(press(ui.rdfPanel)).toBe(true);
      await vi.waitFor(() => expect(ui.rdfPanel.searchOpen).toBe(true));
      ui.rdfPanel.closeSearch();
      // From the page, after a click in the RDF panel's text, which takes no focus: where the click was.
      ui.rdfPanel.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
      expect(press(document.body)).toBe(true);
      await vi.waitFor(() => expect(ui.rdfPanel.searchOpen).toBe(true));
      ui.rdfPanel.closeSearch();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));

      // In the SPARQL editor, and under a dialog, the browser's own.
      expect(press(ui.sparqlEditor)).toBe(false);
      const dialog = document.createElement('div');
      dialog.className = 'la-dialog';
      document.body.append(dialog);
      expect(press(document.body)).toBe(false);
      dialog.remove();

      // Esc closes it: the outlines away, the selection kept.
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(bar.hidden).toBe(true);
      expect(ui.diagramCanvas.selectedIris()).toEqual([placed]);
    } finally {
      await ui.modelExplorer.focusFilter('');
      ui.selectConcept(undefined);
      app.components.viewManager.removeElementFromView(view, placed);
      for (const iri of [placed, unplaced]) els.deleteElement(iri);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }
  });

  it('Drawing order: the keys and the menu bring the selected to the front or send it back, said only when nothing changes (DO-2, DO-3)', async () => {
    const els = app.components.elementManager;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const views = app.components.viewManager;
    const lower = els.createElement(`${AM4}BusinessActor`, model, { label: 'Lower desk' }).value;
    const upper = els.createElement(`${AM4}BusinessActor`, model, { label: 'Upper desk' }).value;
    views.addElementToView(view, lower, { x: 1200, y: 1200, width: 120, height: 55 });
    views.addElementToView(view, upper, { x: 1240, y: 1220, width: 120, height: 55 });
    views.setNodeZOrder!(view, views.getNode(view, upper)!.nodeIri, 2);
    views.setNodeZOrder!(view, views.getNode(view, lower)!.nodeIri, 1);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const zOf = (iri: string) => views.getNode(view, iri)?.zOrder;
    const press = (code: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', { key: code === 'BracketRight' ? ']' : '[', code, ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
      document.dispatchEvent(event);
      return event.defaultPrevented;
    };
    try {
      // The canvas's keys, as after a click on it: no field holds the focus.
      for (let active = document.activeElement; active && active !== document.body; active = (active as Element & { shadowRoot?: ShadowRoot }).shadowRoot?.activeElement ?? null) {
        (active as HTMLElement).blur?.();
      }
      (document.activeElement as HTMLElement | null)?.blur?.();
      ui.diagramCanvas.selectIris([lower]);
      // Ctrl+Shift+]: to the front, above Upper desk.
      expect(press('BracketRight', true)).toBe(true);
      expect(zOf(lower)! > zOf(upper)!).toBe(true);
      // The menu's Bring to front again: already there, and said.
      const registry = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
      const menu = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(lower)) as Record<string, { action: () => void }>;
      menu['order-front']!.action();
      expect(vi.mocked(script.dialogs.toast).mock.calls.at(-1)).toEqual(['Already in front.', 'info']);
      // Ctrl+[: one step back, below Upper desk again.
      expect(press('BracketLeft')).toBe(true);
      expect(zOf(lower)! < zOf(upper)!).toBe(true);
    } finally {
      ui.selectConcept(undefined);
      for (const iri of [lower, upper]) {
        views.removeElementFromView(view, iri);
        els.deleteElement(iri);
      }
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }
  });

  it('saves only the model, as TriG, and marks it clean', async () => {
    ui.diagramCanvas.placeExisting; // canvas is ready
    const store = app.components.store;
    const el = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, {
      label: 'Web Shop',
    }).value;
    app.components.viewManager.addElementToView(app.session.activeViewIri!, el, { x: 50, y: 50, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(app.isDirty()).toBe(true);
    // The tab says which model, marked while it has unsaved changes.
    expect(document.title).toBe(`• ${app.session.modelLabel()} — la-gram`);

    await ui.runCommand({ command: 'save' });
    expect(document.title).toBe(`${app.session.modelLabel()} — la-gram`);

    const file = saved.at(-1)!;
    expect(file.mediaType).toBe('application/trig');
    expect(file.fileName).toMatch(/\.trig$/);
    expect(file.content as string).toContain('Web Shop');
    expect(file.content as string).not.toContain('owl:Ontology');
    expect(app.isDirty()).toBe(false);
    expect(store.getQuads(nn(el)).length).toBeGreaterThan(0);

    // Opening a view clears the canvas's undo history; that is not a change.
    const first = app.session.activeViewIri!;
    const other = app.components.viewManager.getViews().find((v) => v.iri !== first)!;
    app.session.openView(other.iri);
    app.session.openView(first);
    expect(app.isDirty()).toBe(false);

    // Renamed: the tab follows (and the rename is a change).
    const name = app.session.modelLabel();
    script.answers.push('Payments platform');
    await ui.runCommand({ command: 'rename-model' });
    expect(document.title).toBe(modelTitle('Payments platform', app.isDirty()));
    expect(document.title).toContain('Payments platform — la-gram');
    script.answers.push(name);
    await ui.runCommand({ command: 'rename-model' });
    await ui.runCommand({ command: 'save' });
    expect(document.title).toBe(`${name} — la-gram`);
  });

  it('writes TriG where no format is named: Save as, and the App alike (Req 5.9, 9.8)', async () => {
    const before = saved.length;
    await ui.runCommand({ command: 'save-as' });
    expect(saved).toHaveLength(before + 1);
    // Taken back out: the next test opens the file File › Save wrote.
    const file = saved.pop()!;
    expect(file.mediaType).toBe('application/trig');
    expect(file.fileName).toMatch(/\.trig$/);
    expect(app.saveModel()).toMatchObject({ mediaType: 'application/trig', fileName: expect.stringMatching(/\.trig$/) });
  });

  it('opens a saved model again: same elements, views and geometry', async () => {
    const trig = saved.at(-1)!.content as string;
    const before = modelQuads(app.components.store).length;
    const modelBefore = app.session.modelIri;
    script.forms.push(null);
    await ui.runCommand({ command: 'new-model' });
    // Cancelled: nothing happened.
    expect(app.session.modelIri).toBe(modelBefore);
    script.forms.push({ label: 'Scratch' });
    await ui.runCommand({ command: 'new-model' });
    expect(app.session.modelLabel()).toBe('Scratch');
    // The suggested namespace: a fresh one under example.org.
    expect(app.session.namespace()?.namespace).toMatch(/^https:\/\/example\.org\/archimate\/[0-9a-f-]{36}\/$/);

    files.push({ name: 'shop.trig', text: trig });
    // Under the loader (Req 11.13): on the page while it opens, gone after.
    const loaders: string[] = [];
    const watch = new MutationObserver(() => {
      const text = document.querySelector('.la-busy .la-busy-text')?.textContent;
      if (text && !loaders.includes(text)) loaders.push(text);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await ui.runCommand({ command: 'open-model' });
    watch.disconnect();
    expect(loaders).toEqual(['Opening shop.trig…']);
    expect(document.querySelector('.la-busy')).toBeNull();

    expect(modelQuads(app.components.store).length).toBe(before);
    expect(contents().elements.map((e) => e.label)).toContain('Web Shop');
    expect(app.components.viewManager.getViews().map((v) => v.label).sort()).toEqual(['Application landscape', 'Default View']);
  });

  it('opens a large diagram under the loader, a small one at once (Req 11.13)', async () => {
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const views = app.components.viewManager;
    const els = app.components.elementManager;
    const large = app.session.createView('Diagram', { label: 'Large landscape', open: false });
    const small = app.session.createView('Diagram', { label: 'Small landscape', open: false });
    // Req 11.13 counts placements. Reuse one concept to keep the Validation panel's fixture small.
    const element = els.createElement(`${AM4}ApplicationComponent`, model, { label: 'Component' }).value;
    for (let i = 0; i < 500; i++) {
      views.addElementToView(
        large, element, { x: (i % 25) * 140, y: Math.floor(i / 25) * 80, width: 120, height: 55 }, { another: true },
      );
    }
    views.addElementToView(small, element, { x: 0, y: 0, width: 120, height: 55 });
    app.session.openView(view);
    const loaders: string[] = [];
    const watch = new MutationObserver(() => {
      const text = document.querySelector('.la-busy .la-busy-text')?.textContent;
      if (text && !loaders.includes(text)) loaders.push(text);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    try {
      await ui.runCommand({ command: 'open-view', value: large });
      expect(app.session.activeViewIri).toBe(large);
      expect(loaders).toEqual(['Opening Large landscape (500 shapes)…']);
      expect(ui.canvasHost.querySelectorAll('.djs-shape')).toHaveLength(500);
      expect(document.querySelector('.la-busy')).toBeNull();
      // Small: at once, as before — opened before the call returns.
      const opening = ui.runCommand({ command: 'open-view', value: small });
      expect(app.session.activeViewIri).toBe(small);
      await opening;
      expect(loaders).toHaveLength(1);
    } finally {
      watch.disconnect();
      app.session.openView(view);
      for (const v of [large, small]) app.session.deleteView(v);
      els.deleteElement(element);
      app.components.eventBus.emit('model-changed', { origin: 'test' });
    }
  });

  it('deletes an element from the model through the tree, after confirming', async () => {
    const el = contents().elements.find((e) => e.label === 'Web Shop')!;
    const drawnFromStore = vi.spyOn(ui.diagramCanvas, 'syncFromStore');
    onTestFinished(() => drawnFromStore.mockRestore());
    const told = vi.fn();
    app.components.eventBus.on('model-changed', told);
    onTestFinished(() => app.components.eventBus.off('model-changed', told));
    ui.modelExplorer.dispatchEvent(
      new CustomEvent('explorer-action', { detail: { action: 'delete-from-model', iri: el.iri, kind: 'element' } }),
    );
    await vi.waitFor(() => expect(app.components.store.getQuads(nn(el.iri))).toHaveLength(0));
    expect(script.confirms).toContain('Delete element from model');
    // The canvas draws its own step. A change from elsewhere would make it draw everything at each later undo.
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(2));
    expect(drawnFromStore).not.toHaveBeenCalled();
  });

  it('makes folders in a group and files concepts — several at once, from the tree, by a drop, from the canvas — undoably, saved with the model', async () => {
    const modelIri = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const act = (detail: Record<string, unknown>) => ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail }));
    const drop = (detail: Record<string, unknown>) => ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-move', { detail }));
    const folders = () => contents().folders ?? [];
    const folder = (label: string) => folders().find((f) => f.label === label);
    const members = (label: string) => (folder(label)?.members ?? []).slice().sort();
    const els = app.components.elementManager;
    const clerk = els.createElement(`${AM4}BusinessActor`, modelIri, { label: 'Clerk' }).value;
    const teller = els.createElement(`${AM4}BusinessActor`, modelIri, { label: 'Teller' }).value;

    // A model without folders: one made in the Elements group — in an Elements folder made with it — and one inside it.
    expect(folders()).toEqual([]);
    script.answers.push('Business');
    act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(folder('Business')).toBeDefined());
    expect(folder('Business')?.parentIri).toBe(folder('Elements')?.iri);
    expect(folder('Elements')).toMatchObject({ members: [] });
    expect(folder('Elements')?.parentIri).toBeUndefined();
    script.answers.push('Actors');
    act({ action: 'new-folder', iri: folder('Business')!.iri, kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(folder('Actors')?.parentIri).toBe(folder('Business')!.iri));
    expect(folder('Actors')?.parentIri).toBeDefined();
    // In the tree, the Elements folder is the group, not a row of its own.
    const shown = () =>
      [...ui.modelExplorer.shadowRoot!.querySelectorAll<HTMLElement>('.row.folder[data-iri]')].map((r) => r.querySelector('.label')?.textContent);
    await vi.waitFor(() => expect(shown()).toEqual(['Business', 'Actors']));

    // Two at once, from the tree's menu; undone and done again.
    script.answers.push(folder('Actors')!.iri);
    act({ action: 'move-to-folder', iri: clerk, kind: 'element', folderKind: 'element', iris: [clerk, teller] });
    await vi.waitFor(() => expect(members('Actors')).toEqual([clerk, teller].sort()));
    // What was offered: no folder, and the group's folders by their path, each with the folders it is in.
    const asked = () => vi.mocked(script.dialogs.choose).mock.lastCall!;
    expect(asked()[0]).toBe('Move 2 elements to folder');
    expect(asked()[1].map((o) => [o.label, o.detail ?? '', o.group ?? ''])).toEqual([
      ['— No folder —', 'Directly under Elements', ''],
      ['Business', '', ''],
      ['Actors', 'in Business', ''],
    ]);
    await ui.runCommand({ command: 'undo' });
    expect(members('Actors')).toEqual([]);
    await ui.runCommand({ command: 'redo' });
    expect(members('Actors')).toEqual([clerk, teller].sort());

    // Dropped on a folder in the tree.
    drop({ iris: [teller], kind: 'element', folderIri: folder('Business')!.iri });
    expect(members('Business')).toEqual([teller]);
    expect(members('Actors')).toEqual([clerk]);

    // On the canvas: right-clicked among several selected, they go together — here out of their folders.
    app.components.viewManager.addElementToView(view, clerk, { x: 600, y: 300, width: 120, height: 55 });
    app.components.viewManager.addElementToView(view, teller, { x: 800, y: 300, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const registry = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    await vi.waitFor(() => expect(registry.get(teller)).toBeDefined());
    const menu = () => ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(clerk)) as Record<string, { label: string; action: () => void }>;
    ui.diagramCanvas.selectIris([clerk, teller]);
    expect(Object.entries(menu()).map(([id, e]) => [id, e.label])).toEqual([
      ['cut', 'Cut'],
      ['copy', 'Copy'],
      ['duplicate', 'Duplicate'],
      ['move-to-folder', 'Move 2 elements to folder…'],
      // A highlight, for both (AL-5).
      ['highlight', 'Highlight'],
      // Fit to text, for both (Req 22.13).
      ['fit-text', 'Fit to text'],
      ['fit-text-width', 'Fit width to text'],
      ['fit-text-height', 'Fit height to text'],
      // Drawing order, for both (DO-3).
      ['order-front', 'Bring to front'],
      ['order-forward', 'Bring forward'],
      ['order-backward', 'Send backward'],
      ['order-back', 'Send to back'],
    ]);
    script.answers.push('');
    menu()['move-to-folder']!.action();
    await vi.waitFor(() => expect(members('Business')).toEqual([]));
    // The folders last moved into first.
    expect(asked()[1].map((o) => [o.label, o.group ?? ''])).toEqual([
      ['— No folder —', ''],
      ['Business', 'Recent'],
      ['Actors', 'Recent'],
      ['Business', 'All folders'],
      ['Actors', 'All folders'],
    ]);
    expect(members('Actors')).toEqual([]);
    // One selected: among its other actions.
    ui.diagramCanvas.selectIris([clerk]);
    expect(Object.keys(menu())).toContain('move-to-folder');

    // Renamed; deleted, what it holds kept — Actors, now People, goes up to the Elements group with what is in it.
    drop({ iris: [clerk], kind: 'element', folderIri: folder('Actors')!.iri });
    script.answers.push('People');
    act({ action: 'rename-folder', iri: folder('Actors')!.iri, kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(folder('People')).toBeDefined());
    act({ action: 'delete-folder', iri: folder('Business')!.iri, kind: 'folder', folderKind: 'element' });
    await vi.waitFor(() => expect(folder('Business')).toBeUndefined());
    expect(script.confirms).toContain('Delete folder');
    expect(folder('People')).toMatchObject({ parentIri: folder('Elements')!.iri, members: [clerk] });

    // Saved and opened again: still in its folder.
    const saved = app.saveModel('trig');
    const again = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    await again.openModel(saved.text, saved.fileName);
    const reopened = readModelContents(again.components.store, again.components.viewManager.getViews()).folders ?? [];
    expect(reopened.map((f) => [f.label, f.members]).sort()).toEqual([
      ['Elements', []],
      ['People', [clerk]],
    ]);

    // Left as found for the tests after.
    for (const f of ['People', 'Elements']) {
      act({ action: 'delete-folder', iri: folder(f)!.iri, kind: 'folder', folderKind: 'element' });
      await vi.waitFor(() => expect(folder(f)).toBeUndefined());
    }
    for (const iri of [clerk, teller]) {
      act({ action: 'delete-from-model', iri, kind: 'element' });
      await vi.waitFor(() => expect(app.components.store.getQuads(nn(iri))).toHaveLength(0));
    }
  }, 60_000);

  it('marks every concept selected together on the canvas in the tree, unfolding the folders around each (Req 10.6)', async () => {
    const modelIri = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const tree = ui.modelExplorer;
    const act = (detail: Record<string, unknown>) => tree.dispatchEvent(new CustomEvent('explorer-action', { detail }));
    const drop = (detail: Record<string, unknown>) => tree.dispatchEvent(new CustomEvent('explorer-move', { detail }));
    const folder = (label: string) => (contents().folders ?? []).find((f) => f.label === label);
    const rowOf = (iri: string) => tree.shadowRoot!.querySelector<HTMLElement>(`.row[data-iri="${iri}"]`);
    const [anna, ben] = ['Anna', 'Ben'].map((label, i) => {
      const iri = app.components.elementManager.createElement(`${AM4}BusinessActor`, modelIri, { label }).value;
      app.components.viewManager.addElementToView(view, iri, { x: 600 + i * 200, y: 500, width: 120, height: 55 });
      return iri;
    });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    for (const name of ['Team A', 'Team B']) {
      script.answers.push(name);
      act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'element' });
      await vi.waitFor(() => expect(folder(name)).toBeDefined());
    }
    try {
      drop({ iris: [anna], kind: 'element', folderIri: folder('Team A')!.iri });
      drop({ iris: [ben], kind: 'element', folderIri: folder('Team B')!.iri });
      await tree.updateComplete;
      expect([rowOf(anna), rowOf(ben)]).toEqual([null, null]);
      await vi.waitFor(() => expect(ui.diagramCanvas.getElement(ben)).toBeDefined());

      ui.diagramCanvas.selectIris([anna, ben]);
      await tree.updateComplete;
      expect(rowOf(anna)?.classList.contains('selected')).toBe(true);
      expect(rowOf(ben)?.classList.contains('selected')).toBe(true);
      expect(tree.selectedIri).toBe(anna);
      expect(tree.selectedConcepts().sort()).toEqual([anna, ben].sort());
    } finally {
      ui.diagramCanvas.selectIris([]);
      for (const name of ['Team A', 'Team B', 'Elements']) {
        const f = folder(name);
        if (!f) continue;
        act({ action: 'delete-folder', iri: f.iri, kind: 'folder', folderKind: 'element' });
        await vi.waitFor(() => expect(folder(name)).toBeUndefined());
      }
      for (const iri of [anna, ben]) {
        act({ action: 'delete-from-model', iri, kind: 'element' });
        await vi.waitFor(() => expect(app.components.store.getQuads(nn(iri))).toHaveLength(0));
      }
    }
  }, 60_000);

  it('the tree follows the canvas selection while switched on; a drop and a move leave its folds as they are (Req 10.22–10.24)', async () => {
    const modelIri = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const tree = ui.modelExplorer;
    const act = (detail: Record<string, unknown>) => tree.dispatchEvent(new CustomEvent('explorer-action', { detail }));
    const drop = (detail: Record<string, unknown>) => tree.dispatchEvent(new CustomEvent('explorer-move', { detail }));
    const folder = (label: string) => (contents().folders ?? []).find((f) => f.label === label);
    const rowOf = (iri: string) => tree.shadowRoot!.querySelector<HTMLElement>(`.row[data-iri="${iri}"]`);
    const clerk = app.components.elementManager.createElement(`${AM4}BusinessActor`, modelIri, { label: 'Clerk' }).value;
    app.components.viewManager.addElementToView(view, clerk, { x: 600, y: 300, width: 120, height: 55 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    for (const name of ['Staff', 'Partners']) {
      script.answers.push(name);
      act({ action: 'new-folder', iri: '', kind: 'folder', folderKind: 'element' });
      await vi.waitFor(() => expect(folder(name)).toBeDefined());
    }
    const staff = folder('Staff')!.iri;
    const partners = folder('Partners')!.iri;
    try {
      // Its row: the type's colour and glyph, as the loaded notation draws Business Actor (Req 10.24).
      const icon = tree.typeIconProvider!(`${AM4}BusinessActor`);
      expect(icon?.color).toMatch(/^#/);
      expect(icon?.glyph).toMatch(/archimate4\/icons\/glyphs\/[a-z-]+\.svg$/);
      const relationship = contents().relationships.find((r) => !r.derivation);
      if (relationship) expect(tree.typeIconProvider!(relationship.typeIri)?.picture).toBeTruthy();

      // Dropped on a folded folder: it stays folded (Req 10.23).
      drop({ iris: [clerk], kind: 'element', folderIri: staff });
      await tree.updateComplete;
      expect(folder('Staff')!.members).toEqual([clerk]);
      expect(rowOf(clerk)).toBeNull();

      // Selected on the canvas: the tree unfolds to it, following the selection by default (Req 10.6, 10.22).
      expect(tree.followsSelection).toBe(true);
      ui.diagramCanvas.selectIris([clerk]);
      await tree.updateComplete;
      expect(rowOf(clerk)).not.toBeNull();
      expect(rowOf(clerk)!.querySelector('.type-tile img')).not.toBeNull();

      // Off: folded again, a selection on the canvas leaves it so.
      rowOf(staff)!.click();
      await tree.updateComplete;
      expect(rowOf(clerk)).toBeNull();
      tree.followsSelection = false;
      ui.diagramCanvas.selectIris([]);
      ui.diagramCanvas.selectIris([clerk]);
      await tree.updateComplete;
      expect(rowOf(clerk)).toBeNull();
      expect(tree.selectedIri).toBe(clerk);

      // On again: shown at once.
      tree.followsSelection = true;
      await tree.updateComplete;
      expect(rowOf(clerk)!.classList.contains('selected')).toBe(true);

      // Moved from the menu, following the selection or not, it is not revealed: the folder it went into flashes.
      script.answers.push(partners);
      act({ action: 'move-to-folder', iri: clerk, kind: 'element', folderKind: 'element' });
      await vi.waitFor(() => expect(folder('Partners')!.members).toEqual([clerk]));
      await tree.updateComplete;
      expect(rowOf(clerk)).toBeNull();
      expect(rowOf(partners)!.classList.contains('flash')).toBe(true);
    } finally {
      tree.followsSelection = true;
      ui.diagramCanvas.selectIris([]);
      for (const name of ['Staff', 'Partners', 'Elements']) {
        const f = folder(name);
        if (!f) continue;
        act({ action: 'delete-folder', iri: f.iri, kind: 'folder', folderKind: 'element' });
        await vi.waitFor(() => expect(folder(name)).toBeUndefined());
      }
      act({ action: 'delete-from-model', iri: clerk, kind: 'element' });
      await vi.waitFor(() => expect(app.components.store.getQuads(nn(clerk))).toHaveLength(0));
    }
  }, 60_000);

  it('says why a file could not be imported until its × closes it, and keeps the open model (Req 13.36)', async () => {
    const open = app.session.modelIri;
    files.push({ name: 'notes.xml', text: '<?xml version="1.0"?><notes/>' });
    await ui.runCommand({ command: 'import-archimate' });
    expect(script.dialogs.toast).toHaveBeenLastCalledWith('Not an ArchiMate exchange file (root element <notes>)', 'error', { sticky: true });
    expect(app.session.modelIri).toBe(open);
  });

  it('keeps what an import warns of until each × closes it: the types it skipped, what the model does not keep (Req 13.36)', async () => {
    files.push({
      name: 'gadgets.xml',
      text: `<?xml version="1.0"?>
        <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
          <name xml:lang="en">Gadgets</name>
          <metadata xmlns:x="https://example.org/x#"><x:reviewed>2026-03-01</x:reviewed></metadata>
          <elements>
            <element identifier="a" xsi:type="ApplicationComponent"><name xml:lang="en">Web</name></element>
            <element identifier="g" xsi:type="SomethingProprietary"><name xml:lang="en">Gadget</name></element>
          </elements>
        </model>`,
    });
    await ui.runCommand({ command: 'import-archimate' });
    expect(app.session.modelLabel()).toBe('Gadgets');
    const toast = script.dialogs.toast;
    expect(toast).toHaveBeenCalledWith('Skipped unknown types: SomethingProprietary', 'warning', { sticky: true });
    expect(toast).toHaveBeenLastCalledWith(
      'Not kept: the model’s metadata, which holds none of Dublin Core’s elements (only those are kept).',
      'warning',
      { sticky: true },
    );
  });

  it('says what an import keeps and an export writes another way apart from what it does not keep, and as no warning (AX-25)', async () => {
    files.push({
      name: 'rental.xml',
      text: `<?xml version="1.0"?>
        <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
          <name xml:lang="en">Bicycle rental</name>
          <elements>
            <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">Front desk</name></element>
            <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">Mechanic</name></element>
            <element identifier="c" xsi:type="BusinessRole"><name xml:lang="en">Cashier</name><label xml:lang="en">Till</label></element>
          </elements>
          <organizations>
            <item><label xml:lang="en">People</label><item identifierRef="a"/></item>
            <item identifierRef="b"/>
            <item identifierRef="c"/>
          </organizations>
        </model>`,
    });
    const said = vi.mocked(script.dialogs.toast).mock.calls.length;
    await ui.runCommand({ command: 'import-archimate' });
    expect(app.session.modelLabel()).toBe('Bicycle rental');
    // The two listed outside any folder are imported, in no folder, as the file has them: that is no part of what is
    // not kept, which here is the label a named element has beside its name.
    const toasts = vi.mocked(script.dialogs.toast).mock.calls.slice(said);
    expect(toasts.map(([text, level, options]) => [text, level, options])).toEqual([
      ['Imported 3 elements, 0 relationships, 0 views, 1 folders. The file has no view: its 3 elements are laid out on one made for the model, which an export holds.', 'info', { sticky: true }],
      ['Not kept: 1 label of an element, a relationship or a view beside its name (the name is kept).', 'warning', { sticky: true }],
      [
        'Kept, but exported differently: 2 elements, relationships or views listed outside any folder (they are in no folder, and an export lists only what a folder holds).',
        'info',
        { sticky: true },
      ],
    ]);
    const ns = app.session.modelIri!.replace(/model$/, '');
    const folderOf = (id: string) => app.components.store.getQuads(nn(`${ns}element/${id}`), nn(NAMESPACES.dcterms + 'isPartOf'), null).map((q) => q.object.value);
    expect([folderOf('a'), folderOf('b'), folderOf('c')]).toEqual([[`${ns}folder/people`], [], []]);
  });

  it('keeps a folder of the file that has no name, shown in the tree as Untitled, the second beside it as Untitled 2 (AX-37)', async () => {
    files.push({
      name: 'rental.xml',
      text: `<?xml version="1.0"?>
        <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
          <name xml:lang="en">Bicycle rental</name>
          <elements>
            <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">Front desk</name></element>
            <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">Mechanic</name></element>
          </elements>
          <organizations>
            <item><label xml:lang="en"></label><item identifierRef="a"/></item>
            <item><label xml:lang="en"></label><item identifierRef="b"/></item>
          </organizations>
        </model>`,
    });
    const said = vi.mocked(script.dialogs.toast).mock.calls.length;
    await ui.runCommand({ command: 'import-archimate' });
    expect(app.session.modelLabel()).toBe('Bicycle rental');
    // Imported, and not among what is not kept.
    const toasts = vi.mocked(script.dialogs.toast).mock.calls.slice(said).map(([text]) => text);
    expect(toasts.filter((text) => text.startsWith('Not kept'))).toEqual([]);
    expect(toasts[0]).toMatch(/, 2 folders/);
    const shown = () =>
      [...ui.modelExplorer.shadowRoot!.querySelectorAll<HTMLElement>('.row.folder[data-iri]')].map((r) => r.querySelector('.label')?.textContent);
    await vi.waitFor(() => expect(shown()).toEqual(['Untitled', 'Untitled 2']));
  });

  it('imports an ArchiMate exchange file as an ArchiMate 3.2 model with its diagram', async () => {
    files.push({
      name: 'shop.xml',
      text: `<?xml version="1.0"?>
        <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
          <name xml:lang="en">Imported shop</name>
          <elements>
            <element identifier="a" xsi:type="ApplicationComponent"><name xml:lang="en">Web</name></element>
            <element identifier="b" xsi:type="ApplicationComponent"><name xml:lang="en">API</name></element>
          </elements>
          <relationships><relationship identifier="r" xsi:type="Serving" source="b" target="a"/></relationships>
          <views><diagrams><view identifier="v" xsi:type="Diagram" viewpoint="Application Cooperation"><name xml:lang="en">Main</name>
            <node identifier="na" elementRef="a" xsi:type="Element" x="10" y="10" w="120" h="55"/>
            <node identifier="nb" elementRef="b" xsi:type="Element" x="300" y="10" w="120" h="55"/>
            <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="nb" target="na">
              <sourceAttachment x="360" y="37"/><targetAttachment x="120" y="37"/>
            </connection>
          </view></diagrams></views>
        </model>`,
    });
    await ui.runCommand({ command: 'import-archimate' });

    // What it says stays until its × closes it (Req 13.36).
    expect(script.dialogs.toast).toHaveBeenLastCalledWith('Imported 2 elements, 1 relationships, 1 views.', 'info', { sticky: true });
    expect(app.session.modelLabel()).toBe('Imported shop');
    // The line's ends, which the file gives inside API and inside Web, are where it is aimed: it is drawn from API's
    // side to Web's, its arrow into Web (Req 13.9). The model keeps them as given, for the export below.
    const djs = ui.diagramCanvas.getDiagram() as unknown as { get(n: string): any };
    const [line] = djs.get('elementRegistry').filter((e: any) => e.waypoints);
    expect(line.waypoints.map((p: { x: number; y: number }) => [Math.round(p.x), Math.round(p.y)])).toEqual([
      [300, 37],
      [130, 37],
    ]);
    // Its viewpoint, by the format's name: ArchiMate 3.2's of that name.
    expect(app.components.viewManager.getViews().map((v) => v.viewpointIri)).toEqual([
      'https://meta.linked.archi/archimate3/viewpoints#ApplicationCooperationViewpoint',
    ]);
    expect(app.loadedMetamodels().map((m) => m.metamodelIri)).toContain(
      'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2',
    );
    expect(app.components.viewManager.getViews().map((v) => v.label)).toEqual(['Main']);
    // The imported diagram is on the canvas.
    const [web] = contents().elements.filter((e) => e.label === 'Web');
    expect(web.typeIri).toBe(`${AM3}ApplicationComponent`);
    expect(ui.diagramCanvas.getElement(web.iri)?.bounds).toMatchObject({ x: 10, y: 10 });
    expect(ui.diagramCanvas.getRelationships().size).toBe(1);

    // An ArchiMate 3.2 model: its language's questions and the core's are offered, not ArchiMate 4.0's —
    // still loaded, but they would find nothing here.
    const declared = app.components.store
      .getQuads(nn(app.session.modelIri!), nn(NAMESPACES.arch + 'modelConformsToMetamodel'))
      .map((q) => q.object.value);
    expect(declared).toEqual(['https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2']);
    expect(app.loadedMetamodels().some((m) => m.metamodelIri.includes('archimate4'))).toBe(true);
    const offered = ui.sparqlEditor.questionSource!();
    const from = (set: string) => offered.filter((q) => q.iri.startsWith(`https://meta.linked.archi/${set}#`)).length;
    expect([offered.length, from('core-questions'), from('archimate3/questions'), from('archimate4/questions')]).toEqual([40, 18, 22, 0]);
    expect(ui.validationPanel.checksAvailable).toBe(14);
    // "What realises each capability?" — ArchiMate 3.2's — asks the imported model.
    const capabilities = offered.find((q) => q.iri === 'https://meta.linked.archi/archimate3/questions#capability-realisation')!;
    expect(ui.sparqlEditor.ask(capabilities)).toMatchObject({ type: 'bindings' });
  });

  it('exports the ArchiMate 3.2 model as an exchange file named after it, saying what it wrote (AX-12, AX-17)', async () => {
    // The model imported above: an ArchiMate 3.2 model, so the entry is there to use.
    expect(ui.appToolbar.archimateExportProblem).toBe('');
    const before = saved.length;
    vi.mocked(script.dialogs.toast).mockClear();
    await ui.runCommand({ command: 'export-archimate' });
    expect(saved).toHaveLength(before + 1);
    const file = saved.at(-1)!;
    expect([file.fileName, file.mediaType]).toEqual(['Imported-shop.xml', 'application/xml']);
    // The file the import reads: the same model, its own identifiers — the elements of a type by name — its viewpoint.
    const back = parseArchiMateExchange(file.content as string);
    expect([back.name, back.elements.map((e) => [e.id, e.name]), back.relationships.map((r) => [r.id, r.source, r.target])]).toEqual([
      'Imported shop',
      [['b', 'API'], ['a', 'Web']],
      [['r', 'b', 'a']],
    ]);
    expect(back.views.map((v) => [v.id, v.viewpoint, v.nodes.map((n) => n.id), v.connections.map((c) => c.id)])).toEqual([
      ['v', 'Application Cooperation', ['na', 'nb'], ['c']],
    ]);
    // The line's ends as the file gave them, inside its elements: the canvas drew them from the outlines (AX-22).
    expect(back.views[0]!.connections.map((c) => [c.sourceAttachment, c.targetAttachment])).toEqual([[{ x: 360, y: 37 }, { x: 120, y: 37 }]]);
    expect(script.dialogs.toast).toHaveBeenCalledWith('Exported 2 elements, 1 relationship and 1 view to Imported-shop.xml.', 'info', undefined);
  });

  it('keeps what an export left out until its × closes it: a catalog, which the format does not hold (Req 13.36, AX-17)', async () => {
    const catalog = app.session.createView('Catalog', { label: 'Orders', open: false });
    try {
      vi.mocked(script.dialogs.toast).mockClear();
      await ui.runCommand({ command: 'export-archimate' });
      expect(script.dialogs.toast).toHaveBeenLastCalledWith(
        'Exported 2 elements, 1 relationship and 1 view to Imported-shop.xml. Left out: 1 view that is not a diagram.',
        'warning',
        { sticky: true },
      );
    } finally {
      app.components.viewManager.deleteView(catalog);
      app.components.eventBus.emit('views-changed', {});
    }
  });

  it('moves the model into a team namespace from Model settings, keeping the open view', async () => {
    script.forms.push({ namespace: 'https://acme.com/ea/shop/', prefix: 'shop' });
    await ui.runCommand({ command: 'model-settings' });

    expect(app.session.modelIri).toBe('https://acme.com/ea/shop/model');
    // The imported names keep their local parts (DD-41): `view/v`, `element/a`.
    expect(app.session.activeViewIri).toBe('https://acme.com/ea/shop/view/v');
    expect(ui.panes().find((p) => p.inUse)!.viewIri).toBe('https://acme.com/ea/shop/view/v');
    const web = contents().elements.find((e) => e.label === 'Web')!;
    expect(web.iri).toBe('https://acme.com/ea/shop/element/a');
    expect(ui.diagramCanvas.getElement(web.iri)?.bounds).toMatchObject({ x: 10, y: 10 });
    expect(ui.diagramCanvas.getRelationships().size).toBe(1);

    const ttl = app.saveModel('turtle').text;
    expect(ttl).toContain('@prefix shop: <https://acme.com/ea/shop/>.');
    expect(ttl).toContain('@prefix shope: <https://acme.com/ea/shop/element/>.');
    expect(ttl).toMatch(/^shope:a a am:ApplicationComponent;/m);
    // The namespace is only in the prefixes: no model IRI is written in full.
    expect(ttl.split('\n').filter((line) => !line.startsWith('@')).join('\n')).not.toContain('<https://acme.com/ea/shop/');
    expect(app.isDirty()).toBe(true);

    // A prefix another vocabulary already stands for is refused.
    expect(app.namespaceProblem('https://acme.com/ea/shop/', 'skos')).toMatch(/already stands for/);
    expect(app.namespaceProblem('not a namespace', 'shop')).not.toBeNull();
  });

  it('switches metamodel: the palette follows, the model stays', async () => {
    const before = modelQuads(app.components.store).length;
    await ui.runCommand({ command: 'switch-metamodel', value: 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2' });
    expect(app.loadedMetamodels().map((m) => m.metamodelIri)).toEqual([
      'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2',
    ]);
    const types = ui.palettePanel.palette.elementGroups.flatMap((g) => g.elements.map((e) => e.iri));
    expect(types).toContain(`${AM3}BusinessActor`);
    expect(types.some((t) => t.startsWith(AM4))).toBe(false);
    expect(modelQuads(app.components.store).length).toBeGreaterThanOrEqual(before - 1);
  });

  it('validates against the real shapes and marks the offending shape on the canvas', () => {
    const [web] = contents().elements.filter((e) => e.label === 'Web');
    const labels = app.components.store.getQuads(nn(web.iri), nn(NAMESPACES.skos + 'prefLabel'));
    app.components.store.removeQuads(labels);
    app.components.eventBus.emit('model-changed', { origin: 'test' });

    const results = ui.validationPanel.results;
    expect(results.some((r) => r.focusNode.value === web.iri)).toBe(true);
    const canvas = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { hasMarker(e: unknown, m: string): boolean } }).get('canvas');
    const registry = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    expect(canvas.hasMarker(registry.get(web.iri), VIOLATION_MARKER)).toBe(true);

    // Renaming it through the property panel fixes it — with a language tag.
    ui.propertyPanel.dispatchEvent(
      new CustomEvent('property-edit', {
        detail: { elementIri: web.iri, predicate: NAMESPACES.skos + 'prefLabel', value: 'Web' },
      }),
    );
    const label = app.components.store.getQuads(nn(web.iri), nn(NAMESPACES.skos + 'prefLabel'))[0].object as { language?: string };
    expect(label.language).toBe('en');
    expect(ui.validationPanel.results.some((r) => r.focusNode.value === web.iri && r.resultPath.value === NAMESPACES.skos + 'prefLabel')).toBe(false);
  });

  it('Show history, on the canvas and in the tree: the History tab filtered to the concept, its name following a rename; Show all and another model take the filter off (Req 18.33)', async () => {
    const els = app.components.elementManager;
    const history = ui.historyPanel;
    const model = app.session.modelIri!;
    const view = app.session.activeViewIri!;
    const type = ui.palettePanel.palette.elementGroups[0]!.elements[0]!.iri;
    const PREF_LABEL = NAMESPACES.skos + 'prefLabel';
    const changed = () => app.components.eventBus.emit('model-changed', { origin: 'test' });
    const commit = async (message: string) => {
      const before = history.commits.length;
      history.dispatchEvent(new CustomEvent('history-commit', { detail: { message } }));
      await vi.waitFor(() => expect(history.commits.length).toBe(before + 1));
    };
    const rename = async (iri: string, from: string, to: string) => {
      ui.propertyPanel.dispatchEvent(new CustomEvent('property-edit', {
        detail: { elementIri: iri, predicate: PREF_LABEL, value: to, language: 'en', previous: from, previousLanguage: 'en' },
      }));
      await vi.waitFor(() => expect(history.working?.some((line) => line.includes(`"${to}"@en`))).toBe(true));
    };
    /** The list's rows of this test's checkpoints, as `message — what it did to the concept`. */
    const rows = async () => {
      await history.updateComplete;
      return [...history.shadowRoot!.querySelectorAll('ul.commits li[role="option"]')]
        .map((li) => `${li.querySelector('.message')!.textContent!.trim()} — ${li.querySelector('.what')?.textContent?.trim()}`)
        .filter((row) => row.startsWith('History: '));
    };
    /**
     * The rows, waited for: the tab compares the checkpoints with the concept a turn at a time, as many as 30 ms allow
     * (`CHECKPOINTS_TURN_MS`), so that on a slow machine the rows come over several renders.
     */
    const rowsAre = (expected: string[]) => vi.waitFor(async () => expect(await rows()).toEqual(expected), { timeout: 10_000 });

    const teller = els.createElement(type, model, { label: 'History teller' }).value;
    app.components.viewManager.addElementToView(view, teller, { x: 640, y: 520, width: 120, height: 55 });
    const clerk = els.createElement(type, model, { label: 'History clerk' }).value;
    changed();
    ui.workbench.show('history');
    await vi.waitFor(() => expect(history.working?.some((line) => line.includes('"History clerk"@en'))).toBe(true));
    await commit('History: two made');
    await rename(teller, 'History teller', 'History cashier');
    await commit('History: one renamed');
    app.components.viewManager.addElementToView(view, clerk, { x: 800, y: 520, width: 120, height: 55 });
    changed();
    await vi.waitFor(() => expect(history.working).not.toBe(history.commits[0]!.triples));
    await commit('History: the other placed');
    ui.workbench.show('properties');

    // On the canvas, the shape's menu: its element's history, named as the tree lists it.
    const registry = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    const onShape = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry.get(teller)) as Record<string, { action: () => void }>;
    onShape['history']!.action();
    expect([ui.workbench.isVisible('history'), history.concept]).toEqual([true, { iri: teller, name: 'History cashier' }]);
    await rowsAre(['History: one renamed — changed', 'History: two made — added']);
    expect(history.shadowRoot!.querySelector('.concept-name')?.textContent).toBe('History of History cashier');

    // In the tree, the row's menu: the other element — placed since, which is its view's change and not its own.
    ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action: 'show-history', iri: clerk, kind: 'element' } }));
    expect(history.concept).toEqual({ iri: clerk, name: 'History clerk' });
    await rowsAre(['History: two made — added']);
    // Renamed while the tab shows its history: the line above the list follows.
    await rename(clerk, 'History clerk', 'History registrar');
    expect(history.concept).toEqual({ iri: clerk, name: 'History registrar' });

    // On the empty canvas, the view's menu: a view's history has its shapes' changes.
    const canvasRoot = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { getRootElement(): unknown } }).get('canvas').getRootElement();
    const onView = ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(canvasRoot) as Record<string, { action: () => void }>;
    onView['history']!.action();
    expect(history.concept?.iri).toBe(view);
    await vi.waitFor(async () => expect((await rows())[0]).toBe('History: the other placed — changed'), { timeout: 10_000 });

    // Show all: the whole history again.
    history.shadowRoot!.querySelector<HTMLButtonElement>('button.show-all')!.click();
    expect(history.concept).toBeUndefined();
    await history.updateComplete;
    expect(history.shadowRoot!.querySelector('.concept')).toBeNull();

    // Another model: the concept is not in it.
    onShape['history']!.action();
    expect(history.concept?.iri).toBe(teller);
    app.components.eventBus.emit('model-loaded', { modelIri: model });
    expect(history.concept).toBeUndefined();
  });
});

describe('annotations over a diagram (AL-3)', () => {
  it('has the Annotations switch while the model has an overlay; switched off, what is in it is not drawn', async () => {
    const store = app.components.store;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const toolbar = ui.canvasToolbar;
    const button = () => toolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-switch="annotations"]');
    const registry = () => (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    await toolbar.updateComplete;
    // A model nobody annotates: no switch.
    expect([toolbar.hasAnnotations, button()]).toEqual([false, null]);

    const overlay = newOverlayChange(store, app.session.modelIri!, 'Board');
    store.addQuads(overlay.add);
    const bounds = { x: 100, y: 4000, width: 185, height: 80 };
    const note = views.addFigure!(view, { kind: 'note', text: 'Ask about cost', bounds, overlay: overlay.iri });
    const plain = views.addFigure!(view, { kind: 'note', text: 'Plain note', bounds: { ...bounds, x: 400 } });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await toolbar.updateComplete;
    expect([toolbar.hasAnnotations, button()?.getAttribute('aria-pressed')]).toEqual([true, 'true']);
    expect([registry().get(note), registry().get(plain)].map(Boolean)).toEqual([true, true]);

    button()!.click();
    await toolbar.updateComplete;
    expect([toolbar.annotations, button()!.getAttribute('aria-pressed'), ui.diagramCanvas.annotationsShown()]).toEqual([false, 'false', false]);
    // Not drawn, so not found by the diagram's search; the diagram's own note as it was; the model as it was.
    expect([registry().get(note), registry().get(plain)].map(Boolean)).toEqual([false, true]);
    expect(ui.diagramCanvas.search('Ask about cost').count).toBe(0);
    ui.diagramCanvas.endSearch();
    expect(views.getNodes(view).some((n) => n.nodeIri === note)).toBe(true);

    button()!.click();
    await toolbar.updateComplete;
    expect(registry().get(note)).toBeTruthy();

    // The overlay deleted: its note with it, and the switch gone.
    const removal = deleteOverlayChange(store, views, overlay.iri);
    store.removeQuads(removal.remove);
    store.removeQuads(views.collectNodeQuads!(view, plain));
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await toolbar.updateComplete;
    expect([toolbar.hasAnnotations, button(), registry().get(note)]).toEqual([false, null, undefined]);
  });

  it('draws where Draw in says: choosing shows the annotations, hiding them goes back to Diagram, the first makes the overlay, a model opens on Diagram (AL-1, AL-10, AL-15)', async () => {
    const store = app.components.store;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const toolbar = ui.canvasToolbar;
    const canvas = ui.diagramCanvas;
    const diagram = () => canvas.getDiagram() as unknown as { get(n: string): unknown };
    const registry = () => diagram().get('elementRegistry') as { get(id: string): unknown };
    const commandStack = () => diagram().get('commandStack') as { undo(): void; redo(): void };
    const select = () => toolbar.shadowRoot!.querySelector<HTMLSelectElement>('select[data-action="draw-in"]')!;
    const choose = async (value: string) => {
      select().value = value;
      select().dispatchEvent(new Event('change'));
      await toolbar.updateComplete;
    };
    const switchButton = () => toolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-switch="annotations"]');
    const menuOn = (iri: string) => canvas.contextMenuProvider.getPopupMenuEntries(registry().get(iri)) as Record<string, { action: () => void }>;
    await toolbar.updateComplete;
    // A model nobody annotates: the diagram chosen, the overlay to make offered.
    expect(overlaysOf(store)).toEqual([]);
    expect([toolbar.drawingInto, toolbar.drawingTargets, select().value]).toEqual(['', [{ value: NEW_OVERLAY, label: 'Annotations' }], '']);

    // Hidden, then the overlay chosen: shown, since nobody draws on what is hidden; every canvas told.
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: false }, bubbles: true, composed: true }));
    expect(toolbar.annotations).toBe(false);
    await choose(NEW_OVERLAY);
    expect([toolbar.drawingInto, canvas.drawingTarget(), toolbar.annotations, canvas.annotationsShown()]).toEqual([NEW_OVERLAY, NEW_OVERLAY, true, true]);

    // A note of the diagram made an annotation from its menu: the overlay made with it, and chosen; the switch there.
    const note = views.addFigure!(view, { kind: 'note', text: 'Make me one', bounds: { x: 100, y: 4200, width: 185, height: 80 } });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    expect(Object.keys(menuOn(note))).toContain('make-annotation');
    menuOn(note)['make-annotation']!.action();
    await toolbar.updateComplete;
    const [overlay] = overlaysOf(store);
    expect(overlay?.name).toBe('Annotations');
    expect(views.getNodes(view).find((n) => n.nodeIri === note)?.overlay).toBe(overlay!.iri);
    expect([toolbar.hasAnnotations, toolbar.drawingInto, toolbar.drawingTargets]).toEqual([true, overlay!.iri, [{ value: overlay!.iri, label: 'Annotations' }]]);
    // Its heading says what it is.
    menuOn(note)['properties']!.action();
    await ui.propertyPanel.updateComplete;
    expect([ui.propertyPanel.heading?.kind, ui.propertyPanel.heading?.annotation]).toEqual(['Note', 'Annotations']);
    expect(ui.propertyPanel.shadowRoot!.querySelector('.panel-header')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Note · annotation');

    // Undone: no overlay, the one to make chosen again, no switch; redone: the same overlay, chosen.
    commandStack().undo();
    await toolbar.updateComplete;
    expect([overlaysOf(store), toolbar.drawingInto, toolbar.hasAnnotations]).toEqual([[], NEW_OVERLAY, false]);
    commandStack().redo();
    await toolbar.updateComplete;
    expect([toolbar.drawingInto, toolbar.hasAnnotations]).toEqual([overlay!.iri, true]);

    // Hidden by the switch: back to the diagram.
    switchButton()!.click();
    await toolbar.updateComplete;
    expect([toolbar.annotations, toolbar.drawingInto, canvas.drawingTarget()]).toEqual([false, '', undefined]);

    // Out of the annotations from its menu, and in again while they are hidden: shown, so that it does not vanish.
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: true }, bubbles: true, composed: true }));
    menuOn(note)['make-diagram']!.action();
    expect(views.getNodes(view).find((n) => n.nodeIri === note)?.overlay).toBeUndefined();
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: false }, bubbles: true, composed: true }));
    menuOn(note)['make-annotation']!.action();
    expect([toolbar.annotations, views.getNodes(view).find((n) => n.nodeIri === note)?.overlay, Boolean(registry().get(note))]).toEqual([true, overlay!.iri, true]);

    // Another model opened: on the diagram.
    await choose(overlay!.iri);
    expect(toolbar.drawingInto).toBe(overlay!.iri);
    app.components.eventBus.emit('model-loaded', { modelIri: app.session.modelIri });
    await toolbar.updateComplete;
    expect([toolbar.drawingInto, canvas.drawingTarget(), select().value]).toEqual(['', undefined, '']);

    // As it was: no overlay, no note.
    store.removeQuads(deleteOverlayChange(store, views, overlay!.iri).remove);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await toolbar.updateComplete;
    expect([overlaysOf(store), toolbar.hasAnnotations]).toEqual([[], false]);
  });

  it('highlights from the right-click menu and the Appearance tab’s Highlight box, the annotations shown first; the tab edits the highlight or the look under it (AL-5)', async () => {
    const store = app.components.store;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const toolbar = ui.canvasToolbar;
    const canvas = ui.diagramCanvas;
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const registry = () => (canvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    const menuOn = (iri: string) => canvas.contextMenuProvider.getPopupMenuEntries(registry().get(iri)) as Record<string, { action: () => void }>;
    const element = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Marked' }).value;
    const node = views.addElementToView(view, element, { x: 100, y: 4400, width: 160, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    const fill = () => document.querySelector(`[data-element-iri="${element}"] .la-shape-body`)?.getAttribute('fill');
    const highlight = () => views.getNode(view, node)?.overlayAppearances;
    const appearanceTab = async () => {
      canvas.selectIris([element]);
      await panel.updateComplete;
      root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
      await panel.updateComplete;
    };
    const box = () => root.querySelector<HTMLInputElement>('.look-highlight input')!;
    const editButton = () => root.querySelector<HTMLButtonElement>('.look-edit');
    const tick = async (on: boolean) => {
      box().checked = on;
      box().dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };
    const colour = async (value: string) => {
      const input = root.querySelector<HTMLInputElement>('.appearance-field[data-field="fillColor"] input')!;
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await panel.updateComplete;
    };
    const notationFill = fill();

    // Hidden, then highlighted: shown, since a highlight is drawn only while they are; the overlay made with it.
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: false }, bubbles: true, composed: true }));
    canvas.selectIris([element]);
    expect(Object.keys(menuOn(element))).toContain('highlight');
    menuOn(element)['highlight']!.action();
    await toolbar.updateComplete;
    const [overlay] = overlaysOf(store);
    expect([toolbar.annotations, canvas.annotationsShown(), overlay?.name]).toEqual([true, true, 'Annotations']);
    expect(highlight()).toEqual({ [overlay!.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } });
    expect(fill()).toBe('#fce8e6');

    // The Appearance tab shows the highlight — what it is drawn with — and changes it, not its own look.
    await appearanceTab();
    expect(panel.appearance?.scope).toBe('overlay');
    expect(root.querySelector('.look-scope')!.textContent).toContain('highlight');
    expect(root.querySelector('.look-scope')!.textContent).toContain('Annotations');
    expect([box().checked, root.querySelector('.look-every'), editButton()?.textContent?.trim()]).toEqual([true, null, 'Edit its own look']);
    await colour('#ffd6e0');
    expect(highlight()).toEqual({ [overlay!.iri]: { fillColor: '#ffd6e0', lineColor: '#d93025' } });
    expect(views.getNode(view, node)?.appearance).toBeUndefined();
    expect(fill()).toBe('#ffd6e0');
    // The Image tab: a highlight sets no picture.
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="image"]')!.click();
    await panel.updateComplete;
    expect(root.querySelector('.not-in-highlight')?.textContent).toContain('Edit its own look');
    expect(root.querySelector('.image-tab')).toBeNull();
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;

    // Its own look, for every presentation — drawn under the highlight, which stays.
    editButton()!.click();
    await panel.updateComplete;
    expect([panel.appearance?.scope, box().checked, editButton()?.textContent?.trim()]).toEqual(['every', true, 'Edit the highlight']);
    expect(root.querySelector('.look-scope')!.textContent).toContain('every presentation');
    await colour('#b5c9ff');
    expect(views.getNode(view, node)?.appearance).toEqual({ fillColor: '#b5c9ff' });
    expect(fill()).toBe('#ffd6e0');

    // Hidden: its own look in the tab, and the box shows them again.
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: false }, bubbles: true, composed: true }));
    await appearanceTab();
    expect([panel.appearance?.scope, box().checked, fill()]).toEqual(['every', false, '#b5c9ff']);
    await tick(true);
    expect([toolbar.annotations, panel.appearance?.scope, fill()]).toEqual([true, 'overlay', '#ffd6e0']);

    // Taken away from the menu: its own look again.
    canvas.selectIris([element]);
    menuOn(element)['remove-highlight']!.action();
    expect(highlight()).toBeUndefined();
    expect(fill()).toBe('#b5c9ff');
    expect(notationFill).not.toBe('#b5c9ff');

    // The box ticked: highlighted as from the menu, the tab on the highlight; cleared: taken away, the tab on its look.
    await appearanceTab();
    expect([box().checked, editButton()]).toEqual([false, null]);
    await tick(true);
    expect(highlight()).toEqual({ [overlay!.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } });
    expect([panel.appearance?.scope, box().checked, fill()]).toEqual(['overlay', true, '#fce8e6']);
    await tick(false);
    expect(highlight()).toBeUndefined();
    expect([panel.appearance?.scope, box().checked, fill()]).toEqual(['every', false, '#b5c9ff']);

    // In one of the model's styles: its look saved as a style from the Style row — no look of the element's to save
    // there — the highlight based on it; detached, keeping its look; picked again, drawn so.
    const model = app.session.modelIri!;
    const setsBefore = styleSetsOf(store, model).map((set) => set.iri);
    await tick(true);
    await colour('#fff59d');
    expect(root.querySelector('.style-choice')).not.toBeNull();
    expect(root.querySelector('.style-actions .style-save-own')).toBeNull();
    script.forms.push({ name: 'Marker' });
    root.querySelector<HTMLButtonElement>('.style-actions .style-save')!.click();
    const marker = () => styleSetsOf(store, model).flatMap((set) => set.styles).find((style) => style.name === 'Marker');
    await vi.waitFor(() => expect(marker()).toBeDefined());
    expect(marker()!.look).toEqual({ fillColor: '#fff59d', lineColor: '#d93025' });
    expect(highlight()).toEqual({ [overlay!.iri]: { basedOn: marker()!.iri } });
    expect([fill(), views.getNode(view, node)?.appearance]).toEqual(['#fff59d', { fillColor: '#b5c9ff' }]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.style-actions .style-detach')!.click();
    await panel.updateComplete;
    expect(highlight()).toEqual({ [overlay!.iri]: { fillColor: '#fff59d', lineColor: '#d93025' } });
    const choice = root.querySelector<HTMLSelectElement>('.style-choice')!;
    choice.value = marker()!.iri;
    choice.dispatchEvent(new Event('change'));
    await panel.updateComplete;
    expect(highlight()).toEqual({ [overlay!.iri]: { basedOn: marker()!.iri } });
    expect(fill()).toBe('#fff59d');
    await tick(false);
    expect(highlight()).toBeUndefined();

    // As it was.
    const markerSet = styleSetsOf(store, model).find((set) => set.styles.some((style) => style.name === 'Marker'))!;
    const change = setsBefore.includes(markerSet.iri) ? deleteNamedStyleChange(store, marker()!.iri) : deleteStyleSetChange(store, markerSet.iri);
    store.removeQuads(change.remove);
    store.addQuads(change.add);
    canvas.selectIris([]);
    ui.selectConcept(undefined);
    app.components.elementManager.deleteElement(element);
    store.removeQuads(deleteOverlayChange(store, views, overlay!.iri).remove);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await toolbar.updateComplete;
    expect(overlaysOf(store)).toEqual([]);
  });

  it('can be switched off as a module: no tab then draws an annotation or a highlight, no action on them is offered, the model keeps them, and a notice says once that they are not drawn (Req 3.50)', async () => {
    const store = app.components.store;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const toolbar = ui.canvasToolbar;
    const panel = ui.propertyPanel;
    const root = panel.shadowRoot!;
    const registry = () => (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { get(id: string): unknown } }).get('elementRegistry');
    const drawn = (iri: string) => Boolean(registry().get(iri));
    const menuOn = (iri: string) => ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry().get(iri)) as Record<string, { action: () => void }>;
    /** Returns the ids of the entries in the right-click menu on `iri` that act on annotations or highlights. */
    const ofAnnotations = (iri: string) => Object.keys(menuOn(iri)).filter((id) => /highlight|annotation|make-diagram/.test(id)).sort();
    const drawIn = () => toolbar.shadowRoot!.querySelector<HTMLSelectElement>('select[data-action="draw-in"]');
    const switchButton = () => toolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-switch="annotations"]');
    const toast = vi.mocked(script.dialogs.toast);
    const saidBefore = toast.mock.calls.length;
    /** Returns how many times this test has shown the notice that the model's annotations are not drawn. */
    const said = () => toast.mock.calls.slice(saidBefore).filter((call) => call[0] === ANNOTATIONS_OFF).length;
    /** Exports the open view as SVG. Returns the file's text and the toasts shown during the export. */
    const exported = async (): Promise<{ svg: string; said: unknown[][] }> => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async () => {
        const body = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
        return { ok: true, blob: async () => ({ type: 'image/svg+xml', arrayBuffer: async () => body.buffer }) };
      }) as unknown as typeof fetch;
      try {
        const [files, toasts] = [saved.length, toast.mock.calls.length];
        await ui.runCommand({ command: 'export-svg' });
        expect(saved.length).toBe(files + 1);
        return { svg: saved.at(-1)!.content as string, said: toast.mock.calls.slice(toasts) };
      } finally {
        globalThis.fetch = originalFetch;
      }
    };
    await toolbar.updateComplete;
    expect([toolbar.annotating, toolbar.annotations, ui.diagramCanvas.annotatingOn(), Boolean(drawIn())]).toEqual([true, true, true, true]);

    // The model has no annotations. Switching the module off removes *Draw in*, and no notice is shown.
    ui.setAnnotations(false);
    await toolbar.updateComplete;
    expect([toolbar.annotating, ui.diagramCanvas.annotatingOn(), drawIn(), said()]).toEqual([false, false, null, 0]);
    // A `draw-in` event that asks for an overlay is ignored: new items still go into the diagram.
    toolbar.dispatchEvent(new CustomEvent('draw-in', { detail: { target: NEW_OVERLAY }, bubbles: true, composed: true }));
    expect([toolbar.drawingInto, ui.diagramCanvas.drawingTarget()]).toEqual(['', undefined]);

    // A collaborator adds an overlay that holds nothing yet. No notice is shown, because the model has no annotation
    // to see.
    const overlay = newOverlayChange(store, model, 'Board');
    store.addQuads(overlay.add);
    app.components.eventBus.emit('model-changed', { origin: 'remote' });
    expect([overlaysOf(store).map((o) => o.members + o.highlights), toolbar.hasAnnotations, said()]).toEqual([[0], true, 0]);
    // The collaborator adds the model's first annotation. The annotation is not drawn, and the notice is shown once,
    // not again at each later change.
    const bounds = { x: 100, y: 4600, width: 185, height: 80 };
    const note = views.addFigure!(view, { kind: 'note', text: 'Recheck', bounds, overlay: overlay.iri });
    const plain = views.addFigure!(view, { kind: 'note', text: 'Plain', bounds: { ...bounds, x: 400 } });
    const element = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, model, { label: 'Marked' }).value;
    const node = views.addElementToView(view, element, { x: 700, y: 4600, width: 160, height: 80 });
    app.components.eventBus.emit('model-changed', { origin: 'remote' });
    await toolbar.updateComplete;
    expect([toolbar.hasAnnotations, switchButton(), drawn(note), drawn(plain), said()]).toEqual([true, null, false, true, 1]);
    expect(toast.mock.calls.at(-1)).toEqual([ANNOTATIONS_OFF, 'info']);
    app.components.eventBus.emit('model-changed', { origin: 'remote' });
    expect(said()).toBe(1);
    const fill = () => document.querySelector(`[data-element-iri="${element}"] .la-shape-body`)?.getAttribute('fill');
    const notationFill = fill();

    // When the module is switched on, the note is drawn, the *Annotations* switch and *Draw in* are back, and no
    // further notice is shown. The element is then highlighted from its right-click menu, and the Appearance tab is
    // opened on the highlight.
    ui.setAnnotations(true);
    await toolbar.updateComplete;
    expect([toolbar.annotating, drawn(note), Boolean(switchButton()), Boolean(drawIn()), said()]).toEqual([true, true, true, true, 1]);
    ui.diagramCanvas.selectIris([element]);
    menuOn(element)['highlight']!.action();
    await toolbar.updateComplete;
    const highlight = { [overlay.iri]: { fillColor: '#fce8e6', lineColor: '#d93025' } };
    expect(views.getNode(view, node)?.overlayAppearances).toEqual(highlight);
    expect(fill()).toBe('#fce8e6');
    ui.diagramCanvas.selectIris([element]);
    await panel.updateComplete;
    root.querySelector<HTMLButtonElement>('.vtab[data-tab="appearance"]')!.click();
    await panel.updateComplete;
    expect([panel.appearance?.scope, root.querySelector<HTMLInputElement>('.look-highlight input')?.checked]).toEqual(['overlay', true]);
    expect([ofAnnotations(element), ofAnnotations(plain)]).toEqual([['remove-highlight'], ['make-annotation', 'remove-highlight']]);
    const withThem = await exported();
    expect([withThem.svg.includes('Recheck'), withThem.said]).toEqual([true, [['Exported the view as SVG, with its annotations.', 'info']]]);
    // Copy the annotation while it is drawn, to paste it later while the module is off. The copy also holds the
    // diagram's note, the element, and a line between those two that is in the overlay although neither of its ends
    // is. It holds two groups of the overlay as well, one inside the other. The inner group is the one whose IRI sorts
    // first. A copy lists its nodes by IRI, so a paste makes the inner group before the group that holds it, and the
    // inner group has to stay inside that group. Then choose the overlay in *Draw in*.
    const line = views.addConnector!(view, { sourceNodeIri: plain, targetNodeIri: node }, undefined, undefined, overlay.iri)!;
    const groups = ['First', 'Second'].map((text) => views.addFigure!(view, { kind: 'group', text, bounds: { x: 100, y: 4800, width: 400, height: 200 }, overlay: overlay.iri }));
    const [inner, outer] = [...groups].sort() as [string, string];
    const [innerText, outerText] = inner === groups[0] ? ['First', 'Second'] : ['Second', 'First'];
    views.setNodeParent!(view, inner, outer);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    /** Returns whether the canvas of the open view draws the line with this link IRI. */
    const drawnLine = (iri: string) =>
      (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { getAll(): Array<{ businessObject?: { linkIri?: string } }> } })
        .get('elementRegistry')
        .getAll()
        .some((d) => d.businessObject?.linkIri === iri);
    expect([views.getLinks(view).find((l) => l.linkIri === line)?.overlay, drawnLine(line)]).toEqual([overlay.iri, true]);
    const selection = () => (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { select(shape: unknown): void } }).get('selection');
    selection().select([note, plain, element, outer].map((iri) => registry().get(iri)));
    menuOn(note)['copy']!.action();
    selection().select(registry().get(element));
    toolbar.dispatchEvent(new CustomEvent('draw-in', { detail: { target: overlay.iri }, bubbles: true, composed: true }));
    expect([toolbar.drawingInto, ui.diagramCanvas.drawingTarget()]).toEqual([overlay.iri, overlay.iri]);

    // Switch the module off while the model has annotations. The canvas draws the diagram alone, although the
    // *Annotations* switch is on. The model is unchanged, and the notice is shown.
    ui.setAnnotations(false);
    await toolbar.updateComplete;
    await panel.updateComplete;
    expect([toolbar.annotating, toolbar.hasAnnotations, drawIn(), switchButton()]).toEqual([false, true, null, null]);
    expect(ui.panes().map((p) => p.canvas.annotatingOn())).toEqual([false]);
    // *Draw in* is back on the diagram, for the toolbar and for the canvas. It stays there when the module is switched
    // on again, which is checked further down.
    expect([toolbar.drawingInto, ui.diagramCanvas.drawingTarget()]).toEqual(['', undefined]);
    expect([drawn(note), drawnLine(line), drawn(plain), fill(), ui.diagramCanvas.annotationsShown()]).toEqual([false, false, true, notationFill, false]);
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: true }, bubbles: true, composed: true }));
    expect([drawn(note), fill()]).toEqual([false, notationFill]);
    expect(views.getNodes(view).find((n) => n.nodeIri === note)?.overlay).toBe(overlay.iri);
    expect(views.getNode(view, node)?.overlayAppearances).toEqual(highlight);
    expect(said()).toBe(2);
    // The right-click menus offer no action on annotations, and the Appearance tab shows the element's own look
    // instead of its highlight.
    expect(ui.diagramCanvas.selectedIris()).toEqual([element]);
    expect([ofAnnotations(element), ofAnnotations(plain)]).toEqual([[], []]);
    expect([panel.appearance?.scope, root.querySelector('.look-highlight')]).toEqual(['every', null]);
    // The export draws the diagram alone, and no message mentions annotations.
    const without = await exported();
    expect([without.svg.includes('Recheck'), without.svg.includes('Plain'), without.said]).toEqual([false, true, []]);
    // Pasting while the module is off adds the copy to the diagram. The pasted annotation, the pasted line and the two
    // pasted groups are part of the diagram, so they are drawn, and one group is still inside the other. The pasted
    // element keeps its highlight in the model, but the highlight is not drawn.
    // A note of the diagram that is not copied lies where the copy of the element is pasted, and has the highest
    // drawing order in the view. The copies get drawing orders above that note's, so the canvas has no copy to bring
    // to the front.
    const front = views.addFigure!(view, { kind: 'note', text: 'Front', bounds: { ...bounds, x: 800 } });
    views.setNodeZOrder!(view, front, 5);
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    /** Returns every statement of the model as text, sorted, to compare the model before and after a step. */
    const statements = () =>
      modelQuads(store)
        .map((q) => [q.subject.value, q.predicate.value, q.object.termType, q.object.value].join(' '))
        .sort();
    /**
     * The nodes and the lines of the open view, its highest drawing order, and the statements of the model, as they
     * were before the last paste.
     */
    let before = { nodes: [] as string[], links: [] as string[], highest: 0, statements: [] as string[] };
    const keep = () => {
      const nodes = views.getNodes(view);
      before = {
        nodes: nodes.map((n) => n.nodeIri),
        links: views.getLinks(view).map((l) => l.linkIri),
        highest: Math.max(...nodes.map((n) => n.zOrder ?? 0)),
        statements: statements(),
      };
    };
    /**
     * Returns what the open view holds of the items that the last paste created: the overlay of each item, whether the
     * canvas draws the item, whether one group is inside the other, and the highlight and the fill of the element.
     */
    const pasted = () => {
      const made = views.getNodes(view).filter((n) => !before.nodes.includes(n.nodeIri));
      const [noteCopy, innerCopy, outerCopy] = ['Recheck', innerText, outerText].map((text) => made.find((n) => n.figure?.text === text));
      const marked = made.find((n) => !n.figure);
      return {
        note: [noteCopy?.overlay, noteCopy ? drawn(noteCopy.nodeIri) : undefined],
        lines: views.getLinks(view).filter((l) => !before.links.includes(l.linkIri)).map((l) => [l.overlay, drawnLine(l.linkIri)]),
        groups: [innerCopy?.overlay, outerCopy?.overlay],
        groupsDrawn: [innerCopy, outerCopy].map((group) => Boolean(group) && drawn(group!.nodeIri)),
        innerIsInOuter: Boolean(outerCopy) && innerCopy?.parentNodeIri === outerCopy?.nodeIri,
        highlight: marked?.overlayAppearances,
        fill: document.querySelector(`[data-element-iri="${marked?.elementIri}"] .la-shape-body`)?.getAttribute('fill'),
      };
    };
    /**
     * Returns the order in which the items that the last paste created are drawn. `drawingOrders` holds the drawing
     * orders of the copies, counted from the highest drawing order that the view had before the paste. The copies of
     * the diagram's note and of the element come first, then the copies of the annotation and of the two groups. The
     * copies of each of these two sets are in the order of the IRIs of their originals, because no original has a
     * drawing order.
     * `annotationsAboveElement` says whether the canvas draws the copy of the annotation and the copy of the outer
     * group above the copy of the element.
     */
    const pastedOrder = () => {
      const made = views.getNodes(view).filter((n) => !before.nodes.includes(n.nodeIri));
      const copyOf = (text: string) => made.find((n) => n.figure?.text === text);
      const marked = made.find((n) => !n.figure);
      const inOrderOfOriginals = (copies: Array<[string, typeof marked]>) => [...copies].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, copy]) => copy);
      const fromHighest = (copy: typeof marked) => (copy?.zOrder === undefined ? undefined : copy.zOrder - before.highest);
      const shapeOf = (copy: typeof marked) => (copy ? (registry().get(copy.nodeIri) ?? registry().get(copy.elementIri)) : undefined) as { parent?: { children: unknown[] } } | undefined;
      const drawnAt = (copy: typeof marked) => shapeOf(copy)?.parent?.children.indexOf(shapeOf(copy)) ?? -1;
      return {
        drawingOrders: [
          ...inOrderOfOriginals([[plain, copyOf('Plain')], [node, marked]]),
          ...inOrderOfOriginals([[note, copyOf('Recheck')], [inner, copyOf(innerText)], [outer, copyOf(outerText)]]),
        ].map(fromHighest),
        annotationsAboveElement: [copyOf('Recheck'), copyOf(outerText)].map((copy) => drawnAt(marked) >= 0 && drawnAt(copy) > drawnAt(marked)),
      };
    };
    /** Pastes the copy into the open view. Returns what the view then holds of the pasted copy. */
    const paste = async () => {
      keep();
      const canvasRoot = (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): { getRootElement(): unknown } }).get('canvas').getRootElement();
      (ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(canvasRoot) as Record<string, { action: () => void }>)['paste']!.action();
      // The copy holds five nodes: the two notes, the element and the two groups.
      await vi.waitFor(() => expect(views.getNodes(view).length).toBe(before.nodes.length + 5));
      return pasted();
    };
    /** Undoes the last paste, and checks that this one undo step leaves the model exactly as it was before the paste. */
    const unpaste = async () => {
      await ui.runCommand({ command: 'undo' });
      expect(statements()).toEqual(before.statements);
    };
    const asDiagram = {
      note: [undefined, true],
      lines: [[undefined, true]],
      groups: [undefined, undefined],
      groupsDrawn: [true, true],
      innerIsInOuter: true,
      highlight,
      fill: notationFill,
    };
    expect(await paste()).toEqual(asDiagram);
    // The copies of the annotation and of the outer group are still drawn above the copy of the element, as the two
    // originals are drawn above the element while annotations are drawn. The five copies get the five drawing orders
    // that follow the highest one in the view.
    const inFrontOfTheView = { drawingOrders: [1, 2, 3, 4, 5], annotationsAboveElement: [true, true] };
    expect(pastedOrder()).toEqual(inFrontOfTheView);
    // Undo removes every statement that the paste added, and adds none. Redo pastes into the diagram again, and not
    // into the overlay.
    await unpaste();
    await ui.runCommand({ command: 'redo' });
    expect([pasted(), pastedOrder()]).toEqual([asDiagram, inFrontOfTheView]);
    await unpaste();
    // A copy that is made while the module is off also holds the overlay's line between two copied items, although the
    // canvas does not draw that line. The paste adds the line to the diagram, like every line that is pasted while the
    // module is off, so the canvas draws the line between the two copies.
    selection().select([plain, element].map((iri) => registry().get(iri)));
    keep();
    menuOn(plain)['duplicate']!.action();
    await vi.waitFor(() => expect(views.getNodes(view).length).toBe(before.nodes.length + 2));
    expect(pasted().lines).toEqual([[undefined, true]]);
    await unpaste();
    ui.diagramCanvas.selectIris([element]);

    // The session announces the open model again after a move to another namespace, when la-gram takes a room's
    // model, and after each reconnection to a room. The notice is not shown a second time for the same model.
    app.components.eventBus.emit('model-loaded', { modelIri: model, previousModelIri: model });
    app.components.eventBus.emit('model-loaded', { modelIri: model });
    expect([said(), drawn(note)]).toEqual([2, false]);
    // If the deployment makes the module unavailable, no notice is shown, neither when the module goes off nor for a
    // model that opens. When the module is offered after all, the notice is shown for the model that is open.
    ui.setAnnotations(true);
    ui.setAnnotations(false, false);
    app.components.eventBus.emit('model-loaded', { modelIri: model });
    expect(said()).toBe(2);
    ui.setAnnotations(false);
    expect(said()).toBe(3);

    // A view that is opened in a new tab while the module is off is also drawn without its annotations.
    const second = app.session.createView('Diagram', { label: 'Second board', open: false });
    const there = views.addFigure!(second, { kind: 'note', text: 'Second note', bounds, overlay: overlay.iri });
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await ui.openInNewTab(second);
    expect(ui.panes().map((p) => [p.viewIri, p.canvas.annotatingOn(), p.shown])).toEqual([[view, false, false], [second, false, true]]);
    expect(drawn(there)).toBe(false);
    // Show the first tab and leave it again, so that it is hidden but up to date, which means not stale.
    ui.usePane(0);
    ui.usePane(1);
    expect(ui.panes().map((p) => [p.shown, p.stale])).toEqual([[false, false], [true, false]]);

    // When the module is switched on, the visible tab is drawn again with its annotations at once. The hidden tab is
    // marked stale, and is drawn again when it is shown. No further notice is shown.
    ui.setAnnotations(true);
    await toolbar.updateComplete;
    expect(ui.panes().map((p) => [p.canvas.annotatingOn(), p.stale])).toEqual([[true, true], [true, false]]);
    expect([toolbar.drawingInto, drawIn()?.value, ui.diagramCanvas.drawingTarget()]).toEqual(['', '', undefined]);
    expect(drawn(there)).toBe(true);
    ui.usePane(0);
    expect([drawn(note), drawn(plain), fill(), ui.panes()[0]!.stale]).toEqual([true, true, '#fce8e6', false]);
    ui.diagramCanvas.selectIris([element]);
    expect([ofAnnotations(element), ofAnnotations(plain)]).toEqual([['remove-highlight'], ['make-annotation', 'remove-highlight']]);
    expect(said()).toBe(3);
    // With the module on, pasting the same copy keeps the annotation, the line and the two groups in the overlay, and
    // the highlight of the pasted element is drawn.
    expect(await paste()).toEqual({ ...asDiagram, note: [overlay.iri, true], lines: [[overlay.iri, true]], groups: [overlay.iri, overlay.iri], fill: '#fce8e6' });
    await unpaste();
    // The *Annotations* switch only hides the annotations. While the module is on and the switch is off, the same copy
    // is still pasted into the overlay, and the overlay is then shown, so that nobody adds what they cannot see.
    toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown: false }, bubbles: true, composed: true }));
    expect([ui.diagramCanvas.annotatingOn(), ui.diagramCanvas.annotationsShown(), drawn(note)]).toEqual([true, false, false]);
    expect(await paste()).toEqual({ ...asDiagram, note: [overlay.iri, true], lines: [[overlay.iri, true]], groups: [overlay.iri, overlay.iri], fill: '#fce8e6' });
    expect([toolbar.annotations, localStorage.getItem('la-gram:canvas-annotations')]).toEqual([true, 'true']);
    await unpaste();
    expect(drawn(note)).toBe(true);

    // Restore the starting state for the tests that follow: one tab, one view and no overlay.
    ui.closeOtherPanes();
    views.deleteView(second);
    app.components.eventBus.emit('views-changed', {});
    ui.diagramCanvas.selectIris([]);
    ui.selectConcept(undefined);
    app.components.elementManager.deleteElement(element);
    store.removeQuads(deleteOverlayChange(store, views, overlay.iri).remove);
    store.removeQuads(views.collectNodeQuads!(view, plain));
    store.removeQuads(views.collectNodeQuads!(view, front));
    app.components.eventBus.emit('model-changed', { origin: 'test' });
    await toolbar.updateComplete;
    expect([overlaysOf(store), toolbar.hasAnnotations, ui.panes().length, toolbar.annotating]).toEqual([[], false, 1, true]);
  });

  it('shows and hides each of several overlays: a tick for each, shared by every tab, and what is added is always shown (Req 3.51)', async () => {
    const store = app.components.store;
    const views = app.components.viewManager;
    const view = app.session.activeViewIri!;
    const model = app.session.modelIri!;
    const toolbar = ui.canvasToolbar;
    const canvas = ui.diagramCanvas;
    const diagram = <T,>(name: string) => (ui.diagramCanvas.getDiagram() as unknown as { get(n: string): T }).get(name);
    const registry = () => diagram<{ get(id: string): unknown }>('elementRegistry');
    const drawn = (iri: string) => Boolean(registry().get(iri));
    const menuOn = (iri: string) => ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(registry().get(iri)) as Record<string, { action: () => void }>;
    const changed = async (origin = 'test') => {
      app.components.eventBus.emit('model-changed', { origin });
      await toolbar.updateComplete;
    };
    const press = async (shown: boolean) => {
      toolbar.dispatchEvent(new CustomEvent('annotations', { detail: { shown }, bubbles: true, composed: true }));
      await toolbar.updateComplete;
    };
    const chooseDrawIn = (target: string) => toolbar.dispatchEvent(new CustomEvent('draw-in', { detail: { target }, bubbles: true, composed: true }));
    /** Presses an item of the menu beside the switch, which stays open. */
    const tick = async (iri: string) => {
      if (!toolbar.overlaysMenuOpen) toolbar.shadowRoot!.querySelector<HTMLButtonElement>('button[data-action="overlays-menu"]')!.click();
      await toolbar.updateComplete;
      toolbar.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-overlay="${iri}"]`)!.click();
      await toolbar.updateComplete;
      expect(toolbar.overlaysMenuOpen).toBe(true);
    };
    const ticked = () => [toolbar.annotations, ...toolbar.overlays.filter((overlay) => overlay.shown).map((overlay) => overlay.name)];
    const kept = () => JSON.parse(localStorage.getItem('la-gram:canvas-annotations-hidden') ?? '[]') as string[];
    const toast = vi.mocked(script.dialogs.toast);
    /** Exports the open view as SVG, and returns what la-gram says about it. */
    const exportSays = async (): Promise<string> => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async () => {
        const body = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
        return { ok: true, blob: async () => ({ type: 'image/svg+xml', arrayBuffer: async () => body.buffer }) };
      }) as unknown as typeof fetch;
      try {
        await ui.runCommand({ command: 'export-svg' });
        return toast.mock.calls.at(-1)![0];
      } finally {
        globalThis.fetch = originalFetch;
      }
    };
    const statements = modelQuads(store).length;

    const overlay = (name: string) => {
      const made = newOverlayChange(store, model, name);
      store.addQuads(made.add);
      return made.iri;
    };
    const [workshop, sprint10, board] = [overlay('Team workshop'), overlay('Sprint 10'), overlay('Board')];
    const bounds = { x: 100, y: 5200, width: 185, height: 80 };
    const noteIn = (text: string, x: number, target?: string) =>
      views.addFigure!(view, { kind: 'note', text, bounds: { ...bounds, x }, ...(target ? { overlay: target } : {}) });
    const boardNote = noteIn('For the board', 100, board);
    const teamNote = noteIn('For the team', 400, workshop);
    const plain = noteIn('Of the diagram', 700);
    const element = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, model, { label: 'Marked' }).value;
    const node = views.addElementToView(view, element, { x: 1000, y: 5200, width: 160, height: 80 });
    views.setOverlayAppearance!(view, node, board, { fillColor: '#fce8e6' });
    await changed();
    // Listed by name, in the menu and in *Draw in*. All are shown.
    expect(toolbar.overlays.map((o) => [o.iri, o.name, o.shown])).toEqual([[board, 'Board', true], [sprint10, 'Sprint 10', true], [workshop, 'Team workshop', true]]);
    expect(toolbar.drawingTargets.map((target) => target.label)).toEqual(['Board', 'Sprint 10', 'Team workshop']);
    // An overlay that holds nothing in this view is not named.
    expect(await exportSays()).toBe('Exported the view as SVG, with the annotations "Board" and "Team workshop".');

    // One hidden, for the tab that is open and for one that opens now. The browser remembers it, and the model has
    // nothing of it.
    const before = modelQuads(store).length;
    await tick(board);
    expect([ticked(), drawn(boardNote), drawn(teamNote), kept()]).toEqual([[true, 'Sprint 10', 'Team workshop'], false, true, [board]]);
    expect(modelQuads(store).length).toBe(before);
    expect(await exportSays()).toBe('Exported the view as SVG, with the annotations "Team workshop", without "Board", which is hidden.');
    const second = app.session.createView('Diagram', { label: 'Second for overlays', open: false });
    const there = views.addFigure!(second, { kind: 'note', text: 'Also for the board', bounds, overlay: board });
    await changed();
    await ui.openInNewTab(second);
    expect(drawn(there)).toBe(false);
    // A tab that is not on the screen is drawn again when it is next shown, and only when what is shown has changed.
    ui.usePane(0);
    ui.usePane(1);
    await changed();
    expect(ui.panes().map((p) => p.stale)).toEqual([true, false]);
    ui.usePane(0);
    ui.usePane(1);
    ui.selectConcept(undefined);
    expect(ui.panes().map((p) => p.stale)).toEqual([false, false]);
    await tick(board);
    expect([drawn(there), ui.panes().map((p) => p.stale)]).toEqual([true, [true, false]]);
    ui.usePane(0);
    expect(drawn(boardNote)).toBe(true);
    ui.closeOtherPanes();
    views.deleteView(second);
    app.components.eventBus.emit('views-changed', {});

    // The switch hides all, and brings back those that were shown. The last tick cleared is the switch turned off.
    await tick(sprint10);
    await press(false);
    expect([ticked(), drawn(boardNote), drawn(teamNote)]).toEqual([[false], false, false]);
    expect(await exportSays()).toBe('Exported the view as SVG, without its annotations, which are hidden.');
    await press(true);
    expect(ticked()).toEqual([true, 'Board', 'Team workshop']);
    await tick(board);
    await tick(workshop);
    expect([ticked(), localStorage.getItem('la-gram:canvas-annotations')]).toEqual([[false], 'false']);
    // One ticked while none is shown: that one alone.
    await tick(board);
    expect(ticked()).toEqual([true, 'Board']);

    // *Draw in*: an overlay chosen is shown, and hidden again it is not drawn into any more. Hiding another one
    // changes nothing.
    chooseDrawIn(workshop);
    expect([ticked(), canvas.drawingTarget()]).toEqual([[true, 'Board', 'Team workshop'], workshop]);
    await tick(board);
    expect(canvas.drawingTarget()).toBe(workshop);
    await tick(board);
    await tick(workshop);
    expect([ticked(), canvas.drawingTarget(), toolbar.drawingInto]).toEqual([[true, 'Board'], undefined, '']);

    // *Make an annotation* and *Highlight* go to the first one shown. With none shown, the first of all is shown.
    await tick(workshop);
    await tick(board);
    menuOn(plain)['make-annotation']!.action();
    expect([views.getNode(view, plain)?.overlay, ticked()]).toEqual([workshop, [true, 'Team workshop']]);
    menuOn(plain)['make-diagram']!.action();
    await press(false);
    menuOn(plain)['make-annotation']!.action();
    expect([views.getNode(view, plain)?.overlay, ticked(), drawn(plain)]).toEqual([board, [true, 'Board'], true]);
    menuOn(plain)['make-diagram']!.action();
    await tick(workshop);
    await tick(board);
    expect(ticked()).toEqual([true, 'Team workshop']);

    // A box that a hidden overlay highlights: duplicating it does not show that overlay. A note of it pasted does.
    const count = views.getNodes(view).length;
    canvas.selectIris([element]);
    menuOn(element)['duplicate']!.action();
    await vi.waitFor(() => expect(views.getNodes(view).length).toBe(count + 1));
    expect([ticked(), views.getNodes(view).filter((n) => n.overlayAppearances?.[board]).length]).toEqual([[true, 'Team workshop'], 2]);
    await ui.runCommand({ command: 'undo' });
    await tick(board);
    diagram<{ select(shape: unknown): void }>('selection').select(registry().get(boardNote));
    menuOn(boardNote)['copy']!.action();
    await tick(board);
    expect(ticked()).toEqual([true, 'Team workshop']);
    const root = diagram<{ getRootElement(): unknown }>('canvas').getRootElement();
    (ui.diagramCanvas.contextMenuProvider.getPopupMenuEntries(root) as Record<string, { action: () => void }>)['paste']!.action();
    await vi.waitFor(() => expect(views.getNodes(view).length).toBe(count + 1));
    expect([ticked(), drawn(boardNote)]).toEqual([[true, 'Board', 'Team workshop'], true]);
    // What was pasted is selected, which is possible only for something that is drawn.
    expect(diagram<{ get(): Array<{ businessObject?: { overlay?: string } }> }>('selection').get().map((s) => s.businessObject?.overlay)).toEqual([board]);
    await ui.runCommand({ command: 'undo' });

    // The box *Highlight* of the Appearance tab names an overlay, which is then shown.
    await tick(board);
    await tick(sprint10);
    await tick(workshop);
    canvas.selectIris([element]);
    ui.propertyPanel.dispatchEvent(new CustomEvent('highlight-toggle', { detail: { on: true, overlay: workshop }, bubbles: true, composed: true }));
    expect([ticked(), views.getNode(view, node)?.overlayAppearances?.[workshop]?.fillColor]).toEqual([[true, 'Sprint 10', 'Team workshop'], '#fce8e6']);

    // Hidden, the highlight is not shown in that tab any more. The tab's list of overlays shows it again (Req 3.53).
    const tab = () => [ui.propertyPanel.appearance?.scope, ui.propertyPanel.appearance?.overlay?.name];
    expect(tab()).toEqual(['overlay', 'Team workshop']);
    await tick(workshop);
    expect([ticked(), tab()]).toEqual([[true, 'Sprint 10'], ['every', 'Sprint 10']]);
    ui.propertyPanel.dispatchEvent(new CustomEvent('highlight-overlay', { detail: { overlay: workshop }, bubbles: true, composed: true }));
    expect([ticked(), tab()]).toEqual([[true, 'Sprint 10', 'Team workshop'], ['overlay', 'Team workshop']]);

    // The overlays shown are deleted by a collaborator. The one left is hidden, so the switch is off, and pressing it
    // shows that one.
    for (const iri of [sprint10, workshop]) store.removeQuads(deleteOverlayChange(store, views, iri).remove);
    await changed('remote');
    expect([ticked(), drawn(boardNote), drawn(plain)]).toEqual([[false], false, true]);
    await press(true);
    expect([ticked(), drawn(boardNote)]).toEqual([[true, 'Board'], true]);
    // One overlay in the model: the words that need no name.
    expect(await exportSays()).toBe('Exported the view as SVG, with its annotations.');

    // The statements about the last overlay are gone, and its note is still there, as a merge can leave it. The note
    // is drawn, and the switch hides it.
    store.removeQuads(store.getQuads(nn(board), null, null));
    await changed('remote');
    expect([overlaysOf(store), toolbar.hasAnnotations, toolbar.annotations, drawn(boardNote)]).toEqual([[], true, true, true]);
    expect(await exportSays()).toBe('Exported the view as SVG, with its annotations.');
    await press(false);
    expect(drawn(boardNote)).toBe(false);
    expect(await exportSays()).toBe('Exported the view as SVG, without its annotations, which are hidden.');
    await press(true);
    // While the *Annotations* module is off, the notice says that the model has annotations.
    const said = toast.mock.calls.length;
    app.components.eventBus.emit('model-loaded', { modelIri: model });
    ui.setAnnotations(false);
    expect(toast.mock.calls.slice(said).map((call) => call[0])).toEqual([ANNOTATIONS_OFF]);
    ui.setAnnotations(true);
    canvas.selectIris([element]);
    menuOn(element)['remove-highlight']!.action();
    menuOn(boardNote)['make-diagram']!.action();
    await changed();
    expect([views.getNode(view, boardNote)?.overlay, drawn(boardNote), toolbar.hasAnnotations]).toEqual([undefined, true, false]);

    // Restore the starting state for the tests that follow.
    canvas.selectIris([]);
    ui.selectConcept(undefined);
    app.components.elementManager.deleteElement(element);
    for (const iri of [boardNote, plain]) store.removeQuads(views.collectNodeQuads!(view, iri));
    localStorage.removeItem('la-gram:canvas-annotations-hidden');
    await changed();
    expect([overlaysOf(store), modelQuads(store).length]).toEqual([[], statements]);
    expect(teamNote).toBeTruthy();
  });
});
