/**
 * Test harness for histories of two tabs over one model (key design decisions 149 and 160).
 *
 * A history is a list of actions. In each action one of two tabs makes an edit, undoes its last step, or does again the
 * step that it undid last. The tabs act in any order, as two people in a room do. {@link HistoryRunner} runs a history
 * on a small model and says what went wrong in it.
 *
 * After every action the model has to be one that la-gram could have written. {@link faultsOf} checks that:
 *
 * - Every reference leads to something that the model describes.
 * - No property has more values than it can have, such as two positions of one box.
 * - Nothing is left of what is gone: no statement about something without a type, no point of a route that no line
 *   has, no look that nothing leads to.
 * - The type, the ends and the direct triple of every relationship fit each other, and every line is drawn between
 *   boxes that show the ends of its relationship.
 * - An element or a relationship is in a diagram exactly while a box or a line shows it there. A relationship that a
 *   nesting shows is the one exception: it is in its diagram without a line.
 *
 * The runner also checks that a redo gives back exactly what its undo took, when nothing else has changed in between,
 * and that no action leaves a new listener on the store.
 */
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { SingleValued, languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { encodeQuads } from '@linked.archi/kernel/rdf-engine/term-codec.js';
import { ValidationEngine } from '@linked.archi/kernel/rdf-engine/validation-engine.js';
import { isQualifiedPredicate, qualifiedFormOf, unqualifiedFormOf } from '@linked.archi/kernel/model-manager/cascade.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { applyFolderChange, moveToFolder } from '@linked.archi/kernel/model-manager/folders.js';
import { SCHEMA_NAME, modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { IRI, T, langLiteral, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { RdfChangeHandler, type RdfChangeContext } from '../rdf-modeling.js';

/** The namespace of the model that a history changes. */
export const MODEL = 'https://example.org/m/';
/** The namespace of the harness's modelling language. */
export const LANGUAGE = 'https://example.org/language#';
const COMPONENT = `${LANGUAGE}Component`;
/** The types of relationship of the harness's language, each with the property of its direct triple. */
const DIRECT: Record<string, string> = { Flow: 'flowsTo', Serving: 'serves' };
const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/** The statements that describe the harness's language to the kernel. They are in the graph of the language. */
const METAMODEL: Quad[] = Object.entries(DIRECT).flatMap(([type, direct]) =>
  (
    [
      [type, T.subClassOf, T.QualifiedRelationship],
      [type, T.unqualifiedForm, nn(LANGUAGE + direct)],
      [`qualified${type}`, nn(`${NAMESPACES.rdfs}range`), nn(LANGUAGE + type)],
      [`qualified${type}`, T.unqualifiedForm, nn(LANGUAGE + direct)],
    ] as [string, NamedNode, NamedNode][]
  ).map(([subject, property, value]) => DataFactory.quad(nn(LANGUAGE + subject) as never, property as never, value as never, DataFactory.namedNode(LANGUAGE)) as unknown as Quad),
);

/** One action of a history. */
export interface Action {
  /** The tab that acts: 0 or 1. */
  tab: number;
  /** The name of an edit, which is one of {@link EDITS}, or `undo`, or `redo`. */
  what: string;
  /** The numbers with which the action chooses what it changes, and to what. The same numbers give the same action. */
  choices: readonly number[];
  /**
   * Whether the runner checks how exact the action is. After an edit, the runner undoes the edit and makes it again.
   * After an undo, the runner does the step again and undoes it again.
   */
  probe: boolean;
}

/** A history of two tabs. */
export interface History {
  /** Whether both tabs show the same diagram. If not, each tab shows a diagram of its own. */
  sameDiagram: boolean;
  actions: readonly Action[];
}

/** Chooses with the numbers of an action, one number after the other. After the last number it starts again. */
interface Choices {
  /** Returns a whole number from 0 up to, but not including, `below`. */
  int(below: number): number;
  /** Returns one of the items, or `undefined` if there is none. */
  pick<V>(items: readonly V[]): V | undefined;
  /** Returns `true` for about this share of the numbers. The share is a number from 0 to 1. */
  chance(share: number): boolean;
}

function choosing(numbers: readonly number[]): Choices {
  let at = 0;
  const next = () => (numbers.length > 0 ? numbers[at++ % numbers.length]! : 0);
  return {
    int: (below) => next() % below,
    pick: (items) => (items.length > 0 ? items[next() % items.length] : undefined),
    chance: (share) => next() % 100 < share * 100,
  };
}

/** The model that a history changes, with the kernel's managers that change it. */
interface World {
  store: ObservableRdfStore;
  elements: OxigraphElementManager;
  relationships: OxigraphRelationshipManager;
  views: OxigraphViewManager;
  /**
   * The relationships that a nesting has shown at some time in the history, each with its diagram: the IRI of the
   * relationship, a space and the IRI of the diagram. Such a relationship can be in the diagram without a line.
   */
  shownByNesting: Set<string>;
}

/** A tab: the diagram that it shows, the steps that it can undo and the steps that it can do again. */
interface Tab {
  view: string;
  done: Step[];
  undone: Step[];
}
interface Step {
  undo(): void;
  redo(): void;
}

/** Makes a change as one undo step, as a gesture on the canvas does. */
function step(store: ObservableRdfStore, apply: () => void): Step {
  const handler = new RdfChangeHandler(store);
  const context: RdfChangeContext = { apply };
  handler.execute(context);
  return { undo: () => handler.revert(context), redo: () => handler.execute(context) };
}

const named = (name: string) => nn(MODEL + name);
const MODEL_RESOURCE = named('model');
const SIZE = { width: 120, height: 60 };
const COLOURS = ['#ff0000', '#00aa00', '#0000ff', '#ffcc00'];
const short = (iri: string) => iri.replace(MODEL, '').replace(LANGUAGE, '').replace(/^.*[#/]/, (start) => (start.startsWith('http') ? '' : start));
const statementsOf = (store: RdfStore) => modelQuads(store).map(quadKey).sort();
const allOfType = (store: RdfStore, type: string) => store.getQuads(null, T.rdfType, nn(type), MODEL_GRAPH).map(({ subject }) => subject.value).sort();
const elementsOf = (store: RdfStore) => allOfType(store, COMPONENT);
const relationshipsOf = (store: RdfStore) => [...new Set(store.getQuads(null, T.source, null, MODEL_GRAPH).map(({ subject }) => subject.value))].sort();

/** Returns the relationships between two elements, in either direction. */
const relationshipsBetween = ({ store, relationships }: World, one: string, other: string) =>
  relationshipsOf(store).filter((iri) => {
    const found = relationships.getRelationship(iri);
    return found && ((found.sourceIri === one && found.targetIri === other) || (found.sourceIri === other && found.targetIri === one));
  });

/** Returns the box that a box is drawn inside, the box that this one is drawn inside, and so on. */
function containersOf(store: RdfStore, nodeIri: string): string[] {
  const found: string[] = [];
  for (let at = store.getQuads(nn(nodeIri), T.inNode, null, MODEL_GRAPH)[0]?.object.value; at && !found.includes(at); ) {
    found.push(at);
    at = store.getQuads(nn(at), T.inNode, null, MODEL_GRAPH)[0]?.object.value;
  }
  return found;
}

/**
 * An edit that a tab can make. It returns the change, which the runner makes as one undo step. It returns `undefined`
 * if the tab's diagram has nothing to make the edit with. `fresh` gives a number that no name of the history has yet.
 */
type Edit = (world: World, tab: Tab, r: Choices, fresh: () => number) => (() => void) | undefined;

const edits: Record<string, Edit> = {
  move({ views }, tab, r) {
    const box = r.pick(views.getNodes(tab.view));
    if (!box) return undefined;
    const { x, y, width, height } = box.bounds;
    // A move straight to one side changes one of the two values of the position only.
    const to = r.chance(0.3) ? { x: x + 10 * (1 + r.int(20)), y } : { x: 10 * r.int(80), y: 10 * r.int(60) };
    return () => views.updateNodeBounds(tab.view, box.nodeIri, { ...to, width, height });
  },
  resize({ views }, tab, r) {
    const box = r.pick(views.getNodes(tab.view));
    if (!box) return undefined;
    const size = { width: 100 + 10 * r.int(10), height: 50 + 10 * r.int(6) };
    return () => views.updateNodeBounds(tab.view, box.nodeIri, { ...box.bounds, ...size });
  },
  bend({ views }, tab, r) {
    const line = r.pick(views.getLinks(tab.view));
    if (!line) return undefined;
    const points = Array.from({ length: r.int(4) }, () => ({ x: 10 * r.int(80), y: 10 * r.int(60) }));
    return () => views.updateLinkWaypoints(tab.view, line.linkIri, points);
  },
  look({ views }, tab, r) {
    const drawn = r.pick([...views.getNodes(tab.view).map(({ nodeIri }) => nodeIri), ...views.getLinks(tab.view).map(({ linkIri }) => linkIri)]);
    if (!drawn) return undefined;
    const key = r.pick(['fillColor', 'lineColor', 'fontColor'] as const)!;
    // No value takes the colour back to the default.
    const value = r.chance(0.2) ? null : r.pick(COLOURS)!;
    return () => views.setAppearance(tab.view, drawn, { [key]: value });
  },
  create({ elements, views }, tab, r, fresh) {
    const name = `e${fresh()}`;
    const at = { x: 10 * r.int(80), y: 10 * r.int(60), ...SIZE };
    return () => {
      elements.createElement(COMPONENT, MODEL_RESOURCE.value, { iri: named(name).value, label: name });
      views.addElementToView(tab.view, named(name).value, at, { iri: `${tab.view}#node-${name}` });
    };
  },
  place({ store, views }, tab, r, fresh) {
    const element = r.pick(elementsOf(store));
    if (!element) return undefined;
    const shown = views.getNodes(tab.view).some(({ elementIri }) => elementIri === element);
    const at = { x: 10 * r.int(80), y: 10 * r.int(60), ...SIZE };
    const iri = `${tab.view}#node-${short(element)}-${fresh()}`;
    return () => views.addElementToView(tab.view, element, at, { iri, ...(shown ? { another: true } : {}) });
  },
  connect({ relationships, views }, tab, r, fresh) {
    const source = r.pick(views.getNodes(tab.view));
    const target = r.pick(views.getNodes(tab.view).filter(({ elementIri }) => elementIri !== source?.elementIri));
    if (!source || !target) return undefined;
    const name = `r${fresh()}`;
    const type = r.pick(Object.keys(DIRECT))!;
    return () => {
      relationships.createQualifiedRelationship({ iri: named(name).value, typeIri: LANGUAGE + type, sourceIri: source.elementIri, targetIri: target.elementIri, modelIri: MODEL_RESOURCE.value });
      views.addRelationshipToView(tab.view, named(name).value, undefined, { sourceNodeIri: source.nodeIri, targetNodeIri: target.nodeIri }, { iri: `${tab.view}#link-${name}` });
    };
  },
  draw({ store, relationships, views }, tab, r, fresh) {
    const shown = new Set(views.getNodes(tab.view).map(({ elementIri }) => elementIri));
    const drawn = new Set(views.getLinks(tab.view).map(({ relationshipIri }) => relationshipIri));
    const relationship = r.pick(
      relationshipsOf(store).filter((iri) => {
        const found = relationships.getRelationship(iri);
        return found && !drawn.has(iri) && shown.has(found.sourceIri) && shown.has(found.targetIri);
      }),
    );
    if (!relationship) return undefined;
    const iri = `${tab.view}#link-${short(relationship)}-${fresh()}`;
    return () => views.addRelationshipToView(tab.view, relationship, undefined, {}, { iri });
  },
  reconnect({ relationships, views }, tab, r) {
    const line = r.pick(views.getLinks(tab.view));
    const found = line && relationships.getRelationship(line.relationshipIri);
    if (!line || !found) return undefined;
    const end = r.chance(0.5) ? 'sourceIri' : 'targetIri';
    const other = end === 'sourceIri' ? found.targetIri : found.sourceIri;
    const to = r.pick(views.getNodes(tab.view).filter(({ elementIri }) => elementIri !== other && elementIri !== found[end]));
    if (!to) return undefined;
    const ends = { ...found, [end]: to.elementIri };
    return () => {
      relationships.reconnectRelationship(line.relationshipIri, ends.sourceIri, ends.targetIri);
      views.refreshLinksOf(line.relationshipIri);
    };
  },
  retype({ relationships, views }, tab, r) {
    const line = r.pick(views.getLinks(tab.view));
    const found = line && relationships.getRelationship(line.relationshipIri);
    if (!line || !found) return undefined;
    const type = r.pick(Object.keys(DIRECT).filter((name) => LANGUAGE + name !== found.classIri))!;
    return () => relationships.retypeRelationship(line.relationshipIri, LANGUAGE + type);
  },
  takeOffBox({ views }, tab, r) {
    const box = r.pick(views.getNodes(tab.view));
    if (!box) return undefined;
    return () => {
      const ending = views.getLinks(tab.view).filter(({ sourceNodeIri, targetNodeIri }) => sourceNodeIri === box.nodeIri || targetNodeIri === box.nodeIri);
      views.removeElementFromView(tab.view, box.nodeIri);
      // TODO: remove the rest of this function once the kernel takes a relationship out of a diagram when its last
      // lines go with a box at which several of them end. Until then the kernel leaves the relationship in the diagram.
      const drawn = new Set(views.getLinks(tab.view).map(({ relationshipIri }) => relationshipIri));
      for (const { relationshipIri } of ending) if (!drawn.has(relationshipIri)) views.removeMember(tab.view, relationshipIri);
    };
  },
  takeOffLine({ views }, tab, r) {
    const line = r.pick(views.getLinks(tab.view));
    return line && (() => views.removeRelationshipFromView(tab.view, line.linkIri));
  },
  deleteElement({ store, elements, views }, tab, r) {
    const box = r.pick(views.getNodes(tab.view));
    if (!box) return undefined;
    return () => {
      // TODO: remove these two lines once the kernel's deletion of an element takes out what is drawn inside the
      // element's boxes. Until then the deletion leaves `arch-vis:inNode` statements that lead to no box.
      const itsBoxes = store.getQuads(null, T.archElement, nn(box.elementIri), MODEL_GRAPH).map(({ subject }) => subject as NamedNode);
      store.removeQuads(itsBoxes.flatMap((node) => store.getQuads(null, T.inNode, node, MODEL_GRAPH)));
      elements.deleteElement(box.elementIri);
    };
  },
  deleteRelationship({ relationships, views }, tab, r) {
    const line = r.pick(views.getLinks(tab.view));
    return line && (() => relationships.deleteRelationship(line.relationshipIri));
  },
  rename({ store, views }, tab, r, fresh) {
    const box = r.pick(views.getNodes(tab.view));
    if (!box) return undefined;
    const name = `Name ${fresh()}`;
    return () => {
      store.removeQuads(store.getQuads(nn(box.elementIri), T.prefLabel, null, MODEL_GRAPH).filter(({ object }) => languageOf(object) === 'en'));
      store.addQuads([triple(nn(box.elementIri), T.prefLabel, langLiteral(name, 'en'))]);
    };
  },
  nest({ store, views }, tab, r) {
    const inner = r.pick(views.getNodes(tab.view));
    if (!inner) return undefined;
    // A box cannot be drawn inside itself, nor inside a box that is drawn inside it.
    const outer = r.pick(views.getNodes(tab.view).filter(({ nodeIri }) => nodeIri !== inner.nodeIri && !containersOf(store, nodeIri).includes(inner.nodeIri)));
    const takeOut = !outer || r.chance(0.2);
    return () => views.setNodeParent(tab.view, inner.nodeIri, takeOut ? undefined : outer.nodeIri);
  },
  /**
   * Puts a box inside another box as a drop on the canvas does. The lines between the two boxes go, because the nesting
   * shows their relationships from then on, and each of those relationships stays in the diagram without a line. In
   * about half of the cases, a relationship between the two elements that the diagram does not draw becomes the
   * diagram's too. That stands for a relationship of a type that a nesting can show.
   */
  dropInto(world, tab, r) {
    const { store, views, shownByNesting } = world;
    const boxes = views.getNodes(tab.view);
    const inner = r.pick(boxes);
    const fits = ({ nodeIri, elementIri }: (typeof boxes)[number]) =>
      elementIri !== inner?.elementIri && nodeIri !== inner?.parentNodeIri && !containersOf(store, nodeIri).includes(inner?.nodeIri ?? '');
    const outer = inner && r.pick(boxes.filter(fits));
    if (!inner || !outer) return undefined;
    const showsTheRest = r.chance(0.5);
    return () => {
      views.setNodeParent(tab.view, inner.nodeIri, outer.nodeIri);
      for (const relationship of relationshipsBetween(world, inner.elementIri, outer.elementIri)) {
        const lines = views.getLinks(tab.view).filter(({ relationshipIri }) => relationshipIri === relationship);
        const here = lines.filter(({ sourceNodeIri, targetNodeIri }) => [sourceNodeIri, targetNodeIri].includes(inner.nodeIri) && [sourceNodeIri, targetNodeIri].includes(outer.nodeIri));
        // A relationship that the diagram draws between other boxes of the two elements keeps its lines.
        if (here.length === 0 && (lines.length > 0 || !showsTheRest)) continue;
        for (const { linkIri } of here) views.removeRelationshipFromView(tab.view, linkIri);
        views.addMember(tab.view, relationship);
        shownByNesting.add(`${relationship} ${tab.view}`);
      }
    };
  },
  /**
   * Takes a box out of the box that it is inside, as a drag on the canvas does. Each relationship between the two
   * elements that is in the diagram without a line is drawn as a line again.
   */
  dragOut(world, tab, r, fresh) {
    const { relationships, views } = world;
    const boxes = views.getNodes(tab.view);
    const inner = r.pick(boxes.filter(({ parentNodeIri }) => parentNodeIri));
    const outer = inner && boxes.find(({ nodeIri }) => nodeIri === inner.parentNodeIri);
    if (!inner || !outer) return undefined;
    const number = fresh();
    return () => {
      views.setNodeParent(tab.view, inner.nodeIri, undefined);
      for (const relationship of relationshipsBetween(world, inner.elementIri, outer.elementIri)) {
        const isDrawn = views.getLinks(tab.view).some(({ relationshipIri }) => relationshipIri === relationship);
        if (isDrawn || !views.getMembers(tab.view).includes(relationship)) continue;
        const startsInside = relationships.getRelationship(relationship)?.sourceIri === inner.elementIri;
        const [sourceNodeIri, targetNodeIri] = startsInside ? [inner.nodeIri, outer.nodeIri] : [outer.nodeIri, inner.nodeIri];
        views.addRelationshipToView(tab.view, relationship, undefined, { sourceNodeIri, targetNodeIri }, { iri: `${tab.view}#link-${short(relationship)}-${number}` });
      }
    };
  },
  newFolder({ store }, _tab, _r, fresh) {
    const folder = named(`folder-${fresh()}`);
    return () => store.addQuads([triple(folder, T.rdfType, T.Folder), triple(folder, SCHEMA_NAME[0]!, langLiteral('Folder', 'en')), triple(folder, T.dctermsIsPartOf, MODEL_RESOURCE)]);
  },
  moveToFolder({ store }, _tab, r) {
    const element = r.pick(elementsOf(store));
    const folder = r.pick(allOfType(store, IRI.Folder));
    if (!element || !folder) return undefined;
    return () => applyFolderChange(store, moveToFolder(store, element, folder, MODEL_RESOURCE.value));
  },
};

/** The names of the edits that a tab can make. */
export const EDITS: readonly string[] = Object.keys(edits);

/** The properties whose value has to be something that the model describes, as the kernel's check of a model lists them. */
const REFERENCES = new Set<string>([
  IRI.source,
  IRI.target,
  IRI.archElement,
  IRI.archRelationship,
  IRI.visSource,
  IRI.visTarget,
  IRI.visView,
  IRI.inNode,
  IRI.visLabel,
  IRI.points,
  IRI.rdfFirst,
  IRI.rdfRest,
  IRI.inView,
  IRI.inModel,
  IRI.dctermsIsPartOf,
]);
const LIMITS = SingleValued.builtIn();

/** The property of the direct triple and of the leading statement for a type of relationship. */
interface Forms {
  direct: string | undefined;
  leading: string;
}
/**
 * What the metamodels of each store say about the types of relationship and about properties. {@link faultsOf} asks
 * for the same few after every action of a history, and the metamodels do not change while histories run.
 */
const metamodelOf = new WeakMap<RdfStore, { forms: Map<string, Forms>; belongs: Map<string, boolean> }>();

/**
 * Returns what is wrong with a model, as the head of this file lists it. Each fault is one line of text. Returns an
 * empty list for a model that la-gram could have written. The metamodels in the store say which direct triple and
 * which leading statement a relationship of each type has. The model has to show its concepts in diagrams only: a
 * catalog or a matrix shows a concept without a box.
 *
 * @param shownByNesting The relationships that can be in a diagram without a line, because a nesting has shown them
 *   there. Each is given with its diagram: the IRI of the relationship, a space and the IRI of the diagram.
 */
export function faultsOf(store: RdfStore, shownByNesting: ReadonlySet<string> = new Set()): string[] {
  const found: string[] = [];
  const quads = modelQuads(store);
  const bySubject = new Map<string, Quad[]>();
  for (const quad of quads) bySubject.set(quad.subject.value, [...(bySubject.get(quad.subject.value) ?? []), quad]);
  const said = (subject: string, predicate: string) => (bySubject.get(subject) ?? []).filter((quad) => quad.predicate.value === predicate).map(({ object }) => object.value);
  const typesOf = (subject: string) => said(subject, IRI.rdfType);
  const say = ({ subject, predicate, object }: Quad) => `${short(subject.value)} ${short(predicate.value)} ${object.termType === 'Quad' ? 'a triple' : short(object.value)}`;

  // Every reference leads to something that the model describes.
  for (const quad of quads) {
    const { predicate, object } = quad;
    if (REFERENCES.has(predicate.value) && object.termType === 'NamedNode' && object.value !== IRI.rdfNil && !bySubject.has(object.value)) found.push(`leads to nothing: ${say(quad)}`);
  }

  // No property has more values than it can have.
  const values = new Map<string, Quad[]>();
  for (const quad of quads) {
    const limit = LIMITS.limitOf(quad.predicate.value, () => typesOf(quad.subject.value));
    if (!limit) continue;
    const key = `${quad.subject.value} ${quad.predicate.value} ${limit === 'one-per-language' ? languageOf(quad.object) : ''}`;
    values.set(key, [...(values.get(key) ?? []), quad]);
  }
  for (const [, same] of values) if (same.length > 1) found.push(`${same.length} values: ${same.map(say).join(' and ')}`);

  // Nothing is left of what is gone. A cell of a route has no type, and a route leads to it.
  const leading: string[] = [IRI.points, IRI.rdfRest, IRI.rdfFirst, IRI.visLabel, IRI.visStyle];
  const ledTo = new Set(quads.filter(({ predicate }) => leading.includes(predicate.value)).map(({ object }) => object.value));
  for (const [subject, statementsAbout] of bySubject) {
    const isCell = statementsAbout.some(({ predicate }) => predicate.value === IRI.rdfFirst || predicate.value === IRI.rdfRest);
    if (typesOf(subject).length === 0 && !isCell) found.push(`about something without a type: ${statementsAbout.map(say).join('; ')}`);
    const isPart = isCell || typesOf(subject).some((type) => type === IRI.Point || type === IRI.LabelNode || type === IRI.Style);
    if (isPart && !ledTo.has(subject)) found.push(`nothing leads to: ${statementsAbout.map(say).join('; ')}`);
    if (isCell && (said(subject, IRI.rdfFirst).length !== 1 || said(subject, IRI.rdfRest).length !== 1)) found.push(`a broken route at ${short(subject)}`);
  }

  // The type, the ends and the direct triple of every relationship fit each other, and so does the statement that leads
  // to the relationship from its source.
  const key = (subject: string, predicate: string, object: string) => `${subject} ${predicate} ${object}`;
  const keyOf = ({ subject, predicate, object }: Quad) => key(subject.value, predicate.value, object.value);
  const sayKey = (statement: string) => statement.split(' ').map(short).join(' ');
  const inModel = new Set(quads.map(keyOf));
  const known = metamodelOf.get(store) ?? { forms: new Map<string, Forms>(), belongs: new Map<string, boolean>() };
  metamodelOf.set(store, known);
  const formsOf = (type: string): Forms => {
    const forms = known.forms.get(type) ?? { direct: unqualifiedFormOf(store, type), leading: qualifiedFormOf(store, type) };
    known.forms.set(type, forms);
    return forms;
  };
  const ofRelationship = new Map<string, string>();
  for (const relationship of relationshipsOf(store)) {
    const [sources, targets, types] = [said(relationship, IRI.source), said(relationship, IRI.target), typesOf(relationship)];
    const reified = (bySubject.get(relationship) ?? []).filter(({ predicate }) => predicate.value === IRI.reifies).map(({ object }) => object as unknown as Quad);
    if (sources.length !== 1 || targets.length !== 1 || types.length !== 1 || reified.length > 1) {
      found.push(`a relationship that is not whole: ${(bySubject.get(relationship) ?? []).map(say).join('; ')}`);
      continue;
    }
    const [source, target, type] = [sources[0]!, targets[0]!, types[0]!];
    const { direct, leading } = formsOf(type);
    ofRelationship.set(key(source, leading, relationship), relationship);
    // A type without a direct property has no direct triple.
    const triple = direct ? key(source, direct, target) : undefined;
    if ((reified[0] && keyOf(reified[0])) !== triple) found.push(`${short(relationship)} does not stand for its triple`);
    if (triple) ofRelationship.set(triple, relationship);
  }
  for (const [statement, relationship] of ofRelationship) if (!inModel.has(statement)) found.push(`${short(relationship)} lacks ${sayKey(statement)}`);
  for (const quad of quads) {
    const predicate = quad.predicate.value;
    const belongs = known.belongs.get(predicate) ?? (isQualifiedPredicate(store, predicate) || store.getQuads(null, T.unqualifiedForm, quad.predicate as NamedNode).length > 0);
    known.belongs.set(predicate, belongs);
    if (belongs && !ofRelationship.has(keyOf(quad))) found.push(`a triple without its relationship: ${say(quad)}`);
  }

  // Every line is drawn between boxes of its own diagram that show the ends of its relationship.
  const shownAt = (box: string | undefined) => (box ? [...said(box, IRI.archElement), ...said(box, IRI.archRelationship)][0] : undefined);
  for (const line of allOfType(store, IRI.Link)) {
    const [relationship] = said(line, IRI.archRelationship);
    if (!relationship) continue;
    const [view] = said(line, IRI.visView);
    for (const [end, endOfLine] of [
      [IRI.source, IRI.visSource],
      [IRI.target, IRI.visTarget],
    ] as const) {
      const [box] = said(line, endOfLine);
      if (shownAt(box) !== said(relationship, end)[0]) found.push(`${short(line)} is not drawn at the ${short(end)} of ${short(relationship)}`);
      if (box && said(box, IRI.visView)[0] !== view) found.push(`${short(line)} ends in another diagram`);
    }
  }

  // An element or a relationship is in a diagram exactly while a box or a line shows it there.
  const shown = new Set<string>();
  for (const quad of quads) {
    if (quad.predicate.value !== IRI.archElement && quad.predicate.value !== IRI.archRelationship) continue;
    for (const view of said(quad.subject.value, IRI.visView)) shown.add(`${quad.object.value} ${view}`);
  }
  const inView = new Set(quads.filter(({ predicate }) => predicate.value === IRI.inView).map(({ subject, object }) => `${subject.value} ${object.value}`));
  for (const pair of inView) {
    if (!shown.has(pair) && !shownByNesting.has(pair)) found.push(`in a diagram that does not show it: ${pair.split(' ').map(short).join(' in ')}`);
  }
  for (const pair of shown) if (!inView.has(pair)) found.push(`shown in a diagram that it is not in: ${pair.split(' ').map(short).join(' in ')}`);

  // A box is drawn inside a box of its own diagram, and never inside itself.
  for (const quad of quads) {
    if (quad.predicate.value !== IRI.inNode) continue;
    const [inner, outer] = [quad.subject.value, quad.object.value];
    if (said(inner, IRI.visView)[0] !== said(outer, IRI.visView)[0]) found.push(`${short(inner)} is inside a box of another diagram`);
    if (containersOf(store, inner).includes(inner)) found.push(`${short(inner)} is inside itself`);
  }
  return found.sort();
}

/** Returns the references to something that the model does not describe, as the kernel's check of a model finds them. */
export function missingIn(store: RdfStore): string[] {
  const engine = new ValidationEngine({ sparql: false });
  try {
    engine.setup({ shapes: [], hierarchy: [], outsideTypes: [], unqualifiedForms: [], tables: null });
    engine.load(encodeQuads(modelQuads(store)));
    return engine
      .validate()
      .results.filter((result) => result.sourceShape === '')
      .map((result) => `${short(String(result.focusNode))} ${short(String(result.resultPath))}`);
  } finally {
    engine.dispose();
  }
}

/** Runs histories, one after the other, on a model of its own. */
export class HistoryRunner {
  private readonly inner = new OxigraphRdfStore();
  private readonly world: World;
  /** The number of listeners that the store has got since the runner made its managers. */
  private listenersAdded = 0;

  constructor() {
    const store = new ObservableRdfStore(this.inner);
    store.addQuads(METAMODEL);
    this.world = {
      store,
      elements: new OxigraphElementManager(store),
      relationships: new OxigraphRelationshipManager(store),
      views: new OxigraphViewManager(store),
      shownByNesting: new Set(),
    };
    // The three managers are all that listens to the store. Nothing takes a listener away again, so a step that adds
    // one leaves it behind, and every write after it is told to one listener more.
    const [subscribe, onEveryWrite] = [store.subscribe.bind(store), store.onEveryWrite.bind(store)];
    store.subscribe = (listener) => {
      this.listenersAdded += 1;
      return subscribe(listener);
    };
    store.onEveryWrite = (listener) => {
      this.listenersAdded += 1;
      return onEveryWrite(listener);
    };
  }

  /** Frees the store. The runner cannot be used afterwards. */
  dispose(): void {
    this.inner.dispose();
  }

  /**
   * Runs a history on a new model.
   *
   * @returns What went wrong, with the actions up to that point, each as the number of its tab and what the tab did.
   *   Returns `undefined` for a history in which nothing went wrong.
   */
  run(history: History): string | undefined {
    const { store, shownByNesting } = this.world;
    const [first, second] = this.scene();
    const tabs: Tab[] = [first, history.sameDiagram ? first : second].map((view) => ({ view, done: [], undone: [] }));
    // The names of the scene end in a number below 100.
    let names = 100;
    const fresh = () => ++names;
    const log: string[] = [];
    const wrong = (what: string) => `Two tabs on ${history.sameDiagram ? 'one diagram' : 'two diagrams'}, after [${log.join(', ')}]: ${what}`;
    const before = faultsOf(store);
    if (before.length > 0) return wrong(`the model starts with ${before.join(' | ')}`);
    this.listenersAdded = 0;

    for (const action of history.actions) {
      const tab = tabs[action.tab % tabs.length]!;
      const note = () => log.push(`${(action.tab % tabs.length) + 1}:${action.what}`);
      if (action.what === 'undo') {
        const last = tab.done.pop();
        if (!last) continue;
        const was = statementsOf(store);
        last.undo();
        note();
        tab.undone.push(last);
        if (action.probe) {
          // Nothing else has changed since the undo, so its redo gives back exactly what it took.
          const now = statementsOf(store);
          last.redo();
          if (statementsOf(store).join('\n') !== was.join('\n')) return wrong('a redo right after its undo does not give back what the undo took');
          last.undo();
          if (statementsOf(store).join('\n') !== now.join('\n')) return wrong('the same undo, made again, does something else');
        }
      } else if (action.what === 'redo') {
        const last = tab.undone.pop();
        if (!last) continue;
        last.redo();
        note();
        tab.done.push(last);
      } else {
        const change = edits[action.what]?.(this.world, tab, choosing(action.choices), fresh);
        if (!change) continue;
        const was = statementsOf(store);
        const made = step(store, change);
        note();
        tab.done.push(made);
        tab.undone = [];
        if (action.probe) {
          // Nothing else has changed since the step, so its undo and its redo are exact.
          const now = statementsOf(store);
          made.undo();
          if (statementsOf(store).join('\n') !== was.join('\n')) return wrong('an undo right after its step does not give the model from before the step');
          made.redo();
          if (statementsOf(store).join('\n') !== now.join('\n')) return wrong('a redo right after its undo does not give the model from after the step');
        }
      }
      const found = faultsOf(store, shownByNesting);
      if (found.length > 0) return wrong(found.join(' | '));
      if (this.listenersAdded > 0) return wrong('the action left a new listener on the store');
    }
    const dangling = missingIn(store);
    return dangling.length > 0 ? wrong(`the kernel's check finds ${dangling.join(' | ')}`) : undefined;
  }

  /**
   * Starts a new model: four elements, two relationships and two diagrams. The first diagram shows more than the
   * second.
   *
   * @returns The two diagrams.
   */
  private scene(): [string, string] {
    const { store, elements, relationships, views, shownByNesting } = this.world;
    store.removeQuads(modelQuads(store));
    shownByNesting.clear();
    store.addQuads([triple(MODEL_RESOURCE, T.rdfType, T.Model)]);
    for (const name of ['e1', 'e2', 'e3', 'e4']) elements.createElement(COMPONENT, MODEL_RESOURCE.value, { iri: named(name).value, label: name });
    const relate = (name: string, type: string, source: string, target: string) =>
      relationships.createQualifiedRelationship({ iri: named(name).value, typeIri: LANGUAGE + type, sourceIri: named(source).value, targetIri: named(target).value, modelIri: MODEL_RESOURCE.value });
    relate('r1', 'Flow', 'e1', 'e2');
    relate('r2', 'Serving', 'e2', 'e3');
    const diagrams = ['v1', 'v2'].map((name) => named(name).value) as [string, string];
    for (const [index, view] of diagrams.entries()) {
      views.createView('Diagram', undefined, { label: `Diagram ${index + 1}`, modelIri: MODEL_RESOURCE.value, iri: view });
      for (const [at, name] of ['e1', 'e2', 'e3'].entries()) {
        views.addElementToView(view, named(name).value, { x: 200 * at, y: 100 * index, ...SIZE }, { iri: `${view}#node-${name}` });
      }
      views.addRelationshipToView(view, named('r1').value, undefined, {}, { iri: `${view}#link-r1` });
      if (index === 0) views.addRelationshipToView(view, named('r2').value, [{ x: 300, y: 200 }], {}, { iri: `${view}#link-r2` });
    }
    return diagrams;
  }
}
