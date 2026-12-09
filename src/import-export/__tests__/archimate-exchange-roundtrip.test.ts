// @vitest-environment jsdom
/**
 * The ArchiMate exchange export read back (`.agents/tasks/archimate-exchange/`, AX-18): a file imported, exported and
 * imported again; the exported file against the original; a model made in la-gram and a converted one, exported and
 * imported. `archimate-roundtrip.xml` holds one of each thing the import reads (AX-13).
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataFactory, Parser, Writer } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { addCustomProperty } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { applyFolderChange, folderEntryIri, moveToFolder, newFolder } from '@linked.archi/kernel/model-manager/folders.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { applyExchangeModel, ARCHIMATE_NS, parseArchiMateExchange, type ExchangeModel } from '../archimate-importer.js';
import { readExchangeModel, writeArchiMateExchange } from '../archimate-exporter.js';

const nn = (v: string) => DataFactory.namedNode(v) as unknown as NamedNode;
const AM3 = ARCHIMATE_NS;
const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
const fixture = (path: string) => readFileSync(join(__dirname, '..', '..', '__tests__', 'fixtures', path), 'utf8');

let store: OxigraphRdfStore;
beforeAll(async () => {
  store = new OxigraphRdfStore();
  await new N3MetamodelLoader(new N3TtlParser(), store).loadBundledMetamodel('archimate3');
}, 30_000);
afterAll(() => store.dispose());
afterEach(() => clearModel());

/** The model's statements gone; the metamodel's stay. */
const clearModel = () => store.removeQuads(store.getQuads(null, null, null, DEFAULT_GRAPH));
/** The model's statements, each a line of N-Triples, sorted. */
const triples = () => store.getQuads(null, null, null, DEFAULT_GRAPH).map((q) => new Writer().quadToString(q.subject, q.predicate, q.object)).sort();

/** `xml` imported as *Import ArchiMate exchange…* imports it, into the model `{ns}model`: a type the ontology lacks left out. */
function importXml(xml: string, ns: string): void {
  const knownClass = (iri: string) => store.getQuads(nn(iri), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.owl + 'Class')).length > 0;
  applyExchangeModel(parseArchiMateExchange(xml), {
    store,
    elements: new OxigraphElementManager(store),
    relationships: new OxigraphRelationshipManager(store),
    views: new OxigraphViewManager(store),
    modelIri: `${ns}model`,
    modelNamespace: ns,
    knownClass,
  });
}

/** The model `{ns}model` exported: its structure, and its file. */
function exportModel(ns: string): { model: ExchangeModel; xml: string } {
  const { model } = readExchangeModel(store, `${ns}model`, { views: new OxigraphViewManager(store) });
  return { model, xml: writeArchiMateExchange(model) };
}

/** `xml` imported, exported, the model cleared and the export imported: the triples after each import. */
function readBack(xml: string, ns: string): { first: string[]; second: string[]; exported: string } {
  importXml(xml, ns);
  const first = triples();
  const { xml: exported } = exportModel(ns);
  clearModel();
  importXml(exported, ns);
  return { first, second: triples(), exported };
}

/** What the two lists do not share. */
function difference(first: readonly string[], second: readonly string[]): { onlyFirst: string[]; onlySecond: string[] } {
  const a = new Set(first);
  const b = new Set(second);
  return { onlyFirst: first.filter((l) => !b.has(l)), onlySecond: second.filter((l) => !a.has(l)) };
}

describe('a file imported, exported and imported again (AX-18)', () => {
  it.each([
    ['archimate-roundtrip.xml', 503],
    ['converters/archimate-line-ends.xml', 304],
    ['converters/archimate-payment-platform.xml', 232],
  ])('%s holds the same triples as after the first import', (path, count) => {
    const { first, second } = readBack(fixture(path), 'https://example.org/la/model/roundtrip/');
    expect(first).toHaveLength(count);
    expect(second).toEqual(first);
  });

  it('archimate-folders.xml holds the same, but the places of what the file lists after something left out, and in two folders named alike', () => {
    const ns = 'https://example.org/la/model/folders/';
    const { first, second } = readBack(fixture('converters/archimate-folders.xml'), ns);
    // *Application* lists the element of a type the ontology lacks second: imported, its place is kept for the
    // converter's positions; exported, the file has no such element, and *Order* comes second. The two *Misc*
    // folders, one folder (key design decision 72), listed theirs each at 1: exported, they are one list.
    const order = `${ns}element/id-data`;
    /** The statement of the position of *Order* in a folder: its list entry's. */
    const position = (folder: string, at: number) =>
      new Writer().quadToString(
        nn(folderEntryIri(`${ns}folder/${folder}`, order)),
        nn('https://schema.org/position'),
        DataFactory.literal(String(at), nn(NAMESPACES.xsd + 'integer')),
      );
    expect(difference(first, second)).toEqual({
      onlyFirst: [position('application', 3), position('other--misc', 1)].sort(),
      onlySecond: [position('application', 2), position('other--misc', 2)].sort(),
    });
  });

  it('writes a file holding the original’s model: every element, relationship, property, folder, view, node, bendpoint and style, under its own identifiers', () => {
    const original = fixture('archimate-roundtrip.xml');
    importXml(original, 'https://example.org/la/model/roundtrip/');
    const { xml } = exportModel('https://example.org/la/model/roundtrip/');
    // Compared as sets where order says nothing: the elements and relationships by identifier, the nodes and
    // lines of each view by identifier, a concept's properties by what they say.
    const normal = (m: ExchangeModel) => {
      const byId = <T extends { id: string }>(list: readonly T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
      const props = <T extends { properties?: unknown[] }>(x: T) =>
        x.properties ? { ...x, properties: [...x.properties].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) } : x;
      return {
        ...props(m),
        elements: byId(m.elements).map(props),
        relationships: byId(m.relationships).map(props),
        folders: [...(m.folders ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
        views: byId(m.views).map((v) => ({ ...props(v), nodes: byId(v.nodes), connections: byId(v.connections) })),
      };
    };
    expect(normal(parseArchiMateExchange(xml))).toEqual(normal(parseArchiMateExchange(original)));
  });
});

describe('what 3.1 has beyond the 3.0 format: an influence’s strength and a line’s ends (AX-21, AX-22)', () => {
  const NS = 'https://example.org/la/model/why/';
  const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="why">
  <name xml:lang="en">Why</name>
  <elements>
    <element identifier="id-costs" xsi:type="Driver"><name xml:lang="en">Costs</name></element>
    <element identifier="id-cheaper" xsi:type="Goal"><name xml:lang="en">Cheaper delivery</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-inf" source="id-costs" target="id-cheaper" xsi:type="Influence" modifier="++"/>
    <relationship identifier="id-assoc" source="id-costs" target="id-cheaper" xsi:type="Association"/>
  </relationships>
  <views>
    <diagrams>
      <view identifier="id-v" xsi:type="Diagram">
        <name xml:lang="en">Why</name>
        <node identifier="n-costs" elementRef="id-costs" xsi:type="Element" x="40" y="40" w="120" h="55"/>
        <node identifier="n-cheaper" elementRef="id-cheaper" xsi:type="Element" x="300" y="40" w="120" h="55"/>
        <connection identifier="c-inf" relationshipRef="id-inf" xsi:type="Relationship" source="n-costs" target="n-cheaper">
          <sourceAttachment x="160" y="50"/>
          <targetAttachment x="300" y="80"/>
        </connection>
        <connection identifier="c-assoc" relationshipRef="id-assoc" xsi:type="Relationship" source="n-costs" target="n-cheaper">
          <sourceAttachment x="160" y="67"/>
          <targetAttachment x="300" y="67"/>
        </connection>
      </view>
    </diagrams>
  </views>
</model>
`;

  it('imports the strength as am:influenceStrength, as the converter does, and a line’s given ends as its ends', () => {
    importXml(FILE, NS);
    expect(triples().filter((t) => t.includes('influenceStrength')).map((t) => t.trim())).toEqual([
      `<${NS}relationship/id-inf> <${AM3}influenceStrength> "++" .`,
    ]);
    const views = new OxigraphViewManager(store);
    const [view] = views.getViews(`${NS}model`);
    const route = (id: string) => views.getLinks(view!.iri).find((l) => l.linkIri.endsWith(id))!.waypoints;
    // Given, though the line with no bends would leave straight across at y 67 (Req 13.8).
    expect(route('c-inf')).toEqual([{ x: 160, y: 50 }, { x: 300, y: 80 }]);
    expect(route('c-assoc')).toEqual([{ x: 160, y: 67 }, { x: 300, y: 67 }]);
  });

  it('writes them back — an end its bends give left out — and reads the export back as the same triples', () => {
    const { first, second, exported } = readBack(FILE, NS);
    expect(second).toEqual(first);
    const doc = new DOMParser().parseFromString(exported, 'application/xml');
    const byId = (id: string) => [...doc.getElementsByTagName('*')].find((e) => e.getAttribute('identifier') === id)!;
    expect(byId('id-inf').getAttribute('modifier')).toBe('++');
    expect([...byId('c-inf').children].map((c) => `${c.localName} ${c.getAttribute('x')},${c.getAttribute('y')}`)).toEqual([
      'sourceAttachment 160,50',
      'targetAttachment 300,80',
    ]);
    expect(byId('c-assoc').children).toHaveLength(0);
  });
});

describe('a model exported and imported', () => {
  const ns = 'https://example.org/la/model/made/';
  const model = `${ns}model`;

  it('made in la-gram: the same concepts, folders, views and look, its identifiers kept from one export to the next', () => {
    const elements = new OxigraphElementManager(store);
    const relationships = new OxigraphRelationshipManager(store);
    const views = new OxigraphViewManager(store);
    store.addQuads([
      DataFactory.quad(nn(model), nn(NAMESPACES.rdf + 'type'), nn(NAMESPACES.arch + 'Model')) as unknown as Quad,
      DataFactory.quad(nn(model), nn(NAMESPACES.skos + 'prefLabel'), DataFactory.literal('Made here', 'en')) as unknown as Quad,
    ]);
    // Minted as la-gram mints them: `{ns}element/{uuid}`, a node `{view}#node-{uuid}`.
    const actor = elements.createElement(`${AM3}BusinessActor`, model, { label: 'Customer' }).value;
    elements.updateProperty(actor, NAMESPACES.skos + 'definition', DataFactory.literal('Who buys.', 'en') as never);
    store.addQuads([DataFactory.quad(nn(actor), nn(NAMESPACES.skos + 'prefLabel'), DataFactory.literal('Kunde', 'de')) as unknown as Quad]);
    const role = elements.createElement(`${AM3}BusinessRole`, model, { label: 'Buyer' }).value;
    const app = elements.createElement(`${AM3}ApplicationComponent`, model, { label: 'Web Shop' }).value;
    const junction = elements.createElement(`${AM3}Junction_Or`, model, { label: 'Or' }).value;
    addCustomProperty(store, actor, 'Owner', 'Sales');
    addCustomProperty(store, app, 'Cost', '100');
    const assigned = relationships.createQualifiedRelationship!({ typeIri: `${AM3}Assignment`, sourceIri: actor, targetIri: role, modelIri: model }).iri;
    const serves = relationships.createQualifiedRelationship!({ typeIri: `${AM3}Serving`, sourceIri: app, targetIri: role, modelIri: model, label: 'serves' }).iri;
    relationships.createQualifiedRelationship!({ typeIri: `${AM3}ReadAccess`, sourceIri: app, targetIri: junction, modelIri: model });
    const business = newFolder(store, model, 'Business');
    applyFolderChange(store, business.change);
    const people = newFolder(store, model, 'People', business.iri);
    applyFolderChange(store, people.change);
    applyFolderChange(store, moveToFolder(store, actor, people.iri, model));
    applyFolderChange(store, moveToFolder(store, role, business.iri, model));

    const view = views.createView('Diagram', 'https://meta.linked.archi/archimate3/viewpoints#LayeredViewpoint', { label: 'Main', modelIri: model }).value;
    const group = views.addFigure!(view, { kind: 'group', text: 'Shop', bounds: { x: 20, y: 20, width: 420, height: 200 }, fillColor: '#e0e0e080' });
    const nodeActor = views.addElementToView(view, actor, { x: 40, y: 60, width: 120, height: 55 });
    views.setNodeParent!(view, nodeActor, group);
    const nodeRole = views.addElementToView(view, role, { x: 300, y: 60, width: 120, height: 55 });
    views.setNodeParent!(view, nodeRole, group);
    const nodeApp = views.addElementToView(view, app, { x: 300, y: 300, width: 120, height: 55 });
    views.setAppearance!(view, nodeApp, { fillColor: '#b5ffff', lineWidth: 2, fontName: 'Arial', fontSize: 10, fontStyle: 'bold', fontColor: '#202020' });
    const overlapping = views.addElementToView(view, app, { x: 340, y: 320, width: 120, height: 55 }, { another: true });
    views.setNodeZOrder!(view, overlapping, 1);
    const note = views.addFigure!(view, { kind: 'note', text: 'Remember the SLA', bounds: { x: 600, y: 40, width: 185, height: 80 } });
    // A route drawn in la-gram: its ends on the outlines, two bends.
    views.addRelationshipToView(view, assigned, [{ x: 160, y: 88 }, { x: 230, y: 88 }, { x: 230, y: 70 }, { x: 300, y: 70 }], { sourceNodeIri: nodeActor, targetNodeIri: nodeRole });
    const line = views.addRelationshipToView(view, serves, [{ x: 360, y: 300 }, { x: 360, y: 115 }], { sourceNodeIri: nodeApp, targetNodeIri: nodeRole })!;
    views.setAppearance!(view, line, { lineColor: '#ff0000', lineWidth: 3 });
    const connector = views.addConnector!(view, { sourceNodeIri: note, targetNodeIri: nodeApp }, [{ x: 692, y: 120 }, { x: 692, y: 327 }, { x: 420, y: 327 }])!;
    views.setConnectorText!(view, connector, 'see this');
    const detail = views.createView('Diagram', undefined, { label: 'Detail', modelIri: model }).value;
    views.addFigure!(view, { kind: 'reference', view: detail, bounds: { x: 600, y: 300, width: 120, height: 55 } });
    views.addElementToView(detail, app, { x: 0, y: 0, width: 120, height: 55 });

    const before = exportModel(ns);
    clearModel();
    importXml(before.xml, ns);
    const after = exportModel(ns);
    // What the export reads of the model — every concept, name, property, folder, view, node, bendpoint and look —
    // is the same; the identifiers too, the model's IRIs now minted from them (AX-15).
    expect(after.model).toEqual(before.model);
    expect(after.xml).toBe(before.xml);
    // What the editor drew, the format holds: the group with its half-transparent fill and the two placements in it,
    // the note, the reference to *Detail*; the second placement of *Web Shop*, drawn above the first, after it.
    const main = before.model.views.find((v) => v.name === 'Main')!;
    const shown = (n: (typeof main.nodes)[number]) => [n.kind, n.label ?? n.elementRef, n.viewRef, n.style?.fillColor, n.parentId ? 'in the group' : ''];
    const webShop = before.model.elements.find((e) => e.name === 'Web Shop')!.id;
    const groupId = main.nodes.find((n) => n.kind === 'Container')!.id;
    expect(main.nodes.map(shown).sort()).toEqual(
      [
        ['Container', 'Shop', undefined, '#e0e0e080', ''],
        ['Element', before.model.elements.find((e) => e.name === 'Customer')!.id, undefined, undefined, 'in the group'],
        ['Element', before.model.elements.find((e) => e.name === 'Buyer')!.id, undefined, undefined, 'in the group'],
        ['Element', webShop, undefined, '#b5ffff', ''],
        ['Element', webShop, undefined, undefined, ''],
        ['Label', 'Remember the SLA', undefined, undefined, ''],
        ['Label', undefined, before.model.views.find((v) => v.name === 'Detail')!.id, undefined, ''],
      ].sort(),
    );
    const webPlacements = main.nodes.filter((n) => n.elementRef === webShop).map((n) => n.style?.fillColor);
    expect(webPlacements).toEqual(['#b5ffff', undefined]);
    expect(main.nodes.filter((n) => n.parentId).every((n) => n.parentId === groupId)).toBe(true);
  });

  it.each([
    // Elements, relationships, views and top folders written: of the folders model, all but the element of a type the
    // format does not have.
    ['converters/archimate-payment-platform.trig', 'payment-platform', [11, 10, 0, 3]],
    ['converters/archimate-folders.trig', 'folders', [8, 4, 2, 7]],
    ['converters/archimate-line-ends.trig', 'line-ends', [9, 7, 1, 0]],
  ])('converted: %s, exported and imported, the same concepts, folders, views and look', (path, id, counts) => {
    const ns = `https://example.org/la/model/${id}/`;
    // Opened as la-gram opens a TriG file: its graphs' statements in the model (DD-15).
    const quads = new Parser({ format: 'application/trig' }).parse(fixture(path)) as unknown as Quad[];
    store.addQuads(quads.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never) as unknown as Quad));
    const converted = exportModel(ns);
    const m = converted.model;
    expect([m.elements.length, m.relationships.length, m.views.length, (m.folders ?? []).length]).toEqual(counts);
    clearModel();
    importXml(converted.xml, ns);
    const imported = exportModel(ns);
    expect(imported.model).toEqual(converted.model);
    expect(imported.xml).toBe(converted.xml);
  });
});
