import { describe, it, expect, vi } from 'vitest';
import { DataFactory, Parser } from 'n3';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { convertCustomProperty, renameCustomProperty } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { customKey } from '../property-picker.js';
import type { Quad, NamedNode, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { ElementManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import {
  PropertyPanel,
  PROFILE_FIELD,
  type PropertyEntry,
  type PropertyEditDetail,
  colourCode,
  colourFromText,
  buildPropertyEntries,
} from '../property-panel.js';
import { extractShaclShapes, extractSubjectShapes, type ShaclPropertyShape } from '../../property-shapes.js';

describe('a colour typed or pasted as its code (Req 3.37)', () => {
  it('takes a hex code with or without its #, short or long, in any case, as la-gram writes colours', () => {
    expect(colourFromText('#1A73E8', undefined)).toBe('#1a73e8');
    expect(colourFromText('  1a73e8 ', undefined)).toBe('#1a73e8');
    expect(colourFromText('#17e', undefined)).toBe('#1177ee');
    expect(colourFromText('17E', undefined)).toBe('#1177ee');
    expect(colourFromText('rgb(26, 115, 232)', undefined)).toBe('#1a73e8');
  });

  it('keeps the opacity set unless the code gives its own', () => {
    expect(colourFromText('#1a73e8', '#ff000080')).toBe('#1a73e880');
    expect(colourFromText('rgb(26, 115, 232)', '#ff000080')).toBe('#1a73e880');
    expect(colourFromText('#1a73e840', '#ff000080')).toBe('#1a73e840');
    expect(colourFromText('#17e8', undefined)).toBe('#1177ee88');
    expect(colourFromText('rgba(26, 115, 232, 0.5)', undefined)).toBe('#1a73e880');
    // Opaque given: opaque.
    expect(colourFromText('#1a73e8ff', '#ff000080')).toBe('#1a73e8');
  });

  it('refuses what is not a colour code', () => {
    for (const text of ['', 'blue', '#12345', '#1a73e', 'zzz', '#ggg', 'rgb(1, 2)']) expect(colourFromText(text, undefined), text).toBeUndefined();
  });

  it('shows a colour as its code: #rrggbb, with its opacity when not opaque; nothing for none', () => {
    expect(colourCode('#1A73E8')).toBe('#1a73e8');
    expect(colourCode('#1a73e880')).toBe('#1a73e880');
    expect(colourCode('rgba(26, 115, 232, 50%)')).toBe('#1a73e880');
    expect(colourCode(undefined)).toBe('');
    expect(colourCode('red')).toBe('');
  });
});

// ── Helpers ─────────────────────────────────────────────────────────────

function makeQuad(s: string, p: string, o: string): Quad {
  return {
    subject: { value: s, termType: 'NamedNode' } as NamedNode,
    predicate: { value: p, termType: 'NamedNode' } as NamedNode,
    object: { value: o, termType: 'Literal' },
    graph: { value: '', termType: 'DefaultGraph' },
  } as unknown as Quad;
}

const RDF_TYPE = NAMESPACES.rdf + 'type';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';
const XSD_STRING = NAMESPACES.xsd + 'string';
const XSD_INTEGER = NAMESPACES.xsd + 'integer';

const SH = NAMESPACES.sh;

function sampleQuads(iri: string): Quad[] {
  return [
    makeQuad(iri, RDF_TYPE, 'https://example.org/BusinessProcess'),
    makeQuad(iri, SKOS_PREF_LABEL, 'My Process'),
    makeQuad(iri, SKOS_DEFINITION, 'A sample business process'),
    makeQuad(iri, 'https://example.org/custom', 'custom-value'),
  ];
}

function sampleShaclQuads(typeIri: string): Quad[] {
  const shapeIri = 'https://example.org/shapes/BPShape';
  const propShape1 = 'https://example.org/shapes/BPShape/label';
  const propShape2 = 'https://example.org/shapes/BPShape/count';
  return [
    makeQuad(shapeIri, SH + 'targetClass', typeIri),
    makeQuad(shapeIri, SH + 'property', propShape1),
    makeQuad(propShape1, SH + 'path', SKOS_PREF_LABEL),
    makeQuad(propShape1, SH + 'name', 'Label'),
    makeQuad(propShape1, SH + 'datatype', XSD_STRING),
    makeQuad(propShape1, SH + 'minCount', '1'),
    makeQuad(propShape1, SH + 'maxCount', '1'),
    makeQuad(shapeIri, SH + 'property', propShape2),
    makeQuad(propShape2, SH + 'path', 'https://example.org/count'),
    makeQuad(propShape2, SH + 'name', 'Count'),
    makeQuad(propShape2, SH + 'datatype', XSD_INTEGER),
    makeQuad(propShape2, SH + 'minCount', '0'),
  ];
}

function mockRdfStore(quads: Quad[]): RdfStore {
  return {
    addQuads: vi.fn(),
    removeQuads: vi.fn(),
    getQuads: vi.fn((subject?: NamedNode | null) => {
      if (!subject) return quads;
      return quads.filter((q) => q.subject.value === subject.value);
    }),
    query: vi.fn(),
    update: vi.fn(),
  };
}

function mockElementManager(): ElementManager {
  return {
    createElement: vi.fn(),
    updateProperty: vi.fn(),
    deleteElement: vi.fn(),
    updateLayout: vi.fn(),
  };
}

// ── Tests ───────────────────────────────────────────────────────────────


/** `_onPropertyChange` on a bare context: what it calls bound to it, as a panel has it. */
function editor(ctx: any): (entry: unknown, value: string) => void {
  for (const m of ['_emit', '_multiple']) ctx[m] ??= (PropertyPanel.prototype as any)[m].bind(ctx);
  ctx.selectedIris ??= [];
  return (PropertyPanel.prototype as any)._onPropertyChange.bind(ctx);
}

/** `_loadProperties` on a bare context: what it calls bound to it, as a panel has it. */
function loader(ctx: any): () => void {
  for (const m of ['_readEntries', '_multiple', '_curieOf']) {
    ctx[m] ??= (PropertyPanel.prototype as any)[m].bind(ctx);
  }
  ctx._others ??= [];
  ctx.selectedIris ??= [];
  return (PropertyPanel.prototype as any)._loadProperties.bind(ctx);
}

describe('extractShaclShapes', () => {
  it('extracts property shapes for a matching target class', () => {
    const typeIri = 'https://example.org/BusinessProcess';
    const shapes = extractShaclShapes(sampleShaclQuads(typeIri), typeIri);
    expect(shapes).toHaveLength(2);
    expect(shapes[0].path).toBe(SKOS_PREF_LABEL);
    expect(shapes[0].name).toBe('Label');
    expect(shapes[0].datatype).toBe(XSD_STRING);
    expect(shapes[0].minCount).toBe(1);
    expect(shapes[0].maxCount).toBe(1);
  });

  it('returns empty array when no shape targets the type', () => {
    const shapes = extractShaclShapes(sampleShaclQuads('https://example.org/BP'), 'https://other/Type');
    expect(shapes).toEqual([]);
  });

  it('handles shapes with optional fields', () => {
    const typeIri = 'https://example.org/BusinessProcess';
    const shapes = extractShaclShapes(sampleShaclQuads(typeIri), typeIri);
    const countShape = shapes.find((s) => s.path === 'https://example.org/count');
    expect(countShape).toBeDefined();
    expect(countShape!.name).toBe('Count');
    expect(countShape!.datatype).toBe(XSD_INTEGER);
    expect(countShape!.minCount).toBe(0);
    expect(countShape!.maxCount).toBeUndefined();
  });

  it('returns empty for empty shapes graph', () => {
    expect(extractShaclShapes([], 'https://example.org/Type')).toEqual([]);
  });
});

describe('buildPropertyEntries', () => {
  const iri = 'https://example.org/elem1';

  it('builds entries from quads', () => {
    const entries = buildPropertyEntries(sampleQuads(iri), []);
    expect(entries.length).toBe(4);
  });

  it('leaves out a relationship’s rdf:reifies: la-gram keeps it in step with the ends and type', () => {
    const { namedNode, quad } = DataFactory;
    const reifies = quad(
      namedNode(iri),
      namedNode(NAMESPACES.rdf + 'reifies'),
      quad(namedNode('urn:a'), namedNode('urn:p'), namedNode('urn:b')) as never,
    ) as unknown as Quad;
    const entries = buildPropertyEntries([...sampleQuads(iri), reifies], []);
    expect(entries.map((e) => e.predicate)).not.toContain(NAMESPACES.rdf + 'reifies');
  });

  it('marks rdf:type as readonly', () => {
    const entries = buildPropertyEntries(sampleQuads(iri), []);
    const typeEntry = entries.find((e) => e.predicate === RDF_TYPE);
    expect(typeEntry?.readonly).toBe(true);
  });

  it('marks non-type entries as editable', () => {
    const entries = buildPropertyEntries(sampleQuads(iri), []);
    const labelEntry = entries.find((e) => e.predicate === SKOS_PREF_LABEL);
    expect(labelEntry?.readonly).toBe(false);
  });

  it('sorts rdf:type first, then prefLabel, definition, then the rest by label', () => {
    const entries = buildPropertyEntries(sampleQuads(iri), []);
    expect(entries.map((e) => e.predicate)).toEqual([
      RDF_TYPE,
      SKOS_PREF_LABEL,
      SKOS_DEFINITION,
      'https://example.org/custom',
    ]);
  });

  it('lists the name and the definition even without a value, empty, to be filled in', () => {
    const entries = buildPropertyEntries([makeQuad(iri, RDF_TYPE, 'https://example.org/BP')], []);
    expect(entries.map((e) => [e.predicate, e.value])).toEqual([
      [RDF_TYPE, 'https://example.org/BP'],
      [SKOS_PREF_LABEL, ''],
      [SKOS_DEFINITION, ''],
    ]);
    expect(entries.slice(1).every((e) => !e.readonly && !e.custom)).toBe(true);
  });

  it('takes the SHACL shape’s datatype and cardinality; names the fields every concept has as a modeller knows them', () => {
    const shapes: ShaclPropertyShape[] = [
      { path: SKOS_PREF_LABEL, name: 'prefLabel', datatype: XSD_STRING, minCount: 1 },
      { path: 'https://example.org/custom', name: 'Cost centre' },
    ];
    const entries = buildPropertyEntries(sampleQuads(iri), shapes);
    const labelEntry = entries.find((e) => e.predicate === SKOS_PREF_LABEL);
    expect(labelEntry?.label).toBe('Name');
    expect(labelEntry?.datatype).toBe(XSD_STRING);
    expect(labelEntry?.minCount).toBe(1);
    expect(entries.map((e) => e.label)).toEqual(['Type', 'Name', 'Definition', 'Cost centre']);
  });

  it('names a field by its shape or its vocabulary when that is more than its local name, else by the local name in words', () => {
    const names: Record<string, string> = {
      'https://example.org/hasOwner': 'owned by',
      'https://example.org/serves': 'serves',
    };
    const quads = [
      makeQuad(iri, 'https://example.org/custom', 'x'),
      makeQuad(iri, 'https://example.org/hasOwner', 'x'),
      makeQuad(iri, 'https://example.org/serves', 'x'),
      makeQuad(iri, 'https://example.org/modelRepresentsSystem', 'x'),
      makeQuad(iri, 'https://example.org/source', 'x'),
    ];
    const shapes: ShaclPropertyShape[] = [{ path: 'https://example.org/source', name: 'source' }];
    const label = (p: string) => buildPropertyEntries(quads, shapes, (x) => names[x]).find((e) => e.predicate === p)?.label;
    expect(label('https://example.org/custom')).toBe('Custom');
    expect(label('https://example.org/hasOwner')).toBe('Owned by');
    expect(label('https://example.org/serves')).toBe('Serves');
    expect(label('https://example.org/modelRepresentsSystem')).toBe('Model represents system');
    expect(label('https://example.org/source')).toBe('Source');
  });

  it('names a link by what the loaded data calls it, else by its local name in words', () => {
    const iriQuad = (s: string, p: string, o: string): Quad =>
      ({ ...makeQuad(s, p, o), object: { value: o, termType: 'NamedNode' } }) as unknown as Quad;
    const names: Record<string, string> = { 'https://example.org/m/model': 'Shop architecture' };
    const entries = buildPropertyEntries(
      [
        iriQuad(iri, RDF_TYPE, 'https://meta.linked.archi/archimate4/onto#ApplicationComponent'),
        iriQuad(iri, NAMESPACES.arch + 'inModel', 'https://example.org/m/model'),
        makeQuad(iri, SKOS_PREF_LABEL, 'Web shop'),
      ],
      [],
      (x) => names[x],
    );
    expect(entries.map((e) => [e.label, e.valueLabel])).toEqual([
      ['Type', 'Application Component'],
      ['Model', 'Shop architecture'],
      ['Name', undefined],
      ['Definition', undefined],
    ]);
  });

  it('returns empty for empty quads', () => {
    expect(buildPropertyEntries([], [])).toEqual([]);
  });

  it('lists type, inModel, prefLabel, definition, then every other property by label; leaves out inView', () => {
    const ARCH = NAMESPACES.arch;
    const AM4 = 'https://meta.linked.archi/archimate4/onto#';
    const quads = [
      makeQuad(iri, 'https://example.org/props#owner', 'Team A'),
      makeQuad(iri, ARCH + 'inView', 'https://example.org/m/view-1'),
      makeQuad(iri, 'https://example.org/props#cost', '100'),
      makeQuad(iri, AM4 + 'serves', 'https://example.org/m/element-2'),
      makeQuad(iri, SKOS_PREF_LABEL, 'Order Service'),
      makeQuad(iri, ARCH + 'inModel', 'https://example.org/m/model'),
      makeQuad(iri, RDF_TYPE, AM4 + 'ApplicationComponent'),
    ];
    const entries = buildPropertyEntries(quads, []);
    expect(entries.map((e) => e.label)).toEqual(['Type', 'Model', 'Name', 'Definition', 'Cost', 'Owner', 'Serves']);
    expect(entries.filter((e) => e.custom).map((e) => e.label)).toEqual(['Cost', 'Owner', 'Serves']);
  });

  it('orders a relationship the same way: its source and target are among the rest', () => {
    const ARCH = NAMESPACES.arch;
    const quads = [
      makeQuad(iri, ARCH + 'inView', 'https://example.org/m/view-1'),
      makeQuad(iri, ARCH + 'target', 'https://example.org/m/element-2'),
      makeQuad(iri, 'https://example.org/props#weight', '3'),
      makeQuad(iri, ARCH + 'inModel', 'https://example.org/m/model'),
      makeQuad(iri, ARCH + 'source', 'https://example.org/m/element-1'),
      makeQuad(iri, RDF_TYPE, 'https://meta.linked.archi/archimate4/onto#Serving'),
    ];
    expect(buildPropertyEntries(quads, []).map((e) => e.label)).toEqual([
      'Type',
      'Model',
      'Name',
      'Definition',
      'Source',
      'Target',
      'Weight',
    ]);
  });
});

describe('PropertyPanel', () => {
  it('exports the class', () => {
    expect(PropertyPanel).toBeDefined();
  });

  it('has static styles', () => {
    expect((PropertyPanel as any).styles).toBeDefined();
  });

  it('has render on prototype', () => {
    expect(typeof PropertyPanel.prototype.render).toBe('function');
  });

  describe('render template', () => {
    function makeCtx(overrides: Record<string, unknown> = {}) {
      const ctx: any = {
        selectedIri: '',
        elementManager: undefined,
        rdfStore: undefined,
        shapesGraph: undefined,
        _entries: [],
        _shapes: new Map(),
        _pickedPredicate: '',
        _newValue: '',
        // Nothing in the page has the cursor.
        getRootNode: () => ({ activeElement: null }),
        dispatchEvent: vi.fn(),
        catalog: undefined,
        _shownIris: new Set(),
        _openFolds: new Set(),
        _addingValueTo: '',
        _acrossModel: '',
        _convertTo: undefined,
        _owners: new Map(),
        _propertyOwners: new Map(),
        _suggestOutside: true,
        _listIris: false,
        _filter: '',
        _curies: new Map(),
        _newLanguage: '',
        selectedIris: [],
        _others: [],
        ...overrides,
      };
      // Bind methods from prototype
      for (const m of [
        '_renderEntry',
        '_isTextArea',
        '_inputType',
        '_onPropertyChange',
        '_loadProperties',
        '_renderHeading',
        '_renderAdd',
        '_renderNewValue',
        '_renderRelationships',
        '_renderViews',
        'selectTab',
        '_onTabKey',
        '_renderRemove',
        '_emit',
        '_remove',
        '_add',
        '_renderTypeChoice',
        '_irisShown',
        '_toggleIris',
        '_renderLabel',
        '_renderIris',
        '_renderNamed',
        '_renderId',
        '_renderDerivation',
        '_renderContextNames',
        '_renderContextPictures',
        '_hasContextPictures',
        '_renderConceptLooks',
        '_hasConceptLooks',
        '_renderDrawingLooks',
        '_renderDrawingPictures',
        '_renderFold',
        '_valueKind',
        '_renderValue',
        '_renderPropertyList',
        '_renderPropertyRow',
        '_startAdding',
        '_stopAdding',
        '_emitAdd',
        '_addChoices',
        '_suggested',
        '_renderSuggested',
        '_renderSuggestedRow',
        '_renderSuggestedValue',
        '_addSuggested',
        '_datatypeOf',
        '_renderValueControl',
        '_allSuggestions',
        '_proposals',
        '_proposalFor',
        '_proposalNote',
        '_proposedOptions',
        '_linkOptions',
        '_renderAddValueRow',
        '_startAddingValue',
        '_stopAddingValue',
        '_addValue',
        '_addValueRow',
        '_takesAnotherValue',
        '_renderProvenance',
        '_takesLinks',
        '_renderRelationshipGroup',
        '_toggleRelationships',
        '_renderReferencedFrom',
        '_renderFigureText',
        '_renderReference',
        '_renderOpens',
        '_renameCustom',
        '_renderRename',
        '_ownersOf',
        '_takeProposed',
        '_notPresent',
        '_outsideElsewhere',
        '_setSuggestOutside',
        '_renderPropertiesTab',
        '_renderListBar',
        '_filtered',
        '_filterWords',
        '_suggestionMatches',
        '_curieOf',
        '_setListIris',
        '_proposalGroup',
        '_ownFindings',
        '_findingsOf',
        '_findingsElsewhere',
        '_renderFindings',
        '_renderFindingsElsewhere',
        '_languageApplies',
        '_defaultLanguage',
        '_languageOptions',
        '_renderLanguageField',
        '_readEntries',
        '_multiple',
        '_rowsOf',
        '_renderRows',
        '_keyOf',
        '_sharedProperties',
        '_renderSharedTab',
        '_renderDifferingRow',
        '_setOnEach',
        '_removeFromEach',
        '_renderLanguageList',
        '_renderScope',
        '_renderConvert',
        '_convertCustom',
        '_conversionTarget',
        '_canMakeCustom',
        '_renderMakeCustom',
        '_makeCustom',
        '_propertyOwnersOf',
        '_pairFindings',
        '_suggestedLanguage',
        '_addSuggestedOnLeave',
        '_addSuggestedFrom',
        '_findingsByFocus',
        'storeChanged',
      ]) {
        if (typeof (PropertyPanel.prototype as any)[m] === 'function') {
          ctx[m] = (PropertyPanel.prototype as any)[m].bind(ctx);
        }
      }
      return ctx;
    }

    const esc = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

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
      // `repeat(items, key, template)`: each item's template.
      if (t._$litDirective$ && Array.isArray(t.values?.[0]) && typeof t.values.at(-1) === 'function') {
        return t.values[0].map((item: unknown, i: number) => flat(t.values.at(-1)(item, i))).join('');
      }
      return String(t ?? '');
    }

    function renderPanel(overrides: Record<string, unknown> = {}): string {
      const ctx = makeCtx(overrides);
      return flat((PropertyPanel.prototype as any).render.call(ctx));
    }

    it('shows "No element selected" when no IRI', () => {
      const o = renderPanel();
      expect(o).toContain('No element selected');
    });

    it('renders property entries when selectedIri is set', () => {
      const entries: PropertyEntry[] = [
        { predicate: RDF_TYPE, label: 'type', value: 'https://example.org/BP', readonly: true },
        { predicate: SKOS_PREF_LABEL, label: 'prefLabel', value: 'My Process', readonly: false },
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries });
      expect(o).toContain('Properties');
      expect(o).toContain('type');
      expect(o).toContain('prefLabel');
      expect(o).not.toContain('No element selected');
    });

    it('says what derived a relationship and from what, and offers to confirm a potential one', () => {
      const premises = [
        { iri: 'https://example.org/r1', label: 'K8s Cluster → Azure Cloud' },
        { iri: 'https://example.org/r2', label: 'Azure Cloud → Postgres DB' },
      ];
      const potential = renderPanel({
        selectedIri: 'https://example.org/d1',
        heading: { kind: 'Potential relationship', derivation: { certainty: 'potential', confirmed: false, rule: 'PDR8', premises } },
      });
      expect(potential).toContain('Potential relationship information');
      expect(potential).toContain('Potential: may hold');
      expect(potential).toContain('PDR8');
      expect(potential).toContain('K8s Cluster → Azure Cloud');
      expect(potential).toContain('Azure Cloud → Postgres DB');
      expect(potential).toContain('confirm-derivation');

      const valid = renderPanel({
        selectedIri: 'https://example.org/d2',
        heading: { kind: 'Derived relationship', derivation: { certainty: 'valid', confirmed: false, rule: 'DR2', premises } },
      });
      expect(valid).toContain('Derived, valid');
      expect(valid).toContain('DR2');
      expect(valid).not.toContain('confirm-derivation');

      const confirmed = renderPanel({
        selectedIri: 'https://example.org/d1',
        heading: { kind: 'Relationship', derivation: { certainty: 'potential', confirmed: true, rule: 'PDR8', premises } },
      });
      expect(confirmed).toContain('Confirmed: proposed as a potential derivation');
      expect(confirmed).not.toContain('confirm-derivation');

      expect(renderPanel({ selectedIri: 'https://example.org/r1', heading: { kind: 'Relationship' } })).not.toContain('Derivation');
    });

    const TABBED: PropertyEntry[] = [
      { predicate: RDF_TYPE, label: 'Type', value: 'https://example.org/BP', valueLabel: 'BP', readonly: true, isIri: true },
      { predicate: SKOS_PREF_LABEL, label: 'Name', value: 'Web', readonly: false },
      { predicate: 'https://example.org/cost', label: 'Cost', value: '1', readonly: false, custom: true },
      { predicate: 'https://example.org/owner', label: 'Owner', value: 'A', readonly: false, custom: true },
    ];
    const ANALYSIS = { relationships: [], views: [{ iri: 'https://example.org/v1', label: 'Main' }] };

    it('shows a view reference’s Text — its view’s name greyed with none of its own — and what it Opens, with Open and Change… (VR-4, VR-8)', () => {
      const node = 'https://example.org/view/1#node-1';
      const views = [{ iri: 'https://example.org/view/2', label: 'Payments', kind: 'Diagram' as const }];
      const heading = (reference: Record<string, unknown>) => ({ kind: 'View reference', figure: { kind: 'reference' }, reference: { nodeIri: node, views, ...reference } });
      const none = renderPanel({ selectedIri: node, heading: heading({ viewIri: views[0]!.iri, viewLabel: 'Payments' }) });
      // The view's name as the field's value, greyed: no text of its own, no ×.
      expect(none).toContain('class="property-value inherited"');
      expect(none).not.toContain("Show the view's name");
      expect(none).toContain('Opens');
      expect(none).toMatch(/class="opens-view [^"]*"[^>]*>Payments</);
      expect(none).toContain('>Open</button>');
      expect(none).toContain('>Change…</button>');
      // Text of its own — an empty one too: not greyed, and × shows the view's name again.
      const own = (value: string) =>
        renderPanel({
          selectedIri: node,
          heading: heading({ nodeIri: node, viewIri: views[0]!.iri, viewLabel: 'Payments', text: value, textLanguage: 'en' }),
        });
      for (const value of ['See also', '']) {
        expect(own(value)).not.toContain('class="property-value inherited"');
        expect(own(value)).toContain(`title=Show the view's name`);
      }
      expect(own('')).toContain('placeholder=No text');
      // A view not in the model: said.
      expect(renderPanel({ selectedIri: node, heading: heading({ viewIri: 'https://example.org/view/9' }) })).toContain('A view not in the model');
      // Another figure has neither.
      const note = renderPanel({ selectedIri: node, heading: { kind: 'Note', figure: { kind: 'note' } } });
      expect(note).not.toContain('Opens');
      expect(note).toContain('placeholder=Add a name…');
    });

    it('empties a figure’s text — a note’s goes, a view reference’s is written empty — where a name is not emptied', () => {
      const changed = (entry: Partial<PropertyEntry>, value = '  ') => {
        const ctx = makeCtx({ selectedIri: 'https://example.org/view/1#node-1', requestUpdate: vi.fn() });
        ctx._onPropertyChange({ predicate: SKOS_PREF_LABEL, label: 'Text', value: 'See also', readonly: false, language: 'en', ...entry }, value);
        return ctx.dispatchEvent.mock.calls.map((call: [CustomEvent]) => [call[0].type, call[0].detail.value, call[0].detail.previous]);
      };
      // A note's, a group's or a shape's text: taken away — nothing drawn.
      expect(changed({ emptied: 'removed' })).toEqual([['property-remove', 'See also', undefined]]);
      // A view reference's own text: written empty, in place of the one it had — an empty one too.
      expect(changed({ emptied: 'blank' })).toEqual([['property-edit', '', 'See also']]);
      expect(changed({ emptied: 'blank', value: '' }, 'Read next')).toEqual([['property-edit', 'Read next', '']]);
      // Its view's name, shown greyed with none of its own: unchanged, no edit; emptied or typed over, its own.
      const inherited = { emptied: 'blank' as const, value: 'Payments', inherited: true, language: undefined };
      expect(changed(inherited, 'Payments')).toEqual([]);
      expect(changed(inherited)).toEqual([['property-edit', '', undefined]]);
      expect(changed(inherited, 'Pay')).toEqual([['property-edit', 'Pay', undefined]]);
      // A name is not emptied.
      expect(changed({})).toEqual([]);
    });

    it('shows the view a selected reference stands for — its information, tabs and properties — with the reference’s Text and Opens (VC-1)', () => {
      const view = 'https://example.org/view/2';
      const node = 'https://example.org/view/1#node-1';
      const views = [{ iri: view, label: 'Payments', kind: 'Diagram' as const }];
      const viewHeading = (reference: Record<string, unknown>) => ({ kind: 'View', typeLabel: 'Diagram', reference: { nodeIri: node, viewIri: view, viewLabel: 'Payments', views, ...reference } });
      const entries = [{ predicate: SKOS_PREF_LABEL, label: 'Name', value: 'Payments', readonly: false, language: 'en' }];
      const shown = renderPanel({ selectedIri: view, _entries: entries, heading: viewHeading({}), analysis: ANALYSIS });
      expect(shown).toContain('View information');
      expect(shown).toContain('Analysis');
      expect(shown).toContain('Appears in views');
      expect(shown).toContain('Opens');
      // Its Text: the view's name, greyed, with none of its own.
      expect(shown).toContain('class="property-value inherited"');
      // Typed in its Text, the reference's own — not the view's name, edited above it.
      const ctx = makeCtx({ selectedIri: view, _entries: entries, heading: viewHeading({ text: 'See also', textLanguage: 'en' }), requestUpdate: vi.fn() });
      const edits = (entry: Partial<PropertyEntry>, value: string) => {
        ctx.dispatchEvent.mockClear();
        ctx._onPropertyChange({ predicate: SKOS_PREF_LABEL, label: 'Text', readonly: false, emptied: 'blank', ...entry }, value);
        return ctx.dispatchEvent.mock.calls.map((call: [CustomEvent]) => [call[0].type, call[0].detail.elementIri, call[0].detail.value, call[0].detail.previous]);
      };
      expect(edits({ subject: node, value: 'See also', language: 'en' }, 'Read next')).toEqual([['property-edit', node, 'Read next', 'See also']]);
      expect(edits({ subject: node, value: 'See also', language: 'en' }, '')).toEqual([['property-edit', node, '', 'See also']]);
      expect(edits({ subject: node, value: '', language: 'en' }, 'Back')).toEqual([['property-edit', node, 'Back', '']]);
      // Its view's name with none of its own: unchanged, no edit.
      expect(edits({ subject: node, value: 'Payments', inherited: true }, 'Payments')).toEqual([]);
      // × takes its own away, from the reference.
      ctx.dispatchEvent.mockClear();
      ctx._remove({ predicate: SKOS_PREF_LABEL, label: 'Text', value: 'See also', readonly: false, subject: node });
      expect(ctx.dispatchEvent.mock.calls.map((call: [CustomEvent]) => [call[0].type, call[0].detail.elementIri])).toEqual([['property-remove', node]]);
      // A view selected otherwise — in the tree — shows no reference's rows.
      expect(renderPanel({ selectedIri: view, _entries: entries, heading: { kind: 'View' }, analysis: ANALYSIS })).not.toContain('Opens');
    });

    it('opens a view’s link middle-clicked — Appears in views, Referenced from — in a new tab behind, la-gram in no other browser tab (Req 24.15)', () => {
      const ctx = makeCtx({
        selectedIri: 'https://example.org/view/2',
        analysis: ANALYSIS,
        heading: { kind: 'View', referencedFrom: [{ iri: 'https://example.org/view/1', label: 'Index' }] },
      });
      ctx._openBehind = (PropertyPanel.prototype as any)._openBehind.bind(ctx);
      // Both lists' links take the middle-click.
      const views = flat(ctx._renderViews());
      const holders = flat((PropertyPanel.prototype as any)._renderReferencedFrom.call(ctx));
      expect(views).toMatch(/@auxclick=.*_openBehind\(e, v\.iri, this\.selectedIri\)/s);
      expect(holders).toMatch(/@auxclick=.*_openBehind\(e, view\.iri\)/s);
      const click = (button: number) => ({ button, preventDefault: vi.fn() });
      const middle = click(1);
      ctx._openBehind(middle, 'https://example.org/v1');
      expect(middle.preventDefault).toHaveBeenCalled();
      expect(ctx.dispatchEvent.mock.calls.map(([e]: [CustomEvent]) => [e.type, e.detail])).toEqual([
        ['panel-open-view', { viewIri: 'https://example.org/v1', behind: true }],
      ]);
      // Under *Appears in views*, with the concept to select there once the tab is opened.
      ctx.dispatchEvent.mockClear();
      ctx._openBehind(click(1), 'https://example.org/v1', 'https://example.org/shop');
      expect(ctx.dispatchEvent.mock.calls.map(([e]: [CustomEvent]) => e.detail)).toEqual([
        { viewIri: 'https://example.org/v1', iri: 'https://example.org/shop', behind: true },
      ]);
      // Another button than the middle one: nothing, the browser's own.
      const other = click(2);
      ctx._openBehind(other, 'https://example.org/v1');
      expect(other.preventDefault).not.toHaveBeenCalled();
      expect(ctx.dispatchEvent).toHaveBeenCalledTimes(1);
    });

    it('lists the views referencing a view — Referenced from, each opening it — and nothing with none (VR-11)', () => {
      const view = 'https://example.org/view/2';
      const ctx = makeCtx({
        selectedIri: view,
        heading: { kind: 'View', referencedFrom: [{ iri: 'https://example.org/view/1', label: 'Index' }] },
      });
      const shown = flat((PropertyPanel.prototype as any).render.call(ctx));
      expect(shown).toContain('Referenced from');
      expect(shown).toContain('>Index</a');
      expect(renderPanel({ selectedIri: view, heading: { kind: 'View' } })).not.toContain('Referenced from');
      expect(renderPanel({ selectedIri: view, heading: { kind: 'View', referencedFrom: [] } })).not.toContain('Referenced from');
    });

    it('lists the vertical tabs — information, properties, analysis, views — with counts', () => {
      const o = renderPanel({
        selectedIri: 'https://example.org/elem1',
        _entries: TABBED,
        heading: { kind: 'Element' },
        analysis: ANALYSIS,
      });
      const at = (text: string) => o.indexOf(text);
      expect(o).toContain('aria-orientation="vertical"');
      expect(at('Element information')).toBeGreaterThan(-1);
      expect(at('Element information')).toBeLessThan(at('>Properties<'));
      expect(at('>Properties<')).toBeLessThan(at('>Analysis<'));
      expect(at('>Analysis<')).toBeLessThan(at('>Appears in views<'));
      // The information tab is open: ID first, then the leading fields; not the added ones.
      expect(at('>ID<')).toBeGreaterThan(at('>Appears in views<'));
      expect(at('>ID<')).toBeLessThan(at('>Type<'));
      expect(o).not.toContain('>Cost<');
    });

    it('an element picked in the tree, presentations loaded: an Image tab with Pictures by presentation alone, folded; a relationship, none', () => {
      const base = {
        selectedIri: 'https://example.org/elem1',
        _entries: TABBED,
        rdfStore: { getQuads: () => [] },
        presentationContexts: [
          { iri: 'https://example.org/pc#Executive', label: 'Executive' },
          { iri: 'https://example.org/pc#Developer', label: 'Developer' },
        ],
        _openFolds: new Set(),
      };
      const info = renderPanel({ ...base, heading: { kind: 'Element' } });
      expect(info).toContain('>Image<');
      // Its names, folded in its information; its pictures not there.
      expect(info).toContain('Names by presentation');
      expect(info).not.toContain('Pictures by presentation');
      const image = renderPanel({ ...base, heading: { kind: 'Element' }, _tab: 'image' });
      expect(image).toContain('Pictures by presentation');
      // Every presentation and the two: none set (rendered flat here, the 0 drops out).
      expect(image).toContain('of 3 set');
      // No placement selected: none of its placement's fields.
      expect(image).not.toContain('image-tab');
      expect(renderPanel({ ...base, heading: { kind: 'Relationship' } })).not.toContain('>Image<');
    });

    it('shows the open tab’s pane only', () => {
      const o = renderPanel({
        selectedIri: 'https://example.org/elem1',
        _entries: TABBED,
        analysis: ANALYSIS,
        _tab: 'properties',
      });
      expect(o).toContain('>Cost<');
      expect(o).toContain('>Owner<');
      expect(o).toContain('Add');
      expect(o).not.toContain('>ID<');
      const views = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: TABBED, analysis: ANALYSIS, _tab: 'views' });
      expect(views).toContain('Main');
      expect(views).not.toContain('>Cost<');
    });

    it('leaves a drawn relationship\u2019s direct statement to the Analysis tab, and lists any other link as a property', () => {
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const AD = 'https://meta.linked.archi/arch-decision#';
      const entries: PropertyEntry[] = [
        ...TABBED,
        { predicate: AM4 + 'serves', label: 'Serves', value: 'urn:e2', valueLabel: 'Clerk', readonly: true, isIri: true, custom: true, drawn: true },
        // To another concept, but drawn by no relationship class: a property.
        { predicate: AD + 'relatedDecision', label: 'Related decision', value: 'urn:d2', valueLabel: 'Hosting', readonly: false, isIri: true, custom: true },
      ];
      const analysis = {
        relationships: [{ iri: 'urn:r1', direction: 'out' as const, typeLabel: 'Serving', otherIri: 'urn:e2', otherLabel: 'Clerk' }],
        views: [],
      };
      const properties = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries, _tab: 'properties', analysis });
      expect(properties).toMatch(/Properties<\/span>\s*<span class="count">3</);
      expect(properties).toContain('>Related decision<');
      expect(properties).not.toContain('>Clerk</button>');
      expect(properties).not.toContain('Relationships <span');
      const listed = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries, _tab: 'analysis', analysis });
      expect(listed).toMatch(/Analysis<\/span>\s*<span class="count">1</);
      expect(listed).toContain('>Serving</a>');
    });

    it('falls back to the information tab when the remembered one does not apply', () => {
      // No analysis (a model): no analysis or views tab.
      const o = renderPanel({ selectedIri: 'https://example.org/m', _entries: TABBED, _tab: 'views' });
      expect(o).not.toContain('Appears in views');
      expect(o).toContain('>ID<');
    });

    it('shows names, not IRIs — the ID by its short identifier, a link by its name — and the IRIs on a click', () => {
      const MODEL = 'https://example.org/m/model';
      const entries: PropertyEntry[] = [
        ...TABBED.slice(0, 1),
        { predicate: NAMESPACES.arch + 'inModel', label: 'Model', value: MODEL, valueLabel: 'Shop', readonly: true, isIri: true },
        ...TABBED.slice(1, 2),
      ];
      const ctx = makeCtx({ selectedIri: 'https://example.org/m/element-web', _entries: entries });
      const render = () => flat((PropertyPanel.prototype as any).render.call(ctx));
      const shown = render();
      expect(shown).toContain('>element-web</button>');
      expect(shown).toContain('>Shop</button>');
      expect(shown).toContain('>BP</button>');
      expect(shown).not.toContain(MODEL);
      expect(shown).not.toContain('https://example.org/m/element-web');

      // The link's row: the property's IRI and the value's; the ID: the concept's IRI — each a link that opens it
      // in a new window.
      ctx._toggleIris(`${NAMESPACES.arch}inModel ${MODEL}`);
      ctx._toggleIris('id');
      const opened = render();
      // (Rendered as a string here, an attribute's value without its quotes.)
      const link = (iri: string) => new RegExp(`<dd><a href="?${esc(iri)}"? target="_blank" rel="noopener noreferrer"[^>]*>${esc(iri)}</a></dd>`);
      expect(opened).toMatch(link(`${NAMESPACES.arch}inModel`));
      expect(opened).toMatch(link(MODEL));
      expect(opened).toMatch(link('https://example.org/m/element-web'));
      expect(opened).not.toContain(RDF_TYPE);
      // A second click hides them.
      ctx._toggleIris('id');
      expect(render()).not.toMatch(link('https://example.org/m/element-web'));
    });

    it('links an IRI only when it is a web address: a urn stays text', () => {
      const ctx = makeCtx({ selectedIri: 'urn:x:element-1', _entries: TABBED.slice(0, 1) });
      ctx._toggleIris('id');
      const opened = flat((PropertyPanel.prototype as any).render.call(ctx));
      expect(opened).toContain('<dd>urn:x:element-1</dd>');
      expect(opened).not.toContain('href="urn:');
    });

    it('shows the type’s IRI alone under the Type, a link — not the property’s (Req 4.23)', () => {
      const TYPE = 'https://meta.linked.archi/archimate4/onto#Serving';
      const entries: PropertyEntry[] = [{ predicate: RDF_TYPE, label: 'Type', value: TYPE, valueLabel: 'Serving', readonly: true, isIri: true }];
      const ctx = makeCtx({
        selectedIri: 'https://example.org/m/relationship/1',
        _entries: entries,
        heading: { kind: 'Relationship', typeIri: TYPE, typeLabel: 'Serving' },
        typeChoices: [{ category: 'Dependency Relationship', elements: [{ iri: TYPE, label: 'Serving' }] }],
      });
      const render = () => flat((PropertyPanel.prototype as any).render.call(ctx));
      expect(render()).toContain('type-picker');
      ctx._toggleIris(`${RDF_TYPE} ${TYPE}`);
      const opened = render();
      expect(opened).toMatch(new RegExp(`<dt>IRI</dt><dd><a href="?${esc(TYPE)}"? target="_blank"`));
      expect(opened).not.toContain('Property IRI');
      expect(opened).not.toContain(`>${RDF_TYPE}<`);
    });

    it('names a value’s language when it is not English, the language names are read in', () => {
      const entries: PropertyEntry[] = [
        { predicate: SKOS_PREF_LABEL, label: 'Name', value: 'Clerk', readonly: false, language: 'en' },
        { predicate: SKOS_PREF_LABEL, label: 'Name', value: 'Sachbearbeiter', readonly: false, language: 'de' },
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries });
      expect(o).toContain('>German<');
      expect(o).not.toContain('English');
      expect(o).not.toContain('@en');
    });

    it('lists the properties a row a value — the name once for all its values — each with a bin named for what it removes', () => {
      const entries: PropertyEntry[] = [
        ...TABBED,
        { predicate: 'https://example.org/owner', label: 'Owner', value: 'B', readonly: false, custom: true },
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries, _tab: 'properties' });
      expect(o).toContain('property-list compact');
      // Cost; Owner, then its second value without the name again.
      expect(o.match(/class="property-row compact-row"/g)).toHaveLength(3);
      expect(o.match(/>Owner</g)).toHaveLength(1);
      expect(o).toContain('property-label-continued');
      // (Flattened here, a bound attribute has no quotes.)
      expect(o).toContain('aria-label=Remove Owner: B');
      expect(o).toContain('<svg viewBox="0 0 16 16"');
    });

    it('gives a link its bin, shown by its name and not typed over — but not a link made elsewhere (Req 3.6)', () => {
      const ARCH = NAMESPACES.arch;
      const link = (predicate: string, label: string, valueLabel: string): PropertyEntry => ({
        predicate,
        label,
        value: `https://example.org/${valueLabel.toLowerCase()}`,
        valueLabel,
        readonly: true,
        isIri: true,
        custom: true,
      });
      const entries: PropertyEntry[] = [
        ...TABBED,
        link('https://example.org/relatedDecision', 'Related decision', 'Hosting'),
        // A relationship's ends are drawn, a view's viewpoint is the toolbar's, a model's metamodels the menu's.
        link(ARCH + 'source', 'Source', 'Payments'),
        link(ARCH + 'target', 'Target', 'Payment'),
        link(ARCH + 'viewConformsToViewpoint', 'Viewpoint', 'Layered'),
        link(ARCH + 'modelConformsToMetamodel', 'Conforms to', 'ArchiMate'),
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries, _tab: 'properties' });
      expect(o).toContain('aria-label=Remove Related decision: Hosting');
      for (const name of ['Source: Payments', 'Target: Payment', 'Viewpoint: Layered', 'Conforms to: ArchiMate']) {
        expect(o).not.toContain(`aria-label=Remove ${name}`);
      }
      // Still a name, not a field: what is shown is not typed over.
      expect(o).toContain('>Hosting</button>');
    });

    describe('a property’s several values (Req 3.26)', () => {
      const OWNER = 'https://example.org/owner';
      const entries: PropertyEntry[] = [
        ...TABBED,
        { predicate: OWNER, label: 'Owner', value: 'B', readonly: false, custom: true },
      ];
      const values = [
        { value: 'A', count: 3 },
        { value: 'C', count: 2 },
        { value: 'B', count: 1 },
      ];
      const catalog = {
        suggest: () => [{ iri: OWNER, label: 'Owner', curie: 'ex:owner', group: 'model', groupLabel: 'Used in this model', usage: { count: 3, of: 4 }, values }],
        resolve: () => undefined,
      };
      const base = { selectedIri: 'https://example.org/elem1', _entries: entries, _tab: 'properties', catalog, heading: { kind: 'Element', typeLabel: 'Application Component' } };

      it('are a group: the name once, with how many, the values joined, and + Add a value under them', () => {
        const o = renderPanel(base);
        expect(o).toMatch(/data-key=https:\/\/example.org\/owner\s+data-group=first\s*>/);
        expect(o).toMatch(/data-key=https:\/\/example.org\/owner\s+data-group=middle\s*>/);
        expect(o).toMatch(/class="value-count" title=2 values>2</);
        expect(o).toMatch(/class="compact-row add-value-row"\s+data-group="last"\s+data-predicate=https:\/\/example.org\/owner\s+data-key=https:\/\/example.org\/owner/);
        expect(o).toContain('+ Add a value');
        // A single value is no group.
        expect(o).not.toMatch(/data-key=https:\/\/example.org\/cost\s+data-group=(first|middle|last)/);
      });

      it('take no more than the shape allows', () => {
        const full = entries.map((e) => (e.predicate === OWNER ? { ...e, maxCount: 2 } : e));
        const o = renderPanel({ ...base, _entries: full });
        expect(o).not.toContain('+ Add a value');
        expect(o).toMatch(/data-key=https:\/\/example.org\/owner\s+data-group=last\s*>/);
      });

      it('open an empty value of the property, proposing what others of the type have and it has not', () => {
        const ctx = makeCtx({ ...base, _addingValueTo: OWNER });
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).not.toContain('+ Add a value');
        expect(o).toMatch(/<named-picker\s+class="new-value proposed-value"\s+label=Another value of Owner/);
        // As the add row: Add and ×.
        expect(o).toMatch(/<span class="add-actions">\s*<button type="button" class="add"/);
        expect(o).toContain('>Add</button>');
        expect(o).toContain('aria-label=Cancel adding a value of Owner');
        // A and B it has; C, on 2 of the 4.
        expect(ctx._proposedOptions(OWNER)).toEqual([
          { iri: 'C', label: 'C', text: true, groupLabel: 'Used for Application Component', note: 'on 2 of 4' },
        ]);
      });

      it('give a single value + before its bin, which opens an empty value under it, as a group of one', () => {
        const COST = 'https://example.org/cost';
        const o = renderPanel(base);
        // Cost has one value: +; Owner's two are a group, with + Add a value instead.
        expect(o).toContain('aria-label=Add a value of Cost');
        expect(o).not.toContain('aria-label=Add a value of Owner');
        expect(o.indexOf('aria-label=Add a value of Cost')).toBeLessThan(o.indexOf('aria-label=Remove Cost: 1'));
        const ctx = makeCtx({ ...base, _addingValueTo: COST });
        const open = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(open).toMatch(/data-key=https:\/\/example.org\/cost\s+data-group=first\s*>/);
        expect(open).toMatch(/<input\s+class="property-value new-value"\s+aria-label=Another value of Cost/);
        expect(open).not.toContain('aria-label=Add a value of Cost');
        // No count for one value.
        expect(open).not.toMatch(/title=1 values/);
      });

      it('take no + where one value is all there is: a shape’s maximum of one, a boolean, the dates la-gram keeps', () => {
        const single = (entry: Partial<PropertyEntry>) =>
          renderPanel({ ...base, _entries: [{ predicate: 'https://example.org/p', label: 'P', value: 'x', readonly: false, custom: true, ...entry }] });
        expect(single({})).toContain('aria-label=Add a value of P');
        expect(single({ maxCount: 1 })).not.toContain('aria-label=Add a value of P');
        expect(single({ datatype: NAMESPACES.xsd + 'boolean', value: 'true' })).not.toContain('aria-label=Add a value of P');
        expect(single({ predicate: NAMESPACES.dcterms + 'created' })).not.toContain('aria-label=Add a value of P');
      });

      it('add the value with Add, as the add row does, and close', () => {
        const picker = { choice: { iri: 'C', label: 'C', text: true }, clear: vi.fn() };
        const ctx = makeCtx({
          ...base,
          _addingValueTo: OWNER,
          _linkPicker: picker,
          updateComplete: Promise.resolve(true),
          renderRoot: { querySelectorAll: () => [] },
        });
        ctx._add();
        expect((ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail).toEqual({ elementIri: 'https://example.org/elem1', predicate: OWNER, value: 'C' });
        expect(picker.clear).toHaveBeenCalled();
        expect(ctx._addingValueTo).toBe('');
      });
    });

    describe('several selected (Req 3.34)', () => {
      const OWNER = 'https://example.org/m/owner';
      const COST = 'https://example.org/m/cost';
      const [A, B, C] = ['https://example.org/m/a', 'https://example.org/m/b', 'https://example.org/m/c'];
      const value = (predicate: string, label: string, v: string): PropertyEntry => ({ predicate, label, value: v, readonly: false, custom: true });
      const multi = (overrides: Record<string, unknown> = {}) =>
        makeCtx({
          selectedIri: A,
          selectedIris: [A, B, C],
          _tab: 'properties',
          _entries: [value(COST, 'Cost', '10'), value(NAMESPACES.dcterms + 'created', 'Created', '2026-01-01'), value(OWNER, 'Owner', 'Team A')],
          _others: [
            { iri: B, entries: [value(COST, 'Cost', '20'), value(OWNER, 'Owner', 'Team A')] },
            { iri: C, entries: [value(OWNER, 'Owner', 'Team A')] },
          ],
          catalog: { suggest: () => [], resolve: () => undefined },
          ...overrides,
        });
      const detail = (ctx: any) => (ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail;

      it('lists each property once: one they all have alike as one concept’s, one that differs as a row for all', () => {
        const ctx = multi();
        expect(ctx._sharedProperties().map((p: any) => [p.key, p.holders, p.distinct, p.same])).toEqual([
          [COST, 2, 2, false],
          [OWNER, 3, 1, true],
        ]);
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toContain('Properties of the 3 selected: a change applies to every one of them.');
        expect(o).toMatch(/class="property-row compact-row differing-row" data-kind="field" data-predicate=https:\/\/example.org\/m\/cost/);
        expect(o).toMatch(/placeholder=Differs: on 2 of 3/);
        expect(o).toMatch(/aria-label=Remove Cost from the 3 selected/);
        expect(o).toMatch(/data-predicate=https:\/\/example.org\/m\/owner\s+data-key=https:\/\/example.org\/m\/owner/);
        // Nothing suggested: what to suggest is each one's.
        expect(o).not.toContain('Suggested for');
      });

      it('makes each change on every one: a value edited, added, made the same, or removed from all', () => {
        const ctx = multi();
        const owner = ctx._entries.find((e: PropertyEntry) => e.predicate === OWNER);
        ctx._onPropertyChange(owner, 'Team B');
        expect(detail(ctx)).toMatchObject({ elementIri: A, elementIris: [A, B, C], predicate: OWNER, value: 'Team B', previous: 'Team A' });
        ctx._emitAdd(NAMESPACES.skos + 'note', 'Shared note');
        expect(detail(ctx)).toMatchObject({ elementIri: A, elementIris: [A, B, C], value: 'Shared note' });
        const cost = ctx._sharedProperties()[0].first;
        ctx._setOnEach(cost, '30');
        expect((ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).type).toBe('property-set');
        expect(detail(ctx)).toEqual({ elementIri: A, elementIris: [A, B, C], predicate: COST, value: '30' });
        ctx._removeFromEach(cost);
        expect(detail(ctx)).toEqual({ elementIri: A, elementIris: [A, B, C], predicate: COST, value: '', all: true });
      });

      it('is one concept again when one is selected', () => {
        const ctx = multi({ selectedIris: [A] });
        expect(ctx._multiple()).toBe(false);
        ctx._onPropertyChange(ctx._entries.find((e: PropertyEntry) => e.predicate === OWNER), 'Team B');
        expect(detail(ctx).elementIris).toBeUndefined();
      });
    });

    describe('a text value’s language (Req 3.33)', () => {
      const NOTE = NAMESPACES.skos + 'note';
      const COST = 'https://example.org/m/cost';
      const SEE_ALSO = NAMESPACES.rdfs + 'seeAlso';
      const ELEMENT = 'https://example.org/elem1';
      const entries: PropertyEntry[] = [...TABBED, { predicate: NOTE, label: 'Note', value: 'Alt', language: 'de', readonly: false, custom: true }];
      const base = {
        selectedIri: ELEMENT,
        _entries: entries,
        _tab: 'properties',
        catalog: { suggest: () => [], resolve: () => undefined, takesLinks: (iri: string) => iri === SEE_ALSO },
        updateComplete: Promise.resolve(true),
      };

      it('is asked beside a text value added: the language the concept’s values have, else English for documentation, else none', () => {
        const ctx = makeCtx(base);
        expect(ctx._languageApplies(NOTE)).toBe(true);
        expect(ctx._languageApplies(COST)).toBe(true);
        expect(ctx._languageApplies(customKey('Owner'))).toBe(false); // plain text
        expect(ctx._languageApplies(SEE_ALSO)).toBe(false); // a link
        expect(ctx._languageApplies(NAMESPACES.dcterms + 'created')).toBe(false); // a date la-gram keeps
        expect(ctx._defaultLanguage(NOTE)).toBe('de');
        expect(ctx._defaultLanguage(NAMESPACES.skos + 'example')).toBe('en');
        expect(ctx._defaultLanguage(COST)).toBe('');
        const o = renderPanel({ ...base, _adding: true, _pickedPredicate: NOTE, _newLanguage: 'de' });
        expect(o).toMatch(/class="value-language">[\s\S]*?class="property-value new-value"[\s\S]*?class="new-language"\s+list="value-languages"/);
        expect(o).toMatch(/<option value=de label=German><\/option>/);
        expect(renderPanel({ ...base, _adding: true, _pickedPredicate: SEE_ALSO })).not.toContain('class="new-language"');
      });

      it('is written with the text typed: a tag, or none; what is no tag is refused, the language field in focus', () => {
        const add = (language: string) => {
          const ctx = makeCtx({
            ...base,
            _adding: true,
            _pickedPredicate: NOTE,
            _picker: { value: { iri: NOTE }, clear: vi.fn(), focus: vi.fn() },
            _newValue: 'Notiz',
            _newLanguage: language,
            renderRoot: { querySelectorAll: () => [], querySelector: vi.fn(() => null) },
          });
          ctx._add();
          return ctx;
        };
        const detail = (ctx: any) => (ctx.dispatchEvent.mock.calls.at(-1)?.[0] as CustomEvent | undefined)?.detail;
        expect(detail(add('de-CH'))).toEqual({ elementIri: ELEMENT, predicate: NOTE, value: 'Notiz', language: 'de-CH' });
        expect(detail(add(''))).toEqual({ elementIri: ELEMENT, predicate: NOTE, value: 'Notiz', language: '' });
        const refused = add('not a tag');
        expect(refused.dispatchEvent).not.toHaveBeenCalled();
        expect(refused.renderRoot.querySelector).toHaveBeenCalledWith('.add-row .new-language, .add-value-row .new-language');
      });
    });

    it('adds a property from + Add property: closed, the button; open, the picker, the value, Add and ×', () => {
      const base = { selectedIri: 'https://example.org/elem1', _entries: TABBED, _tab: 'properties' };
      const closed = renderPanel(base);
      expect(closed).toContain('+ Add property');
      expect(closed).not.toContain('<property-picker');
      const open = renderPanel({ ...base, _adding: true });
      expect(open).not.toContain('+ Add property');
      expect(open).toContain('<property-picker');
      expect(open).toContain('class="add"');
      expect(open).toContain('aria-label="Cancel adding a property"');
      expect(renderPanel({ ...base, _entries: TABBED.filter((e) => !e.custom) })).toContain('No properties yet.');
    });

    it('picks the value of a link from the model’s concepts, by name; text stays a text field', () => {
      const SEE_ALSO = NAMESPACES.rdfs + 'seeAlso';
      const catalog = { suggest: () => [], resolve: () => undefined, takesLinks: (iri: string) => iri === SEE_ALSO };
      const add = (picked: string) =>
        renderPanel({ selectedIri: 'https://example.org/elem1', _entries: TABBED, _tab: 'properties', catalog, _adding: true, _pickedPredicate: picked });
      expect(add(SEE_ALSO)).toContain('<named-picker');
      expect(add(SEE_ALSO)).toContain('link-value');
      expect(add('https://example.org/owner')).not.toContain('link-value');
    });

    describe('what a selection reads again, and what it does not (Req 3.24, 3.32)', () => {
      const L = 'https://example.org/lang#';
      const M = 'https://example.org/m/';
      const TTL = `
        <${M}web> a <${L}Component> ; <${M}cost> "10" .
        <${M}shop> a <${L}Component> ; <${M}cost> "20" .
        <${M}clerk> a <${L}Actor> .`;
      const SHAPES = `
        @prefix sh: <http://www.w3.org/ns/shacl#> .
        <${L}ComponentShape> sh:targetClass <${L}Component> ; sh:property [ sh:path <${M}cost> ; sh:maxCount 1 ] .`;
      const select = (ctx: any, iri: string) => {
        ctx.selectedIri = iri;
        ctx._loadProperties();
        return flat((PropertyPanel.prototype as any).render.call(ctx));
      };

      it('the suggestions are asked once for a type, until the model is written to or the shapes change', async () => {
        vi.useFakeTimers();
        try {
          const store = await OxigraphRdfStore.create();
          store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
          const owner = { iri: `${M}owner`, label: 'Owner', curie: 'm:owner', group: 'model', groupLabel: 'Used in this model', usage: { count: 1, of: 2 } };
          const catalog = { suggest: vi.fn(() => [owner]), resolve: () => undefined };
          const ctx = makeCtx({ rdfStore: store, _tab: 'properties', catalog, shapesGraph: [] });
          ctx.reload = () => ctx._loadProperties();
          expect(select(ctx, `${M}web`)).toContain('Suggested for');
          expect(catalog.suggest).toHaveBeenCalledTimes(1);
          // Another Component: the same suggestions, not asked again; an Actor: asked for once.
          expect(select(ctx, `${M}shop`)).toContain('Suggested for');
          expect(catalog.suggest).toHaveBeenCalledTimes(1);
          select(ctx, `${M}clerk`);
          select(ctx, `${M}web`);
          expect(catalog.suggest).toHaveBeenCalledTimes(2);
          // A write to the model: asked again once the writes pause.
          ctx.storeChanged();
          vi.runAllTimers();
          (PropertyPanel.prototype as any).render.call(ctx);
          select(ctx, `${M}shop`);
          expect(catalog.suggest).toHaveBeenCalledTimes(3);
          // Other shapes — a metamodel loaded: asked again.
          ctx.shapesGraph = [];
          select(ctx, `${M}web`);
          expect(catalog.suggest).toHaveBeenCalledTimes(4);
          store.dispose();
        } finally {
          vi.useRealTimers();
        }
      });

      it('Suggested properties switched off: nothing asked at a selection; adding a property still asks (Req 3.36)', async () => {
        const store = await OxigraphRdfStore.create();
        store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
        const owner = { iri: `${M}owner`, label: 'Owner', curie: 'm:owner', group: 'model', groupLabel: 'Used in this model', usage: { count: 1, of: 2 } };
        const catalog = { suggest: vi.fn(() => [owner]), resolve: () => undefined };
        const ctx = makeCtx({ rdfStore: store, _tab: 'properties', catalog, shapesGraph: [], suggestions: false });
        const out = select(ctx, `${M}web`);
        expect(out).not.toContain('Suggested for');
        expect(catalog.suggest).not.toHaveBeenCalled();
        // The add row's list is asked for when it opens.
        expect(ctx._allSuggestions()).toEqual([owner]);
        expect(catalog.suggest).toHaveBeenCalledTimes(1);
        // Switched on again: shown.
        ctx.suggestions = true;
        expect(flat((PropertyPanel.prototype as any).render.call(ctx))).toContain('Suggested for');
        store.dispose();
      });

      it('a type’s shapes are read from the shapes graph once while it stays the same', async () => {
        const store = await OxigraphRdfStore.create();
        store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
        const shapesGraph = new Parser().parse(SHAPES) as unknown as Quad[];
        const scans = vi.spyOn(shapesGraph, 'filter');
        const ctx = makeCtx({ rdfStore: store, _tab: 'properties', shapesGraph });
        select(ctx, `${M}web`);
        expect(scans).toHaveBeenCalled();
        expect(ctx._shapes.get(`${M}cost`)).toMatchObject({ maxCount: 1 });
        const once = scans.mock.calls.length;
        select(ctx, `${M}shop`);
        expect(scans).toHaveBeenCalledTimes(once);
        expect(ctx._shapes.get(`${M}cost`)).toMatchObject({ maxCount: 1 });
        store.dispose();
      });

      it('the findings are read from each report once, by concept: a later report, its own', () => {
        const nn = (value: string) => ({ termType: 'NamedNode', value });
        const finding = (focus: string, message: string) => ({
          focusNode: nn(focus),
          resultPath: nn(`${M}cost`),
          sourceShape: nn(`${L}ComponentShape`),
          severity: 'Violation',
          message,
        });
        const ctx = makeCtx({ selectedIri: `${M}web`, findings: [finding(`${M}web`, 'Web’s.'), finding(`${M}shop`, 'Shop’s.')] });
        expect(ctx._ownFindings().map((r: { message: string }) => r.message)).toEqual(['Web’s.']);
        ctx.selectedIri = `${M}shop`;
        expect(ctx._ownFindings().map((r: { message: string }) => r.message)).toEqual(['Shop’s.']);
        ctx.findings = [finding(`${M}shop`, 'Shop’s, again.')];
        expect(ctx._ownFindings().map((r: { message: string }) => r.message)).toEqual(['Shop’s, again.']);
        ctx.selectedIri = `${M}web`;
        expect(ctx._ownFindings()).toEqual([]);
      });
    });

    describe('custom properties (Req 3.28)', () => {
      const E = 'https://example.org/m/element/web';
      const CUSTOM = NAMESPACES.schema + 'additionalProperty';
      const TTL = `
        @prefix schema: <https://schema.org/> .
        <${E}> a <https://example.org/lang#Component> ;
          schema:additionalProperty <${E}/property/a>, <${E}/property/b>, <${E}/property/c> ;
          <https://example.org/m/cost> "10" .
        <${E}/property/a> a schema:PropertyValue ; schema:name "Owner" ; schema:value "Team B" .
        <${E}/property/b> a schema:PropertyValue ; schema:name "Owner" ; schema:value "Team A" .
        <${E}/property/c> a schema:PropertyValue ; schema:name "Tier" ; schema:value "1" .`;
      const loaded = async (overrides: Record<string, unknown> = {}) => {
        const store = await OxigraphRdfStore.create();
        store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
        const ctx = makeCtx({ selectedIri: E, rdfStore: store, _tab: 'properties', ...overrides });
        ctx._loadProperties();
        return ctx;
      };

      it('lists each by its name with its value — not a link to its pair — among the properties by name', async () => {
        const ctx = await loaded();
        const added = ctx._entries.filter((e: PropertyEntry) => e.custom);
        expect(added.map((e: PropertyEntry) => [e.label, e.value])).toEqual([
          ['Cost', '10'],
          ['Owner', 'Team A'],
          ['Owner', 'Team B'],
          ['Tier', '1'],
        ]);
        expect(added[1]).toMatchObject({ predicate: CUSTOM, pair: `${E}/property/b`, customName: 'Owner', readonly: false });
        expect(added.some((e: PropertyEntry) => e.isIri)).toBe(false);
        // A property's values together, as a group by its name.
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toContain(`data-key=${CUSTOM} Owner`);
        expect(o).toMatch(new RegExp(`data-key=${esc(CUSTOM)} Owner\\s+data-group=first`));
        // Clicked, its name shows the property's IRI and its pair's.
        ctx._toggleIris(`${CUSTOM} ${E}/property/b`);
        const shown = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(shown).toMatch(new RegExp(`<dt>Property value IRI</dt><dd><a href="?${esc(E)}/property/b`));
      });

      it('lists the properties as the add-property list orders them: by prefixed name, then by name (Req 3.6)', async () => {
        // Cost is `zz:cost` here: after the custom properties, `schema:additionalProperty`, whatever its name says.
        const curie = (iri: string) => (iri === 'https://example.org/m/cost' ? 'zz:cost' : iri === CUSTOM ? 'schema:additionalProperty' : iri);
        const ctx = await loaded({ catalog: { suggest: () => [], resolve: () => undefined, curie } });
        expect(ctx._entries.filter((e: PropertyEntry) => e.custom).map((e: PropertyEntry) => [e.label, e.value])).toEqual([
          ['Owner', 'Team A'],
          ['Owner', 'Team B'],
          ['Tier', '1'],
          ['Cost', '10'],
        ]);
      });

      it('shows each property’s prefixed name under its name with Show IRIs (Req 3.30)', async () => {
        const curie = (iri: string) => (iri === 'https://example.org/m/cost' ? 'm:cost' : iri === CUSTOM ? 'schema:additionalProperty' : iri);
        const ctx = await loaded({ catalog: { suggest: () => [], resolve: () => undefined, curie } });
        const off = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(off).toMatch(/class="list-iris"[\s\S]*?\/>Show\s+IRIs<\/label/);
        expect(off).not.toContain('class="curie"');
        ctx._setListIris(true);
        expect(ctx._listIris).toBe(true);
        const on = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(on).toMatch(/<div class="label-cell">[\s\S]*?<div class="curie" title=https:\/\/example.org\/m\/cost>m:cost<\/div>/);
        // Once for a property, with its first value: Owner's two values, one name.
        expect(on.match(/>schema:additionalProperty<\/div>/g)).toHaveLength(2);
        ctx._setListIris(false);
      });

      it('filters the list by name, IRI or value, a property with all its values; Esc empties it (Req 3.31)', async () => {
        const curie = (iri: string) => (iri === 'https://example.org/m/cost' ? 'm:cost' : iri === CUSTOM ? 'schema:additionalProperty' : iri);
        const ctx = await loaded({ catalog: { suggest: () => [], resolve: () => undefined, curie } });
        const added = () => ctx._entries.filter((e: PropertyEntry) => e.custom);
        const left = (filter: string) => {
          ctx._filter = filter;
          return ctx._filtered(added()).map((e: PropertyEntry) => `${e.label}=${e.value}`);
        };
        // A value: its property, both values.
        expect(left('team b')).toEqual(['Owner=Team A', 'Owner=Team B']);
        expect(left('m:cost')).toEqual(['Cost=10']);
        expect(left('TIER')).toEqual(['Tier=1']);
        expect(left('schema')).toEqual(['Owner=Team A', 'Owner=Team B', 'Tier=1']);
        ctx._filter = 'owner';
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toContain('<span class="muted filter-count">1 of 3</span>');
        expect(o).not.toContain(`data-predicate=https://example.org/m/cost`);
        ctx._filter = 'nothing like it';
        expect(flat((PropertyPanel.prototype as any).render.call(ctx))).toContain('No property matches “nothing like it”.');
        ctx._filter = '';
        expect(left('')).toHaveLength(4);
      });

      it('shows the concept’s findings under the rows they are about, and the rest at the top (Req 3.32)', async () => {
        const nn = (value: string) => ({ termType: 'NamedNode', value });
        const finding = (focus: string, path: string | undefined, severity: string, message: string, value?: string) => ({
          focusNode: nn(focus),
          resultPath: path === undefined ? { termType: 'BlankNode', value: 'b0' } : nn(path),
          sourceShape: nn('https://example.org/shapes#S'),
          severity,
          message,
          ...(value ? { value: nn(value) } : {}),
        });
        const findings = [
          finding(E, 'https://example.org/m/cost', 'Violation', 'Cost must be a number.'),
          finding(E, 'https://example.org/m/cost', 'Warning', 'Cost is usually under 100.'),
          finding(E, 'https://example.org/lang#criticality', 'Violation', 'Criticality is required.'),
          finding(E, undefined, 'Info', 'The component is not in any view.'),
          finding(E, CUSTOM, 'Warning', 'A pair has no name.'),
          finding('https://example.org/m/element/other', 'https://example.org/m/cost', 'Violation', 'Another concept’s.'),
          // About one pair — by its value, or its own — under its custom property's row (the kernel's KD-17).
          finding(E, CUSTOM, 'Violation', 'Team A is no property value.', `${E}/property/b`),
          finding(`${E}/property/c`, 'https://schema.org/value', 'Warning', 'Tier is not a level.'),
        ];
        const ctx = await loaded({ findings });
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        // Under Cost's row, both, each by its severity.
        const cost = o.slice(o.indexOf('data-predicate=https://example.org/m/cost'), o.indexOf('data-predicate=https://schema.org/additionalProperty'));
        expect(cost).toMatch(/class="finding violation" title=Violation>[\s\S]*?✖[\s\S]*?Cost must be a number\./);
        expect(cost).toMatch(/class="finding warning" title=Warning>[\s\S]*?⚠[\s\S]*?Cost is usually under 100\./);
        // At the top: a property it has no value of, by its name; the concept as a whole; a pair's, which no row is.
        const top = o.slice(o.indexOf('findings-elsewhere'), o.indexOf('class="list-bar"'));
        expect(top).toMatch(/<span class="finding-property">Criticality<\/span><span class="finding-message">Criticality is required\.<\/span>/);
        expect(top).toContain('The component is not in any view.');
        expect(top).toContain('A pair has no name.');
        expect(o).not.toContain('Another concept’s.');
        const rowOf = (pair: string) => {
          const at = o.indexOf(`data-key=${CUSTOM} ${pair === 'b' ? 'Owner' : 'Tier'}`);
          return o.slice(at, o.indexOf('</li>', at));
        };
        expect(rowOf('b')).toMatch(/class="finding violation" title=Violation>[\s\S]*?Team A is no property value\./);
        expect(rowOf('c')).toMatch(/class="finding warning" title=Warning>[\s\S]*?Tier is not a level\./);
        expect(top).not.toContain('Team A is no property value.');
        expect(top).not.toContain('Tier is not a level.');
        // Nothing to say: no block.
        ctx.findings = [];
        expect(flat((PropertyPanel.prototype as any).render.call(ctx))).not.toContain('findings-elsewhere');
      });

      it('edits, removes and adds through the pair, as plain text', async () => {
        const elementManager = mockElementManager();
        const ctx = await loaded({ elementManager });
        const teamA = ctx._entries.find((e: PropertyEntry) => e.value === 'Team A');
        ctx._onPropertyChange(teamA, 'Team C');
        expect(elementManager.updateProperty).not.toHaveBeenCalled();
        const detail = () => (ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail;
        // Which of its pair's values: the one the row shows.
        const shown = { pair: `${E}/property/b`, pairValue: { value: 'Team A' } };
        // And its name, in case somebody else has deleted the property by the time the value is written.
        expect(detail()).toEqual({ elementIri: E, predicate: CUSTOM, value: 'Team C', ...shown, previous: 'Team A', customName: 'Owner' });
        ctx._remove(teamA);
        expect(detail()).toEqual({ elementIri: E, predicate: CUSTOM, value: 'Team A', ...shown });
        // A value proposed in a language is added as plain text all the same.
        ctx._emitAdd(customKey('Cost center'), '4711', undefined, { value: '4711', language: 'en', count: 1 });
        expect(detail()).toEqual({ elementIri: E, predicate: CUSTOM, value: '4711', customName: 'Cost center' });
      });

      it('lists a row for each value of a property that has several, an amount with its currency, and edits and removes the one shown', async () => {
        const store = await OxigraphRdfStore.create();
        store.addQuads(
          new Parser().parse(`
            @prefix schema: <https://schema.org/> .
            <${E}> a <https://example.org/lang#Component> ; schema:additionalProperty <${E}/property/s>, <${E}/property/p>, <${E}/property/n> .
            <${E}/property/s> a schema:PropertyValue ; schema:name "Segment" ; schema:value "Tourist"@en, "Toerist"@nl, "leisure" .
            <${E}/property/p> a schema:PropertyValue ; schema:name "Price" ; schema:value <${E}/property/p/value/0123456789abcdef0123> .
            <${E}/property/p/value/0123456789abcdef0123> a schema:MonetaryAmount ; schema:value "450.50" ; schema:currency "EUR" .
            <${E}/property/n> a schema:PropertyValue ; schema:name "Note" .`) as unknown as Quad[],
        );
        const ctx = makeCtx({ selectedIri: E, rdfStore: store, _tab: 'properties' });
        ctx._loadProperties();
        const rows = ctx._entries.filter((e: PropertyEntry) => e.custom);
        // The values of one pair together, by value as a property's values are listed; each knows where it is among
        // its pair's, as the kernel lists them: one in no language first, then by language.
        expect(rows.map((e: PropertyEntry) => [e.label, e.value, e.language, e.currency, e.pair!.slice(E.length), e.pairIndex])).toEqual([
          ['Note', '', undefined, undefined, '/property/n', undefined],
          ['Price', '450.50', undefined, 'EUR', '/property/p', undefined],
          ['Segment', 'leisure', undefined, undefined, '/property/s', 0],
          ['Segment', 'Toerist', 'nl', undefined, '/property/s', 2],
          ['Segment', 'Tourist', 'en', undefined, '/property/s', 1],
        ]);
        // Drawn as a group of three values, the amount with its currency beside it and the Dutch text with its language.
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toMatch(new RegExp(`data-key=${esc(CUSTOM)} Segment\\s+data-group=first`));
        expect(o).toMatch(/<span class="lang" title="Currency">EUR<\/span>/);
        expect(o).toMatch(/<span class="lang" title=nl>/);
        // Each row has IRIs of its own to show.
        ctx._toggleIris(`${CUSTOM} ${E}/property/s nl  Toerist`);
        expect(flat((PropertyPanel.prototype as any).render.call(ctx)).match(/<dt>Property value IRI<\/dt>/g)).toHaveLength(1);
        // Edited and removed, the row names which value of its pair.
        const detail = () => (ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail;
        const dutch = rows[3]!;
        ctx._onPropertyChange(dutch, 'Toeristen');
        expect(detail()).toEqual({
          elementIri: E,
          predicate: CUSTOM,
          value: 'Toeristen',
          pair: `${E}/property/s`,
          pairValue: { value: 'Toerist', language: 'nl' },
          previous: 'Toerist',
          customName: 'Segment',
        });
        ctx._remove(rows[1]!);
        expect(detail()).toEqual({ elementIri: E, predicate: CUSTOM, value: '450.50', pair: `${E}/property/p`, pairValue: { value: '450.50', currency: 'EUR' } });
      });

      it('renames one from its name, shown with its IRIs: every value of it; emptied or unchanged, its name stays (Req 3.29)', async () => {
        const ctx = await loaded({ requestUpdate: vi.fn() });
        const owner = ctx._entries.find((e: PropertyEntry) => e.value === 'Team A');
        // Clicked, the name shows itself as a field, before the IRIs; a property's own row has none.
        ctx._toggleIris(`${CUSTOM} ${E}/property/b`);
        ctx._toggleIris(`https://example.org/m/cost 10`);
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toMatch(/<dt>Name<\/dt>\s*<dd\s+class="custom-name"[\s\S]*?<input[\s\S]*?class="rename-custom"\s+aria-label=Name of the custom property Owner/);
        expect(o.match(/class="rename-custom"/g)).toHaveLength(1);
        expect(o.indexOf('<dt>Name</dt>')).toBeLessThan(o.indexOf('<dt>Property value IRI</dt>'));
        // Only this concept has Owner: no choice of where.
        expect(o).not.toContain('rename-scope');
        const events = () => ctx.dispatchEvent.mock.calls.map((c: [CustomEvent]) => c[0]).filter((e: CustomEvent) => e.type === 'property-rename');
        const field = (value: string) => ({ value });
        for (const typed of ['   ', ' Owner ']) {
          const input = field(typed);
          ctx._renameCustom(owner, input);
          expect(input.value).toBe('Owner');
        }
        expect(events()).toHaveLength(0);
        ctx._renameCustom(owner, field('  Steward '));
        expect(events().map((e: CustomEvent) => e.detail)).toEqual([{ elementIri: E, name: 'Owner', to: 'Steward', pair: `${E}/property/b` }]);
        // What the App does with it, then listed again: both values by the new name, the same pairs, still shown.
        renameCustomProperty(ctx.rdfStore, E, 'Owner', 'Steward');
        ctx._loadProperties();
        expect(ctx._entries.filter((e: PropertyEntry) => e.custom).map((e: PropertyEntry) => [e.label, e.value, e.pair])).toEqual([
          ['Cost', '10', undefined],
          ['Steward', 'Team A', `${E}/property/b`],
          ['Steward', 'Team B', `${E}/property/a`],
          ['Tier', '1', `${E}/property/c`],
        ]);
        expect(ctx._irisShown(`${CUSTOM} ${E}/property/b`)).toBe(true);
        // The row as it was — focus leaving its field after Enter — renames nothing more: it is no longer listed.
        ctx._renameCustom(owner, field('Steward'));
        expect(events()).toHaveLength(1);
      });

      it('renames one across the model when chosen: the choice shown when others have it, with how many (Req 3.29)', async () => {
        const ctx = await loaded();
        ctx.rdfStore.addQuads(
          new Parser().parse(
            `<${E}-2> <${CUSTOM}> <${E}-2/property/x> . <${E}-2/property/x> <https://schema.org/name> "Owner" ; <https://schema.org/value> "Team C" .`,
          ) as unknown as Quad[],
        );
        ctx._loadProperties();
        const owner = ctx._entries.find((e: PropertyEntry) => e.value === 'Team A');
        const key = `${CUSTOM} ${E}/property/b`;
        ctx._toggleIris(key);
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toMatch(/class="rename-scope" role="radiogroup" aria-label=Where to rename or convert Owner/);
        expect(o).toMatch(/value="here"[\s\S]*?\/>Only here<\/label/);
        expect(o).toMatch(/value="everywhere"[\s\S]*?\/>Across the model \(2\)<\/label/);
        const detail = () => (ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail;
        ctx._acrossModel = key;
        ctx._renameCustom(owner, { value: 'Steward' });
        expect(detail()).toEqual({ elementIri: E, name: 'Owner', to: 'Steward', everywhere: true, pair: `${E}/property/b` });
        // Back to *Only here* once renamed.
        expect(ctx._acrossModel).toBe('');
      });

      it('converts one to the property picked, here or across the model, as the property takes a value (Req 3.35)', async () => {
        const ctx = await loaded();
        const render = () => flat((PropertyPanel.prototype as any).render.call(ctx));
        const owner = ctx._entries.find((e: PropertyEntry) => e.value === 'Team A');
        const key = `${CUSTOM} ${E}/property/b`;
        ctx._toggleIris(key);
        // After the name: a property to convert it to, and *Convert*, which waits for one.
        expect(render()).toMatch(/<dt>Convert to<\/dt>\s*<dd class="convert-custom"><div class="convert-row">\s*<property-picker\s+class="convert-picker"/);
        expect(render()).toMatch(/class="convert"\s+\?disabled=true/);
        const events = () => ctx.dispatchEvent.mock.calls.map((c: [CustomEvent]) => c[0]).filter((e: CustomEvent) => e.type === 'property-convert');
        ctx._convertCustom(owner);
        expect(events()).toHaveLength(0);
        const CREATOR = `${NAMESPACES.dcterms}creator`;
        ctx._convertTo = { key, iri: CREATOR, label: 'Creator' };
        expect(render()).toMatch(/class="convert"\s+\?disabled=\s+title=Makes each value of Owner a value of Creator/);
        ctx._convertCustom(owner);
        // Documentation text: in English, as the add row writes it.
        expect(events().map((e: CustomEvent) => e.detail)).toEqual([
          { elementIri: E, name: 'Owner', predicate: CREATOR, label: 'Creator', target: { language: 'en' } },
        ]);
        expect(ctx._convertTo).toBeUndefined();
        // Across the model, when chosen; a property whose shape says a number.
        const BUDGET = 'https://example.org/m/budget';
        ctx._shapes = new Map([[BUDGET, { path: BUDGET, datatype: `${NAMESPACES.xsd}decimal` }]]);
        ctx._acrossModel = key;
        ctx._convertTo = { key, iri: BUDGET, label: 'Budget' };
        ctx._convertCustom(owner);
        expect(events().at(-1).detail).toEqual({
          elementIri: E,
          name: 'Owner',
          predicate: BUDGET,
          label: 'Budget',
          target: { datatype: `${NAMESPACES.xsd}decimal` },
          everywhere: true,
        });
        expect(ctx._acrossModel).toBe('');
        // One of a shape's values: its choices, by label too.
        const LIFECYCLE = 'https://example.org/lang#lifecycle';
        ctx._shapes = new Map([[LIFECYCLE, { path: LIFECYCLE, in: [{ value: 'https://example.org/lang#Production', isIri: true }] }]]);
        expect(ctx._conversionTarget(LIFECYCLE)).toEqual({ choices: [{ value: 'https://example.org/lang#Production', label: 'Production', isIri: true }] });
        // What the App does with it: listed again as the property's values.
        convertCustomProperty(ctx.rdfStore, E, 'Owner', CREATOR, { language: 'en' });
        ctx._loadProperties();
        expect(ctx._entries.filter((e: PropertyEntry) => e.predicate === CREATOR).map((e: PropertyEntry) => [e.value, e.language])).toEqual([
          ['Team A', 'en'],
          ['Team B', 'en'],
        ]);
        expect(ctx._entries.some((e: PropertyEntry) => e.customName === 'Owner')).toBe(false);
      });

      it('makes a property’s values a custom property of its name, here or across the model (Req 3.35)', async () => {
        const ctx = await loaded();
        const render = () => flat((PropertyPanel.prototype as any).render.call(ctx));
        const COST = 'https://example.org/m/cost';
        const cost = ctx._entries.find((e: PropertyEntry) => e.predicate === COST);
        ctx._toggleIris(`${COST} 10`);
        expect(render()).toMatch(/<dt>Convert to<\/dt>\s*<dd class="make-custom">\s*<button\s+type="button"\s+class="make-custom-property"/);
        // Only this concept has Cost: no choice of where.
        expect(render()).not.toContain('Where to make Cost a custom property');
        const detail = () => (ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail;
        ctx._makeCustom(cost);
        expect(detail()).toEqual({ elementIri: E, predicate: COST, name: 'Cost' });
        ctx.rdfStore.addQuads(new Parser().parse(`<${E}-2> a <https://example.org/lang#Component> ; <${COST}> "20" .`) as unknown as Quad[]);
        ctx._loadProperties();
        expect(render()).toMatch(/class="rename-scope" role="radiogroup" aria-label=Where to make Cost a custom property/);
        expect(render()).toContain('Across the model (2)');
        ctx._acrossModel = `${COST} 10`;
        ctx._makeCustom(cost);
        expect(detail()).toEqual({ elementIri: E, predicate: COST, name: 'Cost', everywhere: true });
        // Not the type, the name, the dates la-gram keeps, another resource's text, nor a custom property.
        const row = (extra: Partial<PropertyEntry>) => ({ predicate: COST, label: 'Cost', value: '1', readonly: false, custom: true, ...extra });
        expect(ctx._canMakeCustom(row({}))).toBe(true);
        for (const extra of [
          { predicate: RDF_TYPE },
          { predicate: SKOS_PREF_LABEL },
          { predicate: `${NAMESPACES.dcterms}modified` },
          { subject: `${E}-2` },
          { readonly: true },
          { custom: false },
          { customName: 'Owner', pair: `${E}/property/b` },
        ]) {
          expect(ctx._canMakeCustom(row(extra)), JSON.stringify(extra)).toBe(false);
        }
      });

      it('suggests the model’s by name, with what others have, and shows what it is when its name is clicked', async () => {
        const release = {
          iri: CUSTOM,
          customName: 'Release',
          label: 'Release',
          curie: 'schema:additionalProperty',
          group: 'model',
          groupLabel: 'Used in this model',
          usage: { count: 2, of: 3 },
          values: [{ value: '2026.1', count: 2 }],
        };
        // Owner, which it has, is not suggested again.
        const owner = { ...release, customName: 'Owner', label: 'Owner' };
        const catalog = { suggest: () => [release, owner], resolve: () => undefined };
        const ctx = await loaded({
          catalog,
          heading: { kind: 'Element', typeLabel: 'Application Component' },
          updateComplete: Promise.resolve(true),
          renderRoot: { querySelectorAll: () => [], querySelector: () => null },
        });
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toContain(`data-key=${CUSTOM} Release`);
        expect(o).not.toContain(`suggested-row " data-predicate=${CUSTOM} data-key=${CUSTOM} Owner`);
        expect(ctx._proposedOptions(customKey('Release'))).toEqual([
          { iri: '2026.1', label: '2026.1', text: true, groupLabel: 'Used for Application Component', note: 'on 2 of 3' },
        ]);
        // Each row has Add, named for its property.
        expect(o).toMatch(/class="add add-suggested"\s+aria-label=Add Release/);
        ctx._toggleIris(`suggested ${customKey('Release')}`);
        expect(flat((PropertyPanel.prototype as any).render.call(ctx))).toMatch(/<dt>Custom property<\/dt><dd>Release<\/dd>/);
        ctx._addSuggested(customKey('Release'), '2026.1', undefined, ctx._proposalFor(customKey('Release'), '2026.1'));
        expect((ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail).toEqual({
          elementIri: E,
          predicate: CUSTOM,
          value: '2026.1',
          customName: 'Release',
        });
      });
    });

    describe('Suggested for ‹type›', () => {
      const EX = 'https://example.org/lang#';
      const M = 'https://example.org/m/';
      const suggestion = (iri: string, label: string, group: string, extra: Record<string, unknown> = {}) => ({
        iri,
        label,
        curie: iri.replace(EX, 'ex:').replace(M, 'm:'),
        group,
        groupLabel: group === 'type' ? 'For Application Component' : 'Used in this model',
        ...extra,
      });
      const SUGGESTIONS = [
        suggestion(`${EX}version`, 'Version', 'type', { usage: { count: 1, of: 4 } }),
        suggestion(`${EX}lifecycle`, 'Lifecycle', 'type'),
        suggestion(`${EX}criticality`, 'Criticality', 'type', { required: true, description: 'How much depends on it.' }),
        suggestion(`${M}team`, 'Team', 'model'),
        suggestion(`${M}steward`, 'Steward', 'model', { usage: { count: 3, of: 4 } }),
        suggestion('https://example.org/owner', 'Owner', 'model', { usage: { count: 2, of: 4 } }),
        suggestion(NAMESPACES.skos + 'note', 'Note', 'documentation', {
          usage: { count: 2, of: 4 },
          values: [
            { value: 'Legacy', language: 'en', count: 2 },
            { value: 'Alt', language: 'de', count: 1 },
          ],
        }),
        suggestion(NAMESPACES.skos + 'altLabel', 'Alt label', 'documentation'),
      ];
      const catalog = { suggest: vi.fn(() => SUGGESTIONS), resolve: () => undefined, takesLinks: (iri: string) => iri === `${M}steward` };
      const base = {
        selectedIri: 'https://example.org/elem1',
        _entries: TABBED,
        _tab: 'properties',
        catalog,
        heading: { kind: 'Element', typeLabel: 'Application Component' },
      };

      it('lists what the model uses from vocabularies not loaded for every type, after the rest, unless switched off (Req 3.24)', () => {
        const about = suggestion('https://schema.org/about', 'About', 'model', { outside: true });
        const keywords = suggestion('https://schema.org/keywords', 'Keywords', 'model', { outside: true, usage: { count: 1, of: 4 } });
        const withOutside = { ...catalog, suggest: () => [...SUGGESTIONS, about, keywords] };
        const names = (o: string) => [...o.matchAll(/suggested-row[^"]*"\s+data-predicate=(\S+?) data-key=/g)].map((m) => m[1]);
        const on = renderPanel({ ...base, catalog: withOutside, _openFolds: new Set(['suggested']) });
        // About, which no Application Component has, last; Keywords, which one has, among the used.
        expect(names(on)).toEqual([
          `${EX}criticality`,
          `${EX}version`,
          `${EX}lifecycle`,
          `${M}steward`,
          NAMESPACES.skos + 'note',
          'https://schema.org/keywords',
          'https://schema.org/about',
        ]);
        expect(on).toMatch(/class="suggest-outside"[\s\S]*?\/>From vocabularies not loaded, used on other types \(1\)<\/label/);
        expect(on).toMatch(/data-predicate=https:\/\/schema.org\/about[\s\S]*?<span class="usage">on other types<\/span>/);
        // Off: only what the type declares and what others of the type have; the switch stays, to turn it on again.
        const off = renderPanel({ ...base, catalog: withOutside, _suggestOutside: false, _openFolds: new Set(['suggested']) });
        expect(names(off)).not.toContain('https://schema.org/about');
        expect(names(off)).toContain('https://schema.org/keywords');
        expect(off).toContain('From vocabularies not loaded, used on other types (1)');
        // None from outside: no switch.
        expect(renderPanel({ ...base, _openFolds: new Set(['suggested']) })).not.toContain('suggest-outside');
      });

      it('proposes, for a property from outside none of the type has, what the model has, under Used in this model', () => {
        const keywords = suggestion('https://schema.org/keywords', 'Keywords', 'model', {
          outside: true,
          valuesInModel: true,
          values: [{ value: 'payments', count: 2 }],
        });
        const ctx = makeCtx({ ...base, catalog: { ...catalog, suggest: () => [...SUGGESTIONS, keywords] } });
        expect(ctx._proposedOptions('https://schema.org/keywords')).toEqual([
          { iri: 'payments', label: 'payments', text: true, groupLabel: 'Used in this model', note: 'on 2' },
        ]);
        // The type's own, as before.
        expect(ctx._proposedOptions(NAMESPACES.skos + 'note')[0]).toMatchObject({ groupLabel: 'Used for Application Component', note: 'on 2 of 4' });
      });

      it('heads what others have by the type counted over, when broader than the concept’s (the kernel’s KD-14)', () => {
        const replicas = suggestion(`${M}replicas`, 'Replicas', 'model', {
          usage: { count: 1, of: 7, over: 'Application Component' },
          values: [{ value: '3', count: 1 }],
        });
        const ctx = makeCtx({ ...base, heading: { kind: 'Element', typeLabel: 'Microservice' }, catalog: { ...catalog, suggest: () => [replicas] } });
        expect(ctx._proposedOptions(`${M}replicas`)[0]).toMatchObject({ groupLabel: 'Used for Application Component', note: 'on 1 of 7' });
      });

      it('reads the concept again once writes to the store pause — not when an edit’s own reload has read them', () => {
        vi.useFakeTimers();
        try {
          const ctx = makeCtx({ ...base, _writes: 0, _readAt: 0 });
          ctx.reload = vi.fn();
          const storeChanged = (PropertyPanel.prototype as any).storeChanged.bind(ctx);
          storeChanged();
          storeChanged();
          vi.advanceTimersByTime(100);
          expect(ctx.reload).not.toHaveBeenCalled();
          vi.advanceTimersByTime(300);
          expect(ctx.reload).toHaveBeenCalledTimes(1);
          // An edit reloads at once: by the time the writes pause, there is nothing new to read.
          storeChanged();
          ctx._readAt = ctx._writes;
          vi.advanceTimersByTime(400);
          expect(ctx.reload).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
      });

      it('lists, under the list, what the type declares and what others of its type have — not what it has; required first, then the type’s, then the most used', () => {
        const o = renderPanel({ ...base, _openFolds: new Set(['suggested']) });
        expect(o).toContain('Suggested for Application Component');
        expect(o).toContain('5 properties');
        const label = new Map(SUGGESTIONS.map((s) => [s.iri, s.label]));
        const names = [...o.matchAll(/suggested-row[^"]*"\s+data-predicate=(\S+?) data-key=/g)].map((m) => label.get(m[1]!));
        // Owner is set already; Team and Alt label are used on no Application Component. Among the type's own, the
        // used first.
        expect(names).toEqual(['Criticality', 'Version', 'Lifecycle', 'Steward', 'Note']);
        expect(o).toContain('on 3 of 4');
        expect(o).toMatch(/>Criticality<\/button><span class="required">\*<\/span>/);
        // Between the list and + Add property.
        expect(o.indexOf('Suggested for')).toBeGreaterThan(o.indexOf('property-list compact'));
        expect(o.indexOf('Suggested for')).toBeLessThan(o.indexOf('+ Add property'));
      });

      it('says why in its tooltip: the IRI, required, how many have it, the definition', () => {
        const o = renderPanel(base);
        expect(o).toContain('Criticality — ex:criticality');
        expect(o).toContain("Required: the metamodel's shape for Application Component asks for a value.");
        expect(o).toContain('How much depends on it.');
        expect(o).toContain('3 of the 4 of type Application Component in this model have it.');
      });

      it('shows a property’s IRI, and keeps how many have it shown, once its name is clicked', () => {
        const ctx = makeCtx(base);
        const row = () => /<li class="compact-row suggested-row ([^"]*)"\s+data-predicate=https:\/\/example.org\/lang#version /.exec(flat((PropertyPanel.prototype as any).render.call(ctx)))![1];
        expect(row()).toBe('');
        ctx._toggleIris(`${EX}version`.replace(/^/, 'suggested '));
        expect(row()).toBe('shown');
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toMatch(/<dt>Property IRI<\/dt>\s*<dd><a href="?https:\/\/example.org\/lang#version/);
      });

      it('proposes for a text value what others of the type have, the most used first, in its language', () => {
        const ctx = makeCtx({ ...base, updateComplete: Promise.resolve(true), renderRoot: { querySelectorAll: () => [], querySelector: () => null } });
        const o = flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(o).toMatch(/<named-picker\s+class="suggested-value proposed-value"\s+label=Value of Note/);
        expect(ctx._proposedOptions(NAMESPACES.skos + 'note')).toEqual([
          { iri: 'Legacy@en', label: 'Legacy', text: true, groupLabel: 'Used for Application Component', note: 'on 2 of 4' },
          { iri: 'Alt@de', label: 'Alt', text: true, groupLabel: 'Used for Application Component', note: 'on 1 of 4', detail: 'German' },
        ]);
        // Picked, it is added as the others have it; typed, as text.
        ctx._addSuggested(NAMESPACES.skos + 'note', 'Alt', undefined, ctx._proposalFor(NAMESPACES.skos + 'note', 'Alt@de'));
        expect((ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail).toMatchObject({ value: 'Alt', language: 'de' });
      });

      it('lists first, for a link, what others of the type link to', () => {
        const STEWARD = `${M}steward`;
        const withValues = {
          ...catalog,
          suggest: () => SUGGESTIONS.map((s) => (s.iri === STEWARD ? { ...s, values: [{ value: `${M}shop`, isIri: true, count: 3 }] } : s)),
        };
        const concepts = () => [
          { iri: `${M}web`, label: 'Web', groupLabel: 'Elements' },
          { iri: `${M}shop`, label: 'Shop', groupLabel: 'Elements' },
          { iri: 'https://example.org/elem1', label: 'Itself', groupLabel: 'Elements' },
        ];
        const ctx = makeCtx({ ...base, catalog: withValues, concepts });
        expect(ctx._linkOptions(STEWARD)).toEqual([
          { iri: `${M}shop`, label: 'Shop', groupLabel: 'Used for Application Component', note: 'on 3 of 4' },
          { iri: `${M}web`, label: 'Web', groupLabel: 'Elements' },
        ]);
      });

      it('takes a value of the datatype its range declares, where no shape says: a boolean is true or false', () => {
        const IS_ABSTRACT = NAMESPACES.arch + 'isAbstract';
        const ranged = { ...catalog, datatypeOf: (iri: string) => (iri === IS_ABSTRACT ? NAMESPACES.xsd + 'boolean' : iri === `${EX}version` ? XSD_INTEGER : undefined) };
        const ctx = makeCtx({ ...base, catalog: ranged });
        expect(ctx._addChoices(IS_ABSTRACT)?.map((c: { value: string }) => c.value)).toEqual(['true', 'false']);
        ctx._emitAdd(IS_ABSTRACT, 'true');
        expect((ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail).toMatchObject({ value: 'true', datatype: NAMESPACES.xsd + 'boolean' });
        // A number is typed as one.
        expect(flat((PropertyPanel.prototype as any).render.call(ctx))).toMatch(/aria-label=Value of Version\s+placeholder="Value"\s+type=number/);
      });

      it('is closed at first, and shows nothing when there is nothing to suggest', () => {
        // (Flattened here, false is empty.)
        expect(renderPanel(base)).toMatch(/<details\s+class="presentation-fold"\s+data-fold=suggested\s+\?open=\s/);
        const none = { ...catalog, suggest: () => [suggestion('https://example.org/owner', 'Owner', 'model', { usage: { count: 2, of: 4 } })] };
        expect(renderPanel({ ...base, catalog: none })).not.toContain('Suggested for');
      });

      it('takes a value as the add row would: a choice from its shape, a link by name, else a field', () => {
        const shapes = new Map([[`${EX}criticality`, { path: `${EX}criticality`, in: [{ value: 'high', isIri: false }, { value: 'low', isIri: false }] }]]);
        const o = renderPanel({ ...base, _shapes: shapes });
        expect(o).toMatch(/<select\s+class="property-value suggested-value"\s+aria-label=Value of Criticality/);
        expect(o).toContain('<option value="" selected>Choose…</option>');
        expect(o).toMatch(/<named-picker\s+class="suggested-value link-value"\s+label=Value of Steward/);
        expect(o).toMatch(/<input\s+class="property-value suggested-value"\s+aria-label=Value of Version/);
      });

      it('asks a text value’s language beside it, as the add row does, and adds the text in it (Req 3.33)', () => {
        const o = flat((PropertyPanel.prototype as any).render.call(makeCtx(base)));
        const row = (iri: string) => {
          const at = o.indexOf(`data-predicate=${iri} data-key=`);
          return o.slice(at, o.indexOf('</li>', at));
        };
        // Text: its language beside it — English for documentation, none at first otherwise. A link takes none.
        expect(row(NAMESPACES.skos + 'note')).toMatch(/class="suggested-language"[\s\S]*?aria-label=Language of Note[\s\S]*?value=en/);
        expect(row(`${EX}lifecycle`)).toContain('class="suggested-language"');
        expect(row(`${EX}lifecycle`)).not.toContain('value=en');
        expect(row(`${M}steward`)).not.toContain('suggested-language');
        expect(o.match(/<datalist id="value-languages">/g)).toHaveLength(1);
        const field = { value: 'de', focus: vi.fn() };
        const teamRow = { dataset: { key: `${M}team` }, focus: vi.fn(), querySelector: (sel: string) => (sel === '.suggested-language' ? field : null) };
        const ctx = makeCtx({ ...base, updateComplete: Promise.resolve(true), renderRoot: { querySelectorAll: () => [teamRow], querySelector: () => null } });
        const detail = () => (ctx.dispatchEvent.mock.calls.at(-1)?.[0] as CustomEvent | undefined)?.detail;
        ctx._addSuggested(`${M}team`, 'Blau');
        expect(detail()).toEqual({ elementIri: 'https://example.org/elem1', predicate: `${M}team`, value: 'Blau', language: 'de' });
        field.value = '';
        ctx._addSuggested(`${M}team`, 'Blue');
        expect(detail()).toEqual({ elementIri: 'https://example.org/elem1', predicate: `${M}team`, value: 'Blue', language: '' });
        // No tag: nothing added, the field in focus.
        field.value = 'not a tag';
        const calls = ctx.dispatchEvent.mock.calls.length;
        ctx._addSuggested(`${M}team`, 'Blue');
        expect(ctx.dispatchEvent.mock.calls.length).toBe(calls);
        expect(field.focus).toHaveBeenCalled();
        // A value proposed: in its own language, whatever the field says.
        ctx._addSuggested(`${M}team`, 'Legacy', undefined, { value: 'Legacy', language: 'en', count: 2 });
        expect(detail()).toMatchObject({ value: 'Legacy', language: 'en' });
      });

      it('adds the value typed or chosen, with the shape’s datatype, and asks the catalog once for each reading', async () => {
        const shapes = new Map([[`${EX}version`, { path: `${EX}version`, datatype: XSD_INTEGER }]]);
        const focused = { dataset: { predicate: `${EX}lifecycle` }, focus: vi.fn() };
        const ctx = makeCtx({
          ...base,
          _shapes: shapes,
          updateComplete: Promise.resolve(true),
          renderRoot: { querySelectorAll: () => [focused], querySelector: () => null },
        });
        catalog.suggest.mockClear();
        flat((PropertyPanel.prototype as any).render.call(ctx));
        flat((PropertyPanel.prototype as any).render.call(ctx));
        expect(catalog.suggest).toHaveBeenCalledTimes(1);
        ctx._addSuggested(`${EX}version`, '2');
        const event = ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent;
        expect(event.type).toBe('property-add');
        expect(event.detail).toEqual({ elementIri: 'https://example.org/elem1', predicate: `${EX}version`, value: '2', datatype: XSD_INTEGER });
        ctx._addSuggested(`${M}steward`, 'https://example.org/m/element-1', { iri: 'https://example.org/m/element-1', label: 'Web' });
        expect((ctx.dispatchEvent.mock.calls.at(-1)[0] as CustomEvent).detail).toMatchObject({ value: 'https://example.org/m/element-1', isIri: true });
        // An empty value adds nothing.
        const calls = ctx.dispatchEvent.mock.calls.length;
        ctx._addSuggested(`${EX}version`, '');
        expect(ctx.dispatchEvent.mock.calls.length).toBe(calls);
        // Focus goes on to the suggestion in the place of the one added.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await Promise.resolve();
        expect(focused.focus).toHaveBeenCalled();
      });
    });

    it('renders textarea for definition fields', () => {
      const entries: PropertyEntry[] = [
        { predicate: SKOS_DEFINITION, label: 'definition', value: 'A process', readonly: false },
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries });
      expect(o).toContain('textarea');
    });

    it('renders required indicator for minCount > 0', () => {
      const entries: PropertyEntry[] = [
        { predicate: SKOS_PREF_LABEL, label: 'Label', value: 'X', readonly: false, minCount: 1 },
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries });
      expect(o).toContain('required');
      expect(o).toContain('*');
    });

    it('does not show required indicator when minCount is 0', () => {
      const entries: PropertyEntry[] = [
        { predicate: SKOS_PREF_LABEL, label: 'Label', value: 'X', readonly: false, minCount: 0 },
      ];
      const o = renderPanel({ selectedIri: 'https://example.org/elem1', _entries: entries });
      expect(o).not.toContain('required');
    });
  });

  describe('_inputType', () => {
    function inputType(datatype?: string): string {
      const ctx: any = {};
      return (PropertyPanel.prototype as any)._inputType.call(ctx, { datatype } as PropertyEntry);
    }

    it('returns text for no datatype', () => {
      expect(inputType()).toBe('text');
    });

    it('returns number for xsd:integer', () => {
      expect(inputType(NAMESPACES.xsd + 'integer')).toBe('number');
    });

    it('returns number for xsd:double', () => {
      expect(inputType(NAMESPACES.xsd + 'double')).toBe('number');
    });

    it('returns date for xsd:date', () => {
      expect(inputType(NAMESPACES.xsd + 'date')).toBe('date');
    });

    it('returns datetime-local for xsd:dateTime', () => {
      expect(inputType(NAMESPACES.xsd + 'dateTime')).toBe('datetime-local');
    });

    it('returns text for xsd:string', () => {
      expect(inputType(NAMESPACES.xsd + 'string')).toBe('text');
    });
  });

  describe('_loadProperties', () => {
    it('populates entries from rdfStore', () => {
      const iri = 'https://example.org/elem1';
      const quads = sampleQuads(iri);
      const store = mockRdfStore(quads);
      const ctx: any = {
        selectedIri: iri,
        rdfStore: store,
        shapesGraph: undefined,
        _entries: [],
      };
      loader(ctx)();
      expect(ctx._entries.length).toBe(4);
      expect(store.getQuads).toHaveBeenCalled();
    });

    it('leaves out the qualified predicate to each relationship: Analysis lists them', () => {
      const iri = 'https://example.org/elem1';
      const rel = 'https://example.org/rel1';
      const AM4 = 'https://meta.linked.archi/archimate4/onto#';
      const iriQuad = (s: string, p: string, o: string): Quad =>
        ({ ...makeQuad(s, p, o), object: { value: o, termType: 'NamedNode' } }) as unknown as Quad;
      const store = mockRdfStore([
        ...sampleQuads(iri),
        iriQuad(iri, NAMESPACES.arch + 'hasQualifiedRelationship', rel),
        iriQuad(iri, AM4 + 'qualifiedServing', rel),
        iriQuad(AM4 + 'qualifiedServing', NAMESPACES.arch + 'unqualifiedForm', AM4 + 'serves'),
        iriQuad(iri, AM4 + 'serves', 'https://example.org/elem2'),
      ]);
      const ctx: any = { selectedIri: iri, rdfStore: store, shapesGraph: undefined, _entries: [] };
      loader(ctx)();
      const predicates = ctx._entries.map((e: PropertyEntry) => e.predicate);
      expect(predicates).not.toContain(NAMESPACES.arch + 'hasQualifiedRelationship');
      expect(predicates).not.toContain(AM4 + 'qualifiedServing');
      expect(predicates).toContain(AM4 + 'serves');
    });

    it('leaves out the way in to a relationship whatever it is called, and marks a relationship\u2019s direct statement', () => {
      const iri = 'https://example.org/elem1';
      const rel = 'https://example.org/rel1';
      const AM3 = 'https://meta.linked.archi/archimate3/onto#';
      const iriQuad = (s: string, p: string, o: string): Quad =>
        ({ ...makeQuad(s, p, o), object: { value: o, termType: 'NamedNode' } }) as unknown as Quad;
      const quads = [
        ...sampleQuads(iri),
        // A converter's own name for the qualified predicate, which no loaded vocabulary declares.
        iriQuad(iri, AM3 + 'qualifiedAggregates', rel),
        iriQuad(rel, NAMESPACES.arch + 'source', iri),
        // A direct statement, and the relationship type that declares its predicate.
        iriQuad(iri, AM3 + 'serves', 'https://example.org/elem2'),
        iriQuad(AM3 + 'Serving', NAMESPACES.arch + 'unqualifiedForm', AM3 + 'serves'),
        iriQuad(iri, NAMESPACES.rdfs + 'seeAlso', 'https://example.org/page'),
      ];
      // A store that matches all three positions.
      const store = {
        ...mockRdfStore(quads),
        getQuads: vi.fn((s?: NamedNode | null, p?: NamedNode | null, o?: NamedNode | null) =>
          quads.filter((q) => (!s || q.subject.value === s.value) && (!p || q.predicate.value === p.value) && (!o || q.object.value === o.value)),
        ),
      } as unknown as RdfStore;
      const ctx: any = { selectedIri: iri, rdfStore: store, shapesGraph: undefined, _entries: [] };
      loader(ctx)();
      const byPredicate = new Map<string, PropertyEntry>(ctx._entries.map((e: PropertyEntry) => [e.predicate, e]));
      expect(byPredicate.has(AM3 + 'qualifiedAggregates')).toBe(false);
      expect(byPredicate.get(AM3 + 'serves')?.drawn).toBe(true);
      expect(byPredicate.get(NAMESPACES.rdfs + 'seeAlso')?.drawn).toBeUndefined();
    });

    it('keeps provenance out of the properties, and shows it read-only: when, by whom, with which la-gram (Req 9.16)', () => {
      const iri = 'https://example.org/elem1';
      const PROV = NAMESPACES.prov;
      const activity = 'https://example.org/provenance/a1';
      const ada = 'https://example.org/provenance/ada';
      const laGram = 'https://app.linked.archi/la-gram/v0.3.0';
      const iriQuad = (s: string, p: string, o: string): Quad =>
        ({ ...makeQuad(s, p, o), object: { value: o, termType: 'NamedNode' } }) as unknown as Quad;
      const quads = [
        ...sampleQuads(iri),
        iriQuad(iri, PROV + 'wasGeneratedBy', activity),
        makeQuad(iri, PROV + 'generatedAtTime', '2026-11-20T16:40:31Z'),
        iriQuad(iri, PROV + 'wasDerivedFrom', 'https://example.org/source/shop.xml'),
        iriQuad(activity, PROV + 'wasAssociatedWith', laGram),
        iriQuad(activity, PROV + 'wasAssociatedWith', ada),
        iriQuad(laGram, NAMESPACES.rdf + 'type', PROV + 'SoftwareAgent'),
        makeQuad(laGram, 'https://schema.org/name', 'la-gram'),
        makeQuad(laGram, 'https://schema.org/softwareVersion', '0.3.0'),
        iriQuad(ada, NAMESPACES.rdf + 'type', PROV + 'Person'),
        makeQuad(ada, 'https://schema.org/name', 'Ada'),
      ];
      const store = {
        ...mockRdfStore(quads),
        getQuads: vi.fn((s?: NamedNode | null, p?: NamedNode | null, o?: NamedNode | null) =>
          quads.filter((q) => (!s || q.subject.value === s.value) && (!p || q.predicate.value === p.value) && (!o || q.object.value === o.value)),
        ),
      } as unknown as RdfStore;
      const ctx: any = { selectedIri: iri, rdfStore: store, shapesGraph: undefined, _entries: [] };
      loader(ctx)();
      expect(ctx._entries.some((e: PropertyEntry) => e.predicate.startsWith(PROV))).toBe(false);
      expect(ctx._provenance).toEqual({
        changed: { at: '2026-11-20T16:40:31Z', by: 'Ada', tool: 'la-gram 0.3.0' },
        other: [{ predicate: PROV + 'wasDerivedFrom', value: 'https://example.org/source/shop.xml' }],
      });
      // Shown as text, never as a field to edit.
      // The template's text, its values in place (this file runs without a DOM).
      const textOf = (r: any): string =>
        r == null || typeof r === 'symbol'
          ? ''
          : Array.isArray(r)
            ? r.map(textOf).join('')
            : r.strings
              ? r.strings.map((s: string, i: number) => s + (i < r.values.length ? textOf(r.values[i]) : '')).join('')
              : String(r);
      const text = textOf((PropertyPanel.prototype as any)._renderProvenance.call(ctx));
      expect(text).toMatch(/data-provenance="changed"\s*>20 Nov 2026, \d\d:\d\d · by Ada · with la-gram 0\.3\.0</);
      expect(text).not.toMatch(/<input|<textarea|<select/);
      expect(text).toContain('https://example.org/source/shop.xml');
    });

    it('clears entries when no selectedIri', () => {
      const ctx: any = {
        selectedIri: '',
        rdfStore: mockRdfStore([]),
        _entries: [{ predicate: 'x', label: 'x', value: 'x', readonly: false }],
      };
      loader(ctx)();
      expect(ctx._entries).toEqual([]);
    });

    it('clears entries when no rdfStore', () => {
      const ctx: any = {
        selectedIri: 'https://example.org/elem1',
        rdfStore: undefined,
        _entries: [{ predicate: 'x', label: 'x', value: 'x', readonly: false }],
      };
      loader(ctx)();
      expect(ctx._entries).toEqual([]);
    });

    it('enriches entries with SHACL shapes', () => {
      const iri = 'https://example.org/elem1';
      const typeIri = 'https://example.org/BusinessProcess';
      const quads = sampleQuads(iri);
      const store = mockRdfStore(quads);
      const shapesQuads = sampleShaclQuads(typeIri);
      const ctx: any = {
        selectedIri: iri,
        rdfStore: store,
        shapesGraph: shapesQuads,
        _entries: [],
      };
      loader(ctx)();
      const labelEntry = ctx._entries.find((e: PropertyEntry) => e.predicate === SKOS_PREF_LABEL);
      expect(labelEntry?.minCount).toBe(1);
      expect(labelEntry?.datatype).toBe(XSD_STRING);
    });

    it('reads the shapes the model holds of its own, for each of the concept’s types: a profile kept with the model', async () => {
      const L = 'https://example.org/lang#';
      const M = 'https://example.org/m/';
      const PREFIXES = `
        @prefix sh: <http://www.w3.org/ns/shacl#> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .`;
      const LOADED = `${PREFIXES}
        <${L}ComponentShape> sh:targetClass <${L}Component> ; sh:property <${L}ComponentShape-version> .
        <${L}ComponentShape-version> sh:path <${L}version> ; sh:datatype xsd:string ; sh:maxCount 1 .`;
      // A class the concept is typed with beside its type, and the shape of its two attributes, every node named — and
      // what the model says of the metamodel's shape, which is not the model's to say.
      const MODEL = `${PREFIXES}
        <${M}web> a <${L}Component>, <${M}Roadmap> ; <${L}version> "2" ; <${M}phase> <${M}Now> ; <${M}budget> 12 .
        <${M}RoadmapShape> a sh:NodeShape ; sh:targetClass <${M}Roadmap> ; sh:property <${M}RoadmapShape-phase>, <${M}RoadmapShape-budget> .
        <${M}RoadmapShape-phase> sh:path <${M}phase> ; sh:in <${M}RoadmapShape-phase-1> .
        <${M}RoadmapShape-phase-1> rdf:first <${M}Now> ; rdf:rest <${M}RoadmapShape-phase-2> .
        <${M}RoadmapShape-phase-2> rdf:first <${M}Later> ; rdf:rest rdf:nil .
        <${M}RoadmapShape-budget> sh:path <${M}budget> ; sh:datatype xsd:integer ; sh:maxCount 1 .
        <${L}ComponentShape> sh:targetClass <${L}Component> ; sh:property <${M}Looser> .
        <${M}Looser> sh:path <${L}version> ; sh:datatype xsd:integer .`;
      const store = await OxigraphRdfStore.create();
      const loaded = new Parser().parse(LOADED) as unknown as Quad[];
      const document = DataFactory.namedNode(`${L}shapes`);
      store.addQuads(loaded.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never, document)) as unknown as Quad[]);
      store.addQuads(new Parser().parse(MODEL) as unknown as Quad[]);
      const ctx: any = { selectedIri: `${M}web`, rdfStore: store, shapesGraph: loaded, _entries: [] };
      loader(ctx)();
      const entry = (predicate: string): PropertyEntry => ctx._entries.find((e: PropertyEntry) => e.predicate === predicate);
      // The class beside its type, by the model's own shape: one of the values listed, and a whole number, one at most.
      expect(entry(`${M}phase`).choices?.map((c) => c.value)).toEqual([`${M}Now`, `${M}Later`]);
      expect(entry(`${M}phase`).readonly).toBe(false);
      expect(entry(`${M}budget`)).toMatchObject({ datatype: XSD_INTEGER, maxCount: 1 });
      // Its type, by the metamodel's shape as the metamodel has it.
      expect(entry(`${L}version`)).toMatchObject({ datatype: XSD_STRING, maxCount: 1 });
      expect([...ctx._shapes.keys()].sort()).toEqual([`${L}version`, `${M}budget`, `${M}phase`]);
      store.dispose();
    });
  });

  describe('a link whose values are of a vocabulary’s class: a choice of its individuals (Req 3.6)', () => {
    const ARCH = NAMESPACES.arch;
    const L = 'https://example.org/lang#';
    const M = 'https://example.org/m/';
    const PREFIXES = `
      @prefix arch: <${ARCH}> .
      @prefix owl: <http://www.w3.org/2002/07/owl#> .
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
      @prefix sh: <http://www.w3.org/ns/shacl#> .`;
    // As core has them: the approval states, a shape that holds for whatever has one, and the classes of what a model
    // holds; and a language whose decision has an owner, a stakeholder, which a model holds.
    const LOADED = `${PREFIXES}
      arch:ApprovalState a owl:Class .
      arch:Proposed a arch:ApprovalState ; skos:prefLabel "Proposed"@en .
      arch:Approved a arch:ApprovalState ; skos:prefLabel "Approved"@en .
      arch:approvalState a owl:ObjectProperty ; rdfs:range arch:ApprovalState .
      arch:ApprovalStateShape a sh:NodeShape ; sh:targetSubjectsOf arch:approvalState ; sh:property arch:ApprovalStateShape-p .
      arch:ApprovalStateShape-p sh:path arch:approvalState ; sh:maxCount 1 ; sh:nodeKind sh:IRI ; sh:class arch:ApprovalState .
      arch:Element rdfs:subClassOf arch:ModelConcept .
      arch:Stakeholder rdfs:subClassOf arch:Element .
      arch:Generic a arch:Stakeholder ; skos:prefLabel "Any stakeholder"@en .
      <${L}DecisionShape> a sh:NodeShape ; sh:targetClass <${L}Decision> ; sh:property <${L}DecisionShape-owner> .
      <${L}DecisionShape-owner> sh:path <${L}owner> ; sh:class arch:Stakeholder .
      arch:ViewShape a sh:NodeShape ; sh:targetClass arch:View ; sh:property arch:ViewShape-viewpoint .
      arch:ViewShape-viewpoint sh:path arch:viewConformsToViewpoint ; sh:class arch:Viewpoint .
      <${L}Layered> a arch:Viewpoint ; skos:prefLabel "Layered"@en .`;
    // The model: a state of its own beside core's (the class is open, core's DD-23), a relationship proposed, an element
    // with none, one in a state nothing declares, a decision owned by a stakeholder it holds, a view with a viewpoint.
    const MODEL = `${PREFIXES}
      <${M}review> a arch:ApprovalState ; skos:prefLabel "Under review"@en .
      <${M}serves> a <${L}Serving> ; arch:approvalState arch:Proposed ; arch:source <${M}web> ; arch:target <${M}shop> .
      <${M}web> a <${L}Component> ; skos:prefLabel "Web"@en .
      <${M}shop> a <${L}Component> ; arch:approvalState <${M}gone> .
      <${M}adr> a <${L}Decision> ; <${L}owner> <${M}cio> .
      <${M}cio> a arch:Stakeholder ; skos:prefLabel "CIO"@en .
      <${M}main> a arch:View ; arch:viewConformsToViewpoint <${L}Layered> .`;
    const NAMES: Record<string, string> = {
      [`${ARCH}Proposed`]: 'Proposed',
      [`${ARCH}Approved`]: 'Approved',
      [`${M}review`]: 'Under review',
    };
    const setUp = async () => {
      const store = await OxigraphRdfStore.create();
      const loaded = new Parser().parse(LOADED) as unknown as Quad[];
      const document = DataFactory.namedNode(`${ARCH}core`);
      store.addQuads(loaded.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never, document)) as unknown as Quad[]);
      store.addQuads(new Parser().parse(MODEL) as unknown as Quad[]);
      const read = (iri: string) => {
        const ctx: any = { selectedIri: iri, rdfStore: store, shapesGraph: loaded, _entries: [], nameOf: (v: string) => NAMES[v] };
        loader(ctx)();
        return { ctx, entry: (predicate: string): PropertyEntry => ctx._entries.find((e: PropertyEntry) => e.predicate === predicate) };
      };
      return { store, read };
    };

    it('reads the shape that holds for whatever has the property, with the class its values are of', () => {
      const quads = new Parser().parse(LOADED) as unknown as Quad[];
      expect(extractSubjectShapes(quads, `${ARCH}approvalState`)).toEqual([
        { path: `${ARCH}approvalState`, maxCount: 1, links: true, valueClass: `${ARCH}ApprovalState` },
      ]);
      // Not a class's: no type has it.
      expect(extractShaclShapes(quads, `${ARCH}ApprovalState`)).toEqual([]);
      expect(extractSubjectShapes(quads, `${ARCH}inView`)).toEqual([]);
    });

    it('is a choice of the individuals the loaded documents and the model declare, by name; one outside them is kept', async () => {
      const { store, read } = await setUp();
      const { entry } = read(`${M}serves`);
      const state = entry(`${ARCH}approvalState`);
      expect(state.readonly).toBe(false);
      expect(state.choices?.map((c) => [c.label, c.isIri])).toEqual([
        ['Approved', true],
        ['Proposed', true],
        ['Under review', true],
      ]);
      // A value nothing declares a state stays the concept's, among the same choices: the class is open.
      const kept = read(`${M}shop`).entry(`${ARCH}approvalState`);
      expect(kept.value).toBe(`${M}gone`);
      expect(kept.choices?.map((c) => c.value)).toContain(`${ARCH}Proposed`);
      store.dispose();
    });

    it('is offered when the property is added, before the concept has it', async () => {
      const { store, read } = await setUp();
      const { ctx, entry } = read(`${M}web`);
      expect(entry(`${ARCH}approvalState`)).toBeUndefined();
      ctx._datatypeOf = (PropertyPanel.prototype as any)._datatypeOf.bind(ctx);
      const choices = (PropertyPanel.prototype as any)._addChoices.call(ctx, `${ARCH}approvalState`);
      expect(choices.map((c: { label: string }) => c.label)).toEqual(['Approved', 'Proposed', 'Under review']);
      store.dispose();
    });

    it('is not a choice for a class of what a model holds, picked from the model, nor for a link made elsewhere', async () => {
      const { store, read } = await setUp();
      // The owner: a stakeholder, which the model holds — not the one a document declares as an example.
      const owner = read(`${M}adr`).entry(`${L}owner`);
      expect(owner.choices).toBeUndefined();
      expect(owner.readonly).toBe(true);
      // The viewpoint: the toolbar's.
      const viewpoint = read(`${M}main`).entry(`${ARCH}viewConformsToViewpoint`);
      expect(viewpoint.choices).toBeUndefined();
      expect(viewpoint.readonly).toBe(true);
      store.dispose();
    });
  });

  describe('a profile a concept has beside its type (Req 2.27)', () => {
    it('is a row called Profile, after the type’s: a class the model declares for itself, under no class of a loaded document', async () => {
      const L = 'https://example.org/lang#';
      // A namespace that sorts before the language's: by IRI alone, the profile's row would come before the type's.
      const M = 'https://example.org/a-model/';
      const PREFIXES = `
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .`;
      const LOADED = `${PREFIXES}
        <${L}Component> a owl:Class .
        <${L}Tagged> a owl:Class .`;
      // The model's own classes: a profile, a class under it, and a kind of the language's component; and a class
      // it uses and does not declare.
      const MODEL = `${PREFIXES}
        <${M}Roadmap> a owl:Class .
        <${M}Costed> a owl:Class ; rdfs:subClassOf <${M}Roadmap> .
        <${M}Microservice> a owl:Class ; rdfs:subClassOf <${L}Component> .
        <${M}web> a <${L}Component>, <${M}Roadmap>, <${M}Costed>, <${L}Tagged>, <${M}Undeclared> .
        <${M}api> a <${M}Microservice>, <${M}Roadmap> .
        <${M}plan> a <${M}Roadmap> .`;
      const store = await OxigraphRdfStore.create();
      const loaded = new Parser().parse(LOADED) as unknown as Quad[];
      const document = DataFactory.namedNode(`${L}onto`);
      store.addQuads(loaded.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never, document)) as unknown as Quad[]);
      store.addQuads(new Parser().parse(MODEL) as unknown as Quad[]);
      const rows = (iri: string): string[] => {
        const ctx: any = { selectedIri: iri, rdfStore: store, shapesGraph: loaded, _entries: [] };
        loader(ctx)();
        return ctx._entries
          .filter((e: PropertyEntry) => e.predicate === RDF_TYPE)
          .map((e: PropertyEntry) => `${e.label}: ${e.value.replace(M, 'm:').replace(L, 'l:')}${e.readonly ? '' : ', editable'}`);
      };
      // Its types first — the language's, and a class nothing declares, which may be anything —, then its profiles:
      // the class the model declares, and the one under it.
      expect(rows(`${M}web`)).toEqual(['Type: m:Undeclared', 'Type: l:Component', 'Type: l:Tagged', `${PROFILE_FIELD}: m:Costed`, `${PROFILE_FIELD}: m:Roadmap`]);
      expect(PROFILE_FIELD).toBe('Profile');
      // A class of the model's own under a type is a kind of that type: the concept's type.
      expect(rows(`${M}api`)).toEqual(['Type: m:Microservice', 'Profile: m:Roadmap']);
      // Of nothing else, the class is what the concept is: its type.
      expect(rows(`${M}plan`)).toEqual(['Type: m:Roadmap']);
      store.dispose();
    });
  });

  describe('_onPropertyChange', () => {
    it('keeps a value’s own datatype when it is edited and nothing else gives one; the range gives a property its datatype', () => {
      const iri = 'https://example.org/elem1';
      const SIZE = 'https://example.org/size';
      const IS_ABSTRACT = NAMESPACES.arch + 'isAbstract';
      const BOOLEAN = NAMESPACES.xsd + 'boolean';
      const node = (v: string) => DataFactory.namedNode(v);
      const quads = [
        ...sampleQuads(iri),
        DataFactory.quad(node(iri), node(SIZE), DataFactory.literal('10', node(XSD_INTEGER))),
        DataFactory.quad(node(iri), node(IS_ABSTRACT), DataFactory.literal('true')),
      ] as unknown as Quad[];
      const em = mockElementManager();
      const ctx: any = {
        selectedIri: iri,
        elementManager: em,
        rdfStore: mockRdfStore(quads),
        shapesGraph: undefined,
        _entries: [],
        dispatchEvent: vi.fn(),
        catalog: { suggest: () => [], resolve: () => undefined, datatypeOf: (p: string) => (p === IS_ABSTRACT ? BOOLEAN : undefined) },
      };
      ctx._loadProperties = loader(ctx);
      ctx._loadProperties();
      const size = ctx._entries.find((e: PropertyEntry) => e.predicate === SIZE);
      expect(size).toMatchObject({ valueDatatype: XSD_INTEGER });
      expect(size.datatype).toBeUndefined();
      // Saved as text before its range was read: a tick now, saved as a boolean.
      expect(ctx._entries.find((e: PropertyEntry) => e.predicate === IS_ABSTRACT).datatype).toBe(BOOLEAN);
      editor(ctx)( size, '11');
      expect((em.updateProperty as any).mock.calls[0][2]).toMatchObject({ value: '11', datatype: { value: XSD_INTEGER } });
    });

    it('calls elementManager.updateProperty', () => {
      const em = mockElementManager();
      const store = mockRdfStore(sampleQuads('https://example.org/elem1'));
      const ctx: any = {
        selectedIri: 'https://example.org/elem1',
        elementManager: em,
        rdfStore: store,
        shapesGraph: undefined,
        _entries: [],
        dispatchEvent: vi.fn(),
      };
      // Bind _loadProperties so it can be called after change
      ctx._loadProperties = loader(ctx);

      const entry: PropertyEntry = {
        predicate: SKOS_PREF_LABEL,
        label: 'prefLabel',
        value: 'Old',
        readonly: false,
      };
      editor(ctx)( entry, 'New Value');
      expect(em.updateProperty).toHaveBeenCalledWith(
        'https://example.org/elem1',
        SKOS_PREF_LABEL,
        expect.objectContaining({ value: 'New Value' }),
      );
    });

    it('dispatches property-edit event', () => {
      const spy = vi.fn();
      const store = mockRdfStore(sampleQuads('https://example.org/elem1'));
      const ctx: any = {
        selectedIri: 'https://example.org/elem1',
        elementManager: mockElementManager(),
        rdfStore: store,
        shapesGraph: undefined,
        _entries: [],
        dispatchEvent: spy,
      };
      ctx._loadProperties = loader(ctx);

      const entry: PropertyEntry = {
        predicate: SKOS_PREF_LABEL,
        label: 'prefLabel',
        value: 'Old',
        readonly: false,
      };
      editor(ctx)( entry, 'New');
      const evt = spy.mock.calls[0][0] as CustomEvent<PropertyEditDetail>;
      expect(evt.type).toBe('property-edit');
      expect(evt.detail.elementIri).toBe('https://example.org/elem1');
      expect(evt.detail.predicate).toBe(SKOS_PREF_LABEL);
      expect(evt.detail.value).toBe('New');
      expect(evt.bubbles).toBe(true);
      expect(evt.composed).toBe(true);
    });

    it('does nothing for readonly entries', () => {
      const em = mockElementManager();
      const spy = vi.fn();
      const ctx: any = {
        selectedIri: 'https://example.org/elem1',
        elementManager: em,
        dispatchEvent: spy,
      };
      const entry: PropertyEntry = {
        predicate: RDF_TYPE,
        label: 'type',
        value: 'https://example.org/BP',
        readonly: true,
      };
      editor(ctx)( entry, 'new');
      expect(em.updateProperty).not.toHaveBeenCalled();
      expect(spy).not.toHaveBeenCalled();
    });

    it('does nothing when no selectedIri', () => {
      const em = mockElementManager();
      const spy = vi.fn();
      const ctx: any = {
        selectedIri: '',
        elementManager: em,
        dispatchEvent: spy,
      };
      const entry: PropertyEntry = {
        predicate: SKOS_PREF_LABEL,
        label: 'prefLabel',
        value: 'Old',
        readonly: false,
      };
      editor(ctx)( entry, 'new');
      expect(em.updateProperty).not.toHaveBeenCalled();
      expect(spy).not.toHaveBeenCalled();
    });

    it('still dispatches event when no elementManager', () => {
      const spy = vi.fn();
      const store = mockRdfStore(sampleQuads('https://example.org/elem1'));
      const ctx: any = {
        selectedIri: 'https://example.org/elem1',
        elementManager: undefined,
        rdfStore: store,
        shapesGraph: undefined,
        _entries: [],
        dispatchEvent: spy,
      };
      ctx._loadProperties = loader(ctx);

      const entry: PropertyEntry = {
        predicate: SKOS_PREF_LABEL,
        label: 'prefLabel',
        value: 'Old',
        readonly: false,
      };
      editor(ctx)( entry, 'New');
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });
});

// ── Allowed values (sh:in) and booleans ──────────────────────────────────

describe('a property whose shape lists its values (sh:in), and a boolean', () => {
  const BS = 'https://meta.linked.archi/backstage/onto#';
  const RDF = NAMESPACES.rdf;
  const XSD_BOOLEAN = NAMESPACES.xsd + 'boolean';
  const iriQuad = (s: string, p: string, o: string): Quad =>
    ({ ...makeQuad(s, p, o), object: { value: o, termType: 'NamedNode' } }) as unknown as Quad;
  const boolQuad = (s: string, p: string, o: string): Quad =>
    ({ ...makeQuad(s, p, o), object: { value: o, termType: 'Literal', datatype: { value: XSD_BOOLEAN } } }) as unknown as Quad;

  /** Backstage's component shape: bs:lifecycleState from a list of states, bs:orphan a boolean. */
  const SHAPES: Quad[] = [
    iriQuad('_:shape', SH + 'targetClass', `${BS}Component`),
    iriQuad('_:shape', SH + 'property', '_:type'),
    iriQuad('_:type', SH + 'path', `${BS}lifecycleState`),
    makeQuad('_:type', SH + 'name', 'Lifecycle state'),
    iriQuad('_:type', SH + 'in', '_:l1'),
    iriQuad('_:l1', RDF + 'first', `${BS}Production`),
    iriQuad('_:l1', RDF + 'rest', '_:l2'),
    iriQuad('_:l2', RDF + 'first', `${BS}DeprecatedState`),
    iriQuad('_:l2', RDF + 'rest', RDF + 'nil'),
    iriQuad('_:shape', SH + 'property', '_:ext'),
    iriQuad('_:ext', SH + 'path', `${BS}orphan`),
    makeQuad('_:ext', SH + 'name', 'Orphan'),
    iriQuad('_:ext', SH + 'datatype', XSD_BOOLEAN),
  ];
  const DB = 'https://example.org/m/billing-service';

  it('reads the list in order', () => {
    const shapes = extractShaclShapes(SHAPES, `${BS}Component`);
    expect(shapes.find((s) => s.path === `${BS}lifecycleState`)?.in).toEqual([
      { value: `${BS}Production`, isIri: true },
      { value: `${BS}DeprecatedState`, isIri: true },
    ]);
  });

  it('makes a listed link a choice, labelled in words, rather than read-only', () => {
    const entries = buildPropertyEntries(
      [makeQuad(DB, RDF_TYPE, `${BS}Component`), iriQuad(DB, `${BS}lifecycleState`, `${BS}Production`)],
      extractShaclShapes(SHAPES, `${BS}Component`),
    );
    const entry = entries.find((e) => e.predicate === `${BS}lifecycleState`)!;
    expect(entry.readonly).toBe(false);
    expect(entry.choices?.map((c) => c.label)).toEqual(['Production', 'Deprecated State']);
    // A link without a list stays read-only.
    const other = buildPropertyEntries([iriQuad(DB, 'https://example.org/dependsOn', 'https://example.org/m/x')], []);
    expect(other.find((e) => e.predicate === 'https://example.org/dependsOn')!.readonly).toBe(true);
  });

  it('labels a choice by its name in the loaded data, else in words', () => {
    const names: Record<string, string> = { [`${BS}DeprecatedState`]: 'Deprecated (sunset)' };
    const entries = buildPropertyEntries(
      [iriQuad(DB, `${BS}lifecycleState`, `${BS}Production`)],
      extractShaclShapes(SHAPES, `${BS}Component`),
      (iri) => names[iri],
    );
    const entry = entries.find((e) => e.predicate === `${BS}lifecycleState`)!;
    expect(entry.choices?.map((c) => c.label)).toEqual(['Production', 'Deprecated (sunset)']);
  });

  it('saves a chosen value as the IRI it is, and a ticked box as true', () => {
    const elementManager = mockElementManager();
    const ctx: any = { selectedIri: DB, elementManager, dispatchEvent: vi.fn(), requestUpdate: vi.fn(), _loadProperties: vi.fn() };
    const change = editor(ctx);
    const [typeEntry, externalEntry] = [`${BS}lifecycleState`, `${BS}orphan`].map(
      (p) =>
        buildPropertyEntries(
          [iriQuad(DB, `${BS}lifecycleState`, `${BS}Production`), boolQuad(DB, `${BS}orphan`, 'false')],
          extractShaclShapes(SHAPES, `${BS}Component`),
        ).find((e) => e.predicate === p)!,
    );
    change(typeEntry, `${BS}DeprecatedState`);
    change(externalEntry, 'true');
    const calls = (elementManager.updateProperty as any).mock.calls;
    expect(calls[0][2]).toMatchObject({ termType: 'NamedNode', value: `${BS}DeprecatedState` });
    expect(calls[1][2]).toMatchObject({ termType: 'Literal', value: 'true', datatype: { value: XSD_BOOLEAN } });
  });

  it('adds a link’s value as the IRI picked, and typed text as text', () => {
    const added: any[] = [];
    const add = (choice: { iri: string; label: string; text?: boolean }) => {
      const ctx: any = {
        selectedIri: DB,
        _shapes: new Map(),
        _newValue: '',
        _picker: { value: { iri: NAMESPACES.rdfs + 'seeAlso' }, clear: vi.fn(), focus: vi.fn() },
        _linkPicker: { choice, clear: vi.fn() },
        _emit: (_name: string, detail: unknown) => added.push(detail),
        _emitAdd: (PropertyPanel.prototype as any)._emitAdd,
        _datatypeOf: (PropertyPanel.prototype as any)._datatypeOf,
        _proposalFor: () => undefined,
        _stopAdding: vi.fn(),
      };
      (PropertyPanel.prototype as any)._add.call(ctx);
      expect(ctx._linkPicker.clear).toHaveBeenCalled();
      // Added: the row closes.
      expect(ctx._stopAdding).toHaveBeenCalled();
    };
    add({ iri: 'https://example.org/m/element-clerk', label: 'Clerk' });
    add({ iri: 'see the wiki', label: 'see the wiki', text: true });
    expect(added[0]).toMatchObject({ value: 'https://example.org/m/element-clerk', isIri: true });
    expect(added[1]).toMatchObject({ value: 'see the wiki' });
    expect(added[1].isIri).toBeUndefined();
  });

  it('adds a value the way its shape says: a chosen IRI, or a literal of its datatype', () => {
    const shapes = new Map(extractShaclShapes(SHAPES, `${BS}Component`).map((s) => [s.path, s]));
    const added: any[] = [];
    const add = (predicate: string, value: string) => {
      const ctx: any = {
        selectedIri: DB,
        _shapes: shapes,
        _newValue: value,
        _picker: { value: { iri: predicate }, clear: vi.fn(), focus: vi.fn() },
        _emit: (_name: string, detail: unknown) => added.push(detail),
        _emitAdd: (PropertyPanel.prototype as any)._emitAdd,
        _datatypeOf: (PropertyPanel.prototype as any)._datatypeOf,
        _proposalFor: () => undefined,
        _stopAdding: vi.fn(),
      };
      (PropertyPanel.prototype as any)._add.call(ctx);
    };
    add(`${BS}lifecycleState`, `${BS}Production`);
    add(`${BS}orphan`, 'true');
    expect(added[0]).toMatchObject({ predicate: `${BS}lifecycleState`, value: `${BS}Production`, isIri: true });
    expect(added[1]).toMatchObject({ predicate: `${BS}orphan`, value: 'true', datatype: XSD_BOOLEAN });
    expect(added[1].isIri).toBeUndefined();
  });
});
