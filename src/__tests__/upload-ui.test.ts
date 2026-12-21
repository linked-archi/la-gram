// @vitest-environment jsdom

/**
 * *Metamodels › Upload metamodel or asset files…*, a drop on the window, the menu's *Uploaded* section, *Show loaded
 * assets…* and *Forget uploaded files…* (Req 1.15–1.18), on the real `createApp()` mounted by `mountUi()`.
 */
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs } from '../ui/dialogs.js';
import type { UploadEntry } from '../upload/upload-files.js';
import { MemoryUploadStore } from '../upload/upload-store.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const ACME = 'https://acme.example/ea/metamodel#Acme';
const PREFIXES = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix owl: <http://www.w3.org/2002/07/owl#> .
  @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
`;
const entry = (path: string, text: string): UploadEntry => ({ path, file: new Blob([text]) });
const acmeFolder = (): UploadEntry[] => [
  entry('acme/metamodel.ttl', `${PREFIXES}
    <https://acme.example/ea/metamodel#> a owl:Ontology .
    <${ACME}> a arch:Metamodel ; skos:prefLabel "Acme Metamodel"@en ; arch:modelConcepts <https://acme.example/ea/onto#> .`),
  entry('acme/onto.ttl', `${PREFIXES}
    <https://acme.example/ea/onto> a owl:Ontology .
    <https://acme.example/ea/onto#Actor> a owl:Class ; rdfs:subClassOf arch:Element ; rdfs:label "Actor"@en .`),
];

let app: App;
let ui: MountedUi;
let root: HTMLElement;
let uploads: Array<UploadEntry[] | null>;
const toasts: string[] = [];
const infos: string[][] = [];
const confirms: string[] = [];

beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });
  uploads = [];
  const dialogs: Dialogs = {
    prompt: vi.fn(async () => null),
    form: vi.fn(async () => null),
    confirm: vi.fn(async (title: string) => (confirms.push(title), true)),
    choose: vi.fn(async () => null),
    info: vi.fn(async (_title: string, lines: string[]) => void infos.push(lines)),
    upload: vi.fn(async () => uploads.shift() ?? null),
    toast: vi.fn((message: string) => void toasts.push(message)),
  };
  root = document.createElement('div');
  document.body.append(root);
  ui = mountUi(app, root, { dialogs });
  app.announceLoadedMetamodel();
}, 60_000);

afterAll(() => ui.dispose());

/** A drop of these files on the window, as a browser without the entries API hands it: out of a shadow root too. */
function dropFiles(target: HTMLElement, files: File[]): void {
  const transfer = { types: ['Files'], items: [], files };
  for (const type of ['dragover', 'drop']) {
    const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    target.dispatchEvent(event);
  }
}

describe('uploading several files or a folder', () => {
  it('uploads through the menu\'s dialog, and offers the uploaded metamodel under Uploaded', async () => {
    uploads.push(acmeFolder());

    await ui.runCommand({ command: 'upload-asset' });

    expect(toasts.at(-1)).toBe('Loaded Acme Metamodel from 2 files.');
    expect(ui.appToolbar.loadedMetamodels.map((m) => m.label)).toContain('Acme Metamodel');
    expect(ui.appToolbar.uploadedMetamodels).toEqual([{ iri: ACME, label: 'Acme Metamodel' }]);
    expect(ui.appToolbar.hasUploads).toBe(true);
  });

  it('shows an uploaded document with its file, and lists the uploaded files', async () => {
    await ui.runCommand({ command: 'show-assets' });

    const lines = infos.at(-1) ?? [];
    expect(lines).toContain('   loaded         ontology https://acme.example/ea/onto (uploaded: acme/onto.ttl) · 4 triples');
    expect(lines.slice(lines.indexOf('■ Uploaded'))).toEqual([
      '■ Uploaded',
      '   acme/metamodel.ttl → https://acme.example/ea/metamodel#',
      '   acme/onto.ttl → https://acme.example/ea/onto',
    ]);
  });

  it('takes files dropped on the window', async () => {
    const shapes = new File(
      [`${PREFIXES} @prefix sh: <http://www.w3.org/ns/shacl#> .
        <https://acme.example/shapes#> a owl:Ontology . <https://acme.example/shapes#S> a sh:NodeShape .`],
      'acme-shapes.ttl',
    );
    const before = toasts.length;

    dropFiles(root, [shapes]);
    // The file read, parsed and loaded before the toast: past waitFor's one second on a slow machine.
    await vi.waitFor(() => expect(toasts.length).toBeGreaterThan(before), { timeout: 10_000 });

    expect(toasts.at(-1)).toBe('Added 1 document.');
    expect(app.uploads.files().map((f) => f.path)).toContain('acme-shapes.ttl');
  });

  it('forgets the uploaded files after asking; what is loaded stays loaded', async () => {
    await ui.runCommand({ command: 'forget-uploads' });

    expect(confirms.at(-1)).toBe('Forget uploaded files');
    expect(toasts.at(-1)).toBe('The uploaded files are forgotten.');
    expect(ui.appToolbar.uploadedMetamodels).toEqual([]);
    expect(ui.appToolbar.hasUploads).toBe(false);
    expect(ui.appToolbar.loadedMetamodels.map((m) => m.label)).toContain('Acme Metamodel');
  });
});

describe('pictures on the diagram (Req 3.49)', () => {
  /** A 1×1 PNG. */
  const png = (name: string) =>
    new File(
      [Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))],
      name,
      { type: 'image/png' },
    );
  const figures = () => app.components.viewManager.getNodes(app.session.activeViewIri!).filter((node) => node.figure);
  // Read, then placed and drawn through the whole app, the first time cold: past waitFor's one second on a loaded
  // machine, as an upload is.
  const placed = { timeout: 10_000 };

  it('places pictures dropped on the diagram on it, and uploads none of them; a model’s file dropped there is uploaded', async () => {
    const before = figures().length;
    const uploaded = app.uploads.files().length;
    const toasted = toasts.length;
    const transfer = { types: ['Files'], items: [{ kind: 'file', type: 'image/png' }], files: [png('logo.png')] };
    // Over the window first, which shows it takes files; then over the diagram, which shows it takes these.
    const over = new Event('dragover', { bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(over, 'dataTransfer', { value: transfer });
    ui.appToolbar.dispatchEvent(over);
    expect(root.classList.contains('la-drop-target')).toBe(true);
    for (const type of ['dragover', 'drop']) {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
      Object.defineProperty(event, 'dataTransfer', { value: transfer });
      ui.canvasHost.dispatchEvent(event);
      expect(root.classList.contains('la-drop-target')).toBe(false);
      expect(ui.canvasHost.classList.contains('la-picture-drop')).toBe(type === 'dragover');
    }
    await vi.waitFor(() => expect(figures()).toHaveLength(before + 1), placed);
    expect(figures().some((node) => node.figure?.image?.startsWith('data:image/png;base64,'))).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.uploads.files()).toHaveLength(uploaded);
    expect(toasts.length).toBe(toasted);

    const shapes = new File(
      [`${PREFIXES} @prefix sh: <http://www.w3.org/ns/shacl#> .
        <https://acme.example/more-shapes#> a owl:Ontology . <https://acme.example/more-shapes#S> a sh:NodeShape .`],
      'more-shapes.ttl',
    );
    dropFiles(ui.canvasHost, [shapes]);
    await vi.waitFor(() => expect(toasts.length).toBeGreaterThan(toasted), { timeout: 10_000 });
    expect(app.uploads.files().map((f) => f.path)).toContain('more-shapes.ttl');
  });

  it('places the pictures chosen with the Shapes row’s Picture…, after the highlighter', async () => {
    ui.canvasToolbar.figuresOpen = true;
    await ui.canvasToolbar.updateComplete;
    const row = [...ui.canvasToolbar.shadowRoot!.querySelectorAll<HTMLElement>('.figures button')].map((button) => button.dataset.figure);
    expect(row.slice(row.indexOf('Highlighter'), row.indexOf('Highlighter') + 2)).toEqual(['Highlighter', 'Picture']);
    const input = ui.canvasToolbar.shadowRoot!.querySelector<HTMLInputElement>('input.picture-files')!;
    expect([input.accept, input.multiple]).toEqual(['image/*', true]);
    const before = figures().length;
    Object.defineProperty(input, 'files', { value: [png('a.png'), png('b.png')], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(figures()).toHaveLength(before + 2), placed);
    expect(ui.diagramCanvas.selectedIris()).toHaveLength(2);
  });
});
