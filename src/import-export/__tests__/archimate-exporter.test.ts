// @vitest-environment jsdom
/**
 * *File › Export ArchiMate exchange…*: the model read from the store and written as an ArchiMate Model Exchange File
 * (AX-13–AX-17). Each case writes something into a store — by the import, or as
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
import { newFolder } from '@linked.archi/kernel/model-manager/folders.js';
import { newOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { applyExchangeModel, ARCHIMATE_NS, parseArchiMateExchange, type ExchangeModel } from '../archimate-importer.js';
import {
  EXCHANGE_XMLNS,
  exportMessage,
  identifierOf,
  readExchangeModel,
  writeArchiMateExchange,
  type ExportLeftOut,
  type ExportReport,
} from '../archimate-exporter.js';
import { schemaErrors } from './exchange-schema.js';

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
    // The identifier its file gave it (AX-23).
    expect(root.getAttribute('identifier')).toBe('id-m');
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
    // The file's, which the model keeps (AX-23), then one for each name: each named in the model's language.
    const en = (value: string) => [{ value, lang: 'en' }];
    expect(model.propertyDefinitions).toEqual([
      { id: 'pd-o', name: 'Owner', names: en('Owner'), type: 'string' },
      { id: 'propid-1', name: 'Cost', names: en('Cost'), type: 'string' },
      { id: 'propid-2', name: 'Region', names: en('Region'), type: 'string' },
    ]);
    expect(back.elements[0]!.properties).toEqual([
      { propertyId: 'propid-1', name: 'Cost', value: '100' },
      { propertyId: 'propid-1', name: 'Cost', value: '200' },
      { propertyId: 'pd-o', name: 'Owner', value: 'Team' },
      { propertyId: 'propid-2', name: 'Region', value: 'EU' },
    ]);
    expect([...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'propertyDefinition')].map((d) => d.getAttribute('type'))).toEqual(['string', 'string', 'string']);
  });

  it('writes a property’s value in its language, where the model says it in one (AX-23)', () => {
    importXml(file('<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>'));
    const actor = `${NS}element/a`;
    // A pair whose value is in a language, as a model made elsewhere may hold one; and one in none.
    const pair = nn(`${actor}/property/segment`);
    const says = (subject: NamedNode, predicate: string, object: Quad['object']) => DataFactory.quad(subject, nn(predicate), object) as unknown as Quad;
    store.addQuads([
      says(nn(actor), NAMESPACES.schema + 'additionalProperty', pair),
      says(pair, NAMESPACES.rdf + 'type', nn(NAMESPACES.schema + 'PropertyValue')),
      says(pair, NAMESPACES.schema + 'name', DataFactory.literal('Segment') as unknown as Quad['object']),
      says(pair, NAMESPACES.schema + 'value', DataFactory.literal('Toerist', 'nl') as unknown as Quad['object']),
    ]);
    addCustomProperty(store, actor, 'Region', 'EU');
    const { back, doc } = exported();
    expect(back.elements[0]!.properties).toEqual([
      { propertyId: 'propid-1', name: 'Region', value: 'EU' },
      { propertyId: 'propid-2', name: 'Segment', value: 'Toerist', lang: 'nl' },
    ]);
    expect([...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'value')].map((v) => v.getAttribute('xml:lang'))).toEqual([null, 'nl']);
  });

  it('writes each value a property has in its one <property>, each in its language, as the schema lets it (AX-35)', async () => {
    importXml(
      file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name>
        <properties>
          <property propertyDefinitionRef="pd-segment"><value xml:lang="en">Tourist</value><value xml:lang="nl">Toerist</value></property>
          <property propertyDefinitionRef="pd-tags"><value>city</value><value>cargo</value><value>electric</value><value>city</value></property>
          <property propertyDefinitionRef="pd-tags"><value>fast</value></property>
        </properties></element></elements>
      <propertyDefinitions>
        <propertyDefinition identifier="pd-segment" type="string"><name xml:lang="en">Segment</name></propertyDefinition>
        <propertyDefinition identifier="pd-tags" type="string"><name xml:lang="en">Tags</name></propertyDefinition>
      </propertyDefinitions>`),
    );
    const { back, doc, xml } = exported();
    // A pair a <property>, two of one definition two; its values as the model lists them — one in no language first,
    // then by language and by text —, the one said twice once.
    expect(back.elements[0]!.properties).toEqual([
      { propertyId: 'pd-segment', name: 'Segment', value: 'Toerist', lang: 'nl', values: [{ value: 'Tourist', lang: 'en' }, { value: 'Toerist', lang: 'nl' }] },
      { propertyId: 'pd-tags', name: 'Tags', value: 'electric', values: [{ value: 'cargo' }, { value: 'city' }, { value: 'electric' }] },
      { propertyId: 'pd-tags', name: 'Tags', value: 'fast' },
    ]);
    expect([...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'property')].map((p) => p.children.length)).toEqual([2, 3, 1]);
    // The published schema lets a property have several values, so the file names it.
    expect(await schemaErrors(xml)).toEqual([]);
    expect(doc.documentElement.getAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'schemaLocation')).not.toBeNull();
  });

  it('writes an amount with its currency as a 3.x file writes one, its definition a currency, in a file that names no schema (AX-35)', () => {
    importXml(file('<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>'));
    const actor = `${NS}element/a`;
    // As la-gram's import writes one, and as a model made elsewhere may hold one: no definition is kept for it.
    addCustomProperty(store, actor, 'Budget', '450.50', undefined, undefined, 'EUR');
    addCustomProperty(store, actor, 'Region', 'EU');
    const { back, doc, report } = exported();
    expect(back.elements[0]!.properties).toEqual([
      { propertyId: 'propid-1', name: 'Budget', value: '450.50', currency: 'EUR' },
      { propertyId: 'propid-2', name: 'Region', value: 'EU' },
    ]);
    // The unit, then the amount; and the definition made for it a currency, which the import reads an amount of.
    expect([...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'field')].map((f) => [f.getAttribute('fieldRef'), f.textContent])).toEqual([
      ['unit', 'EUR'],
      ['value', '450.50'],
    ]);
    expect(back.propertyDefinitions!.map((d) => [d.id, d.type])).toEqual([
      ['propid-1', 'currency'],
      ['propid-2', 'string'],
    ]);
    expect(report.leftOut.currencies).toBe(0);
    // The published schemas have no fields in a value.
    expect(doc.documentElement.getAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'schemaLocation')).toBeNull();
  });

  it('writes back each property definition the model keeps, named by a property or not: its names, its type and the value it starts with (AX-23)', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name>
        <properties><property propertyDefinitionRef="pd-rate"><value>12.50</value></property></properties></element></elements>
      <propertyDefinitions>
        <propertyDefinition identifier="pd-rate" type="currency"><name xml:lang="en">Day rate</name><name xml:lang="nl">Dagprijs</name></propertyDefinition>
        <propertyDefinition identifier="pd-size" type="number"><name xml:lang="en">Wheel size</name><documentation xml:lang="en">In inches.</documentation></propertyDefinition>
        <propertyDefinition identifier="pd-city" type="string"><name xml:lang="en">City</name><defaultValue>Utrecht</defaultValue></propertyDefinition>
      </propertyDefinitions>`));
    const { back, doc } = exported();
    const en = (value: string) => ({ value, lang: 'en' });
    // The one a property names where the first such property is, then the others by identifier.
    expect(back.propertyDefinitions).toEqual([
      { id: 'pd-rate', name: 'Dagprijs', names: [en('Day rate'), { value: 'Dagprijs', lang: 'nl' }], type: 'currency' },
      { id: 'pd-city', name: 'City', names: [en('City')], type: 'string', defaults: [{ value: 'Utrecht' }] },
      { id: 'pd-size', name: 'Wheel size', names: [en('Wheel size')], documentations: [en('In inches.')], type: 'number' },
    ]);
    expect(back.elements[0]!.properties).toEqual([{ propertyId: 'pd-rate', name: 'Dagprijs', value: '12.50' }]);
    const city = [...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'propertyDefinition')].find((d) => d.getAttribute('identifier') === 'pd-city')!;
    expect(childNames(city)).toEqual(['name', 'defaultValue']);
  });

  it('gives a property whose name is none of its definition’s a definition of its own, beside the one kept', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name>
        <properties><property propertyDefinitionRef="pd-o" key="Steward"><value>Team</value></property></properties></element></elements>
      <propertyDefinitions><propertyDefinition identifier="pd-o" type="string"><name xml:lang="en">Owner</name></propertyDefinition></propertyDefinitions>`));
    const { back } = exported();
    expect(back.propertyDefinitions?.map((d) => [d.id, d.name])).toEqual([
      ['pd-o-2', 'Steward'],
      ['pd-o', 'Owner'],
    ]);
    expect(back.elements[0]!.properties).toEqual([{ propertyId: 'pd-o-2', name: 'Steward', value: 'Team' }]);
  });

  it('writes a group’s, a note’s and a line’s text as its label, in its language (AX-23)', () => {
    const { views } = importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name></element></elements>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>V</name>
        <node identifier="na" elementRef="a" xsi:type="Element" x="0" y="0" w="120" h="55"/>
        <node identifier="g" xsi:type="Container" x="0" y="100" w="300" h="200"><label xml:lang="nl">Balie</label></node>
        <node identifier="note" xsi:type="Label" x="400" y="0" w="120" h="55"><label>Why</label></node>
        <connection identifier="c" xsi:type="Line" source="note" target="na"><label xml:lang="de">siehe</label></connection>
      </view></diagrams></views>`));
    // One typed in la-gram, which the view manager writes in English.
    views.addFigure!(`${NS}view/v`, { kind: 'note', text: 'Typed here', bounds: { x: 400, y: 200, width: 120, height: 55 } }, `${NS}view/v#node-typed`);
    const { back } = exported();
    const view = back.views[0]!;
    expect(view.nodes.filter((n) => n.kind !== 'Element').map((n) => [n.id, n.labels])).toEqual([
      ['g', [{ value: 'Balie', lang: 'nl' }]],
      ['note', [{ value: 'Why', lang: 'en' }]],
      ['typed', [{ value: 'Typed here', lang: 'en' }]],
    ]);
    expect(view.connections.map((c) => [c.id, c.labels])).toEqual([['c', [{ value: 'siehe', lang: 'de' }]]]);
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
    const named = (name: string) => ({ name, labels: [{ value: name }] });
    expect(back.folders).toEqual([
      { id: 'application', ...named('Application'), folders: [], members: [] },
      {
        id: 'business',
        ...named('Business'),
        folders: [
          { id: 'business--roles', ...named('Roles'), folders: [], members: ['c'] },
          { id: 'business--empty', ...named('Empty'), folders: [], members: [] },
        ],
        members: ['b', 'a'],
      },
    ]);
    expect(report.folderCount).toBe(4);
  });

  it('writes a folder’s label in the language its name is in: its file’s, none where the file gave none, and that of one made here (AX-23)', () => {
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element></elements>
      <organizations>
        <item><label xml:lang="nl">Winkel</label><item identifierRef="a"/></item>
        <item><label>Other</label></item>
      </organizations>`));
    const made = newFolder(store, MODEL, 'Made here');
    store.addQuads(made.change.add);
    const { back, xml } = exported();
    expect(back.folders?.map((f) => [f.name, f.labels])).toEqual([
      ['Made here', [{ value: 'Made here', lang: 'en' }]],
      ['Other', [{ value: 'Other' }]],
      ['Winkel', [{ value: 'Winkel', lang: 'nl' }]],
    ]);
    expect(xml).toContain('<label xml:lang="nl">Winkel</label>');
    expect(xml).toContain('<label>Other</label>');
  });

  it('writes a label for each name of a folder, the one its path is named by first, so that the file read again names the folder alike (AX-33)', () => {
    // The first label names the folder's path. The kernel shows the English name, which is not the first here.
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element></elements>
      <organizations>
        <item>
          <label xml:lang="nl">Bedrijf</label><label xml:lang="en">Business</label><label xml:lang="de">Geschäft</label>
          <item><label xml:lang="fr">Rôles</label><label xml:lang="en">Roles</label><item identifierRef="a"/></item>
        </item>
      </organizations>`));
    const { back, xml } = exported();
    const [top] = back.folders ?? [];
    expect([top.id, top.name, top.labels]).toEqual([
      'bedrijf',
      'Bedrijf',
      [{ value: 'Bedrijf', lang: 'nl' }, { value: 'Geschäft', lang: 'de' }, { value: 'Business', lang: 'en' }],
    ]);
    expect([top.folders[0].id, top.folders[0].name, top.folders[0].labels]).toEqual([
      'bedrijf--rôles',
      'Rôles',
      [{ value: 'Rôles', lang: 'fr' }, { value: 'Roles', lang: 'en' }],
    ]);
    expect([...xml.matchAll(/<label xml:lang="(\w+)">([^<]+)</g)].map((label) => `${label[2]}@${label[1]}`)).toEqual([
      'Bedrijf@nl',
      'Geschäft@de',
      'Business@en',
      'Rôles@fr',
      'Roles@en',
    ]);

    // Read again, the folders are the ones they were, each saying the same.
    const ofFolders = () =>
      store
        .getQuads(null, null, null, DEFAULT_GRAPH)
        .filter((q) => q.subject.value.includes('/folder/'))
        .map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`)
        .sort();
    const before = ofFolders();
    expect(before.filter((line) => line.includes('schema.org/name'))).toHaveLength(5);
    store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
    importXml(xml);
    expect(ofFolders()).toEqual(before);

    // A second name in a language its path's name is in is not written: a label once a language.
    store.addQuads([DataFactory.quad(nn(`${NS}folder/bedrijf`), nn(NAMESPACES.schema + 'name'), DataFactory.literal('Aanbod', 'nl')) as unknown as Quad]);
    expect(exported().back.folders?.[0].labels?.filter((label) => label.lang === 'nl')).toEqual([{ value: 'Bedrijf', lang: 'nl' }]);
  });

  it('writes first the label that names a folder’s path, also when an earlier version made the path of a to z only', () => {
    // As a model imported or converted before 0.7.0 has it: `gesch-ft`, where the path is `geschäft` now.
    const folder = nn(`${NS}folder/gesch-ft`);
    const say = (predicate: string, object: unknown) => DataFactory.quad(folder as never, nn(predicate) as never, object as never) as unknown as Quad;
    importXml(file('<elements><element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element></elements>'));
    store.addQuads([
      say(NAMESPACES.rdf + 'type', nn(NAMESPACES.arch + 'Folder')),
      say(NAMESPACES.schema + 'name', DataFactory.literal('Business', 'en')),
      say(NAMESPACES.schema + 'name', DataFactory.literal('Geschäft', 'de')),
      say(NAMESPACES.skos + 'notation', DataFactory.literal('gesch-ft')),
      say(NAMESPACES.dcterms + 'isPartOf', nn(MODEL)),
    ]);
    const [written] = exported().back.folders ?? [];
    expect([written.id, written.labels]).toEqual(['geschäft', [{ value: 'Geschäft', lang: 'de' }, { value: 'Business', lang: 'en' }]]);
  });

  it('writes the model’s own viewpoints as a file defines them, each view referring to its own, and one of a listed name by that name (AX-34)', async () => {
    const defined = `<viewpoints>
        <viewpoint identifier="vp-desk">
          <name xml:lang="en">Front desk</name><name xml:lang="nl">Balie</name>
          <documentation xml:lang="en">Who does what at the desk.</documentation>
          <viewpointPurpose>Informing Designing</viewpointPurpose>
          <allowedElementType type="AndJunction"/><allowedElementType type="BusinessRole"/><allowedElementType type="BusinessActor"/>
          <allowedRelationshipType type="Serving"/><allowedRelationshipType type="Assignment"/>
        </viewpoint>
        <viewpoint identifier="vp-plain"><name></name><allowedElementType type="BusinessObject"/></viewpoint>
      </viewpoints>`;
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element></elements>
      <views>${defined}
        <diagrams>
          <view identifier="v-desk" xsi:type="Diagram" viewpointRef="vp-desk"><name>Desk</name></view>
          <view identifier="v-layered" xsi:type="Diagram" viewpoint="Layered"><name>Layered</name></view>
          <view identifier="v-plain" xsi:type="Diagram" viewpointRef="vp-plain"><name>Plain</name></view>
          <view identifier="v-principles" xsi:type="Diagram" viewpoint="Principles"><name>Principles</name></view>
        </diagrams>
      </views>`));
    // Each is in the model, as the app leaves what it has imported: a viewpoint is no element left out for that, and
    // one of a listed name still says nothing but its name.
    store.addQuads(
      ['vp-desk', 'vp-plain', 'PrinciplesViewpoint'].map((local) => DataFactory.quad(nn(`${NS}viewpoint/${local}`), nn(NAMESPACES.arch + 'inModel'), nn(MODEL)) as unknown as Quad),
    );
    const first = exported();
    // Each definition under its identifier, its parts in the format's order; one with no name written with an empty one.
    expect(first.back.viewpoints).toEqual([
      {
        id: 'vp-desk',
        names: [{ value: 'Front desk', lang: 'en' }, { value: 'Balie', lang: 'nl' }],
        documentations: [{ value: 'Who does what at the desk.', lang: 'en' }],
        purposes: ['Designing', 'Informing'],
        elementTypes: ['BusinessActor', 'BusinessRole', 'AndJunction'],
        relationshipTypes: ['Assignment', 'Serving'],
      },
      { id: 'vp-plain', elementTypes: ['BusinessObject'], relationshipTypes: [] },
    ]);
    // A view names the metamodel's viewpoint, or the one the format lists and the metamodel lacks; it refers to one
    // the model defines.
    expect(first.back.views.map((v) => [v.id, v.viewpoint, v.viewpointRef])).toEqual([
      ['v-desk', undefined, 'vp-desk'],
      ['v-layered', 'Layered', undefined],
      ['v-plain', undefined, 'vp-plain'],
      ['v-principles', 'Principles', undefined],
    ]);
    expect(first.report.leftOut).toMatchObject({ elements: 0, viewpoints: 0, viewpointStatements: 0 });
    // The format's schema takes it: the viewpoints before the diagrams, and a reference to one of them.
    expect(first.xml.indexOf('<viewpoints>')).toBeLessThan(first.xml.indexOf('<diagrams>'));
    expect(await schemaErrors(first.xml)).toEqual([]);

    // Read again, the viewpoints are the ones they were, each saying the same, and each view conforms to its own.
    const ofViewpoints = () =>
      store
        .getQuads(null, null, null, DEFAULT_GRAPH)
        .filter((q) => (q.subject.value.includes('/viewpoint/') && q.predicate.value !== NAMESPACES.arch + 'inModel') || q.predicate.value === NAMESPACES.arch + 'viewConformsToViewpoint')
        .map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`)
        .sort();
    const before = ofViewpoints();
    expect(before.filter((line) => line.includes('viewConformsToViewpoint'))).toHaveLength(4);
    store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
    importXml(first.xml);
    expect(ofViewpoints()).toEqual(before);
    expect(exported().xml).toBe(first.xml);

    // One made here, which keeps no identifier, is written under the last part of its IRI. What it says that the
    // format has no name for, and what an export does not write, is counted and said.
    const byHand = nn(`${NS}viewpoint/by-hand`);
    const AM = 'https://meta.linked.archi/archimate3/onto#';
    const says = (predicate: string, object: Quad['object']) => DataFactory.quad(byHand, nn(predicate), object) as unknown as Quad;
    store.addQuads([
      says(NAMESPACES.rdf + 'type', nn(NAMESPACES.arch + 'Viewpoint')),
      says(NAMESPACES.skos + 'prefLabel', DataFactory.literal('By hand', 'en') as unknown as Quad['object']),
      says(NAMESPACES.arch + 'includesConcept', nn(AM + 'BusinessActor')),
      says(NAMESPACES.arch + 'includesConcept', nn('https://example.org/other#Thing')),
      says(NAMESPACES.arch + 'viewpointHasPurpose', nn('https://meta.linked.archi/archimate3/viewpoints#Governing')),
      says(NAMESPACES.arch + 'viewType', nn(NAMESPACES.arch + 'Diagram')),
    ]);
    const second = exported();
    expect(second.back.viewpoints?.find((v) => v.id === 'by-hand')).toEqual({
      id: 'by-hand',
      names: [{ value: 'By hand', lang: 'en' }],
      elementTypes: ['BusinessActor'],
      relationshipTypes: [],
    });
    expect(second.report.leftOut.viewpointStatements).toBe(3);
    expect(exportMessage(second.report, 'shop.xml')).toContain('Left out: 3 statements of the model’s own viewpoints that an export does not write.');
    expect(await schemaErrors(second.xml)).toEqual([]);

    // A model that defines a viewpoint and has no view still writes it.
    store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
    importXml(file(`<elements><element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element></elements><views>${defined}</views>`));
    const third = exported();
    expect([third.back.views.length, third.back.viewpoints?.map((v) => v.id)]).toEqual([0, ['vp-desk', 'vp-plain']]);
    expect(await schemaErrors(third.xml)).toEqual([]);
  });

  it('identifies an element, a relationship, a view and a folder by the identifier it keeps, and by the last part of its IRI where it keeps none (AX-29)', () => {
    importXml(file(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>Buyer</name></element>
      </elements>
      <relationships><relationship identifier="r" xsi:type="Assignment" source="a" target="b"/></relationships>
      <organizations>
        <item identifier="f-people"><label>People</label><item identifierRef="a"/></item>
        <item><label>Other</label><item identifierRef="b"/></item>
      </organizations>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>Main</name></view></diagrams></views>`));
    const IDENTIFIER = nn(NAMESPACES.dcterms + 'identifier');
    /** `local` identified by `value`, or by nothing. */
    const identify = (local: string, value?: string) => {
      store.removeQuads(store.getQuads(nn(NS + local), IDENTIFIER, null, DEFAULT_GRAPH));
      if (value !== undefined) store.addQuads([DataFactory.quad(nn(NS + local), IDENTIFIER, DataFactory.literal(value)) as unknown as Quad]);
    };
    const written = () => {
      const { back } = exported();
      return {
        elements: back.elements.map((e) => e.id),
        relationships: back.relationships.map((r) => [r.id, r.source, r.target]),
        views: back.views.map((v) => v.id),
        folders: back.folders?.map((f) => [f.name, f.identifier, f.members]),
      };
    };
    // As the file gave them: a folder with its item's identifier, and none on one whose item had none.
    expect(written()).toEqual({
      elements: ['a', 'b'],
      relationships: [['r', 'a', 'b']],
      views: ['v'],
      folders: [
        ['Other', undefined, ['b']],
        ['People', 'f-people', ['a']],
      ],
    });
    expect(exported().xml).toContain('<item identifier="f-people">');

    // An identifier that is not the last part of the IRI is the one written, and what names the thing follows it.
    identify('element/a', 'id-customer-0001');
    identify('relationship/r', 'rel.7');
    identify('view/v', 'view_main');
    identify('folder/people', 'folder-1');
    expect(written()).toEqual({
      elements: ['id-customer-0001', 'b'],
      relationships: [['rel.7', 'id-customer-0001', 'b']],
      views: ['view_main'],
      folders: [
        ['Other', undefined, ['b']],
        ['People', 'folder-1', ['id-customer-0001']],
      ],
    });

    // One that keeps none — made here, or a copy — has the last part of its IRI; one that is no XML identifier is made
    // one; and one another has taken gets `-2` (AX-15).
    identify('element/a');
    identify('element/b', 'a');
    identify('view/v', '7 seats');
    identify('folder/people', 'a');
    expect(written()).toEqual({
      elements: ['a', 'a-2'],
      relationships: [['rel.7', 'a', 'a-2']],
      views: ['id-7_seats'],
      folders: [
        ['Other', undefined, ['a-2']],
        ['People', 'a-3', ['a']],
      ],
    });
  });

  it('identifies the model, a node and a line by the identifier it keeps; a model that keeps none by a notation it was given before, else by the last part of its IRI (AX-29)', () => {
    importXml(file(`<elements>
        <element identifier="a" xsi:type="BusinessActor"><name>Customer</name></element>
        <element identifier="b" xsi:type="BusinessRole"><name>Buyer</name></element>
      </elements>
      <relationships><relationship identifier="r" xsi:type="Assignment" source="a" target="b"/></relationships>
      <views><diagrams><view identifier="v" xsi:type="Diagram"><name>Main</name>
        <node identifier="n-a" elementRef="a" xsi:type="Element" x="20" y="40" w="120" h="55"/>
        <node identifier="n-b" elementRef="b" xsi:type="Element" x="220" y="40" w="120" h="55"/>
        <connection identifier="c-r" relationshipRef="r" xsi:type="Relationship" source="n-a" target="n-b"/>
      </view></diagrams></views>`));
    const IDENTIFIER = nn(NAMESPACES.dcterms + 'identifier');
    const NOTATION = nn(NAMESPACES.skos + 'notation');
    /** `iri` identified by `value`, or by nothing. */
    const identify = (iri: string, value?: string) => {
      store.removeQuads(store.getQuads(nn(iri), IDENTIFIER, null, DEFAULT_GRAPH));
      if (value !== undefined) store.addQuads([DataFactory.quad(nn(iri), IDENTIFIER, DataFactory.literal(value)) as unknown as Quad]);
    };
    const written = () => {
      const { back } = exported();
      const view = back.views[0]!;
      return { model: back.identifier, nodes: view.nodes.map((n) => n.id), connections: view.connections.map((c) => [c.id, c.source, c.target]) };
    };
    // As the file gave them.
    expect(written()).toEqual({ model: 'id-m', nodes: ['n-a', 'n-b'], connections: [['c-r', 'n-a', 'n-b']] });
    // The import keeps the model's as its identifier, and gives it no notation.
    expect(store.getQuads(nn(MODEL), NOTATION, null, DEFAULT_GRAPH)).toEqual([]);

    // An identifier that is not what the IRI holds is the one written, and what ends on the node follows it.
    identify(MODEL, 'id-other');
    identify(`${NS}view/v#node-n-a`, 'box.1');
    identify(`${NS}view/v#link-c-r`, 'line.1');
    expect(written()).toEqual({ model: 'id-other', nodes: ['box.1', 'n-b'], connections: [['line.1', 'box.1', 'n-b']] });

    // One that keeps none — drawn here — has what its IRI holds after `node-` or `link-`; the model, the last part of its IRI.
    identify(MODEL);
    identify(`${NS}view/v#node-n-a`);
    identify(`${NS}view/v#link-c-r`);
    expect(written()).toEqual({ model: 'model', nodes: ['n-a', 'n-b'], connections: [['c-r', 'n-a', 'n-b']] });

    // A model imported or converted before its identifier was kept so has one as its notation: read, where it keeps
    // no identifier, and passed over where it does.
    store.addQuads([DataFactory.quad(nn(MODEL), NOTATION, DataFactory.literal('id-earlier')) as unknown as Quad]);
    expect(written().model).toBe('id-earlier');
    identify(MODEL, 'id-now');
    expect(written().model).toBe('id-now');
  });

  it('identifies a property definition the model keeps by its identifier, and one kept before by its notation (AX-29)', () => {
    importXml(file(`<propertyDefinitions>
        <propertyDefinition identifier="pd-rate" type="number"><name xml:lang="en">Day rate</name></propertyDefinition>
      </propertyDefinitions>`));
    const definition = nn(`${MODEL}/attribute/pd-rate`);
    const IDENTIFIER = nn(NAMESPACES.dcterms + 'identifier');
    const NOTATION = nn(NAMESPACES.skos + 'notation');
    const said = (predicate: NamedNode) => store.getQuads(definition, predicate, null, DEFAULT_GRAPH).map((q) => q.object.value);
    expect([said(IDENTIFIER), said(NOTATION)]).toEqual([['pd-rate'], []]);
    expect(exported().back.propertyDefinitions?.map((d) => d.id)).toEqual(['pd-rate']);

    // Another identifier than its IRI holds is the one written.
    store.removeQuads(store.getQuads(definition, IDENTIFIER, null, DEFAULT_GRAPH));
    store.addQuads([DataFactory.quad(definition, IDENTIFIER, DataFactory.literal('pd-day-rate')) as unknown as Quad]);
    expect(exported().back.propertyDefinitions?.map((d) => d.id)).toEqual(['pd-day-rate']);

    // A definition imported before its identifier was kept so has it as its notation: read where it keeps no identifier.
    store.removeQuads(store.getQuads(definition, IDENTIFIER, null, DEFAULT_GRAPH));
    store.addQuads([DataFactory.quad(definition, NOTATION, DataFactory.literal('pd-earlier')) as unknown as Quad]);
    expect(exported().back.propertyDefinitions?.map((d) => d.id)).toEqual(['pd-earlier']);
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
          <style lineWidth="3"><lineColor r="255" g="0" b="0" a="80"/><fillColor r="0" g="255" b="0"/></style>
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
    // A line's fill too, where it has one of its own, as a file gives it (AX-23).
    expect(view!.connections[0]!.style).toEqual({ lineColor: '#ff0000cc', lineWidth: 3, fillColor: '#00ff00' });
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
    // The style's fill is for the nodes based on it: a line based on it is written with none.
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
      relationshipEnds: 1,
      placements: 1,
      lines: 1,
      shapes: 1,
      views: 2,
      viewpoints: 1,
      viewpointStatements: 0,
      multiplicities: 0,
      currencies: 0,
      highlights: 0,
    });
    // Several parts, each on a line of its own (AX-25).
    expect(exportMessage(report, 'shop.xml')).toBe(
      [
        'Exported 1 element, 0 relationships and 1 view to shop.xml.',
        'Left out:',
        '• 1 element and 1 relationship of types the exchange format does not have',
        '• 1 relationship to what was left out',
        '• 1 placement and 1 line of what was left out',
        '• 1 shape, which the format does not draw',
        '• 2 views that are not diagrams',
        '• the viewpoint of 1 view, which the format does not name',
      ].join('\n'),
    );
  });

  it('is said by counts alone when nothing is left out', () => {
    const report = { elementCount: 120, relationshipCount: 340, viewCount: 12, nodeCount: 0, connectionCount: 0, folderCount: 0, annotationCount: 0 };
    const none: ExportLeftOut = {
      elements: 0,
      relationships: 0,
      relationshipEnds: 0,
      placements: 0,
      lines: 0,
      shapes: 0,
      views: 0,
      viewpoints: 0,
      viewpointStatements: 0,
      multiplicities: 0,
      currencies: 0,
      highlights: 0,
    };
    expect(exportMessage({ ...report, leftOut: none }, 'shop.xml')).toBe('Exported 120 elements, 340 relationships and 12 views to shop.xml.');
    expect(exportMessage({ ...report, leftOut: { ...none, elements: 3 } }, 'shop.xml')).toBe(
      'Exported 120 elements, 340 relationships and 12 views to shop.xml. Left out: 3 elements of types the exchange format does not have.',
    );
  });
});

describe('annotations (AL-13, decision 10)', () => {
  it('writes them as the groups, notes and lines they are, part of the diagram, and counts them; their highlights left out and counted', () => {
    const { elements, relationships, views } = managers();
    const shop = elements.createElement(`${AM3}ApplicationComponent`, MODEL, { iri: `${NS}element/shop`, label: 'Web shop' }).value;
    const payments = elements.createElement(`${AM3}ApplicationComponent`, MODEL, { iri: `${NS}element/payments`, label: 'Payments' }).value;
    const serving = relationships.createQualifiedRelationship!({ typeIri: `${AM3}Serving`, sourceIri: shop, targetIri: payments, modelIri: MODEL, iri: `${NS}relationship/serving` }).iri;
    const view = views.createView('Diagram', undefined, { iri: `${NS}view/main`, label: 'Main', modelIri: MODEL }).value;
    const shopNode = views.addElementToView(view, shop, { x: 0, y: 0, width: 120, height: 55 }, { iri: `${view}#node-shop` });
    views.addElementToView(view, payments, { x: 300, y: 0, width: 120, height: 55 }, { iri: `${view}#node-payments` });
    const line = views.addRelationshipToView(view, serving, undefined, {}, { iri: `${view}#link-serving` })!;
    const overlay = newOverlayChange(store, MODEL, 'Board');
    store.addQuads(overlay.add);
    const group = views.addFigure!(view, { kind: 'group', text: 'Questions', bounds: { x: 0, y: 200, width: 300, height: 150 }, overlay: overlay.iri }, `${view}#node-questions`);
    const note = views.addFigure!(view, { kind: 'note', text: 'Ask about cost', bounds: { x: 20, y: 240, width: 140, height: 50 }, parentIri: group, overlay: overlay.iri }, `${view}#node-ask`);
    views.addConnector!(view, { sourceNodeIri: note, targetNodeIri: shopNode }, undefined, `${view}#link-ask`);
    // A shape of the overlay: no node in the format, as a shape of the diagram has none.
    views.addFigure!(view, { kind: 'shape', shapeType: `${NAMESPACES['arch-vis']}Ellipse`, bounds: { x: 400, y: 200, width: 80, height: 40 }, overlay: overlay.iri }, `${view}#node-oval`);
    views.setOverlayAppearance!(view, shopNode, overlay.iri, { fillColor: '#fce8e6' });
    views.setOverlayAppearance!(view, line, overlay.iri, { lineColor: '#d0021b' });

    const { back, report } = exported();
    const [main] = back.views;
    const named = new Map(main!.nodes.map((n) => [n.id, n.label ?? back.elements.find((e) => e.id === n.elementRef)?.name]));
    expect(main!.nodes.map((n) => [n.kind, named.get(n.id), n.parentId && named.get(n.parentId)]).sort()).toEqual([
      ['Container', 'Questions', undefined],
      ['Element', 'Payments', undefined],
      ['Element', 'Web shop', undefined],
      ['Label', 'Ask about cost', 'Questions'],
    ]);
    expect(main!.connections.map((c) => [named.get(c.source), named.get(c.target)]).sort()).toEqual([
      ['Ask about cost', 'Web shop'],
      ['Web shop', 'Payments'],
    ]);
    // Each written with the diagram's own look, not the highlight laid over it.
    expect(main!.nodes.find((n) => named.get(n.id) === 'Web shop')?.style?.fillColor).not.toBe('#fce8e6');
    expect(report.annotationCount).toBe(3);
    expect([report.leftOut.highlights, report.leftOut.shapes]).toEqual([2, 1]);
    expect(exportMessage(report, 'shop.xml')).toBe(
      [
        'Exported 2 elements, 1 relationship and 1 view to shop.xml. 3 annotations written as part of the diagram they are drawn over.',
        'Left out:',
        '• 1 shape, which the format does not draw',
        '• 2 highlights, which the format does not draw',
      ].join('\n'),
    );
  });

  it('says one annotation as one, and nothing of annotations in a model that has none', () => {
    const report = { elementCount: 1, relationshipCount: 0, viewCount: 1, nodeCount: 2, connectionCount: 0, folderCount: 0 };
    const none = { elements: 0, relationships: 0, relationshipEnds: 0, placements: 0, lines: 0, shapes: 0, views: 0, viewpoints: 0, viewpointStatements: 0, multiplicities: 0, currencies: 0, highlights: 0 };
    expect(exportMessage({ ...report, annotationCount: 1, leftOut: none }, 'shop.xml')).toBe(
      'Exported 1 element, 0 relationships and 1 view to shop.xml. 1 annotation written as part of the diagram it is drawn over.',
    );
    expect(exportMessage({ ...report, annotationCount: 0, leftOut: none }, 'shop.xml')).toBe('Exported 1 element, 0 relationships and 1 view to shop.xml.');
  });
});

describe('a concept of a class under one of the format’s types (gap X1)', () => {
  const EX = 'https://example.org/la/custom/';
  const SUBCLASS_OF = NAMESPACES.rdfs + 'subClassOf';
  const RDF_TYPE = NAMESPACES.rdf + 'type';
  const statement = (s: string, p: string, o: string, graph?: string) =>
    DataFactory.quad(nn(s), nn(p), nn(o), graph ? nn(graph) : DEFAULT_GRAPH) as unknown as Quad;

  it('is written as the type nearest above its class, its placements and lines with it, its class a specialization it is assigned (AX-24)', () => {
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

    const { back, report, doc } = exported();
    // A class under a specialization is of both: the gateway an edge service and a microservice.
    expect(back.elements.map((e) => [e.id, e.type, e.profiles])).toEqual([
      ['terms', 'Contract', ['Agreement']],
      ['gateway', 'ApplicationComponent', ['EdgeService', 'Microservice']],
      ['orders', 'ApplicationComponent', ['Microservice']],
      ['payments', 'ApplicationComponent', ['Microservice']],
      ['order', 'DataObject', undefined],
    ]);
    expect(back.relationships.map((r) => [r.id, r.type, r.accessType, r.source, r.target, r.profiles])).toEqual([
      ['read', 'Access', 'Read', 'orders', 'order', ['AuditRead']],
      ['flow', 'Flow', undefined, 'orders', 'payments', ['DataFlow']],
    ]);
    expect(back.views[0]!.nodes.map((n) => n.id)).toEqual(['n-orders', 'n-payments']);
    expect(back.views[0]!.connections.map((c) => [c.id, c.relationshipRef])).toEqual([['l-flow', 'flow']]);
    // Each class a profile definition, a specialization for the type it is under: one that keeps no identifier
    // by the last part of its IRI, and one that has no name by what it is called.
    expect(back.profileDefinitions).toEqual(
      [
        ['Agreement', 'Agreement', 'Contract'],
        ['AuditRead', 'Audit Read', 'Access'],
        ['DataFlow', 'Data Flow', 'Flow'],
        ['EdgeService', 'Edge Service', 'ApplicationComponent'],
        ['Microservice', 'Microservice', 'ApplicationComponent'],
      ].map(([id, name, type]) => ({ id, names: [{ value: name }], assignableTypes: [type], specialization: true })),
    );
    // Where a 3.x file has them: a concept's after its properties, the definitions before the views.
    expect(childNames(doc.documentElement).slice(-2)).toEqual(['profileDefinitions', 'views']);
    expect(report.leftOut).toMatchObject({ elements: 0, relationships: 0, placements: 0, lines: 0 });
    expect(exportMessage(report, 'shop.xml')).toBe('Exported 5 elements, 2 relationships and 1 view to shop.xml.');
  });

  it('is so for a class of a metamodel the model conforms to, in its document’s graph', () => {
    const document = `${EX}onto`;
    const declared = [statement(`${EX}Microservice`, SUBCLASS_OF, `${AM3}ApplicationComponent`, document)];
    store.addQuads(declared);
    try {
      managers().elements.createElement(`${EX}Microservice`, MODEL, { iri: `${NS}element/orders`, label: 'Orders' });
      const { back, report } = exported();
      expect(back.elements.map((e) => [e.id, e.type, e.profiles])).toEqual([['orders', 'ApplicationComponent', ['Microservice']]]);
      expect(back.profileDefinitions?.map((p) => [p.id, p.assignableTypes, p.specialization])).toEqual([['Microservice', ['ApplicationComponent'], true]]);
      expect(report.leftOut.elements).toBe(0);
    } finally {
      store.removeQuads(declared);
    }
  });

  it('is left out with its relationship, for an end the format does not hold', () => {
    store.addQuads([statement(`${EX}DataFlow`, SUBCLASS_OF, `${AM3}Flow`)]);
    const { elements, relationships } = managers();
    const a = elements.createElement(`${AM3}ApplicationComponent`, MODEL, { iri: `${NS}element/a`, label: 'A' }).value;
    // Of a type no metamodel loaded has.
    const b = elements.createElement(`${EX}Unknown`, MODEL, { iri: `${NS}element/b`, label: 'B' }).value;
    relationships.createQualifiedRelationship!({ typeIri: `${EX}DataFlow`, sourceIri: a, targetIri: b, modelIri: MODEL, iri: `${NS}relationship/flow` });
    const { back, report } = exported();
    expect(back.relationships).toEqual([]);
    expect(report.leftOut).toMatchObject({ elements: 1, relationshipEnds: 1 });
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

  it('writes an empty name for an element that has none, which the schema asks for, and none for a junction (AX-23, AX-26)', () => {
    const { elements } = managers();
    elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/a` });
    elements.createElement(`${AM3}Junction_And`, MODEL, { iri: `${NS}element/j` });
    const { back, doc, xml } = exported();
    // Read back, neither has a name: a name that says nothing is none.
    expect(back.elements.map((e) => [e.id, e.type, e.name])).toEqual([
      ['a', 'BusinessActor', undefined],
      ['j', 'AndJunction', undefined],
    ]);
    expect([...doc.getElementsByTagNameNS(EXCHANGE_XMLNS, 'element')].map((e) => [...e.children].map((c) => `${c.localName}=${c.textContent}`))).toEqual([['name='], []]);
    expect(xml).toContain('<element identifier="a" xsi:type="BusinessActor">\n      <name></name>');
    // A model made here, which keeps no identifier, is identified by the last part of its IRI.
    expect(doc.documentElement.getAttribute('identifier')).toBe('model');
  });

  it('names its schema where the schema holds the file, and none where it holds a profile or what comes with one (AX-26)', () => {
    const SCHEMA = 'http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd';
    const element = (inside = '') => `<elements><element identifier="a" xsi:type="BusinessActor"><name>A</name>${inside}</element></elements>`;
    const definitions = (inside: string) => `<propertyDefinitions>${inside}</propertyDefinitions>`;
    const named = (body: string) => {
      store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
      importXml(file(body));
      return exported().doc.documentElement.getAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'schemaLocation');
    };
    // What the published schemas declare: the six types of a property definition among it.
    expect(named(element())).toBe(SCHEMA);
    expect(named(element() + definitions('<propertyDefinition identifier="pd-rate" type="currency"><name>Day rate</name></propertyDefinition>'))).toBe(SCHEMA);
    // What they do not: a profile and the concept it is assigned, a definition's default, an attribute of a profile.
    const profile = '<profileDefinitions><profileDefinition identifier="pr-fleet" specialization="true"><name>Fleet</name><assignableType>BusinessActor</assignableType></profileDefinition></profileDefinitions>';
    expect(named(element('<profiles><profile profileDefinitionRef="pr-fleet"/></profiles>') + profile)).toBeNull();
    expect(named(element() + definitions('<propertyDefinition identifier="pd-city" type="string"><name>City</name><defaultValue>Utrecht</defaultValue></propertyDefinition>'))).toBeNull();
    expect(named(element() + definitions('<propertyDefinition identifier="pd-lease" type="date" profileDefinitionRef="pr-fleet"><name>Lease end</name></propertyDefinition>') + profile)).toBeNull();
  });

  it('writes what holds nodes as a Container, a note among it: the format lets no Label hold one (AX-27)', () => {
    const { elements, views } = managers();
    const a = elements.createElement(`${AM3}BusinessActor`, MODEL, { iri: `${NS}element/a`, label: 'A' }).value;
    const view = views.createView('Diagram', undefined, { iri: `${NS}view/v`, label: 'V', modelIri: MODEL }).value;
    // A note holding a node, as a model imported before 2026-12-13 may have one: the canvas puts nothing in a note.
    const note = views.addFigure!(view, { kind: 'note', bounds: { x: 10, y: 10, width: 300, height: 200 }, text: 'Front desk' }, `${view}#node-box`);
    const placed = views.addElementToView(view, a, { x: 40, y: 60, width: 120, height: 55 }, { iri: `${view}#node-na` });
    views.setNodeParent!(view, placed, note);
    views.addFigure!(view, { kind: 'note', bounds: { x: 400, y: 10, width: 180, height: 60 }, text: 'Remember the SLA' }, `${view}#node-plain`);
    const { back } = exported();
    expect(back.views[0]!.nodes.map((n) => [n.id, n.kind, n.parentId, n.label])).toEqual([
      ['box', 'Container', undefined, 'Front desk'],
      ['na', 'Element', 'box', undefined],
      ['plain', 'Label', undefined, 'Remember the SLA'],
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
