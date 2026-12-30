/**
 * Reads the property shapes (SHACL) that hold for a concept. A property shape says what a property is called, which
 * datatype it takes, how many values it can have, and which values there are to choose from. The shapes come from the
 * loaded metamodels, and from the model where it holds shapes of its own.
 *
 * The Properties tab and the catalogs both read the shapes here, so that they call a property and its values by the same
 * names (Req 3.6, 12.5).
 */

import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { shapesOfModel } from '@linked.archi/kernel/rdf-engine/model-shapes.js';
import type { NameOf } from '@linked.archi/kernel/model-manager/field-names.js';
import { HIDDEN_FIELDS } from './concept-properties.js';

const RDF_TYPE = NAMESPACES.rdf + 'type';
const RDF_FIRST = NAMESPACES.rdf + 'first';
const RDF_REST = NAMESPACES.rdf + 'rest';
const RDF_NIL = NAMESPACES.rdf + 'nil';
const RDFS_SUBCLASS_OF = NAMESPACES.rdfs + 'subClassOf';

const SH_TARGET_CLASS = NAMESPACES.sh + 'targetClass';
const SH_TARGET_SUBJECTS_OF = NAMESPACES.sh + 'targetSubjectsOf';
const SH_PROPERTY = NAMESPACES.sh + 'property';
const SH_PATH = NAMESPACES.sh + 'path';
const SH_DATATYPE = NAMESPACES.sh + 'datatype';
const SH_MIN_COUNT = NAMESPACES.sh + 'minCount';
const SH_MAX_COUNT = NAMESPACES.sh + 'maxCount';
const SH_NAME = NAMESPACES.sh + 'name';
const SH_IN = NAMESPACES.sh + 'in';
const SH_CLASS = NAMESPACES.sh + 'class';
const SH_NODE_KIND = NAMESPACES.sh + 'nodeKind';
/** Node kinds that admit an IRI: a property so constrained takes links. */
const LINK_NODE_KINDS = new Set(['IRI', 'BlankNodeOrIRI', 'IRIOrLiteral'].map((k) => NAMESPACES.sh + k));

/** The core's class of what a model holds: its elements, relationships and views are under it. */
const MODEL_CONCEPT = NAMESPACES.arch + 'ModelConcept';

/** More individuals than a vocabulary's list of values has: data, picked from the model as any link is. */
const MAX_VALUE_CHOICES = 50;

/**
 * Links made elsewhere, neither removed nor chosen in the panel: the model a concept is in, a relationship's ends (on
 * the canvas), a view's viewpoint (the toolbar's *Viewpoint*) and a model's metamodels (*Metamodels*). *Add a
 * property…* never offers them either (the kernel's property catalog).
 */
export const MADE_ELSEWHERE: ReadonlySet<string> = new Set([
  NAMESPACES.arch + 'inModel',
  NAMESPACES.arch + 'source',
  NAMESPACES.arch + 'target',
  NAMESPACES.arch + 'viewConformsToViewpoint',
  NAMESPACES.arch + 'modelConformsToMetamodel',
  NAMESPACES.arch + 'conformsToMetamodel',
]);

/** SHACL property constraint extracted from a shapes graph. */
export interface ShaclPropertyShape {
  path: string;
  name?: string;
  datatype?: string;
  minCount?: number;
  maxCount?: number;
  /** The allowed values (`sh:in`), in list order. */
  in?: Array<{ value: string; isIri: boolean }>;
  /** Its values are resources (`sh:class`, or a `sh:nodeKind` that admits IRIs). */
  links?: boolean;
  /** The class its values are of (`sh:class`): where that class is a vocabulary's, its individuals are the choice. */
  valueClass?: string;
}

/** One allowed value of a property (`sh:in`). */
export interface PropertyChoice {
  value: string;
  label: string;
  isIri: boolean;
}

/** What has been read from a shapes graph. */
interface ShapesRead {
  /** The property shapes for each type that was asked for. */
  byType: Map<string, ShaclPropertyShape[]>;
  /** The shapes that hold for whatever has a property (`sh:targetSubjectsOf`), each for that property alone. */
  held: ShaclPropertyShape[];
}

/** What has been read, by shapes graph, because a graph has the shapes of all loaded metamodels and seldom changes. */
const shapesRead = new WeakMap<Quad[], ShapesRead>();

function readingOf(shapesGraph: Quad[]): ShapesRead {
  let read = shapesRead.get(shapesGraph);
  if (!read) {
    const targets = shapesGraph.filter((q) => q.predicate.value === SH_TARGET_SUBJECTS_OF);
    const bySubject = targets.length > 0 ? bySubjectOf(shapesGraph) : new Map<string, Quad[]>();
    const held = targets.flatMap((q) => propertyShapesOf(bySubject, q.subject.value).filter((shape) => shape.path === q.object.value));
    shapesRead.set(shapesGraph, (read = { byType: new Map(), held }));
  }
  return read;
}

/**
 * Returns a function that gives the property shapes for a concept of some types. `loaded` has the statements of the
 * loaded metamodels' shapes documents.
 *
 * If several shapes describe one property, the last one counts. The shapes for whatever has a property, such as the
 * core's for `arch:approvalState`, come first. Those of the concept's types follow: for each type the loaded
 * metamodels', and then the model's own.
 *
 * The function reads the model once. Make a new one after the model has changed.
 */
export function propertyShapes(
  store: RdfStore,
  loaded: Quad[] | undefined,
  nameOf?: NameOf,
): (types: readonly string[]) => ShaclPropertyShape[] {
  const read = loaded ? readingOf(loaded) : undefined;
  const shapesFor = (type: string): ShaclPropertyShape[] => {
    if (!loaded || !read) return [];
    let shapes = read.byType.get(type);
    if (!shapes) read.byType.set(type, (shapes = extractShaclShapes(loaded, type)));
    return shapes;
  };

  let own: Quad[] | undefined;
  const members = new Map<string, Array<{ value: string; isIri: boolean }>>();
  /**
   * A shape whose values are of a class with individuals of its own — core's approval states, a lifecycle's stages —
   * with those individuals as its choices, as a list (`sh:in`) gives them: those the loaded documents and the model
   * declare, by name. Not for a class of what a model holds (under `arch:ModelConcept`), whose values are picked from
   * the model, nor for a link made elsewhere ({@link MADE_ELSEWHERE}). The class is open (core's DD-23): a value
   * outside the list is kept, and shown as it is.
   */
  const withChoices = (shape: ShaclPropertyShape): ShaclPropertyShape => {
    const { valueClass } = shape;
    if (shape.in || !valueClass || MADE_ELSEWHERE.has(shape.path) || HIDDEN_FIELDS.has(shape.path)) return shape;
    let choices = members.get(valueClass);
    if (!choices) {
      choices = isConceptClass(store, valueClass) ? [] : individualsOf(store, valueClass, nameOf).map((value) => ({ value, isIri: true }));
      members.set(valueClass, choices);
    }
    return choices.length > 0 ? { ...shape, in: choices } : shape;
  };

  return (types) => {
    const ofModel = types.length > 0 ? (own ??= modelShapes(store)) : [];
    return [
      ...(read?.held ?? []),
      ...types.flatMap((type) => [...shapesFor(type), ...(ofModel.length > 0 ? extractShaclShapes(ofModel, type) : [])]),
    ].map(withChoices);
  };
}

/**
 * The shapes the model holds of its own: a profile kept with it says what its attributes take in a shape in the
 * model's graph, as a metamodel says it in a shapes document. As the kernel finds them (its KReq 6.8, KD-36): never
 * what the model says of a shape a loaded document describes.
 */
function modelShapes(store: RdfStore): Quad[] {
  const model = DataFactory.defaultGraph() as unknown as NamedNode;
  return shapesOfModel(
    (s, p, o) => store.getQuads(s as NamedNode | null, p as NamedNode | null, o as NamedNode | null, model),
    (node) => store.getQuads(node as NamedNode).some((q) => q.graph.termType !== 'DefaultGraph'),
  ).quads;
}

/** Whether `cls` is a class of what a model holds: under core's `arch:ModelConcept`, as any graph in the store says. */
function isConceptClass(store: RdfStore, cls: string): boolean {
  const seen = new Set<string>();
  const queue = [cls];
  while (queue.length > 0) {
    const c = queue.shift()!;
    if (c === MODEL_CONCEPT) return true;
    if (seen.has(c)) continue;
    seen.add(c);
    const above = store.getQuads({ value: c, termType: 'NamedNode' } as NamedNode, { value: RDFS_SUBCLASS_OF, termType: 'NamedNode' } as NamedNode);
    for (const q of above) if (q.object.termType === 'NamedNode') queue.push(q.object.value);
  }
  return false;
}

/**
 * The individuals of `cls` the store holds — a loaded document's, the model's own — each once, by name; none where
 * there are more than {@link MAX_VALUE_CHOICES}.
 */
function individualsOf(store: RdfStore, cls: string, nameOf?: NameOf): string[] {
  const typed = store.getQuads(null, { value: RDF_TYPE, termType: 'NamedNode' } as NamedNode, { value: cls, termType: 'NamedNode' } as NamedNode);
  const iris = [...new Set(typed.filter((q) => q.subject.termType === 'NamedNode').map((q) => q.subject.value))];
  if (iris.length > MAX_VALUE_CHOICES) return [];
  return iris.sort((a, b) => choiceLabel(a, true, nameOf).localeCompare(choiceLabel(b, true, nameOf)) || a.localeCompare(b));
}

/** The members of an RDF list, from its head node, by the statements of each cell. */
function listMembers(bySubject: Map<string, Quad[]>, head: string): Quad['object'][] {
  const members: Quad['object'][] = [];
  const seen = new Set<string>();
  let node = head;
  while (node !== RDF_NIL && !seen.has(node)) {
    seen.add(node);
    const cell = bySubject.get(node) ?? [];
    const first = cell.find((q) => q.predicate.value === RDF_FIRST);
    if (!first) break;
    members.push(first.object);
    node = cell.find((q) => q.predicate.value === RDF_REST)?.object.value ?? RDF_NIL;
  }
  return members;
}

/**
 * Extracts SHACL property shapes relevant to a given RDF type from a shapes graph.
 * Looks for sh:NodeShape with sh:targetClass matching the type, then reads sh:property entries.
 */
export function extractShaclShapes(
  shapesQuads: Quad[],
  typeIri: string,
): ShaclPropertyShape[] {
  const shapes: ShaclPropertyShape[] = [];

  // Find node shapes targeting this class
  const targetClassQuads = shapesQuads.filter(
    (q) => q.predicate.value === SH_TARGET_CLASS && q.object.value === typeIri,
  );

  if (targetClassQuads.length === 0) return shapes;
  const bySubject = bySubjectOf(shapesQuads);
  for (const tcQuad of targetClassQuads) shapes.push(...propertyShapesOf(bySubject, tcQuad.subject.value));

  return shapes;
}

/**
 * The property shapes of the node shapes that apply to whatever has `predicate` (`sh:targetSubjectsOf`): core's
 * `arch:approvalState`, Architecture Processes' `ap:atLifecycleStage`, whose shapes hold for a concept of any type.
 */
export function extractSubjectShapes(shapesQuads: Quad[], predicate: string): ShaclPropertyShape[] {
  const targets = shapesQuads.filter((q) => q.predicate.value === SH_TARGET_SUBJECTS_OF && q.object.value === predicate);
  if (targets.length === 0) return [];
  const bySubject = bySubjectOf(shapesQuads);
  return targets.flatMap((q) => propertyShapesOf(bySubject, q.subject.value));
}

/** A shapes graph's statements by their subject, in their order: read once, not once a shape. */
function bySubjectOf(quads: Quad[]): Map<string, Quad[]> {
  const bySubject = new Map<string, Quad[]>();
  for (const q of quads) {
    const of = bySubject.get(q.subject.value);
    if (of) of.push(q);
    else bySubject.set(q.subject.value, [q]);
  }
  return bySubject;
}

/** The property shapes (`sh:property`) of a node shape, with what the panel reads of each. */
function propertyShapesOf(bySubject: Map<string, Quad[]>, shapeNode: string): ShaclPropertyShape[] {
  const shapes: ShaclPropertyShape[] = [];
  const propLinks = (bySubject.get(shapeNode) ?? []).filter((q) => q.predicate.value === SH_PROPERTY);

  for (const propLink of propLinks) {
    const propNode = propLink.object.value;
    const propQuads = bySubject.get(propNode) ?? [];

    const shape: ShaclPropertyShape = {
      path: propQuads.find((q) => q.predicate.value === SH_PATH)?.object.value ?? '',
    };

    const nameQ = propQuads.find((q) => q.predicate.value === SH_NAME);
    if (nameQ) shape.name = nameQ.object.value;

    const dtQ = propQuads.find((q) => q.predicate.value === SH_DATATYPE);
    if (dtQ) shape.datatype = dtQ.object.value;

    const minQ = propQuads.find((q) => q.predicate.value === SH_MIN_COUNT);
    if (minQ) shape.minCount = parseInt(minQ.object.value, 10);

    const maxQ = propQuads.find((q) => q.predicate.value === SH_MAX_COUNT);
    if (maxQ) shape.maxCount = parseInt(maxQ.object.value, 10);

    const inQ = propQuads.find((q) => q.predicate.value === SH_IN);
    if (inQ) {
      shape.in = listMembers(bySubject, inQ.object.value).map((term) => ({
        value: term.value,
        isIri: term.termType === 'NamedNode',
      }));
    }

    if (propQuads.some((q) => q.predicate.value === SH_CLASS || (q.predicate.value === SH_NODE_KIND && LINK_NODE_KINDS.has(q.object.value)))) {
      shape.links = true;
    }
    const classQ = propQuads.find((q) => q.predicate.value === SH_CLASS && q.object.termType === 'NamedNode');
    if (classQ) shape.valueClass = classQ.object.value;

    if (shape.path) shapes.push(shape);
  }
  return shapes;
}

/**
 * An allowed value's label: its name in the loaded data — reference data names
 * its values — else its local name in words (`SinglePageApp` → `Single Page App`).
 */
export function choiceLabel(value: string, isIri: boolean, nameOf?: NameOf): string {
  if (!isIri) return value;
  const named = nameOf?.(value);
  if (named) return named;
  return iriLabel(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

/** The choice a shape's `sh:in` gives, labelled. */
export function choicesOf(shape: ShaclPropertyShape | undefined, nameOf?: NameOf): PropertyChoice[] | undefined {
  if (!shape?.in || shape.in.length === 0) return undefined;
  return shape.in.map((member) => ({ ...member, label: choiceLabel(member.value, member.isIri, nameOf) }));
}

/**
 * Derives a short human-readable label from a full IRI.
 * Uses the fragment after `#` or the last path segment.
 */
function iriLabel(iri: string): string {
  const hashIdx = iri.lastIndexOf('#');
  if (hashIdx !== -1) return iri.slice(hashIdx + 1);
  const slashIdx = iri.lastIndexOf('/');
  if (slashIdx !== -1) return iri.slice(slashIdx + 1);
  return iri;
}
