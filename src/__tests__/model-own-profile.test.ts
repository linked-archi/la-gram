// @vitest-environment jsdom
/**
 * A profile a model holds of its own (the kernel's KReq 6.8, KD-36): a specialization, a class under one of the
 * language's, or a class a concept is typed with beside its type, with its attributes and their shape, all in the
 * model's own graph and saved with the model. Read here through the app as a model file opens it: nothing of it is a
 * loaded metamodel's.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Parser, Writer } from 'n3';
import { labelFromExpression } from '@linked.archi/kernel/model-manager/label-expression.js';
import { modelQuads, readModelContents, typeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { createApp } from '../app.js';
import { parseArchiMateExchange } from '../import-export/archimate-importer.js';
import { canvasLabelSource, describeCanvasConcept } from '../ui/canvas/canvas-model-readers.js';

const M = 'https://example.org/la/model/shop/';
const X = 'https://example.org/shop/kinds#';
const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const SH = 'http://www.w3.org/ns/shacl#';
const VIS = 'https://meta.linked.archi/core-vis#';

/** A depot whose concepts are each typed with two classes of the model's own beside their type, one under more classes than it. */
const DEPOT = readFileSync(join(__dirname, 'fixtures', 'class-beside-type.ttl'), 'utf8');
const D = 'https://example.org/la/model/depot/';
const INSPECTED = 'https://example.org/depot/kinds#Inspected';

/**
 * A shop's model: Tracking, a microservice on a roadmap, with a value neither of its shapes takes; Labels, with what
 * they take. A microservice is drawn as an application component is, its kind above its name.
 */
const SHOP = `@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4: <${AM4}> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix sh: <${SH}> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix x: <${X}> .
@prefix arch-vis: <${VIS}> .
@prefix am4not: <https://meta.linked.archi/archimate4/notation#> .
<${M}model> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
x:Microservice a owl:Class ; rdfs:subClassOf am4:ApplicationComponent ; skos:prefLabel "Microservice"@en .
x:Roadmap a owl:Class ; skos:prefLabel "Roadmap"@en .
x:DependsOn a owl:Class ; rdfs:subClassOf am4:Serving ; arch:unqualifiedForm am4:serves ; skos:prefLabel "Depends on"@en .
x:replicas a owl:DatatypeProperty ; skos:prefLabel "Replicas"@en ; arch:domainIncludes x:Microservice ; rdfs:range xsd:integer .
x:phase a owl:ObjectProperty ; skos:prefLabel "Phase"@en ; arch:domainIncludes x:Roadmap .
x:Phases a skos:ConceptScheme ; skos:prefLabel "Phases"@en .
x:Now a skos:Concept ; skos:inScheme x:Phases ; skos:prefLabel "Now"@en .
x:Later a skos:Concept ; skos:inScheme x:Phases ; skos:prefLabel "Later"@en .
x:MicroserviceShape a sh:NodeShape ; sh:targetClass x:Microservice ; sh:property x:MicroserviceShape-replicas .
x:MicroserviceShape-replicas sh:path x:replicas ; sh:datatype xsd:integer ; sh:maxCount 1 .
x:RoadmapShape a sh:NodeShape ; sh:targetClass x:Roadmap ; sh:property x:RoadmapShape-phase .
x:RoadmapShape-phase sh:path x:phase ; sh:in x:RoadmapShape-phase-1 ; sh:message "Phase is Now or Later."@en .
x:RoadmapShape-phase-1 rdf:first x:Now ; rdf:rest x:RoadmapShape-phase-2 .
x:RoadmapShape-phase-2 rdf:first x:Later ; rdf:rest rdf:nil .
x:MicroserviceNotation a arch-vis:VisualNotation ; arch-vis:notationFor x:Microservice ; arch-vis:inNotationSet am4not:ArchiMate40StandardNotation ;
  arch-vis:basedOn am4not:ApplicationComponentNotation ; arch-vis:labelExpression x:MicroserviceLabel .
x:MicroserviceLabel a arch-vis:LabelExpression ; arch-vis:expression "«{type}» {name}" .
<${M}element/tracking> a x:Microservice, x:Roadmap ; skos:prefLabel "Tracking"@en ; arch:inModel <${M}model> ; x:replicas "many" ; x:phase x:Never .
<${M}element/labels> a x:Microservice, x:Roadmap ; skos:prefLabel "Labels"@en ; arch:inModel <${M}model> ; x:replicas 3 ; x:phase x:Later .
<${M}relationship/uses> a am4:Serving ; arch:source <${M}element/labels> ; arch:target <${M}element/tracking> ; arch:inModel <${M}model> .
<${M}element/labels> am4:serves <${M}element/tracking> .
`;

interface Finding {
  focusNode: { value: string };
  message: string;
  severity: string;
  resultPath?: { value: string };
  sourceShape?: { value: string };
}

describe('a profile a model holds of its own, in a model opened', () => {
  it('is validated against: a finding of the model’s own shape names it, with the shape’s message or one worded from its name', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 0, validation: 'inline' });
    let latest: Finding[] = [];
    app.components.eventBus.on('validation-updated', (e) => {
      latest = (e.detail?.results ?? []) as Finding[];
    });
    await app.openModel(SHOP, 'shop.ttl');
    app.scheduleValidation();
    await Promise.resolve();
    const own = latest.filter((r) => r.sourceShape?.value.startsWith(X));
    expect(own.map((r) => [r.focusNode.value, r.severity, r.resultPath?.value, r.sourceShape?.value, r.message]).sort()).toEqual([
      [`${M}element/tracking`, 'Violation', `${X}phase`, `${X}RoadmapShape-phase`, 'Phase is Now or Later.'],
      [
        `${M}element/tracking`,
        'Violation',
        `${X}replicas`,
        `${X}MicroserviceShape-replicas`,
        '"Tracking" has wrong datatype for "replicas" (expected by MicroserviceShape-replicas).',
      ],
    ]);
    // Its descriptor, based on its type's, is as core-vis's shapes take one.
    expect(latest.filter((r) => r.focusNode.value.startsWith(X))).toEqual([]);
    // A shape of the model's own is in no shapes document: none of them is listed to be switched off (Req 6.13).
    expect(app.shapeDocuments().flatMap((d) => d.shapes.map((s) => s.iri)).filter((iri) => iri.startsWith(X))).toEqual([]);
  }, 60_000);

  it('lists the specialization among the element types, and not the class a concept is typed with beside its type', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(SHOP, 'shop.ttl');
    const palette = app.components.paletteGenerator.generatePalette(app.loadedMetamodel!.metamodelIri);
    const listed = palette.elementGroups.flatMap((g) => g.elements.map((e) => e.iri));
    expect(listed).toContain(`${X}Microservice`);
    expect(listed).not.toContain(`${X}Roadmap`);
    // Placed in no group by the model: under Other (Req 2.24).
    expect(palette.elementGroups.filter((g) => g.elements.some((e) => e.iri === `${X}Microservice`)).map((g) => g.category)).toEqual(['Other']);
  }, 60_000);

  it('relates the specialization as its type is, and offers the model’s own kind of relationship wherever its type is', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(SHOP, 'shop.ttl');
    const offered = (source: string, target: string) => app.components.relationshipManager.getValidRelationships(source, target).map((r) => r.iri).sort();
    const component = `${AM4}ApplicationComponent`;
    const asItsType = offered(component, `${AM4}ApplicationInterface`);
    expect(asItsType).toContain(`${AM4}Composition`);
    expect(offered(`${X}Microservice`, `${AM4}ApplicationInterface`)).toEqual(asItsType);
    expect(asItsType).toContain(`${AM4}Serving`);
    expect(asItsType).toContain(`${X}DependsOn`);
    // Where a serving is not permitted, neither is its kind.
    const none = offered(`${AM4}Stakeholder`, `${AM4}Stakeholder`);
    expect(none).not.toContain(`${AM4}Serving`);
    expect(none).not.toContain(`${X}DependsOn`);
  }, 60_000);

  it('draws the specialization with the descriptor its own is based on: its type’s look, and its own label', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(SHOP, 'shop.ttl');
    const types = app.components.paletteGenerator.generatePalette(app.loadedMetamodel!.metamodelIri).elementGroups.flatMap((g) => g.elements);
    const styleOf = (iri: string) => types.find((e) => e.iri === iri)!.style!;
    const [own, parent] = [styleOf(`${X}Microservice`), styleOf(`${AM4}ApplicationComponent`)];
    expect([own.shapeType, own.fillColor, own.lineColor, own.iconSymbol]).toEqual([parent.shapeType, parent.fillColor, parent.lineColor, parent.iconSymbol]);
    expect(own.fillColor).toBe('#AFFFFF');
    expect(own.labelExpressions?.map((l) => l.expression)).toEqual(['«{type}» {name}']);
    expect(parent.labelExpressions ?? []).toEqual([]);
    // The label as the canvas reads it: its kind's name, not its type's — nor the class it is typed with beside it.
    const store = app.components.store;
    const closure = typeClosure(store);
    const source = canvasLabelSource(store, (iri) => describeCanvasConcept(store, iri, closure), () => ({}), () => undefined);
    expect(labelFromExpression(own.labelExpressions![0]!.expression, `${M}element/tracking`, source)).toBe('«Microservice» Tracking');
  }, 60_000);

  it('is exported in the ArchiMate 4 draft as profiles: its classes, their attributes with what each takes, and each concept’s (AX4-12)', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(SHOP, 'shop.ttl');
    app.setArchimate4Exchange(true);
    const exported = parseArchiMateExchange(app.exportArchiMate().text);
    const en = (value: string) => ({ value, lang: 'en' });
    // Whoever wrote them: a class under one of ArchiMate 4's is a specialization of that type, any other of the
    // model's own a profile that is none — for any concept, where no shape says which. Each by the last part of its IRI.
    expect(exported.profileDefinitions).toEqual([
      { id: 'DependsOn', names: [en('Depends on')], assignableTypes: ['Serving'], specialization: true },
      { id: 'Microservice', names: [en('Microservice')], assignableTypes: ['ApplicationComponent'], specialization: true },
      { id: 'Roadmap', names: [en('Roadmap')], assignableTypes: [] },
    ]);
    // A property by its shape: the concepts it lists an enumeration, of their scheme; a datatype its basic type.
    expect(exported.typeDefinitions).toEqual([
      {
        id: 'Phases',
        names: [en('Phases')],
        kind: 'enumeration',
        literals: [
          { id: 'Now', names: [en('Now')] },
          { id: 'Later', names: [en('Later')] },
        ],
      },
    ]);
    expect(exported.propertyDefinitions).toEqual([
      { id: 'phase', name: 'Phase', names: [en('Phase')], type: 'Phases', profile: 'Roadmap' },
      { id: 'replicas', name: 'Replicas', names: [en('Replicas')], type: 'integer', profile: 'Microservice' },
    ]);
    const element = (id: string) => exported.elements.find((e) => e.id === id)!;
    expect([element('labels').type, element('labels').profiles]).toEqual(['ApplicationComponent', ['Microservice', 'Roadmap']]);
    // A value as the model has it, one its shape does not take too: a literal by its identifier, any other by its IRI's.
    expect(element('labels').properties.map((p) => [p.propertyId, p.value])).toEqual([
      ['phase', 'Later'],
      ['replicas', '3'],
    ]);
    expect(element('tracking').properties.map((p) => [p.propertyId, p.value])).toEqual([
      ['phase', 'Never'],
      ['replicas', 'many'],
    ]);
    expect(app.exportArchiMate().report.leftOut).toMatchObject({ specializedElements: 0, specializedRelationships: 0 });
  }, 60_000);

  it('is saved with the model — classes, attributes and shapes with its concepts, a look with its views — and read back the same', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(SHOP, 'shop.ttl');
    const triples = (of: typeof app) => modelQuads(of.components.store).map((q) => new Writer().quadToString(q.subject, q.predicate, q.object)).sort();
    const saved = app.saveModel('trig', 'full', { provenance: false }).text;
    const graphOf = (subject: string, predicate: string) =>
      new Parser({ format: 'application/trig' })
        .parse(saved)
        .filter((q) => q.subject.value === subject && q.predicate.value === predicate)
        .map((q) => q.graph.value);
    const SUBCLASS_OF = 'http://www.w3.org/2000/01/rdf-schema#subClassOf';
    expect(graphOf(`${X}Microservice`, SUBCLASS_OF)).toEqual([`${M}graph/semantic`]);
    expect(graphOf(`${X}RoadmapShape`, `${SH}targetClass`)).toEqual([`${M}graph/semantic`]);
    expect(graphOf(`${X}RoadmapShape-phase-1`, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#rest')).toEqual([`${M}graph/semantic`]);
    // Its look with the model's views.
    expect(graphOf(`${X}MicroserviceNotation`, `${VIS}basedOn`)).toEqual([`${M}graph/views`]);
    expect(graphOf(`${X}MicroserviceLabel`, `${VIS}expression`)).toEqual([`${M}graph/views`]);
    const again = await createApp({ assetMode: 'offline', validate: false });
    await again.openModel(saved, 'shop.trig');
    expect(triples(again)).toEqual(triples(app));
  }, 60_000);
});

describe('a class a concept is typed with beside its type, under more classes than its type is (Req 2.28)', () => {
  const TYPES: ReadonlyArray<[string, string, string]> = [
    ['element/scanner', 'Equipment', 'Equipment'],
    ['element/hall', 'Facility', 'Facility'],
    ['element/sorting', 'Process', 'Process'],
    ['relationship/scans', 'Assignment', 'Assignment'],
  ];

  it('is never what the concept is drawn as, nor what its label’s {type} says: an element’s, a relationship’s', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(DEPOT, 'depot.ttl');
    const store = app.components.store;
    const closure = typeClosure(store);
    // By the count of the classes above it, the class beside would be taken for each.
    for (const [, type] of TYPES) expect(closure(INSPECTED).length).toBeGreaterThan(closure(AM4 + type).length);
    expect(TYPES.map(([concept]) => describeCanvasConcept(store, D + concept, closure)?.typeIri)).toEqual(TYPES.map(([, type]) => AM4 + type));
    const source = canvasLabelSource(store, (iri) => describeCanvasConcept(store, iri, closure), () => ({}), () => undefined);
    expect(TYPES.map(([concept]) => source.typeOf(D + concept))).toEqual(TYPES.map(([, , name]) => name));
  }, 60_000);

  it('is not what the model’s list has the concept as either: the tree and the canvas agree', async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.openModel(DEPOT, 'depot.ttl');
    const store = app.components.store;
    const closure = typeClosure(store);
    const contents = readModelContents(store, [], closure);
    const listed = new Map([...contents.elements, ...contents.relationships].map((c) => [c.iri, c.typeIri]));
    expect(TYPES.map(([concept]) => listed.get(D + concept))).toEqual(TYPES.map(([concept]) => describeCanvasConcept(store, D + concept, closure)?.typeIri));
  }, 60_000);
});
