// @vitest-environment jsdom
/**
 * Typing in the property panel while the panel is drawn again (Req 3.54): after an edit, when a validation ends and, in
 * a room, when somebody else changes the model. The text goes, whole, to the property it was typed for.
 *
 * jsdom fires no `change` event of its own when the cursor leaves a field, so the tests fire it where a browser would.
 */
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { Parser } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import type { PropertySuggestion } from '@linked.archi/kernel/model-manager/property-catalog.js';
import type { AppearanceSelection } from '../../appearance-selection.js';
import { PropertyPanel, rowKeys, type PanelSection, type PropertyEditDetail, type PropertyEntry } from '../property-panel.js';

const EX = 'https://example.org/m/';
const SHOP = `${EX}shop`;
const TILL = `${EX}till`;
const VIEW = `${EX}view`;
const EXECUTIVE = 'https://example.org/contexts#Executive';
const DEVELOPER = 'https://example.org/contexts#Developer';
const PREF_LABEL = `${NAMESPACES.skos}prefLabel`;
const DEFINITION = `${NAMESPACES.skos}definition`;

const PREFIXES = `
  @prefix ex: <${EX}> .
  @prefix skos: <${NAMESPACES.skos}> .
  @prefix schema: <${NAMESPACES.schema}> .
`;

/** Two elements. The shop has a definition, two properties, one of them with two values, and a custom one. */
const MODEL = `
  ex:shop a ex:Component ;
    skos:prefLabel "Shop"@en ; skos:definition "Sells things."@en ;
    ex:owner "Ana" ; ex:tag "blue", "red" ;
    schema:additionalProperty <${SHOP}/property/note> .
  <${SHOP}/property/note> a schema:PropertyValue ; schema:name "Note" ; schema:value "First" .
  ex:till a ex:Component ; skos:prefLabel "Till"@en ; skos:definition "Takes payments."@en .
`;

afterEach(() => document.querySelectorAll('property-panel').forEach((panel) => panel.remove()));

const quads = (turtle: string) => new Parser().parse(PREFIXES + turtle) as unknown as Quad[];

/** A panel in the page that shows the shop, with the edits it asks for and what a person does in it. */
async function mount(tab: PanelSection, configure: (panel: PropertyPanel) => void = () => {}) {
  const store = await OxigraphRdfStore.create();
  store.addQuads(quads(MODEL));
  const panel = document.createElement('property-panel');
  panel.rdfStore = store;
  panel.selectedIri = SHOP;
  panel.selectedIris = [SHOP];
  panel.heading = { kind: 'Element', typeLabel: 'Component' };
  configure(panel);
  document.body.append(panel);
  panel.selectTab(tab);
  await panel.updateComplete;
  const root = panel.shadowRoot!;

  const edits: PropertyEditDetail[] = [];
  panel.addEventListener('property-edit', (e) => edits.push((e as CustomEvent<PropertyEditDetail>).detail));
  /** What else the panel asks for: the name of each event, and the values in its detail that a test looks at. */
  const asked: string[] = [];
  for (const name of ['property-add', 'property-set', 'property-rename']) {
    panel.addEventListener(name, (e) => {
      const { predicate, name: from, to, value } = (e as CustomEvent<Record<string, string>>).detail;
      asked.push(name === 'property-rename' ? `${name} ${from} ${to}` : `${name} ${predicate!.replace(EX, '')} ${value}`);
    });
  }

  /** Somebody else changes the model, and the panel is told, as the workbench does. */
  const changeModel = async ({ add = '', remove = '' }: { add?: string; remove?: string }) => {
    store.removeQuads(quads(remove));
    store.addQuads(quads(add));
    panel.storeChanged();
    panel.reload();
    await panel.updateComplete;
  };
  /** The fields of the list, each as its row's name and its value. */
  const rows = () =>
    [...root.querySelectorAll<HTMLElement>('.property-list > li')].flatMap((li) => {
      const field = li.querySelector<HTMLInputElement>('input.property-value, textarea.property-value');
      return field ? [`${nameOf(li)}: ${field.value}`] : [];
    });
  const nameOf = (li: Element) => (li as HTMLElement).dataset.key?.replace(EX, '').replace(/^\S*additionalProperty /, '') ?? li.querySelector('.field-name')!.textContent!.trim();
  /** The field whose value is `value` in the row named `name`. */
  const field = (name: string, value: string) =>
    [...root.querySelectorAll<HTMLInputElement>('.property-list > li .property-value')].find(
      (input) => input.value === value && nameOf(input.closest('li')!) === name,
    )!;
  /** The row with the cursor. */
  const cursor = () => {
    const active = root.activeElement as HTMLInputElement | null;
    return active ? `${nameOf(active.closest('li')!)}: ${active.value}` : undefined;
  };
  /** Types a text after what the field with the cursor holds. */
  const type = (text: string) => {
    const active = root.activeElement as HTMLInputElement;
    active.value += text;
    active.dispatchEvent(new Event('input', { bubbles: true }));
  };
  /** Waits until the panel is drawn after an event, which it is when the event is over. */
  const drawn = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await panel.updateComplete;
  };
  /** Leaves the field with the cursor as a browser does: `change`, for text typed in it, and then the cursor goes. */
  const leave = async () => {
    const active = root.activeElement as HTMLInputElement;
    active.dispatchEvent(new Event('change', { bubbles: true }));
    active.blur();
    await drawn();
  };
  return { panel, store, root, edits, asked, changeModel, rows, field, cursor, type, leave, drawn };
}

describe('text typed in the property panel while it is drawn again (Req 3.54)', () => {
  it('stays in its field when a validation ends, and is saved whole when the field is left', async () => {
    const { panel, field, cursor, type, leave, edits } = await mount('info');
    field('Definition', 'Sells things.').focus();
    type(' To customers');
    panel.findings = [];
    await panel.updateComplete;
    expect(cursor()).toBe('Definition: Sells things. To customers');
    type(' at the counter.');
    await leave();
    expect(edits).toEqual([
      {
        elementIri: SHOP,
        predicate: DEFINITION,
        value: 'Sells things. To customers at the counter.',
        language: 'en',
        previous: 'Sells things.',
        previousLanguage: 'en',
      },
    ]);
  });

  it('keeps its row while somebody else adds a property above it and removes its own, and the list follows afterwards', async () => {
    const { changeModel, rows, field, cursor, type, leave, edits } = await mount('properties');
    field('owner', 'Ana').focus();
    type(' Silva');
    await changeModel({ add: 'ex:shop ex:cost "12" .', remove: 'ex:shop ex:owner "Ana" .' });
    // Drawn as it was when the typing began, but for the text.
    expect(rows()).toEqual(['owner: Ana Silva', 'tag: blue', 'tag: red', 'Note: First']);
    expect(cursor()).toBe('owner: Ana Silva');
    await leave();
    expect(edits.map((d) => [d.predicate, d.value, d.previous])).toEqual([[`${EX}owner`, 'Ana Silva', 'Ana']]);
    // Nobody has written the edit here, so the list is the model as the other person left it.
    expect(rows()).toEqual(['cost: 12', 'tag: blue', 'tag: red', 'Note: First']);
  });

  it('is read again when the field is left without a change', async () => {
    const { changeModel, rows, field, type, edits, drawn } = await mount('properties');
    const owner = field('owner', 'Ana');
    owner.focus();
    type('s');
    await changeModel({ add: 'ex:shop ex:owner "Bo" .', remove: 'ex:shop ex:owner "Ana" .' });
    // Deleted again: the browser fires no `change`.
    owner.value = 'Ana';
    owner.dispatchEvent(new Event('input', { bubbles: true }));
    owner.blur();
    await drawn();
    expect(rows()[0]).toBe('owner: Bo');
    expect(edits).toEqual([]);
  });

  it('is not lost when the same concept is selected again, as a redrawn canvas does', async () => {
    const { panel, cursor, field, type } = await mount('info');
    field('Name', 'Shop').focus();
    type(' floor');
    panel.selectedIri = '';
    panel.selectedIri = SHOP;
    panel.selectedIris = [SHOP];
    await panel.updateComplete;
    expect(cursor()).toBe('Name: Shop floor');
  });

  it('is never saved to another concept: selecting one throws it away, and takes the cursor out of the field', async () => {
    const { panel, root, rows, field, type, edits } = await mount('info');
    const definition = field('Definition', 'Sells things.');
    definition.focus();
    type(' To customers');
    // A browser fires `change` as the cursor leaves the field.
    definition.addEventListener('blur', () => definition.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
    panel.selectedIri = TILL;
    panel.selectedIris = [TILL];
    await panel.updateComplete;
    expect(rows()).toEqual(['Name: Till', 'Definition: Takes payments.']);
    expect(root.activeElement).toBeNull();
    expect(edits).toEqual([]);
  });

  it('is never saved to a concept that joins the selection, and is kept when one leaves it', async () => {
    const joined = await mount('info');
    joined.field('Name', 'Shop').focus();
    joined.type(' floor');
    joined.panel.selectedIris = [SHOP, TILL];
    await joined.panel.updateComplete;
    expect(joined.root.activeElement).toBeNull();
    expect(joined.rows()[0]).toBe('Name: Shop');
    expect(joined.edits).toEqual([]);

    const left = await mount('info', (panel) => (panel.selectedIris = [SHOP, TILL, VIEW]));
    left.field('Name', 'Shop').focus();
    left.type(' floor');
    left.panel.selectedIris = [SHOP, TILL];
    await left.panel.updateComplete;
    expect(left.cursor()).toBe('Name: Shop floor');
  });
});

describe('text typed where a property is added, set or named, while the panel is drawn again (Req 3.54)', () => {
  const suggestion = (name: string): PropertySuggestion => ({ iri: EX + name, label: name, curie: `ex:${name}`, group: 'type', groupLabel: 'For Component' });
  /** The shop's Properties tab with suggestions; `offered` are the ones that the catalog has, in its order. */
  async function mountSuggestions() {
    const offered = [suggestion('team'), suggestion('zone')];
    const mounted = await mount('properties', (panel) => {
      panel.catalog = { suggest: () => [...offered], resolve: () => undefined };
    });
    const { root } = mounted;
    const row = (name: string) => root.querySelector(`.suggested-row[data-key="${EX}${name}"]`)!;
    const suggested = () => [...root.querySelectorAll<HTMLElement>('.suggested-row')].map((li) => li.dataset.key!.replace(EX, ''));
    const value = (name: string) => row(name).querySelector<HTMLInputElement>('.suggested-value')!;
    return { ...mounted, offered, suggested, value, language: (name: string) => row(name).querySelector<HTMLInputElement>('.suggested-language')! };
  }

  it('stays in a suggestion when somebody else adds that property, and is added as a second value', async () => {
    const { root, asked, changeModel, suggested, value, type, leave } = await mountSuggestions();
    value('team').focus();
    type('Sa');
    await changeModel({ add: 'ex:shop ex:team "Support" .' });
    expect(suggested()).toEqual(['team', 'zone']);
    expect(root.activeElement).toBe(value('team'));
    type('les');
    expect(asked).toEqual([]);
    await leave();
    expect(asked).toEqual(['property-add team Sales']);
    expect(suggested()).toEqual(['zone']);
  });

  it('stays in a suggestion when the suggestions change their order, or this one goes', async () => {
    const { root, asked, offered, changeModel, suggested, value, type, leave } = await mountSuggestions();
    const team = value('team');
    team.focus();
    type('Sa');
    offered.reverse();
    await changeModel({ add: 'ex:till ex:zone "North" .' });
    offered.pop();
    await changeModel({ remove: 'ex:till ex:zone "North" .' });
    expect(root.activeElement).toBe(team);
    type('les');
    await leave();
    expect(asked).toEqual(['property-add team Sales']);
    expect(suggested()).toEqual(['zone']);
  });

  it('stays in a suggestion while its language is chosen, and is added after that', async () => {
    const { asked, changeModel, value, language, type, leave } = await mountSuggestions();
    value('team').focus();
    type('Verkoop');
    language('team').focus();
    await changeModel({ add: 'ex:shop ex:team "Support" .' });
    expect(value('team').value).toBe('Verkoop');
    language('team').value = '';
    type('nl');
    expect(asked).toEqual([]);
    await leave();
    expect(asked).toEqual(['property-add team Verkoop']);
  });

  it('is not added when only the window loses the focus', async () => {
    const { asked, value, type, leave } = await mountSuggestions();
    value('team').focus();
    type('Sa');
    value('team').dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    expect(asked).toEqual([]);
    type('les');
    await leave();
    expect(asked).toEqual(['property-add team Sales']);
  });

  it('is not there for another element with the same suggestion', async () => {
    const { panel, root, asked, value, type } = await mountSuggestions();
    value('team').focus();
    type('Sales');
    panel.selectedIri = TILL;
    panel.selectedIris = [TILL];
    await panel.updateComplete;
    expect(value('team').value).toBe('');
    expect(root.activeElement).toBeNull();
    expect(asked).toEqual([]);
  });

  it('is followed by the cursor in the next suggestion, unless somebody has clicked into another field', async () => {
    const { panel, root, store, value, field, type, leave, drawn } = await mountSuggestions();
    panel.addEventListener('property-add', () => {
      store.addQuads(quads('ex:shop ex:team "Sales" .'));
      panel.reload();
    });
    value('team').focus();
    type('Sales');
    await leave();
    await drawn();
    expect(root.activeElement).toBe(value('zone'));

    type('North');
    const owner = field('owner', 'Ana');
    owner.focus();
    await drawn();
    await drawn();
    expect(root.activeElement).toBe(owner);
    // Nor does it come back from another part of the page.
    const elsewhere = document.body.appendChild(document.createElement('input'));
    onTestFinished(() => elsewhere.remove());
    value('zone').focus();
    type('South');
    elsewhere.focus();
    await drawn();
    await drawn();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('stays in the row that adds a value when somebody else deletes the property', async () => {
    const { panel, root, asked, rows, changeModel, type, drawn } = await mount('properties');
    root.querySelector<HTMLButtonElement>(`li[data-key="${EX}owner"] .add-another`)!.click();
    await panel.updateComplete;
    const value = root.querySelector<HTMLInputElement>('.add-value-row .new-value')!;
    value.focus();
    type('Cl');
    await changeModel({ remove: 'ex:shop ex:owner "Ana" .' });
    expect(root.activeElement).toBe(value);
    type('eo');
    // The cursor goes on to the language, which belongs to the row as well.
    root.querySelector<HTMLInputElement>('.add-value-row .new-language')!.focus();
    await changeModel({ add: 'ex:shop ex:zone "North" .' });
    expect(value.isConnected).toBe(true);
    value.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(asked).toEqual(['property-add owner Cleo']);
    await drawn();
    // Nobody has written the value here, so the list is the model as the other person left it.
    expect(rows()).toEqual(['tag: blue', 'tag: red', 'zone: North', 'Note: First']);
  });

  it('stays in the field of a property that differs when somebody else makes it the same on all', async () => {
    const { root, asked, changeModel, type, leave } = await mount('properties', (panel) => (panel.selectedIris = [SHOP, TILL]));
    await changeModel({ add: 'ex:till ex:owner "Bo" .' });
    const owner = root.querySelector<HTMLInputElement>(`.differing-row[data-key="${EX}owner"] input`)!;
    owner.focus();
    type('Cl');
    await changeModel({ remove: 'ex:till ex:owner "Bo" .', add: 'ex:till ex:owner "Ana" .' });
    expect(root.activeElement).toBe(owner);
    type('eo');
    await leave();
    expect(asked).toEqual(['property-set owner Cleo']);
    expect(root.querySelector(`.differing-row[data-key="${EX}owner"]`)).toBeNull();
  });

  it('is not left in the field of a property that differs when another element joins the selection', async () => {
    const { panel, root, asked, type } = await mount('properties', (p) => (p.selectedIris = [SHOP, TILL]));
    const owner = root.querySelector<HTMLInputElement>(`.differing-row[data-key="${EX}owner"] input`)!;
    owner.focus();
    type('Cleo');
    panel.selectedIris = [SHOP, TILL, VIEW];
    await panel.updateComplete;
    expect(owner.placeholder).toBe('Differs: on 1 of 3');
    expect(owner.value).toBe('');
    expect(asked).toEqual([]);
  });

  it('stays in the new name of a custom property while it is chosen where to rename it', async () => {
    const { panel, root, asked, changeModel, type, leave } = await mount('properties');
    await changeModel({ add: `ex:till schema:additionalProperty <${TILL}/property/note> . <${TILL}/property/note> a schema:PropertyValue ; schema:name "Note" ; schema:value "Second" .` });
    [...root.querySelectorAll('.property-list > li')].at(-1)!.querySelector<HTMLButtonElement>('.field-name')!.click();
    await panel.updateComplete;
    const name = root.querySelector<HTMLInputElement>('.rename-custom')!;
    name.focus();
    name.value = '';
    type('Remark');
    name.dispatchEvent(new Event('change', { bubbles: true }));
    root.querySelector<HTMLInputElement>('.rename-scope input[value="everywhere"]')!.focus();
    await changeModel({ remove: `ex:shop schema:additionalProperty <${SHOP}/property/note> .` });
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Remark');
    await leave();
    expect(asked).toEqual(['property-rename Note Remark']);
  });

  it('stays in the new name of a custom property when somebody else changes the property and those around it', async () => {
    const { panel, store, root, asked, rows, changeModel, type, drawn } = await mount('properties');
    const note = `ex:shop schema:additionalProperty <${SHOP}/property/note> .`;
    const row = [...root.querySelectorAll('.property-list > li')].at(-1)!;
    row.querySelector<HTMLButtonElement>('.field-name')!.click();
    await panel.updateComplete;
    const name = root.querySelector<HTMLInputElement>('.rename-custom')!;
    name.focus();
    name.value = '';
    type('Re');
    await changeModel({ add: 'ex:shop ex:zone "North" .', remove: 'ex:shop ex:tag "blue" .' });
    await changeModel({ remove: note });
    await changeModel({ add: note });
    expect(root.activeElement).toBe(name);
    type('mark');
    panel.addEventListener('property-rename', () => {
      store.removeQuads(quads(`<${SHOP}/property/note> schema:name "Note" .`));
      store.addQuads(quads(`<${SHOP}/property/note> schema:name "Remark" .`));
      panel.reload();
    });
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await drawn();
    expect(asked).toEqual(['property-rename Note Remark']);
    expect(rows()).toEqual(['owner: Ana', 'tag: red', 'zone: North', 'Remark: First']);
    // Its row is the same one, so the name can be typed on.
    expect(root.activeElement).toBe(name);
    expect(name.value).toBe('Remark');
  });

  it.each([
    ['Esc in the new name of a custom property', '.field-name', '.rename-custom', 'Escape', 'Note'],
    ['Enter in a name that is empty', '.field-name', '.rename-custom', 'Enter', 'Note'],
    ['Esc in the row that adds a value', '.add-another', '.add-value-row .new-value', 'Escape', undefined],
    ['Esc in the row that adds a property', '.add-property', '.add-row .new-value', 'Escape', undefined],
  ])('is given up with %s, and the list then follows the model', async (_name, button, field, key, left) => {
    const { panel, root, asked, rows, changeModel, type, drawn } = await mount('properties');
    [...root.querySelectorAll<HTMLButtonElement>(button)].at(-1)!.click();
    await panel.updateComplete;
    const input = root.querySelector<HTMLInputElement>(field)!;
    input.focus();
    type('s');
    if (key === 'Enter') input.value = '';
    await changeModel({ add: 'ex:shop ex:zone "North" .' });
    expect(rows()).not.toContain('zone: North');
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await drawn();
    expect(rows()).toContain('zone: North');
    expect(input.isConnected ? input.value : undefined).toBe(left);
    expect(asked).toEqual([]);
  });
});

describe('the cursor in a field where nothing is typed yet (Req 3.54)', () => {
  it('stays in its property when somebody else adds one above it, and when that one goes again', async () => {
    const { changeModel, rows, field, cursor } = await mount('properties');
    field('Note', 'First').focus();
    await changeModel({ add: 'ex:shop ex:cost "12" ; ex:budget "99" .' });
    expect(rows()).toEqual(['budget: 99', 'cost: 12', 'owner: Ana', 'tag: blue', 'tag: red', 'Note: First']);
    expect(cursor()).toBe('Note: First');
    await changeModel({ remove: 'ex:shop ex:budget "99" .' });
    expect(cursor()).toBe('Note: First');
  });

  it('stays in its value when the property gets another one above it, also when it is its second', async () => {
    const { changeModel, rows, field, cursor } = await mount('properties');
    field('tag', 'red').focus();
    await changeModel({ add: 'ex:shop ex:tag "amber" .' });
    expect(rows().slice(1, 4)).toEqual(['tag: amber', 'tag: blue', 'tag: red']);
    expect(cursor()).toBe('tag: red');

    field('owner', 'Ana').focus();
    await changeModel({ add: 'ex:shop ex:owner "Al" .' });
    expect(rows().slice(0, 2)).toEqual(['owner: Al', 'owner: Ana']);
    expect(cursor()).toBe('owner: Ana');
  });

  it('stays in its field when somebody else changes the value, which the field then shows', async () => {
    const { changeModel, field, cursor } = await mount('properties');
    field('owner', 'Ana').focus();
    await changeModel({ remove: 'ex:shop ex:owner "Ana" .', add: 'ex:shop ex:owner "Bo" .' });
    expect(cursor()).toBe('owner: Bo');
  });

  it('is in the next value after an edit that moves the value before it down the list', async () => {
    const { root, store, panel, field, cursor, type } = await mount('properties');
    panel.addEventListener('property-edit', (e) => {
      const { predicate, value, previous } = (e as CustomEvent<PropertyEditDetail>).detail;
      store.removeQuads(quads(`ex:shop <${predicate}> "${previous}" .`));
      store.addQuads(quads(`ex:shop <${predicate}> "${value}" .`));
    });
    const [blue, red] = [field('tag', 'blue'), field('tag', 'red')];
    blue.focus();
    blue.value = '';
    type('teal');
    // Tab: the browser fires `change`, and puts the cursor in the next field.
    blue.dispatchEvent(new Event('change', { bubbles: true }));
    red.focus();
    await panel.updateComplete;
    expect([...root.querySelectorAll<HTMLInputElement>('li[data-key$="tag"] .property-value')].map((input) => input.value)).toEqual(['red', 'teal']);
    expect(cursor()).toBe('tag: red');
  });

  it.each([
    ['blue', 'red', 'azure', ['azure', 'blue']],
    ['red', 'blue', 'violet', ['red', 'violet']],
  ])('stays in the value %s when somebody else changes %s to %s, which changes their order', async (mine, other, now, order) => {
    const { root, changeModel, field, cursor } = await mount('properties');
    const input = field('tag', mine);
    input.focus();
    await changeModel({ remove: `ex:shop ex:tag "${other}" .`, add: `ex:shop ex:tag "${now}" .` });
    expect([...root.querySelectorAll<HTMLInputElement>('li[data-key$="tag"] .property-value')].map((one) => one.value)).toEqual(order);
    expect(cursor()).toBe(`tag: ${mine}`);
    expect(root.activeElement).toBe(input);
  });

  it('stays in the row that adds a value, with the text typed there, when somebody else adds a property and a value', async () => {
    const { root, panel, changeModel } = await mount('properties');
    const rowOf = (key: string) => root.querySelector(`li[data-key="${EX}${key}"]`)!;
    rowOf('owner').querySelector<HTMLButtonElement>('.add-another')!.click();
    await panel.updateComplete;
    const value = root.querySelector<HTMLInputElement>('.add-value-row .new-value')!;
    value.focus();
    value.value = 'Cleo';
    value.dispatchEvent(new Event('input', { bubbles: true }));
    await changeModel({ add: 'ex:shop ex:cost "12" ; ex:owner "Al" .' });
    expect(root.querySelector('.add-value-row .new-value')).toBe(value);
    expect(root.activeElement).toBe(value);
    expect(value.value).toBe('Cleo');
  });

  it('stays in the name of its language when an edit puts another language’s name after it', async () => {
    const { store, panel, field, cursor, changeModel, type } = await mount('info');
    await changeModel({ add: 'ex:shop skos:prefLabel "Winkel"@nl .' });
    panel.addEventListener('property-edit', (e) => {
      const { value, previous, language } = (e as CustomEvent<PropertyEditDetail>).detail;
      store.removeQuads(quads(`ex:shop skos:prefLabel "${previous}"@${language} .`));
      store.addQuads(quads(`ex:shop skos:prefLabel "${value}"@${language} .`));
    });
    const [english, dutch] = [field('Name', 'Shop'), field('Name', 'Winkel')];
    english.focus();
    english.value = '';
    type('Your shop');
    english.dispatchEvent(new Event('change', { bubbles: true }));
    dutch.focus();
    await panel.updateComplete;
    expect(cursor()).toBe('Name: Winkel');
  });
});

describe('the fields that show how a thing is drawn and named, while they are typed in (Req 3.54)', () => {
  const placement = (iri: string): AppearanceSelection => ({
    targets: [{ iri, kind: 'element' }],
    scope: 'every',
    own: { fillColor: '#ffffb5' },
    defaults: { fillColor: '#ffffff', fontSize: 12 },
    fields: ['fillColor', 'fontName'],
    label: { shown: 'Shop', forEvery: '{name}', errors: [] },
    image: { position: 'Fill', canBeFigure: true, used: [] },
  });
  const contexts = [
    { iri: EXECUTIVE, label: 'Executive' },
    { iri: DEVELOPER, label: 'Developer' },
  ];

  const FIELDS: Array<[string, PanelSection, string, string]> = [
    ['the fill colour’s code', 'appearance', '[data-field="fillColor"] .colour-code', '#1a73'],
    ['the fill colour', 'appearance', '[data-field="fillColor"] input[type="color"]', '#1a73e8'],
    ['the fill’s opacity', 'appearance', '[data-field="fillOpacity"] input', '7'],
    ['the font', 'appearance', '.font-name', 'Ari'],
    ['the font size', 'appearance', 'input[aria-label="Font size"]', '7'],
    ['the label’s expression', 'label', '.label-expression', '{na'],
    ['the picture’s address', 'image', '.image-address', 'https://exam'],
    ['the element’s own picture for a presentation', 'image', `.context-picture[data-context="${EXECUTIVE}"] input`, 'https://exam'],
    ['the name for a presentation', 'info', `.context-name[data-context="${EXECUTIVE}"] input`, 'Outl'],
  ];

  it.each(FIELDS)('keeps what is typed in %s when somebody else changes the model', async (_name, tab, selector, text) => {
    const { panel, root, changeModel, type } = await mount(tab, (p) => {
      p.presentationContexts = contexts;
      p.appearance = placement(`${EX}node/shop`);
    });
    for (const fold of root.querySelectorAll('details')) fold.open = true;
    const input = root.querySelector<HTMLInputElement>(selector)!;
    input.focus();
    input.value = text;
    type('');
    // The workbench gives the panel the look as the model has it now.
    panel.appearance = placement(`${EX}node/shop`);
    await changeModel({ add: 'ex:till ex:owner "Bo" .' });
    expect(root.activeElement).toBe(input);
    expect(input.value).toBe(text);
  });

  const shop = placement(`${EX}node/shop`);
  const overlay = (name: string): AppearanceSelection => ({ ...shop, scope: 'overlay', overlay: { iri: `${EX}overlay/${name}`, name } });
  it.each<[string, AppearanceSelection, AppearanceSelection]>([
    ['another placement is selected', shop, placement(`${EX}node/till`)],
    ['its look for one presentation is edited now', { ...shop, context: EXECUTIVE }, { ...shop, context: EXECUTIVE, scope: 'context' }],
    ['another presentation is chosen', { ...shop, scope: 'context', context: EXECUTIVE }, { ...shop, scope: 'context', context: DEVELOPER }],
    ['its look on another overlay is edited now', overlay('First'), overlay('Second')],
  ])('throws away a colour that is being typed when %s', async (_name, before, now) => {
    const { panel, root, type } = await mount('appearance', (p) => (p.appearance = before));
    const changes: unknown[] = [];
    panel.addEventListener('appearance-change', (e) => changes.push((e as CustomEvent).detail));
    const code = root.querySelector<HTMLInputElement>('[data-field="fillColor"] .colour-code')!;
    code.focus();
    code.value = '';
    type('#1a73');
    code.addEventListener('blur', () => code.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
    panel.appearance = now;
    await panel.updateComplete;
    expect(root.activeElement).toBeNull();
    expect(code.value).toBe('#ffffb5');
    expect(changes).toEqual([]);
  });

  it('keeps a definition that is being typed when the look of the thing selected changes', async () => {
    const { panel, field, cursor, type } = await mount('info', (p) => (p.appearance = placement(`${EX}node/shop`)));
    field('Definition', 'Sells things.').focus();
    type(' To customers');
    panel.appearance = { ...placement(`${EX}node/shop`), scope: 'context', context: EXECUTIVE };
    await panel.updateComplete;
    expect(cursor()).toBe('Definition: Sells things. To customers');
  });
});

describe('the keys that keep a row in the page (Req 3.54)', () => {
  const row = (predicate: string, value: string, more: Partial<PropertyEntry> = {}): PropertyEntry => ({
    predicate,
    label: predicate,
    value,
    readonly: false,
    ...more,
  });
  const keysOf = (entries: PropertyEntry[], before: ReadonlyMap<PropertyEntry, symbol> = new Map()) => {
    const keys = rowKeys(entries, before);
    return { keys, list: entries.map((entry) => keys.get(entry)!) };
  };

  it('gives every row a key of its own', () => {
    const { list } = keysOf([row('name', 'Shop'), row('tag', 'red'), row('tag', 'blue'), row('tag', 'red')]);
    expect(new Set(list).size).toBe(4);
  });

  it('keeps the key of a value that is still there, wherever it is in the list now', () => {
    const before = keysOf([row('owner', 'Ana'), row('tag', 'blue'), row('tag', 'red')]);
    const after = keysOf([row('cost', '12'), row('owner', 'Ana'), row('tag', 'red'), row('tag', 'blue')], before.keys);
    expect(after.list.slice(1)).toEqual([before.list[0], before.list[2], before.list[1]]);
    expect(before.list).not.toContain(after.list[0]);
  });

  it('gives a new value the key of the value that it replaced', () => {
    const before = keysOf([row('tag', 'blue'), row('tag', 'red')]);
    const after = keysOf([row('tag', 'red'), row('tag', 'teal')], before.keys);
    expect(after.list).toEqual([before.list[1], before.list[0]]);
  });

  it('keeps the key of a custom property that has another name now', () => {
    const custom = (customName: string) => row('https://schema.org/additionalProperty', 'First', { pair: 'p1', customName });
    const before = keysOf([custom('Note')]);
    expect(keysOf([custom('Remark')], before.keys).list).toEqual(before.list);
  });

  it('takes a value in another language, of another custom property or of another thing for another row', () => {
    const before = keysOf([row('name', 'Shop', { language: 'en' }), row('note', 'x', { pair: 'p1' }), row('text', 'x', { subject: 'node1' })]);
    const after = keysOf([row('name', 'Winkel', { language: 'nl' }), row('note', 'x', { pair: 'p2' }), row('text', 'x', { subject: 'node2' })], before.keys);
    for (const key of after.list) expect(before.list).not.toContain(key);
  });

  it('never gives the key of a row that is gone to a row of another property', () => {
    const before = keysOf([row('owner', 'Ana'), row('tag', 'red')]);
    const without = keysOf([row('owner', 'Ana')], before.keys);
    const { list } = keysOf([row('cost', '12'), row('owner', 'Ana')], without.keys);
    expect(before.list).not.toContain(list[0]);
  });
});
