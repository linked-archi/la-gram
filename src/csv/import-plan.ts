/**
 * Works out what the import of a CSV file into a catalog would change, and what it would not use (Req 12.9 to 12.12).
 * Nothing is changed here: the review shows the plan (`src/ui/panels/csv-review.ts`), and `mount-ui` carries it out.
 *
 * An imported cell is written in the same way as a text that is typed in the catalog's own cell. The rules for both are
 * in `src/ui/views/catalog-edits.ts`.
 */

import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { cellEditOf, misfit, type CatalogEditDetail } from '../ui/views/catalog-edits.js';
import { comparable, markedLanguage, rowName, type CatalogRow } from '../ui/views/catalog-rows.js';
import { cellText, cellValues, markedHeading } from './catalog-table.js';
import { isFilled, type CsvFile } from './csv-text.js';
import { IDENTIFIER, NAME, columnLetter, readHeadings, valuesIn, type ImportColumn } from './import-columns.js';
import { ImportModel, type ImportTarget, type NewValue } from './import-model.js';
import { findElements, type FoundRow } from './import-rows.js';
import { dateOrderOf, kindOf, readCell, saysTheSame, type CellForm, type ValueKind } from './spreadsheet-forms.js';

/** The dates that la-gram writes itself when an element is made or changed. An older file would set them back. */
const OWN_DATES: ReadonlySet<string> = new Set([NAMESPACES.dcterms + 'created', NAMESPACES.dcterms + 'modified']);

/** The largest number of values to choose from that a message lists by name. */
const MAX_NAMED_VALUES = 10;

/** An element that the import adds to the catalog. */
export interface ListedElement {
  /** Number of its row in the file. */
  row: number;
  iri: string;
  name: string;
  /** The name of its type. */
  type: string;
}

/** A value that the import changes or adds. */
export interface PlannedEdit {
  /** Number of the row in the file. */
  row: number;
  /** The element's name. */
  element: string;
  /** The heading of the value's column, such as *Cost center* or *Name [nl]*. */
  property: string;
  /** The value that the element has now, or an empty text if it has none. */
  now: string;
  /** The value that it gets. */
  after: string;
  detail: CatalogEditDetail;
}

/** A column, a row or a cell of the file that the import does not use. */
export interface NotUsed {
  what: 'column' | 'row' | 'cell';
  /** Where it is, and why it is not used. */
  text: string;
}

/** What an import would do. */
export interface ImportPlan {
  listed: ListedElement[];
  edits: PlannedEdit[];
  /** The columns that are not used come first. The rows and the cells follow, in the order of the file. */
  notUsed: NotUsed[];
}

/** A filled cell of the file, with what the model has there. */
interface Cell {
  /** Number of the row in the file. */
  row: number;
  column: ImportColumn;
  /** The text in the file. */
  typed: string;
  /** The element, with only the values that the column stands for. */
  element: CatalogRow;
  /** The element's name. */
  name: string;
  /** The text that an export would write in the cell. */
  now: string;
  newValue: NewValue;
  kind: ValueKind;
}

/**
 * Returns what the import of a file would do. Throws an error if no heading of the file can say which element a row is.
 * The error's message is written for the person who chose the file.
 */
export function planImport(file: CsvFile, target: ImportTarget): ImportPlan {
  const [{ cells: headings }, ...rows] = file.rows.filter(({ cells }) => cells.some(isFilled));
  const model = new ImportModel(target);

  // Which properties a heading can mean depends on the elements in the file. So the elements are found first. The
  // headings that are needed for that mean the same in every file.
  const keys = readHeadings(headings, model.headings());
  if (keys.iri === undefined && !keys.values.some(({ column }) => column.predicate === IDENTIFIER || column.predicate === NAME)) {
    throw new Error(
      `The first row of “${file.name}” needs the heading “IRI”, “Identifier” or “Name”, so that la-gram can tell which element each row is.`,
    );
  }
  const { found, notUsed: rowsNotUsed } = findElements({ rows, separator: file.separator }, keys, model.elementsFor(keys.values));
  const columns = readHeadings(headings, model.headings(found.map(({ element }) => element)));

  const edits: PlannedEdit[] = [];
  const problems: Array<{ row: number; index: number; reason: string }> = [];
  const ownDates = new Set<number>();
  const cells = filledCells(found, columns.values, model);
  const formOf = cellForms(cells, file.separator);
  for (const cell of cells) {
    const { row, column, typed, now } = cell;
    const form = formOf(column);
    if (saysTheSame(typed, now, form)) continue;
    if (OWN_DATES.has(column.column.predicate)) {
      ownDates.add(column.index);
      continue;
    }
    const planned = planCell(cell, form);
    if ('reason' in planned) problems.push({ row, index: column.index, reason: planned.reason });
    else edits.push(planned);
  }
  for (const { row, element } of found) {
    const type = columns.type === undefined ? '' : (row.cells[columns.type] ?? '').trim();
    if (!type || model.typesNamed(type).has(model.typeOf.get(element)!)) continue;
    problems.push({ row: row.number, index: columns.type!, reason: `the type stays ${model.typeLabelOf(element)}. An import does not change it` });
  }

  const nameOfColumn = (index: number): string => (isFilled(headings[index]) ? `“${headings[index].trim()}”` : '');
  const columnsNotUsed = [
    // Spreadsheet programs write empty columns after the last one. They are not worth a line.
    ...columns.notUsed.filter(({ index }) => rows.some(({ cells: texts }) => isFilled(texts[index] ?? ''))),
    ...[...ownDates].map((index) => ({ index, reason: 'la-gram keeps this date itself, so an import does not change it' })),
  ].sort((a, b) => a.index - b.index);
  const others = [
    ...rowsNotUsed.map(({ row, reason }) => ({ what: 'row' as const, row, index: -1, text: `Row ${row}: ${reason}.` })),
    ...problems.map(({ row, index, reason }) => ({ what: 'cell' as const, row, index, text: `Row ${row}, ${headings[index].trim()}: ${reason}.` })),
  ].sort((a, b) => a.row - b.row || a.index - b.index);
  return {
    listed: elementsToList(found, model),
    edits,
    notUsed: [
      ...columnsNotUsed.map(({ index, reason }) => ({
        what: 'column' as const,
        text: `${[`Column ${columnLetter(index)}`, nameOfColumn(index)].filter(Boolean).join(', ')}: ${reason}.`,
      })),
      ...others.map(({ what, text }) => ({ what, text })),
    ],
  };
}

/** Returns the elements in the file that the catalog does not list. */
function elementsToList(found: readonly FoundRow[], model: ImportModel): ListedElement[] {
  const others = found.filter(({ element }) => !model.lists(element));
  const rows = model.rowsOf(others.map(({ element }) => element), [{ predicate: NAME, label: 'Name' }]);
  return others.map(({ row, element }) => ({ row: row.number, iri: element, name: rowName(rows.get(element)!), type: model.typeLabelOf(element) }));
}

/** Returns the filled cells of these columns, by row and then by column. The name that an element was found by is left out. */
function filledCells(found: readonly FoundRow[], columns: readonly ImportColumn[], model: ImportModel): Cell[] {
  const elements = model.rowsOf(
    found.map(({ element }) => element),
    [{ predicate: NAME, label: 'Name' }, ...columns.map(({ column }) => column)],
  );
  const newValueOf = model.newValues(columns);
  return found.flatMap(({ row, element: iri, foundByName }) => {
    const all = elements.get(iri)!;
    return columns.flatMap((column): Cell[] => {
      const typed = row.cells[column.index] ?? '';
      if (!isFilled(typed) || column.index === foundByName) return [];
      const element = valuesIn(column, all, columns);
      const texts = cellValues(element, column.column).map(({ text }) => text);
      const newValue = newValueOf(iri, column);
      const kind = kindOf(datatypeOf(element, column, newValue), texts.length > 0 ? texts : newValue.others);
      return [{ row: row.number, column, typed, element, name: rowName(all), now: cellText(cellValues(element, column.column)), newValue, kind }];
    });
  });
}

/** Returns the datatype of the value that an element has in a column, or of the one that it would get there. */
function datatypeOf(element: CatalogRow, { column }: ImportColumn, { as }: NewValue): string | undefined {
  const [custom] = element.custom.get(column.predicate) ?? [];
  if (custom) return custom.said?.datatype;
  const [value] = element.properties.get(column.predicate) ?? [];
  if (value) return value.termType === 'Literal' && !value.language ? value.datatype.value : undefined;
  return as && 'datatype' in as ? as.datatype : undefined;
}

/** Returns a function that says how the cells of a column are written, by the order of the dates in it or in the file. */
function cellForms(cells: readonly Cell[], separator: string): (column: ImportColumn) => CellForm {
  const dates = new Map<ImportColumn, Array<readonly [text: string, cell: string]>>();
  for (const { column, kind, now, typed } of cells) {
    if (kind !== 'date') continue;
    const those = dates.get(column) ?? [];
    dates.set(column, those);
    those.push([now, typed]);
  }
  const inFile = dateOrderOf([...dates.values()].flat());
  const forms = new Map([...dates].map(([column, those]) => [column, { separator, dateOrder: dateOrderOf(those) ?? inFile }]));
  return (column) => forms.get(column) ?? { separator, dateOrder: inFile };
}

/** Returns what a cell changes that says something new, or the reason why it changes nothing. */
function planCell({ row, column: { column }, typed, element, name, now, newValue, kind }: Cell, form: CellForm): PlannedEdit | { reason: string } {
  const [value, ...others] = [...(element.properties.get(column.predicate) ?? []), ...(element.custom.get(column.predicate) ?? [])];
  if (others.length > 0) return { reason: 'the element has several values. Change them in Properties' };

  const isLiteral = value !== undefined && 'termType' in value && value.termType === 'Literal';
  if (column.choices && !isLiteral) {
    const iri = listedValue(typed.trim(), column.choices);
    if (iri === undefined) return { reason: `“${typed.trim()}” is none of the values to choose from${namesOf(column.choices)}` };
    const detail = { elementIri: element.iri, predicate: column.predicate, value: iri, isIri: true };
    const previous = value !== undefined && 'termType' in value ? { previous: value.value, previousLanguage: '' } : {};
    return { row, element: name, property: column.label, now, after: column.choices.get(iri)!, detail: { ...detail, ...previous } };
  }

  const edit = cellEditOf(element, column, newValue.as);
  if ('reason' in edit) return { reason: 'a link is changed in Properties' };
  const read = readCell(typed, kind, form);
  if ('meanings' in read) return { reason: unclear(typed.trim(), read.meanings, kind) };
  const problem = misfit(read.value, edit.as);
  if (problem) return { reason: problem };
  const detail = edit.detail(read.value);
  const mark = detail.currency ?? detail.pairValue?.currency ?? markedLanguage(detail.language ?? detail.pairValue?.language);
  return { row, element: name, property: markedHeading(column.label, mark), now, after: read.value, detail };
}

/** Returns the IRI of the value that a cell names. A name that is written in exactly the same way comes first. */
function listedValue(text: string, choices: ReadonlyMap<string, string>): string | undefined {
  if (choices.has(text)) return text;
  const named = [...choices];
  const [iri] = named.find(([, name]) => name === text) ?? named.find(([, name]) => comparable(name) === comparable(text)) ?? [];
  return iri;
}

/** Returns the names of the values to choose from, as the end of a message, or an empty text if there are too many. */
function namesOf(choices: ReadonlyMap<string, string>): string {
  return choices.size > MAX_NAMED_VALUES ? '' : `: ${[...choices.values()].join(', ')}`;
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Returns the message for a cell that can mean several values, such as 5 January and 1 May. */
function unclear(typed: string, meanings: readonly string[], kind: ValueKind): string {
  const words = kind === 'date' ? meanings.map((day) => DAY.format(new Date(day))) : meanings;
  return `“${typed}” can be ${words.join(' or ')}. Write it as ${meanings.join(' or as ')}`;
}
