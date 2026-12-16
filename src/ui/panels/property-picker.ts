/**
 * Property picker — the "add a property" field of the property panel.
 *
 * A search field over the properties that apply to the selected concept
 * (`model-manager/property-catalog.ts`), listed in groups: for the concept's
 * type, used in this model, documentation, and — collapsed until asked for or
 * searched — the rest. Each entry shows the property's name first and its
 * prefixed IRI underneath, smaller: the name is what one looks for, the IRI is
 * there for when it matters.
 *
 * An entry says, at the end of its line, whether a shape for the type requires
 * it and how many of the model's concepts of the type have it (`required · on
 * 3 of 4`), as the catalog counts them (the kernel's KD-9).
 *
 * Anything can be typed: when the text is not one of the entries, the last row
 * offers it — a CURIE or a full IRI as a new property, anything else as a
 * custom property of that name (`＋ Custom property: Cost center`): a name and a
 * value no vocabulary declares, kept as the converters keep one (the kernel's
 * KD-12). A custom property is listed, and picked, by {@link customKey}.
 *
 * The list itself is the named picker's (`named-picker.ts`).
 */

import { customElement, property } from 'lit/decorators.js';
import type { PropertySuggestion, ResolvedProperty } from '@linked.archi/kernel/model-manager/property-catalog.js';
import { CUSTOM_PROPERTY } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { NamedPicker, type NamedOption } from './named-picker.js';

/**
 * A custom property's key: `schema:additionalProperty`, a space and its name. What the picker and the panel know it
 * by, where a property is known by its IRI; an IRI has no space, so no key is one.
 */
export function customKey(name: string): string {
  return `${CUSTOM_PROPERTY} ${name}`;
}

/** The custom property's name a key stands for; `undefined` for a property's IRI. */
export function customNameOf(key: string): string | undefined {
  return key.startsWith(`${CUSTOM_PROPERTY} `) ? key.slice(CUSTOM_PROPERTY.length + 1) : undefined;
}

/** A suggestion's key: its IRI, or a custom property's {@link customKey}. */
export function suggestionKey(s: { iri: string; customName?: string }): string {
  return s.customName !== undefined ? customKey(s.customName) : s.iri;
}

/**
 * A suggestion's note in the list: a custom property the model defines (the kernel's KD-47), required by a shape, and
 * how many of the type have it (`defined by this model · on 1 of 4`, `required · on 3 of 4`).
 */
export function suggestionNote(s: PropertySuggestion): string | undefined {
  const parts = [
    s.defined ? 'defined by this model' : '',
    s.required ? 'required' : '',
    s.usage ? `on ${s.usage.count} of ${s.usage.of}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/** The same in words, for a tooltip; `type`, the concept's type by name. */
export function suggestionSentence(s: PropertySuggestion, type: string): string | undefined {
  const parts = [
    s.required ? `Required: the metamodel's shape for ${type} asks for a value.` : '',
    // Counted over the type it names when that is broader than the concept's own (the kernel's KD-14).
    s.usage
      ? `${s.usage.count} of the ${s.usage.of} of type ${s.usage.over ?? type} in this model ${s.usage.count === 1 ? 'has' : 'have'} it.`
      : '',
    s.outside && !s.usage ? `Concepts of other types in this model have it; its vocabulary is not loaded, so it may apply to ${type} too.` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** Detail of `property-picked`. */
export interface PropertyPickedDetail {
  iri: string;
  label: string;
  curie: string;
}

@customElement('property-picker')
export class PropertyPicker extends NamedPicker {
  /** The properties to offer; asked each time the list opens, so it is current. */
  @property({ attribute: false }) suggest?: () => PropertySuggestion[];

  /** What typed text means as a property, or `undefined`. */
  @property({ attribute: false }) resolve?: (text: string) => ResolvedProperty | undefined;

  /** The concept's type by name, for what an entry's tooltip says of its use. */
  @property({ type: String }) typeLabel = '';

  constructor() {
    super();
    this.placeholder = 'Add a property…';
    this.label = 'Property to add';
    this.hint = 'Type a name (a new property in this model), a prefixed name such as dcterms:source, or an IRI.';
    this.showChosen = true;
    this.options = () =>
      (this.suggest?.() ?? []).map((s) => {
        const note = suggestionNote(s);
        const description = [suggestionSentence(s, this.typeLabel || 'this type'), s.description].filter(Boolean).join('\n\n');
        return {
          iri: suggestionKey(s),
          label: s.label,
          iriText: s.curie,
          groupLabel: s.groupLabel,
          ...(s.group === 'more' ? { more: true } : {}),
          ...(description ? { description } : {}),
          ...(note ? { note } : {}),
        };
      });
    this.typed = (text) => {
      const resolved = this.resolve?.(text);
      if (!resolved) return undefined;
      return resolved.customName !== undefined
        ? { iri: customKey(resolved.customName), label: resolved.label, iriText: resolved.curie, prefix: '＋ Custom property: ' }
        : { iri: resolved.iri, label: resolved.label, iriText: resolved.curie, prefix: '＋ New property: ' };
    };
  }

  /** The chosen property: the one picked from the list, else what the typed text resolves to. */
  get value(): PropertyPickedDetail | undefined {
    const chosen = this.choice;
    return chosen ? { iri: chosen.iri, label: chosen.label, curie: chosen.iriText ?? chosen.iri } : undefined;
  }

  protected override announce(option: NamedOption): void {
    this.dispatchEvent(
      new CustomEvent<PropertyPickedDetail>('property-picked', {
        detail: { iri: option.iri, label: option.label, curie: option.iriText ?? option.iri },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'property-picker': PropertyPicker;
  }
}
