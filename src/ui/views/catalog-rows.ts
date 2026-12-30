/**
 * What a catalog lists, read from the model: a table for each type, with a column for each property that the type's
 * elements have, and a row for each element (Req 12.5).
 *
 * The catalog shows these tables (`catalog-view.ts`), and *Export CSV…* writes them to a file
 * (`src/csv/catalog-table.ts`, Req 12.8). Both read them here, so that the file has the elements, the values and the
 * headings of the table on the screen. *Import CSV…* compares a file with what is read here (`src/csv/import-plan.ts`,
 * Req 12.9).
 */

import type { Quad, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { selectLocalizedLiteral } from '@linked.archi/kernel/rdf-engine/localized-text.js';
import { fieldName, type NameOf } from '@linked.archi/kernel/model-manager/field-names.js';
import {
  CUSTOM_PROPERTY,
  customPropertiesOf,
  type CustomProperty,
  type CustomPropertyValue,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import { isNoProperty, propertyStatements } from '../concept-properties.js';
import { choiceLabel, type ShaclPropertyShape } from '../property-shapes.js';
import { customPropertyKey } from '../panels/tree-filter.js';
import { viewMembers, type ClassesAbove } from './view-members.js';

const RDF_TYPE = NAMESPACES.rdf + 'type';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';

/** The properties whose columns come first, in this order. */
const FIRST_COLUMNS: readonly string[] = [SKOS_PREF_LABEL, SKOS_DEFINITION];

/**
 * The headings that mean the same in every catalog and in every exported file, in lower case. Each has the property that
 * it stands for. *IRI* and *Type* stand for none: an exported file has the element's IRI and its type under them.
 */
const RESERVED_HEADINGS: ReadonlyMap<string, string | undefined> = new Map([
  ['iri', undefined],
  ['type', undefined],
  ['name', SKOS_PREF_LABEL],
  ['definition', SKOS_DEFINITION],
  ['identifier', NAMESPACES.dcterms + 'identifier'],
]);

/** The heading of the custom properties that have no name. */
const UNNAMED = 'Unnamed property';

/** What a custom property's heading has after the name if the name alone could be read as another column. */
export const CUSTOM_ADDITION = ' (custom property)';

/** A custom property's value in a catalog's cell (Req 12.5): its pair, and what it says — nothing, for a pair with no value. */
export interface CatalogCustomValue {
  /** The pair's IRI. */
  pair: string;
  /** The value, as `customPropertiesOf` reads it: text, in its language, or an amount in its currency. */
  said?: CustomPropertyValue;
}

/** A single row in the catalog table. */
export interface CatalogRow {
  /** IRI of the element. */
  iri: string;
  /** Each column's values, by its predicate: every one the element has, by text (Req 12.6). */
  properties: Map<string, Term[]>;
  /**
   * Each custom property's values, by its column's predicate (`customPropertyKey`): every value of every pair of its
   * name the element has (Req 12.5). Read where the rows are given the element's custom properties, else empty.
   */
  custom: Map<string, CatalogCustomValue[]>;
}

/** Column definition for the catalog table. */
export interface CatalogColumn {
  /** Full predicate IRI; a custom property's column, its key (`customPropertyKey`). */
  predicate: string;
  /** The heading: the property's name, as the Properties tab shows it ({@link columnNames}). */
  label: string;
  /** A custom property's column (Req 12.5): its name, as written — `''` for pairs with none. */
  customName?: string;
  /**
   * For a property that has a list of values to choose from, such as *Approval state*: the name of each value, by the
   * value's IRI. Two values that share a name are called by their IRIs, because the name would not say which of the two
   * is meant.
   */
  choices?: ReadonlyMap<string, string>;
}

/** The custom properties of an element (`customPropertiesOf`): given, each has a column of its name (Req 12.5). */
export type CustomPropertiesOf = (owner: string) => readonly CustomProperty[];

/** What the headings of a catalog and the names in its cells are made from. */
export interface CatalogNaming {
  /** Returns the property shapes that hold for an element of these types (`propertyShapes`). */
  shapesOf?(types: readonly string[]): readonly ShaclPropertyShape[];
  /** Returns the name that a property or a value has in the loaded metamodels or in the model, if it has one. */
  nameOf?: NameOf;
  /** Returns a property's IRI as a prefixed name, such as `dcterms:identifier`. */
  curieOf?(iri: string): string;
}

/** The headings of a catalog's columns, and the names of the values that its properties list. */
export interface ColumnNames {
  /** Returns the heading of a property's column. */
  headingOf(predicate: string): string;
  /** Returns the heading of a custom property's column. */
  customHeadingOf(name: string): string;
  /** Returns the names of the values that a property lists ({@link CatalogColumn.choices}), or `undefined` if it lists none. */
  choicesOf(predicate: string): ReadonlyMap<string, string> | undefined;
}

/** A table of a catalog: the elements of one type. */
export interface CatalogGroup {
  typeIri: string;
  columns: CatalogColumn[];
  /** The elements in the order of their names. */
  rows: CatalogRow[];
}

/** What a catalog lists. */
export interface CatalogContents {
  /** A table for each type, in the order of the types' names. */
  groups: CatalogGroup[];
  /**
   * Each element's type, by the element's IRI: the one that the model tree lists the element under. An element with two
   * types of the catalog is in the tables of both.
   */
  typeOf: ReadonlyMap<string, string>;
}

/** How a catalog is read. */
export interface CatalogReading {
  /** Returns a type's name, as the palette shows it. */
  typeLabelOf(typeIri: string): string;
  /** Returns a class and the classes above it. With it, an element's type is the one that the model tree gives it. */
  classesAbove?: ClassesAbove;
  naming?: CatalogNaming;
}

/** Reads what the catalog `viewIri` lists. `quads` are the model's statements (`modelQuads`). */
export function readCatalog(
  store: RdfStore,
  quads: Quad[],
  viewIri: string,
  { typeLabelOf, classesAbove, naming }: CatalogReading,
): CatalogContents {
  const isProperty = propertyStatements(store, quads);
  const customOf = customPropertiesReader(store, quads);
  const typeOf = new Map(viewMembers(quads, viewIri, classesAbove).map((member) => [member.iri, member.typeIri]));
  const members = new Set(typeOf.keys());
  const types = [...new Set(typeOf.values())].sort((a, b) => typeLabelOf(a).localeCompare(typeLabelOf(b)));
  const names = columnNames(quads, members, isProperty, customOf, naming);
  const groups = types.map((typeIri) => {
    const columns = discoverColumns(quads, typeIri, members, isProperty, customOf, names);
    return { typeIri, columns, rows: buildCatalogRows(quads, typeIri, columns, members, isProperty, customOf) };
  });
  return { groups, typeOf };
}

/** Reads the table of every element of a type in the model, for a catalog that no view is given for. */
export function readTypeTable(store: RdfStore, quads: Quad[], typeIri: string, naming?: CatalogNaming): CatalogGroup {
  const isProperty = propertyStatements(store, quads);
  const customOf = customPropertiesReader(store, quads);
  const names = columnNames(quads, elementsOf(quads, typeIri), isProperty, customOf, naming);
  const columns = discoverColumns(quads, typeIri, undefined, isProperty, customOf, names);
  return { typeIri, columns, rows: buildCatalogRows(quads, typeIri, columns, undefined, isProperty, customOf) };
}

/** The elements of `typeFilter` among `quads` — of `members`, when given. */
function elementsOf(quads: Quad[], typeFilter: string, members?: ReadonlySet<string>): Set<string> {
  const elementIris = new Set<string>();
  for (const q of quads) {
    if (q.predicate.value === RDF_TYPE && q.object.value === typeFilter && (!members || members.has(q.subject.value))) {
      elementIris.add(q.subject.value);
    }
  }
  return elementIris;
}

/**
 * Whether an element's statement is a value its catalog shows (Req 12.5): of a property as the Properties tab lists
 * them — no structural link, no provenance (`isNoProperty`), and, `isProperty` given (`propertyStatements`), nothing
 * that leads to or states a relationship either — and no triple term.
 */
function isShown(q: Quad, isProperty?: (q: Quad) => boolean, customOf?: CustomPropertiesOf): boolean {
  return q.object.termType !== 'Quad' && !isNoProperty(q.predicate.value) && (isProperty?.(q) ?? true) && !(customOf && isPairLink(q));
}

/**
 * Whether `q` links an element to a pair of its custom properties — every resource it has through
 * `schema:additionalProperty`, as `customPropertiesOf` reads them — shown by the pair's name and values, not its IRI, as
 * the Properties tab shows it (Req 12.5).
 */
function isPairLink(q: Quad): boolean {
  return q.predicate.value === CUSTOM_PROPERTY && q.object.termType === 'NamedNode';
}

/**
 * Each element's custom properties (Req 12.5), as `customPropertiesOf` reads them from `store`: read once for its
 * columns and its row, and only for an element that links a pair among the model's statements `quads` — few do.
 */
export function customPropertiesReader(store: RdfStore, quads: readonly Quad[]): CustomPropertiesOf {
  const owners = new Set<string>();
  for (const q of quads) if (isPairLink(q)) owners.add(q.subject.value);
  const read = new Map<string, readonly CustomProperty[]>();
  return (owner) => {
    if (!owners.has(owner)) return [];
    let pairs = read.get(owner);
    if (!pairs) read.set(owner, (pairs = customPropertiesOf(store, owner)));
    return pairs;
  };
}

/** A heading as it is compared with others: capital letters and spaces at the ends do not count. */
export function comparable(heading: string): string {
  return heading.trim().toLowerCase();
}

/** Returns a heading without the language or the currency at its end, which an exported file writes as in *Name [nl]*. */
function withoutMark(heading: string): string {
  return heading.replace(/\s*\[[^[\]]*\]$/, '');
}

/**
 * Names the columns of a catalog (Req 12.5) and the values that its properties list. A property has one heading in the
 * whole catalog, and no two properties share a heading:
 *
 * - A property is called what the Properties tab calls it for the catalog's `elements`. If the tab uses two names for it,
 *   because the shapes of two types name it differently, the property has the name that its vocabulary gives it.
 * - A property of a vocabulary that would share its heading with another column is headed by its prefixed name, such as
 *   `dcterms:type`.
 * - A custom property keeps its name, unless the name could be read as another column. Then it is headed, for example,
 *   *Name (custom property)*. This holds for the names that always mean something else ({@link RESERVED_HEADINGS}),
 *   for the prefixed names of the catalog's properties, and for a name such as *Name [nl]*, because an exported file has
 *   the Dutch names under that heading. It also holds for a name that ends with *(custom property)* itself, so that the
 *   addition can always be taken off again.
 */
export function columnNames(
  quads: Quad[],
  elements: ReadonlySet<string>,
  isProperty?: (q: Quad) => boolean,
  customOf?: CustomPropertiesOf,
  { shapesOf, nameOf, curieOf }: CatalogNaming = {},
): ColumnNames {
  // The shapes depend on the types alone. So each combination of types is looked at once, not each element.
  const typesOf = new Map<string, string>();
  for (const q of quads) {
    const iri = q.subject.value;
    if (q.predicate.value !== RDF_TYPE || !elements.has(iri)) continue;
    const types = typesOf.get(iri);
    typesOf.set(iri, types === undefined ? q.object.value : `${types} ${q.object.value}`);
  }
  const propertiesOf = new Map<string, Set<string>>();
  for (const q of quads) {
    const types = typesOf.get(q.subject.value);
    if (types === undefined || !isShown(q, isProperty, customOf)) continue;
    const properties = propertiesOf.get(types);
    if (properties) properties.add(q.predicate.value);
    else propertiesOf.set(types, new Set([q.predicate.value]));
  }

  const names = new Map<string, Set<string>>();
  const shapesFound = new Map<string, ShaclPropertyShape[]>();
  for (const [types, properties] of propertiesOf) {
    const shapes = new Map((shapesOf?.(types.split(' ')) ?? []).map((shape) => [shape.path, shape]));
    for (const predicate of properties) {
      const shape = shapes.get(predicate);
      const name = fieldName(predicate, shape, nameOf);
      names.set(predicate, (names.get(predicate) ?? new Set()).add(name));
      if (shape) shapesFound.set(predicate, [...(shapesFound.get(predicate) ?? []), shape]);
    }
  }

  const headings = new Map([...names].map(([predicate, found]) => [predicate, found.size === 1 ? [...found][0] : fieldName(predicate, undefined, nameOf)]));
  const customNames = new Set<string>();
  if (customOf) for (const iri of elements) for (const pair of customOf(iri)) customNames.add(pair.name);

  const prefixedNameOf = (predicate: string): string => curieOf?.(predicate) ?? predicate;
  const prefixedNames = new Set([...headings.keys()].map((predicate) => comparable(prefixedNameOf(predicate))));
  const wanted = new Set([...headings.values(), ...customNames].map(comparable));
  /** Whether a heading, in the form that {@link comparable} gives it, has a meaning of its own in every catalog. */
  const isReserved = (word: string): boolean =>
    RESERVED_HEADINGS.has(word) || word === comparable(UNNAMED) || word.endsWith(CUSTOM_ADDITION) || prefixedNames.has(word);
  /** Whether a heading means something else, or means the values of another column in one language or currency. */
  const isTaken = (heading: string): boolean => {
    const word = comparable(heading);
    const unmarked = withoutMark(word);
    return isReserved(word) || (unmarked !== word && (isReserved(unmarked) || wanted.has(unmarked)));
  };
  const customHeadingOf = (name: string): string => {
    if (!name) return UNNAMED;
    return isTaken(name) ? name + CUSTOM_ADDITION : name;
  };
  const uses = countOf([...headings.values(), ...[...customNames].map(customHeadingOf)].map(comparable));
  for (const [predicate, heading] of headings) {
    const word = comparable(heading);
    const isFree = RESERVED_HEADINGS.get(word) === predicate || (!isTaken(heading) && uses.get(word) === 1);
    if (!isFree) headings.set(predicate, prefixedNameOf(predicate));
  }

  return {
    headingOf: (predicate) => headings.get(predicate) ?? fieldName(predicate, undefined, nameOf),
    customHeadingOf,
    choicesOf: (predicate) => listedValues(shapesFound.get(predicate) ?? [], nameOf),
  };
}

/**
 * Returns the names of the values that the shapes of a property list ({@link CatalogColumn.choices}), or `undefined` if
 * they list none. Values that are no IRIs, such as `"high"`, are not among them, because they are their own names.
 */
export function listedValues(shapes: readonly ShaclPropertyShape[], nameOf?: NameOf): ReadonlyMap<string, string> | undefined {
  const iris = shapes.flatMap((shape) => shape.in ?? []).flatMap(({ value, isIri }) => (isIri ? [value] : []));
  if (iris.length === 0) return undefined;
  const names = new Map(iris.map((iri) => [iri, choiceLabel(iri, true, nameOf)]));
  const uses = countOf([...names.values()].map(comparable));
  // Capital letters do not make a name different.
  return new Map([...names].map(([iri, name]) => [iri, uses.get(comparable(name)) === 1 ? name : iri]));
}

/** Counts how often each text occurs. */
function countOf(texts: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  return counts;
}

/**
 * Returns the name of a value that the column's property lists, such as *Proposed* for an approval state. Returns
 * `undefined` for any other value.
 */
export function listedName(column: CatalogColumn, value: Term): string | undefined {
  return value.termType === 'NamedNode' ? column.choices?.get(value.value) : undefined;
}

/**
 * Discovers the columns of a catalog's table: the properties its elements of `typeFilter` have (of `members`, when
 * given), each one shown (`isShown`), and — given `customOf` — a column for each name of a custom property they have
 * (Req 12.5). skos:prefLabel and skos:definition are placed first if present, the rest sorted by label.
 *
 * @param quads - The model's statements (`modelQuads`)
 * @param typeFilter - The rdf:type IRI to filter elements by
 * @param isProperty - Which statements are properties (`propertyStatements`), beyond what their predicate says
 * @param customOf - An element's custom properties (`customPropertiesOf`)
 * @param names - The headings of the whole catalog ({@link columnNames}); without them, those of this table alone
 * @returns Ordered array of column definitions
 */
export function discoverColumns(
  quads: Quad[],
  typeFilter: string,
  members?: ReadonlySet<string>,
  isProperty?: (q: Quad) => boolean,
  customOf?: CustomPropertiesOf,
  names?: ColumnNames,
): CatalogColumn[] {
  const elementIris = elementsOf(quads, typeFilter, members);
  const { headingOf, customHeadingOf, choicesOf } = names ?? columnNames(quads, elementIris, isProperty, customOf);

  // Collect the properties those elements have
  const predicateSet = new Set<string>();
  for (const q of quads) {
    if (elementIris.has(q.subject.value) && isShown(q, isProperty, customOf)) {
      predicateSet.add(q.predicate.value);
    }
  }
  const columnOf = (predicate: string): CatalogColumn => {
    const choices = choicesOf(predicate);
    return { predicate, label: headingOf(predicate), ...(choices ? { choices } : {}) };
  };

  // The custom properties, a column for each name, by its key.
  const custom = new Map<string, string>();
  if (customOf) for (const iri of elementIris) for (const pair of customOf(iri)) custom.set(customPropertyKey(pair.name), pair.name);

  const columns: CatalogColumn[] = [
    ...[...predicateSet].map(columnOf),
    ...[...custom].map(([predicate, customName]) => ({ predicate, label: customHeadingOf(customName), customName })),
  ];
  return columns.sort(byPlace);
}

/** Compares two columns by their places in a table: the name first, then the definition, then the others by heading. */
export function byPlace(a: CatalogColumn, b: CatalogColumn): number {
  const placeOf = ({ predicate }: CatalogColumn): number => {
    const place = FIRST_COLUMNS.indexOf(predicate);
    return place === -1 ? FIRST_COLUMNS.length : place;
  };
  return placeOf(a) - placeOf(b) || a.label.localeCompare(b.label) || a.predicate.localeCompare(b.predicate);
}

/**
 * Builds catalog rows from RDF quads for elements matching the type filter: each with every value it has of each
 * column, as `discoverColumns` shows them (Req 12.6).
 *
 * @param quads - The model's statements (`modelQuads`)
 * @param typeFilter - The rdf:type IRI to filter elements by
 * @param columns - Column definitions (predicates to include)
 * @param isProperty - Which statements are properties (`propertyStatements`), as `discoverColumns` was given
 * @param customOf - An element's custom properties (`customPropertiesOf`), as `discoverColumns` was given
 * @returns Array of CatalogRow objects, by name, then IRI
 */
export function buildCatalogRows(
  quads: Quad[],
  typeFilter: string,
  columns: CatalogColumn[],
  members?: ReadonlySet<string>,
  isProperty?: (q: Quad) => boolean,
  customOf?: CustomPropertiesOf,
): CatalogRow[] {
  const rows = [...rowsOf(quads, elementsOf(quads, typeFilter, members), columns, isProperty, customOf).values()];
  return rows.sort((a, b) => rowName(a).localeCompare(rowName(b)) || a.iri.localeCompare(b.iri));
}

/** Returns the row of each of these `elements`, by its IRI, with every value that the element has in these columns. */
export function rowsOf(
  quads: Quad[],
  elements: Iterable<string>,
  columns: readonly CatalogColumn[],
  isProperty?: (q: Quad) => boolean,
  customOf?: CustomPropertiesOf,
): Map<string, CatalogRow> {
  // Build a map of element IRI → its values, by property
  const rowMap = new Map<string, Map<string, Term[]>>();
  for (const iri of elements) rowMap.set(iri, new Map());

  const columnPredicates = new Set(columns.map((c) => c.predicate));
  for (const q of quads) {
    const properties = rowMap.get(q.subject.value);
    if (!properties || !columnPredicates.has(q.predicate.value) || !isShown(q, isProperty, customOf)) continue;
    const values = properties.get(q.predicate.value);
    if (values) values.push(q.object as Term);
    else properties.set(q.predicate.value, [q.object as Term]);
  }

  // Convert to rows, each cell's values by text
  const customColumns = new Set(columns.flatMap((c) => (c.customName !== undefined ? [c.predicate] : [])));
  const rows = new Map<string, CatalogRow>();
  for (const [iri, properties] of rowMap) {
    for (const values of properties.values()) values.sort((a, b) => a.value.localeCompare(b.value) || languageOf(a).localeCompare(languageOf(b)));
    rows.set(iri, { iri, properties, custom: customValues(customOf && customColumns.size > 0 ? customOf(iri) : [], customColumns) });
  }
  return rows;
}

/**
 * An element's custom properties' values, by their columns' predicates (`customPropertyKey`), of those `columns` has:
 * each value of each pair of a name, in the order `customPropertiesOf` reads them; a pair with no value, one that says
 * nothing (Req 12.5).
 */
function customValues(pairs: readonly CustomProperty[], columns: ReadonlySet<string>): Map<string, CatalogCustomValue[]> {
  const values = new Map<string, CatalogCustomValue[]>();
  for (const pair of pairs) {
    const key = customPropertyKey(pair.name);
    if (!columns.has(key)) continue;
    const said: CatalogCustomValue[] = pair.values.length > 0 ? pair.values.map((value) => ({ pair: pair.iri, said: value })) : [{ pair: pair.iri }];
    values.set(key, [...(values.get(key) ?? []), ...said]);
  }
  return values;
}

/** A row's name, by which the rows are in order: its English one, else one in no language, else any; else its IRI. */
export function rowName(row: CatalogRow): string {
  return selectLocalizedLiteral(row.properties.get(SKOS_PREF_LABEL) ?? [])?.value ?? row.iri;
}

/** A literal's language, `''` for none or for what is no literal. */
export function languageOf(term: Term): string {
  return (term.termType === 'Literal' && term.language) || '';
}

/** A language as a catalog marks a value with it: `''` for English, which is not marked, and for none. */
export function markedLanguage(language: string | undefined): string {
  return language && language !== 'en' ? language : '';
}
