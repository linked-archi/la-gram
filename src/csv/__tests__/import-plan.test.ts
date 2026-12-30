/** What the import of a CSV file into a catalog would change (Req 12.9 to 12.12). The test runs without a page. */

import { describe, expect, it, vi } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { Quad } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { hasLabel, labelOf, modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { PropertyCatalog } from '@linked.archi/kernel/model-manager/property-catalog.js';
import { CUSTOM_PROPERTY, addCustomProperty, addCustomPropertyValues } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { propertyShapes } from '../../ui/property-shapes.js';
import { readCatalog } from '../../ui/views/catalog-rows.js';
import { catalogTable } from '../catalog-table.js';
import { csvText, readCsvFile } from '../csv-text.js';
import type { ImportTarget } from '../import-model.js';
import { planImport, type ImportPlan } from '../import-plan.js';

const M = 'https://example.org/m/';
const X = 'https://example.org/ns#';
const { arch, sh, skos, dcterms, xsd, owl, rdf, rdfs, schema } = NAMESPACES;
const PREFIXES = { arch, sh, skos, dcterms, xsd, owl, rdf, rdfs, schema, x: X, m: M };
const parse = (turtle: string) =>
  new Parser().parse(Object.entries(PREFIXES).map(([prefix, iri]) => `@prefix ${prefix}: <${iri}> .`).join('\n') + turtle) as unknown as Quad[];

/** The names of eleven colours, one more than a message lists. */
const COLOURS = ['Amber', 'Blue', 'Cyan', 'Denim', 'Ecru', 'Fawn', 'Green', 'Heather', 'Indigo', 'Jade', 'Khaki'];
/**
 * What the loaded metamodels say: the approval states, the colours, some properties with what their values are, and a
 * relationship with the property that states it and the one that leads to it.
 */
const VOCABULARY = `
  arch:Proposed a arch:ApprovalState ; skos:prefLabel "Proposed"@en .
  arch:Approved a arch:ApprovalState ; skos:prefLabel "Approved"@en .
  ${COLOURS.map((name) => `x:${name} a x:Colour ; skos:prefLabel "${name}"@en .`).join('\n')}
  ${COLOURS.slice(1).map((name) => `x:Dark${name} a x:DarkColour ; skos:prefLabel "Dark ${name.toLowerCase()}"@en .`).join('\n')}
  x:serves a owl:ObjectProperty .
  x:Serving arch:unqualifiedForm x:serves .
  x:qualifiedServing arch:unqualifiedForm x:serves .
  x:oldPrice a owl:DatatypeProperty ; owl:deprecated true .
  x:users a owl:DatatypeProperty ; rdfs:domain x:Component ; rdfs:range xsd:integer .
  x:live a owl:DatatypeProperty ; rdfs:domain x:Component ; rdfs:range xsd:boolean .
  x:since a owl:DatatypeProperty ; rdfs:domain x:Component ; rdfs:range xsd:date .
  x:area a owl:DatatypeProperty ; rdfs:domain x:Component .
  x:replaces a owl:ObjectProperty ; rdfs:domain x:Component .`;
const SHAPES = `
  x:StateShape a sh:NodeShape ; sh:targetSubjectsOf arch:approvalState ; sh:property x:StateShape-p .
  x:StateShape-p sh:path arch:approvalState ; sh:class arch:ApprovalState .
  x:ComponentShape a sh:NodeShape ; sh:targetClass x:Component ; sh:property x:price-p, x:oldPrice-p, x:motto-p, x:serves-p, x:inView-p, x:paint-p, x:trim-p .
  x:price-p sh:path x:price ; sh:name "Yearly price" ; sh:datatype xsd:decimal .
  x:oldPrice-p sh:path x:oldPrice ; sh:name "Former price" .
  x:motto-p sh:path x:motto ; sh:datatype rdf:langString .
  x:serves-p sh:path x:serves ; sh:name "Serves" .
  x:inView-p sh:path arch:inView ; sh:name "Shown in" ; sh:in ( m:catalog ) .
  x:paint-p sh:path x:paint ; sh:class x:Colour .
  x:trim-p sh:path x:trim ; sh:class x:DarkColour .
  x:CriticalShape a sh:NodeShape ; sh:targetClass x:Critical ; sh:property x:recovery-p .
  x:recovery-p sh:path x:recovery ; sh:name "Recovery time" ; sh:datatype xsd:integer .`;
const TYPES = new Map([
  [`${X}Component`, 'Application Component'],
  [`${X}Actor`, 'Business Actor'],
]);

/** Returns the catalog `m:catalog` of a model with these statements. */
async function catalogOf(model: string, change: (store: OxigraphRdfStore) => void = () => undefined): Promise<ImportTarget> {
  const store = await OxigraphRdfStore.create();
  store.addQuads(parse(`m:catalog a arch:Catalog, arch:View ; arch:inModel m:model . ${model}`));
  const inGraph = (quads: Quad[]) =>
    quads.map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never, DataFactory.namedNode(arch))) as unknown as Quad[];
  store.addQuads(inGraph(parse(VOCABULARY + SHAPES)));
  change(store);
  const nameOf = (iri: string) => (hasLabel(store, iri) ? labelOf(store, iri) : undefined);
  return {
    store,
    viewIri: `${M}catalog`,
    reading: { typeLabelOf: (iri) => TYPES.get(iri) ?? iri, naming: { nameOf, shapesOf: propertyShapes(store, parse(SHAPES), nameOf) } },
    elementTypes: TYPES,
    properties: new PropertyCatalog(store, { closure: () => (iri) => [iri], prefixes: () => PREFIXES, modelNamespace: () => M }),
  };
}

/** Returns the plan for a file with these lines. */
const planOf = (target: ImportTarget, lines: string[]): ImportPlan => planImport(readCsvFile('applications.csv', new TextEncoder().encode(lines.join('\n'))), target);
/** Returns each change of a plan in short: the row, the element, the property, and the value before and after. */
const changes = ({ edits }: ImportPlan) => edits.map(({ row, element, property, now, after }) => `${row} ${element}, ${property}: ${now} → ${after}`);
const reasons = ({ notUsed }: ImportPlan) => notUsed.map(({ text }) => text);
const details = ({ edits }: ImportPlan) => edits.map(({ detail }) => detail);

const component = (name: string, more: string) => `m:${name} a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; ${more} .`;
const actor = (name: string, more: string) => `m:${name} a x:Actor ; arch:inModel m:model ; arch:inView m:catalog ; ${more} .`;

describe('planImport', () => {
  it('finds the changed cells of an exported file, and nothing else', async () => {
    const target = await catalogOf(
      `${component('payments', 'skos:prefLabel "Payments"@en')}
       ${component('web-shop', 'skos:prefLabel "Web shop"@en ; skos:definition "Where customers place their orders."@en')}`,
      (store) => void addCustomProperty(store, `${M}web-shop`, 'Cost center', '4711'),
    );
    const plan = planOf(target, [
      'IRI,Type,Name,Definition,Cost center',
      `${M}payments,Application Component,Payments,Takes card payments.,4720`,
      `${M}web-shop,Application Component,Web shop,Where customers place their orders.,4712`,
      ',Application Component,Stock,What is on the shelves.,4720',
    ]);
    expect(changes(plan)).toEqual([
      '2 Payments, Definition:  → Takes card payments.',
      '2 Payments, Cost center:  → 4720',
      '3 Web shop, Cost center: 4711 → 4712',
    ]);
    expect(reasons(plan)).toEqual(['Row 4: the model has no Application Component called “Stock”.']);
    expect(plan.listed).toEqual([]);
  });

  it('changes nothing for an empty cell, a column that is taken out, or a row that is missing', async () => {
    const target = await catalogOf(`
      ${component('shop', 'skos:prefLabel "Shop"@en ; skos:definition "Sells."@en ; x:area "Sales"')}
      ${component('till', 'skos:prefLabel "Till"@en')}`);
    expect(planOf(target, ['IRI,Name,Definition', `${M}shop,, `])).toEqual({ listed: [], edits: [], notUsed: [] });
  });

  it('replaces a value as the catalog’s own cell does: in its language, of its datatype, in its currency', async () => {
    const target = await catalogOf(
      component('shop', 'skos:prefLabel "Shop"@en, "Winkel"@nl ; x:users 120 ; x:note "plain" ; x:price 9.25'),
      (store) => {
        addCustomProperty(store, `${M}shop`, 'Licence cost', '450.50', undefined, undefined, 'EUR');
        addCustomProperty(store, `${M}shop`, 'Remark', 'let op', undefined, 'nl');
      },
    );
    const plan = planOf(target, [
      'IRI,Name,Name [nl],Users,Note,Yearly price,Licence cost [EUR],Remark [nl]',
      `${M}shop,Store,Zaak,121,plainer,9.75,500,niets`,
    ]);
    const shop = { elementIri: `${M}shop` };
    const pair = expect.stringMatching(new RegExp(`^${M}shop/property/`)) as unknown as string;
    const custom = { ...shop, predicate: CUSTOM_PROPERTY, pair };
    expect(details(plan)).toEqual([
      { ...shop, predicate: `${skos}prefLabel`, value: 'Store', previous: 'Shop', previousLanguage: 'en', language: 'en' },
      { ...shop, predicate: `${skos}prefLabel`, value: 'Zaak', previous: 'Winkel', previousLanguage: 'nl', language: 'nl' },
      { ...shop, predicate: `${X}users`, value: '121', previous: '120', previousLanguage: '', datatype: `${xsd}integer` },
      { ...shop, predicate: `${X}note`, value: 'plainer', previous: 'plain', previousLanguage: '', datatype: `${xsd}string` },
      { ...shop, predicate: `${X}price`, value: '9.75', previous: '9.25', previousLanguage: '', datatype: `${xsd}decimal` },
      { ...custom, customName: 'Licence cost', value: '500', previous: '450.50', pairValue: { value: '450.50', currency: 'EUR' } },
      { ...custom, customName: 'Remark', value: 'niets', previous: 'let op', pairValue: { value: 'let op', language: 'nl' } },
    ]);
    expect(changes(plan)[1]).toBe('2 Shop, Name [nl]: Winkel → Zaak');
    expect(changes(plan)[5]).toBe('2 Shop, Licence cost [EUR]: 450.50 → 500');
    expect(changes(plan)[6]).toBe('2 Shop, Remark [nl]: let op → niets');
    expect(plan.notUsed).toEqual([]);
  });

  it('writes a new value as the other values of its column', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en ; x:note "let op"@nl ; x:code "A1"^^x:Code ; skos:definition "Zonder taal."')}
       ${component('till', 'skos:prefLabel "Till"@en')}
       ${actor('clerk', 'skos:prefLabel "Clerk"@en ; x:note "in no language"')}`,
      (store) => {
        addCustomProperty(store, `${M}shop`, 'Cost', '10', undefined, undefined, 'CHF');
        addCustomProperty(store, `${M}shop`, 'Remark', 'let op', undefined, 'nl');
      },
    );
    const plan = planOf(target, ['IRI,Note,Code,Definition,Cost,Remark', `${M}till,pas op,A2,Kassa,12,geen`]);
    expect(details(plan).map(({ elementIri: _iri, predicate: _predicate, ...written }) => written)).toEqual([
      { value: 'pas op', language: 'nl' },
      { value: 'A2', datatype: `${X}Code` },
      { value: 'Kassa', datatype: `${xsd}string` },
      { value: '12', customName: 'Cost', currency: 'CHF' },
      { value: 'geen', customName: 'Remark', language: 'nl' },
    ]);
    // The heading of the change says the language and the currency that the file does not say.
    expect(plan.edits.map(({ property }) => property)).toEqual(['Note [nl]', 'Code', 'Definition', 'Cost [CHF]', 'Remark [nl]']);
  });

  it('writes the first value of a property in the column’s language or currency, or of the property’s datatype, or as a text', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en')} ${actor('clerk', 'skos:prefLabel "Clerk"@en')}`,
      (store) => void addCustomProperty(store, `${M}clerk`, 'Cost', 'unknown'),
    );
    const plan = planOf(target, [
      'IRI,Name [fr],Definition,Identifier,Users,Yearly price,x:area,Cost [USD],Cost [fr],Cost',
      `${M}shop,Boutique,Sells.,APP-1,12,9.5,Sales,8,huit,eight`,
    ]);
    expect(details(plan).map(({ elementIri: _iri, predicate: _predicate, ...written }) => written)).toEqual([
      { value: 'Boutique', language: 'fr' },
      { value: 'Sells.', language: 'en' },
      { value: 'APP-1', datatype: `${xsd}string` },
      { value: '12', datatype: `${xsd}integer` },
      { value: '9.5', datatype: `${xsd}decimal` },
      { value: 'Sales', datatype: `${xsd}string` },
      { value: '8', customName: 'Cost', currency: 'USD' },
      { value: 'huit', customName: 'Cost', language: 'fr' },
      { value: 'eight', customName: 'Cost' },
    ]);
  });

  it('writes the first value of a custom property as plain text if the catalog’s other values are not written alike', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en')} ${component('till', 'skos:prefLabel "Till"@en')} ${component('desk', 'skos:prefLabel "Desk"@en')}`,
      (store) => {
        addCustomProperty(store, `${M}shop`, 'Owner', 'Finance', undefined, 'en');
        addCustomProperty(store, `${M}till`, 'Owner', 'Sales');
        addCustomProperty(store, `${M}shop`, 'Cost', '10', undefined, undefined, 'eur');
      },
    );
    // A model can write the code of a currency in small letters, which then looks like a language.
    const plan = planOf(target, ['IRI,Owner,Cost [eur]', `${M}desk,Legal,12`]);
    expect(details(plan).map(({ elementIri: _iri, predicate: _predicate, ...written }) => written)).toEqual([
      { value: 'Legal', customName: 'Owner' },
      { value: '12', customName: 'Cost', currency: 'eur' },
    ]);
  });

  it('writes a new text in English if the metamodel says that the property’s texts have a language', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    expect(details(planOf(target, ['IRI,Motto', `${M}shop,Open daily.`]))[0]).toMatchObject({ value: 'Open daily.', language: 'en' });
  });

  it('gives a value to a custom property that has none yet', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'), (store) => void addCustomProperty(store, `${M}shop`, 'Owner', undefined));
    const [detail] = details(planOf(target, ['IRI,Owner', `${M}shop,Finance`]));
    expect(detail).toEqual({
      elementIri: `${M}shop`,
      predicate: CUSTOM_PROPERTY,
      customName: 'Owner',
      value: 'Finance',
      pair: expect.stringMatching(/^https:\/\/example\.org\/m\/shop\/property\//) as unknown as string,
    });
  });

  it('changes the names of a model in another language under the heading Name', async () => {
    const target = await catalogOf(`${component('shop', 'skos:prefLabel "Winkel"@nl')} ${component('till', 'x:note "no name"')}`);
    const plan = planOf(target, ['IRI,Name', `${M}shop,Zaak`, `${M}till,Kassa`]);
    expect(changes(plan)).toEqual(['2 Winkel, Name [nl]: Winkel → Zaak', `3 ${M}till, Name [nl]:  → Kassa`]);
    // A file that has a column for the Dutch names means the English ones with *Name*.
    const both = planOf(target, ['IRI,Name,Name [nl]', `${M}shop,Shop,Winkel`]);
    expect(changes(both)).toEqual(['2 Winkel, Name:  → Shop']);
    expect(details(both)[0]).toMatchObject({ value: 'Shop', language: 'en' });
  });

  it('names a property as the metamodel does, however the heading names it', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    expect(changes(planOf(target, ['IRI,x:price', `${M}shop,9.5`]))).toEqual(['2 Shop, Yearly price:  → 9.5']);
  });

  it('knows the properties of all types of an element, and looks each combination of types up once', async () => {
    const both = (name: string) => `m:${name} a x:Component, x:Critical ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "${name}"@en .`;
    const target = await catalogOf(`${both('shop')} ${both('till')} ${component('desk', 'skos:prefLabel "Desk"@en')}`);
    const suggest = vi.spyOn(target.properties, 'suggest');
    const plan = planOf(target, ['IRI,Yearly price,Recovery time', `${M}shop,9.5,4`, `${M}till,8,2`, `${M}desk,7,`]);
    expect(changes(plan)).toEqual([
      '2 shop, Yearly price:  → 9.5',
      '2 shop, Recovery time:  → 4',
      '3 till, Yearly price:  → 8',
      '3 till, Recovery time:  → 2',
      '4 Desk, Yearly price:  → 7',
    ]);
    expect(details(plan)[1]).toMatchObject({ datatype: `${xsd}integer` });
    expect(new Set(suggest.mock.calls.map(([element]) => element)).size).toBe(2);
  });

  it('reads a file without the metamodels’ shapes', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    const plan = planOf({ ...target, reading: { typeLabelOf: target.reading.typeLabelOf } }, ['IRI,Name', `${M}shop,Store`]);
    expect(changes(plan)).toEqual(['2 Shop, Name: Shop → Store']);
  });

  it('does not use a heading for a property that a catalog does not show, or that the Properties tab does not offer', async () => {
    const target = await catalogOf(
      component('shop', 'skos:prefLabel "Shop"@en ; x:serves m:till'),
      (store) => void addCustomProperty(store, `${M}shop`, 'Owner', 'Finance'),
    );
    const notShown = ['arch:inView', 'arch:inModel', CUSTOM_PROPERTY, 'x:serves', 'x:qualifiedServing', 'arch:hasQualifiedRelationship'];
    const unknown = ['Serves', 'Shown in', 'Former price', 'Additional property'];
    const headings = [...notShown, ...unknown];
    const plan = planOf(target, [`IRI,${headings.join(',')}`, `${M}shop,${headings.map(() => 'x').join(',')}`]);
    expect(plan.edits).toEqual([]);
    expect(reasons(plan).map((text) => text.replace(/^Column [A-Z], /, ''))).toEqual([
      ...notShown.map((heading) => `“${heading}”: a catalog does not show this property.`),
      ...unknown.map((heading) => `“${heading}”: neither the loaded metamodels nor the model have a property of this name for these elements.`),
    ]);
  });

  it('says that several values and links are changed in Properties', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en ; x:tag "a", "b" ; x:replaces m:till')} ${component('till', 'skos:prefLabel "Till"@en')}`,
      (store) => addCustomPropertyValues(store, addCustomProperty(store, `${M}shop`, 'Owner', 'Finance'), [{ value: 'Sales' }]),
    );
    const plan = planOf(target, ['IRI,Tag,Replaces,Owner', `${M}shop,c,${M}shop,Finance`, `${M}till,c,${M}shop,`]);
    expect(reasons(plan)).toEqual([
      'Row 2, Tag: the element has several values. Change them in Properties.',
      'Row 2, Replaces: a link is changed in Properties.',
      'Row 2, Owner: the element has several values. Change them in Properties.',
      'Row 3, Replaces: a link is changed in Properties.',
    ]);
    expect(changes(plan)).toEqual(['3 Till, Tag:  → c']);
    // The values that an export writes in one cell are no change.
    expect(planOf(target, ['IRI,Tag,Replaces', `${M}shop,"a\nb",${M}till`])).toEqual({ listed: [], edits: [], notUsed: [] });
  });

  it('takes a value from a list by its name or its IRI', async () => {
    const target = await catalogOf(`
      ${component('shop', 'skos:prefLabel "Shop"@en ; arch:approvalState arch:Proposed')}
      ${component('till', 'skos:prefLabel "Till"@en')}
      ${component('desk', 'skos:prefLabel "Desk"@en ; arch:approvalState m:Rejected')}
      ${component('safe', 'skos:prefLabel "Safe"@en')}`);
    const plan = planOf(target, ['IRI,Approval state', `${M}shop,approved`, `${M}till,${arch}Proposed`, `${M}desk,${M}Rejected`, `${M}safe,Aproved`]);
    expect(changes(plan)).toEqual(['2 Shop, Approval state: Proposed → Approved', '3 Till, Approval state:  → Proposed']);
    expect(details(plan)).toEqual([
      { elementIri: `${M}shop`, predicate: `${arch}approvalState`, value: `${arch}Approved`, isIri: true, previous: `${arch}Proposed`, previousLanguage: '' },
      { elementIri: `${M}till`, predicate: `${arch}approvalState`, value: `${arch}Proposed`, isIri: true },
    ]);
    expect(reasons(plan)).toEqual(['Row 5, Approval state: “Aproved” is none of the values to choose from: Approved, Proposed.']);
    // The spaces at the ends of a cell do not count.
    const spaced = planOf(target, ['IRI,Approval state', `${M}shop, ${arch}Approved `, `${M}safe, Aproved `]);
    expect(details(spaced)).toMatchObject([{ value: `${arch}Approved` }]);
    expect(reasons(spaced)).toEqual(['Row 3, Approval state: “Aproved” is none of the values to choose from: Approved, Proposed.']);
  });

  it('names the values to choose from if there are at most ten', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    expect(reasons(planOf(target, ['IRI,Paint,Trim', `${M}shop,Red,Red`]))).toEqual([
      'Row 2, Paint: “Red” is none of the values to choose from.',
      `Row 2, Trim: “Red” is none of the values to choose from: ${COLOURS.slice(1).map((name) => `Dark ${name.toLowerCase()}`).join(', ')}.`,
    ]);
  });

  it('knows a state that the metamodel lists for whatever has one, though no element of the model has one yet', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    const plan = planOf(target, ['IRI,Approval state', `${M}shop,Proposed`]);
    expect(details(plan)).toEqual([{ elementIri: `${M}shop`, predicate: `${arch}approvalState`, value: `${arch}Proposed`, isIri: true }]);
    expect(plan.notUsed).toEqual([]);
  });

  it('says which text the property’s datatype does not admit', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en ; x:users 120 ; x:live true'));
    const plan = planOf(target, ['IRI,Users,Live,Yearly price', `${M}shop,twelve,maybe,about 400`]);
    expect(plan.edits).toEqual([]);
    expect(reasons(plan)).toEqual([
      'Row 2, Users: “twelve” is not a valid integer.',
      'Row 2, Live: “maybe” is not a valid boolean.',
      'Row 2, Yearly price: “about 400” is not a valid decimal.',
    ]);
  });

  it('does not take what a spreadsheet program changes by itself for a change, and reads what it saves', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en ; x:live true ; x:since "2026-12-29"^^xsd:date ; x:price 450.5')}
       ${component('till', 'skos:prefLabel "Till"@en ; x:live true ; x:since "2026-03-04"^^xsd:date ; x:price 450.5')}`,
      (store) => {
        addCustomProperty(store, `${M}shop`, 'Cost center', '007');
        addCustomProperty(store, `${M}till`, 'Cost center', '008');
      },
    );
    const headings = 'IRI;Live;Since;Yearly price;Cost center';
    expect(planOf(target, [headings, `${M}shop;TRUE;29/12/2026;450,5;7`, `${M}till;TRUE;04/03/2026;450,5;8`]).edits).toEqual([]);
    const plan = planOf(target, [headings, `${M}shop;FALSE;29/12/2026;451,75;7`, `${M}till;TRUE;05/01/2027;450,5;9`]);
    expect(changes(plan)).toEqual([
      '2 Shop, Live: true → false',
      '2 Shop, Yearly price: 450.5 → 451.75',
      // The date of the shop shows that the day comes first in this column.
      '3 Till, Since: 2026-03-04 → 2027-01-05',
      '3 Till, Cost center: 008 → 9',
    ]);
  });

  it('lists only the texts that became dates, in a catalog that Excel has opened and saved again', async () => {
    const SHOP = 'https://example.org/acme/shop/';
    const values: Record<string, string[]> = {
      'web-shop': ['4711', '450.50', 'true', '2026-12-29', '1234567890123', '=SUM(A1:A9)'],
      payments: ['4720', '1200.00', 'false', '2026-03-04', '1234567890123456', '- first\n- second'],
      cafe: ['1e3', '0.10', 'true', '2026-05-06', '0', '+31 20 555 0100'],
      stock: ['-5', '', 'TRUE', '2027-01-05', '', '@stock'],
      invoices: ['4711', '99', '', '2026-02-28', '-1234567890123', "'quoted'"],
    };
    const element = (id: string, type: string, more: string) => `<${SHOP}${id}> a x:${type} ; arch:inModel m:model ; arch:inView m:catalog ; ${more} .`;
    const target = await catalogOf(
      [
        element('web-shop', 'Component', 'skos:prefLabel "Web shop"@en, "Webwinkel"@nl ; skos:definition "Where customers place their orders."@en ; dcterms:identifier "007"'),
        element('payments', 'Component', 'skos:prefLabel "Payments"@en, "Betalingen"@nl ; skos:definition "Takes payments by card,\\nand by bank transfer."@en ; dcterms:identifier "0042"'),
        element('cafe', 'Component', 'skos:prefLabel "Café “Zoë” – 日本"@en ; skos:definition "Says \\"hello\\"; and more, with a comma."@en ; dcterms:identifier "APP-17"'),
        element('stock', 'Component', 'skos:prefLabel "MAR1"@en ; dcterms:identifier "1-2"'),
        element('invoices', 'Actor', 'skos:prefLabel "Invoices"@en, "Facturen"@nl ; skos:definition " starts and ends with a space "@en ; dcterms:identifier "3/4"'),
      ].join('\n'),
      (store) => {
        for (const [id, texts] of Object.entries(values)) {
          ['Cost center', 'Licence cost', 'In use', 'Reviewed', 'Long number', 'Note'].forEach((name, i) => {
            if (texts[i]) addCustomProperty(store, SHOP + id, name, texts[i], undefined, undefined, name === 'Licence cost' ? 'EUR' : undefined);
          });
        }
      },
    );
    // Excel 16.118 for Mac, in US English, has written these lines. Nobody has edited a cell.
    const saved = [
      'IRI,Type,Name,Name [nl],Definition,Identifier,Cost center,Licence cost [EUR],In use,Reviewed,Long number,Note',
      `${SHOP}web-shop,Application Component,Web shop,Webwinkel,Where customers place their orders.,7,4711,450.5,TRUE,12/29/26,1.23457E+12,'=SUM(A1:A9)`,
      `${SHOP}payments,Application Component,Payments,Betalingen,"Takes payments by card,\nand by bank transfer.",42,4720,1200,FALSE,3/4/26,1.23457E+15,"'- first\n- second"`,
      `${SHOP}cafe,Application Component,Café “Zoë” – 日本,,"Says ""hello""; and more, with a comma.",APP-17,1.00E+03,0.1,TRUE,5/6/26,0,'+31 20 555 0100`,
      `${SHOP}stock,Application Component,1-Mar,,,2-Jan,-5,,TRUE,1/5/27,,'@stock`,
      `${SHOP}invoices,Business Actor,Invoices,Facturen, starts and ends with a space ,4-Mar,4711,99,,2/28/26,-1.23457E+12,'quoted'`,
    ];
    const plan = planOf(target, saved);
    expect(changes(plan)).toEqual([
      '5 MAR1, Name: MAR1 → 1-Mar',
      '5 MAR1, Identifier: 1-2 → 2-Jan',
      '6 Invoices, Identifier: 3/4 → 4-Mar',
    ]);
    expect(reasons(plan)).toEqual([]);
  });

  it('reads a new value in the form that the other values of its column have', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en')} ${component('till', 'skos:prefLabel "Till"@en')}`,
      (store) => {
        addCustomProperty(store, `${M}shop`, 'Rate', '450.50');
        addCustomProperty(store, `${M}shop`, 'Code', '4.5');
        addCustomProperty(store, `${M}till`, 'Code', 'none');
      },
    );
    const plan = planOf(target, ['IRI;Rate;Code', `${M}shop;;5,5`, `${M}till;12,5;6,5`]);
    expect(changes(plan)).toEqual([
      // The element's own value is a number.
      '2 Shop, Code: 4.5 → 5.5',
      // The element has none, and all others are numbers.
      '3 Till, Rate:  → 12.5',
      // The element's own value is a text.
      '3 Till, Code: none → 6,5',
    ]);
  });

  it('reads the first value of a property in the form of its datatype', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    const plan = planOf(target, ['IRI;Live;Since;Yearly price', `${M}shop;TRUE;29/12/2026;9,5`]);
    expect(changes(plan)).toEqual(['2 Shop, Live:  → true', '2 Shop, Since:  → 2026-12-29', '2 Shop, Yearly price:  → 9.5']);
  });

  it('reads a value in the form of its own datatype, whatever its text looks like and the others in its column are', async () => {
    // A date can have a time zone, which no spreadsheet program writes.
    const date = '"2026-12-29Z"^^xsd:date';
    const target = await catalogOf(`${component('shop', `skos:prefLabel "Shop"@en ; x:checked ${date} ; schema:additionalProperty m:pair`)}
      m:pair a schema:PropertyValue ; schema:name "Opened" ; schema:value ${date} .
      ${component('till', 'skos:prefLabel "Till"@en ; x:checked "never"')}`);
    const plan = planOf(target, ['IRI,Checked,Opened', `${M}shop,13/01/2027,13/01/2027`]);
    expect(changes(plan)).toEqual(['2 Shop, Checked: 2026-12-29Z → 2027-01-13', '2 Shop, Opened: 2026-12-29Z → 2027-01-13']);
    expect(plan.notUsed).toEqual([]);
  });

  it('asks for a clear number if the comma can stand for the decimal point or between the thousands', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en ; x:price 450.5'));
    expect(reasons(planOf(target, ['IRI\tYearly price', `${M}shop\t1,234 `]))).toEqual([
      'Row 2, Yearly price: “1,234” can be 1.234 or 1234. Write it as 1.234 or as 1234.',
    ]);
  });

  it('asks for a clear date if neither the column nor the file shows the order of the day and the month', async () => {
    const dates = (first: string, second: string) =>
      component('shop', `skos:prefLabel "Shop"@en ; x:since "${first}"^^xsd:date ; x:until "${second}"^^xsd:date`);
    const unclear = planOf(await catalogOf(dates('2026-03-03', '2026-04-04')), ['IRI,Since,Until', `${M}shop, 05/01/2027 ,04/04/2026`]);
    expect(unclear.edits).toEqual([]);
    expect(reasons(unclear)).toEqual(['Row 2, Since: “05/01/2027” can be 5 January or 1 May. Write it as 2027-01-05 or as 2027-05-01.']);
    // The other column has a date that can only be read with the month first.
    const clear = planOf(await catalogOf(dates('2026-03-03', '2026-12-29')), ['IRI,Since,Until', `${M}shop,05/01/2027,12/29/2026`]);
    expect(changes(clear)).toEqual(['2 Shop, Since: 2026-03-03 → 2027-05-01']);
    // A date in a text is not written by the program, so it does not show how the program writes dates.
    const inText = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en ; x:since "2026-03-03"^^xsd:date ; x:note "since 1999"'));
    expect(reasons(planOf(inText, ['IRI,Since,Note', `${M}shop,05/01/2027,29/12/2026`]))).toHaveLength(1);
  });

  it('never changes the type, nor the two dates that la-gram writes itself', async () => {
    const target = await catalogOf(
      component('shop', 'skos:prefLabel "Shop"@en ; dcterms:created "2026-12-01T10:00:00Z"^^xsd:dateTime ; dcterms:modified "2026-12-29T10:00:00Z"^^xsd:dateTime'),
    );
    const plan = planOf(target, ['IRI,Type,Name,Created,Modified', `${M}shop,Business Actor,Store,2026-12-01T10:00:00Z,2026-12-02T09:00:00Z`]);
    expect(changes(plan)).toEqual(['2 Shop, Name: Shop → Store']);
    expect(reasons(plan)).toEqual([
      'Column E, “Modified”: la-gram keeps this date itself, so an import does not change it.',
      'Row 2, Type: the type stays Application Component. An import does not change it.',
    ]);
  });

  it('knows a type by its name, its prefixed name and its IRI', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    const rows = ['Application Component', 'application component', 'x:Component', `${X}Component`].map((type) => planOf(target, ['Type,Name,Definition', `${type},Shop,Sells.`]));
    for (const plan of rows) expect([changes(plan), reasons(plan)]).toEqual([['2 Shop, Definition:  → Sells.'], []]);
    expect(reasons(planOf(target, ['Type,Name', 'x:Shop,Shop']))).toEqual(['Row 2: “x:Shop” is not an element type of the loaded metamodels.']);
    for (const type of ['  ', ' x:Component ']) expect(planOf(target, ['IRI,Type', `${M}shop,${type}`]).notUsed).toEqual([]);
  });

  it('needs the type of a row without an IRI if the catalog lists elements of several types', async () => {
    const file = ['Name,Definition', 'Shop,Sells.'];
    const shop = component('shop', 'skos:prefLabel "Shop"@en');
    expect(changes(planOf(await catalogOf(shop), file))).toEqual(['2 Shop, Definition:  → Sells.']);
    expect(reasons(planOf(await catalogOf(`${shop} ${actor('clerk', 'skos:prefLabel "Clerk"@en')}`), file))).toEqual([
      'Row 2: it has no type, so la-gram cannot tell which element “Shop” is.',
    ]);
  });

  it('adds an element of the model to the catalog that does not list it, also if none of its values change', async () => {
    const target = await catalogOf(`
      ${component('shop', 'skos:prefLabel "Shop"@en')}
      m:clerk a x:Actor ; arch:inModel m:model ; skos:prefLabel "Clerk"@en .
      m:guard a x:Actor ; arch:inModel m:model ; skos:prefLabel "Guard"@en .`);
    const plan = planOf(target, ['IRI,Type,Name,Definition', `${M}shop,,Shop,`, `${M}clerk,,Clerk,`, ',Business Actor,Guard,Watches.']);
    expect(plan.listed).toEqual([
      { row: 3, iri: `${M}clerk`, name: 'Clerk', type: 'Business Actor' },
      { row: 4, iri: `${M}guard`, name: 'Guard', type: 'Business Actor' },
    ]);
    expect(changes(plan)).toEqual(['4 Guard, Definition:  → Watches.']);
  });

  it('does not take the name that a row was found by for a change', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en, "Shop"'));
    expect(planOf(target, ['Name,Definition', 'Shop,Sells.']).notUsed).toEqual([]);
    expect(reasons(planOf(target, ['IRI,Name', `${M}shop,Shop`]))).toEqual(['Row 2, Name: the element has several values. Change them in Properties.']);
  });

  it('knows a custom property that only elements outside the catalog have', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en')} m:clerk a x:Actor ; arch:inModel m:model .`,
      (store) => void addCustomProperty(store, `${M}clerk`, 'Desk', 'A4'),
    );
    expect(details(planOf(target, ['IRI,desk', `${M}shop,B1`]))).toEqual([{ elementIri: `${M}shop`, predicate: CUSTOM_PROPERTY, customName: 'Desk', value: 'B1' }]);
  });

  it('says what is not used in the order of the file, the columns first, and leaves out an empty column', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en ; x:users 120 ; x:live true'));
    const plan = planOf(target, [
      'Colour,IRI,Live,,Type,Users,Shape,',
      `red,${M}old,,,,,,`,
      `,${M}shop,perhaps,note,Business Actor,many,,`,
      `blue,${M}shop,,,,,,`,
    ]);
    expect(plan.notUsed).toEqual([
      { what: 'column', text: 'Column A, “Colour”: neither the loaded metamodels nor the model have a property of this name for these elements.' },
      { what: 'column', text: 'Column D: it has no heading.' },
      { what: 'row', text: `Row 2: the model has no element with the IRI ${M}old.` },
      { what: 'cell', text: 'Row 3, Live: “perhaps” is not a valid boolean.' },
      { what: 'cell', text: 'Row 3, Type: the type stays Application Component. An import does not change it.' },
      { what: 'cell', text: 'Row 3, Users: “many” is not a valid integer.' },
      { what: 'row', text: 'Row 4: this is the same element as row 3.' },
    ]);
  });

  it('says what is not used by the names of the headings, without the spaces at their ends', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en ; x:users 120 ; dcterms:modified "2026-12-29T10:00:00Z"^^xsd:dateTime'));
    expect(reasons(planOf(target, ['IRI, Users ,Modified, Colours ', `${M}shop,many,2026-12-01T10:00:00Z,red`]))).toEqual([
      'Column C, “Modified”: la-gram keeps this date itself, so an import does not change it.',
      'Column D, “Colours”: neither the loaded metamodels nor the model have a property of this name for these elements.',
      'Row 2, Users: “many” is not a valid integer.',
    ]);
  });

  it('reads rows with fewer cells than headings, and takes the first row that is not empty for the headings', async () => {
    const target = await catalogOf(`${component('shop', 'skos:prefLabel "Shop"@en')} ${component('till', 'skos:prefLabel "Till"@en')}`);
    const plan = planOf(target, ['', ',,', 'IRI,Name,Type,Definition,Colours', `${M}shop,Store`, '', `${M}till`]);
    expect(plan).toMatchObject({ listed: [], notUsed: [] });
    expect(changes(plan)).toEqual(['4 Shop, Name: Shop → Store']);
  });

  it('refuses a file that cannot say which element a row is', async () => {
    const target = await catalogOf(component('shop', 'skos:prefLabel "Shop"@en'));
    const message = 'The first row of “applications.csv” needs the heading “IRI”, “Identifier” or “Name”, so that la-gram can tell which element each row is.';
    expect(() => planOf(target, ['Type,Definition', 'Application Component,Sells.'])).toThrow(message);
    for (const heading of ['Identity', 'identifier', 'Name [nl]']) expect(() => planOf(target, [heading, 'Shop'])).not.toThrow();
  });

  it('finds nothing to change in the export of a catalog', async () => {
    const target = await catalogOf(
      `${component('shop', 'skos:prefLabel "Shop"@en, "Winkel"@nl ; skos:definition "=SUM(A1)"@en ; x:tag "b", "a\\r\\nc" ; x:users 007 ; x:replaces m:clerk ; arch:approvalState arch:Proposed')}
       ${component('till', 'skos:prefLabel "Kassa"@nl ; x:note " spaces ", "x"@de-CH ; dcterms:type "odd" ; x:owes "a text", m:debt')}
       ${actor('clerk', 'x:note "no name"')}
       m:debt a x:Owing ; arch:source m:till ; arch:target m:shop .`,
      (store) => {
        addCustomProperty(store, `${M}shop`, 'Name', 'custom', undefined, 'nl');
        addCustomProperty(store, `${M}shop`, 'Name [nl]', '1', undefined, undefined, 'EUR');
        addCustomProperty(store, `${M}till`, 'Cost', '1.50', undefined, undefined, 'EUR');
        addCustomProperty(store, `${M}till`, 'Cost', undefined);
        addCustomProperty(store, `${M}clerk`, '', 'without a name');
      },
    );
    const { store, viewIri, reading } = target;
    const { headings, rows } = catalogTable(readCatalog(store, modelQuads(store), viewIri, reading), reading.typeLabelOf);
    expect(rows).toHaveLength(3);
    for (const separator of [',', ';', '\t'] as const) {
      const file = readCsvFile('catalog.csv', new TextEncoder().encode(csvText([headings, ...rows], separator)));
      expect(planImport(file, target)).toEqual({ listed: [], edits: [], notUsed: [] });
    }
  });
});
