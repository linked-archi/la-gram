// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import { buildModelTree, typeSections, type TreeNode } from '../model-explorer.js';
import {
  DEFAULT_LOOK_IN,
  conditionChips,
  customPropertyKey,
  filterPlaceholder,
  filterTree,
  withoutChip,
  type ChipNames,
  type ConceptPropertyIndex,
  type LookIn,
  type PropertyValue,
  type TreeFilter,
} from '../tree-filter.js';

const M = 'urn:m';
const WEB = `${M}/element/web`;
const API = `${M}/element/api`;
const CUSTOMER = `${M}/element/customer`;
const SERVING = `${M}/rel/1`;
const MAIN = `${M}/view/1`;
const contents = (): ModelContents => ({
  model: { iri: M, label: 'Shop' },
  views: [
    { iri: MAIN, label: 'Main', type: 'Diagram' },
    { iri: `${M}/view/2`, label: 'Inventory', type: 'Catalog' },
  ],
  elements: [
    { iri: WEB, typeIri: 'urn:t#AppComponent', typeLabel: 'Application Component', label: 'Web' },
    // A kind of Application Component.
    { iri: API, typeIri: 'urn:t#Microservice', typeLabel: 'Microservice', label: 'API' },
    { iri: CUSTOMER, typeIri: 'urn:t#Actor', typeLabel: 'Business Actor', label: 'Customer' },
  ],
  relationships: [{ iri: SERVING, typeIri: 'urn:t#Serving', typeLabel: 'Serving', label: 'API → Web', sourceIri: API, targetIri: WEB }],
  unclassified: [],
});
const withFolders = (): ModelContents => ({
  ...contents(),
  folders: [{ iri: `${M}/folder/apps`, label: 'Applications', members: [WEB, API] }],
});

const OWNER = customPropertyKey('Owner');
const DEFINITION = 'http://www.w3.org/2004/02/skos/core#definition';
const LIFECYCLE = 'urn:t#lifecycle';

/** A property index over values written out: a text, or a link with its name. */
function index(values: Record<string, Record<string, Array<string | PropertyValue>>>): ConceptPropertyIndex {
  const byConcept = new Map(
    Object.entries(values).map(([iri, own]) => [
      iri,
      new Map(Object.entries(own).map(([key, list]) => [key, list.map((v) => (typeof v === 'string' ? { value: v, label: v } : v))])),
    ]),
  );
  return { properties: [], valuesOf: (iri) => byConcept.get(iri) };
}

const properties = index({
  [WEB]: { [OWNER]: ['Shop team'], [DEFINITION]: ['Where customers place their orders.'], [LIFECYCLE]: [{ value: 'urn:ref#active', label: 'Active' }] },
  [API]: { [OWNER]: ['Platform team'] },
});

/** The concepts the filtered tree shows, by name: the model's rows but the model's own. */
function shown(tree: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      if (node.iri && node.kind !== 'model') out.push(node.label);
      walk(node.children);
    }
  };
  walk(tree);
  return out.sort();
}

const filter = (query: string, options: TreeFilter = {}, model = contents(), grouping: 'types' | 'folders' = 'types') =>
  shown(filterTree(buildModelTree(model, undefined, new Set(), grouping), query, options));
const lookIn = (...places: LookIn[]) => new Set(places);

describe('where the words are looked for (Req 10.18)', () => {
  it('in names, types and folders, and IRIs by default — each alone when chosen', () => {
    expect(filter('component')).toEqual(['Web']);
    expect(filter('web')).toEqual(['API → Web', 'Web']);
    expect(filter('component', { lookIn: lookIn('names') })).toEqual([]);
    expect(filter('web', { lookIn: lookIn('types') })).toEqual([]);
    expect(filter('microservice', { lookIn: lookIn('types') })).toEqual(['API']);
    // "customer" is the last part of the Customer's IRI; "cust" is in its name.
    expect(filter('element/customer', { lookIn: lookIn('iris') })).toEqual(['Customer']);
    expect(filter('cust', { lookIn: lookIn('iris') })).toEqual(['Customer']);
    expect(filter('cust', { lookIn: lookIn('types', 'iris') })).toEqual(['Customer']);
    expect(filter('cust', { lookIn: lookIn('types') })).toEqual([]);
  });

  it("finds a concept by its type in the model's own folders too", () => {
    expect(filter('component web', {}, withFolders(), 'folders')).toEqual(['Web']);
    expect(filter('applications api', {}, withFolders(), 'folders')).toEqual(['API']);
  });

  it('in definitions and the other properties’ values when chosen — not names in values', () => {
    const facts = { properties };
    expect(filter('orders', { facts })).toEqual([]);
    expect(filter('orders', { lookIn: lookIn(...DEFAULT_LOOK_IN, 'definitions'), facts })).toEqual(['Web']);
    expect(filter('platform', { facts })).toEqual([]);
    expect(filter('platform', { lookIn: lookIn(...DEFAULT_LOOK_IN, 'values'), facts })).toEqual(['API']);
    // A link's value by what it links to's name.
    expect(filter('active', { lookIn: lookIn('values'), facts })).toEqual(['Web']);
    // The definition is a definition, not a property value.
    expect(filter('orders', { lookIn: lookIn('values'), facts })).toEqual([]);
    // Every word, each where it is: one in the name, one in a value.
    expect(filter('web shop', { lookIn: lookIn('names', 'values'), facts })).toEqual(['Web']);
  });

  it('names the places in the placeholder', () => {
    expect(filterPlaceholder(DEFAULT_LOOK_IN)).toBe('Filter by name, type or IRI…');
    expect(filterPlaceholder(lookIn('names'))).toBe('Filter by name…');
    expect(filterPlaceholder(lookIn('names', 'types', 'iris', 'definitions', 'values'))).toBe(
      'Filter by name, type, IRI, definition or property value…',
    );
  });
});

describe('show only (Req 10.19)', () => {
  const kindsOf = (type: string) => (type === 'urn:t#Microservice' ? [type, 'urn:t#AppComponent'] : [type]);

  it('the types ticked, and the kinds of them: any of them, views by their kind', () => {
    expect(filter('', { conditions: { types: ['urn:t#AppComponent'] } })).toEqual(['Web']);
    expect(filter('', { conditions: { types: ['urn:t#AppComponent'] }, facts: { kindsOf } })).toEqual(['API', 'Web']);
    expect(filter('', { conditions: { types: ['urn:t#Actor', 'urn:t#Serving'] } })).toEqual(['API → Web', 'Customer']);
    expect(filter('', { conditions: { types: ['view:catalog'] } })).toEqual(['Inventory']);
    // With words: both.
    expect(filter('api', { conditions: { types: ['urn:t#AppComponent'] }, facts: { kindsOf } })).toEqual(['API']);
  });

  it('in no view: the elements and relationships no view holds', () => {
    expect(filter('', { conditions: { inNoView: true }, facts: { inViews: new Set([WEB, SERVING]) } })).toEqual(['API', 'Customer']);
  });

  it('with findings: any concept the Validation tab has a finding for, views too', () => {
    expect(filter('', { conditions: { withFindings: true }, facts: { findings: new Set([CUSTOMER, MAIN]) } })).toEqual(['Customer', 'Main']);
  });

  it("keeps of a folder named by every word only what meets the conditions — and the model's folders while it does", () => {
    const inViews = new Set([WEB]);
    expect(filter('applications', {}, withFolders(), 'folders')).toEqual(['API', 'Web']);
    expect(filter('applications', { conditions: { inNoView: true }, facts: { inViews } }, withFolders(), 'folders')).toEqual(['API']);
    // Nothing meets them: no folder, no group — nothing.
    expect(filterTree(buildModelTree(contents(), undefined), '', { conditions: { types: ['urn:t#Nothing'] } })).toEqual([]);
  });
});

describe('properties (Req 10.20)', () => {
  const facts = { properties };
  const elements = { types: ['urn:t#AppComponent', 'urn:t#Microservice', 'urn:t#Actor'] };

  it('has a value, has no value', () => {
    expect(filter('', { conditions: { properties: [{ property: OWNER, test: 'any' }] }, facts })).toEqual(['API', 'Web']);
    expect(filter('', { conditions: { ...elements, properties: [{ property: OWNER, test: 'none' }] }, facts })).toEqual(['Customer']);
  });

  it('is: the value exactly — a text, or a link by its IRI', () => {
    expect(filter('', { conditions: { properties: [{ property: OWNER, test: 'is', value: 'Shop team' }] }, facts })).toEqual(['Web']);
    expect(filter('', { conditions: { properties: [{ property: OWNER, test: 'is', value: 'Shop' }] }, facts })).toEqual([]);
    expect(filter('', { conditions: { properties: [{ property: LIFECYCLE, test: 'is', value: 'urn:ref#active' }] }, facts })).toEqual(['Web']);
  });

  it('contains: every word in one value — a link by its name', () => {
    expect(filter('', { conditions: { properties: [{ property: OWNER, test: 'contains', value: 'team' }] }, facts })).toEqual(['API', 'Web']);
    expect(filter('', { conditions: { properties: [{ property: OWNER, test: 'contains', value: 'shop team' }] }, facts })).toEqual(['Web']);
    expect(filter('', { conditions: { properties: [{ property: LIFECYCLE, test: 'contains', value: 'act' }] }, facts })).toEqual(['Web']);
  });

  it('each condition holds; one not said in full narrows nothing', () => {
    const both = [
      { property: OWNER, test: 'any' as const },
      { property: LIFECYCLE, test: 'none' as const },
    ];
    expect(filter('', { conditions: { properties: both }, facts })).toEqual(['API']);
    const tree = buildModelTree(contents(), undefined);
    const unsaid = { conditions: { properties: [{ property: '', test: 'any' as const }, { property: OWNER, test: 'is' as const }] }, facts };
    expect(filterTree(tree, '', unsaid)).toBe(tree);
  });
});

describe('the conditions as chips (Req 10.21)', () => {
  const names: ChipNames = {
    typeLabel: (key) => ({ 'urn:t#Actor': 'Business Actor', 'view:catalog': 'Catalog views' })[key] ?? key,
    propertyLabel: (key) => (key === OWNER ? 'Owner' : key === LIFECYCLE ? 'Lifecycle' : key),
    valueLabel: (_key, value) => (value === 'urn:ref#active' ? 'Active' : value),
  };

  it('says each in words, and takes one away', () => {
    const conditions = {
      types: ['urn:t#Actor', 'view:catalog'],
      inNoView: true,
      withFindings: true,
      properties: [
        { property: OWNER, test: 'none' as const },
        { property: '', test: 'any' as const },
        { property: LIFECYCLE, test: 'is' as const, value: 'urn:ref#active' },
        { property: OWNER, test: 'contains' as const, value: ' shop team ' },
        { property: OWNER, test: 'any' as const },
      ],
    };
    const chips = conditionChips(conditions, names);
    expect(chips.map((chip) => chip.label)).toEqual([
      'In no view',
      'With findings',
      'Business Actor',
      'Catalog views',
      'Owner has no value',
      'Lifecycle is Active',
      'Owner contains “shop team”',
      'Owner has a value',
    ]);
    // A property condition's chip stands for it among them all: the one not said in full keeps its place.
    expect(chips.find((chip) => chip.label === 'Lifecycle is Active')!.id).toBe('property:2');
    const less = withoutChip(conditions, 'property:2');
    expect(conditionChips(less, names).map((chip) => chip.label)).not.toContain('Lifecycle is Active');
    expect(withoutChip(conditions, 'type:urn:t#Actor').types).toEqual(['view:catalog']);
    expect(withoutChip(conditions, 'in-no-view').inNoView).toBe(false);
    expect(withoutChip(conditions, 'with-findings').withFindings).toBe(false);
  });
});

describe('typeSections', () => {
  it("lists the model's types: elements by the palette's groups, the rest after them, then relationships, views and unclassified", () => {
    const model: ModelContents = {
      ...contents(),
      elements: [...contents().elements, { iri: `${M}/element/x`, typeIri: 'urn:other#Thing', typeLabel: 'Thing', label: 'X' }],
      unclassified: [{ iri: `${M}/u`, typeIri: 'urn:file#Own', typeLabel: 'Own', label: 'U' }],
    };
    const groups = [
      { category: 'Business', elements: [{ iri: 'urn:t#Actor' }, { iri: 'urn:t#Role' }] },
      { category: 'Application', elements: [{ iri: 'urn:t#AppComponent' }, { iri: 'urn:t#Microservice' }, { iri: 'urn:t#AppService' }] },
      { category: 'Motivation', elements: [{ iri: 'urn:t#Goal' }] },
    ];
    expect(typeSections(model, groups)).toEqual([
      {
        id: 'elements',
        label: 'Elements',
        categories: [
          { label: 'Business', types: [{ key: 'urn:t#Actor', label: 'Business Actor', count: 1 }] },
          {
            label: 'Application',
            types: [
              { key: 'urn:t#AppComponent', label: 'Application Component', count: 1 },
              { key: 'urn:t#Microservice', label: 'Microservice', count: 1 },
            ],
          },
        ],
        types: [{ key: 'urn:other#Thing', label: 'Thing', count: 1 }],
      },
      { id: 'relationships', label: 'Relationships', categories: [], types: [{ key: 'urn:t#Serving', label: 'Serving', count: 1 }] },
      {
        id: 'views',
        label: 'Views',
        categories: [],
        types: [
          { key: 'view:diagram', label: 'Diagram views', count: 1 },
          { key: 'view:catalog', label: 'Catalog views', count: 1 },
        ],
      },
      { id: 'unclassified', label: 'Unclassified', categories: [], types: [{ key: 'urn:file#Own', label: 'Own', count: 1 }] },
    ]);
  });
});
