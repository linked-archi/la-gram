// @vitest-environment jsdom
/**
 * The ArchiMate 4 draft of the exchange format, a test feature (`.agents/tasks/archimate4-exchange/`): read by its
 * namespace into an ArchiMate 4 model, with what the draft adds (AX4-3–AX4-12), written back so (AX4-13), and read back
 * the same (AX4-14). `archimate4-roundtrip.xml` holds one of each.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataFactory, Writer } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { applyExchangeModel, parseArchiMateExchange, type ImportReport } from '../archimate-importer.js';
import { exportMessage, readExchangeModel, writeArchiMateExchange } from '../archimate-exporter.js';
import {
  ARCHIMATE3_EXCHANGE,
  ARCHIMATE4_EXCHANGE,
  ARCHIMATE4_NS,
  ARCHIMATE4_VIEWPOINTS_NS,
  EXCHANGE3_XMLNS,
  EXCHANGE4_XMLNS,
  exchangeVersionOfMetamodels,
  exchangeVersionOfNamespace,
  MULTIPLICITY,
  viewpointIriOf,
  viewpointNameOf,
} from '../exchange-versions.js';

const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;
const AM4 = ARCHIMATE4_NS;
const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
const NS = 'https://example.org/la/model/parcels/';
const MODEL = `${NS}model`;
const fixture = (path: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', path), 'utf8');
const DRAFT = fixture('archimate4-roundtrip.xml');

let store: OxigraphRdfStore;
beforeAll(async () => {
  store = new OxigraphRdfStore();
  const loader = new N3MetamodelLoader(new N3TtlParser(), store);
  await loader.loadBundledMetamodel('archimate4');
  await loader.loadBundledMetamodel('archimate3');
}, 30_000);
afterAll(() => store.dispose());
afterEach(() => clearModel());

/** The model's statements gone; the metamodels' stay. */
const clearModel = () => store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
/** The model's statements, each a line of N-Triples, sorted. */
const triples = () => store.getQuads(null, null, null, DEFAULT_GRAPH).map((q) => new Writer().quadToString(q.subject, q.predicate, q.object)).sort();
const views = () => new OxigraphViewManager(store);

/** `xml` imported as *Import ArchiMate exchange…* imports it, into `{NS}model`: by its own version. */
function importXml(xml: string): ImportReport {
  const knownClass = (iri: string) => store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.owl + 'Class')).length > 0;
  return applyExchangeModel(parseArchiMateExchange(xml), {
    store,
    elements: new OxigraphElementManager(store),
    relationships: new OxigraphRelationshipManager(store),
    views: views(),
    modelIri: MODEL,
    modelNamespace: NS,
    knownClass,
  });
}

/** The model exported in the ArchiMate 4 draft. */
function exportModel() {
  const { model, report } = readExchangeModel(store, MODEL, { views: views(), version: ARCHIMATE4_EXCHANGE });
  return { model, report, xml: writeArchiMateExchange(model) };
}

/** Each object of `predicate` on `iri`, as written. */
const values = (iri: string, predicate: string) => store.getQuads(nn(iri), nn(predicate), null, DEFAULT_GRAPH).map((q) => q.object.value).sort();

const VIEW = `${NS}view/id-v-orders`;
const node = (id: string, view = VIEW) => views().getNodes(view).find((n) => n.nodeIri === `${view}#node-${id}`)!;
const link = (id: string) => views().getLinks(VIEW).find((l) => l.linkIri === `${VIEW}#link-${id}`)!;

describe('which version a file is (AX4-4)', () => {
  it('is told by its namespace: the draft’s is ArchiMate 4, any other 3.x', () => {
    expect(parseArchiMateExchange(DRAFT).version).toBe('archimate4');
    expect(parseArchiMateExchange(fixture('archimate-roundtrip.xml')).version).toBe('archimate3');
    expect([EXCHANGE4_XMLNS, EXCHANGE3_XMLNS, 'http://example.org/other', null].map((ns) => exchangeVersionOfNamespace(ns).id)).toEqual([
      'archimate4',
      'archimate3',
      'archimate3',
      'archimate3',
    ]);
  });

  it('a model is exported as the first version whose metamodel it conforms to', () => {
    expect(exchangeVersionOfMetamodels([ARCHIMATE4_EXCHANGE.metamodel])?.id).toBe('archimate4');
    expect(exchangeVersionOfMetamodels([ARCHIMATE4_EXCHANGE.metamodel, ARCHIMATE3_EXCHANGE.metamodel])?.id).toBe('archimate3');
    expect(exchangeVersionOfMetamodels(['https://meta.linked.archi/c4/metamodel#C4Model'])).toBeUndefined();
  });

  it('a model of a custom metamodel is exported as the version whose ontology or metamodel it loaded, one it conforms to first', () => {
    const custom = ['https://acme.example/ea/metamodel#Acme'];
    const acme = ['https://acme.example/ea/metamodel#', 'https://acme.example/ea/onto'];
    // Built on ArchiMate 3.2 through its ontology, or on ArchiMate 4 through its metamodel.
    expect(exchangeVersionOfMetamodels(custom, [...acme, ARCHIMATE3_EXCHANGE.ontology])?.id).toBe('archimate3');
    expect(exchangeVersionOfMetamodels(custom, [...acme, 'https://meta.linked.archi/archimate4/metamodel#'])?.id).toBe('archimate4');
    // Built on nothing the format has.
    expect(exchangeVersionOfMetamodels(custom, acme)).toBeUndefined();
    expect(exchangeVersionOfMetamodels(custom, [...acme, 'https://meta.linked.archi/c4/onto#'])).toBeUndefined();
    // A metamodel it conforms to before one its metamodels import.
    expect(exchangeVersionOfMetamodels([...custom, ARCHIMATE4_EXCHANGE.metamodel], [ARCHIMATE3_EXCHANGE.ontology])?.id).toBe('archimate4');
  });

  it('resolves the draft’s viewpoint names to ArchiMate 4’s viewpoints, and back (AX4-11)', () => {
    expect(viewpointIriOf(ARCHIMATE4_EXCHANGE, 'Process Cooperation')).toBe(`${ARCHIMATE4_VIEWPOINTS_NS}ProcessCooperationViewpoint`);
    expect(viewpointIriOf(ARCHIMATE4_EXCHANGE, 'physical viewpoint')).toBe(`${ARCHIMATE4_VIEWPOINTS_NS}PhysicalViewpoint`);
    // 3.x's name, and the draft's names of viewpoints ArchiMate 4 does not have.
    expect(['Business Process Cooperation', 'Goal Contribution', 'Principles'].map((n) => viewpointIriOf(ARCHIMATE4_EXCHANGE, n))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(viewpointNameOf(ARCHIMATE4_EXCHANGE, `${ARCHIMATE4_VIEWPOINTS_NS}ProcessCooperationViewpoint`)).toBe('Process Cooperation');
    expect(viewpointNameOf(ARCHIMATE3_EXCHANGE, `${ARCHIMATE4_VIEWPOINTS_NS}LayeredViewpoint`)).toBeUndefined();
  });

  it('takes a multiplicity in the draft’s notation (AX4-5)', () => {
    expect(['1', '*', '0..1', '1..*', '12..30'].every((m) => MULTIPLICITY.test(m))).toBe(true);
    expect(['', 'one', '1..', '..*', '1, 2', '*..1'].some((m) => MULTIPLICITY.test(m))).toBe(false);
  });
});

describe('a file of the ArchiMate 4 draft imported (AX4-3–AX4-12)', () => {
  it('maps each element type to the ArchiMate 4 class of its name, every one known (AX4-3)', () => {
    const report = importXml(DRAFT);
    expect(report).toMatchObject({ elementCount: 45, relationshipCount: 19, viewCount: 2, unrecognizedTypes: [], skippedNodes: 0 });
    for (const el of parseArchiMateExchange(DRAFT).elements) {
      expect(values(`${NS}element/${el.id}`, NAMESPACES.rdf + 'type'), el.id).toContain(AM4 + el.type);
    }
    // Every type the draft has, and the export's order of them.
    expect(new Set(parseArchiMateExchange(DRAFT).elements.map((e) => e.type))).toEqual(new Set(ARCHIMATE4_EXCHANGE.elementTypes));
  });

  it('maps each relationship to its ArchiMate 4 kind: accesses by their accessType, a directed association', () => {
    importXml(DRAFT);
    const type = (id: string) => values(`${NS}relationship/${id}`, NAMESPACES.rdf + 'type').filter((t) => t.startsWith(AM4));
    expect(['id-read', 'id-write', 'id-readwrite', 'id-access', 'id-uses', 'id-about', 'id-on-serve'].map((id) => type(id))).toEqual([
      [`${AM4}ReadAccess`],
      [`${AM4}WriteAccess`],
      [`${AM4}ReadWriteAccess`],
      [`${AM4}Access`],
      [`${AM4}DirectedAssociation`],
      [`${AM4}Association`],
      [`${AM4}Association`],
    ]);
  });

  it('writes each relationship’s multiplicities and an influence’s strength as ArchiMate 4’s properties (AX4-5, AX4-6)', () => {
    importXml(DRAFT);
    const rel = (id: string) => `${NS}relationship/${id}`;
    expect([values(rel('id-assign'), `${AM4}sourceMultiplicity`), values(rel('id-assign'), `${AM4}targetMultiplicity`)]).toEqual([['1'], ['1..*']]);
    expect([values(rel('id-realize'), `${AM4}sourceMultiplicity`), values(rel('id-realize'), `${AM4}targetMultiplicity`)]).toEqual([['2..*'], []]);
    expect(values(rel('id-readwrite'), `${AM4}targetMultiplicity`)).toEqual(['*']);
    expect([values(rel('id-worse'), `${AM4}influenceStrength`), values(rel('id-better'), `${AM4}influenceStrength`)]).toEqual([['-'], ['+']]);
    expect(values(rel('id-flow'), `${AM4}sourceMultiplicity`)).toEqual([]);
  });

  it('resolves each view’s viewpoint to ArchiMate 4’s (AX4-11)', () => {
    importXml(DRAFT);
    const viewpoints = Object.fromEntries(views().getViews(MODEL).map((v) => [v.iri, v.viewpointIri]));
    expect(viewpoints).toEqual({
      [VIEW]: `${ARCHIMATE4_VIEWPOINTS_NS}ProcessCooperationViewpoint`,
      [`${NS}view/id-v-depot`]: `${ARCHIMATE4_VIEWPOINTS_NS}PhysicalViewpoint`,
    });
  });

  it('draws an element node of notation="icon" as its icon, and a box as before (AX4-7)', () => {
    importXml(DRAFT);
    expect(node('id-n-clerk').appearance?.renderingMode).toBe('IconCentric');
    expect(node('id-n-conveyor', `${NS}view/id-v-depot`).appearance?.renderingMode).toBe('IconCentric');
    expect(node('id-n-handle').appearance?.renderingMode).toBeUndefined();
  });

  it('keeps a node’s text alignment and position, an element’s and a figure’s (AX4-8)', () => {
    importXml(DRAFT);
    expect([node('id-n-front'), node('id-n-clerk')].map((n) => [n.appearance?.textAlignment, n.appearance?.textPosition])).toEqual([
      ['left', 'top'],
      ['center', 'bottom'],
    ]);
    const note = node('id-n-note');
    expect([note.figure?.textAlignment, note.figure?.textPosition]).toEqual(['center', 'middle']);
  });

  it('draws a line’s ends where the file puts them, and works out an end it does not give (AX4-10)', () => {
    importXml(DRAFT);
    expect(link('id-c-assign').waypoints).toEqual([{ x: 160, y: 87 }, { x: 240, y: 87 }]);
    // Where the file puts them, though its bends would give others (AX-3: straight up and down from the bends).
    expect(link('id-c-trigger').waypoints).toEqual([
      { x: 70, y: 300 },
      { x: 100, y: 200 },
      { x: 300, y: 200 },
      { x: 330, y: 115 },
    ]);
    // Its target not given: worked out as for a 3.x file (AX-2, AX-3), straight across from the given start.
    expect(link('id-c-serve').waypoints).toEqual([{ x: 360, y: 327 }, { x: 480, y: 327 }]);
    // None given: worked out from the bends.
    expect(link('id-c-flow').waypoints).toEqual([
      { x: 360, y: 87 },
      { x: 380, y: 87 },
      { x: 380, y: 487 },
      { x: 160, y: 487 },
    ]);
    expect(link('id-c-note').waypoints).toEqual([{ x: 560, y: 100 }, { x: 560, y: 300 }]);
  });

  it('keeps where a relationship’s name was moved to (AX4-9)', () => {
    importXml(DRAFT);
    expect(link('id-c-realize').label).toEqual({ x: 310, y: 180, width: 80, height: 20 });
    expect(link('id-c-assign').label).toBeUndefined();
  });

  it('counts the profiles assigned and imports none of them, their properties kept (AX4-12)', () => {
    const report = importXml(DRAFT);
    expect(report.profileCount).toBe(2);
    expect(triples().some((t) => t.includes('pr-online') || t.includes('Online order'))).toBe(false);
    // The properties a profile defines are the concept's properties as any other: their values as written.
    const handle = `${NS}element/id-handle`;
    const pairs = store
      .getQuads(nn(handle), nn(`${NAMESPACES.schema}additionalProperty`), null, DEFAULT_GRAPH)
      .map((q) => values(q.object.value, `${NAMESPACES.schema}name`).concat(values(q.object.value, `${NAMESPACES.schema}value`)).join('='))
      .sort();
    expect(pairs).toEqual(['Cost=12', 'Priority=high']);
  });

  it('reads from a 3.x file only what 3.1 has too: an influence’s strength and a line’s ends (AX4-4, AX-21, AX-22)', () => {
    const as3 = DRAFT.replace(EXCHANGE4_XMLNS, EXCHANGE3_XMLNS);
    const parsed = parseArchiMateExchange(as3);
    expect(parsed.version).toBe('archimate3');
    expect(parsed.relationships.find((r) => r.id === 'id-assign')).not.toHaveProperty('sourceMultiplicity');
    expect(parsed.relationships.find((r) => r.id === 'id-worse')?.modifier).toBe('-');
    const nodes = parsed.views[0]!.nodes;
    expect(nodes.find((n) => n.id === 'id-n-clerk')).not.toHaveProperty('notation');
    expect(nodes.find((n) => n.id === 'id-n-front')).not.toHaveProperty('style');
    expect(parsed.views[0]!.connections.find((c) => c.id === 'id-c-realize')).not.toHaveProperty('labelPosition');
    expect(parsed.views[0]!.connections.find((c) => c.id === 'id-c-assign')).toMatchObject({
      sourceAttachment: { x: 160, y: 87 },
      targetAttachment: { x: 240, y: 87 },
    });
    expect(parsed.profileAssignments).toBeUndefined();
  });
});

describe('an ArchiMate 4 model exported in the draft (AX4-13)', () => {
  it('is written in the draft’s namespace, naming no schema', () => {
    importXml(DRAFT);
    const { xml } = exportModel();
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    expect([root.localName, root.namespaceURI, root.hasAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'schemaLocation')]).toEqual([
      'model',
      EXCHANGE4_XMLNS,
      false,
    ]);
  });

  it('writes what the draft adds: multiplicities, strengths, icons, alignment, a moved name and a line’s ends', () => {
    importXml(DRAFT);
    const { xml } = exportModel();
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const byId = (tag: string, id: string) => [...doc.getElementsByTagNameNS(EXCHANGE4_XMLNS, tag)].find((e) => e.getAttribute('identifier') === id)!;
    const assign = byId('relationship', 'id-assign');
    expect([assign.getAttribute('sourceMultiplicity'), assign.getAttribute('targetMultiplicity')]).toEqual(['1', '1..*']);
    expect(byId('relationship', 'id-worse').getAttribute('modifier')).toBe('-');
    expect([byId('node', 'id-n-clerk').getAttribute('notation'), byId('node', 'id-n-handle').getAttribute('notation')]).toEqual(['icon', null]);
    const aligned = (id: string) => {
      const a = byId('node', id).getElementsByTagNameNS(EXCHANGE4_XMLNS, 'labelAlignment')[0];
      return a ? [a.getAttribute('horizontal'), a.getAttribute('vertical')] : undefined;
    };
    expect([aligned('id-n-front'), aligned('id-n-clerk'), aligned('id-n-note'), aligned('id-n-handle')]).toEqual([
      ['left', 'top'],
      ['center', 'bottom'],
      ['center', 'middle'],
      undefined,
    ]);
    const realize = byId('connection', 'id-c-realize');
    const box = realize.getElementsByTagNameNS(EXCHANGE4_XMLNS, 'labelPosition')[0]!;
    expect(['x', 'y', 'w', 'h'].map((a) => box.getAttribute(a))).toEqual(['310', '180', '80', '20']);
    // The children of a connection in the draft's order: its style, its name's place, its start, its bends, its end.
    expect([...byId('connection', 'id-c-trigger').children].map((c) => c.localName)).toEqual([
      'style',
      'sourceAttachment',
      'bendpoint',
      'bendpoint',
      'targetAttachment',
    ]);
    const trigger = byId('connection', 'id-c-trigger');
    const at = (name: string) => trigger.getElementsByTagNameNS(EXCHANGE4_XMLNS, name)[0]!;
    expect([at('sourceAttachment').getAttribute('x'), at('targetAttachment').getAttribute('x')]).toEqual(['70', '330']);
    // Ends its bends give, given in the file or worked out on import, are not written: read back, they are the same.
    for (const id of ['id-c-serve', 'id-c-assign', 'id-c-flow']) {
      const children = [...byId('connection', id).children].map((c) => c.localName);
      expect(children, id).not.toContain('sourceAttachment');
      expect(children, id).not.toContain('targetAttachment');
    }
  });

  it('lists the elements in ArchiMate 4’s order of domains, the junctions last', () => {
    importXml(DRAFT);
    const { model } = exportModel();
    const order = model.elements.map((e) => ARCHIMATE4_EXCHANGE.elementTypes.indexOf(e.type));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(model.elements.slice(-2).map((e) => e.type)).toEqual(['AndJunction', 'OrJunction']);
  });

  it('leaves out and counts a multiplicity the draft cannot hold (AX4-13)', () => {
    importXml(DRAFT);
    const assign = `${NS}relationship/id-assign`;
    const realize = `${NS}relationship/id-realize`;
    // Two at the source end of one, and one not in the draft's notation at the other's.
    store.addQuads([
      DataFactory.quad(nn(assign), nn(`${AM4}sourceMultiplicity`), DataFactory.literal('3')),
      DataFactory.quad(nn(realize), nn(`${AM4}targetMultiplicity`), DataFactory.literal('many')),
    ] as never);
    const { model, report } = exportModel();
    expect(report.leftOut.multiplicities).toBe(2);
    const rel = (id: string) => model.relationships.find((r) => r.id === id)!;
    expect([rel('id-assign').sourceMultiplicity, rel('id-assign').targetMultiplicity]).toEqual([undefined, '1..*']);
    expect([rel('id-realize').sourceMultiplicity, rel('id-realize').targetMultiplicity]).toEqual(['2..*', undefined]);
    expect(exportMessage(report, 'parcels.xml')).toBe(
      'Exported 45 elements, 19 relationships and 2 views to parcels.xml. Left out: 2 multiplicities the format cannot hold.',
    );
  });

  it('writes a concept of a class under one of ArchiMate 4’s as that type, its specialization counted (gap X1)', () => {
    const EX = 'https://example.org/la/custom/';
    const SUBCLASS_OF = NAMESPACES.rdfs + 'subClassOf';
    // In the model's graph. ArchiMate 4's Composition is under its Aggregation: a class under Composition is a Composition.
    store.addQuads([
      DataFactory.quad(nn(`${EX}Microservice`), nn(SUBCLASS_OF), nn(`${AM4}ApplicationComponent`)),
      DataFactory.quad(nn(`${EX}Containment`), nn(SUBCLASS_OF), nn(`${AM4}Composition`)),
    ] as never);
    const elements = new OxigraphElementManager(store);
    const tracking = elements.createElement(`${EX}Microservice`, MODEL, { iri: `${NS}element/tracking`, label: 'Tracking' }).value;
    const labels = elements.createElement(`${AM4}ApplicationComponent`, MODEL, { iri: `${NS}element/labels`, label: 'Labels' }).value;
    new OxigraphRelationshipManager(store).createQualifiedRelationship!({
      typeIri: `${EX}Containment`,
      sourceIri: tracking,
      targetIri: labels,
      modelIri: MODEL,
      iri: `${NS}relationship/holds`,
    });
    const { model, report } = exportModel();
    expect(model.elements.map((e) => [e.id, e.type])).toEqual([
      ['labels', 'ApplicationComponent'],
      ['tracking', 'ApplicationComponent'],
    ]);
    expect(model.relationships.map((r) => [r.id, r.type, r.source, r.target])).toEqual([['holds', 'Composition', 'tracking', 'labels']]);
    expect([report.leftOut.specializedElements, report.leftOut.specializedRelationships]).toEqual([1, 1]);
    expect(exportMessage(report, 'parcels.xml')).toBe(
      'Exported 2 elements, 1 relationship and 0 views to parcels.xml. Left out: the specializations of 1 element and 1 relationship, ' +
        'written as their ArchiMate types.',
    );
  });

  it('writes only what 3.1 has of it for a 3.x export of the same file: an influence’s strength (AX-21)', () => {
    importXml(DRAFT.replace(EXCHANGE4_XMLNS, EXCHANGE3_XMLNS));
    const xml = writeArchiMateExchange(readExchangeModel(store, MODEL, { views: views() }).model);
    for (const added of ['sourceMultiplicity', 'targetMultiplicity', 'notation=', 'labelAlignment', 'labelPosition']) {
      expect(xml, added).not.toContain(added);
    }
    expect(xml).toContain('modifier="-"');
  });
});

describe('a file of the ArchiMate 4 draft imported, exported and imported again (AX4-14)', () => {
  it('holds the same triples as after the first import', () => {
    importXml(DRAFT);
    const first = triples();
    const { xml } = exportModel();
    clearModel();
    const report = importXml(xml);
    expect(report.profileCount).toBe(0);
    expect(triples()).toEqual(first);
  });

  it('is exported again as the same file', () => {
    importXml(DRAFT);
    const { xml: once } = exportModel();
    clearModel();
    importXml(once);
    expect(exportModel().xml).toBe(once);
  });
});
