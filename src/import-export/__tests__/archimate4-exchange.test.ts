// @vitest-environment jsdom
/**
 * The ArchiMate 4 draft of the exchange format, a test feature (AX4-1): read by its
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
import { addCustomProperty, addCustomPropertyValues } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { ALL_KEPT, applyExchangeModel, exportedDifferentlyMessage, notKeptMessage, parseArchiMateExchange, type ImportReport } from '../archimate-importer.js';
import { exportMessage, readExchangeModel, writeArchiMateExchange } from '../archimate-exporter.js';
import { profilesNotImported } from '../exchange-profiles.js';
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
const RDF_TYPE = NAMESPACES.rdf + 'type';
/** Where a definition keeps the identifier its file gives it (AX-29). */
const IDENTIFIER = NAMESPACES.dcterms + 'identifier';
const SUBCLASS_OF = NAMESPACES.rdfs + 'subClassOf';
/** The ArchiMate 4 classes a concept is of: its own, and the one a class of the model's own — a specialization (AX4-12) — is under. */
const typesOf = (iri: string) =>
  values(iri, RDF_TYPE)
    .flatMap((cls) => (cls.startsWith(NS) ? values(cls, SUBCLASS_OF) : [cls]))
    .filter((cls) => cls.startsWith(AM4));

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
      expect(typesOf(`${NS}element/${el.id}`), el.id).toEqual([AM4 + el.type]);
    }
    // Every type the draft has, and the export's order of them.
    expect(new Set(parseArchiMateExchange(DRAFT).elements.map((e) => e.type))).toEqual(new Set(ARCHIMATE4_EXCHANGE.elementTypes));
  });

  it('maps each relationship to its ArchiMate 4 kind: accesses by their accessType, a directed association', () => {
    importXml(DRAFT);
    const type = (id: string) => typesOf(`${NS}relationship/${id}`);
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

  it('keeps a viewpoint name ArchiMate 4 has no viewpoint of — the draft’s own, and ArchiMate 2.1’s, which a tool may still write — as a viewpoint of the model’s own, and writes it back (AX-34, AX-38)', () => {
    const report = importXml(`<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="${EXCHANGE4_XMLNS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-parcels">
  <name xml:lang="en">Parcel delivery</name>
  <elements><element identifier="id-clerk" xsi:type="Role"><name xml:lang="en">Clerk</name></element></elements>
  <views><diagrams>
    <view identifier="id-v-intro" xsi:type="Diagram" viewpoint="Introductory"><name xml:lang="en">Overview</name></view>
    <view identifier="id-v-map" xsi:type="Diagram" viewpoint="landscape map viewpoint"><name xml:lang="en">Map</name></view>
    <view identifier="id-v-principles" xsi:type="Diagram" viewpoint="Principles"><name xml:lang="en">Principles</name></view>
    <view identifier="id-v-flows" xsi:type="Diagram" viewpoint="Parcel flows"><name xml:lang="en">Flows</name></view>
  </diagrams></views>
</model>`);
    const own = (local: string) => `${NS}viewpoint/${local}`;
    const conformsTo = (view: string) => values(`${NS}view/${view}`, NAMESPACES.arch + 'viewConformsToViewpoint');
    expect(['id-v-intro', 'id-v-map', 'id-v-principles', 'id-v-flows'].map(conformsTo)).toEqual([
      [own('IntroductoryViewpoint')],
      [own('LandscapeMapViewpoint')],
      [own('PrinciplesViewpoint')],
      [],
    ]);
    // Each has its name as the format lists it, and says nothing else.
    const said = (iri: string) => store.getQuads(nn(iri), null, null, DEFAULT_GRAPH).map((q) => `${q.predicate.value.split(/[#/]/).pop()} ${q.object.value}`).sort();
    expect(said(own('IntroductoryViewpoint'))).toEqual(['prefLabel Introductory', `type ${NAMESPACES.arch}Viewpoint`]);
    expect(said(own('LandscapeMapViewpoint'))).toEqual(['prefLabel Landscape Map', `type ${NAMESPACES.arch}Viewpoint`]);
    // Said: the name nothing lists, which its view loses, and the one spelt otherwise than the format lists it.
    expect(report.notKept.unread).toEqual({ 'view-viewpoint-name': 1 });
    expect(report.notKept.viewpointNames).toBe(1);
    // Written back as the names they are, on their views, with no definition.
    const { model, xml } = exportModel();
    expect(model.views.map((v) => [v.id, v.viewpoint]).sort(([a], [b]) => (a! < b! ? -1 : 1))).toEqual([
      ['id-v-flows', undefined],
      ['id-v-intro', 'Introductory'],
      ['id-v-map', 'Landscape Map'],
      ['id-v-principles', 'Principles'],
    ]);
    expect(model.viewpoints ?? []).toEqual([]);
    expect(xml).toContain('viewpoint="Introductory"');
    expect(xml).not.toContain('<viewpoints>');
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

  it('reads from a 3.x file what a 3.x file has too — an influence’s strength, a line’s ends, its profiles, what the draft adds to a view — and not its multiplicities (AX4-4, AX-21, AX-22, AX-24, AX-30)', () => {
    const as3 = DRAFT.replace(EXCHANGE4_XMLNS, EXCHANGE3_XMLNS);
    const parsed = parseArchiMateExchange(as3);
    expect(parsed.version).toBe('archimate3');
    // ArchiMate 3.2 has no place for how many there are at an end: not read, and counted as what nothing reads.
    expect(parsed.relationships.find((r) => r.id === 'id-assign')).not.toHaveProperty('sourceMultiplicity');
    expect(Object.keys(parsed.notRead!.unread).filter((name) => /Multiplicity|notation|label/.test(name))).toEqual([
      '<relationship sourceMultiplicity="…">',
      '<relationship targetMultiplicity="…">',
    ]);
    expect(parsed.relationships.find((r) => r.id === 'id-worse')?.modifier).toBe('-');
    const nodes = parsed.views[0]!.nodes;
    expect(nodes.find((n) => n.id === 'id-n-clerk')?.notation).toBe('icon');
    expect(nodes.find((n) => n.id === 'id-n-front')?.style).toMatchObject({ textAlignment: 'left', textPosition: 'top' });
    expect(parsed.views[0]!.connections.find((c) => c.id === 'id-c-realize')?.labelPosition).toEqual({ x: 310, y: 180, w: 80, h: 20 });
    expect(parsed.views[0]!.connections.find((c) => c.id === 'id-c-assign')).toMatchObject({
      sourceAttachment: { x: 160, y: 87 },
      targetAttachment: { x: 240, y: 87 },
    });
    expect(parsed.elements.find((e) => e.id === 'id-handle')?.profiles).toEqual(['pr-online']);
  });
});

/**
 * A sorting hall, made up, with what the import does not make of a file's profiles: a structure; a specialization that
 * names no type and is assigned to nothing; a specialization on an element of a type it is not for; a profile the
 * file does not define; and three properties their attribute does not take — no whole number, no literal of its
 * enumeration, no value. Beside them what it does make: a profile for any concept, on an element and on a
 * relationship, a specialization that names no type on a resource, an attribute of a structure, a currency and a
 * number, and a value of an attribute on the model itself. A type its ontology does not have is said.
 */
const HALL = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="${EXCHANGE4_XMLNS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-hall">
  <name xml:lang="en">Sorting hall</name>
  <properties>
    <property propertyDefinitionRef="pd-shifts"><value>3</value></property>
  </properties>
  <elements>
    <element identifier="id-sorter" xsi:type="Equipment">
      <name xml:lang="en">Sorter</name>
      <properties>
        <property propertyDefinitionRef="pd-window">
          <value>
            <field fieldRef="f-from">06:00</field>
            <field fieldRef="f-to">14:00</field>
          </value>
        </property>
        <property propertyDefinitionRef="pd-shifts"><value>many</value></property>
        <property propertyDefinitionRef="pd-grade"><value>urgent</value></property>
        <property propertyDefinitionRef="pd-fee"/>
        <property propertyDefinitionRef="pd-fee"><value>12.50</value></property>
        <property propertyDefinitionRef="pd-load"><value>80</value></property>
        <property propertyDefinitionRef="pd-spare"><value>belt</value></property>
      </properties>
      <profiles>
        <profile profileDefinitionRef="pr-shift"/>
        <profile profileDefinitionRef="pr-online"/>
        <profile profileDefinitionRef="pr-missing"/>
      </profiles>
    </element>
    <element identifier="id-crew" xsi:type="Resource">
      <name xml:lang="en">Night crew</name>
      <profiles>
        <profile profileDefinitionRef="pr-temporary"/>
      </profiles>
    </element>
    <element identifier="id-sort" xsi:type="Process"><name xml:lang="en">Sort parcels</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-runs" source="id-crew" target="id-sort" xsi:type="Assignment">
      <profiles>
        <profile profileDefinitionRef="pr-shift"/>
      </profiles>
    </relationship>
  </relationships>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-window" type="td-window" profileDefinitionRef="pr-shift"><name xml:lang="en">Window</name></propertyDefinition>
    <propertyDefinition identifier="pd-shifts" type="integer" profileDefinitionRef="pr-shift"><name xml:lang="en">Shifts</name></propertyDefinition>
    <propertyDefinition identifier="pd-grade" type="td-grade" profileDefinitionRef="pr-shift"><name xml:lang="en">Grade</name></propertyDefinition>
    <propertyDefinition identifier="pd-fee" type="currency" profileDefinitionRef="pr-shift"><name xml:lang="en">Fee</name></propertyDefinition>
    <propertyDefinition identifier="pd-load" type="number" profileDefinitionRef="pr-shift"><name xml:lang="en">Load</name></propertyDefinition>
    <propertyDefinition identifier="pd-spare" type="string" profileDefinitionRef="pr-unused"><name xml:lang="en">Spare</name></propertyDefinition>
  </propertyDefinitions>
  <typeDefinitions>
    <typeDefinition identifier="td-window" kind="structure">
      <name xml:lang="en">Window</name>
      <field identifier="f-from" type="time"><name xml:lang="en">From</name></field>
      <field identifier="f-to" type="time"><name xml:lang="en">To</name></field>
    </typeDefinition>
    <typeDefinition identifier="td-grade" kind="enumeration">
      <name xml:lang="en">Grade</name>
      <literal identifier="grade-a"><name xml:lang="en">A</name></literal>
      <literal identifier="grade-b"><name xml:lang="en">B</name></literal>
    </typeDefinition>
  </typeDefinitions>
  <profileDefinitions>
    <profileDefinition identifier="pr-shift"><name xml:lang="en">Shift</name></profileDefinition>
    <profileDefinition identifier="pr-online" specialization="true">
      <name xml:lang="en">Online</name>
      <assignableType>Process</assignableType>
      <assignableType>Gadget</assignableType>
    </profileDefinition>
    <profileDefinition identifier="pr-temporary" specialization="true"><name xml:lang="en">Temporary</name></profileDefinition>
    <profileDefinition identifier="pr-unused" specialization="true"><name xml:lang="en">Unused</name></profileDefinition>
  </profileDefinitions>
</model>`;

describe('the profiles of a file of the ArchiMate 4 draft imported (AX4-12)', () => {
  const { rdf: RDF, owl: OWL, skos: SKOS, sh: SH, xsd: XSD, arch: ARCH, schema: SCHEMA } = NAMESPACES;
  const VIS = NAMESPACES['arch-vis'];
  const AM4_NOTATION = 'https://meta.linked.archi/archimate4/notation#';
  const AM4_TAXONOMY = 'https://meta.linked.archi/archimate4/tax#';
  const PROFILE = `${MODEL}/profile/`;
  const ATTRIBUTE = `${MODEL}/attribute/`;
  const ENUMERATION = `${MODEL}/enumeration/`;
  const element = (id: string) => `${NS}element/${id}`;
  const relationship = (id: string) => `${NS}relationship/${id}`;
  /** Each text of `predicate` on `iri`, with its language. */
  const texts = (iri: string, predicate: string) =>
    store
      .getQuads(nn(iri), nn(predicate), null, DEFAULT_GRAPH)
      .map((q) => `${q.object.value}@${(q.object as unknown as { language: string }).language}`)
      .sort();
  /** Each value of `predicate` on `iri`, with its datatype's local name. */
  const typed = (iri: string, predicate: string) =>
    store
      .getQuads(nn(iri), nn(predicate), null, DEFAULT_GRAPH)
      .map((q) => `${q.object.value}^^${(q.object as unknown as { datatype: { value: string } }).datatype.value.slice(XSD.length)}`)
      .sort();
  /** The members of the list that starts at `first`, in its order. */
  const listed = (first: string): string[] => (first === RDF + 'nil' ? [] : [...values(first, RDF + 'first'), ...listed(values(first, RDF + 'rest')[0]!)]);
  /** A concept's custom properties: each as its definition's identifier, its name and its value. */
  const pairs = (iri: string) =>
    values(iri, SCHEMA + 'additionalProperty')
      .map((pair) => [values(pair, SCHEMA + 'propertyID')[0], values(pair, SCHEMA + 'name')[0], values(pair, SCHEMA + 'value')[0]].join('|'))
      .sort();

  it('makes a specialization a class under each type it is for, with its names, and each concept of it of that class', () => {
    const report = importXml(DRAFT);
    expect(report.profiles).toEqual({ profiles: 4, structures: 0, untyped: 0, misassigned: 0, undefined: 0, kept: 0 });
    for (const type of ['Process', 'Serving']) {
      const cls = `${PROFILE}pr-online/${type}`;
      expect([values(cls, RDF_TYPE), values(cls, SUBCLASS_OF)], type).toEqual([[OWL + 'Class'], [AM4 + type]]);
      // Its definition's identifier kept, by which the export writes its classes back as one profile.
      expect([texts(cls, SKOS + 'prefLabel'), values(cls, IDENTIFIER)], type).toEqual([['Online order@en'], ['pr-online']]);
    }
    // In place of its type's class: the class says its type.
    expect(values(element('id-handle'), RDF_TYPE)).toEqual([`${PROFILE}pr-online/Process`]);
    expect(values(relationship('id-serve'), RDF_TYPE)).toEqual([`${PROFILE}pr-online/Serving`]);
    // A process the file assigns no profile is a process.
    expect(values(element('id-return'), RDF_TYPE)).toEqual([`${AM4}Process`]);
  });

  it('gives a relationship of a specialization its type’s plain statement, and a class under the kind of access it is', () => {
    importXml(DRAFT);
    const relationships = new OxigraphRelationshipManager(store);
    const plain = (source: string, predicate: string, target: string) =>
      store.getQuads(nn(element(source)), nn(AM4 + predicate), nn(element(target)), DEFAULT_GRAPH).length;
    expect(values(`${PROFILE}pr-online/Serving`, ARCH + 'unqualifiedForm')).toEqual([`${AM4}serves`]);
    expect(plain('id-intake', 'serves', 'id-customer')).toBe(1);
    expect(relationships.getRelationship!(relationship('id-serve'))).toMatchObject({
      classIri: `${PROFILE}pr-online/Serving`,
      predicateIri: `${AM4}serves`,
      sourceIri: element('id-intake'),
      targetIri: element('id-customer'),
    });
    // A specialization of accesses: an access of it is of its class under Access, a read access of its class under
    // ReadAccess — one class each, as a relationship is read.
    expect(values(relationship('id-access'), RDF_TYPE)).toEqual([`${PROFILE}pr-logged/Access`]);
    expect(values(relationship('id-read'), RDF_TYPE).filter((cls) => cls.startsWith(`${PROFILE}pr-logged/`))).toEqual([`${PROFILE}pr-logged/ReadAccess`]);
    for (const kind of ['Access', 'ReadAccess']) {
      const cls = `${PROFILE}pr-logged/${kind}`;
      expect([values(cls, SUBCLASS_OF), values(cls, ARCH + 'unqualifiedForm'), values(cls, IDENTIFIER)], kind).toEqual([
        [AM4 + kind],
        [`${AM4}accesses`],
        ['pr-logged'],
      ]);
    }
    expect(plain('id-handle', 'accesses', 'id-order')).toBe(1);
    expect(relationships.getRelationship!(relationship('id-read'))).toMatchObject({ classIri: `${PROFILE}pr-logged/ReadAccess`, predicateIri: `${AM4}accesses` });
    // The read access that has no profile, as before.
    expect(values(relationship('id-write'), RDF_TYPE)).toEqual([`${AM4}WriteAccess`]);
  });

  it('lists a specialization where its type is listed, and draws it as its type with its own name above the concept’s', () => {
    importXml(DRAFT);
    const process = `${PROFILE}pr-online/Process`;
    // In each group of ArchiMate 4's classification that lists a process.
    const groups = store.getQuads(null, nn(SKOS + 'narrower'), nn(`${AM4}Process`)).map((q) => q.subject.value).sort();
    expect(groups).toEqual([`${AM4_TAXONOMY}CommonDomain`, `${AM4_TAXONOMY}InternalBehavior`]);
    expect(values(process, SKOS + 'broader')).toEqual(groups);
    expect(values(`${PROFILE}pr-online/Serving`, SKOS + 'broader')).toEqual([`${AM4_TAXONOMY}DependencyRelationship`]);
    // A descriptor of its own, based on its type's (DD-49), in the notation sets that one is in.
    const descriptor = `${process}/notation`;
    expect([values(descriptor, RDF_TYPE), values(descriptor, VIS + 'notationFor'), values(descriptor, VIS + 'basedOn'), values(descriptor, VIS + 'inNotationSet')]).toEqual([
      [VIS + 'VisualNotation'],
      [process],
      [`${AM4_NOTATION}ProcessNotation`],
      [`${AM4_NOTATION}ArchiMate40StandardNotation`],
    ]);
    const label = `${descriptor}/label-expression`;
    expect([values(descriptor, VIS + 'labelExpression'), values(label, RDF_TYPE), values(label, VIS + 'expression')]).toEqual([
      [label],
      [VIS + 'LabelExpression'],
      ['«{type}»\n{name}'],
    ]);
    expect(values(`${PROFILE}pr-logged/ReadAccess/notation`, VIS + 'basedOn')).toEqual([`${AM4_NOTATION}ReadAccessNotation`]);
  });

  it('makes any other profile a class a concept is of beside its type’s, the types it is for a shape', () => {
    importXml(DRAFT);
    const leased = `${PROFILE}pr-leased`;
    expect([values(leased, RDF_TYPE), values(leased, SUBCLASS_OF), values(leased, IDENTIFIER)]).toEqual([[OWL + 'Class'], [], ['pr-leased']]);
    expect([texts(leased, SKOS + 'prefLabel'), texts(leased, SKOS + 'definition')]).toEqual([['Gemietet@de', 'Leased@en'], ['Rented, not owned.@en']]);
    expect(values(element('id-conveyor'), RDF_TYPE)).toEqual([leased, `${AM4}Equipment`].sort());
    expect(values(element('id-depot'), RDF_TYPE)).toEqual([leased, `${AM4}Facility`].sort());
    // A concept of it is of one of its types: said by its shape, with a message.
    const shape = `${leased}/shape`;
    expect([values(shape, RDF_TYPE), values(shape, SH + 'targetClass')]).toEqual([[SH + 'NodeShape'], [leased]]);
    const members = listed(values(shape, SH + 'or')[0]!);
    expect(members).toEqual([`${shape}/or/1/shape`, `${shape}/or/2/shape`]);
    expect(members.map((member) => values(member, SH + 'class'))).toEqual([[`${AM4}Equipment`], [`${AM4}Facility`]]);
    expect(texts(shape, SH + 'message')).toEqual(['Leased is for Equipment or Facility.@en']);
    // No look of its own, and no place among the types: a concept is drawn and listed by its type.
    expect(store.getQuads(null, nn(VIS + 'notationFor'), nn(leased), DEFAULT_GRAPH)).toEqual([]);
    expect(values(leased, SKOS + 'broader')).toEqual([]);
  });

  it('makes a relationship of such a profile’s class beside its own, and it is read as of its own: a flow, a kind of access, a specialization', () => {
    importXml(DRAFT);
    const audited = `${PROFILE}pr-audited`;
    const relationships = new OxigraphRelationshipManager(store);
    // A class under none, for two relationship types: said by its shape.
    expect([values(audited, RDF_TYPE), values(audited, SUBCLASS_OF), values(audited, IDENTIFIER)]).toEqual([[OWL + 'Class'], [], ['pr-audited']]);
    const shape = `${audited}/shape`;
    expect(listed(values(shape, SH + 'or')[0]!).map((member) => values(member, SH + 'class'))).toEqual([[`${AM4}Access`], [`${AM4}Flow`]]);
    expect(texts(shape, SH + 'message')).toEqual(['Audited is for Access or Flow.@en']);
    // A flow of it is of both classes, and a flow: its class, its plain statement.
    expect(values(relationship('id-flow'), RDF_TYPE)).toEqual([audited, `${AM4}Flow`].sort());
    expect(relationships.getRelationship!(relationship('id-flow'))).toMatchObject({
      classIri: `${AM4}Flow`,
      predicateIri: `${AM4}flowsTo`,
      sourceIri: element('id-handle'),
      targetIri: element('id-billing'),
    });
    expect(store.getQuads(nn(element('id-handle')), nn(`${AM4}flowsTo`), nn(element('id-billing')), DEFAULT_GRAPH)).toHaveLength(1);
    // A kind of access stays that kind; one of a specialization too is of the specialization's class.
    expect(values(relationship('id-readwrite'), RDF_TYPE)).toEqual([audited, `${AM4}ReadWriteAccess`].sort());
    expect(relationships.getRelationship!(relationship('id-readwrite'))).toMatchObject({ classIri: `${AM4}ReadWriteAccess`, predicateIri: `${AM4}accesses` });
    expect(values(relationship('id-read'), RDF_TYPE)).toEqual([audited, `${PROFILE}pr-logged/ReadAccess`].sort());
    expect(relationships.getRelationship!(relationship('id-read'))).toMatchObject({ classIri: `${PROFILE}pr-logged/ReadAccess`, predicateIri: `${AM4}accesses` });
    // Its attribute's value is on the relationship, a date, and no custom property.
    expect(values(`${ATTRIBUTE}pd-audited-on`, ARCH + 'domainIncludes')).toEqual([audited]);
    expect(typed(relationship('id-flow'), `${ATTRIBUTE}pd-audited-on`)).toEqual(['2026-11-30^^date']);
    expect(pairs(relationship('id-flow'))).toEqual([]);
  });

  it('leaves nothing behind when a relationship of such a profile is reconnected, retyped or deleted, and it keeps the profile', () => {
    importXml(DRAFT);
    const audited = `${PROFILE}pr-audited`;
    const flow = relationship('id-flow');
    const relationships = new OxigraphRelationshipManager(store);
    const plain = (source: string, predicate: string, target: string) =>
      store.getQuads(nn(element(source)), nn(AM4 + predicate), nn(element(target)), DEFAULT_GRAPH).length;
    // To another end: its plain statement goes with it.
    relationships.reconnectRelationship!(flow, element('id-handle'), element('id-return'));
    expect([plain('id-handle', 'flowsTo', 'id-billing'), plain('id-handle', 'flowsTo', 'id-return')]).toEqual([0, 1]);
    // Of another type: that type's class in place of its own, the profile's beside it still.
    relationships.retypeRelationship!(flow, `${AM4}Triggering`);
    expect(values(flow, RDF_TYPE)).toEqual([audited, `${AM4}Triggering`].sort());
    expect([plain('id-handle', 'flowsTo', 'id-return'), plain('id-handle', 'triggers', 'id-return')]).toEqual([0, 1]);
    expect(typed(flow, `${ATTRIBUTE}pd-audited-on`)).toEqual(['2026-11-30^^date']);
    relationships.deleteRelationship(flow);
    expect(plain('id-handle', 'triggers', 'id-return')).toBe(0);
    expect(store.getQuads(nn(flow), null, null, DEFAULT_GRAPH)).toEqual([]);
  });

  it('makes an enumeration a concept scheme, its literals the scheme’s concepts', () => {
    importXml(DRAFT);
    const scheme = `${ENUMERATION}td-priority`;
    expect([values(scheme, RDF_TYPE), texts(scheme, SKOS + 'prefLabel'), values(scheme, IDENTIFIER)]).toEqual([
      [SKOS + 'ConceptScheme'],
      ['Priority@en'],
      ['td-priority'],
    ]);
    const literals = store.getQuads(null, nn(SKOS + 'inScheme'), nn(scheme), DEFAULT_GRAPH).map((q) => q.subject.value).sort();
    expect(literals).toEqual([`${scheme}/high`, `${scheme}/low`]);
    expect(literals.map((literal) => [values(literal, RDF_TYPE), texts(literal, SKOS + 'prefLabel'), values(literal, IDENTIFIER)])).toEqual([
      [[SKOS + 'Concept'], ['High@en'], ['high']],
      [[SKOS + 'Concept'], ['Low@en'], ['low']],
    ]);
  });

  it('makes a profile’s property definition a property of the profile’s classes, with a shape for each that says what it takes', () => {
    importXml(DRAFT);
    // Of an enumeration: its values are the scheme's concepts.
    const priority = `${ATTRIBUTE}pd-priority`;
    const classes = [`${PROFILE}pr-online/Process`, `${PROFILE}pr-online/Serving`];
    expect([values(priority, RDF_TYPE), values(priority, ARCH + 'domainIncludes'), values(priority, IDENTIFIER)]).toEqual([
      [OWL + 'ObjectProperty'],
      classes,
      ['pd-priority'],
    ]);
    for (const cls of classes) {
      const shape = `${cls}/shape/pd-priority`;
      expect([values(`${cls}/shape`, SH + 'targetClass'), values(`${cls}/shape`, SH + 'property'), values(shape, SH + 'path')], cls).toEqual([[cls], [shape], [priority]]);
      expect(listed(values(shape, SH + 'in')[0]!), cls).toEqual([`${ENUMERATION}td-priority/high`, `${ENUMERATION}td-priority/low`]);
      expect(values(shape, SH + 'in'), cls).toEqual([`${shape}/in/1`]);
      expect(texts(shape, SH + 'message'), cls).toEqual(['Priority is one of: High, Low.@en']);
    }
    // Of a basic type: its datatype.
    const leased = `${PROFILE}pr-leased`;
    const leaseEnd = `${ATTRIBUTE}pd-lease-end`;
    expect([values(leaseEnd, RDF_TYPE), values(leaseEnd, NAMESPACES.rdfs + 'range'), values(leaseEnd, ARCH + 'domainIncludes')]).toEqual([
      [OWL + 'DatatypeProperty'],
      [XSD + 'date'],
      [leased],
    ]);
    expect([texts(leaseEnd, SKOS + 'prefLabel'), texts(leaseEnd, SKOS + 'definition')]).toEqual([['Lease end@en', 'Mietende@de'], ['The last day of the lease.@en']]);
    expect(values(`${leased}/shape`, SH + 'property')).toEqual([`${leased}/shape/pd-lease-end`, `${leased}/shape/pd-rent`]);
    expect(['pd-lease-end', 'pd-rent'].map((id) => [values(`${leased}/shape/${id}`, SH + 'datatype'), texts(`${leased}/shape/${id}`, SH + 'message')])).toEqual([
      [[XSD + 'date'], ['Lease end is a date, such as 2026-12-10.@en']],
      [[XSD + 'decimal'], ['Monthly rent is a number.@en']],
    ]);
    // A property definition of no profile is a property no class has, kept with its identifier, name and type
    // (AX-23): no `owl:` property, which would be offered for every concept. Its properties stay custom properties.
    const cost = `${ATTRIBUTE}pd-cost`;
    expect([values(cost, RDF_TYPE), values(cost, IDENTIFIER), texts(cost, SKOS + 'prefLabel'), values(cost, NAMESPACES.rdfs + 'range')]).toEqual([
      [RDF + 'Property'],
      ['pd-cost'],
      ['Cost@en'],
      [XSD + 'integer'],
    ]);
    expect([values(cost, ARCH + 'domainIncludes'), values(`${ATTRIBUTE}pd-owner`, NAMESPACES.rdfs + 'range')]).toEqual([[], [XSD + 'string']]);
  });

  it('writes a property of a profile’s attribute as a value of it, and any other as a custom property', () => {
    importXml(DRAFT);
    // A literal of its enumeration as that concept; a date and a number of their datatypes.
    expect(values(element('id-handle'), `${ATTRIBUTE}pd-priority`)).toEqual([`${ENUMERATION}td-priority/high`]);
    expect(typed(element('id-conveyor'), `${ATTRIBUTE}pd-lease-end`)).toEqual(['2027-06-30^^date']);
    expect(typed(element('id-conveyor'), `${ATTRIBUTE}pd-rent`)).toEqual(['450.5^^decimal']);
    // No pair for them.
    expect(pairs(element('id-conveyor'))).toEqual([]);
    expect(pairs(element('id-handle'))).toEqual(['pd-cost|Cost|12']);
    expect(pairs(MODEL)).toEqual(['pd-owner|Owner|Logistics']);
  });

  it('names what it writes as parts of the model, none a blank node (DD-41)', () => {
    importXml(DRAFT);
    const written = store.getQuads(null, null, null, DEFAULT_GRAPH);
    expect(written.filter((q) => q.subject.termType === 'BlankNode' || q.object.termType === 'BlankNode')).toEqual([]);
    // Each a part of the model by its IRI alone: under the model's, a profile, an attribute or an enumeration, by
    // its definition's identifier — beside the model's own custom property.
    const own = [...new Set(written.map((q) => q.subject.value).filter((iri) => iri.startsWith(`${MODEL}/`)))];
    const kinds = new Set(own.map((iri) => iri.slice(MODEL.length + 1).split('/')[0]));
    expect([...kinds].sort()).toEqual(['attribute', 'enumeration', 'profile', 'property']);
    expect(own.every((iri) => /^[A-Za-z0-9._~%-]+(\/[A-Za-z0-9._~%-]+)+$/.test(iri.slice(MODEL.length + 1)))).toBe(true);
  });

  it('makes them of a 3.x file as of the draft’s: its profiles, their attributes and the values those start with (AX-24)', () => {
    const report = importXml(fixture('archimate-content.xml'));
    const AM3 = ARCHIMATE3_EXCHANGE.ontology;
    // The specialization of nothing is not made, the type with fields not imported; an amount with its unit is no number.
    expect(report.profiles).toEqual({ profiles: 4, structures: 1, untyped: 1, misassigned: 0, undefined: 0, kept: 1 });
    // A specialization, said as `1`: a class under each type it is for, a concept of it of that class.
    expect(values(`${PROFILE}pr-online/BusinessProcess`, SUBCLASS_OF)).toEqual([`${AM3}BusinessProcess`]);
    expect(values(element('e-book'), RDF_TYPE)).toEqual([`${PROFILE}pr-online/BusinessProcess`, `${PROFILE}pr-reviewed`]);
    expect(values(relationship('r-serve'), RDF_TYPE)).toEqual([`${PROFILE}pr-online/Serving`]);
    // Any other profile, one said to be none (`false`) too: a class beside the type's.
    expect(values(element('e-bike'), RDF_TYPE)).toEqual([`${PROFILE}pr-fleet`, `${AM3}Equipment`].sort());
    expect(values(relationship('r-access'), RDF_TYPE)).toEqual([`${PROFILE}pr-reviewed`, `${AM3}WriteAccess`].sort());
    // A value of an attribute, and the value an attribute starts with, on its shape: of its datatype.
    expect(typed(element('e-bike'), `${ATTRIBUTE}pd-gears`)).toEqual(['7^^decimal']);
    expect(typed(`${PROFILE}pr-fleet/shape/pd-gears`, SH + 'defaultValue')).toEqual(['3^^decimal']);
    expect(typed(`${PROFILE}pr-online/BusinessProcess/shape/pd-channel`, SH + 'defaultValue')).toEqual(['web^^string']);
    expect(typed(`${PROFILE}pr-online/Serving/shape/pd-channel`, SH + 'defaultValue')).toEqual(['web^^string']);
  });

  it('says a type its datatype does not give back beside the datatype: an amount of money, and in the draft a number (AX-23)', () => {
    const beside = (id: string) => values(`${ATTRIBUTE}${id}`, SCHEMA + 'rangeIncludes');
    const range = (id: string) => values(`${ATTRIBUTE}${id}`, NAMESPACES.rdfs + 'range');
    // The draft writes a decimal back as `real`.
    importXml(fixture('archimate4-content.xml'));
    expect(['pd-rate', 'pd-price', 'pd-score', 'pd-wheel', 'pd-uptime', 'pd-seats'].map((id) => [id, range(id), beside(id)])).toEqual([
      ['pd-rate', [XSD + 'decimal'], [SCHEMA + 'MonetaryAmount']],
      ['pd-price', [XSD + 'decimal'], [SCHEMA + 'MonetaryAmount']],
      ['pd-score', [XSD + 'decimal'], [SCHEMA + 'Number']],
      ['pd-wheel', [XSD + 'decimal'], [SCHEMA + 'Number']],
      ['pd-uptime', [XSD + 'decimal'], []],
      ['pd-seats', [XSD + 'integer'], []],
    ]);
    // An enumeration's literal a default as it is a value: the scheme's concept.
    expect(values(`${PROFILE}pr-fleet/shape/pd-kind`, SH + 'defaultValue')).toEqual([`${ENUMERATION}td-kind/city`]);
    // A default that is text in the language its file gives it, on each class's shape; one of a definition of no
    // profile on its own shape, text whatever its type — its values are custom properties — and in its language too.
    const defaults = (shape: string) => texts(shape, SH + 'defaultValue');
    expect([defaults(`${PROFILE}pr-online/Process/shape/pd-channel`), defaults(`${PROFILE}pr-online/Serving/shape/pd-channel`)]).toEqual([['web@en'], ['web@en']]);
    expect([defaults(`${ATTRIBUTE}pd-segment/shape`), defaults(`${ATTRIBUTE}pd-seats/shape`)]).toEqual([['Local@en', 'Lokaal@nl'], ['2@en']]);
    clearModel();
    // A 3.x file writes a decimal back as `number`: nothing beside it.
    importXml(fixture('archimate-content.xml'));
    expect(['pd-rate', 'pd-price', 'pd-unused', 'pd-gears'].map((id) => [id, beside(id)])).toEqual([
      ['pd-rate', [SCHEMA + 'MonetaryAmount']],
      ['pd-price', [SCHEMA + 'MonetaryAmount']],
      ['pd-unused', []],
      ['pd-gears', []],
    ]);
  });

  describe('what it does not make of them', () => {
    it('counts each: a structure, a specialization of nothing, an assignment it cannot make, a property its attribute does not take', () => {
      const report = importXml(HALL);
      expect(report.profiles).toEqual({ profiles: 3, structures: 1, untyped: 1, misassigned: 1, undefined: 1, kept: 3 });
      expect(report.unrecognizedTypes).toEqual(['Gadget']);
      expect(profilesNotImported(report.profiles)).toBe(
        'Not imported: 1 structure (a value of it is kept as text), 1 specialization that names no type and is assigned to no concept, ' +
          '1 assignment of a specialization to a concept of a type it is not for and 1 assignment of a profile the file does not define. ' +
          'Kept as custom properties: 3 properties whose value is not what their profile takes.',
      );
    });

    it('says nothing where everything was imported, and one of each in the singular', () => {
      expect(profilesNotImported(importXml(DRAFT).profiles)).toBeUndefined();
      const none = { profiles: 0, structures: 0, untyped: 0, misassigned: 0, undefined: 0, kept: 0 };
      expect(profilesNotImported({ ...none, kept: 1 })).toBe('Kept as a custom property: 1 property whose value is not what its profile takes.');
      expect(profilesNotImported({ ...none, structures: 1, misassigned: 2 })).toBe(
        'Not imported: 1 structure (a value of it is kept as text) and 2 assignments of a specialization to a concept of a type it is not for.',
      );
      expect(profilesNotImported({ ...none, structures: 2, untyped: 2 })).toBe(
        'Not imported: 2 structures (their values are kept as text) and 2 specializations that name no type and are assigned to no concept.',
      );
    });

    it('leaves a concept of its own type where its profile is not made: on another type, undefined', () => {
      importXml(HALL);
      const shift = `${PROFILE}pr-shift`;
      // The sorter: of the profile for any concept, not of the specialization of processes, nor of the one undefined.
      expect(values(element('id-sorter'), RDF_TYPE)).toEqual([shift, `${AM4}Equipment`].sort());
      // For any concept: a relationship of it too, beside its type's class.
      expect(values(relationship('id-runs'), RDF_TYPE)).toEqual([shift, `${AM4}Assignment`].sort());
      // For any concept: no shape says which.
      expect(values(`${shift}/shape`, SH + 'class').concat(values(`${shift}/shape`, SH + 'or'))).toEqual([]);
      // The specialization is made for the type the ontology has, the other said; the one of nothing is not made.
      expect(values(`${PROFILE}pr-online/Process`, SUBCLASS_OF)).toEqual([`${AM4}Process`]);
      expect(triples().filter((t) => t.includes('pr-unused') || t.includes('Gadget') || t.includes('pr-missing'))).toEqual([]);
      // Its attribute, a property definition as any other: a custom property.
      expect(pairs(element('id-sorter'))).toContain('pd-spare|Spare|belt');
    });

    it('makes a specialization that names no type a class under the type of each concept it is assigned to, and counts it (AX-25)', () => {
      const report = importXml(HALL);
      const temporary = `${PROFILE}pr-temporary/Resource`;
      expect(values(temporary, SUBCLASS_OF)).toEqual([`${AM4}Resource`]);
      expect(values(element('id-crew'), RDF_TYPE)).toEqual([temporary]);
      // An export names the type it was assigned to, which the file did not: said after the import. One of nothing is
      // not made and is said with what is not imported; one that names its types is written back as it was.
      expect(report.notKept.specializationTypes).toBe(1);
      expect(exportedDifferentlyMessage({ ...ALL_KEPT, specializationTypes: 1 })).toBe(
        'Kept, but exported differently: 1 specialization that names no type (an export names the types of what it is assigned to).',
      );
      expect(exportedDifferentlyMessage({ ...ALL_KEPT, specializationTypes: 2 })).toBe(
        'Kept, but exported differently: 2 specializations that name no type (an export names the types of what each is assigned to).',
      );
      // Kept: no part of what is not.
      expect(notKeptMessage({ ...ALL_KEPT, specializationTypes: 2 })).toBeUndefined();
      clearModel();
      expect(importXml(DRAFT).notKept.specializationTypes).toBe(0);
    });

    it('keeps a property its attribute does not take as a custom property, named by its definition', () => {
      importXml(HALL);
      const sorter = element('id-sorter');
      // No whole number, no literal of the enumeration, no value.
      expect(pairs(sorter)).toEqual(['pd-fee|Fee|', 'pd-grade|Grade|urgent', 'pd-shifts|Shifts|many', 'pd-spare|Spare|belt']);
      expect(values(sorter, `${ATTRIBUTE}pd-shifts`).concat(values(sorter, `${ATTRIBUTE}pd-grade`))).toEqual([]);
      // What they take is a value: a currency and a number as amounts, a structure's value as text.
      expect([typed(sorter, `${ATTRIBUTE}pd-fee`), typed(sorter, `${ATTRIBUTE}pd-load`), typed(sorter, `${ATTRIBUTE}pd-window`)]).toEqual([
        ['12.5^^decimal'],
        ['80^^decimal'],
        ['06:00, 14:00^^string'],
      ]);
      expect(values(`${ATTRIBUTE}pd-window`, NAMESPACES.rdfs + 'range')).toEqual([XSD + 'string']);
      expect(store.getQuads(nn(`${ENUMERATION}td-window`), null, null, DEFAULT_GRAPH)).toEqual([]);
      // On the model as on a concept.
      expect(typed(MODEL, `${ATTRIBUTE}pd-shifts`)).toEqual(['3^^integer']);
    });

    it('counts an assignment of a profile where the file defines none', () => {
      const bare = HALL.replace(/<propertyDefinitions>[\s\S]*<\/profileDefinitions>/, '').replace(/<properties>[\s\S]*?<\/properties>/g, '');
      const report = importXml(bare);
      expect(report.profiles).toEqual({ profiles: 0, structures: 0, untyped: 0, misassigned: 0, undefined: 5, kept: 0 });
      expect(profilesNotImported(report.profiles)).toBe('Not imported: 5 assignments of a profile the file does not define.');
      expect(values(element('id-sorter'), RDF_TYPE)).toEqual([`${AM4}Equipment`]);
    });
  });
});

/**
 * A depot's sorter, made up: a structure and a value of it, a profile that is no specialization and may be assigned to
 * any concept, a specialization said as `1`, a profile and an assignable type named twice.
 */
const DEFINITIONS = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="${EXCHANGE4_XMLNS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-depot">
  <name xml:lang="en">Depot</name>
  <elements>
    <element identifier="id-sorter" xsi:type="Equipment">
      <name xml:lang="en">Sorter</name>
      <properties>
        <property propertyDefinitionRef="pd-window">
          <value>
            <field fieldRef="f-from">06:00</field>
            <field fieldRef="f-to"> 14:00 </field>
          </value>
        </property>
        <property propertyDefinitionRef="pd-note"><value xml:lang="en">Leased</value></property>
      </properties>
      <profiles>
        <profile profileDefinitionRef="pr-shift"/>
        <profile profileDefinitionRef="pr-leased"/>
        <profile profileDefinitionRef="pr-shift"/>
      </profiles>
    </element>
  </elements>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-window" type="td-window" profileDefinitionRef="pr-shift">
      <name xml:lang="en">Window</name>
      <name xml:lang="de">Zeitfenster</name>
      <documentation xml:lang="en">When it runs.</documentation>
    </propertyDefinition>
    <propertyDefinition identifier="pd-note" type="string"><name xml:lang="en">Note</name></propertyDefinition>
  </propertyDefinitions>
  <typeDefinitions>
    <typeDefinition identifier="td-window">
      <name xml:lang="en">Window</name>
      <field identifier="f-from" type="time"><name xml:lang="en">From</name></field>
      <field identifier="f-to" type="time"><name xml:lang="en">To</name><name xml:lang="de">Bis</name></field>
    </typeDefinition>
  </typeDefinitions>
  <profileDefinitions>
    <profileDefinition identifier="pr-shift">
      <name xml:lang="en">Shift</name>
      <name xml:lang="de">Schicht</name>
      <documentation xml:lang="en">Runs in shifts.</documentation>
    </profileDefinition>
    <profileDefinition identifier="pr-leased" specialization="1">
      <name xml:lang="en">Leased equipment</name>
      <assignableType>Equipment</assignableType>
      <assignableType>Equipment</assignableType>
    </profileDefinition>
  </profileDefinitions>
</model>`;

describe('the draft’s profile, type and property definitions, between a file and the exchange model', () => {
  const en = (value: string) => ({ value, lang: 'en' });
  const de = (value: string) => ({ value, lang: 'de' });
  /** The local names of an element's child elements, in the file's order. */
  const childrenOf = (el: Element) => [...el.children].map((c) => c.localName);
  const rootOf = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement;

  it('reads every property definition whole, its profile with it, and each type and profile definition', () => {
    const parsed = parseArchiMateExchange(DRAFT);
    expect(parsed.propertyDefinitions).toEqual([
      { id: 'pd-owner', name: 'Owner', names: [en('Owner')], type: 'string' },
      { id: 'pd-priority', name: 'Priority', names: [en('Priority')], type: 'td-priority', profile: 'pr-online' },
      { id: 'pd-cost', name: 'Cost', names: [en('Cost')], type: 'integer' },
      {
        id: 'pd-lease-end',
        name: 'Mietende',
        names: [en('Lease end'), de('Mietende')],
        documentations: [en('The last day of the lease.')],
        type: 'date',
        profile: 'pr-leased',
      },
      { id: 'pd-rent', name: 'Monthly rent', names: [en('Monthly rent')], type: 'real', profile: 'pr-leased' },
      { id: 'pd-audited-on', name: 'Audited on', names: [en('Audited on')], type: 'date', profile: 'pr-audited' },
    ]);
    expect(parsed.typeDefinitions).toEqual([
      {
        id: 'td-priority',
        names: [en('Priority')],
        kind: 'enumeration',
        literals: [
          { id: 'high', names: [en('High')] },
          { id: 'low', names: [en('Low')] },
        ],
      },
    ]);
    expect(parsed.profileDefinitions).toEqual([
      { id: 'pr-online', names: [en('Online order')], assignableTypes: ['Process', 'Serving'], specialization: true },
      { id: 'pr-logged', names: [en('Logged')], assignableTypes: ['Access'], specialization: true },
      {
        id: 'pr-leased',
        names: [en('Leased'), de('Gemietet')],
        documentations: [en('Rented, not owned.')],
        assignableTypes: ['Equipment', 'Facility'],
      },
      { id: 'pr-audited', names: [en('Audited')], assignableTypes: ['Access', 'Flow'] },
    ]);
  });

  it('reads the profiles each concept is assigned, an element’s and a relationship’s', () => {
    const parsed = parseArchiMateExchange(DRAFT);
    expect(parsed.elements.filter((e) => e.profiles).map((e) => [e.id, e.profiles])).toEqual([
      ['id-handle', ['pr-online']],
      ['id-conveyor', ['pr-leased']],
      ['id-depot', ['pr-leased']],
    ]);
    expect(parsed.relationships.filter((r) => r.profiles).map((r) => [r.id, r.profiles])).toEqual([
      ['id-serve', ['pr-online']],
      ['id-read', ['pr-logged', 'pr-audited']],
      ['id-readwrite', ['pr-audited']],
      ['id-access', ['pr-logged']],
      ['id-flow', ['pr-audited']],
    ]);
  });

  it('reads a structure by its fields, a value of it field by field, and a profile or an assignable type named twice once', () => {
    const parsed = parseArchiMateExchange(DEFINITIONS);
    // No `kind`: a structure by its fields.
    expect(parsed.typeDefinitions).toEqual([
      {
        id: 'td-window',
        names: [en('Window')],
        kind: 'structure',
        fields: [
          { id: 'f-from', names: [en('From')], type: 'time' },
          { id: 'f-to', names: [en('To'), de('Bis')], type: 'time' },
        ],
      },
    ]);
    expect(parsed.propertyDefinitions?.[0]).toEqual({
      id: 'pd-window',
      name: 'Zeitfenster',
      names: [en('Window'), de('Zeitfenster')],
      documentations: [en('When it runs.')],
      type: 'td-window',
      profile: 'pr-shift',
    });
    // Assignable to any concept: no type named. A specialization said as `1`.
    expect(parsed.profileDefinitions).toEqual([
      { id: 'pr-shift', names: [en('Shift'), de('Schicht')], documentations: [en('Runs in shifts.')], assignableTypes: [] },
      { id: 'pr-leased', names: [en('Leased equipment')], assignableTypes: ['Equipment'], specialization: true },
    ]);
    const sorter = parsed.elements[0]!;
    expect(sorter.profiles).toEqual(['pr-shift', 'pr-leased']);
    // A structure's value as text: its fields' texts, not what the file's layout puts between them.
    expect(sorter.properties.map((p) => [p.propertyId, p.value, p.fields])).toEqual([
      [
        'pd-window',
        '06:00, 14:00',
        [
          { field: 'f-from', value: '06:00' },
          { field: 'f-to', value: '14:00' },
        ],
      ],
      ['pd-note', 'Leased', undefined],
    ]);
  });

  it('writes them back as it read them', () => {
    for (const file of [DRAFT, DEFINITIONS]) {
      const parsed = parseArchiMateExchange(file);
      const again = parseArchiMateExchange(writeArchiMateExchange(parsed));
      expect(again.propertyDefinitions).toEqual(parsed.propertyDefinitions);
      expect(again.typeDefinitions).toEqual(parsed.typeDefinitions);
      expect(again.profileDefinitions).toEqual(parsed.profileDefinitions);
      expect(again.elements.map((e) => [e.id, e.profiles, e.properties])).toEqual(parsed.elements.map((e) => [e.id, e.profiles, e.properties]));
      expect(again.relationships.map((r) => [r.id, r.profiles])).toEqual(parsed.relationships.map((r) => [r.id, r.profiles]));
    }
  });

  it('writes each where the draft has it: the definitions before the views, a concept’s profiles after its properties', () => {
    const root = rootOf(writeArchiMateExchange(parseArchiMateExchange(DRAFT)));
    expect(childrenOf(root).slice(-4)).toEqual(['propertyDefinitions', 'typeDefinitions', 'profileDefinitions', 'views']);
    const handle = [...root.querySelectorAll('element')].find((e) => e.getAttribute('identifier') === 'id-handle')!;
    expect(childrenOf(handle)).toEqual(['name', 'documentation', 'properties', 'profiles']);
    const sorter = rootOf(writeArchiMateExchange(parseArchiMateExchange(DEFINITIONS))).querySelector('element')!;
    expect(childrenOf(sorter.querySelector('value')!)).toEqual(['field', 'field']);
    expect([...sorter.querySelectorAll('profile')].map((p) => p.getAttribute('profileDefinitionRef'))).toEqual(['pr-shift', 'pr-leased']);
  });

  it('reads them from a 3.x file as from the draft’s, and writes them to one as a 3.x file has them (AX-24)', () => {
    const draft = parseArchiMateExchange(DEFINITIONS);
    const parsed = parseArchiMateExchange(DEFINITIONS.replace(EXCHANGE4_XMLNS, EXCHANGE3_XMLNS));
    expect(parsed.version).toBe('archimate3');
    for (const part of ['propertyDefinitions', 'typeDefinitions', 'profileDefinitions'] as const) expect(parsed[part], part).toEqual(draft[part]);
    expect([parsed.elements[0]!.profiles, parsed.elements[0]!.properties]).toEqual([draft.elements[0]!.profiles, draft.elements[0]!.properties]);
    // Written as a 3.x file: the profile definitions before the type definitions, a type definition saying no kind
    // and naming each field (`fieldRef`).
    const xml = writeArchiMateExchange(parsed);
    const root = rootOf(xml);
    expect(childrenOf(root).slice(-3)).toEqual(['propertyDefinitions', 'profileDefinitions', 'typeDefinitions']);
    const type = root.querySelector('typeDefinition')!;
    expect([type.hasAttribute('kind'), [...type.querySelectorAll('field')].map((f) => [f.getAttribute('fieldRef'), f.getAttribute('identifier')])]).toEqual([
      false,
      [
        ['f-from', null],
        ['f-to', null],
      ],
    ]);
    // And read back the same.
    const again = parseArchiMateExchange(xml);
    for (const part of ['propertyDefinitions', 'typeDefinitions', 'profileDefinitions'] as const) expect(again[part], part).toEqual(parsed[part]);
    // The draft writes the type definitions first, each saying its kind and identifying each field.
    const draftType = rootOf(writeArchiMateExchange(draft)).querySelector('typeDefinition')!;
    expect([draftType.getAttribute('kind'), [...draftType.querySelectorAll('field')].map((f) => f.getAttribute('identifier'))]).toEqual(['structure', ['f-from', 'f-to']]);
  });

  it('reads and writes the values a property definition starts with, after its names and its documentation (AX-24)', () => {
    const file = DEFINITIONS.replace(
      '<propertyDefinition identifier="pd-note" type="string"><name xml:lang="en">Note</name></propertyDefinition>',
      '<propertyDefinition identifier="pd-note" type="string"><name xml:lang="en">Note</name><documentation xml:lang="en">Any remark.</documentation>' +
        '<defaultValue xml:lang="en">None</defaultValue><defaultValue xml:lang="de">Keine</defaultValue></propertyDefinition>',
    );
    const parsed = parseArchiMateExchange(file);
    expect(parsed.propertyDefinitions?.[1]?.defaults).toEqual([en('None'), de('Keine')]);
    const xml = writeArchiMateExchange(parsed);
    expect(childrenOf(rootOf(xml).querySelectorAll('propertyDefinition')[1]!)).toEqual(['name', 'documentation', 'defaultValue', 'defaultValue']);
    expect(parseArchiMateExchange(xml).propertyDefinitions).toEqual(parsed.propertyDefinitions);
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

  it('writes no alignment for an element drawn as its icon with its name under it, which stays under it read again (Req 2.14, Req 13.21)', () => {
    importXml(DRAFT);
    const set = (id: string, changes: Parameters<OxigraphViewManager['setAppearance']>[2]) => views().setAppearance(VIEW, node(id).nodeIri, changes);
    // The clerk's name under its icon — no text position — on its left; a box's name only aligned, on its right.
    set('id-n-clerk', { textPosition: null, textAlignment: 'left' });
    set('id-n-handle', { textAlignment: 'right' });
    const aligned = (xml: string, id: string) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const n = [...doc.getElementsByTagNameNS(EXCHANGE4_XMLNS, 'node')].find((e) => e.getAttribute('identifier') === id)!;
      const a = n.getElementsByTagNameNS(EXCHANGE4_XMLNS, 'labelAlignment')[0];
      return a ? [a.getAttribute('horizontal'), a.getAttribute('vertical')] : undefined;
    };
    const { xml } = exportModel();
    // `<labelAlignment>` wants both halves: written for the icon, either would put its name over it.
    expect([aligned(xml, 'id-n-clerk'), aligned(xml, 'id-n-handle')]).toEqual([undefined, ['right', 'middle']]);
    clearModel();
    importXml(xml);
    const clerk = node('id-n-clerk').appearance;
    expect([clerk?.renderingMode, clerk?.textPosition, clerk?.textAlignment]).toEqual(['IconCentric', undefined, undefined]);
    // Over the icon, at its top: its alignment written with its position, as before.
    set('id-n-clerk', { textPosition: 'top', textAlignment: 'right' });
    expect(aligned(exportModel().xml, 'id-n-clerk')).toEqual(['right', 'top']);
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

  it('writes an amount without its currency, which the draft has no place for, and counts it (AX-35)', () => {
    importXml(DRAFT);
    // An amount in a currency, as the import of a 3.x file keeps one; and one in two currencies.
    addCustomProperty(store, MODEL, 'Budget', '1200', undefined, undefined, 'EUR');
    const rates = addCustomProperty(store, MODEL, 'Day rate', '12.50', undefined, undefined, 'EUR');
    addCustomPropertyValues(store, rates, [{ value: '14', currency: 'USD' }]);
    const { model, report, xml } = exportModel();
    const own = (name: string) => model.properties!.find((p) => p.name === name)!;
    expect([own('Budget').value, own('Budget').currency, own('Budget').values]).toEqual(['1200', undefined, undefined]);
    expect(own('Day rate').values).toEqual([{ value: '12.50' }, { value: '14' }]);
    expect(report.leftOut.currencies).toBe(3);
    expect(xml).not.toContain('<field');
    expect(exportMessage(report, 'parcels.xml')).toBe(
      'Exported 45 elements, 19 relationships and 2 views to parcels.xml. Left out: the currency of 3 amounts, which the format has no place for.',
    );
    expect(exportMessage({ ...report, leftOut: { ...report.leftOut, currencies: 1 } }, 'parcels.xml')).toContain('the currency of 1 amount, which');
  });

  it('writes a concept of a class under one of ArchiMate 4’s as that type, the class a specialization it is assigned (gap X1, AX4-12)', () => {
    const EX = 'https://example.org/la/custom/';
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
    expect(model.elements.map((e) => [e.id, e.type, e.profiles])).toEqual([
      ['labels', 'ApplicationComponent', undefined],
      ['tracking', 'ApplicationComponent', ['Microservice']],
    ]);
    expect(model.relationships.map((r) => [r.id, r.type, r.source, r.target, r.profiles])).toEqual([['holds', 'Composition', 'tracking', 'labels', ['Containment']]]);
    // A class that keeps no identifier and has no name: both the last part of its IRI.
    expect(model.profileDefinitions).toEqual([
      { id: 'Containment', names: [{ value: 'Containment' }], assignableTypes: ['Composition'], specialization: true },
      { id: 'Microservice', names: [{ value: 'Microservice' }], assignableTypes: ['ApplicationComponent'], specialization: true },
    ]);
    // Nothing of them left out.
    expect(exportMessage(report, 'parcels.xml')).toBe('Exported 2 elements, 1 relationship and 0 views to parcels.xml.');
  });

  it('writes the model’s profiles as the draft’s definitions, in the order of their identifiers (AX4-12)', () => {
    importXml(DRAFT);
    const { model, report } = exportModel();
    const en = (value: string) => ({ value, lang: 'en' });
    const de = (value: string) => ({ value, lang: 'de' });
    // A specialization once, for the types of its classes — the kind of access a class is under is an access.
    expect(model.profileDefinitions).toEqual([
      { id: 'pr-audited', names: [en('Audited')], assignableTypes: ['Access', 'Flow'] },
      { id: 'pr-leased', names: [en('Leased'), de('Gemietet')], documentations: [en('Rented, not owned.')], assignableTypes: ['Equipment', 'Facility'] },
      { id: 'pr-logged', names: [en('Logged')], assignableTypes: ['Access'], specialization: true },
      { id: 'pr-online', names: [en('Online order')], assignableTypes: ['Process', 'Serving'], specialization: true },
    ]);
    expect(model.typeDefinitions).toEqual([
      {
        id: 'td-priority',
        names: [en('Priority')],
        kind: 'enumeration',
        literals: [
          { id: 'high', names: [en('High')] },
          { id: 'low', names: [en('Low')] },
        ],
      },
    ]);
    // The custom properties' definitions, as the model keeps them (AX-23), then the attributes': each of its profile,
    // with the type its shape takes.
    expect(model.propertyDefinitions).toEqual([
      { id: 'pd-owner', name: 'Owner', names: [en('Owner')], type: 'string' },
      { id: 'pd-cost', name: 'Cost', names: [en('Cost')], type: 'integer' },
      { id: 'pd-audited-on', name: 'Audited on', names: [en('Audited on')], type: 'date', profile: 'pr-audited' },
      {
        id: 'pd-lease-end',
        name: 'Lease end',
        names: [en('Lease end'), de('Mietende')],
        documentations: [en('The last day of the lease.')],
        type: 'date',
        profile: 'pr-leased',
      },
      { id: 'pd-priority', name: 'Priority', names: [en('Priority')], type: 'td-priority', profile: 'pr-online' },
      { id: 'pd-rent', name: 'Monthly rent', names: [en('Monthly rent')], type: 'real', profile: 'pr-leased' },
    ]);
    expect(exportMessage(report, 'parcels.xml')).toBe('Exported 45 elements, 19 relationships and 2 views to parcels.xml.');
  });

  it('writes each concept’s profiles after its type, and its values of their attributes among its properties (AX4-12)', () => {
    importXml(DRAFT);
    const { model } = exportModel();
    const element = (id: string) => model.elements.find((e) => e.id === id)!;
    const relationship = (id: string) => model.relationships.find((r) => r.id === id)!;
    expect(['id-handle', 'id-conveyor', 'id-depot', 'id-return'].map((id) => [element(id).type, element(id).profiles])).toEqual([
      ['Process', ['pr-online']],
      ['Equipment', ['pr-leased']],
      ['Facility', ['pr-leased']],
      ['Process', undefined],
    ]);
    // A relationship's as an element's: its specialization, the profile beside its type's class, or both.
    expect(
      ['id-serve', 'id-read', 'id-access', 'id-write', 'id-readwrite', 'id-flow'].map((id) => [relationship(id).type, relationship(id).accessType, relationship(id).profiles]),
    ).toEqual([
      ['Serving', undefined, ['pr-online']],
      ['Access', 'Read', ['pr-audited', 'pr-logged']],
      ['Access', 'Access', ['pr-logged']],
      ['Access', 'Write', undefined],
      ['Access', 'ReadWrite', ['pr-audited']],
      ['Flow', undefined, ['pr-audited']],
    ]);
    expect(relationship('id-flow').properties).toEqual([{ propertyId: 'pd-audited-on', name: 'Audited on', value: '2026-11-30' }]);
    // A custom property, then the values: a concept of an enumeration as its literal's identifier.
    expect(element('id-handle').properties).toEqual([
      { propertyId: 'pd-cost', name: 'Cost', value: '12' },
      { propertyId: 'pd-priority', name: 'Priority', value: 'high' },
    ]);
    expect(element('id-conveyor').properties).toEqual([
      { propertyId: 'pd-lease-end', name: 'Lease end', value: '2027-06-30' },
      { propertyId: 'pd-rent', name: 'Monthly rent', value: '450.5' },
    ]);
  });

  it('writes a property its attribute did not take under the attribute’s definition, and what was not imported not at all (AX4-12)', () => {
    importXml(HALL);
    const { model } = exportModel();
    const en = (value: string) => ({ value, lang: 'en' });
    // The specialization that named no type names the one it was assigned to; the one of nothing, and the type no
    // ontology has, are gone.
    expect(model.profileDefinitions).toEqual([
      { id: 'pr-online', names: [en('Online')], assignableTypes: ['Process'], specialization: true },
      { id: 'pr-shift', names: [en('Shift')], assignableTypes: [] },
      { id: 'pr-temporary', names: [en('Temporary')], assignableTypes: ['Resource'], specialization: true },
    ]);
    // The structure is gone, its attribute text; a currency and a number are what they were (AX-23).
    expect(model.typeDefinitions?.map((type) => [type.id, type.kind, type.literals?.map((literal) => literal.id)])).toEqual([
      ['td-grade', 'enumeration', ['grade-a', 'grade-b']],
    ]);
    expect(model.propertyDefinitions?.map((definition) => [definition.id, definition.type, definition.profile])).toEqual([
      ['pd-spare', 'string', undefined],
      ['pd-fee', 'currency', 'pr-shift'],
      ['pd-grade', 'td-grade', 'pr-shift'],
      ['pd-load', 'number', 'pr-shift'],
      ['pd-shifts', 'integer', 'pr-shift'],
      ['pd-window', 'string', 'pr-shift'],
    ]);
    const sorter = model.elements.find((e) => e.id === 'id-sorter')!;
    expect(sorter.profiles).toEqual(['pr-shift']);
    expect(sorter.properties.map((p) => [p.propertyId, p.value])).toEqual([
      ['pd-fee', undefined],
      ['pd-grade', 'urgent'],
      ['pd-shifts', 'many'],
      ['pd-spare', 'belt'],
      ['pd-fee', '12.5'],
      ['pd-load', '80'],
      ['pd-window', '06:00, 14:00'],
    ]);
    expect(model.relationships.map((r) => [r.id, r.profiles])).toEqual([['id-runs', ['pr-shift']]]);
    expect(model.properties).toEqual([{ propertyId: 'pd-shifts', name: 'Shifts', value: '3' }]);
  });

  it('writes each property definition’s type as its file had it, the value it starts with, and one no property names (AX-23)', () => {
    importXml(fixture('archimate4-content.xml'));
    const { model } = exportModel();
    const typeOf = Object.fromEntries(model.propertyDefinitions!.map((d) => [d.id, d.type]));
    expect(typeOf).toMatchObject({
      'pd-rate': 'currency',
      'pd-price': 'currency',
      'pd-score': 'number',
      'pd-wheel': 'number',
      'pd-uptime': 'real',
      'pd-seats': 'integer',
      'pd-gears': 'integer',
      'pd-opens-at': 'time',
      'pd-open': 'boolean',
      'pd-site': 'url',
      'pd-kind': 'td-kind',
      'pd-unused': 'number',
    });
    expect(model.propertyDefinitions!.find((d) => d.id === 'pd-kind')!.defaults).toEqual([{ value: 'city' }]);
    expect(model.propertyDefinitions!.find((d) => d.id === 'pd-unused')).toEqual({
      id: 'pd-unused',
      name: 'Wheel size',
      names: [{ value: 'Wheel size', lang: 'en' }],
      documentations: [{ value: 'In inches.', lang: 'en' }],
      type: 'number',
    });
  });

  it('writes an enumeration of the model’s own that no property definition is of (AX-23)', () => {
    importXml(
      DRAFT.replace(
        '</typeDefinitions>',
        '<typeDefinition identifier="td-spare" kind="enumeration"><name xml:lang="en">Spare</name>' +
          '<literal identifier="one"><name xml:lang="en">One</name></literal></typeDefinition></typeDefinitions>',
      ),
    );
    expect(exportModel().model.typeDefinitions?.map((type) => [type.id, type.literals?.map((literal) => literal.id)])).toEqual([
      ['td-priority', ['high', 'low']],
      ['td-spare', ['one']],
    ]);
  });

  it('writes to a 3.x export of the same file an influence’s strength and what the draft adds to a view, and no multiplicity (AX-21, AX-30)', () => {
    importXml(DRAFT.replace(EXCHANGE4_XMLNS, EXCHANGE3_XMLNS));
    const xml = writeArchiMateExchange(readExchangeModel(store, MODEL, { views: views() }).model);
    for (const added of ['sourceMultiplicity', 'targetMultiplicity']) expect(xml, added).not.toContain(added);
    expect(xml).toContain('modifier="-"');
    // Of what 3.x has a type for: the conveyor drawn as its icon, the group's and the note's text where the file puts
    // it. (A moved name is on a line of a process, which 3.x has no type for: `exchange-content.test` has one.)
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const nodes = [...doc.getElementsByTagNameNS(EXCHANGE3_XMLNS, 'node')];
    expect(nodes.filter((n) => n.hasAttribute('notation')).map((n) => [n.getAttribute('identifier'), n.getAttribute('notation')])).toEqual([['id-n-conveyor', 'icon']]);
    expect(
      [...doc.getElementsByTagNameNS(EXCHANGE3_XMLNS, 'labelAlignment')]
        .map((a) => [a.parentElement!.parentElement!.getAttribute('identifier'), a.getAttribute('horizontal'), a.getAttribute('vertical')])
        .sort(),
    ).toEqual([
      ['id-n-front', 'left', 'top'],
      ['id-n-note', 'center', 'middle'],
    ]);
  });
});

describe('a file of the ArchiMate 4 draft imported, exported and imported again (AX4-14)', () => {
  it('holds the same triples as after the first import, its profiles with them', () => {
    const imported = importXml(DRAFT);
    const first = triples();
    const { xml } = exportModel();
    clearModel();
    const report = importXml(xml);
    expect(report.profiles).toEqual(imported.profiles);
    expect(triples()).toEqual(first);
  });

  it('is exported again as the same file', () => {
    importXml(DRAFT);
    const { xml: once } = exportModel();
    clearModel();
    importXml(once);
    expect(exportModel().xml).toBe(once);
  });

  it('a file with what is not imported comes back without it, and is then read back the same', () => {
    importXml(HALL);
    const first = triples();
    const { xml: once } = exportModel();
    clearModel();
    // What is left to say: the properties their attribute does not take.
    const report = importXml(once);
    expect(report.profiles).toEqual({ profiles: 3, structures: 0, untyped: 0, misassigned: 0, undefined: 0, kept: 3 });
    expect(report.unrecognizedTypes).toEqual([]);
    expect(triples()).toEqual(first);
    expect(exportModel().xml).toBe(once);
  });
});
