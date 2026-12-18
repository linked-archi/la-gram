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
 * A cell shows every value its element has (Req 12.6). Double-clicked, a cell
 * holding one literal — or none, in a column whose values are all written alike
 * — is edited in place: where the text changed, `catalog-edit` asks `mount-ui`
 * to replace that value, in its language and of its datatype, the property's
 * other values left. Text its datatype does not admit is refused, with a
 * message. A cell holding several values or a link is changed in Properties.
 */

import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { Quad, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { selectLocalizedLiteral } from '@linked.archi/kernel/rdf-engine/localized-text.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { fitsDatatype } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { isNoProperty, propertyStatements } from '../concept-properties.js';
import { addableTypes, elementsOfType, renderAddPicker, viewMembers, type AddableType, type ClassesAbove, type ViewMember } from './view-members.js';

// ── Well-known predicate IRIs ───────────────────────────────────────────

const RDF_TYPE = NAMESPACES.rdf + 'type';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';
const XSD_STRING = NAMESPACES.xsd + 'string';

/** A single row in the catalog table. */
export interface CatalogRow {
  /** IRI of the element. */
  iri: string;
  /** Each column's values, by its predicate: every one the element has, by text (Req 12.6). */
  properties: Map<string, Term[]>;
}

/**
 * A cell edited in place (Req 12.6), for `mount-ui` to write as the Properties tab's edits are written: the value
 * `previous` replaced by the text typed, in `language`, else of `datatype` — the value's own, or as its column's
 * values are written — and the property's other values left.
 */
export interface CatalogEditDetail {
  elementIri: string;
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
}

/** Detail emitted when a row is clicked/selected. */
export interface CatalogSelectDetail {
  iri: string;
}

/** Column definition for the catalog table. */
export interface CatalogColumn {
  /** Full predicate IRI. */
  predicate: string;
  /** Human-readable header label. */
  label: string;
}

/** How a literal is written: in its language, else of its datatype — `xsd:string` for text in no language. */
export type Written = { language: string } | { datatype: string };

/** How a cell is edited in place (Req 12.6): the text it starts with, the value it replaces, how it is written; or why not. */
export type CellEditing =
  | { editable: true; text: string; previous?: Term; as: Written }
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
function isShown(q: Quad, isProperty?: (q: Quad) => boolean): boolean {
  return q.object.termType !== 'Quad' && !isNoProperty(q.predicate.value) && (isProperty?.(q) ?? true);
}

/**
 * Discovers the columns of a catalog's table: the properties its elements of `typeFilter` have (of `members`, when
 * given), each one shown (`isShown`). skos:prefLabel and skos:definition are placed first if present, the rest
 * sorted by label.
 *
 * @param quads - The model's statements (`modelQuads`)
 * @param typeFilter - The rdf:type IRI to filter elements by
 * @param isProperty - Which statements are properties (`propertyStatements`), beyond what their predicate says
 * @returns Ordered array of column definitions
 */
export function discoverColumns(
  quads: Quad[],
  typeFilter: string,
  members?: ReadonlySet<string>,
  isProperty?: (q: Quad) => boolean,
): CatalogColumn[] {
  const elementIris = elementsOf(quads, typeFilter, members);

  // Collect the properties those elements have
  const predicateSet = new Set<string>();
  for (const q of quads) {
    if (elementIris.has(q.subject.value) && isShown(q, isProperty)) {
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

  // Remaining predicates sorted alphabetically by label
  const remaining = [...predicateSet].sort((a, b) => iriLabel(a).localeCompare(iriLabel(b)));
  for (const pred of remaining) {
    columns.push({ predicate: pred, label: iriLabel(pred) });
  }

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
 * @returns Array of CatalogRow objects, by name, then IRI
 */
export function buildCatalogRows(
  quads: Quad[],
  typeFilter: string,
  columns: CatalogColumn[],
  members?: ReadonlySet<string>,
  isProperty?: (q: Quad) => boolean,
): CatalogRow[] {
  // Build a map of element IRI → its values, by property
  const rowMap = new Map<string, Map<string, Term[]>>();
  for (const iri of elementsOf(quads, typeFilter, members)) {
    rowMap.set(iri, new Map());
  }

  const columnPredicates = new Set(columns.map((c) => c.predicate));
  for (const q of quads) {
    const properties = rowMap.get(q.subject.value);
    if (!properties || !columnPredicates.has(q.predicate.value) || !isShown(q, isProperty)) continue;
    const values = properties.get(q.predicate.value);
    if (values) values.push(q.object as Term);
    else properties.set(q.predicate.value, [q.object as Term]);
  }

  // Convert to CatalogRow array, each cell's values by text, the rows by name then IRI
  const rows: CatalogRow[] = [];
  for (const [iri, properties] of rowMap) {
    for (const values of properties.values()) values.sort((a, b) => a.value.localeCompare(b.value) || languageOf(a).localeCompare(languageOf(b)));
    rows.push({ iri, properties });
  }

  rows.sort((a, b) => rowName(a).localeCompare(rowName(b)) || a.iri.localeCompare(b.iri));

  return rows;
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

/** Why `text` is not written as a value written `as` (Req 12.6), or `''`: none is typed, or its datatype does not admit it. */
export function refusal(text: string, as: Written): string {
  if (text.trim() === '') return 'Nothing was written: a value is removed in Properties.';
  if ('datatype' in as && !fitsDatatype(text, as.datatype)) {
    return `“${text}” is not a valid ${iriLabel(as.datatype)}: nothing was written.`;
  }
  return '';
}

/** A value as its cell shows it: a literal's text, marked with its language where that is not English; a link's IRI. */
function shownValue(term: Term) {
  const language = languageOf(term);
  return language && language !== 'en' ? html`${term.value} <span class="language">${language}</span>` : term.value;
}

/** How a value added to an empty cell of each column is written: as all the column's values are, where they are alike. */
function addedAsOf(columns: CatalogColumn[], rows: CatalogRow[]): Map<string, Written | undefined> {
  return new Map(columns.map((c) => [c.predicate, writtenAlike(rows.flatMap((row) => row.properties.get(c.predicate) ?? []))]));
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
   * The members, grouped by type, each with its columns and rows, and how a value added to an empty cell of a column is
   * written: as the column's values all are (Req 12.6).
   */
  @state()
  private _groups: Array<{ typeIri: string; columns: CatalogColumn[]; rows: CatalogRow[]; addedAs: Map<string, Written | undefined> }> = [];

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
  private _addedAs = new Map<string, Written | undefined>();

  /** Tracks which cell is being edited: `${iri}|${predicate}` or empty. */
  @state()
  private _editingCell = '';

  @state()
  private _editValue = '';

  /** How the cell being edited is: the text it started with, the value it replaces, how it is written. */
  private _editing?: Extract<CellEditing, { editable: true }>;

  /** The text typed was refused, on Enter: the input stays, marked, until the text changes. */
  @state()
  private _refused = false;

  /** What the last edit, or a double-click on a cell not edited in place, said (Req 12.6); empty, nothing. */
  @state()
  private _notice = '';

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

  /** Re-read the store: after a change to the model. */
  refresh(): void {
    this._rebuildTable();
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
    if (this.rdfStore && this.viewIri) {
      // The model's statements, not the metamodels' (Req 12.5).
      const quads = modelQuads(this.rdfStore);
      const isProperty = propertyStatements(this.rdfStore, quads);
      const members: ViewMember[] = viewMembers(quads, this.viewIri, this.classesAbove);
      const memberIris = new Set(members.map((m) => m.iri));
      const types = [...new Set(members.map((m) => m.typeIri))].sort((a, b) =>
        this.typeLabelOf(a).localeCompare(this.typeLabelOf(b)),
      );
      this._groups = types.map((typeIri) => {
        const columns = discoverColumns(quads, typeIri, memberIris, isProperty);
        const rows = buildCatalogRows(quads, typeIri, columns, memberIris, isProperty);
        return { typeIri, columns, rows, addedAs: addedAsOf(columns, rows) };
      });
      this._addable = addableTypes(quads, this.viewIri, this.classesAbove);
      return;
    }
    this._groups = [];

    if (!this.rdfStore || !this.typeFilter) {
      this._columns = [];
      this._rows = [];
      this._addedAs = new Map();
      return;
    }
    const quads = modelQuads(this.rdfStore);
    const isProperty = propertyStatements(this.rdfStore, quads);
    this._columns = discoverColumns(quads, this.typeFilter, undefined, isProperty);
    this._rows = buildCatalogRows(quads, this.typeFilter, this._columns, undefined, isProperty);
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

  /** A cell double-clicked: edited in place where it can be, else what says why not (Req 12.6). */
  private _startEdit(iri: string, predicate: string, editing: CellEditing): void {
    if (!editing.editable) {
      this._notice = editing.reason;
      return;
    }
    this._editingCell = `${iri}|${predicate}`;
    this._editValue = editing.text;
    this._editing = editing;
    this._refused = false;
    this._notice = '';
  }

  /** The edit ended, whatever it wrote. */
  private _endEdit(): void {
    this._editingCell = '';
    this._editing = undefined;
    this._refused = false;
  }

  /**
   * The text typed, written where it changed (Req 12.6): on Enter, or with the input `left`. Nothing once the edit has
   * ended — by Escape, or by Enter before the blur that the input's going brings. Text its datatype does not admit, or
   * none, is refused with a message: Enter keeps the input, marked; left, it closes.
   */
  private _commitEdit(iri: string, predicate: string, left = false): void {
    const editing = this._editing;
    if (!editing) return;
    const text = this._editValue;
    if (text === editing.text) {
      this._endEdit();
      return;
    }
    const refused = refusal(text, editing.as);
    if (refused) {
      this._notice = refused;
      if (left) this._endEdit();
      else this._refused = true;
      return;
    }
    this._endEdit();
    this._notice = '';
    const previous = editing.previous;
    this.dispatchEvent(
      new CustomEvent<CatalogEditDetail>('catalog-edit', {
        detail: {
          elementIri: iri,
          predicate,
          value: text,
          ...(previous ? { previous: previous.value, previousLanguage: languageOf(previous) } : {}),
          ...editing.as,
        },
        bubbles: true,
        composed: true,
      }),
    );

    this._rebuildTable();
  }

  private _onCellKeydown(e: KeyboardEvent, iri: string, predicate: string): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      this._commitEdit(iri, predicate);
    } else if (e.key === 'Escape') {
      // Nothing written: the blur as the input goes finds the edit ended.
      this._endEdit();
      this._notice = '';
    }
  }

  private _renderCell(row: CatalogRow, col: CatalogColumn, addedAs?: Written) {
    const cellKey = `${row.iri}|${col.predicate}`;
    const values = row.properties.get(col.predicate) ?? [];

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
              // Not an input an earlier edit left, blurred as this one takes the focus.
              if (e.target === this.renderRoot.querySelector('.cell-input')) this._commitEdit(row.iri, col.predicate, true);
            }}
            @keydown=${(e: KeyboardEvent) => this._onCellKeydown(e, row.iri, col.predicate)}
          />
        </td>
      `;
    }

    const editing = cellEditing(values, addedAs);
    return html`
      <td title=${editing.editable ? nothing : editing.reason} @dblclick=${() => this._startEdit(row.iri, col.predicate, editing)}>
        ${values.map((value) => html`<div>${shownValue(value)}</div>`)}
      </td>
    `;
  }

  private _renderNotice() {
    return this._notice ? html`<div class="catalog-notice" role="alert">${this._notice}</div>` : nothing;
  }

  /** Add the model's elements of a type to the catalog. */
  private _addType(typeIri: string): void {
    if (!this.rdfStore || !this.viewManager?.addMember) return;
    for (const iri of elementsOfType(modelQuads(this.rdfStore), typeIri, this.classesAbove)) this.viewManager.addMember(this.viewIri, iri);
    this._membersChanged();
  }

  /** Take an element out of the catalog (its membership; the element stays in the model). */
  private _remove(iri: string): void {
    this.viewManager?.removeMember?.(this.viewIri, iri);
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
        : this._groups.map(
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
                  ${group.rows.map(
                    (row) => html`
                      <tr class=${this.selectedIri === row.iri ? 'selected' : ''} @click=${() => this._onRowClick(row.iri)}>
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
                @click=${() => this._onRowClick(row.iri)}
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
