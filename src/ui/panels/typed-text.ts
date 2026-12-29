/**
 * Keeps the text that somebody is typing in a field when the interface around the field is drawn again.
 *
 * The property panel is drawn again after every edit, when a validation ends and, in a room, whenever somebody else
 * changes the model. Each time it writes the model's values into its fields, and it may add, remove or move rows. A
 * field that somebody is typing in has to stay where it is, with its text, until they leave it (Req 3.54).
 *
 * - {@link keepTyped} binds the value of one field, and leaves the field alone while somebody types in it.
 * - {@link Typing} tells a component that somebody is typing in one of its fields, so that it can leave its rows alone.
 *
 * Somebody is typing in a field from the first character until the browser fires `change`. The browser does that when
 * the cursor leaves the field, and on Enter in a field of one line.
 */

import { noChange, type LitElement, type ReactiveController } from 'lit';
import { directive, Directive, PartType, type DirectiveParameters, type PartInfo, type PropertyPart } from 'lit/directive.js';
import { setCommittedValue } from 'lit/directive-helpers.js';

/** A field that text can be typed in. */
type TextField = HTMLInputElement | HTMLTextAreaElement;

/** What is known about a field that is bound with {@link keepTyped}. */
interface FieldState {
  /** The value that the interface gave the field last, which is the model's. */
  value: string;
  /** Whether the field has text that the browser has not fired `change` for. */
  typed: boolean;
}

const fields = new WeakMap<Element, FieldState>();

/** Whether the cursor is in a field. This is also so while the browser's window does not have the focus. */
function hasCursor(field: TextField): boolean {
  return (field.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement === field;
}

/**
 * Starts to follow what is typed in a field. The listeners are in the capture phase, so that they run before the
 * field's own `change` listener. That one may draw the interface again, and the field takes the model's value then.
 */
function follow(field: TextField): FieldState {
  const state: FieldState = { value: field.value, typed: false };
  fields.set(field, state);
  field.addEventListener('input', () => (state.typed = true), { capture: true });
  field.addEventListener('change', () => (state.typed = false), { capture: true });
  field.addEventListener(
    'blur',
    () => {
      // The browser fires no `change` if the text is the same as before the typing. The model may have another value by
      // now, so the field takes that. If only the window has lost the focus, the typing can go on afterwards.
      if (!state.typed || hasCursor(field)) return;
      state.typed = false;
      if (field.value !== state.value) field.value = state.value;
    },
    { capture: true },
  );
  return state;
}

class KeepTypedDirective extends Directive {
  constructor(part: PartInfo) {
    super(part);
    if (part.type !== PartType.PROPERTY || part.name !== 'value') {
      throw new Error('keepTyped() can only bind the value of a text field, as .value=${keepTyped(text)}.');
    }
  }

  render(value: string): unknown {
    return value;
  }

  override update(part: PropertyPart, [value]: DirectiveParameters<this>): unknown {
    const field = part.element as TextField;
    const state = fields.get(field) ?? follow(field);
    state.value = value;
    if (state.typed && hasCursor(field)) return noChange;
    state.typed = false;
    if (field.value === value) return noChange;
    // Lit leaves out a value that is the same as the last one it wrote. The field may hold another text by now, so make
    // Lit write the value in any case, as its own `live` directive does.
    setCommittedValue(part);
    return value;
  }
}

/**
 * Binds the value of a text field: `.value=${keepTyped(text)}`. The field shows the value each time the template is
 * drawn, whatever it held before, except while somebody is typing in it.
 */
export const keepTyped = directive(KeepTypedDirective);

/**
 * Tells a component that somebody is typing in one of its fields. This covers every field in the component, and the
 * pickers that have a field of their own. Only a search field does not count, because its text is never saved.
 *
 * Some fields are saved together, for example a value and its language. Somebody is typing in such a group until the
 * cursor leaves the group, or until the component has saved the text and calls {@link end}.
 *
 * The component is updated when the typing ends, so that it can show what has changed in the meantime.
 */
export class Typing implements ReactiveController {
  /** The field that was typed in last, or its group. */
  private typedIn?: HTMLElement;
  /** Set while {@link discard} takes the cursor out of the field. The events of that are no edit. */
  private discarding = false;

  /** `groups` is a CSS selector for the elements whose fields are saved together. */
  constructor(
    private readonly host: LitElement,
    private readonly groups: string,
  ) {
    host.addController(this);
  }

  /** The listeners are in the capture phase, so that the typing has ended before the field's own listener saves the text. */
  hostConnected(): void {
    const root = this.host.renderRoot;
    root.addEventListener('input', this.onInput, { capture: true });
    root.addEventListener('change', this.onChange, { capture: true });
    root.addEventListener('focusout', this.onFocusOut, { capture: true });
  }

  /** The field that somebody is typing in, or its group. `undefined` if nobody is typing. */
  get field(): HTMLElement | undefined {
    return this.typedIn?.contains(this.focused) ? this.typedIn : undefined;
  }

  /** Ends the typing. Call it when the text has been saved or given up while the cursor stays in the field. */
  end(): void {
    if (!this.typedIn) return;
    this.typedIn = undefined;
    this.host.requestUpdate();
  }

  /**
   * Takes the cursor out of the field, and nothing is saved. Call it before the component shows something else, such as
   * another element. Otherwise the text, and what is typed after it, would be saved there.
   */
  discard(): void {
    this.discarding = true;
    this.focused?.blur();
    this.discarding = false;
    this.typedIn = undefined;
  }

  /** The element of the component that has the cursor. For the field in a picker, this is the picker. */
  private get focused(): HTMLElement | null {
    return ((this.host.renderRoot as ShadowRoot | undefined)?.activeElement ?? null) as HTMLElement | null;
  }

  private readonly onInput = (event: Event): void => {
    const field = event.target as HTMLElement;
    // The browser's colour picker sends `input` for a field that may not have the cursor. Nobody is typing then.
    if (field === this.focused && !field.matches('[type="search"]')) this.typedIn = field.closest<HTMLElement>(this.groups) ?? field;
  };

  private readonly onChange = (event: Event): void => {
    if (this.discarding) event.stopImmediatePropagation();
    else if (event.target === this.typedIn) this.left();
  };

  private readonly onFocusOut = (event: Event): void => {
    // The cursor is still in the field if only the window has lost the focus. The typing can go on afterwards, so the
    // component must not take this for the end, and save half a text.
    if (this.discarding || event.target === this.focused) event.stopImmediatePropagation();
    else if (!this.typedIn?.contains((event as FocusEvent).relatedTarget as Node | null)) this.left();
  };

  /**
   * Ends the typing because the browser has fired an event for it. The field's own listener gets the event after this
   * one, and reads the text then. The component is updated only when the event is over, because an update before that
   * would write the model's value into the field.
   */
  private left(): void {
    if (!this.typedIn) return;
    this.typedIn = undefined;
    setTimeout(() => this.host.requestUpdate());
  }
}
