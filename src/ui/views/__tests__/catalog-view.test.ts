// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { Quad, NamedNode, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { propertyStatements } from '../../concept-properties.js';
import {
  CatalogView,
  type CatalogRow,
  type CatalogEditDetail,
  type CatalogSelectDetail,
  type CatalogColumn,
  iriLabel,
  discoverColumns,
  buildCatalogRows,
  cellEditing,
  refusal,
  writtenAlike,
} from '../catalog-view.js';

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
        { predicate: SKOS_PREF_LABEL, label: 'prefLabel' },
        { predicate: CUSTOM_PROP, label: 'priority' },
      ];
      const rows: CatalogRow[] = [
        { iri: 'ex:bp1', properties: new Map([[SKOS_PREF_LABEL, [lit('Alpha')]], [CUSTOM_PROP, [lit('high')]]]) },
      ];
      const o = renderView({ typeFilter: TYPE_BP, _columns: cols, _rows: rows });
      expect(o).toContain('prefLabel');
      expect(o).toContain('priority');
      expect(o).toContain('Alpha');
      expect(o).toContain('high');
    });

    it('renders type label in header', () => {
      const o = renderView({
        typeFilter: TYPE_BP,
        _columns: [{ predicate: SKOS_PREF_LABEL, label: 'prefLabel' }],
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
    expect(columns.map((c) => c.label)).toEqual(['prefLabel', 'definition', 'count', 'created', 'status', 'tag']);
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
  const notice = (view: CatalogView) => view.shadowRoot!.querySelector('.catalog-notice')?.textContent?.trim() ?? '';
  const open = (view: CatalogView) => view.shadowRoot!.querySelector('.cell-input');

  it('takes the focus when double-clicked, its text selected: typed over, or left by a click elsewhere', async () => {
    const { view } = await mounted();
    const input = (await opened(view, cellOf(view, 'Payments', 'tag')))!;
    expect(view.shadowRoot!.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'gamma'.length]);
  });

  it('asks for nothing to be written when left unchanged, nor when Escape ends it before the input’s blur', async () => {
    const { view, edits } = await mounted();
    leave((await opened(view, cellOf(view, 'Payments', 'tag')))!);
    await view.updateComplete;
    expect(open(view)).toBeNull();

    const input = (await opened(view, cellOf(view, 'Payments', 'tag')))!;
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
    const input = (await opened(view, cellOf(view, 'Betaling', 'prefLabel')))!;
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
    let input = (await opened(view, cellOf(view, 'Shop', 'count')))!;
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

    input = (await opened(view, cellOf(view, 'Shop', 'count')))!;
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
      ['prefLabel', 'Several values: change them in Properties.'],
      ['tag', 'Several values: change them in Properties.'],
      ['status', 'A link: change it in Properties.'],
    ];
    for (const [column, reason] of cases) {
      const cell = cellOf(view, 'Shop', column!);
      expect(cell.title).toBe(reason);
      expect(await opened(view, cell)).toBeNull();
      expect(notice(view)).toBe(reason);
    }
    // Every value shown, a name in another language than English marked with it.
    const shown = [...cellOf(view, 'Shop', 'prefLabel').querySelectorAll('div')].map((d) => d.textContent!.replace(/\s+/g, ' ').trim());
    expect(shown).toEqual(['Shop', 'Winkel nl']);
    expect(edits).toEqual([]);
  });

  it('adds a value to an empty cell written as its column’s values all are, and none where they are links', async () => {
    const { view, edits } = await mounted();
    const input = (await opened(view, cellOf(view, 'Payments', 'count')))!;
    expect(input.value).toBe('');
    type(input, '3');
    press(input, 'Enter');
    expect(edits).toEqual([{ elementIri: `${M}payments`, predicate: COUNT, value: '3', datatype: XSD + 'integer' }]);
    expect(cellOf(view, 'Payments', 'status').title).toBe('Add a value in Properties.');
  });

  it('given another catalog, forgets what it said and an edit begun in the last one', async () => {
    const { view, edits } = await mounted();
    await opened(view, cellOf(view, 'Shop', 'tag'));
    expect(notice(view)).toBe('Several values: change them in Properties.');
    view.viewIri = `${M}another-catalog`;
    await view.updateComplete;
    expect(notice(view)).toBe('');

    view.viewIri = `${M}catalog`;
    await view.updateComplete;
    type((await opened(view, cellOf(view, 'Payments', 'tag')))!, 'delta');
    view.viewIri = `${M}another-catalog`;
    await view.updateComplete;
    view.viewIri = `${M}catalog`;
    await view.updateComplete;
    // Its text, typed long before, is not there again, to be written once clicked into and left.
    expect(open(view)).toBeNull();
    expect(edits).toEqual([]);
  });
});
