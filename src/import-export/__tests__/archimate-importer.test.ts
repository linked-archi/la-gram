// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { customPropertiesOf, customPropertyIri } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import {
  ARCHIMATE_NS,
  applyExchangeModel,
  exchangeRelationshipTypeIri,
  exchangeTypeIri,
  parseArchiMateExchange,
} from '../archimate-importer.js';
import { DataFactory, Parser } from 'n3';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NamedNode, Quad } from '@rdfjs/types';

const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;
const AM3 = ARCHIMATE_NS;

/** A small but complete exchange file: properties, nesting, bendpoints, a junction, an unknown type. */
const EXCHANGE = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"
       xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
       identifier="id-model">
  <name xml:lang="en">Shop</name>
  <documentation xml:lang="en">A web shop.</documentation>
  <elements>
    <element identifier="id-web" xsi:type="ApplicationComponent">
      <name xml:lang="en">Web Shop</name>
      <documentation xml:lang="en">Customer-facing web front end.</documentation>
      <properties>
        <property propertyDefinitionRef="pd-owner"><value xml:lang="en">Team A</value></property>
        <property propertyDefinitionRef="pd-owner"><value xml:lang="en">Team B</value></property>
      </properties>
    </element>
    <element identifier="id-api" xsi:type="ApplicationComponent"><name xml:lang="en">Order API</name></element>
    <element identifier="id-cust" xsi:type="BusinessActor"><name xml:lang="en">Customer</name></element>
    <element identifier="id-j" xsi:type="AndJunction"/>
    <element identifier="id-x" xsi:type="SomethingProprietary"><name>X</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-r1" xsi:type="Serving" source="id-api" target="id-web"/>
    <relationship identifier="id-r2" xsi:type="Serving" source="id-web" target="id-cust"><name xml:lang="en">serves</name></relationship>
    <relationship identifier="id-r3" xsi:type="Association" source="id-cust" target="id-r2"/>
  </relationships>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-owner" type="string"><name xml:lang="en">Owner</name></propertyDefinition>
  </propertyDefinitions>
  <views>
    <diagrams>
      <view identifier="id-v1" xsi:type="Diagram" viewpoint="Application Cooperation">
        <properties><property propertyDefinitionRef="pd-owner"><value>Architecture</value></property></properties>
        <name xml:lang="en">Main</name>
        <node identifier="n-group" xsi:type="Container" x="10" y="10" w="400" h="300">
          <label xml:lang="en">Front end</label>
          <node identifier="n-web" elementRef="id-web" xsi:type="Element" x="40" y="40" w="120" h="55"/>
        </node>
        <node identifier="n-note" xsi:type="Label" x="500" y="10" w="185" h="80">
          <label xml:lang="en">Remember the SLA</label>
        </node>
        <node identifier="n-api" elementRef="id-api" xsi:type="Element" x="300" y="40" w="120" h="55"/>
        <node identifier="n-api2" elementRef="id-api" xsi:type="Element" x="300" y="200" w="120" h="55"/>
        <connection identifier="c1" relationshipRef="id-r1" xsi:type="Relationship" source="n-api" target="n-web">
          <bendpoint x="230" y="150"/>
        </connection>
        <connection identifier="c2" xsi:type="Line" source="n-note" target="n-api"/>
      </view>
    </diagrams>
  </views>
</model>`;

/** Every kind of access, and both kinds of association. */
const KINDS = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"
       xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
       identifier="id-model">
  <name xml:lang="en">Kinds</name>
  <elements>
    <element identifier="id-p" xsi:type="BusinessProcess"><name xml:lang="en">Ship</name></element>
    <element identifier="id-o" xsi:type="BusinessObject"><name xml:lang="en">Order</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-read" xsi:type="Access" accessType="Read" source="id-p" target="id-o"/>
    <relationship identifier="id-write" xsi:type="Access" source="id-p" target="id-o"/>
    <relationship identifier="id-rw" xsi:type="Access" accessType="ReadWrite" source="id-p" target="id-o"/>
    <relationship identifier="id-any" xsi:type="Access" accessType="Access" source="id-p" target="id-o"/>
    <relationship identifier="id-dir" xsi:type="Association" isDirected="true" source="id-p" target="id-o"/>
    <relationship identifier="id-undir" xsi:type="Association" source="id-p" target="id-o"/>
  </relationships>
</model>`;

describe('parseArchiMateExchange', () => {
  it('reads elements, relationships, properties and diagrams', () => {
    const model = parseArchiMateExchange(EXCHANGE);
    expect(model.name).toBe('Shop');
    expect(model.lang).toBe('en');
    expect(model.elements.map((e) => e.type)).toEqual([
      'ApplicationComponent',
      'ApplicationComponent',
      'BusinessActor',
      'AndJunction',
      'SomethingProprietary',
    ]);
    expect(model.elements[0].properties).toEqual([
      { propertyId: 'pd-owner', name: 'Owner', value: 'Team A' },
      { propertyId: 'pd-owner', name: 'Owner', value: 'Team B' },
    ]);
    expect(model.views[0].properties).toEqual([{ propertyId: 'pd-owner', name: 'Owner', value: 'Architecture' }]);
    expect(model.relationships[0]).toMatchObject({ id: 'id-r1', type: 'Serving', source: 'id-api', target: 'id-web' });
    const view = model.views[0];
    expect(view.viewpoint).toBe('Application Cooperation');
    // Nested nodes are flattened, coordinates kept absolute.
    expect(view.nodes.map((n) => n.id)).toEqual(['n-group', 'n-web', 'n-note', 'n-api', 'n-api2']);
    // A container's and a label's text.
    expect(view.nodes.filter((n) => n.label).map((n) => [n.id, n.kind, n.label])).toEqual([
      ['n-group', 'Container', 'Front end'],
      ['n-note', 'Label', 'Remember the SLA'],
    ]);
    expect(view.connections[0].bendpoints).toEqual([{ x: 230, y: 150 }]);
  });

  it('reads a property as the ArchiMate converter reads it: its key, else its definition’s last name; its last value, trimmed', () => {
    const model = parseArchiMateExchange(`<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
  <elements>
    <element identifier="e" xsi:type="ApplicationComponent">
      <properties>
        <property propertyDefinitionRef="pd-cost"><value xml:lang="en">100</value><value xml:lang="de"> 100,00 </value></property>
        <property key="Cost center">  4711  </property>
        <property propertyDefinitionRef="pd-cost"><value>   </value></property>
        <property propertyDefinitionRef="pd-none" value="x"/>
      </properties>
    </element>
  </elements>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-cost"><name xml:lang="en">Cost</name><name xml:lang="de"> Kosten </name></propertyDefinition>
  </propertyDefinitions>
</model>`);
    expect(model.elements[0]!.properties).toEqual([
      { propertyId: 'pd-cost', name: 'Kosten', value: '100,00' },
      { name: 'Cost center', value: '4711' },
      { propertyId: 'pd-cost', name: 'Kosten' },
      { propertyId: 'pd-none', value: 'x' },
    ]);
  });

  it('rejects text that is not an exchange model', () => {
    expect(() => parseArchiMateExchange('<<not xml')).toThrow();
    expect(() => parseArchiMateExchange('<other/>')).toThrow(/Not an ArchiMate exchange file/);
  });

  it('maps junction names onto the ontology spelling', () => {
    expect(exchangeTypeIri('AndJunction')).toBe(AM3 + 'Junction_And');
    expect(exchangeTypeIri('Serving')).toBe(AM3 + 'Serving');
  });

  it('reads the kind of access and a directed association', () => {
    const model = parseArchiMateExchange(KINDS);
    expect(model.relationships.map((r) => [r.type, r.accessType, r.isDirected])).toEqual([
      ['Access', 'Read', undefined],
      ['Access', undefined, undefined],
      ['Access', 'ReadWrite', undefined],
      ['Access', 'Access', undefined],
      ['Association', undefined, true],
      ['Association', undefined, undefined],
    ]);
  });

  it('types an access by its kind — Write when the file gives none, the format default — and a directed association', () => {
    const types = parseArchiMateExchange(KINDS).relationships.map((r) => exchangeRelationshipTypeIri(r).replace(AM3, ''));
    expect(types).toEqual(['ReadAccess', 'WriteAccess', 'ReadWriteAccess', 'Access', 'DirectedAssociation', 'Association']);
    // An ontology without the kinds keeps the relationship's own type.
    const [read] = parseArchiMateExchange(KINDS).relationships;
    expect(exchangeRelationshipTypeIri(read, AM3, (iri) => !iri.endsWith('ReadAccess'))).toBe(AM3 + 'Access');
  });
});

describe('applyExchangeModel and the ArchiMate converter', () => {
  it('gives an exchange file’s properties the pairs the converter gives them — the same IRIs, saying the same', async () => {
    const fixture = (name: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', 'converters', name), 'utf8');
    const SCHEMA = NAMESPACES.schema;
    // What says what, pair by pair: its concept, its IRI, its propertyID, name and value.
    const pairsIn = (quads: readonly Quad[]) => {
      const objectOf = (s: string, p: string) => quads.find((q) => q.subject.value === s && q.predicate.value === p)?.object.value;
      return quads
        .filter((q) => q.predicate.value === `${SCHEMA}additionalProperty`)
        .map((q) => [q.subject.value, q.object.value, ...['propertyID', 'name', 'value'].map((p) => objectOf(q.object.value, SCHEMA + p))].join(' | '))
        .sort();
    };
    const converted = pairsIn(new Parser({ format: 'application/trig' }).parse(fixture('archimate-payment-platform.trig')) as unknown as Quad[]);
    expect(converted).toHaveLength(12);

    const imported = new OxigraphRdfStore();
    try {
      applyExchangeModel(parseArchiMateExchange(fixture('archimate-payment-platform.xml')), {
        store: imported,
        elements: new OxigraphElementManager(imported),
        relationships: new OxigraphRelationshipManager(imported),
        views: new OxigraphViewManager(imported),
        modelIri: 'https://example.org/la/model/payment-platform/model',
        modelNamespace: 'https://example.org/la/model/payment-platform/',
      });
      expect(pairsIn(imported.getQuads(null, null, null))).toEqual(converted);
    } finally {
      imported.dispose();
    }
  });

  it('gives each connection the route the converter gives it — its ends placed alike (AX-5)', () => {
    const fixture = (name: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', 'converters', name), 'utf8');
    const VIS = NAMESPACES['arch-vis'];
    const RDF = NAMESPACES.rdf;
    // Each line's route by its connection's id: its points in order.
    const routesIn = (quads: readonly Quad[]) => {
      const objectOf = (s: string, p: string) => quads.find((q) => q.subject.value === s && q.predicate.value === p)?.object.value;
      const routes = new Map<string, string[]>();
      for (const link of quads.filter((q) => q.predicate.value === RDF + 'type' && q.object.value === VIS + 'Link').map((q) => q.subject.value)) {
        const points: string[] = [];
        for (let cell = objectOf(link, VIS + 'points'); cell && cell !== RDF + 'nil'; cell = objectOf(cell, RDF + 'rest')) {
          const point = objectOf(cell, RDF + 'first')!;
          points.push(`${Number(objectOf(point, VIS + 'point-x'))},${Number(objectOf(point, VIS + 'point-y'))}`);
        }
        routes.set(link.slice(link.indexOf('#link-') + '#link-'.length), points);
      }
      return Object.fromEntries([...routes].sort(([a], [b]) => a.localeCompare(b)));
    };
    const converted = routesIn(new Parser({ format: 'application/trig' }).parse(fixture('archimate-line-ends.trig')) as unknown as Quad[]);
    expect(converted['c-bend']).toEqual(['816,494', '468,494', '468,475']);

    const imported = new OxigraphRdfStore();
    try {
      applyExchangeModel(parseArchiMateExchange(fixture('archimate-line-ends.xml')), {
        store: imported,
        elements: new OxigraphElementManager(imported),
        relationships: new OxigraphRelationshipManager(imported),
        views: new OxigraphViewManager(imported),
        modelIri: 'https://example.org/la/model/line-ends/model',
        modelNamespace: 'https://example.org/la/model/line-ends/',
      });
      expect(routesIn(imported.getQuads(null, null, null))).toEqual(converted);
    } finally {
      imported.dispose();
    }
  });
});

describe('applyExchangeModel against the bundled ArchiMate 3.2 metamodel', () => {
  let store: OxigraphRdfStore;
  beforeAll(async () => {
    store = new OxigraphRdfStore();
    await new N3MetamodelLoader(new N3TtlParser(), store).loadBundledMetamodel('archimate3');
  }, 30_000);
  afterAll(() => store.dispose());

  it('writes the model through the editor managers, in the current vocabulary', () => {
    const elements = new OxigraphElementManager(store);
    const relationships = new OxigraphRelationshipManager(store);
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/test/';
    const modelIri = `${ns}model`;
    const knownClass = (iri: string) =>
      store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.owl + 'Class')).length > 0;

    const report = applyExchangeModel(parseArchiMateExchange(EXCHANGE), {
      store,
      elements,
      relationships,
      views,
      modelIri,
      knownClass,
    });

    expect(report).toMatchObject({
      elementCount: 4,
      relationshipCount: 3,
      viewCount: 1,
      nodeCount: 3, // id-api placed twice
      connectionCount: 2, // the relationship's, and the note's line
      unrecognizedTypes: ['SomethingProprietary'],
      skippedNodes: 0,
      figureCount: 2, // the container and the label: a group and a note
    });

    const web = `${ns}element/id-web`;
    const q = (s: string, p: string) => store.getQuads(nn(s), nn(p)).map((x) => x.object.value);
    expect(q(web, NAMESPACES.rdf + 'type')).toEqual([AM3 + 'ApplicationComponent']);
    expect(q(web, NAMESPACES.skos + 'prefLabel')).toEqual(['Web Shop']);
    expect(q(web, NAMESPACES.skos + 'definition')).toEqual(['Customer-facing web front end.']);
    // Its properties: custom properties, as the ArchiMate converter writes them — two of one name, two values; and
    // no property in the model's namespace (Req 13.7).
    expect(customPropertiesOf(store, web)).toEqual([
      { iri: customPropertyIri(web, 'Owner', 'Team A', 'pd-owner'), name: 'Owner', value: 'Team A', propertyId: 'pd-owner' },
      { iri: customPropertyIri(web, 'Owner', 'Team B', 'pd-owner'), name: 'Owner', value: 'Team B', propertyId: 'pd-owner' },
    ]);
    expect(customPropertyIri(web, 'Owner', 'Team A', 'pd-owner')).toMatch(new RegExp(`^${ns}element/id-web/property/[0-9a-f]{20}$`));
    expect(store.getQuads(nn(web)).some((x) => x.predicate.value.startsWith(`${ns}property`))).toBe(false);
    expect(customPropertiesOf(store, `${ns}view/id-v1`).map((p) => [p.name, p.value])).toEqual([['Owner', 'Architecture']]);
    expect(q(`${ns}element/id-j`, NAMESPACES.rdf + 'type')).toEqual([AM3 + 'Junction_And']);

    // Qualified relationship + unqualified triple.
    const r1 = `${ns}relationship/id-r1`;
    expect(q(r1, NAMESPACES.rdf + 'type')).toEqual([AM3 + 'Serving']);
    expect(store.getQuads(nn(`${ns}element/id-api`), nn(AM3 + 'serves'), nn(web))).toHaveLength(1);
    // A relationship to a relationship resolves too.
    expect(q(`${ns}relationship/id-r3`, NAMESPACES.arch + 'target')).toEqual([`${ns}relationship/id-r2`]);

    // Geometry: absolute bounds, and a route docked on the shapes' edges.
    const viewIri = `${ns}view/id-v1`;
    expect(views.getNode(viewIri, web)?.bounds).toEqual({ x: 40, y: 40, width: 120, height: 55 });
    // The container is a group holding the element; the label a note.
    const figures = views.getNodes(viewIri).filter((n) => n.figure);
    const group = figures.find((n) => n.figure?.kind === 'group')!;
    expect(group).toMatchObject({ figure: { kind: 'group', text: 'Front end' }, bounds: { x: 10, y: 10, width: 400, height: 300 } });
    expect(views.getNode(viewIri, web)?.parentElementIri).toBe(group.elementIri);
    expect(figures.find((n) => n.figure?.kind === 'note')?.figure?.text).toBe('Remember the SLA');
    const link = views.getLinks(viewIri).find((l) => !l.connector)!;
    expect(link.relationshipIri).toBe(r1);
    // The note's line to the API stands for no relationship: drawn between the note and the placement it names.
    const note = figures.find((n) => n.figure?.kind === 'note')!;
    const line = views.getLinks(viewIri).find((l) => l.connector)!;
    expect(line).toMatchObject({ sourceNodeIri: note.nodeIri, targetElementIri: `${ns}element/id-api` });
    expect(views.getNodes(viewIri).find((n) => n.nodeIri === line.targetNodeIri)?.bounds.y).toBe(40);
    // id-api is placed twice; the connection joins the placement the file names (n-api, at 300,40).
    const apiNodes = views.getNodes(viewIri).filter((n) => n.elementIri === `${ns}element/id-api`);
    expect(apiNodes.map((n) => n.bounds.y).sort((a, b) => a - b)).toEqual([40, 200]);
    expect(apiNodes.find((n) => n.nodeIri === link.sourceNodeIri)?.bounds.y).toBe(40);
    // Its ends where its bend puts them (AX-3): the bend is below and beside both, so each end is a corner.
    expect(link.waypoints).toEqual([
      { x: 300, y: 95 },
      { x: 230, y: 150 },
      { x: 160, y: 95 },
    ]);
    // The note's line has no bends: straight across, through the middle of the heights the two share (AX-2).
    expect(line.waypoints).toEqual([
      { x: 500, y: 65 },
      { x: 420, y: 65 },
    ]);

    // Named as the ArchiMate converter names them (DD-41): every node and line in its view's IRI, by its id.
    expect(views.getNodes(viewIri).map((n) => n.nodeIri).sort()).toEqual(
      ['n-api', 'n-api2', 'n-group', 'n-note', 'n-web'].map((id) => `${viewIri}#node-${id}`),
    );
    expect(link.linkIri).toBe(`${viewIri}#link-c1`);
    expect(line.linkIri).toBe(`${viewIri}#link-c2`);
    expect(store.getQuads(nn(link.linkIri), nn(NAMESPACES['arch-vis'] + 'points')).map((x) => x.object.value)).toEqual([
      `${viewIri}#link-c1-points-0`,
    ]);

    // No retired vocabulary.
    for (const old of ['relSource', 'relTarget', 'relPredicate']) {
      expect(store.getQuads(null, nn(NAMESPACES.arch + old))).toHaveLength(0);
    }
    expect(modelQuads(store).every((x) => x.subject.termType === 'NamedNode')).toBe(true);
  });

  it('gives each node and connection the look its <style> gives it: colours (the alpha a percentage), line width, font', () => {
    const STYLED = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
  <name xml:lang="en">Styled</name>
  <elements>
    <element identifier="e-a" xsi:type="ApplicationComponent"><name xml:lang="en">A</name></element>
    <element identifier="e-b" xsi:type="ApplicationComponent"><name xml:lang="en">B</name></element>
  </elements>
  <relationships><relationship identifier="r" xsi:type="Serving" source="e-a" target="e-b"/></relationships>
  <views><diagrams><view identifier="v" xsi:type="Diagram"><name xml:lang="en">V</name>
    <node identifier="n-a" elementRef="e-a" xsi:type="Element" x="0" y="0" w="120" h="55">
      <style lineWidth="2"><lineColor r="122" g="0" b="25"/><fillColor r="255" g="214" b="224" a="50"/>
        <font name="Georgia" size="9" style="bold italic"><color r="26" g="115" b="232"/></font></style>
    </node>
    <node identifier="n-b" elementRef="e-b" xsi:type="Element" x="300" y="0" w="120" h="55"/>
    <node identifier="n-note" xsi:type="Label" x="0" y="200" w="185" h="80"><label xml:lang="en">Note</label>
      <style><fillColor r="255" g="247" b="179" a="100"/></style></node>
    <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="n-a" target="n-b">
      <style lineWidth="3"><lineColor r="26" g="115" b="232"/></style>
    </connection>
  </view></diagrams></views>
</model>`;
    const parsed = parseArchiMateExchange(STYLED);
    expect(parsed.views[0]!.nodes.find((n) => n.id === 'n-b')?.style).toBeUndefined();
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/styled/';
    applyExchangeModel(parsed, {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    const viewIri = `${ns}view/v`;
    expect(views.getNode(viewIri, `${ns}element/e-a`)?.appearance).toEqual({
      fillColor: '#ffd6e080',
      lineColor: '#7a0019',
      lineWidth: 2,
      fontName: 'Georgia',
      fontSize: 9,
      fontStyle: 'bold italic',
      fontColor: '#1a73e8',
    });
    expect(views.getNode(viewIri, `${ns}element/e-b`)?.appearance).toBeUndefined();
    expect(views.getNodes(viewIri).find((n) => n.figure)?.figure).toMatchObject({ kind: 'note', fillColor: '#fff7b3' });
    expect(views.getLinks(viewIri)[0]?.appearance).toEqual({ lineColor: '#1a73e8', lineWidth: 3 });
  });

  it('draws a node nested in another inside it — a visual group in between too', () => {
    const NESTED = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  <name xml:lang="en">Nested</name>
  <elements>
    <element identifier="id-node" xsi:type="Node"><name xml:lang="en">Server</name></element>
    <element identifier="id-os" xsi:type="SystemSoftware"><name xml:lang="en">Linux</name></element>
  </elements>
  <views><diagrams>
    <view identifier="id-v" xsi:type="Diagram"><name xml:lang="en">Deployment</name>
      <node identifier="n-node" elementRef="id-node" xsi:type="Element" x="10" y="10" w="400" h="300">
        <node identifier="n-group" xsi:type="Container" x="20" y="40" w="300" h="200">
          <node identifier="n-os" elementRef="id-os" xsi:type="Element" x="40" y="80" w="120" h="55"/>
        </node>
      </node>
    </view>
  </diagrams></views>
</model>`;
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/nested/';
    applyExchangeModel(parseArchiMateExchange(NESTED), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    const viewIri = views.getViews().find((v) => v.label === 'Deployment')!.iri;
    // The visual group between them is drawn: the software inside it, it inside the node.
    const group = views.getNodes(viewIri).find((n) => n.figure?.kind === 'group')!;
    expect(group.parentElementIri).toBe(`${ns}element/id-node`);
    expect(views.getNode(viewIri, `${ns}element/id-os`)).toMatchObject({
      parentElementIri: group.elementIri,
      bounds: { x: 40, y: 80, width: 120, height: 55 },
    });
    expect(views.getNode(viewIri, `${ns}element/id-node`)?.parentElementIri).toBeUndefined();
  });
  it('keeps the file’s drawing order where nodes in one place overlap: the later above (DO-5)', () => {
    const ORDERED = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  <name xml:lang="en">Ordered</name>
  <elements>
    <element identifier="id-a" xsi:type="ApplicationComponent"><name xml:lang="en">A</name></element>
    <element identifier="id-b" xsi:type="ApplicationComponent"><name xml:lang="en">B</name></element>
    <element identifier="id-c" xsi:type="ApplicationComponent"><name xml:lang="en">C</name></element>
  </elements>
  <views><diagrams>
    <view identifier="id-v" xsi:type="Diagram"><name xml:lang="en">Overlapping</name>
      <node identifier="n-band" xsi:type="Container" x="0" y="0" w="500" h="120"/>
      <node identifier="n-a" elementRef="id-a" xsi:type="Element" x="20" y="20" w="120" h="55"/>
      <node identifier="n-b" elementRef="id-b" xsi:type="Element" x="60" y="40" w="120" h="55"/>
    </view>
    <view identifier="id-w" xsi:type="Diagram"><name xml:lang="en">Apart</name>
      <node identifier="n-c" elementRef="id-c" xsi:type="Element" x="0" y="0" w="120" h="55"/>
      <node identifier="n-a2" elementRef="id-a" xsi:type="Element" x="300" y="0" w="120" h="55"/>
    </view>
  </diagrams></views>
</model>`;
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/ordered/';
    applyExchangeModel(parseArchiMateExchange(ORDERED), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    const view = (label: string) => views.getViews().find((v) => v.label === label)!.iri;
    // The band behind the two elements it is drawn under, not holding them; A under B.
    const overlapping = views.getNodes(view('Overlapping'));
    const band = overlapping.find((n) => n.figure)!;
    expect(band.zOrder).toBeUndefined();
    expect(views.getNode(view('Overlapping'), `${ns}element/id-a`)?.zOrder).toBe(1);
    expect(views.getNode(view('Overlapping'), `${ns}element/id-b`)?.zOrder).toBe(2);
    // Apart, nothing is written.
    expect(views.getNodes(view('Apart')).some((n) => n.zOrder !== undefined)).toBe(false);
  });
  it('draws a Label opening a view of the file as a reference to that view, on the view or in a box; one opening none as a note', () => {
    // The view it opens comes later in the file, as an index view's do.
    const REFERENCES = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  <name xml:lang="en">References</name>
  <elements>
    <element identifier="id-pay" xsi:type="ApplicationComponent"><name xml:lang="en">Payments</name></element>
  </elements>
  <views><diagrams>
    <view identifier="id-index" xsi:type="Diagram"><name xml:lang="en">Index</name>
      <node identifier="n-top" xsi:type="Label" x="10" y="10" w="120" h="55">
        <label xml:lang="en">Payments in detail</label>
        <viewRef ref="id-detail"/>
      </node>
      <node identifier="n-pay" elementRef="id-pay" xsi:type="Element" x="200" y="10" w="240" h="160">
        <node identifier="n-in" xsi:type="Label" x="220" y="80" w="120" h="55">
          <label xml:lang="en">Payments in detail</label>
          <viewRef ref="id-detail"/>
        </node>
      </node>
      <node identifier="n-gone" xsi:type="Label" x="10" y="300" w="120" h="55">
        <label xml:lang="en">Retired</label>
        <viewRef ref="id-gone"/>
      </node>
    </view>
    <view identifier="id-detail" xsi:type="Diagram"><name xml:lang="en">Payments in detail</name></view>
  </diagrams></views>
</model>`;
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/references/';
    const report = applyExchangeModel(parseArchiMateExchange(REFERENCES), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    expect(report.figureCount).toBe(3);
    const index = `${ns}view/id-index`;
    const detail = `${ns}view/id-detail`;
    const figures = views
      .getNodes(index)
      .filter((n) => n.figure)
      .map((n) => ({ kind: n.figure!.kind, view: n.figure!.view, text: n.figure!.text, in: n.parentElementIri }));
    expect(figures).toHaveLength(3);
    expect(figures).toEqual(
      expect.arrayContaining([
        { kind: 'reference', view: detail, text: 'Payments in detail', in: undefined },
        { kind: 'reference', view: detail, text: 'Payments in detail', in: `${ns}element/id-pay` },
        { kind: 'note', view: undefined, text: 'Retired', in: undefined },
      ]),
    );
    // The view it opens is presented in the index, once however many references open it.
    expect(store.getQuads(nn(detail), nn(NAMESPACES.arch + 'inView'), nn(index))).toHaveLength(1);
  });

  it('draws a relationship twice when the view does, each between the placements it joins', () => {
    const TWICE = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  <name xml:lang="en">Twice</name>
  <elements>
    <element identifier="id-api" xsi:type="ApplicationComponent"><name xml:lang="en">API</name></element>
    <element identifier="id-web" xsi:type="ApplicationComponent"><name xml:lang="en">Web</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-s" xsi:type="Serving" source="id-api" target="id-web"/>
  </relationships>
  <views><diagrams>
    <view identifier="id-v" xsi:type="Diagram"><name xml:lang="en">Twice</name>
      <node identifier="n-api1" elementRef="id-api" xsi:type="Element" x="0" y="0" w="120" h="55"/>
      <node identifier="n-api2" elementRef="id-api" xsi:type="Element" x="0" y="300" w="120" h="55"/>
      <node identifier="n-web" elementRef="id-web" xsi:type="Element" x="400" y="150" w="120" h="55"/>
      <connection identifier="c1" relationshipRef="id-s" xsi:type="Relationship" source="n-api1" target="n-web"/>
      <connection identifier="c2" relationshipRef="id-s" xsi:type="Relationship" source="n-api2" target="n-web"/>
    </view>
  </diagrams></views>
</model>`;
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/twice/';
    const report = applyExchangeModel(parseArchiMateExchange(TWICE), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    expect(report.connectionCount).toBe(2);
    const viewIri = views.getViews().find((v) => v.label === 'Twice')!.iri;
    const nodes = new Map(views.getNodes(viewIri).map((n) => [n.nodeIri, n]));
    const links = views.getLinks(viewIri);
    expect(links.map((l) => nodes.get(l.sourceNodeIri)?.bounds.y).sort((a, b) => a! - b!)).toEqual([0, 300]);
  });

  it('draws a connection that ends on a connection on that connection’s link, whatever their order', () => {
    const ON_LINE = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  <name xml:lang="en">Flow</name>
  <elements>
    <element identifier="id-a" xsi:type="ApplicationComponent"><name xml:lang="en">A</name></element>
    <element identifier="id-b" xsi:type="ApplicationComponent"><name xml:lang="en">B</name></element>
    <element identifier="id-d" xsi:type="DataObject"><name xml:lang="en">Order</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-flow" xsi:type="Flow" source="id-a" target="id-b"/>
    <relationship identifier="id-carried" xsi:type="Association" source="id-d" target="id-flow"/>
  </relationships>
  <views><diagrams>
    <view identifier="id-v" xsi:type="Diagram"><name xml:lang="en">Flows</name>
      <node identifier="n-a" elementRef="id-a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
      <node identifier="n-b" elementRef="id-b" xsi:type="Element" x="400" y="0" w="120" h="55"/>
      <node identifier="n-d" elementRef="id-d" xsi:type="Element" x="200" y="200" w="120" h="55"/>
      <connection identifier="c-carried" relationshipRef="id-carried" xsi:type="Relationship" source="n-d" target="c-flow">
        <bendpoint x="260" y="120"/>
      </connection>
      <connection identifier="c-flow" relationshipRef="id-flow" xsi:type="Relationship" source="n-a" target="n-b"/>
    </view>
  </diagrams></views>
</model>`;
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/on-line/';
    const report = applyExchangeModel(parseArchiMateExchange(ON_LINE), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    expect(report.connectionCount).toBe(2);
    const viewIri = views.getViews().find((v) => v.label === 'Flows')!.iri;
    const [flow, carried] = views.getLinks(viewIri);
    expect(flow.relationshipIri).toBe(`${ns}relationship/id-flow`);
    expect(carried).toMatchObject({
      relationshipIri: `${ns}relationship/id-carried`,
      targetElementIri: `${ns}relationship/id-flow`,
      targetNodeIri: flow.linkIri,
    });
    // Its end at the node it starts at, straight up to its bend; at the line, the route stops at its bend.
    expect(carried.waypoints).toEqual([
      { x: 260, y: 200 },
      { x: 260, y: 120 },
    ]);
    // The line it ends on has no bends: straight across between its two nodes.
    expect(flow.waypoints).toEqual([
      { x: 120, y: 27 },
      { x: 400, y: 27 },
    ]);
  });

  it('gives a line with no bends the ends its two nodes put it: straight where they share a range, corner to corner where not, none where they overlap', () => {
    const STRAIGHT = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  <name xml:lang="en">Straight</name>
  <elements>
    <element identifier="id-a" xsi:type="ApplicationComponent"><name xml:lang="en">A</name></element>
    <element identifier="id-b" xsi:type="ApplicationComponent"><name xml:lang="en">B</name></element>
    <element identifier="id-c" xsi:type="ApplicationComponent"><name xml:lang="en">C</name></element>
    <element identifier="id-d" xsi:type="ApplicationComponent"><name xml:lang="en">D</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-ab" xsi:type="Serving" source="id-a" target="id-b"/>
    <relationship identifier="id-ac" xsi:type="Serving" source="id-a" target="id-c"/>
    <relationship identifier="id-ad" xsi:type="Serving" source="id-a" target="id-d"/>
  </relationships>
  <views><diagrams>
    <view identifier="id-v" xsi:type="Diagram"><name xml:lang="en">Straight lines</name>
      <node identifier="n-a" elementRef="id-a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
      <node identifier="n-b" elementRef="id-b" xsi:type="Element" x="0" y="200" w="120" h="55"/>
      <node identifier="n-c" elementRef="id-c" xsi:type="Element" x="300" y="300" w="120" h="55"/>
      <node identifier="n-g" xsi:type="Container" x="500" y="0" w="300" h="300">
        <label xml:lang="en">Group</label>
        <node identifier="n-d" elementRef="id-d" xsi:type="Element" x="550" y="50" w="120" h="55"/>
      </node>
      <connection identifier="c-ab" relationshipRef="id-ab" xsi:type="Relationship" source="n-a" target="n-b"/>
      <connection identifier="c-ac" relationshipRef="id-ac" xsi:type="Relationship" source="n-a" target="n-c"/>
      <connection identifier="c-ad" relationshipRef="id-ad" xsi:type="Relationship" source="n-a" target="n-d"/>
      <connection identifier="c-gd" xsi:type="Line" source="n-g" target="n-d"/>
    </view>
  </diagrams></views>
</model>`;
    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/straight/';
    applyExchangeModel(parseArchiMateExchange(STRAIGHT), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    const viewIri = views.getViews().find((v) => v.label === 'Straight lines')!.iri;
    const route = (id: string) => views.getLinks(viewIri).find((l) => l.linkIri.endsWith(`#link-${id}`))?.waypoints;
    expect(route('c-ab')).toEqual([
      { x: 60, y: 55 },
      { x: 60, y: 200 },
    ]);
    expect(route('c-ac')).toEqual([
      { x: 120, y: 55 },
      { x: 300, y: 300 },
    ]);
    expect(route('c-ad')).toEqual([
      { x: 120, y: 52 },
      { x: 550, y: 52 },
    ]);
    // The group holds the element: no ends, and no route, as before.
    expect(route('c-gd')).toEqual([]);
  });

  it('writes each kind of access and association as its class, with the shared predicate', () => {
    const ns = 'https://example.org/archimate/kinds/';
    const knownClass = (iri: string) =>
      store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.owl + 'Class')).length > 0;
    applyExchangeModel(parseArchiMateExchange(KINDS), {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views: new OxigraphViewManager(store),
      modelIri: `${ns}model`,
      knownClass,
    });
    const typeOf = (id: string) =>
      store.getQuads(nn(`${ns}relationship/${id}`), nn(NAMESPACES.rdf + 'type')).map((x) => x.object.value.replace(AM3, ''));
    expect(typeOf('id-read')).toEqual(['ReadAccess']);
    expect(typeOf('id-write')).toEqual(['WriteAccess']);
    expect(typeOf('id-rw')).toEqual(['ReadWriteAccess']);
    expect(typeOf('id-any')).toEqual(['Access']);
    expect(typeOf('id-dir')).toEqual(['DirectedAssociation']);
    expect(typeOf('id-undir')).toEqual(['Association']);
    // The unqualified triples are the type's: am:accesses and am:associatedWith.
    expect(store.getQuads(nn(`${ns}element/id-p`), nn(AM3 + 'accesses'), nn(`${ns}element/id-o`))).toHaveLength(1);
    expect(store.getQuads(nn(`${ns}element/id-p`), nn(AM3 + 'associatedWith'), nn(`${ns}element/id-o`))).toHaveLength(1);
  });
});
