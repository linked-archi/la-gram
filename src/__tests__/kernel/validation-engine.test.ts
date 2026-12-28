/**
 * Validation off the UI thread (Task 22): quads as plain data and back; the
 * engine's findings — the same as validating the store's data graph — kept up
 * to date by changes; the worker service coalescing requests.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { DataFactory, termToId } from 'n3';
import type { Quad } from '@rdfjs/types';
import { decodeQuads, encodeQuads } from '@linked.archi/kernel/rdf-engine/term-codec.js';
import { ValidationEngine, fromPlainReport } from '@linked.archi/kernel/rdf-engine/validation-engine.js';
import { WorkerValidationService, type WorkerLike } from '@linked.archi/kernel/rdf-engine/validation-service.js';
import { RdfShaclValidator } from '@linked.archi/kernel/rdf-engine/shacl-validator.js';
import { createApp, type App } from '../../app.js';
import { checkRelationshipsByTables } from '@linked.archi/kernel/model-manager/relationship-validity.js';

const { namedNode, blankNode, literal, quad, defaultGraph } = DataFactory;
const AM4 = 'https://meta.linked.archi/archimate4/onto#';


/** A finding of the SPARQL-based constraints, or of the references — the engine's own checks. */
const ownChecks = (r: { sourceConstraintComponent?: string; sourceShape: string }) =>
  r.sourceConstraintComponent === 'http://www.w3.org/ns/shacl#SPARQLConstraintComponent' || r.sourceShape === '';

describe('quads as plain data', () => {
  it('round-trip: IRIs, blank nodes, literals with a language or a datatype, triple terms, named graphs', () => {
    const quads = [
      quad(namedNode('https://ex.org/a'), namedNode('https://ex.org/p'), literal('say "hi"\nthere', 'en')),
      quad(blankNode('b1'), namedNode('https://ex.org/x'), literal('1.5', namedNode('http://www.w3.org/2001/XMLSchema#double'))),
      quad(
        namedNode('https://ex.org/r'),
        namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies'),
        quad(namedNode('https://ex.org/a'), namedNode('https://ex.org/p'), namedNode('https://ex.org/b'), defaultGraph()) as never,
      ),
      quad(namedNode('https://ex.org/a'), namedNode('https://ex.org/p'), namedNode('https://ex.org/b'), namedNode('https://ex.org/g')),
    ] as unknown as Quad[];
    const back = decodeQuads(JSON.parse(JSON.stringify(encodeQuads(quads))));
    back.forEach((q, i) => expect(q.equals(quads[i])).toBe(true));
  });
});

describe('the engine', () => {
  let app: App;
  let engine: ValidationEngine;
  const iri: Record<string, string> = {};

  beforeAll(async () => {
    app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    const { modelIri } = app.newModel('Engine');
    const { elementManager: e, relationshipManager: r } = app.components;
    iri.actor = e.createElement(AM4 + 'BusinessActor', modelIri, { label: 'Clerk' }).value;
    iri.role = e.createElement(AM4 + 'Role', modelIri, { label: 'Agent' }).value;
    iri.data = e.createElement(AM4 + 'DataObject', modelIri, { label: 'Order' }).value;
    iri.unnamed = e.createElement(AM4 + 'BusinessActor', modelIri).value; // a violation of the element shapes
    iri.assigned = r.createQualifiedRelationship!({ typeIri: AM4 + 'Assignment', sourceIri: iri.actor, targetIri: iri.role }).iri;
    iri.bad = r.createQualifiedRelationship!({ typeIri: AM4 + 'Serving', sourceIri: iri.data, targetIri: iri.actor }).iri;
    engine = new ValidationEngine();
    engine.setup((app as unknown as { validationSetup(s: Quad[]): never }).validationSetup(app.shapesGraph()));
    engine.load(encodeQuads(app.components.store.getQuads(null, null, null, defaultGraph() as never)));
  }, 120_000);

  const keys = (results: Array<{ focusNode: string | { value: string }; resultPath: string | { value: string } }>) =>
    new Set(results.map((r) => `${typeof r.focusNode === 'string' ? r.focusNode : r.focusNode.value} ${typeof r.resultPath === 'string' ? r.resultPath : r.resultPath.value}`));

  it('finds what validating the store’s data graph finds', () => {
    const data = app.validationDataGraph();
    const { split, tables, closure } = app.relationshipCheck();
    const expected = [...new RdfShaclValidator().validate(data, split.kept).results, ...checkRelationshipsByTables(data, split, tables, closure)];
    const report = engine.validate();
    // SHACL's and the tables' as SHACL finds them; the SPARQL-based constraints' and the references' are the engine's own (below).
    expect(keys(report.results.filter((r) => !ownChecks(r)))).toEqual(keys(expected));
    expect(report.conforms).toBe(false);
    expect([...keys(report.results)].some((k) => k.startsWith(iri.bad))).toBe(true);
    expect([...keys(report.results)].some((k) => k.startsWith(iri.unnamed))).toBe(true);
  });

  it('a finding of a shape written inline names the shape it is written in, as data and back', () => {
    const shape = 'https://meta.linked.archi/archimate4/element-shapes#ArchiMateElementShape';
    const report = engine.validate();
    const label = (r: { focusNode: unknown; resultPath: unknown }) =>
      String((r.focusNode as { value?: string }).value ?? r.focusNode) === iri.unnamed &&
      String((r.resultPath as { value?: string }).value ?? r.resultPath) === 'http://www.w3.org/2004/02/skos/core#prefLabel';
    expect(report.results.find(label)?.withinShape).toBe(shape);
    expect(fromPlainReport(report, (v) => namedNode(v)).results.find(label)?.withinShape?.value).toBe(shape);
  });

  it('a finding names the value it is about, as data and back (the kernel’s KD-17)', () => {
    // A name as a plain string, which the element shapes reject: the finding is about that value.
    const plain = quad(namedNode(iri.role), namedNode('http://www.w3.org/2004/02/skos/core#prefLabel'), literal('agent'));
    engine.apply(encodeQuads([plain as unknown as Quad]), []);
    try {
      const report = engine.validate();
      const about = report.results.filter((r) => r.focusNode === iri.role && r.value);
      expect(about.map((r) => r.value)).toContain('"agent"');
      const back = fromPlainReport(report, (v) => namedNode(v)).results;
      report.results.forEach((r, i) => expect(back[i]?.value ? termToId(back[i]!.value as never) : undefined).toBe(r.value));
    } finally {
      engine.apply([], encodeQuads([plain as unknown as Quad]));
    }
  });

  it('follows changes: a relationship removed takes its findings with it', () => {
    const removed = app.components.store.getQuads(namedNode(iri.bad) as never, null, null, defaultGraph() as never);
    const direct = app.components.store.getQuads(namedNode(iri.data) as never, namedNode(AM4 + 'serves') as never, null);
    engine.apply([], encodeQuads([...removed, ...direct]));
    // The data object it pointed to may now be found an orphan (a SPARQL-based principle): left out here.
    expect([...keys(engine.validate().results.filter((r) => !ownChecks(r)))].some((k) => k.startsWith(iri.bad) || k.startsWith(`${iri.data} `))).toBe(false);
    engine.apply(encodeQuads([...removed, ...direct]), []);
    expect([...keys(engine.validate().results)].some((k) => k.startsWith(iri.bad))).toBe(true);
  });

  it('an empty model, or no setup yet, conforms', () => {
    expect(new ValidationEngine().validate()).toMatchObject({ conforms: true, results: [] });
  });
});

describe('the engine’s own checks: the SPARQL-based constraints and the references', () => {
  let app: App;
  let engine: ValidationEngine;
  let actor: string;
  let role: string;
  const PART_OF = AM4 + 'composedOf';
  const SPARQL = 'http://www.w3.org/ns/shacl#SPARQLConstraintComponent';
  const own = () => engine.validate().results.filter(ownChecks);

  beforeAll(async () => {
    app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    const { modelIri } = app.newModel('Rules');
    const { elementManager: e, relationshipManager: r } = app.components;
    actor = e.createElement(AM4 + 'BusinessActor', modelIri, { label: 'Clerk' }).value;
    role = e.createElement(AM4 + 'Role', modelIri, { label: 'Agent' }).value;
    r.createQualifiedRelationship!({ typeIri: AM4 + 'Assignment', sourceIri: actor, targetIri: role });
    engine = new ValidationEngine();
    engine.setup((app as unknown as { validationSetup(s: Quad[]): never }).validationSetup(app.shapesGraph()));
    engine.load(encodeQuads(app.components.store.getQuads(null, null, null, defaultGraph() as never)));
    engine.validate();
  });

  it('an element composed of itself: found by ArchiMate 4.0’s rule, which the SHACL library cannot run — and gone when undone', () => {
    const loop = quad(namedNode(actor), namedNode(PART_OF), namedNode(actor)) as unknown as Quad;
    engine.apply(encodeQuads([loop]), []);
    const found = own().filter((r) => r.sourceConstraintComponent === SPARQL && r.focusNode === actor);
    // A loop of one is a cycle too.
    expect(found.map((r) => [r.sourceShape.split('#')[1], r.message, r.severity]).sort()).toEqual([
      ['NoCircularCompositionShape', 'Circular composition is not allowed.', 'Violation'],
      ['NoSelfCompositionShape', 'An element cannot compose itself.', 'Violation'],
    ]);
    engine.apply([], encodeQuads([loop]));
    expect(own().some((r) => /#NoSelfCompositionShape|#NoCircularCompositionShape/.test(r.sourceShape))).toBe(false);
  });

  it('a relationship to an element the model does not have: a violation about the relationship, its path the property', () => {
    const ghost = 'https://example.org/m/ghost';
    const dangling = [
      quad(namedNode('https://example.org/m/rel-ghost'), namedNode('https://meta.linked.archi/core#source'), namedNode(actor)),
      quad(namedNode('https://example.org/m/rel-ghost'), namedNode('https://meta.linked.archi/core#target'), namedNode(ghost)),
    ] as unknown as Quad[];
    engine.apply(encodeQuads(dangling), []);
    expect(own().filter((r) => r.sourceShape === '')).toEqual([
      {
        focusNode: 'https://example.org/m/rel-ghost',
        resultPath: 'https://meta.linked.archi/core#target',
        sourceShape: '',
        message: `Its target is not in the model: ${ghost}`,
        severity: 'Violation',
      },
    ]);
    // The element added after all: nothing missing.
    const appears = quad(namedNode(ghost), namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#type'), namedNode(AM4 + 'Role')) as unknown as Quad;
    engine.apply(encodeQuads([appears]), []);
    expect(own().filter((r) => r.sourceShape === '')).toEqual([]);
    // And deleted again: the relationship's reference is found again, though only the element changed.
    engine.apply([], encodeQuads([appears]));
    expect(own().filter((r) => r.sourceShape === '').map((r) => r.focusNode)).toEqual(['https://example.org/m/rel-ghost']);
    engine.apply([], encodeQuads([...dangling]));
  });

  it('without SPARQL-based constraints asked for, none is run', () => {
    const off = new ValidationEngine({ sparql: false });
    off.setup((app as unknown as { validationSetup(s: Quad[]): never }).validationSetup(app.shapesGraph()));
    off.load(encodeQuads(app.components.store.getQuads(null, null, null, defaultGraph() as never)));
    off.apply(encodeQuads([quad(namedNode(actor), namedNode(PART_OF), namedNode(actor)) as unknown as Quad]), []);
    expect(off.validate().results.some((r) => r.sourceConstraintComponent === SPARQL)).toBe(false);
  });
});

describe('after an edit, only what it can change', () => {
  it('finds what validating the whole model finds, edit after edit', async () => {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9 });
    const { modelIri } = app.newModel('Edits');
    const { elementManager: e, relationshipManager: r, store } = app.components;
    const element = (type: string, label?: string) => e.createElement(AM4 + type, modelIri, label ? { label } : {}).value;
    const actor = element('BusinessActor', 'Clerk');
    const role = element('Role', 'Agent');
    const data = element('DataObject', 'Order');
    const service = element('BusinessService', 'Claims');
    r.createQualifiedRelationship!({ typeIri: AM4 + 'Assignment', sourceIri: actor, targetIri: role });

    const incremental = new ValidationEngine();
    const whole = new ValidationEngine();
    const setup = (app as unknown as { validationSetup(s: Quad[]): never }).validationSetup(app.shapesGraph());
    for (const engine of [incremental, whole]) {
      engine.setup(setup);
      engine.load(encodeQuads(store.getQuads(null, null, null, defaultGraph() as never)));
    }
    (store as unknown as { subscribe(l: (c: { added: Quad[]; removed: Quad[] }) => void): void }).subscribe((change) => {
      for (const engine of [incremental, whole]) engine.apply(encodeQuads(change.added), encodeQuads(change.removed));
    });
    const findings = (report: { results: Array<{ focusNode: string; resultPath: string; sourceShape: string }> }) =>
      report.results.map((f) => `${f.focusNode} ${f.resultPath} ${f.sourceShape}`).sort();
    const compare = () => {
      (whole as unknown as { changed: { all: boolean } }).changed.all = true;
      const a = incremental.validate();
      const b = whole.validate();
      expect(findings(a)).toEqual(findings(b));
      expect(a.conforms).toBe(b.conforms);
      return a.timing.nodes;
    };
    expect(compare()).toBe('all');

    const unnamed = element('BusinessActor');
    expect(compare()).toBeTypeOf('number');
    const bad = r.createQualifiedRelationship!({ typeIri: AM4 + 'Serving', sourceIri: data, targetIri: actor }).iri;
    compare();
    e.updateProperty(unnamed, 'http://www.w3.org/2004/02/skos/core#prefLabel', literal('Named', 'en'));
    compare();
    r.reconnectRelationship!(bad, service, actor);
    compare();
    r.retypeRelationship!(bad, AM4 + 'Assignment');
    compare();
    // An element's type changed: the relationships to it are valid or not by it.
    const serves = r.createQualifiedRelationship!({ typeIri: AM4 + 'Serving', sourceIri: service, targetIri: actor }).iri;
    const before = findings(incremental.validate()).filter((f) => f.startsWith(serves));
    const rdfType = namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
    store.removeQuads([quad(namedNode(service), rdfType, namedNode(AM4 + 'BusinessService')) as unknown as Quad]);
    store.addQuads([quad(namedNode(service), rdfType, namedNode(AM4 + 'DataObject')) as unknown as Quad]);
    compare();
    expect(findings(incremental.validate()).filter((f) => f.startsWith(serves))).not.toEqual(before);
    e.deleteElement(role);
    compare();
    r.deleteRelationship(bad);
    expect(compare()).toBeTypeOf('number');
  }, 120_000);
});

describe('what the engine validates besides the model', () => {
  const ex = (s: string) => namedNode(`https://ex.org/${s}`);
  const RDF_TYPE = namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
  const SUB = namedNode('http://www.w3.org/2000/01/rdf-schema#subClassOf');
  const meta = namedNode('https://ex.org/metamodel');
  const holds = (engine: ValidationEngine, q: Quad) => (engine as unknown as { data: { has(q: Quad): boolean } }).data.has(q);
  const sub = quad(ex('Actor'), SUB, ex('Element')) as unknown as Quad;
  const viewpointType = quad(ex('vp'), RDF_TYPE, ex('Viewpoint')) as unknown as Quad;
  const view = quad(ex('v1'), ex('viewpoint'), ex('vp')) as unknown as Quad;
  const otherView = quad(ex('v2'), ex('viewpoint'), ex('vp')) as unknown as Quad;

  function engineWith(model: Quad[]): ValidationEngine {
    const engine = new ValidationEngine();
    engine.load(encodeQuads(model));
    engine.setup({
      shapes: [],
      hierarchy: encodeQuads([quad(ex('Actor'), SUB, ex('Element'), meta) as unknown as Quad]),
      outsideTypes: encodeQuads([quad(ex('vp'), RDF_TYPE, ex('Viewpoint'), meta) as unknown as Quad]),
      unqualifiedForms: [],
      tables: null,
    });
    return engine;
  }

  it('the class hierarchy, in the default graph; the model is counted alone', () => {
    const engine = engineWith([quad(ex('a'), RDF_TYPE, ex('Actor')) as unknown as Quad]);
    expect(holds(engine, sub)).toBe(true);
    expect(engine.size).toBe(1);
  });

  it('a quad the model and the hierarchy both hold stays until neither does', () => {
    const engine = engineWith([sub]);
    expect(engine.size).toBe(1);
    engine.apply([], encodeQuads([sub]));
    expect(holds(engine, sub)).toBe(true);
    expect(engine.size).toBe(0);
    engine.apply(encodeQuads([sub]), []);
    engine.setup({ shapes: [], hierarchy: [], outsideTypes: [], unqualifiedForms: [], tables: null });
    expect(holds(engine, sub)).toBe(true);
    engine.apply([], encodeQuads([sub]));
    expect(holds(engine, sub)).toBe(false);
  });

  it('an outside resource’s types, while the model refers to it', () => {
    const engine = engineWith([view]);
    expect(holds(engine, viewpointType)).toBe(true);
    engine.apply(encodeQuads([otherView]), encodeQuads([view]));
    expect(holds(engine, viewpointType)).toBe(true);
    engine.apply([], encodeQuads([otherView]));
    expect(holds(engine, viewpointType)).toBe(false);
    engine.apply(encodeQuads([view]), []);
    expect(holds(engine, viewpointType)).toBe(true);
    expect(engine.size).toBe(1);
  });

  it('a change to the class hierarchy is validated whole; another change, by what it can change', () => {
    const engine = engineWith([view]);
    expect(engine.validate().timing.nodes).toBe('all');
    engine.apply(encodeQuads([otherView]), []);
    expect(engine.validate().timing.nodes).toBe(2); // v2, and vp it now points to
    engine.apply(encodeQuads([quad(ex('Clerk'), SUB, ex('Actor')) as unknown as Quad]), []);
    expect(engine.validate().timing.nodes).toBe('all');
  });

  it('what a shape finds of an outside resource itself is left out — unless the model says something of it', () => {
    const SH = 'http://www.w3.org/ns/shacl#';
    const shape = namedNode('https://ex.org/ViewpointShape');
    const property = blankNode('includes');
    const shapes = [
      quad(shape, RDF_TYPE, namedNode(SH + 'NodeShape')),
      quad(shape, namedNode(SH + 'targetClass'), ex('Viewpoint')),
      quad(shape, namedNode(SH + 'property'), property),
      quad(property, namedNode(SH + 'path'), ex('includes')),
      quad(property, namedNode(SH + 'minCount'), literal('1', namedNode('http://www.w3.org/2001/XMLSchema#integer'))),
    ] as unknown as Quad[];
    const engine = engineWith([view]);
    engine.setup({
      shapes: encodeQuads(shapes),
      hierarchy: [],
      outsideTypes: encodeQuads([quad(ex('vp'), RDF_TYPE, ex('Viewpoint'), meta) as unknown as Quad]),
      unqualifiedForms: [],
      tables: null,
    });
    // The viewpoint's other statements are its metamodel's, not validated: it would be found to include nothing.
    expect(engine.validate()).toMatchObject({ conforms: true, results: [] });
    // The model describes it: then it is the model's.
    engine.apply(encodeQuads([quad(ex('vp'), ex('note'), literal('ours')) as unknown as Quad]), []);
    expect(engine.validate().results.map((r) => r.focusNode)).toEqual(['https://ex.org/vp']);
  });

  it('a type in the model is not a reference', () => {
    const engine = engineWith([quad(ex('x'), RDF_TYPE, ex('vp')) as unknown as Quad]);
    expect(holds(engine, viewpointType)).toBe(false);
  });
});

/** A worker the test answers by hand. */
function fakeWorker() {
  const posted: Array<{ type: string; id?: number }> = [];
  const worker: WorkerLike = {
    postMessage: (m) => void posted.push(m as never),
    onmessage: null,
    onerror: null,
    terminate: vi.fn(),
  };
  const report = (id: number, focus: string) =>
    worker.onmessage?.({
      data: {
        type: 'report',
        id,
        report: {
          conforms: false,
          results: [{ focusNode: focus, resultPath: '', sourceShape: 'https://ex.org/S', message: 'm', severity: 'Violation' }],
          timing: { shacl: 2, tables: 3, nodes: 1 },
        },
      },
    });
  return { worker, posted, report };
}

describe('the worker service', () => {
  it('posts the setup, the model and its changes, in order, before a validation', () => {
    const { worker, posted } = fakeWorker();
    const service = new WorkerValidationService(worker);
    service.setup({ shapes: [], hierarchy: [], outsideTypes: [], unqualifiedForms: [], tables: null });
    service.load([]);
    service.apply([['https://ex.org/a', 'https://ex.org/p', 'https://ex.org/b']], []);
    void service.validate();
    expect(posted.map((m) => m.type)).toEqual(['setup', 'load', 'apply', 'validate']);
  });

  it('a validation runs to its end; asked again meanwhile, it runs once more and earlier callers are superseded', async () => {
    const { worker, posted, report } = fakeWorker();
    const service = new WorkerValidationService(worker);
    expect(service.busy).toBe(false);
    const first = service.validate();
    const second = service.validate();
    const third = service.validate();
    expect(service.busy).toBe(true);
    expect(posted.filter((m) => m.type === 'validate')).toHaveLength(1);
    report(1, 'https://ex.org/stale');
    expect(posted.filter((m) => m.type === 'validate').map((m) => m.id)).toEqual([1, 2]);
    expect(service.busy).toBe(true);
    report(2, 'https://ex.org/fresh');
    expect(service.busy).toBe(false);
    expect(await first).toBeUndefined();
    expect(await second).toBeUndefined();
    expect((await third)?.results[0].focusNode.value).toBe('https://ex.org/fresh');
  });

  it('an answer to an old request is ignored; a failure resolves nothing and the next one runs', async () => {
    const { worker, posted, report } = fakeWorker();
    const service = new WorkerValidationService(worker);
    const failed = service.validate();
    worker.onmessage?.({ data: { type: 'error', id: 1, message: 'boom' } });
    expect(await failed).toBeUndefined();
    const next = service.validate();
    report(1, 'https://ex.org/old');
    report(2, 'https://ex.org/now');
    expect((await next)?.results[0].focusNode.value).toBe('https://ex.org/now');
    expect(posted.filter((m) => m.type === 'validate')).toHaveLength(2);
  });
});
