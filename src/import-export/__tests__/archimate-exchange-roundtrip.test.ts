// @vitest-environment jsdom
/**
 * The ArchiMate exchange export read back (AX-18): a file imported, exported and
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
import { applyExchangeModel, ARCHIMATE_NS, parseArchiMateExchange, type ExchangeFolder, type ExchangeModel } from '../archimate-importer.js';
import { readExchangeModel, writeArchiMateExchange } from '../archimate-exporter.js';
import { schemaErrors } from './exchange-schema.js';
import { contentDifference } from './exchange-content.js';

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
    ['archimate-roundtrip.xml', 554],
    ['converters/archimate-line-ends.xml', 340],
    ['converters/archimate-payment-platform.xml', 278],
    ['converters/archimate-texts.xml', 205],
    // Folders with names in several scripts, each in a folder's path.
    ['converters/archimate-folder-names.xml', 139],
    // A file in ArchiMate 2.1's form, its views straight in <views> (AX-38).
    ['converters/archimate-2-1-views.xml', 260],
  ])('%s holds the same triples as after the first import', (path, count) => {
    const { first, second } = readBack(fixture(path), 'https://example.org/la/model/roundtrip/');
    expect(first).toHaveLength(count);
    expect(second).toEqual(first);
  });

  it('writes a node and a line back under the identifier the file gave it, where its IRI cannot hold it (AX-29)', () => {
    // `n1-style` beside `n1` would name that node's style, and `c1-label` beside `c1` that line's label, so the
    // import names each by a UUID: what the file called it is in the identifier it keeps, and nowhere else.
    const ns = 'https://example.org/la/model/shapes/';
    importXml(
      `<?xml version="1.0" encoding="UTF-8"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-shapes">
        <name xml:lang="en">Shapes</name>
        <elements>
          <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">Front desk</name></element>
          <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">Mechanic</name></element>
        </elements>
        <relationships>
          <relationship identifier="r" xsi:type="Assignment" source="a" target="b"/>
          <relationship identifier="s" xsi:type="Association" source="b" target="a"/>
        </relationships>
        <views><diagrams>
          <view identifier="v" xsi:type="Diagram"><name xml:lang="en">Office</name>
            <node identifier="n1" elementRef="a" xsi:type="Element" x="20" y="40" w="120" h="55"/>
            <node identifier="n1-style" elementRef="b" xsi:type="Element" x="220" y="40" w="120" h="55"/>
            <connection identifier="c1" relationshipRef="r" xsi:type="Relationship" source="n1" target="n1-style"/>
            <connection identifier="c1-label" relationshipRef="s" xsi:type="Relationship" source="n1-style" target="n1"/>
          </view>
        </diagrams></views>
      </model>`,
      ns,
    );
    const shapes = store.getQuads(null, nn(NAMESPACES['arch-vis'] + 'view'), nn(`${ns}view/v`), DEFAULT_GRAPH).map((q) => q.subject.value);
    expect(shapes.filter((iri) => iri === `${ns}view/v#node-n1` || iri === `${ns}view/v#link-c1`).sort()).toEqual([`${ns}view/v#link-c1`, `${ns}view/v#node-n1`]);
    expect(shapes.filter((iri) => iri.includes('n1-style') || iri.includes('c1-label'))).toEqual([]);
    const view = exportModel(ns).model.views[0]!;
    expect(view.nodes.map((n) => n.id)).toEqual(['n1', 'n1-style']);
    expect(view.connections.map((c) => [c.id, c.source, c.target])).toEqual([
      ['c1', 'n1', 'n1-style'],
      ['c1-label', 'n1-style', 'n1'],
    ]);
  });

  it('takes an identifier away with what it identifies: a line, a node, an element with its relationship, a view (AX-29)', () => {
    const ns = 'https://example.org/la/model/removal/';
    importXml(
      `<?xml version="1.0" encoding="UTF-8"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-removal">
        <name xml:lang="en">Removal</name>
        <elements>
          <element identifier="a" xsi:type="BusinessActor"><name xml:lang="en">Front desk</name></element>
          <element identifier="b" xsi:type="BusinessRole"><name xml:lang="en">Mechanic</name></element>
          <element identifier="c" xsi:type="BusinessRole"><name xml:lang="en">Cashier</name></element>
        </elements>
        <relationships>
          <relationship identifier="r" xsi:type="Assignment" source="a" target="b"/>
          <relationship identifier="s" xsi:type="Assignment" source="a" target="c"/>
        </relationships>
        <views><diagrams>
          <view identifier="v" xsi:type="Diagram"><name xml:lang="en">Office</name>
            <node identifier="n-a" elementRef="a" xsi:type="Element" x="20" y="40" w="120" h="55"/>
            <node identifier="n-b" elementRef="b" xsi:type="Element" x="220" y="40" w="120" h="55"/>
            <node identifier="n-c" elementRef="c" xsi:type="Element" x="220" y="140" w="120" h="55"/>
            <connection identifier="c-r" relationshipRef="r" xsi:type="Relationship" source="n-a" target="n-b"/>
            <connection identifier="c-s" relationshipRef="s" xsi:type="Relationship" source="n-a" target="n-c"/>
          </view>
        </diagrams></views>
      </model>`,
      ns,
    );
    const identified = () =>
      store
        .getQuads(null, nn(NAMESPACES.dcterms + 'identifier'), null, DEFAULT_GRAPH)
        .map((q) => q.subject.value.slice(ns.length))
        .sort();
    const all = ['element/a', 'element/b', 'element/c', 'model', 'relationship/r', 'relationship/s', 'view/v', 'view/v#link-c-r', 'view/v#link-c-s', 'view/v#node-n-a', 'view/v#node-n-b', 'view/v#node-n-c'];
    expect(identified()).toEqual(all);
    const views = new OxigraphViewManager(store);
    const without = (...gone: string[]) => all.filter((iri) => !gone.includes(iri));

    // A line taken off the view; then a node, with the line that ended on it.
    views.removeRelationshipFromView(`${ns}view/v`, `${ns}relationship/r`);
    expect(identified()).toEqual(without('view/v#link-c-r'));
    views.removeElementFromView(`${ns}view/v`, `${ns}element/c`);
    expect(identified()).toEqual(without('view/v#link-c-r', 'view/v#node-n-c', 'view/v#link-c-s'));

    // An element deleted, with its relationships and its node; then the view, with what is left in it.
    new OxigraphElementManager(store).deleteElement(`${ns}element/a`);
    expect(identified()).toEqual(['element/b', 'element/c', 'model', 'view/v', 'view/v#node-n-b']);
    views.deleteView(`${ns}view/v`);
    expect(identified()).toEqual(['element/b', 'element/c', 'model']);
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

  it('writes a folder with no name with no label, those at the top after the others by their place, and reads each back as it was (AX-37)', async () => {
    const ns = 'https://example.org/la/model/rental/';
    // Eleven folders at the top whose labels say nothing, as some tools write all their folders, each listing a desk;
    // and one named, with one in it that has no label at all, listing the workshop.
    const desks = Array.from({ length: 11 }, (_, i) => i + 1);
    const { first, second, exported } = readBack(
      `<?xml version="1.0" encoding="UTF-8"?>
      <model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-rental">
        <name xml:lang="en">Bicycle rental</name>
        <elements>
          ${desks.map((n) => `<element identifier="e${n}" xsi:type="BusinessActor"><name xml:lang="en">Desk ${n}</name></element>`).join('')}
          <element identifier="w" xsi:type="BusinessRole"><name xml:lang="en">Workshop</name></element>
        </elements>
        <organizations>
          ${desks.map((n) => `<item><label xml:lang="en"></label><item identifierRef="e${n}"/></item>`).join('')}
          <item><label xml:lang="en">Business</label><item><item identifierRef="w"/></item></item>
        </organizations>
      </model>`,
      ns,
    );
    // The same folders, of the same IRIs, holding the same: the tenth after the second, not before it.
    expect(second).toEqual(first);
    expect(first.filter((t) => t.startsWith(`<${ns}folder/untitled-10> <${NAMESPACES.skos}notation> "untitled-10"`))).toHaveLength(1);
    const folders = parseArchiMateExchange(exported).folders!;
    expect(folders.map((f) => [f.id, f.name, f.members])).toEqual([
      ['business', 'Business', []],
      ...desks.map((n) => [n === 1 ? 'untitled' : `untitled-${n}`, '', [`e${n}`]]),
    ]);
    expect(folders[0]!.folders.map((f) => [f.id, f.name, f.members])).toEqual([['business--untitled', '', ['w']]]);
    // Written with no label: the file's one label is *Business*.
    const organizations = /<organizations>[\s\S]*<\/organizations>/.exec(exported)![0];
    expect(organizations.match(/<label/g)).toHaveLength(1);
    expect(await schemaErrors(exported)).toEqual([]);
  });

  it('writes a file holding the original’s model: every element, relationship, property, folder, view, node, bendpoint and style, under its own identifiers', () => {
    const original = fixture('archimate-roundtrip.xml');
    importXml(original, 'https://example.org/la/model/roundtrip/');
    const { xml } = exportModel('https://example.org/la/model/roundtrip/');
    // Compared as sets where order says nothing: the elements and relationships by identifier, the nodes and
    // lines of each view by identifier, a concept's properties by what they say. A folder's labels by their text: its
    // name is written as plain text, as the converter writes it (AX-10). A property's value by its text, likewise
    // (Req 13.7): the import says the language of each is not kept (AX-25).
    const plain = (f: ExchangeFolder): ExchangeFolder => ({ ...f, labels: f.labels?.map((l) => ({ value: l.value })), folders: f.folders.map(plain) });
    const normal = (m: ExchangeModel) => {
      const byId = <T extends { id: string }>(list: readonly T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
      const props = <T extends { properties?: Array<{ lang?: string }> }>(x: T) =>
        x.properties
          ? { ...x, properties: x.properties.map(({ lang: _lang, ...says }) => says).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) }
          : x;
      return {
        ...props(m),
        elements: byId(m.elements).map(props),
        relationships: byId(m.relationships).map(props),
        folders: [...(m.folders ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map(plain),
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

describe('a file that names types as ArchiMate 2.1 did (AX-36)', () => {
  const NS = 'https://example.org/la/model/hosting/';
  const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="hosting">
  <name xml:lang="en">Hosting</name>
  <elements>
    <element identifier="id-host" xsi:type="InfrastructureService"><name xml:lang="en">Hosting</name></element>
    <element identifier="id-run" xsi:type="InfrastructureFunction"><name xml:lang="en">Running</name></element>
    <element identifier="id-lan" xsi:type="Network"><name xml:lang="en">LAN</name></element>
    <element identifier="id-vpn" xsi:type="CommunicationPath"><name xml:lang="en">VPN</name></element>
    <element identifier="id-j" xsi:type="Junction"/>
    <element identifier="id-shop" xsi:type="ApplicationComponent"><name xml:lang="en">Shop</name></element>
  </elements>
  <relationships>
    <relationship identifier="id-r-j" source="id-host" target="id-j" xsi:type="UsedBy"/>
    <relationship identifier="id-r-shop" source="id-j" target="id-shop" xsi:type="UsedByRelationship"/>
    <relationship identifier="id-r-run" source="id-run" target="id-host" xsi:type="Realisation"/>
    <relationship identifier="id-r-vpn" source="id-vpn" target="id-lan" xsi:type="Specialisation"/>
  </relationships>
  <views>
    <diagrams>
      <view identifier="id-v" xsi:type="Diagram">
        <name xml:lang="en">Hosting</name>
        <node identifier="n-host" elementRef="id-host" xsi:type="Element" x="40" y="40" w="120" h="55"/>
        <node identifier="n-j" elementRef="id-j" xsi:type="Element" x="240" y="60" w="15" h="15"/>
        <node identifier="n-shop" elementRef="id-shop" xsi:type="Element" x="340" y="40" w="120" h="55"/>
        <connection identifier="c-j" relationshipRef="id-r-j" xsi:type="Relationship" source="n-host" target="n-j"/>
        <connection identifier="c-shop" relationshipRef="id-r-shop" xsi:type="Relationship" source="n-j" target="n-shop"/>
      </view>
    </diagrams>
  </views>
</model>
`;

  it('writes each as 3.x lists it, the file’s content else the same, and reads the export back as the same triples', async () => {
    const { first, second, exported } = readBack(FILE, NS);
    expect(second).toEqual(first);
    // What differs is the spelling of each type, which the import counts (AX-25): 2.1's in the file, 3.x's in the export.
    const element = (id: string, type: string) => `model > elements > element#${id} xsi:type="${type}"`;
    const relationship = (id: string, source: string, target: string, type: string) =>
      `model > relationships > relationship#${id} source="${source}" target="${target}" xsi:type="${type}"`;
    expect(contentDifference(FILE, exported)).toEqual({
      onlyInFile: [
        element('id-host', 'InfrastructureService'),
        element('id-j', 'Junction'),
        element('id-lan', 'Network'),
        element('id-run', 'InfrastructureFunction'),
        element('id-vpn', 'CommunicationPath'),
        relationship('id-r-j', 'id-host', 'id-j', 'UsedBy'),
        relationship('id-r-run', 'id-run', 'id-host', 'Realisation'),
        relationship('id-r-shop', 'id-j', 'id-shop', 'UsedByRelationship'),
        relationship('id-r-vpn', 'id-vpn', 'id-lan', 'Specialisation'),
      ],
      onlyInExport: [
        element('id-host', 'TechnologyService'),
        element('id-j', 'AndJunction'),
        element('id-lan', 'CommunicationNetwork'),
        element('id-run', 'TechnologyFunction'),
        element('id-vpn', 'Path'),
        relationship('id-r-j', 'id-host', 'id-j', 'Serving'),
        relationship('id-r-run', 'id-run', 'id-host', 'Realization'),
        relationship('id-r-shop', 'id-j', 'id-shop', 'Serving'),
        relationship('id-r-vpn', 'id-vpn', 'id-lan', 'Specialization'),
      ],
    });
    expect(await schemaErrors(exported)).toEqual([]);
  });
});

describe('a file in ArchiMate 2.1’s form (AX-38)', () => {
  it('is exported as a 3.x file that validates, with its views — the groups and the note as 3.x writes them, each viewpoint by its name, a fill in its style — and read back as the same triples', async () => {
    const { first, second, exported } = readBack(fixture('converters/archimate-2-1-views.xml'), 'https://example.org/la/model/views-2-1/');
    expect(second).toEqual(first);
    expect(await schemaErrors(exported)).toEqual([]);
    // Its views, each under its identifier and named as it was by its labels; the viewpoint ArchiMate 3.2 has, and
    // the one of ArchiMate 2.1 it does not have, by the name the file gave it: the model's own says nothing else.
    const model = parseArchiMateExchange(exported);
    expect(model.views.map((view) => [view.id, view.names, view.viewpoint])).toEqual([
      ['id-v-empty', [{ value: 'Nothing yet', lang: 'en' }], 'Introductory'],
      ['id-v-shop', [{ value: 'The shop', lang: 'en' }, { value: 'De winkel', lang: 'nl' }], 'Layered'],
    ]);
    expect(model.viewpoints ?? []).toEqual([]);
    const shop = model.views.find((view) => view.id === 'id-v-shop')!;
    // Each node says what it is, as 3.x has it: the group marked one and the one that held nodes a Container, the
    // note a Label. In the export's order: a view's nodes by their identifier, each followed by what it holds.
    expect(shop.nodes.map((node) => [node.id, node.kind, node.elementRef, node.parentId, node.label])).toEqual([
      ['id-n-front', 'Container', undefined, undefined, 'Front office'],
      ['id-n-desk', 'Element', 'id-desk', 'id-n-front', undefined],
      ['id-n-mechanic', 'Element', 'id-mechanic', 'id-n-front', undefined],
      ['id-n-note', 'Label', undefined, undefined, 'Only in season'],
      ['id-n-systems', 'Container', undefined, undefined, 'Systems'],
      ['id-n-booking', 'Element', 'id-booking', 'id-n-systems', undefined],
      ['id-n-planner', 'Element', 'id-planner', 'id-n-systems', undefined],
      ['id-n-hosting', 'Element', 'id-hosting', 'id-n-planner', undefined],
    ]);
    expect(shop.connections.map((line) => [line.id, line.relationshipRef, line.source, line.target, line.bendpoints, line.label])).toEqual([
      ['id-c-books', 'id-r-books', 'id-n-booking', 'id-n-desk', [{ x: 60, y: 180 }], undefined],
      ['id-c-helps', 'id-r-helps', 'id-n-desk', 'id-n-mechanic', [], undefined],
      ['id-c-note', undefined, 'id-n-note', 'id-n-mechanic', [], 'in summer'],
      ['id-c-realises', 'id-r-realises', 'id-n-planner', 'id-n-booking', [], undefined],
    ]);
    expect(shop.nodes.find((node) => node.id === 'id-n-desk')!.style).toEqual({ fillColor: '#ffffb5', lineColor: '#5c5c5c' });
    // The fill the file wrote straight in a node is in the node's style: no colour is outside one.
    expect(shop.nodes.find((node) => node.id === 'id-n-mechanic')!.style).toEqual({ fillColor: '#b5ffff' });
    expect(Object.keys(model.notRead?.unread ?? {}).filter((why) => why.startsWith('fill-'))).toEqual([]);
    expect(exported).not.toMatch(/<node [^>]*>\s*<fillColor/);
  });
});

describe('a model exported and imported', () => {
  const ns = 'https://example.org/la/model/made/';
  const model = `${ns}model`;

  it('made in la-gram: the same concepts, folders, views and look, its identifiers kept from one export to the next', async () => {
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
    // What la-gram writes of what it drew — minted identifiers, a group, a note, a line from it with its text, a
    // reference to a view, nested and overlapping placements, looks — the published schemas declare (AX-26).
    expect(await schemaErrors(before.xml)).toEqual([]);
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
    // format does not have, and its folder with no name with no label (AX-37).
    ['converters/archimate-payment-platform.trig', 'payment-platform', [11, 10, 0, 3]],
    ['converters/archimate-folders.trig', 'folders', [12, 4, 2, 8]],
    ['converters/archimate-line-ends.trig', 'line-ends', [9, 7, 1, 0]],
    ['converters/archimate-texts.trig', 'texts', [3, 2, 1, 2]],
    ['converters/archimate-2-1-views.trig', 'views-2-1', [5, 4, 2, 2]],
  ])('converted: %s, exported and imported, the same concepts, folders, views and look', async (path, id, counts) => {
    const ns = `https://example.org/la/model/${id}/`;
    // Opened as la-gram opens a TriG file: its graphs' statements in the model (DD-15).
    const quads = new Parser({ format: 'application/trig' }).parse(fixture(path)) as unknown as Quad[];
    store.addQuads(quads.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never) as unknown as Quad));
    const converted = exportModel(ns);
    const m = converted.model;
    expect([m.elements.length, m.relationships.length, m.views.length, (m.folders ?? []).length]).toEqual(counts);
    expect(await schemaErrors(converted.xml)).toEqual([]);
    clearModel();
    importXml(converted.xml, ns);
    const imported = exportModel(ns);
    expect(imported.model).toEqual(converted.model);
    expect(imported.xml).toBe(converted.xml);
  });

  it('converted: archimate-texts.trig, exported, holds what its file holds, but for what neither the converter nor the import keeps (AX-23)', async () => {
    const quads = new Parser({ format: 'application/trig' }).parse(fixture('converters/archimate-texts.trig')) as unknown as Quad[];
    store.addQuads(quads.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never) as unknown as Quad));
    const converted = exportModel('https://example.org/la/model/texts/');
    const box = 'model > views > diagrams > view#id-v-office > node#id-n-box h="300" w="400" x="20"';
    expect(contentDifference(fixture('converters/archimate-texts.xml'), converted.xml)).toEqual({
      onlyInFile: [
        // A name said a second time in one language: the first is kept.
        'model > elements > element#id-desk > name @en = "Counter"',
        'model > elements > element#id-mechanic > name @en = "Repairer"',
        // A property's value comes back in its language, which the converter keeps as the import does (AX-35).
        // A figure's and a line's labels beyond its first.
        'model > views > diagrams > view#id-v-office > connection#id-c-note > label @en = "in season"',
        'model > views > diagrams > view#id-v-office > node#id-n-box > label @nl = "Balie"',
        // The Label that holds a node: a group, written as a Container (AX-27).
        `${box} xsi:type="Label" y="20"`,
        'model > views > diagrams > view#id-v-office > node#id-n-group > label @en = "Workshop"',
        'model > views > diagrams > view#id-v-office > node#id-n-note > label @nl = "Alleen in het seizoen"',
        // The model comes back under its file's identifier, `id-texts`, which the converter keeps as its `dcterms:identifier`.
      ],
      onlyInExport: [`${box} xsi:type="Container" y="20"`],
    });
    expect(await schemaErrors(converted.xml)).toEqual([]);
  });
});
