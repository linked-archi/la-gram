/**
 * The list of views under a place's ＋ (Req 24.11, VT-DD-3): a field that narrows it as one types, the model's views by
 * name under *Diagrams*, *Catalogs* and *Matrices* — each with a tab in that place marked — then *New diagram…*,
 * *New catalog…* and *New matrix…*.
 *
 * ↑ ↓ move along it, Enter chooses, Esc or Tab closes it; each puts the focus back on ＋. A press outside closes it
 * and leaves the focus where it went, as does the focus moving elsewhere in the page.
 *
 * It is drawn in the document, over everything (`position: fixed`), as the dialogs are: inside the views' dock, the
 * views' panel would clip it. Purely presentational: a choice is a `view-list-choose` event, `{ viewIri }` or
 * `{ kind }`, which `mount-ui` executes; the list closes itself.
 *
 * Not the named picker (`named-picker.ts`): its list is shown only while its field is focused and open, and its rows
 * are all of one kind, with no actions after them.
 */

import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import type { ViewKind } from '@linked.archi/kernel/model-manager/interfaces.js';

/** A view, as the list shows it. */
export interface ViewListEntry {
  readonly iri: string;
  readonly label: string;
  readonly type: string;
}

/** What is chosen from the list: a view to open in the place, or a kind of view to make there. */
export type ViewListChoice = { readonly viewIri: string } | { readonly kind: ViewKind };

/** The headings the views come under, in this order, and the *New …* entries after them. */
const KINDS: ReadonlyArray<{ readonly kind: ViewKind; readonly heading: string; readonly make: string }> = [
  { kind: 'Diagram', heading: 'Diagrams', make: 'New diagram…' },
  { kind: 'Catalog', heading: 'Catalogs', make: 'New catalog…' },
  { kind: 'Matrix', heading: 'Matrices', make: 'New matrix…' },
];

/** A row: a view, or a kind of view to make. */
type Row = { readonly view: ViewListEntry; readonly heading: string } | { readonly make: ViewKind; readonly label: string };

/** The list's width, and how near the window's edges it may come. */
const WIDTH = 320;
const MARGIN = 8;

@customElement('la-view-list')
export class LaViewList extends LitElement {
  static override styles = css`
    :host {
      position: fixed;
      z-index: 1000;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      width: ${WIDTH}px;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 4px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 13px;
      color: #202124;
    }
    input {
      margin: 8px;
      padding: 4px 6px;
      border: 1px solid #ccc;
      border-radius: 3px;
      font: inherit;
    }
    input:focus {
      outline: none;
      border-color: #1a73e8;
      box-shadow: 0 0 0 1px #1a73e8;
    }
    .rows {
      overflow: auto;
      padding-bottom: 4px;
    }
    .group {
      padding: 6px 10px 2px;
      font-size: 11px;
      font-weight: 600;
      color: #5f6368;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    .option {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      cursor: pointer;
    }
    .option.active {
      background: #e8f0fe;
    }
    .name {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* A view with a tab in the place. */
    .here {
      flex: none;
      color: #1a73e8;
      font-size: 10px;
    }
    .option.make .name {
      color: #1a73e8;
    }
    hr {
      border: 0;
      border-top: 1px solid #e8eaed;
      margin: 4px 0;
    }
    .hint {
      padding: 4px 10px;
      color: #80868b;
      font-size: 12px;
    }
    .hint:empty {
      padding: 0;
    }
  `;

  /** The model's views. */
  @property({ attribute: false }) views: readonly ViewListEntry[] = [];
  /** The views that have a tab in the place, by IRI: marked. */
  @property({ attribute: false }) here: ReadonlySet<string> = new Set();
  /** ＋, under which the list opens, and which takes the focus back. */
  @property({ attribute: false }) anchor: HTMLElement | undefined;

  @state() private _text = '';
  @state() private _active = 0;

  @query('input') private _input?: HTMLInputElement;

  constructor() {
    super();
    // A press on the list but off its field — a heading, a row, its edge — keeps the focus in the field, and its keys.
    this.addEventListener('mousedown', (e) => {
      if (e.composedPath()[0] !== this._input) e.preventDefault();
    });
  }

  /**
   * Open under `anchor`, the field focused: appended to the document, `aria-expanded` set on ＋. Closed again by
   * {@link close}, by a choice, Esc, Tab, a press outside or the focus moving elsewhere.
   */
  open(anchor: HTMLElement): void {
    this.anchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    if (!this.isConnected) document.body.append(this);
    this.place();
    document.addEventListener('pointerdown', this.onOutside, true);
    globalThis.addEventListener?.('resize', this.place);
    void this.updateComplete.then(() => this._input?.focus());
  }

  /** Closed: out of the document, ＋ no longer expanded — and focused again, unless `refocus` is false. */
  close(refocus = true): void {
    if (!this.isConnected) return;
    document.removeEventListener('pointerdown', this.onOutside, true);
    globalThis.removeEventListener?.('resize', this.place);
    this.anchor?.setAttribute('aria-expanded', 'false');
    this.remove();
    if (refocus && this.anchor?.isConnected) this.anchor.focus();
    this.dispatchEvent(new CustomEvent('view-list-closed'));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('pointerdown', this.onOutside, true);
    globalThis.removeEventListener?.('resize', this.place);
  }

  /** Under ＋, inside the window: above it if there is more room there, as the named picker's list is placed. */
  private place = (): void => {
    const box = this.anchor?.getBoundingClientRect?.();
    if (!box) return;
    const height = globalThis.innerHeight ?? 800;
    const width = globalThis.innerWidth ?? 1200;
    const below = height - box.bottom - MARGIN;
    const above = box.top - MARGIN;
    const up = below < 200 && above > below;
    const room = Math.max(120, Math.min(440, up ? above : below));
    const left = Math.max(MARGIN, Math.min(box.left, width - WIDTH - MARGIN));
    this.style.left = `${left}px`;
    this.style.maxHeight = `${room}px`;
    if (up) {
      this.style.top = '';
      this.style.bottom = `${height - box.top + 2}px`;
    } else {
      this.style.bottom = '';
      this.style.top = `${box.bottom + 2}px`;
    }
  };

  /** A press outside the list closes it; not one on ＋, whose click closes it (`mount-ui`), as a toggle. */
  private onOutside = (e: Event): void => {
    const path = e.composedPath();
    if (path.includes(this) || (this.anchor && path.includes(this.anchor))) return;
    this.close(false);
  };

  /** The rows shown, in order: the views matching what is typed, by kind and name, then the *New …* entries. */
  rows(): Row[] {
    const query = this._text.trim().toLowerCase();
    const rows: Row[] = [];
    for (const { kind, heading } of KINDS) {
      const matching = this.views
        .filter((v) => v.type === kind && (!query || nameOf(v).toLowerCase().includes(query)))
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base', numeric: true }));
      for (const view of matching) rows.push({ view, heading });
    }
    for (const { kind, make } of KINDS) rows.push({ make: kind, label: make });
    return rows;
  }

  private choose(row: Row | undefined): void {
    if (!row) return;
    const choice: ViewListChoice = 'view' in row ? { viewIri: row.view.iri } : { kind: row.make };
    this.close();
    this.dispatchEvent(new CustomEvent<ViewListChoice>('view-list-choose', { detail: choice }));
  }

  private onKeyDown(e: KeyboardEvent): void {
    // While an input method composes a name, Enter commits it, Esc cancels it and the arrows pick its candidates: the keys
    // are its own, neither the list's nor the page's (the shell's Esc restores a maximized panel). Safari says so by the
    // key code alone.
    if (e.isComposing || e.keyCode === 229) {
      e.stopPropagation();
      return;
    }
    const rows = this.rows();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length === 0) return;
      this._active = (this._active + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
      void this.updateComplete.then(() => this.renderRoot.querySelector('.option.active')?.scrollIntoView?.({ block: 'nearest' }));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      this.choose(rows[this._active]);
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      // Not the page's Esc too (a maximized panel restored, a selection dropped): only the list closes.
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  }

  /** The focus gone elsewhere in the page: closed, the focus left there. */
  private onFocusOut(e: FocusEvent): void {
    const to = e.relatedTarget;
    if (to instanceof Node && !this.shadowRoot?.contains(to) && !this.contains(to)) this.close(false);
  }

  override render() {
    const rows = this.rows();
    const active = Math.min(this._active, rows.length - 1);
    let heading: string | undefined;
    // Nothing typed matches a view: said outside the list, whose rows are options only, by a status there from the
    // start, as one is heard only when what it holds changes.
    const noMatch = Boolean(this._text.trim()) && !rows.some((row) => 'view' in row);
    return html`
      <input
        type="text"
        role="combobox"
        aria-label="Find a view"
        aria-expanded="true"
        aria-controls="views"
        aria-activedescendant=${`row-${active}`}
        autocomplete="off"
        placeholder="Find a view"
        .value=${this._text}
        @input=${(e: Event) => {
          this._text = (e.target as HTMLInputElement).value;
          this._active = 0;
        }}
        @keydown=${(e: KeyboardEvent) => this.onKeyDown(e)}
        @focusout=${(e: FocusEvent) => this.onFocusOut(e)}
      />
      <div class="hint" role="status">${noMatch ? 'No view by that name.' : ''}</div>
      <div class="rows" id="views" role="listbox" aria-label="Views">
        ${rows.map((row, i) => {
          if ('view' in row) {
            const first = row.heading !== heading;
            heading = row.heading;
            const here = this.here.has(row.view.iri);
            return html`${first ? html`<div class="group" role="presentation">${row.heading}</div>` : nothing}
              <div
                class="option ${i === active ? 'active' : ''}"
                id=${`row-${i}`}
                role="option"
                aria-selected=${i === active ? 'true' : 'false'}
                aria-label=${`${nameOf(row.view)}${kindOf(row.view)}${here ? ', has a tab here' : ''}`}
                data-view=${row.view.iri}
                title=${nameOf(row.view)}
                @mouseenter=${() => (this._active = i)}
                @click=${() => this.choose(row)}
              >
                <span class="name">${nameOf(row.view)}</span>
                ${here ? html`<span class="here" title="It has a tab here">●</span>` : nothing}
              </div>`;
          }
          const first = i === 0 || 'view' in (rows[i - 1] as Row);
          return html`${first ? html`<hr role="none" />` : nothing}
            <div
              class="option make ${i === active ? 'active' : ''}"
              id=${`row-${i}`}
              role="option"
              aria-selected=${i === active ? 'true' : 'false'}
              data-make=${row.make}
              @mouseenter=${() => (this._active = i)}
              @click=${() => this.choose(row)}
            >
              <span class="name">${row.label}</span>
            </div>`;
        })}
      </div>
    `;
  }
}

/** A view's name as the list shows it, and as the tabs do. */
function nameOf(view: ViewListEntry): string {
  return view.label || 'Untitled view';
}

/**
 * A catalog's and a matrix's kind after its name, as its tab says it: the headings show it, but the field keeps the
 * focus, so assistive technology hears the rows' names alone.
 */
function kindOf(view: ViewListEntry): string {
  return view.type === 'Diagram' ? '' : ` (${view.type.toLowerCase()})`;
}

declare global {
  interface HTMLElementTagNameMap {
    'la-view-list': LaViewList;
  }
}
