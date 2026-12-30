/**
 * Works out what the headings of a CSV file mean for a catalog (Req 12.9): the element's IRI, its type, or a property,
 * perhaps in one language or currency.
 */

import type { Term } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { CUSTOM_ADDITION, comparable, type CatalogColumn, type CatalogCustomValue, type CatalogRow } from '../ui/views/catalog-rows.js';
import { markOf, markedHeading, type TableColumn } from './catalog-table.js';

/** The property of an element's names. */
export const NAME = NAMESPACES.skos + 'prefLabel';

/** The property of an element's identifiers, such as its number in another system. */
export const IDENTIFIER = NAMESPACES.dcterms + 'identifier';

/** The headings that always mean the same property, in lower case. */
const OWN_HEADINGS: ReadonlyMap<string, string> = new Map([
  ['name', NAME],
  ['definition', NAMESPACES.skos + 'definition'],
  ['identifier', IDENTIFIER],
]);

/** Matches what has the form of a language tag, such as `nl` or `de-CH`. */
const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i;

/** Matches the code of a currency, such as `EUR`. */
export const CURRENCY = /^[A-Z]{3}$/;

/** A column of the file that has the values of a property. */
export interface ImportColumn extends TableColumn {
  /** The column's place in the file, starting with 0. */
  index: number;
}

/** What the headings of a file mean. Each place in the file starts with 0. */
export interface ImportColumns {
  /** Place of the column with the element's IRI. */
  iri?: number;
  /** Whether that column is headed *Identity*, as in a file of Linked.Archi Workspace. It can then have an identifier too. */
  hasIdentities: boolean;
  /** Place of the column with the element's type. */
  type?: number;
  /** The columns with the values of a property, in the order of the file. */
  values: ImportColumn[];
  /** The columns that are not used, each with the reason. */
  notUsed: Array<{ index: number; reason: string }>;
}

/** Finds the properties that headings can mean. */
export interface HeadingSource {
  /** The columns that an export of the catalog has now. */
  table: readonly TableColumn[];
  /** Returns the column of a property. */
  columnOf(predicate: string): CatalogColumn;
  /**
   * Returns the other properties that the elements in the file can have, and the model's custom properties, each headed by
   * its name in the Properties tab. It is asked only for a heading that is not in the catalog.
   */
  others(): { properties: readonly CatalogColumn[]; custom: readonly CatalogColumn[] };
  /** Returns the IRI that a prefixed name or an IRI stands for, or `undefined` for any other text. */
  iriOf(text: string): string | undefined;
  /** Returns a property's prefixed name, or its IRI if it has none. */
  prefixedNameOf(predicate: string): string;
  /** Checks whether a catalog shows a property. It does not show, for example, the views that an element is in. */
  isShown(predicate: string): boolean;
}

/** What a heading means: the IRI, the type, or a property's values. If there is no answer, the reason. */
type Meaning = 'iri' | 'type' | TableColumn | { reason: string };

/**
 * Reads the headings of a file. A heading means the first of these that it fits. Capital letters and spaces at the ends
 * do not count, but a name that is written in exactly the same way comes first.
 *
 * 1. *IRI*, *Type*, *Name*, *Definition* and *Identifier*.
 * 2. A column of the catalog, as an export of it is headed.
 * 3. Another property that the elements can have, by its name in the Properties tab.
 * 4. Another custom property of the model.
 * 5. A property, by its prefixed name or its IRI.
 * 6. A custom property with *(custom property)* after its name.
 * 7. Any of these with a language or a currency after it, such as *Name [nl]*.
 */
export function readHeadings(headings: readonly string[], source: HeadingSource): ImportColumns {
  const names = headings.map((heading) => heading.trim());
  const iri = names.findIndex((name) => comparable(name) === 'iri');
  const identity = iri === -1 ? names.findIndex((name) => comparable(name) === 'identity') : -1;
  const columns: ImportColumns = { hasIdentities: identity !== -1, values: [], notUsed: [] };
  /** The first column of each meaning. */
  const first = new Map<string, number>();

  names.forEach((name, index) => {
    const meaning = index === identity ? 'iri' : meaningOf(name, source);
    if (typeof meaning === 'object' && 'reason' in meaning) {
      columns.notUsed.push({ index, reason: meaning.reason });
      return;
    }
    const key = typeof meaning === 'string' ? meaning : `${meaning.column.predicate} ${meaning.mark.toLowerCase()}`;
    const earlier = first.get(key);
    if (earlier !== undefined) {
      columns.notUsed.push({ index, reason: `it has the same values as column ${columnLetter(earlier)}, “${names[earlier]}”` });
      return;
    }
    first.set(key, index);
    if (typeof meaning === 'string') columns[meaning] = index;
    else columns.values.push({ ...meaning, index });
  });
  return columns;
}

/**
 * Returns an element's row with only the values that a column of the file stands for:
 *
 * - A column of a language or a currency stands for the values in it.
 * - A column without one stands for the values in English and those without a language. If the element has none of these,
 *   but one other value, the column stands for that value, unless its language or currency has a column of its own in the
 *   file. So a file with the heading *Name* alone can also change the names in a model that has only Dutch ones.
 *
 * `all` are the columns of the file with the values of a property.
 */
export function valuesIn({ column, mark }: ImportColumn, row: CatalogRow, all: readonly ImportColumn[]): CatalogRow {
  const { predicate, customName } = column;
  const those = <T extends Term | CatalogCustomValue>(values: readonly T[] = []): T[] => {
    const marked = values.filter((value) => comparable(markOf(value)) === comparable(mark));
    if (marked.length > 0 || mark || values.length !== 1) return marked;
    const other = comparable(markOf(values[0]));
    return all.some((each) => each.column.predicate === predicate && comparable(each.mark) === other) ? [] : [...values];
  };
  return customName === undefined
    ? { iri: row.iri, properties: new Map([[predicate, those(row.properties.get(predicate))]]), custom: new Map() }
    : { iri: row.iri, properties: new Map(), custom: new Map([[predicate, those(row.custom.get(predicate))]]) };
}

/** Returns the letters that a spreadsheet program shows above a column: `A` for the place 0, and `AA` for the place 26. */
export function columnLetter(index: number): string {
  const last = String.fromCharCode(65 + (index % 26));
  return index < 26 ? last : columnLetter(Math.floor(index / 26) - 1) + last;
}

function meaningOf(name: string, source: HeadingSource): Meaning {
  if (!name) return { reason: 'it has no heading' };
  const meaning = plainMeaningOf(name, source);
  if (meaning) return meaning;
  const [, base, mark] = /^(.*\S)\s*\[([^[\]]+)\]$/.exec(name) ?? [];
  const unmarked = base === undefined ? undefined : plainMeaningOf(base, source);
  if (typeof unmarked === 'object') {
    if ('reason' in unmarked) return unmarked;
    const { column } = unmarked;
    if (isLanguage(mark) && !CURRENCY.test(mark)) return { column, mark: mark.toLowerCase() === 'en' ? '' : mark };
    // An amount in a currency can only be the value of a custom property.
    if (CURRENCY.test(mark) && column.customName !== undefined) return { column, mark };
  }
  return { reason: 'neither the loaded metamodels nor the model have a property of this name for these elements' };
}

/**
 * Checks whether a text is a language tag. Some texts have the form of one but are none, such as `nl-1`. The store refuses
 * a value in such a language, so the import could not be carried out.
 */
function isLanguage(text: string): boolean {
  if (!LANGUAGE.test(text)) return false;
  try {
    return Intl.getCanonicalLocales(text).length === 1;
  } catch {
    return false;
  }
}

/** Returns what a heading means, or `undefined` if it is unknown or has a language or a currency after the name. */
function plainMeaningOf(name: string, source: HeadingSource): Meaning | undefined {
  const word = comparable(name);
  if (word === 'iri' || word === 'type') return word;
  const own = OWN_HEADINGS.get(word);
  if (own !== undefined) return { column: source.columnOf(own), mark: '' };

  const inTable = named(source.table, name, ({ column, mark }) => markedHeading(column.label, mark));
  if (inTable.length === 1) return inTable[0];
  const inCatalog = source.table.map(({ column }) => column);
  const { properties, custom } = source.others();
  for (const columns of [inCatalog, properties, custom]) {
    const found = [...new Map(named(columns, name, ({ label }) => label).map((column) => [column.predicate, column])).values()];
    if (found.length === 1) return { column: found[0], mark: '' };
    if (found.length > 1) {
      const instead = found.map(({ predicate, customName }) => (customName === undefined ? source.prefixedNameOf(predicate) : customName + CUSTOM_ADDITION));
      return { reason: `${found.length} properties have this name. Use one of these as the heading: ${instead.join(', ')}` };
    }
  }

  const iri = source.iriOf(name);
  if (iri === NAMESPACES.rdf + 'type') return 'type';
  if (iri !== undefined) {
    return source.isShown(iri) ? { column: source.columnOf(iri), mark: '' } : { reason: 'a catalog does not show this property' };
  }

  if (!word.endsWith(CUSTOM_ADDITION)) return undefined;
  const customName = name.slice(0, -CUSTOM_ADDITION.length);
  const [column] = named([...inCatalog, ...custom], customName, (each) => each.customName);
  return column && { column, mark: '' };
}

/** Returns those of `items` that have this name, or a name that differs from it only in its capital letters. */
function named<T>(items: readonly T[], name: string, nameOf: (item: T) => string | undefined): T[] {
  const exact = items.filter((item) => nameOf(item)?.trim() === name);
  return exact.length > 0 ? exact : items.filter((item) => comparable(nameOf(item) ?? '') === comparable(name));
}
