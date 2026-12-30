/**
 * Turns a catalog into one table of texts, which *Export CSV…* writes to a file (Req 12.8). The table has a row for each
 * element, and a column for each property that the catalog shows. *Import CSV…* reads a file by the same columns and
 * texts (Req 12.9).
 */

import type { Term } from '@rdfjs/types';
import {
  byPlace,
  languageOf,
  listedName,
  markedLanguage,
  type CatalogColumn,
  type CatalogContents,
  type CatalogCustomValue,
  type CatalogRow,
} from '../ui/views/catalog-rows.js';

export interface CatalogTable {
  headings: string[];
  /** The rows, each with a text for every heading. The text is empty if the element has no value there. */
  rows: string[][];
}

/** A column of the table: the values that a property has in one language or currency. */
export interface TableColumn {
  column: CatalogColumn;
  /** The currency of the column's values, or their language if that is not English. It is empty for all other values. */
  mark: string;
}

/** A value as the table has it. */
export interface CellValue {
  text: string;
  /** The mark of the column that the value is in ({@link TableColumn.mark}). */
  mark: string;
}

/**
 * Returns the table of a catalog. *IRI* and *Type* come first, and then the name, the definition and the other
 * properties by their headings. The rows are in the catalog's order.
 *
 * - The values in English and those without a language are under the property's heading. Another language and each
 *   currency have a column beside it: *Name [nl]*, *Licence cost [EUR]*.
 * - Several values are in one cell, each on a line of its own.
 * - A value from a list is written by its name, such as *Proposed*. Any other link is written as its IRI.
 */
export function catalogTable(contents: CatalogContents, typeLabelOf: (typeIri: string) => string): CatalogTable {
  const columns = tableColumns(contents);
  return {
    headings: ['IRI', 'Type', ...columns.map(({ column, mark }) => markedHeading(column.label, mark))],
    rows: elementsOf(contents).map((element) => [
      element.iri,
      typeLabelOf(contents.typeOf.get(element.iri)!),
      ...columns.map(({ column, mark }) => cellText(cellValues(element, column).filter((value) => value.mark === mark))),
    ]),
  };
}

/** Returns the columns of a catalog's table in their order, those for the element's IRI and type left out. */
export function tableColumns(contents: CatalogContents): TableColumn[] {
  const elements = elementsOf(contents);
  const shown = new Map(contents.groups.flatMap(({ columns }) => columns.map((column) => [column.predicate, column])));
  return [...shown.values()].sort(byPlace).flatMap((column) => marksOf(column, elements).map((mark) => ({ column, mark })));
}

/** Returns a property's heading for the values with this mark, such as *Name [nl]*. */
export function markedHeading(heading: string, mark: string): string {
  return mark ? `${heading} [${mark}]` : heading;
}

/** Returns the text of a cell with these values. */
export function cellText(values: readonly CellValue[]): string {
  return values.map(({ text }) => text).join('\n');
}

/** Returns every value that an element has of a column's property. A custom property without a value has none. */
export function cellValues(element: CatalogRow, column: CatalogColumn): CellValue[] {
  if (column.customName !== undefined) {
    return (element.custom.get(column.predicate) ?? []).flatMap((value) =>
      value.said ? [{ text: value.said.value, mark: markOf(value) }] : [],
    );
  }
  return (element.properties.get(column.predicate) ?? []).map((value) => ({
    text: listedName(column, value) ?? value.value,
    mark: markOf(value),
  }));
}

/** Returns the mark of the column that a value is in ({@link TableColumn.mark}). */
export function markOf(value: Term | CatalogCustomValue): string {
  if (!('pair' in value)) return markedLanguage(languageOf(value));
  return value.said?.currency ?? markedLanguage(value.said?.language);
}

/** Returns the catalog's elements in its order. An element with two types can be in two of the catalog's tables. It is here once. */
function elementsOf({ groups, typeOf }: CatalogContents): CatalogRow[] {
  return groups.flatMap(({ typeIri, rows }) => rows.filter(({ iri }) => typeOf.get(iri) === typeIri));
}

/**
 * Returns the languages and the currencies that a property's values have, in the order of their columns. The empty mark,
 * for the values without one, comes first. A property without any value, such as a custom property that nobody has
 * filled in yet, has that column alone.
 */
function marksOf(column: CatalogColumn, elements: readonly CatalogRow[]): string[] {
  const marks = new Set(elements.flatMap((element) => cellValues(element, column).map(({ mark }) => mark)));
  return marks.size > 0 ? [...marks].sort() : [''];
}
