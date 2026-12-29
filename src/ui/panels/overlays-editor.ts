/**
 * The list of the model's overlays in *Model settings*: a row for each overlay, with its name to change, what it
 * holds, and a button that deletes it (Req 3.52).
 *
 * Nothing changes in the model while the list is edited. The list keeps what was edited, and its {@link value} says
 * what to change. The host writes that when *Apply* is pressed.
 */

import { LitElement, css, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { sameOverlayName } from '../canvas/annotating.js';

/** One of the model's overlays, as the list shows it. */
export interface OverlayRow {
  iri: string;
  name: string;
  /** What the overlay holds, in words: *8 annotations and 2 highlights in 3 diagrams*. */
  holds: string;
}

/** What to change in the model's overlays. */
export interface OverlaysEdit {
  /** The new names, by the IRI of each overlay that was renamed. An overlay that keeps its name is not listed. */
  renamed: Record<string, string>;
  /** The IRIs of the overlays to delete. */
  deleted: string[];
}

/** Reads the value of the list. Returns `undefined` if a dialog gives none, because it does not show the list. */
export function overlaysEditOf(value: unknown): OverlaysEdit | undefined {
  return typeof value === 'string' && value !== '' ? (JSON.parse(value) as OverlaysEdit) : undefined;
}

/**
 * Returns the overlay whose name is the new name of another one, once the changes are made. Returns `undefined` if
 * every new name is free. Two overlays that already had one name, and keep it, are left alone.
 */
export function overlayNamedTwice(
  overlays: readonly Pick<OverlayRow, 'iri' | 'name'>[],
  { renamed, deleted }: OverlaysEdit,
): { iri: string; name: string } | undefined {
  const after = overlays.filter(({ iri }) => !deleted.includes(iri)).map(({ iri, name }) => ({ iri, name: renamed[iri] ?? name }));
  return after.find(({ iri, name }) => renamed[iri] !== undefined && after.some((other) => other.iri !== iri && sameOverlayName(other.name, name)));
}

@customElement('overlays-editor')
export class OverlaysEditor extends LitElement {
  static override styles = css`
    :host {
      display: block;
      font-size: 13px;
      color: #202124;
    }

    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 2px 0;
    }

    input {
      flex: 0 1 200px;
      min-width: 90px;
      font: inherit;
      padding: 3px 5px;
      border: 1px solid #dadce0;
      border-radius: 3px;
    }

    .holds {
      flex: 1;
      color: #5f6368;
      font-size: 12px;
    }

    .deleted .holds {
      color: #b3261e;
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
  `;

  /** The model's overlays when the dialog opened, the one drawn on top first. */
  @property({ attribute: false })
  overlays: OverlayRow[] = [];

  /** The names as they were typed, by the IRI of the overlay. */
  @state() private _names: Readonly<Record<string, string>> = {};

  /** The overlays marked to be deleted. */
  @state() private _deleted: ReadonlySet<string> = new Set();

  /** What to change, as the JSON of an {@link OverlaysEdit}. A dialog reads the value of a control as text. */
  get value(): string {
    const kept = this.overlays.filter(({ iri }) => !this._deleted.has(iri));
    const renamed = kept.flatMap(({ iri, name }) => {
      const typed = this._names[iri]?.trim();
      return typed === undefined || typed === name ? [] : [[iri, typed] as const];
    });
    return JSON.stringify({ renamed: Object.fromEntries(renamed), deleted: [...this._deleted] } satisfies OverlaysEdit);
  }

  /** Puts the cursor in the first name. The dialog asks for it before the list is drawn, so this waits for that. */
  override focus(): void {
    void this.updateComplete.then(() => this.shadowRoot?.querySelector('input')?.focus());
  }

  private _mark(iri: string, deleted: boolean): void {
    const next = new Set(this._deleted);
    if (deleted) next.add(iri);
    else next.delete(iri);
    this._deleted = next;
  }

  override render() {
    return html`${repeat(
      this.overlays,
      ({ iri }) => iri,
      ({ iri, name, holds }) => {
        const deleted = this._deleted.has(iri);
        return html`<div class=${deleted ? 'row deleted' : 'row'} data-overlay=${iri}>
          <input
            type="text"
            aria-label=${`Name of ${name}`}
            .value=${this._names[iri] ?? name}
            ?disabled=${deleted}
            @input=${(event: Event) => (this._names = { ...this._names, [iri]: (event.target as HTMLInputElement).value })}
          />
          <span class="holds">${deleted ? html`Deleted with <em>Apply</em>: ${holds}` : holds}</span>
          ${deleted
            ? html`<button type="button" title=${`Keep ${name}`} aria-label=${`Keep ${name}`} @click=${() => this._mark(iri, false)}>Keep</button>`
            : html`<button type="button" title=${`Delete ${name}`} aria-label=${`Delete ${name}`} @click=${() => this._mark(iri, true)}>×</button>`}
        </div>`;
      },
    )}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'overlays-editor': OverlaysEditor;
  }
}
