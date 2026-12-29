/**
 * Catalog View — tabular rendering of architecture elements.
 *
 * Opened on a catalog view (`viewIri`), it lists the elements the view presents
 * — its `arch:inView` members, the core's "a Catalog that lists it" — one table
 * per type, with a column for each property they have, as the Properties tab
 * lists them (skos:prefLabel and skos:definition first; structural links,
 * provenance and a relationship's statements left out, Req 12.5). An "Add"
 * picker adds the model's elements of a type; a row's ✕ removes the element
 * from the catalog (its membership, not the element). Given only a
 * `typeFilter`, it lists every element of that type in the store, as before.
 *
 * A custom property — a name and a value no vocabulary declares, a pair the
 * element has through `schema:additionalProperty` — has a column of its own,
 * headed by its name as the Properties tab names it, in place of a column of
 * its pairs' IRIs (Req 12.5).
 *
 * A cell shows every value its element has (Req 12.6). Double-clicked, a cell
 * holding one literal — or none, in a column whose values are all written alike
 * — is edited in place: where the text changed, `catalog-edit` asks `mount-ui`
 * to replace that value, in its language and of its datatype, the property's
 * other values left; a custom property's value is replaced in its pair, as the
 * Properties tab replaces it, and an empty cell's is a pair of its name added.
 * Text its datatype does not admit is refused, with a message. A cell holding
 * several values or a link is changed in Properties.
 *
 * The table can move in two situations, and neither may lead what somebody types
 * to the wrong place (Req 12.7):
 *
 * - Somebody else changes the model while a cell is open. The table stays as it
 *   is until the cell is closed, so that the cell keeps the cursor and the text.
 * - A cell is closed by a click elsewhere in the table. A new name sorts its row
 *   elsewhere, and a long text takes more lines. The click and the double-click
 *   still reach the row and the cell that the mouse was pressed on first.
 *
 * Each change it asks for, and each element added to the catalog or taken out
 * of it, is a step to undo on the catalog's tab (Req 12.6): `mount-ui` records
 * the edits, and `record` the changes to its membership.
 */

import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { DataFactory } from 'n3';
import type { NamedNode, Quad, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { selectLocalizedLiteral } from '@linked.archi/kernel/rdf-engine/localized-text.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import {
  CUSTOM_PROPERTY,
  customPropertiesOf,
  fitsDatatype,
  type CustomProperty,
  type CustomPropertyValue,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import { isNoProperty, propertyStatements } from '../concept-properties.js';
import type { PairValue } from '../custom-property-values.js';
import { customPropertyKey } from '../panels/tree-filter.js';
import { addableTypes, elementsOfType, renderAddPicker, viewMembers, type AddableType, type ClassesAbove, type ViewMember } from './view-members.js';

// ── Well-known predicate IRIs ───────────────────────────────────────────

const RDF_TYPE = NAMESPACES.rdf + 'type';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';
const XSD_STRING = NAMESPACES.xsd + 'string';

const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/** Number of pixels that two presses of the mouse at the same place can be apart. Those of a double-click are closer. */
const SAME_PLACE = 10;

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
  /** A custom property's cell: its name, as written. */
  customName?: string;
  /** Its pair, the element's one of that name; absent where the element has none. */
  pair?: string;
  /** Which of the pair's values is replaced; absent where the pair has none, which is given one. */
  pairValue?: PairValue;
  /** A pair added: the currency of the amount its value is, as its column's are (the kernel's KD-43). */
  currency?: string;
}

/** Detail emitted when a row is clicked/selected. */
export interface CatalogSelectDetail {
  iri: string;
}

/** Column definition for the catalog table. */
export interface CatalogColumn {
  /** Full predicate IRI; a custom property's column, its key (`customPropertyKey`). */
  predicate: string;
  /** Human-readable header label. */
  label: string;
  /** A custom property's column (Req 12.5): its name, as written — `''` for pairs with none. */
  customName?: string;
}

/** The custom properties of an element (`customPropertiesOf`): given, each has a column of its name (Req 12.5). */
export type CustomPropertiesOf = (owner: string) => readonly CustomProperty[];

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

// ── Pure functions (exported for unit testing) ──────────────────────────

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
function customPropertiesReader(store: RdfStore, quads: readonly Quad[]): CustomPropertiesOf {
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

/** What a custom property's column is headed by: its name, as the Properties tab names it. */
function customLabel(name: string): string {
  return name || 'Unnamed property';
}

/**
 * Discovers the columns of a catalog's table: the properties its elements of `typeFilter` have (of `members`, when
 * given), each one shown (`isShown`), and — given `customOf` — a column for each name of a custom property they have,
 * headed by it (Req 12.5). skos:prefLabel and skos:definition are placed first if present, the rest sorted by label.
 *
 * @param quads - The model's statements (`modelQuads`)
 * @param typeFilter - The rdf:type IRI to filter elements by
 * @param isProperty - Which statements are properties (`propertyStatements`), beyond what their predicate says
 * @param customOf - An element's custom properties (`customPropertiesOf`)
 * @returns Ordered array of column definitions
 */
export function discoverColumns(
  quads: Quad[],
  typeFilter: string,
  members?: ReadonlySet<string>,
  isProperty?: (q: Quad) => boolean,
  customOf?: CustomPropertiesOf,
): CatalogColumn[] {
  const elementIris = elementsOf(quads, typeFilter, members);

  // Collect the properties those elements have
  const predicateSet = new Set<string>();
  for (const q of quads) {
    if (elementIris.has(q.subject.value) && isShown(q, isProperty, customOf)) {
      predicateSet.add(q.predicate.value);
    }
  }

  // Build columns with well-known ones first
  const wellKnownOrder = [SKOS_PREF_LABEL, SKOS_DEFINITION];
  const columns: CatalogColumn[] = [];

  for (const wk of wellKnownOrder) {
    if (predicateSet.has(wk)) {
      columns.push({ predicate: wk, label: iriLabel(wk) });
      predicateSet.delete(wk);
    }
  }

  // The custom properties, a column for each name, by its key.
  const custom = new Map<string, string>();
  if (customOf) for (const iri of elementIris) for (const pair of customOf(iri)) custom.set(customPropertyKey(pair.name), pair.name);

  // Remaining predicates sorted alphabetically by label, the custom properties' among them
  const remaining: CatalogColumn[] = [
    ...[...predicateSet].map((predicate) => ({ predicate, label: iriLabel(predicate) })),
    ...[...custom].map(([predicate, customName]) => ({ predicate, label: customLabel(customName), customName })),
  ];
  remaining.sort((a, b) => a.label.localeCompare(b.label) || a.predicate.localeCompare(b.predicate));
  columns.push(...remaining);

  return columns;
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
  // Build a map of element IRI → its values, by property
  const rowMap = new Map<string, Map<string, Term[]>>();
  for (const iri of elementsOf(quads, typeFilter, members)) {
    rowMap.set(iri, new Map());
  }

  const columnPredicates = new Set(columns.map((c) => c.predicate));
  for (const q of quads) {
    const properties = rowMap.get(q.subject.value);
    if (!properties || !columnPredicates.has(q.predicate.value) || !isShown(q, isProperty, customOf)) continue;
    const values = properties.get(q.predicate.value);
    if (values) values.push(q.object as Term);
    else properties.set(q.predicate.value, [q.object as Term]);
  }

  // Convert to CatalogRow array, each cell's values by text, the rows by name then IRI
  const customColumns = new Set(columns.flatMap((c) => (c.customName !== undefined ? [c.predicate] : [])));
  const rows: CatalogRow[] = [];
  for (const [iri, properties] of rowMap) {
    for (const values of properties.values()) values.sort((a, b) => a.value.localeCompare(b.value) || languageOf(a).localeCompare(languageOf(b)));
    rows.push({ iri, properties, custom: customValues(customOf && customColumns.size > 0 ? customOf(iri) : [], customColumns) });
  }

  rows.sort((a, b) => rowName(a).localeCompare(rowName(b)) || a.iri.localeCompare(b.iri));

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
function rowName(row: CatalogRow): string {
  return selectLocalizedLiteral(row.properties.get(SKOS_PREF_LABEL) ?? [])?.value ?? row.iri;
}

/** A literal's language, `''` for none or for what is no literal. */
function languageOf(term: Term): string {
  return (term.termType === 'Literal' && term.language) || '';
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
  if (as && 'datatype' in as && !fitsDatatype(text, as.datatype)) {
    return `“${text}” is not a valid ${iriLabel(as.datatype)}: nothing was written.`;
  }
  return '';
}

/** A value as its cell shows it: a literal's text, marked with its language where that is not English; a link's IRI. */
function shownValue(term: Term) {
  const language = languageOf(term);
  return language && language !== 'en' ? html`${term.value} <span class="language">${language}</span>` : term.value;
}

/** A custom property's value as its cell shows it: as the Properties tab does, its text marked with its language where that is not English, an amount with its currency. */
function shownCustomValue(said: CustomPropertyValue | undefined) {
  if (!said) return '';
  if (said.currency) return html`${said.value} <span class="language" title="Currency">${said.currency}</span>`;
  return said.language && said.language !== 'en' ? html`${said.value} <span class="language">${said.language}</span>` : said.value;
}

/** How a value added to an empty cell of a column is written: a property's (`writtenAlike`), a custom property's (`customWrittenAlike`). */
type AddedAs = Written | CustomWritten | undefined;

/** How a value added to an empty cell of each column is written: as all the column's values are, where they are alike. */
function addedAsOf(columns: CatalogColumn[], rows: CatalogRow[]): Map<string, AddedAs> {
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
interface CellEdit {
  /** The element of the cell's row, and its name. */
  iri: string;
  name: string;
  text: string;
  refused(text: string): string;
  detail(text: string): CatalogEditDetail;
}

/** How a cell is edited in place (Req 12.6), or why it is not: a property's (`cellEditing`) or a custom property's (`customCellEditing`). */
function cellEditOf(row: CatalogRow, col: CatalogColumn, addedAs: AddedAs): CellEdit | { reason: string } {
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

/** Identifies a cell by its row's element and its column. */
function cellKeyOf(row: CatalogRow, col: CatalogColumn): string {
  return `${row.iri}|${col.predicate}`;
}

/** Returns the element under the mouse. `target` would be the catalog itself, because the table is in its shadow root. */
function under(e: MouseEvent): Element {
  return e.composedPath()[0] as Element;
}

/** Returns the key of the cell under the mouse, or `undefined` if there is none, or if that cell is being edited. */
function cellUnder(e: MouseEvent): string | undefined {
  return under(e).closest<HTMLElement>('[data-cell]')?.dataset.cell;
}

// ── Lit Component ───────────────────────────────────────────────────────

@customElement('catalog-view')
export class CatalogView extends LitElement {
  static override styles = css`
    :host {
      display: block;
      font-family: sans-serif;
      font-size: 13px;
      overflow: auto;
    }

    .catalog-header {
      padding: 8px 12px;
      font-weight: 600;
      font-size: 14px;
      border-bottom: 1px solid #ddd;
    }

    .empty-message {
      padding: 16px 12px;
      color: #888;
      font-style: italic;
    }

    .catalog-toolbar {
      display: flex;
      gap: 8px;
      align-items: center;
      padding: 6px 12px;
      border-bottom: 1px solid #eee;
      font-size: 12px;
      color: #444;
    }

    .type-header {
      padding: 10px 12px 4px;
      font-weight: 600;
      font-size: 12px;
      color: #333;
    }

    td.row-actions {
      width: 1%;
      white-space: nowrap;
    }

    td.row-actions button {
      border: none;
      background: none;
      color: #888;
      cursor: pointer;
    }

    td.row-actions button:hover {
      color: #c5221f;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: auto;
    }

    th {
      text-align: left;
      padding: 6px 10px;
      background: #f5f5f5;
      border-bottom: 2px solid #ddd;
      font-weight: 600;
      font-size: 12px;
      color: #555;
      white-space: nowrap;
    }

    td {
      padding: 4px 10px;
      border-bottom: 1px solid #f0f0f0;
      cursor: pointer;
    }

    tr:hover td {
      background: #e8f0fe;
    }

    tr.selected td {
      background: #d2e3fc;
    }

    .cell-editing {
      padding: 2px 6px;
    }

    .cell-input {
      width: 100%;
      box-sizing: border-box;
      padding: 3px 6px;
      border: 1px solid #1a73e8;
      border-radius: 3px;
      font-size: 13px;
      font-family: inherit;
      outline: none;
      box-shadow: 0 0 0 1px #1a73e8;
    }

    .cell-input[aria-invalid='true'] {
      border-color: #c5221f;
      box-shadow: 0 0 0 1px #c5221f;
    }

    .language {
      margin-left: 4px;
      font-size: 11px;
      color: #888;
    }

    .catalog-notice {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: 6px 12px;
      border-bottom: 1px solid #f0d58c;
      background: #fef7e0;
      font-size: 12px;
      color: #444;
    }
  `;

  /** Reference to the RDF store for querying elements. */
  @property({ attribute: false })
  rdfStore?: RdfStore;

  /** The rdf:type IRI to filter elements by. */
  @property({ type: String })
  typeFilter = '';

  /** The catalog view shown: its members are the rows. Without one, `typeFilter` decides. */
  @property({ type: String })
  viewIri = '';

  /** Changes the catalog's membership (`arch:inView`). */
  @property({ attribute: false })
  viewManager?: ViewManager;

  /** A type's label, as the palette shows it. */
  @property({ attribute: false })
  typeLabelOf: (typeIri: string) => string = iriLabel;

  /** A class and the classes above it: given, a member is grouped by its type as the model's list has it. */
  @property({ attribute: false })
  classesAbove?: ClassesAbove;

  /**
   * Makes a change to the catalog's membership — the elements of a type added, one taken out — as one step to undo on
   * the catalog's tab (Req 12.6): `mount-ui` records it on the tab's canvas. Unset, the change is made as it is.
   */
  @property({ attribute: false })
  record: (apply: () => void) => unknown = (apply) => apply();

  /**
   * Asked before an element is taken out of the catalog. An answer of `false` leaves the element in. `mount-ui`
   * answers so where somebody else in the room has the element selected (Req 7.9), and tells the person why.
   */
  @property({ attribute: false })
  mayRemove: (iri: string) => boolean = () => true;

  /**
   * The members, grouped by type, each with its columns and rows, and how a value added to an empty cell of a column is
   * written: as the column's values all are (Req 12.6).
   */
  @state()
  private _groups: Array<{ typeIri: string; columns: CatalogColumn[]; rows: CatalogRow[]; addedAs: Map<string, AddedAs> }> = [];

  @state()
  private _addable: AddableType[] = [];

  /** IRI of the currently selected row. */
  @property({ type: String })
  selectedIri = '';

  @state()
  private _columns: CatalogColumn[] = [];

  @state()
  private _rows: CatalogRow[] = [];

  /** How a value added to an empty cell of a column is written, by its predicate: as `_groups` has it, for `typeFilter`. */
  private _addedAs = new Map<string, AddedAs>();

  /** Tracks which cell is being edited: `${iri}|${predicate}` or empty. */
  @state()
  private _editingCell = '';

  @state()
  private _editValue = '';

  /** How the cell being edited is: the text it started with, why a text is not written, what asks for it to be. */
  private _editing?: CellEdit;

  /** The text typed was refused, on Enter: the input stays, marked, until the text changes. */
  @state()
  private _refused = false;

  /** What the last edit, or a double-click on a cell not edited in place, said (Req 12.6); empty, nothing. */
  @state()
  private _notice = '';

  /** Whether a text has been refused since the mouse was last pressed. */
  private _justRefused = false;

  /** Whether the model has changed since the table was read. This can be so only while a cell is being edited. */
  private _isBehind = false;

  /** The first press of the last click or double-click in the catalog: its place, and the cell that was there, if any. */
  private _firstPress?: { x: number; y: number; cell?: string };

  /** Set while the mouse button is down on a row. The table is not drawn again until `released`. */
  private _held?: { released: Promise<void>; release(): void };

  constructor() {
    super();
    this.addEventListener('mousedown', this._onPress);
    this.addEventListener('dblclick', this._onDoubleClick);
  }

  override willUpdate(changedProperties: Map<string, unknown>): void {
    if (changedProperties.has('viewIri') || changedProperties.has('typeFilter')) {
      // Another catalog: an edit begun in the last one, and what it said, are not this one's (Req 12.6).
      this._endEdit();
      this._notice = '';
    }
    if (
      changedProperties.has('rdfStore') ||
      changedProperties.has('typeFilter') ||
      changedProperties.has('viewIri')
    ) {
      this._rebuildTable();
    }
  }

  /**
   * Reads the model again, after a change to it. While a cell is being edited, the table stays as it is, and is read
   * again when the cell is closed. Otherwise the cell could move away from the cursor, and its text would be cut off
   * (Req 12.7).
   */
  refresh(): void {
    const edit = this._editing;
    if (!edit) this._rebuildTable();
    else if (!this._closeIfDeleted(edit)) this._isBehind = true;
  }

  /**
   * Saves the text in the cell that is being edited, and closes the cell, as leaving it does. Call it before the catalog
   * is taken off the page or shows another view, because not every browser says then that the cursor has left the cell.
   */
  saveEdit(): void {
    this._commitEdit(true);
  }

  /** Waits until the mouse button is up, so that the click reaches the row that the mouse was pressed on (Req 12.7). */
  protected override scheduleUpdate(): void | Promise<unknown> {
    return this._held ? this._held.released.then(() => super.scheduleUpdate()) : super.scheduleUpdate();
  }

  /**
   * Gives the cursor back to a button whose row was moved in the page. Chrome takes the cursor out of an element that
   * is moved.
   */
  protected override update(changedProperties: Map<string, unknown>): void {
    const focused = this.shadowRoot?.activeElement;
    super.update(changedProperties);
    const wasMoved = focused?.isConnected && this.shadowRoot?.activeElement !== focused;
    if (wasMoved) (focused as HTMLElement).focus({ preventScroll: true });
  }

  override updated(changedProperties: Map<string, unknown>): void {
    // A cell double-clicked takes the focus, its text selected: typed over, or left by a click elsewhere (Req 12.6).
    if (changedProperties.has('_editingCell') && this._editingCell) {
      const input = this.renderRoot.querySelector<HTMLInputElement>('.cell-input');
      input?.focus();
      input?.select();
    }
  }

  private _rebuildTable(): void {
    this._isBehind = false;
    const store = this.rdfStore;
    if (store && this.viewIri) {
      // The model's statements, not the metamodels' (Req 12.5).
      const quads = modelQuads(store);
      const isProperty = propertyStatements(store, quads);
      const customOf = customPropertiesReader(store, quads);
      const members: ViewMember[] = viewMembers(quads, this.viewIri, this.classesAbove);
      const memberIris = new Set(members.map((m) => m.iri));
      const types = [...new Set(members.map((m) => m.typeIri))].sort((a, b) =>
        this.typeLabelOf(a).localeCompare(this.typeLabelOf(b)),
      );
      this._groups = types.map((typeIri) => {
        const columns = discoverColumns(quads, typeIri, memberIris, isProperty, customOf);
        const rows = buildCatalogRows(quads, typeIri, columns, memberIris, isProperty, customOf);
        return { typeIri, columns, rows, addedAs: addedAsOf(columns, rows) };
      });
      this._addable = addableTypes(quads, this.viewIri, this.classesAbove);
      return;
    }
    this._groups = [];

    if (!store || !this.typeFilter) {
      this._columns = [];
      this._rows = [];
      this._addedAs = new Map();
      return;
    }
    const quads = modelQuads(store);
    const isProperty = propertyStatements(store, quads);
    const customOf = customPropertiesReader(store, quads);
    this._columns = discoverColumns(quads, this.typeFilter, undefined, isProperty, customOf);
    this._rows = buildCatalogRows(quads, this.typeFilter, this._columns, undefined, isProperty, customOf);
    this._addedAs = addedAsOf(this._columns, this._rows);
  }

  private _onRowClick(iri: string): void {
    this.selectedIri = iri;
    this.dispatchEvent(
      new CustomEvent<CatalogSelectDetail>('catalog-select', {
        detail: { iri },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** The tables shown: one for each type, or the one of `typeFilter`. */
  private get _tables(): Array<{ columns: CatalogColumn[]; rows: CatalogRow[]; addedAs: Map<string, AddedAs> }> {
    return this.viewIri ? this._groups : [{ columns: this._columns, rows: this._rows, addedAs: this._addedAs }];
  }

  /** Whether the catalog still lists an element. The row that is clicked may be about to go. */
  private _lists(iri: string): boolean {
    return this._tables.some(({ rows }) => rows.some((row) => row.iri === iri));
  }

  /**
   * Remembers which cell the mouse is pressed on, and holds the table still until the button is up. This press may take
   * the cursor out of a cell, which is then closed, and the rows below it move (Req 12.7).
   */
  private readonly _onPress = (e: MouseEvent): void => {
    // The second press of a double-click can be on another cell, because the table has moved since the first.
    if (e.detail < 2) {
      this._firstPress = { x: e.clientX, y: e.clientY, cell: cellUnder(e) };
      this._justRefused = false;
    }
    // On a Mac, a press with Ctrl opens the browser's menu, and no release may follow.
    const isClick = e.button === 0 && !e.ctrlKey;
    if (isClick && under(e).closest('tbody') && !this._held) this._hold();
  };

  /** Holds the table still until the mouse button is up and the click is over. */
  private _hold(): void {
    const listening = new AbortController();
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve)).then(() => {
      listening.abort();
      this._held = undefined;
    });
    this._held = { released, release };
    // The browser sends `click` right after `mouseup`. When the press becomes a drag, for example of selected text, it
    // sends `pointercancel` instead.
    for (const type of ['mouseup', 'pointercancel']) {
      globalThis.addEventListener(type, () => setTimeout(release), { capture: true, signal: listening.signal });
    }
  }

  /** Selects the element of a row. The second click of a double-click can be on another row, so it selects nothing. */
  private _onClick(e: MouseEvent, iri: string): void {
    if (e.detail < 2 && this._lists(iri)) this._onRowClick(iri);
  }

  /** Opens the cell that was under the first press of a double-click (Req 12.7), or says why it is not edited in place. */
  private readonly _onDoubleClick = (e: MouseEvent): void => {
    // The click is over. The table can be drawn, so that the cell gets the cursor at once.
    this._held?.release();
    const first = this._firstPress;
    // If the catalog did not get the first press, `_firstPress` belongs to an earlier click at another place.
    const isFirst = first && Math.hypot(e.clientX - first.x, e.clientY - first.y) <= SAME_PLACE;
    const key = isFirst ? first.cell : cellUnder(e);
    if (key === undefined) return;
    for (const { rows, columns, addedAs } of this._tables) {
      for (const row of rows) {
        const col = columns.find((c) => cellKeyOf(row, c) === key);
        if (col) return this._startEdit(key, cellEditOf(row, col, addedAs.get(col.predicate)));
      }
    }
  };

  /** Edits a cell in place where it can be, and otherwise says why not (Req 12.6). */
  private _startEdit(key: string, edit: CellEdit | { reason: string }): void {
    if ('reason' in edit) {
      this._notice = edit.reason;
      return;
    }
    this._editingCell = key;
    this._editValue = edit.text;
    this._editing = edit;
    this._refused = false;
    // This double-click may have closed another cell, whose text was refused. What was said about it stays.
    if (!this._justRefused) this._notice = '';
  }

  /** Closes the cell being edited, whatever was written, and shows what has changed in the model in the meantime. */
  private _endEdit(): void {
    this._editingCell = '';
    this._editing = undefined;
    this._refused = false;
    if (this._isBehind) this._rebuildTable();
  }

  /**
   * Closes the cell being edited if its element is no longer in the model, because somebody else has deleted it. A text
   * that was typed is not written, and the catalog says so. Returns whether the cell was closed.
   */
  private _closeIfDeleted(edit: CellEdit): boolean {
    const isInModel = (this.rdfStore?.getQuads(nn(edit.iri), nn(RDF_TYPE), null, MODEL_GRAPH) ?? []).length > 0;
    if (isInModel) return false;
    const text = this._editValue;
    this._isBehind = true;
    this._endEdit();
    if (text !== edit.text) this._notice = `“${text}” was not written, because “${edit.name}” has been deleted.`;
    return true;
  }

  /**
   * The text typed, written where it changed (Req 12.6): on Enter, or with the input `left`. Nothing once the edit has
   * ended — by Escape, or by Enter before the blur that the input's going brings. Text its datatype does not admit, or
   * none, is refused with a message: Enter keeps the input, marked; left, it closes.
   */
  private _commitEdit(left = false): void {
    const editing = this._editing;
    if (!editing || this._closeIfDeleted(editing)) return;
    const text = this._editValue;
    if (text === editing.text) {
      this._endEdit();
      return;
    }
    const refused = editing.refused(text);
    if (refused) {
      this._notice = refused;
      this._justRefused = true;
      if (left) this._endEdit();
      else this._refused = true;
      return;
    }
    this._endEdit();
    this._notice = '';
    this.dispatchEvent(new CustomEvent<CatalogEditDetail>('catalog-edit', { detail: editing.detail(text), bubbles: true, composed: true }));

    this._rebuildTable();
  }

  private _onCellKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      this._commitEdit();
    } else if (e.key === 'Escape') {
      // Nothing written: the blur as the input goes finds the edit ended.
      this._endEdit();
      this._notice = '';
    }
  }

  private _renderCell(row: CatalogRow, col: CatalogColumn, addedAs?: AddedAs) {
    const cellKey = cellKeyOf(row, col);

    if (this._editingCell === cellKey) {
      return html`
        <td class="cell-editing">
          <input
            class="cell-input"
            aria-label=${col.label}
            aria-invalid=${this._refused ? 'true' : 'false'}
            .value=${this._editValue}
            @input=${(e: Event) => {
              this._editValue = (e.target as HTMLInputElement).value;
              this._refused = false;
            }}
            @blur=${(e: FocusEvent) => {
              // The cursor stays in the input when only the browser's window loses the focus. The typing can go on after that.
              if (e.target === this.shadowRoot?.activeElement) return;
              // Not an input an earlier edit left, blurred as this one takes the focus.
              if (e.target === this.renderRoot.querySelector('.cell-input')) this._commitEdit(true);
            }}
            @keydown=${(e: KeyboardEvent) => this._onCellKeydown(e)}
          />
        </td>
      `;
    }

    const edit = cellEditOf(row, col, addedAs);
    const shown =
      col.customName !== undefined
        ? (row.custom.get(col.predicate) ?? []).map(({ said }) => html`<div>${shownCustomValue(said)}</div>`)
        : (row.properties.get(col.predicate) ?? []).map((value) => html`<div>${shownValue(value)}</div>`);
    return html`
      <td title=${'reason' in edit ? edit.reason : nothing} data-cell=${cellKey}>
        ${shown}
      </td>
    `;
  }

  private _renderNotice() {
    return this._notice ? html`<div class="catalog-notice" role="alert">${this._notice}</div>` : nothing;
  }

  /** Add the model's elements of a type to the catalog: one step to undo (Req 12.6). */
  private _addType(typeIri: string): void {
    const views = this.viewManager;
    if (!this.rdfStore || !views?.addMember) return;
    const viewIri = this.viewIri;
    const elements = elementsOfType(modelQuads(this.rdfStore), typeIri, this.classesAbove);
    this.record(() => {
      for (const iri of elements) views.addMember!(viewIri, iri);
    });
    this._membersChanged();
  }

  /** Take an element out of the catalog (its membership; the element stays in the model): a step to undo (Req 12.6). */
  private _remove(iri: string): void {
    const views = this.viewManager;
    if (!views?.removeMember || !this._lists(iri) || !this.mayRemove(iri)) return;
    const viewIri = this.viewIri;
    this.record(() => views.removeMember!(viewIri, iri));
    this._membersChanged();
  }

  private _membersChanged(): void {
    this._rebuildTable();
    this.dispatchEvent(
      new CustomEvent('view-members-change', { detail: { viewIri: this.viewIri }, bubbles: true, composed: true }),
    );
  }

  private _renderMembers() {
    const picker = this.viewManager?.addMember
      ? renderAddPicker(this._addable, this.typeLabelOf, (typeIri) => this._addType(typeIri))
      : nothing;
    return html`
      <div class="catalog-header">Catalog</div>
      <div class="catalog-toolbar">${picker}</div>
      ${this._renderNotice()}
      ${this._groups.length === 0
        ? html`<div class="empty-message">This catalog lists no elements yet. Add the elements of a type.</div>`
        : repeat(
            this._groups,
            (group) => group.typeIri,
            (group) => html`
              <div class="type-header">${this.typeLabelOf(group.typeIri)} (${group.rows.length})</div>
              <table>
                <thead>
                  <tr>
                    ${group.columns.map((col) => html`<th>${col.label}</th>`)}
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${repeat(
                    group.rows,
                    (row) => row.iri,
                    (row) => html`
                      <tr class=${this.selectedIri === row.iri ? 'selected' : ''} @click=${(e: MouseEvent) => this._onClick(e, row.iri)}>
                        ${group.columns.map((col) => this._renderCell(row, col, group.addedAs.get(col.predicate)))}
                        <td class="row-actions">
                          ${this.viewManager?.removeMember
                            ? html`<button
                                title="Remove from this catalog (the element stays in the model)"
                                aria-label="Remove from catalog"
                                @click=${(e: Event) => {
                                  e.stopPropagation();
                                  this._remove(row.iri);
                                }}
                              >
                                ✕
                              </button>`
                            : nothing}
                        </td>
                      </tr>
                    `,
                  )}
                </tbody>
              </table>
            `,
          )}
    `;
  }

  override render() {
    if (this.viewIri) return this._renderMembers();
    if (!this.typeFilter) {
      return html`
        <div class="catalog-header">Catalog</div>
        <div class="empty-message">No type filter set</div>
      `;
    }

    if (this._rows.length === 0) {
      return html`
        <div class="catalog-header">Catalog — ${iriLabel(this.typeFilter)}</div>
        <div class="empty-message">No elements of this type</div>
      `;
    }

    return html`
      <div class="catalog-header">Catalog — ${iriLabel(this.typeFilter)}</div>
      ${this._renderNotice()}
      <table>
        <thead>
          <tr>
            ${this._columns.map((col) => html`<th>${col.label}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${this._rows.map(
            (row) => html`
              <tr
                class=${this.selectedIri === row.iri ? 'selected' : ''}
                @click=${(e: MouseEvent) => this._onClick(e, row.iri)}
              >
                ${this._columns.map((col) => this._renderCell(row, col, this._addedAs?.get(col.predicate)))}
              </tr>
            `,
          )}
        </tbody>
      </table>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'catalog-view': CatalogView;
  }
}
