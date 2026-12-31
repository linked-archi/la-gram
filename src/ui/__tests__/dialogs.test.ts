// @vitest-environment jsdom

/**
 * The form dialog's fields: a section's heading (no value), a fixed field
 * (shown, not changed), a read-only one (shown to copy), a secret (never
 * pre-filled), a select.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { detailLines, domDialogs, type DetailBlock, type DialogAnswer } from '../dialogs.js';

// A test may leave its dialog open. An open dialog listens for keys on the whole page, so it would take the next
// test's Enter for its own main button. Esc closes the dialog, and a closed dialog no longer listens.
afterEach(() => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  document.querySelector('.la-dialog-backdrop')?.remove();
});

const dialog = () => document.querySelector('.la-dialog')!;
const ok = () => dialog().querySelector<HTMLButtonElement>('.la-button.primary')!.click();

describe('the form dialog', () => {
  it('sections head their fields, and give no value', async () => {
    const answer = domDialogs.form('Settings', [
      { name: 'git', label: 'Git storage', type: 'section', hint: 'Where saves start.' },
      { name: 'git.folder', label: 'Folder', value: 'models' },
      { name: 'modules', label: 'Modules', type: 'section' },
      { name: 'modules.git', label: 'Git storage', type: 'checkbox', value: true },
    ]);
    const headings = [...dialog().querySelectorAll('.la-form-section-title')].map((h) => h.textContent);
    expect(headings).toEqual(['Git storage', 'Modules']);
    expect(dialog().querySelector('.la-form-section .la-dialog-hint')?.textContent).toBe('Where saves start.');
    ok();
    expect(await answer).toEqual({ 'git.folder': 'models', 'modules.git': true });
  });

  it('a fixed field is shown and disabled, and the first field focused is one that can change', async () => {
    const answer = domDialogs.form('Settings', [
      { name: 'hosts', label: 'Git hosts allowed', value: 'github.com', disabled: true, hint: 'Set by the deployment.' },
      { name: 'folder', label: 'Folder', value: '' },
    ]);
    const hosts = dialog().querySelector<HTMLInputElement>('input[name="hosts"]')!;
    expect(hosts.disabled).toBe(true);
    expect(hosts.value).toBe('github.com');
    expect(hosts.closest('.la-form-row')?.classList.contains('fixed')).toBe(true);
    ok();
    expect(await answer).toEqual({ hosts: 'github.com', folder: '' });
  });

  it('a read-only field is shown to select and copy, not to change, and is not the one focused', async () => {
    const answer = domDialogs.form('Model settings', [
      { name: 'git.file', label: 'File', value: 'https://gitlab.com/acme/arch/-/blob/main/a.ttl', readOnly: true },
      { name: 'label', label: 'Name', value: 'Shop' },
    ]);
    const file = dialog().querySelector<HTMLInputElement>('input[name="git.file"]')!;
    expect([file.readOnly, file.disabled, file.value]).toEqual([true, false, 'https://gitlab.com/acme/arch/-/blob/main/a.ttl']);
    expect(file.closest('.la-form-row')?.classList.contains('fixed')).toBe(true);
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    await Promise.resolve();
    expect(select.mock.contexts).toEqual([dialog().querySelector('input[name="label"]')]);
    select.mockRestore();
    ok();
    expect(await answer).toEqual({ 'git.file': 'https://gitlab.com/acme/arch/-/blob/main/a.ttl', label: 'Shop' });
  });

  it('a secret is typed unseen and never pre-filled; a select gives its value', async () => {
    const answer = domDialogs.form('Token', [
      { name: 'token', label: 'Token', type: 'password', value: 'should-not-show' },
      { name: 'kind', label: 'Host', type: 'select', value: 'gitlab', options: [{ value: 'github', label: 'GitHub' }, { value: 'gitlab', label: 'GitLab' }] },
    ]);
    const token = dialog().querySelector<HTMLInputElement>('input[name="token"]')!;
    expect(token.type).toBe('password');
    expect(token.value).toBe('');
    expect(token.getAttribute('autocomplete')).toBe('off');
    token.value = 'typed';
    ok();
    expect(await answer).toEqual({ token: 'typed', kind: 'gitlab' });
  });

  it('a custom field is a control of its own, made when the dialog opens: its value is the field’s', async () => {
    let made: (HTMLElement & { value: string }) | undefined;
    const answer = domDialogs.form('Settings', [
      { name: 'styles', label: 'Styles', type: 'section' },
      {
        name: 'styles.sets',
        label: 'Style sets',
        type: 'custom',
        value: '[]',
        hint: 'The model’s.',
        element: () => {
          const control = Object.assign(document.createElement('div'), { value: '[]' });
          made = control;
          return control;
        },
      },
    ]);
    expect(made?.closest('.la-form-row')?.classList.contains('custom')).toBe(true);
    expect([made?.id, made?.getAttribute('aria-label')]).toEqual(['la-form-styles.sets', 'Style sets']);
    expect(made?.closest('.la-form-row')?.querySelector('.la-dialog-hint')?.textContent).toBe('The model’s.');
    made!.value = '[{"name":"Looks","styles":[]}]';
    ok();
    expect(await answer).toEqual({ 'styles.sets': '[{"name":"Looks","styles":[]}]' });
  });

  it('has only Close when there is nothing to accept, and is as wide as its class makes it', async () => {
    const answer = domDialogs.form('Import CSV', [], { message: 'Nothing differs.', confirmLabel: null, className: 'la-dialog-review' });
    expect([...dialog().querySelectorAll('.la-dialog-footer button')].map((b) => b.textContent)).toEqual(['Close']);
    expect(dialog().className).toBe('la-dialog la-dialog-review');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(await answer).toBeNull();
    expect(document.querySelector('.la-dialog')).toBeNull();
  });

  it('closes without an answer when its signal is aborted, and does not open after that', async () => {
    const gone = new AbortController();
    const answer = domDialogs.form('Import CSV', [], { signal: gone.signal });
    expect(document.querySelector('.la-dialog')).not.toBeNull();
    gone.abort();
    expect(await answer).toBeNull();
    expect(document.querySelector('.la-dialog')).toBeNull();
    expect(await domDialogs.form('Import CSV', [], { signal: gone.signal })).toBeNull();
    expect(document.querySelector('.la-dialog')).toBeNull();
  });
});

describe('Enter in a control of its own', () => {
  it('is for the control’s button, heading or field of several lines that has the focus, and otherwise for the dialog’s primary button', async () => {
    let outcome: unknown = 'open';
    const host = document.createElement('div');
    const inside = host.attachShadow({ mode: 'open' });
    const [button, heading, area, input] = (['button', 'summary', 'textarea', 'input'] as const).map((tag) => document.createElement(tag));
    inside.append(button, heading, area, input);
    void domDialogs
      .form('Settings', [{ name: 'list', label: 'List', type: 'custom', element: () => Object.assign(host, { value: 'edited' }) }])
      .then((values) => (outcome = values));
    const enter = async (from: HTMLElement) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true });
      from.dispatchEvent(event);
      await Promise.resolve();
      return event.defaultPrevented;
    };
    // The browser presses the button, opens the list under the heading and starts a new line, because the dialog leaves
    // the key to it.
    for (const part of [button, heading, area]) expect([await enter(part), outcome]).toEqual([false, 'open']);
    expect([await enter(input), outcome]).toEqual([true, { list: 'edited' }]);
  });
});

describe('a form of several parts, as tabs', () => {
  const parts = [
    { name: 'metamodels', label: 'Metamodels', type: 'section' as const, hint: 'Which the menu offers.' },
    { name: 'metamodels.languages', label: 'Modelling languages', type: 'group' as const },
    { name: 'metamodels.am3', label: 'ArchiMate 3.2', type: 'checkbox' as const, value: true },
    { name: 'metamodels.am4', label: 'ArchiMate 4.0', type: 'checkbox' as const, value: false },
    { name: 'metamodels.frameworks', label: 'Frameworks', type: 'group' as const },
    { name: 'metamodels.togaf', label: 'TOGAF', type: 'checkbox' as const, value: true },
    { name: 'git', label: 'Git storage', type: 'section' as const },
    { name: 'git.folder', label: 'Folder', value: 'models' },
    { name: 'modules', label: 'Modules', type: 'section' as const },
    { name: 'modules.git', label: 'Git storage', type: 'checkbox' as const, value: true },
  ];
  const tabs = () => [...dialog().querySelectorAll<HTMLButtonElement>('.la-form-tab')];
  const shown = () => [...dialog().querySelectorAll<HTMLElement>('.la-form-pane')].filter((p) => !p.hidden).map((p) => p.dataset['section']);

  it('lists the parts down the side and shows one at a time; Up and Down move between them', async () => {
    const answer = domDialogs.form('Settings', parts, { tabs: true });
    expect(tabs().map((t) => t.textContent)).toEqual(['Metamodels', 'Git storage', 'Modules']);
    expect(shown()).toEqual(['metamodels']);
    expect(dialog().classList.contains('la-dialog-tabbed')).toBe(true);
    tabs()[1]!.click();
    expect(shown()).toEqual(['git']);
    tabs()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(shown()).toEqual(['modules']);
    tabs()[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(shown()).toEqual(['metamodels']);
    // Every part's values, whichever tab was open.
    ok();
    expect(await answer).toEqual({ 'metamodels.am3': true, 'metamodels.am4': false, 'metamodels.togaf': true, 'git.folder': 'models', 'modules.git': true });
  });

  it('opens at the part asked for', async () => {
    void domDialogs.form('Settings', parts, { tabs: true, openSection: 'git' });
    expect(shown()).toEqual(['git']);
  });

  it('puts a group’s switches in two columns, with All and None', async () => {
    const answer = domDialogs.form('Settings', parts, { tabs: true });
    const languages = dialog().querySelectorAll('.la-form-group-body')[0]!;
    expect(languages.querySelectorAll('input[type=checkbox]')).toHaveLength(2);
    const head = dialog().querySelectorAll('.la-form-group')[0]!;
    [...head.querySelectorAll<HTMLButtonElement>('.la-form-group-all')].find((b) => b.textContent === 'All')!.click();
    [...dialog().querySelectorAll('.la-form-group')[1]!.querySelectorAll<HTMLButtonElement>('.la-form-group-all')]
      .find((b) => b.textContent === 'None')!
      .click();
    ok();
    expect(await answer).toMatchObject({ 'metamodels.am3': true, 'metamodels.am4': true, 'metamodels.togaf': false });
  });

  it('lays a list group out one to a row, each with its notes and its page; opens at a field, marked and focused (Req 6.13)', async () => {
    const SHAPE = 'https://meta.linked.archi/archimate4/principle-shapes#SinglePointOfFailureShape';
    const listed = [
      ...parts,
      { name: 'validation', label: 'Validation', type: 'section' as const },
      { name: 'validation.document', label: 'Principle Shapes', type: 'group' as const, layout: 'list' as const },
      { name: 'validation.other', label: 'Orphaned Element (Info)', type: 'checkbox' as const, value: true },
      {
        name: `validation.${SHAPE}`,
        label: 'Single Point of Failure (Info)',
        type: 'checkbox' as const,
        value: true,
        hint: 'A service provided by exactly one technology element.',
        notes: ['“Service … is provided by only one technology element (…).”'],
        link: SHAPE,
      },
    ];
    const answer = domDialogs.form('Settings', listed, { tabs: true, openSection: 'metamodels', focusField: `validation.${SHAPE}` });
    expect(shown()).toEqual(['validation']);
    const body = dialog().querySelector('.la-form-pane[data-section="validation"] .la-form-group-body')!;
    expect(body.classList.contains('list')).toBe(true);
    const row = dialog().querySelector<HTMLInputElement>(`input[name="validation.${SHAPE}"]`)!.closest('.la-form-row')!;
    expect(row.querySelector('.la-dialog-hint')!.textContent).toBe('A service provided by exactly one technology element.');
    expect(row.querySelector('.la-form-note')!.textContent).toBe('“Service … is provided by only one technology element (…).”');
    const link = row.querySelector<HTMLAnchorElement>('a.la-form-link')!;
    expect(link.href).toBe(SHAPE);
    expect(link.target).toBe('_blank');
    // Marked, and focused once shown; the other row is not.
    expect(row.classList.contains('focused')).toBe(true);
    expect(dialog().querySelector('input[name="validation.other"]')!.closest('.la-form-row')!.classList.contains('focused')).toBe(false);
    await Promise.resolve();
    expect(document.activeElement).toBe(row.querySelector('input'));
    ok();
    expect(await answer).toMatchObject({ [`validation.${SHAPE}`]: true });
  });

  it('filters a tab that asks for it: every word, in label, hint, notes or link; a group left empty hidden; All and None on what is shown', async () => {
    const filtered = [
      { name: 'validation', label: 'Validation', type: 'section' as const, filter: 'Filter by name, message or IRI' },
      { name: 'validation.core', label: 'Core Shapes', type: 'group' as const, layout: 'list' as const },
      { name: 'validation.view', label: 'View Declares Viewpoint (Warning)', type: 'checkbox' as const, value: true, notes: ['“Every View must declare a viewpoint.”'] },
      { name: 'validation.principles', label: 'Principle Shapes', type: 'group' as const, layout: 'list' as const },
      { name: 'validation.spof', label: 'Single Point of Failure (Info)', type: 'checkbox' as const, value: true, link: 'https://example.org/p#SinglePointOfFailureShape' },
      { name: 'validation.redundant', label: 'Redundant Application Realizing Service (Warning)', type: 'checkbox' as const, value: true, hint: 'Services realized by more than one component.' },
    ];
    const answer = domDialogs.form('Settings', filtered, { tabs: true });
    const box = dialog().querySelector<HTMLInputElement>('input.la-form-filter')!;
    expect(box.placeholder).toBe('Filter by name, message or IRI');
    await Promise.resolve();
    // Nothing else to type in: the filter has the focus.
    expect(document.activeElement).toBe(box);
    const type = (text: string) => {
      box.value = text;
      box.dispatchEvent(new Event('input'));
    };
    const rowOf = (name: string) => dialog().querySelector(`input[name="${name}"]`)!.closest<HTMLElement>('.la-form-row')!;
    const groups = () => [...dialog().querySelectorAll<HTMLElement>('.la-form-group')].filter((g) => !g.hidden).map((g) => g.querySelector('span')!.textContent);
    const none = dialog().querySelector<HTMLElement>('.la-form-filter-none')!;

    type('viewpoint');
    expect(rowOf('validation.view').hidden).toBe(false);
    expect(rowOf('validation.spof').hidden).toBe(true);
    expect(groups()).toEqual(['Core Shapes']);
    // By the link, by the hint, every word.
    type('SinglePointOfFailure');
    expect(rowOf('validation.spof').hidden).toBe(false);
    type('more than one');
    expect(rowOf('validation.redundant').hidden).toBe(false);
    expect(rowOf('validation.spof').hidden).toBe(true);
    type('info point');
    expect(rowOf('validation.spof').hidden).toBe(false);
    expect(none.hidden).toBe(true);
    type('nothing like this');
    expect(none.hidden).toBe(false);
    expect(groups()).toEqual([]);

    // None in a group unticks only what is shown; Enter in the filter does not apply.
    type('redundant');
    [...dialog().querySelectorAll<HTMLElement>('.la-form-group')[1]!.querySelectorAll<HTMLButtonElement>('.la-form-group-all')]
      .find((b) => b.textContent === 'None')!
      .click();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(dialog()).not.toBeNull();
    type('');
    expect(groups()).toEqual(['Core Shapes', 'Principle Shapes']);
    ok();
    // The filter is no value.
    expect(await answer).toEqual({ 'validation.view': true, 'validation.spof': true, 'validation.redundant': false });
  });

  it('opens and marks the part a problem is in', async () => {
    let tries = 0;
    void domDialogs.form('Settings', parts, {
      tabs: true,
      validate: () => (tries++ === 0 ? { message: 'Git storage: no such folder', field: 'git' } : null),
    });
    ok();
    expect(shown()).toEqual(['git']);
    expect(tabs()[1]!.classList.contains('invalid')).toBe(true);
    expect(dialog().querySelector('.la-dialog-error')!.textContent).toBe('Git storage: no such folder');
  });
});

describe('the choice dialog', () => {
  it('puts a filter over a long list — rows and the groups left empty hidden — and none over a short one', async () => {
    const short = domDialogs.choose('Viewpoint', [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]);
    expect(dialog().querySelector('.la-choice-filter')).toBeNull();
    ok();
    expect(await short).toBe('a');
    document.querySelector('.la-dialog-backdrop')?.remove();

    const names = ['Actors', 'Applications', 'Business', 'Data', 'Devices', 'Goals', 'Motivation', 'Nodes', 'Roles', 'Strategy', 'Views'];
    const answer = domDialogs.choose(
      'Move to folder',
      names.map((name, i) => ({ value: name, label: name, group: i < 3 ? 'First' : 'Rest', ...(name === 'Roles' ? { detail: 'in Business' } : {}) })),
      'Views',
    );
    const filter = dialog().querySelector<HTMLInputElement>('.la-choice-filter')!;
    const shown = () => [...dialog().querySelectorAll<HTMLElement>('.la-choice')].filter((r) => !r.hidden).map((r) => r.dataset.value);
    const groups = () => [...dialog().querySelectorAll<HTMLElement>('.la-choice-group')].filter((g) => !g.hidden).map((g) => g.textContent);
    filter.value = 'bus';
    filter.dispatchEvent(new Event('input'));
    // By name, or by what is said under it.
    expect(shown()).toEqual(['Business', 'Roles']);
    expect(groups()).toEqual(['First', 'Rest']);
    // Every word, in the name or under it: a folder by its path.
    filter.value = 'busi  ro';
    filter.dispatchEvent(new Event('input'));
    expect(shown()).toEqual(['Roles']);
    filter.value = 'dev';
    filter.dispatchEvent(new Event('input'));
    expect(shown()).toEqual(['Devices']);
    expect(groups()).toEqual(['Rest']);
    filter.value = '';
    filter.dispatchEvent(new Event('input'));
    expect(shown()).toHaveLength(names.length);
    ok();
    expect(await answer).toBe('Views');
  });
});

describe('the dialog that offers answers', () => {
  const sentences = ['The room was replaced on the server.', 'Your changes are still in this window.'];
  const answers: DialogAnswer[] = [
    { value: 'save', label: 'Save a copy…', primary: true },
    { value: 'create', label: 'Create a new room' },
    { value: 'join', label: 'Join the room again' },
  ];
  const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>('.la-dialog-footer .la-button')];
  const enterOn = (target: EventTarget) => {
    const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    target.dispatchEvent(key);
    return key;
  };

  it('shows each sentence in a paragraph of its own, and a button for each answer after Close', async () => {
    const answered = domDialogs.ask('Left the room', sentences, answers);
    expect(dialog().classList.contains('la-dialog-ask')).toBe(true);
    expect(dialog().getAttribute('aria-label')).toBe('Left the room');
    expect([...dialog().querySelectorAll('.la-dialog-body p')].map((p) => p.textContent)).toEqual(sentences);
    expect(buttons().map((button) => button.textContent)).toEqual(['Close', 'Save a copy…', 'Create a new room', 'Join the room again']);
    // The primary answer has the focus when the dialog opens.
    expect(document.activeElement).toBe(buttons()[1]);
    buttons()[3]!.click();
    expect(await answered).toBe('join');
    expect(document.querySelector('.la-dialog')).toBeNull();
  });

  it('gives no answer when it is closed, with its button or with Esc', async () => {
    const closed = domDialogs.ask('Left the room', sentences, answers);
    buttons()[0]!.click();
    expect(await closed).toBeNull();

    const escaped = domDialogs.ask('Left the room', sentences, answers);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await escaped).toBeNull();
  });

  it('gives the primary answer on Enter, and leaves Enter to another answer that has the focus', async () => {
    const primary = domDialogs.ask('Left the room', sentences, answers);
    expect(enterOn(buttons()[1]!).defaultPrevented).toBe(true);
    expect(await primary).toBe('save');

    // The browser presses the button that has the focus, so the dialog must not take the key for its primary answer.
    const other = domDialogs.ask('Left the room', sentences, answers);
    expect(enterOn(buttons()[2]!).defaultPrevented).toBe(false);
    expect(document.querySelector('.la-dialog')).not.toBeNull();
    buttons()[2]!.click();
    expect(await other).toBe('create');
  });
});

describe('the prompt dialog', () => {
  const sentences = ['Whoever has the address can read the model.', 'See https://example.org/rooms.'];
  const field = () => dialog().querySelector<HTMLInputElement>('input')!;
  const enterOn = (target: HTMLElement) => {
    const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    target.focus();
    target.dispatchEvent(key);
    return key;
  };

  it('asks for one line of text, with what to read before answering above the field', async () => {
    const plain = domDialogs.prompt('Share this model', 'Room name', 'Shop');
    expect(dialog().querySelectorAll('p')).toHaveLength(0);
    expect(field().hasAttribute('aria-describedby')).toBe(false);
    ok();
    expect(await plain).toBe('Shop');

    const answered = domDialogs.prompt('Share this model', 'Room name', 'Shop', { sentences });
    const body = dialog().querySelector('.la-dialog-body')!;
    expect([...body.querySelectorAll('p, label, input')].map((part) => part.textContent)).toEqual([...sentences, 'Room name', '']);
    const link = body.querySelector('a')!;
    expect([link.textContent, link.getAttribute('href'), link.target]).toEqual(['https://example.org/rooms', 'https://example.org/rooms', '_blank']);
    // The field has the focus, and a screen reader reads the sentences with it.
    await Promise.resolve();
    expect(document.activeElement).toBe(field());
    expect(document.getElementById(field().getAttribute('aria-describedby')!)?.textContent).toBe(sentences.join(''));
    field().value = ' Web shop ';
    enterOn(field());
    expect(await answered).toBe('Web shop');
  });

  it('leaves Enter to a link that has the focus, so that reading about the question does not answer it', async () => {
    const answered = domDialogs.prompt('Share this model', 'Room name', 'Shop', { sentences });
    expect(enterOn(dialog().querySelector('a')!).defaultPrevented).toBe(false);
    expect(document.querySelector('.la-dialog')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await answered).toBeNull();
  });
});

describe('the confirm dialog', () => {
  it('leaves Enter to Cancel when Cancel has the focus, and confirms on Enter anywhere else', async () => {
    const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>('.la-dialog-footer .la-button')];
    const cancelled = domDialogs.confirm('Leave the room', 'Your last changes have not reached the room.', { confirmLabel: 'Leave the room' });
    const onCancel = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    buttons()[0]!.dispatchEvent(onCancel);
    expect(onCancel.defaultPrevented).toBe(false);
    expect(document.querySelector('.la-dialog')).not.toBeNull();
    buttons()[0]!.click();
    expect(await cancelled).toBe(false);

    const confirmed = domDialogs.confirm('Leave the room', 'Your last changes have not reached the room.', { confirmLabel: 'Leave the room' });
    dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(await confirmed).toBe(true);
  });
});

describe('the details dialog (About, the keyboard shortcuts)', () => {
  const blocks: DetailBlock[] = [
    { kind: 'header', image: 'favicon.svg', title: 'la-gram', subtitle: 'Semantic Modeller for Enterprise and IT Architecture', note: 'Version 0.1.0' },
    { kind: 'heading', text: 'Licence' },
    { kind: 'text', text: 'Apache License 2.0.' },
    { kind: 'links', links: [{ label: 'Source code', href: 'https://example.org/la-gram' }] },
    { kind: 'rows', keys: true, rows: [['Ctrl+Y / Ctrl+Shift+Z', 'Redo']] },
  ];

  it('shows each part: the header, headings, text, links opened apart, keys as keys', async () => {
    const closed = domDialogs.details!('About la-gram', blocks);
    expect(dialog().classList.contains('la-dialog-details')).toBe(true);
    expect(dialog().querySelector('.la-details-header img')?.getAttribute('src')).toBe('favicon.svg');
    expect(dialog().querySelector('.la-details-title')?.textContent).toBe('la-gram');
    expect(dialog().querySelector('.la-details-note')?.textContent).toBe('Version 0.1.0');
    expect(dialog().querySelector('.la-details-heading')?.textContent).toBe('Licence');
    const link = dialog().querySelector<HTMLAnchorElement>('.la-details-links a')!;
    expect([link.textContent, link.getAttribute('href'), link.target, link.rel]).toEqual([
      'Source code',
      'https://example.org/la-gram',
      '_blank',
      'noopener noreferrer',
    ]);
    const keys = [...dialog().querySelectorAll('.la-details-rows.keys kbd')].map((k) => k.textContent);
    expect(keys).toEqual(['Ctrl+Y', 'Ctrl+Shift+Z']);
    expect(dialog().querySelector('.la-details-rows td:first-child')?.textContent).toBe('Ctrl+Y or Ctrl+Shift+Z');
    ok();
    await closed;
    expect(document.querySelector('.la-dialog')).toBeNull();
  });

  it('makes links of the web addresses in a paragraph only where it is asked to', async () => {
    const text = 'See https://example.org/rooms.';
    const closed = domDialogs.details!('Room details', [
      { kind: 'text', text },
      { kind: 'text', text, links: true },
    ]);
    const paragraphs = [...dialog().querySelectorAll('.la-details-text')];
    expect(paragraphs.map((p) => p.textContent)).toEqual([text, text]);
    expect(paragraphs.map((p) => [...p.querySelectorAll('a')].map((a) => a.getAttribute('href')))).toEqual([[], ['https://example.org/rooms']]);
    ok();
    await closed;
  });

  it('copies its text with the copy button, and stays open', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const closed = domDialogs.details!('About la-gram', blocks, { copy: { label: 'Copy version info', text: 'la-gram 0.1.0' } });
    const copy = [...dialog().querySelectorAll<HTMLButtonElement>('.la-button')].find((b) => b.textContent === 'Copy version info')!;
    copy.click();
    expect(writeText).toHaveBeenCalledWith('la-gram 0.1.0');
    expect(document.querySelector('.la-dialog')).not.toBeNull();
    await vi.waitFor(() => expect(document.querySelector('.la-toast-text')?.textContent).toBe('Copied'));
    ok();
    await closed;
    document.querySelector('.la-toasts')?.remove();
  });

  it('shows the text itself, and does not say that it is copied, where the page cannot write to the clipboard', async () => {
    const address = 'https://la-gram.example/?room=abcdefghijklmnopqrstuvwxyz';
    const press = () => [...dialog().querySelectorAll<HTMLButtonElement>('.la-button')].find((b) => b.textContent === 'Copy address')!.click();
    const messages = () => [...document.querySelectorAll('.la-toast-text')].map((toast) => toast.textContent);
    const closed = domDialogs.details!('Room details', blocks, { copy: { label: 'Copy address', text: address } });
    try {
      // A page that is not served over HTTPS has no clipboard.
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      press();
      await vi.waitFor(() => expect(messages()).toEqual([address]));

      const refuse = vi.fn(() => Promise.reject(new Error('The browser refused.')));
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: refuse }, configurable: true });
      press();
      await vi.waitFor(() => expect(messages()).toEqual([address, address]));
      expect(refuse).toHaveBeenCalledWith(address);
    } finally {
      ok();
      await closed;
      document.querySelector('.la-toasts')?.remove();
    }
  });

  it('reads as lines of text where a dialog shows no parts', () => {
    expect(detailLines(blocks)).toEqual([
      'la-gram',
      'Semantic Modeller for Enterprise and IT Architecture',
      'Version 0.1.0',
      '',
      'Licence',
      'Apache License 2.0.',
      'Source code: https://example.org/la-gram',
      'Ctrl+Y / Ctrl+Shift+Z  Redo',
    ]);
  });
});

describe('the toast', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.querySelector('.la-toasts')?.remove();
  });
  const toasts = () => [...document.querySelectorAll<HTMLElement>('.la-toast')];

  it('goes by itself after a few seconds; kept until its × closes it, `sticky` (Req 18.31)', () => {
    vi.useFakeTimers();
    domDialogs.toast('Saved shop.trig');
    domDialogs.toast('Committed abc12345 to acme/arch · main · models/shop.ttl', 'info', { sticky: true });
    expect(toasts().map((t) => t.classList.contains('sticky'))).toEqual([false, true]);
    vi.advanceTimersByTime(60_000);
    expect(toasts()).toHaveLength(1);
    const close = toasts()[0].querySelector<HTMLButtonElement>('.la-toast-close')!;
    expect(close.getAttribute('aria-label')).toBe('Close message');
    close.click();
    expect(toasts()).toHaveLength(0);
  });

  it('web addresses are links, opened on their own; trailing punctuation and markup stay text', () => {
    domDialogs.toast('Committed abc12345 — https://github.com/acme/arch/commit/abc12345. See <b>it</b>, or ftp://x.', 'info', { sticky: true });
    const [toast] = toasts();
    const links = [...toast.querySelectorAll('a')];
    expect(links.map((a) => [a.getAttribute('href'), a.target, a.rel])).toEqual([
      ['https://github.com/acme/arch/commit/abc12345', '_blank', 'noopener noreferrer'],
    ]);
    expect(toast.querySelector('b')).toBeNull();
    expect(toast.querySelector('.la-toast-text')!.textContent).toBe('Committed abc12345 — https://github.com/acme/arch/commit/abc12345. See <b>it</b>, or ftp://x.');
  });

  it('the wheel over a message scrolls the stack of messages, and leaves the zoom with Ctrl to the browser (Req 11.15)', () => {
    domDialogs.toast('Imported 3 elements, 2 relationships, 1 view.', 'info', { sticky: true });
    const stack = document.querySelector<HTMLElement>('.la-toasts')!;
    /** Turns the wheel over the message. Returns where the stack is then, and whether the browser may still act on the event. */
    const turn = (init: WheelEventInit) => {
      stack.scrollTop = 100;
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
      toasts()[0].dispatchEvent(event);
      return { top: stack.scrollTop, browserActs: !event.defaultPrevented };
    };
    expect(turn({ deltaY: -60 })).toEqual({ top: 40, browserActs: false });
    expect(turn({ deltaY: 25 })).toEqual({ top: 125, browserActs: false });
    expect(turn({ deltaY: -60, ctrlKey: true })).toEqual({ top: 100, browserActs: true });
    // Three lines, as Firefox can report a turn of the wheel. The browser knows how tall a line is.
    expect(turn({ deltaY: -3, deltaMode: WheelEvent.DOM_DELTA_LINE })).toEqual({ top: 100, browserActs: true });
  });
});
