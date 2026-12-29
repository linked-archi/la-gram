/**
 * A look's fields, row by row — fill colour and gradient, fill opacity, line colour and width, line opacity and style,
 * a line's ends and where its text sits, icon colour, text alignment and position, font and font colour — each showing
 * the look's own value, or what it is drawn with where it sets none, and taken back to that with its ×.
 *
 * The Appearance tab's fields (`property-panel.ts`), and the same fields wherever a look is edited outside a diagram:
 * an element's own look at the foot of that tab, and a named style's in *File › Settings… › Styles*
 * (`style-sets-editor.ts`) — so a look reads and is set the same way everywhere. A template function rendered into its
 * host's shadow root, which takes {@link lookFieldStyles}; a change goes to the caller's `change`.
 */

import { css, html, nothing, type TemplateResult } from 'lit';
import {
  colourAlpha,
  cssColour,
  fontStyleOf,
  hasFontStyle,
  hexColour,
  parseColour,
  withAlpha,
  type Appearance,
  type AppearanceChanges,
  type AppearanceKey,
} from '@linked.archi/kernel/model-manager/appearance.js';
import { keepTyped } from './typed-text.js';

/** The line widths offered. */
const LINE_WIDTHS: ReadonlyArray<[number, string]> = [
  [1, 'Normal'],
  [2, 'Medium'],
  [3, 'Heavy'],
];

/** The gradients offered: none, or the side the fill shades from. */
const GRADIENTS: ReadonlyArray<[string, string]> = [
  ['', 'None'],
  ['top', 'Top'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['bottom', 'Bottom'],
];

/** What a line from a note may be drawn with at an end. */
const DECORATIONS: ReadonlyArray<[NonNullable<Appearance['targetDecor']>, string]> = [
  ['NoDecoration', 'None'],
  ['OpenArrowhead', 'Open arrow'],
  ['ClosedArrowhead', 'Filled arrow'],
  ['HollowArrowhead', 'Hollow arrow'],
  ['HalfArrowhead', 'Half arrow'],
  ['HollowDiamond', 'Hollow diamond'],
  ['FilledDiamond', 'Filled diamond'],
  ['CircleDot', 'Dot'],
];

/** The rows, left and right; a line's style beside its opacity, its ends under them. */
const APPEARANCE_ROWS: ReadonlyArray<[string, string | undefined]> = [
  ['fillColor', 'gradient'],
  ['fillOpacity', undefined],
  ['lineColor', 'lineWidth'],
  ['lineOpacity', 'borderStyle'],
  ['sourceDecor', 'targetDecor'],
  ['labelAnchor', undefined],
  ['iconColor', undefined],
  ['textAlignment', 'textPosition'],
  ['font', 'fontColor'],
];

const BORDER_STYLES: ReadonlyArray<[NonNullable<Appearance['borderStyle']>, string]> = [
  ['SolidLine', 'Solid'],
  ['DashedLine', 'Dashed'],
  ['DottedLine', 'Dotted'],
];

/** Fonts offered by name; any other may be typed. */
const FONT_NAMES = [
  'Arial',
  'Helvetica',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Segoe UI',
  'Lucida Grande',
  'Georgia',
  'Times New Roman',
  'Courier New',
];

/** The alignment buttons: lines set left, centred, right — and high, middle, low in a box. */
const ALIGNMENTS: ReadonlyArray<[NonNullable<Appearance['textAlignment']>, string, string]> = [
  ['left', 'Left', 'M2 3h12M2 7h8M2 11h10'],
  ['center', 'Centre', 'M2 3h12M4 7h8M3 11h10'],
  ['right', 'Right', 'M2 3h12M6 7h8M4 11h10'],
];
const POSITIONS: ReadonlyArray<[NonNullable<Appearance['textPosition']>, string, string]> = [
  ['top', 'Top', 'M1.5 1.5h13v11h-13zM4 4h8M4 6.5h8'],
  ['middle', 'Middle', 'M1.5 1.5h13v11h-13zM4 6h8M4 8.5h8'],
  ['bottom', 'Bottom', 'M1.5 1.5h13v11h-13zM4 9h8M4 11.5h8'],
];
/** No text position, for an element drawn as its icon: its name under the icon (Req 2.14) — an icon, lines under it. */
const UNDER_ICON: [string, string] = ['Under the icon', 'M5.5 1h5v5h-5zM3 9h10M4 11.5h8'];
/** Where along a line its text sits: a box on the line near its start, at its middle, near its end. */
const ANCHORS: ReadonlyArray<[NonNullable<Appearance['labelAnchor']>, string, string]> = [
  ['source', 'Near its source', 'M1 7h14M2 4.5h5v5h-5z'],
  ['middle', 'At its middle', 'M1 7h14M5.5 4.5h5v5h-5z'],
  ['target', 'Near its target', 'M1 7h14M9 4.5h5v5h-5z'],
];

/** What a colour's code box takes, as its tooltip says (Req 3.37). */
const COLOUR_CODE_HINT = 'A hex code — #1a73e8, or #1a73e880 with its opacity — or rgb(26, 115, 232): typed then Enter, or pasted';

/** A colour as its code box shows it: `#rrggbb`, or `#rrggbbaa` when not opaque; empty for none, or one la-gram cannot read. */
export function colourCode(colour: string | undefined): string {
  return colour && parseColour(colour) ? cssColour(colour) : '';
}

/**
 * A colour typed or pasted into a colour's code box (Req 3.37), as la-gram writes colours — `#rrggbb`, or `#rrggbbaa`
 * when not opaque: a hex code, with or without its `#` — `#1a73e8`, `1A73E8`, the short `#17e` — or `rgb()`. One that
 * gives its opacity — `#1a73e880`, `#17e8`, `rgba(26, 115, 232, 0.5)` — sets it; one that does not keeps `current`'s.
 * `undefined` for anything else.
 */
export function colourFromText(text: string, current: string | undefined): string | undefined {
  const typed = text.trim();
  const value = /^[0-9a-f]{3,8}$/i.test(typed) ? `#${typed}` : typed;
  const parts = parseColour(value);
  const hex = hexColour(value);
  if (!parts || !hex) return undefined;
  const givesOpacity = /^#(?:[0-9a-f]{4}|[0-9a-f]{8})$/i.test(value) || /^rgba?\((?:[^,()]*,){3}[^,()]*\)$/i.test(value);
  return withAlpha(hex, givesOpacity ? parts.a : colourAlpha(current));
}

type ColourKey = 'fillColor' | 'lineColor' | 'fontColor' | 'iconColor';

/** A colour code typed in a colour's box and committed (Enter, or leaving it): set, or the box marked (Req 3.37). */
function typeColour(input: HTMLInputElement, key: ColourKey, current: string | undefined, change: (changes: AppearanceChanges) => void): void {
  const text = input.value.trim();
  if (text === '') {
    input.removeAttribute('aria-invalid');
    input.value = colourCode(current);
    return;
  }
  const colour = colourFromText(text, current);
  if (!colour) {
    input.setAttribute('aria-invalid', 'true');
    return;
  }
  input.removeAttribute('aria-invalid');
  input.value = colour;
  // As the swatch does: for every one edited, whatever the first one has.
  change({ [key]: colour });
}

/** A colour code pasted into a colour's box: set at once, as pasted; anything else is pasted as text (Req 3.37). */
function pasteColour(e: ClipboardEvent, key: ColourKey, current: string | undefined, change: (changes: AppearanceChanges) => void): void {
  const colour = colourFromText(e.clipboardData?.getData('text/plain') ?? '', current);
  if (!colour) return;
  e.preventDefault();
  const input = e.target as HTMLInputElement;
  input.removeAttribute('aria-invalid');
  input.value = colour;
  change({ [key]: colour });
}

/** What {@link renderLookFields} edits. */
export interface LookFieldsOptions {
  /** The look's own values. */
  own: Appearance;
  /** What it is drawn with where it sets none: a field shows it, and × takes a value back to it. */
  defaults: Appearance;
  /** The fields shown, of the look's keys. */
  fields: readonly AppearanceKey[];
  /** Keys whose value differs among the things edited: marked *mixed*, the first one's shown. */
  mixed?: readonly string[];
  /**
   * Each one edited is an element drawn as its icon, its name under the icon where its look says no text position
   * (Req 2.14): the text position offers *Under the icon* first — none said, pressed where none is drawn with.
   */
  underIcon?: boolean;
  /** A value set — or taken back, `null` — for the caller to write. */
  change: (changes: AppearanceChanges) => void;
}

/**
 * The fields, row by row, two to a row, for a grid that holds them (`.appearance`): only those in `fields`, a row
 * with neither left out, a missing one leaving its place empty.
 */
export function renderLookFields(options: LookFieldsOptions): TemplateResult {
  const { own, defaults, fields, change } = options;
  const has = (key: AppearanceKey) => fields.includes(key);
  const shown = <K extends AppearanceKey>(key: K): Appearance[K] => own[key] ?? defaults[key];
  const reset = (key: AppearanceKey) =>
    own[key] !== undefined ? html`<button class="remove" title="Back to the default" @click=${() => change({ [key]: null })}>×</button>` : nothing;
  // A field whose value differs among the edited says so: what it shows is the first one's.
  const mixed = new Set<string>(options.mixed ?? []);
  const MIXED_BY: Record<string, string[]> = {
    fillOpacity: ['fillColor'],
    lineOpacity: ['lineColor'],
    font: ['fontName', 'fontSize', 'fontStyle'],
  };
  const isMixed = (key: string) => (MIXED_BY[key] ?? [key]).some((k) => mixed.has(k));
  const field = (key: string, label: string, controls: unknown) =>
    html`<div class="appearance-field" data-field=${key} data-mixed=${isMixed(key) ? 'true' : nothing}>
      <span class="field-label"
        >${label}${isMixed(key) ? html`<span class="mixed" title="The selected differ here: this is the first one's">mixed</span>` : nothing}</span
      ><span class="controls">${controls}</span>
    </div>`;
  // The swatch, then the colour as a code to type or paste (Req 3.37).
  const colour = (key: ColourKey, label: string) =>
    field(
      key,
      label,
      html`<input
          type="color"
          aria-label=${label}
          .value=${keepTyped(hexColour(shown(key)) ?? '#000000')}
          @change=${(e: Event) => change({ [key]: withAlpha((e.target as HTMLInputElement).value, colourAlpha(shown(key))) })}
        /><input
          class="colour-code"
          type="text"
          spellcheck="false"
          autocomplete="off"
          aria-label=${`${label} code`}
          title=${COLOUR_CODE_HINT}
          placeholder="#rrggbb"
          .value=${keepTyped(colourCode(shown(key)))}
          @paste=${(e: ClipboardEvent) => pasteColour(e, key, shown(key), change)}
          @change=${(e: Event) => typeColour(e.target as HTMLInputElement, key, shown(key), change)}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />${reset(key)}`,
    );
  const opacity = (key: 'fillColor' | 'lineColor', label: string) =>
    field(
      key === 'fillColor' ? 'fillOpacity' : 'lineOpacity',
      label,
      html`<input
          type="number"
          min="0"
          max="100"
          step="5"
          aria-label=${label}
          .value=${keepTyped(String(Math.round(colourAlpha(shown(key)) * 100)))}
          @change=${(e: Event) => {
            const percent = Math.min(100, Math.max(0, Number((e.target as HTMLInputElement).value) || 0));
            change({ [key]: withAlpha(hexColour(shown(key)) ?? '#000000', percent / 100) });
          }}
        />%`,
    );
  // `none`: a first choice that says nothing — its name and picture — pressed where nothing is drawn with.
  const segmented = <V extends string>(
    key: 'textAlignment' | 'textPosition' | 'labelAnchor',
    label: string,
    choices: ReadonlyArray<[V, string, string]>,
    none?: [string, string],
  ) =>
    field(
      key,
      label,
      html`<span class="segmented" role="group" aria-label=${label}>
          ${none
            ? html`<button
                type="button"
                title=${none[0]}
                aria-label=${none[0]}
                data-value="none"
                aria-pressed=${shown(key) === undefined ? 'true' : 'false'}
                @click=${() => change({ [key]: null })}
              >
                <svg viewBox="0 0 16 14" aria-hidden="true"><path d=${none[1]}></path></svg>
              </button>`
            : nothing}
          ${choices.map(
            ([value, name, path]) => html`<button
              type="button"
              title=${name}
              aria-label=${name}
              data-value=${value}
              aria-pressed=${shown(key) === value ? 'true' : 'false'}
              @click=${() => change({ [key]: value })}
            >
              <svg viewBox="0 0 16 14" aria-hidden="true"><path d=${path}></path></svg>
            </button>`,
          )} </span
        >${reset(key)}`,
    );
  const fontStyle = shown('fontStyle');
  const toggleStyle = (word: 'bold' | 'italic' | 'underline') => {
    const words = new Set((fontStyle ?? '').split(/\s+/));
    if (words.has(word)) words.delete(word);
    else words.add(word);
    change({ fontStyle: fontStyleOf([...words].join(' ')) ?? null });
  };
  const decoration = (key: 'sourceDecor' | 'targetDecor', label: string) =>
    field(
      key,
      label,
      html`<select aria-label=${label} @change=${(e: Event) => change({ [key]: (e.target as HTMLSelectElement).value })}>
          ${DECORATIONS.map(([value, name]) => html`<option value=${value} ?selected=${(shown(key) ?? 'NoDecoration') === value}>${name}</option>`)}
        </select>${reset(key)}`,
    );
  const lineWidth = shown('lineWidth') ?? 1;
  const cells: Record<string, unknown> = {
    fillColor: has('fillColor') ? colour('fillColor', 'Fill colour') : nothing,
    gradient: has('gradient')
      ? field(
          'gradient',
          'Gradient',
          html`<select
              aria-label="Gradient"
              @change=${(e: Event) => change({ gradient: ((e.target as HTMLSelectElement).value || null) as Appearance['gradient'] | null })}
            >
              ${GRADIENTS.map(([value, name]) => html`<option value=${value} ?selected=${(shown('gradient') ?? '') === value}>${name}</option>`)}
            </select>${reset('gradient')}`,
        )
      : nothing,
    fillOpacity: has('fillColor') ? opacity('fillColor', 'Fill opacity') : nothing,
    lineColor: has('lineColor') ? colour('lineColor', 'Line colour') : nothing,
    lineWidth: has('lineWidth')
      ? field(
          'lineWidth',
          'Line width',
          html`<select aria-label="Line width" @change=${(e: Event) => change({ lineWidth: Number((e.target as HTMLSelectElement).value) })}>
              ${LINE_WIDTHS.some(([n]) => n === lineWidth) ? nothing : html`<option value=${lineWidth} selected>${lineWidth}</option>`}
              ${LINE_WIDTHS.map(([n, name]) => html`<option value=${n} ?selected=${n === lineWidth}>${name}</option>`)}
            </select>${reset('lineWidth')}`,
        )
      : nothing,
    lineOpacity: has('lineColor') ? opacity('lineColor', 'Line opacity') : nothing,
    // A shape's outline, or a line from a note's own line, in the same place.
    borderStyle: has('lineStyle')
      ? field(
          'lineStyle',
          'Line style',
          html`<select aria-label="Line style" @change=${(e: Event) => change({ lineStyle: (e.target as HTMLSelectElement).value as Appearance['lineStyle'] })}>
              ${BORDER_STYLES.map(([value, name]) => html`<option value=${value} ?selected=${shown('lineStyle') === value}>${name}</option>`)}
            </select>${reset('lineStyle')}`,
        )
      : has('borderStyle')
        ? field(
            'borderStyle',
            'Line style',
            html`<select
                aria-label="Line style"
                @change=${(e: Event) => change({ borderStyle: (e.target as HTMLSelectElement).value as Appearance['borderStyle'] })}
              >
                ${BORDER_STYLES.map(([value, name]) => html`<option value=${value} ?selected=${shown('borderStyle') === value}>${name}</option>`)}
              </select>${reset('borderStyle')}`,
          )
        : nothing,
    iconColor: has('iconColor') ? colour('iconColor', 'Icon colour') : nothing,
    sourceDecor: has('sourceDecor') ? decoration('sourceDecor', 'Start arrowhead') : nothing,
    targetDecor: has('targetDecor') ? decoration('targetDecor', 'End arrowhead') : nothing,
    textAlignment: has('textAlignment') ? segmented('textAlignment', 'Text alignment', ALIGNMENTS) : nothing,
    textPosition: has('textPosition') ? segmented('textPosition', 'Text position', POSITIONS, options.underIcon ? UNDER_ICON : undefined) : nothing,
    labelAnchor: has('labelAnchor') ? segmented('labelAnchor', 'Text position', ANCHORS) : nothing,
    font: has('fontName')
      ? field(
          'font',
          'Font',
          html`<input
              class="font-name"
              list="font-names"
              aria-label="Font"
              placeholder="Default"
              .value=${keepTyped(own.fontName ?? '')}
              @change=${(e: Event) => change({ fontName: (e.target as HTMLInputElement).value.trim() || null })}
            /><datalist id="font-names">${FONT_NAMES.map((name) => html`<option value=${name}></option>`)}</datalist>
            <input
              type="number"
              min="4"
              max="96"
              aria-label="Font size"
              .value=${keepTyped(String(shown('fontSize') ?? ''))}
              @change=${(e: Event) => {
                const size = Math.round(Number((e.target as HTMLInputElement).value));
                change({ fontSize: size >= 1 ? size : null });
              }}
            />
            <span class="segmented" role="group" aria-label="Font style">
              ${(['bold', 'italic', 'underline'] as const).map(
                (word) => html`<button
                  type="button"
                  title=${word[0]!.toUpperCase() + word.slice(1)}
                  aria-label=${word}
                  data-value=${word}
                  aria-pressed=${hasFontStyle(fontStyle, word) ? 'true' : 'false'}
                  style=${word === 'bold' ? 'font-weight:bold' : word === 'italic' ? 'font-style:italic' : 'text-decoration:underline'}
                  @click=${() => toggleStyle(word)}
                >
                  ${word[0]!.toUpperCase()}
                </button>`,
              )}
            </span>
            ${own.fontName !== undefined || own.fontSize !== undefined || own.fontStyle !== undefined
              ? html`<button class="remove" title="Back to the default font" @click=${() => change({ fontName: null, fontSize: null, fontStyle: null })}>
                  ×
                </button>`
              : nothing}`,
        )
      : nothing,
    fontColor: has('fontColor') ? colour('fontColor', 'Font colour') : nothing,
  };
  // The rows; one with neither field is left out, a missing one leaves its place empty.
  const rows = APPEARANCE_ROWS.filter((row) => row.some((key) => key && cells[key] !== nothing));
  return html`${rows.map(
    ([left, right]) =>
      html`${cells[left!] === nothing ? html`<div class="appearance-gap"></div>` : cells[left!]}${right && cells[right] !== nothing
        ? cells[right]
        : html`<div class="appearance-gap"></div>`}`,
  )}`;
}

/**
 * A small picture of a look: "Aa" in a box drawn with its fill, its line — colour, width and style — and its font's
 * colour and style, as a style set's or an element's own look is shown before it is opened. `undefined` values are
 * drawn with `under`'s, a look not given faded.
 */
export function renderLookPreview(look: Appearance, under: Appearance = {}, unset = false): TemplateResult {
  const value = <K extends keyof Appearance>(key: K) => look[key] ?? under[key];
  const fill = value('fillColor') ? cssColour(value('fillColor')!) : '#ffffff';
  const line = value('lineColor') ? cssColour(value('lineColor')!) : '#5f6368';
  const width = Math.min(3, Math.max(1, value('lineWidth') ?? 1));
  const dash = (value('borderStyle') ?? value('lineStyle')) === 'DashedLine' ? 'dashed' : (value('borderStyle') ?? value('lineStyle')) === 'DottedLine' ? 'dotted' : 'solid';
  const font = value('fontColor') ? cssColour(value('fontColor')!) : '#202124';
  const fontStyle = value('fontStyle') ?? '';
  return html`<span
    class="look-preview"
    data-unset=${unset ? 'true' : nothing}
    style=${`background:${fill};border:${width}px ${dash} ${line};color:${font};font-weight:${hasFontStyle(fontStyle, 'bold') ? 700 : 400};font-style:${hasFontStyle(fontStyle, 'italic') ? 'italic' : 'normal'};text-decoration:${hasFontStyle(fontStyle, 'underline') ? 'underline' : 'none'}`}
    aria-hidden="true"
    >Aa</span
  >`;
}

/** The fields' styles: for the host that renders {@link renderLookFields}, in its shadow root. */
export const lookFieldStyles = css`
  /* The fields: two columns. */
  .appearance {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    max-width: 760px;
    gap: 4px 24px;
    padding: 8px 12px;
  }

  .appearance-field {
    display: grid;
    grid-template-columns: 90px 1fr;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    font-size: 12px;
  }

  .appearance-field .controls {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }

  .appearance-field .remove {
    border: 0;
    background: none;
    color: #80868b;
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
    margin-left: 0;
  }

  .appearance-field .remove:hover {
    color: #c5221f;
  }

  .appearance-field input[type='color'] {
    width: 40px;
    height: 22px;
    padding: 0;
    border: 1px solid #dadce0;
    border-radius: 3px;
    background: none;
  }

  .appearance-field input[type='number'] {
    width: 48px;
    font: inherit;
  }

  /* A colour's code, beside its swatch, to type or paste (Req 3.37). */
  .appearance-field .colour-code {
    width: 78px;
    font: 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    padding: 2px 4px;
    border: 1px solid #dadce0;
    border-radius: 3px;
  }

  .appearance-field .colour-code[aria-invalid='true'] {
    border-color: #d93025;
    background: #fce8e6;
  }

  .appearance-field select,
  .appearance-field .font-name {
    font: inherit;
  }

  .appearance-field .font-name {
    width: 96px;
  }

  .segmented {
    display: inline-flex;
    border: 1px solid #dadce0;
    border-radius: 3px;
    overflow: hidden;
  }

  .segmented button {
    border: 0;
    border-right: 1px solid #dadce0;
    background: #fff;
    padding: 3px 6px;
    cursor: pointer;
    font: inherit;
    line-height: 1;
    min-width: 24px;
  }

  .segmented button:last-child {
    border-right: 0;
  }

  .segmented button[aria-pressed='true'] {
    background: #e8f0fe;
  }

  .segmented svg {
    width: 16px;
    height: 14px;
    fill: none;
    stroke: #3c4043;
    stroke-width: 1.4;
    display: block;
  }

  .appearance-field .mixed {
    display: block;
    font-size: 10px;
    color: #b06000;
  }

  /* A look in small: its fill, line and font. */
  .look-preview {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 100%;
    height: 26px;
    border-radius: 4px;
    font-size: 13px;
  }

  .look-preview[data-unset='true'] {
    opacity: 0.45;
    border-style: dashed !important;
  }
`;
