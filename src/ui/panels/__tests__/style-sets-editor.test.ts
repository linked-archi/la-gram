// @vitest-environment jsdom
/**
 * File › Settings… › Styles' editor (`style-sets-editor.ts`, Req 3.39): the model's style sets as a grid of looks, a
 * column a presentation; a look opened with the Appearance tab's fields; sets and styles made, renamed and deleted —
 * all of it its value, for the host to write when the dialog is applied.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../style-sets-editor.js';
import type { StyleSetsEditor } from '../style-sets-editor.js';
import type { StyleSetEdit } from '@linked.archi/kernel/model-manager/style-sets.js';

const EXECUTIVE = 'https://example.org/contexts#Executive';
const DEVELOPER = 'https://example.org/contexts#Developer';
const SET = 'https://example.org/m/styleset/s1';
const STRATEGIC = `${SET}/style/strategic`;
const RETIRE = `${SET}/style/retire`;

const SETS: StyleSetEdit[] = [
  {
    iri: SET,
    name: 'Standard styles',
    styles: [
      { iri: STRATEGIC, name: 'Strategic', look: { fillColor: '#ffd600' }, contextLooks: { [EXECUTIVE]: { fillColor: '#d93025' } } },
      { iri: RETIRE, name: 'To retire', definition: 'What is planned to go', look: { borderStyle: 'DashedLine' } },
    ],
  },
];

afterEach(() => document.querySelectorAll('style-sets-editor').forEach((e) => e.remove()));

async function mount(configure: (editor: StyleSetsEditor) => void = () => {}) {
  const editor = document.createElement('style-sets-editor');
  editor.sets = SETS;
  editor.contexts = [
    { iri: EXECUTIVE, label: 'Executive / C-Level' },
    { iri: DEVELOPER, label: 'Developer / Engineering' },
  ];
  configure(editor);
  document.body.append(editor);
  await editor.updateComplete;
  const root = editor.shadowRoot!;
  const settle = () => editor.updateComplete;
  const cell = (style: number, context: string) =>
    root.querySelectorAll('.style-set')[0]!.querySelectorAll<HTMLButtonElement>(`.style-look[data-context="${context}"]`)[style]!;
  const field = (name: string) => root.querySelector<HTMLInputElement>(`.style-look-editor .appearance-field[data-field="${name}"] input`)!;
  const edited = () => JSON.parse(editor.value) as StyleSetEdit[];
  return { editor, root, settle, cell, field, edited };
}

describe('the model’s style sets, to edit', () => {
  it('a set a section: its name, then a row a style and a look a presentation — every presentation first — as given', async () => {
    const { root, cell, edited } = await mount();
    expect(root.querySelector<HTMLInputElement>('.set-name')!.value).toBe('Standard styles');
    expect([...root.querySelectorAll('.grid-head')].map((h) => h.textContent!.trim())).toEqual([
      'Style',
      'Every presentation',
      'Executive / C-Level',
      'Developer / Engineering',
    ]);
    expect([...root.querySelectorAll<HTMLInputElement>('.style-name')].map((n) => n.value)).toEqual(['Strategic', 'To retire']);
    // A look not given for a presentation is drawn faded, from the look for every one.
    expect(cell(0, EXECUTIVE).querySelector('.look-preview')!.hasAttribute('data-unset')).toBe(false);
    expect(cell(0, DEVELOPER).querySelector('.look-preview')!.getAttribute('data-unset')).toBe('true');
    expect(cell(0, DEVELOPER).getAttribute('title')).toBe('As for every presentation');
    // Untouched, its value is the sets as given.
    expect(edited()).toEqual(SETS);
  });

  it('a look opened with the Appearance tab’s fields; changed for a presentation, and taken back to every presentation’s', async () => {
    const { root, settle, cell, field, edited } = await mount();
    cell(0, DEVELOPER).click();
    await settle();
    expect(cell(0, DEVELOPER).getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('.style-look-editor-head strong')!.textContent).toBe('Strategic, for Developer / Engineering');
    // Its fields show what it is drawn with there: the look for every presentation.
    expect(field('fillColor').value).toBe('#ffd600');
    field('fillColor').value = '#1a73e8';
    field('fillColor').dispatchEvent(new Event('change'));
    await settle();
    expect(edited()[0]!.styles[0]!.contextLooks).toEqual({ [EXECUTIVE]: { fillColor: '#d93025' }, [DEVELOPER]: { fillColor: '#1a73e8' } });
    // Same as every presentation: its look there taken away.
    root.querySelector<HTMLButtonElement>('.look-same')!.click();
    await settle();
    expect(edited()[0]!.styles[0]!.contextLooks).toEqual({ [EXECUTIVE]: { fillColor: '#d93025' } });
    // For every presentation, a value taken back with its ×.
    cell(1, 'every').click();
    await settle();
    root.querySelector<HTMLButtonElement>('.style-look-editor .appearance-field[data-field="borderStyle"] .remove')!.click();
    await settle();
    expect(edited()[0]!.styles[1]!.look).toEqual({});
  });

  it('styles and sets made, renamed and deleted; a new one opened to give its look', async () => {
    const { root, settle, field, edited } = await mount();
    const name = root.querySelectorAll<HTMLInputElement>('.style-name')[1]!;
    name.value = 'Retiring';
    name.dispatchEvent(new Event('change'));
    root.querySelector<HTMLButtonElement>('.delete-style')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('.new-style')!.click();
    await settle();
    expect(root.querySelector('.style-look-editor-head strong')!.textContent).toBe('New style, for every presentation');
    field('fillColor').value = '#000000';
    field('fillColor').dispatchEvent(new Event('change'));
    root.querySelector<HTMLButtonElement>('.new-set')!.click();
    await settle();
    expect(edited()).toEqual([
      {
        iri: SET,
        name: 'Standard styles',
        styles: [
          { iri: RETIRE, name: 'Retiring', definition: 'What is planned to go', look: { borderStyle: 'DashedLine' } },
          { name: 'New style', look: { fillColor: '#000000' } },
        ],
      },
      { name: 'New style set', styles: [{ name: 'New style', look: {} }] },
    ]);
    root.querySelectorAll<HTMLButtonElement>('.delete-set')[0]!.click();
    await settle();
    expect(edited().map((set) => set.name)).toEqual(['New style set']);
  });

  it('opens at the style asked for; with no sets, says how to make one', async () => {
    const { root } = await mount((editor) => (editor.focusStyle = RETIRE));
    expect(root.querySelector('.style-look-editor-head strong')!.textContent).toBe('To retire, for every presentation');
    const empty = await mount((editor) => (editor.sets = []));
    expect(empty.root.querySelector('.empty')!.textContent).toContain('This model has no styles yet');
    empty.root.querySelector<HTMLButtonElement>('.new-set')!.click();
    await empty.settle();
    expect(empty.edited()).toEqual([{ name: 'Standard styles', styles: [{ name: 'New style', look: {} }] }]);
  });
});
