/**
 * Undo and redo by whole units (key design decision 160): what a step takes back together, what it keeps and what it
 * leaves out, when another tab or another person has changed the same things since.
 *
 * Every test starts with the same model. The elements are Billing, Portal and Ledger. The flow Invoices goes from
 * Billing to Portal. The diagram Overview has a box for each element and the line of Invoices. The diagram Landscape
 * is empty. A change that is made as a `step` is the tab's own and can be undone. Any other change stands for another
 * tab or another person.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { encodeQuads } from '@linked.archi/kernel/rdf-engine/term-codec.js';
import { ValidationEngine } from '@linked.archi/kernel/rdf-engine/validation-engine.js';
import { confirmationQuads } from '@linked.archi/kernel/model-manager/derivations.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { applyFolderChange, moveToFolder, newFolder } from '@linked.archi/kernel/model-manager/folders.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { IRI, T, langLiteral, nn, triple, tripleTerm } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { RdfChangeHandler, type RdfChangeContext } from '../rdf-modeling.js';
import { keptNotice, takeKept } from '../undo-units.js';

const MODEL = 'https://example.org/m/';
const LANGUAGE = 'https://example.org/language#';
const inner = new OxigraphRdfStore();
const store = new ObservableRdfStore(inner);
const elements = new OxigraphElementManager(store);
const relationships = new OxigraphRelationshipManager(store);
const views = new OxigraphViewManager(store);
afterAll(() => inner.dispose());

const named = (name: string) => nn(MODEL + name);
const model = named('model');
const [billing, portal, ledger, invoices, overview, landscape] = ['billing', 'portal', 'ledger', 'invoices', 'overview', 'landscape'].map(named) as [
  NamedNode,
  NamedNode,
  NamedNode,
  NamedNode,
  NamedNode,
  NamedNode,
];
/** The boxes of Overview, and the line of Invoices there. */
const box = { billing: `${overview.value}#node-billing`, portal: `${overview.value}#node-portal`, ledger: `${overview.value}#node-ledger` };
const line = `${overview.value}#link-invoices`;
const COMPONENT = `${LANGUAGE}Component`;
const SIZE = { width: 120, height: 60 };

/** A small language: two types of relationship, each with its direct triple and the statement that leads to it. */
const metamodel = [
  ['Flow', 'flowsTo'],
  ['Serving', 'serves'],
].flatMap(([type, direct]) =>
  (
    [
      [type, T.subClassOf, T.QualifiedRelationship],
      [type, T.unqualifiedForm, nn(LANGUAGE + direct)],
      [`qualified${type}`, nn(`${NAMESPACES.rdfs}range`), nn(LANGUAGE + type)],
      [`qualified${type}`, T.unqualifiedForm, nn(LANGUAGE + direct)],
    ] as [string, NamedNode, NamedNode][]
  ).map(([subject, property, value]) => DataFactory.quad(nn(LANGUAGE + subject) as never, property as never, value as never, DataFactory.namedNode(LANGUAGE)) as unknown as Quad),
);
beforeAll(() => store.addQuads(metamodel));
afterAll(() => store.removeQuads(metamodel));

beforeEach(() => {
  store.removeQuads(modelQuads(store));
  takeKept(store);
  store.addQuads([triple(model, T.rdfType, T.Model)]);
  for (const [element, label] of [
    [billing, 'Billing'],
    [portal, 'Portal'],
    [ledger, 'Ledger'],
  ] as const) {
    elements.createElement(COMPONENT, model.value, { iri: element.value, label });
  }
  relationships.createQualifiedRelationship({ iri: invoices.value, typeIri: `${LANGUAGE}Flow`, sourceIri: billing.value, targetIri: portal.value, modelIri: model.value });
  views.createView('Diagram', undefined, { label: 'Overview', modelIri: model.value, iri: overview.value });
  views.createView('Diagram', undefined, { label: 'Landscape', modelIri: model.value, iri: landscape.value });
  views.addElementToView(overview.value, billing.value, { x: 40, y: 40, ...SIZE }, { iri: box.billing });
  views.addElementToView(overview.value, portal.value, { x: 400, y: 40, ...SIZE }, { iri: box.portal });
  views.addElementToView(overview.value, ledger.value, { x: 40, y: 300, ...SIZE }, { iri: box.ledger });
  views.addRelationshipToView(overview.value, invoices.value, undefined, {}, { iri: line });
});

/** Makes a change as one undo step of a tab. */
const step = (apply: () => void) => {
  const handler = new RdfChangeHandler(store);
  const context: RdfChangeContext = { apply };
  handler.execute(context);
  return { undo: () => handler.revert(context), redo: () => handler.execute(context) };
};

const statements = () => modelQuads(store).map(quadKey).sort();
const node = (subject: NamedNode | string) => (typeof subject === 'string' ? nn(subject) : subject);

const PREFIXES: [string, string][] = [
  [MODEL, ''],
  [LANGUAGE, 'lang:'],
  [NAMESPACES.arch, 'arch:'],
  [NAMESPACES['arch-vis'], 'vis:'],
  [NAMESPACES.rdf, 'rdf:'],
  [NAMESPACES.skos, 'skos:'],
  [NAMESPACES.dcterms, 'dcterms:'],
];
const shortIri = (iri: string) => {
  const found = PREFIXES.find(([namespace]) => iri.startsWith(namespace));
  return found ? found[1] + iri.slice(found[0].length) : iri;
};
const shortTerm = (term: Quad['object']): string => {
  if (term.termType === 'Quad') {
    const { subject, predicate, object } = term as unknown as Quad;
    return `<<${shortTerm(subject)} ${shortTerm(predicate)} ${shortTerm(object)}>>`;
  }
  if (term.termType !== 'Literal') return shortIri(term.value);
  const { value, language } = term as { value: string; language?: string };
  return language ? `"${value}"@${language}` : /^-?\d+(\.\d+)?$/.test(value) ? value : `"${value}"`;
};
/** Returns what the model says about some things, each statement as short text such as `billing arch:inView overview`. */
const said = (...subjects: (NamedNode | string)[]) =>
  subjects
    .flatMap((subject) => store.getQuads(node(subject), null, null, DataFactory.defaultGraph() as unknown as NamedNode))
    .map(({ subject, predicate, object }) => [subject, predicate, object].map(shortTerm).join(' '))
    .sort();
/** Returns the statements of the model that name something, as short text. */
const naming = (object: NamedNode | string) =>
  store
    .getQuads(null, null, node(object), DataFactory.defaultGraph() as unknown as NamedNode)
    .map(({ subject, predicate, object: value }) => [subject, predicate, value].map(shortTerm).join(' '))
    .sort();

/**
 * Returns the references of the model to something that the model does not describe, as the kernel's check of a model
 * finds them: each as the thing that refers and the property that it refers by.
 */
const missing = () => {
  const engine = new ValidationEngine({ sparql: false });
  try {
    engine.setup({ shapes: [], hierarchy: [], outsideTypes: [], unqualifiedForms: [], tables: null });
    engine.load(encodeQuads(modelQuads(store)));
    return engine
      .validate()
      .results.filter((result) => result.sourceShape === '')
      .map((result) => `${shortIri(String(result.focusNode))} ${shortIri(String(result.resultPath))}`)
      .sort();
  } finally {
    engine.dispose();
  }
};

const at = (x: number, y: number) => ({ x, y, ...SIZE });
const boundsOf = (nodeIri: string) => views.getNode(overview.value, nodeIri)?.bounds;
const drawn = (viewIri = overview.value) =>
  views.getLinks(viewIri).map(({ relationshipIri, sourceNodeIri, targetNodeIri, waypoints }) => ({
    of: shortIri(relationshipIri),
    from: shortIri(sourceNodeIri),
    to: shortIri(targetNodeIri),
    bends: waypoints.map(({ x, y }) => `${x},${y}`),
  }));
const connects = (relationship: NamedNode) => {
  const found = relationships.getRelationship(relationship.value);
  return found ? `${shortIri(found.sourceIri)} ${shortIri(found.classIri)} ${shortIri(found.targetIri)}` : undefined;
};
const reconnect = (relationship: NamedNode, source: NamedNode, target: NamedNode) => () => {
  relationships.reconnectRelationship(relationship.value, source.value, target.value);
  views.refreshLinksOf(relationship.value);
};
const bend = (x: number, y: number) => views.updateLinkWaypoints(overview.value, line, [{ x, y }]);

describe('a unit is taken back whole or not at all', () => {
  it('leaves a box where another tab has put it, although the step changed its x and the other tab its y', () => {
    const move = step(() => views.updateNodeBounds(overview.value, box.billing, at(300, 40)));
    views.updateNodeBounds(overview.value, box.billing, at(300, 200));
    move.undo();
    // Taken back statement by statement, the box would be at 40, 200, where nobody put it.
    expect(boundsOf(box.billing)).toEqual(at(300, 200));
    move.redo();
    expect(boundsOf(box.billing)).toEqual(at(300, 200));
  });

  it('takes a move back when another tab has moved the box and moved it back again', () => {
    const move = step(() => views.updateNodeBounds(overview.value, box.billing, at(300, 40)));
    views.updateNodeBounds(overview.value, box.billing, at(300, 200));
    views.updateNodeBounds(overview.value, box.billing, at(300, 40));
    move.undo();
    expect(boundsOf(box.billing)).toEqual(at(40, 40));
  });

  it('leaves a line with the ends and the bend that it has, when another tab has bent it since the step moved its start', () => {
    const moved = step(reconnect(invoices, ledger, portal));
    bend(100, 200);
    moved.undo();
    // Taken back statement by statement, the line would start at Billing again and keep the bend that was made for Ledger.
    expect(drawn()).toEqual([{ of: 'invoices', from: 'overview#node-ledger', to: 'overview#node-portal', bends: ['100,200'] }]);
    expect(connects(invoices)).toBe('ledger lang:Flow portal');
    expect(said(billing).filter((statement) => statement.includes('invoices') || statement.includes('flowsTo'))).toEqual([]);
  });

  it('takes a reconnection back with its line when another tab has only bent another line', () => {
    const other = `${overview.value}#link-other`;
    relationships.createQualifiedRelationship({ iri: named('receipts').value, typeIri: `${LANGUAGE}Flow`, sourceIri: ledger.value, targetIri: portal.value, modelIri: model.value });
    views.addRelationshipToView(overview.value, named('receipts').value, undefined, {}, { iri: other });
    const before = statements();
    const moved = step(reconnect(invoices, ledger, portal));
    views.updateLinkWaypoints(overview.value, other, [{ x: 300, y: 300 }]);
    moved.undo();
    views.updateLinkWaypoints(overview.value, other, []);
    expect(statements()).toEqual(before);
  });

  it('leaves a relationship where the step connected it, when it has been drawn on another diagram since', () => {
    const moved = step(reconnect(invoices, ledger, portal));
    views.addElementToView(landscape.value, ledger.value, at(0, 0), { iri: `${landscape.value}#node-ledger` });
    views.addElementToView(landscape.value, portal.value, at(300, 0), { iri: `${landscape.value}#node-portal` });
    views.addRelationshipToView(landscape.value, invoices.value, undefined, {}, { iri: `${landscape.value}#link-invoices` });
    moved.undo();
    // Otherwise Invoices would go from Billing again, while its new line on Landscape starts at the box of Ledger.
    expect(connects(invoices)).toBe('ledger lang:Flow portal');
    expect(drawn(landscape.value)).toEqual([{ of: 'invoices', from: 'landscape#node-ledger', to: 'landscape#node-portal', bends: [] }]);
    expect(drawn()).toEqual([{ of: 'invoices', from: 'overview#node-ledger', to: 'overview#node-portal', bends: [] }]);
  });

  it('takes a change of type back although another tab has bent the line since, because a type moves no line', () => {
    const retyped = step(() => relationships.retypeRelationship(invoices.value, `${LANGUAGE}Serving`));
    bend(100, 200);
    retyped.undo();
    expect(connects(invoices)).toBe('billing lang:Flow portal');
    expect(drawn()).toEqual([{ of: 'invoices', from: 'overview#node-billing', to: 'overview#node-portal', bends: ['100,200'] }]);
  });

  it('leaves a relationship as another tab has connected it, with the type that the other tab found', () => {
    const retyped = step(() => relationships.retypeRelationship(invoices.value, `${LANGUAGE}Serving`));
    reconnect(invoices, ledger, portal)();
    retyped.undo();
    expect(connects(invoices)).toBe('ledger lang:Serving portal');
    expect(said(ledger).filter((statement) => statement.includes('lang:'))).toEqual([
      'ledger lang:qualifiedServing invoices',
      'ledger lang:serves portal',
      'ledger rdf:type lang:Component',
    ]);
  });

  it('leaves a relationship where it is when its old start has been deleted since', () => {
    const moved = step(reconnect(invoices, ledger, portal));
    elements.deleteElement(billing.value);
    moved.undo();
    expect(connects(invoices)).toBe('ledger lang:Flow portal');
    expect(drawn()).toEqual([{ of: 'invoices', from: 'overview#node-ledger', to: 'overview#node-portal', bends: [] }]);
    expect(said(billing)).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('leaves a look as it is when another tab has changed another part of it since', () => {
    views.setAppearance(overview.value, box.billing, { fillColor: '#ffffff' });
    const painted = step(() => views.setAppearance(overview.value, box.billing, { fillColor: '#ff0000' }));
    views.setAppearance(overview.value, box.billing, { lineColor: '#0000ff' });
    painted.undo();
    // Taken back statement by statement, the box would be white with a blue border, which nobody chose.
    expect(views.getNode(overview.value, box.billing)?.appearance).toEqual({ fillColor: '#ff0000', lineColor: '#0000ff' });
  });

  it('leaves the first look of a box when another tab has added to it since', () => {
    const painted = step(() => views.setAppearance(overview.value, box.billing, { fillColor: '#ff0000' }));
    views.setAppearance(overview.value, box.billing, { lineColor: '#0000ff' });
    painted.undo();
    expect(views.getNode(overview.value, box.billing)?.appearance).toEqual({ fillColor: '#ff0000', lineColor: '#0000ff' });
    expect(missing()).toEqual([]);
  });

  it('takes a look back when nothing else has changed it', () => {
    views.setAppearance(overview.value, box.billing, { fillColor: '#ffffff' });
    const before = statements();
    const painted = step(() => views.setAppearance(overview.value, box.billing, { fillColor: '#ff0000', lineColor: '#0000ff' }));
    views.updateNodeBounds(overview.value, box.billing, at(40, 40));
    painted.undo();
    expect(statements()).toEqual(before);
  });
});

describe('what a step created stays while something else refers to it', () => {
  const archive = named('archive');
  const archiveBox = `${overview.value}#node-archive`;
  /** Makes the element Archive with a box on Overview, as one step. */
  const createArchive = () =>
    step(() => {
      elements.createElement(COMPONENT, model.value, { iri: archive.value, label: 'Archive' });
      views.addElementToView(overview.value, archive.value, at(400, 300), { iri: archiveBox });
    });

  it('keeps an element that another tab has put on another diagram since, and takes back its own box', () => {
    const created = createArchive();
    views.addElementToView(landscape.value, archive.value, at(0, 0), { iri: `${landscape.value}#node-archive` });
    created.undo();
    expect(said(archive)).toEqual([
      'archive arch:inModel model',
      'archive arch:inView landscape',
      'archive rdf:type lang:Component',
      'archive skos:prefLabel "Archive"@en',
    ]);
    expect(said(archiveBox)).toEqual([]);
    expect(takeKept(store)).toEqual([archive.value]);
    expect(missing()).toEqual([]);
  });

  it('keeps an element from which another tab has drawn a relationship since, with the box at which the line starts', () => {
    const created = createArchive();
    relationships.createQualifiedRelationship({ iri: named('copies').value, typeIri: `${LANGUAGE}Flow`, sourceIri: archive.value, targetIri: portal.value, modelIri: model.value });
    views.addRelationshipToView(overview.value, named('copies').value, undefined, {}, { iri: `${overview.value}#link-copies` });
    const found = statements();
    created.undo();
    expect(statements()).toEqual(found);
    expect(takeKept(store)).toEqual([archive.value]);
  });

  it('puts the element back on its diagram when the step is done again', () => {
    const created = createArchive();
    views.addElementToView(landscape.value, archive.value, at(0, 0), { iri: `${landscape.value}#node-archive` });
    const found = statements();
    created.undo();
    created.redo();
    expect(statements()).toEqual(found);
  });

  it('takes the element away once the other diagram no longer shows it', () => {
    const before = statements();
    const created = createArchive();
    views.addElementToView(landscape.value, archive.value, at(0, 0), { iri: `${landscape.value}#node-archive` });
    created.undo();
    views.removeElementFromView(landscape.value, archive.value);
    created.redo();
    created.undo();
    expect(statements()).toEqual(before);
    expect(takeKept(store)).toEqual([archive.value]);
  });

  it('keeps a box at which a line of another tab ends, and leaves its element in the diagram', () => {
    views.removeElementFromView(overview.value, ledger.value);
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    relationships.createQualifiedRelationship({ iri: named('receipts').value, typeIri: `${LANGUAGE}Flow`, sourceIri: ledger.value, targetIri: portal.value, modelIri: model.value });
    views.addRelationshipToView(overview.value, named('receipts').value, undefined, {}, { iri: `${overview.value}#link-receipts` });
    const found = statements();
    placed.undo();
    expect(statements()).toEqual(found);
    expect(takeKept(store)).toEqual([ledger.value]);
  });

  it('keeps a box into which another tab has put a box since', () => {
    views.removeElementFromView(overview.value, ledger.value);
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    views.setNodeParent(overview.value, box.billing, box.ledger);
    placed.undo();
    expect(said(box.billing)).toContain('overview#node-billing vis:inNode overview#node-ledger');
    expect(said(box.ledger)).not.toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('keeps a relationship that another tab has drawn on another diagram since, and takes back its own line', () => {
    const receipts = named('receipts');
    const drawnHere = step(() => {
      relationships.createQualifiedRelationship({ iri: receipts.value, typeIri: `${LANGUAGE}Flow`, sourceIri: ledger.value, targetIri: portal.value, modelIri: model.value });
      views.addRelationshipToView(overview.value, receipts.value, undefined, {}, { iri: `${overview.value}#link-receipts` });
    });
    views.addElementToView(landscape.value, ledger.value, at(0, 0), { iri: `${landscape.value}#node-ledger` });
    views.addElementToView(landscape.value, portal.value, at(300, 0), { iri: `${landscape.value}#node-portal` });
    views.addRelationshipToView(landscape.value, receipts.value, undefined, {}, { iri: `${landscape.value}#link-receipts` });
    drawnHere.undo();
    expect(connects(receipts)).toBe('ledger lang:Flow portal');
    // The relationship keeps the statement that leads to it and its direct triple.
    expect(said(ledger).filter((statement) => statement.includes('lang:'))).toEqual([
      'ledger lang:flowsTo portal',
      'ledger lang:qualifiedFlow receipts',
      'ledger rdf:type lang:Component',
    ]);
    expect(drawn().map(({ of }) => of)).toEqual(['invoices']);
    expect(drawn(landscape.value).map(({ of }) => of)).toEqual(['receipts']);
    expect(said(receipts)).not.toContain('receipts arch:inView overview');
    expect(takeKept(store)).toEqual([receipts.value]);
    expect(missing()).toEqual([]);
  });

  it('takes a relationship away although another tab has moved its start since, because that is part of the relationship', () => {
    const before = statements();
    const receipts = named('receipts');
    const drawnHere = step(() => {
      relationships.createQualifiedRelationship({ iri: receipts.value, typeIri: `${LANGUAGE}Flow`, sourceIri: ledger.value, targetIri: portal.value, modelIri: model.value });
    });
    relationships.reconnectRelationship(receipts.value, billing.value, ledger.value);
    drawnHere.undo();
    expect(statements()).toEqual(before);
    expect(takeKept(store)).toEqual([]);
  });

  it('keeps a folder into which another tab has moved something since', () => {
    let folder = '';
    const made = step(() => {
      const created = newFolder(store, model.value, 'Finance');
      folder = created.iri;
      applyFolderChange(store, created.change);
    });
    applyFolderChange(store, moveToFolder(store, billing.value, folder, model.value));
    made.undo();
    expect(said(billing)).toContain(`billing dcterms:isPartOf ${shortIri(folder)}`);
    expect(store.getQuads(nn(folder), T.rdfType, T.Folder)).toHaveLength(1);
    expect(takeKept(store)).toEqual([folder]);
  });

  it('keeps a saved style on which another tab has based a look since', () => {
    const saved = named('style-warm');
    const made = step(() =>
      store.addQuads([
        triple(saved, T.rdfType, T.Style),
        triple(saved, T.inStyleSet, named('styles')),
        triple(saved, T.fillColor, DataFactory.literal('#ffcc00') as unknown as Quad['object']),
      ]),
    );
    views.setAppearance(overview.value, box.billing, { basedOn: saved.value });
    const found = statements();
    made.undo();
    expect(statements()).toEqual(found);
  });

  it('keeps the overlay of its annotation when another tab has made an annotation in it since, and takes back its own', () => {
    const [overlay, mine, theirs] = ['overlay-review', 'highlight-mine', 'highlight-theirs'].map(named) as [NamedNode, NamedNode, NamedNode];
    const highlight = (style: NamedNode, over: string) => [
      triple(style, T.rdfType, T.Style),
      triple(style, T.inOverlay, overlay),
      triple(style, T.styleFor, nn(over)),
      triple(style, T.fillColor, DataFactory.literal('#ffff00') as unknown as Quad['object']),
    ];
    const annotated = step(() => store.addQuads([triple(overlay, T.rdfType, T.Overlay), triple(overlay, T.inModel, model), ...highlight(mine, box.billing)]));
    store.addQuads(highlight(theirs, box.portal));
    annotated.undo();
    expect(said(overlay)).toEqual(['overlay-review arch:inModel model', 'overlay-review rdf:type vis:Overlay']);
    expect(said(mine)).toEqual([]);
    expect(said(theirs)).toHaveLength(4);
  });

  it('removes a box that it created with the look, the highlight and the box inside that are its own', () => {
    views.removeElementFromView(overview.value, ledger.value);
    const before = statements();
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    // Another tab gives the box a look and lays a highlight over it. Both belong to the box.
    views.setAppearance(overview.value, box.ledger, { fillColor: '#ff0000' });
    const highlight = named('highlight');
    store.addQuads([
      triple(highlight, T.rdfType, T.Style),
      triple(highlight, T.styleFor, nn(box.ledger)),
      triple(highlight, T.fillColor, DataFactory.literal('#ffff00') as unknown as Quad['object']),
    ]);
    placed.undo();
    // Without the kernel's answer, the style and the highlight would stay in the model with nothing leading to them.
    expect(statements()).toEqual(before);
    expect(takeKept(store)).toEqual([]);
  });

  it('removes a line that it created with the look and the place of its name that another tab has given it since', () => {
    const receipts = named('receipts');
    const receiptsLine = `${overview.value}#link-receipts`;
    const before = statements();
    const drawnHere = step(() => {
      relationships.createQualifiedRelationship({ iri: receipts.value, typeIri: `${LANGUAGE}Flow`, sourceIri: ledger.value, targetIri: portal.value, modelIri: model.value });
      views.addRelationshipToView(overview.value, receipts.value, undefined, {}, { iri: receiptsLine });
    });
    views.setAppearance(overview.value, receiptsLine, { lineColor: '#0000ff' });
    views.setLinkLabel(overview.value, receiptsLine, { x: 200, y: 200, width: 80, height: 20 });
    views.updateLinkWaypoints(overview.value, receiptsLine, [{ x: 200, y: 250 }]);
    store.addQuads([triple(receipts, T.prefLabel, langLiteral('Receipts', 'en'))]);
    drawnHere.undo();
    expect(statements()).toEqual(before);
  });

  it('adds no listener to the store when it asks the kernel what belongs to an element that goes', () => {
    const archive = named('archive');
    const created = step(() => elements.createElement(COMPONENT, model.value, { iri: archive.value, label: 'Archive' }));
    // Another tab gives Archive a second name, so the undo asks the kernel what belongs to Archive by now.
    store.addQuads([triple(archive, nn(IRI.altLabel), langLiteral('Records', 'en'))]);
    const listening = vi.spyOn(store, 'onEveryWrite');
    try {
      created.undo();
      expect(said(archive)).toEqual([]);
      // A manager of the kernel that is made over the store itself would listen to every later write.
      expect(listening).not.toHaveBeenCalled();
    } finally {
      listening.mockRestore();
    }
  });

  it('leaves an element in a diagram while a box that another tab has placed there still shows it', () => {
    views.removeElementFromView(overview.value, ledger.value);
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    views.addElementToView(overview.value, ledger.value, at(400, 300), { another: true, iri: `${overview.value}#node-ledger-2` });
    placed.undo();
    expect(said(box.ledger)).toEqual([]);
    expect(naming(ledger)).toEqual(['overview#node-ledger-2 vis:archElement ledger']);
    expect(said(ledger)).toContain('ledger arch:inView overview');
  });

  it('leaves the direct triple of a relationship that the step confirmed, when a relationship drawn since stands for it', () => {
    const proposed = named('proposed');
    const flowsTo = nn(`${LANGUAGE}flowsTo`);
    // A rule proposes a flow from Ledger to Portal. The model does not state the triple until someone confirms it.
    store.addQuads([
      triple(proposed, T.rdfType, nn(`${LANGUAGE}Flow`)),
      triple(proposed, nn(`${LANGUAGE}derivationCertainty`), nn(`${LANGUAGE}Potential`)),
      triple(proposed, T.source, ledger),
      triple(proposed, T.target, portal),
      triple(proposed, T.reifies, tripleTerm(ledger, flowsTo, portal)),
    ]);
    const confirmed = step(() => store.addQuads(confirmationQuads(store, proposed.value, model.value)));
    expect(store.getQuads(ledger, flowsTo, portal)).toHaveLength(1);
    relationships.createQualifiedRelationship({ iri: named('receipts').value, typeIri: `${LANGUAGE}Flow`, sourceIri: ledger.value, targetIri: portal.value, modelIri: model.value });
    confirmed.undo();
    expect(connects(named('receipts'))).toBe('ledger lang:Flow portal');
    expect(store.getQuads(ledger, flowsTo, portal)).toHaveLength(1);
    expect(naming(proposed)).toEqual([]);
  });
});

describe('nothing comes back that would name something that is gone', () => {
  it('leaves out a box whose element another tab has deleted since, with the line that ended at it', () => {
    const removal = step(() => views.removeElementFromView(overview.value, billing.value));
    elements.deleteElement(billing.value);
    const found = statements();
    removal.undo();
    // Otherwise the box would show an element that is gone, and `billing arch:inView overview` would be all that the
    // model says about Billing.
    expect(statements()).toEqual(found);
    expect(missing()).toEqual([]);
  });

  it('brings the box back, once the element is there again and the step is done and undone again', () => {
    const before = statements();
    const removal = step(() => views.removeElementFromView(overview.value, billing.value));
    const deletion = step(() => elements.deleteElement(billing.value));
    removal.undo();
    deletion.undo();
    removal.redo();
    removal.undo();
    expect(statements()).toEqual(before);
  });

  it('leaves out a line whose relationship another tab has deleted since', () => {
    const removal = step(() => views.removeRelationshipFromView(overview.value, invoices.value));
    relationships.deleteRelationship(invoices.value);
    const found = statements();
    removal.undo();
    expect(statements()).toEqual(found);
  });

  it('leaves out a line whose box another tab has taken off the diagram since', () => {
    const removal = step(() => views.removeRelationshipFromView(overview.value, invoices.value));
    views.removeElementFromView(overview.value, portal.value);
    const found = statements();
    removal.undo();
    expect(statements()).toEqual(found);
    expect(missing()).toEqual([]);
  });

  it('leaves out a line whose relationship connects other elements by now', () => {
    const removal = step(() => views.removeRelationshipFromView(overview.value, invoices.value));
    reconnect(invoices, ledger, portal)();
    const found = statements();
    removal.undo();
    // Otherwise the line would be drawn from the box of Billing, while Invoices goes from Ledger.
    expect(statements()).toEqual(found);
  });

  it('leaves out a relationship whose start another tab has deleted since, with its triple and its line', () => {
    const removal = step(() => relationships.deleteRelationship(invoices.value));
    elements.deleteElement(billing.value);
    const found = statements();
    removal.undo();
    expect(statements()).toEqual(found);
    expect(said(invoices)).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('brings a box back outside a box that another tab has taken off the diagram since', () => {
    views.setNodeParent(overview.value, box.billing, box.ledger);
    const removal = step(() => views.removeElementFromView(overview.value, billing.value));
    views.removeElementFromView(overview.value, ledger.value);
    removal.undo();
    expect(boundsOf(box.billing)).toEqual(at(40, 40));
    expect(said(box.billing).filter((statement) => statement.includes('vis:inNode'))).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('leaves out, when a step is done again, a box whose element has been deleted between the undo and the redo', () => {
    views.removeElementFromView(overview.value, ledger.value);
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    placed.undo();
    elements.deleteElement(ledger.value);
    const found = statements();
    placed.redo();
    expect(statements()).toEqual(found);
  });

  it('leaves out, when a step is done again, the look of a line that another tab has taken off the diagram since', () => {
    const painted = step(() => views.setAppearance(overview.value, line, { lineColor: '#ff0000' }));
    painted.undo();
    views.removeRelationshipFromView(overview.value, line);
    const found = statements();
    painted.redo();
    // The style would be in the model with nothing that leads to it.
    expect(statements()).toEqual(found);
  });

  it('leaves out the look of a box that another tab has taken off the diagram since the step reset the look', () => {
    views.setAppearance(overview.value, box.ledger, { fillColor: '#ff0000' });
    const reset = step(() => views.setAppearance(overview.value, box.ledger, { fillColor: null }));
    views.removeElementFromView(overview.value, box.ledger);
    const found = statements();
    reset.undo();
    expect(statements()).toEqual(found);
  });

  it('leaves out the direct triple of two relationships between the same elements when both stay away', () => {
    const second = named('invoices-again');
    relationships.createQualifiedRelationship({ iri: second.value, typeIri: `${LANGUAGE}Flow`, sourceIri: billing.value, targetIri: portal.value, modelIri: model.value });
    const deletion = step(() => elements.deleteElement(billing.value));
    elements.deleteElement(portal.value);
    deletion.undo();
    // Both relationships ended at Portal, which is gone. Each of them leaves `billing flowsTo portal` to the other.
    expect(said(billing).filter((statement) => statement.includes('portal'))).toEqual([]);
    expect(said(invoices, second)).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('leaves out that a relationship is in the diagram, when the relationship has been deleted between the undo and the redo', () => {
    views.removeRelationshipFromView(overview.value, invoices.value);
    // The canvas makes this step when a nesting shows the relationship.
    const nested = step(() => views.addMember(overview.value, invoices.value));
    nested.undo();
    relationships.deleteRelationship(invoices.value);
    nested.redo();
    expect(said(invoices)).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('leaves out that an element is in a catalog, when another tab has deleted the element since the step took it out', () => {
    const catalog = named('catalog');
    views.createView('Catalog', undefined, { label: 'Catalog', modelIri: model.value, iri: catalog.value });
    views.addMember(catalog.value, ledger.value);
    const takenOut = step(() => views.removeMember(catalog.value, ledger.value));
    elements.deleteElement(ledger.value);
    takenOut.undo();
    expect(said(ledger)).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('leaves a box outside a box that another tab has put inside it since', () => {
    const nested = step(() => views.setNodeParent(overview.value, box.billing, box.portal));
    nested.undo();
    views.setNodeParent(overview.value, box.portal, box.billing);
    nested.redo();
    // Billing inside Portal inside Billing is a drawing that nobody made.
    expect(said(box.billing, box.portal).filter((statement) => statement.includes('vis:inNode'))).toEqual(['overview#node-portal vis:inNode overview#node-billing']);
  });
});

describe('a concept that was in a diagram exactly while a box or a line showed it there is so again', () => {
  const inViews = (concept: NamedNode) => said(concept).filter((statement) => statement.includes('arch:inView'));
  /** Leaves a relationship in Overview without a line, as the canvas does for a relationship that a nesting shows. */
  const showByNesting = (relationship: NamedNode) => {
    views.removeRelationshipFromView(overview.value, relationship.value);
    views.addMember(overview.value, relationship.value);
  };
  const draw = (relationship: NamedNode, iri = line) => views.addRelationshipToView(overview.value, relationship.value, undefined, {}, { iri });

  it('takes an element out of the diagram when the undo removes its last box, although the step placed a second box', () => {
    const second = `${overview.value}#node-ledger-again`;
    // Overview shows Ledger already, so the step does not put Ledger into the diagram.
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(600, 300), { iri: second, another: true }));
    views.removeElementFromView(overview.value, box.ledger);
    expect(inViews(ledger)).toEqual(['ledger arch:inView overview']);
    placed.undo();
    expect(said(box.ledger, second)).toEqual([]);
    expect(inViews(ledger)).toEqual([]);
  });

  it('puts an element into the diagram again when the undo brings back its only box, although the step removed one of two', () => {
    const second = `${overview.value}#node-ledger-again`;
    views.addElementToView(overview.value, ledger.value, at(600, 300), { iri: second, another: true });
    // The first box still shows Ledger, so the step does not take Ledger out of the diagram.
    const removal = step(() => views.removeElementFromView(overview.value, second));
    views.removeElementFromView(overview.value, box.ledger);
    expect(inViews(ledger)).toEqual([]);
    removal.undo();
    expect(boundsOf(second)).toEqual(at(600, 300));
    expect(inViews(ledger)).toEqual(['ledger arch:inView overview']);
  });

  it('takes a relationship out of the diagram when a step that is done again removes its last line', () => {
    const removal = step(() => views.removeRelationshipFromView(overview.value, line));
    const drawnAgain = step(() => views.addRelationshipToView(overview.value, invoices.value, undefined, {}, { iri: `${line}-again` }));
    removal.undo();
    drawnAgain.undo();
    expect(inViews(invoices)).toEqual(['invoices arch:inView overview']);
    removal.redo();
    expect(drawn()).toEqual([]);
    expect(inViews(invoices)).toEqual([]);
  });

  it('leaves an element in a catalog, which shows it without a box, when the undo removes its last box in a diagram', () => {
    const catalog = named('catalog');
    views.createView('Catalog', undefined, { label: 'Catalog', modelIri: model.value, iri: catalog.value });
    views.addMember(catalog.value, ledger.value);
    views.removeElementFromView(overview.value, box.ledger);
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    expect(inViews(ledger)).toEqual(['ledger arch:inView catalog', 'ledger arch:inView overview']);
    placed.undo();
    expect(inViews(ledger)).toEqual(['ledger arch:inView catalog']);
  });

  it('leaves a relationship in the diagram that shows it by a nesting, when the undo removes the line that the step drew', () => {
    showByNesting(invoices);
    const nested = statements();
    const drawnAsLine = step(() => draw(invoices));
    const withLine = statements();
    drawnAsLine.undo();
    expect(drawn()).toEqual([]);
    expect(inViews(invoices)).toEqual(['invoices arch:inView overview']);
    expect(statements()).toEqual(nested);
    drawnAsLine.redo();
    expect(statements()).toEqual(withLine);
    drawnAsLine.undo();
    expect(statements()).toEqual(nested);
  });

  it('leaves an element in the diagram that held it without a box, when the undo removes the box that the step placed', () => {
    // A diagram from another program can hold an element for which it gives no position.
    views.removeElementFromView(overview.value, box.ledger);
    views.addMember(overview.value, ledger.value);
    const withoutBox = statements();
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(40, 300), { iri: box.ledger }));
    placed.undo();
    expect(inViews(ledger)).toEqual(['ledger arch:inView overview']);
    expect(statements()).toEqual(withoutBox);
  });

  it('takes a second box back exactly when the diagram showed the element without saying that the element is in it', () => {
    // Two people can leave a diagram like this: one removes the last box of an element while the other places a new one.
    store.removeQuads([triple(ledger, T.inView, overview)]);
    const before = statements();
    const placed = step(() => views.addElementToView(overview.value, ledger.value, at(600, 300), { iri: `${overview.value}#node-ledger-again`, another: true }));
    expect(inViews(ledger)).toEqual(['ledger arch:inView overview']);
    placed.undo();
    expect(statements()).toEqual(before);
  });

  it('leaves a relationship in the diagram when the undo takes back that a nesting shows it, but another tab has drawn its line since', () => {
    views.removeRelationshipFromView(overview.value, invoices.value);
    const nested = step(() => views.addMember(overview.value, invoices.value));
    // The other tab takes the box out of its container, so the relationship is drawn as a line again.
    draw(invoices);
    nested.undo();
    expect(drawn().map(({ of }) => of)).toEqual(['invoices']);
    expect(inViews(invoices)).toEqual(['invoices arch:inView overview']);
  });

  it('takes a relationship out of the diagram when the undo takes back that a nesting shows it, and nothing else shows it', () => {
    views.removeRelationshipFromView(overview.value, invoices.value);
    const before = statements();
    const nested = step(() => views.addMember(overview.value, invoices.value));
    nested.undo();
    expect(statements()).toEqual(before);
    nested.redo();
    expect(inViews(invoices)).toEqual(['invoices arch:inView overview']);
  });

  it('leaves an element in a catalog into which another tab has put it again, when the step that made it there is undone a second time', () => {
    const [catalog, archive] = [named('catalog'), named('archive')];
    views.createView('Catalog', undefined, { label: 'Catalog', modelIri: model.value, iri: catalog.value });
    const made = step(() => {
      elements.createElement(COMPONENT, model.value, { iri: archive.value, label: 'Archive' });
      views.addMember(catalog.value, archive.value);
    });
    // Another tab places Archive on Landscape, so the undo keeps the element and only takes it out of the catalog.
    views.addElementToView(landscape.value, archive.value, at(40, 40), { iri: `${landscape.value}#node-archive` });
    made.undo();
    expect(inViews(archive)).toEqual(['archive arch:inView landscape']);
    views.addMember(catalog.value, archive.value);
    made.redo();
    made.undo();
    expect(inViews(archive)).toEqual(['archive arch:inView catalog', 'archive arch:inView landscape']);
  });

  it('leaves a relationship in the diagram that a nesting has shown since the undo, when the step is done and undone again', () => {
    views.removeRelationshipFromView(overview.value, invoices.value);
    const drawnAsLine = step(() => draw(invoices));
    drawnAsLine.undo();
    expect(inViews(invoices)).toEqual([]);
    // Another tab puts the box of Billing inside the box of Portal, and the nesting shows the relationship.
    views.addMember(overview.value, invoices.value);
    const nested = statements();
    drawnAsLine.redo();
    expect(drawn().map(({ of }) => of)).toEqual(['invoices']);
    drawnAsLine.undo();
    expect(statements()).toEqual(nested);
  });
});

describe('a deletion that is done again takes along what has been made since', () => {
  it('takes along a relationship that another tab has drawn from the element between the undo and the redo', () => {
    const deletion = step(() => elements.deleteElement(billing.value));
    const without = statements();
    deletion.undo();
    relationships.createQualifiedRelationship({ iri: named('payments').value, typeIri: `${LANGUAGE}Flow`, sourceIri: billing.value, targetIri: ledger.value, modelIri: model.value });
    views.addRelationshipToView(overview.value, named('payments').value, undefined, {}, { iri: `${overview.value}#link-payments` });
    deletion.redo();
    // Otherwise the flow Payments would be left, from an element that is gone.
    expect(statements()).toEqual(without);
    expect(missing()).toEqual([]);
  });

  it('takes along a box that another tab has placed on another diagram between the undo and the redo', () => {
    const deletion = step(() => elements.deleteElement(billing.value));
    const without = statements();
    deletion.undo();
    views.addElementToView(landscape.value, billing.value, at(0, 0), { iri: `${landscape.value}#node-billing` });
    deletion.redo();
    expect(statements()).toEqual(without);
  });

  it('takes along the name and the look that another tab has given between the undo and the redo', () => {
    const deletion = step(() => elements.deleteElement(billing.value));
    const without = statements();
    deletion.undo();
    store.removeQuads(store.getQuads(billing, T.prefLabel));
    store.addQuads([triple(billing, T.prefLabel, langLiteral('Invoicing', 'en'))]);
    views.setAppearance(overview.value, box.billing, { fillColor: '#ff0000' });
    deletion.redo();
    // Otherwise the model would be left with `billing skos:prefLabel "Invoicing"@en`, a name of nothing.
    expect(statements()).toEqual(without);
  });

  it('leaves nothing inside a box of the element that another tab has placed and filled between the undo and the redo', () => {
    const deletion = step(() => elements.deleteElement(billing.value));
    deletion.undo();
    // Another tab places Billing on Landscape, and draws a box of Ledger inside that box.
    const [outer, inner] = [`${landscape.value}#node-billing`, `${landscape.value}#node-ledger`];
    views.addElementToView(landscape.value, billing.value, at(40, 40), { iri: outer });
    views.addElementToView(landscape.value, ledger.value, at(60, 60), { iri: inner });
    views.setNodeParent(landscape.value, inner, outer);
    deletion.redo();
    expect(said(outer)).toEqual([]);
    expect(said(inner).filter((statement) => statement.includes('vis:inNode'))).toEqual([]);
    expect(missing()).toEqual([]);
  });

  it('brings everything back as it was when the deletion is undone once more', () => {
    const before = statements();
    const deletion = step(() => elements.deleteElement(billing.value));
    deletion.undo();
    views.addElementToView(landscape.value, billing.value, at(0, 0), { iri: `${landscape.value}#node-billing` });
    const found = statements();
    deletion.redo();
    deletion.undo();
    expect(statements()).toEqual(found);
    expect(found).not.toEqual(before);
  });
});

describe('the sentence that says what an undo kept', () => {
  it.each<[(string | undefined)[], string]>([
    [['Archive'], '“Archive” was kept, because something else uses it by now.'],
    [['Archive', 'Ledger'], '“Archive” and “Ledger” were kept, because something else uses them by now.'],
    [['A', 'B', 'C', 'D', 'E'], '“A”, “B”, “C” and 2 more were kept, because something else uses them by now.'],
    [[undefined], 'What this step made was kept, because something else uses it by now.'],
    [[undefined, undefined], '2 things that this step made were kept, because something else uses them by now.'],
    [['Archive', undefined], '“Archive” and 1 more were kept, because something else uses them by now.'],
  ])('names %j', (names, sentence) => expect(keptNotice(names)).toBe(sentence));

  it('is asked for once for each undo', () => {
    const created = step(() => elements.createElement(COMPONENT, model.value, { iri: named('archive').value, label: 'Archive' }));
    views.addElementToView(landscape.value, named('archive').value, at(0, 0));
    created.undo();
    expect(takeKept(store)).toEqual([named('archive').value]);
    expect(takeKept(store)).toEqual([]);
  });
});
