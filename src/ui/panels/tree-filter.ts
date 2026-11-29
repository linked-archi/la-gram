/**
 * The model tree's filter (Req 10.9, 10.18–10.21): the words typed, where they are looked for, and the conditions
 * every concept shown meets — of a type ticked, in no view, with findings, with or without a property's value.
 *
 * What the conditions read of the model beyond the tree's rows — the types a type is a kind of, the concepts some view
 * holds, the findings, the concepts' properties — the host gives ({@link TreeFilterFacts}): a panel does not read the
 * store.
 */

import { NAMESPACES } from '@linked-archi/kernel/rdf-engine/namespaces.js';
import type { TreeNode } from './model-explorer.js';

/** Where the words typed are looked for. */
export type LookIn = 'names' | 'types' | 'iris' | 'definitions' | 'values';

/** The places the words are looked for, as *Filter options* lists them — each with its word in the box's placeholder. */
export const LOOK_IN: ReadonlyArray<{ id: LookIn; label: string; word: string }> = [
  { id: 'names', label: 'Names', word: 'name' },
  { id: 'types', label: 'Types and folders', word: 'type' },
  { id: 'iris', label: 'IRIs', word: 'IRI' },
  { id: 'definitions', label: 'Definitions', word: 'definition' },
  { id: 'values', label: 'Property values', word: 'property value' },
];

/** Where the words are looked for until another choice is made: names, types and folders, IRIs. */
export const DEFAULT_LOOK_IN: ReadonlySet<LookIn> = new Set<LookIn>(['names', 'types', 'iris']);

/** The box's placeholder, naming where the words are looked for: *Filter by name, type or IRI…*. */
export function filterPlaceholder(lookIn: ReadonlySet<LookIn>): string {
  const words = LOOK_IN.filter((place) => lookIn.has(place.id)).map((place) => place.word);
  if (words.length === 0) return 'Filter…';
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
  return `Filter by ${list}…`;
}

/** What a property condition asks of a concept's values. */
export type PropertyTest = 'any' | 'is' | 'contains' | 'none';

/** The tests, as *Filter options* offers them. */
export const PROPERTY_TESTS: ReadonlyArray<{ id: PropertyTest; label: string }> = [
  { id: 'any', label: 'has a value' },
  { id: 'is', label: 'is' },
  { id: 'contains', label: 'contains' },
  { id: 'none', label: 'has no value' },
];

/** A condition on a property: a concept shown has a value of it, that value, a value holding the words, or none. */
export interface PropertyCondition {
  /** The property's key in the {@link ConceptPropertyIndex}; empty until one is chosen. */
  property: string;
  test: PropertyTest;
  /** For `is`, the value — a text, or a link's IRI; for `contains`, the words. */
  value?: string;
}

/** What every concept the tree shows meets, besides holding the words typed (Req 10.19–10.20). */
export interface TreeConditions {
  /**
   * Of one of these types — or a kind of one ({@link TreeFilterFacts.kindsOf}): element, relationship and unclassified
   * types by IRI, views by their kind ({@link VIEW_KINDS}). None: of any type.
   */
  types?: readonly string[];
  /** An element or a relationship no view holds. */
  inNoView?: boolean;
  /** A concept the Validation tab has a finding for. */
  withFindings?: boolean;
  /** Each holds. */
  properties?: readonly PropertyCondition[];
}

/** The kinds of view, as *Show only* lists them, by their key among the types ticked. */
export const VIEW_KINDS: ReadonlyArray<{ key: string; label: string; detail: string }> = [
  { key: 'view:diagram', label: 'Diagram views', detail: 'diagram' },
  { key: 'view:catalog', label: 'Catalog views', detail: 'catalog' },
  { key: 'view:matrix', label: 'Matrix views', detail: 'matrix' },
];

/** A view row's key among the types ticked: its kind's. */
export function viewKindKey(node: TreeNode): string {
  return `view:${node.detail ?? 'diagram'}`;
}

/** One of a concept's values for a property: a text as written, or a link's IRI with what it links to's name. */
export interface PropertyValue {
  value: string;
  label: string;
}

/** A property the model's concepts have, with the values they have of it. */
export interface PropertyInUse {
  /** Its key: the property's IRI, or a custom property's {@link customPropertyKey}. */
  key: string;
  /** Its name, as the Properties tab names it. */
  label: string;
  /** The property's IRI — a custom property's `schema:additionalProperty` — said on hover. */
  iri: string;
  /** A custom property's name, as written. */
  customName?: string;
  /** How many of the concepts have it. */
  count: number;
  /** Their values — the most used first, then by name — at most {@link MAX_VALUES_LISTED}. */
  values: ReadonlyArray<PropertyValue & { count: number }>;
}

/** The most values a property's *is* lists: the rest are found with *contains*. */
export const MAX_VALUES_LISTED = 50;

/** A custom property's key: its `schema:additionalProperty` pairs, by their name. */
export function customPropertyKey(name: string): string {
  return `${NAMESPACES.schema}additionalProperty ${name}`;
}

/** The concepts' properties, as the Properties tab lists them, and the properties the model's concepts have. */
export interface ConceptPropertyIndex {
  /** Every property some concept has, by name — with Name and Definition, which every concept may have. */
  properties: readonly PropertyInUse[];
  /** A concept's values, by property key; none when it has no property. */
  valuesOf(iri: string): ReadonlyMap<string, readonly PropertyValue[]> | undefined;
}

/** What the conditions — and the words, in definitions and property values — read of the model, the host's. */
export interface TreeFilterFacts {
  /** A type and the types it is a kind of: what a type ticked keeps. Without it, a type keeps its own concepts. */
  kindsOf?(typeIri: string): readonly string[];
  /** The elements and relationships some view holds. */
  inViews?: ReadonlySet<string>;
  /** The concepts with findings. */
  findings?: ReadonlySet<string>;
  /** The concepts' properties. */
  properties?: ConceptPropertyIndex;
}

/** The filter: where the words are looked for, the conditions, and what they read. */
export interface TreeFilter {
  /** Where the words are looked for: {@link DEFAULT_LOOK_IN} when not said. */
  lookIn?: ReadonlySet<LookIn>;
  conditions?: TreeConditions;
  facts?: TreeFilterFacts;
}

const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';

/** The words of a text, in lower case. */
function wordsOf(text: string | undefined): string[] {
  return (text ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** The fragment after `#`, or the last path segment. */
function lastPart(iri: string): string {
  const hash = iri.lastIndexOf('#');
  if (hash !== -1) return iri.slice(hash + 1);
  const slash = iri.lastIndexOf('/');
  return slash !== -1 ? iri.slice(slash + 1) : iri;
}

/** Whether a property condition says what to look for: a property chosen and, for *is* and *contains*, a value. */
export function isComplete(condition: PropertyCondition): boolean {
  if (!condition.property) return false;
  return condition.test === 'any' || condition.test === 'none' || (condition.value ?? '').trim() !== '';
}

/** The conditions that narrow the tree — the property conditions said in full — or none when nothing does. */
export function activeConditions(conditions: TreeConditions | undefined): Required<TreeConditions> | undefined {
  if (!conditions) return undefined;
  const properties = (conditions.properties ?? []).filter(isComplete);
  const types = conditions.types ?? [];
  if (types.length === 0 && !conditions.inNoView && !conditions.withFindings && properties.length === 0) return undefined;
  return { types, inNoView: conditions.inNoView === true, withFindings: conditions.withFindings === true, properties };
}

/** Whether a concept's values meet a property condition. */
function holds(condition: PropertyCondition, values: ReadonlyMap<string, readonly PropertyValue[]> | undefined): boolean {
  const own = values?.get(condition.property) ?? [];
  switch (condition.test) {
    case 'any':
      return own.length > 0;
    case 'none':
      return own.length === 0;
    case 'is':
      return own.some((v) => v.value === condition.value);
    case 'contains': {
      const words = wordsOf(condition.value);
      return own.some((v) => {
        const text = v.label.toLowerCase();
        return words.every((word) => text.includes(word));
      });
    }
  }
}

/** The rows the conditions are about: concepts of the model's groups. */
const CONCEPT_KINDS: ReadonlySet<TreeNode['kind']> = new Set(['element', 'relationship', 'unclassified']);

/**
 * Keep the rows that hold every word typed and meet the conditions, with their ancestors (Req 10.9, 10.18–10.20).
 *
 * A word is looked for where {@link TreeFilter.lookIn} says: in the row's name; in its type, or the type or folder it
 * is in; in its IRI — the IRI's last part, after its last `/` or `#` (`web-shop`), so that a word of the model's
 * namespace does not find everything, or the whole IRI for a word with `/`, `#` or `:` in it, an IRI pasted; in its
 * definition; in its other properties' values. With no condition, a folder — a type's or the model's own — whose own
 * name holds every word keeps its whole subtree. A condition is met by a concept: of a type ticked or a kind of one,
 * in no view, with findings, its property conditions holding; the groups and folders are kept for what they hold.
 */
export function filterTree(nodes: TreeNode[], query: string, filter: TreeFilter = {}): TreeNode[] {
  const words = wordsOf(query);
  const conditions = activeConditions(filter.conditions);
  if (words.length === 0 && !conditions) return nodes;
  const lookIn = filter.lookIn ?? DEFAULT_LOOK_IN;
  const facts = filter.facts ?? {};
  const types = new Set(conditions?.types ?? []);
  const valuesOf = (node: TreeNode) => (node.iri ? facts.properties?.valuesOf(node.iri) : undefined);
  const anyValueHas = (values: readonly PropertyValue[] | undefined, word: string) =>
    values?.some((v) => v.label.toLowerCase().includes(word)) ?? false;

  const found = (word: string, node: TreeNode, above: string): boolean => {
    if (lookIn.has('types')) {
      if (above.includes(word) || (node.typeLabel ?? '').toLowerCase().includes(word)) return true;
      // A view's kind, a derivation's rule: what the row says beside its name.
      if ((node.detail ?? '').toLowerCase().includes(word)) return true;
    }
    if (lookIn.has('names') && node.label.toLowerCase().includes(word)) return true;
    if (lookIn.has('iris') && node.iri) {
      const iri = node.iri.toLowerCase();
      if (/[/#:]/.test(word) ? iri.includes(word) : lastPart(iri).includes(word)) return true;
    }
    if (lookIn.has('definitions') && anyValueHas(valuesOf(node)?.get(SKOS_DEFINITION), word)) return true;
    if (lookIn.has('values')) {
      for (const [key, values] of valuesOf(node) ?? []) {
        if (key !== SKOS_PREF_LABEL && key !== SKOS_DEFINITION && anyValueHas(values, word)) return true;
      }
    }
    return false;
  };

  const meets = (node: TreeNode): boolean => {
    if (!conditions) return true;
    if (!node.iri) return false;
    if (types.size > 0) {
      if (node.kind === 'view') {
        if (!types.has(viewKindKey(node))) return false;
      } else if (CONCEPT_KINDS.has(node.kind) && node.typeIri) {
        const kinds = facts.kindsOf?.(node.typeIri) ?? [node.typeIri];
        if (!kinds.some((type) => types.has(type))) return false;
      } else {
        return false;
      }
    }
    if (conditions.inNoView && (!CONCEPT_KINDS.has(node.kind) || facts.inViews?.has(node.iri))) return false;
    if (conditions.withFindings && !facts.findings?.has(node.iri)) return false;
    if (conditions.properties.length > 0) {
      const values = valuesOf(node);
      if (!conditions.properties.every((condition) => holds(condition, values))) return false;
    }
    return true;
  };

  const visit = (node: TreeNode, above: string): TreeNode | null => {
    if (node.kind === 'folder') {
      // A folder's name counts for what is in it: "service pay" reaches into Service.
      const within = lookIn.has('types') ? `${above}\n${node.label.toLowerCase()}` : above;
      if (!conditions && words.every((word) => within.includes(word))) return node;
      const children = node.children.map((c) => visit(c, within)).filter((c): c is TreeNode => c !== null);
      return children.length > 0 ? { ...node, children } : null;
    }
    const self = words.every((word) => found(word, node, above)) && meets(node);
    const children = node.children.map((c) => visit(c, above)).filter((c): c is TreeNode => c !== null);
    if (self || children.length > 0) return { ...node, children };
    return null;
  };
  return nodes.map((n) => visit(n, '')).filter((n): n is TreeNode => n !== null);
}

/** A condition shown under the filter, with × to take it away. */
export interface ConditionChip {
  /** `type:<key>`, `in-no-view`, `with-findings`, or `property:<index>` among the conditions'. */
  id: string;
  label: string;
}

/** What the chips name: types by their names, properties and their values by theirs. */
export interface ChipNames {
  typeLabel(key: string): string;
  propertyLabel(key: string): string;
  valueLabel(key: string, value: string): string;
}

/** A property condition in words: *Owner has no value*, *Owner is Shop team*, *Owner contains “team”*. */
export function propertyConditionLabel(condition: PropertyCondition, names: ChipNames): string {
  const property = names.propertyLabel(condition.property);
  switch (condition.test) {
    case 'any':
      return `${property} has a value`;
    case 'none':
      return `${property} has no value`;
    case 'is':
      return `${property} is ${names.valueLabel(condition.property, condition.value ?? '')}`;
    case 'contains':
      return `${property} contains “${(condition.value ?? '').trim()}”`;
  }
}

/** The chips of the conditions in force, in the order *Filter options* lists them. */
export function conditionChips(conditions: TreeConditions, names: ChipNames): ConditionChip[] {
  const chips: ConditionChip[] = [];
  if (conditions.inNoView) chips.push({ id: 'in-no-view', label: 'In no view' });
  if (conditions.withFindings) chips.push({ id: 'with-findings', label: 'With findings' });
  for (const key of conditions.types ?? []) chips.push({ id: `type:${key}`, label: names.typeLabel(key) });
  (conditions.properties ?? []).forEach((condition, index) => {
    if (isComplete(condition)) chips.push({ id: `property:${index}`, label: propertyConditionLabel(condition, names) });
  });
  return chips;
}

/** The conditions without the one a chip shows. */
export function withoutChip(conditions: TreeConditions, id: string): TreeConditions {
  if (id === 'in-no-view') return { ...conditions, inNoView: false };
  if (id === 'with-findings') return { ...conditions, withFindings: false };
  if (id.startsWith('type:')) {
    const key = id.slice('type:'.length);
    return { ...conditions, types: (conditions.types ?? []).filter((type) => type !== key) };
  }
  if (id.startsWith('property:')) {
    const index = Number(id.slice('property:'.length));
    return { ...conditions, properties: (conditions.properties ?? []).filter((_, i) => i !== index) };
  }
  return conditions;
}
