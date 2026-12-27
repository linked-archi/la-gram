/**
 * Changes of the model that undo can take back.
 *
 * Every open diagram and every open catalog has undo steps of its own. So a step can be undone after something else has
 * changed the same things: an edit in another tab, or another person. {@link takeBack} then keeps the newer values (key
 * design decision 149), and takes back whole what only makes sense together (key design decision 160, `undo-units.ts`).
 */

import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';
import { isLedTo } from '@linked.archi/kernel/model-manager/derivations.js';
import { PROVENANCE_TERMS, provenanceSubjects } from '@linked.archi/kernel/model-manager/provenance.js';
import { IRI, T, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { quadKey, type ObservableRdfStore, type RdfDiff } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { SingleValued, languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import {
  comingBack,
  inViewAsShown,
  noteKept,
  planTakeBack,
  settleInView,
  unitsWritten,
  type InViewAsShown,
  type TakeBackPlan,
  type UnitsWritten,
} from './undo-units.js';

/** What a change did to the model: the difference between the model before and after it. */
export interface RecordedChange extends RdfDiff {
  /** The subjects that the change created. The model said nothing about them before. */
  created: ReadonlySet<string>;
  /** The subjects that the change removed. The model said nothing about them after it. */
  deleted: ReadonlySet<string>;
  /**
   * Keys of statements that the change left in the model although it removed something like them:
   * - The other values, if it took a value from a property that can have only one. There are none unless the model breaks
   *   that limit. For example, an element from another program can have two names in one language.
   * - The direct triple of a relationship that it removed, if another relationship stands for the same triple.
   */
  left: ReadonlySet<string>;
  /** Keys of the direct triples that a relationship got in the change, but that the model had before without any relationship. */
  stated: ReadonlySet<string>;
  /**
   * The units that the change wrote, as they were right after it: the position and size of a box, the ends and the route
   * of a line, the connection of a relationship, a look. An undo takes each of them back whole or not at all
   * (`undo-units.ts`). A change that {@link recorded} did not make has none, and is taken back statement by statement.
   */
  units?: UnitsWritten;
  /**
   * Whether `arch:inView` followed the boxes and lines before the change, for each concept and view that the change
   * wrote about. An undo makes the statement follow them again only where it did (`settleInView` in `undo-units.ts`).
   */
  inViewAsShown?: InViewAsShown;
}

/** The limits for each store. */
const valueLimits = new WeakMap<ObservableRdfStore, () => SingleValued>();

/**
 * Sets which properties can have only one value in a store, for every undo and redo of a change to it. The app gives the
 * limits of the loaded metamodels, which the rooms and the Git merge use too. For a store without them, only the limits
 * that hold for every model apply.
 */
export function setValueLimits(store: ObservableRdfStore, limits: () => SingleValued): void {
  valueLimits.set(store, limits);
}

/** Runs a change, and returns what it did to the model. */
export function recorded(store: ObservableRdfStore, apply: () => void): RecordedChange {
  // The store lists every write, so a statement can be in both lists, or several times in one.
  const writes = store.record(apply);
  const added = without(writes.added, writes.removed);
  const removed = without(writes.removed, writes.added);
  const [gained, lost] = [bySubject(added), bySubject(removed)];
  // The change created a subject if it removed nothing about it, if all that the model says about it now is new, and if that
  // says what the subject is. An undo can put a deleted element in a diagram again, and a relationship can start at an
  // element that the model does not describe. Neither creates the element.
  const created = [...gained].filter(
    ([subject, quads]) => !lost.has(subject) && about(store, subject).length === quads.length && quads.some(saysWhatItIs),
  );
  const deleted = [...lost.keys()].filter((subject) => about(store, subject).length === 0);
  const own = new Set(added.map(quadKey));
  const alike = [...removed.flatMap((quad) => valuesNow(store, quad)), ...directTriples(removed).filter((triple) => isInModel(store, triple))];
  const left = alike.map(quadKey).filter((key) => !own.has(key));
  const reified = new Set(added.filter(namesTriple).map(({ subject }) => subject.value));
  const stated = directTriples(added).filter(
    (triple) => !own.has(quadKey(triple)) && isInModel(store, triple) && !hasRelationship(store, triple, reified),
  );
  const change = {
    added,
    removed,
    created: new Set(created.map(([subject]) => subject)),
    deleted: new Set(deleted),
    left: new Set(left),
    stated: new Set(stated.map(quadKey)),
  };
  return { ...change, units: unitsWritten(store, change), inViewAsShown: inViewAsShown(store, change) };
}

/** What undo and redo have to know about a step of the command stack. */
export interface RecordedStep {
  /** What the step did to the model. A redo brings it up to date. */
  diff?: RecordedChange;
  /** What the last undo did to the model. A redo takes exactly that back. */
  undone?: RecordedChange;
}

/**
 * Does a step: runs `apply`, and records what that does to the model. A redo takes the undo back instead. Without a store
 * that can record, runs `apply` every time.
 */
export function doStep(store: ObservableRdfStore | null, step: RecordedStep, apply: () => void): void {
  if (!store) apply();
  else if (step.diff && step.undone) step.diff = afterRedo(step.diff, step.undone, takeBack(store, step.undone, 'redo'));
  else step.diff = recorded(store, apply);
}

/**
 * Undoes a step, as {@link takeBack} describes. Without a store that can record, runs `remove` only, which takes back what
 * the step created. With such a store `remove` does not run, because the undo itself decides what goes.
 */
export function undoStep(store: ObservableRdfStore | null, step: RecordedStep, remove?: () => void): void {
  if (store && step.diff) step.undone = takeBack(store, step.diff, 'undo');
  else remove?.();
}

/**
 * Returns the change that the next undo has to take back after a redo. That is what the redo did, because something else
 * can have changed the same things between the undo and the redo. It is also what the undo left of the change, because
 * something else had changed the same things before the undo. Nothing is left of what the undo removed altogether. For
 * example, a point of a route gets the same IRI again, so an old x of it could match the x of a newer point.
 */
function afterRedo(change: RecordedChange, undone: RecordedChange, redone: RecordedChange): RecordedChange {
  const others = (subjects: ReadonlySet<string>, takenBack: ReadonlySet<string>) => [...subjects].filter((subject) => !takenBack.has(subject));
  return {
    added: [...without(change.added, undone.removed).filter(({ subject }) => !undone.deleted.has(subject.value)), ...redone.added],
    removed: [...without(change.removed, undone.added), ...redone.removed],
    created: new Set([...others(change.created, undone.deleted), ...redone.created]),
    deleted: new Set([...others(change.deleted, undone.created), ...redone.deleted]),
    left: new Set([...change.left, ...redone.left]),
    stated: new Set([...change.stated, ...redone.stated]),
    // A unit that the redo wrote is as the redo left it. A unit that the undo left alone is as the change left it.
    units: new Map([...(change.units ?? []), ...(redone.units ?? [])]),
    // The next undo returns to the model as it was before the redo, wherever the redo wrote something.
    inViewAsShown: new Map([...(change.inViewAsShown ?? []), ...(redone.inViewAsShown ?? [])]),
  };
}

/**
 * Takes a change back, and returns what that did to the model. If nothing else has changed the same things since the
 * change, that is its exact inverse. Otherwise:
 *
 * - A unit is taken back whole or not at all: the position and size of a box, the ends of a line with its route, the type
 *   and the ends of a relationship with the statements that fit them, and a look. If something else has changed any part
 *   of a unit since, all of it stays. `undo-units.ts` says what belongs to each unit.
 * - A value that the change replaced comes back only if the new value is still there. If it is gone, something else has
 *   changed the property since.
 * - A property that can have only one value ({@link setValueLimits}), such as a name in one language, does not get its old
 *   value back if something else has given it a value since.
 * - What the change created stays while something else refers to it, such as an element that is on another diagram by
 *   now. An undo notes it, so that the canvas can tell the person (`takeKept` in `undo-units.ts`). Anything else that the
 *   change created is removed with everything that belongs to it by now. A redo keeps nothing: a deletion that is done
 *   again takes along what has been made since, as the deletion itself would.
 * - Nothing comes back about what has been removed since, and nothing comes back that would name it. A box whose element
 *   has been deleted since stays away, for example, and so does a line whose box is gone.
 * - A concept that was in a view exactly while a box or a line showed it there is so again afterwards, whichever tab
 *   drew the last of them (`settleInView` in `undo-units.ts`).
 * - What has been edited since keeps the date of that edit and its editing activity, which names the person.
 *
 * Taking a change back is no new edit, so it is not stamped. The stamps that the change got are part of it.
 *
 * @param direction `undo` to take back a step, `redo` to take back the undo of a step.
 */
export function takeBack(store: ObservableRdfStore, change: RecordedChange, direction: 'undo' | 'redo'): RecordedChange {
  return recorded(store, () =>
    store.withoutStamps(() => {
      // The plan is made from the model as the other edits left it, before anything is written.
      const plan = planTakeBack(store, change, direction);
      noteKept(store, plan.kept);
      store.batch(() => applyInverse(store, change, plan));
    }),
  );
}

/** Does what {@link takeBack} describes, as `plan` decided it. */
function applyInverse(store: ObservableRdfStore, change: RecordedChange, plan: TakeBackPlan): void {
  // What stays is no part of what is taken back. Of what the change created, only what goes is removed.
  const taken = (quad: Quad): boolean => !plan.stays.has(quadKey(quad));
  const rest: RecordedChange = { ...change, added: change.added.filter(taken), removed: change.removed.filter(taken), created: plan.going };
  const dates = rest.added.filter(({ predicate }) => predicate.value === GENERATED_AT_TIME);
  const editedSince = new Set(dates.filter((quad) => !isInModel(store, quad)).map(({ subject }) => subject.value));
  const isOfNewerEdit = ({ subject, predicate }: Quad): boolean => predicate.value === WAS_GENERATED_BY && editedSince.has(subject.value);

  const removed = notReplacedSince(store, rest);
  removeAdded(store, rest.added.filter((quad) => !isOfNewerEdit(quad)), rest, plan.belonging);
  addRemoved(store, removed, rest);
  settleInView(store, change);
}

/**
 * Returns what a change removed, except what something else has replaced or removed since. Something else has replaced a
 * value if the change's new value is gone, and has removed a subject if the model says nothing about it any more.
 */
function notReplacedSince(store: ObservableRdfStore, { added, removed, deleted, left }: RecordedChange): Quad[] {
  const gone = new Set([...bySubject(removed).keys()].filter((subject) => !deleted.has(subject) && about(store, subject).length === 0));
  const leadsToRelationship = leadingCheck(store);
  // One statement leads to a relationship, from its source. So a new one replaces it although it is about another element.
  const key = (quad: Quad): string => (leadsToRelationship(quad) ? `to ${quad.object.value}` : propertyKey(quad));
  const replaced = new Set(added.map(key));
  const unchanged = new Set(added.filter((quad) => isInModel(store, quad)).map(key));
  const triples = directTriples(removed);
  const isTriple = new Set(triples.map(quadKey));
  // A direct triple and the statement that leads to a relationship belong to the relationship, not to their subject. So
  // they come back even if their subject is gone, and stay away only with the relationship (`comingBack`).
  const belongsToOther = (quad: Quad): boolean => leadsToRelationship(quad) || isTriple.has(quadKey(quad));
  // A direct triple that the change left for another relationship can be gone with that relationship now.
  const triplesLeft = triples.filter((triple) => left.has(quadKey(triple)));
  return [...removed, ...triplesLeft].filter(
    (quad) => (!gone.has(quad.subject.value) || belongsToOther(quad)) && (!replaced.has(key(quad)) || unchanged.has(key(quad))),
  );
}

/**
 * Removes what a change added, and everything that the model says now about what the change created. `belonging` is what
 * the kernel's deletion adds to that for the things that go, such as a look that something else has given one of them.
 */
function removeAdded(store: ObservableRdfStore, added: readonly Quad[], { created, stated }: RecordedChange, belonging: readonly Quad[]): void {
  const own = new Set(added.map(quadKey));
  const activities = activitiesInUse(store, added, own);
  // What the change created can lead to a part that was there before, as a new first item leads to the rest of a list.
  // Such a part stays, so follow only what leads to something that the change created, or what has been added since.
  const leadsToNew = (quad: Quad): boolean => created.has(quad.object.value) || !own.has(quadKey(quad));
  const subjects = withParts(created, (subject) => about(store, subject).filter(leadsToNew));
  const aboutCreated = [...subjects].flatMap((subject) => about(store, subject));
  // The statement that leads to a relationship from its source goes with the relationship. So does its direct triple,
  // unless another relationship stands for the same triple, or the model had the triple before without any.
  const leadsToRelationship = leadingCheck(store);
  const leading = aboutCreated
    .filter(({ predicate }) => predicate.value === IRI.source)
    .flatMap(({ subject }) => store.getQuads(null, null, subject as NamedNode, MODEL).filter(leadsToRelationship));
  const going = [...added, ...aboutCreated, ...leading, ...belonging].filter(({ subject }) => !activities.has(subject.value));
  // A direct triple goes only when no relationship stands for it any more. The relationship that goes names most of them.
  // One can also be a statement of the change itself: a change that confirmed a relationship which a rule had proposed
  // added the triple, and a relationship that was drawn since can stand for the same triple.
  const confirmed = added.filter((quad) => !created.has(quad.subject.value) && isReified(store, quad));
  const triples = [...directTriples(going), ...confirmed];
  const isTriple = new Set(triples.map(quadKey));
  store.removeQuads(going.filter((quad) => !isTriple.has(quadKey(quad))));
  store.removeQuads(triples.filter((triple) => !stated.has(quadKey(triple)) && !hasRelationship(store, triple)));
}

/**
 * Adds what a change removed, as {@link notReplacedSince} returns it. Leaves out a value if its property can have only one
 * and has been given another since.
 */
function addRemoved(store: ObservableRdfStore, quads: readonly Quad[], { removed, left }: RecordedChange): void {
  const fitting = quads.filter((quad) => valuesNow(store, quad).every((value) => left.has(quadKey(value))));
  // A direct triple comes back only with a relationship that stands for it.
  const triples = new Set(directTriples(removed).map(quadKey));
  const returningTriples = new Set(directTriples(fitting).map(quadKey));
  const returning = bySubject(fitting.filter((quad) => !triples.has(quadKey(quad)) || returningTriples.has(quadKey(quad))));
  // A part comes back only if something that comes back leads to it. The points of a route do not, for example, if
  // something else has given the line another route since.
  const lost = bySubject(removed);
  const parts = new Set(partsIn(removed, (subject) => lost.get(subject) ?? []));
  const wanted = withParts([...returning.keys()].filter((subject) => !parts.has(subject)), (subject) => returning.get(subject) ?? []);
  const back = [...returning].filter(([subject]) => wanted.has(subject)).flatMap(([, statements]) => statements);
  // Nothing comes back that would name something that is gone (`undo-units.ts`). A relationship can be left out for that
  // reason, and its direct triple then stays away with it, unless another relationship stands for the same triple.
  const coming = comingBack(store, back);
  const standing = new Set(directTriples(coming).map(quadKey));
  store.addQuads(coming.filter((quad) => !triples.has(quadKey(quad)) || standing.has(quadKey(quad)) || hasRelationship(store, quad)));
}

/** The graph that holds the model. The metamodels are in named graphs, and can have statements about the same subjects. */
const MODEL = DataFactory.defaultGraph() as unknown as NamedNode;

/** Returns what the model says about a subject, given by its IRI. */
const about = (store: ObservableRdfStore, subject: string) => store.getQuads(nn(subject), null, null, MODEL);

/**
 * Checks whether the model still says anything about something, given by its IRI. After an undo, that tells whether what
 * the step created went or was kept ({@link takeBack}).
 */
export const isInModelStill = (store: ObservableRdfStore, iri: string): boolean => about(store, iri).length > 0;

/** Checks whether the model has a statement. */
const isInModel = (store: ObservableRdfStore, { subject, predicate, object }: Quad): boolean =>
  store.getQuads(subject as NamedNode, predicate as NamedNode, object as NamedNode, MODEL).length > 0;

/** Checks whether a statement says what its subject is: its type, or that it is a step of a list. Such a step has no type. */
const saysWhatItIs = ({ predicate }: Quad): boolean => predicate.value === IRI.rdfType || predicate.value === IRI.rdfRest;

/** Checks whether a statement names the direct triple, such as `A serves B`, that a relationship stands for. */
const namesTriple = ({ predicate }: Quad): boolean => predicate.value === IRI.reifies;

/** Returns the direct triples that some statements name. */
const directTriples = (quads: readonly Quad[]): Quad[] => quads.filter(namesTriple).map(({ object }) => object as unknown as Quad);

/** Checks whether a statement is the direct triple of a relationship, in the model or only proposed by a rule. */
const isReified = (store: ObservableRdfStore, { subject, predicate, object }: Quad): boolean =>
  object.termType === 'NamedNode' &&
  store.getQuads(null, T.reifies, DataFactory.quad(subject as never, predicate as never, object as never) as unknown as NamedNode, MODEL).length > 0;

/**
 * Checks whether a relationship of the model stands for a direct triple. Relationships that a rule only proposes do not
 * count, nor do those in `except`.
 */
const hasRelationship = (store: ObservableRdfStore, triple: Quad, except?: ReadonlySet<string>): boolean =>
  store
    .getQuads(null, T.reifies, triple as unknown as NamedNode, MODEL)
    .some(({ subject }) => !except?.has(subject.value) && isLedTo(store, subject.value));

/**
 * Returns a function that checks whether a statement leads to a relationship from its source. The metamodels say which
 * properties do that. The function looks up each property only once, because a change can have thousands of statements.
 */
function leadingCheck(store: ObservableRdfStore): (quad: Quad) => boolean {
  const known = new Map<string, boolean>();
  return ({ predicate: { value } }) => {
    const leads = known.get(value) ?? isQualifiedPredicate(store, value);
    known.set(value, leads);
    return leads;
  };
}

/** Returns a key for the property that a statement gives a value: its subject, its property and the language of the value. */
const propertyKey = ({ subject, predicate, object }: Quad): string => `${subject.value} ${predicate.value} ${languageOf(object)}`;

/** Returns the statements of a list that are not in another list. One that is there more often than in the other list stays. */
function without(quads: readonly Quad[], others: readonly Quad[]): Quad[] {
  const count = new Map<string, number>();
  for (const key of others.map(quadKey)) count.set(key, (count.get(key) ?? 0) + 1);
  return quads.filter((quad) => {
    const key = quadKey(quad);
    const left = count.get(key) ?? 0;
    if (left > 0) count.set(key, left - 1);
    return left === 0;
  });
}

/** The properties that hold the last edit of something: the editing activity, which names the person, and the date. */
const { wasGeneratedBy: WAS_GENERATED_BY, generatedAtTime: GENERATED_AT_TIME } = PROVENANCE_TERMS;

/**
 * Returns the editing activities that a change began and in which something else has been edited since, with the people
 * and programs that they name. They stay, so that those edits still say who made them. `own` holds the keys of the
 * change's own statements.
 */
function activitiesInUse(store: ObservableRdfStore, added: readonly Quad[], own: ReadonlySet<string>): Set<string> {
  const begun = provenanceSubjects(added);
  const isNamed = (iri: string) => store.getQuads(null, null, nn(iri), MODEL).some((quad) => !own.has(quadKey(quad)));
  const inUse = new Set([...begun].filter(isNamed));
  // The loop also goes through what it adds.
  for (const iri of inUse) {
    for (const { object } of about(store, iri)) if (begun.has(object.value)) inUse.add(object.value);
  }
  return inUse;
}

/** Returns statements by the IRI of their subject. */
function bySubject(quads: readonly Quad[]): Map<string, Quad[]> {
  const subjects = new Map<string, Quad[]>();
  for (const quad of quads) {
    const found = subjects.get(quad.subject.value);
    if (found) found.push(quad);
    else subjects.set(quad.subject.value, [quad]);
  }
  return subjects;
}

/** The properties that lead to a part: from a line to its name and its route, and from each step of a list to the next. */
const LEADS_TO_PART = new Set<string>([IRI.visLabel, IRI.points, IRI.rdfRest]);

/** Checks whether a statement says that something is a point of a route. */
const isPoint = ({ predicate, object }: Quad): boolean => predicate.value === IRI.rdfType && object.value === IRI.Point;

/**
 * Returns the parts that statements lead to: the name of a line, and the steps and points of its route. An item of a list
 * is a part only if it is a point, because the lists in a model's own definitions can name things that stand on their own.
 */
function partsIn(quads: readonly Quad[], statementsOf: (subject: string) => readonly Quad[]): string[] {
  const leadsToPart = ({ predicate, object }: Quad): boolean =>
    predicate.value === IRI.rdfFirst ? statementsOf(object.value).some(isPoint) : LEADS_TO_PART.has(predicate.value);
  return quads.filter(leadsToPart).map(({ object }) => object.value);
}

/** Returns the subjects together with their parts. */
function withParts(subjects: Iterable<string>, statementsOf: (subject: string) => readonly Quad[]): Set<string> {
  const all = new Set(subjects);
  // The loop also goes through the parts that it adds, so it follows a route to its end.
  for (const subject of all) {
    for (const part of partsIn(statementsOf(subject), statementsOf)) all.add(part);
  }
  return all;
}

/** Properties with one value in la-gram's models that no metamodel limits: the activity of the last edit, and the triple that a relationship stands for. */
const ALSO_ONE = new Set<string>([WAS_GENERATED_BY, IRI.reifies]);

/**
 * Returns the values that a statement's property has now, if it can have only one, or only one in each language. Returns
 * nothing for a property that can have several.
 */
function valuesNow(store: ObservableRdfStore, { subject, predicate, object }: Quad): Quad[] {
  const limits = valueLimits.get(store)?.() ?? SingleValued.builtIn();
  const alsoOne = ALSO_ONE.has(predicate.value);
  if (!alsoOne && !limits.mayLimit(predicate.value)) return [];
  const values = store.getQuads(subject as NamedNode, predicate as NamedNode, null, MODEL);
  if (values.length === 0) return [];
  const types = () => store.getQuads(subject as NamedNode, T.rdfType, null, MODEL).map((type) => type.object.value);
  const limit = alsoOne ? 'one' : limits.limitOf(predicate.value, types);
  if (!limit) return [];
  return values.filter((value) => limit !== 'one-per-language' || languageOf(value.object) === languageOf(object));
}
