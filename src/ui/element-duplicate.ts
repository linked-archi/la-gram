/**
 * A duplicate of an element, as the model tree's *Duplicate* makes it (Req 10.27, key design decision 79): another
 * element that says of itself what the original says — its types, its names with " (copy)" after them, its
 * definitions, its properties and custom properties, its names and pictures for each presentation — and nothing that
 * places, files, relates or identifies the original: not its model (the copy is made in it), its views, its folder
 * (the caller files the copy there, as a new element is filed), its relationships, its provenance, nor an identifier
 * a source gave it.
 *
 * What the element owns — a part named under it (DD-41: `{element}/property/{digest}`, `{element}/picture`,
 * `{element}/name/{hash}`, a nested resource) — is copied as the copy's own, named under the copy; what the element
 * links to that is not its own — another concept, a published picture — the copy links to as well.
 */

import type { BlankNode, NamedNode, Quad, Term } from '@rdfjs/types';
import { DataFactory } from 'n3';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { partIri, uuid } from '@linked.archi/kernel/rdf-engine/iri.js';
import { IDENTIFYING_PREDICATES, IRI, T, nn, quadKey, triple, tripleTerm } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';
import {
  AMOUNT_CURRENCY,
  CUSTOM_PROPERTY,
  PAIR_NAME,
  PAIR_PROPERTY_ID,
  PAIR_VALUE,
  customPropertiesOf,
  customPropertyIri,
  customPropertyValueIri,
  isCustomPropertyValuePart,
} from '@linked.archi/kernel/model-manager/custom-properties.js';

const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/** What a copy's names say after the original's. */
export const COPY_SUFFIX = ' (copy)';

/** Written for the copy by whoever makes it, or never the copy's: its model, its views, its folder, its stamps. */
const NOT_COPIED: ReadonlySet<string> = new Set([
  IRI.inModel,
  IRI.inView,
  IRI.dctermsIsPartOf,
  IRI.dctermsCreated,
  IRI.dctermsModified,
]);

const SCHEMA_DESCRIPTION = NAMESPACES.schema + 'description';

/** Whether `iri` is a part of `owner`, named under it as la-gram and the converters name parts (DD-41), either way. */
function isNamedUnder(owner: string, iri: string): boolean {
  return iri.startsWith(`${owner}/`) || iri.startsWith(`${owner}-`);
}

/**
 * Whether an element's statement relates it rather than says something of it: the way to a relationship it is the
 * source of (a qualified predicate), the triple of a relationship type — read either way, where a type's form has a
 * declared inverse (Req 4.22) — or a triple a relationship reifies.
 */
function relates(store: RdfStore, q: Quad, sourceOf: ReadonlySet<string>): boolean {
  const predicate = q.predicate.value;
  if (q.object.termType === 'NamedNode' && sourceOf.has(q.object.value)) return true;
  if (isQualifiedPredicate(store, predicate)) return true;
  const p = nn(predicate);
  if (store.getQuads(null, T.unqualifiedForm, p).length > 0) return true;
  const inverses = [...store.getQuads(p, T.inverseOf, null), ...store.getQuads(null, T.inverseOf, p)].map((i) =>
    i.subject.value === predicate ? i.object : i.subject,
  );
  if (inverses.some((inverse) => store.getQuads(null, T.unqualifiedForm, inverse as NamedNode).length > 0)) return true;
  return store.getQuads(null, T.reifies, tripleTerm(q.subject, q.predicate, q.object) as NamedNode, MODEL_GRAPH).length > 0;
}

/** A literal with `suffix` after its text, in its language or of its datatype. */
function suffixed(literal: Term, suffix: string): Term {
  const { language, datatype } = literal as unknown as { language?: string; datatype?: NamedNode };
  return DataFactory.literal(`${literal.value}${suffix}`, language || datatype) as unknown as Term;
}

/** The text of a resource's first value of `predicate`, when it has one. */
function textOf(store: RdfStore, subject: string, predicate: string): string | undefined {
  return store.getQuads(nn(subject), nn(predicate), null, MODEL_GRAPH)[0]?.object.value;
}

/**
 * The quads that make `copyIri` a duplicate of the element `iri` (see the module's comment), to add to the store
 * with the copy made in the model (`ElementManager.createElement`, which gives it its model) and filed in the
 * original's folder.
 */
export function elementCopyQuads(store: RdfStore, iri: string, copyIri: string, suffix = COPY_SUFFIX): Quad[] {
  const original = nn(iri);
  const copy = nn(copyIri);
  const own = store.getQuads(original, null, null, MODEL_GRAPH);
  const sourceOf = new Set(store.getQuads(null, T.source, original, MODEL_GRAPH).map((q) => q.subject.value));
  // A part is the original's own: named under it, and no concept of the model itself.
  const isPart = (term: Term): boolean =>
    term.termType === 'NamedNode' && isNamedUnder(iri, term.value) && store.getQuads(term as NamedNode, T.inModel, null, MODEL_GRAPH).length === 0;

  // The copy's name for each part of the original: a custom property's pair named as the converters name a pair on
  // the copy, saying the same (`customPropertyIri`); any other part, the same name under the copy.
  const renamed = new Map<string, Term>();
  const taken = new Set<string>();
  const pairs = new Map(customPropertiesOf(store, iri).map((p) => [p.iri, p]));
  const pairName = (pair: string): string => {
    const said = [textOf(store, pair, PAIR_NAME), textOf(store, pair, PAIR_PROPERTY_ID), textOf(store, pair, SCHEMA_DESCRIPTION)] as const;
    const named = (owner: string, value?: { value: string; language?: string }) =>
      customPropertyIri(owner, said[0], value?.value, said[1], said[2], value?.language);
    // A pair of several values is named by one of them (the kernel's KD-42), with its language (KD-39): the copy's by
    // the same one, else — the original's named another way, an edited one's — by the first it is read with.
    const values = pairs.get(pair)?.values ?? [];
    const name = named(copyIri, values.find((value) => named(iri, value) === pair) ?? values[0]);
    return taken.has(name) ? partIri(copyIri, 'property', uuid()) : name;
  };
  /**
   * The copy's name for the part of a pair that holds an amount in a currency (the kernel's KD-43): named under the
   * copy's pair by what it says, as the original's is under its own.
   */
  const amountName = (pair: string, part: NamedNode): Term => {
    let name = renamed.get(part.value);
    if (!name) {
      const copyPair = renamed.get(pair)?.value ?? pair;
      const value = customPropertyValueIri(copyPair, textOf(store, part.value, PAIR_VALUE) ?? '', textOf(store, part.value, AMOUNT_CURRENCY) ?? '');
      taken.add(value);
      renamed.set(part.value, (name = nn(value)));
    }
    return name;
  };
  const blanks = new Map<string, BlankNode>();
  const rename = (term: Term, predicate?: string): Term => {
    if (term.termType === 'BlankNode') {
      let blank = blanks.get(term.value);
      if (!blank) blanks.set(term.value, (blank = DataFactory.blankNode() as unknown as BlankNode));
      return blank;
    }
    if (term.termType !== 'NamedNode') return term;
    if (term.value === iri) return copy;
    if (!isPart(term)) return term;
    let name = renamed.get(term.value);
    if (!name) {
      const value = predicate === CUSTOM_PROPERTY ? pairName(term.value) : `${copyIri}${term.value.slice(iri.length)}`;
      taken.add(value);
      renamed.set(term.value, (name = nn(value)));
    }
    return name;
  };

  const out = new Map<string, Quad>();
  const add = (q: Quad): void => void out.set(quadKey(q), q);
  // Its names: each `skos:prefLabel` — else each `rdfs:label`, which it is named by then — with the suffix.
  const named = own.some((q) => q.predicate.value === IRI.prefLabel) ? IRI.prefLabel : IRI.rdfsLabel;
  const parts: Term[] = [];
  for (const q of own) {
    const predicate = q.predicate.value;
    if (NOT_COPIED.has(predicate) || IDENTIFYING_PREDICATES.has(predicate) || predicate.startsWith(NAMESPACES.prov)) continue;
    if (relates(store, q, sourceOf)) continue;
    const object = predicate === named && q.object.termType === 'Literal' ? suffixed(q.object, suffix) : rename(q.object, predicate);
    add(triple(copy, q.predicate, object));
    if (q.object.termType === 'BlankNode' || isPart(q.object)) parts.push(q.object);
  }

  // Each part copied, with the parts it holds; a name for a presentation (SKOS-XL) with the suffix too.
  const seen = new Set<string>();
  while (parts.length > 0) {
    const part = parts.shift()!;
    const key = `${part.termType}:${part.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const q of store.getQuads(part as NamedNode, null, null, MODEL_GRAPH)) {
      const literalForm = q.predicate.value === IRI.skosxlLiteralForm && q.object.termType === 'Literal';
      const amount = q.predicate.value === PAIR_VALUE && isCustomPropertyValuePart(part.value, q.object);
      const object = literalForm ? suffixed(q.object, suffix) : amount ? amountName(part.value, q.object as NamedNode) : rename(q.object, q.predicate.value);
      add(triple(rename(part), q.predicate, object));
      if (q.object.termType === 'BlankNode' || isPart(q.object)) parts.push(q.object);
    }
  }
  return [...out.values()];
}
