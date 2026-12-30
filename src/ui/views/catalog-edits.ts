/**
 * How a catalog's cell is edited (Req 12.6): which value a new text replaces, how the new value is written, and which
 * cells are changed in the Properties tab instead. The catalog edits its cells by these rules, and so does the import of
 * a CSV file (Req 12.11), so that both write the same.
 */

import type { Term } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { CUSTOM_PROPERTY, fitsDatatype, type CustomPropertyValue } from '@linked.archi/kernel/model-manager/custom-properties.js';
import type { PairValue } from '../custom-property-values.js';
import { languageOf, rowName, type CatalogColumn, type CatalogCustomValue, type CatalogRow } from './catalog-rows.js';

const XSD_STRING = NAMESPACES.xsd + 'string';

/**
 * A cell edited in place (Req 12.6), for `mount-ui` to write as the Properties tab's edits are written: the value
 * `previous` replaced by the text typed, in `language`, else of `datatype` — the value's own, or as its column's
 * values are written — and the property's other values left. A custom property's (`customName`): the value
 * `pairValue` of its `pair` replaced, as the Properties tab replaces it; with no pair, one of its name added, its
 * value in `language` or an amount in `currency`, as its column's values are written.
 */
export interface CatalogEditDetail {
  elementIri: string;
  /** The property; a custom property's `schema:additionalProperty`. */
  predicate: string;
  /** The text typed. */
  value: string;
  /** The value it replaces, as the cell showed it; absent where the cell had none. */
  previous?: string;
  /** That value's language, `''` for none: a value of the same text in another language stays. */
  previousLanguage?: string;
  /** The language the new value is in. */
  language?: string;
  /** Else its datatype: `xsd:string` for text in no language. */
  datatype?: string;
  /** Whether the new value is an IRI: one of the values that the property lists, such as an approval state. */
  isIri?: boolean;
  /** A custom property's cell: its name, as written. */
  customName?: string;
  /** Its pair, the element's one of that name; absent where the element has none. */
  pair?: string;
  /** Which of the pair's values is replaced; absent where the pair has none, which is given one. */
  pairValue?: PairValue;
  /** A pair added: the currency of the amount its value is, as its column's are (the kernel's KD-43). */
  currency?: string;
}

/** How a literal is written: in its language, else of its datatype — `xsd:string` for text in no language. */
export type Written = { language: string } | { datatype: string };

/** How a custom property's value is written, as a pair's value added among others is (Req 12.6): in a language, as an amount in a currency, or neither. */
export type CustomWritten = { language?: string; currency?: string };

/** How a cell is edited in place (Req 12.6): the text it starts with, the value it replaces, how it is written; or why not. */
export type CellEditing =
  | { editable: true; text: string; previous?: Term; as: Written }
  | { editable: false; reason: string };

/**
 * How a custom property's cell is edited in place (Req 12.6): its one value replaced in its pair — `of`, a pair with no
 * value given one —; or, with none, a pair of its name added, its value written `as` its column's are; or why not.
 */
export type CustomCellEditing =
  | { editable: true; text: string; of: CatalogCustomValue }
  | { editable: true; text: ''; as: CustomWritten }
  | { editable: false; reason: string };

/**
 * Derives a short human-readable label from a full IRI.
 * Uses the fragment after `#` or the last path segment.
 */
export function iriLabel(iri: string): string {
  const hashIdx = iri.lastIndexOf('#');
  if (hashIdx !== -1) return iri.slice(hashIdx + 1);
  const slashIdx = iri.lastIndexOf('/');
  if (slashIdx !== -1) return iri.slice(slashIdx + 1);
  return iri;
}

/** How `term` is written, where it is a literal: in its language, else of its datatype. */
function writtenOf(term: Term): Written | undefined {
  if (term.termType !== 'Literal') return undefined;
  return term.language ? { language: term.language } : { datatype: term.datatype?.value || XSD_STRING };
}

/** How every one of `terms` is written, where all are literals written alike: as a value added among them is (Req 12.6). */
export function writtenAlike(terms: readonly Term[]): Written | undefined {
  let alike: Written | undefined;
  for (const term of terms) {
    const as = writtenOf(term);
    if (!as || (alike && JSON.stringify(as) !== JSON.stringify(alike))) return undefined;
    alike ??= as;
  }
  return alike;
}

/**
 * How a cell is edited in place (Req 12.6): its one literal, which keeps its language and datatype; or, with none, a
 * value written as its column's values all are (`addedAs`, from `writtenAlike`). Several values — a name in two
 * languages too — a link, and a cell with none in a column whose values differ are changed in Properties.
 */
export function cellEditing(values: readonly Term[], addedAs?: Written): CellEditing {
  if (values.length > 1) return { editable: false, reason: 'Several values: change them in Properties.' };
  const [value] = values;
  if (value) {
    const as = writtenOf(value);
    return as ? { editable: true, text: value.value, previous: value, as } : { editable: false, reason: 'A link: change it in Properties.' };
  }
  return addedAs ? { editable: true, text: '', as: addedAs } : { editable: false, reason: 'Add a value in Properties.' };
}

/**
 * How every one of a custom property's values is written, where all are alike — in one language, or amounts in one
 * currency — as a value added among them is (Req 12.6); with none, as text in no language, as the Properties tab adds
 * one. None where they differ, or where one is of a datatype, which a pair added does not write.
 */
export function customWrittenAlike(values: readonly CatalogCustomValue[]): CustomWritten | undefined {
  let alike: CustomWritten | undefined;
  for (const { said } of values) {
    if (!said) continue;
    if (said.datatype) return undefined;
    const as: CustomWritten = { ...(said.language ? { language: said.language } : {}), ...(said.currency ? { currency: said.currency } : {}) };
    if (alike && (alike.language !== as.language || alike.currency !== as.currency)) return undefined;
    alike ??= as;
  }
  return alike ?? {};
}

/**
 * How a custom property's cell is edited in place (Req 12.6): its one value, replaced in its pair as the Properties
 * tab replaces it — a pair with no value given one —; or, with none, a pair of its name added, written as its column's
 * values all are (`addedAs`, from `customWrittenAlike`). Several values — of one pair, or of two of the name — and a
 * cell with none in a column whose values differ are changed in Properties.
 */
export function customCellEditing(values: readonly CatalogCustomValue[], addedAs?: CustomWritten): CustomCellEditing {
  if (values.length > 1) return { editable: false, reason: 'Several values: change them in Properties.' };
  const [value] = values;
  if (value) return { editable: true, text: value.said?.value ?? '', of: value };
  return addedAs ? { editable: true, text: '', as: addedAs } : { editable: false, reason: 'Add a value in Properties.' };
}

/**
 * Why `text` is not written as a value written `as` (Req 12.6), or `''`: none is typed, or its datatype does not admit
 * it. Without `as`, a custom property's value, which is written as text: only none is refused.
 */
export function refusal(text: string, as?: Written): string {
  if (text.trim() === '') return 'Nothing was written: a value is removed in Properties.';
  const problem = misfit(text, as);
  return problem ? `${problem}: nothing was written.` : '';
}

/** Returns what is wrong with a text that would be written `as` a datatype that does not admit it, or `undefined`. */
export function misfit(text: string, as?: Written): string | undefined {
  if (!as || !('datatype' in as) || fitsDatatype(text, as.datatype)) return undefined;
  return `“${text}” is not a valid ${iriLabel(as.datatype)}`;
}

/** How a value added to an empty cell of a column is written: a property's (`writtenAlike`), a custom property's (`customWrittenAlike`). */
export type AddedAs = Written | CustomWritten | undefined;

/** How a value added to an empty cell of each column is written: as all the column's values are, where they are alike. */
export function addedAsOf(columns: CatalogColumn[], rows: CatalogRow[]): Map<string, AddedAs> {
  return new Map(
    columns.map((c) => [
      c.predicate,
      c.customName !== undefined
        ? customWrittenAlike(rows.flatMap((row) => row.custom.get(c.predicate) ?? []))
        : writtenAlike(rows.flatMap((row) => row.properties.get(c.predicate) ?? [])),
    ]),
  );
}

/** Which of its pair's values a custom property's cell shows: as the Properties tab names the one it replaces. */
function pairValueOf(said: CustomPropertyValue): PairValue {
  return { value: said.value, ...(said.language ? { language: said.language } : {}), ...(said.currency ? { currency: said.currency } : {}) };
}

/** A cell as it is edited in place (Req 12.6): the text it starts with, why a text typed is not written, and what asks for it to be. */
export interface CellEdit {
  /** The element of the cell's row, and its name. */
  iri: string;
  name: string;
  text: string;
  /** How a property's value is written. A custom property's value is plain text, for which there is nothing to say. */
  as?: Written;
  refused(text: string): string;
  detail(text: string): CatalogEditDetail;
}

/** How a cell is edited in place (Req 12.6), or why it is not: a property's (`cellEditing`) or a custom property's (`customCellEditing`). */
export function cellEditOf(row: CatalogRow, col: CatalogColumn, addedAs: AddedAs): CellEdit | { reason: string } {
  const element = { iri: row.iri, name: rowName(row) };
  const customName = col.customName;
  if (customName !== undefined) {
    const editing = customCellEditing(row.custom.get(col.predicate) ?? [], addedAs as CustomWritten | undefined);
    if (!editing.editable) return { reason: editing.reason };
    const custom = { elementIri: row.iri, predicate: CUSTOM_PROPERTY, customName };
    return {
      ...element,
      text: editing.text,
      refused: (text) => refusal(text),
      detail: (value) => {
        if (!('of' in editing)) return { ...custom, value, ...editing.as };
        const said = editing.of.said;
        return { ...custom, value, pair: editing.of.pair, ...(said ? { pairValue: pairValueOf(said), previous: said.value } : {}) };
      },
    };
  }
  const editing = cellEditing(row.properties.get(col.predicate) ?? [], addedAs as Written | undefined);
  if (!editing.editable) return { reason: editing.reason };
  const previous = editing.previous;
  return {
    ...element,
    text: editing.text,
    as: editing.as,
    refused: (text) => refusal(text, editing.as),
    detail: (value) => ({
      elementIri: row.iri,
      predicate: col.predicate,
      value,
      ...(previous ? { previous: previous.value, previousLanguage: languageOf(previous) } : {}),
      ...editing.as,
    }),
  };
}
