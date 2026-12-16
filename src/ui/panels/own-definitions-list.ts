/**
 * Model settings' *Definitions* (Req 2.29): what the open model defines for itself — its profiles, its property
 * definitions and its lists of values (`own-definitions.ts`) — each kind a table under its heading, with how many
 * there are. To read: nothing is made, changed or removed here, and {@link value}, which the dialog would apply, is
 * always empty. A kind the model has none of is left out, and a long table scrolls under its headings.
 */

import { LitElement, css, html, nothing, type TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { OwnDefinitions, OwnProfile, OwnProperty } from '../own-definitions.js';

/** Names as a sentence lists a choice of them: `A`, `A or B`, `A, B or C`. */
const either = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;

/** What a profile is, in words: a kind of its types, or what a concept that has it beside its type is. */
export function profileIs(profile: Pick<OwnProfile, 'kindOf' | 'for'>): string {
  if (profile.kindOf.length > 0) return `a kind of ${either(profile.kindOf)}`;
  return profile.for.length > 0 ? `for ${either(profile.for)}` : 'for any concept';
}

/** What a property definition is a property of, in words. */
export function propertyIsOf(definition: Pick<OwnProperty, 'of'>): string {
  return definition.of.length > 0 ? definition.of.join(', ') : 'no profile';
}

/** The definitions in a line, as the section's hint counts them: `3 profiles, 11 property definitions and 2 lists of values`. */
export function definitionsCount(definitions: OwnDefinitions): string {
  const count = (n: number, one: string, many: string) => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);
  const parts = [
    ...count(definitions.profiles.length, 'profile', 'profiles'),
    ...count(definitions.properties.length, 'property definition', 'property definitions'),
    ...count(definitions.lists.length, 'list of values', 'lists of values'),
  ];
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** The definitions as text, a line a kind: what the tables say, for a dialog that shows no control of its own. */
export function definitionsText(definitions: OwnDefinitions): string {
  const concepts = (n: number) => `${n} ${n === 1 ? 'concept' : 'concepts'}`;
  const line = (heading: string, rows: string[]) => (rows.length > 0 ? [`${heading}: ${rows.join('; ')}`] : []);
  return [
    ...line('Profiles', definitions.profiles.map((profile) => `${profile.name} (${profileIs(profile)}, ${concepts(profile.concepts)})`)),
    ...line(
      'Property definitions',
      definitions.properties.map((definition) => `${definition.name} (${definition.takes}, of ${propertyIsOf(definition)}, ${concepts(definition.concepts)})`),
    ),
    ...line('Lists of values', definitions.lists.map((list) => `${list.name} (${list.values.join(', ')})`)),
  ].join('\n');
}

@customElement('own-definitions-list')
export class OwnDefinitionsList extends LitElement {
  static override styles = css`
    :host {
      display: block;
      font-size: 13px;
      color: #202124;
    }

    h3 {
      margin: 12px 0 4px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: #5f6368;
    }

    h3:first-child {
      margin-top: 0;
    }

    /* A long table scrolls under its headings: a file may define a hundred properties. */
    .scroll {
      max-height: 13.5em;
      overflow: auto;
      border: 1px solid #e8eaed;
      border-radius: 4px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }

    th,
    td {
      padding: 4px 8px;
      text-align: left;
      vertical-align: top;
      overflow-wrap: anywhere;
    }

    th {
      position: sticky;
      top: 0;
      background: #f8f9fa;
      font-size: 12px;
      font-weight: 600;
      color: #5f6368;
      border-bottom: 1px solid #e8eaed;
    }

    tbody tr + tr td {
      border-top: 1px solid #f1f3f4;
    }

    .count {
      width: 1%;
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    .name {
      width: 34%;
    }
  `;

  /** What the model defines for itself. */
  @property({ attribute: false }) definitions: OwnDefinitions = { profiles: [], properties: [], lists: [] };

  /** What the dialog would apply of it: nothing — it lists, and changes nothing. */
  readonly value = '';

  private _table(kind: string, heading: string, columns: Array<{ label: string; class?: string }>, rows: TemplateResult[]): TemplateResult | typeof nothing {
    if (rows.length === 0) return nothing;
    return html`<h3 id=${`${kind}-heading`}>${heading} (${rows.length})</h3>
      <div class="scroll">
        <table data-kind=${kind} aria-labelledby=${`${kind}-heading`}>
          <thead>
            <tr>
              ${columns.map((column) => html`<th scope="col" class=${column.class ?? ''}>${column.label}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </div>`;
  }

  override render(): TemplateResult {
    const { profiles, properties, lists } = this.definitions;
    return html`
      ${this._table(
        'profiles',
        'Profiles',
        [{ label: 'Name', class: 'name' }, { label: 'What it is' }, { label: 'Concepts', class: 'count' }],
        profiles.map((profile) => html`<tr><td class="name">${profile.name}</td><td>${profileIs(profile)}</td><td class="count">${profile.concepts}</td></tr>`),
      )}
      ${this._table(
        'properties',
        'Property definitions',
        [{ label: 'Name', class: 'name' }, { label: 'Takes' }, { label: 'Of' }, { label: 'Concepts', class: 'count' }],
        properties.map(
          (definition) =>
            html`<tr><td class="name">${definition.name}</td><td>${definition.takes}</td><td>${propertyIsOf(definition)}</td><td class="count">${definition.concepts}</td></tr>`,
        ),
      )}
      ${this._table(
        'lists',
        'Lists of values',
        [{ label: 'Name', class: 'name' }, { label: 'Values' }],
        lists.map((list) => html`<tr><td class="name">${list.name}</td><td>${list.values.join(', ')}</td></tr>`),
      )}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'own-definitions-list': OwnDefinitionsList;
  }
}
