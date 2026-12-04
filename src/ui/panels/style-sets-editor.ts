/**
 * *File › Settings… › Styles* (Req 3.39): the open model's style sets, to change as a whole and apply as one step.
 *
 * A set a section: its name, then its styles as a grid — a row a style, its name and a preview a presentation, *Every
 * presentation* first, a look not given for one faded (core-vis 0.11: a named style's look for a context, over its
 * look for every one). A preview clicked opens that look under the grid with the Appearance tab's fields
 * (`look-fields.ts`); for a presentation, *Same as every presentation* takes it away. Styles and sets are made,
 * renamed and deleted here. What is edited stays here until the dialog is applied: {@link value} is the sets as
 * edited, which the host writes with the kernel's `styleSetsEditChange`.
 */

import { LitElement, css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import type { Appearance, AppearanceChanges, AppearanceKey } from '@linked.archi/kernel/model-manager/appearance.js';
import type { StyleSetEdit } from '@linked.archi/kernel/model-manager/style-sets.js';
import { APPEARANCE_FIELDS, elementDefaults } from '../appearance-selection.js';
import { lookFieldStyles, renderLookFields, renderLookPreview } from './look-fields.js';

/** A line's own keys: shown for a style that sets them, as one saved from a line from a note does. */
const LINE_ONLY_KEYS: readonly AppearanceKey[] = ['lineStyle', 'sourceDecor', 'targetDecor', 'labelAnchor'];

interface EditedStyle {
  key: string;
  iri?: string;
  name: string;
  definition?: string;
  look: Appearance;
  contextLooks: Record<string, Appearance>;
}

interface EditedSet {
  key: string;
  iri?: string;
  name: string;
  styles: EditedStyle[];
}

let made = 0;
/** A key for what is listed, new ones too. */
const keyOf = (iri: string | undefined): string => iri ?? `new-${++made}`;

/** A look with `changes` made to it: a value sets its key, `null` takes it away. */
function changed(look: Appearance, changes: AppearanceChanges): Appearance {
  const next: Record<string, unknown> = { ...look };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return next as Appearance;
}

const given = (look: Appearance | undefined): boolean => !!look && Object.keys(look).length > 0;

@customElement('style-sets-editor')
export class StyleSetsEditor extends LitElement {
  static override styles = [
    lookFieldStyles,
    css`
      :host {
        display: block;
        font-size: 13px;
        color: #202124;
      }

      .style-set {
        border-top: 1px solid #ececec;
        padding: 10px 0 12px;
      }

      .style-set:first-of-type {
        border-top: 0;
        padding-top: 0;
      }

      .set-head {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
      }

      .set-name {
        font: inherit;
        font-weight: 600;
        border: 1px solid transparent;
        border-radius: 3px;
        padding: 2px 4px;
        min-width: 0;
        flex: 0 1 260px;
      }

      .set-name:hover,
      .set-name:focus,
      .style-name:hover,
      .style-name:focus {
        border-color: #dadce0;
      }

      .style-grid {
        display: grid;
        align-items: center;
        gap: 4px 6px;
        overflow-x: auto;
      }

      .grid-head {
        font-size: 11px;
        color: #5f6368;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* With many presentations the grid scrolls: the style's name stays in view. */
      .style-name,
      .grid-head:first-child {
        position: sticky;
        left: 0;
        z-index: 1;
        background: #fff;
      }

      .style-name {
        font: inherit;
        border: 1px solid transparent;
        border-radius: 3px;
        padding: 2px 4px;
        min-width: 0;
      }

      .style-look {
        display: block;
        padding: 2px;
        border: 1px solid transparent;
        border-radius: 5px;
        background: none;
        cursor: pointer;
        font: inherit;
      }

      .style-look:hover {
        background: #f1f3f4;
      }

      .style-look[aria-pressed='true'] {
        border-color: #1a73e8;
        background: #e8f0fe;
      }

      .delete-style,
      .delete-set {
        border: 0;
        background: none;
        color: #80868b;
        cursor: pointer;
        font: inherit;
      }

      .delete-style {
        font-size: 15px;
        line-height: 1;
      }

      .delete-style:hover,
      .delete-set:hover {
        color: #c5221f;
      }

      .new-style,
      .new-set,
      .look-same {
        font: inherit;
        font-size: 12px;
        border: 1px solid #dadce0;
        background: #fff;
        border-radius: 3px;
        cursor: pointer;
        padding: 2px 8px;
        margin-top: 8px;
      }

      .style-look-editor {
        margin-top: 10px;
        border: 1px solid #dadce0;
        border-radius: 4px;
        background: #fafafa;
      }

      .style-look-editor-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px 0;
      }

      .style-look-editor-head .look-same {
        margin-top: 0;
      }

      /* The fields, in a dialog narrower than the Appearance tab. */
      .style-look-editor .appearance {
        gap: 4px 16px;
      }

      .style-look-editor .appearance-field {
        grid-template-columns: 92px 1fr;
      }

      .style-look-editor .appearance-field .colour-code {
        width: 68px;
      }

      .empty {
        color: #5f6368;
        margin: 0 0 8px;
      }
    `,
  ];

  /** The model's style sets, to edit: read when given — with a style's looks for each presentation. */
  @property({ attribute: false }) sets: StyleSetEdit[] = [];

  /** The loaded metamodels' presentation contexts, by name: a column each. */
  @property({ attribute: false }) contexts: Array<{ iri: string; label: string }> = [];

  /** The style to open first, by IRI: its look for every presentation. */
  @property({ attribute: false }) focusStyle?: string;

  @state() private _sets: EditedSet[] = [];

  /** The look open: its set's and its style's keys, and the presentation — `''` for every one. */
  @state() private _open?: { set: string; style: string; context: string };

  /** The sets as edited, as the kernel's `StyleSetEdit[]` in JSON: the dialog's value. */
  get value(): string {
    return JSON.stringify(this.edited);
  }

  /** The sets as edited. */
  get edited(): StyleSetEdit[] {
    return this._sets.map((set) => ({
      ...(set.iri ? { iri: set.iri } : {}),
      name: set.name,
      styles: set.styles.map((style) => {
        const contextLooks = Object.fromEntries(Object.entries(style.contextLooks).filter(([, look]) => given(look)));
        return {
          ...(style.iri ? { iri: style.iri } : {}),
          name: style.name,
          ...(style.definition ? { definition: style.definition } : {}),
          look: style.look,
          ...(Object.keys(contextLooks).length > 0 ? { contextLooks } : {}),
        };
      }),
    }));
  }

  override willUpdate(changedProperties: Map<string, unknown>): void {
    if (changedProperties.has('sets')) {
      this._sets = this.sets.map((set) => ({
        key: keyOf(set.iri),
        ...(set.iri ? { iri: set.iri } : {}),
        name: set.name,
        styles: set.styles.map((style) => ({
          key: keyOf(style.iri),
          ...(style.iri ? { iri: style.iri } : {}),
          name: style.name,
          ...(style.definition ? { definition: style.definition } : {}),
          look: { ...style.look },
          contextLooks: Object.fromEntries(Object.entries(style.contextLooks ?? {}).map(([context, look]) => [context, { ...look }])),
        })),
      }));
    }
    if (changedProperties.has('sets') || changedProperties.has('focusStyle')) {
      const set = this._sets.find((s) => s.styles.some((style) => style.iri && style.iri === this.focusStyle));
      const style = set?.styles.find((s) => s.iri === this.focusStyle);
      if (set && style) this._open = { set: set.key, style: style.key, context: '' };
    }
  }

  override render() {
    return html`
      ${this._sets.length === 0
        ? html`<p class="empty">This model has no styles yet. Make a set here, or save a look with <em>Save as style…</em> in the Appearance tab.</p>`
        : nothing}
      ${repeat(
        this._sets,
        (set) => set.key,
        (set) => this._renderSet(set),
      )}
      <button type="button" class="new-set" @click=${() => this._newSet()}>+ New style set</button>
    `;
  }

  private _renderSet(set: EditedSet) {
    const columns = `minmax(90px, 140px) repeat(${this.contexts.length + 1}, minmax(56px, 1fr)) 20px`;
    const open = this._open?.set === set.key ? this._open : undefined;
    const openStyle = open ? set.styles.find((style) => style.key === open.style) : undefined;
    return html`<section class="style-set" data-set=${set.iri ?? 'new'}>
      <div class="set-head">
        <input
          class="set-name"
          aria-label="Style set name"
          .value=${live(set.name)}
          @change=${(e: Event) => this._update(() => (set.name = (e.target as HTMLInputElement).value))}
        />
        <button
          type="button"
          class="delete-set"
          title="Delete the set and its styles. What is based on them keeps the look it has."
          @click=${() => this._update(() => (this._sets = this._sets.filter((s) => s !== set)))}
        >
          Delete set
        </button>
      </div>
      <div class="style-grid" role="grid" aria-label=${set.name} style=${`grid-template-columns:${columns}`}>
        <span class="grid-head" role="columnheader">Style</span>
        <span class="grid-head" role="columnheader">Every presentation</span>
        ${this.contexts.map((context) => html`<span class="grid-head" role="columnheader" title=${context.label}>${context.label}</span>`)}
        <span></span>
        ${repeat(
          set.styles,
          (style) => style.key,
          (style) => html`<input
              class="style-name"
              data-style=${style.iri ?? 'new'}
              aria-label="Style name"
              title=${style.definition ?? nothing}
              .value=${live(style.name)}
              @change=${(e: Event) => this._update(() => (style.name = (e.target as HTMLInputElement).value))}
            />
            ${this._renderCell(set, style, '')} ${this.contexts.map((context) => this._renderCell(set, style, context.iri))}
            <button
              type="button"
              class="delete-style"
              aria-label=${`Delete ${style.name}`}
              title="Delete the style. What is based on it keeps the look it has."
              @click=${() => this._update(() => (set.styles = set.styles.filter((s) => s !== style)))}
            >
              ×
            </button>`,
        )}
      </div>
      <button type="button" class="new-style" @click=${() => this._newStyle(set)}>+ New style</button>
      ${open && openStyle ? this._renderEditor(openStyle, open.context) : nothing}
    </section>`;
  }

  private _renderCell(set: EditedSet, style: EditedStyle, context: string) {
    const look = context ? style.contextLooks[context] : style.look;
    const pressed = this._open?.set === set.key && this._open.style === style.key && this._open.context === context;
    const label = context ? (this.contexts.find((c) => c.iri === context)?.label ?? context) : 'every presentation';
    return html`<button
      type="button"
      class="style-look"
      data-context=${context || 'every'}
      aria-pressed=${pressed ? 'true' : 'false'}
      aria-label=${`${style.name}, for ${label}`}
      title=${context && !given(look) ? 'As for every presentation' : `${style.name}, for ${label}`}
      @click=${() => (this._open = pressed ? undefined : { set: set.key, style: style.key, context })}
    >
      ${renderLookPreview(look ?? {}, context ? style.look : {}, !given(look))}
    </button>`;
  }

  private _renderEditor(style: EditedStyle, context: string) {
    const look = context ? (style.contextLooks[context] ?? {}) : style.look;
    const label = context ? (this.contexts.find((c) => c.iri === context)?.label ?? context) : 'every presentation';
    const neutral = elementDefaults(undefined);
    const extra = LINE_ONLY_KEYS.filter((key) => style.look[key] !== undefined || look[key] !== undefined);
    const change = (changes: AppearanceChanges) =>
      this._update(() => {
        if (!context) style.look = changed(style.look, changes);
        else {
          const next = changed(style.contextLooks[context] ?? {}, changes);
          if (given(next)) style.contextLooks[context] = next;
          else delete style.contextLooks[context];
        }
      });
    return html`<div class="style-look-editor" data-context=${context || 'every'}>
      <div class="style-look-editor-head">
        <strong>${style.name}, for ${label}</strong>
        ${context && given(style.contextLooks[context])
          ? html`<button type="button" class="look-same" @click=${() => this._update(() => delete style.contextLooks[context])}>
              Same as every presentation
            </button>`
          : nothing}
      </div>
      <div class="appearance">
        ${renderLookFields({
          own: look,
          defaults: context ? { ...neutral, ...style.look } : neutral,
          fields: [...APPEARANCE_FIELDS.element, ...extra],
          change,
        })}
      </div>
    </div>`;
  }

  /** A change to what is edited, drawn again. */
  private _update(edit: () => void): void {
    edit();
    this._sets = [...this._sets];
  }

  private _newStyle(set: EditedSet): void {
    const style: EditedStyle = { key: keyOf(undefined), name: 'New style', look: {}, contextLooks: {} };
    this._update(() => set.styles.push(style));
    this._open = { set: set.key, style: style.key, context: '' };
    void this.updateComplete.then(() => {
      const names = this.renderRoot.querySelectorAll<HTMLInputElement>(`.style-set[data-set="${set.iri ?? 'new'}"] .style-name`);
      const input = names[names.length - 1];
      input?.focus();
      input?.select();
    });
  }

  private _newSet(): void {
    const style: EditedStyle = { key: keyOf(undefined), name: 'New style', look: {}, contextLooks: {} };
    const set: EditedSet = { key: keyOf(undefined), name: this._sets.length === 0 ? 'Standard styles' : 'New style set', styles: [style] };
    this._update(() => this._sets.push(set));
    this._open = { set: set.key, style: style.key, context: '' };
    void this.updateComplete.then(() => {
      const names = this.renderRoot.querySelectorAll<HTMLInputElement>('.set-name');
      const input = names[names.length - 1];
      input?.focus();
      input?.select();
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'style-sets-editor': StyleSetsEditor;
  }
}
