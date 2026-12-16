// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import type { PropertySuggestion, ResolvedProperty } from '@linked.archi/kernel/model-manager/property-catalog.js';
import '../property-picker.js';
import { customKey, customNameOf, suggestionSentence, type PropertyPicker, type PropertyPickedDetail } from '../property-picker.js';

const M = 'https://example.org/archimate/1/';
const s = (iri: string, label: string, curie: string, group: PropertySuggestion['group'], groupLabel: string): PropertySuggestion => ({
  iri,
  label,
  curie,
  group,
  groupLabel,
});
const SUGGESTIONS = [
  s('https://meta.linked.archi/core#isAbstract', 'Is abstract', 'arch:isAbstract', 'type', 'For Business Actor'),
  s(`${M}owner`, 'Owner', 'm:owner', 'model', 'Used in this model'),
  s('http://www.w3.org/2004/02/skos/core#definition', 'Definition', 'skos:definition', 'documentation', 'Documentation'),
  s('https://meta.linked.archi/core#rationale', 'Rationale', 'arch:rationale', 'more', 'More'),
  s('https://meta.linked.archi/core#mentionedIn', 'Mentioned in', 'arch:mentionedIn', 'more', 'More'),
];
const resolve = (text: string): ResolvedProperty | undefined =>
  /^[a-z]+$/i.test(text) ? { iri: `${M}${text}`, curie: `m:${text}`, label: text[0].toUpperCase() + text.slice(1) } : undefined;

async function mount(suggestions: PropertySuggestion[] = SUGGESTIONS, typeLabel = '') {
  const picker = document.createElement('property-picker') as PropertyPicker;
  picker.suggest = () => suggestions;
  picker.typeLabel = typeLabel;
  picker.resolve = resolve;
  document.body.append(picker);
  await picker.updateComplete;
  const root = picker.shadowRoot!;
  const input = root.querySelector('input')!;
  const open = async () => {
    input.dispatchEvent(new Event('focus'));
    await picker.updateComplete;
  };
  const type = async (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await picker.updateComplete;
  };
  const key = async (k: string) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    await picker.updateComplete;
  };
  const groups = () => [...root.querySelectorAll('.group')].map((g) => g.textContent!.trim());
  const names = () => [...root.querySelectorAll('.option .name')].map((n) => n.textContent!.trim());
  return { picker, root, open, type, key, groups, names };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<property-picker>', () => {
  it('lists a custom property by its name and picks it by its key; a name typed is offered as one (the kernel’s KD-12)', async () => {
    const CUSTOM = 'https://schema.org/additionalProperty';
    const release: PropertySuggestion = { ...s(CUSTOM, 'Release', 'schema:additionalProperty', 'model', 'Used in this model'), customName: 'Release' };
    const { picker, root, open, type, key } = await mount([...SUGGESTIONS, release]);
    picker.resolve = (text) => ({ iri: CUSTOM, curie: 'schema:additionalProperty', label: text, customName: text });
    await open();
    const entry = root.querySelector<HTMLElement>(`.option[data-iri="${customKey('Release')}"]`)!;
    expect(entry.querySelector('.name')!.textContent!.trim()).toBe('Release');
    expect(entry.querySelector('.iri')!.textContent!.trim()).toBe('schema:additionalProperty');
    await type('Cost center (EUR)');
    const typed = root.querySelector<HTMLElement>('.option.new')!;
    expect(typed.querySelector('.name')!.getAttribute('data-prefix')).toBe('＋ Custom property: ');
    const picked: PropertyPickedDetail[] = [];
    picker.addEventListener('property-picked', (e) => picked.push((e as CustomEvent<PropertyPickedDetail>).detail));
    await key('Enter');
    expect(picked[0]!.iri).toBe(customKey('Cost center (EUR)'));
    expect(customNameOf(picked[0]!.iri)).toBe('Cost center (EUR)');
    expect(customNameOf(CUSTOM)).toBeUndefined();
  });

  it('says at the end of an entry’s line whether a shape requires it and how many of the type have it; in its tooltip, in words', async () => {
    const criticality: PropertySuggestion = {
      ...s('https://example.org/x#criticality', 'Criticality', 'x:criticality', 'type', 'For Business Actor'),
      required: true,
      usage: { count: 3, of: 4 },
      description: 'How much depends on it.',
    };
    const owner: PropertySuggestion = { ...s(`${M}owner`, 'Owner', 'm:owner', 'model', 'Used in this model'), usage: { count: 1, of: 4 } };
    const { root, open, names } = await mount([criticality, owner, SUGGESTIONS[0]!], 'Business Actor');
    await open();
    const rows = [...root.querySelectorAll('.option')];
    expect(rows.map((r) => r.querySelector('.note')?.textContent ?? null)).toEqual(['required · on 3 of 4', 'on 1 of 4', null]);
    // Not part of the name, which reads and searches as it did.
    expect(names()).toEqual(['Criticality', 'Owner', 'Is abstract']);
    expect(rows[0]!.getAttribute('title')).toBe(
      'https://example.org/x#criticality\n\nRequired: the metamodel\'s shape for Business Actor asks for a value. ' +
        '3 of the 4 of type Business Actor in this model have it.\n\nHow much depends on it.',
    );
    expect(rows[1]!.getAttribute('title')).toContain('1 of the 4 of type Business Actor in this model has it.');
  });

  it('marks a custom property the model defines, whether a concept has it or not (Req 3.44; the kernel’s KD-47)', async () => {
    const CUSTOM = 'https://schema.org/additionalProperty';
    const custom = (name: string, extra: Partial<PropertySuggestion>): PropertySuggestion => ({
      ...s(CUSTOM, name, 'schema:additionalProperty', 'model', 'Used in this model'),
      customName: name,
      ...extra,
    });
    const description = 'A custom property this model defines: a name and a value that no vocabulary declares.';
    const review = custom('Review date', { defined: true, description });
    const owner = custom('Owner', { defined: true, usage: { count: 1, of: 4 }, description: 'Who answers for it.' });
    const release = custom('Release', { usage: { count: 2, of: 4 } });
    const { root, open, names } = await mount([review, owner, release], 'Application Component');
    await open();
    const rows = [...root.querySelectorAll('.option')];
    expect(names()).toEqual(['Review date', 'Owner', 'Release']);
    expect(rows.map((r) => r.querySelector('.note')?.textContent ?? null)).toEqual([
      'defined by this model',
      'defined by this model · on 1 of 4',
      'on 2 of 4',
    ]);
    // The tooltip says what the definition says of itself, or the catalog's words for one that says nothing.
    expect(rows[0]!.getAttribute('title')).toContain(description);
    expect(rows[1]!.getAttribute('title')).toContain('Who answers for it.');
  });

  it('lists the groups with the name first and the prefixed IRI under it, More folded', async () => {
    const { root, open, groups, names } = await mount();
    await open();
    expect(groups()).toEqual(['For Business Actor', 'Used in this model', 'Documentation', 'More (2) ▸']);
    expect(names()).toEqual(['Is abstract', 'Owner', 'Definition']);
    const first = root.querySelector('.option')!;
    expect(first.querySelector('.name')!.textContent).toBe('Is abstract');
    expect(first.querySelector('.iri')!.textContent).toBe('arch:isAbstract');

    (root.querySelector('.group.toggle') as HTMLElement).click();
    await (root.host as PropertyPicker).updateComplete;
    expect(names()).toEqual(['Is abstract', 'Owner', 'Definition', 'Rationale', 'Mentioned in']);
  });

  it('searches every group, More included, by name or prefixed IRI', async () => {
    const { open, type, names } = await mount();
    await open();
    // Matches first; the typed name itself last, as a new property.
    await type('ration');
    expect(names()).toEqual(['Rationale', 'Ration']);
    await type('skos:');
    expect(names()).toEqual(['Definition']);
  });

  it('offers typed text as a new property when it is not in the list', async () => {
    const { root, open, type, names } = await mount();
    await open();
    await type('budget');
    expect(names()).toEqual(['Budget']);
    expect(root.querySelector('.option.new .iri')!.textContent).toBe('m:budget');
    // Typing an existing one does not offer it twice.
    await type('owner');
    expect(names()).toEqual(['Owner']);
    expect(root.querySelector('.option.new')).toBeNull();
  });

  it('picks with the keyboard, reports it, and shows what was picked', async () => {
    const { picker, root, open, type, key } = await mount();
    const picked: PropertyPickedDetail[] = [];
    picker.addEventListener('property-picked', (e) => picked.push((e as CustomEvent<PropertyPickedDetail>).detail));
    await open();
    await type('o');
    await key('ArrowDown');
    await key('Enter');
    expect(picked).toHaveLength(1);
    expect(picker.value).toEqual(picked[0]);
    expect(root.querySelector('.list')).toBeNull();
    expect(root.querySelector('.chosen')!.textContent).toBe(picked[0].curie);
  });

  it('resolves typed text that was never picked, and clears', async () => {
    const { picker, open, type } = await mount();
    await open();
    await type('budget');
    expect(picker.value).toEqual({ iri: `${M}budget`, curie: 'm:budget', label: 'Budget' });
    picker.clear();
    await picker.updateComplete;
    expect(picker.value).toBeUndefined();
  });
});

describe('suggestionSentence', () => {
  const base = { iri: 'https://example.org/m/owner', label: 'Owner', curie: 'm:owner', group: 'model' as const, groupLabel: 'Used in this model' };
  it('names the type counted over: the concept’s, or the broader one the kernel counted over (its KD-14)', () => {
    expect(suggestionSentence({ ...base, usage: { count: 2, of: 3 } }, 'Application Component')).toBe(
      '2 of the 3 of type Application Component in this model have it.',
    );
    expect(suggestionSentence({ ...base, usage: { count: 1, of: 7, over: 'Application Component' } }, 'Microservice')).toBe(
      '1 of the 7 of type Application Component in this model has it.',
    );
  });
});
