/** Finds the element of the model that each row of a CSV file is (Req 12.10). */

import { NUMBER, isFilled, type CsvRow, type CsvTable } from './csv-text.js';
import { IDENTIFIER, NAME, type ImportColumn, type ImportColumns } from './import-columns.js';
import { saysTheSame } from './spreadsheet-forms.js';

/** The model's elements, as rows are compared with them. */
export interface ModelElements {
  /** The type of each element, by the element's IRI. */
  typeOf: ReadonlyMap<string, string>;
  /** Returns the texts that an element has for a column of the file. */
  textsOf(element: string, column: ImportColumn): readonly string[];
  /** Returns a type's name, as the palette shows it. */
  typeLabelOf(typeIri: string): string;
  /** Returns the IRIs of the element types with this name. The name can also be a prefixed name or an IRI. */
  typesNamed(name: string): ReadonlySet<string>;
  /** The type of a row that names none: the catalog's type, if all of its elements have the same. */
  onlyType?: string;
}

/** A row of the file, and the element that it is. */
export interface FoundRow {
  row: CsvRow;
  /** The element's IRI. */
  element: string;
  /** Place of the column with the name that the element was found by. That name is no change of the element. */
  foundByName?: number;
}

/** What is found for a row: its element, or the reason why it has none. */
type Answer = Omit<FoundRow, 'row'> | { reason: string };

/**
 * Finds the element of each of a file's rows below the headings. The first of these that applies decides:
 *
 * 1. The row has an IRI. It is the element with that IRI.
 * 2. The row has an identifier, and one element has it.
 * 3. The row has a name and a type, and one element has both. An element with another identifier than the row does not
 *    count.
 *
 * A row that is no element of the model, or the same one as an earlier row, is not used. An empty row is left out.
 */
export function findElements(
  { rows, separator }: CsvTable,
  columns: ImportColumns,
  model: ModelElements,
): { found: FoundRow[]; notUsed: Array<{ row: number; reason: string }> } {
  const found: FoundRow[] = [];
  const notUsed: Array<{ row: number; reason: string }> = [];
  const search = elementSearch(columns, model, separator);
  const rowOf = new Map<string, number>();
  for (const row of rows) {
    if (!row.cells.some(isFilled)) continue;
    const answer = search(row);
    if ('reason' in answer) {
      notUsed.push({ row: row.number, reason: answer.reason });
      continue;
    }
    const earlier = rowOf.get(answer.element);
    if (earlier !== undefined) {
      notUsed.push({ row: row.number, reason: `this is the same element as row ${earlier}` });
      continue;
    }
    rowOf.set(answer.element, row.number);
    found.push({ row, ...answer });
  }
  return { found, notUsed };
}

/** Returns a function that finds the element of a row. */
function elementSearch(columns: ImportColumns, model: ModelElements, separator: string): (row: CsvRow) => Answer {
  const identifiers = columns.values.find(({ column, mark }) => column.predicate === IDENTIFIER && mark === '');
  const allNames = columns.values.filter(({ column }) => column.predicate === NAME);
  // The names in English and those without a language come first.
  const names = [...allNames.filter(({ mark }) => mark === ''), ...allNames.filter(({ mark }) => mark !== '')];
  const elementsWith = elementsByText(model, trimmed);
  const elementsWithNumber = elementsByText(model, withoutZeros);

  return ({ cells }) => {
    const cellOf = (index: number | undefined): string => (index === undefined ? '' : (cells[index] ?? '').trim());
    const iri = cellOf(columns.iri);
    if (model.typeOf.has(iri)) return { element: iri };
    if (iri && !columns.hasIdentities) return { reason: `the model has no element with the IRI ${iri}` };

    const identifier = iri || cellOf(identifiers?.index);
    if (identifier) {
      const column = identifiers ?? IDENTIFIERS_OF_THE_MODEL;
      const exact = elementsWith(identifier, column);
      const those = exact.length > 0 ? exact : elementsWithNumber(identifier, column);
      if (those.length === 1) return { element: those[0] };
      if (those.length > 1) return { reason: `${those.length} elements have the identifier “${identifier}”` };
      if (iri) return { reason: `the model has no element with the IRI or the identifier “${iri}”` };
    }

    const nameColumn = names.find(({ index }) => cellOf(index));
    if (!nameColumn) return { reason: 'it has neither an IRI nor a name, so la-gram cannot tell which element it is' };
    const name = cellOf(nameColumn.index);
    const typeName = cellOf(columns.type);
    if (!typeName && !model.onlyType) return { reason: `it has no type, so la-gram cannot tell which element “${name}” is` };
    const types = typeName ? model.typesNamed(typeName) : new Set([model.onlyType!]);
    if (types.size === 0) return { reason: `“${typeName}” is not an element type of the loaded metamodels` };

    const typeLabel = model.typeLabelOf([...types][0]);
    const those = elementsWith(name, nameColumn).filter((element) => types.has(model.typeOf.get(element)!));
    const same = those.filter((element) => {
      const own = identifiers && identifier ? model.textsOf(element, identifiers) : [];
      return own.length === 0 || own.some((text) => saysTheSame(identifier, text, { separator }));
    });
    if (same.length === 1) return { element: same[0], foundByName: nameColumn.index };
    if (same.length > 1) return { reason: `${same.length} elements of the type ${typeLabel} are called “${name}”. Fill in the IRI` };
    if (those.length > 0) return { reason: `the ${typeLabel} “${name}” has another identifier than this row` };
    return { reason: `the model has no ${typeLabel} called “${name}”` };
  };
}

/**
 * Returns a function that finds the elements with a text in a column. Two texts are the same if `keyOf` returns the same
 * for both. The elements are read once for each column, when the first row asks for them.
 */
function elementsByText(model: ModelElements, keyOf: (text: string) => string): (text: string, column: ImportColumn) => readonly string[] {
  const read = new Map<ImportColumn, Map<string, string[]>>();
  return (text, column) => {
    let elements = read.get(column);
    if (!elements) {
      read.set(column, (elements = new Map()));
      for (const iri of model.typeOf.keys()) {
        for (const key of new Set(model.textsOf(iri, column).map(keyOf))) {
          const those = elements.get(key);
          if (those) those.push(iri);
          else elements.set(key, [iri]);
        }
      }
    }
    return elements.get(keyOf(text)) ?? [];
  };
}

/** The identifiers of the model's elements, for a file that has no column *Identifier*. */
const IDENTIFIERS_OF_THE_MODEL: ImportColumn = { index: -1, mark: '', column: { predicate: IDENTIFIER, label: 'Identifier' } };

function trimmed(text: string): string {
  return text.trim();
}

/** Returns a number without the zeros at its beginning, which spreadsheet programs drop. Any other text stays as it is. */
function withoutZeros(text: string): string {
  const number = text.trim();
  return NUMBER.test(number) ? number.replace(/^0+(?=\d)/, '') : number;
}
