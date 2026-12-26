/**
 * Copy and paste on the canvas (`canvas-clipboard.ts`, Req 3.22): the copy, cut and paste
 * events, the forced modes, duplicate, where a paste goes, and what it says.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, type RdfDiff } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { CLIPBOARD_MIME, copyFromView, writeFragment, type ClipboardFragment, type PasteResult } from '@linked.archi/kernel/model-manager/clipboard.js';
import { IRI, T, langLiteral, nn, numberOf, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { newOverlayChange, overlaysOf } from '@linked.archi/kernel/model-manager/overlays.js';
import { CanvasClipboard, PASTE_STEP, pasteMessage, type CanvasClipboardHost } from '../canvas-clipboard.js';
import { asPartOfDiagram } from '../annotating.js';
import { inFront } from '../rdf-ordering.js';

const MODEL = 'https://model.example.com/m/model';
const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const COMPONENT = `${AM4}ApplicationComponent`;
const box = (x: number, y: number) => ({ x, y, width: 120, height: 55 });

/** A clipboard event's data, as the browser gives it. */
class FakeData {
  readonly items = new Map<string, string>();
  setData(type: string, value: string): void {
    this.items.set(type, value);
  }
  getData(type: string): string {
    return this.items.get(type) ?? '';
  }
}
function clipboardEvent(data = new FakeData(), path: unknown[] = []) {
  return { clipboardData: data, composedPath: () => path, preventDefault: vi.fn() } as unknown as ClipboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

let store: ObservableRdfStore;
let views: OxigraphViewManager;
let elements: OxigraphElementManager;
let relationships: OxigraphRelationshipManager;
let a: string, b: string, rel: string, v1: string, v2: string;
let open: string;
let selected: string[];
let pointer: { x: number; y: number } | undefined;
let host: CanvasClipboardHost & { notices: Array<[string, string]>; selectedNow: string[]; removed: number };
let clipboard: CanvasClipboard;

const nodeOf = (view: string, element: string) => views.getNodes(view).find((n) => n.elementIri === element)!.nodeIri;

beforeEach(() => {
  store = new ObservableRdfStore(new OxigraphRdfStore());
  elements = new OxigraphElementManager(store);
  relationships = new OxigraphRelationshipManager(store);
  views = new OxigraphViewManager(store);
  a = elements.createElement(COMPONENT, MODEL, { label: 'A' }).value;
  b = elements.createElement(COMPONENT, MODEL, { label: 'B' }).value;
  store.addQuads([triple(nn(a), nn(NAMESPACES.dcterms + 'identifier'), DataFactory.literal('APP-1') as unknown as NamedNode)]);
  rel = relationships.createQualifiedRelationship({ typeIri: `${AM4}Serving`, predicateIri: `${AM4}serves`, sourceIri: a, targetIri: b, modelIri: MODEL }).iri;
  v1 = views.createView('Diagram', undefined, { modelIri: MODEL }).value;
  v2 = views.createView('Diagram', undefined, { modelIri: MODEL }).value;
  views.addElementToView(v1, a, box(100, 100));
  views.addElementToView(v1, b, box(300, 100));
  views.addRelationshipToView(v1, rel);
  open = v1;
  selected = [nodeOf(v1, a), nodeOf(v1, b)];
  pointer = undefined;
  host = {
    notices: [],
    selectedNow: [],
    removed: 0,
    target: () => ({ viewIri: open, modelIri: MODEL, deps: { store, elements, relationships, views } }),
    selectedPlacements: () => selected,
    pointer: () => pointer,
    record: (apply) => {
      apply();
      return true;
    },
    selectPlacements: (iris) => {
      host.selectedNow = [...iris];
    },
    removeSelectionFromView: () => {
      host.removed++;
    },
    notice: (message, level) => {
      host.notices.push([message, level]);
    },
  };
  clipboard = new CanvasClipboard(host, {
    source: () => ({ metamodelIris: [], version: '0.2.0' }),
    prefixes: () => ({ am4: AM4, skos: NAMESPACES.skos }),
  });
});

describe('copy and cut', () => {
  it("writes la-gram's copy and its Turtle to the copy event, and keeps it in the window", () => {
    const event = clipboardEvent();
    clipboard.onCopyEvent(event);
    expect(event.preventDefault).toHaveBeenCalled();
    const data = event.clipboardData as unknown as FakeData;
    expect(JSON.parse(data.getData(CLIPBOARD_MIME)).concepts).toHaveLength(3);
    expect(() => new Parser({ format: 'text/turtle' }).parse(data.getData('text/plain'))).not.toThrow();
    expect(data.getData('text/plain')).toContain('am4:ApplicationComponent');
    expect(clipboard.canPaste()).toBe(true);
  });

  it('leaves a text field its own copy, and copies nothing with nothing selected', () => {
    const fromField = clipboardEvent(new FakeData(), [{ tagName: 'INPUT' }]);
    clipboard.onCopyEvent(fromField);
    expect(fromField.preventDefault).not.toHaveBeenCalled();
    selected = [];
    const nothing = clipboardEvent();
    clipboard.onCopyEvent(nothing);
    expect(nothing.preventDefault).not.toHaveBeenCalled();
    expect(clipboard.canPaste()).toBe(false);
  });

  it('cut copies, then removes the selection from the view', () => {
    clipboard.onCopyEvent(clipboardEvent(), true);
    expect(host.removed).toBe(1);
    expect(clipboard.canPaste()).toBe(true);
  });

  it('from a menu, kept in the window where the browser fires no copy event', () => {
    expect(clipboard.copyFromMenu()).toBe(true);
    expect(clipboard.canPaste()).toBe(true);
  });

  it('a cut that the lock refuses removes nothing and copies nothing, and a menu asks the lock once (Req 7.9)', () => {
    let asked = 0;
    host.refusesRemoval = () => {
      asked++;
      return true;
    };
    const event = clipboardEvent();
    clipboard.onCopyEvent(event, true);
    expect(host.removed).toBe(0);
    expect((event.clipboardData as unknown as FakeData).items.size).toBe(0);
    expect(clipboard.canPaste()).toBe(false);
    // The event counts as handled, so that the menu's Cut does not cut a second time.
    expect(event.preventDefault).toHaveBeenCalled();
    asked = 0;
    expect(clipboard.copyFromMenu(true)).toBe(true);
    expect(asked).toBe(1);
    expect(host.removed).toBe(0);
    expect(clipboard.canPaste()).toBe(false);
    // The lock does not hold a copy.
    expect(clipboard.copyFromMenu()).toBe(true);
    expect(clipboard.canPaste()).toBe(true);
    expect(asked).toBe(1);
  });
});

describe('paste', () => {
  it('a paste event with la-gram\'s copy pastes it by the context: the same elements into another view', async () => {
    const source = { modelIri: MODEL, viewIri: v1, metamodelIris: [] };
    const data = new FakeData();
    data.setData(CLIPBOARD_MIME, writeFragment(copyFromView(store, views, source, selected)));
    open = v2;
    const event = clipboardEvent(data);
    clipboard.onPasteEvent(event);
    expect(event.preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(host.notices).toHaveLength(1));
    expect(host.notices[0]).toEqual(['Placed 2 elements and 1 relationship again.', 'info']);
    expect(views.getNodes(v2)).toHaveLength(2);
    expect(host.selectedNow).toHaveLength(3);
  });

  it('a paste event with anything else is left alone', () => {
    const data = new FakeData();
    data.setData('text/plain', 'some text');
    const event = clipboardEvent(data);
    clipboard.onPasteEvent(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('pasted again and again away from the pointer: 20 px further each time; at the pointer when it is over the diagram', async () => {
    clipboard.copy();
    open = v2;
    await clipboard.paste('copies');
    await clipboard.paste('copies');
    const xs = views.getNodes(v2).map((n) => n.bounds.x).sort((p, q) => p - q);
    expect(xs).toEqual([100 + PASTE_STEP, 100 + 2 * PASTE_STEP, 300 + PASTE_STEP, 300 + 2 * PASTE_STEP]);
    pointer = { x: 700, y: 500 };
    const result = (await clipboard.paste('copies'))!;
    const placed = views.getNodes(v2).filter((n) => result.nodes.includes(n.nodeIri));
    expect(Math.min(...placed.map((n) => n.bounds.x))).toBe(700);
  });

  it('the forced modes: copies into another view, references into this one', async () => {
    clipboard.copy();
    open = v2;
    expect((await clipboard.paste('copies'))!.elementsCopied).toBe(2);
    open = v1;
    expect((await clipboard.paste('references'))!.mode).toBe('references');
    expect(views.getNodes(v1).filter((n) => n.elementIri === a)).toHaveLength(2);
  });

  it('says there is nothing to paste before anything is copied', async () => {
    expect(await clipboard.paste('auto')).toBeUndefined();
    expect(host.notices[0][0]).toMatch(/^Nothing to paste/);
  });
});

describe('duplicate', () => {
  it('copies in this view, 20 px right and down, leaving the clipboard as it was', async () => {
    const result = (await clipboard.duplicate())!;
    expect(result).toMatchObject({ mode: 'copies', elementsCopied: 2, relationshipsCopied: 1 });
    const copyOfA = views.getNodes(v1).find((n) => n.elementIri === result.copied.get(a))!;
    expect(copyOfA.bounds).toMatchObject({ x: 100 + PASTE_STEP, y: 100 + PASTE_STEP });
    expect(clipboard.canPaste()).toBe(false);
    // The identifier a source gave A is A's alone: not the copy's, and not counted as a property left out.
    expect(store.getQuads(nn(a), nn(NAMESPACES.dcterms + 'identifier'), null)).toHaveLength(1);
    expect(store.getQuads(nn(result.copied.get(a)!), nn(NAMESPACES.dcterms + 'identifier'), null)).toHaveLength(0);
    expect(host.notices[0]).toEqual(['Pasted 2 new elements and 1 new relationship.', 'info']);
  });

  it('says how many properties the copies leave out', async () => {
    store.addQuads([triple(nn(b), nn(NAMESPACES.dcterms + 'description'), DataFactory.literal('Takes the orders') as unknown as NamedNode)]);
    await clipboard.duplicate();
    expect(host.notices[0]).toEqual(['Pasted 2 new elements and 1 new relationship; 1 property left out.', 'info']);
  });

  it('puts what it pasted in front of what it overlaps, in the same recorded step (drawing order, DO-4)', async () => {
    const steps: string[] = [];
    const placed: string[][] = [];
    const ordering = new CanvasClipboard(
      {
        ...host,
        record: (apply) => {
          steps.push('record');
          apply();
          steps.push('recorded');
          return true;
        },
        placeInFront: (nodes) => {
          steps.push('in front');
          placed.push([...nodes]);
        },
      },
      { source: () => ({ metamodelIris: [] }), prefixes: () => ({}) },
    );
    const result = (await ordering.duplicate())!;
    expect(steps).toEqual(['record', 'in front', 'recorded']);
    expect(placed).toEqual([result.nodes]);
  });
});

describe('into another model', () => {
  it('asks about types no metamodel defines, and pastes nothing when the question is cancelled', async () => {
    const other = 'https://model.example.com/n/model';
    const otherView = views.createView('Diagram', undefined, { modelIri: other }).value;
    const ask = vi.fn(async () => null);
    const asking = new CanvasClipboard({ ...host, target: () => ({ viewIri: otherView, modelIri: other, deps: { store, elements, relationships, views } }) }, {
      source: () => ({ metamodelIris: [] }),
      prefixes: () => ({}),
      chooseUnknownTypes: ask,
    });
    const data = new FakeData();
    data.setData(CLIPBOARD_MIME, writeFragment(copyFromView(store, views, { modelIri: MODEL, viewIri: v1, metamodelIris: [] }, selected)));
    asking.onPasteEvent(clipboardEvent(data));
    await vi.waitFor(() => expect(ask).toHaveBeenCalledWith([COMPONENT]));
    expect(views.getNodes(otherView)).toEqual([]);
  });
});

describe('what a paste says', () => {
  const result = (over: Partial<PasteResult>): PasteResult => ({
    mode: 'copies',
    referencesImpossible: false,
    copied: new Map(),
    elementsCopied: 0,
    relationshipsCopied: 0,
    elementsPlaced: 0,
    relationshipsPlaced: 0,
    nodes: [],
    links: [],
    propertiesLeftOut: 0,
    notes: [],
    ...over,
  });

  it('what was pasted or placed, and what was left out or pasted otherwise, as a warning', () => {
    expect(pasteMessage(result({ elementsPlaced: 5, relationshipsPlaced: 4, nodes: ['1', '2', '3', '4', '5'], propertiesLeftOut: 3 }))).toEqual({
      message: 'Pasted 5 new elements and 4 new relationships; 3 properties left out.',
      warning: false,
    });
    expect(pasteMessage(result({ mode: 'references', elementsPlaced: 1, nodes: ['1', 'f'] })).message).toBe('Placed 1 element and 1 figure again.');
    const leftOut = pasteMessage(
      result({ elementsPlaced: 1, nodes: ['1'], referencesImpossible: true, notes: [{ iri: 'x', reason: 'not-permitted' }, { iri: 'y', reason: 'unknown-type' }] }),
    );
    expect(leftOut.warning).toBe(true);
    expect(leftOut.message).toBe(
      "Pasted 1 new element; copied from another model, so pasted as new; 2 left out: not permitted here; of types this model's metamodels do not define.",
    );
    expect(pasteMessage(result({})).message).toBe('Nothing pasted.');
  });
});

describe('the copy keeps a concept\'s names', () => {
  it('in every language', async () => {
    store.addQuads([triple(nn(a), T.prefLabel, langLiteral('A-fr', 'fr'))]);
    selected = [nodeOf(v1, a)];
    const result = (await clipboard.duplicate())!;
    expect(store.getQuads(nn(result.copied.get(a)!), T.prefLabel, null).map((q) => q.object.value).sort()).toEqual(['A', 'A-fr']);
  });
});

describe('from the model tree (Req 10.17)', () => {
  it('copies the concepts chosen and pastes them in sight, each at its notation\'s size, with the relationship between them', async () => {
    const sized = new CanvasClipboard(
      { ...host, sizeOf: () => ({ width: 150, height: 70 }), viewport: () => ({ x: 1000, y: 800, width: 900, height: 600 }) },
      { source: () => ({ metamodelIris: [] }), prefixes: () => ({}) },
    );
    const data = new FakeData();
    expect(sized.copyConcepts([a, b], data as unknown as DataTransfer)).toBe(true);
    expect(JSON.parse(data.getData(CLIPBOARD_MIME)).nodes).toEqual([]);
    open = v2;
    const result = (await sized.paste('auto'))!;
    expect(result).toMatchObject({ mode: 'references', elementsPlaced: 2, relationshipsPlaced: 1 });
    const bounds = views.getNodes(v2).map((n) => n.bounds).sort((p, q) => p.x - q.x);
    expect(bounds[0]).toEqual({ x: 1000 + 3 * PASTE_STEP, y: 800 + 3 * PASTE_STEP, width: 150, height: 70 });
  });

  it("the tree's Copy goes through the copy event when the browser fires one, whatever has the focus", () => {
    const tree = new CanvasClipboard(host, { source: () => ({ metamodelIris: [] }), prefixes: () => ({}) });
    const event = clipboardEvent();
    const execCommand = vi.fn(() => {
      expect(tree.copyingConcepts()).toBe(true);
      tree.onCopyEvent(event);
      return true;
    });
    const doc = globalThis.document as unknown;
    (globalThis as { document?: unknown }).document = { execCommand };
    try {
      expect(tree.copyConceptsFromMenu([a])).toBe(true);
    } finally {
      (globalThis as { document?: unknown }).document = doc;
    }
    expect(event.preventDefault).toHaveBeenCalled();
    expect(JSON.parse((event.clipboardData as unknown as FakeData).getData(CLIPBOARD_MIME)).concepts).toEqual([a]);
    expect(tree.copyingConcepts()).toBe(false);
  });
});

describe('annotations (AL-9)', () => {
  /** A note of the overlay *Board* in the first view, its line to A; both selected with A. */
  const annotate = () => {
    const overlay = newOverlayChange(store, MODEL, 'Board');
    store.addQuads(overlay.add);
    const note = views.addFigure(v1, { kind: 'note', text: 'Ask about cost', bounds: box(100, 300), overlay: overlay.iri });
    views.addConnector(v1, { sourceNodeIri: note, targetNodeIri: nodeOf(v1, a) });
    selected = [note, nodeOf(v1, a)];
    return overlay.iri;
  };

  it('pasted into another view of the model, an annotation is one there too, with its line', async () => {
    const overlay = annotate();
    expect(clipboard.copyFromMenu()).toBe(true);
    open = v2;
    await clipboard.paste('auto');
    const note = views.getNodes(v2).find((n) => n.figure?.kind === 'note');
    expect(note).toMatchObject({ overlay, figure: { text: 'Ask about cost' } });
    expect(views.getLinks(v2).filter((l) => l.connector).map((l) => l.overlay)).toEqual([overlay]);
    // The first view's as it was.
    expect(views.getNodes(v1).filter((n) => n.overlay)).toHaveLength(1);
  });

  it('duplicated in its own view, an annotation is copied into its overlay, with its line', async () => {
    const overlay = annotate();
    await clipboard.duplicate();
    const notes = views.getNodes(v1).filter((n) => n.figure?.kind === 'note');
    expect(notes.map((n) => n.overlay)).toEqual([overlay, overlay]);
    expect(views.getLinks(v1).filter((l) => l.connector).map((l) => l.overlay)).toEqual([overlay, overlay]);
  });

  it('pasted into a model that has not the overlay, it is part of that diagram, and no overlay is made there', async () => {
    annotate();
    expect(clipboard.copyFromMenu()).toBe(true);
    const otherStore = new ObservableRdfStore(new OxigraphRdfStore());
    const other = 'https://model.example.com/n/model';
    const otherDeps = {
      store: otherStore,
      elements: new OxigraphElementManager(otherStore),
      relationships: new OxigraphRelationshipManager(otherStore),
      views: new OxigraphViewManager(otherStore),
    };
    const otherView = otherDeps.views.createView('Diagram', undefined, { modelIri: other }).value;
    const into = new CanvasClipboard(
      { ...host, target: () => ({ viewIri: otherView, modelIri: other, deps: otherDeps }) },
      { source: () => ({ metamodelIris: [] }), prefixes: () => ({}), chooseUnknownTypes: async (types) => Object.fromEntries(types.map((t) => [t, t])) },
    );
    // The copy as the browser carries it from one window to the other.
    const data = new FakeData();
    clipboard.onCopyEvent(clipboardEvent(data));
    into.onPasteEvent(clipboardEvent(data));
    await vi.waitFor(() => expect(otherDeps.views.getNodes(otherView).some((n) => n.figure?.kind === 'note')).toBe(true));
    const note = otherDeps.views.getNodes(otherView).find((n) => n.figure?.kind === 'note');
    expect(note?.overlay).toBeUndefined();
    expect(otherDeps.views.getLinks(otherView).filter((l) => l.connector).map((l) => l.overlay)).toEqual([undefined]);
    expect(overlaysOf(otherStore)).toEqual([]);
  });

  it('pastes the copy that the host gives in place of the copied one; the copy that asPartOfDiagram gives is pasted as part of the diagram with its highlight kept, and undoing that paste leaves the store as it was before (Req 3.50)', async () => {
    const overlay = annotate();
    const note = selected[0]!;
    // A has a drawing order, and the note and the groups have none. The note is still drawn above A in the first view,
    // because the note is an annotation.
    views.setNodeZOrder(v1, nodeOf(v1, a), 3);
    // A highlight over A, and two groups of the overlay, one inside the other. The inner group is the one whose IRI
    // sorts first. A copy lists its nodes by IRI, so a paste makes the inner group before the group that holds it,
    // and the inner group has to stay inside that group.
    const highlight = { fillColor: '#fce8e6' };
    views.setOverlayAppearance(v1, nodeOf(v1, a), overlay, highlight);
    const groups = [
      views.addFigure(v1, { kind: 'group', text: 'First', bounds: box(500, 300), overlay }),
      views.addFigure(v1, { kind: 'group', text: 'Second', bounds: box(500, 300), overlay }),
    ];
    const [inner, outer] = [...groups].sort() as [string, string];
    const [innerText, outerText] = inner === groups[0] ? ['First', 'Second'] : ['Second', 'First'];
    views.setNodeParent(v1, inner, outer);
    selected = [note, nodeOf(v1, a), outer];
    expect(clipboard.copyFromMenu()).toBe(true);
    /** Returns every statement in the store as text, sorted, to compare the store before and after a step. */
    const statements = () =>
      store
        .getQuads(null, null, null, null)
        .map((q) => [q.subject.value, q.predicate.value, q.object.termType, q.object.value, q.graph.value].join(' '))
        .sort();
    // Keep each paste as an undo step keeps it: the statements that the step added and those that it removed.
    const steps: RdfDiff[] = [];
    host.record = (apply) => {
      steps.push(store.record(apply));
      return true;
    };
    /** Returns what the second view holds of the pasted copy. */
    const pasted = () => {
      const nodes = views.getNodes(v2);
      const group = (text: string) => nodes.find((n) => n.figure?.kind === 'group' && n.figure.text === text);
      return {
        note: nodes.find((n) => n.figure?.kind === 'note')?.overlay,
        lines: views.getLinks(v2).filter((l) => l.connector).map((l) => l.overlay),
        groups: [group(innerText)?.overlay, group(outerText)?.overlay],
        innerIsInOuter: Boolean(group(outerText)) && group(innerText)?.parentNodeIri === group(outerText)?.nodeIri,
        highlights: nodes.find((n) => n.elementIri === a)?.overlayAppearances,
        // The drawing orders of A, then of the note and the two groups in the order of their IRIs in the first view.
        drawingOrders: [
          nodes.find((n) => n.elementIri === a)?.zOrder,
          ...[note, inner, outer]
            .sort()
            .map((iri) => (iri === note ? nodes.find((n) => n.figure?.kind === 'note') : group(iri === inner ? innerText : outerText))?.zOrder),
        ],
      };
    };
    open = v2;
    const before = statements();

    // The canvas gives this copy while the Annotations module is off. The note, its line and the two groups are pasted
    // as part of the diagram, one group still inside the other. The highlight over A stays a highlight of the overlay.
    // The test gives 7 as the highest drawing order in the view that is pasted into. A gets the drawing order 8. The
    // note and the two groups get the three that follow, in the order of their IRIs in the first view, because none of
    // them has a drawing order there. So the note and the outer group are still drawn above A.
    host.toPaste = (fragment) => asPartOfDiagram(fragment, [{ zOrder: 7 }]);
    await clipboard.paste('auto');
    const asDiagram = {
      note: undefined,
      lines: [undefined],
      groups: [undefined, undefined],
      innerIsInOuter: true,
      highlights: { [overlay]: highlight },
      drawingOrders: [8, 9, 10, 11],
    };
    expect(pasted()).toEqual(asDiagram);
    // Undo removes every statement that the paste added, and adds none. Redo pastes into the diagram again.
    store.applyDiff(steps[0]!, true);
    expect(statements()).toEqual(before);
    store.applyDiff(steps[0]!);
    expect(pasted()).toEqual(asDiagram);
    store.applyDiff(steps[0]!, true);
    expect(statements()).toEqual(before);

    // Without the method, the same copy is pasted as it was made, into its overlay. The first paste did not change it.
    delete host.toPaste;
    await clipboard.paste('auto');
    expect(pasted()).toEqual({
      note: overlay,
      lines: [overlay],
      groups: [overlay, overlay],
      innerIsInOuter: true,
      highlights: { [overlay]: highlight },
      drawingOrders: [3, undefined, undefined, undefined],
    });
    // The first view is as it was: its note and its two groups are in the overlay.
    expect(views.getNodes(v1).filter((n) => n.overlay === overlay)).toHaveLength(3);
  });

  it('while the host gives the copy of asPartOfDiagram, a paste into another model that leaves out an element of a type that the model does not define pastes the figures that were inside that element in front of the nodes of the view and below the pasted annotation, and undoing the paste leaves the store as it was before (Req 3.50)', async () => {
    annotate();
    const note = selected[0]!;
    // Two notes of the diagram are inside B. In the first view, `Low` has a lower drawing order than the note of the
    // other view has, and `High` has a higher one.
    const container = nodeOf(v1, b);
    for (const [text, zOrder] of [['Low', 2], ['High', 50]] as const) {
      const inside = views.addFigure(v1, { kind: 'note', text, bounds: box(300, 100) });
      views.setNodeParent(v1, inside, container);
      views.setNodeZOrder(v1, inside, zOrder);
    }
    selected = [note, container];
    const data = new FakeData();
    clipboard.onCopyEvent(clipboardEvent(data));

    // The other model is in a store of its own, which has no metamodel, so that model does not define B's type. Its
    // view has a note with the drawing order 7, which lies where the paste puts the two notes that were inside B.
    const otherStore = new ObservableRdfStore(new OxigraphRdfStore());
    const other = 'https://model.example.com/n/model';
    const otherDeps = {
      store: otherStore,
      elements: new OxigraphElementManager(otherStore),
      relationships: new OxigraphRelationshipManager(otherStore),
      views: new OxigraphViewManager(otherStore),
    };
    const otherView = otherDeps.views.createView('Diagram', undefined, { modelIri: other }).value;
    otherDeps.views.setNodeZOrder(otherView, otherDeps.views.addFigure(otherView, { kind: 'note', text: 'There', bounds: box(300, 100) }), 7);
    const steps: RdfDiff[] = [];
    const into = new CanvasClipboard(
      {
        ...host,
        target: () => ({ viewIri: otherView, modelIri: other, deps: otherDeps }),
        // Keep the paste as an undo step keeps it: the statements that the step added and those that it removed.
        record: (apply) => {
          steps.push(otherStore.record(apply));
          return true;
        },
        toPaste: (fragment) => asPartOfDiagram(fragment, otherDeps.views.getNodes(otherView)),
        // Bring the pasted nodes in front of the nodes that cover them, as the canvas does.
        placeInFront: (nodes) => {
          for (const [iri, zOrder] of inFront(otherDeps.views.getNodes(otherView), new Set(nodes))) otherDeps.views.setNodeZOrder(otherView, iri, zOrder);
        },
      },
      { source: () => ({ metamodelIris: [] }), prefixes: () => ({}), chooseUnknownTypes: async () => 'skip' },
    );
    const statements = () =>
      otherStore
        .getQuads(null, null, null, null)
        .map((q) => [q.subject.value, q.predicate.value, q.object.termType, q.object.value, q.graph.value].join(' '))
        .sort();
    const before = statements();
    into.onPasteEvent(clipboardEvent(data));
    await vi.waitFor(() => expect(otherDeps.views.getNodes(otherView)).toHaveLength(4));

    // The paste leaves out B, so the two notes that were inside B are directly in the view, like the note that was
    // an annotation. The copy gave B the drawing order 8, and the three notes the drawing orders that follow, the
    // annotation last. No pasted note is covered by the note of the view, so nothing is brought to the front.
    const pasted = (text: string) => otherDeps.views.getNodes(otherView).find((n) => n.figure?.text === text);
    expect(['Low', 'High', 'Ask about cost'].map((text) => [pasted(text)?.zOrder, pasted(text)?.parentNodeIri, pasted(text)?.overlay])).toEqual([
      [9, undefined, undefined],
      [10, undefined, undefined],
      [11, undefined, undefined],
    ]);
    expect(steps).toHaveLength(1);
    otherStore.applyDiff(steps[0]!, true);
    expect(statements()).toEqual(before);
  });

  it('asPartOfDiagram gives every node of a copy that holds an annotation a new drawing order above the highest one in the view that is pasted into: first to the nodes of the diagram, then to the annotations, each in the order of the drawing orders and the IRIs that the nodes were copied with; a copy in which no node is an annotation keeps its drawing orders (Req 3.50)', () => {
    const at = (name: string) => `https://model.example.org/m/view/${name}`;
    const board = 'https://model.example.org/m/overlay/board';
    const integer = (value: number) => DataFactory.literal(String(value), nn(NAMESPACES.xsd + 'integer')) as unknown as NamedNode;
    const drawingOrder = (name: string, value: number) => triple(nn(at(name)), T.zOrder, integer(value));
    const inOverlay = (name: string) => triple(nn(at(name)), T.inOverlay, nn(board));
    const inNode = (name: string, parent: string) => triple(nn(at(name)), T.inNode, nn(at(parent)));
    // A highlight's style names the overlay too. This statement is not about a node or a line of the copy.
    const highlight = inOverlay('a-highlight');
    const copy = (nodes: string[], quads: ClipboardFragment['quads']): ClipboardFragment => ({
      source: { modelIri: MODEL, viewIri: at(''), metamodelIris: [] },
      concepts: [],
      nodes: nodes.map(at),
      links: [at('line')],
      quads,
    });
    /** Returns the drawing orders that a copy holds, each as `name=value`, sorted. */
    const drawingOrders = (fragment: ClipboardFragment) =>
      fragment.quads
        .filter((q) => q.predicate.value === IRI.zOrder)
        .map((q) => `${q.subject.value.slice(at('').length)}=${numberOf(q.object)}`)
        .sort();
    /** Returns the statements of a copy that put something in an overlay, and the other statements that are not drawing orders. */
    const rest = (fragment: ClipboardFragment) => ({
      inOverlay: fragment.quads.filter((q) => q.predicate.value === IRI.inOverlay),
      others: fragment.quads.filter((q) => q.predicate.value !== IRI.inOverlay && q.predicate.value !== IRI.zOrder),
    });

    // Nodes a, b and g are part of the diagram. Node b has no drawing order, which counts as 0, so the drawing orders
    // put g below b, and b below a. Nodes c, d, e and f are annotations. Nodes d and e have the same drawing order, so
    // their IRIs put d below e, although the copy lists e before d. The drawing orders put c above both, and f above
    // c. Node f is inside e, and node g is inside a node that was not copied.
    const nesting = [inNode('f', 'e'), inNode('g', 'not-copied')];
    const annotated = copy(
      ['a', 'b', 'c', 'e', 'd', 'f', 'g'],
      [
        drawingOrder('a', 5),
        drawingOrder('g', -1),
        drawingOrder('c', 4),
        inOverlay('c'),
        drawingOrder('d', 2),
        inOverlay('d'),
        drawingOrder('e', 2),
        inOverlay('e'),
        drawingOrder('f', 9),
        inOverlay('f'),
        ...nesting,
        inOverlay('line'),
        highlight,
      ],
    );
    // The highest drawing order in the view that is pasted into is 7. A node of that view without a drawing order
    // counts as 0. Nodes f and g get a new drawing order like the other nodes, although each is inside another node.
    const pasting = asPartOfDiagram(annotated, [{}, { zOrder: 7 }, { zOrder: -3 }]);
    expect(drawingOrders(pasting)).toEqual(['a=10', 'b=9', 'c=13', 'd=11', 'e=12', 'f=14', 'g=8']);
    expect(rest(pasting)).toEqual({ inOverlay: [highlight], others: nesting });
    // The copy that was given is unchanged.
    expect([drawingOrders(annotated), rest(annotated).inOverlay.length]).toEqual([['a=5', 'c=4', 'd=2', 'e=2', 'f=9', 'g=-1'], 6]);
    // The new drawing orders start at 1 if the view that is pasted into has no node, and if no node of that view has
    // a drawing order above 0.
    const fromOne = ['a=3', 'b=2', 'c=6', 'd=4', 'e=5', 'f=7', 'g=1'];
    expect([drawingOrders(asPartOfDiagram(annotated, [])), drawingOrders(asPartOfDiagram(annotated, [{ zOrder: -3 }]))]).toEqual([fromOne, fromOne]);

    // In this copy the only annotation, f, is inside a node of the diagram. la-gram makes no such annotation, but a
    // model that another tool wrote can hold one. Every node gets a new drawing order, the annotation last.
    const inside = [inNode('f', 'a')];
    const nested = copy(['a', 'b', 'f'], [drawingOrder('a', 5), ...inside, inOverlay('f'), drawingOrder('f', 2), inOverlay('line'), highlight]);
    expect([drawingOrders(asPartOfDiagram(nested, [{ zOrder: 7 }])), rest(asPartOfDiagram(nested, [{ zOrder: 7 }]))]).toEqual([
      ['a=9', 'b=8', 'f=10'],
      { inOverlay: [highlight], others: inside },
    ]);

    // In this copy every node is an annotation. Both nodes get a new drawing order.
    const notes = copy(['c', 'd'], [drawingOrder('c', 4), inOverlay('c'), drawingOrder('d', 2), inOverlay('d')]);
    expect([drawingOrders(asPartOfDiagram(notes, [{ zOrder: 7 }])), rest(asPartOfDiagram(notes, [{ zOrder: 7 }])).inOverlay]).toEqual([['c=9', 'd=8'], []]);

    // In this copy no node is an annotation. A line is in the overlay, and a highlight names the overlay. The nodes
    // keep their drawing orders, and the line is part of the diagram.
    const plain = copy(['a', 'b', 'f'], [drawingOrder('a', 5), ...inside, drawingOrder('f', 9), inOverlay('line'), highlight]);
    expect([drawingOrders(asPartOfDiagram(plain, [{ zOrder: 7 }])), rest(asPartOfDiagram(plain, [{ zOrder: 7 }]))]).toEqual([
      ['a=5', 'f=9'],
      { inOverlay: [highlight], others: inside },
    ]);
  });
});
