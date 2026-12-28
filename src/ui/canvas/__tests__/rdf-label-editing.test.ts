// @vitest-environment jsdom

import { describe, it, expect } from 'vitest';
import { DataFactory } from 'n3';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { RdfLabelEditingProvider, RelabelElementHandler, isRenamable, isViewReference, normalizeLabel, type RelabelContext } from '../rdf-label-editing.js';
import { NOTATION_DEFAULTS } from '../notation-shapes.js';
import type { RdfChangeContext } from '../rdf-modeling.js';

const { namedNode, literal, quad } = DataFactory;
const IRI = 'https://example.org/m/element-1';
const PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';

/** Returns the context of a rename, as the canvas gives it to the handler, which fills in the rest on the first execute. */
const renaming = (element: RelabelContext['element'], label: string) => ({ element, label }) as RelabelContext & RdfChangeContext;

function names(store: ObservableRdfStore): string[] {
  return store.getQuads(namedNode(IRI) as never, namedNode(PREF_LABEL) as never).map((q) => (q.object as { value: string }).value);
}

describe('normalizeLabel', () => {
  it('keeps one line, spaces collapsed', () => {
    expect(normalizeLabel('  Front\n desk\t clerk ')).toBe('Front desk clerk');
    expect(normalizeLabel(' \n ')).toBe('');
  });
});

describe('RelabelElementHandler', () => {
  it('renames in the model and on the shape; undo restores both exactly, redo re-applies', () => {
    const store = new ObservableRdfStore(new OxigraphRdfStore());
    store.addQuads([quad(namedNode(IRI), namedNode(PREF_LABEL), literal('Business Actor', 'en')) as unknown as Quad]);
    const writer = (iri: string, label: string) => {
      const old = store.getQuads(namedNode(iri) as never, namedNode(PREF_LABEL) as never);
      store.removeQuads(old);
      store.addQuads([quad(namedNode(iri), namedNode(PREF_LABEL), literal(label, 'en')) as unknown as Quad]);
    };
    const handler = new RelabelElementHandler(store, writer);
    const shape = { id: IRI, businessObject: { iri: IRI, typeIri: 'x', kind: 'element' as const, label: 'Business Actor' } };
    const context = renaming(shape, 'Front desk clerk');

    expect(handler.execute(context)).toEqual([shape]);
    expect(names(store)).toEqual(['Front desk clerk']);
    expect(shape.businessObject.label).toBe('Front desk clerk');

    handler.revert(context);
    expect(names(store)).toEqual(['Business Actor']);
    expect(shape.businessObject.label).toBe('Business Actor');

    // Redo replays the recorded change rather than writing again.
    handler.execute(context);
    expect(names(store)).toEqual(['Front desk clerk']);
    expect(shape.businessObject.label).toBe('Front desk clerk');
  });
});

describe('naming a relationship on its line', () => {
  const REL = 'https://example.org/m/relationship-1';
  const line = (extra: Record<string, unknown> = {}) => ({
    id: REL,
    parent: {},
    waypoints: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ],
    businessObject: { iri: REL, typeIri: 'x', kind: 'relationship' as const, ...extra },
  });

  it('is offered on a stated relationship’s line, not on a derivation, a bare triple or the root', () => {
    expect(isRenamable(line())).toBe(true);
    expect(isRenamable({ ...line(), parent: undefined })).toBe(false);
    expect(isRenamable(line({ derivation: 'valid' }))).toBe(false);
    expect(isRenamable(line({ iri: 'https://example.org/m/a--https://example.org/mm#Serving-->https://example.org/m/b' }))).toBe(false);
    expect(isRenamable({ id: IRI, parent: {}, businessObject: { iri: IRI, typeIri: 'x', kind: 'element' } })).toBe(true);
  });

  it('opens the box where the name is drawn, holding the name — or nothing for an unnamed one', () => {
    const { provider } = providerWith();
    const named = provider.activate(line({ label: 'Serves orders', named: true }))!;
    expect(named.text).toBe('Serves orders');
    // Centred on the middle of the route (100, 0), at least an element wide, on white.
    expect(named.bounds.x + named.bounds.width / 2).toBeCloseTo(100);
    expect(named.bounds.y).toBeLessThan(0);
    expect(named.bounds.y + named.bounds.height).toBeGreaterThan(0);
    expect(named.bounds.width).toBeGreaterThanOrEqual(NOTATION_DEFAULTS.width);
    expect(named.style?.backgroundColor).toBe('#ffffff');
    // Unnamed: its type is not offered as a name.
    expect(provider.activate(line({ label: 'Serving' }))!.text).toBe('');
    expect(provider.activate(line({ derivation: 'potential' }))).toBeNull();
  });

  it('names, renames and — emptied — removes the name; an unchanged one is no edit; an element’s is never emptied', () => {
    const { provider, executed } = providerWith();
    provider.update(line(), '  Serves\n orders ');
    provider.update(line({ label: 'Serves orders', named: true }), 'Serves orders');
    provider.update(line({ label: 'Serves orders', named: true }), '');
    provider.update(line(), '');
    provider.update({ id: IRI, parent: {}, businessObject: { iri: IRI, typeIri: 'x', kind: 'element', label: 'Clerk' } }, '');
    expect(executed.map((c) => c.label)).toEqual(['Serves orders', '']);
  });

  it('removing the name is one undoable step: the line has no name, then has it back', () => {
    const store = new ObservableRdfStore(new OxigraphRdfStore());
    store.addQuads([quad(namedNode(REL), namedNode(PREF_LABEL), literal('Serves orders', 'en')) as unknown as Quad]);
    const writer = (iri: string, label: string) => {
      store.removeQuads(store.getQuads(namedNode(iri) as never, namedNode(PREF_LABEL) as never));
      if (label) store.addQuads([quad(namedNode(iri), namedNode(PREF_LABEL), literal(label, 'en')) as unknown as Quad]);
    };
    const handler = new RelabelElementHandler(store, writer);
    const drawn = line({ label: 'Serves orders', named: true });
    const context = renaming(drawn, '');

    handler.execute(context);
    expect(store.getQuads(namedNode(REL) as never, namedNode(PREF_LABEL) as never)).toHaveLength(0);
    expect(drawn.businessObject).toMatchObject({ label: undefined, named: false });

    handler.revert(context);
    expect(store.getQuads(namedNode(REL) as never, namedNode(PREF_LABEL) as never).map((q) => q.object.value)).toEqual(['Serves orders']);
    expect(drawn.businessObject).toMatchObject({ label: 'Serves orders', named: true });
  });
});

describe('what a line from a note says, typed on it', () => {
  const LINK = 'https://example.org/m/view-1-link-1';
  const line = (extra: Record<string, unknown> = {}) => ({
    id: LINK,
    parent: {},
    waypoints: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ],
    businessObject: { iri: LINK, linkIri: LINK, typeIri: '', kind: 'connector' as const, ...extra },
  });

  it('is offered on a drawn line, its box at the middle holding its text; written, rewritten and emptied', () => {
    expect(isRenamable(line())).toBe(true);
    expect(isRenamable({ ...line(), parent: undefined })).toBe(false);
    expect(isRenamable(line({ iri: '' }))).toBe(false);
    const { provider, executed } = providerWith();
    const said = provider.activate(line({ label: 'asks', named: true }))!;
    expect(said.text).toBe('asks');
    expect(said.bounds.x + said.bounds.width / 2).toBeCloseTo(100);
    expect(provider.activate(line())!.text).toBe('');
    provider.update(line(), ' asks\n first ');
    provider.update(line({ label: 'asks first', named: true }), 'asks first');
    provider.update(line({ label: 'asks first', named: true }), '');
    expect(executed.map((c) => c.label)).toEqual(['asks first', '']);
  });
});

describe('a reference to another view: double-clicked it opens, F2 renames its view (Req 3.23, VC-DD-4)', () => {
  const REF = 'https://example.org/m/view/1#node-1';
  const VIEW = 'https://example.org/m/view/2';
  const reference = (extra: Record<string, unknown> = {}, iri = REF) => ({
    id: iri,
    parent: {},
    x: 0,
    y: 0,
    width: 120,
    height: 55,
    // Named as its view is; its own text, when it has one, is its `labelText`, drawn in place of the name.
    businessObject: { iri, nodeIri: iri, typeIri: 'https://meta.linked.archi/core#Diagram', kind: 'figure' as const, figure: { kind: 'reference' as const, view: VIEW }, label: 'Payments', named: true, ...extra },
  });

  it('is left out of double-click editing — the canvas opens its view — and edited on F2, as a note is on both', () => {
    const handlers = new Map<string, Array<(event: unknown) => unknown>>();
    const on = (events: string | string[], priorityOrCallback: number | ((event: unknown) => unknown), callback?: (event: unknown) => unknown) => {
      const handler = typeof priorityOrCallback === 'function' ? priorityOrCallback : callback!;
      for (const event of [events].flat()) handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    };
    const fire = (event: string, payload: unknown) => handlers.get(event)?.forEach((handler) => handler(payload));
    const activated: unknown[] = [];
    let selected: unknown[] = [];
    new RdfLabelEditingProvider(
      { on } as never,
      { getAbsoluteBBox: (box) => box as never, zoom: () => 1, getContainer: () => document.createElement('div'), addMarker: () => undefined, removeMarker: () => undefined },
      { registerProvider: () => undefined, activate: (element: unknown) => void activated.push(element), isActive: () => false, complete: () => undefined } as never,
      { registerHandler: () => undefined, execute: () => undefined },
      { get: () => selected as never },
    );
    const ref = reference();
    const note = { ...reference(), businessObject: { ...reference().businessObject, figure: { kind: 'note' as const }, named: true } };
    fire('element.dblclick', { element: ref });
    expect(activated).toEqual([]);
    fire('element.dblclick', { element: note });
    expect(activated).toEqual([note]);
    selected = [ref];
    fire('keyboard.keydown', { keyEvent: { key: 'F2', preventDefault: () => undefined } });
    expect(activated).toEqual([note, ref]);
    expect(isViewReference(ref)).toBe(true);
    expect(isViewReference(note)).toBe(false);
  });

  it('holds its view’s name — not its own text — renamed, never emptied; unchanged, no edit; a note’s text is emptied still', () => {
    const { provider, executed } = providerWith();
    // The box holds its name, what F2 renames, though its own text is drawn.
    expect(provider.activate(reference({ labelText: 'See also' }))!.text).toBe('Payments');
    provider.update(reference(), 'Payments');
    provider.update(reference(), '');
    provider.update(reference({ labelText: '' }), '');
    provider.update(reference(), ' Payment  flows ');
    expect(executed.map((c) => c.label)).toEqual(['Payment flows']);
    // A note's text, emptied: an edit, where a name is never emptied.
    const note = { ...reference(), businessObject: { ...reference().businessObject, figure: { kind: 'note' as const }, label: 'Draft', named: true } };
    provider.update(note, '');
    provider.update({ ...note, businessObject: { ...note.businessObject, label: undefined, named: false } }, '');
    expect(executed.map((c) => c.label)).toEqual(['Payment flows', '']);
  });

  it('renames the view, on every reference to it, in one undoable step; its own text stays its own', () => {
    const store = new ObservableRdfStore(new OxigraphRdfStore());
    store.addQuads([quad(namedNode(VIEW), namedNode(PREF_LABEL), literal('Payments', 'en')) as unknown as Quad]);
    const written: string[] = [];
    const writer = (iri: string, label: string) => {
      written.push(iri);
      store.removeQuads(store.getQuads(namedNode(iri) as never, namedNode(PREF_LABEL) as never));
      store.addQuads([quad(namedNode(iri), namedNode(PREF_LABEL), literal(label, 'en')) as unknown as Quad]);
    };
    const first = reference();
    const second = reference({ labelText: 'See also' }, `${REF}-2`);
    const other = { ...reference({}, `${REF}-3`), businessObject: { ...reference({}, `${REF}-3`).businessObject, figure: { kind: 'reference' as const, view: `${VIEW}-other` }, label: 'Other' } };
    const handler = new RelabelElementHandler(store, writer, { filter: (fn) => [first, second, other].filter(fn) as never });
    const context = renaming(first, 'Payment flows');

    handler.execute(context);
    expect(written).toEqual([VIEW]);
    expect(store.getQuads(namedNode(VIEW) as never, namedNode(PREF_LABEL) as never).map((q) => q.object.value)).toEqual(['Payment flows']);
    expect([first, second, other].map((r) => r.businessObject.label)).toEqual(['Payment flows', 'Payment flows', 'Other']);
    expect(second.businessObject).toMatchObject({ labelText: 'See also' });

    handler.revert(context);
    expect(store.getQuads(namedNode(VIEW) as never, namedNode(PREF_LABEL) as never).map((q) => q.object.value)).toEqual(['Payments']);
    expect([first, second].map((r) => r.businessObject.label)).toEqual(['Payments', 'Payments']);
  });
});

describe('the box a name is typed in, set as the name is drawn', () => {
  const shape = (extra: Record<string, unknown> = {}, size = { width: 160, height: 80 }) => ({
    id: IRI,
    parent: {},
    x: 0,
    y: 0,
    ...size,
    businessObject: { iri: IRI, typeIri: 'x', kind: 'element' as const, label: 'Payment API', named: true, ...extra },
  });

  it('in the placement’s font, size and style, aligned as its text is', () => {
    const { provider } = providerWith({ look: { fontName: 'Georgia', fontSize: 14, fontStyle: 'bold italic', textAlignment: 'left', fontColor: '#1a73e8' } });
    const context = provider.activate(shape())!;
    expect(context.style).toMatchObject({ fontFamily: `"Georgia", ${NOTATION_DEFAULTS.fontFamily}`, fontSize: '14px', fontWeight: 'bold', textAlign: 'left' });
    expect(context.options?.centerVertically).toBe(true);
  });

  it('from the top, or with its last line at the bottom', () => {
    expect(providerWith({ look: { textPosition: 'top' } }).provider.activate(shape())!.options?.centerVertically).toBe(false);
    const bottom = providerWith({ look: { textPosition: 'bottom' } }).provider.activate(shape())!;
    expect(parseFloat(bottom.style!.paddingTop!)).toBeGreaterThan(40);
  });

  it('drawn as its icon: under the icon, outside its box, as wide as the name is wrapped to — over it where a text position is said (Req 2.14)', () => {
    // Under it: from just below the box, for the three lines it may take, centred across it.
    const icon = providerWith({ mode: 'IconCentric' }).provider.activate(shape({}, { width: 80, height: 80 }))!;
    expect(icon.bounds.y).toBeGreaterThanOrEqual(80);
    expect(icon.bounds.width).toBe(NOTATION_DEFAULTS.width);
    expect(icon.bounds.x + icon.bounds.width / 2).toBe(40);
    expect(icon.bounds.height).toBeGreaterThanOrEqual(3 * NOTATION_DEFAULTS.fontSize);
    expect([icon.style?.textAlign, icon.options?.centerVertically]).toEqual(['center', false]);
    // Aligned: from the icon's left edge, or to its right.
    const left = providerWith({ mode: 'IconCentric', look: { textAlignment: 'left' } }).provider.activate(shape({}, { width: 80, height: 80 }))!;
    expect([left.bounds.x, left.style?.textAlign]).toEqual([0, 'left']);
    const right = providerWith({ mode: 'IconCentric', look: { textAlignment: 'right' } }).provider.activate(shape({}, { width: 80, height: 80 }))!;
    expect([right.bounds.x + right.bounds.width, right.style?.textAlign]).toEqual([80, 'right']);
    // Over it, where its name is drawn: the icon's box, clear of its edges only — no badge to keep clear of.
    const over = providerWith({ mode: 'IconCentric', look: { textPosition: 'top', textAlignment: 'left' } }).provider.activate(shape())!;
    expect([over.bounds.y, over.bounds.height, over.options?.centerVertically]).toEqual([0, 80, false]);
    expect([over.style?.paddingLeft, over.style?.paddingRight]).toEqual([`${NOTATION_DEFAULTS.badgePadding}px`, `${NOTATION_DEFAULTS.badgePadding}px`]);
  });

  it('drawn as its icon however narrow — an actor in its own proportions — where its name is drawn, not as a junction’s', () => {
    const narrow = { width: 29, height: 55 };
    // Over it, at its text position: the icon's box.
    const over = providerWith({ mode: 'IconCentric', look: { textPosition: 'top' } }).provider.activate(shape({}, narrow))!;
    expect(over.bounds).toEqual({ x: 0, y: 0, ...narrow });
    expect(over.options?.centerVertically).toBe(false);
    // Under it: for the three lines it may take, a default box wide, centred under it.
    const under = providerWith({ mode: 'IconCentric' }).provider.activate(shape({}, narrow))!;
    expect(under.bounds.y).toBeGreaterThanOrEqual(55);
    expect(under.bounds.x + under.bounds.width / 2).toBe(14.5);
    expect(under.bounds.height).toBeGreaterThanOrEqual(3 * NOTATION_DEFAULTS.fontSize);
    // A box that narrow is a junction's, its name on one line under it.
    const junction = providerWith().provider.activate(shape({}, narrow))!;
    expect(junction.bounds.height).toBeLessThan(2 * NOTATION_DEFAULTS.fontSize);
  });

  it('at the bottom of a tall box, a long name starts as high as its lines reach — more than three (Req 22.14)', () => {
    const long = 'Customer onboarding and verification desk of the retail and business banking branches';
    const bottom = providerWith({ look: { textPosition: 'bottom' } }).provider.activate(shape({ label: long }, { width: 160, height: 200 }))!;
    // Five lines of 13 px between the badges at 160 px: the first at 200 − 4 − 5 × 13, not where three would start.
    expect(parseFloat(bottom.style!.paddingTop!)).toBe(200 - 4 - 5 * 13);
  });

  it('a group’s in its tab, a note’s from its top left', () => {
    const group = providerWith({ look: { textAlignment: 'left', textPosition: 'top' } }).provider.activate(
      shape({ kind: 'figure', figure: { kind: 'group' } }, { width: 400, height: 300 }),
    )!;
    expect([group.bounds.y, group.bounds.height, group.style?.textAlign]).toEqual([0, 20, 'left']);
    const note = providerWith({ look: { textAlignment: 'left', textPosition: 'top' } }).provider.activate(
      shape({ kind: 'figure', figure: { kind: 'note' } }, { width: 185, height: 80 }),
    )!;
    expect([note.style?.textAlign, note.style?.paddingLeft, note.options?.centerVertically]).toEqual(['left', '6px', false]);
  });
});

/** The provider over stand-ins for diagram-js's services; the canvas at zoom 1, unscrolled. */
function providerWith(drawn?: { look?: Record<string, unknown>; mode?: string }) {
  const executed: RelabelContext[] = [];
  const provider = new RdfLabelEditingProvider(
    { on: () => undefined },
    {
      getAbsoluteBBox: (box) => box as { x: number; y: number; width: number; height: number },
      zoom: () => 1,
      getContainer: () => document.createElement('div'),
      addMarker: () => undefined,
      removeMarker: () => undefined,
    },
    { registerProvider: () => undefined } as never,
    { registerHandler: () => undefined, execute: (_command, context) => void executed.push(context) },
    { get: () => [] },
    // How la-gram's renderer draws the name, when the test says.
    drawn
      ? { get: (name: string) => (name === 'rdfRenderer' ? { drawnLook: () => drawn.look ?? {}, drawnMode: () => drawn.mode ?? 'ShapeWithBadge' } : null) }
      : null,
  );
  return { provider, executed };
}
