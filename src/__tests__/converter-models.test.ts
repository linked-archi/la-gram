/**
 * Models made by the Linked.Archi converters open as models.
 *
 * The fixture is archimate2linkedarchi's output for its payment-platform
 * example (TriG: a model, a semantic and a provenance graph; the example draws
 * no diagram), from the converters at `1e3e315` (1.3.0-SNAPSHOT), in the IRI
 * layout of DD-41. Besides the model, a converter records the conversion
 * itself — the run, the agent, the source file and the named graphs, typed
 * with PROV-O and schema.org. Those describe the model; they are not in it.
 * `archimate-figures.trig` is older output, from before DD-41: shapes nested
 * under their view, parts as blank nodes.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../app.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { modelQuads, readModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import { relationshipClassOf } from '@linked.archi/kernel/model-manager/cascade.js';
import { buildModelTree, type TreeNode } from '../ui/panels/model-explorer.js';
import { hexColour } from '../ui/figure-bar.js';
import { nn as namedNode } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { layoutReport } from '@linked.archi/kernel/model-manager/iri-conformance.js';
import { Parser } from 'n3';
import type { Quad } from '@rdfjs/types';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'converters', name), 'utf8');

/** Labels, nested: a row with children as `[label, children]`. */
const outline = (nodes: TreeNode[]): unknown[] => nodes.map((n) => (n.children.length > 0 ? [n.label, outline(n.children)] : n.label));

/**
 * What archimate2linkedarchi makes of an Archi model whose exchange file keeps
 * its folders (`<organizations>`): nested `arch:Folder`s in `graph/model`, each
 * holding its concepts from both ends — the member's `dcterms:isPartOf`, the
 * folder's `schema:itemListElement` — though either may come alone.
 */
const FOLDERED = `
@base <https://example.org/la/model/shop/> .
@prefix arch: <https://meta.linked.archi/core#> .
@prefix am: <https://meta.linked.archi/archimate3/onto#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix schema: <https://schema.org/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

<graph/model> {
  <https://example.org/la/model/shop> a arch:Model ;
    skos:prefLabel "Shop"@en ;
    arch:modelConformsToMetamodel <https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2> .
  <folder/business> a arch:Folder ; schema:name "Business" ; dcterms:isPartOf <https://example.org/la/model/shop> ;
    schema:itemListElement [ a schema:ListItem ; schema:position 1 ; schema:item <folder/actors> ] .
  <folder/actors> a arch:Folder ; schema:name "Actors" ; dcterms:isPartOf <folder/business> ;
    schema:itemListElement [ a schema:ListItem ; schema:position 1 ; schema:item <element/teller> ] ,
                           [ a schema:ListItem ; schema:position 2 ; schema:item <element/clerk> ] .
  <element/teller> dcterms:isPartOf <folder/actors> .
  <folder/relations> a arch:Folder ; schema:name "Relations" ; dcterms:isPartOf <https://example.org/la/model/shop> .
  <relationship/serves> dcterms:isPartOf <folder/relations> .
  <folder/views> a arch:Folder ; schema:name "Views" ; dcterms:isPartOf <https://example.org/la/model/shop> .
  <view/main> dcterms:isPartOf <folder/views> .
}

<graph/semantic> {
  <element/teller> a am:BusinessActor, arch:Element, arch:ModelConcept ;
    arch:inModel <https://example.org/la/model/shop> ; skos:prefLabel "Teller"@en .
  <element/clerk> a am:BusinessActor, arch:Element, arch:ModelConcept ;
    arch:inModel <https://example.org/la/model/shop> ; skos:prefLabel "Clerk"@en .
  <element/web> a am:ApplicationComponent, arch:Element, arch:ModelConcept ;
    arch:inModel <https://example.org/la/model/shop> ; skos:prefLabel "Web shop"@en .
  <relationship/serves> a am:Serving, arch:QualifiedRelationship, arch:ModelConcept ;
    arch:inModel <https://example.org/la/model/shop> ;
    arch:source <element/web> ; arch:target <element/clerk> .
  <view/main> a arch:View, arch:Diagram, arch:ModelConcept ;
    arch:inModel <https://example.org/la/model/shop> ; skos:prefLabel "Main"@en .
}
`;

describe('a model from the converters that keeps its folders', () => {
  it('shows each folder under the group of what it holds — nested, by name — what none holds by type, or all by type', async () => {
    const app = await createApp();
    await app.openModel(FOLDERED, 'shop.trig');
    const contents = readModelContents(app.components.store, app.components.viewManager.getViews());

    const [root] = buildModelTree(contents, undefined, new Set(), 'folders');
    expect(root.label).toBe('Shop');
    expect(outline(root.children)).toEqual([
      // "Views" is the group itself: what it holds is directly in it.
      ['Views', ['Main']],
      ['Elements', [['Business', [['Actors', ['Clerk', 'Teller']]]], ['Application Component', ['Web shop']]]],
      ['Relationships', [['Relations', ['Web shop → Clerk']]]],
    ]);

    const [byType] = buildModelTree(contents, undefined, new Set(), 'types');
    expect(byType.children.map((f) => [f.label, f.detail])).toEqual([
      ['Views', '1'],
      ['Elements', '3'],
      ['Relationships', '1'],
    ]);
  }, 60_000);

  it("shows the ArchiMate converter's flat folders under Elements, the concepts it leaves out of them by type", async () => {
    const app = await createApp();
    await app.openModel(fixture('archimate-payment-platform.trig'), 'payment-platform.trig');
    const contents = readModelContents(app.components.store, app.components.viewManager.getViews());
    const [root] = buildModelTree(contents, undefined, new Set(), 'folders');
    // Every element in a folder; the view and the relationships, which none holds, directly in their groups.
    expect(root.children.map((g) => [g.label, g.detail])).toEqual([
      ['Views', '1'],
      ['Elements', '11'],
      ['Relationships', '10'],
    ]);
    expect(root.children[1].children.map((f) => [f.label, f.detail, f.folderKind])).toEqual([
      ['Application', '3', 'element'],
      ['Business', '4', 'element'],
      ['Technology', '4', 'element'],
    ]);
  }, 60_000);
});

describe('a model from the ArchiMate converter', () => {
  it('opens offline with its metamodel, its elements, relationships and view — and not its provenance', async () => {
    const app = await createApp();
    const opened = await app.openModel(fixture('archimate-payment-platform.trig'), 'payment-platform.trig');

    expect(opened.missingMetamodels).toEqual([]);
    expect(app.loadedMetamodels().map((m) => m.metamodelIri)).toContain(
      'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2',
    );
    // As the converters name a model since DD-41: `{ns}model`, in the namespace it states, every IRI of the file
    // in the layout la-gram-git checks — the model's former IRI, an alias in the provenance graph, is outside it.
    expect(opened.modelIri).toBe('https://example.org/la/model/payment-platform/model');
    expect(app.session.namespace()?.namespace).toBe('https://example.org/la/model/payment-platform/');
    const file = new Parser({ format: 'application/trig' }).parse(fixture('archimate-payment-platform.trig')) as unknown as Quad[];
    expect(Object.values(layoutReport(file)!.iris).flat()).toEqual([]);
    const contents = readModelContents(app.components.store, app.components.viewManager.getViews());
    expect(contents.elements).toHaveLength(11);
    expect(contents.relationships).toHaveLength(10);
    expect(contents.unclassified).toEqual([]);
    // Typed arch:QualifiedRelationship and arch:ModelConcept before their class: listed, and handled, by
    // the class — not all under "Model Concept".
    const am = 'https://meta.linked.archi/archimate3/onto#';
    expect(contents.relationships.filter((r) => !r.typeIri.startsWith(am))).toEqual([]);
    const serving = contents.relationships.find((r) => r.iri.endsWith('/relationship/id-rel-1'))!;
    expect([serving.typeIri, serving.typeLabel]).toEqual([am + 'Serving', 'Serving']);
    expect(relationshipClassOf(app.components.store, serving.iri)).toBe(am + 'Serving');
    expect(app.components.viewManager.getViews()).toHaveLength(1);

    // The conversion's provenance stays out of the model: no membership was added to it.
    const quads = modelQuads(app.components.store);
    const provenance = quads
      .filter((q) => q.predicate.value === NAMESPACES.rdf + 'type' && q.object.value.startsWith(NAMESPACES.prov))
      .map((q) => q.subject.value);
    expect(provenance.length).toBeGreaterThan(0);
    const members = new Set(
      quads.filter((q) => q.predicate.value === NAMESPACES.arch + 'inModel').map((q) => q.subject.value),
    );
    expect(provenance.filter((iri) => members.has(iri))).toEqual([]);
  }, 60_000);
});

describe("the ArchiMate converter's groups, notes and the lines from them", () => {
  // archimate2linkedarchi's output for an exchange view with a group around an
  // element, a coloured note and a line from the note to the element.
  const VIEW = 'https://example.org/la/model/figures/view/id-v1';
  const NOTE = `${VIEW}/node/n-note`;

  it('open as figures, their text their prefLabel, the note in its colour; the line from it a line only', async () => {
    const app = await createApp();
    await app.openModel(fixture('archimate-figures.trig'), 'figures.trig');
    const views = app.components.viewManager;
    const figures = views.getNodes(VIEW).filter((n) => n.figure);
    expect(new Map(figures.map((n) => [n.nodeIri.split('/').pop(), n.figure]))).toEqual(
      new Map([
        ['n-group', { kind: 'group', text: 'Customer facing' }],
        // The converter's rgba(255,214,224,255) — its alpha out of 255 — read as meant: opaque.
        ['n-note', { kind: 'note', text: 'Remember the SLA', fillColor: '#ffd6e0' }],
      ]),
    );
    // The element is drawn inside the group.
    const web = views.getNodes(VIEW).find((n) => !n.figure)!;
    expect(web.parentNodeIri).toBe(`${VIEW}/node/n-group`);
    // The note's line: no relationship.
    expect(views.getLinks(VIEW)).toEqual([
      expect.objectContaining({ connector: true, sourceNodeIri: NOTE, targetNodeIri: web.nodeIri }),
    ]);
  }, 60_000);

  it('a converted note recoloured gets a style of its own; deleted, its converter style goes with it', async () => {
    const app = await createApp();
    await app.openModel(fixture('archimate-figures.trig'), 'figures.trig');
    const views = app.components.viewManager;
    const store = app.components.store;
    const styleOf = () => store.getQuads(namedNode(NOTE), namedNode(NAMESPACES['arch-vis'] + 'style'), null).map((q) => q.object);
    const [converted] = styleOf();
    expect(converted?.termType).toBe('BlankNode');

    views.setFigureColours!(VIEW, NOTE, { lineColor: '#7a0019' });
    // Its own style, with the colour the converter gave it and the one given now; the blank one gone.
    expect(styleOf().map((s) => s.value)).toEqual([`${NOTE}/style`]);
    expect(views.getNode(VIEW, NOTE)?.figure).toMatchObject({ fillColor: '#ffd6e0', lineColor: '#7a0019' });
    expect(store.getQuads(converted as never, null, null)).toEqual([]);

    views.removeElementFromView(VIEW, NOTE);
    expect(store.getQuads(namedNode(`${NOTE}/style`), null, null)).toEqual([]);
    expect(views.getLinks(VIEW)).toEqual([]);
  }, 60_000);
});

describe('a colour, as a colour picker shows it', () => {
  it('is #rrggbb from #rgb, #rrggbb(aa), rgb() and rgba(); nothing from anything else', () => {
    expect(['#abc', '#AABBCC', '#aabbcc80', 'rgb(255, 214, 224)', 'rgba(255,247,179,255)', 'red', '', undefined].map(hexColour)).toEqual([
      '#aabbcc',
      '#aabbcc',
      '#aabbcc',
      '#ffd6e0',
      '#fff7b3',
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('a converted model saved as TriG (Req 5.10; the kernel\'s KD-24)', () => {
  /** A term as a key: a number by its value, any integer type as `xsd:integer` — Oxigraph keeps them so. */
  const termKey = (t: Quad['object']) => {
    if (t.termType !== 'Literal') return `${t.termType}:${t.value}`;
    const type = t.datatype.value;
    if (/#(?:integer|int|long|short|byte|(?:non)?(?:Negative|Positive)Integer|unsigned(?:Long|Int|Short|Byte))$/.test(type)) return `${Number(t.value)}^^integer`;
    if (/#(?:double|decimal|float)$/.test(type)) return `${Number(t.value)}^^${type}`;
    return `${t.value}^^${type}@${t.language}`;
  };
  const tripleKey = (q: Quad) => `${termKey(q.subject)} ${q.predicate.value} ${termKey(q.object)}`;

  it('keeps each statement in the graph the converter put it in: the folders with the model, the alias in provenance', async () => {
    const text = fixture('archimate-payment-platform.trig');
    const converted = new Parser({ format: 'application/trig' }).parse(text) as unknown as Quad[];
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    await app.openModel(text, 'payment-platform.trig');
    const saved = new Parser({ format: 'application/trig' }).parse(app.saveModel('trig').text) as unknown as Quad[];
    const graphOf = new Map(saved.map((q) => [tripleKey(q), q.graph.value]));
    // Every statement of the file, in the graph the converter put it in.
    const elsewhere = converted.filter((q) => graphOf.get(tripleKey(q)) !== q.graph.value);
    expect(elsewhere.map((q) => `${q.predicate.value} in ${q.graph.value} → ${graphOf.get(tripleKey(q))}`)).toEqual([]);
    // Among them, the folders and the alias the comparison was about.
    const graphs = (suffix: string) => converted.filter((q) => q.graph.value.endsWith(`/graph/${suffix}`));
    expect(graphs('model').filter((q) => q.object.value === NAMESPACES.arch + 'Folder').length).toBeGreaterThan(0);
    expect(graphs('model').some((q) => q.predicate.value === NAMESPACES.dcterms + 'isPartOf')).toBe(true);
    expect(graphs('provenance').some((q) => q.predicate.value === NAMESPACES.dcterms + 'isReplacedBy')).toBe(true);
  }, 60_000);
});

