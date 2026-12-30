// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { Quad, NamedNode, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import {
  CUSTOM_PROPERTY,
  addCustomProperty,
  addCustomPropertyValues,
  customPropertiesOf,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import type { ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { propertyStatements } from '../../concept-properties.js';
import { customPropertyKey } from '../../panels/tree-filter.js';
import { buildCatalogRows, discoverColumns, type CatalogColumn, type CatalogCustomValue, type CatalogRow } from '../catalog-rows.js';
import {
  cellEditing,
  customCellEditing,
  customWrittenAlike,
  iriLabel,
  refusal,
  writtenAlike,
  type CatalogEditDetail,
} from '../catalog-edits.js';
import { CatalogView, type CatalogSelectDetail } from '../catalog-view.js';

// ── Helpers ─────────────────────────────────────────────────────────────

const RDF_TYPE = NAMESPACES.rdf + 'type';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';

function makeQuad(s: string, p: string, o: string): Quad {
  return {
    subject: { value: s, termType: 'NamedNode' } as NamedNode,
    predicate: { value: p, termType: 'NamedNode' } as NamedNode,
    object: { value: o, termType: 'Literal' },
    graph: { value: '', termType: 'DefaultGraph' },
  } as unknown as Quad;
}

/** Sends what a browser sends for a double-click: two presses with their clicks, and then `dblclick`. */
function doubleClick(cell: HTMLElement): void {
  const send = (type: string, detail: number) => cell.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, detail }));
  for (const detail of [1, 2]) for (const type of ['mousedown', 'mouseup', 'click']) send(type, detail);
  send('dblclick', 2);
}

const TYPE_BP = 'https://example.org/BusinessProcess';
const TYPE_APP = 'https://example.org/ApplicationComponent';
const CUSTOM_PROP = 'https://example.org/priority';

function sampleQuads(): Quad[] {
  return [
    makeQuad('ex:bp1', RDF_TYPE, TYPE_BP),
    makeQuad('ex:bp1', SKOS_PREF_LABEL, 'Process Alpha'),
    makeQuad('ex:bp1', SKOS_DEFINITION, 'First process'),
    makeQuad('ex:bp1', CUSTOM_PROP, 'high'),
    makeQuad('ex:bp2', RDF_TYPE, TYPE_BP),
    makeQuad('ex:bp2', SKOS_PREF_LABEL, 'Process Beta'),
    makeQuad('ex:bp2', CUSTOM_PROP, 'low'),
    makeQuad('ex:app1', RDF_TYPE, TYPE_APP),
    makeQuad('ex:app1', SKOS_PREF_LABEL, 'CRM System'),
  ];
}

function mockRdfStore(quads: Quad[]): RdfStore {
  return {
    addQuads: vi.fn(),
    removeQuads: vi.fn(),
    getQuads: vi.fn(() => quads),
    query: vi.fn(),
    update: vi.fn(),
  };
}

const XSD = NAMESPACES.xsd;
/** A literal: text, in a language, or of a datatype. */
const lit = (value: string, languageOrDatatype?: string): Term =>
  (languageOrDatatype?.includes(':')
    ? DataFactory.literal(value, DataFactory.namedNode(languageOrDatatype))
    : DataFactory.literal(value, languageOrDatatype)) as unknown as Term;
const link = (iri: string): Term => DataFactory.namedNode(iri) as unknown as Term;

// ── Tests: iriLabel ─────────────────────────────────────────────────────

describe('iriLabel', () => {
  it('extracts fragment after #', () => {
    expect(iriLabel('http://example.org/ns#MyClass')).toBe('MyClass');
  });

  it('extracts last path segment after /', () => {
    expect(iriLabel('http://example.org/ns/MyClass')).toBe('MyClass');
  });

  it('returns full string when no # or /', () => {
    expect(iriLabel('MyClass')).toBe('MyClass');
  });

  it('prefers # over /', () => {
    expect(iriLabel('http://example.org/ns#local')).toBe('local');
  });
});

// ── Tests: discoverColumns ──────────────────────────────────────────────

describe('discoverColumns', () => {
  it('discovers columns for elements of a given type', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    expect(cols.length).toBeGreaterThanOrEqual(2);
    expect(cols.map((c) => c.predicate)).toContain(SKOS_PREF_LABEL);
    expect(cols.map((c) => c.predicate)).toContain(CUSTOM_PROP);
  });

  it('excludes rdf:type from columns', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    expect(cols.map((c) => c.predicate)).not.toContain(RDF_TYPE);
  });

  it('places skos:prefLabel first', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    expect(cols[0].predicate).toBe(SKOS_PREF_LABEL);
  });

  it('places skos:definition second when present', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    expect(cols[1].predicate).toBe(SKOS_DEFINITION);
  });

  it('returns empty for type with no elements', () => {
    const cols = discoverColumns(sampleQuads(), 'https://example.org/NonExistent');
    expect(cols).toEqual([]);
  });

  it('returns empty for empty quads', () => {
    expect(discoverColumns([], TYPE_BP)).toEqual([]);
  });

  it('does not include columns from other types', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_APP);
    // APP only has prefLabel
    expect(cols.length).toBe(1);
    expect(cols[0].predicate).toBe(SKOS_PREF_LABEL);
  });
});

// ── Tests: buildCatalogRows ─────────────────────────────────────────────

describe('buildCatalogRows', () => {
  it('builds rows for elements of the given type', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    const rows = buildCatalogRows(sampleQuads(), TYPE_BP, cols);
    expect(rows).toHaveLength(2);
  });

  it('excludes elements of other types', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    const rows = buildCatalogRows(sampleQuads(), TYPE_BP, cols);
    const iris = rows.map((r) => r.iri);
    expect(iris).not.toContain('ex:app1');
  });

  it('populates property maps correctly', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    const rows = buildCatalogRows(sampleQuads(), TYPE_BP, cols);
    const bp1 = rows.find((r) => r.iri === 'ex:bp1');
    expect(bp1).toBeDefined();
    expect(bp1!.properties.get(SKOS_PREF_LABEL)!.map((v) => v.value)).toEqual(['Process Alpha']);
    expect(bp1!.properties.get(CUSTOM_PROP)!.map((v) => v.value)).toEqual(['high']);
  });

  it('sorts rows by prefLabel', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    const rows = buildCatalogRows(sampleQuads(), TYPE_BP, cols);
    expect(rows.map((r) => r.properties.get(SKOS_PREF_LABEL)![0]!.value)).toEqual(['Process Alpha', 'Process Beta']);
  });

  it('returns empty for no matching elements', () => {
    const cols: CatalogColumn[] = [];
    const rows = buildCatalogRows(sampleQuads(), 'https://example.org/None', cols);
    expect(rows).toEqual([]);
  });

  it('returns empty for empty quads', () => {
    expect(buildCatalogRows([], TYPE_BP, [])).toEqual([]);
  });

  it('handles missing property values gracefully', () => {
    const cols = discoverColumns(sampleQuads(), TYPE_BP);
    const rows = buildCatalogRows(sampleQuads(), TYPE_BP, cols);
    // bp2 has no definition
    const bp2 = rows.find((r) => r.iri === 'ex:bp2');
    expect(bp2).toBeDefined();
    expect(bp2!.properties.get(SKOS_DEFINITION)).toBeUndefined();
  });
});

// ── Tests: CatalogView component ────────────────────────────────────────

describe('CatalogView', () => {
  it('exports the class', () => {
    expect(CatalogView).toBeDefined();
  });

  it('has static styles', () => {
    expect((CatalogView as any).styles).toBeDefined();
  });

  it('has render on prototype', () => {
    expect(typeof CatalogView.prototype.render).toBe('function');
  });

  describe('render template', () => {
    function makeCtx(overrides: Record<string, unknown> = {}) {
      const ctx: any = {
        typeFilter: '',
        rdfStore: undefined,
        elementManager: undefined,
        selectedIri: '',
        _columns: [],
        _rows: [],
        _editingCell: '',
        _editValue: '',
        _notice: '',
        _refused: false,
        dispatchEvent: vi.fn(),
        ...overrides,
      };
      for (const m of ['_renderCell', '_renderNotice', '_onRowClick', '_startEdit', '_commitEdit', '_onCellKeydown', '_rebuildTable']) {
        if (typeof (CatalogView.prototype as any)[m] === 'function') {
          ctx[m] = (CatalogView.prototype as any)[m].bind(ctx);
        }
      }
      return ctx;
    }

    function flat(t: any): string {
      if (!t) return '';
      if (typeof t === 'string') return t;
      if (t.strings) {
        let o = '';
        for (let i = 0; i < t.strings.length; i++) {
          o += t.strings[i];
          if (i < t.values?.length) o += flat(t.values[i]);
        }
        return o;
      }
      if (Array.isArray(t)) return t.map(flat).join('');
      return String(t ?? '');
    }

    function renderView(overrides: Record<string, unknown> = {}): string {
      const ctx = makeCtx(overrides);
      return flat((CatalogView.prototype as any).render.call(ctx));
    }

    it('shows "No type filter set" when typeFilter is empty', () => {
      const o = renderView();
      expect(o).toContain('Catalog');
      expect(o).toContain('No type filter set');
    });

    it('shows "No elements of this type" when rows are empty', () => {
      const o = renderView({ typeFilter: TYPE_BP, _columns: [], _rows: [] });
      expect(o).toContain('No elements of this type');
    });

    it('renders table with column headers', () => {
      const cols: CatalogColumn[] = [
        { predicate: SKOS_PREF_LABEL, label: 'Name' },
        { predicate: CUSTOM_PROP, label: 'Priority' },
      ];
      const rows: CatalogRow[] = [
        { iri: 'ex:bp1', properties: new Map([[SKOS_PREF_LABEL, [lit('Alpha')]], [CUSTOM_PROP, [lit('high')]]]), custom: new Map() },
      ];
      const o = renderView({ typeFilter: TYPE_BP, _columns: cols, _rows: rows });
      expect(o).toContain('Name');
      expect(o).toContain('Priority');
      expect(o).toContain('Alpha');
      expect(o).toContain('high');
    });

    it('renders type label in header', () => {
      const o = renderView({
        typeFilter: TYPE_BP,
        _columns: [{ predicate: SKOS_PREF_LABEL, label: 'Name' }],
        _rows: [{ iri: 'ex:bp1', properties: new Map([[SKOS_PREF_LABEL, [lit('X')]]]) }],
      });
      expect(o).toContain('BusinessProcess');
    });
  });

  describe('_rebuildTable', () => {
    it('populates columns and rows from rdfStore', () => {
      const store = mockRdfStore(sampleQuads());
      const ctx: any = {
        rdfStore: store,
        typeFilter: TYPE_BP,
        _columns: [],
        _rows: [],
      };
      (CatalogView.prototype as any)._rebuildTable.call(ctx);
      expect(ctx._columns.length).toBeGreaterThan(0);
      expect(ctx._rows.length).toBe(2);
    });

    it('clears when no rdfStore', () => {
      const ctx: any = {
        rdfStore: undefined,
        typeFilter: TYPE_BP,
        _columns: [{ predicate: 'x', label: 'x' }],
        _rows: [{ iri: 'x', properties: new Map() }],
      };
      (CatalogView.prototype as any)._rebuildTable.call(ctx);
      expect(ctx._columns).toEqual([]);
      expect(ctx._rows).toEqual([]);
    });

    it('clears when no typeFilter', () => {
      const ctx: any = {
        rdfStore: mockRdfStore(sampleQuads()),
        typeFilter: '',
        _columns: [{ predicate: 'x', label: 'x' }],
        _rows: [{ iri: 'x', properties: new Map() }],
      };
      (CatalogView.prototype as any)._rebuildTable.call(ctx);
      expect(ctx._columns).toEqual([]);
      expect(ctx._rows).toEqual([]);
    });
  });

  describe('_onRowClick', () => {
    it('dispatches catalog-select event', () => {
      const spy = vi.fn();
      const ctx: any = { selectedIri: '', dispatchEvent: spy };
      (CatalogView.prototype as any)._onRowClick.call(ctx, 'ex:bp1');
      expect(ctx.selectedIri).toBe('ex:bp1');
      const evt = spy.mock.calls[0][0] as CustomEvent<CatalogSelectDetail>;
      expect(evt.type).toBe('catalog-select');
      expect(evt.detail.iri).toBe('ex:bp1');
      expect(evt.bubbles).toBe(true);
      expect(evt.composed).toBe(true);
    });
  });
});

// ── Every value, and which cells are edited in place (Req 12.5, 12.6) ───

const M = 'https://example.org/m/';
const COUNT = 'urn:t#count';
const TTL = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
  @prefix dcterms: <http://purl.org/dc/terms/> .
  @prefix prov: <http://www.w3.org/ns/prov#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
  @prefix t: <urn:t#> .
  @prefix m: <${M}> .

  t:qualifiedServing arch:unqualifiedForm t:serves .
  t:Serving arch:unqualifiedForm t:serves .

  m:model a arch:Model .
  m:catalog a arch:Catalog, arch:View ; arch:inModel m:model .
  m:shop a t:Component ; arch:inModel m:model ; arch:inView m:catalog ;
    skos:prefLabel "Shop"@en, "Winkel"@nl ;
    t:count "7"^^xsd:integer ;
    t:status <urn:ref#active> ;
    t:tag "alpha", "beta" ;
    dcterms:created "2026-11-20T09:12:04Z"^^xsd:dateTime ;
    arch:prefVisNotation "https://example.org/pictures/shop.svg"^^xsd:anyURI ;
    prov:wasGeneratedBy m:edit ;
    prov:generatedAtTime "2026-12-01T10:00:00Z"^^xsd:dateTime ;
    t:qualifiedServing m:serving ;
    t:serves m:customer .
  m:payments a t:Component ; arch:inModel m:model ; arch:inView m:catalog ;
    skos:prefLabel "Payments"@en ;
    skos:definition "Takes the payments."@en ;
    t:tag "gamma" .
  m:betaling a t:Component ; arch:inModel m:model ; arch:inView m:catalog ;
    skos:prefLabel "Betaling"@nl .
  m:customer a t:Actor ; arch:inModel m:model ; skos:prefLabel "Customer"@en .
  m:serving a t:Serving ; arch:inModel m:model ; arch:source m:shop ; arch:target m:customer .
`;

async function loaded(): Promise<OxigraphRdfStore> {
  const store = await OxigraphRdfStore.create();
  store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
  return store;
}

describe('a catalog’s columns and cells, as the Properties tab lists properties (Req 12.5, 12.6)', () => {
  const members = new Set([`${M}shop`, `${M}payments`, `${M}betaling`]);

  it('leaves out a relationship’s statements from its source, provenance and what Properties hides; keeps every property', async () => {
    const store = await loaded();
    const quads = modelQuads(store);
    const columns = discoverColumns(quads, 'urn:t#Component', members, propertyStatements(store, quads));
    expect(columns.map((c) => c.label)).toEqual(['Name', 'Definition', 'Count', 'Created', 'Status', 'Tag']);
  });

  it('keeps every value of a property, by text, each as the model holds it', async () => {
    const store = await loaded();
    const quads = modelQuads(store);
    const isProperty = propertyStatements(store, quads);
    const columns = discoverColumns(quads, 'urn:t#Component', members, isProperty);
    const shop = buildCatalogRows(quads, 'urn:t#Component', columns, members, isProperty).find((r) => r.iri === `${M}shop`)!;
    expect(shop.properties.get(SKOS_PREF_LABEL)!.map((v) => [v.value, (v as { language: string }).language])).toEqual([
      ['Shop', 'en'],
      ['Winkel', 'nl'],
    ]);
    expect(shop.properties.get('urn:t#tag')!.map((v) => v.value)).toEqual(['alpha', 'beta']);
    expect(shop.properties.get(COUNT)!.map((v) => (v as { datatype: { value: string } }).datatype.value)).toEqual([XSD + 'integer']);
  });

  it('puts the rows in the order of their names, an English one before another of the element’s', () => {
    const { quad, namedNode } = DataFactory;
    const named = (s: string, ...names: Term[]) => [
      quad(namedNode(s), namedNode(RDF_TYPE), namedNode(TYPE_APP)),
      ...names.map((n) => quad(namedNode(s), namedNode(SKOS_PREF_LABEL), n as never)),
    ];
    // The mango's name in Zulu read last, and last by its text: it is ordered by its English name.
    const quads = [...named('ex:mango', lit('Mango', 'en'), lit('Zulu', 'zu')), ...named('ex:papaya', lit('Papaya', 'en'))] as unknown as Quad[];
    const rows = buildCatalogRows(quads, TYPE_APP, discoverColumns(quads, TYPE_APP));
    expect(rows.map((r) => r.iri)).toEqual(['ex:mango', 'ex:papaya']);
  });

  it('puts rows of one name in the order of their IRIs, whichever is read first', () => {
    const { quad, namedNode } = DataFactory;
    const kiwi = (s: string) => [
      quad(namedNode(s), namedNode(RDF_TYPE), namedNode(TYPE_APP)),
      quad(namedNode(s), namedNode(SKOS_PREF_LABEL), lit('Kiwi', 'en') as never),
    ];
    const quads = [...kiwi('ex:kiwi-b'), ...kiwi('ex:kiwi-a')] as unknown as Quad[];
    expect(buildCatalogRows(quads, TYPE_APP, discoverColumns(quads, TYPE_APP)).map((r) => r.iri)).toEqual(['ex:kiwi-a', 'ex:kiwi-b']);
  });
});

describe('cellEditing, writtenAlike and refusal (Req 12.6)', () => {
  const INTEGER = XSD + 'integer';

  it('edits one literal in place, in its language or of its datatype', () => {
    expect(cellEditing([lit('Winkel', 'nl')])).toMatchObject({ editable: true, text: 'Winkel', as: { language: 'nl' } });
    expect(cellEditing([lit('7', INTEGER)])).toMatchObject({ editable: true, text: '7', as: { datatype: INTEGER } });
    expect(cellEditing([lit('alpha')])).toMatchObject({ editable: true, text: 'alpha', as: { datatype: XSD + 'string' } });
  });

  it('does not edit several values — a name in two languages too — nor a link: they are changed in Properties', () => {
    expect(cellEditing([lit('Shop', 'en'), lit('Winkel', 'nl')])).toEqual({ editable: false, reason: 'Several values: change them in Properties.' });
    expect(cellEditing([lit('alpha'), lit('beta')])).toEqual({ editable: false, reason: 'Several values: change them in Properties.' });
    expect(cellEditing([link('urn:ref#active')])).toEqual({ editable: false, reason: 'A link: change it in Properties.' });
  });

  it('edits an empty cell as its column’s values are all written, and not where they differ or are links', () => {
    expect(writtenAlike([lit('a', 'en'), lit('b', 'en')])).toEqual({ language: 'en' });
    expect(writtenAlike([lit('7', INTEGER), lit('8', INTEGER)])).toEqual({ datatype: INTEGER });
    expect(writtenAlike([lit('a', 'en'), lit('b', 'nl')])).toBeUndefined();
    expect(writtenAlike([lit('7', INTEGER), lit('seven')])).toBeUndefined();
    expect(writtenAlike([link('urn:ref#active')])).toBeUndefined();
    expect(cellEditing([], { datatype: INTEGER })).toEqual({ editable: true, text: '', as: { datatype: INTEGER } });
    expect(cellEditing([], undefined)).toEqual({ editable: false, reason: 'Add a value in Properties.' });
  });

  it('refuses text its datatype does not admit, and none, saying why', () => {
    expect(refusal('12', { datatype: INTEGER })).toBe('');
    expect(refusal('twelve', { datatype: INTEGER })).toBe('“twelve” is not a valid integer: nothing was written.');
    expect(refusal('2026-12-18', { datatype: XSD + 'date' })).toBe('');
    expect(refusal('anything', { datatype: XSD + 'string' })).toBe('');
    expect(refusal('', { language: 'en' })).toBe('Nothing was written: a value is removed in Properties.');
    expect(refusal('  ', { datatype: XSD + 'string' })).toBe('Nothing was written: a value is removed in Properties.');
  });
});

describe('a cell edited in place (Req 12.6)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** A catalog of the shop's components, and the edits it asks for. */
  async function mounted(): Promise<{ view: CatalogView; edits: CatalogEditDetail[] }> {
    const view = document.createElement('catalog-view');
    view.rdfStore = await loaded();
    view.viewIri = `${M}catalog`;
    document.body.appendChild(view);
    await view.updateComplete;
    const edits: CatalogEditDetail[] = [];
    view.addEventListener('catalog-edit', (e) => edits.push((e as CustomEvent<CatalogEditDetail>).detail));
    return { view, edits };
  }
  /** The cell of the row of the element named `name`, in the column headed `column`. */
  const cellOf = (view: CatalogView, name: string, column: string): HTMLTableCellElement => {
    const root = view.shadowRoot!;
    const index = [...root.querySelectorAll('th')].map((th) => th.textContent!.trim()).indexOf(column);
    const row = [...root.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('td')!.textContent!.includes(name))!;
    return row.querySelectorAll('td')[index] as HTMLTableCellElement;
  };
  /** Double-clicked: the cell's input, where it is edited in place. */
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
  const notice = (view: CatalogView) => view.shadowRoot!.querySelector('.catalog-notice')?.textContent?.trim() ?? '';
  const open = (view: CatalogView) => view.shadowRoot!.querySelector('.cell-input');

  it('takes the focus when double-clicked, its text selected: typed over, or left by a click elsewhere', async () => {
    const { view } = await mounted();
    const input = (await opened(view, cellOf(view, 'Payments', 'Tag')))!;
    expect(view.shadowRoot!.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'gamma'.length]);
  });

  it('asks for nothing to be written when left unchanged, nor when Escape ends it before the input’s blur', async () => {
    const { view, edits } = await mounted();
    leave((await opened(view, cellOf(view, 'Payments', 'Tag')))!);
    await view.updateComplete;
    expect(open(view)).toBeNull();

    const input = (await opened(view, cellOf(view, 'Payments', 'Tag')))!;
    type(input, 'delta');
    press(input, 'Escape');
    // As Chrome does: the input, taken away with the focus, is blurred.
    leave(input);
    await view.updateComplete;
    expect(open(view)).toBeNull();
    expect(edits).toEqual([]);
  });

  it('asks once, on Enter, for the value to be replaced, in its language, naming the value it replaces', async () => {
    const { view, edits } = await mounted();
    const input = (await opened(view, cellOf(view, 'Betaling', 'Name')))!;
    type(input, 'Betalingen');
    press(input, 'Enter');
    // The blur as the input goes asks for nothing more.
    leave(input);
    await view.updateComplete;
    expect(edits).toEqual([
      { elementIri: `${M}betaling`, predicate: SKOS_PREF_LABEL, value: 'Betalingen', previous: 'Betaling', previousLanguage: 'nl', language: 'nl' },
    ]);
  });

  it('keeps an integer one; text it does not admit is refused with a message, Enter keeping the input, marked', async () => {
    const { view, edits } = await mounted();
    let input = (await opened(view, cellOf(view, 'Shop', 'Count')))!;
    type(input, 'twelve');
    press(input, 'Enter');
    await view.updateComplete;
    expect(open(view)).toBe(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(notice(view)).toBe('“twelve” is not a valid integer: nothing was written.');
    // Left, the input closes, the message staying; nothing is asked for.
    leave(input);
    await view.updateComplete;
    expect(open(view)).toBeNull();
    expect(notice(view)).toBe('“twelve” is not a valid integer: nothing was written.');
    expect(edits).toEqual([]);

    input = (await opened(view, cellOf(view, 'Shop', 'Count')))!;
    expect(notice(view)).toBe('');
    type(input, '12');
    press(input, 'Enter');
    expect(edits).toEqual([
      { elementIri: `${M}shop`, predicate: COUNT, value: '12', previous: '7', previousLanguage: '', datatype: XSD + 'integer' },
    ]);
  });

  it('says why a cell of several values — a name in two languages too — or of a link is not edited in place', async () => {
    const { view, edits } = await mounted();
    const cases = [
      ['Name', 'Several values: change them in Properties.'],
      ['Tag', 'Several values: change them in Properties.'],
      ['Status', 'A link: change it in Properties.'],
    ];
    for (const [column, reason] of cases) {
      const cell = cellOf(view, 'Shop', column!);
      expect(cell.title).toBe(reason);
      expect(await opened(view, cell)).toBeNull();
      expect(notice(view)).toBe(reason);
    }
    // Every value shown, a name in another language than English marked with it.
    const shown = [...cellOf(view, 'Shop', 'Name').querySelectorAll('div')].map((d) => d.textContent!.replace(/\s+/g, ' ').trim());
    expect(shown).toEqual(['Shop', 'Winkel nl']);
    expect(edits).toEqual([]);
  });

  it('adds a value to an empty cell written as its column’s values all are, and none where they are links', async () => {
    const { view, edits } = await mounted();
    const input = (await opened(view, cellOf(view, 'Payments', 'Count')))!;
    expect(input.value).toBe('');
    type(input, '3');
    press(input, 'Enter');
    expect(edits).toEqual([{ elementIri: `${M}payments`, predicate: COUNT, value: '3', datatype: XSD + 'integer' }]);
    expect(cellOf(view, 'Payments', 'Status').title).toBe('Add a value in Properties.');
  });

  it('given another catalog, forgets what it said and an edit begun in the last one', async () => {
    const { view, edits } = await mounted();
    await opened(view, cellOf(view, 'Shop', 'Tag'));
    expect(notice(view)).toBe('Several values: change them in Properties.');
    view.viewIri = `${M}another-catalog`;
    await view.updateComplete;
    expect(notice(view)).toBe('');

    view.viewIri = `${M}catalog`;
    await view.updateComplete;
    type((await opened(view, cellOf(view, 'Payments', 'Tag')))!, 'delta');
    view.viewIri = `${M}another-catalog`;
    await view.updateComplete;
    view.viewIri = `${M}catalog`;
    await view.updateComplete;
    // Its text, typed long before, is not there again, to be written once clicked into and left.
    expect(open(view)).toBeNull();
    expect(edits).toEqual([]);
  });
});

// ── A custom property's column, headed by its name (Req 12.5, 12.6) ─────

describe('a custom property’s column, headed by its name (Req 12.5, 12.6)', () => {
  const members = new Set([`${M}shop`, `${M}payments`, `${M}betaling`]);
  const COMPONENT = 'urn:t#Component';

  /**
   * The shop's components with custom properties: the shop's plain, in Dutch, an amount in euros and one of no name;
   * the payments' of two values; the betaling's a pair of none.
   */
  async function withCustom(): Promise<{ store: OxigraphRdfStore; pairs: Record<string, string> }> {
    const store = await loaded();
    const pairs = {
      shopCost: addCustomProperty(store, `${M}shop`, 'Cost center', '4711'),
      shopBudget: addCustomProperty(store, `${M}shop`, 'Budget', '450.50', undefined, undefined, 'EUR'),
      shopNote: addCustomProperty(store, `${M}shop`, 'Omschrijving', 'Winkel', undefined, 'nl'),
      shopLoose: addCustomProperty(store, `${M}shop`, '', 'loose'),
      paymentsOwner: addCustomProperty(store, `${M}payments`, 'Owner', 'Finance'),
      betalingCost: addCustomProperty(store, `${M}betaling`, 'Cost center', undefined),
    };
    addCustomPropertyValues(store, pairs.paymentsOwner, [{ value: 'Treasury' }]);
    return { store, pairs };
  }
  const read = (store: OxigraphRdfStore) => {
    const quads = modelQuads(store);
    const isProperty = propertyStatements(store, quads);
    const customOf = (owner: string) => customPropertiesOf(store, owner);
    const columns = discoverColumns(quads, COMPONENT, members, isProperty, customOf);
    return { columns, rows: buildCatalogRows(quads, COMPONENT, columns, members, isProperty, customOf) };
  };

  it('has a column for each name, headed by it among the others, and none of the pairs’ IRIs', async () => {
    const { columns } = read((await withCustom()).store);
    expect(columns.map((c) => c.label)).toEqual([
      'Name',
      'Definition',
      'Budget',
      'Cost center',
      'Count',
      'Created',
      'Omschrijving',
      'Owner',
      'Status',
      'Tag',
      'Unnamed property',
    ]);
    expect(columns.find((c) => c.label === 'Cost center')).toEqual({ predicate: customPropertyKey('Cost center'), label: 'Cost center', customName: 'Cost center' });
    expect(columns.find((c) => c.label === 'Unnamed property')).toMatchObject({ predicate: customPropertyKey(''), customName: '' });
    expect(columns.some((c) => c.predicate === CUSTOM_PROPERTY)).toBe(false);
  });

  it('holds every value of every pair of a name, a pair of none as one that says nothing', async () => {
    const { store, pairs } = await withCustom();
    const { rows } = read(store);
    const row = (iri: string) => rows.find((r) => r.iri === iri)!;
    expect(row(`${M}shop`).custom.get(customPropertyKey('Budget'))).toEqual([{ pair: pairs.shopBudget, said: { value: '450.50', currency: 'EUR' } }]);
    expect(row(`${M}shop`).custom.get(customPropertyKey('Omschrijving'))).toEqual([{ pair: pairs.shopNote, said: { value: 'Winkel', language: 'nl' } }]);
    expect(row(`${M}payments`).custom.get(customPropertyKey('Owner'))!.map((v) => v.said!.value)).toEqual(['Finance', 'Treasury']);
    expect(row(`${M}betaling`).custom.get(customPropertyKey('Cost center'))).toEqual([{ pair: pairs.betalingCost }]);
    expect(row(`${M}payments`).custom.has(customPropertyKey('Cost center'))).toBe(false);
    expect(row(`${M}shop`).properties.has(CUSTOM_PROPERTY)).toBe(false);
  });

  it('edits one value in place, in its pair, and an empty cell as its column’s values are all written', () => {
    const plain: CatalogCustomValue = { pair: 'urn:p#1', said: { value: '4711' } };
    expect(customCellEditing([plain])).toEqual({ editable: true, text: '4711', of: plain });
    expect(customCellEditing([{ pair: 'urn:p#2' }])).toEqual({ editable: true, text: '', of: { pair: 'urn:p#2' } });
    expect(customCellEditing([plain, { pair: 'urn:p#3', said: { value: 'x' } }])).toEqual({
      editable: false,
      reason: 'Several values: change them in Properties.',
    });
    const dutch = (value: string): CatalogCustomValue => ({ pair: `urn:p#${value}`, said: { value, language: 'nl' } });
    expect(customWrittenAlike([dutch('a'), dutch('b'), { pair: 'urn:p#none' }])).toEqual({ language: 'nl' });
    expect(customWrittenAlike([{ pair: 'urn:p#4', said: { value: '1', currency: 'EUR' } }])).toEqual({ currency: 'EUR' });
    expect(customWrittenAlike([])).toEqual({});
    expect(customWrittenAlike([dutch('a'), plain])).toBeUndefined();
    expect(customWrittenAlike([{ pair: 'urn:p#5', said: { value: '7', datatype: XSD + 'integer' } }])).toBeUndefined();
    expect(customCellEditing([], { language: 'nl' })).toEqual({ editable: true, text: '', as: { language: 'nl' } });
    expect(customCellEditing([], undefined)).toEqual({ editable: false, reason: 'Add a value in Properties.' });
    // A custom property's value is written as text: only none is refused.
    expect(refusal('twelve')).toBe('');
    expect(refusal(' ')).toBe('Nothing was written: a value is removed in Properties.');
  });

  describe('in the catalog', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    async function mounted(store: RdfStore, viewManager?: ViewManager, record?: (apply: () => void) => unknown) {
      const view = document.createElement('catalog-view');
      view.rdfStore = store;
      if (viewManager) view.viewManager = viewManager;
      if (record) view.record = record;
      view.viewIri = `${M}catalog`;
      document.body.appendChild(view);
      await view.updateComplete;
      const edits: CatalogEditDetail[] = [];
      view.addEventListener('catalog-edit', (e) => edits.push((e as CustomEvent<CatalogEditDetail>).detail));
      return { view, edits };
    }
    const headers = (view: CatalogView) => [...view.shadowRoot!.querySelectorAll('th')].map((th) => th.textContent!.trim());
    const cellOf = (view: CatalogView, name: string, column: string): HTMLTableCellElement => {
      const row = [...view.shadowRoot!.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('td')!.textContent!.includes(name))!;
      return row.querySelectorAll('td')[headers(view).indexOf(column)] as HTMLTableCellElement;
    };
    const edit = async (view: CatalogView, name: string, column: string, text: string) => {
      doubleClick(cellOf(view, name, column));
      await view.updateComplete;
      const input = view.shadowRoot!.querySelector<HTMLInputElement>('.cell-input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await view.updateComplete;
    };
    const notice = (view: CatalogView) => view.shadowRoot!.querySelector('.catalog-notice')?.textContent?.trim() ?? '';

    it('shows each value as the Properties tab does: its language where not English, an amount with its currency', async () => {
      const { view } = await mounted((await withCustom()).store);
      expect(headers(view)).toContain('Cost center');
      expect(headers(view)).not.toContain('additionalProperty');
      const shown = (name: string, column: string) => cellOf(view, name, column).textContent!.replace(/\s+/g, ' ').trim();
      expect(shown('Shop', 'Budget')).toBe('450.50 EUR');
      expect(cellOf(view, 'Shop', 'Budget').querySelector('.language')!.getAttribute('title')).toBe('Currency');
      expect(shown('Shop', 'Omschrijving')).toBe('Winkel nl');
      expect(shown('Shop', 'Unnamed property')).toBe('loose');
      expect(shown('Betaling', 'Cost center')).toBe('');
    });

    it('asks for a value to be replaced in its pair, a pair of none given one, and a pair added where there is none', async () => {
      const { store, pairs } = await withCustom();
      const { view, edits } = await mounted(store);
      const custom = (elementIri: string, customName: string) => ({ elementIri, predicate: CUSTOM_PROPERTY, customName });

      await edit(view, 'Shop', 'Cost center', '4712');
      await edit(view, 'Shop', 'Budget', '500');
      await edit(view, 'Betaling', 'Cost center', '4800');
      // None: the column's values are text, none of them in a language; in Dutch, an Omschrijving in Dutch.
      await edit(view, 'Payments', 'Cost center', '4900');
      await edit(view, 'Betaling', 'Omschrijving', 'Kassa');
      expect(edits).toEqual([
        { ...custom(`${M}shop`, 'Cost center'), value: '4712', pair: pairs.shopCost, pairValue: { value: '4711' }, previous: '4711' },
        { ...custom(`${M}shop`, 'Budget'), value: '500', pair: pairs.shopBudget, pairValue: { value: '450.50', currency: 'EUR' }, previous: '450.50' },
        { ...custom(`${M}betaling`, 'Cost center'), value: '4800', pair: pairs.betalingCost },
        { ...custom(`${M}payments`, 'Cost center'), value: '4900' },
        { ...custom(`${M}betaling`, 'Omschrijving'), value: 'Kassa', language: 'nl' },
      ]);
    });

    it('says why a cell of several values is not edited in place, and refuses none', async () => {
      const { view, edits } = await mounted((await withCustom()).store);
      const owner = cellOf(view, 'Payments', 'Owner');
      expect(owner.title).toBe('Several values: change them in Properties.');
      doubleClick(owner);
      await view.updateComplete;
      expect(view.shadowRoot!.querySelector('.cell-input')).toBeNull();
      expect(notice(view)).toBe('Several values: change them in Properties.');
      await edit(view, 'Shop', 'Cost center', '');
      expect(notice(view)).toBe('Nothing was written: a value is removed in Properties.');
      expect(edits).toEqual([]);
    });

    it('adds the elements of a type, and takes one out, each a change it asks to be recorded as one step (Req 12.6)', async () => {
      const store = await loaded();
      const IN_VIEW = NAMESPACES.arch + 'inView';
      const { namedNode, quad } = DataFactory;
      let recording = false;
      const outside: string[] = [];
      const membership = (iri: string) => quad(namedNode(iri), namedNode(IN_VIEW), namedNode(`${M}catalog`)) as unknown as Quad;
      const viewManager = {
        addMember: vi.fn((_view: string, iri: string) => (recording ? store.addQuads([membership(iri)]) : outside.push(iri))),
        removeMember: vi.fn((_view: string, iri: string) => (recording ? store.removeQuads([membership(iri)]) : outside.push(iri))),
      } as unknown as ViewManager;
      const record = vi.fn((apply: () => void) => {
        recording = true;
        try {
          apply();
        } finally {
          recording = false;
        }
      });
      const { view } = await mounted(store, viewManager, record);
      // Add › the actors: the customer, in one change.
      const select = view.shadowRoot!.querySelector<HTMLSelectElement>('.view-add select')!;
      select.value = 'urn:t#Actor';
      select.dispatchEvent(new Event('change'));
      await view.updateComplete;
      expect(record).toHaveBeenCalledTimes(1);
      expect(store.getQuads(namedNode(`${M}customer`) as unknown as NamedNode, namedNode(IN_VIEW) as unknown as NamedNode)).toHaveLength(1);
      // ✕ on the shop's row: another.
      const shopRow = [...view.shadowRoot!.querySelectorAll('tbody tr')].find((tr) => tr.textContent!.includes('Shop'))!;
      shopRow.querySelector<HTMLButtonElement>('td.row-actions button')!.click();
      await view.updateComplete;
      expect(record).toHaveBeenCalledTimes(2);
      expect(store.getQuads(namedNode(`${M}shop`) as unknown as NamedNode, namedNode(IN_VIEW) as unknown as NamedNode)).toHaveLength(0);
      expect(outside).toEqual([]);
    });
  });
});
