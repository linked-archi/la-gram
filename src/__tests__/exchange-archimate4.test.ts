// @vitest-environment jsdom
/**
 * The ArchiMate 4 draft of the exchange format is a test feature (AX4-2): with its module off, a file of the draft is
 * not imported and an ArchiMate 4 model not exported, each saying how to switch it on — nothing of the draft where the
 * deployment makes the module unavailable; on, a file of the draft is an ArchiMate 4 model, exported back in the draft.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataFactory, Parser, Writer } from 'n3';
import type { Quad } from '@rdfjs/types';
import { labelFromExpression } from '@linked.archi/kernel/model-manager/label-expression.js';
import { labelOf, modelQuads, readModelContents, typeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { PropertyCatalog } from '@linked.archi/kernel/model-manager/property-catalog.js';
import {
  ARCHIMATE4_EXCHANGE_OFF,
  ARCHIMATE_EXPORT_ONLY,
  ARCHIMATE_EXPORT_ONLY_3_OR_4,
  EXCHANGE_VERSION_NOT_READ,
  createApp,
} from '../app.js';
import { ARCHIMATE3_METAMODEL, ARCHIMATE4_METAMODEL, EXCHANGE4_XMLNS } from '../import-export/exchange-versions.js';
import { canvasLabelSource, describeCanvasConcept } from '../ui/canvas/canvas-model-readers.js';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

describe('the ArchiMate 4 exchange (draft) module (AX4-2)', () => {
  it('off: a file of the draft is not imported, and an ArchiMate 4 model not exported, saying how to switch it on', async () => {
    const app = await createApp();
    expect(app.archimate4ExchangeOn()).toBe(false);
    await expect(app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml')).rejects.toThrow(ARCHIMATE4_EXCHANGE_OFF);
    // A 3.x file is imported as before.
    await app.importArchiMate(fixture('archimate-roundtrip.xml'), 'shop.xml');
    expect(app.session.metamodelIris()).toEqual([ARCHIMATE3_METAMODEL]);
    expect(app.archimateExportProblem()).toBeUndefined();
    app.session.newModel({ label: 'Parcels', metamodelIris: [ARCHIMATE4_METAMODEL] });
    expect(app.archimateExportProblem()).toBe(ARCHIMATE4_EXCHANGE_OFF);
  });

  it('unavailable in the deployment: a file of the draft is not imported, and an ArchiMate 4 model not exported, saying nothing of the draft', async () => {
    const app = await createApp();
    app.setArchimate4ExchangeOffered(false);
    await expect(app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml')).rejects.toThrow(EXCHANGE_VERSION_NOT_READ);
    app.session.newModel({ label: 'Parcels', metamodelIris: [ARCHIMATE4_METAMODEL] });
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY);
  });

  it('on: a file of the draft is an ArchiMate 4 model, exported in the draft; off again, its export says how to switch it on', async () => {
    const app = await createApp();
    app.setArchimate4Exchange(true);
    const report = await app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml');
    expect(report).toMatchObject({ elementCount: 45, relationshipCount: 19, viewCount: 2, unrecognizedTypes: [] });
    expect(report.profiles).toEqual({ profiles: 4, structures: 0, untyped: 0, misassigned: 0, undefined: 0, kept: 0 });
    expect(app.session.metamodelIris()).toEqual([ARCHIMATE4_METAMODEL]);
    expect(app.archimateExportProblem()).toBeUndefined();

    const exported = app.exportArchiMate();
    expect(exported.fileName).toBe('Parcel-delivery.xml');
    expect(new DOMParser().parseFromString(exported.text, 'application/xml').documentElement.namespaceURI).toBe(EXCHANGE4_XMLNS);

    app.setArchimate4Exchange(false);
    expect(app.archimateExportProblem()).toBe(ARCHIMATE4_EXCHANGE_OFF);
    expect(() => app.exportArchiMate()).toThrow(ARCHIMATE4_EXCHANGE_OFF);
  });

  it('a model of another metamodel is not exported: the message names ArchiMate 4 with the module on', async () => {
    const app = await createApp();
    app.session.newModel({ label: 'Other', metamodelIris: [] });
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY);
    app.setArchimate4Exchange(true);
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY_3_OR_4);
  });
});

/**
 * A file's profiles are the model's own once imported (AX4-12): read here through the app as it reads any model —
 * its palette, its validation, its canvas and a saved file — nothing of them a loaded metamodel's.
 */
describe('the profiles of a file of the ArchiMate 4 draft, in the model it is imported as (AX4-12)', () => {
  const AM4 = 'https://meta.linked.archi/archimate4/onto#';
  const VIS = 'https://meta.linked.archi/core-vis#';
  const SH = 'http://www.w3.org/ns/shacl#';
  const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
  const SUBCLASS_OF = 'http://www.w3.org/2000/01/rdf-schema#subClassOf';
  const { namedNode, literal, quad } = DataFactory;

  interface Finding {
    focusNode: { value: string };
    message: string;
    severity: string;
    resultPath?: { value: string };
    sourceShape?: { value: string };
  }

  /** The made-up parcel delivery, imported with the module on: the app, and the IRIs of what the import named. */
  const imported = async (options: Parameters<typeof createApp>[0] = { assetMode: 'offline', validate: false }) => {
    const app = await createApp(options);
    app.setArchimate4Exchange(true);
    const report = await app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml');
    const ns = report.modelIri.replace(/model$/, '');
    return {
      app,
      report,
      profile: `${report.modelIri}/profile/`,
      attribute: `${report.modelIri}/attribute/`,
      element: (id: string) => `${ns}element/${id}`,
      relationship: (id: string) => `${ns}relationship/${id}`,
      ns,
    };
  };

  it('lists a specialization among the element types in its type’s group, and a profile that is none not at all', async () => {
    const { app, profile } = await imported();
    const palette = app.components.paletteGenerator.generatePalette(app.loadedMetamodel!.metamodelIri);
    const groupsOf = (iri: string) => palette.elementGroups.filter((g) => g.elements.some((e) => e.iri === iri)).map((g) => g.category);
    const online = `${profile}pr-online/Process`;
    expect(groupsOf(online)).toEqual(['Common Domain']);
    expect(groupsOf(online)).toEqual(groupsOf(`${AM4}Process`));
    expect(palette.elementGroups.flatMap((g) => g.elements).find((e) => e.iri === online)?.label).toBe('Online order');
    // By the other way of grouping too: where a process is.
    const aspect = palette.axes!.find((axis) => axis.label === 'Aspect')!;
    const byAspect = app.components.paletteGenerator.generatePalette(app.loadedMetamodel!.metamodelIri, { axisIri: aspect.iri });
    const aspectsOf = (iri: string) => byAspect.elementGroups.filter((g) => g.elements.some((e) => e.iri === iri)).map((g) => g.category);
    expect(aspectsOf(online)).toEqual(aspectsOf(`${AM4}Process`));
    expect(aspectsOf(online)).not.toContain('Other');
    // A class a concept is typed with beside its type is no type to draw.
    expect(palette.elementGroups.flatMap((g) => g.elements.map((e) => e.iri))).not.toContain(`${profile}pr-leased`);
    // A relationship's specialization among the relationship types, as its type is: its line, its plain predicate.
    const relationshipType = (iri: string) => palette.relationshipTypes.find((r) => r.iri === iri)!;
    for (const [own, type] of [
      [`${profile}pr-online/Serving`, `${AM4}Serving`],
      [`${profile}pr-logged/Access`, `${AM4}Access`],
      [`${profile}pr-logged/ReadAccess`, `${AM4}ReadAccess`],
    ] as const) {
      expect([relationshipType(own).relationshipStyle, relationshipType(own).unqualifiedPredicateIri], own).toEqual([
        relationshipType(type).relationshipStyle,
        relationshipType(type).unqualifiedPredicateIri,
      ]);
    }
    expect(relationshipType(`${profile}pr-online/Serving`)).toMatchObject({ label: 'Online order', category: relationshipType(`${AM4}Serving`).category });
  }, 60_000);

  it('offers a specialization wherever its type is permitted, and a relationship’s wherever that relationship is', async () => {
    const { app, profile } = await imported();
    const offered = (source: string, target: string) => app.components.relationshipManager.getValidRelationships(source, target).map((r) => r.iri).sort();
    const asProcess = offered(`${AM4}Process`, `${AM4}BusinessObject`);
    expect(offered(`${profile}pr-online/Process`, `${AM4}BusinessObject`)).toEqual(asProcess);
    expect(asProcess).toContain(`${AM4}Access`);
    expect(asProcess).toContain(`${profile}pr-logged/Access`);
    expect(asProcess).toContain(`${profile}pr-logged/ReadAccess`);
    const none = offered(`${AM4}Stakeholder`, `${AM4}Stakeholder`);
    expect(none).not.toContain(`${AM4}Access`);
    expect(none).not.toContain(`${profile}pr-logged/Access`);
  }, 60_000);

  it('draws a specialization as its type is drawn, its own name above the concept’s', async () => {
    const { app, profile, element } = await imported();
    const types = app.components.paletteGenerator.generatePalette(app.loadedMetamodel!.metamodelIri).elementGroups.flatMap((g) => g.elements);
    const styleOf = (iri: string) => types.find((e) => e.iri === iri)!.style!;
    const [own, parent] = [styleOf(`${profile}pr-online/Process`), styleOf(`${AM4}Process`)];
    expect([own.shapeType, own.fillColor, own.lineColor, own.iconSymbol]).toEqual([parent.shapeType, parent.fillColor, parent.lineColor, parent.iconSymbol]);
    expect(own.shapeType).toBeDefined();
    expect(own.labelExpressions?.map((l) => l.expression)).toEqual(['«{type}»\n{name}']);
    const store = app.components.store;
    const closure = typeClosure(store);
    const source = canvasLabelSource(store, (iri) => describeCanvasConcept(store, iri, closure), () => ({}), () => undefined);
    expect(labelFromExpression(own.labelExpressions![0]!.expression, element('id-handle'), source)).toBe('«Online order»\nHandle order');
  }, 60_000);

  it('validates the model with no finding on what the import wrote, and a value its attribute does not take with the shape’s message', async () => {
    const { app, report, profile, attribute, element, relationship } = await imported({ assetMode: 'offline', validationDelayMs: 0, validation: 'inline' });
    let latest: Finding[] = [];
    app.components.eventBus.on('validation-updated', (e) => {
      latest = (e.detail?.results ?? []) as Finding[];
    });
    const validate = async () => {
      app.scheduleValidation();
      await Promise.resolve();
      return latest;
    };
    const own = (findings: Finding[]) => findings.filter((r) => r.sourceShape?.value.startsWith(`${report.modelIri}/`));
    // As imported: its classes, descriptors and shapes are as the loaded shapes take them, and its values as its own.
    const first = await validate();
    expect(first.length).toBeGreaterThan(0);
    expect(first.filter((r) => r.focusNode.value.startsWith(`${report.modelIri}/`))).toEqual([]);
    expect(own(first)).toEqual([]);
    // A date that is none, a priority that is no literal, a process said to be leased, and an assignment said to be
    // audited: a relationship's profile has its shape as an element's has.
    const urgent = `${report.modelIri}/enumeration/td-priority/urgent`;
    app.components.store.addQuads([
      quad(namedNode(element('id-conveyor')), namedNode(`${attribute}pd-lease-end`), literal('soon')),
      quad(namedNode(element('id-handle')), namedNode(`${attribute}pd-priority`), namedNode(urgent)),
      quad(namedNode(element('id-return')), namedNode(RDF_TYPE), namedNode(`${profile}pr-leased`)),
      quad(namedNode(relationship('id-assign')), namedNode(RDF_TYPE), namedNode(`${profile}pr-audited`)),
    ] as unknown as Quad[]);
    const then = own(await validate());
    // The last of the concept itself: no property of it.
    expect(then.map((r) => [r.focusNode.value, r.severity, r.resultPath?.value || undefined, r.message]).sort()).toEqual(
      [
        [element('id-conveyor'), 'Violation', `${attribute}pd-lease-end`, 'Lease end is a date, such as 2026-12-10.'],
        [element('id-handle'), 'Violation', `${attribute}pd-priority`, 'Priority is one of: High, Low.'],
        [element('id-return'), 'Violation', undefined, 'Leased is for Equipment or Facility.'],
        [relationship('id-assign'), 'Violation', undefined, 'Audited is for Access or Flow.'],
      ].sort(),
    );
  }, 60_000);

  it('reads a relationship of a profile that is none as of its type: drawn, listed and offered its profile’s property', async () => {
    const { app, profile, attribute, relationship, ns } = await imported();
    const store = app.components.store;
    const closure = typeClosure(store);
    // Drawn as a flow, and one of a specialization too as that specialization.
    expect(describeCanvasConcept(store, relationship('id-flow'), closure)?.typeIri).toBe(`${AM4}Flow`);
    expect(describeCanvasConcept(store, relationship('id-readwrite'), closure)?.typeIri).toBe(`${AM4}ReadWriteAccess`);
    expect(describeCanvasConcept(store, relationship('id-read'), closure)?.typeIri).toBe(`${profile}pr-logged/ReadAccess`);
    // Listed among the model's relationships under its type, once.
    const listed = readModelContents(store, [], closure).relationships.filter((r) => r.iri === relationship('id-flow'));
    expect(listed.map((r) => [r.typeIri, r.typeLabel])).toEqual([[`${AM4}Flow`, 'Flow']]);
    expect(app.components.relationshipManager.getRelationship!(relationship('id-flow'))).toMatchObject({ classIri: `${AM4}Flow`, predicateIri: `${AM4}flowsTo` });
    // Its profile's property is offered for one that has no value of it yet, under its type's heading.
    const catalog = new PropertyCatalog(store, { closure: () => closure, prefixes: () => ({}), modelNamespace: () => ns });
    const offered = catalog.suggest(relationship('id-readwrite')).find((s) => s.iri === `${attribute}pd-audited-on`);
    expect([offered?.label, offered?.groupLabel]).toEqual(['Audited on', `For ${labelOf(store, `${AM4}ReadWriteAccess`)}`]);
  }, 60_000);

  it('is saved with the model — classes, attributes and shapes with its concepts, a look with its views — and read back the same', async () => {
    const { app, report, profile, attribute } = await imported();
    const triples = (of: typeof app) => modelQuads(of.components.store).map((q) => new Writer().quadToString(q.subject, q.predicate, q.object)).sort();
    const saved = app.saveModel('trig', 'full', { provenance: false }).text;
    const graphOf = (subject: string, predicate: string) => [
      ...new Set(
        new Parser({ format: 'application/trig' })
          .parse(saved)
          .filter((q) => q.subject.value === subject && q.predicate.value === predicate)
          .map((q) => q.graph.value.slice(report.modelIri.replace(/model$/, '').length)),
      ),
    ];
    const online = `${profile}pr-online/Process`;
    expect(graphOf(online, SUBCLASS_OF)).toEqual(['graph/semantic']);
    expect(graphOf(`${attribute}pd-priority`, RDF_TYPE)).toEqual(['graph/semantic']);
    expect(graphOf(`${online}/shape`, `${SH}targetClass`)).toEqual(['graph/semantic']);
    expect(graphOf(`${online}/shape/pd-priority/in/1`, 'http://www.w3.org/1999/02/22-rdf-syntax-ns#rest')).toEqual(['graph/semantic']);
    expect(graphOf(`${report.modelIri}/enumeration/td-priority/high`, 'http://www.w3.org/2004/02/skos/core#inScheme')).toEqual(['graph/semantic']);
    expect(graphOf(`${online}/notation`, `${VIS}basedOn`)).toEqual(['graph/views']);
    expect(graphOf(`${online}/notation/label-expression`, `${VIS}expression`)).toEqual(['graph/views']);
    const again = await createApp({ assetMode: 'offline', validate: false });
    await again.openModel(saved, 'parcels.trig');
    expect(triples(again)).toEqual(triples(app));
    // And exported from there as from the import: the same file.
    again.setArchimate4Exchange(true);
    expect(again.exportArchiMate().text).toBe(app.exportArchiMate().text);
  }, 60_000);
});
