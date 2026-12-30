/**
 * Turns a catalog into one table of texts, which *Export CSV…* writes to a file (Req 12.8). The table has a row for each
 * element, and a column for each property that the catalog shows.
 */

import { byPlace, listedName, languageOf, markedLanguage, type CatalogColumn, type CatalogContents, type CatalogRow } from '../ui/views/catalog-rows.js';

export interface CatalogTable {
  headings: string[];
  /** The rows, each with a text for every heading. The text is empty if the element has no value there. */
  rows: string[][];
}

/** A value as the table has it. */
interface CellValue {
  text: string;
  /** The value's currency, or its language if that is not English. Such values have a column of their own. */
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
export function catalogTable({ groups, typeOf }: CatalogContents, typeLabelOf: (typeIri: string) => string): CatalogTable {
  // An element with two types can be in two of the catalog's tables. It has one row here, under the type of `typeOf`.
  const elements = groups.flatMap(({ typeIri, rows }) => rows.filter(({ iri }) => typeOf.get(iri) === typeIri));
  const shown = new Map(groups.flatMap(({ columns }) => columns.map((column) => [column.predicate, column])));
  const columns = [...shown.values()].sort(byPlace).flatMap((column) => marksOf(column, elements).map((mark) => ({ column, mark })));
  return {
    headings: ['IRI', 'Type', ...columns.map(({ column, mark }) => (mark ? `${column.label} [${mark}]` : column.label))],
    rows: elements.map((element) => [
      element.iri,
      typeLabelOf(typeOf.get(element.iri)!),
      ...columns.map(({ column, mark }) => valuesOf(element, column).flatMap((value) => (value.mark === mark ? [value.text] : [])).join('\n')),
    ]),
  };
}

/**
 * Returns the languages and the currencies that a property's values have, in the order of their columns. The empty mark,
 * for the values without one, comes first. A property without any value, such as a custom property that nobody has
 * filled in yet, has that column alone.
 */
function marksOf(column: CatalogColumn, elements: readonly CatalogRow[]): string[] {
  const marks = new Set(elements.flatMap((element) => valuesOf(element, column).map(({ mark }) => mark)));
  return marks.size > 0 ? [...marks].sort() : [''];
}

function valuesOf(element: CatalogRow, column: CatalogColumn): CellValue[] {
  if (column.customName !== undefined) {
    return (element.custom.get(column.predicate) ?? []).flatMap(({ said }) =>
      said ? [{ text: said.value, mark: said.currency ?? markedLanguage(said.language) }] : [],
    );
  }
  return (element.properties.get(column.predicate) ?? []).map((value) => ({
    text: listedName(column, value) ?? value.value,
    mark: markedLanguage(languageOf(value)),
  }));
}
