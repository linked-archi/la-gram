/**
 * What the model tree's filter reads of the store beyond the tree's rows (Req 10.19–10.20): the elements and
 * relationships some view holds, and each concept's properties as the Properties tab lists them — named as it names
 * them, a link by the name of what it links to, a custom property by its own name.
 *
 * Both are read in one go over the model, when a condition first needs them after the model changed: the tree asks
 * again only then (`ModelExplorer.refresh`).
 */

import type { NamedNode, Quad } from '@rdfjs/types';
import { DataFactory } from 'n3';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI, T, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { CUSTOM_PROPERTY, customPropertiesOf } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';
import { fieldName, type NameOf } from '@linked.archi/kernel/model-manager/field-names.js';
import { HIDDEN_FIELDS } from './panels/property-panel.js';
import {
  MAX_VALUES_LISTED,
  customPropertyKey,
  type ConceptPropertyIndex,
  type PropertyInUse,
  type PropertyValue,
} from './panels/tree-filter.js';

const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';

/** Not offered: a concept's type and model, which the tree shows otherwise, and what the Properties tab leaves out. */
const LEFT_OUT: ReadonlySet<string> = new Set([NAMESPACES.rdf + 'type', IRI.inModel, ...HIDDEN_FIELDS]);

/** The fragment after `#`, or the last path segment. */
function lastPart(iri: string): string {
  const hash = iri.lastIndexOf('#');
  if (hash !== -1) return iri.slice(hash + 1);
  const slash = iri.lastIndexOf('/');
  return slash !== -1 ? iri.slice(slash + 1) : iri;
}

/** The model's triples with this predicate. */
function stated(store: RdfStore, predicate: string): Quad[] {
  return store.getQuads(null, nn(predicate), null, DEFAULT_GRAPH);
}

/**
 * The elements and relationships some view holds (Req 10.19): a member of it (`arch:inView`) — a catalog's too — or
 * drawn in it, by a node or a line of the view; what the Properties tab's *Appears in views* lists a view for.
 */
export function conceptsInViews(store: RdfStore): Set<string> {
  const held = new Set<string>();
  for (const q of stated(store, IRI.inView)) held.add(q.subject.value);
  const drawing = new Set(stated(store, IRI.visView).map((q) => q.subject.value));
  for (const predicate of [IRI.archElement, IRI.archRelationship]) {
    for (const q of stated(store, predicate)) {
      if (drawing.has(q.subject.value)) held.add(q.object.value);
    }
  }
  return held;
}

/**
 * The properties of the concepts named, as the Properties tab lists them (Req 10.20), and the properties they have:
 * each value of a property the concept is the subject of, but for its type, its model, its provenance and what the
 * tab leaves out (`HIDDEN_FIELDS`), the way to each relationship it is the source of and the relationships stated
 * from it, which its Analysis tab lists; and its custom properties, each by its name. Name and Definition are offered
 * whoever has them, a concept without either being what a filter on them finds.
 */
export function readConceptProperties(store: RdfStore, concepts: ReadonlySet<string>, nameOf?: NameOf): ConceptPropertyIndex {
  const quads = modelQuads(store);
  const byConcept = new Map<string, Map<string, PropertyValue[]>>();
  const add = (concept: string, key: string, value: PropertyValue): void => {
    let own = byConcept.get(concept);
    if (!own) byConcept.set(concept, (own = new Map()));
    const values = own.get(key);
    if (!values) own.set(key, [value]);
    else if (!values.some((v) => v.value === value.value)) values.push(value);
  };
  // A relationship's source: what leads to it from there is no property of the source.
  const sources = new Map<string, string>();
  for (const q of quads) if (q.predicate.value === IRI.source) sources.set(q.subject.value, q.object.value);
  const cached = (test: (predicate: string) => boolean) => {
    const known = new Map<string, boolean>();
    return (predicate: string): boolean => {
      let answer = known.get(predicate);
      if (answer === undefined) known.set(predicate, (answer = test(predicate)));
      return answer;
    };
  };
  const leadsToRelationship = cached((predicate) => isQualifiedPredicate(store, predicate));
  const statesRelationship = cached((predicate) => store.getQuads(null, T.unqualifiedForm, nn(predicate)).length > 0);
  const owners = new Set<string>();
  for (const q of quads) {
    const subject = q.subject.value;
    if (!concepts.has(subject)) continue;
    const predicate = q.predicate.value;
    if (predicate === CUSTOM_PROPERTY) {
      owners.add(subject);
      continue;
    }
    if (LEFT_OUT.has(predicate) || predicate.startsWith(NAMESPACES.prov)) continue;
    if (q.object.termType === 'NamedNode') {
      const object = q.object.value;
      if (leadsToRelationship(predicate) || sources.get(object) === subject || statesRelationship(predicate)) continue;
      add(subject, predicate, { value: object, label: nameOf?.(object) ?? lastPart(object) });
    } else if (q.object.termType === 'Literal') {
      add(subject, predicate, { value: q.object.value, label: q.object.value });
    }
  }
  const customNames = new Map<string, string>();
  for (const owner of owners) {
    for (const pair of customPropertiesOf(store, owner)) {
      const key = customPropertyKey(pair.name);
      customNames.set(key, pair.name);
      // Each value the pair has (the kernel's KD-42); one with none, as saying nothing.
      for (const said of pair.values.length > 0 ? pair.values : [{ value: '' }]) add(owner, key, { value: said.value, label: said.value });
    }
  }

  const tally = new Map<string, { count: number; values: Map<string, PropertyValue & { count: number }> }>();
  for (const key of [SKOS_PREF_LABEL, SKOS_DEFINITION]) tally.set(key, { count: 0, values: new Map() });
  for (const own of byConcept.values()) {
    for (const [key, values] of own) {
      let entry = tally.get(key);
      if (!entry) tally.set(key, (entry = { count: 0, values: new Map() }));
      entry.count += 1;
      for (const value of values) {
        const counted = entry.values.get(value.value);
        if (counted) counted.count += 1;
        else entry.values.set(value.value, { ...value, count: 1 });
      }
    }
  }
  const properties: PropertyInUse[] = [...tally].map(([key, entry]) => {
    const customName = customNames.get(key);
    return {
      key,
      label: customName !== undefined ? customName || 'Unnamed property' : fieldName(key, undefined, nameOf),
      iri: customName !== undefined ? CUSTOM_PROPERTY : key,
      ...(customName !== undefined ? { customName } : {}),
      count: entry.count,
      values: [...entry.values.values()]
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label) || a.value.localeCompare(b.value))
        .slice(0, MAX_VALUES_LISTED),
    };
  });
  properties.sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  return { properties, valuesOf: (iri) => byConcept.get(iri) };
}
