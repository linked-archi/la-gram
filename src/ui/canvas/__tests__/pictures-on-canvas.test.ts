// @vitest-environment jsdom

/**
 * Pictures put straight onto a diagram (Req 3.49), against the real managers and the bundled ArchiMate 4.0
 * metamodel: a rectangle with no fill and no outline that its picture fills, at the picture's size; several side by
 * side, in one undoable step; into the overlay *Draw in* names; dropped on the canvas where they are let go, while any
 * other drop is left to the window; pasted where the pointer is, while la-gram's own copy is pasted as before.
 */

import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { SparqlPaletteGenerator } from '@linked.archi/kernel/metamodel-manager/palette-generator.js';
import type { PaletteDefinition } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { ModelSession } from '@linked.archi/kernel/model-manager/model-session.js';
import { labelOf, modelNameOf, modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { CLIPBOARD_MIME } from '@linked.archi/kernel/model-manager/clipboard.js';
import { overlaysOf } from '@linked.archi/kernel/model-manager/overlays.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { EventBus } from '../../event-bus.js';
import { DiagramCanvas, PICTURE_DROP_CLASS, takenByDiagram } from '../diagram-canvas.js';
import { NEW_OVERLAY } from '../annotating.js';
import { buildClassClosure } from '../relationship-resolution.js';
import { KEPT_PICTURE_LIMIT, PICTURE_DEFAULT_SIZE } from '../../pictures.js';
import { installJsdomSvgSupport } from '../../__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const COMPONENT = `${AM4}ApplicationComponent`;
const RECTANGLE = `${NAMESPACES['arch-vis']}Rectangle`;
const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;

/** A 1×1 PNG: a picture jsdom reads, but does not decode. */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const picture = (name: string, type = 'image/png') => new File([PNG], name, { type });
/** Read, then placed and drawn: past waitFor's one second on a loaded machine. */
const placed = { timeout: 10_000 };

let base: OxigraphRdfStore;
let palette: PaletteDefinition;

beforeAll(async () => {
  base = new OxigraphRdfStore();
  const loaded = await new N3MetamodelLoader(new N3TtlParser(), base).loadBundledMetamodel();
  palette = new SparqlPaletteGenerator(base).generatePalette(loaded.metamodelIri);
}, 60_000);

afterAll(() => base.dispose());

let mounted: DiagramCanvas | undefined;
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.innerHTML = '';
  const data = modelQuads(base);
  if (data.length > 0) base.removeQuads(data);
});

/**
 * A diagram with one component, Web shop, at (0, 0), drawn in front of what has no drawing order of its own; the canvas
 * with copy and paste, telling what it says.
 */
function mount() {
  const store = new ObservableRdfStore(base);
  const elements = new OxigraphElementManager(store);
  const relationships = new OxigraphRelationshipManager(store);
  const views = new OxigraphViewManager(store);
  const session = new ModelSession(store, elements, views);
  const { modelIri, viewIri } = session.newModel({ label: 'Test' });
  const shop = elements.createElement(COMPONENT, modelIri, { label: 'Web shop' }).value;
  const shopNode = views.addElementToView(viewIri, shop, { x: 0, y: 0, width: 400, height: 300 });
  views.setNodeZOrder(viewIri, shopNode, 5);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const notices: Array<[string, string]> = [];
  const canvas = new DiagramCanvas({
    container,
    eventBus: new EventBus(),
    elementManager: elements,
    relationshipManager: relationships,
    paletteDefinition: palette,
    modelIri,
    classClosure: buildClassClosure(base),
    rdfStore: store,
    viewManager: views,
    changeStore: store,
    onNotice: (message, level) => notices.push([message, level]),
    clipboard: { source: () => ({ metamodelIris: [] }), prefixes: () => ({}) },
    describeElement: (iri) => {
      const types = store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type')).map((q) => q.object.value);
      return { typeIri: types[0], label: labelOf(store, iri), modelName: modelNameOf(store, iri) };
    },
  });
  mounted = canvas;
  canvas.showView(viewIri);
  const service = <T,>(name: string): T => (canvas.getDiagram() as unknown as { get(n: string): T }).get(name);
  const commandStack = service<{ undo(): void; redo(): void }>('commandStack');
  /** The figures of the view, as the store has them. */
  const figures = () => views.getNodes(viewIri).filter((node) => node.figure);
  return { canvas, store, views, viewIri, shopNode, container, notices, commandStack, figures };
}

/** A drag's data, as the browser gives it: the files, and as items their kinds and types. */
function transfer(files: File[], strings: string[] = []) {
  return {
    files,
    items: [...files.map((file) => ({ kind: 'file', type: file.type })), ...strings.map((type) => ({ kind: 'string', type }))],
    types: [...(files.length > 0 ? ['Files'] : []), ...strings],
    dropEffect: 'none',
    getData: () => '',
  };
}

/** A drag event over or onto `target`, with its data, where the pointer is. */
function drag(target: Element, type: 'dragover' | 'drop', data: ReturnType<typeof transfer>, at = { x: 150, y: 100 }) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y });
  Object.defineProperty(event, 'dataTransfer', { value: data });
  target.dispatchEvent(event);
  return event;
}

/** A paste on the page, the clipboard holding these files and texts. */
function paste(files: File[], texts: Record<string, string> = {}) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  const data = { ...transfer(files, Object.keys(texts)), getData: (type: string) => texts[type] ?? '' };
  Object.defineProperty(event, 'clipboardData', { value: data });
  document.dispatchEvent(event);
  return event;
}

describe('pictures put on a diagram (Req 3.49)', () => {
  it('places each as a rectangle with no fill and no outline that its picture fills, at its size, side by side, in front: one undoable step', () => {
    const f = mount();
    const made = f.canvas.placePictures(
      [
        { name: 'wide.png', uri: 'data:image/png;base64,AAAA', size: { width: 1600, height: 800 } },
        { name: 'small.png', uri: 'data:image/png;base64,BBBB', size: { width: 100, height: 50 } },
      ],
      { x: 200, y: 150 },
    );
    expect(made).toHaveLength(2);
    const [wide, small] = made.map((iri) => f.figures().find((node) => node.nodeIri === iri)!);
    expect(wide!.figure).toMatchObject({
      kind: 'shape',
      shapeType: RECTANGLE,
      fillColor: '#ffffff00',
      lineColor: '#ffffff00',
      imagePosition: 'Fill',
      image: 'data:image/png;base64,AAAA',
    });
    // No more than 320 on its longer side, its proportions kept inside the room round a picture; the small one as it is.
    expect(wide!.bounds).toEqual({ x: -23, y: 69, width: 320, height: 163 });
    expect(small!.bounds).toEqual({ x: 317, y: 122, width: 106, height: 56 });
    // In front of Web shop, which they land on; selected; drawn with their pictures.
    expect(wide!.zOrder).toBeGreaterThan(5);
    expect(f.canvas.selectedIris().sort()).toEqual([...made].sort());
    expect([...f.container.querySelectorAll('image.la-shape-image')].map((image) => image.getAttribute('data-image-position'))).toEqual([
      'Fill',
      'Fill',
    ]);

    f.commandStack.undo();
    expect(f.figures()).toEqual([]);
    f.commandStack.redo();
    expect(f.figures().map((node) => node.nodeIri).sort()).toEqual([...made].sort());
  });

  it('places a picture whose size is not known at the default size, in sight', () => {
    const f = mount();
    const [made] = f.canvas.placePictures([{ name: 'drawing.svg', uri: 'data:image/svg+xml;base64,AAAA' }]);
    expect(f.figures().find((node) => node.nodeIri === made)!.bounds).toMatchObject(PICTURE_DEFAULT_SIZE);
  });

  it('places it in the overlay Draw in names, made in the same step where the model has none (AL-1, AL-15)', () => {
    const f = mount();
    f.canvas.setDrawingInto(NEW_OVERLAY);
    const [made] = f.canvas.placePictures([{ name: 'a.png', uri: 'data:image/png;base64,AAAA', size: { width: 10, height: 10 } }]);
    const [overlay] = overlaysOf(f.store);
    expect(overlay).toBeDefined();
    expect(f.figures().find((node) => node.nodeIri === made)!.overlay).toBe(overlay!.iri);
    f.commandStack.undo();
    expect(overlaysOf(f.store)).toEqual([]);
    expect(f.figures()).toEqual([]);
  });

  it('takes pictures dropped on the diagram where they are let go, and leaves any other drop to the window (Req 1.15)', async () => {
    const f = mount();
    const host = f.container;
    const over = drag(host, 'dragover', transfer([picture('a.png'), picture('b.jpg', 'image/jpeg')]));
    expect([over.defaultPrevented, takenByDiagram(over)]).toEqual([true, true]);
    expect(host.classList.contains(PICTURE_DROP_CLASS)).toBe(true);

    // A metamodel's file with them, or a folder (an item with no type): the window's to upload.
    for (const files of [[picture('a.png'), new File(['@prefix x: <urn:x#> .'], 'model.ttl', { type: 'text/turtle' })], [new File([], 'icons')]]) {
      const other = drag(host, 'dragover', transfer(files));
      expect([other.defaultPrevented, takenByDiagram(other)]).toEqual([false, false]);
      expect(host.classList.contains(PICTURE_DROP_CLASS)).toBe(false);
      const left = drag(host, 'drop', transfer(files));
      expect([left.defaultPrevented, takenByDiagram(left)]).toEqual([false, false]);
    }
    // A picture dragged from a web page brings its address and its markup along: still the canvas's.
    expect(drag(host, 'dragover', transfer([picture('a.png')], ['text/uri-list', 'text/html'])).defaultPrevented).toBe(true);

    const dropped = drag(host, 'drop', transfer([picture('a.png'), picture('b.png')]));
    expect([dropped.defaultPrevented, takenByDiagram(dropped)]).toEqual([true, true]);
    expect(host.classList.contains(PICTURE_DROP_CLASS)).toBe(false);
    await vi.waitFor(() => expect(f.figures()).toHaveLength(2), placed);
    expect(f.figures().every((node) => node.figure?.image?.startsWith('data:image/png;base64,'))).toBe(true);
    expect(f.notices).toEqual([]);
  });

  it('takes pictures pasted where the pointer is, and leaves la-gram’s own copy to the clipboard', async () => {
    const f = mount();
    f.container.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 500, clientY: 400 }));
    expect(paste([picture('screenshot.png')]).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(f.figures()).toHaveLength(1), placed);
    const at = f.figures()[0]!.bounds;
    expect({ x: at.x + at.width / 2, y: at.y + at.height / 2 }).toEqual({ x: 500, y: 400 });

    // Copied in la-gram, with a picture of it beside: la-gram's copy, which the clipboard pastes or refuses.
    const own = paste([picture('copy.png')], { [CLIPBOARD_MIME]: '{"not":"a fragment"}' });
    expect(own.defaultPrevented).toBe(false);
    // Text alone: no picture.
    expect(paste([], { 'text/plain': 'hello' }).defaultPrevented).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(f.figures()).toHaveLength(1);
  });

  it('says what it did not put on the diagram, and why', async () => {
    const f = mount();
    const big = new File([new Uint8Array(KEPT_PICTURE_LIMIT + 1)], 'huge.png', { type: 'image/png' });
    const text = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const made = await f.canvas.placePictureFiles([picture('a.png'), big, text]);
    expect(made).toHaveLength(1);
    // jsdom decodes no picture, so cannot make one smaller.
    expect(f.notices).toEqual([
      [
        `2 files not put on the diagram: huge.png is over ${KEPT_PICTURE_LIMIT / 1024} KB and could not be made small enough to keep in the model; notes.txt is not a picture.`,
        'warning',
      ],
    ]);
  });
});
