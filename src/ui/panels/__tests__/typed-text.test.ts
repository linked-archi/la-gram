// @vitest-environment jsdom
/**
 * What keeps the text that somebody types when the interface is drawn again (`typed-text.ts`, Req 3.54): the binding of
 * a text field, and the controller that tells a component that somebody is typing. jsdom fires no `change` event of its
 * own when the cursor leaves a field, so the tests fire it where a browser would.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LitElement, html, render } from 'lit';
import { Typing, keepTyped } from '../typed-text.js';

afterEach(() => document.querySelectorAll('.host').forEach((host) => host.remove()));

/** Types a text after what a field holds. */
function typeIn(field: HTMLInputElement, text: string): void {
  field.focus();
  field.value += text;
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

/** A field in a shadow root, as the panels have theirs, with a second one to go to. `draw` draws both again. */
function mount(value: string) {
  const host = document.createElement('div');
  host.className = 'host';
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  const changed = vi.fn();
  const draw = (text: string) =>
    render(
      html`<input class="field" @change=${(e: Event) => changed((e.target as HTMLInputElement).value)} .value=${keepTyped(text)} />
        <input class="other" .value=${keepTyped('other')} />`,
      root,
    );
  draw(value);
  const field = root.querySelector<HTMLInputElement>('.field')!;
  const other = root.querySelector<HTMLInputElement>('.other')!;
  const type = (text: string) => typeIn(field, text);
  /** Ends the edit as a browser does: with `change`, if the text is another one, before the cursor leaves. */
  const leave = () => {
    field.dispatchEvent(new Event('change', { bubbles: true }));
    other.focus();
  };
  return { field, other, draw, type, leave, changed };
}

describe('a field that keeps what is typed in it (Req 3.54)', () => {
  it('shows the value each time it is drawn, whatever it held before', () => {
    const { field, draw } = mount('Order');
    expect(field.value).toBe('Order');
    draw('Orders');
    expect(field.value).toBe('Orders');
    // Changed by a script, not typed. The value is the last one that was drawn, and is written all the same.
    field.value = 'something else';
    draw('Orders');
    expect(field.value).toBe('Orders');
  });

  it('keeps the typed text when it is drawn again, with the same value and with another one', () => {
    const { field, draw, type } = mount('Order');
    type(' form');
    draw('Order');
    expect(field.value).toBe('Order form');
    draw('Changed by somebody else');
    expect(field.value).toBe('Order form');
    type(', signed');
    draw('Order');
    expect(field.value).toBe('Order form, signed');
  });

  it('shows the value again once the edit has ended', () => {
    const { field, draw, type, leave, changed } = mount('Order');
    type(' form');
    leave();
    expect(changed.mock.calls).toEqual([['Order form']]);
    // What it is drawn with next is what the edit made of it: here, nothing.
    draw('Order');
    expect(field.value).toBe('Order');
  });

  it('is drawn with the new value by the listener of the change itself', () => {
    const { field, draw, type, changed } = mount('Order');
    changed.mockImplementation(() => draw('Order form (checked)'));
    type(' form');
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(field.value).toBe('Order form (checked)');
  });

  it('keeps text that is typed after Enter, which ends an edit and leaves the cursor in the field', () => {
    const { field, draw, type } = mount('Order');
    type(' form');
    field.dispatchEvent(new Event('change', { bubbles: true }));
    draw('Order form');
    type(' 2');
    draw('Order form');
    expect(field.value).toBe('Order form 2');
  });

  it('shows the present value when the cursor leaves it without a change', () => {
    const { field, other, draw, type, changed } = mount('Order');
    // Typed and deleted again: the browser fires no `change`.
    type('s');
    field.value = 'Order';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    draw('Renamed by somebody else');
    expect(field.value).toBe('Order');
    other.focus();
    expect(field.value).toBe('Renamed by somebody else');
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps the text while the window does not have the focus', () => {
    const { field, draw, type } = mount('Order');
    type(' form');
    // The browser fires `blur`, and the cursor stays in the field.
    field.dispatchEvent(new FocusEvent('blur'));
    draw('Order');
    expect(field.value).toBe('Order form');
  });

  it('takes the value if the text came without the cursor, as from a colour picker that takes no focus', () => {
    const { field, draw } = mount('Order');
    field.value = 'Order form';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    draw('Order');
    expect(field.value).toBe('Order');
  });

  it('says where it can be used', () => {
    const root = document.createElement('div');
    expect(() => render(html`<input value=${keepTyped('text')} />`, root)).toThrow('keepTyped() can only bind the value of a text field');
    expect(() => render(html`<input .placeholder=${keepTyped('text')} />`, root)).toThrow('keepTyped() can only bind the value of a text field');
  });
});

/** A field with a shadow root of its own, as the pickers are. */
class TypingTestPicker extends LitElement {
  override render() {
    return html`<input />`;
  }
}
customElements.define('typing-test-picker', TypingTestPicker);

/** A component with two fields, a search field, a value with its language that are saved together, and a picker. */
class TypingTestHost extends LitElement {
  readonly typing = new Typing(this, '.group');
  /** What the listeners of the component get, in order: each event with the class of its element, and each update. */
  readonly log: string[] = [];

  private readonly heard = (e: Event) => this.log.push(`${e.type} ${(e.currentTarget as Element).className}`);

  override updated() {
    this.log.push('updated');
  }

  override render() {
    return html`<input class="field" @change=${this.heard} /><input class="other" /><input class="search" type="search" />
      <div class="group" @change=${this.heard} @focusout=${this.heard}><input class="value" /><input class="language" /></div>
      <typing-test-picker class="picker"></typing-test-picker>`;
  }
}
customElements.define('typing-test-host', TypingTestHost);

describe('a component that knows when somebody types in one of its fields (Req 3.54)', () => {
  async function mountHost() {
    const host = document.createElement('typing-test-host') as TypingTestHost;
    host.classList.add('host');
    document.body.append(host);
    await host.updateComplete;
    host.log.length = 0;
    const get = (selector: string) => host.shadowRoot!.querySelector<HTMLInputElement>(selector)!;
    const change = (field: HTMLInputElement) => field.dispatchEvent(new Event('change', { bubbles: true }));
    /** Waits for the update that follows an event. */
    const updated = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      await host.updateComplete;
    };
    return { host, typing: host.typing, get, change, updated };
  }

  it('names the field from the first character until its change', async () => {
    const { typing, get, change } = await mountHost();
    const field = get('.field');
    field.focus();
    expect(typing.field).toBeUndefined();
    typeIn(field, 'Order');
    expect(typing.field).toBe(field);
    // Enter ends an edit, and the cursor stays in the field.
    change(field);
    expect(typing.field).toBeUndefined();
    typeIn(field, ' form');
    expect(typing.field).toBe(field);
  });

  it('is updated once the listeners of the field have the text', async () => {
    const { host, get, change, updated } = await mountHost();
    typeIn(get('.field'), 'Order');
    change(get('.field'));
    get('.other').focus();
    await updated();
    expect(host.log).toEqual(['change field', 'updated']);
  });

  it('is updated when the cursor leaves a field without a change', async () => {
    const { host, typing, get, updated } = await mountHost();
    typeIn(get('.field'), '');
    get('.other').focus();
    expect(typing.field).toBeUndefined();
    await updated();
    expect(host.log).toEqual(['updated']);
  });

  it('is not updated when nothing was typed', async () => {
    const { host, typing, get, change, updated } = await mountHost();
    get('.field').focus();
    change(get('.field'));
    get('.other').focus();
    typing.end();
    await updated();
    expect(host.log).toEqual(['change field']);
  });

  it('names a group of fields until the cursor has left all of them', async () => {
    const { typing, get, change } = await mountHost();
    typeIn(get('.value'), 'Kasse');
    expect(typing.field).toBe(get('.group'));
    change(get('.value'));
    get('.language').focus();
    expect(typing.field).toBe(get('.group'));
    get('.other').focus();
    expect(typing.field).toBeUndefined();
  });

  it('names a picker by itself, not by the field in it', async () => {
    const { typing, get } = await mountHost();
    typeIn(get('.picker').shadowRoot!.querySelector('input')!, 'Business');
    expect(typing.field).toBe(get('.picker'));
    get('.other').focus();
    expect(typing.field).toBeUndefined();
  });

  it('does not count a search field, or a field that does not have the cursor', async () => {
    const { typing, get } = await mountHost();
    typeIn(get('.search'), 'order');
    expect(typing.field).toBeUndefined();
    // The browser's colour picker does this.
    get('.field').dispatchEvent(new Event('input', { bubbles: true }));
    get('.field').focus();
    expect(typing.field).toBeUndefined();
  });

  it('goes on while the window does not have the focus, and the component does not hear of it', async () => {
    const { host, typing, get, updated } = await mountHost();
    typeIn(get('.value'), 'Kas');
    // The browser fires `focusout`, and the cursor stays in the field.
    get('.value').dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    expect(typing.field).toBe(get('.group'));
    await updated();
    expect(host.log).toEqual([]);
    get('.other').focus();
    expect(host.log).toEqual(['focusout group']);
  });

  it('ends when the component has saved the text, with the cursor still in the field', async () => {
    const { host, typing, get, updated } = await mountHost();
    typeIn(get('.value'), 'Kasse');
    typing.end();
    expect(typing.field).toBeUndefined();
    expect(host.shadowRoot!.activeElement).toBe(get('.value'));
    await updated();
    expect(host.log).toEqual(['updated']);
  });

  it('is discarded without the component saving it, and the cursor is out of the field', async () => {
    const { host, typing, get, change } = await mountHost();
    const value = get('.value');
    typeIn(value, 'Kasse');
    // A browser fires `change` as the cursor leaves the field.
    value.addEventListener('blur', () => change(value), { once: true });
    typing.discard();
    expect(typing.field).toBeUndefined();
    expect(host.shadowRoot!.activeElement).toBeNull();
    expect(host.log).toEqual([]);
    // The cursor in the field again is no typing yet, and the next edit is saved as any other.
    value.focus();
    expect(typing.field).toBeUndefined();
    typeIn(value, 'Till');
    change(value);
    get('.other').focus();
    expect(host.log).toEqual(['change group', 'focusout group']);
  });
});
