/**
 * What an undo or a redo takes back together, and what it leaves alone (key design decision 160).
 *
 * Every open diagram has undo steps of its own. So a step can be undone after something else has changed the same
 * things: an edit in another tab, or another person in a room. `recorded-change.ts` takes a step back statement by
 * statement. This module decides which statements that may touch, so that the model never gets a state that nobody
 * made:
 *
 * - **A unit is taken back whole or not at all.** The units are the position and size of a box, the ends of a line
 *   together with its route, the connection of a relationship, and a look. If something else has changed any part of
 *   a unit since the step, all of the unit stays as it is. A relationship whose ends the step moved stays as it is,
 *   with its lines, if one of those lines has changed since or has been drawn since.
 * - **What a step created stays while something else refers to it.** An element that is on another diagram by now, or
 *   a box at which a line of another tab ends, stays with everything that belongs to it. Anything else that the step
 *   created goes, with everything that the kernel's deletion says belongs to it by now.
 * - **Nothing comes back that would name something that is gone.** A box whose element has been deleted since is left
 *   out, and so is a line whose box or relationship is gone, or whose relationship connects other elements by now.
 * - **A concept is in a view while a box or a line shows it there.** Where the model said so before the step, it says
 *   so again afterwards, whichever tab drew the last box or removed it. A relationship that a nesting shows is in its
 *   diagram without a line, and stays there.
 *
 * The kernel says which statements form a unit (`model-units.ts`) and what belongs to a thing (the `collect…Quads`
 * twin of each deletion). The kernel has no unit for a look, so this module reads a look itself.
 */

import { DataFactory, Parser as N3Parser, Store as N3Store } from 'n3';
import type { NamedNode, Quad, Term } from '@rdfjs/types';
import { collectElementQuads, collectRelationshipQuads, isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';
import { SCHEMA_ITEM, SCHEMA_ITEM_LIST_ELEMENT } from '@linked.archi/kernel/model-manager/model-queries.js';
import { provenanceSubjects } from '@linked.archi/kernel/model-manager/provenance.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { IRI, T, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { ModelUnits, POINTING_PREDICATES, type ModelLines } from '@linked.archi/kernel/rdf-engine/model-units.js';
import { quadKey, type ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';

/** A unit that a change wrote. */
export interface UnitWritten {
  /** The lines of the unit right after the change, as N-Triples, sorted. */
  after: readonly string[];
  /** The keys of the statements of the unit that the change added or removed. */
  own: ReadonlySet<string>;
}

/** The units that a change wrote, by the key of each unit: its kind and its subject, such as `bounds <https://example.org/m/node-billing>`. */
export type UnitsWritten = ReadonlyMap<string, UnitWritten>;

/**
 * Whether `arch:inView` followed the boxes and lines before a change, for each concept and view that the change wrote
 * about. A key is the IRI of the concept, a space and the IRI of the view. The value is true if the model said before
 * the change that the concept is in the view exactly if a box or a line showed it there.
 */
export type InViewAsShown = ReadonlyMap<string, boolean>;

/** A change of the model, as far as this module reads one. `recorded-change.ts` records it. */
export interface ChangeRead {
  added: readonly Quad[];
  removed: readonly Quad[];
  /** The subjects that the change created. */
  created: ReadonlySet<string>;
  /** The subjects that the change removed altogether. */
  deleted: ReadonlySet<string>;
  units?: UnitsWritten;
  inViewAsShown?: InViewAsShown;
}

/** What an undo or a redo of a change leaves as it is, and what it takes along. */
export interface TakeBackPlan {
  /** The keys of the statements of the change that stay as they are. None of them is removed or brought back. */
  stays: ReadonlySet<string>;
  /** The subjects that the change created and that go. */
  going: ReadonlySet<string>;
  /** What the model says by now about the things that go, as the kernel's deletion of each of them gives it. */
  belonging: readonly Quad[];
  /**
   * What stays although the change created it, because something else refers to it by now. A box is given by the
   * element that it shows and a line by its relationship, because those are the names that a person knows. Empty for
   * a redo.
   */
  kept: readonly string[];
}

/** The kinds of unit that undo takes back whole. A `line` is a diagram line's ends and its route. */
type UnitKind = 'bounds' | 'line' | 'connection' | 'look';

interface Unit {
  kind: UnitKind;
  /** The subject as an N-Triples term: the box, the diagram line, the relationship or the style. */
  subject: string;
}

/** The graph that holds the model. The metamodels are in named graphs. */
const MODEL = DataFactory.defaultGraph() as unknown as NamedNode;
const NO_KEYS: ReadonlySet<string> = new Set();
const NO_UNITS: UnitsWritten = new Map();
/** The properties of the lines that the kernel reads by their object, to find routes and reified triples. */
const POINTING = POINTING_PREDICATES.map(nn);
/** The properties that lead from a thing to a look of its own: its style in a diagram, and a concept's saved look. */
const LEADS_TO_LOOK = [T.visStyle, T.conceptStyle];
const LEADS_TO_LOOK_IRIS: ReadonlySet<string> = new Set([IRI.visStyle, IRI.conceptStyle]);
/** The properties that say what a box or a line shows: an element, a relationship, or the view that a reference opens. */
const SHOWS = [T.archElement, T.archRelationship, T.referencesView];
const SHOWS_IRIS: ReadonlySet<string> = new Set([IRI.archElement, IRI.archRelationship, IRI.referencesView]);
/** The properties that say what an entry of a folder's list holds. Models from a converter list the members of a folder. */
const HOLDS: ReadonlySet<string> = new Set(SCHEMA_ITEM.map(({ value }) => value));
/**
 * The references without which a thing cannot be in the model at all: the ends of a relationship, what a box or a line
 * shows, the shapes at the ends of a line, the view of a box or a line, and what an entry of a folder's list holds. If
 * one of them would name something that is gone, the whole thing is left out.
 */
const NEEDED: ReadonlySet<string> = new Set([
  IRI.source,
  IRI.target,
  IRI.legacyRelSource,
  IRI.legacyRelTarget,
  IRI.archElement,
  IRI.archRelationship,
  IRI.visSource,
  IRI.visTarget,
  IRI.visView,
  ...HOLDS,
]);
/**
 * The properties whose value has to be something that the model describes. Besides {@link NEEDED}, these are the
 * container of a box, the view that a concept is in, the folder of a concept or a view, and an entry of a folder's
 * list. Such a reference is left out alone if it would name something that is gone. A box whose container is gone
 * comes back outside it, for example.
 *
 * The kernel's check of a model reports these references (`model-manager/missing-references.ts`). It also reports
 * the parts of a line, which come back only together with their line (`recorded-change.ts`).
 * TODO: build this list from the kernel's `REFERENCE_PREDICATES`, once the kernel exports that module.
 */
const MUST_NAME: ReadonlySet<string> = new Set([
  ...NEEDED,
  IRI.inNode,
  IRI.inView,
  IRI.dctermsIsPartOf,
  ...SCHEMA_ITEM_LIST_ELEMENT.map(({ value }) => value),
]);

const unitKeyOf = (unit: Unit): string => `${unit.kind} ${unit.subject}`;

/** Returns the key of a concept and a view in {@link InViewAsShown}. An IRI has no space in it, so the key has one. */
const inViewKey = (concept: Term, view: Term): string => `${concept.value} ${view.value}`;

function unitOfKey(key: string): Unit {
  const space = key.indexOf(' ');
  return { kind: key.slice(0, space) as UnitKind, subject: key.slice(space + 1) };
}

/** Returns a statement as a line of N-Triples, which is how the kernel reads a model to find its units. */
const lineOf = (quad: Quad): string => `${quadKey(quad)} .`;

/** Where the object starts in the key of a statement whose subject and predicate are both `rdf:type`. */
const OBJECT_AT = 2 * `<${IRI.rdfType}> `.length;

/** Returns a term as the kernel names the subject of a unit: `<iri>`, `_:label`, or `<<( s p o )>>` for a triple term. */
function termText(term: Term): string {
  if (term.termType === 'NamedNode') return `<${term.value}>`;
  if (term.termType === 'BlankNode') return `_:${term.value}`;
  // The key of a statement ends with its object, written as the kernel writes a term.
  return quadKey(DataFactory.quad(T.rdfType, T.rdfType, term as never) as unknown as Quad).slice(OBJECT_AT);
}

/** Returns the IRI that an N-Triples term names, or `undefined` for a blank node or a triple term. */
const iriOf = (text: string): string | undefined => (text.startsWith('<') && !text.startsWith('<<') ? text.slice(1, -1) : undefined);

/** Reads N-Triples lines. Blank nodes keep their labels, so that a label names the same node as in the store. */
function parse(lines: string): Quad[] {
  try {
    return new N3Parser({ format: 'N-Triples', blankNodePrefix: '' }).parse(lines) as unknown as Quad[];
  } catch {
    return [];
  }
}

/** Returns the term that an N-Triples term stands for. Returns `undefined` for text that is no term. */
function termOf(text: string): Term | undefined {
  if (text.startsWith('<<')) return parse(`<urn:x> <urn:x> ${text} .`)[0]?.object;
  if (text.startsWith('_:')) return DataFactory.blankNode(text.slice(2)) as unknown as Term;
  return text.startsWith('<') ? (DataFactory.namedNode(text.slice(1, -1)) as unknown as Term) : undefined;
}

function push<V>(map: Map<string, V[]>, key: string, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * A version of the model: the model in the store as it is, without the statements whose keys are in `out`, and with
 * the statements in `put`. The kernel reads a version through {@link ModelLines} to find its units.
 */
class Version implements ModelLines {
  private readonly putKeys = new Set<string>();
  private readonly putBySubject = new Map<string, Quad[]>();
  private readonly putByObject = new Map<string, Quad[]>();

  constructor(
    private readonly store: RdfStore,
    put: readonly Quad[] = [],
    private readonly out: ReadonlySet<string> = NO_KEYS,
  ) {
    for (const quad of put) {
      const key = quadKey(quad);
      if (this.putKeys.has(key)) continue;
      this.putKeys.add(key);
      push(this.putBySubject, termText(quad.subject), quad);
      push(this.putByObject, termText(quad.object), quad);
    }
  }

  /** Returns the store's statements of an answer that this version has too, without those that `put` gives as well. */
  private held(quads: Quad[]): Quad[] {
    if (this.out.size === 0 && this.putKeys.size === 0) return quads;
    return quads.filter((quad) => {
      const key = quadKey(quad);
      return !this.out.has(key) && !this.putKeys.has(key);
    });
  }

  /** Returns what this version says about a subject. */
  quadsAbout(subject: Term): Quad[] {
    const held = this.held(this.store.getQuads(subject as NamedNode, null, null, MODEL));
    const put = this.putBySubject.get(termText(subject));
    return put ? [...held, ...put] : held;
  }

  /** Returns the statements of this version that give `object` as the value of `predicate`. */
  quadsNaming(object: Term, predicate: NamedNode): Quad[] {
    const held = this.held(this.store.getQuads(null, predicate, object as NamedNode, MODEL));
    const put = this.putByObject.get(termText(object))?.filter((quad) => quad.predicate.value === predicate.value);
    return put?.length ? [...held, ...put] : held;
  }

  about(subject: string): string[] {
    const term = termOf(subject);
    return term ? this.quadsAbout(term).map(lineOf) : [];
  }

  pointingAt(object: string): string[] {
    const term = termOf(object);
    return term ? POINTING.flatMap((predicate) => this.quadsNaming(term, predicate)).map(lineOf) : [];
  }

  has(line: string): boolean {
    const key = line.slice(0, -2);
    if (this.putKeys.has(key)) return true;
    if (this.out.has(key)) return false;
    const [quad] = parse(line);
    return quad !== undefined && this.store.getQuads(quad.subject as NamedNode, quad.predicate as NamedNode, quad.object as NamedNode, MODEL).length > 0;
  }
}

/** Checks whether a version says that something is a style, which holds a look. */
const isStyle = (version: Version, term: Term): boolean =>
  term.termType !== 'Literal' &&
  version.quadsAbout(term).some(({ predicate, object }) => predicate.value === IRI.rdfType && object.value === IRI.Style);

/**
 * Returns the units that a statement belongs to. The kernel finds the bounds of a box, the ends and the route of a
 * line and the connection of a relationship. The ends and the route of a line are one unit here, because a line with
 * the bends of one edit and the ends of another is a line that nobody drew.
 */
function unitsOf(units: ModelUnits, model: Version, quad: Quad): Unit[] {
  const found: Unit[] = [];
  for (const { kind, subject } of units.unitsOf(lineOf(quad))) {
    if (kind === 'bounds' || kind === 'connection') found.push({ kind, subject });
    else if (kind === 'ends' || kind === 'route') found.push({ kind: 'line', subject });
  }
  if (found.length > 0) return found;
  if (isStyle(model, quad.subject)) return [{ kind: 'look', subject: termText(quad.subject) }];
  if (LEADS_TO_LOOK_IRIS.has(quad.predicate.value) && isStyle(model, quad.object)) return [{ kind: 'look', subject: termText(quad.object) }];
  return [];
}

/**
 * Returns the lines of a unit in a version, sorted. `model` holds every version together, because it decides what a
 * relationship is and which style is a thing's own.
 */
function linesIn(units: ModelUnits, model: Version, unit: Unit, version: Version): string[] {
  const { kind, subject } = unit;
  if (kind === 'bounds' || kind === 'connection') return units.linesOf({ kind, subject }, version);
  if (kind === 'line') return [...units.linesOf({ kind: 'ends', subject }, version), ...units.linesOf({ kind: 'route', subject }, version)].sort();
  const style = termOf(subject);
  if (!style) return [];
  const lines = version.quadsAbout(style).map(lineOf);
  // A style that one thing alone uses is the look of that thing, so the statement that leads to the style is part of
  // the look. A style that several things share, such as one that another tool wrote, is used by each on its own.
  const users = LEADS_TO_LOOK.flatMap((predicate) => model.quadsNaming(style, predicate));
  if (users.length <= 1) lines.push(...LEADS_TO_LOOK.flatMap((predicate) => version.quadsNaming(style, predicate)).map(lineOf));
  return [...new Set(lines)].sort();
}

const sameLines = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((line, i) => line === b[i]);

/**
 * Returns the units that a change wrote, each as it is right after the change. Call it before anything else changes
 * the store.
 *
 * Only a statement about something that the change neither created nor removed altogether can start a unit. What a
 * change created goes or stays as a whole thing, and what it removed comes back whole or not at all. That also keeps
 * a paste or a deletion of thousands of things from asking the store about each of their statements.
 */
export function unitsWritten(store: ObservableRdfStore, change: ChangeRead): UnitsWritten {
  const lasting = [...change.added, ...change.removed].filter(
    ({ subject }) => !change.created.has(subject.value) && !change.deleted.has(subject.value),
  );
  if (lasting.length === 0) return NO_UNITS;
  // The model with what the change removed decides what is a relationship and what is a route.
  const model = new Version(store, change.removed);
  const before = new Version(store, change.removed, new Set(change.added.map(quadKey)));
  const after = new Version(store);
  const units = new ModelUnits(model);
  const found = new Map<string, Unit>();
  for (const quad of lasting) for (const unit of unitsOf(units, model, quad)) found.set(unitKeyOf(unit), unit);
  if (found.size === 0) return NO_UNITS;

  const linesAfter = new Map<string, string[]>();
  const unitsByLineAfter = new Map<string, string[]>();
  const unitsByLineBefore = new Map<string, string[]>();
  for (const [key, unit] of found) {
    const lines = linesIn(units, model, unit, after);
    linesAfter.set(key, lines);
    for (const line of lines) push(unitsByLineAfter, line, key);
    for (const line of linesIn(units, model, unit, before)) push(unitsByLineBefore, line, key);
  }
  const own = new Map<string, Set<string>>();
  const note = (quads: readonly Quad[], unitsByLine: Map<string, string[]>) => {
    for (const quad of quads) {
      const key = quadKey(quad);
      for (const unit of unitsByLine.get(`${key} .`) ?? []) {
        const keys = own.get(unit);
        if (keys) keys.add(key);
        else own.set(unit, new Set([key]));
      }
    }
  };
  note(change.added, unitsByLineAfter);
  note(change.removed, unitsByLineBefore);
  return new Map([...own].map(([key, keys]) => [key, { after: linesAfter.get(key) ?? [], own: keys }]));
}

/** What a thing is. Anything else, such as a style or a point of a route, only belongs to a thing. */
type ThingKind = 'view' | 'concept' | 'relationship' | 'box' | 'line';
/** The kinds in the order in which the kernel is asked about them: a thing comes before what can belong to it. */
const KINDS: readonly ThingKind[] = ['view', 'concept', 'relationship', 'box', 'line'];

/** Returns what a thing is, from what the model says about it. Returns `undefined` for something that only belongs to a thing. */
function kindOf(said: readonly Quad[]): ThingKind | undefined {
  const says = (predicate: string) => said.some((quad) => quad.predicate.value === predicate);
  const isA = (type: string) => said.some((quad) => quad.predicate.value === IRI.rdfType && quad.object.value === type);
  if (says(IRI.visView)) return isA(IRI.Link) ? 'line' : 'box';
  if (isA(IRI.View)) return 'view';
  if (says(IRI.source) || says(IRI.target) || says(IRI.reifies)) return 'relationship';
  if (says(IRI.inModel)) return 'concept';
  return undefined;
}

/** Returns the IRIs that a term names: the term itself, or the subject and the object of a triple term. */
function namedBy(term: Term): string[] {
  if (term.termType === 'NamedNode') return [term.value];
  if (term.termType !== 'Quad') return [];
  const triple = term as unknown as Quad;
  return [triple.subject.value, ...namedBy(triple.object)];
}

function refuse(): never {
  throw new Error('This view of the model is read only.');
}

/** Returns a read view of a store. `getQuads` answers for the view. */
const readView = (getQuads: RdfStore['getQuads']): RdfStore => ({ getQuads, addQuads: refuse, removeQuads: refuse, query: refuse, update: refuse });

/**
 * Returns a read view of `store` in which the model does not have the statements with the keys in `hidden`. The answer
 * is a view even when nothing is hidden, and never the store itself. A manager of the kernel that is made over the
 * store listens to every write for as long as the store lives, and each undo makes a manager of its own.
 */
function without(store: RdfStore, hidden: ReadonlySet<string>): RdfStore {
  if (hidden.size === 0) return readView((subject, predicate, object, graph) => store.getQuads(subject, predicate, object, graph));
  return readView((subject, predicate, object, graph) =>
    store.getQuads(subject, predicate, object, graph).filter((quad) => quad.graph.termType !== 'DefaultGraph' || !hidden.has(quadKey(quad))),
  );
}

/**
 * Returns a read view of `store` in which the statements of `back` are in the model again. The store's own statements
 * come first in each answer, so a reader that takes the first value of a property takes the value that the model has.
 */
function withBack(store: RdfStore, back: readonly Quad[]): RdfStore {
  const again = new N3Store();
  again.addQuads(back as never);
  return readView((subject, predicate, object, graph) => {
    const held = store.getQuads(subject, predicate, object, graph);
    if (graph && (graph as { termType: string }).termType !== 'DefaultGraph') return held;
    const put = again.getQuads(subject ?? null, predicate ?? null, (object ?? null) as never, MODEL as never) as unknown as Quad[];
    return put.length === 0 ? held : [...held, ...put];
  });
}

/**
 * Returns what the kernel's deletion of a thing removes from `model`, in the model's graph. `views` reads the same
 * model. Returns nothing for a box or a line that names no view.
 */
function deletedWith(model: RdfStore, views: OxigraphViewManager, iri: string, kind: ThingKind): Quad[] {
  const view = model.getQuads(nn(iri), T.visView, null, MODEL)[0]?.object.value;
  let quads: Quad[];
  if (kind === 'view') quads = views.collectViewQuads(iri);
  else if (kind === 'concept') {
    // What is drawn inside a box of the element is inside nothing once the box is gone.
    // TODO: remove `drawnInside` once the kernel's deletion of an element gives these statements too. It gives them
    // when a box is taken off a diagram, and leaves them when the element is deleted.
    const boxes = model.getQuads(null, T.archElement, nn(iri), MODEL).map(({ subject }) => subject as NamedNode);
    const drawnInside = boxes.flatMap((box) => model.getQuads(null, T.inNode, box, MODEL));
    quads = [...collectElementQuads(model, iri), ...drawnInside];
  } else if (kind === 'relationship') quads = collectRelationshipQuads(model, iri);
  else if (!view) quads = [];
  else quads = kind === 'box' ? views.collectNodeQuads(view, iri) : views.collectLinkQuads(view, iri);
  return quads.filter((quad) => quad.graph.termType === 'DefaultGraph');
}

/** Returns a function that checks whether a statement leads to a relationship from its source. It looks up each property once. */
function leadingCheck(store: RdfStore): (quad: Quad) => boolean {
  const known = new Map<string, boolean>();
  return ({ predicate: { value } }) => {
    const leads = known.get(value) ?? isQualifiedPredicate(store, value);
    known.set(value, leads);
    return leads;
  };
}

/**
 * Returns the keys of the units of a change that stay as they are:
 *
 * - A unit that something else has changed since. Its lines are no longer the lines that the change left.
 * - A unit that would say something about, or name, something that is gone. Examples are a relationship whose old
 *   source has been deleted since, and a look of a line that has been deleted since.
 * - The connection of a relationship whose ends the change moved, together with the lines of that relationship that
 *   the change wrote, if any of them stays, or if another line of the relationship has been drawn since. A line is
 *   drawn between the elements that its relationship connects, so the relationship and its lines go back together.
 *
 * A unit of something that the change created is not looked at, because that thing goes or stays as a whole. Nor is
 * a unit of something that the change removed altogether, because that thing comes back whole or not at all. A
 * deleted relationship has such a unit: the statement that led to it was about its source, which the change left. A
 * look is the exception to both: the change can have created or removed the style of a box that was there before.
 */
function unitsThatStay(store: ObservableRdfStore, change: ChangeRead, created: ReadonlySet<string>): Set<string> {
  const staying = new Set<string>();
  const written = change.units;
  if (!written || written.size === 0) return staying;
  const model = new Version(store, [...change.added, ...change.removed]);
  const now = new Version(store);
  const units = new ModelUnits(model);
  const removed = new Map(change.removed.map((quad) => [quadKey(quad), quad] as const));
  // Something is gone if the model says nothing about it any more, and taking the change back does not bring it back.
  const isGone = (term: Term): boolean =>
    term.termType === 'NamedNode' && !change.deleted.has(term.value) && store.getQuads(term as NamedNode, null, null, MODEL).length === 0;
  const needsSomethingGone = ({ subject, predicate, object }: Quad): boolean => isGone(subject) || (MUST_NAME.has(predicate.value) && isGone(object));

  const decided = new Map<string, Unit>();
  for (const [key, { after, own }] of written) {
    const unit = unitOfKey(key);
    const subject = iriOf(unit.subject);
    if (unit.kind !== 'look' && subject && (created.has(subject) || change.deleted.has(subject))) continue;
    decided.set(key, unit);
    const changedSince = !sameLines(linesIn(units, model, unit, now), after);
    if (changedSince || [...own].some((statement) => removed.has(statement) && needsSomethingGone(removed.get(statement)!))) staying.add(key);
  }

  for (const [key, unit] of decided) {
    const relationship = unit.kind === 'connection' ? iriOf(unit.subject) : undefined;
    if (!relationship) continue;
    const movesAnEnd = ({ subject, predicate }: Quad) =>
      subject.value === relationship && (predicate.value === IRI.source || predicate.value === IRI.target);
    if (!change.added.some(movesAnEnd) && !change.removed.some(movesAnEnd)) continue;
    const draws = (line: string) => {
      const term = termOf(line);
      return term !== undefined && model.quadsAbout(term).some((quad) => quad.predicate.value === IRI.archRelationship && quad.object.value === relationship);
    };
    const lines = [...decided].filter(([, other]) => other.kind === 'line' && draws(other.subject)).map(([lineKey]) => lineKey);
    const drawnSince = store
      .getQuads(null, T.archRelationship, nn(relationship), MODEL)
      .some(({ subject }) => !created.has(subject.value) && !decided.has(unitKeyOf({ kind: 'line', subject: termText(subject) })));
    const together = [key, ...lines];
    if (drawnSince || together.some((member) => staying.has(member))) for (const member of together) staying.add(member);
  }
  return staying;
}

/**
 * Decides what an undo or a redo of a change leaves as it is and what it takes along. It only reads the store.
 *
 * An undo keeps what the change created while something else refers to it. A redo does not: a deletion that is done
 * again takes along what has been made since, as the deletion itself would.
 */
export function planTakeBack(store: ObservableRdfStore, change: ChangeRead, direction: 'undo' | 'redo'): TakeBackPlan {
  const about = (iri: string) => store.getQuads(nn(iri), null, null, MODEL);
  const naming = (iri: string) => store.getQuads(null, null, nn(iri), MODEL);
  const isInModel = ({ subject, predicate, object }: Quad) =>
    store.getQuads(subject as NamedNode, predicate as NamedNode, object as NamedNode, MODEL).length > 0;
  const own = new Map(change.added.map((quad) => [quadKey(quad), quad] as const));
  const notOwn = (quad: Quad) => !own.has(quadKey(quad));
  const created = new Set([...change.created].filter((iri) => about(iri).length > 0));
  const leads = leadingCheck(store);

  // Something else refers to a thing if a statement that the change did not make, about something that the change did
  // not create, names it. Two kinds of statement name a thing and still belong to it: a highlight that is laid over it,
  // and the statement that leads to a relationship from its source.
  const refers = (quad: Quad) => notOwn(quad) && !created.has(quad.subject.value) && quad.predicate.value !== IRI.styleFor && !leads(quad);
  const referredTo = direction === 'undo' ? [...created].filter((iri) => naming(iri).some(refers)) : [];
  const kept = new Set(referredTo);

  const stays = new Set<string>();
  const stayingUnits = unitsThatStay(store, change, created);
  for (const key of stayingUnits) for (const statement of change.units?.get(key)?.own ?? []) stays.add(statement);

  // Nothing that stays may name something that goes. So what stays keeps, of what the change created, everything that
  // it names, and every highlight that is laid over it. That a kept thing is in a view is decided further down,
  // because it depends on whether a box or a line that stays shows it there.
  const keep = (iri: string): boolean => {
    if (!created.has(iri) || kept.has(iri)) return false;
    kept.add(iri);
    return true;
  };
  for (let grew = true; grew; ) {
    grew = false;
    // The loop also goes through what it adds.
    for (const iri of kept) {
      for (const quad of about(iri)) {
        const isOwn = !notOwn(quad);
        if (isOwn && quad.predicate.value === IRI.inView) continue;
        if (isOwn) stays.add(quadKey(quad));
        for (const name of namedBy(quad.object)) keep(name);
      }
      for (const { subject } of store.getQuads(null, T.styleFor, nn(iri), MODEL)) keep(subject.value);
    }
    // A relationship that stays keeps its connection: the statement that leads to it, and its direct triple.
    for (const [key, { own: statements }] of change.units ?? []) {
      const subject = iriOf(unitOfKey(key).subject);
      if (subject && kept.has(subject)) for (const statement of statements) stays.add(statement);
    }
    for (const key of stays) {
      const quad = own.get(key);
      if (!quad || !isInModel(quad)) continue;
      for (const name of [quad.subject.value, ...namedBy(quad.object)]) if (keep(name)) grew = true;
    }
  }
  const going = new Set([...created].filter((iri) => !kept.has(iri)));

  // A concept is in a view while a box or a line shows it there. The statement that says so stays with the last of
  // them, if it followed the boxes and lines before the change ({@link inViewAsShown}).
  const shownStill = ({ subject, object }: Quad): boolean =>
    SHOWS.flatMap((shows) => store.getQuads(null, shows, subject as NamedNode, MODEL)).some(
      (shown) => !going.has(shown.subject.value) && store.getQuads(shown.subject as NamedNode, T.visView, object as NamedNode, MODEL).length > 0,
    );
  for (const [key, quad] of own) {
    if (quad.predicate.value !== IRI.inView || going.has(quad.subject.value)) continue;
    if (change.inViewAsShown?.get(inViewKey(quad.subject, quad.object)) && shownStill(quad)) stays.add(key);
  }

  return { stays, going, belonging: belongingTo(store, change, going, kept, notOwn), kept: knownAs(store, referredTo, change) };
}

/**
 * Returns what the kernel's deletion says belongs, by now, to the things that go. That includes what has been added to
 * them since the change: a look, the text of a line moved somewhere else, a picture, a name for an audience, a custom
 * property. Without it, those would stay in the model with nothing leading to them.
 *
 * The kernel is asked only about a thing that something else has written about or named since the change. It is asked
 * on a view of the model without the change's own statements about what the change did not create. Such a statement
 * is taken back as a statement. If the change moved the end of an older relationship to a new element, for example,
 * the deletion of that element must not take the older relationship with it.
 */
function belongingTo(
  store: ObservableRdfStore,
  change: ChangeRead,
  going: ReadonlySet<string>,
  kept: ReadonlySet<string>,
  notOwn: (quad: Quad) => boolean,
): Quad[] {
  const about = (iri: string) => store.getQuads(nn(iri), null, null, MODEL);
  const things = [...going]
    .map((iri) => ({ iri, said: about(iri) }))
    .map(({ iri, said }) => ({ iri, said, kind: kindOf(said) }))
    .filter((thing): thing is { iri: string; said: Quad[]; kind: ThingKind } => thing.kind !== undefined)
    .filter(({ iri, said }) => said.some(notOwn) || store.getQuads(null, null, nn(iri), MODEL).some(notOwn));
  if (things.length === 0) return [];
  const model = without(store, new Set(change.added.filter(({ subject }) => !change.created.has(subject.value)).map(quadKey)));
  const views = new OxigraphViewManager(model);
  const belonging = new Map<string, Quad>();
  for (const kind of KINDS) {
    for (const thing of things) {
      if (thing.kind !== kind) continue;
      for (const quad of deletedWith(model, views, thing.iri, kind)) if (!kept.has(quad.subject.value)) belonging.set(quadKey(quad), quad);
    }
  }
  return [...belonging.values()];
}

/**
 * Returns the things that a message names as kept: a box by the element or the view that it shows, a line by its
 * relationship, anything else by itself. An editing activity is left out. It stays when somebody else edited in it,
 * and no person knows it by a name.
 */
function knownAs(store: ObservableRdfStore, kept: readonly string[], change: ChangeRead): string[] {
  const records = provenanceSubjects(change.added);
  const shown = (iri: string) =>
    [T.archElement, T.archRelationship, T.referencesView].flatMap((shows) => store.getQuads(nn(iri), shows, null, MODEL))[0]?.object.value;
  return [...new Set(kept.filter((iri) => !records.has(iri)).map((iri) => shown(iri) ?? iri))];
}

/**
 * Returns the statements of `returning` that can come back to the model. `returning` is what an undo or a redo is
 * about to add. Left out are:
 *
 * - A relationship, a box or a line that would name something that is gone: an end of the relationship, what the box
 *   or the line shows, a shape at an end of the line, or the view. The kernel's deletion says what belongs to it.
 * - A line that is not drawn between the elements that its relationship connects by now.
 * - Any other reference to something that is gone, such as the container of a box. The box comes back without it.
 * - The container of a box, if the box would be drawn inside itself. Another tab can have put the container into the
 *   box since.
 */
export function comingBack(store: ObservableRdfStore, returning: readonly Quad[]): Quad[] {
  let back = [...returning];
  for (;;) {
    const out = leftOut(store, back);
    if (out.size === 0) return back;
    back = back.filter((quad) => !out.has(quadKey(quad)));
  }
}

/** Returns the keys of the statements of `back` that cannot come back, as {@link comingBack} describes. */
function leftOut(store: ObservableRdfStore, back: readonly Quad[]): Set<string> {
  const out = new Set<string>();
  const bySubject = new Map<string, Quad[]>();
  for (const quad of back) push(bySubject, termText(quad.subject), quad);
  // Something comes back as a thing if a statement that comes back says what it is: its type, the rest of a list, or
  // what an entry of a folder's list holds. Any other statement about it does not bring it back.
  const saysWhatItIs = ({ predicate }: Quad) => predicate.value === IRI.rdfType || predicate.value === IRI.rdfRest || HOLDS.has(predicate.value);
  const known = new Map<string, boolean>();
  const inModel = (term: Term): boolean => {
    const text = termText(term);
    const found = known.get(text) ?? (bySubject.get(text)?.some(saysWhatItIs) || store.getQuads(term as NamedNode, null, null, null).length > 0);
    known.set(text, found);
    return found;
  };
  const dangling = back.filter(
    ({ predicate, object }) => MUST_NAME.has(predicate.value) && (object.termType === 'NamedNode' || object.termType === 'BlankNode') && !inModel(object),
  );

  // The first value of a property, as the model will have it: the store's value, else the value that comes back.
  const valueOf = (subject: Term, predicate: NamedNode): Term | undefined =>
    store.getQuads(subject as NamedNode, predicate, null, MODEL)[0]?.object ??
    bySubject.get(termText(subject))?.find((quad) => quad.predicate.value === predicate.value)?.object;
  const shownAt = (shape: Term) => valueOf(shape, T.archElement) ?? valueOf(shape, T.archRelationship) ?? valueOf(shape, T.referencesView);
  const drawnElsewhere = ({ subject: line, object: relationship }: Quad): boolean =>
    (
      [
        [T.source, T.visSource],
        [T.target, T.visTarget],
      ] as const
    ).some(([end, endOfLine]) => {
      const connected = valueOf(relationship, end);
      const shape = valueOf(line, endOfLine);
      const shown = shape && shownAt(shape);
      return connected !== undefined && shown !== undefined && shown.value !== connected.value;
    });
  const misdrawn = back.filter((quad) => quad.predicate.value === IRI.archRelationship && drawnElsewhere(quad));
  // A box is inside itself if the way from its container, from one container to the next, leads to the box again.
  const insideItself = ({ subject: box, object: container }: Quad): boolean => {
    const seen = new Set<string>();
    for (let at: Term | undefined = container; at && !seen.has(at.value); at = valueOf(at, T.inNode)) {
      if (at.value === box.value) return true;
      seen.add(at.value);
    }
    return false;
  };
  for (const quad of back) if (quad.predicate.value === IRI.inNode && insideItself(quad)) out.add(quadKey(quad));
  if (dangling.length === 0 && misdrawn.length === 0) return out;

  const whole = withBack(store, back);
  const views = new OxigraphViewManager(whole);
  const leaveOutWhole = (subject: Term): void => {
    for (const quad of bySubject.get(termText(subject)) ?? []) out.add(quadKey(quad));
    if (subject.termType !== 'NamedNode') return;
    const kind = kindOf(whole.getQuads(subject as NamedNode, null, null, MODEL));
    if (kind === 'relationship' || kind === 'box' || kind === 'line') {
      for (const quad of deletedWith(whole, views, subject.value, kind)) out.add(quadKey(quad));
    }
  };
  for (const quad of dangling) {
    if (NEEDED.has(quad.predicate.value)) leaveOutWhole(quad.subject);
    else out.add(quadKey(quad));
  }
  for (const { subject } of misdrawn) leaveOutWhole(subject);
  return out;
}

/**
 * Returns each concept with each view that a change wrote about, by their key in {@link InViewAsShown}. A change
 * writes about a concept and a view with a box or a line of the view that shows the concept, or with the statement
 * that the concept is in the view.
 */
function inViewWrittenBy(store: ObservableRdfStore, change: ChangeRead): Map<string, [concept: NamedNode, view: NamedNode]> {
  const written = [...change.added, ...change.removed];
  const viewsWritten = new Map<string, Term[]>();
  for (const { subject, predicate, object } of written) if (predicate.value === IRI.visView) push(viewsWritten, subject.value, object);
  const pairs = new Map<string, [concept: NamedNode, view: NamedNode]>();
  const note = (concept: Term, view: Term): void => {
    if (concept.termType !== 'NamedNode' || view.termType !== 'NamedNode') return;
    pairs.set(inViewKey(concept, view), [concept as NamedNode, view as NamedNode]);
  };
  for (const { subject, predicate, object } of written) {
    if (predicate.value === IRI.inView) note(subject, object);
    if (!SHOWS_IRIS.has(predicate.value)) continue;
    // A change that made or removed a box or a line wrote its view too. The store is asked only for a box or a line
    // that was there before the change and is there still.
    const views = viewsWritten.get(subject.value) ?? store.getQuads(subject as NamedNode, T.visView, null, MODEL).map((quad) => quad.object);
    for (const view of views) note(object, view);
  }
  return pairs;
}

/**
 * Returns, for each concept and view that a change wrote about, whether the model said before the change that the
 * concept is in the view exactly if a box or a line showed it there. Call this function right after the change,
 * before anything else changes the store.
 *
 * An undo or a redo makes `arch:inView` follow the boxes and lines only where the answer is true ({@link planTakeBack},
 * {@link settleInView}). Anywhere else the statement did not follow them before the change, so it does not have to
 * follow them once the change is taken back. Two examples are a relationship that a nesting shows, which is in its
 * diagram without a line, and an element in a catalog, which has no box there.
 */
export function inViewAsShown(store: ObservableRdfStore, change: ChangeRead): InViewAsShown {
  const pairs = inViewWrittenBy(store, change);
  const answers = new Map<string, boolean>();
  if (pairs.size === 0) return answers;
  const before = new Version(store, change.removed, new Set(change.added.map(quadKey)));
  for (const [pair, [concept, view]] of pairs) {
    // Before the change the model said nothing about a concept that the change created, and no box showed it.
    if (change.created.has(concept.value)) {
      answers.set(pair, true);
      continue;
    }
    const said = before.quadsAbout(concept).some(({ predicate, object }) => predicate.value === IRI.inView && object.value === view.value);
    const isOfView = ({ predicate, object }: Quad): boolean => predicate.value === IRI.visView && object.value === view.value;
    const shown = SHOWS.some((shows) => before.quadsNaming(concept, shows).some(({ subject }) => before.quadsAbout(subject).some(isOfView)));
    answers.set(pair, said === shown);
  }
  return answers;
}

/**
 * Makes the model say again that a concept is in a view exactly while a box or a line shows it there. Call it once
 * `change` has been taken back.
 *
 * The kernel writes `arch:inView` with the first box or line of a concept in a view, and removes it with the last. The
 * statements of a change cannot tell which box is the last by now, because another tab can have drawn a second box of
 * the same element since, or have removed the first.
 *
 * The statement is put right only where it followed the boxes and lines before the change, as `change.inViewAsShown`
 * says ({@link inViewAsShown}). A relationship that a nesting shows is in its diagram without a line, and a concept is
 * in a catalog or a matrix without a box. Those statements stay as the change and the other edits left them.
 */
export function settleInView(store: ObservableRdfStore, change: ChangeRead): void {
  const followed = change.inViewAsShown;
  if (!followed || followed.size === 0) return;
  const inModel = (term: NamedNode): boolean => store.getQuads(term, null, null, MODEL).length > 0;
  // After a redo, a change can have lost every statement about a concept and a view that it wrote about at first. So
  // the change is read again, and what was recorded for it only says whether to put the statement right.
  for (const [pair, [concept, view]] of inViewWrittenBy(store, change)) {
    // Nothing is said about a concept that is gone, so nothing has to be put right.
    if (!followed.get(pair) || !inModel(concept)) continue;
    const said = store.getQuads(concept, T.inView, view, MODEL);
    const isShown = SHOWS.some((shows) =>
      store.getQuads(null, shows, concept, MODEL).some((shape) => store.getQuads(shape.subject as NamedNode, T.visView, view, MODEL).length > 0),
    );
    if (!isShown) store.removeQuads(said);
    // A reference that opens the view in which it is drawn does not put that view into itself.
    else if (said.length === 0 && concept.value !== view.value && inModel(view)) store.addQuads([triple(concept, T.inView, view)]);
  }
}

/** What each store's undos have kept since the canvas last asked. */
const keptSince = new WeakMap<ObservableRdfStore, string[]>();

/** Notes what an undo kept although its step created it, for the canvas that made the undo. */
export function noteKept(store: ObservableRdfStore, kept: readonly string[]): void {
  if (kept.length > 0) keptSince.set(store, [...(keptSince.get(store) ?? []), ...kept]);
}

/**
 * Returns what the undos of a store have kept since the last call, as {@link TakeBackPlan.kept} names it, and forgets
 * it. A canvas calls this right after its own undo, in the same turn, so it gets what that undo kept.
 */
export function takeKept(store: ObservableRdfStore): string[] {
  const kept = [...new Set(keptSince.get(store) ?? [])];
  keptSince.delete(store);
  return kept;
}

/**
 * Returns the sentence that tells a person what an undo kept.
 *
 * @param names The name of each kept thing, or `undefined` for one without a name.
 */
export function keptNotice(names: readonly (string | undefined)[]): string {
  const named = [...new Set(names.filter((name): name is string => Boolean(name)))];
  const more = names.length - named.length;
  if (named.length === 0) {
    return names.length === 1
      ? 'What this step made was kept, because something else uses it by now.'
      : `${names.length} things that this step made were kept, because something else uses them by now.`;
  }
  const shown = named.slice(0, 3).map((name) => `“${name}”`);
  const rest = named.length - shown.length + more;
  const list = rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0];
  return names.length === 1 ? `${list} was kept, because something else uses it by now.` : `${list} were kept, because something else uses them by now.`;
}
