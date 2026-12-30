/**
 * The review of a CSV file, before it is imported into a catalog (Req 12.9). It lists the values that change, the
 * elements that join the catalog, and what the import does not use, with the reasons (Req 12.12).
 *
 * The review is a control in a dialog. The dialog has the buttons (`src/ui/csv-import.ts`), and nothing is changed here.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { ImportPlan, PlannedEdit } from '../../csv/import-plan.js';

/** The largest number of lines that a list shows. */
export const MAX_REVIEW_LINES = 200;

/** Returns whether an import would change anything in the model. */
export function changesAnything({ listed, edits }: ImportPlan): boolean {
  return listed.length + edits.length > 0;
}

/** Returns what an import would do, and how much of the file it does not use, each in a sentence of its own. */
export function planSummary(plan: ImportPlan): string[] {
  const { edits, listed, notUsed } = plan;
  const changes = [
    ...(edits.length > 0 ? [`${count(edits.length, 'value')} ${edits.length === 1 ? 'changes' : 'change'} in ${count(elementsIn(edits), 'element')}`] : []),
    ...(listed.length > 0 ? [`${count(listed.length, 'element')} ${listed.length === 1 ? 'joins' : 'join'} the catalog`] : []),
  ];
  // A row that is not used can differ from the model.
  const nothing = notUsed.length > 0 ? 'An import of this file would change nothing.' : 'Nothing in this file differs from the model.';
  return [
    changesAnything(plan) ? `${changes.join(', and ')}.` : nothing,
    ...(notUsed.length > 0 ? [`${notUsedCounts(plan)} ${notUsed.length === 1 ? 'is' : 'are'} not used.`] : []),
  ];
}

/** Returns the message after an import, such as *applications.csv: 40 values changed in 31 elements. 1 row was not used.* */
export function importedMessage(fileName: string, plan: ImportPlan): string {
  const { edits, listed, notUsed } = plan;
  const changes = [
    ...(edits.length > 0 ? [`${count(edits.length, 'value')} changed in ${count(elementsIn(edits), 'element')}`] : []),
    ...(listed.length > 0 ? [`${count(listed.length, 'element')} added to the catalog`] : []),
  ];
  const left = notUsed.length > 0 ? ` ${notUsedCounts(plan)} ${notUsed.length === 1 ? 'was' : 'were'} not used.` : '';
  return `${fileName}: ${changes.join(', ')}.${left}`;
}

/** Returns how many columns, rows and cells are not used, such as *1 column, 3 rows and 5 cells*. */
function notUsedCounts({ notUsed }: ImportPlan): string {
  const counts = (['column', 'row', 'cell'] as const).flatMap((what) => {
    const n = notUsed.filter((each) => each.what === what).length;
    return n > 0 ? [count(n, what)] : [];
  });
  return counts.length > 1 ? `${counts.slice(0, -1).join(', ')} and ${counts.at(-1)}` : counts.join('');
}

function count(n: number, what: string): string {
  return `${n.toLocaleString('en')} ${what}${n === 1 ? '' : 's'}`;
}

function elementsIn(edits: readonly PlannedEdit[]): number {
  return new Set(edits.map(({ detail }) => detail.elementIri)).size;
}

@customElement('csv-review')
export class CsvReview extends LitElement {
  static override styles = css`
    :host {
      display: block;
      font-size: 13px;
      color: #202124;
    }

    .summary {
      margin-bottom: 10px;
    }

    details {
      border-top: 1px solid #e8eaed;
      padding: 6px 0;
    }

    summary {
      cursor: pointer;
      font-weight: 600;
    }

    table {
      width: 100%;
      margin-top: 6px;
      border-collapse: collapse;
      table-layout: fixed;
    }

    th {
      text-align: left;
      font-size: 12px;
      color: #5f6368;
    }

    th,
    td {
      padding: 3px 8px 3px 0;
      border-bottom: 1px solid #f1f3f4;
      vertical-align: top;
      overflow-wrap: anywhere;
    }

    /* A value can have several lines. */
    td {
      white-space: pre-wrap;
    }

    .row {
      width: 3.5em;
    }

    .now {
      color: #5f6368;
    }

    ul {
      list-style: none;
      margin: 6px 0 0;
      padding: 0;
    }

    li {
      padding: 2px 0;
      overflow-wrap: anywhere;
    }

    .more {
      padding-top: 4px;
      color: #5f6368;
    }

    .copy {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 6px;
    }

    button {
      font: inherit;
      font-size: 12px;
      padding: 2px 8px;
      border: 1px solid #dadce0;
      border-radius: 3px;
      background: #fff;
      cursor: pointer;
    }

    textarea {
      width: 100%;
      box-sizing: border-box;
      margin-top: 6px;
      font: inherit;
    }
  `;

  @property({ attribute: false })
  plan: ImportPlan = { listed: [], edits: [], notUsed: [] };

  /** What pressing *Copy the list* did. If the browser does not allow it, the whole list is shown to be copied by hand. */
  @state() private _copied?: 'done' | 'by hand';

  /** A review has nothing to fill in. The dialog reads the value of each of its controls. */
  readonly value = '';

  private async _copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this._notUsedText());
      this._copied = 'done';
    } catch {
      this._copied = 'by hand';
      await this.updateComplete;
      this.renderRoot.querySelector('textarea')?.select();
    }
  }

  private _notUsedText(): string {
    return this.plan.notUsed.map(({ text }) => text).join('\n');
  }

  override render() {
    const { edits, listed, notUsed } = this.plan;
    return html`
      <div class="summary">${planSummary(this.plan).map((line) => html`<div>${line}</div>`)}</div>
      ${section('Changed values', edits, true, (shown) => changedValues(shown))}
      ${section('Elements that join the catalog', listed, edits.length === 0, (shown) =>
        table(['Row', 'Element', 'Type'], shown.map(({ row, name, type }) => html`<td>${row}</td><td>${name}</td><td>${type}</td>`)),
      )}
      ${section(
        'Not used',
        notUsed,
        true,
        (shown) => html`
          <div class="copy">
            <button type="button" @click=${() => void this._copy()}>Copy the list</button>
            <span role="status">
              ${this._copied === 'done' ? 'Copied.' : this._copied ? 'The browser does not allow it. Copy the text below by hand.' : nothing}
            </span>
          </div>
          ${this._copied === 'by hand'
            ? html`<textarea readonly rows="8" aria-label="What is not used" .value=${this._notUsedText()}></textarea>`
            : html`<ul>
                ${shown.map(({ text }) => html`<li>${text}</li>`)}
              </ul>`}
        `,
      )}
    `;
  }
}

/** Draws a part of the review under a heading that opens and closes it, or nothing if the part has no lines. */
function section<T>(title: string, lines: readonly T[], isOpen: boolean, draw: (shown: readonly T[]) => TemplateResult) {
  if (lines.length === 0) return nothing;
  const more = lines.length - MAX_REVIEW_LINES;
  return html`<details ?open=${isOpen}>
    <summary>${title} (${lines.length.toLocaleString('en')})</summary>
    ${draw(lines.slice(0, MAX_REVIEW_LINES))}
    ${more > 0 ? html`<div class="more">… and ${more.toLocaleString('en')} more.</div>` : nothing}
  </details>`;
}

function changedValues(edits: readonly PlannedEdit[]): TemplateResult {
  return table(
    ['Row', 'Element', 'Property', 'Now', 'After'],
    edits.map(({ row, element, property, now, after }) => {
      // A space at the end of a value cannot be seen without quotation marks. The value after the import has none.
      const isSpaceOnly = now.trim() === after;
      const shown = (text: string) => (isSpaceOnly ? `“${text}”` : text);
      return html`<td>${row}</td><td>${element}</td><td>${property}</td><td class="now">${shown(now)}</td><td>${shown(after)}</td>`;
    }),
  );
}

function table(headings: readonly string[], rows: readonly TemplateResult[]): TemplateResult {
  return html`<table>
    <thead>
      <tr>
        ${headings.map((heading) => html`<th class=${heading === 'Row' ? 'row' : nothing}>${heading}</th>`)}
      </tr>
    </thead>
    <tbody>
      ${rows.map((cells) => html`<tr>${cells}</tr>`)}
    </tbody>
  </table>`;
}

declare global {
  interface HTMLElementTagNameMap {
    'csv-review': CsvReview;
  }
}
