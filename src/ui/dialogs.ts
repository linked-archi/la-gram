/**
 * Minimal modal dialogs: prompt, form, confirm, choose, ask, info, and a toast — transient, or kept until closed.
 *
 * Plain DOM in the light tree (styled from `index.html`), promise-based, and
 * behind an interface so `mount-ui` can be handed scripted answers in tests.
 * `window.prompt`/`confirm` would do functionally, but they block the event
 * loop, cannot show a list of affected views, and are unavailable in some
 * embedded webviews.
 */

import { carriesFiles, entriesFromDrop, pickUploadEntries, type UploadEntry } from '../upload/upload-files.js';

/** One option of {@link Dialogs.choose}. */
export interface ChoiceOption {
  value: string;
  label: string;
  /** Secondary text under the label. */
  detail?: string;
  /** Section header the option is grouped under. */
  group?: string;
  disabled?: boolean;
}

/** One answer of {@link Dialogs.ask}. */
export interface DialogAnswer {
  /** What {@link Dialogs.ask} resolves with when the answer is chosen. */
  value: string;
  /** The text on the answer's button. */
  label: string;
  /**
   * Makes this the answer that has the focus when the dialog opens. Enter chooses it, unless the focus is on the
   * button of another answer.
   */
  primary?: boolean;
}

/** One field of {@link Dialogs.form}. */
export interface FormField {
  name: string;
  label: string;
  /**
   * A line of text (default), lines of text (`textarea`: Enter starts a new
   * line), a checkbox, a secret (typed unseen, never pre-filled or
   * autocompleted), one of `options` — or a section's heading (`label`, with
   * `hint` under it), or a group's within a section; neither has a value. A
   * `custom` field is a control of its own, its {@link element}: what a list of
   * fields cannot say, such as the model's styles in Settings.
   */
  type?: 'text' | 'textarea' | 'checkbox' | 'password' | 'select' | 'section' | 'group' | 'custom';
  value?: string | boolean;
  /**
   * A `custom` field's control, made when the dialog opens: its `value`, a string, is the field's when the dialog is
   * accepted. Scripted dialogs in tests answer with that string, as for a text field.
   */
  element?: () => HTMLElement & { value: string };
  /** Help shown under the field. */
  hint?: string;
  /** The choices of a `select`. */
  options?: Array<{ value: string; label: string }>;
  /** Shown, not offered for change: a value set elsewhere (a deployment's). */
  disabled?: boolean;
  /**
   * Shown to read and copy, not to change: what the dialog reports (a model's address in Git). Unlike a
   * `disabled` one, its text can be selected.
   */
  readOnly?: boolean;
  /** Further lines under the hint, each as written: what a validation shape's findings say. */
  notes?: string[];
  /** A web address shown under the field, opened in a new tab: the page of what the field is about. */
  link?: string;
  /** A `group`'s fields one to a row, a list, rather than switches in two columns. */
  layout?: 'list';
  /**
   * A `section`'s filter, shown as a tab (`tabs`): a box at its top, with this placeholder, that hides the fields
   * not holding every word typed — in their label, hint, notes or link — and a group left empty.
   */
  filter?: string;
}

/** What {@link Dialogs.form} resolves with: text fields trimmed, checkboxes as booleans. */
export type FormValues = Record<string, string | boolean>;

/** A problem {@link FormOptions.validate} found: what it is, and where — a field's or a section's name. */
export interface FormProblem {
  message: string;
  field?: string;
}

/** Options of {@link Dialogs.form}. */
export interface FormOptions {
  /** A paragraph above the fields. */
  message?: string;
  /**
   * The text on the button that accepts the values; *OK* by default. With `null` the dialog has only *Close*, for a
   * form that shows something and has nothing to accept.
   */
  confirmLabel?: string | null;
  /**
   * The problem with the values, shown in the dialog, or `null` to accept them.
   * One that names a field or a section opens its tab, marked.
   */
  validate?: (values: FormValues) => string | FormProblem | null;
  /** Each `section` field a tab of its own, listed down the side — for a form of several parts (Settings). */
  tabs?: boolean;
  /** With `tabs`: the section (by its field's name) to open first; the first otherwise. */
  openSection?: string;
  /**
   * A field (by its name) to show first: its tab opened, the field scrolled to, focused and marked — the
   * switch a finding of the Validation tab asks about.
   */
  focusField?: string;
  /** A class on the dialog, to size it. */
  className?: string;
  /**
   * Closes the dialog as *Cancel* does when the signal is aborted, because what the dialog asks about no longer exists.
   * A dialog whose signal is aborted already does not open.
   */
  signal?: AbortSignal;
}

/** A part of a {@link Dialogs.details} dialog. */
export type DetailBlock =
  /** What the dialog is about: a picture, a name, a line under it and a note. */
  | { kind: 'header'; image?: string; title: string; subtitle?: string; note?: string }
  | { kind: 'heading'; text: string }
  /** A paragraph. With `links`, the web addresses in it are links. */
  | { kind: 'text'; text: string; links?: boolean }
  /** Pages, each opened in the browser. */
  | { kind: 'links'; links: Array<{ label: string; href: string }> }
  /** Two columns; with `keys`, the first is keys to press, alternatives apart by " / ". */
  | { kind: 'rows'; rows: Array<[string, string]>; keys?: boolean };

export interface DetailsOptions {
  /** A button that copies `text` — the version, for a report — and leaves the dialog open. */
  copy?: { label: string; text: string };
  /** A class on the dialog, to size it. */
  className?: string;
}

/** A {@link DetailBlock} list as lines of text: what {@link Dialogs.info} shows where `details` is not offered. */
export function detailLines(blocks: DetailBlock[]): string[] {
  return blocks.flatMap((block) => {
    switch (block.kind) {
      case 'header':
        return [block.title, ...(block.subtitle ? [block.subtitle] : []), ...(block.note ? [block.note] : [])];
      case 'heading':
        return ['', block.text];
      case 'text':
        return [block.text];
      case 'links':
        return block.links.map((link) => `${link.label}: ${link.href}`);
      case 'rows': {
        const width = Math.max(0, ...block.rows.map(([key]) => key.length));
        return block.rows.map(([key, value]) => `${key.padEnd(width)}  ${value}`);
      }
    }
  });
}

/** Options of {@link Dialogs.prompt}. */
export interface PromptOptions {
  /** What to read before answering, above the field: each text is a paragraph, and the web addresses in it are links. */
  sentences?: readonly string[];
}

/** The dialogs the UI needs. */
export interface Dialogs {
  /** Ask for a line of text; `null` when cancelled. */
  prompt(title: string, label: string, initial?: string, options?: PromptOptions): Promise<string | null>;
  /** Ask for several values at once; `null` when cancelled. */
  form(title: string, fields: FormField[], options?: FormOptions): Promise<FormValues | null>;
  /**
   * Ask yes/no. `danger` styles the confirm button as destructive; `cancelLabel` names the other, where no is a
   * choice of its own rather than going back (*Draw none*); `hint`, a line under the details, what else may be done.
   */
  confirm(
    title: string,
    message: string,
    options?: { confirmLabel?: string; cancelLabel?: string; danger?: boolean; details?: string[]; hint?: string },
  ): Promise<boolean>;
  /** Pick one of several options; `null` when cancelled. */
  choose(title: string, options: ChoiceOption[], initial?: string): Promise<string | null>;
  /**
   * Says what happened, each sentence in a paragraph of its own, and offers a button for each thing that can be done
   * about it, and *Close*. Resolves with the value of the answer chosen, or with `null` when the dialog is closed
   * without one. Optional: dialogs that are scripted for a test may leave it out, and {@link domDialogs} has it.
   */
  ask?(title: string, sentences: string[], answers: DialogAnswer[]): Promise<string | null>;
  /** Show information (rows of text). */
  info(title: string, lines: string[]): Promise<void>;
  /**
   * Ask for the files of an upload: several files or a folder, chosen or dropped (Req 1.15); `null` when cancelled.
   * Optional: without it, the file chooser is shown for files.
   */
  upload?(title: string): Promise<UploadEntry[] | null>;
  /**
   * Show information in parts — a header, headings, text, links, two columns —
   * as About and the keyboard shortcuts do. Optional: without it, {@link info}
   * shows the same as text ({@link detailLines}).
   */
  details?(title: string, blocks: DetailBlock[], options?: DetailsOptions): Promise<void>;
  /**
   * A short, non-blocking message: gone after a few seconds, or — `sticky` — kept until its × closes it, as what a Git
   * action did is (Req 18.31). Web addresses in it are links.
   */
  toast(message: string, level?: 'info' | 'warning' | 'error', options?: ToastOptions): void;
}

/** How a toast stays. */
export interface ToastOptions {
  /** Kept until closed with its ×, not gone after a few seconds. */
  sticky?: boolean;
}

/** The message as text, each web address in it a link opening on its own (in the desktop app, in the browser). */
function linkedText(message: string): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const match of message.matchAll(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g)) {
    if (match.index! > at) nodes.push(document.createTextNode(message.slice(at, match.index)));
    const link = document.createElement('a');
    link.href = match[0];
    link.textContent = match[0];
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    nodes.push(link);
    at = match.index! + match[0].length;
  }
  if (at < message.length) nodes.push(document.createTextNode(message.slice(at)));
  return nodes;
}

/** Options from which {@link Dialogs.choose} puts a filter over its list. */
const CHOICE_FILTER_FROM = 10;

/** Build a DOM element with attributes and children. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) node.append(child);
  return node;
}

/**
 * Scrolls the stack of messages by a turn of the wheel (Req 11.15). In some windows Chrome never scrolls the stack,
 * although the wheel's events reach it and the wheel scrolls the rest of the window.
 */
function scrollMessages(event: WheelEvent): void {
  // The browser zooms the page for the wheel with Ctrl, and for a pinch on a touchpad, which it reports the same way.
  // A distance in lines or pages is also left to the browser, which knows how many pixels that is.
  if (event.ctrlKey || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return;
  // Otherwise the browser would scroll the stack a second time.
  event.preventDefault();
  (event.currentTarget as HTMLElement).scrollTop += event.deltaY;
}

/** Open a modal with a body and buttons; resolves with the button's value. */
function modal<T>(
  title: string,
  body: Node[],
  buttons: Array<{ label: string; value: () => T; primary?: boolean; danger?: boolean; accept?: () => boolean }>,
  cancelValue: T,
  focus?: HTMLElement,
  className = '',
  onOpen?: (close: (value: T) => void, backdrop: HTMLElement) => void,
): Promise<T> {
  return new Promise<T>((resolve) => {
    const backdrop = el('div', { class: 'la-dialog-backdrop' });
    const dialog = el('div', { class: `la-dialog${className ? ` ${className}` : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const footer = el('div', { class: 'la-dialog-footer' });
    let done = false;
    const close = (value: T) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve(value);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(cancelValue);
      }
      const filtering = e.target instanceof HTMLElement && e.target.classList.contains('la-form-filter');
      // Enter on another button of the footer is left to the browser, which presses that button: whoever moved the
      // focus there means that answer, not the primary one.
      const onAnotherAnswer = e.target instanceof HTMLButtonElement && footer.contains(e.target) && !e.target.classList.contains('primary');
      // Enter is also left to the browser inside a control of its own, on a part that does something with the key: a
      // button that deletes a row, a heading that opens and closes a list, a field with several lines. The control is a
      // web component, so the event's target is the component, and its path begins with the part.
      const inner = e.composedPath()[0];
      const onControlPart = inner !== e.target && inner instanceof Element && inner.matches('button, summary, textarea');
      // On a link, Enter opens the link. Whoever reads what a dialog links to has not answered the dialog.
      const onLink = inner instanceof HTMLAnchorElement;
      if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !filtering && !onAnotherAnswer && !onControlPart && !onLink) {
        const primary = buttons.find((b) => b.primary);
        if (primary) {
          e.preventDefault();
          e.stopPropagation();
          if (!primary.accept || primary.accept()) close(primary.value());
        }
      }
    };
    for (const button of buttons) {
      const b = el('button', {
        class: `la-button${button.primary ? ' primary' : ''}${button.danger ? ' danger' : ''}`,
        type: 'button',
        text: button.label,
      });
      b.addEventListener('click', () => {
        if (!button.accept || button.accept()) close(button.value());
      });
      footer.append(b);
    }
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) close(cancelValue);
    });
    dialog.append(el('div', { class: 'la-dialog-title', text: title }), el('div', { class: 'la-dialog-body' }, ...body), footer);
    backdrop.append(dialog);
    document.body.append(backdrop);
    document.addEventListener('keydown', onKey, true);
    (focus ?? footer.querySelector<HTMLButtonElement>('.primary'))?.focus();
    onOpen?.(close, backdrop);
  });
}

/** The DOM implementation, which has every dialog, the optional ones too. */
export const domDialogs: Required<Dialogs> = {
  prompt(title, label, initial = '', { sentences = [] } = {}) {
    const input = el('input', { class: 'la-input', type: 'text', 'aria-label': label });
    input.value = initial;
    queueMicrotask(() => input.select());
    const text = el('div', { id: 'la-prompt-text' }, ...sentences.map((sentence) => el('p', { class: 'la-details-text' }, ...linkedText(sentence))));
    // The field has the focus when the dialog opens, so a screen reader reads the sentences as the field's description.
    if (sentences.length > 0) input.setAttribute('aria-describedby', text.id);
    return modal<string | null>(
      title,
      [...(sentences.length > 0 ? [text] : []), el('label', { class: 'la-dialog-label', text: label }), input],
      [
        { label: 'Cancel', value: () => null },
        { label: 'OK', value: () => input.value.trim() || null, primary: true },
      ],
      null,
      input,
    );
  },

  form(title, fields, options = {}) {
    const { confirmLabel = 'OK', signal } = options;
    if (signal?.aborted) return Promise.resolve(null);
    const body: Node[] = [];
    if (options.message) body.push(el('p', { text: options.message }));
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | (HTMLElement & { value: string })>();
    const rows = new Map<string, HTMLElement>();
    /** A field's hint, notes and link, under it. */
    const under = (field: FormField, line: HTMLElement): void => {
      if (field.hint) line.append(el('div', { class: 'la-dialog-hint', text: field.hint }));
      for (const note of field.notes ?? []) line.append(el('div', { class: 'la-form-note', text: note }));
      if (field.link) {
        line.append(el('a', { class: 'la-form-link', href: field.link, target: '_blank', rel: 'noopener noreferrer', text: field.link }));
      }
    };

    /** One field's row; its input is kept by name. */
    const row = (field: FormField): HTMLElement => {
      const id = `la-form-${field.name}`;
      if (field.type === 'custom' && field.element) {
        // A control of its own, the width of the pane; its value read as a text field's.
        const control = field.element();
        control.id = id;
        control.setAttribute('aria-label', field.label);
        const line = el('div', { class: 'la-form-row custom' }, control);
        under(field, line);
        inputs.set(field.name, control);
        rows.set(field.name, line);
        return line;
      }
      const line = el('div', { class: `la-form-row${field.type === 'checkbox' ? ' check' : ''}${field.disabled || field.readOnly ? ' fixed' : ''}` });
      if (field.type === 'select') {
        const select = el('select', { id, name: field.name, class: 'la-input', 'aria-label': field.label });
        for (const option of field.options ?? []) select.append(el('option', { value: option.value, text: option.label }));
        if (typeof field.value === 'string') select.value = field.value;
        select.disabled = field.disabled === true;
        line.append(el('label', { class: 'la-dialog-label', for: id, text: field.label }), select);
        under(field, line);
        inputs.set(field.name, select);
        rows.set(field.name, line);
        return line;
      }
      if (field.type === 'textarea') {
        const area = el('textarea', { id, name: field.name, class: 'la-input la-textarea', rows: '8', 'aria-label': field.label });
        area.value = typeof field.value === 'string' ? field.value : '';
        area.disabled = field.disabled === true;
        line.append(el('label', { class: 'la-dialog-label', for: id, text: field.label }), area);
        under(field, line);
        inputs.set(field.name, area);
        rows.set(field.name, line);
        return line;
      }
      const type = field.type === 'checkbox' ? 'checkbox' : field.type === 'password' ? 'password' : 'text';
      const input = el('input', { id, name: field.name, type });
      input.disabled = field.disabled === true;
      if (field.readOnly && field.type !== 'checkbox') input.readOnly = true;
      if (field.type === 'password') {
        // Not remembered by the browser's autofill, nor offered back.
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('spellcheck', 'false');
      }
      if (field.type === 'checkbox') {
        input.checked = field.value === true;
        line.append(input, el('label', { for: id, text: field.label }));
      } else {
        input.className = 'la-input';
        input.value = typeof field.value === 'string' && field.type !== 'password' ? field.value : '';
        input.setAttribute('aria-label', field.label);
        line.append(el('label', { class: 'la-dialog-label', for: id, text: field.label }), input);
      }
      under(field, line);
      inputs.set(field.name, input);
      rows.set(field.name, line);
      return line;
    };

    /**
     * A group's heading — with All and None, when its fields are switches — and
     * the box its fields go in, two columns of switches.
     */
    const group = (field: FormField, members: () => HTMLInputElement[]): { head: HTMLElement; box: HTMLElement } => {
      const head = el('div', { class: 'la-form-group' }, el('span', { text: field.label }));
      const box = el('div', { class: `la-form-group-body${field.layout === 'list' ? ' list' : ''}` });
      for (const [label, checked] of [['All', true], ['None', false]] as const) {
        const button = el('button', { type: 'button', class: 'la-form-group-all', text: label, title: `${checked ? 'Tick' : 'Untick'} all in ${field.label}` });
        // What a filter hides is left as it is: All and None act on the switches shown.
        button.addEventListener('click', () => {
          for (const input of members()) if (!input.disabled && !(input.closest('.la-form-row') as HTMLElement | null)?.hidden) input.checked = checked;
        });
        head.append(button);
      }
      return { head, box };
    };

    /**
     * A tab's filter box, at its top: every word typed, anywhere in a field's label, hint, notes or link — "redundan
     * info" finds the Info shapes about redundancy. A group left with nothing shown is hidden, and when nothing is,
     * the tab says so.
     */
    const tabFilter = (placeholder: string, pane: HTMLElement): TabFilter => {
      const input = el('input', { class: 'la-input la-form-filter', type: 'search', placeholder, 'aria-label': placeholder });
      const none = el('div', { class: 'la-dialog-hint la-form-filter-none', text: 'Nothing matches.' });
      none.hidden = true;
      pane.append(input, none);
      const filter: TabFilter = { input, groups: [], loose: [] };
      input.addEventListener('input', () => {
        const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        let shown = 0;
        const show = (rows: Filterable[]) => {
          for (const { row, text } of rows) {
            row.hidden = !words.every((word) => text.includes(word));
            if (!row.hidden) shown++;
          }
        };
        for (const { head, box, rows } of filter.groups) {
          show(rows);
          const empty = rows.length > 0 && rows.every(({ row }) => row.hidden);
          head.hidden = empty;
          box.hidden = empty;
        }
        show(filter.loose);
        none.hidden = shown > 0;
      });
      return filter;
    };

    // Lay the fields out: sections (tabs, or headed parts), groups within them.
    interface Tab { name: string; button: HTMLButtonElement; pane: HTMLElement }
    const tabs: Tab[] = [];
    const tabOf = new Map<string, Tab>();
    let target: { append(...nodes: Node[]): void } = { append: (...nodes: Node[]) => body.push(...nodes) };
    let section: HTMLElement | undefined;
    let tab: Tab | undefined;
    /** A tab's filter and what it filters: its groups and their rows, and the rows in no group. */
    interface Filterable { row: HTMLElement; text: string }
    interface TabFilter { input: HTMLInputElement; groups: Array<{ head: HTMLElement; box: HTMLElement; rows: Filterable[] }>; loose: Filterable[] }
    const filterOf = new Map<Tab, TabFilter>();
    let filtering: TabFilter | undefined;
    let filteredRows: Filterable[] | undefined;
    const tabList = el('div', { class: 'la-form-tabs', role: 'tablist', 'aria-orientation': 'vertical' });
    const panes = el('div', { class: 'la-form-panes' });
    for (const field of fields) {
      if (field.type === 'section') {
        if (options.tabs) {
          const button = el('button', { type: 'button', class: 'la-form-tab', role: 'tab', 'data-section': field.name, text: field.label });
          const pane = el('div', { class: 'la-form-pane', role: 'tabpanel', 'data-section': field.name });
          if (field.hint) pane.append(el('div', { class: 'la-dialog-hint la-form-pane-hint', text: field.hint }));
          tab = { name: field.name, button, pane };
          filtering = field.filter ? tabFilter(field.filter, pane) : undefined;
          if (filtering) filterOf.set(tab, filtering);
          filteredRows = filtering?.loose;
          tabs.push(tab);
          tabList.append(button);
          panes.append(pane);
          section = pane;
        } else {
          const heading = el('div', { class: 'la-form-section' }, el('div', { class: 'la-form-section-title', text: field.label }));
          if (field.hint) heading.append(el('div', { class: 'la-dialog-hint', text: field.hint }));
          body.push(heading);
          section = undefined;
        }
        tabOf.set(field.name, tab as Tab);
        target = section ?? { append: (...nodes: Node[]) => body.push(...nodes) };
        continue;
      }
      if (field.type === 'group') {
        const names: string[] = [];
        const { head, box } = group(field, () =>
          names.map((n) => inputs.get(n)).filter((i): i is HTMLInputElement => i instanceof HTMLInputElement && i.type === 'checkbox'),
        );
        if (filtering) {
          const rows: Filterable[] = [];
          filtering.groups.push({ head, box, rows });
          filteredRows = rows;
        }
        (section ?? { append: (...nodes: Node[]) => body.push(...nodes) }).append(head, box);
        target = {
          append: (...nodes: Node[]) => {
            box.append(...nodes);
          },
        };
        // The group's fields are those that follow, until the next group or section.
        const at = fields.indexOf(field);
        for (const next of fields.slice(at + 1)) {
          if (next.type === 'group' || next.type === 'section') break;
          names.push(next.name);
        }
        continue;
      }
      if (tab) tabOf.set(field.name, tab);
      const line = row(field);
      target.append(line);
      filteredRows?.push({ row: line, text: [field.label, field.hint, ...(field.notes ?? []), field.link].filter(Boolean).join('\n').toLowerCase() });
    }

    const select = (chosen: Tab | undefined, focus = false): void => {
      for (const t of tabs) {
        const on = t === chosen;
        t.button.setAttribute('aria-selected', on ? 'true' : 'false');
        t.button.tabIndex = on ? 0 : -1;
        t.pane.hidden = !on;
      }
      if (focus) chosen?.button.focus();
    };
    if (options.tabs && tabs.length > 0) {
      tabs.forEach((t, i) => {
        t.button.addEventListener('click', () => select(t));
        t.button.addEventListener('keydown', (e: KeyboardEvent) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          select(tabs[(i + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length], true);
        });
      });
      body.push(el('div', { class: 'la-form-tabbed' }, tabList, panes));
      const focusTab = options.focusField ? tabOf.get(options.focusField) : undefined;
      select(focusTab ?? tabs.find((t) => t.name === options.openSection) ?? tabs[0]);
    }
    // The field asked for: scrolled to once the dialog is shown, focused and marked.
    const focusRow = options.focusField ? rows.get(options.focusField) : undefined;
    const focusInput = options.focusField ? inputs.get(options.focusField) : undefined;
    if (focusRow && focusInput) {
      focusRow.classList.add('focused');
      queueMicrotask(() => {
        focusRow.scrollIntoView?.({ block: 'center' });
        focusInput.focus();
      });
    }

    const error = el('div', { class: 'la-dialog-error', role: 'alert' });
    error.hidden = true;
    body.push(error);
    const values = (): FormValues => {
      const out: FormValues = {};
      for (const field of fields) {
        const input = inputs.get(field.name);
        if (!input) continue; // a section's or a group's heading
        out[field.name] = field.type === 'checkbox' ? (input as HTMLInputElement).checked : input.value.trim();
      }
      return out;
    };
    const opened = options.tabs ? tabs.find((t) => t.name === options.openSection) ?? tabs[0] : undefined;
    const first = [...inputs.entries()].find(
      ([name, i]) =>
        i instanceof HTMLInputElement && !i.disabled && !i.readOnly && (i.type === 'text' || i.type === 'password') && (!opened || tabOf.get(name) === opened),
    )?.[1] as HTMLInputElement | undefined;
    if (first && !focusInput) queueMicrotask(() => first.select());
    else if (!focusInput && opened && filterOf.has(opened)) {
      const box = filterOf.get(opened)!.input;
      queueMicrotask(() => box.focus());
    }
    const accept = (): boolean => {
      const found = options.validate?.(values()) ?? null;
      const problem = typeof found === 'string' ? { message: found } : found;
      error.textContent = problem?.message ?? '';
      error.hidden = !problem;
      // A problem in a tab: that tab, marked, and the field in it.
      for (const t of tabs) t.button.classList.remove('invalid');
      const where = problem?.field ? tabOf.get(problem.field) : undefined;
      if (where) {
        where.button.classList.add('invalid');
        select(where);
        const input = problem?.field ? inputs.get(problem.field) : undefined;
        input?.focus();
      }
      return !problem;
    };
    return modal<FormValues | null>(
      title,
      body,
      confirmLabel === null
        ? [{ label: 'Close', value: () => null, primary: true }]
        : [
            { label: 'Cancel', value: () => null },
            { label: confirmLabel, value: values, primary: true, accept },
          ],
      null,
      first ?? opened?.button,
      [...(options.tabs && tabs.length > 0 ? ['la-dialog-tabbed'] : []), ...(options.className ? [options.className] : [])].join(' '),
      (close) => signal?.addEventListener('abort', () => close(null), { once: true }),
    );
  },

  confirm(title, message, options = {}) {
    const body: Node[] = [el('p', { text: message })];
    if (options.details && options.details.length > 0) {
      body.push(el('ul', { class: 'la-dialog-list' }, ...options.details.map((d) => el('li', { text: d }))));
    }
    if (options.hint) body.push(el('p', { class: 'la-dialog-hint', text: options.hint }));
    return modal<boolean>(
      title,
      body,
      [
        { label: options.cancelLabel ?? 'Cancel', value: () => false },
        { label: options.confirmLabel ?? 'OK', value: () => true, primary: true, danger: options.danger },
      ],
      false,
    );
  },

  choose(title, options, initial) {
    let selected = initial ?? options.find((o) => !o.disabled)?.value ?? null;
    const list = el('div', { class: 'la-choice-list', role: 'listbox' });
    /** Each group's header and its rows, for the filter to hide a group left empty. */
    const groups: Array<{ header?: HTMLElement; rows: Array<{ row: HTMLElement; text: string }> }> = [{ rows: [] }];
    let group: string | undefined;
    for (const option of options) {
      if (option.group && option.group !== group) {
        group = option.group;
        const header = el('div', { class: 'la-choice-group', text: group });
        list.append(header);
        groups.push({ header, rows: [] });
      }
      const row = el('div', {
        class: `la-choice${option.value === selected ? ' selected' : ''}${option.disabled ? ' disabled' : ''}`,
        role: 'option',
        'data-value': option.value,
      });
      row.append(el('div', { class: 'la-choice-label', text: option.label }));
      if (option.detail) row.append(el('div', { class: 'la-choice-detail', text: option.detail }));
      if (!option.disabled) {
        row.addEventListener('click', () => {
          selected = option.value;
          for (const r of list.querySelectorAll('.la-choice')) r.classList.toggle('selected', r === row);
        });
        row.addEventListener('dblclick', () => {
          selected = option.value;
          list.closest('.la-dialog')?.querySelector<HTMLButtonElement>('.primary')?.click();
        });
      }
      list.append(row);
      groups[groups.length - 1].rows.push({ row, text: `${option.label}\n${option.detail ?? ''}`.toLowerCase() });
    }
    // A long list — the model's folders, the viewpoints — gets a filter over it.
    let filter: HTMLInputElement | undefined;
    if (options.length > CHOICE_FILTER_FROM) {
      const input = el('input', { class: 'la-input la-choice-filter', type: 'search', placeholder: 'Filter…', 'aria-label': 'Filter' });
      input.addEventListener('input', () => {
        // Every word, anywhere in the name or what is under it: "busi act" finds Actors, in Business.
        const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        for (const { header, rows } of groups) {
          for (const { row, text } of rows) row.hidden = !words.every((word) => text.includes(word));
          if (header) header.hidden = rows.every(({ row }) => row.hidden);
        }
      });
      filter = input;
    }
    return modal<string | null>(
      title,
      filter ? [filter, list] : [list],
      [
        { label: 'Cancel', value: () => null },
        { label: 'OK', value: () => selected, primary: true },
      ],
      null,
      filter,
    );
  },

  ask(title, sentences, answers) {
    return modal<string | null>(
      title,
      sentences.map((text) => el('p', { text })),
      [
        { label: 'Close', value: () => null },
        ...answers.map((answer) => ({ label: answer.label, value: () => answer.value, ...(answer.primary ? { primary: true } : {}) })),
      ],
      null,
      undefined,
      'la-dialog-ask',
    );
  },

  info(title, lines) {
    return modal<void>(
      title,
      [el('div', { class: 'la-dialog-info' }, ...lines.map((l) => el('div', { text: l })))],
      [{ label: 'Close', value: () => undefined, primary: true }],
      undefined,
    );
  },

  async upload(title) {
    const files = el('button', { class: 'la-button', type: 'button', text: 'Choose files…' });
    const folder = el('button', { class: 'la-button', type: 'button', text: 'Choose folder…' });
    const zone = el(
      'div',
      { class: 'la-drop-zone' },
      el('div', { class: 'la-drop-zone-text', text: 'Drop files or a folder here' }),
      el('div', { class: 'la-upload-choose' }, files, folder),
    );
    const hint = el('p', {
      class: 'la-dialog-hint',
      text: 'A metamodel: its manifest with its ontology, taxonomy, notation, shapes and icons. Or an asset to add to the loaded metamodel: an ontology, a shapes file.',
    });
    // Closed with the entries still to be read: a dropped folder is walked after the drop event.
    const chosen = await modal<Promise<UploadEntry[]> | null>(
      title,
      [zone, hint],
      [{ label: 'Cancel', value: () => null }],
      null,
      files,
      'la-dialog-upload',
      (close, backdrop) => {
        const pick = (asFolder: boolean) => async () => {
          const entries = await pickUploadEntries(asFolder);
          if (entries) close(Promise.resolve(entries));
        };
        files.addEventListener('click', pick(false));
        folder.addEventListener('click', pick(true));
        // The whole backdrop takes the drop: a file dropped beside the zone would otherwise be opened by the browser.
        backdrop.addEventListener('dragover', (e) => {
          if (!carriesFiles(e)) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          zone.classList.add('over');
        });
        backdrop.addEventListener('dragleave', (e) => {
          if (e.target === backdrop || !backdrop.contains(e.relatedTarget as Node | null)) zone.classList.remove('over');
        });
        backdrop.addEventListener('drop', (e) => {
          if (!carriesFiles(e) || !e.dataTransfer) return;
          e.preventDefault();
          e.stopPropagation();
          close(entriesFromDrop(e.dataTransfer));
        });
      },
    );
    return chosen ? chosen : null;
  },

  details(title, blocks, options = {}) {
    const body = blocks.map((block): Node => {
      switch (block.kind) {
        case 'header':
          return el(
            'div',
            { class: 'la-details-header' },
            ...(block.image ? [el('img', { src: block.image, alt: '', width: '56', height: '56' })] : []),
            el(
              'div',
              {},
              el('div', { class: 'la-details-title', text: block.title }),
              ...(block.subtitle ? [el('div', { class: 'la-details-subtitle', text: block.subtitle })] : []),
              ...(block.note ? [el('div', { class: 'la-details-note', text: block.note })] : []),
            ),
          );
        case 'heading':
          return el('div', { class: 'la-details-heading', text: block.text });
        case 'text':
          return el('p', { class: 'la-details-text' }, ...(block.links ? linkedText(block.text) : [block.text]));
        case 'links':
          return el(
            'div',
            { class: 'la-details-links' },
            ...block.links.map((link) => el('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer', text: link.label })),
          );
        case 'rows':
          return el(
            'table',
            { class: `la-details-rows${block.keys ? ' keys' : ''}` },
            ...block.rows.map(([key, value]) =>
              el(
                'tr',
                {},
                el(
                  'td',
                  {},
                  ...(block.keys
                    ? key.split(' / ').flatMap((combo, i) => [...(i > 0 ? [' or '] : []), el('kbd', { text: combo })])
                    : [key]),
                ),
                el('td', { text: value }),
              ),
            ),
          );
      }
    });
    const copy = options.copy;
    return modal<void>(
      title,
      body,
      [
        ...(copy
          ? [
              {
                label: copy.label,
                value: () => undefined,
                // Copies and stays open. A page that is not served over HTTPS has no clipboard, and a browser can
                // refuse to write to it. The message then shows the text itself, to copy by hand.
                accept: () => {
                  const clipboard = globalThis.navigator?.clipboard;
                  void (clipboard ? clipboard.writeText(copy.text) : Promise.reject(new Error('This page cannot write to the clipboard.')))
                    .then(() => domDialogs.toast('Copied'))
                    .catch(() => domDialogs.toast(copy.text));
                  return false;
                },
              },
            ]
          : []),
        { label: 'Close', value: () => undefined, primary: true },
      ],
      undefined,
      undefined,
      `la-dialog-details${options.className ? ` ${options.className}` : ''}`,
    );
  },

  toast(message, level = 'info', options = {}) {
    let host = document.querySelector<HTMLElement>('.la-toasts');
    if (!host) {
      host = el('div', { class: 'la-toasts', 'aria-live': 'polite' });
      host.addEventListener('wheel', scrollMessages, { passive: false });
      document.body.append(host);
    }
    const text = el('span', { class: 'la-toast-text' });
    text.append(...linkedText(message));
    const toast = el('div', { class: `la-toast ${level}${options.sticky ? ' sticky' : ''}` }, text);
    if (options.sticky) {
      // Kept until closed: the × is the only way it goes.
      const close = el('button', { class: 'la-toast-close', type: 'button', 'aria-label': 'Close message', title: 'Close', text: '×' });
      close.addEventListener('click', () => toast.remove());
      toast.append(close);
    }
    host.append(toast);
    // The stack is no taller than part of the window and scrolls past that (Req 11.15): to the newest, the last.
    host.scrollTop = host.scrollHeight;
    if (!options.sticky) setTimeout(() => toast.remove(), level === 'error' ? 8000 : 4000);
  },
};
