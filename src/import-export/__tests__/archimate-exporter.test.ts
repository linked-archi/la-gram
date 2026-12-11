// @vitest-environment jsdom
/**
 * *File › Export ArchiMate exchange…*: the model read from the store and written as an ArchiMate Model Exchange File
 * (`.agents/tasks/archimate-exchange/`, AX-13–AX-17). Each case writes something into a store — by the import, or as
 * la-gram's editor writes it — exports it, and reads the file back with the import's parser.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { newNamedStyleChange, newStyleSetChange } from '@linked.archi/kernel/model-manager/style-sets.js';
import { conceptStyleChange } from '@linked.archi/kernel/model-manager/concept-styles.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { addCustomProperty } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { applyExchangeModel, ARCHIMATE_NS, parseArchiMateExchange, type ExchangeModel } from '../archimate-importer.js';
import {
  EXCHANGE_XMLNS,
  exportMessage,
  identifierOf,
  readExchangeModel,
  writeArchiMateExchange,
  type ExportReport,
} from '../archimate-exporter.js';

const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;
const AM3 = ARCHIMATE_NS;
const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const NS = 'https://example.org/la/model/export/';
const MODEL = `${NS}model`;
const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

let store: OxigraphRdfStore;
beforeAll(async () => {
  store = new OxigraphRdfStore();
  await new N3MetamodelLoader(new N3TtlParser(), store).loadBundledMetamodel('archimate3');
}, 30_000);
afterAll(() => store.dispose());
// Each case its own model; the metamodel stays.
afterEach(() => store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH)));

const managers = () => ({
  elements: new OxigraphElementManager(store),
  relationships: new OxigraphRelationshipManager(store),
  views: new OxigraphViewManager(store),
});

/** `xml` imported into the model, as *Import ArchiMate exchange…* imports it: a type the ontology lacks left out. */
function importXml(xml: string) {
  const deps = managers();
  const knownClass = (iri: string) => store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.owl + 'Class')).length > 0;
  return { ...deps, report: applyExchangeModel(parseArchiMateExchange(xml), { store, ...deps, modelIri: MODEL, modelNamespace: NS, knownClass }) };
}

/** The model exported: the structure, its file, and the file read back by the import's parser. */
function exported(): { model: ExchangeModel; report: ExportReport; xml: string; back: ExchangeModel; doc: Document } {
  const { model, report } = readExchangeModel(store, MODEL, { views: new OxigraphViewManager(store) });
  const xml = writeArchiMateExchange(model);
  return { model, report, xml, back: parseArchiMateExchange(xml), doc: new DOMParser().parseFromString(xml, 'application/xml') };
}

const file = (body: string, head = '<name xml:lang="en">Shop</name>') => `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-m">
  ${head}
  ${body}
</model>`;

/** The local names of an element's children, in order. */
const childNames = (el: Element) => [...el.children].map((c) => c.localName);

describe('the exported file', () => {
  it('is an exchange model in the format’s namespace, naming its schema, its parts in the schema’s order (AX-13)', () => {
    importXml(file(
      `<properties><property propertyDefinitionRef="pd-o"><value>Team</value></property></properties>
      <elements><element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">B</name></element></elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment"/></relationships>
      <organizations><item><label>Business</label><item identifierRef="a"/></item></organizations>
      <propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name xml:lang="en">V</name>
        <node identifier="n" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/></view></diagrams></views>`,
      '<name xml:lang="en">Shop</name><documentation xml:lang="en">A web shop.</documentation>',
    ));
    const { xml, doc } = exported();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<model ')).toBe(true);
    const root = doc.documentElement;
    expect([root.localName, root.namespaceURI]).toEqual(['model', EXCHANGE_XMLNS]);
    expect(root.getAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'schemaLocation')).toBe(
      'http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd',
    );
    expect(root.getAttribute('identifier')).toBe('model');
    expect(childNames(root)).toEqual([
      'name', 'documentation', 'properties', 'elements', 'relationships', 'organizations', 'propertyDefinitions', 'views',
    ]);
  });

  it('holds the model’s names in each language, its documentation and its properties', () => {
    importXml(file(
      '<properties><property propertyDefinitionRef="pd-o"><value>Architecture</value></property></properties>' +
        '<propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>',
      '<name xml:lang="en">Shop</name><name xml:lang="de">Laden</name><documentation xml:lang="en">A web shop.</documentation>',
    ));
    const { back } = exported();
    expect([back.name, back.lang, back.names, back.documentations]).toEqual([
      'Shop',
      'en',
      [{ value: 'Shop', lang: 'en' }, { value: 'Laden', lang: 'de' }],
      [{ value: 'A web shop.', lang: 'en' }],
    ]);
    expect(back.properties).toEqual([{ propertyId: 'pd-o', name: 'Owner', value: 'Architecture' }]);
  });

  it('holds each element and relationship with its names in each language, its documentation in each and its properties', () => {
    importXml(file(`<elements>
        <element identifier="id-web" xsi:type="ApplicationComponent">
          <name xml:lang="en">Web Shop</name><name xml:lang="de">Webladen</name>
          <documentation xml:lang="en">The front end.</documentation><documentation xml:lang="de">Die Oberfläche.</documentation>
          <properties><property propertyDefinitionRef="pd-o"><value>Team A</value></property>
            <property propertyDefinitionRef="pd-o"><value>Team B</value></property></properties>
        </element>
        <element identifier="id-api" xsi:type="ApplicationComponent"><name xml:lang="en">Order API</name></element>
      </elements>
      <relationships><relationship identifier="id-r" source="id-api" target="id-web" xsi:type="Serving">
        <name xml:lang="en">serves</name><documentation xml:lang="en">Over HTTPS.</documentation>
        <properties><property propertyDefinitionRef="pd-o"><value>Team C</value></property></properties>
      </relationship></relationships>
      <propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>`));
    const { back } = exported();
    const web = back.elements.find((e) => e.id === 'id-web')!;
    expect(web).toMatchObject({
      type: 'ApplicationComponent',
      names: [{ value: 'Web Shop', lang: 'en' }, { value: 'Webladen', lang: 'de' }],
      documentations: [{ value: 'The front end.', lang: 'en' }, { value: 'Die Oberfläche.', lang: 'de' }],
      properties: [
        { propertyId: 'pd-o', name: 'Owner', value: 'Team A' },
        { propertyId: 'pd-o', name: 'Owner', value: 'Team B' },
      ],
    });
    expect(back.relationships).toEqual([
      expect.objectContaining({
        id: 'id-r',
        type: 'Serving',
        source: 'id-api',
        target: 'id-web',
        name: 'serves',
        documentation: 'Over HTTPS.',
        properties: [{ propertyId: 'pd-o', name: 'Owner', value: 'Team C' }],
      }),
    ]);
  });

  it('holds each kind of access by its accessType — Write too, which the schemas default differently — a directed association, the junctions and a relationship to a relationship', () => {
    importXml(file(`<elements>
        <element identifier="p" xsi:type="BusinessProcess"><name>Ship</name></element>
        <element identifier="o" xsi:type="BusinessObject"><name>Order</name></element>
        <element identifier="and" xsi:type="AndJunction"/>
        <element identifier="or" xsi:type="OrJunction"/>
      </elements>
      <relationships>
        <relationship identifier="read" xsi:type="Access" accessType="Read" source="p" target="o"/>
        <relationship identifier="write" xsi:type="Access" source="p" target="o"/>
        <relationship identifier="rw" xsi:type="Access" accessType="ReadWrite" source="p" target="o"/>
        <relationship identifier="any" xsi:type="Access" accessType="Access" source="p" target="o"/>
        <relationship identifier="dir" xsi:type="Association" isDirected="true" source="p" target="o"/>
        <relationship identifier="undir" xsi:type="Association" source="p" target="o"/>
        <relationship identifier="t1" xsi:type="Triggering" source="p" target="and"/>
        <relationship identifier="f1" xsi:type="Flow" source="or" target="p"/>
        <relationship identifier="about" xsi:type="Association" source="o" target="read"/>
      </relationships>`));
    const { back, doc } = exported();
    const kinds = Object.fromEntries(back.relationships.map((r) => [r.id, [r.type, r.accessType, r.isDirected]]));
    expect(kinds).toEqual({
      read: ['Access', 'Read', undefined],
      write: ['Access', 'Write', undefined],
      rw: ['Access', 'ReadWrite', undefined],
      any: ['Access', 'Access', undefined],
      dir: ['Association', undefined, true],
      undir: ['Association', undefined, undefined],
      t1: ['Triggering', undefined, undefined],
      f1: ['Flow', undefined, undefined],
      about: ['Association', undefined, undefined],
    });
    expect(back.relationships.find((r) => r.id === 'about')).toMatchObject({ source: 'o', target: 'read' });
    expect(back.elements.filter((e) => e.type.endsWith('Junction')).map((e) => [e.id, e.type])).toEqual([
      ['and', 'AndJunction'],
      ['or', 'OrJunction'],
    ]);
    // The attribute itself, for Write: an absent one is Write to one schema and Access to the other.
    const write = [...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'relationship')].find((r) => r.getAttribute('identifier') === 'write')!;
    expect(write.getAttribute('accessType')).toBe('Write');
  });

  it('holds one property definition for each identifier, and for each name where a property has none — each property naming its own', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name>
        <properties><property propertyDefinitionRef="pd-o"><value>Team</value></property></properties></element></elements>
      <propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>`));
    // Two made in la-gram, which name no definition: one for each name.
    const actor = `${NS}element/a`;
    addCustomProperty(store, actor, 'Cost', '100');
    addCustomProperty(store, actor, 'Cost', '200');
    addCustomProperty(store, actor, 'Region', 'EU');
    const { back, model, doc } = exported();
    expect(model.propertyDefinitions).toEqual([
      { id: 'pd-o', name: 'Owner', type: 'string' },
      { id: 'propid-1', name: 'Cost', type: 'string' },
      { id: 'propid-2', name: 'Region', type: 'string' },
    ]);
    expect(back.elements[0]!.properties).toEqual([
      { propertyId: 'propid-1', name: 'Cost', value: '100' },
      { propertyId: 'propid-1', name: 'Cost', value: '200' },
      { propertyId: 'pd-o', name: 'Owner', value: 'Team' },
      { propertyId: 'propid-2', name: 'Region', value: 'EU' },
    ]);
    expect([...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'propertyDefinition')].map((d) => d.getAttribute('type'))).toEqual(['string', 'string', 'string']);
  });

  it('holds the folders as <organizations>: nested, each listing its folders and then what it holds by position; a concept in no folder in none', () => {
    importXml(file(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>Buyer</name></element>
        <element identifier="c" xsi:type="BusinessRole"><name>Agent</name></element>
        <element identifier="loose" xsi:type="BusinessRole"><name>Loose</name></element>
      </elements>
      <organizations>
        <item><label>Business</label>
          <item identifierRef="b"/><item identifierRef="a"/>
          <item><label>Roles</label><item identifierRef="c"/></item>
          <item><label>Empty</label></item>
        </item>
        <item><label>Application</label></item>
      </organizations>`));
    const { back, report } = exported();
    expect(back.folders).toEqual([
      { id: 'application', name: 'Application', folders: [], members: [] },
      {
        id: 'business',
        name: 'Business',
        folders: [
          { id: 'business--roles', name: 'Roles', folders: [], members: ['c'] },
          { id: 'business--empty', name: 'Empty', folders: [], members: [] },
        ],
        members: ['b', 'a'],
      },
    ]);
    expect(report.folderCount).toBe(4);
  });

  it('holds each diagram with its viewpoint, names, documentation and properties; a viewpoint ArchiMate 3.2 has, by the format’s name', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams>
        <view identifier="v1" xsi:type="Diagram" viewpoint="Implementation and Deployment">
          <name xml:lang="en">Main</name><name xml:lang="de">Haupt</name><documentation xml:lang="en">Overview.</documentation>
          <properties><property propertyDefinitionRef="pd-o"><value>EA</value></property></properties>
        </view>
        <view identifier="v2" xsi:type="Diagram" viewpoint="Layered"><name>Layers</name></view>
      </diagrams></views>
      <propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>`));
    const { back } = exported();
    // By the name written first: English, else one with no language.
    expect(back.views.map((v) => [v.id, v.viewpoint, v.names, v.documentations, v.properties])).toEqual([
      ['v2', 'Layered', [{ value: 'Layers', lang: 'en' }], undefined, undefined],
      [
        'v1',
        'Implementation and Deployment',
        [{ value: 'Main', lang: 'en' }, { value: 'Haupt', lang: 'de' }],
        [{ value: 'Overview.', lang: 'en' }],
        [{ propertyId: 'pd-o', name: 'Owner', value: 'EA' }],
      ],
    ]);
  });

  it('holds each diagram’s nodes nested as drawn, in drawing order, with whole bounds: elements, groups, notes and references', () => {
    const { views } = importXml(file(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
      </elements>
      <views><diagrams>
        <view identifier="v1" xsi:type="Diagram"><name>Main</name>
          <node identifier="g" xsi:type="Container" x="10" y="10" w="400" h="300"><label>Front end</label>
            <node identifier="na" elementRef="a" xsi:type="Element" x="40" y="40" w="120" h="55">
              <node identifier="nb" elementRef="b" xsi:type="Element" x="50" y="60" w="60" h="30"/>
            </node>
          </node>
          <node identifier="top" elementRef="b" xsi:type="Element" x="500" y="40" w="120" h="55"/>
          <node identifier="below" elementRef="a" xsi:type="Element" x="520" y="60" w="120" h="55"/>
          <node identifier="note" xsi:type="Label" x="700" y="10" w="185" h="80"><label>Remember the SLA</label></node>
          <node identifier="ref" xsi:type="Label" x="700" y="200" w="120" h="55"><label>Details</label><viewRef ref="v2"/></node>
        </view>
        <view identifier="v2" xsi:type="Diagram"><name>Details</name></view>
      </diagrams></views>`));
    // Moved by hand to a fraction of a unit: written whole.
    views.updateNodeBounds(`${NS}view/v1`, `${NS}view/v1#node-top`, { x: 500.4, y: 39.6, width: 120.5, height: 54.5 });
    const { back } = exported();
    const main = back.views.find((v) => v.id === 'v1')!;
    expect(main.nodes.map((n) => [n.id, n.kind, n.parentId, n.elementRef, n.label, n.viewRef, n.x, n.y, n.w, n.h])).toEqual([
      ['g', 'Container', undefined, undefined, 'Front end', undefined, 10, 10, 400, 300],
      ['na', 'Element', 'g', 'a', undefined, undefined, 40, 40, 120, 55],
      ['nb', 'Element', 'na', 'b', undefined, undefined, 50, 60, 60, 30],
      // The two that overlap in the file's order, the later above (Req 22.11); the others by name.
      ['top', 'Element', undefined, 'b', undefined, undefined, 500, 40, 121, 55],
      ['below', 'Element', undefined, 'a', undefined, undefined, 520, 60, 120, 55],
      ['note', 'Label', undefined, undefined, 'Remember the SLA', undefined, 700, 10, 185, 80],
      ['ref', 'Label', undefined, undefined, 'Details', 'v2', 700, 200, 120, 55],
    ]);
  });

  it('holds each line with its bendpoints — its route without its ends — and a line standing for no relationship with what it says', () => {
    const { views } = importXml(file(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
        <element identifier="c" xsi:type="BusinessRole"><name>C</name></element>
      </elements>
      <relationships>
        <relationship identifier="r1" xsi:type="Assignment" source="a" target="b"/>
        <relationship identifier="r2" xsi:type="Assignment" source="a" target="c"/>
        <relationship identifier="r3" xsi:type="Association" source="c" target="r1"/>
      </relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
        <node identifier="nb" elementRef="b" xsi:type="Element" x="400" y="0" w="120" h="55"/>
        <node identifier="nc" elementRef="c" xsi:type="Element" x="0" y="300" w="120" h="55"/>
        <node identifier="note" xsi:type="Label" x="400" y="300" w="120" h="55"><label>Why</label></node>
        <connection identifier="c1" relationshipRef="r1" xsi:type="Relationship" source="na" target="nb">
          <bendpoint x="200" y="100"/><bendpoint x="300" y="100"/>
        </connection>
        <connection identifier="c2" relationshipRef="r2" xsi:type="Relationship" source="na" target="nc"/>
        <connection identifier="c3" relationshipRef="r3" xsi:type="Relationship" source="nc" target="c1">
          <bendpoint x="250" y="327"/>
        </connection>
        <connection identifier="c4" xsi:type="Line" source="note" target="nb"><label>see this</label></connection>
      </view></diagrams></views>`));
    const view = `${NS}view/v`;
    // A route drawn in la-gram: its ends on the outlines, a bend between them.
    views.updateLinkWaypoints(view, `${view}#link-c2`, [{ x: 60, y: 55 }, { x: 60.4, y: 180.6 }, { x: 60, y: 300 }]);
    // One ending on another line, its end on that line's route.
    views.updateLinkWaypoints(view, `${view}#link-c3`, [{ x: 120, y: 327 }, { x: 250, y: 327 }, { x: 250, y: 102 }]);
    const { back } = exported();
    const lines = Object.fromEntries(back.views[0]!.connections.map((c) => [c.id, [c.relationshipRef, c.source, c.target, c.bendpoints, c.label]]));
    expect(lines).toEqual({
      c1: ['r1', 'na', 'nb', [{ x: 200, y: 100 }, { x: 300, y: 100 }], undefined],
      c2: ['r2', 'na', 'nc', [{ x: 60, y: 181 }], undefined],
      c3: ['r3', 'nc', 'c1', [{ x: 250, y: 327 }], undefined],
      c4: [undefined, 'note', 'nb', [], 'see this'],
    });
  });

  it('holds each node’s and line’s look as its <style>: line and fill colours, the alpha a percentage, line width, font', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element></elements>
      <relationships><relationship identifier="r" xsi:type="Assignment" source="a" target="b"/></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55">
          <style lineWidth="2"><lineColor r="92" g="92" b="92"/><fillColor r="255" g="255" b="181" a="60"/>
            <font name="Arial" size="11" style="bold italic"><color r="0" g="0" b="128"/></font></style>
        </node>
        <node identifier="nb" elementRef="b" xsi:type="Element" x="400" y="0" w="120" h="55"/>
        <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="na" target="nb">
          <style lineWidth="3"><lineColor r="255" g="0" b="0" a="80"/></style>
        </connection>
      </view></diagrams></views>`));
    const { back, doc } = exported();
    const [view] = back.views;
    expect(view!.nodes.find((n) => n.id === 'na')!.style).toEqual({
      fillColor: '#ffffb599',
      lineColor: '#5c5c5c',
      lineWidth: 2,
      fontName: 'Arial',
      fontSize: 11,
      fontStyle: 'bold italic',
      fontColor: '#000080',
    });
    expect(view!.connections[0]!.style).toEqual({ lineColor: '#ff0000cc', lineWidth: 3 });
    // In the schema's order: the line colour first; the alpha only where a colour is not opaque.
    const style = doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'style')[0]!;
    expect(childNames(style)).toEqual(['lineColor', 'fillColor', 'font']);
    expect(style.children[0]!.hasAttribute('a')).toBe(false);
    expect(style.children[1]!.getAttribute('a')).toBe('60');
  });

  it('a look based on a named style, or an element’s own, written as it is drawn: the format has no style to name', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element></elements>
      <relationships><relationship identifier="r" xsi:type="Assignment" source="a" target="b"/></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
        <node identifier="nb" elementRef="b" xsi:type="Element" x="400" y="0" w="120" h="55"/>
        <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="na" target="nb"/>
      </view></diagrams></views>`));
    const views = new OxigraphViewManager(store);
    const apply = (change: { remove: Quad[]; add: Quad[] }) => {
      if (change.remove.length > 0) store.removeQuads(change.remove);
      if (change.add.length > 0) store.addQuads(change.add);
    };
    const set = newStyleSetChange(store, MODEL, 'Standard styles');
    apply(set);
    const strategic = newNamedStyleChange(set.iri, 'Strategic', { fillColor: '#ffd600', lineWidth: 3 });
    apply(strategic);
    const [view] = views.getViews(MODEL);
    const nodes = views.getNodes(view!.iri);
    const nodeA = nodes.find((n) => n.elementIri.endsWith('/a'))!.nodeIri;
    const nodeB = nodes.find((n) => n.elementIri.endsWith('/b'))!;
    views.setAppearance!(view!.iri, nodeA, { lineWidth: 1, basedOn: strategic.iri });
    apply(conceptStyleChange(store, nodeB.elementIri, undefined, { fillColor: '#1b5e20' }));
    views.setAppearance!(view!.iri, nodeB.nodeIri, { basedOn: `${nodeB.elementIri}/style` });
    const link = views.getLinks(view!.iri)[0]!;
    views.setAppearance!(view!.iri, link.linkIri, { basedOn: strategic.iri });
    const { back } = exported();
    const [written] = back.views;
    expect(written!.nodes.find((n) => n.id === 'na')!.style).toEqual({ fillColor: '#ffd600', lineWidth: 1 });
    expect(written!.nodes.find((n) => n.id === 'nb')!.style).toEqual({ fillColor: '#1b5e20' });
    expect(written!.connections[0]!.style).toEqual({ lineWidth: 3 });
  });
});

describe('identifiers (AX-15)', () => {
  it('are the last parts of the IRIs, without a shape’s node- or link-, decoded as the import encoded them', () => {
    expect(identifierOf(`${NS}element/id-web`)).toBe('id-web');
    expect(identifierOf(`${NS}view/v1#node-n%20a`, 'node')).toBe('n a');
    expect(identifierOf(`${NS}view/v1#link-c1`, 'link')).toBe('c1');
    expect(identifierOf(`${NS}element-0b7c`)).toBe('element-0b7c');
  });

  it('are XML identifiers, with id- before one that is not and _ for what one cannot hold; each once in the file', () => {
    const { elements, relationships, views } = managers();
    const actor = elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/3f2a9c`, label: 'Minted' }).value;
    const role = elements.createElement(`${AM3}BusinessRole`, MODEL, { iri: `${NS}element/a%20b`, label: 'Spaced' }).value;
    const same = elements.createElement(`${AM3}BusinessRole`, MODEL, { iri: `${NS}element/x`, label: 'X' }).value;
    relationships.createQualifiedRelationship!({ typeIri: `${AM3}Assignment`, sourceIri: actor, targetIri: role, modelIri: MODEL, iri: `${NS}relationship/x` });
    const view = views.createView('Diagram', undefined, { iri: `${NS}view/x`, label: 'X', modelIri: MODEL }).value;
    views.addElementToView(view, same, { x: 0, y: 0, width: 120, height: 55 }, { iri: `${view}#node-x` });
    const { back } = exported();
    expect(back.elements.map((e) => e.id).sort()).toEqual(['id-3f2a9c', 'id-a_b', 'x']);
    expect(back.relationships.map((r) => [r.id, r.source, r.target])).toEqual([['x-2', 'id-3f2a9c', 'id-a_b']]);
    expect(back.views.map((v) => [v.id, v.nodes.map((n) => n.id)])).toEqual([['x-3', ['x-4']]]);
  });
});

describe('what the format cannot hold (AX-16, AX-17)', () => {
  it('is left out and counted: other types, what ends on them and draws them, shapes, catalogs and matrices, other viewpoints', () => {
    const { elements, relationships, views } = managers();
    const actor = elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/actor`, label: 'Actor' }).value;
    const other = elements.createElement(`${AM4}BusinessActor`, MODEL, { iri: `${NS}element/other`, label: 'Of 4.0' }).value;
    const toOther = relationships.createQualifiedRelationship!({ typeIri: `${AM3}Association`, sourceIri: actor, targetIri: other, modelIri: MODEL, iri: `${NS}relationship/to-other` }).iri;
    // A relationship of a type the format lacks: core's Depends On.
    relationships.createQualifiedRelationship!({ typeIri: `${NAMESPACES.arch}DependsOn`, sourceIri: actor, targetIri: actor, modelIri: MODEL, iri: `${NS}relationship/depends` });
    const view = views.createView('Diagram', 'https://meta.linked.archi/archimate4/viewpoints#LayeredViewpoint', { iri: `${NS}view/main`, label: 'Main', modelIri: MODEL }).value;
    views.addElementToView(view, actor, { x: 0, y: 0, width: 120, height: 55 }, { iri: `${view}#node-n-actor` });
    views.addElementToView(view, other, { x: 300, y: 0, width: 120, height: 55 }, { iri: `${view}#node-n-other` });
    views.addRelationshipToView(view, toOther, undefined, {}, { iri: `${view}#link-to-other` });
    views.addFigure!(view, { kind: 'shape', shapeType: `${NAMESPACES['arch-vis']}Cylinder`, bounds: { x: 0, y: 200, width: 80, height: 80 } }, `${view}#node-cylinder`);
    views.createView('Catalog', undefined, { iri: `${NS}view/catalog`, label: 'Catalog', modelIri: MODEL });
    views.createView('Matrix', undefined, { iri: `${NS}view/matrix`, label: 'Matrix', modelIri: MODEL });

    const { back, report } = exported();
    expect(back.elements.map((e) => e.id)).toEqual(['actor']);
    expect(back.relationships).toEqual([]);
    expect(back.views.map((v) => [v.id, v.viewpoint, v.nodes.map((n) => n.id), v.connections.length])).toEqual([['main', undefined, ['n-actor'], 0]]);
    expect(report.leftOut).toEqual({
      elements: 1,
      relationships: 1,
      specializedElements: 0,
      specializedRelationships: 0,
      relationshipEnds: 1,
      placements: 1,
      lines: 1,
      shapes: 1,
      views: 2,
      viewpoints: 1,
      multiplicities: 0,
    });
    expect(exportMessage(report, 'shop.xml')).toBe(
      'Exported 1 element, 0 relationships and 1 view to shop.xml. Left out: 1 element and 1 relationship of types the exchange format ' +
        'does not have; 1 relationship to what was left out; 1 placement and 1 line of what was left out; 1 shape, which the format ' +
        'does not draw; 2 views that are not diagrams; the viewpoint of 1 view, which the format does not name.',
    );
  });

  it('is said by counts alone when nothing is left out', () => {
    const report = { elementCount: 120, relationshipCount: 340, viewCount: 12, nodeCount: 0, connectionCount: 0, folderCount: 0 };
    const none = {
      elements: 0,
      relationships: 0,
      specializedElements: 0,
      specializedRelationships: 0,
      relationshipEnds: 0,
      placements: 0,
      lines: 0,
      shapes: 0,
      views: 0,
      viewpoints: 0,
      multiplicities: 0,
    };
    expect(exportMessage({ ...report, leftOut: none }, 'shop.xml')).toBe('Exported 120 elements, 340 relationships and 12 views to shop.xml.');
    expect(exportMessage({ ...report, leftOut: { ...none, elements: 3 } }, 'shop.xml')).toBe(
      'Exported 120 elements, 340 relationships and 12 views to shop.xml. Left out: 3 elements of types the exchange format does not have.',
    );
    expect(exportMessage({ ...report, leftOut: { ...none, specializedElements: 1 } }, 'shop.xml')).toBe(
      'Exported 120 elements, 340 relationships and 12 views to shop.xml. Left out: the specialization of 1 element, written as its ArchiMate type.',
    );
    expect(exportMessage({ ...report, leftOut: { ...none, specializedRelationships: 2 } }, 'shop.xml')).toBe(
      'Exported 120 elements, 340 relationships and 12 views to shop.xml. Left out: the specializations of 2 relationships, written as their ' +
        'ArchiMate types.',
    );
  });
});

describe('a concept of a class under one of the format’s types (gap X1)', () => {
  const EX = 'https://example.org/la/custom/';
  const SUBCLASS_OF = NAMESPACES.rdfs + 'subClassOf';
  const RDF_TYPE = NAMESPACES.rdf + 'type';
  const statement = (s: string, p: string, o: string, graph?: string) =>
    DataFactory.quad(nn(s), nn(p), nn(o), graph ? nn(graph) : DEFAULT_GRAPH) as unknown as Quad;

  it('is written as the type nearest above its class, its placements and lines with it, its specialization left out and counted', () => {
    // The model's own specializations, in the model's graph: one under another, one under a type that is under another
    // (Contract, under Business Object), one under a kind of access.
    store.addQuads([
      statement(`${EX}Microservice`, SUBCLASS_OF, `${AM3}ApplicationComponent`),
      statement(`${EX}EdgeService`, SUBCLASS_OF, `${EX}Microservice`),
      statement(`${EX}Agreement`, SUBCLASS_OF, `${AM3}Contract`),
      statement(`${EX}DataFlow`, SUBCLASS_OF, `${AM3}Flow`),
      statement(`${EX}AuditRead`, SUBCLASS_OF, `${AM3}ReadAccess`),
    ]);
    const { elements, relationships, views } = managers();
    const orders = elements.createElement(`${EX}Microservice`, MODEL, { iri: `${NS}element/orders`, label: 'Orders' }).value;
    // Of its specialization and of the type, as a tool writing both types has it.
    const payments = elements.createElement(`${EX}Microservice`, MODEL, { iri: `${NS}element/payments`, label: 'Payments' }).value;
    store.addQuads([statement(payments, RDF_TYPE, `${AM3}ApplicationComponent`)]);
    elements.createElement(`${EX}EdgeService`, MODEL, { iri: `${NS}element/gateway`, label: 'Gateway' });
    elements.createElement(`${EX}Agreement`, MODEL, { iri: `${NS}element/terms`, label: 'Terms' });
    const order = elements.createElement(`${AM3}DataObject`, MODEL, { iri: `${NS}element/order`, label: 'Order' }).value;
    const flow = relationships.createQualifiedRelationship!({ typeIri: `${EX}DataFlow`, sourceIri: orders, targetIri: payments, modelIri: MODEL, iri: `${NS}relationship/flow` }).iri;
    relationships.createQualifiedRelationship!({ typeIri: `${EX}AuditRead`, sourceIri: orders, targetIri: order, modelIri: MODEL, iri: `${NS}relationship/read` });
    const view = views.createView('Diagram', undefined, { iri: `${NS}view/v`, label: 'V', modelIri: MODEL }).value;
    views.addElementToView(view, orders, { x: 0, y: 0, width: 120, height: 55 }, { iri: `${view}#node-n-orders` });
    views.addElementToView(view, payments, { x: 300, y: 0, width: 120, height: 55 }, { iri: `${view}#node-n-payments` });
    views.addRelationshipToView(view, flow, undefined, {}, { iri: `${view}#link-l-flow` });

    const { back, report } = exported();
    expect(back.elements.map((e) => [e.id, e.type])).toEqual([
      ['terms', 'Contract'],
      ['gateway', 'ApplicationComponent'],
      ['orders', 'ApplicationComponent'],
      ['payments', 'ApplicationComponent'],
      ['order', 'DataObject'],
    ]);
    expect(back.relationships.map((r) => [r.id, r.type, r.accessType, r.source, r.target])).toEqual([
      ['read', 'Access', 'Read', 'orders', 'order'],
      ['flow', 'Flow', undefined, 'orders', 'payments'],
    ]);
    expect(back.views[0]!.nodes.map((n) => n.id)).toEqual(['n-orders', 'n-payments']);
    expect(back.views[0]!.connections.map((c) => [c.id, c.relationshipRef])).toEqual([['l-flow', 'flow']]);
    expect(report.leftOut).toMatchObject({ elements: 0, relationships: 0, specializedElements: 4, specializedRelationships: 2, placements: 0, lines: 0 });
    expect(exportMessage(report, 'shop.xml')).toBe(
      'Exported 5 elements, 2 relationships and 1 view to shop.xml. Left out: the specializations of 4 elements and 2 relationships, ' +
        'written as their ArchiMate types.',
    );
  });

  it('is so for a class of a metamodel the model conforms to, in its document’s graph', () => {
    const document = `${EX}onto`;
    const declared = [statement(`${EX}Microservice`, SUBCLASS_OF, `${AM3}ApplicationComponent`, document)];
    store.addQuads(declared);
    try {
      managers().elements.createElement(`${EX}Microservice`, MODEL, { iri: `${NS}element/orders`, label: 'Orders' });
      const { back, report } = exported();
      expect(back.elements.map((e) => [e.id, e.type])).toEqual([['orders', 'ApplicationComponent']]);
      expect([report.leftOut.elements, report.leftOut.specializedElements]).toEqual([0, 1]);
    } finally {
      store.removeQuads(declared);
    }
  });

  it('is not counted where its relationship is left out for an end the format does not hold', () => {
    store.addQuads([statement(`${EX}DataFlow`, SUBCLASS_OF, `${AM3}Flow`)]);
    const { elements, relationships } = managers();
    const a = elements.createElement(`${AM3}ApplicationComponent`, MODEL, { iri: `${NS}element/a`, label: 'A' }).value;
    // Of a type no metamodel loaded has.
    const b = elements.createElement(`${EX}Unknown`, MODEL, { iri: `${NS}element/b`, label: 'B' }).value;
    relationships.createQualifiedRelationship!({ typeIri: `${EX}DataFlow`, sourceIri: a, targetIri: b, modelIri: MODEL, iri: `${NS}relationship/flow` });
    const { back, report } = exported();
    expect(back.relationships).toEqual([]);
    expect(report.leftOut).toMatchObject({ elements: 1, relationshipEnds: 1, specializedRelationships: 0 });
  });
});

describe('what the format’s schema asks', () => {
  it('moves a view drawn left of or above its origin right and down, whole: the format’s coordinates are not negative', () => {
    const { elements, views } = managers();
    const a = elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/a`, label: 'A' }).value;
    const b = elements.createElement(`${AM3}BusinessRole`, MODEL, { iri: `${NS}element/b`, label: 'B' }).value;
    const view = views.createView('Diagram', undefined, { iri: `${NS}view/v`, label: 'V', modelIri: MODEL }).value;
    views.addElementToView(view, a, { x: -50, y: 20, width: 120, height: 55 }, { iri: `${view}#node-na` });
    views.addElementToView(view, b, { x: 200, y: -30, width: 120, height: 55 }, { iri: `${view}#node-nb` });
    const { back } = exported();
    expect(back.views[0]!.nodes.map((n) => [n.id, n.x, n.y])).toEqual([
      ['na', 0, 50],
      ['nb', 250, 0],
    ]);
  });

  it('writes a name for each element but a junction, a group and a location: the type’s, where it has none', () => {
    const { elements } = managers();
    elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/a` });
    elements.createElement(`${AM3}Junction_And`, MODEL, { iri: `${NS}element/j` });
    const { back } = exported();
    expect(back.elements.map((e) => [e.id, e.type, e.name])).toEqual([
      ['a', 'BusinessActor', 'BusinessActor'],
      ['j', 'AndJunction', undefined],
    ]);
  });

  it('writes text XML cannot hold as it is, escaped, leaving out the characters XML has no place for', () => {
    const { elements } = managers();
    elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/a`, label: 'R&D <"team">\u0001 & co' });
    const { back, xml } = exported();
    expect(back.elements[0]!.name).toBe('R&D <"team"> & co');
    expect(xml).toContain('R&amp;D &lt;"team"&gt; &amp; co');
  });
});
