// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { SparqlViewpointManager } from '@linked.archi/kernel/metamodel-manager/viewpoint-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { customPropertiesOf, customPropertyIri, customPropertyValueIri } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { folderEntryIri } from '@linked.archi/kernel/model-manager/folders.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import {
  ALL_KEPT,
  ARCHIMATE_NS,
  applyExchangeModel,
  exchangeRelationshipTypeIri,
  exchangeTypeIri,
  exchangeViewpointIri,
  exchangeViewpointName,
  folderSlug,
  importedMessage,
  exportedDifferentlyMessage,
  notKeptMessage,
  parseArchiMateExchange,
  untitledSegment,
  type ExchangeFolder,
} from '../archimate-importer.js';
import { ARCHIMATE3_EXCHANGE, ARCHIMATE4_EXCHANGE, ARCHIMATE4_NS, listedElementType, listedRelationshipType } from '../exchange-versions.js';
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
      { propertyId: 'pd-owner', name: 'Owner', value: 'Team A', lang: 'en' },
      { propertyId: 'pd-owner', name: 'Owner', value: 'Team B', lang: 'en' },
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

  it('reads a property as the ArchiMate converter reads it: its key, else its definition’s last name; its values, trimmed, the last naming it', () => {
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
    // Its value and its value's language are its last value's, and it has each of its values (AX-35); one with no text
    // has none.
    expect(model.elements[0]!.properties).toEqual([
      { propertyId: 'pd-cost', name: 'Kosten', value: '100,00', lang: 'de', values: [{ value: '100', lang: 'en' }, { value: '100,00', lang: 'de' }] },
      { name: 'Cost center', value: '4711' },
      { propertyId: 'pd-cost', name: 'Kosten' },
      { propertyId: 'pd-none', value: 'x' },
    ]);
    expect(model.notRead).toBeUndefined();
  });

  it('reads each value of a property once, an amount with its unit as the amount in its currency, and counts a value said twice (AX-35)', () => {
    const model = parseArchiMateExchange(`<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
  <elements>
    <element identifier="e" xsi:type="ApplicationComponent">
      <properties>
        <property propertyDefinitionRef="pd-tags"><value>city</value><value xml:lang="en">city</value><value> cargo </value><value>city</value><value xml:lang="EN">city</value><value/></property>
        <property propertyDefinitionRef="pd-tags"><value>one</value><value xml:lang="nl">  </value></property>
        <property propertyDefinitionRef="pd-price"><value><field fieldRef="unit">EUR</field><field fieldRef="value"> 450.50 </field></value></property>
        <property propertyDefinitionRef="pd-price"><value xml:lang="en"><field fieldRef="value">12</field><field fieldRef="unit">USD</field></value><value>about 15</value></property>
        <property propertyDefinitionRef="pd-price"><value><field fieldRef="unit">EUR</field><field fieldRef="value"></field></value></property>
        <property propertyDefinitionRef="pd-weight"><value><field fieldRef="unit">kg</field><field fieldRef="value">14</field></value></property>
      </properties>
    </element>
  </elements>
  <propertyDefinitions>
    <propertyDefinition identifier="pd-tags" type="string"><name>Tags</name></propertyDefinition>
    <propertyDefinition identifier="pd-price" type="currency"><name>Price</name></propertyDefinition>
    <propertyDefinition identifier="pd-weight" type="number"><name>Weight</name></propertyDefinition>
  </propertyDefinitions>
</model>`);
    expect(model.elements[0]!.properties).toEqual([
      // The same text in the same language is one value, whatever the case of the language; in another, or in none, another.
      { propertyId: 'pd-tags', name: 'Tags', value: 'cargo', values: [{ value: 'city' }, { value: 'city', lang: 'en' }, { value: 'cargo' }] },
      // One value that says something is its value: one that says nothing is none.
      { propertyId: 'pd-tags', name: 'Tags', value: 'one' },
      // The unit and the amount of a currency's value, in either order: an amount has no language.
      { propertyId: 'pd-price', name: 'Price', value: '450.50', currency: 'EUR' },
      { propertyId: 'pd-price', name: 'Price', value: 'about 15', values: [{ value: '12', currency: 'USD' }, { value: 'about 15' }] },
      // No amount, and the fields of a definition that is no currency: fields, kept as one text.
      { propertyId: 'pd-price', name: 'Price', value: 'EUR', fields: [{ field: 'unit', value: 'EUR' }, { field: 'value', value: '' }] },
      { propertyId: 'pd-weight', name: 'Weight', value: 'kg, 14', fields: [{ field: 'unit', value: 'kg' }, { field: 'value', value: '14' }] },
    ]);
    expect(model.notRead?.values).toBe(2);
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

  it('reads a switch as XML Schema writes one, `true` or `1`: a directed association, a specialization (AX-23)', () => {
    const directed = (value: string) => parseArchiMateExchange(KINDS.replace('isDirected="true"', `isDirected="${value}"`)).relationships.at(-2)!.isDirected;
    expect([directed('true'), directed('1'), directed('false'), directed('0')]).toEqual([true, true, undefined, undefined]);
    const specialization = (value: string) =>
      parseArchiMateExchange(
        KINDS.replace('</model>', `<profileDefinitions><profileDefinition identifier="p" specialization="${value}"><name>P</name></profileDefinition></profileDefinitions></model>`),
      ).profileDefinitions![0]!.specialization;
    expect([specialization('true'), specialization('1'), specialization('false'), specialization('0')]).toEqual([true, true, undefined, undefined]);
  });

  it('types an access by its kind — Write when the file gives none, the format default — and a directed association', () => {
    const types = parseArchiMateExchange(KINDS).relationships.map((r) => exchangeRelationshipTypeIri(r).replace(AM3, ''));
    expect(types).toEqual(['ReadAccess', 'WriteAccess', 'ReadWriteAccess', 'Access', 'DirectedAssociation', 'Association']);
    // An ontology without the kinds keeps the relationship's own type.
    const [read] = parseArchiMateExchange(KINDS).relationships;
    expect(exchangeRelationshipTypeIri(read, AM3, (iri) => !iri.endsWith('ReadAccess'))).toBe(AM3 + 'Access');
  });
});

describe('parseArchiMateExchange and a view in ArchiMate 2.1’s form (AX-38)', () => {
  const parsed = (views: string) =>
    parseArchiMateExchange(`<?xml version="1.0" encoding="UTF-8"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
        <name xml:lang="en">Shop</name>
        <elements><element identifier="a" xsi:type="BusinessActor"><label xml:lang="en">Clerk</label></element></elements>
        <relationships><relationship identifier="r" source="a" target="a" xsi:type="AssociationRelationship"/></relationships>
        <views>${views}</views>
      </model>`);

  it('reads the views straight in <views> and those in <diagrams>, in the file’s order, each named by its names, else by its labels', () => {
    const model = parsed(`
      <view identifier="v1" viewpoint="Layered"><label xml:lang="en">First</label><label xml:lang="nl">Eerste</label><documentation>Of two.</documentation></view>
      <diagrams>
        <view identifier="v2" xsi:type="Diagram"><name xml:lang="en">Second</name></view>
        <view identifier="v3" xsi:type="Diagram"><name xml:lang="en">Third</name><label xml:lang="en">Not its name</label></view>
      </diagrams>
      <view identifier="v4"><label xml:lang="en"></label><label>Fourth</label></view>
      <view identifier="v5"/>`);
    expect(model.views.map((view) => [view.id, view.name, view.names, view.viewpoint])).toEqual([
      ['v1', 'First', [{ value: 'First', lang: 'en' }, { value: 'Eerste', lang: 'nl' }], 'Layered'],
      ['v2', 'Second', [{ value: 'Second', lang: 'en' }], undefined],
      // A label beside a name is not a name, and is counted.
      ['v3', 'Third', [{ value: 'Third', lang: 'en' }], undefined],
      // A label that says nothing is none: the one that says something is among its names, as a concept's is.
      ['v4', undefined, [{ value: 'Fourth' }], undefined],
      ['v5', undefined, undefined, undefined],
    ]);
    expect(model.views[0]!.documentations).toEqual([{ value: 'Of two.' }]);
    // The file's namespace, which is ArchiMate 2.1's, and the label beside a name: nothing of a view's form.
    expect(model.notRead?.unread).toEqual({ namespace: 1, 'label-beside-name': 1 });
  });

  it('reads what a node and a line refer to in either spelling, and what a node that says no kind is: an element’s, a group, a note', () => {
    const model = parsed(`<view identifier="v"><label>V</label>
        <node identifier="g" x="0" y="0" w="300" h="200" type="group"><label>Group</label>
          <node identifier="n1" elementref="a" x="10" y="30" w="120" h="55"/>
          <node identifier="n2" elementRef="a" x="150" y="30" w="120" h="55"/>
        </node>
        <node identifier="g2" x="0" y="220" w="300" h="100" type="group"/>
        <node identifier="h" x="0" y="340" w="300" h="100"><node identifier="t2" x="10" y="350" w="100" h="40"><label>Inside</label></node></node>
        <node identifier="t" x="320" y="0" w="100" h="40"><label>Note</label></node>
        <node identifier="eg" elementref="a" type="group" x="320" y="60" w="100" h="40"/>
        <node identifier="w" type="widget" x="320" y="120" w="100" h="40"/>
        <node identifier="c" xsi:type="Container" x="320" y="180" w="100" h="40"/>
        <node identifier="l" xsi:type="Label" x="320" y="240" w="100" h="40"><node identifier="x" xsi:type="Element" x="330" y="250" w="20" h="20"/></node>
        <node identifier="o" ElementRef="a" x="320" y="300" w="100" h="40"/>
        <connection identifier="c1" relationshipref="r" source="n1" target="n2"/>
        <connection identifier="c2" relationshipRef="r" source="n2" target="n1"/>
        <connection identifier="c3" source="t" target="n1"/>
        <connection identifier="c4" RelationshipRef="r" source="n1" target="n2"/>
      </view>`);
    const [view] = model.views;
    expect(view!.nodes.map((node) => [node.id, node.kind, node.elementRef, node.parentId])).toEqual([
      // Marked a group, with what it holds: an element's node in either spelling.
      ['g', 'Container', undefined, undefined],
      ['n1', 'Element', 'a', 'g'],
      ['n2', 'Element', 'a', 'g'],
      // Marked a group and holding nothing; not marked one and holding a node, as only a group or an element does.
      ['g2', 'Container', undefined, undefined],
      ['h', 'Container', undefined, undefined],
      // Naming no element and holding nothing: a note, wherever it is.
      ['t2', 'Label', undefined, 'h'],
      ['t', 'Label', undefined, undefined],
      // An element's node is its element's, whatever else it says; a type that is not the format's stays as said.
      ['eg', 'Element', 'a', undefined],
      ['w', 'widget', undefined, undefined],
      // A node that says its kind, as 3.x writes one, is that: a Label that holds a node too (AX-27).
      ['c', 'Container', undefined, undefined],
      ['l', 'Label', undefined, undefined],
      ['x', 'Element', undefined, 'l'],
      // A reference in another case than the format's two is none: the node names no element, and is a note.
      ['o', 'Label', undefined, undefined],
    ]);
    expect(view!.connections.map((line) => [line.id, line.relationshipRef])).toEqual([['c1', 'r'], ['c2', 'r'], ['c3', undefined], ['c4', undefined]]);
    // The two attributes in a case that is not read are counted, by name; the file's namespace is ArchiMate 2.1's.
    expect(model.notRead?.unread).toEqual({ namespace: 1, '<node ElementRef="…">': 1, '<connection RelationshipRef="…">': 1 });
  });
});

const converterFixture = (name: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', 'converters', name), 'utf8');

/** The namespace `archimate-folders.trig` was converted into (`--base https://example.org/la/ --model-id folders`). */
const FOLDERS_NS = 'https://example.org/la/model/folders/';

/**
 * The namespace of `archimate-folder-names.trig`, which the converter made from `archimate-folder-names.xml` before its
 * release 1.5.0, at commit 5efc8e9 (`--base https://example.org/la/ --model-id folder-names`).
 */
const FOLDER_NAMES_NS = 'https://example.org/la/model/folder-names/';

/** A file of the converter's tests imported into a store of its own, as the converter's model: the proprietary type unknown. */
function importFolders(file = 'archimate-folders.xml', ns = FOLDERS_NS): { store: OxigraphRdfStore; report: ReturnType<typeof applyExchangeModel> } {
  const store = new OxigraphRdfStore();
  const report = applyExchangeModel(parseArchiMateExchange(converterFixture(file)), {
    store,
    elements: new OxigraphElementManager(store),
    relationships: new OxigraphRelationshipManager(store),
    views: new OxigraphViewManager(store),
    modelIri: `${ns}model`,
    modelNamespace: ns,
    knownClass: (iri) => !iri.endsWith('SomethingProprietary'),
  });
  return { store, report };
}

describe('parseArchiMateExchange and the file’s folders (AX-9)', () => {
  /** Each folder as `[id, name, members, folders]`. */
  const outline = (folders: readonly ExchangeFolder[] = []): unknown[] =>
    folders.map((f) => [f.id, f.name, f.members, outline(f.folders)]);

  it('reads each item that names nothing as a folder, nested, named by its first label that says something, with what its items name in order', () => {
    expect(outline(parseArchiMateExchange(converterFixture('archimate-folders.xml')).folders)).toEqual([
      [
        'business',
        'Business',
        ['id-service'],
        [
          ['business--actors-roles', 'Actors & Roles', ['id-actor', 'id-role', 'id-actor'], []],
          ['business--processes', 'Processes', [], [['business--processes--checkout-2026', 'Checkout (2026)', ['id-process'], []]]],
          ['business--empty', 'Empty', [], []],
        ],
      ],
      ['application', 'Application', ['id-app', 'id-x', 'id-data'], []],
      // What the item that names the node lists is beside it: the device and, under that, the system software in
      // the node's folder, the folder a folder of it. What the member at the top lists is in no folder, as it is.
      ['technology-physical', 'Technology & Physical', ['id-node', 'id-device', 'id-software'], [['technology-physical--under-an-item', 'Under an item', ['id-artifact'], []]]],
      ['motivation', 'Motivation', ['id-goal'], []],
      // Two folders of one name side by side: two here, one id.
      ['other', 'Other', [], [['other--misc', 'Misc', ['id-data'], []], ['other--misc', 'Misc', ['id-goal'], []]]],
      ['relations', 'Relations', ['id-r1', 'id-r2', 'id-r3'], [['relations--access', 'Access', ['id-r4'], []]]],
      ['views', 'Views', ['id-v1'], [['views--detail-views', 'Detail views', ['id-v2'], []]]],
      // The item with an empty label is a folder with no name, with what is in it (AX-37); the member at the top is in
      // none.
      ['untitled', '', ['id-actor'], [['untitled--inside-an-unnamed-item', 'Inside an unnamed item', ['id-role'], []]]],
    ]);
  });

  it('reads ArchiMate 2.1’s `organization` and `identifierref`, and what is inside an item that names something as beside it', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate" identifier="m">
  <elements><element identifier="e1" xsi:type="BusinessActor" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><label>A</label></element></elements>
  <organization>
    <item>
      <label xml:lang="en">Business</label>
      <item identifierref=" e1 "><item identifierref="e2"><item identifierref="e3"/></item><item><label>Under an item</label><item identifierref="e4"/></item></item>
    </item>
    <item><item><label>Inside an item with no label</label><item identifierref="e1"/></item></item>
  </organization>
</model>`;
    expect(outline(parseArchiMateExchange(xml).folders)).toEqual([
      ['business', 'Business', ['e1', 'e2', 'e3'], [['business--under-an-item', 'Under an item', ['e4'], []]]],
      ['untitled', '', [], [['untitled--inside-an-item-with-no-label', 'Inside an item with no label', ['e1'], []]]],
    ]);
  });

  it('reads what an item that names something lists as listed beside it, to any depth: in the folder that item is in, or in none at the top (AX-9)', () => {
    const told: string[] = [];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" identifier="m">
  <organizations>
    <item>
      <label xml:lang="en">Workshop</label>
      <item identifierRef="bench">
        <item identifierRef="vice"><item identifierRef="jaw"><item identifierRef="screw"/></item></item>
        <item><item identifierRef="oil"/></item>
        <item><label xml:lang="en">Spares</label><item identifierRef="chain"><item identifierRef="link"/></item></item>
      </item>
      <item><item identifierRef="rag"/></item>
    </item>
    <item identifierRef="yard">
      <item identifierRef="gate"><item identifierRef="lock"/></item>
      <item><label xml:lang="en">Outside</label><item identifierRef="rack"/></item>
      <item><item identifierRef="bin"/></item>
    </item>
    <item><item identifierRef="shed"/></item>
  </organizations>
</model>`;
    const model = parseArchiMateExchange(xml);
    expect(outline(model.folders)).toEqual([
      [
        'workshop',
        'Workshop',
        // After the item that lists them, in the file's order, however deep.
        ['bench', 'vice', 'jaw', 'screw'],
        [
          // The folders with no name under the item counted with the folder's own: the one beside it is the second.
          ['workshop--untitled', '', ['oil'], []],
          // A folder under the item reads what it holds as any folder does: an item under one of its own beside that.
          ['workshop--spares', 'Spares', ['chain', 'link'], []],
          ['workshop--untitled-2', '', ['rag'], []],
        ],
      ],
      // Under an item at the top, which is in no folder: its folders at the top, counted with those there.
      ['outside', 'Outside', ['rack'], []],
      ['untitled', '', ['bin'], []],
      ['untitled-2', '', ['shed'], []],
    ]);
    // Each is counted for where the file has it (AX-25): at the top or under an item there, in no folder; under
    // an item in a folder; a folder under an item.
    for (const [why, n] of Object.entries(model.notRead?.unread ?? {})) told.push(`${why} ${n}`);
    expect(told.sort()).toEqual(['entry-outside-folders 3', 'entry-under-entry 4', 'folder-under-entry 4']);
  });

  it('keeps a folder no label of which says anything, with no name, its path its place among those beside it (AX-37)', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" identifier="m">
  <organizations>
    <item>
      <label xml:lang="en"></label>
      <item identifierRef="e1"/>
      <item><item identifierRef="e2"/></item>
    </item>
    <item>
      <label xml:lang="en">Business</label>
      <item><label xml:lang="en"> </label><item identifierRef="e3"/></item>
      <item><label xml:lang="en">Processes</label></item>
      <item identifier="f-loose"><item identifierRef="e4"/></item>
    </item>
    <item><label xml:lang="en">  </label><label xml:lang="nl">Zaken</label><item identifierRef="e5"/></item>
    <item/>
  </organizations>
</model>`;
    const folders = parseArchiMateExchange(xml).folders;
    expect(outline(folders)).toEqual([
      // Every label empty, as some tools write their folders, or none at all, as others do inside a folder.
      ['untitled', '', ['e1'], [['untitled--untitled', '', ['e2'], []]]],
      // Counted among those beside it alone: the second in Business is Business's `untitled-2`.
      ['business', 'Business', [], [['business--untitled', '', ['e3'], []], ['business--processes', 'Processes', [], []], ['business--untitled-2', '', ['e4'], []]]],
      // Named by the first label that says something, in whatever language.
      ['zaken', 'Zaken', ['e5'], []],
      ['untitled-2', '', [], []],
    ]);
    // No name in any language, and the identifier of its item kept (AX-29).
    const loose = folders![1]!.folders[2]!;
    expect([loose.labels, loose.identifier]).toEqual([undefined, 'f-loose']);
    expect(folders![2]!.labels).toEqual([{ value: 'Zaken', lang: 'nl' }]);
    expect([untitledSegment(1), untitledSegment(2), untitledSegment(12)]).toEqual(['untitled', 'untitled-2', 'untitled-12']);
  });

  it('has no folders for a file without them', () => {
    expect(parseArchiMateExchange(EXCHANGE).folders).toBeUndefined();
  });

  // The converter's test of folder names has the same cases, except the last one.
  it.each([
    ['Technology & Physical', 'technology-physical'],
    ['  Checkout (2026) ', 'checkout-2026'],
    ['--Views--', 'views'],
    ['a_b.c', 'a-b-c'],
    ['Métier', 'métier'],
    ['Größe & Gewicht', 'größe-gewicht'],
    ['Πελάτες', 'πελάτες'],
    // In lower case, Σ is ς at the end of a word. Java and JavaScript do not always agree on where a word ends.
    ['ΠΕΛΑΤΗΣ', 'πελατησ'],
    ['ΡΟΛΟΣ-Α', 'ρολοσ-α'],
    ['ΡΟΛΟΣ: Α', 'ρολοσ-α'],
    ['Процеси 2026', 'процеси-2026'],
    ['हिन्दी नाम', 'हिन्दी-नाम'],
    ['注文管理', '注文管理'],
    ['CO₂', 'co₂'],
    // A sign and the invisible character after it, as in many emoji.
    ['\u2699\uFE0F Services', 'services'],
    ['1\uFE0F\u20E3 Strategy', '1-strategy'],
    ['& / ?', ''],
  ])('names a folder as the converter does, with the letters and digits of every script: “%s” is “%s”', (label, path) => {
    expect(folderSlug(label)).toBe(path);
  });

  it('gives a name the same path when an accent is a character of its own', () => {
    expect(folderSlug('Cafe\u0301')).toBe('caf\u00E9');
    // The sign ≠, as one character and as an equals sign with a stroke after it.
    expect([folderSlug('A \u2260 B'), folderSlug('A =\u0338 B')]).toEqual(['a-b', 'a-b']);
  });

  it('keeps no character in a path that an IRI cannot have', () => {
    // RFC 3987, ucschar: the characters beyond ASCII that an IRI's path can have.
    const allowed = (c: number) =>
      (c >= 0xa0 && c <= 0xd7ff) || (c >= 0xf900 && c <= 0xfdcf) || (c >= 0xfdf0 && c <= 0xffef) ||
      (c >= 0x10000 && c <= 0xdffff && (c & 0xffff) <= 0xfffd) || (c >= 0xe1000 && c <= 0xefffd);
    const refused: string[] = [];
    for (let c = 0; c <= 0x10ffff; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue; // Half of a character, which no text has alone.
      for (const kept of folderSlug(`a${String.fromCodePoint(c)}b`)) {
        const code = kept.codePointAt(0)!;
        if (code < 0x80 ? !/[a-z0-9-]/.test(kept) : !allowed(code)) refused.push(c.toString(16));
      }
    }
    expect(refused).toEqual([]);
  });
});

describe('applyExchangeModel and the file’s folders (AX-10)', () => {
  const SCHEMA = NAMESPACES.schema;
  const IS_PART_OF = NAMESPACES.dcterms + 'isPartOf';
  /** A folder's entries as `position member`, the member after the namespace. */
  const entriesOf = (store: OxigraphRdfStore, folder: string) =>
    store
      .getQuads(nn(FOLDERS_NS + folder), nn(SCHEMA + 'itemListElement'), null)
      .map((q) => {
        const entry = q.object as NamedNode;
        const at = store.getQuads(entry, nn(SCHEMA + 'position'), null)[0]!.object;
        const item = store.getQuads(entry, nn(SCHEMA + 'item'), null)[0]!.object.value;
        expect(entry.value).toBe(folderEntryIri(FOLDERS_NS + folder, item));
        expect((at as { datatype: { value: string } }).datatype.value).toBe(NAMESPACES.xsd + 'integer');
        return `${at.value} ${item.slice(FOLDERS_NS.length)}`;
      })
      .sort();
  const folderOf = (store: OxigraphRdfStore, member: string) =>
    store.getQuads(nn(FOLDERS_NS + member), nn(IS_PART_OF), null).map((q) => q.object.value.slice(FOLDERS_NS.length));

  it('writes each folder with its name in its label’s language and its path as plain text, in the folder it is in or the model', () => {
    const { store, report } = importFolders();
    try {
      expect(report.folderCount).toBe(17);
      const folder = nn(`${FOLDERS_NS}folder/business--processes--checkout-2026`);
      const said = Object.fromEntries(
        store.getQuads(folder, null, null).filter((q) => q.predicate.value !== SCHEMA + 'itemListElement').map((q) => [q.predicate.value, q.object]),
      );
      expect(Object.keys(said).sort()).toEqual(
        [NAMESPACES.rdf + 'type', SCHEMA + 'name', NAMESPACES.skos + 'notation', IS_PART_OF].sort(),
      );
      expect(said[NAMESPACES.rdf + 'type']!.value).toBe(NAMESPACES.arch + 'Folder');
      expect(said[SCHEMA + 'name']).toMatchObject({ termType: 'Literal', value: 'Checkout (2026)', language: 'en' });
      expect(said[NAMESPACES.skos + 'notation']).toMatchObject({ value: 'business--processes--checkout-2026', language: '' });
      expect(said[IS_PART_OF]!.value).toBe(`${FOLDERS_NS}folder/business--processes`);
      expect(folderOf(store, 'folder/business')).toEqual(['model']);
      // In the store's default graph, as all model data: the graph it is saved in is the model's (KD-24).
      expect(store.getQuads(folder, null, null).every((q) => q.graph.termType === 'DefaultGraph')).toBe(true);
    } finally {
      store.dispose();
    }
  });

  it('lists what a folder holds from 1, its folders first, each once at its first place; nothing in an empty folder', () => {
    const { store } = importFolders();
    try {
      expect(entriesOf(store, 'folder/business')).toEqual([
        '1 folder/business--actors-roles',
        '2 folder/business--processes',
        '3 folder/business--empty',
        '4 element/id-service',
      ]);
      expect(entriesOf(store, 'folder/business--actors-roles')).toEqual(['1 element/id-actor', '2 element/id-role']);
      expect(entriesOf(store, 'folder/relations')).toEqual([
        '1 folder/relations--access',
        '2 relationship/id-r1',
        '3 relationship/id-r2',
        '4 relationship/id-r3',
      ]);
      expect(entriesOf(store, 'folder/views')).toEqual(['1 folder/views--detail-views', '2 view/id-v1']);
      expect(entriesOf(store, 'folder/business--empty')).toEqual([]);
    } finally {
      store.dispose();
    }
  });

  it('puts each concept and view in the last folder that names it, listed in each; two folders named alike are one', () => {
    const { store } = importFolders();
    try {
      expect(entriesOf(store, 'folder/application')).toContain('3 element/id-data');
      expect(entriesOf(store, 'folder/other--misc')).toEqual(['1 element/id-data', '1 element/id-goal']);
      expect(folderOf(store, 'element/id-data')).toEqual(['folder/other--misc']);
      expect(folderOf(store, 'element/id-goal')).toEqual(['folder/other--misc']);
      expect(store.getQuads(nn(`${FOLDERS_NS}folder/other--misc`), nn(SCHEMA + 'name'), null).map((q) => q.object.value)).toEqual(['Misc']);
      expect(folderOf(store, 'relationship/id-r4')).toEqual(['folder/relations--access']);
      expect(folderOf(store, 'view/id-v2')).toEqual(['folder/views--detail-views']);
      // The member at the top of the file's folders is in the folder that names it, not at the top.
      expect(folderOf(store, 'element/id-node')).toEqual(['folder/technology-physical']);
    } finally {
      store.dispose();
    }
  });

  it('puts what an item that names something lists beside it: in the folder that item is in, a folder a folder of it, and in none under the member at the top', () => {
    const { store, report } = importFolders();
    try {
      // The item that names the node in *Technology & Physical* lists a device, which lists system software, and a folder.
      expect(entriesOf(store, 'folder/technology-physical')).toEqual([
        '1 folder/technology-physical--under-an-item',
        '2 element/id-node',
        '3 element/id-device',
        '4 element/id-software',
      ]);
      expect(folderOf(store, 'element/id-device')).toEqual(['folder/technology-physical']);
      expect(folderOf(store, 'element/id-software')).toEqual(['folder/technology-physical']);
      expect(folderOf(store, 'folder/technology-physical--under-an-item')).toEqual(['folder/technology-physical']);
      expect(entriesOf(store, 'folder/technology-physical--under-an-item')).toEqual(['1 element/id-artifact']);
      expect(folderOf(store, 'element/id-artifact')).toEqual(['folder/technology-physical--under-an-item']);
      // Under the member at the top, which is in no folder there: imported, and in none.
      expect(store.getQuads(nn(`${FOLDERS_NS}element/id-facility`), nn(NAMESPACES.rdf + 'type'), null)).not.toEqual([]);
      expect(folderOf(store, 'element/id-facility')).toEqual([]);
      // Nothing of it is under *Not kept*: each is kept, and said for what an export writes another way (AX-25).
      expect(report.notKept.unread).toEqual({ 'entry-outside-folders': 2, 'entry-under-entry': 2, 'folder-under-entry': 1, 'entry-listed-twice': 1, 'entry-of-not-imported': 1, 'folder-named-as-another': 1 });
      expect(exportedDifferentlyMessage(report.notKept)).toBe(
        'Kept, but exported differently:\n' +
          '• 1 folder named as another beside it (kept as one with the first of its name)\n' +
          '• 2 elements, relationships or views listed outside any folder (they are in no folder, and an export lists only what a folder holds)\n' +
          '• 2 elements, relationships or views listed under another (they are in the folder that one is in, where an export lists them)\n' +
          '• 1 folder listed under an element, a relationship or a view (kept beside that one, where an export writes it)\n' +
          '• 1 element, relationship or view listed twice in a folder (listed once)',
      );
    } finally {
      store.dispose();
    }
  });

  it('writes a folder with no name as it writes any other, with no name, its path its notation and the end of its IRI (AX-37)', () => {
    const { store } = importFolders();
    try {
      const said = store
        .getQuads(nn(`${FOLDERS_NS}folder/untitled`), null, null)
        .filter((q) => q.predicate.value !== SCHEMA + 'itemListElement')
        .map((q) => `${q.predicate.value} ${q.object.value}`);
      expect(said.sort()).toEqual(
        [`${NAMESPACES.rdf}type ${NAMESPACES.arch}Folder`, `${NAMESPACES.skos}notation untitled`, `${IS_PART_OF} ${FOLDERS_NS}model`].sort(),
      );
      expect(entriesOf(store, 'folder/untitled')).toEqual(['1 folder/untitled--inside-an-unnamed-item', '2 element/id-actor']);
      expect(folderOf(store, 'folder/untitled--inside-an-unnamed-item')).toEqual(['folder/untitled']);
      // What it holds is in it, each in the last folder that names it.
      expect(folderOf(store, 'element/id-actor')).toEqual(['folder/untitled']);
      expect(folderOf(store, 'element/id-role')).toEqual(['folder/untitled--inside-an-unnamed-item']);
    } finally {
      store.dispose();
    }
  });

  it('lists nothing it did not import, and keeps the place of what it left out', () => {
    const { store, report } = importFolders();
    try {
      expect(report.unrecognizedTypes).toEqual(['SomethingProprietary']);
      expect(entriesOf(store, 'folder/application')).toEqual(['1 element/id-app', '3 element/id-data']);
      expect(store.getQuads(nn(`${FOLDERS_NS}element/id-x`), null, null)).toEqual([]);
      expect(store.getQuads(null, null, nn(`${FOLDERS_NS}element/id-x`))).toEqual([]);
    } finally {
      store.dispose();
    }
  });
});

describe('applyExchangeModel and the ArchiMate converter', () => {
  it('gives an exchange file’s properties the pairs the converter gives them — the same IRIs, saying the same', async () => {
    const fixture = (name: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', 'converters', name), 'utf8');
    const SCHEMA = NAMESPACES.schema;
    // What says what, pair by pair: its concept, its IRI, its propertyID, name and value — the value in its language,
    // which is part of what names the pair (AX-35).
    const pairsIn = (quads: readonly Quad[]) => {
      const said = (t: Quad['object'] | undefined) => (t && (t as { language?: string }).language ? `${t.value}@${(t as { language?: string }).language}` : t?.value);
      const objectOf = (s: string, p: string) => said(quads.find((q) => q.subject.value === s && q.predicate.value === p)?.object);
      return quads
        .filter((q) => q.predicate.value === `${SCHEMA}additionalProperty`)
        .map((q) => [q.subject.value, q.object.value, ...['propertyID', 'name', 'value'].map((p) => objectOf(q.object.value, SCHEMA + p))].join(' | '))
        .sort();
    };
    const converted = pairsIn(new Parser({ format: 'application/trig' }).parse(fixture('archimate-payment-platform.trig')) as unknown as Quad[]);
    expect(converted).toHaveLength(12);
    // The file writes each value in English.
    expect(converted.every((pair) => pair.endsWith('@en'))).toBe(true);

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

  const RDF_TYPE = NAMESPACES.rdf + 'type';
  const IS_PART_OF = NAMESPACES.dcterms + 'isPartOf';
  // Every statement about a folder or one of its entries, and every concept's and view's place in a folder. The
  // converter writes a position as an `xsd:int`, which la-gram's store, Oxigraph, reads as the `xsd:integer` it is,
  // and which la-gram writes.
  const foldersIn = (quads: readonly Quad[]) => {
    const folders = new Set(quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === NAMESPACES.arch + 'Folder').map((q) => q.subject.value));
    const entries = new Set(
      quads.filter((q) => folders.has(q.subject.value) && q.predicate.value === NAMESPACES.schema + 'itemListElement').map((q) => q.object.value),
    );
    const term = (t: Quad['object']) => {
      if (t.termType !== 'Literal') return `<${t.value}>`;
      const datatype = t.datatype.value === NAMESPACES.xsd + 'int' ? NAMESPACES.xsd + 'integer' : t.datatype.value;
      return t.language ? `"${t.value}"@${t.language}` : `"${t.value}"^^<${datatype}>`;
    };
    return quads
      .filter((q) => folders.has(q.subject.value) || entries.has(q.subject.value) || (q.predicate.value === IS_PART_OF && folders.has(q.object.value)))
      .map((q) => `<${q.subject.value}> <${q.predicate.value}> ${term(q.object)}`)
      .sort();
  };

  it('writes an exchange file’s folders as the converter writes them — the same IRIs, saying the same (AX-10)', () => {
    const converted = foldersIn(new Parser({ format: 'application/trig' }).parse(converterFixture('archimate-folders.trig')) as unknown as Quad[]);
    // 16 folders of 4 statements, one of them with a second name, and one with no name of 3; 31 entries of 4; and 18
    // concepts and views in a folder.
    expect(converted).toHaveLength(210);
    // What la-gram leaves out: the element of a type the ontology lacks, which it does not import, and its entry.
    const proprietary = `${FOLDERS_NS}element/id-x`;
    const left = [`<${proprietary}>`, `<${folderEntryIri(`${FOLDERS_NS}folder/application`, proprietary)}>`];
    const expected = converted.filter((line) => !left.some((iri) => line.includes(iri)));
    expect(converted.length - expected.length).toBe(5);

    const { store } = importFolders();
    try {
      expect(foldersIn(store.getQuads(null, null, null))).toEqual(expected);
    } finally {
      store.dispose();
    }
  });

  it('gives folders named in other scripts the IRIs the converter gives them, and keeps those side by side apart', () => {
    const { store, report } = importFolders('archimate-folder-names.xml', FOLDER_NAMES_NS);
    try {
      const imported = foldersIn(store.getQuads(null, null, null));
      expect(imported).toEqual(foldersIn(new Parser({ format: 'application/trig' }).parse(converterFixture('archimate-folder-names.trig')) as unknown as Quad[]));
      const paths = store.getQuads(null, nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.arch + 'Folder')).map((q) => q.subject.value.slice(`${FOLDER_NAMES_NS}folder/`.length));
      expect(paths.sort()).toEqual(
        ['geschäft', 'geschäft--kunden-märkte', 'πελάτες', 'προμηθευτές', 'процеси-2026', 'роли-2026', '注文管理', 'caf\u00E9', '葛飾区', 'technology-physical'].sort(),
      );
      expect(report.folderCount).toBe(10);
      expect(report.notKept.unread).toEqual({});
    } finally {
      store.dispose();
    }
  });

  it('says in words what the converter says, each text in its language, identifies each thing alike, and draws the same figures and line ends (AX-23, AX-22, AX-27, AX-29)', () => {
    const fixture = (name: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', 'converters', name), 'utf8');
    // The namespace `archimate-texts.trig` was converted into (`--base https://example.org/la/ --model-id texts`), by
    // the converters' release 1.4.0, which reads each name in its language, a folder's label's language,
    // given ends, the identifiers the file gives, and each value of a property in its language (AX-35).
    const TEXTS_NS = 'https://example.org/la/model/texts/';
    const { skos: SKOS, schema: SCHEMA, rdf: RDF, 'arch-vis': VIS } = NAMESPACES;
    const text = (t: Quad['object']) => ((t as { language?: string }).language ? `"${t.value}"@${(t as { language?: string }).language}` : `"${t.value}"`);
    const local = (iri: string) => iri.slice(TEXTS_NS.length);
    // Every name and documentation, a folder's name, a figure's and a line's text: what says it, how, and the text.
    // A property definition is left out: la-gram keeps one as a property of the model, which the converter does not write.
    const wordsIn = (quads: readonly Quad[]) =>
      quads
        .filter((q) => [SKOS + 'prefLabel', SKOS + 'definition', SCHEMA + 'name'].includes(q.predicate.value) && q.subject.value.startsWith(TEXTS_NS))
        .filter((q) => !local(q.subject.value).startsWith('model/attribute/') && !local(q.subject.value).includes('/property/'))
        .map((q) => `${local(q.subject.value)} ${q.predicate.value.replace(/^.*[#/]/, '')} ${text(q.object)}`)
        .sort();
    // Each figure, by its node: a group or a note.
    const figuresIn = (quads: readonly Quad[]) =>
      quads
        .filter((q) => q.predicate.value === RDF + 'type' && [VIS + 'ContainerNode', VIS + 'LabelNode'].includes(q.object.value))
        .map((q) => `${local(q.subject.value)} ${q.object.value.slice(VIS.length)}`)
        .sort();
    // What is drawn in what.
    const nestingIn = (quads: readonly Quad[]) =>
      quads.filter((q) => q.predicate.value === VIS + 'inNode').map((q) => `${local(q.subject.value)} in ${local(q.object.value)}`).sort();
    // The model's own properties, pair by pair.
    const pairsIn = (quads: readonly Quad[]) => {
      const objectOf = (s: string, p: string) => {
        const said = quads.find((q) => q.subject.value === s && q.predicate.value === p)?.object;
        return said && text(said).replace(/^"(.*)"/, '$1');
      };
      return quads
        .filter((q) => q.predicate.value === `${SCHEMA}additionalProperty`)
        .map((q) => [local(q.subject.value), local(q.object.value), ...['propertyID', 'name', 'value'].map((p) => objectOf(q.object.value, SCHEMA + p))].join(' | '))
        .sort();
    };
    const routesIn = (quads: readonly Quad[]) => {
      const objectOf = (s: string, p: string) => quads.find((q) => q.subject.value === s && q.predicate.value === p)?.object.value;
      const routes: Record<string, string[]> = {};
      for (const link of quads.filter((q) => q.predicate.value === RDF + 'type' && q.object.value === VIS + 'Link').map((q) => q.subject.value).sort()) {
        const points: string[] = [];
        for (let cell = objectOf(link, VIS + 'points'); cell && cell !== RDF + 'nil'; cell = objectOf(cell, RDF + 'rest')) {
          const point = objectOf(cell, RDF + 'first')!;
          points.push(`${Number(objectOf(point, VIS + 'point-x'))},${Number(objectOf(point, VIS + 'point-y'))}`);
        }
        routes[link.slice(link.indexOf('#link-') + '#link-'.length)] = points;
      }
      return routes;
    };
    // What identifies each thing as its file did: each `dcterms:identifier`, and nothing else (AX-29).
    const saidBy = (quads: readonly Quad[], predicate: string) =>
      quads
        .filter((q) => q.predicate.value === predicate)
        .map((q) => `${local(q.subject.value)} ${q.object.value}`)
        .sort();
    const identifiersIn = (quads: readonly Quad[]) => saidBy(quads, NAMESPACES.dcterms + 'identifier');
    const notationsIn = (quads: readonly Quad[]) => saidBy(quads, SKOS + 'notation');
    const converted = new Parser({ format: 'application/trig' }).parse(fixture('archimate-texts.trig')) as unknown as Quad[];
    expect(identifiersIn(converted)).toEqual([
      'element/id-bicycle id-bicycle',
      'element/id-desk id-desk',
      'element/id-mechanic id-mechanic',
      // A folder's own, where its item has one: *Views* has none.
      'folder/bedrijf id-f-business',
      'folder/bedrijf--people id-f-people',
      // The file's identifier, not the id it was converted with.
      'model id-texts',
      'relationship/id-r-helps id-r-helps',
      'relationship/id-r-uses id-r-uses',
      'view/id-v-office id-v-office',
      // Each line and each node drawn.
      'view/id-v-office#link-id-c-helps id-c-helps',
      'view/id-v-office#link-id-c-note id-c-note',
      'view/id-v-office#link-id-c-uses id-c-uses',
      'view/id-v-office#node-id-n-bicycle id-n-bicycle',
      'view/id-v-office#node-id-n-box id-n-box',
      'view/id-v-office#node-id-n-desk id-n-desk',
      'view/id-v-office#node-id-n-group id-n-group',
      'view/id-v-office#node-id-n-mechanic id-n-mechanic',
      'view/id-v-office#node-id-n-note id-n-note',
    ]);
    // A notation is no identifier of the file's: a folder's path, which names its IRI, and the id the model was
    // converted with, which names the model's.
    expect(notationsIn(converted)).toEqual(['folder/bedrijf bedrijf', 'folder/bedrijf--people bedrijf--people', 'folder/views views', 'model texts']);
    expect(wordsIn(converted)).toEqual([
      // No name for the element whose name says nothing, nor for the relationship whose name does.
      'element/id-bicycle definition "Has no name of its own."@en',
      'element/id-desk definition "Geeft de fietsen uit."@nl',
      'element/id-desk definition "Hands out the bicycles."@en',
      // Once a language, the first: not "Counter".
      'element/id-desk prefLabel "Balie"@nl',
      'element/id-desk prefLabel "Front desk"@en',
      // A name with no language, and no second name in the language it is then in.
      'element/id-mechanic prefLabel "Mechanic"@en',
      // A folder has a name for each of its labels, in its language, the first naming its path (AX-33); one whose
      // label says none, in none.
      'folder/bedrijf name "Bedrijf"@nl',
      'folder/bedrijf name "Business"@en',
      'folder/bedrijf--people name "People"@en',
      'folder/views name "Views"',
      'model definition "Waar de verhuur op draait."@nl',
      'model definition "What the rental shop runs on."@en',
      'model prefLabel "Bicycle rental"@en',
      'model prefLabel "Fietsverhuur"@nl',
      'relationship/id-r-uses prefLabel "repairs"@en',
      'relationship/id-r-uses prefLabel "repareert"@nl',
      'view/id-v-office definition "Wie wat doet aan de balie."@nl',
      'view/id-v-office prefLabel "Balie"@nl',
      'view/id-v-office prefLabel "Front office"@en',
      // A line that draws no relationship, a group and a note: the first label of each.
      'view/id-v-office#link-id-c-note prefLabel "in het seizoen"@nl',
      'view/id-v-office#node-id-n-box prefLabel "Front office"@en',
      'view/id-v-office#node-id-n-group prefLabel "Werkplaats"@nl',
      'view/id-v-office#node-id-n-note prefLabel "Only in season"@en',
    ]);
    // The Label that holds a node is a group.
    expect(figuresIn(converted)).toEqual([
      'view/id-v-office#node-id-n-box ContainerNode',
      'view/id-v-office#node-id-n-group ContainerNode',
      'view/id-v-office#node-id-n-note LabelNode',
    ]);
    expect(nestingIn(converted)).toEqual([
      'view/id-v-office#node-id-n-bicycle in view/id-v-office#node-id-n-group',
      'view/id-v-office#node-id-n-desk in view/id-v-office#node-id-n-box',
      'view/id-v-office#node-id-n-mechanic in view/id-v-office#node-id-n-group',
    ]);
    expect(pairsIn(converted)).toHaveLength(1);
    // An end the file gives is that end; the other is worked out.
    expect(routesIn(converted)).toEqual({
      'id-c-helps': ['160,70', '300,70', '520,70'],
      // Its start worked out, toward the middle of what the note and the box share; its end as given.
      'id-c-note': ['580,360', '560,275'],
      'id-c-uses': ['600,115', '600,220'],
    });

    const imported = new OxigraphRdfStore();
    try {
      const report = applyExchangeModel(parseArchiMateExchange(fixture('archimate-texts.xml')), {
        store: imported,
        elements: new OxigraphElementManager(imported),
        relationships: new OxigraphRelationshipManager(imported),
        views: new OxigraphViewManager(imported),
        modelIri: `${TEXTS_NS}model`,
        modelNamespace: TEXTS_NS,
      });
      const quads = imported.getQuads(null, null, null);
      expect(wordsIn(quads)).toEqual(wordsIn(converted));
      // A property definition is a resource of the model's here, with its identifier; the converter keeps one on each
      // pair that names it, and writes no resource for it.
      const ofDefinitions = (line: string) => line.startsWith('model/attribute/');
      expect(identifiersIn(quads).filter(ofDefinitions)).toEqual(['model/attribute/id-owner id-owner']);
      expect(identifiersIn(quads).filter((line) => !ofDefinitions(line))).toEqual(identifiersIn(converted));
      // The import is given the model's IRI, and no id to note beside it.
      expect(notationsIn(quads)).toEqual(notationsIn(converted).filter((line) => !line.startsWith('model ')));
      expect(figuresIn(quads)).toEqual(figuresIn(converted));
      expect(nestingIn(quads)).toEqual(nestingIn(converted));
      expect(pairsIn(quads)).toEqual(pairsIn(converted));
      expect(routesIn(quads)).toEqual(routesIn(converted));
      // What neither keeps, which la-gram says: the labels beyond a figure's and a line's first, and a name said a
      // second time in one language. Both keep the language of a property's value (AX-35). And what both keep another
      // way than the file has it, said apart: the note that holds nodes, a group.
      expect(notKeptMessage(report.notKept)).toBe(
        'Not kept:\n• 4 labels where a group, a note or a line has several (its first is kept)\n' +
          '• 2 names beyond the first in one language (the first is kept)',
      );
      expect(exportedDifferentlyMessage(report.notKept)).toBe('Kept, but exported differently: 1 note that holds other nodes (read as a group).');
    } finally {
      imported.dispose();
    }
  });

  it('reads a file in ArchiMate 2.1’s form as the converter reads it — its views, their names and viewpoints, what is drawn where and in what, its groups and its note, each look and each route (AX-38)', () => {
    // The namespace `archimate-2-1-views.trig` was converted into (`--base https://example.org/la/ --model-id views-2-1`),
    // by the converters' 1.5.0 in the making, at commit dd48b57 (a 2.1 view's groups and notes, a fill colour written
    // in a node and a viewpoint ArchiMate 3.2 does not have read).
    const VIEWS_NS = 'https://example.org/la/model/views-2-1/';
    const { skos: SKOS, schema: SCHEMA, rdf: RDF, arch: ARCH, dcterms: DCTERMS, 'arch-vis': VIS } = NAMESPACES;
    const local = (iri: string) => (iri.startsWith(VIEWS_NS) ? iri.slice(VIEWS_NS.length) : iri);
    const said = (t: Quad['object']) => (t.termType !== 'Literal' ? local(t.value) : (t as { language?: string }).language ? `"${t.value}"@${(t as { language?: string }).language}` : `"${Number.isNaN(Number(t.value)) ? t.value : Number(t.value)}"`);
    /** Every statement of the model's with one of `predicates`, as a line: what says it, how, and what. */
    const saying = (quads: readonly Quad[], ...predicates: string[]) =>
      quads
        .filter((q) => predicates.includes(q.predicate.value) && q.subject.value.startsWith(VIEWS_NS))
        .map((q) => `${local(q.subject.value)} ${q.predicate.value.replace(/^.*[#/]/, '')} ${said(q.object)}`)
        .sort();
    // Each name and documentation, a folder's name, a figure's and a line's text; what identifies each thing.
    const wordsIn = (quads: readonly Quad[]) => saying(quads, SKOS + 'prefLabel', SKOS + 'definition', SCHEMA + 'name');
    const identifiersIn = (quads: readonly Quad[]) => saying(quads, DCTERMS + 'identifier');
    // The views, what each conforms to, what is in each, and each view's folder.
    const viewsIn = (quads: readonly Quad[]) => {
      const views = new Set(quads.filter((q) => q.predicate.value === RDF + 'type' && q.object.value === ARCH + 'Diagram').map((q) => q.subject.value));
      return [
        ...saying(quads, ARCH + 'viewConformsToViewpoint', ARCH + 'inView'),
        ...saying(quads.filter((q) => views.has(q.subject.value) && q.object.value.includes('/folder/')), DCTERMS + 'isPartOf'),
        ...[...views].map((view) => `${local(view)} a Diagram`).sort(),
      ];
    };
    // What is drawn: each shape's and each line's view, what it draws, where it is, what it is in and what it joins.
    const drawnIn = (quads: readonly Quad[]) =>
      saying(quads, VIS + 'view', VIS + 'archElement', VIS + 'archRelationship', VIS + 'bounds-x', VIS + 'bounds-y', VIS + 'bounds-w', VIS + 'bounds-h', VIS + 'inNode', VIS + 'source', VIS + 'target');
    // Each look, by what has it: the style is named by its owner in both, so its own statements are told by that.
    const looksIn = (quads: readonly Quad[]) => {
      const owner = new Map(quads.filter((q) => q.predicate.value === VIS + 'style').map((q) => [q.object.value, q.subject.value]));
      return quads
        .filter((q) => owner.has(q.subject.value) && q.predicate.value !== RDF + 'type')
        .map((q) => `${local(owner.get(q.subject.value)!)} ${q.predicate.value.slice(VIS.length)} ${said(q.object)}`)
        .sort();
    };
    const routesIn = (quads: readonly Quad[]) => {
      const objectOf = (s: string, p: string) => quads.find((q) => q.subject.value === s && q.predicate.value === p)?.object.value;
      const routes: Record<string, string[]> = {};
      for (const link of quads.filter((q) => q.predicate.value === RDF + 'type' && q.object.value === VIS + 'Link').map((q) => q.subject.value).sort()) {
        const points: string[] = [];
        for (let cell = objectOf(link, VIS + 'points'); cell && cell !== RDF + 'nil'; cell = objectOf(cell, RDF + 'rest')) {
          const point = objectOf(cell, RDF + 'first')!;
          points.push(`${Number(objectOf(point, VIS + 'point-x'))},${Number(objectOf(point, VIS + 'point-y'))}`);
        }
        routes[link.slice(link.indexOf('#link-') + '#link-'.length)] = points;
      }
      return routes;
    };
    // What each shape is.
    const kindsIn = (quads: readonly Quad[]) =>
      quads
        .filter((q) => q.predicate.value === RDF + 'type' && q.object.value.startsWith(VIS) && q.object.value !== VIS + 'Style' && q.subject.value.includes('#node-'))
        .map((q) => `${local(q.subject.value)} ${q.object.value.slice(VIS.length)}`)
        .sort();

    const converted = new Parser({ format: 'application/trig' }).parse(converterFixture('archimate-2-1-views.trig')) as unknown as Quad[];
    // The converter reads both views, straight in <views>: each named by its labels, the first conforming to the
    // viewpoint it names, the second to one of the model's own — *Introductory* is ArchiMate 2.1's, and no viewpoint
    // of ArchiMate 3.2.
    expect(viewsIn(converted)).toEqual([
      'element/id-booking inView view/id-v-shop',
      'element/id-desk inView view/id-v-shop',
      'element/id-hosting inView view/id-v-shop',
      'element/id-mechanic inView view/id-v-shop',
      'element/id-planner inView view/id-v-shop',
      'relationship/id-r-books inView view/id-v-shop',
      'relationship/id-r-helps inView view/id-v-shop',
      'relationship/id-r-realises inView view/id-v-shop',
      'view/id-v-empty viewConformsToViewpoint viewpoint/IntroductoryViewpoint',
      `view/id-v-shop viewConformsToViewpoint ${exchangeViewpointIri('Layered')}`,
      'view/id-v-empty isPartOf folder/views',
      'view/id-v-shop isPartOf folder/views',
      'view/id-v-empty a Diagram',
      'view/id-v-shop a Diagram',
    ]);
    expect(wordsIn(converted).filter((line) => line.startsWith('view/'))).toEqual([
      'view/id-v-empty prefLabel "Nothing yet"@en',
      'view/id-v-shop definition "Who uses what."@en',
      'view/id-v-shop prefLabel "De winkel"@nl',
      'view/id-v-shop prefLabel "The shop"@en',
      'view/id-v-shop#link-id-c-note prefLabel "in summer"@en',
      'view/id-v-shop#node-id-n-front prefLabel "Front office"@en',
      'view/id-v-shop#node-id-n-note prefLabel "Only in season"@en',
      'view/id-v-shop#node-id-n-systems prefLabel "Systems"@en',
    ]);
    // The model's own viewpoint, named as ArchiMate 2.1 lists it and saying nothing else.
    expect(wordsIn(converted).filter((line) => line.startsWith('viewpoint/'))).toEqual(['viewpoint/IntroductoryViewpoint prefLabel "Introductory"@en']);
    expect(converted.filter((q) => q.subject.value === `${VIEWS_NS}viewpoint/IntroductoryViewpoint`).map((q) => q.predicate.value).sort()).toEqual([RDF + 'type', SKOS + 'prefLabel']);
    // A node that says no kind is read by what it names and holds: the one marked a group (`type="group"`) and the
    // one that holds nodes are groups, the other that names no element a note.
    expect(kindsIn(converted)).toEqual([
      'view/id-v-shop#node-id-n-booking ArchNode',
      'view/id-v-shop#node-id-n-desk ArchNode',
      'view/id-v-shop#node-id-n-front ContainerNode',
      'view/id-v-shop#node-id-n-hosting ArchNode',
      'view/id-v-shop#node-id-n-mechanic ArchNode',
      'view/id-v-shop#node-id-n-note LabelNode',
      'view/id-v-shop#node-id-n-planner ArchNode',
      'view/id-v-shop#node-id-n-systems ContainerNode',
    ]);
    expect(routesIn(converted)).toEqual({
      'id-c-books': ['60,240', '60,180', '60,115'],
      'id-c-helps': ['160,87', '280,87'],
      'id-c-note': ['480,87', '400,87'],
      'id-c-realises': ['100,360', '100,295'],
    });
    // The mechanic's fill is written straight in its node, with no <style> around it.
    expect(looksIn(converted)).toEqual([
      'view/id-v-shop#link-id-c-books lineColor "#0000ff"',
      'view/id-v-shop#link-id-c-books lineWidth "2"',
      'view/id-v-shop#node-id-n-desk fillColor "#ffffb5"',
      'view/id-v-shop#node-id-n-desk lineColor "#5c5c5c"',
      'view/id-v-shop#node-id-n-mechanic fillColor "#b5ffff"',
    ]);
    // Eight shapes and four lines, each in its view: five of an element with what they draw, three lines of a
    // relationship; four bounds a shape; five shapes in another; a source and a target a line. And an identifier for
    // the model, each of its five elements, four relationships and two views, and each shape and line.
    expect(drawnIn(converted)).toHaveLength(12 + 5 + 3 + 8 * 4 + 5 + 4 + 4);
    expect(identifiersIn(converted)).toHaveLength(1 + 5 + 4 + 2 + 8 + 4);

    const imported = new OxigraphRdfStore();
    try {
      const report = applyExchangeModel(parseArchiMateExchange(converterFixture('archimate-2-1-views.xml')), {
        store: imported,
        elements: new OxigraphElementManager(imported),
        relationships: new OxigraphRelationshipManager(imported),
        views: new OxigraphViewManager(imported),
        modelIri: `${VIEWS_NS}model`,
        modelNamespace: VIEWS_NS,
      });
      const quads = imported.getQuads(null, null, null);
      expect([report.viewCount, report.nodeCount, report.figureCount, report.connectionCount, report.skippedNodes]).toEqual([2, 5, 3, 4, 0]);
      expect(viewsIn(quads)).toEqual(viewsIn(converted));
      expect(wordsIn(quads)).toEqual(wordsIn(converted));
      expect(identifiersIn(quads)).toEqual(identifiersIn(converted));
      expect(drawnIn(quads)).toEqual(drawnIn(converted));
      expect(looksIn(quads)).toEqual(looksIn(converted));
      expect(routesIn(quads)).toEqual(routesIn(converted));
      // Each shape is what the converter makes it: the groups and the note are figures in both.
      expect(kindsIn(quads)).toEqual(kindsIn(converted));
      // The model's own viewpoint says here what it says there, and no more.
      const ownViewpoint = (all: readonly Quad[]) => saying(all.filter((q) => q.subject.value === `${VIEWS_NS}viewpoint/IntroductoryViewpoint`), RDF + 'type', SKOS + 'prefLabel');
      expect(ownViewpoint(quads)).toEqual(ownViewpoint(converted));
      expect(ownViewpoint(quads)).toEqual([`viewpoint/IntroductoryViewpoint prefLabel "Introductory"@en`, `viewpoint/IntroductoryViewpoint type ${ARCH}Viewpoint`]);
      // Nothing of it is lost, so there is no warning. Said as kept and exported differently: the file is ArchiMate
      // 2.1's, read as a 3.x file; its types are spelt as 2.1 spelt them; and one fill colour is written outside a
      // style. An export does none of the three.
      expect(notKeptMessage(report.notKept)).toBeUndefined();
      expect(exportedDifferentlyMessage(report.notKept)).toBe(
        'Kept, but exported differently:\n' +
          '• the file’s namespace, which is not the format’s (read as an ArchiMate 3.x file, and exported as one)\n' +
          '• the spelling of 1 element type and 4 relationship types (written as the format lists them)\n' +
          '• 1 fill colour written straight in a shape, outside its style (an export writes it in the style)',
      );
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
    // Its properties: custom properties, as the ArchiMate converter writes them — two of one name, two values, each in
    // the language the file gives it and named with it (AX-35); and no property in the model's namespace (Req 13.7).
    const owner = (team: string) => ({
      iri: customPropertyIri(web, 'Owner', team, 'pd-owner', undefined, 'en'),
      name: 'Owner',
      value: team,
      language: 'en',
      values: [{ value: team, language: 'en' }],
      propertyId: 'pd-owner',
    });
    expect(customPropertiesOf(store, web)).toEqual([owner('Team A'), owner('Team B')]);
    expect(owner('Team A').iri).toMatch(new RegExp(`^${ns}element/id-web/property/[0-9a-f]{20}$`));
    expect(owner('Team A').iri).not.toBe(customPropertyIri(web, 'Owner', 'Team A', 'pd-owner'));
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

  it('reads a fill colour written straight in a node as its fill where its style gives none, and says what an export writes otherwise (AX-38)', () => {
    // As some tools write a file in ArchiMate 2.1's form: the colour in the node, with no <style> around it.
    const FILLED = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
  <name xml:lang="en">Filled</name>
  <elements>
    <element identifier="e-a" xsi:type="ApplicationComponent"><label xml:lang="en">A</label></element>
    <element identifier="e-b" xsi:type="ApplicationComponent"><label xml:lang="en">B</label></element>
    <element identifier="e-c" xsi:type="ApplicationComponent"><label xml:lang="en">C</label></element>
    <element identifier="e-d" xsi:type="ApplicationComponent"><label xml:lang="en">D</label></element>
  </elements>
  <relationships><relationship identifier="r" xsi:type="AssociationRelationship" source="e-a" target="e-b"/></relationships>
  <views><view identifier="v"><label xml:lang="en">V</label>
    <node identifier="n-a" elementref="e-a" x="0" y="0" w="120" h="55">
      <fillColor r="255" g="255" b="181"/>
    </node>
    <node identifier="n-b" elementref="e-b" x="200" y="0" w="120" h="55">
      <fillColor r="181" g="255" b="255"/>
      <style><lineColor r="92" g="92" b="92"/></style>
    </node>
    <node identifier="n-c" elementref="e-c" x="400" y="0" w="120" h="55">
      <fillColor r="1" g="2" b="3"/>
      <style><fillColor r="201" g="231" b="183" a="50"/></style>
    </node>
    <node identifier="n-d" elementref="e-d" x="600" y="0" w="120" h="55">
      <fillColor r="255" b="181"/>
    </node>
    <node identifier="n-note" x="0" y="200" w="160" h="60">
      <label xml:lang="en">Note</label>
      <fillColor r="255" g="247" b="179"/>
      <fillColor r="0" g="0" b="0"/>
    </node>
    <connection identifier="c" relationshipref="r" source="n-a" target="n-b">
      <fillColor r="9" g="9" b="9"/>
    </connection>
  </view></views>
</model>`;
    const parsed = parseArchiMateExchange(FILLED);
    const look = (id: string) => parsed.views[0]!.nodes.find((n) => n.id === id)?.style;
    expect(look('n-a')).toEqual({ fillColor: '#ffffb5' });
    // Beside a style that gives no fill, it joins what the style says.
    expect(look('n-b')).toEqual({ fillColor: '#b5ffff', lineColor: '#5c5c5c' });
    // A style's own fill is the node's: the format's place for one.
    expect(look('n-c')).toEqual({ fillColor: '#c9e7b780' });
    // One that leaves a channel out is no colour, in a node as in a style.
    expect(look('n-d')).toBeUndefined();
    // The first, where a node has several.
    expect(look('n-note')).toEqual({ fillColor: '#fff7b3' });
    // A line has no fill of its own.
    expect(parsed.views[0]!.connections[0]!.style).toBeUndefined();
    expect(parsed.notRead!.unread).toMatchObject({ 'fill-outside-style': 3, 'fill-beside-another': 2, '<fillColor> in <connection>': 1 });

    const views = new OxigraphViewManager(store);
    const ns = 'https://example.org/archimate/filled/';
    const report = applyExchangeModel(parsed, {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views,
      modelIri: `${ns}model`,
      knownClass: () => true,
    });
    const viewIri = `${ns}view/v`;
    expect(views.getNode(viewIri, `${ns}element/e-a`)?.appearance).toEqual({ fillColor: '#ffffb5' });
    expect(views.getNode(viewIri, `${ns}element/e-b`)?.appearance).toEqual({ fillColor: '#b5ffff', lineColor: '#5c5c5c' });
    expect(views.getNode(viewIri, `${ns}element/e-c`)?.appearance).toEqual({ fillColor: '#c9e7b780' });
    expect(views.getNode(viewIri, `${ns}element/e-d`)?.appearance).toBeUndefined();
    expect(views.getNodes(viewIri).find((n) => n.figure)?.figure).toMatchObject({ kind: 'note', fillColor: '#fff7b3' });
    // Kept, each written in its node's style by an export; the two passed by for another are not kept, and are said.
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently:\n' +
        '• the file’s namespace, which is not the format’s (read as an ArchiMate 3.x file, and exported as one)\n' +
        '• the spelling of 1 relationship type (written as the format lists it)\n' +
        '• 3 fill colours written straight in a shape, outside its style (an export writes each in the style)',
    );
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n' +
        '• 2 fill colours written straight in a shape that has another (the one in its style, else its first, is kept)\n' +
        '• what la-gram has no place for: <fillColor> in a line',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, unread: { 'fill-outside-style': 1 } })).toBe(
      'Kept, but exported differently: 1 fill colour written straight in a shape, outside its style (an export writes it in the style).',
    );
    expect(notKeptMessage({ ...ALL_KEPT, unread: { 'fill-outside-style': 1 } })).toBeUndefined();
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

describe('applyExchangeModel: what the export writes is read back (AX-13)', () => {
  let store: OxigraphRdfStore;
  const ns = 'https://example.org/archimate/texts/';
  beforeAll(async () => {
    store = new OxigraphRdfStore();
    await new N3MetamodelLoader(new N3TtlParser(), store).loadBundledMetamodel('archimate3');
  }, 30_000);
  afterAll(() => store.dispose());

  /** `body` imported into a model of its own, its statements gone after. */
  const imported = (body: string, head = '<name xml:lang="en">Shop</name>') => {
    store.removeQuads(store.getQuads(null, null, null, DataFactory.defaultGraph() as unknown as NamedNode));
    const views = new OxigraphViewManager(store);
    applyExchangeModel(
      parseArchiMateExchange(`<?xml version="1.0"?>
        <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m">
          ${head}${body}</model>`),
      {
        store,
        elements: new OxigraphElementManager(store),
        relationships: new OxigraphRelationshipManager(store),
        views,
        modelIri: `${ns}model`,
        modelNamespace: ns,
      },
    );
    return views;
  };
  /** A subject's texts of a predicate, as `value@lang`, sorted. */
  const texts = (iri: string, predicate: string) =>
    store
      .getQuads(nn(iri), nn(predicate), null, DataFactory.defaultGraph() as unknown as NamedNode)
      .map((q) => `${q.object.value}@${(q.object as { language?: string }).language ?? ''}`)
      .sort();
  const LABEL = NAMESPACES.skos + 'prefLabel';
  const DEFINITION = NAMESPACES.skos + 'definition';

  it('writes each name and each documentation in its own language — the first of each — on a concept, a relationship, a view and the model', () => {
    imported(
      `<elements><element identifier="a" xsi:type="BusinessActor">
          <name xml:lang="en">Customer</name><name xml:lang="de">Kunde</name><name xml:lang="de">Käufer</name><name>Client</name>
          <documentation xml:lang="de">Wer kauft.</documentation><documentation xml:lang="en">Who buys.</documentation>
        </element>
        <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">Buyer</name></element></elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment">
        <name xml:lang="fr">assigné</name><documentation xml:lang="fr">Toujours.</documentation></relationship></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name xml:lang="en">Main</name><name xml:lang="de">Haupt</name>
        <documentation xml:lang="en">At a glance.</documentation></view></diagrams></views>`,
      '<name xml:lang="en">Shop</name><name xml:lang="de">Laden</name><documentation xml:lang="en">A web shop.</documentation>',
    );
    // A name with no language is in the model's name's, English here: one is there already.
    expect(texts(`${ns}element/a`, LABEL)).toEqual(['Customer@en', 'Kunde@de']);
    expect(texts(`${ns}element/a`, DEFINITION)).toEqual(['Wer kauft.@de', 'Who buys.@en']);
    expect([texts(`${ns}relationship/r`, LABEL), texts(`${ns}relationship/r`, DEFINITION)]).toEqual([['assigné@fr'], ['Toujours.@fr']]);
    expect([texts(`${ns}view/v`, LABEL), texts(`${ns}view/v`, DEFINITION)]).toEqual([['Haupt@de', 'Main@en'], ['At a glance.@en']]);
    expect([texts(`${ns}model`, LABEL), texts(`${ns}model`, DEFINITION)]).toEqual([['Laden@de', 'Shop@en'], ['A web shop.@en']]);
  });

  it('writes the model’s own properties as its custom properties', () => {
    imported(
      `<properties><property propertyDefinitionRef="pd-o"><value>Architecture</value></property></properties>
       <propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name>Owner</name></propertyDefinition></propertyDefinitions>`,
    );
    expect(customPropertiesOf(store, `${ns}model`).map((p) => [p.propertyId, p.name, p.value])).toEqual([['pd-o', 'Owner', 'Architecture']]);
  });

  it('gives a line standing for no relationship its <label> as what it says', () => {
    const views = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
        <node identifier="note" xsi:type="Label" x="300" y="0" w="120" h="55"><label>Why</label></node>
        <connection identifier="c" xsi:type="Line" source="note" target="na"><label xml:lang="en"> see this </label></connection>
      </view></diagrams></views>`);
    expect(views.getLinks(`${ns}view/v`).map((l) => [l.connector, l.text])).toEqual([[true, 'see this']]);
  });

  it('reads a relationship type spelt with Relationship after it, as ArchiMate 2.1’s files and the converter do', () => {
    const rel = (type: string, accessType?: string) => ({ id: 'r', type, source: 'a', target: 'b', properties: [], ...(accessType ? { accessType } : {}) });
    expect(exchangeRelationshipTypeIri(rel('ServingRelationship'))).toBe(AM3 + 'Serving');
    expect(exchangeRelationshipTypeIri(rel('AccessRelationship', 'Read'))).toBe(AM3 + 'ReadAccess');
    expect(exchangeRelationshipTypeIri(rel('Serving'))).toBe(AM3 + 'Serving');
    imported(`<elements><element identifier="a" xsi:type="ApplicationComponent"><name>A</name></element>
        <element identifier="b" xsi:type="ApplicationComponent"><name>B</name></element></elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="FlowRelationship"/></relationships>`);
    expect(store.getQuads(nn(`${ns}relationship/r`), nn(NAMESPACES.rdf + 'type')).map((q) => q.object.value)).toEqual([AM3 + 'Flow']);
  });

  it('resolves the format’s viewpoint names as the converter does: ArchiMate 3.2’s viewpoint of that name, or none', () => {
    const VP = 'https://meta.linked.archi/archimate3/viewpoints#';
    expect(exchangeViewpointIri('Application Cooperation')).toBe(`${VP}ApplicationCooperationViewpoint`);
    expect(exchangeViewpointIri('Implementation and Deployment')).toBe(`${VP}ImplementationAndDeploymentViewpoint`);
    expect(exchangeViewpointIri('layered viewpoint')).toBe(`${VP}LayeredViewpoint`);
    // ArchiMate 2.1's, and 3.0's that 3.2 has no longer.
    expect([exchangeViewpointIri('Introductory'), exchangeViewpointIri('Principles'), exchangeViewpointIri('')]).toEqual([undefined, undefined, undefined]);
    // And back, for the export: the format's name of each, none for another catalogue's.
    expect(exchangeViewpointName(`${VP}ImplementationAndDeploymentViewpoint`)).toBe('Implementation and Deployment');
    expect(exchangeViewpointName('https://meta.linked.archi/archimate4/viewpoints#LayeredViewpoint')).toBeUndefined();
    const views = imported(`<views><diagrams><view identifier="v" xsi:type="Diagram" viewpoint="Layered"><name>V</name></view></diagrams></views>`);
    expect(views.getView(`${ns}view/v`)!.viewpointIri).toBe(`${VP}LayeredViewpoint`);
  });
});

describe('applyExchangeModel: what a file holds is kept, or counted and said (AX-23, AX-25)', () => {
  let store: OxigraphRdfStore;
  const ns = 'https://example.org/archimate/kept/';
  const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
  beforeAll(async () => {
    store = new OxigraphRdfStore();
    await new N3MetamodelLoader(new N3TtlParser(), store).loadBundledMetamodel('archimate3');
  }, 30_000);
  afterAll(() => store.dispose());

  /**
   * `body` imported into a model of its own, its statements gone after: the import's report. A type the ontology does
   * not define is left out, as *Import ArchiMate exchange…* leaves it.
   */
  const imported = (body: string, head = '<name xml:lang="en">Shop</name>') => {
    store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
    return applyExchangeModel(
      parseArchiMateExchange(`<?xml version="1.0"?>
        <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-shop">
          ${head}${body}</model>`),
      {
        store,
        elements: new OxigraphElementManager(store),
        relationships: new OxigraphRelationshipManager(store),
        views: new OxigraphViewManager(store),
        modelIri: `${ns}model`,
        modelNamespace: ns,
        knownClass: (iri) => store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.owl + 'Class')).length > 0,
      },
    );
  };
  /** A subject's values of a predicate in the model, as written: a text with its language after `@`, sorted. */
  const said = (iri: string, predicate: string) =>
    store
      .getQuads(nn(iri), nn(predicate), null, DEFAULT_GRAPH)
      .map((q) => {
        const language = (q.object as { language?: string }).language;
        return language ? `${q.object.value}@${language}` : q.object.value;
      })
      .sort();
  const { rdf: RDF, rdfs: RDFS, skos: SKOS, sh: SH, xsd: XSD, schema: SCHEMA, arch: ARCH } = NAMESPACES;
  const LABEL = SKOS + 'prefLabel';
  const ATTRIBUTE = `${ns}model/attribute/`;

  it('keeps the model’s identifier, and names no element the file gives no name', () => {
    imported(`<elements><element identifier="a" xsi:type="BusinessObject"/><element identifier="j" xsi:type="AndJunction"/>
      <element identifier="b" xsi:type="BusinessActor"><name>Buyer</name></element></elements>`);
    expect([said(`${ns}model`, NAMESPACES.dcterms + 'identifier'), said(`${ns}model`, SKOS + 'notation')]).toEqual([['id-shop'], []]);
    expect([said(`${ns}element/a`, LABEL), said(`${ns}element/j`, LABEL), said(`${ns}element/b`, LABEL)]).toEqual([[], [], ['Buyer@en']]);
    expect(said(`${ns}element/a`, RDF + 'type')).toEqual([AM3 + 'BusinessObject']);
  });

  it('names a concept by its labels where it has no name, as an ArchiMate 2.1 file writes one', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><label xml:lang="en">Buyer</label><label xml:lang="nl">Koper</label></element>
        <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">Seller</name></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="AssociationRelationship"><label xml:lang="en">trades with</label></relationship></relationships>`);
    expect([said(`${ns}element/a`, LABEL), said(`${ns}element/b`, LABEL), said(`${ns}relationship/r`, LABEL)]).toEqual([
      ['Buyer@en', 'Koper@nl'],
      ['Seller@en'],
      ['trades with@en'],
    ]);
    // Its type is named as ArchiMate 2.1's files name it: an export names it `Association`, as 3.x lists it.
    expect(report.notKept).toEqual({ ...ALL_KEPT, typeNames: 1 });
    // Kept, so not under *Not kept*: said apart.
    expect(notKeptMessage(report.notKept)).toBeUndefined();
    expect(exportedDifferentlyMessage(report.notKept)).toBe('Kept, but exported differently: the spelling of 1 relationship type (written as the format lists it).');
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, typeNames: 2, viewpointNames: 1 })).toBe(
      'Kept, but exported differently: the spelling of 1 viewpoint name and 2 relationship types (written as the format lists them).',
    );
  });

  it('reads the types ArchiMate 2.1 names otherwise as the converter reads them, and counts their spelling (AX-36)', () => {
    // As 3.x lists them; a relationship's after its suffix is dropped. The draft's types are ArchiMate 4's alone.
    expect(['Junction', 'InfrastructureService', 'Network', 'CommunicationPath', 'Node', 'constructor'].map((type) => listedElementType(ARCHIMATE3_EXCHANGE, type))).toEqual([
      'AndJunction',
      'TechnologyService',
      'CommunicationNetwork',
      'Path',
      'Node',
      'constructor',
    ]);
    expect(['UsedByRelationship', 'UsedBy', 'Realisation', 'SpecialisationRelationship', 'ServingRelationship'].map((type) => listedRelationshipType(ARCHIMATE3_EXCHANGE, type))).toEqual([
      'Serving',
      'Serving',
      'Realization',
      'Specialization',
      'Serving',
    ]);
    expect([listedElementType(ARCHIMATE4_EXCHANGE, 'Network'), listedRelationshipType(ARCHIMATE4_EXCHANGE, 'UsedBy')]).toEqual(['Network', 'UsedBy']);
    const rel = { id: 'r', type: 'UsedByRelationship', source: 'a', target: 'b', properties: [] };
    expect([exchangeRelationshipTypeIri(rel), exchangeRelationshipTypeIri(rel, ARCHIMATE4_NS, () => true, ARCHIMATE4_EXCHANGE)]).toEqual([
      AM3 + 'Serving',
      ARCHIMATE4_NS + 'UsedBy',
    ]);

    const report = imported(`<elements>
        <element identifier="host" xsi:type="InfrastructureService"><name>Hosting</name></element>
        <element identifier="run" xsi:type="InfrastructureFunction"><name>Running</name></element>
        <element identifier="api" xsi:type="InfrastructureInterface"><name>Gateway</name></element>
        <element identifier="lan" xsi:type="Network"><name>LAN</name></element>
        <element identifier="wan" xsi:type="Network"><name>WAN</name></element>
        <element identifier="vpn" xsi:type="CommunicationPath"><name>VPN</name></element>
        <element identifier="j" xsi:type="Junction"/>
        <element identifier="shop" xsi:type="ApplicationComponent"><name>Shop</name></element>
      </elements>
      <relationships>
        <relationship identifier="r-to-j" source="host" target="j" xsi:type="UsedByRelationship"/>
        <relationship identifier="r-to-shop" source="j" target="shop" xsi:type="UsedBy"/>
        <relationship identifier="r-realizes" source="run" target="host" xsi:type="Realisation"/>
        <relationship identifier="r-kind" source="wan" target="lan" xsi:type="SpecialisationRelationship"/>
        <relationship identifier="r-assigned" source="api" target="host" xsi:type="Assignment"/>
      </relationships>
      <profileDefinitions>
        <profileDefinition identifier="pr-hosted"><name>Hosted</name><assignableType>InfrastructureService</assignableType><assignableType>UsedBy</assignableType></profileDefinition>
      </profileDefinitions>
      <views><viewpoints><viewpoint identifier="vp-hosting"><name>Hosting</name>
        <allowedElementType type="INFRASTRUCTURE_SERVICE"/><allowedElementType type="Junction"/><allowedRelationshipType type="UsedBy"/>
      </viewpoint></viewpoints></views>`);
    const typeOf = (kind: string, id: string) => said(`${ns}${kind}/${id}`, RDF + 'type').map((t) => t.replace(AM3, ''));
    expect(['host', 'run', 'api', 'lan', 'wan', 'vpn', 'j', 'shop'].flatMap((id) => typeOf('element', id))).toEqual([
      'TechnologyService',
      'TechnologyFunction',
      'TechnologyInterface',
      'CommunicationNetwork',
      'CommunicationNetwork',
      'Path',
      'Junction_And',
      'ApplicationComponent',
    ]);
    expect(['r-to-j', 'r-to-shop', 'r-realizes', 'r-kind', 'r-assigned'].flatMap((id) => typeOf('relationship', id))).toEqual([
      'Serving',
      'Serving',
      'Realization',
      'Specialization',
      'Assignment',
    ]);
    expect(said(`${ns}viewpoint/vp-hosting`, ARCH + 'includesConcept')).toEqual([AM3 + 'Junction_And', AM3 + 'Serving', AM3 + 'TechnologyService']);
    // Each concept and each type a profile is for, spelt as 2.1 spelt it: 7 elements and the profile's element type, 4
    // relationships and its relationship type. Nothing is skipped as a type the ontology lacks.
    expect(report.unrecognizedTypes).toEqual([]);
    expect(report.notKept).toEqual({ ...ALL_KEPT, elementTypeNames: 8, typeNames: 5, allowedTypeNames: 3 });
    expect(notKeptMessage(report.notKept)).toBeUndefined();
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently: the spelling of 8 element types, 5 relationship types and 3 types a viewpoint allows (written as the format lists them).',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, elementTypeNames: 1 })).toBe(
      'Kept, but exported differently: the spelling of 1 element type (written as the format lists it).',
    );
  });

  it('counts a label beside a name and a text beyond the first in one language, which nothing reads; a text that says nothing is none', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">Buyer</name><label xml:lang="en">Customer</label></element>
        <element identifier="b" xsi:type="BusinessRole">
          <name xml:lang="en-GB">Seller</name><name xml:lang="en-gb">Vendor</name><name xml:lang="nl">Verkoper</name>
          <documentation>Sells.</documentation><documentation>Sells things.</documentation><documentation xml:lang="en"></documentation>
        </element>
        <element identifier="c" xsi:type="BusinessObject"><name>Shop</name><name xml:lang="en">Store</name></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Association"><name xml:lang="en"></name></relationship></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name><label xml:lang="en">The view</label>
        <node identifier="g" xsi:type="Container" x="0" y="0" w="200" h="100"><label>Front</label><label xml:lang="en">Front office</label></node>
      </view></diagrams></views>`);
    // A name that says no language is in the model's, English here: one in English beside it is a second.
    expect([
      said(`${ns}element/a`, LABEL),
      said(`${ns}element/b`, LABEL),
      said(`${ns}element/b`, SKOS + 'definition'),
      said(`${ns}element/c`, LABEL),
      said(`${ns}relationship/r`, LABEL),
      // A view's label beside its name is not its name either (AX-38).
      said(`${ns}view/v`, LABEL),
    ]).toEqual([['Buyer@en'], ['Seller@en-gb', 'Verkoper@nl'], ['Sells.@en'], ['Shop@en'], [], ['V@en']]);
    // A group's label in no language and one in English are two labels: the second is counted as a further label.
    expect(report.notKept).toEqual({ ...ALL_KEPT, labels: 1, unread: { 'label-beside-name': 2, 'second-name': 2, 'second-documentation': 1 } });
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n• 1 label where a group, a note or a line has several (its first is kept)\n' +
        '• 2 labels of an element, a relationship or a view beside their name (the name is kept)\n' +
        '• 2 names beyond the first in one language (the first is kept)\n' +
        '• 1 documentation beyond the first in one language (the first is kept)',
    );
  });

  it('keeps a property definition of no profile as a property no class has: its identifier, names, documentation and type, named by a property or not', () => {
    imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name>
        <properties><property propertyDefinitionRef="pd-rate"><value>12.50</value></property></properties></element></elements>
      <propertyDefinitions>
        <propertyDefinition identifier="pd-rate" type="currency"><name xml:lang="en">Day rate</name><name xml:lang="nl">Dagprijs</name></propertyDefinition>
        <propertyDefinition identifier="pd-size" type="number"><name>Wheel size</name><documentation xml:lang="en">In inches.</documentation></propertyDefinition>
        <propertyDefinition identifier="pd-opened" type="date"><name xml:lang="en">Opened</name></propertyDefinition>
        <propertyDefinition identifier="pd-city" type="string"><name xml:lang="en">City</name><defaultValue>Utrecht</defaultValue></propertyDefinition>
      </propertyDefinitions>`);
    const of = (id: string) => [RDF + 'type', NAMESPACES.dcterms + 'identifier', LABEL, SKOS + 'definition', RDFS + 'range', SCHEMA + 'rangeIncludes', ARCH + 'domainIncludes'].map((p) => said(ATTRIBUTE + id, p));
    // An amount of money: a decimal, and schema.org's term for what it is beside it — 3.x writes a decimal back as a number.
    expect(of('pd-rate')).toEqual([[RDF + 'Property'], ['pd-rate'], ['Dagprijs@nl', 'Day rate@en'], [], [XSD + 'decimal'], [SCHEMA + 'MonetaryAmount'], []]);
    // A name that says no language is in the model's; a number needs nothing beside it in 3.x.
    expect(of('pd-size')).toEqual([[RDF + 'Property'], ['pd-size'], ['Wheel size@en'], ['In inches.@en'], [XSD + 'decimal'], [], []]);
    expect(of('pd-opened')).toEqual([[RDF + 'Property'], ['pd-opened'], ['Opened@en'], [], [XSD + 'date'], [], []]);
    // The value it starts with: on a shape of its own, which is for no class.
    const shape = `${ATTRIBUTE}pd-city/shape`;
    expect([said(shape, RDF + 'type'), said(shape, SH + 'path'), said(shape, SH + 'defaultValue'), said(shape, SH + 'targetClass')]).toEqual([
      [SH + 'PropertyShape'],
      [`${ATTRIBUTE}pd-city`],
      ['Utrecht'],
      [],
    ]);
    expect(store.getQuads(nn(`${ATTRIBUTE}pd-rate/shape`), null, null, DEFAULT_GRAPH)).toEqual([]);
    // Its property stays a custom property, naming it.
    expect(customPropertiesOf(store, `${ns}element/a`).map((p) => [p.propertyId, p.name, p.value])).toEqual([['pd-rate', 'Dagprijs', '12.50']]);
  });

  it('gives a group, a note and a line its first label in its language, the model’s where it says none, and counts the others', () => {
    const report = imported(
      `<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
        <node identifier="g" xsi:type="Container" x="0" y="100" w="300" h="200"><label xml:lang="nl">Balie</label><label xml:lang="en">Front office</label></node>
        <node identifier="note" xsi:type="Label" x="400" y="0" w="120" h="55"><label>Pourquoi</label></node>
        <connection identifier="c" xsi:type="Line" source="note" target="na"><label xml:lang="de">siehe</label><label xml:lang="en">see</label></connection>
      </view></diagrams></views>`,
      '<name xml:lang="fr">Boutique</name>',
    );
    const view = `${ns}view/v`;
    expect([said(`${view}#node-g`, LABEL), said(`${view}#node-note`, LABEL), said(`${view}#link-c`, LABEL)]).toEqual([['Balie@nl'], ['Pourquoi@fr'], ['siehe@de']]);
    expect(report.notKept).toEqual({ ...ALL_KEPT, labels: 2 });
  });

  it('counts what it does not keep, and says it', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="Equipment" stereotypeRef="st-smart"><name>A</name>
          <properties>
            <property propertyDefinitionRef="pd-tags"><value>city</value><value>cargo</value><value>electric</value><value>city</value></property>
            <property propertyDefinitionRef="pd-price"><value><field fieldRef="unit">EUR</field><field fieldRef="value">450.50</field></value></property>
            <property propertyDefinitionRef="pd-weight"><value unit="kg">14</value></property>
            <property propertyDefinitionRef="pd-load"><value><field fieldRef="unit">kg</field><field fieldRef="value">120</field></value></property>
            <property propertyDefinitionRef="pd-odd"><value>1200</value></property>
          </properties></element></elements>
      <organizations><item><label xml:lang="en">Fleet</label><label xml:lang="nl">Vloot</label><item identifierRef="a"/></item></organizations>
      <propertyDefinitions>
        <propertyDefinition identifier="pd-tags" type="string"><name>Tags</name></propertyDefinition>
        <propertyDefinition identifier="pd-price" type="currency"><name>Price</name></propertyDefinition>
        <propertyDefinition identifier="pd-weight" type="number"><name>Weight</name></propertyDefinition>
        <propertyDefinition identifier="pd-load" type="number"><name>Load</name></propertyDefinition>
        <propertyDefinition identifier="pd-odd" type="Mileage"><name>Mileage</name></propertyDefinition>
      </propertyDefinitions>`);
    // The tag said twice, the fields of a load that is no amount of money, the weight's unit, the type nothing defines.
    expect(report.notKept).toEqual({ ...ALL_KEPT, values: 1, fieldValues: 1, units: 1, undefinedTypes: 1, stereotypeRefs: 1 });
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n• the fields of 1 value of no structure the file defines (kept as one text)\n• the unit of 1 value (the value is kept)\n' +
        '• the type of 1 property definition, which the file does not define (read as text)\n' +
        '• 1 reference to a stereotype (the format defines none to refer to)',
    );
    // The tag said twice is kept, once: no part of what is not.
    expect(exportedDifferentlyMessage(report.notKept)).toBe('Kept, but exported differently: 1 value that a property says twice (it is kept once).');
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, values: 2 })).toBe('Kept, but exported differently: 2 values that a property says twice (each is kept once).');
    expect(notKeptMessage({ ...ALL_KEPT, values: 2 })).toBeUndefined();
    // The folder has a name for each of its labels, in its language, and its path is named by the first (AX-33).
    expect(said(`${ns}folder/fleet`, SCHEMA + 'name')).toEqual(['Fleet@en', 'Vloot@nl']);
    // What is kept of them (AX-35): each value of the tags, the price with its currency, the load's fields as one text,
    // the type as text.
    const a = `${ns}element/a`;
    expect(customPropertiesOf(store, a).map((p) => [p.propertyId, p.values])).toEqual([
      ['pd-load', [{ value: 'kg, 120' }]],
      ['pd-odd', [{ value: '1200' }]],
      ['pd-price', [{ value: '450.50', currency: 'EUR' }]],
      ['pd-tags', [{ value: 'cargo' }, { value: 'city' }, { value: 'electric' }]],
      ['pd-weight', [{ value: '14' }]],
    ]);
    // The tags' pair is named by the file's last value, and the price's by its amount, as the converter names them.
    const price = customPropertyIri(a, 'Price', '450.50', 'pd-price');
    expect(customPropertiesOf(store, a).map((p) => p.iri)).toEqual([
      customPropertyIri(a, 'Load', 'kg, 120', 'pd-load'),
      customPropertyIri(a, 'Mileage', '1200', 'pd-odd'),
      price,
      customPropertyIri(a, 'Tags', 'electric', 'pd-tags'),
      customPropertyIri(a, 'Weight', '14', 'pd-weight'),
    ]);
    // The amount in its currency is a part of its pair.
    const amount = customPropertyValueIri(price, '450.50', 'EUR');
    expect(said(price, SCHEMA + 'value')).toEqual([amount]);
    expect([said(amount, RDF + 'type'), said(amount, SCHEMA + 'value'), said(amount, SCHEMA + 'currency')]).toEqual([[SCHEMA + 'MonetaryAmount'], ['450.50'], ['EUR']]);
    expect(said(`${ATTRIBUTE}pd-odd`, RDFS + 'range')).toEqual([XSD + 'string']);
  });

  it('keeps the language of a custom property’s value, and counts a text attribute’s; a date or one of a list has no place for one, and a folder’s name keeps its own', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">A</name>
          <properties>
            <property propertyDefinitionRef="pd-owner"><value xml:lang="nl">Verkoop</value></property>
            <property propertyDefinitionRef="pd-team"><value>Sales</value></property>
            <property propertyDefinitionRef="pd-note"><value xml:lang="en">Seasonal</value></property>
            <property propertyDefinitionRef="pd-since"><value xml:lang="en">2026-01-31</value></property>
            <property propertyDefinitionRef="pd-size"><value xml:lang="en">large</value></property>
          </properties>
          <profiles><profile profileDefinitionRef="pr-shop"/></profiles></element></elements>
      <organizations>
        <item><label xml:lang="en">Business</label><item identifierRef="a"/></item>
        <item><label>Other</label></item>
      </organizations>
      <propertyDefinitions>
        <propertyDefinition identifier="pd-owner" type="string"><name>Owner</name></propertyDefinition>
        <propertyDefinition identifier="pd-team" type="string"><name>Team</name></propertyDefinition>
        <propertyDefinition identifier="pd-note" type="string" profileDefinitionRef="pr-shop"><name>Note</name></propertyDefinition>
        <propertyDefinition identifier="pd-since" type="date" profileDefinitionRef="pr-shop"><name>Since</name></propertyDefinition>
        <propertyDefinition identifier="pd-size" type="td-size" profileDefinitionRef="pr-shop"><name>Size</name></propertyDefinition>
      </propertyDefinitions>
      <profileDefinitions><profileDefinition identifier="pr-shop"><name>Shop</name><assignableType>BusinessActor</assignableType></profileDefinition></profileDefinitions>
      <typeDefinitions><typeDefinition identifier="td-size"><name>Size</name><literal identifier="large"><name>Large</name></literal></typeDefinition></typeDefinitions>`);
    // The note's, a statement of a text attribute, which is plain text: the date and the size are kept as what they are.
    expect(report.notKept).toEqual({ ...ALL_KEPT, valueLanguages: 1 });
    expect(notKeptMessage(report.notKept)).toBe('Not kept: the language of 1 value of a profile’s text attribute (kept as text in no language).');
    // The owner's is a custom property's: in its language, and its pair named with it (AX-35). The team's is in none.
    const element = `${ns}element/a`;
    expect(customPropertiesOf(store, element).map((p) => [p.iri, p.values])).toEqual([
      [customPropertyIri(element, 'Owner', 'Verkoop', 'pd-owner', undefined, 'nl'), [{ value: 'Verkoop', language: 'nl' }]],
      [customPropertyIri(element, 'Team', 'Sales', 'pd-team'), [{ value: 'Sales' }]],
    ]);
    // A folder's name is in its label's language, and in none where the file gives none (AX-23).
    expect([said(`${ns}folder/business`, SCHEMA + 'name'), said(`${ns}folder/other`, SCHEMA + 'name')]).toEqual([['Business@en'], ['Other']]);
    expect(report.profiles.kept).toBe(0);
    expect([said(`${ATTRIBUTE}pd-note`, RDFS + 'range'), said(`${ns}element/a`, `${ATTRIBUTE}pd-note`), said(`${ns}element/a`, `${ATTRIBUTE}pd-since`)]).toEqual([
      [XSD + 'string'],
      ['Seasonal'],
      ['2026-01-31'],
    ]);
  });

  it('counts a property that says what another of its concept says: the two are one pair, or one statement of a profile’s attribute (AX-35)', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">A</name>
          <properties>
            <property propertyDefinitionRef="pd-owner"><value xml:lang="en">Sales</value></property>
            <property propertyDefinitionRef="pd-owner"><value xml:lang="en">Sales</value></property>
            <property propertyDefinitionRef="pd-tags"><value>city</value><value>cargo</value></property>
            <property propertyDefinitionRef="pd-tags"><value>electric</value><value>cargo</value></property>
            <property propertyDefinitionRef="pd-tags"><value>cargo</value><value>city</value></property>
            <property propertyDefinitionRef="pd-since"><value>2026-01-31</value></property>
            <property propertyDefinitionRef="pd-since"><value>2026-01-31</value></property>
          </properties>
          <profiles><profile profileDefinitionRef="pr-shop"/></profiles></element></elements>
      <propertyDefinitions>
        <propertyDefinition identifier="pd-owner" type="string"><name>Owner</name></propertyDefinition>
        <propertyDefinition identifier="pd-tags" type="string"><name>Tags</name></propertyDefinition>
        <propertyDefinition identifier="pd-since" type="date" profileDefinitionRef="pr-shop"><name>Since</name></propertyDefinition>
      </propertyDefinitions>
      <profileDefinitions><profileDefinition identifier="pr-shop"><name>Shop</name><assignableType>BusinessActor</assignableType></profileDefinition></profileDefinitions>`);
    // The second owner, the second tags — named by the same last value as the first — and the second date. The third
    // tags end in another value: a pair of their own.
    expect(report.notKept).toEqual({ ...ALL_KEPT, sameProperties: 3 });
    expect(notKeptMessage(report.notKept)).toBeUndefined();
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently: 3 properties that say what another of their concept says (the two are kept as one).',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, sameProperties: 1 })).toBe(
      'Kept, but exported differently: 1 property that says what another of its concept says (the two are kept as one).',
    );
    const element = `${ns}element/a`;
    expect(customPropertiesOf(store, element).map((p) => [p.iri, p.values])).toEqual([
      [customPropertyIri(element, 'Owner', 'Sales', 'pd-owner', undefined, 'en'), [{ value: 'Sales', language: 'en' }]],
      // One pair with the values of both.
      [customPropertyIri(element, 'Tags', 'cargo', 'pd-tags'), [{ value: 'cargo' }, { value: 'city' }, { value: 'electric' }]],
      [customPropertyIri(element, 'Tags', 'city', 'pd-tags'), [{ value: 'cargo' }, { value: 'city' }]],
    ]);
    expect(said(element, `${ATTRIBUTE}pd-since`)).toEqual(['2026-01-31']);
  });

  it('counts what nothing reads, by why, else by name and where it is, and says each; and the labels of an element’s placement and of a relationship’s line', () => {
    const report = imported(`<metadata xmlns:x="https://example.org/x#"><schema>Dublin Core</schema><schemaversion>1.1</schemaversion><x:reviewed>2026-03-01</x:reviewed></metadata>
      <elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment" sourceMultiplicity="1"/></relationships>
      <organizations><item><item identifierRef="a"/></item></organizations>
      <views>
        <viewpoints><viewpoint identifier="vp"><name>Mine</name><concern><label>Cost</label></concern></viewpoint></viewpoints>
        <diagrams><view identifier="v" xsi:type="Diagram" viewpointRef="vp"><name>V</name>
          <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"><label>The actor</label><documentation>Why here.</documentation></node>
          <node identifier="nb" elementRef="b" xsi:type="Element" x="300" y="0" w="120" h="55"/>
          <node identifier="l" xsi:type="Label" conceptRef="a" xpathPart="name" x="0" y="200" w="120" h="55"><label>Shown</label></node>
          <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="na" target="nb">
            <label xml:lang="en">assigned</label><label xml:lang="nl">toegewezen</label><documentation>Why.</documentation>
          </connection>
        </view></diagrams></views>`);
    // An element once, with all it holds: the metadata, a viewpoint's concern. The folder with no name is kept, and is
    // not counted (AX-37). A 3.x file's multiplicity is read from the draft's files alone.
    expect(report.notKept).toEqual({
      ...ALL_KEPT,
      conceptLabels: 3,
      unread: {
        '<concern> in <viewpoint>': 1,
        '<documentation> in <connection>': 1,
        '<documentation> in <node>': 1,
        'metadata-without-dublin-core': 1,
        '<node conceptRef="…">': 1,
        '<node xpathPart="…">': 1,
        '<relationship sourceMultiplicity="…">': 1,
      },
    });
    // Each said in words, with what came of it; what la-gram has no place for named last, with where it is.
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n' +
        '• 3 labels on an element’s placement or a relationship’s line (drawn with its own name)\n' +
        '• the documentation of 1 shape in a view (no place for it)\n' +
        '• the documentation of 1 line in a view (no place for it)\n' +
        '• 1 multiplicity of a relationship in an ArchiMate 3.x file (ArchiMate 3.2 has none)\n' +
        '• what the viewpoints the file defines say beyond their names, documentation, purpose and allowed types: 1 concern with its stakeholders\n' +
        '• the model’s metadata, which holds none of Dublin Core’s elements (only those are kept)\n' +
        '• what la-gram has no place for: the attribute conceptRef on a shape, the attribute xpathPart on a shape',
    );
    // What is read of them is kept: the placements, the relationship's line and the note.
    expect([report.nodeCount, report.connectionCount, report.figureCount, report.folderCount]).toEqual([2, 1, 1, 1]);
    expect(said(`${ns}view/v#node-l`, LABEL)).toEqual(['Shown@en']);
  });

  it('keeps a viewpoint the file defines as a viewpoint of the model’s own, which the views that refer to it conform to (AX-34)', () => {
    const report = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views>
        <viewpoints>
          <viewpoint identifier="vp-desk">
            <name xml:lang="en">Front desk</name><name xml:lang="nl">Balie</name>
            <documentation xml:lang="en">Who does what at the desk.</documentation>
            <concern><label>Staffing</label><stakeholders><stakeholder><label>Shop owner</label></stakeholder></stakeholders></concern>
            <viewpointPurpose>Designing Informing</viewpointPurpose>
            <viewpointContent>Details</viewpointContent>
            <allowedElementType type="BusinessActor"/><allowedElementType type="BUSINESS_ROLE"/><allowedElementType type="AndJunction"/>
            <allowedElementType type="Gadget"/>
            <allowedRelationshipType type="Assignment"/><allowedRelationshipType type="ServingRelationship"/>
            <modelingNote><documentation>Keep it to one page.</documentation></modelingNote>
          </viewpoint>
          <viewpoint identifier="vp-plain"><allowedElementType type="BusinessObject"/></viewpoint>
          <viewpoint><name>Refers to nothing</name></viewpoint>
        </viewpoints>
        <diagrams>
          <view identifier="v-desk" xsi:type="Diagram" viewpointRef="vp-desk"><name>Desk</name></view>
          <view identifier="v-plain" xsi:type="Diagram" viewpointRef="vp-plain"><name>Plain</name></view>
          <view identifier="v-gone" xsi:type="Diagram" viewpointRef="vp-gone"><name>Gone</name></view>
          <view identifier="v-both" xsi:type="Diagram" viewpoint="Layered" viewpointRef="vp-desk"><name>Both</name></view>
          <view identifier="v-principles" xsi:type="Diagram" viewpoint="Principles"><name>Principles</name></view>
          <view identifier="v-goals" xsi:type="Diagram" viewpoint="goal contribution viewpoint"><name>Goals</name></view>
          <view identifier="v-goals-2" xsi:type="Diagram" viewpoint="Goal Contribution"><name>Goals again</name></view>
          <view identifier="v-old" xsi:type="Diagram" viewpoint="Introductory"><name>Old</name></view>
          <view identifier="v-old-2" xsi:type="Diagram" viewpoint="infrastructure usage"><name>Old too</name></view>
          <view identifier="v-unknown" xsi:type="Diagram" viewpoint="Payment flows"><name>Unknown</name></view>
        </diagrams>
      </views>`);
    const AM = 'https://meta.linked.archi/archimate3/onto#';
    const VIEWPOINTS = 'https://meta.linked.archi/archimate3/viewpoints#';
    const desk = `${ns}viewpoint/vp-desk`;
    // The definition: a viewpoint in the model's graph, under its identifier, with each name and its documentation,
    // what it is for as the catalogue names it, and each type it allows that the ontology has.
    expect(Object.fromEntries([RDF + 'type', LABEL, SKOS + 'definition', NAMESPACES.dcterms + 'identifier', ARCH + 'viewpointHasPurpose', ARCH + 'includesConcept'].map((p) => [p.split(/[#/]/).pop(), said(desk, p)]))).toEqual({
      type: [ARCH + 'Viewpoint'],
      prefLabel: ['Balie@nl', 'Front desk@en'],
      definition: ['Who does what at the desk.@en'],
      identifier: ['vp-desk'],
      viewpointHasPurpose: [VIEWPOINTS + 'Designing', VIEWPOINTS + 'Informing'],
      includesConcept: [AM + 'Assignment', AM + 'BusinessActor', AM + 'BusinessRole', AM + 'Junction_And', AM + 'Serving'],
    });
    expect(store.getQuads(nn(desk), null, null, DEFAULT_GRAPH)).toHaveLength(12);
    // One with no name has none, and is a viewpoint all the same.
    const plain = `${ns}viewpoint/vp-plain`;
    expect([said(plain, LABEL), said(plain, ARCH + 'includesConcept')]).toEqual([[], [AM + 'BusinessObject']]);
    // A name the format lists and ArchiMate 3.2 has no viewpoint of — its own list's, or ArchiMate 2.1's (AX-38): a
    // viewpoint of the model's own, with that name alone as the format lists it, made once.
    const principles = `${ns}viewpoint/PrinciplesViewpoint`;
    const goals = `${ns}viewpoint/GoalContributionViewpoint`;
    const introductory = `${ns}viewpoint/IntroductoryViewpoint`;
    const infrastructureUsage = `${ns}viewpoint/InfrastructureUsageViewpoint`;
    expect(
      [principles, goals, introductory, infrastructureUsage].map((iri) =>
        store.getQuads(nn(iri), null, null, DEFAULT_GRAPH).map((q) => `${q.predicate.value.split(/[#/]/).pop()} ${q.object.value}@${(q.object as { language?: string }).language ?? ''}`).sort(),
      ),
    ).toEqual([
      ['prefLabel Principles@en', `type ${ARCH}Viewpoint@`],
      ['prefLabel Goal Contribution@en', `type ${ARCH}Viewpoint@`],
      ['prefLabel Introductory@en', `type ${ARCH}Viewpoint@`],
      ['prefLabel Infrastructure Usage@en', `type ${ARCH}Viewpoint@`],
    ]);
    expect(store.getQuads(null, nn(RDF + 'type'), nn(ARCH + 'Viewpoint'), DEFAULT_GRAPH)).toHaveLength(6);
    // Each view conforms to one viewpoint: the one it refers to, where it names another too. A name nothing lists
    // is no viewpoint's.
    const conformsTo = (view: string) => said(`${ns}view/${view}`, ARCH + 'viewConformsToViewpoint');
    expect(['v-desk', 'v-plain', 'v-gone', 'v-both', 'v-principles', 'v-goals', 'v-goals-2', 'v-old', 'v-old-2', 'v-unknown'].map(conformsTo)).toEqual([
      [desk],
      [plain],
      [],
      [desk],
      [principles],
      [goals],
      [goals],
      [introductory],
      [infrastructureUsage],
      [],
    ]);
    // What is not kept is counted: the definition nothing can refer to, the type the ontology lacks, the reference to
    // none, the name beside a reference and the name of no viewpoint, and what of a definition nothing reads. So is
    // what an export spells as the format lists it: a viewpoint's name — *goal contribution viewpoint* and
    // *infrastructure usage* — and a type written `BUSINESS_ROLE` or `ServingRelationship`.
    expect(report.notKept).toEqual({
      ...ALL_KEPT,
      viewpointNames: 2,
      allowedTypeNames: 2,
      unread: {
        'viewpoint-without-identifier': 1,
        'viewpoint-type-unknown': 1,
        'view-viewpoint-reference': 1,
        'view-viewpoint-name': 1,
        'view-viewpoint-name-beside-reference': 1,
        '<concern> in <viewpoint>': 1,
        '<viewpointContent> in <viewpoint>': 1,
        '<modelingNote> in <viewpoint>': 1,
      },
    });
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n' +
        '• 1 viewpoint the file defines with no identifier of its own (no view can refer to it)\n' +
        '• 1 type a viewpoint allows that the metamodel does not have\n' +
        '• what the viewpoints the file defines say beyond their names, documentation, purpose and allowed types: ' +
        '1 concern with its stakeholders, 1 description of content and 1 modelling note\n' +
        '• the reference of 1 view to a viewpoint the file does not define\n' +
        '• 1 viewpoint name that is neither the metamodel’s nor in the format’s list (its view has no viewpoint)\n' +
        '• 1 viewpoint name beside a reference to a viewpoint (a view conforms to the one it refers to)',
    );
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently: the spelling of 2 viewpoint names and 2 types a viewpoint allows (written as the format lists them).',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, allowedTypeNames: 2 })).toBe(
      'Kept, but exported differently: the spelling of 2 types a viewpoint allows (written as the format lists them).',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, allowedTypeNames: 1 })).toBe(
      'Kept, but exported differently: the spelling of 1 type a viewpoint allows (written as the format lists it).',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, viewpointNames: 1, typeNames: 2, allowedTypeNames: 3 })).toBe(
      'Kept, but exported differently: the spelling of 1 viewpoint name, 2 relationship types and 3 types a viewpoint allows (written as the format lists them).',
    );
    // The kernel lists each beside the metamodel's, by its name in the language asked for, and one with no name by
    // the end of its IRI: what the toolbar offers a view. And it holds a view of one to the types it allows.
    const viewpoints = new SparqlViewpointManager(store);
    const listed = (language?: string) => viewpoints.getViewpoints(language).filter((v) => v.iri.startsWith(ns)).map((v) => [v.iri, v.label]);
    const ownByName = [[goals, 'Goal Contribution'], [infrastructureUsage, 'Infrastructure Usage'], [introductory, 'Introductory'], [principles, 'Principles']];
    expect(listed()).toEqual([...ownByName, [desk, 'Front desk'], [plain, 'vp plain']]);
    expect(listed('nl')).toEqual([...ownByName, [desk, 'Balie'], [plain, 'vp plain']]);
    // A view of one is held to the types it allows, an element type with those under it, the relationship types
    // apart; one that allows no type by name holds a view to none.
    const permits = (iri: string) => {
      const { elements, relationships } = viewpoints.getPermittedTypes(iri);
      return [elements.map((t) => t.slice(AM.length)).sort(), relationships.map((t) => t.slice(AM.length)).sort()];
    };
    expect(permits(desk)).toEqual([['BusinessActor', 'BusinessRole', 'Junction_And'], ['Assignment', 'Serving']]);
    expect(permits(plain)).toEqual([['BusinessObject', 'Contract'], []]);
    expect(permits(principles)).toEqual([[], []]);
  });

  it('keeps what the model’s metadata says in Dublin Core’s elements, on the model, and counts what else the metadata holds (AX-32)', () => {
    const DC = NAMESPACES.dc;
    const dublinCore = (iri: string) => Object.fromEntries(['title', 'creator', 'subject', 'rights'].map((name) => [name, said(iri, DC + name)]));
    // Straight in the metadata, under the schema's name as an export writes it: each element kept, one said twice
    // once, one that says nothing not at all, one of another vocabulary counted.
    const report = imported(`<metadata xmlns:dc="${DC}" xmlns:x="https://example.org/x#">
        <schema>Dublin Core</schema><schemaversion>1.1</schemaversion>
        <dc:title>The shop, as built</dc:title>
        <dc:creator>Acme Architecture</dc:creator><dc:creator>Acme Operations</dc:creator><dc:creator>Acme Operations</dc:creator>
        <dc:subject/>
        <dc:rights xml:lang="en-GB">For Acme’s own use.</dc:rights>
        <x:reviewed>2026-03-01</x:reviewed>
      </metadata>`);
    expect(dublinCore(`${ns}model`)).toEqual({
      title: ['The shop, as built'],
      creator: ['Acme Architecture', 'Acme Operations'],
      subject: [],
      rights: ['For Acme’s own use.@en-gb'],
    });
    expect(report.notKept).toEqual({ ...ALL_KEPT, unread: { 'metadata-said-twice': 1, '<reviewed> in <metadata>': 1 } });
    expect(notKeptMessage(report.notKept)).toBe('Not kept: 1 element of the metadata that is not Dublin Core’s: reviewed (only Dublin Core’s are kept).');
    expect(exportedDifferentlyMessage(report.notKept)).toBe('Kept, but exported differently: 1 Dublin Core element of the metadata said twice (kept once).');

    // Under another name for the schema: the elements kept, the name and the version an export does not write counted.
    const named = imported(`<metadata xmlns:dc="${DC}"><schema>Our own</schema><schemaversion>2</schemaversion><dc:title>The shop</dc:title></metadata>`);
    expect(dublinCore(`${ns}model`).title).toEqual(['The shop']);
    expect(named.notKept.unread).toEqual({ 'metadata-schema-name': 1, 'metadata-schema-version': 1 });
    expect(notKeptMessage(named.notKept)).toBe(
      'Not kept:\n• the name of the metadata’s schema (an export writes Dublin Core)\n• the version of the metadata’s schema (an export writes 1.1)',
    );

    // Each schema's in a `<schemaInfo>`: Dublin Core's elements kept, each wrapper counted, with what else it holds.
    const wrapped = imported(`<metadata xmlns:dc="${DC}">
        <schemaInfo><schema>Dublin Core</schema><schemaversion>1.1</schemaversion><dc:title>The shop</dc:title></schemaInfo>
        <schemaInfo><schema>Another</schema><schemaversion>1.0</schemaversion></schemaInfo>
      </metadata>`);
    expect(dublinCore(`${ns}model`).title).toEqual(['The shop']);
    expect(wrapped.notKept.unread).toEqual({ 'metadata-grouped-by-schema': 2 });

    // Elements, and none of Dublin Core's: not read at all, the metadata counted once for all it holds.
    const other = imported(
      '<metadata xmlns:x="https://example.org/x#"><schema>Another</schema><schemaversion>1.0</schemaversion><x:reviewed>2026-03-01</x:reviewed><x:state>draft</x:state></metadata>',
    );
    expect(dublinCore(`${ns}model`)).toEqual({ title: [], creator: [], subject: [], rights: [] });
    expect(other.notKept.unread).toEqual({ 'metadata-without-dublin-core': 1 });
    expect(notKeptMessage(other.notKept)).toBe('Not kept: the model’s metadata, which holds none of Dublin Core’s elements (only those are kept).');
  });

  it('says nothing of metadata that holds no element: one that names its schema and nothing else says nothing of the model (AX-32)', () => {
    const DC = NAMESPACES.dc;
    // As many tools write it, under either name for the schema, straight or in a `<schemaInfo>`; with a Dublin Core
    // element that says nothing, which is none; and with nothing in it at all.
    for (const metadata of [
      '<metadata><schema>Dublin Core</schema><schemaversion>1.1</schemaversion></metadata>',
      '<metadata><schema>Another</schema><schemaversion>1.0</schemaversion></metadata>',
      '<metadata><schemaInfo><schema>Dublin Core</schema><schemaversion>1.1</schemaversion></schemaInfo></metadata>',
      `<metadata xmlns:dc="${DC}"><schema>Dublin Core</schema><schemaversion>1.1</schemaversion><dc:subject/><dc:title> </dc:title></metadata>`,
      '<metadata/>',
    ]) {
      const report = imported(metadata);
      expect(store.getQuads(nn(`${ns}model`), null, null).filter((q) => q.predicate.value.startsWith(DC))).toEqual([]);
      expect(report.notKept, metadata).toEqual(ALL_KEPT);
      expect(notKeptMessage(report.notKept), metadata).toBeUndefined();
      expect(exportedDifferentlyMessage(report.notKept), metadata).toBeUndefined();
    }
  });

  it('counts what the model does not come to hold for want of a type, an end, a view or a name, and a folder’s item it has no place for', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
        <element identifier="x"><name>Of no type</name></element>
        <element identifier="y" xsi:type="Gadget"><name>Of a type ArchiMate has not</name></element>
      </elements>
      <relationships>
        <relationship identifier="r" source="a" target="b" xsi:type="Assignment"/>
        <relationship identifier="r-none" source="a" target="b"/>
        <relationship identifier="r-end" source="a" target="y" xsi:type="Association"/>
      </relationships>
      <organizations>
        <item identifierRef="a"/>
        <item><label>People</label><item identifierRef="a"/><item identifierRef="a"/><item identifierRef="y"/></item>
        <item><label>People</label>
          <item identifierRef="b"><item identifierRef="a"/><item><label>Inside</label><item identifierRef="b"/></item></item>
        </item>
      </organizations>
      <views><diagrams>
        <view identifier="v" xsi:type="Diagram" viewpoint="Our own"><name>V</name>
          <node identifier="n-a" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"><viewRef ref="v"/></node>
          <node identifier="n-b" elementRef="b" xsi:type="Element" x="200" y="0" w="120" h="55"/>
          <node identifier="n-y" elementRef="y" xsi:type="Element" x="400" y="0" w="120" h="55"/>
          <node identifier="n-note" xsi:type="Label" x="0" y="200" w="120" h="55"><label>See</label><viewRef ref="v-gone"/></node>
          <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="n-a" target="n-b"/>
          <connection identifier="c-end" relationshipRef="r-end" xsi:type="Relationship" source="n-a" target="n-y"/>
          <connection identifier="c-note" xsi:type="Line" source="n-note" target="n-y"/>
        </view>
        <view identifier="w" xsi:type="Diagram" viewpoint="Layered"><name>W</name></view>
      </diagrams></views>`);
    expect([report.elementCount, report.relationshipCount, report.nodeCount, report.connectionCount, report.skippedNodes, report.unrecognizedTypes]).toEqual([
      2, 1, 2, 1, 1, ['Gadget'],
    ]);
    expect(report.notKept).toEqual({
      ...ALL_KEPT,
      unread: {
        // The one of no type; the one of a type ArchiMate has not is named with its type.
        'element-without-type': 1,
        // The one of no type, and the one that ends on what was not imported.
        'relationship-without-type': 1,
        'relationship-of-not-imported': 1,
        // The placement of what was not imported, and the lines that are of or end on something that is not there.
        'placement-of-not-imported': 1,
        'line-of-not-imported': 2,
        // A viewpoint ArchiMate 3.2 has none of that name for.
        'view-viewpoint-name': 1,
        // On a placement, which opens no view, and on a note, naming a view the file has not.
        'view-reference-off-note': 1,
        'view-reference-without-view': 1,
        // The second folder of one name, which is one folder with the first.
        'folder-named-as-another': 1,
        // In no folder; listed twice in one; and naming what was not imported.
        'entry-outside-folders': 1,
        'entry-listed-twice': 1,
        'entry-of-not-imported': 1,
        // What an item naming something lists, read as beside it: the one it names, and a folder, which holds its own.
        'entry-under-entry': 1,
        'folder-under-entry': 1,
      },
    });
    // What was not imported at all first, then the folders, then the views' viewpoints.
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n' +
        '• 1 element that says no type (not imported)\n' +
        '• 1 relationship that says no type (not imported)\n' +
        '• 1 relationship to or from what was not imported (not imported)\n' +
        '• 1 placement in a view of what was not imported\n' +
        '• 2 lines in a view of or to what was not imported\n' +
        '• 1 reference to a view the file does not have\n' +
        '• 1 reference to a view on a shape that is no note (only a note opens a view)\n' +
        '• 1 folder entry for what was not imported\n' +
        '• 1 viewpoint name that is neither the metamodel’s nor in the format’s list (its view has no viewpoint)',
    );
    // What the folders hold is kept — each thing once, the one outside any folder in none, what an item that names
    // something lists beside it — and said apart, not under *Not kept*: an export lists it another way than the file does.
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently:\n' +
        '• 1 folder named as another beside it (kept as one with the first of its name)\n' +
        '• 1 element, relationship or view listed outside any folder (it is in no folder, and an export lists only what a folder holds)\n' +
        '• 1 element, relationship or view listed under another (it is in the folder that one is in, where an export lists it)\n' +
        '• 1 folder listed under an element, a relationship or a view (kept beside that one, where an export writes it)\n' +
        '• 1 element, relationship or view listed twice in a folder (listed once)',
    );
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, unread: { 'entry-outside-folders': 7 } })).toBe(
      'Kept, but exported differently: 7 elements, relationships or views listed outside any folder (they are in no folder, and an export lists only what a folder holds).',
    );
    expect(notKeptMessage({ ...ALL_KEPT, unread: { 'entry-outside-folders': 7 } })).toBeUndefined();
    expect(notKeptMessage({ ...ALL_KEPT, unread: { 'entry-under-entry': 4, 'folder-under-entry': 2 } })).toBeUndefined();
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, unread: { 'entry-under-entry': 4, 'folder-under-entry': 2 } })).toBe(
      'Kept, but exported differently:\n' +
        '• 4 elements, relationships or views listed under another (they are in the folder that one is in, where an export lists them)\n' +
        '• 2 folders listed under an element, a relationship or a view (kept beside that one, where an export writes them)',
    );
    // The one listed under an item is in that item's folder, and the folder under it is a folder of that folder,
    // holding what it lists: the last folder that names a thing is the one it is in.
    expect(said(`${ns}element/a`, NAMESPACES.dcterms + 'isPartOf')).toEqual([`${ns}folder/people`]);
    expect(said(`${ns}folder/people--inside`, NAMESPACES.dcterms + 'isPartOf')).toEqual([`${ns}folder/people`]);
    expect(said(`${ns}element/b`, NAMESPACES.dcterms + 'isPartOf')).toEqual([`${ns}folder/people--inside`]);
    expect(report.folderCount).toBe(2);
  });

  it('counts a viewpoint an export names another way and a line’s end the file gives off what the line joins, and leaves a view of no name without one (AX-31)', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="ApplicationComponent"><name>A</name></element>
        <element identifier="b" xsi:type="DataObject"><name>B</name></element>
      </elements>
      <relationships>
        <relationship identifier="r" source="a" target="b" xsi:type="Access"/>
        <relationship identifier="q" source="b" target="r" xsi:type="Association"/>
      </relationships>
      <views><diagrams>
        <view identifier="v" xsi:type="Diagram" viewpoint="Application Co-operation"><name xml:lang="en"></name>
          <node identifier="n-a" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
          <node identifier="n-b" elementRef="b" xsi:type="Element" x="300" y="0" w="120" h="55"/>
          <node identifier="n-b2" elementRef="b" xsi:type="Element" x="150" y="200" w="120" h="55"/>
          <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="n-a" target="n-b">
            <sourceAttachment x="122" y="27"/><targetAttachment x="280" y="27"/>
          </connection>
          <connection identifier="d" relationshipRef="q" xsi:type="Relationship" source="n-b2" target="c">
            <sourceAttachment x="210" y="200"/><targetAttachment x="210" y="60"/>
          </connection>
          <connection identifier="e" relationshipRef="q" xsi:type="Relationship" source="n-b2" target="c">
            <sourceAttachment x="200" y="200"/><targetAttachment x="200" y="29"/>
          </connection>
        </view>
        <view identifier="w" xsi:type="Diagram" viewpoint="Application Cooperation"><name>W</name></view>
        <view identifier="u" xsi:type="Diagram" viewpoint="application cooperation viewpoint"><name>U</name></view>
      </diagrams></views>`);
    expect([report.viewCount, report.nodeCount, report.connectionCount]).toEqual([3, 3, 3]);
    expect(report.notKept).toEqual({
      ...ALL_KEPT,
      // *Application Co-operation* and *application cooperation viewpoint* are the viewpoint the format lists as
      // *Application Cooperation*, which is how an export names it.
      viewpointNames: 2,
      // 2 off its node is that node's end; 20 off is not, nor is one 33 off the line it ends on; one 2 off that line is.
      lineEnds: 2,
    });
    expect(notKeptMessage(report.notKept)).toBeUndefined();
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently:\n• the spelling of 2 viewpoint names (written as the format lists them)\n' +
        '• 2 line ends given off what the line joins (kept as a bend)',
    );
    // The view the file gives no name has none, as an element has; the others theirs.
    expect(['v', 'w', 'u'].map((id) => said(`${ns}view/${id}`, SKOS + 'prefLabel'))).toEqual([[], ['W@en'], ['U@en']]);
  });

  it('reads a Label that holds nodes as a group, which alone holds any, and says so; one that holds nothing drawn is a note (AX-27)', () => {
    const report = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams>
        <view identifier="v" xsi:type="Diagram"><name>V</name>
          <node identifier="box" xsi:type="Label" x="10" y="10" w="300" h="200"><label>Front desk</label>
            <node identifier="n-a" elementRef="a" xsi:type="Element" x="40" y="60" w="120" h="55"/>
          </node>
          <node identifier="opens" xsi:type="Label" x="400" y="10" w="300" h="200"><label>Details</label><viewRef ref="w"/>
            <node identifier="inner" xsi:type="Label" x="420" y="60" w="120" h="55"><label>Inside</label></node>
          </node>
          <node identifier="hollow" xsi:type="Label" x="10" y="300" w="300" h="200"><label>Hollow</label>
            <node identifier="n-gone" elementRef="gone" xsi:type="Element" x="40" y="340" w="120" h="55"/>
          </node>
        </view>
        <view identifier="w" xsi:type="Diagram"><name>W</name></view>
      </diagrams></views>`);
    const local = (iri: string | undefined) => iri?.slice(iri.indexOf('#node-') + '#node-'.length);
    const nodes = new OxigraphViewManager(store).getNodes(`${ns}view/v`);
    expect(nodes.map((n) => [local(n.nodeIri), n.figure?.kind, n.figure?.text, local(n.parentNodeIri)]).sort()).toEqual([
      // A group, with its text; the view it named is not kept, a group opening none.
      ['box', 'group', 'Front desk', undefined],
      // Holding a node that is not drawn, it holds nothing: a note.
      ['hollow', 'note', 'Hollow', undefined],
      ['inner', 'note', 'Inside', 'opens'],
      ['n-a', undefined, undefined, 'box'],
      ['opens', 'group', 'Details', undefined],
    ]);
    // The placement of what was not imported, and the view a note named that is read as a group, which opens none.
    expect(report.notKept).toEqual({ ...ALL_KEPT, notesHoldingNodes: 2, unread: { 'placement-of-not-imported': 1, 'view-reference-off-note': 1 } });
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept:\n• 1 placement in a view of what was not imported\n' +
        '• 1 reference to a view on a shape that is no note (only a note opens a view)',
    );
    expect(exportedDifferentlyMessage(report.notKept)).toBe('Kept, but exported differently: 2 notes that hold other nodes (read as a group).');
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, notesHoldingNodes: 1 })).toBe('Kept, but exported differently: 1 note that holds other nodes (read as a group).');
  });

  it('keeps the identifier the file gives the model, an element, a relationship, a view, a folder, a node and a line, as that alone, and says of an item’s that has no place (AX-29)', () => {
    const report = imported(`<elements>
        <element identifier="e-desk" xsi:type="BusinessActor"><name>Front desk</name></element>
        <element identifier="e-shed" xsi:type="Facility"><name>Shed</name></element>
      </elements>
      <relationships><relationship identifier="r-uses" xsi:type="Association" source="e-desk" target="e-shed"/></relationships>
      <organizations>
        <item identifier="f-business"><label>Business</label>
          <item identifier="f-people"><label>People</label><item identifier="i-desk" identifierRef="e-desk"/></item>
        </item>
        <item><label>Sites</label><item identifierRef="e-shed"/></item>
        <item><label>Views</label><item identifierRef="v-office"/></item>
        <item identifier="f-views-again"><label>Views</label></item>
        <item identifier="f-views-third"><label>Views</label></item>
      </organizations>
      <views><diagrams>
        <view identifier="v-office" xsi:type="Diagram"><name>Office</name>
          <node identifier="n-desk" elementRef="e-desk" xsi:type="Element" x="20" y="40" w="120" h="55"/>
          <node identifier="n-shed" elementRef="e-shed" xsi:type="Element" x="220" y="40" w="120" h="55"/>
          <node identifier="n-note" xsi:type="Label" x="20" y="140" w="120" h="55"><label>Open in season</label></node>
          <connection identifier="c-uses" relationshipRef="r-uses" xsi:type="Relationship" source="n-desk" target="n-shed"/>
          <connection identifier="c-note" xsi:type="Line" source="n-note" target="n-desk"/>
        </view>
      </diagrams></views>`);
    const identifiers = Object.fromEntries(
      store
        .getQuads(null, nn(NAMESPACES.dcterms + 'identifier'), null, DEFAULT_GRAPH)
        .map((q) => [q.subject.value.slice(ns.length), `${q.object.value}${(q.object as { language?: string }).language ? '@' : ''}`]),
    );
    expect(identifiers).toEqual({
      model: 'id-shop',
      'element/e-desk': 'e-desk',
      'element/e-shed': 'e-shed',
      'relationship/r-uses': 'r-uses',
      'view/v-office': 'v-office',
      // A folder's notation is its path; the identifier of its item is its own.
      'folder/business': 'f-business',
      'folder/business--people': 'f-people',
      // Folders of one name side by side are one, with the first identifier given: the first *Views* gives none.
      'folder/views': 'f-views-again',
      // What is drawn: an element's node, a note, a relationship's line and a line that stands for none.
      'view/v-office#node-n-desk': 'n-desk',
      'view/v-office#node-n-shed': 'n-shed',
      'view/v-office#node-n-note': 'n-note',
      'view/v-office#link-c-uses': 'c-uses',
      'view/v-office#link-c-note': 'c-note',
    });
    // One statement each.
    expect(store.getQuads(null, nn(NAMESPACES.dcterms + 'identifier'), null, DEFAULT_GRAPH)).toHaveLength(13);
    // Nothing is identified by a notation as well: a folder alone has one, its path.
    expect(
      store
        .getQuads(null, nn(NAMESPACES.skos + 'notation'), null, DEFAULT_GRAPH)
        .map((q) => `${q.subject.value.slice(ns.length)} ${q.object.value}`)
        .sort(),
    ).toEqual(['folder/business business', 'folder/business--people business--people', 'folder/sites sites', 'folder/views views']);
    // An item that names something has no place for an identifier of its own; a folder named as one beside it is one.
    expect(report.notKept).toEqual({ ...ALL_KEPT, unread: { 'entry-identifier': 1, 'folder-named-as-another': 2 } });
    expect(notKeptMessage(report.notKept)).toBe('Not kept: the identifier of 1 folder entry (only a folder keeps one).');
    expect(exportedDifferentlyMessage(report.notKept)).toBe(
      'Kept, but exported differently: 2 folders named as another beside them (kept as one with the first of their name).',
    );
  });

  it('counts a line’s width a look has no place for, the format’s 0; a place, a size and a font’s size that are not whole; and a view with a place below zero', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>A</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>B</name></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment"/></relationships>
      <views><diagrams>
        <view identifier="v" xsi:type="Diagram"><name>V</name>
          <node identifier="n-a" elementRef="a" xsi:type="Element" x="0" y="10.5" w="120" h="55">
            <style lineWidth="0"><font name="Arial" size="9.5"/></style>
          </node>
          <node identifier="n-b" elementRef="b" xsi:type="Element" x="300" y="0" w="120.0" h="55">
            <style lineWidth="2"><font name="Arial" size="10"/></style>
          </node>
          <connection identifier="c" relationshipRef="r" xsi:type="Relationship" source="n-a" target="n-b">
            <bendpoint x="200" y="86.5"/>
          </connection>
        </view>
      </diagrams></views>`);
    // 10.5, 9.5 and 86.5; 120.0 is whole.
    expect(report.notKept).toEqual({ ...ALL_KEPT, fractions: 3, unread: { 'line-width': 1 } });
    expect(notKeptMessage(report.notKept)).toBe('Not kept: 1 line width of 0 or not a whole number (drawn at the usual width).');
    expect(exportedDifferentlyMessage(report.notKept)).toBe('Kept, but exported differently: 3 numbers of a place or a size that are not whole (written rounded).');
    // A place below zero, which the format has none of: its view is moved whole when written.
    const below = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams>
        <view identifier="v" xsi:type="Diagram"><name>V</name><node identifier="n-a" elementRef="a" xsi:type="Element" x="-6" y="10" w="120" h="55"/></view>
        <view identifier="w" xsi:type="Diagram"><name>W</name><node identifier="n-a2" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/></view>
      </diagrams></views>`);
    expect(below.notKept).toEqual({ ...ALL_KEPT, movedViews: 1 });
    expect(notKeptMessage(below.notKept)).toBeUndefined();
    expect(exportedDifferentlyMessage(below.notKept)).toBe(
      'Kept, but exported differently: the place of 1 view that has something left of or above the origin (an export moves it whole).',
    );
    // A file of which nothing else is not kept.
    const one = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="n-a" elementRef="a" xsi:type="Element" x="0.5" y="10" w="120" h="55"/>
      </view></diagrams></views>`);
    expect(one.notKept).toEqual({ ...ALL_KEPT, fractions: 1 });
    expect(exportedDifferentlyMessage(one.notKept)).toBe('Kept, but exported differently: 1 number of a place or a size that is not whole (written rounded).');
  });

  it('says what it made of a file, and what the model holds that the file does not: a view where it has none, a layout where it places nothing', () => {
    const report = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>`);
    expect(importedMessage({ ...report, autoPlaced: 1 })).toBe(
      'Imported 1 elements, 0 relationships, 0 views. The file has no view: its element is laid out on one made for the model, which an export holds.',
    );
    expect(importedMessage({ ...report, elementCount: 12, folderCount: 2, autoPlaced: 12 })).toBe(
      'Imported 12 elements, 0 relationships, 0 views, 2 folders. ' +
        'The file has no view: its 12 elements are laid out on one made for the model, which an export holds.',
    );
    // A file of no elements, or of none the metamodel has.
    expect(importedMessage({ ...report, elementCount: 0, autoPlaced: 0 })).toBe(
      'Imported 0 elements, 0 relationships, 0 views. The file has no view: an empty one is made for the model, which an export holds.',
    );
    // Views that place nothing: the elements are laid out on one of them.
    expect(importedMessage({ ...report, elementCount: 12, viewCount: 2, autoPlaced: 12 })).toBe(
      'Imported 12 elements, 0 relationships, 2 views. The file places nothing on a view: its 12 elements are laid out on one of its views, which an export holds.',
    );
    // A file that draws its views: nothing is added.
    expect(importedMessage({ ...report, elementCount: 12, viewCount: 2, autoPlaced: 0 })).toBe('Imported 12 elements, 0 relationships, 2 views.');
  });

  it('counts an attribute of the model nothing reads, and neither a namespace nor the place of a schema', () => {
    const parsed = parseArchiMateExchange(`<?xml version="1.0"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:dc="http://purl.org/dc/elements/1.1/"
          xsi:schemaLocation="http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd"
          identifier="id-shop" version="2.4" revision="7">
        <name xml:lang="en">Shop</name>
      </model>`);
    // Its version is read (AX-32).
    expect(parsed.modelVersion).toBe('2.4');
    expect(parsed.notRead).toEqual({ values: 0, stereotypeRefs: 0, units: 0, fractions: 0, unread: { '<model revision="…">': 1 } });
  });

  it('counts the namespace of a file that is not the format’s, which is read as a 3.x file and exported as one', () => {
    const older = parseArchiMateExchange(`<?xml version="1.0"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate" identifier="id-shop"><name xml:lang="en">Shop</name></model>`);
    expect(older.notRead?.unread).toEqual({ namespace: 1 });
    // Nothing of the model is lost by it, so it is no warning: it is said with what an export writes another way.
    expect(notKeptMessage({ ...ALL_KEPT, ...older.notRead })).toBeUndefined();
    expect(exportedDifferentlyMessage({ ...ALL_KEPT, ...older.notRead })).toBe(
      'Kept, but exported differently: the file’s namespace, which is not the format’s (read as an ArchiMate 3.x file, and exported as one).',
    );
    const none = parseArchiMateExchange(`<?xml version="1.0"?><model identifier="id-shop"><name xml:lang="en">Shop</name></model>`);
    expect(none.notRead?.unread).toEqual({ namespace: 1 });
    const draft = parseArchiMateExchange(`<?xml version="1.0"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate/4.0/" identifier="id-shop"><name xml:lang="en">Shop</name></model>`);
    expect(draft.notRead).toBeUndefined();
  });

  it('imports the view of a file in ArchiMate 2.1’s form, and says what of the file is not kept: a property named by 2.1’s definitions', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><label xml:lang="en">Clerk</label>
          <properties><property identifierref="pd-owner"><value xml:lang="en">Sales</value></property></properties>
        </element>
      </elements>
      <organization>
        <item><label xml:lang="en">Views</label><item identifierref="v-main"/></item>
        <item><label xml:lang="en"></label><item identifierref="a"/></item>
      </organization>
      <propertydefs><propertydef identifier="pd-owner" name="Owner" type="string"/></propertydefs>
      <views><view identifier="v-main" viewpoint="Layered"><label xml:lang="en">Main</label>
        <node identifier="n-a" elementref="a" x="0" y="0" w="120" h="55"/>
      </view></views>`);
    // The element and its property's value are kept, the property with no name; the view, straight in <views>, is
    // imported with its placement (AX-38), named by its label, and the folder that lists it holds it; the folder
    // whose label says nothing is a folder with no name (AX-37).
    expect([report.elementCount, report.viewCount, report.nodeCount, report.folderCount]).toEqual([1, 1, 1, 2]);
    expect(said(`${ns}view/v-main`, LABEL)).toEqual(['Main@en']);
    expect(said(`${ns}view/v-main`, NAMESPACES.dcterms + 'isPartOf')).toContain(`${ns}folder/views`);
    expect(said(`${ns}view/v-main#node-n-a`, NAMESPACES['arch-vis'] + 'archElement')).toEqual([`${ns}element/a`]);
    expect(report.notKept.unread).toEqual({ '<propertydefs> in <model>': 1, '<property identifierref="…">': 1 });
    expect(notKeptMessage(report.notKept)).toBe(
      'Not kept: the name of 1 property, which ArchiMate 2.1’s property definitions give and la-gram does not read (it is kept without a name).',
    );
    expect(notKeptMessage({ ...ALL_KEPT, unread: { '<property identifierref="…">': 3 } })).toBe(
      'Not kept: the names of 3 properties, which ArchiMate 2.1’s property definitions give and la-gram does not read (each is kept without a name).',
    );
    // Its definitions alone, named by no property.
    expect(notKeptMessage({ ...ALL_KEPT, unread: { '<propertydefs> in <model>': 1 } })).toBe(
      'Not kept: the property definitions in ArchiMate 2.1’s form, which la-gram does not read (no property names one).',
    );
  });

  it('reads a view as ArchiMate 2.1 writes one, among the file’s diagrams: named by its labels, 2.1’s spellings, a group marked one or holding nodes, a note (AX-38)', () => {
    const report = imported(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><label xml:lang="en">Clerk</label></element>
        <element identifier="b" xsi:type="BusinessRole"><label xml:lang="en">Cashier</label></element>
      </elements>
      <relationships><relationship identifier="r" source="a" target="b" xsi:type="Assignment"/></relationships>
      <views>
        <view identifier="v-old" viewpoint="Layered">
          <label xml:lang="en">Front office</label><label xml:lang="nl">Balie</label><label xml:lang="en">Counter</label>
          <documentation xml:lang="en">Who sits where.</documentation>
          <node identifier="g" x="0" y="0" w="400" h="200" type="group"><label xml:lang="en">Desk</label>
            <node identifier="n-a" elementref="a" x="20" y="40" w="120" h="55"/>
          </node>
          <node identifier="h" x="0" y="220" w="400" h="120"><label xml:lang="en">Till</label>
            <node identifier="n-b" elementref="b" x="20" y="250" w="120" h="55"/>
          </node>
          <node identifier="t" x="440" y="0" w="160" h="60"><label xml:lang="en">Closed on Sunday</label></node>
          <node identifier="e" x="440" y="100" w="160" h="60"/>
          <node identifier="w" x="440" y="200" w="160" h="60" type="widget"><label>Clock</label></node>
          <connection identifier="c-r" relationshipref="r" source="n-a" target="n-b"><bendpoint x="80" y="210"/></connection>
          <connection identifier="c-t" source="t" target="n-a"><label xml:lang="en">see the sign</label></connection>
        </view>
        <diagrams>
          <view identifier="v-new" xsi:type="Diagram"><name xml:lang="en">Later</name>
            <node identifier="n2" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
          </view>
        </diagrams>
      </views>`);
    const { 'arch-vis': VIS, dcterms: DCTERMS } = NAMESPACES;
    const view = `${ns}view/v-old`;
    // Both views; the one straight in <views> named by its labels, one a language.
    expect(store.getQuads(null, nn(RDF + 'type'), nn(ARCH + 'Diagram'), DEFAULT_GRAPH).map((q) => q.subject.value).sort()).toEqual([`${ns}view/v-new`, view]);
    expect([said(view, LABEL), said(view, SKOS + 'definition'), said(view, DCTERMS + 'identifier')]).toEqual([['Balie@nl', 'Front office@en'], ['Who sits where.@en'], ['v-old']]);
    expect(said(view, ARCH + 'viewConformsToViewpoint')).toEqual([exchangeViewpointIri('Layered')]);
    // What each node is: a placement where it names an element (`elementref`); a group where it is marked one, or
    // holds nodes; a note else, with a label or without. One of a type la-gram does not know is not drawn.
    const kind = (id: string) => said(`${view}#node-${id}`, RDF + 'type').map((type) => type.slice(VIS.length));
    expect(['g', 'h', 't', 'e', 'w', 'n-a', 'n-b'].map(kind)).toEqual([['ContainerNode'], ['ContainerNode'], ['LabelNode'], ['LabelNode'], [], ['ArchNode'], ['ArchNode']]);
    expect(['g', 'h', 't', 'e'].map((id) => said(`${view}#node-${id}`, LABEL))).toEqual([['Desk@en'], ['Till@en'], ['Closed on Sunday@en'], []]);
    expect(['n-a', 'n-b'].map((id) => said(`${view}#node-${id}`, VIS + 'archElement'))).toEqual([[`${ns}element/a`], [`${ns}element/b`]]);
    expect(['n-a', 'n-b'].map((id) => said(`${view}#node-${id}`, VIS + 'inNode'))).toEqual([[`${view}#node-g`], [`${view}#node-h`]]);
    // A line's relationship (`relationshipref`), and a line of no relationship with what it says.
    expect(said(`${view}#link-c-r`, VIS + 'archRelationship')).toEqual([`${ns}relationship/r`]);
    expect([said(`${view}#link-c-t`, VIS + 'archRelationship'), said(`${view}#link-c-t`, LABEL)]).toEqual([[], ['see the sign@en']]);
    expect([report.viewCount, report.nodeCount, report.figureCount, report.connectionCount, report.skippedNodes]).toEqual([2, 3, 4, 2, 1]);
    // Said: the view's second label in English, and the shape of a type la-gram does not know.
    expect(report.notKept).toEqual({ ...ALL_KEPT, unread: { 'second-label': 1, 'placement-of-not-imported': 1 } });
  });

  it('names the first eight of what la-gram has no place for, with where each is, and says how many others', () => {
    const unread = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((name, at) => [`<${name}> in <model>`, at + 1]));
    expect(notKeptMessage({ ...ALL_KEPT, unread })).toBe(
      'Not kept: what la-gram has no place for: <a> in the model, 2 × <b> in the model, 3 × <c> in the model, 4 × <d> in the model, ' +
        '5 × <e> in the model, 6 × <f> in the model, 7 × <g> in the model, 8 × <h> in the model and 2 others.',
    );
    // An element in one element or in several, an attribute on one or on several, and what is in an element it has no
    // words for.
    expect(
      notKeptMessage({
        ...ALL_KEPT,
        unread: { '<extensions> in <model>': 1, '<relationship strength="…">': 15, '<type> in <connection>': 2, '<x> in <odd>': 1, '<view revision="…">': 1 },
      }),
    ).toBe(
      'Not kept: what la-gram has no place for: <extensions> in the model, the attribute strength on 15 relationships, ' +
        '2 × <type> in lines, the attribute revision on a view, <x> in <odd>.',
    );
  });

  it('says nothing where everything is kept', () => {
    const report = imported(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>`);
    expect(report.notKept).toEqual(ALL_KEPT);
    expect(notKeptMessage(report.notKept)).toBeUndefined();
    expect(notKeptMessage({ ...ALL_KEPT, stereotypeRefs: 2 })).toBe('Not kept: 2 references to a stereotype (the format defines none to refer to).');
  });
});
